from __future__ import annotations

import hashlib
import re
import shutil
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from .agents.storyboard import StoryboardCoordinator
from .api.agent_routes import build_agent_router
from .api.studio_routes import build_studio_router
from .config import Settings, get_settings
from .db.sqlite import Database, utc_now_iso
from .db.studio_store import StudioStore
from .errors import NotFoundError, WorkerError, worker_error_handler
from .library.media_library import MediaLibraryService
from .orchestrator.planner import AgentOrchestrator
from .providers.llm import ProviderRouter, is_ollama_running
from .security import OriginValidationMiddleware, SecurityManager, SessionClaims, extract_bearer_token

WORKER_VERSION = "0.1.0"
SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
ALLOWED_EXTENSIONS = {
    ".mp4", ".mov", ".mkv", ".webm", ".avi",
    ".wav", ".mp3", ".ogg", ".m4a", ".flac",
    ".png", ".jpg", ".jpeg", ".webp",
    ".txt", ".md", ".pdf", ".srt", ".json", ".csv",
}


class PairExchangeRequest(BaseModel):
    pairing_code: str = Field(min_length=6, max_length=32)
    client_name: str = Field(default="web-dashboard", min_length=1, max_length=64)


class CreateProjectRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    workspace_dir: str = Field(default="", max_length=500)


class CreateTaskRequest(BaseModel):
    project_id: str | None = None
    task_type: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=200)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ChatRequest(BaseModel):
    project_id: str | None = "proj_default"
    message: str = Field(min_length=1, max_length=12000)
    preferred_provider: str = Field(default="auto")
    attachment_ids: list[str] = Field(default_factory=list)


class RecordChatTurnRequest(BaseModel):
    project_id: str | None = "proj_default"
    user_message: str = Field(min_length=1, max_length=12000)
    assistant_message: str = Field(min_length=1, max_length=24000)
    provider: str = Field(min_length=1, max_length=64)
    model: str = Field(min_length=1, max_length=128)
    attachment_ids: list[str] = Field(default_factory=list)


def _disk_free_gb(path: Path) -> float | None:
    try:
        path.mkdir(parents=True, exist_ok=True)
        usage = shutil.disk_usage(path)
        return round(usage.free / (1024**3), 2)
    except Exception:
        return None


def _binary_available(name: str, fallbacks: list[str]) -> bool:
    if shutil.which(name) is not None:
        return True
    return any(Path(p).exists() for p in fallbacks)


def _classify_media_kind(ext: str, mime: str, explicit_kind: str | None) -> str:
    if explicit_kind in {"voice_recording", "audio", "video", "image", "document", "other"}:
        return explicit_kind
    if mime.startswith("audio/") or ext in {".wav", ".mp3", ".ogg", ".m4a", ".flac"}:
        return "audio"
    if mime.startswith("video/") or ext in {".mp4", ".mov", ".mkv", ".webm", ".avi"}:
        return "video"
    if mime.startswith("image/") or ext in {".png", ".jpg", ".jpeg", ".webp"}:
        return "image"
    if ext in {".txt", ".md", ".pdf", ".srt", ".json", ".csv"}:
        return "document"
    return "other"


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    settings = custom_settings or get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.uploads_dir.mkdir(parents=True, exist_ok=True)
    settings.logs_dir.mkdir(parents=True, exist_ok=True)

    db = Database(settings.db_path)
    security = SecurityManager(settings)
    router = ProviderRouter(settings)
    start_time = time.monotonic()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # Write pairing code ONLY to stdout for terminal users; Tauri uses /internal/pairing-code
        print(f"[hyder-worker] Listening on http://{settings.worker_host}:{settings.worker_port}")
        print(f"[hyder-worker] Data directory (D:): {settings.data_dir}")
        print(f"[hyder-worker] Initial one-time pairing code: {security.initial_pairing_code}")
        db.record_audit(
            action="worker.startup",
            permission_tier="READ_ONLY",
            actor="worker",
            outcome="completed",
            details={"host": settings.worker_host, "port": settings.worker_port},
        )
        yield
        db.record_audit(
            action="worker.shutdown",
            permission_tier="READ_ONLY",
            actor="worker",
            outcome="completed",
            details={},
        )

    app = FastAPI(
        title="Hyder AI Agent Local Worker",
        version=WORKER_VERSION,
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.db = db
    app.state.studio_store = StudioStore(db)
    app.state.media_library = MediaLibraryService(app.state.studio_store)
    app.state.security = security
    app.state.router = router
    app.state.orchestrator = AgentOrchestrator(db=db, settings=settings, router=router)
    app.state.storyboard_coordinator = StoryboardCoordinator(
        store=app.state.studio_store,
        router=router,
        library=app.state.media_library,
    )

    app.add_middleware(OriginValidationMiddleware, allowed_origins=settings.allowed_origins)
    app.add_exception_handler(WorkerError, worker_error_handler)
    app.include_router(build_agent_router())
    app.include_router(build_studio_router())

    def require_session(token: str = Depends(extract_bearer_token)) -> SessionClaims:
        return security.verify_session_token(token)

    @app.options("/{rest_of_path:path}")
    async def cors_preflight(rest_of_path: str) -> Response:
        return Response(status_code=204)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        sqlite_ok = db.ping()
        ollama_ok = await is_ollama_running(settings.ollama_base_url)
        return {
            "status": "healthy" if sqlite_ok else "degraded",
            "service": "hyder-local-worker",
            "version": WORKER_VERSION,
            "uptime_seconds": round(time.monotonic() - start_time, 2),
            "host": settings.worker_host,
            "port": settings.worker_port,
            "data_dir": str(settings.data_dir),
            "sqlite_ok": sqlite_ok,
            "disk_free_gb": _disk_free_gb(settings.data_dir),
            "capabilities": {
                "ffmpeg": _binary_available(
                    "ffmpeg",
                    [r"D:\Antigravity Folder\.tools\ffmpeg\bin\ffmpeg.exe"],
                ),
                "ffprobe": _binary_available(
                    "ffprobe",
                    [r"D:\Antigravity Folder\.tools\ffmpeg\bin\ffprobe.exe"],
                ),
                "blender": _binary_available(
                    "blender",
                    [
                        r"D:\Antigravity Folder\.tools\blender\blender.exe",
                        r"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe",
                    ],
                ),
                "ollama": ollama_ok,
                "whisper_cpp": _binary_available(
                    "whisper-cli",
                    [r"D:\Antigravity Folder\.tools\whisper-cpp\Release\whisper-cli.exe"],
                ),
                "gemini_configured": bool(settings.gemini_api_key),
                "groq_configured": bool(settings.groq_api_key),
            },
            "timestamp": utc_now_iso(),
        }

    @app.post("/internal/pairing-code")
    async def issue_internal_pairing_code(
        x_bootstrap_secret: str | None = Header(default=None),
    ) -> dict[str, Any]:
        security.verify_bootstrap_secret(x_bootstrap_secret)
        code = security.issue_pairing_code()
        db.record_audit(
            action="pair.issue_code",
            permission_tier="READ_ONLY",
            actor="tauri-supervisor",
            outcome="completed",
            details={"ttl_seconds": settings.pairing_code_ttl_seconds},
        )
        return {"pairing_code": code, "ttl_seconds": settings.pairing_code_ttl_seconds}

    @app.post("/pair/exchange")
    async def pair_exchange(body: PairExchangeRequest) -> dict[str, Any]:
        token, claims = security.exchange_pairing_code(body.pairing_code, body.client_name)
        db.record_audit(
            action="pair.exchange",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="allowed",
            details={"jti": claims.jti},
        )
        return {
            "session_token": token,
            "expires_at": security.format_exp(claims.exp),
            "ttl_seconds": security.format_ttl(claims.exp),
            "client_name": claims.client_name,
        }

    @app.post("/pair/refresh")
    async def pair_refresh(token: str = Depends(extract_bearer_token)) -> dict[str, Any]:
        new_token, claims = security.refresh_session(token)
        db.record_audit(
            action="pair.refresh",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="allowed",
            details={"jti": claims.jti},
        )
        return {
            "session_token": new_token,
            "expires_at": security.format_exp(claims.exp),
            "ttl_seconds": security.format_ttl(claims.exp),
            "client_name": claims.client_name,
        }

    @app.post("/pair/revoke")
    async def pair_revoke(token: str = Depends(extract_bearer_token)) -> dict[str, Any]:
        claims = security.verify_session_token(token)
        security.revoke_session(token)
        db.record_audit(
            action="pair.revoke",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"jti": claims.jti},
        )
        return {"revoked": True}

    @app.get("/v1/health/deep")
    async def deep_health(claims: SessionClaims = Depends(require_session)) -> dict[str, Any]:
        base = await health()
        base["counts"] = db.counts()
        base["active_sessions"] = security.active_session_count()
        base["allowed_origins"] = settings.allowed_origins
        base["session_client"] = claims.client_name
        base["session_ttl_seconds"] = security.format_ttl(claims.exp)
        return base

    # --- Projects ---
    @app.get("/v1/projects")
    async def list_projects(_claims: SessionClaims = Depends(require_session)) -> dict[str, Any]:
        return {"projects": db.list_projects()}

    @app.post("/v1/projects")
    async def create_project(
        body: CreateProjectRequest,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        project = db.create_project(body.name.strip(), body.description.strip(), body.workspace_dir)
        db.record_audit(
            action="project.create",
            permission_tier="FILE_EDIT",
            actor=claims.client_name,
            outcome="completed",
            details={"project_id": project["id"], "name": project["name"]},
        )
        return {"project": project}

    @app.get("/v1/projects/{project_id}")
    async def get_project(
        project_id: str,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        project = db.get_project(project_id)
        if not project:
            raise NotFoundError(f"Project '{project_id}' not found.")
        return {"project": project}

    # --- Tasks ---
    @app.get("/v1/tasks")
    async def list_tasks(
        project_id: str | None = None,
        limit: int = 100,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"tasks": db.list_tasks(project_id=project_id, limit=min(max(limit, 1), 200))}

    @app.post("/v1/tasks")
    async def create_task(
        body: CreateTaskRequest,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        task = db.create_task(
            task_type=body.task_type,
            title=body.title,
            project_id=body.project_id,
            status="queued",
            metadata=body.metadata,
        )
        db.record_audit(
            action="task.create",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"task_id": task["id"], "task_type": task["task_type"]},
        )
        return {"task": task}

    @app.post("/v1/tasks/{task_id}/cancel")
    async def cancel_task(
        task_id: str,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        task = db.get_task(task_id)
        if not task:
            raise NotFoundError(f"Task '{task_id}' not found.")
        if task["status"] in ("completed", "failed", "cancelled"):
            return {"task": task}
        updated = db.update_task(task_id, status="cancelled")
        db.record_audit(
            action="task.cancel",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"task_id": task_id},
        )
        return {"task": updated}

    # --- Chat ---
    @app.get("/v1/chat")
    async def get_chat_history(
        project_id: str | None = "proj_default",
        limit: int = 100,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"messages": db.list_chat_messages(project_id=project_id, limit=min(max(limit, 1), 200))}

    @app.post("/v1/chat")
    async def post_chat(
        body: ChatRequest,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        task = db.create_task(
            task_type="agent_chat",
            title=body.message[:80],
            project_id=body.project_id,
            status="running",
            metadata={"attachment_ids": body.attachment_ids},
        )
        user_msg = db.create_chat_message(
            role="user",
            content=body.message,
            project_id=body.project_id,
            task_id=task["id"],
            attachment_ids=body.attachment_ids,
        )

        history = db.list_chat_messages(project_id=body.project_id, limit=20)
        prompt_messages = [
            {"role": m["role"], "content": m["content"]}
            for m in history
            if m["role"] in ("user", "assistant")
        ]

        try:
            result = await router.generate_chat(
                prompt_messages,
                preferred_provider=body.preferred_provider,
            )
        except WorkerError as err:
            db.update_task(
                task["id"],
                status="failed",
                progress=100,
                error_code=err.error_code,
                error_message=err.message,
            )
            db.record_audit(
                action="agent.chat",
                permission_tier="READ_ONLY",
                actor=claims.client_name,
                outcome="failed",
                details={"task_id": task["id"], "error_code": err.error_code},
            )
            raise

        assistant_msg = db.create_chat_message(
            role="assistant",
            content=result.content,
            project_id=body.project_id,
            provider=result.provider,
            model=result.model,
            task_id=task["id"],
        )
        completed_task = db.update_task(
            task["id"],
            status="completed",
            progress=100,
            provider=result.provider,
            model=result.model,
        )
        db.record_audit(
            action="agent.chat",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"task_id": task["id"], "provider": result.provider, "model": result.model},
        )
        return {
            "user_message": user_msg,
            "assistant_message": assistant_msg,
            "task": completed_task,
        }

    @app.post("/v1/chat/record")
    async def record_chat_turn(
        body: RecordChatTurnRequest,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        """Persists a verified server-side LLM chat turn into local SQLite history."""
        task = db.create_task(
            task_type="agent_chat",
            title=body.user_message[:80],
            project_id=body.project_id,
            status="completed",
            provider=body.provider,
            model=body.model,
            metadata={"attachment_ids": body.attachment_ids, "via": "web_server_proxy"},
        )
        db.update_task(task["id"], progress=100)
        user_msg = db.create_chat_message(
            role="user",
            content=body.user_message,
            project_id=body.project_id,
            task_id=task["id"],
            attachment_ids=body.attachment_ids,
        )
        assistant_msg = db.create_chat_message(
            role="assistant",
            content=body.assistant_message,
            project_id=body.project_id,
            provider=body.provider,
            model=body.model,
            task_id=task["id"],
        )
        db.record_audit(
            action="agent.chat_record",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"task_id": task["id"], "provider": body.provider, "model": body.model},
        )
        return {
            "user_message": user_msg,
            "assistant_message": assistant_msg,
            "task": db.get_task(task["id"]),
        }

    # --- Files & Voice Recordings ---
    @app.get("/v1/files")
    async def list_files(
        project_id: str | None = None,
        limit: int = 100,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"files": db.list_media_files(project_id=project_id, limit=min(max(limit, 1), 200))}

    @app.post("/v1/files/upload")
    async def upload_file(
        file: UploadFile = File(...),
        project_id: str | None = Form(default="proj_default"),
        media_kind: str | None = Form(default=None),
        duration_seconds: float | None = Form(default=None),
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        raw_name = Path(file.filename or "upload.bin").name
        ext = Path(raw_name).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise WorkerError(
                "UNSUPPORTED_FILE_TYPE",
                f"File extension '{ext or '(none)'}' is not in the supported allowlist.",
                status_code=400,
            )

        safe_stem = SAFE_FILENAME_RE.sub("_", Path(raw_name).stem).strip("._") or "asset"
        stored_name = f"{uuid.uuid4().hex[:10]}_{safe_stem}{ext}"
        dest_path = (settings.uploads_dir / stored_name).resolve()
        uploads_root = settings.uploads_dir.resolve()
        if uploads_root not in dest_path.parents:
            raise WorkerError("INVALID_PATH", "Resolved upload path escaped uploads directory.", status_code=400)

        hasher = hashlib.sha256()
        total_bytes = 0
        try:
            with dest_path.open("wb") as out:
                while chunk := await file.read(1024 * 1024):
                    total_bytes += len(chunk)
                    if total_bytes > settings.max_upload_bytes:
                        raise WorkerError(
                            "FILE_TOO_LARGE",
                            f"Upload exceeded max allowed limit ({settings.max_upload_bytes} bytes).",
                            status_code=413,
                        )
                    hasher.update(chunk)
                    out.write(chunk)
        except Exception:
            if dest_path.exists():
                dest_path.unlink(missing_ok=True)
            raise

        if total_bytes == 0:
            dest_path.unlink(missing_ok=True)
            raise WorkerError("EMPTY_FILE", "Uploaded file is empty.", status_code=400)

        mime = file.content_type or "application/octet-stream"
        resolved_kind = _classify_media_kind(ext, mime, media_kind)

        record = db.create_media_file(
            project_id=project_id,
            filename=stored_name,
            original_name=raw_name,
            media_kind=resolved_kind,
            mime_type=mime,
            size_bytes=total_bytes,
            sha256=hasher.hexdigest(),
            storage_path=str(dest_path),
            duration_seconds=duration_seconds,
        )
        task = db.create_task(
            task_type="file_upload" if resolved_kind != "voice_recording" else "voice_recording",
            title=f"Ingested {raw_name}",
            project_id=project_id,
            status="completed",
            metadata={"file_id": record["id"], "size_bytes": total_bytes, "media_kind": resolved_kind},
        )
        db.update_task(task["id"], progress=100)
        db.record_audit(
            action="file.upload",
            permission_tier="FILE_EDIT",
            actor=claims.client_name,
            outcome="completed",
            details={"file_id": record["id"], "filename": raw_name, "bytes": total_bytes},
        )
        return {"file": record, "task": db.get_task(task["id"])}

    @app.get("/v1/files/{file_id}/download")
    async def download_file(
        file_id: str,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        record = db.get_media_file(file_id)
        if not record:
            raise NotFoundError(f"File '{file_id}' not found.")
        path = Path(record["storage_path"])
        if not path.exists():
            raise NotFoundError("Stored file missing on disk.")
        return FileResponse(path=path, media_type=record["mime_type"], filename=record["original_name"])

    # --- Audit Logs ---
    @app.get("/v1/audit")
    async def list_audit(
        limit: int = 100,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"audit_logs": db.list_audit_logs(limit=min(max(limit, 1), 200))}

    return app


app = create_app()

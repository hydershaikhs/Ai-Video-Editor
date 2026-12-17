from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..automation.desktop_uia import discover_apps, list_visible_windows
from ..errors import NotFoundError, WorkerError
from ..orchestrator.permissions import list_tool_descriptors
from ..security import SessionClaims, extract_bearer_token


class StartRunRequest(BaseModel):
    project_id: str | None = "proj_default"
    goal: str = Field(min_length=1, max_length=4000)
    preferred_provider: str = Field(default="auto")
    explicit_steps: list[dict[str, Any]] | None = None


class ExecuteToolRequest(BaseModel):
    project_id: str | None = "proj_default"
    tool_name: str = Field(min_length=1, max_length=80)
    args: dict[str, Any] = Field(default_factory=dict)


class ResolveApprovalRequest(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")


class ProviderKeyUpdateRequest(BaseModel):
    provider: str = Field(pattern="^(gemini|groq)$")
    api_key: str = Field(min_length=8, max_length=300)


def _upsert_env_var(env_path: Path, key: str, value: str) -> None:
    lines: list[str] = []
    if env_path.exists():
        lines = env_path.read_text(encoding="utf-8").splitlines()
    updated = False
    new_lines: list[str] = []
    for line in lines:
        if line.strip().startswith(f"{key}="):
            new_lines.append(f"{key}={value}")
            updated = True
        else:
            new_lines.append(line)
    if not updated:
        new_lines.append(f"{key}={value}")
    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")


def build_agent_router() -> APIRouter:
    router = APIRouter(prefix="/v1", tags=["autonomous-agent"])

    def require_session(
        request: Request,
        authorization: str | None = Header(default=None),
    ) -> SessionClaims:
        token = extract_bearer_token(authorization)
        return request.app.state.security.verify_session_token(token)

    @router.get("/agent/tools")
    async def get_tools(_claims: SessionClaims = Depends(require_session)) -> dict[str, Any]:
        return {"tools": list_tool_descriptors(), "apps": discover_apps()}

    @router.get("/agent/apps")
    async def get_apps_and_windows(_claims: SessionClaims = Depends(require_session)) -> dict[str, Any]:
        return {"apps": discover_apps(), "windows": list_visible_windows()}

    @router.post("/agent/tools/execute")
    async def execute_single_tool(
        body: ExecuteToolRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        orchestrator = request.app.state.orchestrator
        return await orchestrator.execute_tool(
            tool_name=body.tool_name,
            args=body.args,
            project_id=body.project_id,
            actor=claims.client_name,
            approved=False,
        )

    @router.post("/agent/runs")
    async def create_and_run_agent(
        body: StartRunRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        orchestrator = request.app.state.orchestrator
        run = await orchestrator.start_run(
            goal=body.goal,
            project_id=body.project_id,
            actor=claims.client_name,
            preferred_provider=body.preferred_provider,
            explicit_steps=body.explicit_steps,
        )
        return {"run": run}

    @router.get("/agent/runs")
    async def list_runs(
        request: Request,
        project_id: str | None = None,
        limit: int = 50,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        db = request.app.state.db
        return {"runs": db.list_agent_runs(project_id=project_id, limit=min(max(limit, 1), 100))}

    @router.get("/agent/runs/{run_id}")
    async def get_run(
        run_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        run = request.app.state.db.get_agent_run(run_id)
        if not run:
            raise NotFoundError(f"Agent run '{run_id}' not found.")
        return {"run": run}

    @router.post("/agent/runs/{run_id}/cancel")
    async def cancel_run(
        run_id: str,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        db = request.app.state.db
        run = db.get_agent_run(run_id)
        if not run:
            raise NotFoundError(f"Agent run '{run_id}' not found.")
        updated = db.update_agent_run(run_id, status="cancelled")
        db.record_audit(
            action="agent.run.cancel",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"run_id": run_id},
        )
        return {"run": updated}

    @router.get("/agent/approvals")
    async def list_approvals(
        request: Request,
        status: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"approvals": request.app.state.db.list_approval_requests(status=status)}

    @router.post("/agent/approvals/{approval_id}/resolve")
    async def resolve_approval(
        approval_id: str,
        body: ResolveApprovalRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return await request.app.state.orchestrator.resolve_approval(
            approval_id=approval_id,
            decision=body.decision,
            actor=claims.client_name,
        )

    @router.get("/agent/screenshots/{filename}")
    async def get_screenshot(
        filename: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        safe_name = Path(filename).name
        shots_dir = (request.app.state.settings.data_dir / "screenshots").resolve()
        target = (shots_dir / safe_name).resolve()
        if shots_dir not in target.parents or not target.exists():
            raise NotFoundError("Screenshot not found.")
        return FileResponse(path=target, media_type="image/png", filename=safe_name)

    @router.post("/settings/provider-key")
    async def save_provider_key(
        body: ProviderKeyUpdateRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        settings = request.app.state.settings
        db = request.app.state.db
        env_path = Path(__file__).resolve().parents[2] / ".env"
        clean_key = body.api_key.strip()
        if not clean_key:
            raise WorkerError("INVALID_API_KEY", "API key cannot be empty.", status_code=400)

        if body.provider == "gemini":
            _upsert_env_var(env_path, "GEMINI_API_KEY", clean_key)
            settings.gemini_api_key = clean_key
        else:
            _upsert_env_var(env_path, "GROQ_API_KEY", clean_key)
            settings.groq_api_key = clean_key

        db.record_audit(
            action="settings.provider_key_saved",
            permission_tier="FILE_EDIT",
            actor=claims.client_name,
            outcome="completed",
            details={"provider": body.provider},
        )
        return {"saved": True, "provider": body.provider}

    return router

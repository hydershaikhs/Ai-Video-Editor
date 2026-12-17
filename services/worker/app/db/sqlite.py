from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    workspace_dir TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    task_type TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    provider TEXT,
    model TEXT,
    error_code TEXT,
    error_message TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    media_kind TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    duration_seconds REAL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    provider TEXT,
    model TEXT,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    attachment_ids_json TEXT NOT NULL DEFAULT '[]',
    error_code TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    permission_tier TEXT NOT NULL,
    actor TEXT NOT NULL,
    outcome TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    goal TEXT NOT NULL,
    status TEXT NOT NULL,
    current_step_index INTEGER NOT NULL DEFAULT 0,
    provider TEXT,
    model TEXT,
    steps_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT,
    error_code TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approval_requests (
    id TEXT PRIMARY KEY,
    run_id TEXT REFERENCES agent_runs(id) ON DELETE CASCADE,
    step_id TEXT,
    tool_name TEXT NOT NULL,
    permission_tier TEXT NOT NULL,
    summary TEXT NOT NULL,
    args_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS transcription_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    source_file_id TEXT,
    source_path TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'auto',
    status TEXT NOT NULL,
    total_duration_seconds REAL NOT NULL DEFAULT 0,
    chunk_seconds INTEGER NOT NULL DEFAULT 300,
    total_chunks INTEGER NOT NULL DEFAULT 0,
    completed_chunks INTEGER NOT NULL DEFAULT 0,
    segments_json TEXT NOT NULL DEFAULT '[]',
    full_text TEXT NOT NULL DEFAULT '',
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transcription_chunks (
    job_id TEXT NOT NULL REFERENCES transcription_jobs(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    start_offset REAL NOT NULL,
    end_offset REAL NOT NULL,
    status TEXT NOT NULL,
    segments_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (job_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS footage_analyses (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    source_file_id TEXT,
    source_path TEXT NOT NULL,
    duration_seconds REAL NOT NULL DEFAULT 0,
    fps REAL NOT NULL DEFAULT 0,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    scenes_json TEXT NOT NULL DEFAULT '[]',
    silences_json TEXT NOT NULL DEFAULT '[]',
    important_moments_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_library_items (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    filename TEXT NOT NULL,
    category TEXT NOT NULL,
    format TEXT NOT NULL,
    duration_seconds REAL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    visual_description TEXT NOT NULL DEFAULT '',
    audio_description TEXT NOT NULL DEFAULT '',
    scene_suitability TEXT NOT NULL DEFAULT '',
    storage_path TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    pref_key TEXT NOT NULL,
    pref_value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS storyboards (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    transcription_id TEXT,
    analysis_id TEXT,
    approved INTEGER NOT NULL DEFAULT 0,
    automatic_mode INTEGER NOT NULL DEFAULT 0,
    provider TEXT,
    model TEXT,
    storytelling_arc TEXT NOT NULL DEFAULT '',
    scenes_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    source_file_id TEXT,
    source_path TEXT NOT NULL,
    intensity REAL NOT NULL DEFAULT 0.6,
    status TEXT NOT NULL,
    enhanced_wav_path TEXT,
    enhanced_aac_path TEXT,
    enhanced_mp3_path TEXT,
    silences_json TEXT NOT NULL DEFAULT '[]',
    filler_words_json TEXT NOT NULL DEFAULT '[]',
    metrics_json TEXT NOT NULL DEFAULT '{}',
    error_message TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS render_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    storyboard_id TEXT NOT NULL,
    status TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    output_mp4_path TEXT,
    subtitle_ass_path TEXT,
    qc_report_json TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


class Database:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(SCHEMA_SQL)
            # Ensure one default workspace project exists on fresh setup
            existing = conn.execute("SELECT id FROM projects LIMIT 1").fetchone()
            if not existing:
                now = utc_now_iso()
                conn.execute(
                    """
                    INSERT INTO projects (id, name, description, workspace_dir, status, created_at, updated_at)
                    VALUES (?, ?, ?, ?, 'active', ?, ?)
                    """,
                    (
                        "proj_default",
                        "Default Studio Workspace",
                        "Primary personal autonomous AI and media workspace on D: drive.",
                        str(self.db_path.parent / "projects" / "proj_default"),
                        now,
                        now,
                    ),
                )
            conn.commit()

    def ping(self) -> bool:
        try:
            with self.connect() as conn:
                conn.execute("SELECT 1").fetchone()
            return True
        except Exception:
            return False

    def counts(self) -> dict[str, int]:
        tables = [
            "projects",
            "tasks",
            "chat_messages",
            "media_files",
            "audit_logs",
            "agent_runs",
            "approval_requests",
        ]
        result: dict[str, int] = {}
        with self.connect() as conn:
            for t in tables:
                row = conn.execute(f"SELECT COUNT(*) AS c FROM {t}").fetchone()
                result[t] = int(row["c"]) if row else 0
        return result

    # --- Audit Logs ---
    def record_audit(
        self,
        action: str,
        permission_tier: str,
        actor: str,
        outcome: str,
        details: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        entry_id = f"aud_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (id, action, permission_tier, actor, outcome, details_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (entry_id, action, permission_tier, actor, outcome, json.dumps(details or {}), now),
            )
            conn.commit()
        return {
            "id": entry_id,
            "action": action,
            "permission_tier": permission_tier,
            "actor": actor,
            "outcome": outcome,
            "details": details or {},
            "created_at": now,
        }

    def list_audit_logs(self, limit: int = 50) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [
            {
                "id": r["id"],
                "action": r["action"],
                "permission_tier": r["permission_tier"],
                "actor": r["actor"],
                "outcome": r["outcome"],
                "details": json.loads(r["details_json"] or "{}"),
                "created_at": r["created_at"],
            }
            for r in rows
        ]

    # --- Projects ---
    def list_projects(self) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
        return [dict(r) for r in rows]

    def get_project(self, project_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        return dict(row) if row else None

    def create_project(self, name: str, description: str = "", workspace_dir: str = "") -> dict[str, Any]:
        pid = f"proj_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        resolved_dir = workspace_dir.strip() or str(self.db_path.parent / "projects" / pid)
        Path(resolved_dir).mkdir(parents=True, exist_ok=True)
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO projects (id, name, description, workspace_dir, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'active', ?, ?)
                """,
                (pid, name, description, resolved_dir, now, now),
            )
            conn.commit()
        return self.get_project(pid)  # type: ignore[return-value]

    # --- Tasks ---
    def create_task(
        self,
        task_type: str,
        title: str,
        project_id: str | None = None,
        status: str = "queued",
        provider: str | None = None,
        model: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        tid = f"task_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO tasks (id, project_id, task_type, title, status, progress, provider, model, metadata_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tid,
                    project_id,
                    task_type,
                    title,
                    status,
                    0 if status == "queued" else 10,
                    provider,
                    model,
                    json.dumps(metadata or {}),
                    now,
                    now,
                ),
            )
            conn.commit()
        return self.get_task(tid)  # type: ignore[return-value]

    def update_task(
        self,
        task_id: str,
        status: str | None = None,
        progress: int | None = None,
        provider: str | None = None,
        model: str | None = None,
        error_code: str | None = None,
        error_message: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        current = self.get_task(task_id)
        if not current:
            return None
        now = utc_now_iso()
        merged_meta = {**current["metadata"], **(metadata or {})}
        with self.connect() as conn:
            conn.execute(
                """
                UPDATE tasks
                SET status = ?, progress = ?, provider = ?, model = ?, error_code = ?, error_message = ?, metadata_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    status or current["status"],
                    progress if progress is not None else current["progress"],
                    provider if provider is not None else current["provider"],
                    model if model is not None else current["model"],
                    error_code if error_code is not None else current["error_code"],
                    error_message if error_message is not None else current["error_message"],
                    json.dumps(merged_meta),
                    now,
                    task_id,
                ),
            )
            conn.commit()
        return self.get_task(task_id)

    def get_task(self, task_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        if not row:
            return None
        return self._row_to_task(row)

    def list_tasks(self, project_id: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
        return [self._row_to_task(r) for r in rows]

    @staticmethod
    def _row_to_task(r: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "task_type": r["task_type"],
            "title": r["title"],
            "status": r["status"],
            "progress": r["progress"],
            "provider": r["provider"],
            "model": r["model"],
            "error_code": r["error_code"],
            "error_message": r["error_message"],
            "metadata": json.loads(r["metadata_json"] or "{}"),
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

    # --- Media Files ---
    def create_media_file(
        self,
        project_id: str | None,
        filename: str,
        original_name: str,
        media_kind: str,
        mime_type: str,
        size_bytes: int,
        sha256: str,
        storage_path: str,
        duration_seconds: float | None = None,
    ) -> dict[str, Any]:
        fid = f"file_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO media_files (
                    id, project_id, filename, original_name, media_kind, mime_type,
                    size_bytes, sha256, storage_path, duration_seconds, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    fid,
                    project_id,
                    filename,
                    original_name,
                    media_kind,
                    mime_type,
                    size_bytes,
                    sha256,
                    storage_path,
                    duration_seconds,
                    now,
                ),
            )
            conn.commit()
        return self.get_media_file(fid)  # type: ignore[return-value]

    def get_media_file(self, file_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM media_files WHERE id = ?", (file_id,)).fetchone()
        return dict(row) if row else None

    def list_media_files(self, project_id: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM media_files WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM media_files ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
        return [dict(r) for r in rows]

    # --- Chat Messages ---
    def create_chat_message(
        self,
        role: str,
        content: str,
        project_id: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        task_id: str | None = None,
        attachment_ids: list[str] | None = None,
        error_code: str | None = None,
    ) -> dict[str, Any]:
        mid = f"msg_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO chat_messages (
                    id, project_id, role, content, provider, model, task_id, attachment_ids_json, error_code, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    mid,
                    project_id,
                    role,
                    content,
                    provider,
                    model,
                    task_id,
                    json.dumps(attachment_ids or []),
                    error_code,
                    now,
                ),
            )
            conn.commit()
        return {
            "id": mid,
            "project_id": project_id,
            "role": role,
            "content": content,
            "provider": provider,
            "model": model,
            "task_id": task_id,
            "attachment_ids": attachment_ids or [],
            "error_code": error_code,
            "created_at": now,
        }

    def list_chat_messages(self, project_id: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM chat_messages WHERE project_id = ? ORDER BY created_at ASC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM chat_messages ORDER BY created_at ASC LIMIT ?", (limit,)
                ).fetchall()
        return [
            {
                "id": r["id"],
                "project_id": r["project_id"],
                "role": r["role"],
                "content": r["content"],
                "provider": r["provider"],
                "model": r["model"],
                "task_id": r["task_id"],
                "attachment_ids": json.loads(r["attachment_ids_json"] or "[]"),
                "error_code": r["error_code"],
                "created_at": r["created_at"],
            }
            for r in rows
        ]

    # --- Agent Runs ---
    def create_agent_run(
        self,
        goal: str,
        project_id: str | None = "proj_default",
        status: str = "planning",
        provider: str | None = None,
        model: str | None = None,
        steps: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        rid = f"run_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO agent_runs (
                    id, project_id, goal, status, current_step_index, provider, model,
                    steps_json, summary, error_code, error_message, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, NULL, NULL, NULL, ?, ?)
                """,
                (rid, project_id, goal, status, provider, model, json.dumps(steps or []), now, now),
            )
            conn.commit()
        return self.get_agent_run(rid)  # type: ignore[return-value]

    def update_agent_run(
        self,
        run_id: str,
        status: str | None = None,
        current_step_index: int | None = None,
        provider: str | None = None,
        model: str | None = None,
        steps: list[dict[str, Any]] | None = None,
        summary: str | None = None,
        error_code: str | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None:
        cur = self.get_agent_run(run_id)
        if not cur:
            return None
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                UPDATE agent_runs
                SET status = ?, current_step_index = ?, provider = ?, model = ?,
                    steps_json = ?, summary = ?, error_code = ?, error_message = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    status if status is not None else cur["status"],
                    current_step_index if current_step_index is not None else cur["current_step_index"],
                    provider if provider is not None else cur["provider"],
                    model if model is not None else cur["model"],
                    json.dumps(steps if steps is not None else cur["steps"]),
                    summary if summary is not None else cur["summary"],
                    error_code if error_code is not None else cur["error_code"],
                    error_message if error_message is not None else cur["error_message"],
                    now,
                    run_id,
                ),
            )
            conn.commit()
        return self.get_agent_run(run_id)

    def get_agent_run(self, run_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM agent_runs WHERE id = ?", (run_id,)).fetchone()
        return self._row_to_agent_run(row) if row else None

    def list_agent_runs(self, project_id: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM agent_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
        return [self._row_to_agent_run(r) for r in rows]

    @staticmethod
    def _row_to_agent_run(r: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "goal": r["goal"],
            "status": r["status"],
            "current_step_index": r["current_step_index"],
            "provider": r["provider"],
            "model": r["model"],
            "steps": json.loads(r["steps_json"] or "[]"),
            "summary": r["summary"],
            "error_code": r["error_code"],
            "error_message": r["error_message"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

    # --- Approval Requests ---
    def create_approval_request(
        self,
        tool_name: str,
        permission_tier: str,
        summary: str,
        args: dict[str, Any],
        run_id: str | None = None,
        step_id: str | None = None,
    ) -> dict[str, Any]:
        aid = f"apr_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO approval_requests (
                    id, run_id, step_id, tool_name, permission_tier, summary, args_json, status, created_at, resolved_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)
                """,
                (aid, run_id, step_id, tool_name, permission_tier, summary, json.dumps(args), now),
            )
            conn.commit()
        return self.get_approval_request(aid)  # type: ignore[return-value]

    def resolve_approval_request(self, approval_id: str, status: str) -> dict[str, Any] | None:
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute(
                "UPDATE approval_requests SET status = ?, resolved_at = ? WHERE id = ?",
                (status, now, approval_id),
            )
            conn.commit()
        return self.get_approval_request(approval_id)

    def get_approval_request(self, approval_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM approval_requests WHERE id = ?", (approval_id,)).fetchone()
        return self._row_to_approval(row) if row else None

    def list_approval_requests(self, status: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if status:
                rows = conn.execute(
                    "SELECT * FROM approval_requests WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                    (status, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM approval_requests ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
        return [self._row_to_approval(r) for r in rows]

    @staticmethod
    def _row_to_approval(r: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": r["id"],
            "run_id": r["run_id"],
            "step_id": r["step_id"],
            "tool_name": r["tool_name"],
            "permission_tier": r["permission_tier"],
            "summary": r["summary"],
            "args": json.loads(r["args_json"] or "{}"),
            "status": r["status"],
            "created_at": r["created_at"],
            "resolved_at": r["resolved_at"],
        }

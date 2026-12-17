from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from ..config import Settings
from ..db.sqlite import Database
from ..errors import NotFoundError, WorkerError

READABLE_TEXT_EXTS = {".txt", ".md", ".json", ".csv", ".srt", ".log", ".py", ".ass", ".vtt"}


def resolve_workspace_root(db: Database, settings: Settings, project_id: str | None) -> Path:
    data_root = settings.data_dir.resolve()
    if project_id:
        proj = db.get_project(project_id)
        if proj and proj.get("workspace_dir"):
            candidate = Path(proj["workspace_dir"]).resolve()
            if candidate == data_root or data_root in candidate.parents:
                candidate.mkdir(parents=True, exist_ok=True)
                return candidate
    default_root = (data_root / "projects" / (project_id or "proj_default")).resolve()
    default_root.mkdir(parents=True, exist_ok=True)
    return default_root


def resolve_safe_path(workspace_root: Path, relative_path: str) -> Path:
    rel = (relative_path or "").strip().lstrip("\\/")
    if not rel:
        raise WorkerError("INVALID_PATH", "Path cannot be empty.", status_code=400)
    candidate = Path(rel)
    if candidate.is_absolute():
        raise WorkerError("PATH_OUTSIDE_WORKSPACE", "Absolute paths are not permitted.", status_code=403)
    resolved = (workspace_root / candidate).resolve()
    root_resolved = workspace_root.resolve()
    if resolved != root_resolved and root_resolved not in resolved.parents:
        raise WorkerError(
            "PATH_OUTSIDE_WORKSPACE",
            "Path escapes the authorized project workspace.",
            status_code=403,
        )
    return resolved


def list_workspace_files(workspace_root: Path, subfolder: str = "") -> dict[str, Any]:
    target = workspace_root if not subfolder.strip() else resolve_safe_path(workspace_root, subfolder)
    if not target.exists():
        return {"root": str(workspace_root), "entries": []}
    if not target.is_dir():
        raise WorkerError("NOT_A_DIRECTORY", "Target path is not a directory.", status_code=400)

    entries: list[dict[str, Any]] = []
    for item in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))[:200]:
        rel = item.relative_to(workspace_root).as_posix()
        entries.append(
            {
                "name": item.name,
                "relative_path": rel,
                "is_dir": item.is_dir(),
                "size_bytes": item.stat().st_size if item.is_file() else 0,
            }
        )
    return {"root": str(workspace_root), "entries": entries}


def read_document(workspace_root: Path, relative_path: str, max_chars: int = 16000) -> dict[str, Any]:
    path = resolve_safe_path(workspace_root, relative_path)
    if not path.exists() or not path.is_file():
        raise NotFoundError(f"Document '{relative_path}' not found in workspace.")

    ext = path.suffix.lower()
    if ext == ".pdf":
        reader = PdfReader(str(path))
        pages = []
        for idx, page in enumerate(reader.pages[:30], start=1):
            pages.append(f"--- Page {idx} ---\n{page.extract_text() or ''}")
        text = "\n".join(pages)
    elif ext in READABLE_TEXT_EXTS:
        text = path.read_text(encoding="utf-8", errors="replace")
    else:
        raise WorkerError(
            "UNSUPPORTED_DOCUMENT_FORMAT",
            f"Format '{ext}' is not supported for text reading.",
            status_code=400,
        )

    truncated = len(text) > max_chars
    return {
        "relative_path": path.relative_to(workspace_root).as_posix(),
        "format": ext,
        "truncated": truncated,
        "content": text[:max_chars],
    }


def write_workspace_file(workspace_root: Path, relative_path: str, content: str) -> dict[str, Any]:
    path = resolve_safe_path(workspace_root, relative_path)
    ext = path.suffix.lower()
    if ext and ext not in READABLE_TEXT_EXTS:
        raise WorkerError(
            "UNSUPPORTED_WRITE_FORMAT",
            f"Cannot write binary/unallowlisted extension '{ext}' via text file tool.",
            status_code=400,
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return {
        "relative_path": path.relative_to(workspace_root).as_posix(),
        "bytes_written": path.stat().st_size,
    }


def create_workspace_folder(workspace_root: Path, relative_path: str) -> dict[str, Any]:
    path = resolve_safe_path(workspace_root, relative_path)
    path.mkdir(parents=True, exist_ok=True)
    return {"relative_path": path.relative_to(workspace_root).as_posix(), "created": True}


def delete_workspace_file(workspace_root: Path, relative_path: str) -> dict[str, Any]:
    path = resolve_safe_path(workspace_root, relative_path)
    if not path.exists():
        raise NotFoundError(f"File '{relative_path}' not found in workspace.")
    if path.is_dir():
        raise WorkerError("CANNOT_DELETE_DIRECTORY", "Only individual files may be deleted.", status_code=400)
    path.unlink()
    return {"relative_path": relative_path, "deleted": True}


def run_restricted_script(
    workspace_root: Path,
    relative_path: str,
    timeout_seconds: int = 15,
) -> dict[str, Any]:
    scripts_dir = (workspace_root / "scripts").resolve()
    scripts_dir.mkdir(parents=True, exist_ok=True)
    script_path = resolve_safe_path(workspace_root, relative_path)
    if scripts_dir not in script_path.parents:
        raise WorkerError(
            "SCRIPT_OUTSIDE_SANDBOX",
            "Scripts must reside inside the workspace 'scripts/' folder.",
            status_code=403,
        )
    if script_path.suffix.lower() != ".py":
        raise WorkerError("UNSUPPORTED_SCRIPT", "Only .py scripts are allowed.", status_code=400)
    if not script_path.exists():
        raise NotFoundError(f"Script '{relative_path}' not found.")

    try:
        proc = subprocess.run(
            [sys.executable, str(script_path)],
            cwd=str(scripts_dir),
            capture_output=True,
            text=True,
            timeout=min(max(timeout_seconds, 1), 30),
        )
    except subprocess.TimeoutExpired as exc:
        raise WorkerError(
            "SCRIPT_TIMEOUT",
            f"Script exceeded {timeout_seconds}s timeout.",
            status_code=408,
        ) from exc

    return {
        "relative_path": script_path.relative_to(workspace_root).as_posix(),
        "exit_code": proc.returncode,
        "stdout": proc.stdout[:4000],
        "stderr": proc.stderr[:4000],
    }

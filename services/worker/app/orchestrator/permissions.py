from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class PermissionTier(StrEnum):
    READ_ONLY = "READ_ONLY"
    FILE_EDIT = "FILE_EDIT"
    MEDIA_PROCESS = "MEDIA_PROCESS"
    APP_CONTROL = "APP_CONTROL"
    BROWSER_INTERACTION = "BROWSER_INTERACTION"
    DESTRUCTIVE = "DESTRUCTIVE"


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    permission_tier: PermissionTier
    requires_confirmation: bool = False


TOOL_CATALOG: dict[str, ToolSpec] = {
    "list_workspace_files": ToolSpec(
        name="list_workspace_files",
        description="List files and folders inside the active project workspace on D: drive.",
        permission_tier=PermissionTier.READ_ONLY,
        requires_confirmation=False,
    ),
    "read_document": ToolSpec(
        name="read_document",
        description="Read text, markdown, JSON, CSV, SRT, or PDF document inside workspace.",
        permission_tier=PermissionTier.READ_ONLY,
        requires_confirmation=False,
    ),
    "list_windows": ToolSpec(
        name="list_windows",
        description="List currently visible top-level Windows desktop application windows.",
        permission_tier=PermissionTier.READ_ONLY,
        requires_confirmation=False,
    ),
    "probe_media": ToolSpec(
        name="probe_media",
        description="Inspect audio/video streams, resolution, codec, and duration using ffprobe.",
        permission_tier=PermissionTier.MEDIA_PROCESS,
        requires_confirmation=False,
    ),
    "write_workspace_file": ToolSpec(
        name="write_workspace_file",
        description="Create or update a text/markdown/json/script file inside the project workspace.",
        permission_tier=PermissionTier.FILE_EDIT,
        requires_confirmation=False,
    ),
    "create_workspace_folder": ToolSpec(
        name="create_workspace_folder",
        description="Create and organize folders inside the project workspace.",
        permission_tier=PermissionTier.FILE_EDIT,
        requires_confirmation=False,
    ),
    "launch_app": ToolSpec(
        name="launch_app",
        description="Launch an allowlisted Windows application (Premiere Pro, Blender, Chrome, Explorer).",
        permission_tier=PermissionTier.APP_CONTROL,
        requires_confirmation=False,
    ),
    "focus_window": ToolSpec(
        name="focus_window",
        description="Focus an open Windows desktop application window matching a title substring.",
        permission_tier=PermissionTier.APP_CONTROL,
        requires_confirmation=False,
    ),
    "browser_inspect_page": ToolSpec(
        name="browser_inspect_page",
        description="Open a web URL in Chrome/Playwright, capture a screenshot, and extract readable text.",
        permission_tier=PermissionTier.BROWSER_INTERACTION,
        requires_confirmation=False,
    ),
    "download_authorized_asset": ToolSpec(
        name="download_authorized_asset",
        description="Download a user-authorized media/document asset into the project workspace.",
        permission_tier=PermissionTier.DESTRUCTIVE,
        requires_confirmation=True,
    ),
    "run_restricted_script": ToolSpec(
        name="run_restricted_script",
        description="Execute a Python script strictly inside the workspace scripts/ directory (15s timeout).",
        permission_tier=PermissionTier.DESTRUCTIVE,
        requires_confirmation=True,
    ),
    "delete_workspace_file": ToolSpec(
        name="delete_workspace_file",
        description="Delete a file inside the project workspace (requires explicit confirmation).",
        permission_tier=PermissionTier.DESTRUCTIVE,
        requires_confirmation=True,
    ),
}


def get_tool_spec(tool_name: str) -> ToolSpec | None:
    return TOOL_CATALOG.get(tool_name)


def list_tool_descriptors() -> list[dict[str, object]]:
    return [
        {
            "name": spec.name,
            "description": spec.description,
            "permission_tier": spec.permission_tier.value,
            "requires_confirmation": spec.requires_confirmation,
        }
        for spec in TOOL_CATALOG.values()
    ]

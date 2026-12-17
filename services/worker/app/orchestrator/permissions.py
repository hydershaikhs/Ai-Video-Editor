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
        description="Launch an allowlisted Windows application (Premiere Pro, Chrome, MS Word, MS Excel, MS PowerPoint, WhatsApp, Explorer, optional Blender).",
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
    "browser_analyze_website": ToolSpec(
        name="browser_analyze_website",
        description="Analyze any website in Chrome: SEO metadata, headings (H1-H3), link graph, missing alt images, word count, load time, text excerpt, and screenshot.",
        permission_tier=PermissionTier.BROWSER_INTERACTION,
        requires_confirmation=False,
    ),
    "whatsapp_open_draft": ToolSpec(
        name="whatsapp_open_draft",
        description="Open WhatsApp Web in Chrome with a pre-filled message draft for user review and manual send confirmation.",
        permission_tier=PermissionTier.DESTRUCTIVE,
        requires_confirmation=True,
    ),
    "office_create_word": ToolSpec(
        name="office_create_word",
        description="Create a formatted Microsoft Word (.docx) document inside the project workspace.",
        permission_tier=PermissionTier.FILE_EDIT,
        requires_confirmation=False,
    ),
    "office_read_word": ToolSpec(
        name="office_read_word",
        description="Read paragraphs and tables from a Microsoft Word (.docx) file inside the workspace.",
        permission_tier=PermissionTier.READ_ONLY,
        requires_confirmation=False,
    ),
    "office_create_excel": ToolSpec(
        name="office_create_excel",
        description="Create a Microsoft Excel (.xlsx) workbook with headers and rows inside the workspace.",
        permission_tier=PermissionTier.FILE_EDIT,
        requires_confirmation=False,
    ),
    "office_read_excel": ToolSpec(
        name="office_read_excel",
        description="Read sheet names and cell data from a Microsoft Excel (.xlsx) workbook in the workspace.",
        permission_tier=PermissionTier.READ_ONLY,
        requires_confirmation=False,
    ),
    "office_create_powerpoint": ToolSpec(
        name="office_create_powerpoint",
        description="Create a Microsoft PowerPoint (.pptx) presentation deck inside the workspace.",
        permission_tier=PermissionTier.FILE_EDIT,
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

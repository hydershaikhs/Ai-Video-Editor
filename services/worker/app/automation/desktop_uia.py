from __future__ import annotations

import ctypes
import ctypes.wintypes
import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

from ..errors import WorkerError


APP_ALLOWLIST: dict[str, dict[str, Any]] = {
    "premiere_pro": {
        "label": "Adobe Premiere Pro",
        "candidates": [
            r"D:\Software Install\adobe premiere pro\Adobe Premiere Pro CC 2019\Adobe Premiere Pro.exe",
            r"C:\Program Files\Adobe\Adobe Premiere Pro 2024\Adobe Premiere Pro.exe",
            r"C:\Program Files\Adobe\Adobe Premiere Pro 2023\Adobe Premiere Pro.exe",
            r"C:\Program Files\Adobe\Adobe Premiere Pro CC 2019\Adobe Premiere Pro.exe",
        ],
    },
    "chrome": {
        "label": "Google Chrome",
        "which": "chrome",
        "candidates": [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ],
    },
    "ms_word": {
        "label": "Microsoft Word",
        "which": "winword",
        "candidates": [
            r"D:\Software Install\ms\Office15\WINWORD.EXE",
            r"C:\Program Files\Microsoft Office\root\Office16\WINWORD.EXE",
            r"C:\Program Files (x86)\Microsoft Office\root\Office16\WINWORD.EXE",
            r"C:\Program Files\Microsoft Office\Office15\WINWORD.EXE",
        ],
    },
    "ms_excel": {
        "label": "Microsoft Excel",
        "which": "excel",
        "candidates": [
            r"D:\Software Install\ms\Office15\EXCEL.EXE",
            r"C:\Program Files\Microsoft Office\root\Office16\EXCEL.EXE",
            r"C:\Program Files (x86)\Microsoft Office\root\Office16\EXCEL.EXE",
            r"C:\Program Files\Microsoft Office\Office15\EXCEL.EXE",
        ],
    },
    "ms_powerpoint": {
        "label": "Microsoft PowerPoint",
        "which": "powerpnt",
        "candidates": [
            r"D:\Software Install\ms\Office15\POWERPNT.EXE",
            r"C:\Program Files\Microsoft Office\root\Office16\POWERPNT.EXE",
            r"C:\Program Files (x86)\Microsoft Office\root\Office16\POWERPNT.EXE",
            r"C:\Program Files\Microsoft Office\Office15\POWERPNT.EXE",
        ],
    },
    "whatsapp": {
        "label": "WhatsApp Desktop",
        "uwp_aumid": "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App",
        "candidates": [],
    },
    "explorer": {
        "label": "Windows Explorer",
        "which": "explorer",
        "candidates": [r"C:\Windows\explorer.exe"],
    },
    "blender": {
        "label": "Blender 3D (Optional)",
        "which": "blender",
        "candidates": [
            r"D:\Antigravity Folder\.tools\blender\blender.exe",
            r"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe",
        ],
    },
}


def resolve_app_executable(app_id: str) -> Path | None:
    entry = APP_ALLOWLIST.get(app_id)
    if not entry:
        return None
    which_name = entry.get("which")
    if which_name:
        found = shutil.which(which_name)
        if found:
            return Path(found)
    for raw in entry.get("candidates", []):
        p = Path(raw)
        if p.exists():
            return p
    if entry.get("uwp_aumid"):
        # Check Store UWP package folder existence via LocalAppData Packages
        pkg_root = Path.home() / "AppData" / "Local" / "Packages"
        family_prefix = str(entry["uwp_aumid"]).split("!", 1)[0]
        if pkg_root.exists() and any(p.name.startswith(family_prefix.split("_")[0]) for p in pkg_root.iterdir() if p.is_dir()):
            return Path(f"shell:AppsFolder\\{entry['uwp_aumid']}")
    return None


def discover_apps() -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for app_id, entry in APP_ALLOWLIST.items():
        exe = resolve_app_executable(app_id)
        result.append(
            {
                "id": app_id,
                "label": entry["label"],
                "installed": exe is not None,
                "executable_path": str(exe) if exe else None,
            }
        )
    return result


def list_visible_windows(limit: int = 40) -> list[dict[str, Any]]:
    """Enumerates visible top-level Windows windows in <5ms using user32 EnumWindows."""
    user32 = ctypes.windll.user32
    windows: list[dict[str, Any]] = []

    EnumWindowsProc = ctypes.WINFUNCTYPE(
        ctypes.wintypes.BOOL,
        ctypes.wintypes.HWND,
        ctypes.wintypes.LPARAM,
    )

    def _callback(hwnd: int, _lparam: int) -> bool:
        if len(windows) >= limit:
            return False
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title:
            return True

        cls_buf = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(hwnd, cls_buf, 128)
        pid = ctypes.wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        windows.append(
            {
                "title": title[:160],
                "class_name": cls_buf.value[:80],
                "pid": int(pid.value),
            }
        )
        return True

    user32.EnumWindows(EnumWindowsProc(_callback), 0)
    return windows


def launch_allowlisted_app(app_id: str, target_path: Path | None = None) -> dict[str, Any]:
    if app_id not in APP_ALLOWLIST:
        raise WorkerError(
            "APP_NOT_ALLOWLISTED",
            f"Application '{app_id}' is not in the permitted app allowlist.",
            status_code=403,
        )
    exe = resolve_app_executable(app_id)
    if not exe:
        raise WorkerError(
            "APP_NOT_INSTALLED",
            f"Application '{APP_ALLOWLIST[app_id]['label']}' was not found on this PC.",
            status_code=404,
        )

    uwp_aumid = APP_ALLOWLIST[app_id].get("uwp_aumid")
    if uwp_aumid:
        args = ["explorer.exe", f"shell:AppsFolder\\{uwp_aumid}"]
    else:
        args = [str(exe)]
        if target_path is not None:
            args.append(str(target_path))

    proc = subprocess.Popen(
        args,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
    )
    return {
        "app_id": app_id,
        "executable_path": str(exe),
        "pid": proc.pid,
        "launched": True,
    }


def focus_window_by_title(title_substring: str) -> dict[str, Any]:
    needle = (title_substring or "").strip().lower()
    if not needle:
        raise WorkerError("INVALID_WINDOW_QUERY", "Window title substring is required.", status_code=400)

    try:
        from pywinauto import Desktop
    except Exception as exc:
        raise WorkerError("UIA_UNAVAILABLE", f"pywinauto unavailable: {exc}", status_code=500) from exc

    for win in Desktop(backend="uia").windows():
        try:
            title = (win.window_text() or "").strip()
            if needle in title.lower():
                win.set_focus()
                return {"focused": True, "title": title}
        except Exception:
            continue
    raise WorkerError("WINDOW_NOT_FOUND", f"No open window matched '{title_substring}'.", status_code=404)


def probe_media_file(file_path: Path) -> dict[str, Any]:
    ffprobe = shutil.which("ffprobe") or r"D:\Antigravity Folder\.tools\ffmpeg\bin\ffprobe.exe"
    if not Path(ffprobe).exists() and not shutil.which("ffprobe"):
        raise WorkerError("FFPROBE_MISSING", "ffprobe executable was not found.", status_code=503)

    proc = subprocess.run(
        [
            str(ffprobe),
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(file_path),
        ],
        capture_output=True,
        text=True,
        timeout=20,
    )
    if proc.returncode != 0:
        raise WorkerError(
            "FFPROBE_FAILED",
            f"ffprobe failed on '{file_path.name}': {proc.stderr[:300]}",
            status_code=400,
        )
    data = json.loads(proc.stdout or "{}")
    fmt = data.get("format", {})
    streams = [
        {
            "codec_type": s.get("codec_type"),
            "codec_name": s.get("codec_name"),
            "width": s.get("width"),
            "height": s.get("height"),
            "sample_rate": s.get("sample_rate"),
            "channels": s.get("channels"),
        }
        for s in data.get("streams", [])
    ]
    return {
        "filename": file_path.name,
        "format_name": fmt.get("format_name"),
        "duration_seconds": float(fmt["duration"]) if fmt.get("duration") else None,
        "size_bytes": int(fmt["size"]) if fmt.get("size") else file_path.stat().st_size,
        "streams": streams,
    }

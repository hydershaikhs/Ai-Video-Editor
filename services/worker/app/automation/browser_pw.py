from __future__ import annotations

import hashlib
import ipaddress
import re
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from ..config import Settings
from ..errors import WorkerError

CHROME_CANDIDATES = [
    Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    Path(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
]

BLOCKED_GATE_PATTERNS = [
    re.compile(r"verify you are human", re.I),
    re.compile(r"cloudflare.*turnstile", re.I),
    re.compile(r"g-recaptcha|hcaptcha", re.I),
]

DOWNLOAD_EXT_ALLOWLIST = {
    ".mp4", ".mov", ".webm", ".wav", ".mp3", ".png", ".jpg", ".jpeg", ".webp", ".srt", ".txt", ".pdf", ".json",
}


def validate_safe_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise WorkerError("UNSAFE_URL_SCHEME", "Only http:// and https:// URLs are permitted.", status_code=400)
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise WorkerError("INVALID_URL", "URL must contain a valid hostname.", status_code=400)
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_link_local:
            raise WorkerError("BLOCKED_HOST", "Link-local metadata addresses are blocked.", status_code=403)
    except ValueError:
        pass
    return url


def _find_chrome_executable() -> str | None:
    for p in CHROME_CANDIDATES:
        if p.exists():
            return str(p)
    return None


async def browser_inspect_page(
    url: str,
    settings: Settings,
    headless: bool = True,
) -> dict[str, Any]:
    safe_url = validate_safe_url(url)
    try:
        from playwright.async_api import async_playwright
    except Exception as exc:
        raise WorkerError("PLAYWRIGHT_UNAVAILABLE", f"Playwright unavailable: {exc}", status_code=500) from exc

    screenshots_dir = settings.data_dir / "screenshots"
    screenshots_dir.mkdir(parents=True, exist_ok=True)
    shot_name = f"shot_{uuid.uuid4().hex[:10]}.png"
    shot_path = screenshots_dir / shot_name

    chrome_exe = _find_chrome_executable()
    launch_kwargs: dict[str, Any] = {"headless": headless}
    if chrome_exe:
        launch_kwargs["executable_path"] = chrome_exe

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(**launch_kwargs)
        try:
            context = await browser.new_context(viewport={"width": 1280, "height": 800})
            page = await context.new_page()
            response = await page.goto(safe_url, wait_until="domcontentloaded", timeout=20_000)
            await page.wait_for_timeout(800)
            title = await page.title()
            final_url = page.url
            text_content = await page.evaluate("() => (document.body?.innerText || '').slice(0, 4000)")
            await page.screenshot(path=str(shot_path), full_page=False)
        finally:
            await browser.close()

    gate_detected = any(pat.search(text_content or "") for pat in BLOCKED_GATE_PATTERNS)
    return {
        "requested_url": safe_url,
        "final_url": final_url,
        "status_code": response.status if response else None,
        "title": title,
        "handoff_required": gate_detected,
        "handoff_reason": (
            "Anti-bot / human-verification gate detected; pausing for manual user action."
            if gate_detected
            else None
        ),
        "text_excerpt": (text_content or "")[:2000],
        "screenshot_filename": shot_name,
        "screenshot_path": str(shot_path),
    }


async def download_authorized_asset(
    url: str,
    workspace_root: Path,
    filename: str | None = None,
    max_bytes: int = 50 * 1024 * 1024,
) -> dict[str, Any]:
    safe_url = validate_safe_url(url)
    parsed = urlparse(safe_url)
    raw_name = Path(filename or Path(parsed.path).name or "download.bin").name
    ext = Path(raw_name).suffix.lower()
    if ext not in DOWNLOAD_EXT_ALLOWLIST:
        raise WorkerError(
            "UNSUPPORTED_DOWNLOAD_TYPE",
            f"Extension '{ext or '(none)'}' is not permitted for automated download.",
            status_code=400,
        )

    downloads_dir = (workspace_root / "downloads").resolve()
    downloads_dir.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", raw_name)
    dest = (downloads_dir / safe_name).resolve()
    if downloads_dir not in dest.parents:
        raise WorkerError("INVALID_PATH", "Invalid download target path.", status_code=400)

    hasher = hashlib.sha256()
    total = 0
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        async with client.stream("GET", safe_url) as res:
            if res.status_code >= 400:
                raise WorkerError(
                    "DOWNLOAD_FAILED",
                    f"Remote server returned HTTP {res.status_code}.",
                    status_code=502,
                )
            with dest.open("wb") as f:
                async for chunk in res.aiter_bytes(65536):
                    total += len(chunk)
                    if total > max_bytes:
                        f.close()
                        dest.unlink(missing_ok=True)
                        raise WorkerError(
                            "DOWNLOAD_TOO_LARGE",
                            f"Download exceeded {max_bytes} bytes limit.",
                            status_code=413,
                        )
                    hasher.update(chunk)
                    f.write(chunk)

    return {
        "relative_path": dest.relative_to(workspace_root).as_posix(),
        "size_bytes": total,
        "sha256": hasher.hexdigest(),
    }

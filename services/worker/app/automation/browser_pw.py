from __future__ import annotations

import hashlib
import ipaddress
import re
import time
import urllib.parse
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


async def browser_analyze_website(
    url: str,
    settings: Settings,
    headless: bool = True,
) -> dict[str, Any]:
    """Deep website analysis in Google Chrome / Playwright: SEO metadata, headings, links, images, speed, and screenshot."""
    safe_url = validate_safe_url(url)
    try:
        from playwright.async_api import async_playwright
    except Exception as exc:
        raise WorkerError("PLAYWRIGHT_UNAVAILABLE", f"Playwright unavailable: {exc}", status_code=500) from exc

    screenshots_dir = settings.data_dir / "screenshots"
    screenshots_dir.mkdir(parents=True, exist_ok=True)
    shot_name = f"site_analysis_{uuid.uuid4().hex[:10]}.png"
    shot_path = screenshots_dir / shot_name

    chrome_exe = _find_chrome_executable()
    launch_kwargs: dict[str, Any] = {"headless": headless}
    if chrome_exe:
        launch_kwargs["executable_path"] = chrome_exe

    t0 = time.perf_counter()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(**launch_kwargs)
        try:
            context = await browser.new_context(viewport={"width": 1366, "height": 840})
            page = await context.new_page()
            response = await page.goto(safe_url, wait_until="domcontentloaded", timeout=25_000)
            await page.wait_for_timeout(1000)
            load_ms = int((time.perf_counter() - t0) * 1000)
            title = await page.title()
            final_url = page.url
            audit = await page.evaluate(
                """() => {
                  const getMeta = (name) =>
                    document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ||
                    document.querySelector(`meta[property="${name}"]`)?.getAttribute('content') || '';
                  const h1 = Array.from(document.querySelectorAll('h1')).map(el => el.innerText.trim()).filter(Boolean).slice(0, 10);
                  const h2 = Array.from(document.querySelectorAll('h2')).map(el => el.innerText.trim()).filter(Boolean).slice(0, 15);
                  const h3 = Array.from(document.querySelectorAll('h3')).map(el => el.innerText.trim()).filter(Boolean).slice(0, 15);
                  const anchors = Array.from(document.querySelectorAll('a[href]'));
                  const host = location.hostname;
                  let internalLinks = 0;
                  let externalLinks = 0;
                  const sampleLinks = [];
                  for (const a of anchors) {
                    const href = a.href || '';
                    try {
                      const u = new URL(href);
                      if (u.hostname === host) internalLinks++;
                      else if (u.protocol.startsWith('http')) externalLinks++;
                    } catch {}
                    if (sampleLinks.length < 15 && a.innerText.trim()) {
                      sampleLinks.push({ text: a.innerText.trim().slice(0, 80), href });
                    }
                  }
                  const imgs = Array.from(document.querySelectorAll('img'));
                  const missingAlt = imgs.filter(i => !(i.getAttribute('alt') || '').trim()).length;
                  const bodyText = (document.body?.innerText || '').trim();
                  const words = bodyText ? bodyText.split(/\\s+/).length : 0;
                  return {
                    meta_description: getMeta('description'),
                    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '',
                    og_title: getMeta('og:title'),
                    og_description: getMeta('og:description'),
                    headings: { h1, h2, h3 },
                    word_count: words,
                    internal_links: internalLinks,
                    external_links: externalLinks,
                    image_count: imgs.length,
                    images_missing_alt: missingAlt,
                    script_count: document.querySelectorAll('script').length,
                    sample_links: sampleLinks,
                    text_excerpt: bodyText.slice(0, 6000),
                  };
                }"""
            )
            await page.screenshot(path=str(shot_path), full_page=False)
        finally:
            await browser.close()

    gate_detected = any(pat.search(audit.get("text_excerpt", "")) for pat in BLOCKED_GATE_PATTERNS)
    return {
        "requested_url": safe_url,
        "final_url": final_url,
        "status_code": response.status if response else None,
        "load_time_ms": load_ms,
        "title": title,
        "handoff_required": gate_detected,
        "analysis": audit,
        "screenshot_filename": shot_name,
        "screenshot_path": str(shot_path),
    }


def open_whatsapp_web_draft(
    message: str = "",
    phone_number: str = "",
) -> dict[str, Any]:
    """Safely opens WhatsApp Web in local Chrome with an optional pre-filled message draft (user reviews and sends manually)."""
    import subprocess

    clean_phone = re.sub(r"[^0-9]", "", phone_number or "")
    encoded_msg = urllib.parse.quote(message or "")
    if clean_phone:
        target_url = f"https://web.whatsapp.com/send?phone={clean_phone}&text={encoded_msg}"
    elif encoded_msg:
        target_url = f"https://web.whatsapp.com/send?text={encoded_msg}"
    else:
        target_url = "https://web.whatsapp.com"

    chrome_exe = _find_chrome_executable()
    if chrome_exe:
        proc = subprocess.Popen(
            [chrome_exe, "--new-window", target_url],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
        )
        return {
            "opened": True,
            "launcher": "chrome",
            "pid": proc.pid,
            "url": target_url,
            "note": "WhatsApp Web opened in Chrome for user review; press Send manually inside WhatsApp.",
        }

    # Fallback to Windows URL protocol handler via explorer
    proc = subprocess.Popen(
        ["explorer.exe", target_url],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
    )
    return {
        "opened": True,
        "launcher": "explorer_default_browser",
        "pid": proc.pid,
        "url": target_url,
        "note": "WhatsApp Web opened in default browser for user review.",
    }

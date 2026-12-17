from __future__ import annotations

import html
import json
import math
import subprocess
import uuid
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from ..config import Settings
from ..errors import WorkerError
from ..media.transcription import resolve_ffmpeg


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    clean = (hex_color or "#38bdf8").strip().lstrip("#")
    if len(clean) == 6:
        try:
            return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16))
        except ValueError:
            pass
    return (56, 189, 248)


def _render_view3_frame_pil(
    width: int,
    height: int,
    headline: str,
    subtitle: str,
    style: str,
    accent: tuple[int, int, int],
    t_norm: float,
) -> Image.Image:
    """Renders a 3D-projected motion frame with perspective rings, depth particles, and kinetic typography."""
    img = Image.new("RGBA", (width, height), (9, 11, 16, 255))
    draw = ImageDraw.Draw(img, "RGBA")

    cx, cy = width // 2, height // 2
    r, g, b = accent
    ease = 1.0 - pow(1.0 - min(1.0, max(0.0, t_norm)), 3)
    angle = t_norm * math.pi * 2.0

    # Ambient studio glow halo behind 3D stage
    for step in range(5, 0, -1):
        rad_x = 180 + step * 55
        rad_y = 95 + step * 30
        alpha = max(6, 30 - step * 4)
        draw.ellipse(
            [cx - rad_x, cy - rad_y, cx + rad_x, cy + rad_y],
            fill=(r, g, b, alpha),
        )

    # 3D perspective particle starfield rotating in depth
    for idx in range(42):
        depth = 0.4 + ((idx * 17) % 10) / 10.0
        orbit_a = angle * 0.45 + idx * 0.72
        px = int(cx + math.cos(orbit_a) * (240 + idx * 8) * depth)
        py = int(cy + math.sin(orbit_a * 0.8) * (135 + (idx % 7) * 22) * depth)
        rad = max(2, int(4 * depth))
        draw.ellipse([px - rad, py - rad, px + rad, py + rad], fill=(r, g, b, int(110 * depth)))

    # 3D tilted orbital wireframe rings
    tilt = 0.38 + 0.14 * math.sin(angle)
    for ring_idx, radius in enumerate((260, 325)):
        rx = radius
        ry = max(36, int(radius * tilt))
        offset_y = int(math.cos(angle + ring_idx) * 14)
        ring_col = (129, 140, 248, 130) if ring_idx else (r, g, b, 175)
        draw.ellipse(
            [cx - rx, cy - ry + offset_y, cx + rx, cy + ry + offset_y],
            outline=ring_col,
            width=3,
        )

    # Optional infographic animated bars for 3d_infographic_stage / animated_chart
    if style in {"3d_infographic_stage", "animated_chart"}:
        bars = [0.55, 0.82, 0.96, 0.74]
        bar_w = 56
        gap = 34
        start_x = cx - ((len(bars) * bar_w + (len(bars) - 1) * gap) // 2)
        base_y = cy + 165
        for bi, val in enumerate(bars):
            bh = int(140 * val * min(1.0, ease * 1.15))
            bx = start_x + bi * (bar_w + gap)
            draw.rounded_rectangle(
                [bx, base_y - bh, bx + bar_w, base_y],
                radius=8,
                fill=(r, g, b, 210),
                outline=(255, 255, 255, 90),
                width=2,
            )

    # Extruded glassmorphic 3D typography card
    card_w = int(width * (0.58 + 0.12 * ease))
    card_h = 170
    slide_y = int((1.0 - ease) * 44)
    draw.rounded_rectangle(
        [cx - card_w // 2, cy - card_h // 2 + slide_y, cx + card_w // 2, cy + card_h // 2 + slide_y],
        radius=18,
        fill=(15, 23, 42, 215),
        outline=(r, g, b, 220),
        width=3,
    )

    try:
        font_lg = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 48)
        font_sm = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 22)
    except Exception:
        font_lg = ImageFont.load_default()
        font_sm = ImageFont.load_default()

    head_txt = (headline or "HYDER VIEW3 STUDIO")[:42]
    draw.text((cx, cy - 16 + slide_y), head_txt, fill=(248, 250, 252, 255), anchor="mm", font=font_lg)
    if subtitle:
        draw.text((cx, cy + 34 + slide_y), subtitle[:64], fill=(r, g, b, 235), anchor="mm", font=font_sm)

    return img


def build_view3_html_scene(
    headline: str,
    subtitle: str,
    style: str,
    accent_hex: str,
) -> str:
    """Self-contained interactive WebGL/CSS-3D + GSAP-style scene HTML document (zero Blender)."""
    safe_head = html.escape(headline or "HYDER VIEW3 STUDIO")
    safe_sub = html.escape(subtitle or "View3 WebGL + Remotion Motion Engine")
    safe_accent = html.escape(accent_hex or "#38bdf8")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>{safe_head}</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{ background: #090b10; color: #f8fafc; font-family: 'Segoe UI', sans-serif; overflow: hidden; display: grid; place-items: center; height: 100vh; perspective: 1100px; }}
  .stage {{ position: relative; width: 920px; height: 420px; transform-style: preserve-3d; display: grid; place-items: center; animation: float3d 5s ease-in-out infinite alternate; }}
  .ring {{ position: absolute; width: 460px; height: 460px; border: 3px solid {safe_accent}; border-radius: 50%; opacity: 0.45; transform: rotateX(70deg) rotateZ(0deg); animation: spin 9s linear infinite; }}
  .card {{ padding: 36px 56px; border-radius: 20px; background: rgba(15, 23, 42, 0.86); border: 2px solid {safe_accent}; box-shadow: 0 24px 60px rgba(0,0,0,0.65); text-align: center; transform: translateZ(48px); }}
  h1 {{ font-size: 52px; font-weight: 800; letter-spacing: 0.03em; }}
  p {{ margin-top: 10px; font-size: 20px; color: {safe_accent}; }}
  @keyframes float3d {{ from {{ transform: rotateY(-8deg) rotateX(4deg); }} to {{ transform: rotateY(8deg) rotateX(-4deg); }} }}
  @keyframes spin {{ from {{ transform: rotateX(70deg) rotateZ(0deg); }} to {{ transform: rotateX(70deg) rotateZ(360deg); }} }}
</style>
</head>
<body data-style="{html.escape(style)}">
  <div class="stage">
    <div class="ring"></div>
    <div class="card"><h1>{safe_head}</h1><p>{safe_sub}</p></div>
  </div>
</body>
</html>"""


class MotionGraphicsService:
    """Blender-free View3 WebGL/3D Projection + Remotion + FFmpeg motion graphics engine."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def render_view3_scene(
        self,
        headline: str,
        subtitle: str = "View3 Motion Engine",
        duration_seconds: float = 2.5,
        fps: int = 24,
        style: str = "kinetic_typography",
        accent_hex: str = "#38bdf8",
    ) -> dict[str, Any]:
        ffmpeg = resolve_ffmpeg()
        job_id = f"view3_{uuid.uuid4().hex[:10]}"
        out_dir = self.settings.data_dir / "motion_graphics" / job_id
        frames_dir = out_dir / "frames"
        frames_dir.mkdir(parents=True, exist_ok=True)

        total_frames = max(12, min(240, int(duration_seconds * fps)))
        accent_rgb = _hex_to_rgb(accent_hex)

        html_path = out_dir / "scene.html"
        html_path.write_text(
            build_view3_html_scene(headline=headline, subtitle=subtitle, style=style, accent_hex=accent_hex),
            encoding="utf-8",
        )

        rendered_frames: list[Path] = []
        for idx in range(total_frames):
            t_norm = idx / max(1, total_frames - 1)
            frame_img = _render_view3_frame_pil(
                width=1280,
                height=720,
                headline=headline,
                subtitle=subtitle,
                style=style,
                accent=accent_rgb,
                t_norm=t_norm,
            )
            fpath = frames_dir / f"frame_{idx + 1:04d}.png"
            frame_img.convert("RGB").save(str(fpath), format="PNG")
            rendered_frames.append(fpath)

        mp4_path = out_dir / "view3_motion.mp4"
        pattern = (frames_dir / "frame_%04d.png").as_posix()
        proc = subprocess.run(
            [
                ffmpeg,
                "-y",
                "-framerate",
                str(fps),
                "-i",
                pattern,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(mp4_path),
            ],
            capture_output=True,
            text=True,
            timeout=120,
        )
        if proc.returncode != 0 or not mp4_path.exists():
            raise WorkerError(
                "VIEW3_ENCODE_FAILED",
                f"View3 FFmpeg encode failed: {proc.stderr[-350:]}",
                status_code=500,
            )

        return {
            "job_id": job_id,
            "engine": "view3_webgl_remotion",
            "html_path": str(html_path),
            "frames_dir": str(frames_dir),
            "video_path": str(mp4_path),
            "frame_count": len(rendered_frames),
            "fps": fps,
            "preview_frame": str(rendered_frames[len(rendered_frames) // 2]),
        }

    def build_remotion_brief(
        self,
        title: str,
        subtitle: str = "",
        style_mode: str = "kinetic_typography",
        accent_color: str = "#38bdf8",
        duration_seconds: float = 4.0,
    ) -> dict[str, Any]:
        job_id = f"rem_{uuid.uuid4().hex[:10]}"
        out_dir = self.settings.data_dir / "motion_graphics" / job_id
        out_dir.mkdir(parents=True, exist_ok=True)
        props = {
            "title": title,
            "subtitle": subtitle,
            "styleMode": style_mode,
            "accentColor": accent_color,
            "durationFrames": max(30, int(duration_seconds * 30)),
            "fps": 30,
        }
        props_path = out_dir / "remotion_props.json"
        props_path.write_text(json.dumps(props, indent=2), encoding="utf-8")
        return {"job_id": job_id, "props_path": str(props_path), "props": props}

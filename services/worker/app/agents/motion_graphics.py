from __future__ import annotations

import json
import math
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any

from ..config import Settings
from ..errors import WorkerError

BLENDER_FALLBACK = Path(r"D:\Antigravity Folder\.tools\blender\blender.exe")


def resolve_blender() -> str:
    found = shutil.which("blender")
    if found:
        return found
    if BLENDER_FALLBACK.exists():
        return str(BLENDER_FALLBACK)
    raise WorkerError("BLENDER_MISSING", "Blender executable not found.", status_code=503)


def build_blender_python_script(
    headline: str,
    output_dir: Path,
    duration_frames: int = 72,
    fps: int = 24,
    accent_rgb: tuple[float, float, float] = (0.22, 0.74, 0.97),
    camera_orbit_deg: float = 18.0,
    style: str = "3d_typography",
) -> str:
    """Generates an actual renderable Blender 4.2 bpy Python script with 3D geometry, lighting, and camera motion."""
    safe_text = headline.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")[:48]
    out_pattern = (output_dir / "frame_").as_posix()
    rad = math.radians(camera_orbit_deg)
    return f'''import bpy
import math

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.fps = {fps}
scene.frame_start = 1
scene.frame_end = {duration_frames}
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = "{out_pattern}"

# World background (subtle studio dark)
world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs[0].default_value = (0.03, 0.04, 0.07, 1.0)
    bg.inputs[1].default_value = 0.4

# 3D Extruded Typography
bpy.ops.object.text_add(location=(0, 0, 0))
txt_obj = bpy.context.active_object
txt_obj.data.body = "{safe_text}"
txt_obj.data.align_x = "CENTER"
txt_obj.data.align_y = "CENTER"
txt_obj.data.extrude = 0.14
txt_obj.data.bevel_depth = 0.02
txt_obj.rotation_euler = (math.radians(90), 0, 0)

mat = bpy.data.materials.new(name="AccentMat")
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
if bsdf:
    bsdf.inputs["Base Color"].default_value = ({accent_rgb[0]}, {accent_rgb[1]}, {accent_rgb[2]}, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.65
    bsdf.inputs["Roughness"].default_value = 0.25
txt_obj.data.materials.append(mat)

# Accent geometric frame / stage ring
if "{style}" == "3d_infographic_stage":
    bpy.ops.mesh.primitive_torus_add(major_radius=2.6, minor_radius=0.05, location=(0, 0.3, 0))
    ring = bpy.context.active_object
    ring.rotation_euler = (math.radians(90), 0, 0)
    ring.data.materials.append(mat)

# Animate subtle 3D scale & rotation entrance
txt_obj.scale = (0.6, 0.6, 0.6)
txt_obj.keyframe_insert(data_path="scale", frame=1)
txt_obj.scale = (1.0, 1.0, 1.0)
txt_obj.keyframe_insert(data_path="scale", frame=min(24, {duration_frames}))

# 3-Point Studio Lighting
bpy.ops.object.light_add(type="AREA", location=(3.5, -4.5, 3.0))
key_light = bpy.context.active_object
key_light.data.energy = 350.0
key_light.data.size = 2.5

bpy.ops.object.light_add(type="AREA", location=(-3.5, -3.5, 1.5))
fill_light = bpy.context.active_object
fill_light.data.energy = 140.0
fill_light.data.color = (0.6, 0.8, 1.0)

# Animated 3D Camera
bpy.ops.object.camera_add(location=(0.0, -5.5, 0.4))
cam = bpy.context.active_object
scene.camera = cam
cam.rotation_euler = (math.radians(86), 0, 0)
cam.keyframe_insert(data_path="location", frame=1)
cam.keyframe_insert(data_path="rotation_euler", frame=1)

cam.location = (math.sin({rad:.4f}) * 5.2, -math.cos({rad:.4f}) * 5.2, 0.65)
cam.rotation_euler = (math.radians(84), 0, {rad:.4f})
cam.keyframe_insert(data_path="location", frame={duration_frames})
cam.keyframe_insert(data_path="rotation_euler", frame={duration_frames})

bpy.ops.render.render(animation=True)
'''


class MotionGraphicsService:
    """Generates scene-driven Blender 3D renders and Remotion motion-brief compositions."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def render_blender_3d_scene(
        self,
        headline: str,
        duration_seconds: float = 2.5,
        fps: int = 24,
        style: str = "3d_typography",
        accent_hex: str = "#38bdf8",
    ) -> dict[str, Any]:
        blender = resolve_blender()
        job_id = f"mfx3d_{uuid.uuid4().hex[:10]}"
        out_dir = self.settings.data_dir / "motion_graphics" / job_id
        frames_dir = out_dir / "frames"
        frames_dir.mkdir(parents=True, exist_ok=True)

        clean_hex = accent_hex.lstrip("#")
        rgb = (0.22, 0.74, 0.97)
        if len(clean_hex) == 6:
            rgb = (
                round(int(clean_hex[0:2], 16) / 255.0, 3),
                round(int(clean_hex[2:4], 16) / 255.0, 3),
                round(int(clean_hex[4:6], 16) / 255.0, 3),
            )

        total_frames = max(12, min(240, int(duration_seconds * fps)))
        script_text = build_blender_python_script(
            headline=headline,
            output_dir=frames_dir,
            duration_frames=total_frames,
            fps=fps,
            accent_rgb=rgb,
            style=style,
        )
        script_path = out_dir / "scene.py"
        script_path.write_text(script_text, encoding="utf-8")

        proc = subprocess.run(
            [blender, "-b", "-P", str(script_path)],
            capture_output=True,
            text=True,
            timeout=240,
        )
        rendered_frames = sorted(frames_dir.glob("frame_*.png"))
        if proc.returncode != 0 or not rendered_frames:
            raise WorkerError(
                "BLENDER_RENDER_FAILED",
                f"Blender 3D render failed: {(proc.stderr or proc.stdout)[-400:]}",
                status_code=500,
            )

        return {
            "job_id": job_id,
            "engine": "blender_eevee_next",
            "script_path": str(script_path),
            "frames_dir": str(frames_dir),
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

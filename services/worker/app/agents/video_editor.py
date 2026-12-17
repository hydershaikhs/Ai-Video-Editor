from __future__ import annotations

import html
import subprocess
from pathlib import Path
from typing import Any

from ..automation.desktop_uia import probe_media_file
from ..config import Settings
from ..db.studio_store import StudioStore
from ..errors import NotFoundError, WorkerError
from ..media.transcription import resolve_ffmpeg


def _sec_to_ass_time(seconds: float) -> str:
    s = max(0.0, seconds)
    h = int(s // 3600)
    m = int((s % 3600) // 60)
    rem = s % 60.0
    return f"{h}:{m:02d}:{rem:05.2f}"


def build_ass_subtitles(
    scenes: list[dict[str, Any]],
    transcript_segments: list[dict[str, Any]] | None = None,
    caption_style: str = "kinetic_highlight",
    caption_position: str = "bottom",
) -> str:
    align_map = {"bottom": 2, "center_safe": 5, "top": 8}
    alignment = align_map.get(caption_position, 2)
    margin_v = 72 if caption_position == "bottom" else (68 if caption_position == "top" else 24)
    font_size = 60 if caption_style in ("bold_hook", "roman_urdu_creator") else 54
    primary = "&H00FFFFFF"
    secondary = "&H0038BDF8" if caption_style == "kinetic_highlight" else "&H0000D4FF"
    outline_col = "&H00090B10"

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        "PlayResX: 1920\n"
        "PlayResY: 1080\n"
        "WrapStyle: 0\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,Segoe UI,{font_size},{primary},{secondary},{outline_col},&H80000000,1,0,0,0,100,100,0,0,1,3,1,{alignment},72,72,{margin_v},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )
    events: list[str] = []
    if transcript_segments:
        for seg in transcript_segments:
            words = seg.get("words") or []
            if caption_style == "kinetic_highlight" and words:
                karaoke_parts: list[str] = []
                for w in words:
                    w_txt = str(w.get("word", "")).strip()
                    if not w_txt:
                        continue
                    dur_cs = max(8, int((float(w.get("end", 0)) - float(w.get("start", 0))) * 100))
                    karaoke_parts.append(f"{{\\k{dur_cs}}}{w_txt}")
                line_txt = " ".join(karaoke_parts).strip()
            else:
                line_txt = str(seg.get("text", "")).replace("\n", " ").strip()
            if not line_txt:
                continue
            events.append(
                f"Dialogue: 0,{_sec_to_ass_time(float(seg['start']))},{_sec_to_ass_time(float(seg['end']))},Default,,0,0,0,,{line_txt}"
            )
    else:
        for sc in scenes:
            txt = str(sc.get("on_screen_text") or sc.get("dialogue") or "").replace("\n", " ").strip()
            if not txt:
                continue
            events.append(
                f"Dialogue: 0,{_sec_to_ass_time(float(sc['start_time']))},{_sec_to_ass_time(float(sc['end_time']))},Default,,0,0,0,,{txt}"
            )
    return header + "\n".join(events) + "\n"


def _encode_segment(
    ffmpeg: str,
    src_path: Path,
    start: float,
    duration: float,
    out_path: Path,
    zoom_factor: float = 1.0,
    has_audio: bool = True,
    transition: str = "cut",
    color_grade: str = "cinematic",
) -> None:
    z = max(1.0, min(1.35, float(zoom_factor)))
    grade_filters = {
        "cinematic": "eq=contrast=1.06:saturation=1.08:brightness=0.01",
        "warm": "eq=contrast=1.04:saturation=1.10,colorbalance=rs=0.04:bs=-0.03",
        "crisp": "eq=contrast=1.08:saturation=1.05,unsharp=5:5:0.45:5:5:0.0",
        "natural": "eq=contrast=1.02:saturation=1.02",
    }
    grade = grade_filters.get(color_grade, grade_filters["cinematic"])

    fade_parts: list[str] = []
    t_lower = (transition or "cut").lower()
    if any(k in t_lower for k in ("fade", "dip", "dissolve")) and duration >= 0.9:
        fade_parts.append("fade=t=in:st=0:d=0.22")
        fade_parts.append(f"fade=t=out:st={max(0.1, duration - 0.22):.2f}:d=0.22")
    fade_chain = f",{','.join(fade_parts)}" if fade_parts else ""

    if z > 1.02:
        # Dynamic punch-in crop centered on frame, scaled cleanly to 1280x720
        vf = (
            f"scale=1280:720:force_original_aspect_ratio=decrease,"
            f"pad=1280:720:(ow-iw)/2:(oh-ih)/2,"
            f"crop=iw/{z}:ih/{z}:(iw-iw/{z})/2:(ih-ih/{z})/2,"
            f"scale=1280:720,{grade}{fade_chain},format=yuv420p"
        )
    else:
        vf = f"scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,{grade}{fade_chain},format=yuv420p"

    base_args = [ffmpeg, "-y", "-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", str(src_path)]
    if not has_audio:
        base_args += ["-f", "lavfi", "-t", f"{duration:.3f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]

    cmd = [
        *base_args,
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-shortest",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
    if proc.returncode != 0:
        raise WorkerError("FFMPEG_SEGMENT_FAILED", proc.stderr[-400:], status_code=500)


class VideoEditingService:
    """Storyboard-gated local FFmpeg rendering pipeline with chunked scenes, B-roll, music ducking, and subtitles."""

    def __init__(self, store: StudioStore, settings: Settings) -> None:
        self.store = store
        self.settings = settings

    def render_from_storyboard(
        self,
        storyboard_id: str,
        source_video_path: Path,
        music_path: Path | None = None,
        music_volume: float = 0.18,
        color_grade: str = "cinematic",
        caption_style: str = "kinetic_highlight",
        caption_position: str = "bottom",
        sfx_path: Path | None = None,
    ) -> dict[str, Any]:
        sb = self.store.get_storyboard(storyboard_id)
        if not sb:
            raise NotFoundError(f"Storyboard '{storyboard_id}' not found.")
        if not sb["approved"] and not sb["automatic_mode"]:
            raise WorkerError(
                "STORYBOARD_NOT_APPROVED",
                "Storyboard must be explicitly approved before rendering (unless automatic_mode is enabled).",
                status_code=409,
            )
        if not source_video_path.exists():
            raise NotFoundError(f"Source footage '{source_video_path}' not found.")

        ffmpeg = resolve_ffmpeg()
        job = self.store.create_render_job(storyboard_id=storyboard_id, project_id=sb["project_id"])
        work_dir = self.settings.data_dir / "renders" / job["id"]
        work_dir.mkdir(parents=True, exist_ok=True)

        try:
            probe = probe_media_file(source_video_path)
            src_duration = float(probe.get("duration_seconds") or 0.0)
            src_has_audio = any(s.get("codec_type") == "audio" for s in probe.get("streams", []))

            scenes = sb.get("scenes", [])
            if not scenes:
                raise WorkerError("EMPTY_STORYBOARD", "Storyboard has zero scenes to render.", status_code=400)

            transcript_segments = None
            if sb.get("transcription_id"):
                tr = self.store.get_transcription_job(sb["transcription_id"])
                if tr:
                    transcript_segments = tr.get("segments", [])

            ass_path = work_dir / "subtitles.ass"
            ass_path.write_text(
                build_ass_subtitles(
                    scenes,
                    transcript_segments,
                    caption_style=caption_style,
                    caption_position=caption_position,
                ),
                encoding="utf-8",
            )

            seg_paths: list[Path] = []
            for idx, sc in enumerate(scenes):
                start = max(0.0, float(sc["start_time"]))
                end = float(sc["end_time"])
                if src_duration > 0 and start >= src_duration:
                    start = max(0.0, src_duration - 1.0)
                dur = max(0.4, end - start)
                if src_duration > 0:
                    dur = min(dur, max(0.4, src_duration - start))

                clip_src = source_video_path
                clip_has_audio = src_has_audio
                clip_start = start

                # Check if an AI-generated clip or B-roll asset is assigned to this scene
                asset_id = sc.get("ai_video_asset_id") or sc.get("broll_asset_id")
                if asset_id:
                    lib_item = self.store.get_library_item(asset_id)
                    if lib_item and Path(lib_item["storage_path"]).exists():
                        clip_src = Path(lib_item["storage_path"])
                        aprobe = probe_media_file(clip_src)
                        clip_has_audio = any(s.get("codec_type") == "audio" for s in aprobe.get("streams", []))
                        clip_start = 0.0

                seg_out = work_dir / f"seg_{idx:04d}.mp4"
                _encode_segment(
                    ffmpeg=ffmpeg,
                    src_path=clip_src,
                    start=clip_start,
                    duration=dur,
                    out_path=seg_out,
                    zoom_factor=float(sc.get("zoom_factor", 1.0)),
                    has_audio=clip_has_audio,
                    transition=str(sc.get("transition", "cut")),
                    color_grade=color_grade,
                )
                seg_paths.append(seg_out)
                prog = 15 + int(((idx + 1) / len(scenes)) * 60)
                self.store.update_render_job(job["id"], progress=prog)

            concat_list = work_dir / "concat.txt"
            concat_list.write_text(
                "\n".join(f"file '{p.as_posix()}'" for p in seg_paths),
                encoding="utf-8",
            )
            merged_mp4 = work_dir / "merged.mp4"
            subprocess.run(
                [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(merged_mp4)],
                check=True,
                capture_output=True,
                text=True,
                timeout=180,
            )

            final_mp4 = work_dir / "final_output.mp4"
            ass_escaped = ass_path.as_posix().replace(":", "\\:")

            if music_path and music_path.exists() and sfx_path and sfx_path.exists():
                filter_complex = (
                    f"[0:v]ass='{ass_escaped}'[vout];"
                    f"[1:a]volume={max(0.05, min(0.5, music_volume))}[mus];"
                    f"[mus][0:a]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=250[ducked];"
                    f"[2:a]volume=0.35[sfx];"
                    f"[0:a][ducked][sfx]amix=inputs=3:duration=first[aout]"
                )
                cmd = [
                    ffmpeg, "-y", "-i", str(merged_mp4), "-stream_loop", "-1", "-i", str(music_path),
                    "-stream_loop", "-1", "-i", str(sfx_path),
                    "-filter_complex", filter_complex, "-map", "[vout]", "-map", "[aout]",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart", "-shortest", str(final_mp4),
                ]
            elif music_path and music_path.exists():
                # Sidechain music ducking + ASS subtitles
                filter_complex = (
                    f"[0:v]ass='{ass_escaped}'[vout];"
                    f"[1:a]volume={max(0.05, min(0.5, music_volume))}[mus];"
                    f"[mus][0:a]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=250[ducked];"
                    f"[0:a][ducked]amix=inputs=2:duration=first[aout]"
                )
                cmd = [
                    ffmpeg, "-y", "-i", str(merged_mp4), "-stream_loop", "-1", "-i", str(music_path),
                    "-filter_complex", filter_complex, "-map", "[vout]", "-map", "[aout]",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart", "-shortest", str(final_mp4),
                ]
            elif sfx_path and sfx_path.exists():
                filter_complex = (
                    f"[0:v]ass='{ass_escaped}'[vout];"
                    f"[1:a]volume=0.35[sfx];"
                    f"[0:a][sfx]amix=inputs=2:duration=first[aout]"
                )
                cmd = [
                    ffmpeg, "-y", "-i", str(merged_mp4), "-stream_loop", "-1", "-i", str(sfx_path),
                    "-filter_complex", filter_complex, "-map", "[vout]", "-map", "[aout]",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart", "-shortest", str(final_mp4),
                ]
            else:
                cmd = [
                    ffmpeg, "-y", "-i", str(merged_mp4), "-vf", f"ass='{ass_escaped}'",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "copy",
                    "-movflags", "+faststart", str(final_mp4),
                ]

            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
            if proc.returncode != 0:
                raise WorkerError("FFMPEG_FINAL_PASS_FAILED", proc.stderr[-400:], status_code=500)

            return (
                self.store.update_render_job(
                    job["id"],
                    status="completed",
                    progress=90,
                    output_mp4_path=str(final_mp4),
                    subtitle_ass_path=str(ass_path),
                )
                or job
            )
        except Exception as exc:
            self.store.update_render_job(job["id"], status="failed", error_message=str(exc)[:500])
            if isinstance(exc, WorkerError):
                raise
            raise WorkerError("VIDEO_RENDER_FAILED", str(exc), status_code=500) from exc

    def export_premiere_xml(
        self,
        storyboard_id: str,
        source_video_path: Path,
        fps: int = 30,
    ) -> Path:
        """Generates Adobe Premiere Pro compatible XMEML v4 timeline XML with cuts, B-roll V2 track, and markers."""
        sb = self.store.get_storyboard(storyboard_id)
        if not sb:
            raise NotFoundError(f"Storyboard '{storyboard_id}' not found.")
        scenes = sb.get("scenes", [])
        if not scenes:
            raise WorkerError("EMPTY_STORYBOARD", "Storyboard has zero scenes.", status_code=400)

        out_dir = self.settings.data_dir / "premiere_exports"
        out_dir.mkdir(parents=True, exist_ok=True)
        xml_path = out_dir / f"{sb['id']}_premiere.xml"
        src_uri = source_video_path.resolve().as_uri()
        total_frames = max(int(float(scenes[-1]["end_time"]) * fps), fps)

        v1_items: list[str] = []
        v2_items: list[str] = []
        markers_xml: list[str] = []

        for idx, sc in enumerate(scenes, start=1):
            st_f = max(0, int(float(sc["start_time"]) * fps))
            ed_f = max(st_f + int(0.4 * fps), int(float(sc["end_time"]) * fps))
            dur_f = ed_f - st_f
            clip_id = f"clip-v1-{idx}"
            label = html.escape(f"S{sc.get('scene_number', idx)}: {str(sc.get('editing_purpose', 'Scene'))[:48]}")
            v1_items.append(
                f"""          <clipitem id="{clip_id}">
            <name>{label}</name>
            <duration>{dur_f}</duration>
            <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
            <start>{st_f}</start>
            <end>{ed_f}</end>
            <in>{st_f}</in>
            <out>{ed_f}</out>
            <file id="main-source-file">
              <name>{html.escape(source_video_path.name)}</name>
              <pathurl>{html.escape(src_uri)}</pathurl>
              <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
              <duration>{total_frames}</duration>
              <media><video><samplecharacteristics><width>1920</width><height>1080</height></samplecharacteristics></video><audio /></media>
            </file>
          </clipitem>"""
            )

            asset_id = sc.get("ai_video_asset_id") or sc.get("broll_asset_id")
            if asset_id:
                lib_item = self.store.get_library_item(asset_id)
                if lib_item and Path(lib_item["storage_path"]).exists():
                    b_uri = Path(lib_item["storage_path"]).resolve().as_uri()
                    v2_items.append(
                        f"""          <clipitem id="clip-v2-{idx}">
            <name>{html.escape(lib_item['filename'])}</name>
            <duration>{dur_f}</duration>
            <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
            <start>{st_f}</start>
            <end>{ed_f}</end>
            <in>0</in>
            <out>{dur_f}</out>
            <file id="broll-{idx}">
              <name>{html.escape(lib_item['filename'])}</name>
              <pathurl>{html.escape(b_uri)}</pathurl>
              <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
            </file>
          </clipitem>"""
                    )

            note = html.escape(
                f"{sc.get('on_screen_text', '')} | Motion: {sc.get('motion_graphics_description', '')} | SFX: {sc.get('sound_effect', '')}"
            )
            markers_xml.append(
                f"""      <marker>
        <name>Scene {sc.get('scene_number', idx)}</name>
        <comment>{note}</comment>
        <in>{st_f}</in>
        <out>-1</out>
      </marker>"""
            )

        xml_doc = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="{html.escape(sb['id'])}">
    <name>{html.escape(sb['title'])}</name>
    <duration>{total_frames}</duration>
    <rate><timebase>{fps}</timebase><ntsc>FALSE</ntsc></rate>
    <media>
      <video>
        <format><samplecharacteristics><width>1920</width><height>1080</height></samplecharacteristics></format>
        <track>
{chr(10).join(v1_items)}
        </track>
        <track>
{chr(10).join(v2_items)}
        </track>
      </video>
      <audio />
    </media>
{chr(10).join(markers_xml)}
  </sequence>
</xmeml>
"""
        xml_path.write_text(xml_doc, encoding="utf-8")
        return xml_path

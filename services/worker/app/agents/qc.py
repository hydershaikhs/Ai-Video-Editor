from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any

import cv2

from ..automation.desktop_uia import probe_media_file
from ..config import Settings
from ..db.studio_store import StudioStore
from ..errors import NotFoundError
from ..media.transcription import resolve_ffmpeg


def _detect_black_frames(video_path: Path) -> list[dict[str, float]]:
    ffmpeg = resolve_ffmpeg()
    proc = subprocess.run(
        [
            ffmpeg,
            "-i",
            str(video_path),
            "-vf",
            "blackdetect=d=0.2:pix_th=0.10",
            "-an",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        timeout=120,
    )
    hits: list[dict[str, float]] = []
    for line in (proc.stderr or "").splitlines():
        m = re.search(r"black_start:([0-9.]+)\s+black_end:([0-9.]+)\s+black_duration:([0-9.]+)", line)
        if m:
            hits.append(
                {
                    "start": round(float(m.group(1)), 2),
                    "end": round(float(m.group(2)), 2),
                    "duration": round(float(m.group(3)), 2),
                }
            )
    return hits


class QualityControlService:
    """Post-render inspection & selective re-render correction planning."""

    def __init__(self, store: StudioStore, settings: Settings) -> None:
        self.store = store
        self.settings = settings

    def inspect_render_job(self, render_job_id: str) -> dict[str, Any]:
        job = self.store.get_render_job(render_job_id)
        if not job:
            raise NotFoundError(f"Render job '{render_job_id}' not found.")

        mp4_raw = job.get("output_mp4_path")
        if not mp4_raw or not Path(mp4_raw).exists():
            report = {
                "passed": False,
                "duration_seconds": None,
                "expected_duration_seconds": None,
                "width": None,
                "height": None,
                "fps": None,
                "has_video": False,
                "has_audio": False,
                "has_subtitles": False,
                "black_frames": [],
                "issues": ["Rendered MP4 file does not exist on disk."],
                "correction_plan": ["Re-run render job from approved storyboard."],
                "representative_frames": [],
            }
            self.store.update_render_job(render_job_id, status="failed", qc_report=report, error_message="Missing output MP4")
            return report

        mp4_path = Path(mp4_raw)
        probe = probe_media_file(mp4_path)
        duration = probe.get("duration_seconds")
        vstream = next((s for s in probe.get("streams", []) if s.get("codec_type") == "video"), None)
        astream = next((s for s in probe.get("streams", []) if s.get("codec_type") == "audio"), None)

        sb = self.store.get_storyboard(job["storyboard_id"])
        expected_dur = None
        if sb and sb.get("scenes"):
            expected_dur = round(
                sum(max(0.4, float(sc["end_time"]) - float(sc["start_time"])) for sc in sb["scenes"]),
                2,
            )

        black_frames = _detect_black_frames(mp4_path)
        ass_ok = bool(job.get("subtitle_ass_path") and Path(job["subtitle_ass_path"]).exists())

        rep_dir = self.settings.data_dir / "qc" / render_job_id
        rep_dir.mkdir(parents=True, exist_ok=True)
        rep_frames: list[str] = []
        fps = 30.0
        cap = cv2.VideoCapture(str(mp4_path))
        try:
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0) or 30.0
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            if total_frames > 0:
                for idx, frac in enumerate((0.1, 0.5, 0.9)):
                    fpos = min(max(0, int(total_frames * frac)), total_frames - 1)
                    cap.set(cv2.CAP_PROP_POS_FRAMES, fpos)
                    ok, frame = cap.read()
                    if ok and frame is not None:
                        fname = f"rep_{idx}.jpg"
                        cv2.imwrite(str(rep_dir / fname), frame)
                        rep_frames.append(fname)
        finally:
            cap.release()

        issues: list[str] = []
        correction_plan: list[str] = []

        if not vstream:
            issues.append("Video stream missing in rendered MP4.")
            correction_plan.append("Re-encode video stream with libx264.")
        if not astream:
            issues.append("Audio stream missing in rendered MP4.")
            correction_plan.append("Inject stereo 48kHz AAC audio track.")
        if duration is None or duration <= 0.1:
            issues.append("Output duration is zero or unreadable.")
            correction_plan.append("Inspect source timeline cut bounds and re-render.")
        if expected_dur and duration and abs(duration - expected_dur) > max(2.5, expected_dur * 0.25):
            issues.append(f"Duration mismatch: got {duration:.2f}s vs storyboard {expected_dur:.2f}s.")
            correction_plan.append("Verify scene timestamps against source footage length and re-render affected scenes.")
        if black_frames:
            issues.append(f"Detected {len(black_frames)} black-frame segment(s).")
            correction_plan.append("Re-render scenes overlapping detected black-frame timestamps.")
        if not ass_ok:
            issues.append("Subtitle ASS track file missing.")
            correction_plan.append("Regenerate ASS subtitles from transcript/storyboard and mux.")

        passed = len(issues) == 0
        report = {
            "passed": passed,
            "duration_seconds": duration,
            "expected_duration_seconds": expected_dur,
            "width": vstream.get("width") if vstream else None,
            "height": vstream.get("height") if vstream else None,
            "fps": round(fps, 2),
            "has_video": vstream is not None,
            "has_audio": astream is not None,
            "has_subtitles": ass_ok,
            "black_frames": black_frames,
            "issues": issues,
            "correction_plan": correction_plan,
            "representative_frames": rep_frames,
        }
        self.store.update_render_job(
            render_job_id,
            status="completed" if passed else "failed",
            progress=100,
            qc_report=report,
            error_message=None if passed else "; ".join(issues),
        )
        return report

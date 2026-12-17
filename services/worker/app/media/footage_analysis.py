from __future__ import annotations

import re
import subprocess
import uuid
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from ..automation.desktop_uia import probe_media_file
from ..config import Settings
from ..db.studio_store import StudioStore
from ..errors import NotFoundError
from .transcription import resolve_ffmpeg


def _detect_silences_ffmpeg(source_path: Path) -> list[dict[str, float]]:
    ffmpeg = resolve_ffmpeg()
    proc = subprocess.run(
        [
            ffmpeg,
            "-i",
            str(source_path),
            "-af",
            "silencedetect=noise=-34dB:d=0.6",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        timeout=120,
    )
    stderr = proc.stderr or ""
    silences: list[dict[str, float]] = []
    cur_start: float | None = None
    for line in stderr.splitlines():
        m_start = re.search(r"silence_start:\s*([0-9.]+)", line)
        if m_start:
            cur_start = float(m_start.group(1))
            continue
        m_end = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m_end and cur_start is not None:
            end = float(m_end.group(1))
            if end > cur_start:
                silences.append({"start": round(cur_start, 2), "end": round(end, 2)})
            cur_start = None
    return silences


def _classify_shot(gray: np.ndarray) -> str:
    edges = cv2.Canny(gray, 80, 180)
    h, w = edges.shape
    center = edges[h // 4 : 3 * h // 4, w // 4 : 3 * w // 4]
    total_density = float(np.mean(edges > 0))
    center_density = float(np.mean(center > 0)) if center.size else total_density
    if center_density > total_density * 1.35 and center_density > 0.04:
        return "closeup"
    if total_density > 0.08:
        return "wide"
    return "medium"


class FootageAnalysisService:
    def __init__(self, store: StudioStore, settings: Settings) -> None:
        self.store = store
        self.settings = settings

    def analyze_media(
        self,
        source_path: Path,
        project_id: str | None = "proj_default",
        source_file_id: str | None = None,
        sample_interval_sec: float = 2.0,
    ) -> dict[str, Any]:
        if not source_path.exists():
            raise NotFoundError(f"Media file '{source_path}' not found.")

        probe = probe_media_file(source_path)
        duration = float(probe.get("duration_seconds") or 0.0)
        video_stream = next((s for s in probe.get("streams", []) if s.get("codec_type") == "video"), None)
        width = int(video_stream.get("width") or 0) if video_stream else 0
        height = int(video_stream.get("height") or 0) if video_stream else 0

        analysis_id = f"ana_{uuid.uuid4().hex[:12]}"
        kf_dir = self.settings.data_dir / "keyframes" / analysis_id
        kf_dir.mkdir(parents=True, exist_ok=True)

        silences = _detect_silences_ffmpeg(source_path)
        scenes: list[dict[str, Any]] = []
        important_moments: list[dict[str, Any]] = []
        fps = 30.0

        if video_stream:
            cap = cv2.VideoCapture(str(source_path))
            try:
                fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0) or 30.0
                total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
                if duration <= 0 and total_frames > 0:
                    duration = total_frames / fps

                step_frames = max(1, int(fps * max(0.5, sample_interval_sec)))
                prev_hist = None
                prev_gray = None
                scene_start = 0.0
                scene_idx = 0
                frame_idx = 0

                while True:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        break
                    t_sec = round(frame_idx / fps, 2)
                    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                    hist = cv2.calcHist([gray], [0], None, [32], [0, 256])
                    cv2.normalize(hist, hist)
                    brightness = round(float(np.mean(gray)) / 255.0, 3)

                    motion_score = 0.0
                    hist_diff = 0.0
                    if prev_gray is not None and prev_gray.shape == gray.shape:
                        motion_score = round(float(np.mean(cv2.absdiff(prev_gray, gray))) / 255.0, 4)
                    if prev_hist is not None:
                        hist_diff = float(cv2.compareHist(prev_hist, hist, cv2.HISTCMP_BHATTACHARYYA))

                    is_cut = scene_idx == 0 or hist_diff > 0.32 or (t_sec - scene_start) >= 18.0
                    if is_cut:
                        if scenes:
                            scenes[-1]["end_time"] = t_sec
                        kf_name = f"kf_{scene_idx:03d}.jpg"
                        cv2.imwrite(str(kf_dir / kf_name), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
                        scenes.append(
                            {
                                "scene_index": scene_idx,
                                "start_time": t_sec,
                                "end_time": round(duration, 2),
                                "shot_type": _classify_shot(gray),
                                "brightness": brightness,
                                "motion_score": motion_score,
                                "keyframe_filename": kf_name,
                            }
                        )
                        scene_start = t_sec
                        scene_idx += 1

                    if motion_score > 0.08 or hist_diff > 0.45:
                        important_moments.append(
                            {
                                "timestamp": t_sec,
                                "reason": "Visual energy / camera or action shift",
                                "score": round(min(1.0, motion_score * 4 + hist_diff), 2),
                            }
                        )

                    prev_hist = hist
                    prev_gray = gray
                    frame_idx += step_frames
            finally:
                cap.release()
        else:
            # Audio-only file: synthesize scene boundaries around non-silent segments
            scenes.append(
                {
                    "scene_index": 0,
                    "start_time": 0.0,
                    "end_time": round(duration, 2),
                    "shot_type": "audio_only",
                    "brightness": 0.0,
                    "motion_score": 0.0,
                    "keyframe_filename": None,
                }
            )

        return self.store.save_footage_analysis(
            analysis_id=analysis_id,
            project_id=project_id,
            source_file_id=source_file_id,
            source_path=str(source_path),
            duration_seconds=round(duration, 2),
            fps=round(fps, 2),
            width=width,
            height=height,
            scenes=scenes,
            silences=silences,
            important_moments=important_moments[:30],
        )

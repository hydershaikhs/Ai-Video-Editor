from __future__ import annotations

import math
import subprocess
import uuid
from pathlib import Path
from typing import Any

import numpy as np
from scipy.io import wavfile

from ..config import Settings
from ..db.studio_store import StudioStore
from ..errors import NotFoundError, WorkerError
from ..media.footage_analysis import _detect_silences_ffmpeg
from ..media.transcription import resolve_ffmpeg

FILLER_WORDS = {
    "um", "uh", "erm", "ah", "like", "you know", "basically", "actually",
    "matlab", "yani", "acha", "toh", "haan",
}


def _compute_wav_metrics(wav_path: Path) -> dict[str, float]:
    sr, data = wavfile.read(str(wav_path))
    if data.ndim > 1:
        data = np.mean(data, axis=1)
    samples = data.astype(np.float64) / 32768.0
    if samples.size == 0:
        return {"sample_rate": float(sr), "duration_seconds": 0.0, "peak_dbfs": -96.0, "rms_dbfs": -96.0}
    peak = float(np.max(np.abs(samples)))
    rms = float(np.sqrt(np.mean(samples**2)))
    peak_db = 20.0 * math.log10(max(peak, 1e-6))
    rms_db = 20.0 * math.log10(max(rms, 1e-6))
    return {
        "sample_rate": float(sr),
        "duration_seconds": round(samples.size / float(sr), 2),
        "peak_dbfs": round(peak_db, 2),
        "rms_dbfs": round(rms_db, 2),
    }


def detect_filler_words(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    hits: list[dict[str, Any]] = []
    for seg in segments:
        for w in seg.get("words", []):
            token = w.get("word", "").strip(".,!?\"'").lower()
            if token in FILLER_WORDS:
                hits.append({"word": w["word"], "start": w["start"], "end": w["end"]})
    return hits


class VoiceStudioService:
    """Professional voice enhancement & restoration pipeline preserving natural speaker identity."""

    def __init__(self, store: StudioStore, settings: Settings) -> None:
        self.store = store
        self.settings = settings

    def enhance_audio(
        self,
        source_path: Path,
        project_id: str | None = "proj_default",
        source_file_id: str | None = None,
        intensity: float = 0.65,
        transcription_id: str | None = None,
    ) -> dict[str, Any]:
        if not source_path.exists():
            raise NotFoundError(f"Audio source '{source_path}' not found.")

        ffmpeg = resolve_ffmpeg()
        clamped = max(0.1, min(1.0, float(intensity)))
        job_id = f"audjob_{uuid.uuid4().hex[:12]}"
        out_dir = self.settings.data_dir / "audio_studio" / job_id
        out_dir.mkdir(parents=True, exist_ok=True)

        orig_wav = out_dir / "original_48k.wav"
        enh_wav = out_dir / "enhanced.wav"
        enh_aac = out_dir / "enhanced.m4a"
        enh_mp3 = out_dir / "enhanced.mp3"

        try:
            subprocess.run(
                [ffmpeg, "-y", "-i", str(source_path), "-vn", "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(orig_wav)],
                check=True,
                capture_output=True,
                text=True,
                timeout=180,
            )
            orig_metrics = _compute_wav_metrics(orig_wav)

            # Build identity-preserving vocal restoration filter chain
            noise_floor = int(-18 - clamped * 16)  # -19dB to -34dB
            presence_gain = round(1.5 + clamped * 2.5, 2)
            deess_gain = round(-2.0 - clamped * 3.0, 2)
            comp_ratio = round(2.2 + clamped * 1.8, 2)

            af_chain = ",".join(
                [
                    "highpass=f=85",
                    f"afftdn=nf={noise_floor}",
                    "equalizer=f=250:width_type=o:width=1.2:g=-2.0",
                    f"equalizer=f=3200:width_type=o:width=1.5:g={presence_gain}",
                    f"equalizer=f=6500:width_type=o:width=1.0:g={deess_gain}",
                    f"acompressor=threshold=-20dB:ratio={comp_ratio}:attack=12:release=140:makeup=2",
                    "loudnorm=I=-16:TP=-1.5:LRA=11",
                ]
            )

            subprocess.run(
                [ffmpeg, "-y", "-i", str(orig_wav), "-af", af_chain, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(enh_wav)],
                check=True,
                capture_output=True,
                text=True,
                timeout=240,
            )
            subprocess.run(
                [ffmpeg, "-y", "-i", str(enh_wav), "-c:a", "aac", "-b:a", "192k", str(enh_aac)],
                check=True,
                capture_output=True,
                text=True,
                timeout=120,
            )
            subprocess.run(
                [ffmpeg, "-y", "-i", str(enh_wav), "-c:a", "libmp3lame", "-b:a", "256k", str(enh_mp3)],
                check=True,
                capture_output=True,
                text=True,
                timeout=120,
            )

            enh_metrics = _compute_wav_metrics(enh_wav)
            silences = _detect_silences_ffmpeg(orig_wav)
            fillers: list[dict[str, Any]] = []
            if transcription_id:
                tr = self.store.get_transcription_job(transcription_id)
                if tr:
                    fillers = detect_filler_words(tr.get("segments", []))

            return self.store.save_audio_job(
                {
                    "id": job_id,
                    "project_id": project_id,
                    "source_file_id": source_file_id,
                    "source_path": str(source_path),
                    "intensity": clamped,
                    "status": "completed",
                    "enhanced_wav_path": str(enh_wav),
                    "enhanced_aac_path": str(enh_aac),
                    "enhanced_mp3_path": str(enh_mp3),
                    "silences": silences,
                    "filler_words": fillers,
                    "metrics": {"original": orig_metrics, "enhanced": enh_metrics},
                    "error_message": None,
                }
            )
        except subprocess.CalledProcessError as exc:
            err = (exc.stderr or str(exc))[:400]
            self.store.save_audio_job(
                {
                    "id": job_id,
                    "project_id": project_id,
                    "source_file_id": source_file_id,
                    "source_path": str(source_path),
                    "intensity": clamped,
                    "status": "failed",
                    "error_message": err,
                }
            )
            raise WorkerError("AUDIO_ENHANCE_FAILED", f"FFmpeg audio enhancement failed: {err}", status_code=500) from exc

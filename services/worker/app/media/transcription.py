from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path
from typing import Any

from ..automation.desktop_uia import probe_media_file
from ..config import Settings
from ..db.studio_store import StudioStore
from ..errors import NotFoundError, WorkerError

FFMPEG_FALLBACK = Path(r"D:\Antigravity Folder\.tools\ffmpeg\bin\ffmpeg.exe")
WHISPER_CLI_FALLBACK = Path(r"D:\Antigravity Folder\.tools\whisper-cpp\Release\whisper-cli.exe")
WHISPER_MODEL_FALLBACK = Path(r"D:\Antigravity Folder\.tools\whisper-models\ggml-small.bin")


def resolve_ffmpeg() -> str:
    found = shutil.which("ffmpeg")
    if found:
        return found
    if FFMPEG_FALLBACK.exists():
        return str(FFMPEG_FALLBACK)
    raise WorkerError("FFMPEG_MISSING", "FFmpeg executable not found on PATH or D: tools.", status_code=503)


def resolve_whisper_cli() -> str:
    found = shutil.which("whisper-cli")
    if found:
        return found
    if WHISPER_CLI_FALLBACK.exists():
        return str(WHISPER_CLI_FALLBACK)
    raise WorkerError("WHISPER_MISSING", "whisper-cli.exe not found on PATH or D: tools.", status_code=503)


def resolve_whisper_model(settings: Settings) -> str:
    candidates = [
        Path(str(getattr(settings, "whisper_model_path", "")) or ""),
        WHISPER_MODEL_FALLBACK,
    ]
    for p in candidates:
        if p and str(p) and p.exists() and p.is_file():
            return str(p)
    raise WorkerError("WHISPER_MODEL_MISSING", "ggml-small.bin whisper model not found.", status_code=503)


def verify_monotonic_timestamps(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Ensures segment & word timestamps are strictly valid and non-decreasing."""
    cleaned: list[dict[str, Any]] = []
    last_end = 0.0
    for seg in sorted(segments, key=lambda s: float(s.get("start", 0.0))):
        start = max(last_end, float(seg.get("start", 0.0)))
        end = max(start, float(seg.get("end", start)))
        words_out = []
        w_last = start
        for w in seg.get("words", []):
            ws = max(w_last, float(w.get("start", start)))
            we = max(ws, float(w.get("end", ws)))
            words_out.append(
                {
                    "word": str(w.get("word", "")).strip(),
                    "start": round(ws, 3),
                    "end": round(we, 3),
                    "probability": float(w.get("probability", 1.0)),
                }
            )
            w_last = we
        cleaned.append(
            {
                "start": round(start, 3),
                "end": round(end, 3),
                "text": str(seg.get("text", "")).strip(),
                "speaker": seg.get("speaker"),
                "words": [w for w in words_out if w["word"]],
            }
        )
        last_end = end
    return cleaned


def _parse_whisper_json(json_path: Path, offset_sec: float) -> list[dict[str, Any]]:
    raw = json.loads(json_path.read_text(encoding="utf-8", errors="replace"))
    segments: list[dict[str, Any]] = []
    for item in raw.get("transcription", []):
        off = item.get("offsets", {})
        seg_start = offset_sec + float(off.get("from", 0)) / 1000.0
        seg_end = offset_sec + float(off.get("to", 0)) / 1000.0
        words: list[dict[str, Any]] = []
        for tok in item.get("tokens", []):
            t_text = str(tok.get("text", ""))
            if not t_text.strip() or t_text.startswith("[_"):
                continue
            t_off = tok.get("offsets", {})
            words.append(
                {
                    "word": t_text.strip(),
                    "start": offset_sec + float(t_off.get("from", 0)) / 1000.0,
                    "end": offset_sec + float(t_off.get("to", 0)) / 1000.0,
                    "probability": float(tok.get("p", 1.0)),
                }
            )
        text = str(item.get("text", "")).strip()
        if text:
            segments.append(
                {
                    "start": round(seg_start, 3),
                    "end": round(max(seg_start, seg_end), 3),
                    "text": text,
                    "speaker": None,
                    "words": words,
                }
            )
    return segments


class TranscriptionService:
    def __init__(self, store: StudioStore, settings: Settings) -> None:
        self.store = store
        self.settings = settings

    def run_chunked_transcription(
        self,
        source_path: Path,
        project_id: str | None = "proj_default",
        source_file_id: str | None = None,
        language: str = "auto",
        chunk_seconds: int = 300,
        resume_job_id: str | None = None,
    ) -> dict[str, Any]:
        if not source_path.exists():
            raise NotFoundError(f"Media file '{source_path}' not found.")

        ffmpeg = resolve_ffmpeg()
        whisper_cli = resolve_whisper_cli()
        model_path = resolve_whisper_model(self.settings)

        probe = probe_media_file(source_path)
        duration = float(probe.get("duration_seconds") or 0.0)
        if duration <= 0.0:
            raise WorkerError("INVALID_MEDIA_DURATION", "Could not determine audio/video duration.", status_code=400)

        chunk_sec = max(30, min(int(chunk_seconds), 900))
        total_chunks = max(1, math.ceil(duration / chunk_sec))

        if resume_job_id:
            job = self.store.get_transcription_job(resume_job_id)
            if not job:
                raise NotFoundError(f"Transcription job '{resume_job_id}' not found.")
        else:
            job = self.store.create_transcription_job(
                project_id=project_id,
                source_file_id=source_file_id,
                source_path=str(source_path),
                language=language if language in {"ur", "hi", "en", "auto"} else "auto",
                total_duration_seconds=duration,
                chunk_seconds=chunk_sec,
                total_chunks=total_chunks,
            )

        work_dir = self.settings.data_dir / "transcription_work" / job["id"]
        work_dir.mkdir(parents=True, exist_ok=True)
        completed_map = self.store.get_completed_chunks(job["id"])

        try:
            for idx in range(total_chunks):
                if idx in completed_map:
                    continue
                start_off = idx * chunk_sec
                seg_dur = min(chunk_sec, max(0.2, duration - start_off))
                chunk_wav = work_dir / f"chunk_{idx:04d}.wav"
                out_prefix = work_dir / f"chunk_{idx:04d}"

                subprocess.run(
                    [
                        ffmpeg,
                        "-y",
                        "-ss",
                        str(start_off),
                        "-t",
                        str(seg_dur),
                        "-i",
                        str(source_path),
                        "-vn",
                        "-ar",
                        "16000",
                        "-ac",
                        "1",
                        "-c:a",
                        "pcm_s16le",
                        str(chunk_wav),
                    ],
                    check=True,
                    capture_output=True,
                    text=True,
                    timeout=180,
                )

                cmd = [
                    whisper_cli,
                    "-m",
                    model_path,
                    "-l",
                    job["language"],
                    "-t",
                    "4",
                    "-ojf",
                    "-of",
                    str(out_prefix),
                    str(chunk_wav),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
                json_out = Path(f"{out_prefix}.json")
                if proc.returncode != 0 or not json_out.exists():
                    raise WorkerError(
                        "WHISPER_CHUNK_FAILED",
                        f"whisper-cli failed on chunk {idx}: {proc.stderr[:300]}",
                        status_code=500,
                    )

                chunk_segments = _parse_whisper_json(json_out, offset_sec=float(start_off))
                self.store.save_transcription_chunk(
                    job_id=job["id"],
                    chunk_index=idx,
                    start_offset=float(start_off),
                    end_offset=float(start_off + seg_dur),
                    segments=chunk_segments,
                )
                completed_map[idx] = chunk_segments
                self.store.update_transcription_job(
                    job["id"],
                    status="running",
                    completed_chunks=len(completed_map),
                )
                chunk_wav.unlink(missing_ok=True)

            merged: list[dict[str, Any]] = []
            for idx in range(total_chunks):
                merged.extend(completed_map.get(idx, []))

            verified = verify_monotonic_timestamps(merged)
            full_text = " ".join(s["text"] for s in verified).strip()
            return (
                self.store.update_transcription_job(
                    job["id"],
                    status="completed",
                    completed_chunks=total_chunks,
                    segments=verified,
                    full_text=full_text,
                )
                or job
            )
        except Exception as exc:
            self.store.update_transcription_job(
                job["id"],
                status="failed",
                completed_chunks=len(completed_map),
                error_message=str(exc)[:500],
            )
            if isinstance(exc, WorkerError):
                raise
            raise WorkerError("TRANSCRIPTION_FAILED", str(exc), status_code=500) from exc

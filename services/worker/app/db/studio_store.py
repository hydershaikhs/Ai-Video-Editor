from __future__ import annotations

import json
import uuid
from typing import Any

from .sqlite import Database, utc_now_iso


class StudioStore:
    """Persistence operations for Phases 3-7 (transcription, analysis, library, storyboard, audio, render)."""

    def __init__(self, db: Database) -> None:
        self.db = db

    # --- Transcription ---
    def create_transcription_job(
        self,
        project_id: str | None,
        source_file_id: str | None,
        source_path: str,
        language: str,
        total_duration_seconds: float,
        chunk_seconds: int,
        total_chunks: int,
    ) -> dict[str, Any]:
        jid = f"tr_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO transcription_jobs (
                    id, project_id, source_file_id, source_path, language, status,
                    total_duration_seconds, chunk_seconds, total_chunks, completed_chunks,
                    segments_json, full_text, error_message, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?, 0, '[]', '', NULL, ?, ?)
                """,
                (
                    jid,
                    project_id,
                    source_file_id,
                    source_path,
                    language,
                    total_duration_seconds,
                    chunk_seconds,
                    total_chunks,
                    now,
                    now,
                ),
            )
            conn.commit()
        return self.get_transcription_job(jid)  # type: ignore[return-value]

    def save_transcription_chunk(
        self,
        job_id: str,
        chunk_index: int,
        start_offset: float,
        end_offset: float,
        segments: list[dict[str, Any]],
    ) -> None:
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO transcription_chunks (
                    job_id, chunk_index, start_offset, end_offset, status, segments_json, updated_at
                ) VALUES (?, ?, ?, ?, 'completed', ?, ?)
                """,
                (job_id, chunk_index, start_offset, end_offset, json.dumps(segments), now),
            )
            conn.commit()

    def get_completed_chunks(self, job_id: str) -> dict[int, list[dict[str, Any]]]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT chunk_index, segments_json FROM transcription_chunks WHERE job_id = ? AND status = 'completed'",
                (job_id,),
            ).fetchall()
        return {int(r["chunk_index"]): json.loads(r["segments_json"] or "[]") for r in rows}

    def update_transcription_job(
        self,
        job_id: str,
        status: str | None = None,
        completed_chunks: int | None = None,
        segments: list[dict[str, Any]] | None = None,
        full_text: str | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None:
        cur = self.get_transcription_job(job_id)
        if not cur:
            return None
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                UPDATE transcription_jobs
                SET status = ?, completed_chunks = ?, segments_json = ?, full_text = ?, error_message = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    status if status is not None else cur["status"],
                    completed_chunks if completed_chunks is not None else cur["completed_chunks"],
                    json.dumps(segments if segments is not None else cur["segments"]),
                    full_text if full_text is not None else cur["full_text"],
                    error_message if error_message is not None else cur["error_message"],
                    now,
                    job_id,
                ),
            )
            conn.commit()
        return self.get_transcription_job(job_id)

    def get_transcription_job(self, job_id: str) -> dict[str, Any] | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM transcription_jobs WHERE id = ?", (job_id,)).fetchone()
        return self._row_to_transcription(row) if row else None

    def list_transcription_jobs(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM transcription_jobs WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM transcription_jobs ORDER BY created_at DESC"
                ).fetchall()
        return [self._row_to_transcription(r) for r in rows]

    @staticmethod
    def _row_to_transcription(r: Any) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "source_file_id": r["source_file_id"],
            "source_path": r["source_path"],
            "language": r["language"],
            "status": r["status"],
            "total_duration_seconds": r["total_duration_seconds"],
            "chunk_seconds": r["chunk_seconds"],
            "total_chunks": r["total_chunks"],
            "completed_chunks": r["completed_chunks"],
            "segments": json.loads(r["segments_json"] or "[]"),
            "full_text": r["full_text"],
            "error_message": r["error_message"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

    # --- Footage Analysis ---
    def save_footage_analysis(
        self,
        analysis_id: str,
        project_id: str | None,
        source_file_id: str | None,
        source_path: str,
        duration_seconds: float,
        fps: float,
        width: int,
        height: int,
        scenes: list[dict[str, Any]],
        silences: list[dict[str, Any]],
        important_moments: list[dict[str, Any]],
    ) -> dict[str, Any]:
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO footage_analyses (
                    id, project_id, source_file_id, source_path, duration_seconds, fps, width, height,
                    scenes_json, silences_json, important_moments_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    analysis_id,
                    project_id,
                    source_file_id,
                    source_path,
                    duration_seconds,
                    fps,
                    width,
                    height,
                    json.dumps(scenes),
                    json.dumps(silences),
                    json.dumps(important_moments),
                    now,
                ),
            )
            conn.commit()
        return self.get_footage_analysis(analysis_id)  # type: ignore[return-value]

    def get_footage_analysis(self, analysis_id: str) -> dict[str, Any] | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM footage_analyses WHERE id = ?", (analysis_id,)).fetchone()
        return self._row_to_analysis(row) if row else None

    def list_footage_analyses(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM footage_analyses WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM footage_analyses ORDER BY created_at DESC").fetchall()
        return [self._row_to_analysis(r) for r in rows]

    @staticmethod
    def _row_to_analysis(r: Any) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "source_file_id": r["source_file_id"],
            "source_path": r["source_path"],
            "duration_seconds": r["duration_seconds"],
            "fps": r["fps"],
            "width": r["width"],
            "height": r["height"],
            "scenes": json.loads(r["scenes_json"] or "[]"),
            "silences": json.loads(r["silences_json"] or "[]"),
            "important_moments": json.loads(r["important_moments_json"] or "[]"),
            "created_at": r["created_at"],
        }

    # --- Media Library & Preferences ---
    def add_library_item(
        self,
        project_id: str | None,
        filename: str,
        category: str,
        fmt: str,
        duration_seconds: float | None,
        tags: list[str],
        visual_description: str,
        audio_description: str,
        scene_suitability: str,
        storage_path: str,
    ) -> dict[str, Any]:
        lid = f"lib_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO media_library_items (
                    id, project_id, filename, category, format, duration_seconds, tags_json,
                    visual_description, audio_description, scene_suitability, storage_path, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    lid,
                    project_id,
                    filename,
                    category,
                    fmt,
                    duration_seconds,
                    json.dumps(tags),
                    visual_description,
                    audio_description,
                    scene_suitability,
                    storage_path,
                    now,
                ),
            )
            conn.commit()
        return self.get_library_item(lid)  # type: ignore[return-value]

    def get_library_item(self, item_id: str) -> dict[str, Any] | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM media_library_items WHERE id = ?", (item_id,)).fetchone()
        return self._row_to_lib(row) if row else None

    def list_library_items(self, category: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            if category:
                rows = conn.execute(
                    "SELECT * FROM media_library_items WHERE category = ? ORDER BY created_at DESC",
                    (category,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM media_library_items ORDER BY created_at DESC"
                ).fetchall()
        return [self._row_to_lib(r) for r in rows]

    @staticmethod
    def _row_to_lib(r: Any) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "filename": r["filename"],
            "category": r["category"],
            "format": r["format"],
            "duration_seconds": r["duration_seconds"],
            "tags": json.loads(r["tags_json"] or "[]"),
            "visual_description": r["visual_description"],
            "audio_description": r["audio_description"],
            "scene_suitability": r["scene_suitability"],
            "storage_path": r["storage_path"],
            "created_at": r["created_at"],
        }

    def set_preference(self, project_id: str | None, pref_key: str, pref_value: Any) -> dict[str, Any]:
        pid = f"pref_{uuid.uuid4().hex[:10]}"
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                "DELETE FROM user_preferences WHERE COALESCE(project_id, '') = COALESCE(?, '') AND pref_key = ?",
                (project_id, pref_key),
            )
            conn.execute(
                "INSERT INTO user_preferences (id, project_id, pref_key, pref_value_json, updated_at) VALUES (?, ?, ?, ?, ?)",
                (pid, project_id, pref_key, json.dumps(pref_value), now),
            )
            conn.commit()
        return {"project_id": project_id, "pref_key": pref_key, "pref_value": pref_value, "updated_at": now}

    def list_preferences(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM user_preferences WHERE project_id IS NULL OR project_id = ? ORDER BY updated_at DESC",
                (project_id,),
            ).fetchall()
        return [
            {
                "id": r["id"],
                "project_id": r["project_id"],
                "pref_key": r["pref_key"],
                "pref_value": json.loads(r["pref_value_json"]),
                "updated_at": r["updated_at"],
            }
            for r in rows
        ]

    # --- Storyboards ---
    def create_storyboard(
        self,
        project_id: str | None,
        title: str,
        transcription_id: str | None,
        analysis_id: str | None,
        automatic_mode: bool,
        provider: str | None,
        model: str | None,
        storytelling_arc: str,
        scenes: list[dict[str, Any]],
    ) -> dict[str, Any]:
        sid = f"sb_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO storyboards (
                    id, project_id, title, transcription_id, analysis_id, approved, automatic_mode,
                    provider, model, storytelling_arc, scenes_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    sid,
                    project_id,
                    title,
                    transcription_id,
                    analysis_id,
                    1 if automatic_mode else 0,
                    provider,
                    model,
                    storytelling_arc,
                    json.dumps(scenes),
                    now,
                    now,
                ),
            )
            conn.commit()
        return self.get_storyboard(sid)  # type: ignore[return-value]

    def update_storyboard(
        self,
        storyboard_id: str,
        approved: bool | None = None,
        automatic_mode: bool | None = None,
        scenes: list[dict[str, Any]] | None = None,
        storytelling_arc: str | None = None,
    ) -> dict[str, Any] | None:
        cur = self.get_storyboard(storyboard_id)
        if not cur:
            return None
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                UPDATE storyboards
                SET approved = ?, automatic_mode = ?, scenes_json = ?, storytelling_arc = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    1 if (approved if approved is not None else cur["approved"]) else 0,
                    1 if (automatic_mode if automatic_mode is not None else cur["automatic_mode"]) else 0,
                    json.dumps(scenes if scenes is not None else cur["scenes"]),
                    storytelling_arc if storytelling_arc is not None else cur["storytelling_arc"],
                    now,
                    storyboard_id,
                ),
            )
            conn.commit()
        return self.get_storyboard(storyboard_id)

    def get_storyboard(self, storyboard_id: str) -> dict[str, Any] | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM storyboards WHERE id = ?", (storyboard_id,)).fetchone()
        return self._row_to_storyboard(row) if row else None

    def list_storyboards(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM storyboards WHERE project_id = ? ORDER BY updated_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM storyboards ORDER BY updated_at DESC").fetchall()
        return [self._row_to_storyboard(r) for r in rows]

    @staticmethod
    def _row_to_storyboard(r: Any) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "title": r["title"],
            "transcription_id": r["transcription_id"],
            "analysis_id": r["analysis_id"],
            "approved": bool(r["approved"]),
            "automatic_mode": bool(r["automatic_mode"]),
            "provider": r["provider"],
            "model": r["model"],
            "storytelling_arc": r["storytelling_arc"],
            "scenes": json.loads(r["scenes_json"] or "[]"),
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

    # --- Audio Studio ---
    def save_audio_job(self, record: dict[str, Any]) -> dict[str, Any]:
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO audio_jobs (
                    id, project_id, source_file_id, source_path, intensity, status,
                    enhanced_wav_path, enhanced_aac_path, enhanced_mp3_path,
                    silences_json, filler_words_json, metrics_json, error_message, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["id"],
                    record.get("project_id"),
                    record.get("source_file_id"),
                    record["source_path"],
                    record["intensity"],
                    record["status"],
                    record.get("enhanced_wav_path"),
                    record.get("enhanced_aac_path"),
                    record.get("enhanced_mp3_path"),
                    json.dumps(record.get("silences", [])),
                    json.dumps(record.get("filler_words", [])),
                    json.dumps(record.get("metrics", {})),
                    record.get("error_message"),
                    now,
                ),
            )
            conn.commit()
        return self.get_audio_job(record["id"])  # type: ignore[return-value]

    def get_audio_job(self, job_id: str) -> dict[str, Any] | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM audio_jobs WHERE id = ?", (job_id,)).fetchone()
        return self._row_to_audio(row) if row else None

    def list_audio_jobs(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM audio_jobs WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM audio_jobs ORDER BY created_at DESC").fetchall()
        return [self._row_to_audio(r) for r in rows]

    @staticmethod
    def _row_to_audio(r: Any) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "source_file_id": r["source_file_id"],
            "source_path": r["source_path"],
            "intensity": r["intensity"],
            "status": r["status"],
            "enhanced_wav_path": r["enhanced_wav_path"],
            "enhanced_aac_path": r["enhanced_aac_path"],
            "enhanced_mp3_path": r["enhanced_mp3_path"],
            "silences": json.loads(r["silences_json"] or "[]"),
            "filler_words": json.loads(r["filler_words_json"] or "[]"),
            "metrics": json.loads(r["metrics_json"] or "{}"),
            "error_message": r["error_message"],
            "created_at": r["created_at"],
        }

    # --- Video Render Jobs ---
    def create_render_job(self, storyboard_id: str, project_id: str | None = "proj_default") -> dict[str, Any]:
        rid = f"rnd_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO render_jobs (
                    id, project_id, storyboard_id, status, progress, output_mp4_path,
                    subtitle_ass_path, qc_report_json, error_message, created_at, updated_at
                ) VALUES (?, ?, ?, 'rendering', 10, NULL, NULL, NULL, NULL, ?, ?)
                """,
                (rid, project_id, storyboard_id, now, now),
            )
            conn.commit()
        return self.get_render_job(rid)  # type: ignore[return-value]

    def update_render_job(
        self,
        job_id: str,
        status: str | None = None,
        progress: int | None = None,
        output_mp4_path: str | None = None,
        subtitle_ass_path: str | None = None,
        qc_report: dict[str, Any] | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None:
        cur = self.get_render_job(job_id)
        if not cur:
            return None
        now = utc_now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                UPDATE render_jobs
                SET status = ?, progress = ?, output_mp4_path = ?, subtitle_ass_path = ?,
                    qc_report_json = ?, error_message = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    status if status is not None else cur["status"],
                    progress if progress is not None else cur["progress"],
                    output_mp4_path if output_mp4_path is not None else cur["output_mp4_path"],
                    subtitle_ass_path if subtitle_ass_path is not None else cur["subtitle_ass_path"],
                    json.dumps(qc_report) if qc_report is not None else (json.dumps(cur["qc_report"]) if cur["qc_report"] is not None else None),
                    error_message if error_message is not None else cur["error_message"],
                    now,
                    job_id,
                ),
            )
            conn.commit()
        return self.get_render_job(job_id)

    def get_render_job(self, job_id: str) -> dict[str, Any] | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM render_jobs WHERE id = ?", (job_id,)).fetchone()
        return self._row_to_render(row) if row else None

    def list_render_jobs(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM render_jobs WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM render_jobs ORDER BY created_at DESC").fetchall()
        return [self._row_to_render(r) for r in rows]

    @staticmethod
    def _row_to_render(r: Any) -> dict[str, Any]:
        return {
            "id": r["id"],
            "project_id": r["project_id"],
            "storyboard_id": r["storyboard_id"],
            "status": r["status"],
            "progress": r["progress"],
            "output_mp4_path": r["output_mp4_path"],
            "subtitle_ass_path": r["subtitle_ass_path"],
            "qc_report": json.loads(r["qc_report_json"]) if r["qc_report_json"] else None,
            "error_message": r["error_message"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

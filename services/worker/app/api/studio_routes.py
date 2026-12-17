from __future__ import annotations

import hashlib
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Header, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..agents.motion_graphics import MotionGraphicsService
from ..agents.qc import QualityControlService
from ..agents.storyboard import StoryboardCoordinator
from ..agents.video_editor import VideoEditingService
from ..audio_studio.pipeline import VoiceStudioService
from ..db.studio_store import StudioStore
from ..errors import NotFoundError, WorkerError
from ..library.media_library import MediaLibraryService
from ..media.footage_analysis import FootageAnalysisService
from ..media.transcription import TranscriptionService
from ..security import SessionClaims, extract_bearer_token


class TranscribeRequest(BaseModel):
    project_id: str | None = "proj_default"
    file_id: str
    language: str = Field(default="auto")
    chunk_seconds: int = Field(default=300, ge=30, le=900)
    resume_job_id: str | None = None


class AnalyzeRequest(BaseModel):
    project_id: str | None = "proj_default"
    file_id: str
    sample_interval_sec: float = Field(default=2.0, ge=0.5, le=10.0)


class PreferenceRequest(BaseModel):
    project_id: str | None = "proj_default"
    pref_key: str = Field(min_length=1, max_length=100)
    pref_value: Any


class GenerateStoryboardRequest(BaseModel):
    project_id: str | None = "proj_default"
    title: str = Field(min_length=1, max_length=160)
    transcription_id: str | None = None
    analysis_id: str | None = None
    creative_brief: str = Field(default="", max_length=4000)
    automatic_mode: bool = False
    preferred_provider: str = Field(default="auto")


class ApproveStoryboardRequest(BaseModel):
    approved: bool = True
    automatic_mode: bool | None = None


class RegenerateSceneRequest(BaseModel):
    instruction: str = Field(min_length=1, max_length=1000)
    preferred_provider: str = Field(default="auto")


class VoiceEnhanceRequest(BaseModel):
    project_id: str | None = "proj_default"
    file_id: str
    intensity: float = Field(default=0.65, ge=0.1, le=1.0)
    transcription_id: str | None = None


class View3RenderRequest(BaseModel):
    headline: str = Field(min_length=1, max_length=120)
    subtitle: str = Field(default="View3 Motion Engine", max_length=180)
    duration_seconds: float = Field(default=2.0, ge=0.4, le=12.0)
    fps: int = Field(default=24, ge=12, le=60)
    style: str = Field(default="kinetic_typography")
    accent_hex: str = Field(default="#38bdf8")


class RemotionBriefRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    subtitle: str = Field(default="", max_length=240)
    style_mode: str = Field(default="kinetic_typography")
    accent_color: str = Field(default="#38bdf8")
    duration_seconds: float = Field(default=4.0, ge=1.0, le=30.0)


class RenderVideoRequest(BaseModel):
    storyboard_id: str
    source_file_id: str
    music_library_id: str | None = None
    music_volume: float = Field(default=0.18, ge=0.05, le=0.6)
    color_grade: str = Field(default="cinematic")
    caption_style: str = Field(default="kinetic_highlight")
    caption_position: str = Field(default="bottom")
    sfx_library_id: str | None = None


def build_studio_router() -> APIRouter:
    router = APIRouter(prefix="/v1/studio", tags=["studio-pipeline"])

    def require_session(
        request: Request,
        authorization: str | None = Header(default=None),
    ) -> SessionClaims:
        token = extract_bearer_token(authorization)
        return request.app.state.security.verify_session_token(token)

    def _resolve_uploaded_file(request: Request, file_id: str) -> Path:
        frec = request.app.state.db.get_media_file(file_id)
        if not frec:
            raise NotFoundError(f"Uploaded file '{file_id}' not found.")
        p = Path(frec["storage_path"])
        if not p.exists():
            raise NotFoundError("Stored media file missing on disk.")
        return p

    # --- Phase 3: Transcription ---
    @router.post("/transcribe")
    async def run_transcription(
        body: TranscribeRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        store: StudioStore = request.app.state.studio_store
        svc = TranscriptionService(store=store, settings=request.app.state.settings)
        src = _resolve_uploaded_file(request, body.file_id)
        job = svc.run_chunked_transcription(
            source_path=src,
            project_id=body.project_id,
            source_file_id=body.file_id,
            language=body.language,
            chunk_seconds=body.chunk_seconds,
            resume_job_id=body.resume_job_id,
        )
        request.app.state.db.record_audit(
            action="studio.transcribe",
            permission_tier="MEDIA_PROCESS",
            actor=claims.client_name,
            outcome="completed",
            details={"job_id": job["id"], "chunks": job["completed_chunks"]},
        )
        return {"transcription": job}

    @router.get("/transcriptions")
    async def list_transcriptions(
        request: Request,
        project_id: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"transcriptions": request.app.state.studio_store.list_transcription_jobs(project_id)}

    # --- Phase 3: Footage Analysis ---
    @router.post("/analyze")
    async def run_analysis(
        body: AnalyzeRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        svc = FootageAnalysisService(
            store=request.app.state.studio_store,
            settings=request.app.state.settings,
        )
        src = _resolve_uploaded_file(request, body.file_id)
        analysis = svc.analyze_media(
            source_path=src,
            project_id=body.project_id,
            source_file_id=body.file_id,
            sample_interval_sec=body.sample_interval_sec,
        )
        request.app.state.db.record_audit(
            action="studio.analyze_footage",
            permission_tier="MEDIA_PROCESS",
            actor=claims.client_name,
            outcome="completed",
            details={"analysis_id": analysis["id"], "scenes": len(analysis["scenes"])},
        )
        return {"analysis": analysis}

    @router.get("/analyses")
    async def list_analyses(
        request: Request,
        project_id: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"analyses": request.app.state.studio_store.list_footage_analyses(project_id)}

    @router.get("/keyframes/{analysis_id}/{filename}")
    async def get_keyframe(
        analysis_id: str,
        filename: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        base = (request.app.state.settings.data_dir / "keyframes" / Path(analysis_id).name).resolve()
        target = (base / Path(filename).name).resolve()
        if base not in target.parents or not target.exists():
            raise NotFoundError("Keyframe not found.")
        return FileResponse(path=target, media_type="image/jpeg")

    # --- Phase 3: Personal Media Library & Preferences ---
    @router.post("/library/upload")
    async def upload_library_asset(
        request: Request,
        file: UploadFile = File(...),
        project_id: str | None = Form(default="proj_default"),
        category: str = Form(default="broll"),
        tags: str = Form(default=""),
        visual_description: str = Form(default=""),
        audio_description: str = Form(default=""),
        scene_suitability: str = Form(default=""),
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        lib_dir = (request.app.state.settings.data_dir / "media_library" / Path(category).name).resolve()
        lib_dir.mkdir(parents=True, exist_ok=True)
        raw_name = Path(file.filename or "asset.bin").name
        dest = lib_dir / f"{uuid.uuid4().hex[:8]}_{raw_name}"
        hasher = hashlib.sha256()
        with dest.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                hasher.update(chunk)
                out.write(chunk)
        if dest.stat().st_size == 0:
            dest.unlink(missing_ok=True)
            raise WorkerError("EMPTY_FILE", "Library asset file is empty.", status_code=400)

        tag_list = [t.strip() for t in tags.split(",") if t.strip()]
        lib_svc: MediaLibraryService = request.app.state.media_library
        item = lib_svc.index_asset(
            file_path=dest,
            category=category,
            project_id=project_id,
            tags=tag_list,
            visual_description=visual_description,
            audio_description=audio_description,
            scene_suitability=scene_suitability,
        )
        request.app.state.db.record_audit(
            action="studio.library.upload",
            permission_tier="FILE_EDIT",
            actor=claims.client_name,
            outcome="completed",
            details={"item_id": item["id"], "category": category},
        )
        return {"item": item}

    @router.get("/library")
    async def search_library(
        request: Request,
        q: str = "",
        category: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        lib_svc: MediaLibraryService = request.app.state.media_library
        return {"items": lib_svc.search(query=q, category=category)}

    @router.get("/preferences")
    async def list_preferences(
        request: Request,
        project_id: str | None = "proj_default",
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"preferences": request.app.state.studio_store.list_preferences(project_id)}

    @router.post("/preferences")
    async def set_preference(
        body: PreferenceRequest,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        pref = request.app.state.studio_store.set_preference(
            body.project_id, body.pref_key, body.pref_value
        )
        return {"preference": pref}

    # --- Phase 4: Mandatory Storyboard System ---
    @router.post("/storyboards/generate")
    async def generate_storyboard(
        body: GenerateStoryboardRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        coord: StoryboardCoordinator = request.app.state.storyboard_coordinator
        sb = await coord.generate_storyboard(
            title=body.title,
            project_id=body.project_id,
            transcription_id=body.transcription_id,
            analysis_id=body.analysis_id,
            creative_brief=body.creative_brief,
            automatic_mode=body.automatic_mode,
            preferred_provider=body.preferred_provider,
        )
        request.app.state.db.record_audit(
            action="studio.storyboard.generate",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="completed",
            details={"storyboard_id": sb["id"], "scenes": len(sb["scenes"])},
        )
        return {"storyboard": sb}

    @router.get("/storyboards")
    async def list_storyboards(
        request: Request,
        project_id: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"storyboards": request.app.state.studio_store.list_storyboards(project_id)}

    @router.get("/storyboards/{storyboard_id}")
    async def get_storyboard(
        storyboard_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        sb = request.app.state.studio_store.get_storyboard(storyboard_id)
        if not sb:
            raise NotFoundError(f"Storyboard '{storyboard_id}' not found.")
        return {"storyboard": sb}

    @router.patch("/storyboards/{storyboard_id}/scenes/{scene_number}")
    async def patch_scene(
        storyboard_id: str,
        scene_number: int,
        patch: dict[str, Any],
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        coord: StoryboardCoordinator = request.app.state.storyboard_coordinator
        return {"storyboard": coord.update_scene(storyboard_id, scene_number, patch)}

    @router.post("/storyboards/{storyboard_id}/scenes/{scene_number}/regenerate")
    async def regenerate_scene(
        storyboard_id: str,
        scene_number: int,
        body: RegenerateSceneRequest,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        coord: StoryboardCoordinator = request.app.state.storyboard_coordinator
        sb = await coord.regenerate_scene(
            storyboard_id=storyboard_id,
            scene_number=scene_number,
            instruction=body.instruction,
            preferred_provider=body.preferred_provider,
        )
        return {"storyboard": sb}

    @router.post("/storyboards/{storyboard_id}/approve")
    async def approve_storyboard(
        storyboard_id: str,
        body: ApproveStoryboardRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        sb = request.app.state.studio_store.update_storyboard(
            storyboard_id,
            approved=body.approved,
            automatic_mode=body.automatic_mode,
        )
        if not sb:
            raise NotFoundError(f"Storyboard '{storyboard_id}' not found.")
        request.app.state.db.record_audit(
            action="studio.storyboard.approve",
            permission_tier="READ_ONLY",
            actor=claims.client_name,
            outcome="allowed",
            details={"storyboard_id": storyboard_id, "approved": sb["approved"]},
        )
        return {"storyboard": sb}

    # --- Phase 5: Voice Enhancement Studio ---
    @router.post("/voice/enhance")
    async def enhance_voice(
        body: VoiceEnhanceRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        svc = VoiceStudioService(
            store=request.app.state.studio_store,
            settings=request.app.state.settings,
        )
        src = _resolve_uploaded_file(request, body.file_id)
        job = svc.enhance_audio(
            source_path=src,
            project_id=body.project_id,
            source_file_id=body.file_id,
            intensity=body.intensity,
            transcription_id=body.transcription_id,
        )
        request.app.state.db.record_audit(
            action="studio.voice.enhance",
            permission_tier="MEDIA_PROCESS",
            actor=claims.client_name,
            outcome="completed",
            details={"job_id": job["id"], "intensity": body.intensity},
        )
        return {"audio_job": job}

    @router.get("/voice/jobs")
    async def list_voice_jobs(
        request: Request,
        project_id: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"audio_jobs": request.app.state.studio_store.list_audio_jobs(project_id)}

    @router.get("/voice/jobs/{job_id}/audio/{variant}")
    async def download_voice_variant(
        job_id: str,
        variant: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        job = request.app.state.studio_store.get_audio_job(job_id)
        if not job:
            raise NotFoundError(f"Audio job '{job_id}' not found.")
        job_dir = request.app.state.settings.data_dir / "audio_studio" / job_id
        mapping = {
            "original": (job_dir / "original_48k.wav", "audio/wav", "original.wav"),
            "wav": (Path(job.get("enhanced_wav_path") or ""), "audio/wav", "enhanced.wav"),
            "aac": (Path(job.get("enhanced_aac_path") or ""), "audio/mp4", "enhanced.m4a"),
            "mp3": (Path(job.get("enhanced_mp3_path") or ""), "audio/mpeg", "enhanced.mp3"),
        }
        if variant not in mapping:
            raise WorkerError("INVALID_AUDIO_VARIANT", "Variant must be original, wav, aac, or mp3.", status_code=400)
        path, mime, fname = mapping[variant]
        if not path.exists():
            raise NotFoundError("Audio output missing on disk.")
        return FileResponse(path=path, media_type=mime, filename=fname)

    # --- Phase 6: View3 Motion Graphics (Three.js/WebGL & Remotion Briefs, Zero Blender) ---
    @router.post("/motion/view3")
    async def render_view3_motion(
        body: View3RenderRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        svc = MotionGraphicsService(settings=request.app.state.settings)
        res = svc.render_view3_scene(
            headline=body.headline,
            subtitle=body.subtitle,
            duration_seconds=body.duration_seconds,
            fps=body.fps,
            style=body.style,
            accent_hex=body.accent_hex,
        )
        request.app.state.db.record_audit(
            action="studio.motion.view3_render",
            permission_tier="MEDIA_PROCESS",
            actor=claims.client_name,
            outcome="completed",
            details={"job_id": res["job_id"], "frames": res["frame_count"]},
        )
        return {"motion_job": res}

    @router.post("/motion/remotion-brief")
    async def create_remotion_brief(
        body: RemotionBriefRequest,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        svc = MotionGraphicsService(settings=request.app.state.settings)
        return {"brief": svc.build_remotion_brief(**body.model_dump())}

    @router.get("/motion/{job_id}/preview")
    async def preview_view3_frame(
        job_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        frames_dir = (request.app.state.settings.data_dir / "motion_graphics" / Path(job_id).name / "frames").resolve()
        frames = sorted(frames_dir.glob("frame_*.png"))
        if not frames:
            raise NotFoundError("Rendered View3 frames not found.")
        mid = frames[len(frames) // 2]
        return FileResponse(path=mid, media_type="image/png", filename=mid.name)

    @router.get("/motion/{job_id}/video")
    async def download_view3_video(
        job_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        mp4 = (request.app.state.settings.data_dir / "motion_graphics" / Path(job_id).name / "view3_motion.mp4").resolve()
        if not mp4.exists():
            raise NotFoundError("Rendered View3 MP4 video not found.")
        return FileResponse(path=mp4, media_type="video/mp4", filename=f"{job_id}.mp4")

    # --- Phase 6 & 7: Video Render + Post-Render QC ---
    @router.post("/render")
    async def render_video(
        body: RenderVideoRequest,
        request: Request,
        claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        src = _resolve_uploaded_file(request, body.source_file_id)
        music_path = None
        if body.music_library_id:
            mitem = request.app.state.studio_store.get_library_item(body.music_library_id)
            if mitem:
                music_path = Path(mitem["storage_path"])

        sfx_path = None
        if body.sfx_library_id:
            sitem = request.app.state.studio_store.get_library_item(body.sfx_library_id)
            if sitem:
                sfx_path = Path(sitem["storage_path"])

        editor = VideoEditingService(
            store=request.app.state.studio_store,
            settings=request.app.state.settings,
        )
        job = editor.render_from_storyboard(
            storyboard_id=body.storyboard_id,
            source_video_path=src,
            music_path=music_path,
            music_volume=body.music_volume,
            color_grade=body.color_grade,
            caption_style=body.caption_style,
            caption_position=body.caption_position,
            sfx_path=sfx_path,
        )
        qc = QualityControlService(
            store=request.app.state.studio_store,
            settings=request.app.state.settings,
        )
        qc_report = qc.inspect_render_job(job["id"])
        updated = request.app.state.studio_store.get_render_job(job["id"])
        request.app.state.db.record_audit(
            action="studio.video.render",
            permission_tier="MEDIA_PROCESS",
            actor=claims.client_name,
            outcome="completed" if qc_report["passed"] else "failed",
            details={"render_job_id": job["id"], "qc_passed": qc_report["passed"]},
        )
        return {"render_job": updated}

    @router.get("/renders")
    async def list_renders(
        request: Request,
        project_id: str | None = None,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        return {"render_jobs": request.app.state.studio_store.list_render_jobs(project_id)}

    @router.get("/renders/{job_id}/download")
    async def download_rendered_mp4(
        job_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        job = request.app.state.studio_store.get_render_job(job_id)
        if not job or not job.get("output_mp4_path"):
            raise NotFoundError("Render output not found.")
        p = Path(job["output_mp4_path"])
        if not p.exists():
            raise NotFoundError("Rendered MP4 missing on disk.")
        return FileResponse(path=p, media_type="video/mp4", filename=f"{job_id}.mp4")

    @router.post("/renders/{job_id}/qc")
    async def rerun_qc(
        job_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> dict[str, Any]:
        qc = QualityControlService(
            store=request.app.state.studio_store,
            settings=request.app.state.settings,
        )
        report = qc.inspect_render_job(job_id)
        return {"render_job": request.app.state.studio_store.get_render_job(job_id), "qc_report": report}

    @router.get("/storyboards/{storyboard_id}/premiere-xml")
    async def download_premiere_xml(
        storyboard_id: str,
        source_file_id: str,
        request: Request,
        _claims: SessionClaims = Depends(require_session),
    ) -> FileResponse:
        src = _resolve_uploaded_file(request, source_file_id)
        editor = VideoEditingService(
            store=request.app.state.studio_store,
            settings=request.app.state.settings,
        )
        xml_path = editor.export_premiere_xml(storyboard_id=storyboard_id, source_video_path=src)
        return FileResponse(path=xml_path, media_type="application/xml", filename=xml_path.name)

    return router

from __future__ import annotations

import json
import re
from typing import Any

from ..db.studio_store import StudioStore
from ..errors import NotFoundError, WorkerError
from ..library.media_library import MediaLibraryService
from ..providers.llm import ProviderRouter


def _extract_json(raw: str) -> dict[str, Any]:
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise WorkerError("STORYBOARD_INVALID_JSON", f"Storyboard LLM returned invalid JSON: {exc}", status_code=502) from exc
    if not isinstance(data, dict) or not isinstance(data.get("scenes"), list):
        raise WorkerError("STORYBOARD_INVALID_SHAPE", "Storyboard must include a 'scenes' list.", status_code=502)
    return data


def _normalize_scene(raw: dict[str, Any], index: int) -> dict[str, Any]:
    start = max(0.0, float(raw.get("start_time", (index - 1) * 5.0)))
    end = max(start + 0.5, float(raw.get("end_time", start + 5.0)))
    return {
        "scene_number": int(raw.get("scene_number", index)),
        "start_time": round(start, 2),
        "end_time": round(end, 2),
        "dialogue": str(raw.get("dialogue", "")).strip(),
        "visual_description": str(raw.get("visual_description", "")).strip() or "Primary subject framing",
        "audience_emotion": str(raw.get("audience_emotion", "curiosity")).strip(),
        "editing_purpose": str(raw.get("editing_purpose", "retain attention and clarify point")).strip(),
        "camera_movement": str(raw.get("camera_movement", "subtle push-in")).strip(),
        "main_visual": str(raw.get("main_visual", "speaker")).strip(),
        "broll_recommendation": str(raw.get("broll_recommendation", "none")).strip(),
        "broll_asset_id": raw.get("broll_asset_id"),
        "ai_video_requirement": str(raw.get("ai_video_requirement", "none")).strip(),
        "ai_video_asset_id": raw.get("ai_video_asset_id"),
        "on_screen_text": str(raw.get("on_screen_text", "")).strip(),
        "text_animation": str(raw.get("text_animation", "kinetic_pop")).strip(),
        "motion_graphics_description": str(raw.get("motion_graphics_description", "clean subtitle highlight")).strip(),
        "sound_effect": str(raw.get("sound_effect", "none")).strip(),
        "music_direction": str(raw.get("music_direction", "subtle ambient bed")).strip(),
        "transition": str(raw.get("transition", "cut")).strip(),
        "reason_for_visual": str(raw.get("reason_for_visual", "Matches spoken emphasis.")).strip(),
        "edit_technique": str(raw.get("edit_technique", "cut")).strip(),
        "zoom_factor": float(raw.get("zoom_factor", 1.0)),
    }


class StoryboardCoordinator:
    """Coordinates Director, Storytelling, Storyboard, and Library Matching in one consolidated LLM pass."""

    def __init__(self, store: StudioStore, router: ProviderRouter, library: MediaLibraryService) -> None:
        self.store = store
        self.router = router
        self.library = library

    async def generate_storyboard(
        self,
        title: str,
        project_id: str | None = "proj_default",
        transcription_id: str | None = None,
        analysis_id: str | None = None,
        creative_brief: str = "",
        automatic_mode: bool = False,
        preferred_provider: str = "auto",
    ) -> dict[str, Any]:
        transcript_text = ""
        segments_summary = ""
        if transcription_id:
            tr = self.store.get_transcription_job(transcription_id)
            if not tr:
                raise NotFoundError(f"Transcription '{transcription_id}' not found.")
            transcript_text = tr.get("full_text", "")
            segs = tr.get("segments", [])[:40]
            segments_summary = json.dumps(
                [{"start": s["start"], "end": s["end"], "text": s["text"]} for s in segs]
            )

        analysis_summary = ""
        if analysis_id:
            ana = self.store.get_footage_analysis(analysis_id)
            if not ana:
                raise NotFoundError(f"Footage analysis '{analysis_id}' not found.")
            analysis_summary = json.dumps(
                {
                    "duration_seconds": ana["duration_seconds"],
                    "scenes": ana["scenes"][:25],
                    "silences": ana["silences"][:15],
                }
            )

        prefs = self.store.list_preferences(project_id)
        prompt = (
            "You are acting as Director Agent, Storytelling Agent, and Storyboard Agent together.\n"
            "Generate a complete, cohesive production storyboard as strict JSON.\n"
            "Every scene MUST tie directly to the script, audience psychology, and natural pacing—no random transitions.\n"
            "JSON Schema:\n"
            '{"storytelling_arc": "...", "scenes": [{"scene_number": 1, "start_time": 0.0, "end_time": 5.0, '
            '"dialogue": "...", "visual_description": "...", "audience_emotion": "...", "editing_purpose": "...", '
            '"camera_movement": "...", "main_visual": "...", "broll_recommendation": "...", '
            '"ai_video_requirement": "...", "on_screen_text": "...", "text_animation": "...", '
            '"motion_graphics_description": "...", "sound_effect": "...", "music_direction": "...", '
            '"transition": "cut|j_cut|l_cut|dissolve", "reason_for_visual": "...", '
            '"edit_technique": "cut|j_cut|l_cut|jump_cut", "zoom_factor": 1.0}]}\n'
            f"TITLE: {title}\n"
            f"CREATIVE BRIEF: {creative_brief or 'Professional engaging edit'}\n"
            f"USER PREFERENCES: {json.dumps(prefs[:10])}\n"
            f"TRANSCRIPT SEGMENTS: {segments_summary or transcript_text[:4000] or 'No transcript provided yet; structure around creative brief.'}\n"
            f"FOOTAGE ANALYSIS: {analysis_summary or 'N/A'}"
        )

        llm_res = await self.router.generate_chat(
            [{"role": "user", "content": prompt}],
            preferred_provider=preferred_provider,
            fast_mode=False,
        )
        parsed = _extract_json(llm_res.content)
        scenes = [_normalize_scene(s, idx) for idx, s in enumerate(parsed["scenes"], start=1)]

        # Auto-match available B-roll or AI clips from local Media Library
        for scene in scenes:
            broll_q = scene.get("broll_recommendation", "")
            if broll_q and broll_q.lower() != "none":
                matches = self.library.search(broll_q, category="broll", limit=1)
                if matches:
                    scene["broll_asset_id"] = matches[0]["id"]
            ai_q = scene.get("ai_video_requirement", "")
            if ai_q and ai_q.lower() != "none":
                ai_matches = self.library.search(ai_q, category="ai_clip", limit=1)
                if ai_matches:
                    scene["ai_video_asset_id"] = ai_matches[0]["id"]

        return self.store.create_storyboard(
            project_id=project_id,
            title=title,
            transcription_id=transcription_id,
            analysis_id=analysis_id,
            automatic_mode=automatic_mode,
            provider=llm_res.provider,
            model=llm_res.model,
            storytelling_arc=str(parsed.get("storytelling_arc", "")),
            scenes=scenes,
        )

    def update_scene(self, storyboard_id: str, scene_number: int, patch: dict[str, Any]) -> dict[str, Any]:
        sb = self.store.get_storyboard(storyboard_id)
        if not sb:
            raise NotFoundError(f"Storyboard '{storyboard_id}' not found.")
        scenes = sb["scenes"]
        found = False
        for idx, sc in enumerate(scenes):
            if int(sc["scene_number"]) == int(scene_number):
                merged = {**sc, **patch, "scene_number": int(scene_number)}
                scenes[idx] = _normalize_scene(merged, int(scene_number))
                found = True
                break
        if not found:
            raise NotFoundError(f"Scene {scene_number} not found in storyboard.")
        # Editing invalidates prior approval so user reviews final edits
        return self.store.update_storyboard(storyboard_id, approved=False, scenes=scenes) or sb

    async def regenerate_scene(
        self,
        storyboard_id: str,
        scene_number: int,
        instruction: str,
        preferred_provider: str = "auto",
    ) -> dict[str, Any]:
        sb = self.store.get_storyboard(storyboard_id)
        if not sb:
            raise NotFoundError(f"Storyboard '{storyboard_id}' not found.")
        target = next((s for s in sb["scenes"] if int(s["scene_number"]) == int(scene_number)), None)
        if not target:
            raise NotFoundError(f"Scene {scene_number} not found.")

        prompt = (
            "Regenerate ONLY this single storyboard scene according to the user's instruction. "
            "Return strict JSON with a single key 'scenes': [ { ... } ] preserving start_time and end_time.\n"
            f"CURRENT SCENE: {json.dumps(target)}\n"
            f"USER INSTRUCTION: {instruction}"
        )
        llm_res = await self.router.generate_chat(
            [{"role": "user", "content": prompt}],
            preferred_provider=preferred_provider,
            fast_mode=False,
        )
        parsed = _extract_json(llm_res.content)
        new_scene = _normalize_scene(parsed["scenes"][0], scene_number)
        return self.update_scene(storyboard_id, scene_number, new_scene)

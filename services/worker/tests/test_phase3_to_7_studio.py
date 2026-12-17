from __future__ import annotations

import subprocess
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.media.transcription import resolve_ffmpeg, verify_monotonic_timestamps


@pytest.fixture()
def studio_client(tmp_path: Path):
    settings = Settings(
        data_dir=tmp_path / "data",
        WORKER_HOST="127.0.0.1",
        WORKER_PORT=8742,
        WORKER_BOOTSTRAP_SECRET="studio-secret",
        WORKER_ALLOWED_ORIGINS="http://localhost:3000",
        GEMINI_API_KEY="",
        GROQ_API_KEY="",
        OLLAMA_BASE_URL="http://127.0.0.1:59999",
    )
    app = create_app(settings)
    with TestClient(app) as client:
        code = client.post(
            "/internal/pairing-code",
            headers={"X-Bootstrap-Secret": "studio-secret"},
        ).json()["pairing_code"]
        token = client.post(
            "/pair/exchange",
            json={"pairing_code": code, "client_name": "studio-pytest"},
            headers={"Origin": "http://localhost:3000"},
        ).json()["session_token"]
        yield client, {"Authorization": f"Bearer {token}"}, app, tmp_path / "data"


def _make_test_mp4(dest: Path, duration: float = 2.0) -> None:
    ffmpeg = resolve_ffmpeg()
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"testsrc=size=640x360:rate=24:duration={duration}",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=440:duration={duration}",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
            str(dest),
        ],
        check=True,
        capture_output=True,
    )


def test_monotonic_timestamp_verifier():
    raw = [
        {"start": 5.0, "end": 7.0, "text": "Second", "words": [{"word": "Second", "start": 5.0, "end": 6.8}]},
        {"start": 1.0, "end": 3.0, "text": "First", "words": [{"word": "First", "start": 1.0, "end": 2.9}]},
    ]
    out = verify_monotonic_timestamps(raw)
    assert [s["text"] for s in out] == ["First", "Second"]
    assert out[0]["end"] <= out[1]["start"]


def test_chunked_transcription_and_footage_analysis(studio_client, tmp_path: Path):
    client, headers, _app, _data_dir = studio_client
    sample_mp4 = tmp_path / "sample.mp4"
    _make_test_mp4(sample_mp4, duration=2.0)

    up = client.post(
        "/v1/files/upload",
        headers=headers,
        data={"project_id": "proj_default"},
        files={"file": ("sample.mp4", sample_mp4.read_bytes(), "video/mp4")},
    )
    assert up.status_code == 200
    file_id = up.json()["file"]["id"]

    # Footage analysis with OpenCV + FFmpeg
    ana_res = client.post(
        "/v1/studio/analyze",
        headers=headers,
        json={"project_id": "proj_default", "file_id": file_id, "sample_interval_sec": 0.5},
    )
    assert ana_res.status_code == 200, ana_res.text
    analysis = ana_res.json()["analysis"]
    assert analysis["width"] == 640
    assert analysis["height"] == 360
    assert len(analysis["scenes"]) >= 1
    kf_name = analysis["scenes"][0]["keyframe_filename"]
    assert kf_name
    kf_res = client.get(f"/v1/studio/keyframes/{analysis['id']}/{kf_name}", headers=headers)
    assert kf_res.status_code == 200

    # Chunked whisper.cpp transcription
    tr_res = client.post(
        "/v1/studio/transcribe",
        headers=headers,
        json={"project_id": "proj_default", "file_id": file_id, "language": "en", "chunk_seconds": 30},
    )
    assert tr_res.status_code == 200, tr_res.text
    tr = tr_res.json()["transcription"]
    assert tr["status"] == "completed"
    assert tr["completed_chunks"] == tr["total_chunks"] == 1


def test_media_library_search_and_preferences(studio_client, tmp_path: Path):
    client, headers, _app, _data_dir = studio_client
    clip = tmp_path / "broll_city.mp4"
    _make_test_mp4(clip, duration=1.0)

    up = client.post(
        "/v1/studio/library/upload",
        headers=headers,
        data={
            "project_id": "proj_default",
            "category": "broll",
            "tags": "city,night,drone,cinematic",
            "visual_description": "Aerial night skyline with glowing skyscrapers",
            "scene_suitability": "tech intro or motivational hook",
        },
        files={"file": ("broll_city.mp4", clip.read_bytes(), "video/mp4")},
    )
    assert up.status_code == 200
    assert up.json()["item"]["duration_seconds"] is not None

    search = client.get("/v1/studio/library?q=cinematic+skyscrapers&category=broll", headers=headers)
    assert search.status_code == 200
    items = search.json()["items"]
    assert len(items) == 1
    assert items[0]["relevance_score"] > 0

    pref = client.post(
        "/v1/studio/preferences",
        headers=headers,
        json={"project_id": "proj_default", "pref_key": "subtitle_color", "pref_value": "#38BDF8"},
    )
    assert pref.status_code == 200
    prefs = client.get("/v1/studio/preferences?project_id=proj_default", headers=headers).json()["preferences"]
    assert any(p["pref_key"] == "subtitle_color" and p["pref_value"] == "#38BDF8" for p in prefs)


def test_voice_enhancement_and_exports(studio_client, tmp_path: Path):
    client, headers, _app, _data_dir = studio_client
    wav_src = tmp_path / "voice.wav"
    ffmpeg = resolve_ffmpeg()
    subprocess.run(
        [ffmpeg, "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=1.2", str(wav_src)],
        check=True,
        capture_output=True,
    )
    file_id = client.post(
        "/v1/files/upload",
        headers=headers,
        data={"project_id": "proj_default"},
        files={"file": ("voice.wav", wav_src.read_bytes(), "audio/wav")},
    ).json()["file"]["id"]

    enh = client.post(
        "/v1/studio/voice/enhance",
        headers=headers,
        json={"project_id": "proj_default", "file_id": file_id, "intensity": 0.7},
    )
    assert enh.status_code == 200, enh.text
    job = enh.json()["audio_job"]
    assert job["status"] == "completed"
    assert "enhanced" in job["metrics"]

    for variant in ("original", "wav", "aac", "mp3"):
        dl = client.get(f"/v1/studio/voice/jobs/{job['id']}/audio/{variant}", headers=headers)
        assert dl.status_code == 200 and len(dl.content) > 100


def test_storyboard_approval_gate_render_and_qc(studio_client, tmp_path: Path):
    client, headers, app, _data_dir = studio_client
    src_mp4 = tmp_path / "episode.mp4"
    _make_test_mp4(src_mp4, duration=3.0)
    file_id = client.post(
        "/v1/files/upload",
        headers=headers,
        data={"project_id": "proj_default"},
        files={"file": ("episode.mp4", src_mp4.read_bytes(), "video/mp4")},
    ).json()["file"]["id"]

    # Insert deterministic storyboard via store (tests gate, editing, render, QC without external LLM dependency)
    sb = app.state.studio_store.create_storyboard(
        project_id="proj_default",
        title="Episode 1 Edit",
        transcription_id=None,
        analysis_id=None,
        automatic_mode=False,
        provider="manual",
        model="none",
        storytelling_arc="Hook -> Core Insight",
        scenes=[
            {
                "scene_number": 1,
                "start_time": 0.0,
                "end_time": 1.5,
                "dialogue": "Welcome to Hyder AI Studio",
                "visual_description": "Main speaker intro",
                "audience_emotion": "curiosity",
                "editing_purpose": "hook",
                "camera_movement": "push-in",
                "main_visual": "speaker",
                "broll_recommendation": "none",
                "broll_asset_id": None,
                "ai_video_requirement": "none",
                "ai_video_asset_id": None,
                "on_screen_text": "HYDER AI STUDIO",
                "text_animation": "kinetic",
                "motion_graphics_description": "title callout",
                "sound_effect": "none",
                "music_direction": "subtle",
                "transition": "cut",
                "reason_for_visual": "Strong opener",
                "edit_technique": "cut",
                "zoom_factor": 1.1,
            },
            {
                "scene_number": 2,
                "start_time": 1.5,
                "end_time": 2.8,
                "dialogue": "Automated local editing",
                "visual_description": "Close emphasis",
                "audience_emotion": "trust",
                "editing_purpose": "payoff",
                "camera_movement": "static",
                "main_visual": "speaker",
                "broll_recommendation": "none",
                "broll_asset_id": None,
                "ai_video_requirement": "none",
                "ai_video_asset_id": None,
                "on_screen_text": "PHASE 6 READY",
                "text_animation": "fade",
                "motion_graphics_description": "lower third",
                "sound_effect": "none",
                "music_direction": "subtle",
                "transition": "cut",
                "reason_for_visual": "Closing beat",
                "edit_technique": "j_cut",
                "zoom_factor": 1.0,
            },
        ],
    )

    # Render MUST fail with 409 before approval
    blocked = client.post(
        "/v1/studio/render",
        headers=headers,
        json={"storyboard_id": sb["id"], "source_file_id": file_id},
    )
    assert blocked.status_code == 409
    assert blocked.json()["error_code"] == "STORYBOARD_NOT_APPROVED"

    # Approve storyboard & render
    apr = client.post(f"/v1/studio/storyboards/{sb['id']}/approve", headers=headers, json={"approved": True})
    assert apr.status_code == 200 and apr.json()["storyboard"]["approved"] is True

    rnd = client.post(
        "/v1/studio/render",
        headers=headers,
        json={"storyboard_id": sb["id"], "source_file_id": file_id},
    )
    assert rnd.status_code == 200, rnd.text
    rjob = rnd.json()["render_job"]
    assert rjob["status"] == "completed"
    qc = rjob["qc_report"]
    assert qc["passed"] is True
    assert qc["has_video"] is True and qc["has_audio"] is True and qc["has_subtitles"] is True
    assert len(qc["representative_frames"]) >= 2

    mp4_dl = client.get(f"/v1/studio/renders/{rjob['id']}/download", headers=headers)
    assert mp4_dl.status_code == 200 and len(mp4_dl.content) > 5000

    # Export Adobe Premiere Pro XMEML timeline XML
    xml_res = client.get(
        f"/v1/studio/storyboards/{sb['id']}/premiere-xml?source_file_id={file_id}",
        headers=headers,
    )
    assert xml_res.status_code == 200
    assert b"<xmeml version=\"4\">" in xml_res.content
    assert b"Scene 1" in xml_res.content


def test_ms_office_tools_and_whatsapp_approval(studio_client):
    client, headers, _app, _data_dir = studio_client

    # Create and read Word .docx inside workspace
    w_create = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "office_create_word",
            "args": {
                "path": "office/script_notes.docx",
                "title": "Episode Brief",
                "paragraphs": ["Opening hook and story pacing overview."],
                "bullets": ["Tight J-cuts", "Premiere XML ready"],
            },
        },
    )
    assert w_create.status_code == 200, w_create.text
    assert w_create.json()["result"]["relative_path"] == "office/script_notes.docx"

    w_read = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "office_read_word",
            "args": {"path": "office/script_notes.docx"},
        },
    )
    assert w_read.status_code == 200
    assert "Episode Brief" in w_read.json()["result"]["paragraphs"]

    # Create and read Excel .xlsx
    x_create = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "office_create_excel",
            "args": {
                "path": "office/shot_list.xlsx",
                "sheet_name": "Shots",
                "headers": ["Scene", "Time", "Notes"],
                "rows": [[1, "0:00-0:15", "Hook closeup"]],
            },
        },
    )
    assert x_create.status_code == 200
    x_read = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "office_read_excel",
            "args": {"path": "office/shot_list.xlsx"},
        },
    )
    assert x_read.status_code == 200
    assert x_read.json()["result"]["sheets"]["Shots"][1][0] == 1

    # Create PowerPoint .pptx
    p_create = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "office_create_powerpoint",
            "args": {
                "path": "office/pitch.pptx",
                "title": "Hyder Studio Deck",
                "subtitle": "Production Summary",
                "slides": [{"heading": "Editing Engine", "bullets": ["Premiere XML", "Audio -16 LUFS"]}],
            },
        },
    )
    assert p_create.status_code == 200
    assert p_create.json()["result"]["slide_count"] == 2

    # WhatsApp draft MUST require explicit user confirmation
    wa_res = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "whatsapp_open_draft",
            "args": {"phone_number": "923001234567", "message": "Edit export ready!"},
        },
    )
    assert wa_res.status_code == 200
    assert wa_res.json()["requires_approval"] is True


def test_view3_motion_scene_render(studio_client):
    client, headers, _app, _data_dir = studio_client
    res = client.post(
        "/v1/studio/motion/view3",
        headers=headers,
        json={
            "headline": "HYDER VIEW3 STUDIO",
            "subtitle": "Zero-Blender 3D Engine",
            "duration_seconds": 0.5,
            "fps": 24,
            "style": "3d_infographic_stage",
            "accent_hex": "#38bdf8",
        },
    )
    assert res.status_code == 200, res.text
    mjob = res.json()["motion_job"]
    assert mjob["engine"] == "view3_webgl_remotion"
    assert mjob["frame_count"] == 12
    prev = client.get(f"/v1/studio/motion/{mjob['job_id']}/preview", headers=headers)
    assert prev.status_code == 200 and prev.content.startswith(b"\x89PNG")
    vid = client.get(f"/v1/studio/motion/{mjob['job_id']}/video", headers=headers)
    assert vid.status_code == 200 and len(vid.content) > 1000

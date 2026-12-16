from __future__ import annotations

import hashlib
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture()
def worker_client(tmp_path: Path):
    settings = Settings(
        data_dir=tmp_path / "data",
        WORKER_HOST="127.0.0.1",
        WORKER_PORT=8742,
        WORKER_BOOTSTRAP_SECRET="test-bootstrap-secret",
        WORKER_ALLOWED_ORIGINS="http://localhost:3000,http://tauri.localhost",
        GEMINI_API_KEY="",
        GROQ_API_KEY="",
        OLLAMA_BASE_URL="http://127.0.0.1:59999",  # unreachable local port
    )
    app = create_app(settings)
    with TestClient(app) as client:
        yield client, app


def _pair(client: TestClient, app) -> str:
    res = client.post(
        "/internal/pairing-code",
        headers={"X-Bootstrap-Secret": "test-bootstrap-secret"},
    )
    assert res.status_code == 200
    code = res.json()["pairing_code"]

    ex = client.post(
        "/pair/exchange",
        json={"pairing_code": code, "client_name": "pytest-suite"},
        headers={"Origin": "http://localhost:3000"},
    )
    assert ex.status_code == 200
    return ex.json()["session_token"]


def test_health_and_origin_validation(worker_client):
    client, _app = worker_client

    ok = client.get("/health", headers={"Origin": "http://localhost:3000"})
    assert ok.status_code == 200
    body = ok.json()
    assert body["status"] == "healthy"
    assert body["sqlite_ok"] is True
    assert body["host"] == "127.0.0.1"

    bad = client.get("/health", headers={"Origin": "https://evil.example.com"})
    assert bad.status_code == 403
    assert bad.json()["error_code"] == "ORIGIN_FORBIDDEN"


def test_pairing_lifecycle_and_auth_enforcement(worker_client):
    client, app = worker_client

    # Unauthenticated deep health must fail
    unauth = client.get("/v1/health/deep")
    assert unauth.status_code == 401

    # Invalid bootstrap secret must fail
    bad_boot = client.post("/internal/pairing-code", headers={"X-Bootstrap-Secret": "wrong"})
    assert bad_boot.status_code == 403

    # Exchange single-use pairing code
    code_res = client.post(
        "/internal/pairing-code",
        headers={"X-Bootstrap-Secret": "test-bootstrap-secret"},
    )
    code = code_res.json()["pairing_code"]

    first = client.post("/pair/exchange", json={"pairing_code": code, "client_name": "tauri"})
    assert first.status_code == 200
    token = first.json()["session_token"]

    # Reusing same pairing code must fail
    second = client.post("/pair/exchange", json={"pairing_code": code, "client_name": "tauri"})
    assert second.status_code == 401
    assert second.json()["error_code"] == "PAIRING_CODE_USED"

    # Deep health succeeds with token
    deep = client.get("/v1/health/deep", headers={"Authorization": f"Bearer {token}"})
    assert deep.status_code == 200
    assert deep.json()["counts"]["projects"] >= 1

    # Refresh rotates token and revokes old one
    refreshed = client.post("/pair/refresh", headers={"Authorization": f"Bearer {token}"})
    assert refreshed.status_code == 200
    new_token = refreshed.json()["session_token"]
    assert new_token != token

    old_check = client.get("/v1/health/deep", headers={"Authorization": f"Bearer {token}"})
    assert old_check.status_code == 401

    # Revoke new token
    rev = client.post("/pair/revoke", headers={"Authorization": f"Bearer {new_token}"})
    assert rev.status_code == 200
    rev_check = client.get("/v1/health/deep", headers={"Authorization": f"Bearer {new_token}"})
    assert rev_check.status_code == 401


def test_projects_tasks_and_honest_unconfigured_chat(worker_client):
    client, app = worker_client
    token = _pair(client, app)
    headers = {"Authorization": f"Bearer {token}"}

    # Create project
    p_res = client.post(
        "/v1/projects",
        headers=headers,
        json={"name": "Documentary Edit", "description": "Phase 1 test project"},
    )
    assert p_res.status_code == 200
    pid = p_res.json()["project"]["id"]

    # Unconfigured LLM must fail honestly with 503 PROVIDER_NOT_CONFIGURED (never fake response)
    chat_fail = client.post(
        "/v1/chat",
        headers=headers,
        json={"project_id": pid, "message": "Plan my workflow"},
    )
    assert chat_fail.status_code == 503
    assert chat_fail.json()["error_code"] == "PROVIDER_NOT_CONFIGURED"

    # Record a server-proxied verified chat turn
    rec = client.post(
        "/v1/chat/record",
        headers=headers,
        json={
            "project_id": pid,
            "user_message": "Hello agent",
            "assistant_message": "Ready to assist.",
            "provider": "gemini",
            "model": "gemini-2.5-flash",
        },
    )
    assert rec.status_code == 200

    hist = client.get(f"/v1/chat?project_id={pid}", headers=headers)
    assert hist.status_code == 200
    assert len(hist.json()["messages"]) == 3  # 1 failed user msg + 2 recorded msgs

    # Create & cancel a task
    t_res = client.post(
        "/v1/tasks",
        headers=headers,
        json={"project_id": pid, "task_type": "manual_note", "title": "Check timeline"},
    )
    assert t_res.status_code == 200
    tid = t_res.json()["task"]["id"]

    cancel_res = client.post(f"/v1/tasks/{tid}/cancel", headers=headers)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["task"]["status"] == "cancelled"


def test_file_and_voice_upload_and_audit(worker_client):
    client, app = worker_client
    token = _pair(client, app)
    headers = {"Authorization": f"Bearer {token}"}

    payload = b"WEBM_FAKE_HEADER_AUDIO_BYTES_123456"
    expected_sha = hashlib.sha256(payload).hexdigest()

    up = client.post(
        "/v1/files/upload",
        headers=headers,
        data={"project_id": "proj_default", "media_kind": "voice_recording", "duration_seconds": "2.5"},
        files={"file": ("../../voice-note.webm", payload, "audio/webm")},
    )
    assert up.status_code == 200
    frec = up.json()["file"]
    assert frec["sha256"] == expected_sha
    assert frec["media_kind"] == "voice_recording"
    assert ".." not in frec["filename"]

    dl = client.get(f"/v1/files/{frec['id']}/download", headers=headers)
    assert dl.status_code == 200
    assert dl.content == payload

    # Unsupported extension rejected
    bad_ext = client.post(
        "/v1/files/upload",
        headers=headers,
        files={"file": ("payload.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400
    assert bad_ext.json()["error_code"] == "UNSUPPORTED_FILE_TYPE"

    # Empty file rejected
    empty = client.post(
        "/v1/files/upload",
        headers=headers,
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty.status_code == 400
    assert empty.json()["error_code"] == "EMPTY_FILE"

    # Audit log captures uploads and pairing
    audit = client.get("/v1/audit", headers=headers)
    assert audit.status_code == 200
    actions = [a["action"] for a in audit.json()["audit_logs"]]
    assert "file.upload" in actions
    assert "pair.exchange" in actions

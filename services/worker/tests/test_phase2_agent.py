from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.automation.browser_pw import validate_safe_url
from app.config import Settings
from app.errors import WorkerError
from app.main import create_app


@pytest.fixture()
def agent_client(tmp_path: Path):
    settings = Settings(
        data_dir=tmp_path / "data",
        WORKER_HOST="127.0.0.1",
        WORKER_PORT=8742,
        WORKER_BOOTSTRAP_SECRET="phase2-secret",
        WORKER_ALLOWED_ORIGINS="http://localhost:3000",
        GEMINI_API_KEY="",
        GROQ_API_KEY="",
        OLLAMA_BASE_URL="http://127.0.0.1:59999",
    )
    app = create_app(settings)
    with TestClient(app) as client:
        code_res = client.post(
            "/internal/pairing-code",
            headers={"X-Bootstrap-Secret": "phase2-secret"},
        )
        code = code_res.json()["pairing_code"]
        ex = client.post(
            "/pair/exchange",
            json={"pairing_code": code, "client_name": "phase2-pytest"},
            headers={"Origin": "http://localhost:3000"},
        )
        token = ex.json()["session_token"]
        yield client, {"Authorization": f"Bearer {token}"}, tmp_path / "data"


def test_tool_catalog_and_discovered_apps(agent_client):
    client, headers, _ = agent_client
    res = client.get("/v1/agent/tools", headers=headers)
    assert res.status_code == 200
    data = res.json()
    tool_names = {t["name"] for t in data["tools"]}
    assert {"list_workspace_files", "write_workspace_file", "delete_workspace_file", "browser_inspect_page"} <= tool_names
    app_ids = {a["id"] for a in data["apps"]}
    assert {"premiere_pro", "chrome", "ms_word", "ms_excel", "ms_powerpoint", "whatsapp", "explorer"} <= app_ids


def test_workspace_sandbox_and_destructive_approval_flow(agent_client):
    client, headers, data_dir = agent_client

    # Path escape must be blocked with 403
    escape = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={"project_id": "proj_default", "tool_name": "read_document", "args": {"path": "../../secret.txt"}},
    )
    assert escape.status_code == 403
    assert escape.json()["error_code"] == "PATH_OUTSIDE_WORKSPACE"

    # Multi-step run: create file -> destructive delete (pauses) -> list files
    run_res = client.post(
        "/v1/agent/runs",
        headers=headers,
        json={
            "project_id": "proj_default",
            "goal": "Write note then delete with approval",
            "explicit_steps": [
                {
                    "title": "Write temporary note",
                    "tool_name": "write_workspace_file",
                    "rationale": "Create test file",
                    "args": {"path": "notes/temp.txt", "content": "hello hyder"},
                },
                {
                    "title": "Delete temporary note",
                    "tool_name": "delete_workspace_file",
                    "rationale": "Cleanup after check",
                    "args": {"path": "notes/temp.txt"},
                },
                {
                    "title": "Verify workspace state",
                    "tool_name": "list_workspace_files",
                    "rationale": "Confirm deletion",
                    "args": {"subfolder": "notes"},
                },
            ],
        },
    )
    assert run_res.status_code == 200
    run = run_res.json()["run"]
    assert run["status"] == "awaiting_approval"
    assert run["steps"][0]["status"] == "completed"
    assert run["steps"][1]["status"] == "awaiting_approval"

    created_file = data_dir / "projects" / "proj_default" / "notes" / "temp.txt"
    assert created_file.exists()

    # Pending approval exists
    aprs = client.get("/v1/agent/approvals?status=pending", headers=headers).json()["approvals"]
    assert len(aprs) == 1
    apr_id = aprs[0]["id"]

    # Approve and verify run resumes to completion
    resolved = client.post(
        f"/v1/agent/approvals/{apr_id}/resolve",
        headers=headers,
        json={"decision": "approve"},
    )
    assert resolved.status_code == 200
    final_run = resolved.json()["run"]
    assert final_run["status"] == "completed"
    assert final_run["steps"][1]["status"] == "completed"
    assert final_run["steps"][2]["status"] == "completed"
    assert not created_file.exists()


def test_rejection_and_restricted_script_sandbox(agent_client):
    client, headers, data_dir = agent_client

    # Write script inside scripts/
    w = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "write_workspace_file",
            "args": {"path": "scripts/calc.py", "content": "print('OK_CALC_42')"},
        },
    )
    assert w.status_code == 200

    # Executing script requires confirmation first
    exec_req = client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "run_restricted_script",
            "args": {"path": "scripts/calc.py"},
        },
    )
    assert exec_req.status_code == 200
    assert exec_req.json()["requires_approval"] is True
    apr_id = exec_req.json()["approval"]["id"]

    # Approve script execution
    res = client.post(
        f"/v1/agent/approvals/{apr_id}/resolve",
        headers=headers,
        json={"decision": "approve"},
    )
    assert res.status_code == 200
    out = res.json()["execution"]["result"]
    assert out["exit_code"] == 0
    assert "OK_CALC_42" in out["stdout"]

    # Rejection cancels run and keeps file intact
    client.post(
        "/v1/agent/tools/execute",
        headers=headers,
        json={
            "project_id": "proj_default",
            "tool_name": "write_workspace_file",
            "args": {"path": "keep.txt", "content": "stay"},
        },
    )
    run_res = client.post(
        "/v1/agent/runs",
        headers=headers,
        json={
            "project_id": "proj_default",
            "goal": "Reject delete",
            "explicit_steps": [
                {"title": "Delete keep", "tool_name": "delete_workspace_file", "args": {"path": "keep.txt"}}
            ],
        },
    )
    assert run_res.status_code == 200
    assert run_res.json()["run"]["status"] == "awaiting_approval"
    apr2 = client.get("/v1/agent/approvals?status=pending", headers=headers).json()["approvals"][0]
    rej = client.post(
        f"/v1/agent/approvals/{apr2['id']}/resolve",
        headers=headers,
        json={"decision": "reject"},
    )
    assert rej.status_code == 200
    assert rej.json()["run"]["status"] == "cancelled"
    assert (data_dir / "projects" / "proj_default" / "keep.txt").exists()


def test_url_safety_and_ffprobe(agent_client):
    with pytest.raises(WorkerError) as e1:
        validate_safe_url("file:///C:/Windows/win.ini")
    assert e1.value.error_code == "UNSAFE_URL_SCHEME"

    with pytest.raises(WorkerError) as e2:
        validate_safe_url("http://169.254.169.254/latest/meta-data/")
    assert e2.value.error_code == "BLOCKED_HOST"

    ffmpeg_bin = shutil.which("ffmpeg") or r"D:\Antigravity Folder\.tools\ffmpeg\bin\ffmpeg.exe"
    if Path(ffmpeg_bin).exists():
        client, headers, data_dir = agent_client
        sample = data_dir / "projects" / "proj_default" / "tone.wav"
        sample.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [str(ffmpeg_bin), "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.3", str(sample)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        res = client.post(
            "/v1/agent/tools/execute",
            headers=headers,
            json={"project_id": "proj_default", "tool_name": "probe_media", "args": {"path": "tone.wav"}},
        )
        assert res.status_code == 200
        probe = res.json()["result"]
        assert probe["streams"][0]["codec_type"] == "audio"

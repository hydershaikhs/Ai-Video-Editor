from __future__ import annotations

import json
import re
import uuid
from typing import Any

from ..automation.browser_pw import (
    browser_analyze_website,
    browser_inspect_page,
    download_authorized_asset,
    open_whatsapp_web_draft,
)
from ..automation.desktop_uia import (
    focus_window_by_title,
    launch_allowlisted_app,
    list_visible_windows,
    probe_media_file,
)
from ..automation.filesystem import (
    create_workspace_folder,
    delete_workspace_file,
    list_workspace_files,
    read_document,
    resolve_safe_path,
    resolve_workspace_root,
    run_restricted_script,
    write_workspace_file,
)
from ..automation.office import (
    office_create_excel_workbook,
    office_create_powerpoint,
    office_create_word_doc,
    office_read_excel_workbook,
    office_read_word_doc,
)
from ..config import Settings
from ..db.sqlite import Database
from ..errors import NotFoundError, WorkerError
from ..providers.llm import ProviderRouter
from .permissions import TOOL_CATALOG, get_tool_spec


def _build_planner_prompt() -> str:
    tools_desc = "\n".join(
        f"- {spec.name} [{spec.permission_tier.value}, confirm={spec.requires_confirmation}]: {spec.description}"
        for spec in TOOL_CATALOG.values()
    )
    return (
        "You are the central planner for Hyder AI Agent on Windows 11. "
        "Convert the user's goal into a minimal, accurate JSON execution plan using ONLY the tools below.\n"
        f"TOOLS:\n{tools_desc}\n\n"
        "Respond strictly with valid JSON matching:\n"
        '{"summary": "short plan summary", "steps": [{"title": "step title", "tool_name": "exact_tool_name", "rationale": "why needed", "args": {...}}]}\n'
        "Rules:\n"
        "1. Never invent tool names or file paths outside the workspace.\n"
        "2. For launch_app, args.app_id must be one of: premiere_pro, chrome, ms_word, ms_excel, ms_powerpoint, whatsapp, explorer, blender.\n"
        "3. For browser_inspect_page or browser_analyze_website, args.url must be https:// or http://.\n"
        "4. For MS Office docs (.docx, .xlsx, .pptx), generate files in workspace using office_create_* tools, then optionally open them with launch_app.\n"
        "5. For WhatsApp messaging, use whatsapp_open_draft (args: phone_number, message) which prepares the draft for user confirmation, or launch_app whatsapp.\n"
        "6. Keep plans concise (1 to 6 steps)."
    )


def _extract_json_block(raw: str) -> dict[str, Any]:
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise WorkerError(
            "PLANNER_INVALID_JSON",
            f"Planner LLM did not return valid JSON: {exc}",
            status_code=502,
        ) from exc
    if not isinstance(data, dict) or not isinstance(data.get("steps"), list):
        raise WorkerError(
            "PLANNER_INVALID_SHAPE",
            "Planner response must contain a 'steps' array.",
            status_code=502,
        )
    return data


class AgentOrchestrator:
    def __init__(self, db: Database, settings: Settings, router: ProviderRouter) -> None:
        self.db = db
        self.settings = settings
        self.router = router

    async def execute_tool(
        self,
        tool_name: str,
        args: dict[str, Any],
        project_id: str | None,
        actor: str,
        approved: bool = False,
        run_id: str | None = None,
        step_id: str | None = None,
    ) -> dict[str, Any]:
        spec = get_tool_spec(tool_name)
        if not spec:
            raise NotFoundError(f"Unknown tool '{tool_name}'.", error_code="UNKNOWN_TOOL")

        if spec.requires_confirmation and not approved:
            approval = self.db.create_approval_request(
                tool_name=spec.name,
                permission_tier=spec.permission_tier.value,
                summary=f"Confirm {spec.name} with args {json.dumps(args)[:180]}",
                args=args,
                run_id=run_id,
                step_id=step_id,
            )
            self.db.record_audit(
                action=f"tool.{spec.name}.approval_requested",
                permission_tier=spec.permission_tier.value,
                actor=actor,
                outcome="allowed",
                details={"approval_id": approval["id"], "run_id": run_id},
            )
            return {"requires_approval": True, "approval": approval}

        workspace_root = resolve_workspace_root(self.db, self.settings, project_id)
        try:
            result = await self._dispatch_tool(tool_name, args, workspace_root)
            self.db.record_audit(
                action=f"tool.{spec.name}",
                permission_tier=spec.permission_tier.value,
                actor=actor,
                outcome="completed",
                details={"project_id": project_id, "approved": approved, "run_id": run_id},
            )
            return {"requires_approval": False, "result": result}
        except WorkerError as err:
            self.db.record_audit(
                action=f"tool.{spec.name}",
                permission_tier=spec.permission_tier.value,
                actor=actor,
                outcome="failed",
                details={"error_code": err.error_code, "message": err.message, "run_id": run_id},
            )
            raise

    async def _dispatch_tool(
        self,
        tool_name: str,
        args: dict[str, Any],
        workspace_root,
    ) -> dict[str, Any]:
        if tool_name == "list_workspace_files":
            return list_workspace_files(workspace_root, str(args.get("subfolder", "")))
        if tool_name == "read_document":
            return read_document(workspace_root, str(args.get("path", "")))
        if tool_name == "write_workspace_file":
            return write_workspace_file(
                workspace_root,
                str(args.get("path", "")),
                str(args.get("content", "")),
            )
        if tool_name == "create_workspace_folder":
            return create_workspace_folder(workspace_root, str(args.get("path", "")))
        if tool_name == "delete_workspace_file":
            return delete_workspace_file(workspace_root, str(args.get("path", "")))
        if tool_name == "run_restricted_script":
            return run_restricted_script(
                workspace_root,
                str(args.get("path", "")),
                int(args.get("timeout_seconds", 15)),
            )
        if tool_name == "list_windows":
            return {"windows": list_visible_windows(int(args.get("limit", 40)))}
        if tool_name == "launch_app":
            target = None
            raw_target = str(args.get("target_path", "")).strip()
            if raw_target:
                target = resolve_safe_path(workspace_root, raw_target)
            return launch_allowlisted_app(str(args.get("app_id", "")), target_path=target)
        if tool_name == "focus_window":
            return focus_window_by_title(str(args.get("title_substring", "")))
        if tool_name == "probe_media":
            target = resolve_safe_path(workspace_root, str(args.get("path", "")))
            return probe_media_file(target)
        if tool_name == "browser_inspect_page":
            return await browser_inspect_page(
                str(args.get("url", "")),
                self.settings,
                headless=bool(args.get("headless", True)),
            )
        if tool_name == "browser_analyze_website":
            return await browser_analyze_website(
                str(args.get("url", "")),
                self.settings,
                headless=bool(args.get("headless", True)),
            )
        if tool_name == "whatsapp_open_draft":
            return open_whatsapp_web_draft(
                message=str(args.get("message", "")),
                phone_number=str(args.get("phone_number", "")),
            )
        if tool_name == "office_create_word":
            return office_create_word_doc(
                workspace_root,
                str(args.get("path", "notes.docx")),
                str(args.get("title", "Hyder AI Document")),
                paragraphs=list(args.get("paragraphs") or []),
                bullets=list(args.get("bullets") or []),
            )
        if tool_name == "office_read_word":
            return office_read_word_doc(workspace_root, str(args.get("path", "")))
        if tool_name == "office_create_excel":
            return office_create_excel_workbook(
                workspace_root,
                str(args.get("path", "sheet.xlsx")),
                sheet_name=str(args.get("sheet_name", "Sheet1")),
                headers=list(args.get("headers") or []),
                rows=list(args.get("rows") or []),
            )
        if tool_name == "office_read_excel":
            return office_read_excel_workbook(workspace_root, str(args.get("path", "")))
        if tool_name == "office_create_powerpoint":
            return office_create_powerpoint(
                workspace_root,
                str(args.get("path", "deck.pptx")),
                str(args.get("title", "Hyder AI Deck")),
                subtitle=str(args.get("subtitle", "")),
                slides=list(args.get("slides") or []),
            )
        if tool_name == "download_authorized_asset":
            return await download_authorized_asset(
                str(args.get("url", "")),
                workspace_root,
                filename=args.get("filename"),
            )
        raise NotFoundError(f"Tool '{tool_name}' has no dispatcher.")

    async def start_run(
        self,
        goal: str,
        project_id: str | None,
        actor: str,
        preferred_provider: str = "auto",
        explicit_steps: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        provider_used: str | None = None
        model_used: str | None = None
        plan_summary: str | None = None

        if explicit_steps is not None:
            raw_steps = explicit_steps
            plan_summary = f"Structured execution plan ({len(raw_steps)} step(s))."
        else:
            llm_res = await self.router.generate_chat(
                [
                    {
                        "role": "user",
                        "content": f"{_build_planner_prompt()}\n\nUSER GOAL:\n{goal}",
                    }
                ],
                preferred_provider=preferred_provider,
                fast_mode=False,
            )
            provider_used = llm_res.provider
            model_used = llm_res.model
            parsed = _extract_json_block(llm_res.content)
            raw_steps = parsed["steps"][:8]
            plan_summary = str(parsed.get("summary", "")) or None

        normalized_steps: list[dict[str, Any]] = []
        for idx, item in enumerate(raw_steps, start=1):
            tname = str(item.get("tool_name", "")).strip()
            spec = get_tool_spec(tname)
            if not spec:
                raise WorkerError(
                    "INVALID_PLANNED_TOOL",
                    f"Planned tool '{tname}' is not in TOOL_CATALOG.",
                    status_code=400,
                )
            normalized_steps.append(
                {
                    "step_id": f"step_{idx}_{uuid.uuid4().hex[:6]}",
                    "title": str(item.get("title", tname))[:160],
                    "tool_name": spec.name,
                    "permission_tier": spec.permission_tier.value,
                    "requires_confirmation": spec.requires_confirmation,
                    "rationale": str(item.get("rationale", "Planned action"))[:400],
                    "args": item.get("args") if isinstance(item.get("args"), dict) else {},
                    "status": "pending",
                    "output": None,
                    "error_message": None,
                }
            )

        run = self.db.create_agent_run(
            goal=goal,
            project_id=project_id,
            status="running",
            provider=provider_used,
            model=model_used,
            steps=normalized_steps,
        )
        if plan_summary:
            run = self.db.update_agent_run(run["id"], summary=plan_summary) or run

        return await self._advance_run(run["id"], actor=actor)

    async def _advance_run(
        self,
        run_id: str,
        actor: str,
        approved_step_id: str | None = None,
    ) -> dict[str, Any]:
        run = self.db.get_agent_run(run_id)
        if not run:
            raise NotFoundError(f"Agent run '{run_id}' not found.")
        if run["status"] == "cancelled":
            return run

        steps: list[dict[str, Any]] = run["steps"]
        idx = int(run["current_step_index"])

        while idx < len(steps):
            step = steps[idx]
            if step["status"] == "completed":
                idx += 1
                continue

            step["status"] = "running"
            self.db.update_agent_run(run_id, status="running", current_step_index=idx, steps=steps)

            is_approved = approved_step_id == step["step_id"]
            try:
                outcome = await self._execute_with_retry(
                    step=step,
                    project_id=run["project_id"],
                    actor=actor,
                    approved=is_approved,
                    run_id=run_id,
                )
            except WorkerError as err:
                step["status"] = "failed"
                step["error_message"] = f"[{err.error_code}] {err.message}"
                return (
                    self.db.update_agent_run(
                        run_id,
                        status="failed",
                        current_step_index=idx,
                        steps=steps,
                        error_code=err.error_code,
                        error_message=err.message,
                    )
                    or run
                )

            if outcome.get("requires_approval"):
                step["status"] = "awaiting_approval"
                return (
                    self.db.update_agent_run(
                        run_id,
                        status="awaiting_approval",
                        current_step_index=idx,
                        steps=steps,
                    )
                    or run
                )

            step["status"] = "completed"
            step["output"] = outcome.get("result", {})
            step["error_message"] = None
            idx += 1
            self.db.update_agent_run(run_id, status="running", current_step_index=idx, steps=steps)

        return (
            self.db.update_agent_run(
                run_id,
                status="completed",
                current_step_index=idx,
                steps=steps,
            )
            or run
        )

    async def _execute_with_retry(
        self,
        step: dict[str, Any],
        project_id: str | None,
        actor: str,
        approved: bool,
        run_id: str,
    ) -> dict[str, Any]:
        attempts = 0
        while True:
            attempts += 1
            try:
                return await self.execute_tool(
                    tool_name=step["tool_name"],
                    args=step.get("args", {}),
                    project_id=project_id,
                    actor=actor,
                    approved=approved,
                    run_id=run_id,
                    step_id=step["step_id"],
                )
            except WorkerError as err:
                if err.recoverable and err.status_code >= 500 and attempts < 2:
                    continue
                raise

    async def resolve_approval(
        self,
        approval_id: str,
        decision: str,
        actor: str,
    ) -> dict[str, Any]:
        approval = self.db.get_approval_request(approval_id)
        if not approval:
            raise NotFoundError(f"Approval request '{approval_id}' not found.")
        if approval["status"] != "pending":
            raise WorkerError("APPROVAL_ALREADY_RESOLVED", "Approval request already resolved.", status_code=409)

        if decision == "reject":
            resolved = self.db.resolve_approval_request(approval_id, "rejected")
            self.db.record_audit(
                action=f"approval.reject.{approval['tool_name']}",
                permission_tier=approval["permission_tier"],
                actor=actor,
                outcome="denied",
                details={"approval_id": approval_id, "run_id": approval["run_id"]},
            )
            run = None
            if approval["run_id"]:
                run_obj = self.db.get_agent_run(approval["run_id"])
                if run_obj:
                    for s in run_obj["steps"]:
                        if s["step_id"] == approval["step_id"]:
                            s["status"] = "rejected"
                            s["error_message"] = "Rejected by user."
                    run = self.db.update_agent_run(
                        run_obj["id"],
                        status="cancelled",
                        steps=run_obj["steps"],
                        error_code="USER_REJECTED",
                        error_message="User rejected confirmation-gated step.",
                    )
            return {"approval": resolved, "run": run, "execution": None}

        if decision != "approve":
            raise WorkerError("INVALID_DECISION", "Decision must be 'approve' or 'reject'.", status_code=400)

        resolved = self.db.resolve_approval_request(approval_id, "approved")
        self.db.record_audit(
            action=f"approval.approve.{approval['tool_name']}",
            permission_tier=approval["permission_tier"],
            actor=actor,
            outcome="allowed",
            details={"approval_id": approval_id, "run_id": approval["run_id"]},
        )

        if approval["run_id"]:
            run = await self._advance_run(
                approval["run_id"],
                actor=actor,
                approved_step_id=approval["step_id"],
            )
            return {"approval": resolved, "run": run, "execution": None}

        exec_res = await self.execute_tool(
            tool_name=approval["tool_name"],
            args=approval["args"],
            project_id="proj_default",
            actor=actor,
            approved=True,
        )
        return {"approval": resolved, "run": None, "execution": exec_res}

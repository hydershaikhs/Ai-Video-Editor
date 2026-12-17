'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Check,
  FileText,
  FolderOpen,
  Globe,
  MonitorCog,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { ApprovalRequest, DesktopWindow, DiscoveredApp } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  executeAgentTool,
  fetchAgentAppsAndWindows,
  fetchAgentScreenshotBlobUrl,
  fetchApprovalRequests,
  resolveApprovalRequest,
} from '@/lib/worker-client';

interface WorkspaceEntry {
  name: string;
  relative_path: string;
  is_dir: boolean;
  size_bytes: number;
}

export default function ComputerControlPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();

  const [apps, setApps] = useState<DiscoveredApp[]>([]);
  const [windows, setWindows] = useState<DesktopWindow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
  const [subfolder, setSubfolder] = useState('');
  const [docContent, setDocContent] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState<string | null>(null);

  const [newFilePath, setNewFilePath] = useState('notes/brief.txt');
  const [newFileBody, setNewFileBody] = useState('');
  const [browserUrl, setBrowserUrl] = useState('https://example.com');
  const [browserResult, setBrowserResult] = useState<{
    title?: string;
    final_url?: string;
    text_excerpt?: string;
    handoff_required?: boolean;
    handoff_reason?: string | null;
    screenshot_url?: string;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    try {
      const [aw, ap, ws] = await Promise.all([
        fetchAgentAppsAndWindows(workerUrl, sessionToken),
        fetchApprovalRequests(workerUrl, sessionToken, 'pending'),
        executeAgentTool(workerUrl, sessionToken, {
          project_id: activeProjectId,
          tool_name: 'list_workspace_files',
          args: { subfolder },
        }),
      ]);
      setApps(aw.apps);
      setWindows(aw.windows);
      setApprovals(ap);
      setEntries(((ws.result?.entries as WorkspaceEntry[]) || []).slice());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load desktop state');
    }
  }, [activeProjectId, isPaired, sessionToken, subfolder, workerUrl]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runTool = async (toolName: string, args: Record<string, unknown>) => {
    if (!sessionToken) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await executeAgentTool(workerUrl, sessionToken, {
        project_id: activeProjectId,
        tool_name: toolName,
        args,
      });
      if (res.requires_approval && res.approval) {
        setStatusMsg(
          `Confirmation required [${res.approval.permission_tier}] for ${res.approval.tool_name}. Approve below to execute.`,
        );
      } else {
        setStatusMsg(`Executed ${toolName} successfully.`);
      }
      await loadAll();
      return res;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Tool ${toolName} failed`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (approvalId: string, decision: 'approve' | 'reject') => {
    if (!sessionToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await resolveApprovalRequest(workerUrl, sessionToken, approvalId, decision);
      setStatusMsg(`Approval ${decision}d cleanly.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resolve approval');
    } finally {
      setBusy(false);
    }
  };

  const handleInspectPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    const res = await runTool('browser_inspect_page', { url: browserUrl, headless: true });
    const data = res?.result;
    if (!data) return;
    let shotUrl: string | undefined;
    if (typeof data.screenshot_filename === 'string') {
      shotUrl = await fetchAgentScreenshotBlobUrl(
        workerUrl,
        sessionToken,
        data.screenshot_filename,
      ).catch(() => undefined);
    }
    setBrowserResult({
      title: String(data.title || ''),
      final_url: String(data.final_url || ''),
      text_excerpt: String(data.text_excerpt || ''),
      handoff_required: Boolean(data.handoff_required),
      handoff_reason: data.handoff_reason ? String(data.handoff_reason) : null,
      screenshot_url: shotUrl,
    });
  };

  const handleReadFile = async (path: string) => {
    const res = await runTool('read_document', { path });
    if (res?.result?.content !== undefined) {
      setDocTitle(path);
      setDocContent(String(res.result.content));
    }
  };

  const handleWriteFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFilePath.trim()) return;
    await runTool('write_workspace_file', {
      path: newFilePath.trim(),
      content: newFileBody,
    });
    setNewFileBody('');
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <MonitorCog className="h-5 w-5 text-blue-400" />
            Windows 11 Computer & Browser Control
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            6-tier permission-gated launchers, UI Automation window control, Playwright inspection, and workspace-jailed files on D:.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={!isPaired || busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131824] px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          Refresh State
        </button>
      </div>

      {!isPaired && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          Pair the local Windows worker in Settings to control local apps, workspace files, and Playwright.
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Pending Approvals */}
      {approvals.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-200 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Pending Confirmation Requests ({approvals.length})
          </div>
          <div className="space-y-2">
            {approvals.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-[#0c0f17] p-3 text-xs"
              >
                <div>
                  <div className="font-medium text-white">
                    {a.tool_name}{' '}
                    <span className="ml-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                      {a.permission_tier}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">{a.summary}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolve(a.id, 'approve')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolve(a.id, 'reject')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isPaired && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Allowlisted Desktop Applications */}
          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <AppWindow className="h-4 w-4 text-blue-400" />
              Allowlisted Windows Applications
            </h2>
            <div className="space-y-2">
              {apps.map((app) => (
                <div
                  key={app.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0c0f17] p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-white">{app.label}</div>
                    <div className="truncate font-mono text-[10px] text-slate-500">
                      {app.executable_path || 'Not installed on this machine'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!app.installed || busy}
                    onClick={() => void runTool('launch_app', { app_id: app.id })}
                    className="ml-3 shrink-0 inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                  >
                    <Play className="h-3 w-3" />
                    Launch
                  </button>
                </div>
              ))}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Visible Desktop Windows ({windows.length})
              </h3>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {windows.map((w, i) => (
                  <div
                    key={`${w.pid}-${i}`}
                    className="flex items-center justify-between rounded border border-slate-800/80 bg-[#0c0f17] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate text-slate-300" title={w.title}>
                      {w.title}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void runTool('focus_window', { title_substring: w.title.slice(0, 24) })
                      }
                      className="ml-2 shrink-0 text-blue-400 hover:text-blue-300"
                    >
                      Focus
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Playwright Browser Control */}
          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Globe className="h-4 w-4 text-emerald-400" />
              Playwright Safe Browser Inspection
            </h2>
            <form onSubmit={(e) => void handleInspectPage(e)} className="flex gap-2">
              <input
                type="url"
                required
                value={browserUrl}
                onChange={(e) => setBrowserUrl(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Inspect URL
              </button>
            </form>

            {browserResult && (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-[#0c0f17] p-3 text-xs">
                <div className="font-medium text-white">{browserResult.title || '(No title)'}</div>
                <div className="font-mono text-[10px] text-slate-400 truncate">
                  {browserResult.final_url}
                </div>
                {browserResult.handoff_required && (
                  <div className="flex items-center gap-1.5 rounded bg-amber-500/15 p-2 text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{browserResult.handoff_reason}</span>
                  </div>
                )}
                {browserResult.screenshot_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={browserResult.screenshot_url}
                    alt="Playwright page screenshot"
                    className="max-h-48 w-full rounded border border-slate-800 object-contain bg-black"
                  />
                )}
                <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-400">
                  {browserResult.text_excerpt}
                </pre>
              </div>
            )}
          </div>

          {/* Workspace File Sandbox */}
          <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-violet-400" />
                Sandboxed Project Workspace Files (D: Drive)
              </h2>
              {subfolder && (
                <button
                  type="button"
                  onClick={() => setSubfolder('')}
                  className="text-xs text-blue-400 hover:underline"
                >
                  Back to project root
                </button>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {entries.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Workspace folder is empty.</p>
                ) : (
                  entries.map((entry) => (
                    <div
                      key={entry.relative_path}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0c0f17] px-3 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          entry.is_dir
                            ? setSubfolder(entry.relative_path)
                            : void handleReadFile(entry.relative_path)
                        }
                        className="flex items-center gap-2 text-left text-slate-200 hover:text-blue-300 truncate"
                      >
                        {entry.is_dir ? (
                          <FolderOpen className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">{entry.relative_path}</span>
                      </button>
                      {!entry.is_dir && (
                        <button
                          type="button"
                          onClick={() =>
                            void runTool('delete_workspace_file', { path: entry.relative_path })
                          }
                          title="Delete file (requires confirmation)"
                          className="ml-2 text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={(e) => void handleWriteFile(e)} className="space-y-2">
                <div className="text-[11px] font-medium text-slate-400">
                  Create / Update Workspace Text File
                </div>
                <input
                  type="text"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  placeholder="notes/brief.txt"
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-1.5 text-xs text-white"
                />
                <textarea
                  rows={4}
                  value={newFileBody}
                  onChange={(e) => setNewFileBody(e.target.value)}
                  placeholder="File content..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  Save to Workspace
                </button>
              </form>
            </div>

            {docTitle && (
              <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 space-y-1">
                <div className="text-xs font-semibold text-blue-300">Viewing: {docTitle}</div>
                <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-300">
                  {docContent}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

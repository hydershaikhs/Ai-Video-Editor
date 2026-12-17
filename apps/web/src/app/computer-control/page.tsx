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
  analyzeWebsiteCloud,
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
    load_time_ms?: number;
    analysis?: {
      meta_description?: string;
      word_count?: number;
      internal_links?: number;
      external_links?: number;
      image_count?: number;
      images_missing_alt?: number;
      headings?: { h1?: string[]; h2?: string[] };
      text_excerpt?: string;
    };
    text_excerpt?: string;
    handoff_required?: boolean;
    handoff_reason?: string | null;
    screenshot_url?: string;
  } | null>(null);
  const [waPhone, setWaPhone] = useState('');
  const [waMessage, setWaMessage] = useState('');
  const [officeKind, setOfficeKind] = useState<'word' | 'excel' | 'ppt'>('word');
  const [officeFilename, setOfficeFilename] = useState('office/project_brief.docx');
  const [officeTitle, setOfficeTitle] = useState('Hyder Studio Project Brief');
  const [officeBody, setOfficeBody] = useState('Opening hook, visual story pacing, and deliverables.');
  const [cloudSiteUrl, setCloudSiteUrl] = useState('https://hyder-ai-agent.vercel.app');
  const [cloudGoal, setCloudGoal] = useState('Analyse this website brand, colors, audience, and generate an Ad Concept Storyboard.');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudAdResult, setCloudAdResult] = useState<{
    extracted: Record<string, unknown>;
    ad_strategy: Record<string, unknown> | null;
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

  const handleInspectPage = async (e: React.FormEvent, deepAudit = false) => {
    e.preventDefault();
    if (!sessionToken) return;
    const tool = deepAudit ? 'browser_analyze_website' : 'browser_inspect_page';
    const res = await runTool(tool, { url: browserUrl, headless: true });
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
    const analysisObj = (data.analysis as Record<string, unknown> | undefined) || undefined;
    setBrowserResult({
      title: String(data.title || ''),
      final_url: String(data.final_url || ''),
      load_time_ms: typeof data.load_time_ms === 'number' ? data.load_time_ms : undefined,
      analysis: analysisObj as NonNullable<typeof browserResult>['analysis'],
      text_excerpt: String(
        (analysisObj?.text_excerpt as string | undefined) || data.text_excerpt || '',
      ),
      handoff_required: Boolean(data.handoff_required),
      handoff_reason: data.handoff_reason ? String(data.handoff_reason) : null,
      screenshot_url: shotUrl,
    });
  };

  const handleCreateOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (officeKind === 'word') {
      await runTool('office_create_word', {
        path: officeFilename,
        title: officeTitle,
        paragraphs: officeBody.split('\n').filter(Boolean),
      });
    } else if (officeKind === 'excel') {
      await runTool('office_create_excel', {
        path: officeFilename.endsWith('.xlsx') ? officeFilename : 'office/sheet.xlsx',
        sheet_name: 'StudioData',
        headers: ['Item', 'Notes'],
        rows: officeBody
          .split('\n')
          .filter(Boolean)
          .map((line, i) => [i + 1, line]),
      });
    } else {
      await runTool('office_create_powerpoint', {
        path: officeFilename.endsWith('.pptx') ? officeFilename : 'office/deck.pptx',
        title: officeTitle,
        subtitle: 'Generated by Hyder AI Studio',
        slides: [{ heading: 'Summary', bullets: officeBody.split('\n').filter(Boolean) }],
      });
    }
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

  const handleCloudWebsiteAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudBusy(true);
    setErrorMsg(null);
    try {
      const res = await analyzeWebsiteCloud({ url: cloudSiteUrl, goal: cloudGoal });
      setCloudAdResult(res);
      setStatusMsg('Website analyzed and commercial ad strategy generated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cloud website analysis failed');
    } finally {
      setCloudBusy(false);
    }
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

      {/* Cloud Website Analyzer & Ad Generator (Works directly on Website + Desktop) */}
      <div className="rounded-xl border border-blue-500/30 bg-[#10131c] p-4 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-blue-300 flex items-center gap-2">
          <Globe className="h-4 w-4" />
          Website Research &rarr; AI Ad Concept &amp; Storyboard (Works Cloud-Only Too)
        </div>
        <form onSubmit={(e) => void handleCloudWebsiteAd(e)} className="grid gap-2.5 md:grid-cols-[1fr_1fr_auto]">
          <input
            type="url"
            required
            value={cloudSiteUrl}
            onChange={(e) => setCloudSiteUrl(e.target.value)}
            placeholder="https://example.com"
            className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={cloudGoal}
            onChange={(e) => setCloudGoal(e.target.value)}
            placeholder="Goal (e.g. brand ad concept, competitor review)"
            className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            disabled={cloudBusy}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {cloudBusy ? 'Analyzing URL...' : 'Analyze Website & Draft Ad'}
          </button>
        </form>
        {cloudAdResult && (
          <pre className="max-h-72 overflow-y-auto rounded-lg border border-slate-800 bg-[#090b10] p-3 text-[11px] text-slate-300">
            {JSON.stringify(cloudAdResult, null, 2)}
          </pre>
        )}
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
              Chrome Website Analysis & Safe Browser Control
            </h2>
            <form onSubmit={(e) => void handleInspectPage(e, true)} className="flex flex-wrap gap-2">
              <input
                type="url"
                required
                value={browserUrl}
                onChange={(e) => setBrowserUrl(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Analyze Website
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={(e) => void handleInspectPage(e, false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                Quick Capture
              </button>
            </form>

            {browserResult && (
              <div className="space-y-2 rounded-lg border border-slate-800 bg-[#0c0f17] p-3 text-xs">
                <div className="font-medium text-white">
                  {browserResult.title || '(No title)'}
                  {typeof browserResult.load_time_ms === 'number' && (
                    <span className="ml-2 text-[10px] text-emerald-300">
                      {browserResult.load_time_ms}ms
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-slate-400 truncate">
                  {browserResult.final_url}
                </div>
                {browserResult.analysis && (
                  <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-[#10131c] p-2 text-[11px] text-slate-300">
                    <span>Words: {browserResult.analysis.word_count ?? 0}</span>
                    <span>
                      Links: {browserResult.analysis.internal_links ?? 0} int /{' '}
                      {browserResult.analysis.external_links ?? 0} ext
                    </span>
                    <span>
                      Images: {browserResult.analysis.image_count ?? 0} ({browserResult.analysis.images_missing_alt ?? 0} missing alt)
                    </span>
                    <span>H1 count: {browserResult.analysis.headings?.h1?.length ?? 0}</span>
                  </div>
                )}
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

          {/* MS Office & WhatsApp Controls */}
          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">MS Office Automation (.docx / .xlsx / .pptx)</h2>
            <form onSubmit={(e) => void handleCreateOffice(e)} className="space-y-2.5 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={officeKind}
                  onChange={(e) => setOfficeKind(e.target.value as 'word' | 'excel' | 'ppt')}
                  className="rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-white"
                >
                  <option value="word">Word Document (.docx)</option>
                  <option value="excel">Excel Workbook (.xlsx)</option>
                  <option value="ppt">PowerPoint Deck (.pptx)</option>
                </select>
                <input
                  type="text"
                  value={officeFilename}
                  onChange={(e) => setOfficeFilename(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-white"
                />
              </div>
              <input
                type="text"
                value={officeTitle}
                onChange={(e) => setOfficeTitle(e.target.value)}
                placeholder="Document title"
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-white"
              />
              <textarea
                rows={3}
                value={officeBody}
                onChange={(e) => setOfficeBody(e.target.value)}
                placeholder="Lines for paragraphs, rows, or bullet points..."
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                Create MS Office File in Workspace
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">WhatsApp Web / Desktop (Approval-Gated)</h2>
            <p className="text-[11px] text-slate-400">
              Opens WhatsApp Web in Chrome with a prepared draft after explicit approval—never sends messages automatically without you clicking Send.
            </p>
            <div className="space-y-2.5 text-xs">
              <input
                type="text"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                placeholder="Optional phone with country code (e.g. 923001234567)"
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-white"
              />
              <textarea
                rows={3}
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                placeholder="Draft message..."
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runTool('whatsapp_open_draft', {
                    phone_number: waPhone,
                    message: waMessage,
                  })
                }
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                Prepare WhatsApp Draft (Requests Approval)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

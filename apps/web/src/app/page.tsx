'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Database,
  FolderKanban,
  HardDrive,
  MonitorCog,
  RefreshCw,
  Server,
  Upload,
} from 'lucide-react';
import type { MediaFile, TaskRecord } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import { fetchFiles, fetchTasks } from '@/lib/worker-client';

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
        ok
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      }`}
    >
      {ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {label}
    </span>
  );
}

export default function DashboardPage() {
  const {
    webHealth,
    workerHealth,
    deepHealth,
    workerReachable,
    isPaired,
    isTauri,
    desktopStatus,
    workerUrl,
    sessionToken,
    activeProjectId,
    refreshAllHealth,
  } = useStudio();

  const [recentTasks, setRecentTasks] = useState<TaskRecord[]>([]);
  const [recentFiles, setRecentFiles] = useState<MediaFile[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!sessionToken || !isPaired) {
      setRecentTasks([]);
      setRecentFiles([]);
      return;
    }
    void Promise.all([
      fetchTasks(workerUrl, sessionToken, activeProjectId).catch(() => []),
      fetchFiles(workerUrl, sessionToken, activeProjectId).catch(() => []),
    ]).then(([t, f]) => {
      setRecentTasks(t.slice(0, 6));
      setRecentFiles(f.slice(0, 6));
    });
  }, [activeProjectId, isPaired, sessionToken, workerUrl]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshAllHealth();
    setRefreshing(false);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Studio Control Dashboard</h1>
          <p className="mt-1 text-xs text-slate-400">
            Real-time health of the cloud web control plane, Tauri desktop bridge, and local Windows Python worker.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#131824] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh Health
        </button>
      </div>

      {!isPaired && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-medium text-amber-200">
              {workerReachable
                ? 'Local worker detected on 127.0.0.1 — pairing required'
                : 'Local Windows worker is not connected'}
            </div>
            <p className="text-xs text-amber-200/80">
              Pair with the one-time code from the Tauri desktop app or local worker terminal to unlock SQLite task history, voice recording storage, and file uploads.
            </p>
          </div>
          <Link
            href="/settings"
            className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition"
          >
            Open Pairing Settings
          </Link>
        </div>
      )}

      {/* Service Health Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-blue-400" />
              Next.js Control Plane
            </span>
            <StatusPill ok={Boolean(webHealth)} label={webHealth ? 'Healthy' : 'Checking'} />
          </div>
          <div className="text-lg font-semibold text-white">
            {webHealth ? `v${webHealth.version}` : '—'}
          </div>
          <div className="text-[11px] text-slate-400">
            Node {webHealth?.node_version || '—'} · Gemini:{' '}
            {webHealth?.providers.gemini_configured ? 'Ready' : 'Not set'} · Groq:{' '}
            {webHealth?.providers.groq_configured ? 'Ready' : 'Not set'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              FastAPI Local Worker
            </span>
            <StatusPill
              ok={workerReachable}
              label={workerReachable ? (isPaired ? 'Paired' : 'Online') : 'Offline'}
            />
          </div>
          <div className="text-lg font-semibold text-white">
            {workerHealth ? `${workerHealth.host}:${workerHealth.port}` : 'Not reachable'}
          </div>
          <div className="text-[11px] text-slate-400">
            {workerHealth
              ? `Uptime ${workerHealth.uptime_seconds}s · Ollama ${workerHealth.capabilities.ollama ? 'Online' : 'Offline'}`
              : 'Start Tauri desktop or uvicorn worker'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5 text-violet-400" />
              SQLite & D: Storage
            </span>
            <StatusPill
              ok={Boolean(workerHealth?.sqlite_ok)}
              label={workerHealth?.sqlite_ok ? 'WAL OK' : 'Pending'}
            />
          </div>
          <div className="text-lg font-semibold text-white">
            {workerHealth?.disk_free_gb != null ? `${workerHealth.disk_free_gb} GB Free` : '—'}
          </div>
          <div className="truncate text-[11px] text-slate-400" title={workerHealth?.data_dir || ''}>
            {workerHealth?.data_dir || 'D:\\Antigravity Folder\\Hyder--Ai--Agent\\data'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <MonitorCog className="h-3.5 w-3.5 text-cyan-400" />
              Tauri Desktop Bridge
            </span>
            <StatusPill
              ok={isTauri ? Boolean(desktopStatus?.running) : false}
              label={isTauri ? (desktopStatus?.running ? 'Active' : 'Starting') : 'Browser Mode'}
            />
          </div>
          <div className="text-lg font-semibold text-white">
            {isTauri && desktopStatus?.pid ? `PID ${desktopStatus.pid}` : isTauri ? 'Supervised' : 'Web Client'}
          </div>
          <div className="text-[11px] text-slate-400">
            {isTauri ? 'Native Windows WebView2 supervisor' : 'Connected via localhost pairing'}
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid gap-4 md:grid-cols-3">
        <Link
          href="/agent"
          className="rounded-xl border border-slate-800 bg-[#10131c] p-4 hover:border-blue-500/50 transition group"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-white group-hover:text-blue-300">
            <Bot className="h-4 w-4 text-blue-400" />
            Open AI Agent Workspace
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Send tasks via chat, record voice notes directly in browser/Tauri, and upload media files to D: drive.
          </p>
        </Link>

        <Link
          href="/projects"
          className="rounded-xl border border-slate-800 bg-[#10131c] p-4 hover:border-blue-500/50 transition group"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-white group-hover:text-blue-300">
            <FolderKanban className="h-4 w-4 text-violet-400" />
            Manage Studio Projects
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Create isolated project workspaces stored in SQLite on D:\Antigravity Folder.
          </p>
        </Link>

        <Link
          href="/history"
          className="rounded-xl border border-slate-800 bg-[#10131c] p-4 hover:border-blue-500/50 transition group"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-white group-hover:text-blue-300">
            <HardDrive className="h-4 w-4 text-emerald-400" />
            Task & Audit Telemetry
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Inspect persisted task states, error codes, and the security audit trail.
          </p>
        </Link>
      </div>

      {/* Deep Counts & Recent Activity */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Tasks</h2>
            <span className="text-[11px] text-slate-400">
              {deepHealth ? `${deepHealth.counts.tasks} total` : 'Pair worker to load'}
            </span>
          </div>
          {recentTasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              {isPaired ? 'No tasks recorded for this project yet.' : 'Connect and pair local worker to view tasks.'}
            </p>
          ) : (
            <div className="space-y-2">
              {recentTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#0c0f17] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-200">{t.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {t.task_type} {t.provider ? `· ${t.provider}` : ''}
                    </div>
                  </div>
                  <span className="ml-3 shrink-0 rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                    {t.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Upload className="h-3.5 w-3.5 text-blue-400" />
              Recent Ingested Files & Voice Clips
            </h2>
            <span className="text-[11px] text-slate-400">
              {deepHealth ? `${deepHealth.counts.media_files} total` : 'Pair worker to load'}
            </span>
          </div>
          {recentFiles.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              {isPaired ? 'No files or voice recordings uploaded yet.' : 'Connect and pair local worker to view files.'}
            </p>
          ) : (
            <div className="space-y-2">
              {recentFiles.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#0c0f17] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-200">{f.original_name}</div>
                    <div className="text-[11px] text-slate-500">
                      {f.media_kind} · {(f.size_bytes / 1024).toFixed(1)} KB
                    </div>
                  </div>
                  <span className="ml-3 shrink-0 font-mono text-[10px] text-slate-500">
                    {f.sha256.slice(0, 8)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

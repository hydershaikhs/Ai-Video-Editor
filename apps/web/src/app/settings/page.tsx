'use client';

import React, { useState } from 'react';
import { KeyRound, RefreshCw, Server, ShieldCheck, Unplug } from 'lucide-react';
import { useStudio } from '@/components/StudioContext';
import {
  invokeTauriGetBrowserPairingCode,
  invokeTauriRestartWorker,
  saveWorkerProviderKey,
} from '@/lib/worker-client';

export default function SettingsPage() {
  const {
    workerUrl,
    setWorkerUrl,
    sessionToken,
    isPaired,
    isTauri,
    desktopStatus,
    sessionExpiresAt,
    workerReachable,
    workerHealth,
    webHealth,
    pairWithCode,
    autoPairDesktop,
    disconnectWorker,
    refreshAllHealth,
  } = useStudio();

  const [urlInput, setUrlInput] = useState(workerUrl);
  const [pairingCode, setPairingCode] = useState('');
  const [providerChoice, setProviderChoice] = useState<'gemini' | 'groq'>('gemini');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [browserShareCode, setBrowserShareCode] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      setWorkerUrl(urlInput);
      await pairWithCode(pairingCode);
      setPairingCode('');
      setStatusMsg('Paired cleanly with expiring session token.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Pairing failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateBrowserCode = async () => {
    setErrMsg(null);
    try {
      const res = await invokeTauriGetBrowserPairingCode();
      if (res) {
        setBrowserShareCode(`${res.pairing_code} (expires in ${res.ttl_seconds}s)`);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not issue pairing code');
    }
  };

  const handleRestartWorker = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await invokeTauriRestartWorker();
      await refreshAllHealth();
      setStatusMsg('Local Python worker restarted by Tauri supervisor.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Worker restart failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProviderKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !apiKeyInput.trim()) return;
    setBusy(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await saveWorkerProviderKey(workerUrl, sessionToken, providerChoice, apiKeyInput.trim());
      setApiKeyInput('');
      await refreshAllHealth();
      setStatusMsg(`Saved ${providerChoice.toUpperCase()} API key into gitignored local worker .env.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save API key');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Settings & Secure Pairing</h1>
        <p className="mt-1 text-xs text-slate-400">
          Localhost-only worker authentication, Tauri supervisor controls, and AI provider status.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {errMsg}
        </div>
      )}

      {/* Local Worker Pairing */}
      <div className="rounded-xl border border-slate-800 bg-[#10131c] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-blue-400" />
            Local Worker Pairing (127.0.0.1)
          </h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              isPaired ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {isPaired ? 'Session Active' : workerReachable ? 'Worker Reachable' : 'Worker Offline'}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3">
            <div className="text-slate-400">Session Expires</div>
            <div className="mt-1 font-mono text-slate-200">
              {sessionExpiresAt ? new Date(sessionExpiresAt).toLocaleTimeString() : 'Not paired'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3">
            <div className="text-slate-400">Local Data Directory (D: Drive)</div>
            <div className="mt-1 font-mono text-slate-200 truncate">
              {workerHealth?.data_dir || 'D:\\Antigravity Folder\\Hyder--Ai--Agent\\data'}
            </div>
          </div>
        </div>

        <form onSubmit={(e) => void handlePair(e)} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Worker Base URL</label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">One-Time Pairing Code</label>
              <input
                type="text"
                value={pairingCode}
                onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
                placeholder="e.g. A3F91C0B"
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || !pairingCode.trim()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              Pair with Worker
            </button>

            {isTauri && (
              <button
                type="button"
                onClick={() => void autoPairDesktop()}
                className="rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-2 text-xs text-blue-200 hover:bg-blue-600/25"
              >
                Auto-Pair via Tauri Bridge
              </button>
            )}

            {isPaired && (
              <button
                type="button"
                onClick={() => void disconnectWorker()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/10"
              >
                <Unplug className="h-3.5 w-3.5" />
                Revoke Session
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Tauri Desktop Supervisor */}
      {isTauri && (
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Tauri Desktop Supervisor
          </h2>
          <p className="text-xs text-slate-400">
            Running inside Tauri 2 desktop shell. Worker PID: {desktopStatus?.pid ?? '—'}.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleGenerateBrowserCode()}
              className="rounded-lg border border-slate-700 bg-[#161b28] px-3 py-2 text-xs text-slate-200 hover:text-white"
            >
              Issue One-Time Code for Browser
            </button>
            <button
              type="button"
              onClick={() => void handleRestartWorker()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#161b28] px-3 py-2 text-xs text-slate-200 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Restart Worker
            </button>
          </div>
          {browserShareCode && (
            <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 p-3 font-mono text-xs text-blue-200">
              Pairing code for Chrome/Vercel UI: <strong>{browserShareCode}</strong>
            </div>
          )}
        </div>
      )}

      {/* AI Provider Diagnostics */}
      <div className="rounded-xl border border-slate-800 bg-[#10131c] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <Server className="h-4 w-4 text-violet-400" />
          AI Provider & Runtime Availability (Server-Side Secrets Only)
        </h2>
        <div className="grid gap-2 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 flex justify-between">
            <span className="text-slate-400">Local Ollama (127.0.0.1:11434)</span>
            <span className={workerHealth?.capabilities.ollama ? 'text-emerald-300' : 'text-slate-500'}>
              {workerHealth?.capabilities.ollama ? 'Online' : 'Offline'}
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 flex justify-between">
            <span className="text-slate-400">Gemini API Key (Server/Worker)</span>
            <span
              className={
                webHealth?.providers.gemini_configured || workerHealth?.capabilities.gemini_configured
                  ? 'text-emerald-300'
                  : 'text-slate-500'
              }
            >
              {webHealth?.providers.gemini_configured || workerHealth?.capabilities.gemini_configured
                ? 'Configured'
                : 'Not configured'}
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 flex justify-between">
            <span className="text-slate-400">Groq API Key (Server/Worker)</span>
            <span
              className={
                webHealth?.providers.groq_configured || workerHealth?.capabilities.groq_configured
                  ? 'text-emerald-300'
                  : 'text-slate-500'
              }
            >
              {webHealth?.providers.groq_configured || workerHealth?.capabilities.groq_configured
                ? 'Configured'
                : 'Not configured'}
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 flex justify-between">
            <span className="text-slate-400">FFmpeg / View3 / Remotion / Whisper</span>
            <span className="text-slate-400">
              {workerHealth
                ? `${workerHealth.capabilities.ffmpeg ? 'FFmpeg ' : ''}${
                    workerHealth.capabilities.webgl_view3 ? 'View3 ' : ''
                  }${workerHealth.capabilities.remotion ? 'Remotion ' : ''}${
                    workerHealth.capabilities.whisper_cpp ? 'Whisper' : ''
                  }`.trim() || 'Ready'
                : '—'}
            </span>
          </div>
        </div>

        {isPaired && (
          <form onSubmit={(e) => void handleSaveProviderKey(e)} className="border-t border-slate-800 pt-4 space-y-2">
            <div className="text-xs font-medium text-slate-200">
              Configure Free Cloud API Key (Saved Locally in services/worker/.env)
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={providerChoice}
                onChange={(e) => setProviderChoice(e.target.value as 'gemini' | 'groq')}
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              >
                <option value="gemini">Google AI Studio (GEMINI_API_KEY)</option>
                <option value="groq">Groq Free Tier (GROQ_API_KEY)</option>
              </select>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste free API key (never returned to UI)"
                className="flex-1 min-w-[220px] rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={busy || apiKeyInput.trim().length < 8}
                className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                Save Key Locally
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

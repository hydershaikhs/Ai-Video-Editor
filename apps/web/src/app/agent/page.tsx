'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  FileAudio,
  Loader2,
  Mic,
  Paperclip,
  Play,
  Send,
  Square,
  Upload,
} from 'lucide-react';
import type { AgentRun, ApprovalRequest, ChatMessage, MediaFile } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  WorkerApiError,
  fetchAgentRuns,
  fetchApprovalRequests,
  fetchChatHistory,
  fetchFileBlobUrl,
  fetchFiles,
  recordWorkerChatTurn,
  resolveApprovalRequest,
  runTranscription,
  sendWebServerChat,
  sendWorkerChat,
  startAgentRun,
  uploadFileToWorker,
} from '@/lib/worker-client';

export default function AgentPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId, webHealth, workerHealth } = useStudio();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalRequest[]>([]);
  const [agentMode, setAgentMode] = useState<'chat' | 'autonomous'>('chat');
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [attachedIds, setAttachedIds] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [preferredProvider, setPreferredProvider] = useState<'auto' | 'ollama' | 'gemini' | 'groq'>('auto');
  const [deepReasoning, setDeepReasoning] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Real voice recording via MediaRecorder
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioPreviewUrls, setAudioPreviewUrls] = useState<Record<string, string>>({});
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    try {
      const [hist, media, runList, aprList] = await Promise.all([
        fetchChatHistory(workerUrl, sessionToken, activeProjectId),
        fetchFiles(workerUrl, sessionToken, activeProjectId),
        fetchAgentRuns(workerUrl, sessionToken, activeProjectId),
        fetchApprovalRequests(workerUrl, sessionToken, 'pending'),
      ]);
      setMessages(hist);
      setFiles(media);
      setRuns(runList);
      setPendingApprovals(aprList);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load chat history');
    }
  }, [activeProjectId, isPaired, sessionToken, workerUrl]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      Object.values(audioPreviewUrls).forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!isPaired || !sessionToken) {
      setErrorBanner('Pair the local worker in Settings before uploading files to D: drive.');
      return;
    }
    setUploading(true);
    setErrorBanner(null);
    try {
      for (const file of Array.from(fileList)) {
        const res = await uploadFileToWorker(workerUrl, sessionToken, file, {
          projectId: activeProjectId,
        });
        setFiles((prev) => [res.file, ...prev]);
        setAttachedIds((prev) => [...prev, res.file.id]);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const startRecording = async () => {
    if (!isPaired || !sessionToken) {
      // Unpaired cloud fallback: use Chromium Web Speech API dictation if supported
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
        };
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechRec) {
        setErrorBanner('Pair the local worker in Settings for local Whisper voice commands, or use Chrome for Web Speech dictation.');
        return;
      }
      setErrorBanner(null);
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      setRecording(true);
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript || '';
        if (spoken.trim()) {
          setInput((prev) => (prev ? `${prev} ${spoken.trim()}` : spoken.trim()));
        }
      };
      rec.onerror = () => setRecording(false);
      rec.onend = () => setRecording(false);
      rec.start();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorBanner('Microphone recording is not supported in this browser context.');
      return;
    }
    setErrorBanner(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const elapsed = Math.max(0.5, (Date.now() - recordStartRef.current) / 1000);
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const voiceFile = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
        setUploading(true);
        try {
          const res = await uploadFileToWorker(workerUrl, sessionToken, voiceFile, {
            projectId: activeProjectId,
            mediaKind: 'voice_recording',
            durationSeconds: Number(elapsed.toFixed(1)),
          });
          setFiles((prev) => [res.file, ...prev]);
          setAttachedIds((prev) => [...prev, res.file.id]);
          try {
            const tr = await runTranscription(workerUrl, sessionToken, {
              project_id: activeProjectId,
              file_id: res.file.id,
              language: 'auto',
            });
            if (tr.full_text?.trim()) {
              setInput((prev) => (prev ? `${prev} ${tr.full_text.trim()}` : tr.full_text.trim()));
            }
          } catch {
            // Audio attachment already saved even if whisper transcription returns empty
          }
        } catch (err) {
          setErrorBanner(err instanceof Error ? err.message : 'Failed to upload voice recording');
        } finally {
          setUploading(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      recorder.start();
      setRecording(true);
      timerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? `Microphone error: ${err.message}` : 'Microphone permission denied',
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    mediaRecorderRef.current?.stop();
  };

  const handleLoadAudioPreview = async (fileId: string) => {
    if (!sessionToken || audioPreviewUrls[fileId]) return;
    try {
      const url = await fetchFileBlobUrl(workerUrl, sessionToken, fileId);
      setAudioPreviewUrls((prev) => ({ ...prev, [fileId]: url }));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load audio preview');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setErrorBanner(null);

    try {
      if (agentMode === 'autonomous') {
        if (!isPaired || !sessionToken) {
          setErrorBanner('Pair the local worker in Settings to run Autonomous Task Execution.');
          return;
        }
        await startAgentRun(workerUrl, sessionToken, {
          project_id: activeProjectId,
          goal: text,
          preferred_provider: preferredProvider,
        });
        setInput('');
        await loadWorkspaceData();
        return;
      }

      if (isPaired && sessionToken) {
        try {
          const res = await sendWorkerChat(workerUrl, sessionToken, {
            project_id: activeProjectId,
            message: text,
            preferred_provider: preferredProvider,
            deep_reasoning: deepReasoning,
            attachment_ids: attachedIds,
          });
          setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
          setInput('');
          setAttachedIds([]);
          return;
        } catch (workerErr) {
          // If local worker has no LLM configured (503), try Vercel/Next.js server proxy and persist turn to SQLite
          if (workerErr instanceof WorkerApiError && workerErr.status === 503) {
            const historyForWeb = [
              ...messages
                .filter((m): m is ChatMessage & { role: 'user' | 'assistant' } =>
                  m.role === 'user' || m.role === 'assistant',
                )
                .slice(-12)
                .map((m) => ({ role: m.role, content: m.content })),
              { role: 'user' as const, content: text },
            ];
            const webRes = await sendWebServerChat({
              messages: historyForWeb,
              preferred_provider: preferredProvider === 'ollama' ? 'auto' : preferredProvider,
              deep_reasoning: deepReasoning,
            });
            const recorded = await recordWorkerChatTurn(workerUrl, sessionToken, {
              project_id: activeProjectId,
              user_message: text,
              assistant_message: webRes.content,
              provider: webRes.provider,
              model: webRes.model,
              attachment_ids: attachedIds,
            });
            setMessages((prev) => [...prev, recorded.user_message, recorded.assistant_message]);
            setInput('');
            setAttachedIds([]);
            return;
          }
          throw workerErr;
        }
      } else {
        // Unpaired browser mode: call Next.js server AI route directly (in-memory only)
        const historyForWeb = [
          ...messages
            .filter((m): m is ChatMessage & { role: 'user' | 'assistant' } =>
              m.role === 'user' || m.role === 'assistant',
            )
            .slice(-12)
            .map((m) => ({ role: m.role, content: m.content })),
          { role: 'user' as const, content: text },
        ];
        const webRes = await sendWebServerChat({
          messages: historyForWeb,
          preferred_provider: preferredProvider === 'ollama' ? 'auto' : preferredProvider,
          deep_reasoning: deepReasoning,
        });
        const now = new Date().toISOString();
        setMessages((prev) => [
          ...prev,
          {
            id: `temp_u_${Date.now()}`,
            project_id: activeProjectId,
            role: 'user',
            content: text,
            provider: null,
            model: null,
            task_id: null,
            attachment_ids: [],
            error_code: null,
            created_at: now,
          },
          {
            id: `temp_a_${Date.now()}`,
            project_id: activeProjectId,
            role: 'assistant',
            content: webRes.content,
            provider: webRes.provider,
            model: webRes.model,
            task_id: null,
            attachment_ids: [],
            error_code: null,
            created_at: now,
          },
        ]);
        setInput('');
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Chat failed — configure Ollama locally or GEMINI_API_KEY / GROQ_API_KEY on server.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[1fr_320px]">
      {/* Chat Panel */}
      <div className="flex h-[calc(100vh-8.5rem)] flex-col rounded-xl border border-slate-800 bg-[#10131c]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-blue-400" />
            <h1 className="text-sm font-semibold text-white">AI Agent Orchestrator</h1>
            <div className="ml-2 inline-flex rounded-lg border border-slate-700 bg-[#161b28] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setAgentMode('chat')}
                className={`rounded-md px-2.5 py-1 ${agentMode === 'chat' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setAgentMode('autonomous')}
                className={`rounded-md px-2.5 py-1 ${agentMode === 'autonomous' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
              >
                Plan & Execute
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setDeepReasoning((prev) => !prev)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                deepReasoning
                  ? 'border-violet-500/60 bg-violet-600/20 text-violet-200'
                  : 'border-slate-700 bg-[#161b28] text-slate-400 hover:text-slate-200'
              }`}
              title="Use deep thinking model (Gemini 3.5 Flash) vs ultra-fast Flash-Lite"
            >
              {deepReasoning ? 'Opus Deep Mode: ON' : 'Fast Mode'}
            </button>
            <label htmlFor="provider-select" className="text-slate-400">
              Provider:
            </label>
            <select
              id="provider-select"
              value={preferredProvider}
              onChange={(e) =>
                setPreferredProvider(e.target.value as 'auto' | 'ollama' | 'gemini' | 'groq')
              }
              className="rounded-md border border-slate-700 bg-[#161b28] px-2 py-1 text-xs text-slate-200"
            >
              <option value="auto">Auto (Ollama → Gemini → Groq)</option>
              <option value="ollama">Ollama Local ({workerHealth?.capabilities.ollama ? 'Online' : 'Offline'})</option>
              <option value="gemini">
                Gemini ({webHealth?.providers.gemini_configured || workerHealth?.capabilities.gemini_configured ? 'Ready' : 'Unset'})
              </option>
              <option value="groq">
                Groq ({webHealth?.providers.groq_configured || workerHealth?.capabilities.groq_configured ? 'Ready' : 'Unset'})
              </option>
            </select>
          </div>
        </div>

        {errorBanner && (
          <div className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{errorBanner}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {pendingApprovals.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs">
              <div className="font-semibold text-amber-200">
                Action Confirmation Required ({pendingApprovals.length})
              </div>
              {pendingApprovals.map((apr) => (
                <div
                  key={apr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#0c0f17] p-2.5"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-white">{apr.tool_name}</span>{' '}
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                      {apr.permission_tier}
                    </span>
                    <div className="truncate font-mono text-[10px] text-slate-400">{apr.summary}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!sessionToken) return;
                        void resolveApprovalRequest(workerUrl, sessionToken, apr.id, 'approve').then(
                          () => void loadWorkspaceData(),
                        );
                      }}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!sessionToken) return;
                        void resolveApprovalRequest(workerUrl, sessionToken, apr.id, 'reject').then(
                          () => void loadWorkspaceData(),
                        );
                      }}
                      className="rounded border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {agentMode === 'autonomous' ? (
            runs.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500 px-6">
                <Bot className="h-8 w-8 text-slate-600 mb-2" />
                <p className="text-slate-300 font-medium">Autonomous Task Planner & Executor</p>
                <p className="mt-1 max-w-md">
                  Describe a Windows task (e.g. create Office doc, launch Premiere/Chrome, analyze a website, prepare WhatsApp draft). Requires a free Gemini/Groq API key in Settings.
                </p>
              </div>
            ) : (
              runs.map((run) => (
                <div
                  key={run.id}
                  className="rounded-xl border border-slate-800 bg-[#0c0f17] p-3.5 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{run.goal}</span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-blue-300">
                      {run.status}
                    </span>
                  </div>
                  {run.summary && <p className="text-[11px] text-slate-400">{run.summary}</p>}
                  <div className="space-y-1">
                    {run.steps.map((s, idx) => (
                      <div
                        key={s.step_id}
                        className="flex items-center justify-between rounded border border-slate-800/80 bg-[#10131c] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="truncate text-slate-200">
                          {idx + 1}. {s.title} <span className="text-slate-500">({s.tool_name})</span>
                        </span>
                        <span className="ml-2 shrink-0 text-[10px] uppercase text-slate-400">
                          {s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                  {run.error_message && (
                    <div className="text-[11px] text-rose-300">
                      [{run.error_code}] {run.error_message}
                    </div>
                  )}
                </div>
              ))
            )
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500 px-6">
              <Bot className="h-8 w-8 text-slate-600 mb-2" />
              <p className="text-slate-300 font-medium">Real Agent Chat & Media Ingestion Ready</p>
              <p className="mt-1 max-w-md">
                Messages and uploaded assets persist in SQLite on D: drive. If no LLM key or Ollama is running yet, the worker reports a clear 503 diagnostic instead of fake responses.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  m.role === 'user'
                    ? 'ml-8 border-blue-500/30 bg-blue-600/15 text-slate-100'
                    : 'mr-8 border-slate-800 bg-[#0c0f17] text-slate-200'
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                  <span className="uppercase font-semibold">{m.role}</span>
                  <span>
                    {m.provider ? `${m.provider}${m.model ? ` · ${m.model}` : ''}` : ''}
                  </span>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                {m.attachment_ids.length > 0 && (
                  <div className="mt-2 text-[10px] text-blue-300">
                    Attached {m.attachment_ids.length} file(s)
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={(e) => void handleSend(e)} className="border-t border-slate-800 p-3 space-y-2">
          {attachedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-400">Attached:</span>
              {attachedIds.map((id) => (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded bg-blue-500/20 px-2 py-0.5 text-blue-200"
                >
                  {id}
                  <button
                    type="button"
                    className="text-blue-300 hover:text-white"
                    onClick={() => setAttachedIds((prev) => prev.filter((x) => x !== id))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleFileUpload(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              title="Upload file to D: drive"
              className="rounded-lg border border-slate-700 bg-[#161b28] p-2.5 text-slate-300 hover:text-white disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
            </button>

            {!recording ? (
              <button
                type="button"
                onClick={() => void startRecording()}
                disabled={uploading}
                title="Record voice note"
                className="rounded-lg border border-slate-700 bg-[#161b28] p-2.5 text-slate-300 hover:text-emerald-300 disabled:opacity-50"
              >
                <Mic className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                title="Stop recording and upload"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-600/20 px-2.5 py-2 text-xs font-medium text-rose-200"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{recordSeconds}s</span>
              </button>
            )}

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Give the agent a task or question..."
              className="flex-1 rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />

            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition"
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              <span>Send</span>
            </button>
          </div>
        </form>
      </div>

      {/* Right Column: Uploaded Assets & Voice Clips */}
      <div className="flex h-[calc(100vh-8.5rem)] flex-col rounded-xl border border-slate-800 bg-[#10131c] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Upload className="h-3.5 w-3.5 text-blue-400" />
            Project Files & Voice Notes
          </h2>
          <span className="text-[11px] text-slate-500">{files.length}</span>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto">
          {files.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Upload footage, documents, or record a voice clip to store on D: drive.
            </p>
          ) : (
            files.map((f) => (
              <div
                key={f.id}
                className="rounded-lg border border-slate-800 bg-[#0c0f17] p-2.5 text-xs space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-200">{f.original_name}</div>
                    <div className="text-[10px] text-slate-500">
                      {f.media_kind} · {(f.size_bytes / 1024).toFixed(1)} KB
                      {f.duration_seconds ? ` · ${f.duration_seconds}s` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachedIds((prev) => (prev.includes(f.id) ? prev : [...prev, f.id]))
                    }
                    className="shrink-0 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white"
                  >
                    Attach
                  </button>
                </div>

                {(f.media_kind === 'voice_recording' || f.media_kind === 'audio') && (
                  <div>
                    {audioPreviewUrls[f.id] ? (
                      <audio controls src={audioPreviewUrls[f.id]} className="w-full h-8" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleLoadAudioPreview(f.id)}
                        className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 hover:text-emerald-200"
                      >
                        <Play className="h-3 w-3" />
                        <FileAudio className="h-3 w-3" />
                        Load audio playback
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

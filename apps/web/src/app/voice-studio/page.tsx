'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Mic2, Sliders, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { AudioEnhancementJob, MediaFile, TranscriptionJob } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  enhanceVoice,
  fetchFiles,
  fetchTranscriptions,
  fetchVoiceAudioBlobUrl,
  fetchVoiceJobs,
} from '@/lib/worker-client';

export default function VoiceStudioPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();
  const projectId = activeProjectId || 'proj_default';

  const [files, setFiles] = useState<MediaFile[]>([]);
  const [transcriptions, setTranscriptions] = useState<TranscriptionJob[]>([]);
  const [jobs, setJobs] = useState<AudioEnhancementJob[]>([]);
  const [selectedFileId, setSelectedFileId] = useState('');
  const [selectedTranscriptionId, setSelectedTranscriptionId] = useState('');
  const [intensity, setIntensity] = useState(0.65);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeJob, setActiveJob] = useState<AudioEnhancementJob | null>(null);
  const [originalAudioUrl, setOriginalAudioUrl] = useState<string | null>(null);
  const [enhancedAudioUrl, setEnhancedAudioUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const refresh = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    try {
      const [fileList, transList, voiceList] = await Promise.all([
        fetchFiles(workerUrl, sessionToken, projectId),
        fetchTranscriptions(workerUrl, sessionToken, projectId),
        fetchVoiceJobs(workerUrl, sessionToken, projectId),
      ]);
      setFiles(fileList);
      setTranscriptions(transList);
      setJobs(voiceList);
      if (!selectedFileId && fileList.length > 0) {
        setSelectedFileId(fileList[0].id);
      }
      if (!activeJob && voiceList.length > 0) {
        setActiveJob(voiceList[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load voice studio data');
    }
  }, [isPaired, sessionToken, workerUrl, projectId, selectedFileId, activeJob]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loadComparisonPlayers = async (job: AudioEnhancementJob) => {
    if (!sessionToken) return;
    setLoadingPreview(true);
    setActiveJob(job);
    try {
      const [origUrl, enhUrl] = await Promise.all([
        fetchVoiceAudioBlobUrl(workerUrl, sessionToken, job.id, 'original'),
        fetchVoiceAudioBlobUrl(workerUrl, sessionToken, job.id, 'wav'),
      ]);
      setOriginalAudioUrl(origUrl);
      setEnhancedAudioUrl(enhUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load A/B audio streams');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleRunEnhance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !selectedFileId) return;
    setProcessing(true);
    setError(null);
    try {
      const job = await enhanceVoice(workerUrl, sessionToken, {
        project_id: projectId,
        file_id: selectedFileId,
        intensity,
        transcription_id: selectedTranscriptionId || null,
      });
      await refresh();
      await loadComparisonPlayers(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice enhancement failed');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = async (jobId: string, variant: 'wav' | 'aac' | 'mp3') => {
    if (!sessionToken) return;
    try {
      const url = await fetchVoiceAudioBlobUrl(workerUrl, sessionToken, jobId, variant);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${jobId}-enhanced.${variant === 'aac' ? 'm4a' : variant}`;
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to export ${variant.toUpperCase()}`);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Mic2 className="h-5 w-5 text-blue-400" />
          Voice Studio (DSP Restoration & A/B Mastering)
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Non-synthetic local DSP pipeline: high-pass rumble removal, FFmpeg afftdn denoising, gentle presence EQ, de-essing, soft compression, and -16 LUFS broadcast normalization while preserving natural vocal identity.
        </p>
      </div>

      {!isPaired ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          Pair your local worker in Settings to run FFmpeg/SciPy audio restoration and A/B mastering.
        </div>
      ) : (
        <>
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => void handleRunEnhance(e)}
            className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sliders className="h-4 w-4 text-blue-400" />
              Configure Voice Mastering Run
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Source Audio / Video File</span>
                <select
                  value={selectedFileId}
                  onChange={(e) => setSelectedFileId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">Select uploaded file...</option>
                  {files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.original_name} ({f.media_kind})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Transcript for Filler Detection (Optional)</span>
                <select
                  value={selectedTranscriptionId}
                  onChange={(e) => setSelectedTranscriptionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">None (RMS & silence only)</option>
                  {transcriptions.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} ({t.language})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">
                  DSP Processing Intensity: {Math.round(intensity * 100)}%
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={intensity}
                  onChange={(e) => setIntensity(Number(e.target.value))}
                  className="w-full accent-blue-500 mt-2"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={processing || !selectedFileId}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {processing ? 'Running Local DSP Pipeline...' : 'Enhance Voice & Generate A/B Masters'}
            </button>
          </form>

          {/* A/B Comparison Deck */}
          {activeJob && (
            <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span className="text-sm font-semibold text-white">
                    A/B Comparison · Job {activeJob.id}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                    Intensity {Math.round(activeJob.intensity * 100)}%
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void loadComparisonPlayers(activeJob)}
                    className="rounded-lg border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-500/25"
                  >
                    {loadingPreview ? 'Loading Streams...' : 'Load A/B Audio Players'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload(activeJob.id, 'wav')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" /> WAV
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload(activeJob.id, 'aac')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" /> AAC/M4A
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload(activeJob.id, 'mp3')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" /> MP3
                  </button>
                </div>
              </div>

              {(originalAudioUrl || enhancedAudioUrl) && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 space-y-2">
                    <div className="text-xs font-semibold text-slate-300">Original (48kHz Reference)</div>
                    {originalAudioUrl && <audio controls src={originalAudioUrl} className="w-full" />}
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 bg-[#0c0f17] p-3 space-y-2">
                    <div className="text-xs font-semibold text-emerald-300">Enhanced Master (-16 LUFS)</div>
                    {enhancedAudioUrl && <audio controls src={enhancedAudioUrl} className="w-full" />}
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3">
                  <div className="text-[11px] text-slate-400">Original RMS / Peak</div>
                  <div className="mt-1 font-mono text-white">
                    {String(activeJob.metrics?.original_rms_dbfs ?? '—')} dBFS /{' '}
                    {String(activeJob.metrics?.original_peak_dbfs ?? '—')} dB
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3">
                  <div className="text-[11px] text-slate-400">Enhanced RMS / Peak</div>
                  <div className="mt-1 font-mono text-emerald-300">
                    {String(activeJob.metrics?.enhanced_rms_dbfs ?? '—')} dBFS /{' '}
                    {String(activeJob.metrics?.enhanced_peak_dbfs ?? '—')} dB
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3">
                  <div className="text-[11px] text-slate-400">Detected Silences</div>
                  <div className="mt-1 font-mono text-white">{activeJob.silences.length} gaps</div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3">
                  <div className="text-[11px] text-slate-400">Filler Words Flagged</div>
                  <div className="mt-1 font-mono text-amber-300">{activeJob.filler_words.length} detected</div>
                </div>
              </div>

              {activeJob.filler_words.length > 0 && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                  <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5 mb-2">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Detected Filler Words (Review before cutting)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeJob.filler_words.slice(0, 20).map((fw, idx) => (
                      <span key={`${fw.start}-${idx}`} className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">
                        “{fw.word}” @ {fw.start.toFixed(1)}s
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* History list */}
          {jobs.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Voice Mastering Jobs
              </div>
              <div className="space-y-1.5">
                {jobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => void loadComparisonPlayers(job)}
                    className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                      activeJob?.id === job.id
                        ? 'border-blue-500/50 bg-blue-500/10 text-white'
                        : 'border-slate-800 bg-[#0c0f17] text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span>
                      {job.id} · Intensity {Math.round(job.intensity * 100)}% ·{' '}
                      {job.silences.length} silences
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(job.created_at).toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Captions, CheckCircle2, Sparkles, Type } from 'lucide-react';
import type { TranscriptionJob } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  fetchPreferences,
  fetchTranscriptions,
  savePreference,
} from '@/lib/worker-client';

const CAPTION_PRESETS = [
  {
    id: 'kinetic_highlight',
    label: 'Kinetic Word Highlight',
    desc: 'Active word cyan pop + dark outline, ideal for high-retention reels & explainers.',
  },
  {
    id: 'roman_urdu_creator',
    label: 'Roman Urdu / Hindi / Urdu Bold',
    desc: 'High-contrast large subtitle plate designed for Hinglish, Urdu, and Hindi clarity.',
  },
  {
    id: 'bold_hook',
    label: 'Bold Hook Impact',
    desc: 'Punchy large headline captions for opening 5-second attention hooks.',
  },
  {
    id: 'clean_minimal',
    label: 'Clean Editorial Minimal',
    desc: 'Subtle documentary-grade bottom captions for calm tutorials and podcasts.',
  },
] as const;

export default function CaptionStudioPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();
  const projectId = activeProjectId || 'proj_default';

  const [transcriptions, setTranscriptions] = useState<TranscriptionJob[]>([]);
  const [selectedTrId, setSelectedTrId] = useState('');
  const [captionStyle, setCaptionStyle] = useState('kinetic_highlight');
  const [captionPosition, setCaptionPosition] = useState<'bottom' | 'top' | 'center_safe'>('bottom');
  const [sampleText, setSampleText] = useState('Bhai, AI Video Studio live hai — har word par active highlight!');
  const [activeWordIdx, setActiveWordIdx] = useState(2);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    try {
      const [trs, prefs] = await Promise.all([
        fetchTranscriptions(workerUrl, sessionToken, projectId),
        fetchPreferences(workerUrl, sessionToken, projectId),
      ]);
      setTranscriptions(trs);
      if (!selectedTrId && trs.length > 0) setSelectedTrId(trs[0].id);
      const stylePref = prefs.find((p) => p.pref_key === 'caption_style');
      const posPref = prefs.find((p) => p.pref_key === 'caption_position');
      if (stylePref && typeof stylePref.pref_value === 'string') setCaptionStyle(stylePref.pref_value);
      if (
        posPref &&
        (posPref.pref_value === 'bottom' || posPref.pref_value === 'top' || posPref.pref_value === 'center_safe')
      ) {
        setCaptionPosition(posPref.pref_value);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load captions');
    }
  }, [isPaired, sessionToken, workerUrl, projectId, selectedTrId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const words = sampleText.split(/\s+/).filter(Boolean);
    if (words.length === 0) return;
    const t = setInterval(() => {
      setActiveWordIdx((i) => (i + 1) % words.length);
    }, 520);
    return () => clearInterval(t);
  }, [sampleText]);

  const handleSavePreset = async () => {
    if (!sessionToken) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      await Promise.all([
        savePreference(workerUrl, sessionToken, {
          project_id: projectId,
          pref_key: 'caption_style',
          pref_value: captionStyle,
        }),
        savePreference(workerUrl, sessionToken, {
          project_id: projectId,
          pref_key: 'caption_position',
          pref_value: captionPosition,
        }),
      ]);
      setStatus(`Saved "${captionStyle}" (${captionPosition}) as default for project ${projectId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save caption preset');
    } finally {
      setSaving(false);
    }
  };

  const activeTranscript = transcriptions.find((t) => t.id === selectedTrId);
  const words = sampleText.split(/\s+/).filter(Boolean);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Captions className="h-5 w-5 text-blue-400" />
          Caption Intelligence Studio (Urdu / Hindi / Roman Urdu / English)
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Configure word-level karaoke highlighting, safe face-avoidance subtitle placement, and inspect Whisper word timestamps before rendering in Video Studio.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}
      {status && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5" /> {status}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Type className="h-4 w-4 text-blue-400" />
            Typography & Safe Zone Presets
          </div>

          <div className="space-y-2">
            {CAPTION_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setCaptionStyle(p.id)}
                className={`w-full rounded-lg border p-3 text-left text-xs transition ${
                  captionStyle === p.id
                    ? 'border-blue-500 bg-blue-500/10 text-white'
                    : 'border-slate-800 bg-[#0c0f17] text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold">{p.label}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{p.desc}</div>
              </button>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">Face-Safe Alignment</span>
            <select
              value={captionPosition}
              onChange={(e) => setCaptionPosition(e.target.value as 'bottom' | 'top' | 'center_safe')}
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            >
              <option value="bottom">Bottom Safe Margin (Default Creator)</option>
              <option value="top">Top Safe Zone (Face / Lower-Third Clear)</option>
              <option value="center_safe">Center Kinetic Focus</option>
            </select>
          </label>

          <button
            type="button"
            disabled={!isPaired || saving}
            onClick={() => void handleSavePreset()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {saving ? 'Saving Preset...' : 'Save Default Caption Style to Project'}
          </button>
        </div>

        {/* Live Interactive Subtitle Stage Preview */}
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Live Safe-Margin & Word Highlight Preview
          </div>
          <div className="relative h-64 rounded-xl border border-slate-800 bg-gradient-to-br from-[#0b1020] via-[#090b10] to-[#111827] p-4 flex flex-col justify-between overflow-hidden">
            <div className="text-[10px] font-mono text-slate-500">1920x1080 SAFE FRAME · {captionPosition.toUpperCase()}</div>
            <div
              className={`w-full text-center px-3 ${
                captionPosition === 'top'
                  ? 'order-first mt-2'
                  : captionPosition === 'center_safe'
                    ? 'my-auto'
                    : 'mt-auto mb-2'
              }`}
            >
              <div className="inline-block rounded-lg bg-black/70 px-4 py-2 shadow-lg border border-white/10">
                {words.map((w, idx) => (
                  <span
                    key={`${w}-${idx}`}
                    className={`inline-block mx-1 font-bold transition ${
                      captionStyle === 'bold_hook' || captionStyle === 'roman_urdu_creator'
                        ? 'text-lg'
                        : 'text-sm'
                    } ${
                      captionStyle === 'kinetic_highlight' && idx === activeWordIdx
                        ? 'text-sky-400 scale-105'
                        : 'text-white'
                    }`}
                  >
                    {w}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <input
            type="text"
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            placeholder="Test Roman Urdu / Urdu / Hindi / English caption..."
            className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
          />
        </div>
      </div>

      {/* Whisper Segments Inspector */}
      {isPaired && (
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Transcribed Timestamped Segments (Whisper.cpp)
            </div>
            <select
              value={selectedTrId}
              onChange={(e) => setSelectedTrId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-1.5 text-xs text-white"
            >
              <option value="">Select transcription...</option>
              {transcriptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} ({t.language} · {t.segments.length} segments)
                </option>
              ))}
            </select>
          </div>
          {activeTranscript && activeTranscript.segments.length > 0 ? (
            <div className="max-h-64 overflow-y-auto space-y-1.5 text-xs">
              {activeTranscript.segments.map((seg, i) => (
                <div
                  key={`${seg.start}-${i}`}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-[#0c0f17] px-3 py-2"
                >
                  <span className="font-mono text-[11px] text-sky-300 shrink-0">
                    {seg.start.toFixed(2)}s → {seg.end.toFixed(2)}s
                  </span>
                  <span className="flex-1 text-slate-200">{seg.text}</span>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {seg.words.length} word timestamps
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Run Whisper transcription inside Storyboard first to inspect word-level segments here.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import { Box, Clapperboard, Sparkles, Code2, ChevronDown } from 'lucide-react';
import { ThreePreview } from '@/components/ThreePreview';
import { useStudio } from '@/components/StudioContext';
import {
  fetchMotionPreviewBlobUrl,
  generateRemotionBrief,
  renderBlender3D,
} from '@/lib/worker-client';

export default function MotionGraphicsPage() {
  const { isPaired, workerUrl, sessionToken } = useStudio();

  const [headline, setHeadline] = useState('HYDER AI STUDIO');
  const [subheadline, setSubheadline] = useState('Premiere Pro + Remotion + Three.js Motion Engine');
  const [styleMode, setStyleMode] = useState('kinetic_typography');
  const [accentHex, setAccentHex] = useState('#38bdf8');
  const [durationSec, setDurationSec] = useState(4);
  const [fps, setFps] = useState(24);

  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [remotionBrief, setRemotionBrief] = useState<Record<string, unknown> | null>(null);

  const [showOptionalBlender, setShowOptionalBlender] = useState(false);
  const [renderingBlender, setRenderingBlender] = useState(false);
  const [blenderJob, setBlenderJob] = useState<{
    job_id: string;
    engine: string;
    frame_count: number;
    fps: number;
    script_path: string;
  } | null>(null);
  const [previewPngUrl, setPreviewPngUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleBuildRemotionBrief = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!sessionToken) return;
    setGeneratingBrief(true);
    setError(null);
    try {
      const brief = await generateRemotionBrief(workerUrl, sessionToken, {
        title: headline,
        subtitle: subheadline,
        style_mode: styleMode,
        accent_color: accentHex,
        duration_seconds: Math.max(durationSec, 1),
      });
      setRemotionBrief(brief);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build Remotion brief');
    } finally {
      setGeneratingBrief(false);
    }
  };

  const handleRenderBlender = async () => {
    if (!sessionToken) return;
    setRenderingBlender(true);
    setError(null);
    try {
      const res = await renderBlender3D(workerUrl, sessionToken, {
        headline,
        duration_seconds: Math.min(10, Math.max(1, durationSec)),
        fps,
        style: styleMode,
        accent_hex: accentHex,
      });
      setBlenderJob(res);
      const pngUrl = await fetchMotionPreviewBlobUrl(workerUrl, sessionToken, res.job_id);
      setPreviewPngUrl(pngUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Blender 3D render failed');
    } finally {
      setRenderingBlender(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Box className="h-5 w-5 text-blue-400" />
          Motion Graphics Engine (Three.js + Remotion + FFmpeg)
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Programmatic kinetic typography, animated infographics, and interactive Three.js 3D overlays without needing Blender—plus optional local 3D scene rendering when needed.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={(e) => void handleBuildRemotionBrief(e)}
          className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Clapperboard className="h-4 w-4 text-blue-400" />
            Motion Creative Brief
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">Headline Text</span>
            <input
              type="text"
              required
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">Subheadline / Callout</span>
            <input
              type="text"
              value={subheadline}
              onChange={(e) => setSubheadline(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Motion Preset</span>
              <select
                value={styleMode}
                onChange={(e) => setStyleMode(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-2 text-xs text-white"
              >
                <option value="kinetic_typography">Kinetic Typography</option>
                <option value="3d_infographic_stage">3D Infographic Stage</option>
                <option value="lower_third_callout">Lower-Third Callout</option>
                <option value="animated_chart">Animated Stat Chart</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Duration (sec)</span>
              <input
                type="number"
                min={1}
                max={30}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Accent Color</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accentHex}
                  onChange={(e) => setAccentHex(e.target.value)}
                  className="h-8 w-10 rounded border border-slate-700 bg-[#0c0f17]"
                />
                <span className="font-mono text-xs text-slate-300">{accentHex}</span>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="submit"
              disabled={!isPaired || generatingBrief}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Code2 className="h-3.5 w-3.5" />
              {generatingBrief ? 'Generating Remotion Brief...' : 'Generate Remotion Scene Brief'}
            </button>
          </div>
          {!isPaired && (
            <p className="text-[11px] text-amber-300">
              Interactive Three.js WebGL preview works live; pair your local worker in Settings to generate Remotion motion specs.
            </p>
          )}
        </form>

        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Interactive Three.js WebGL Viewport
          </div>
          <ThreePreview headline={headline} accentHex={accentHex} styleMode={styleMode} />
        </div>
      </div>

      {remotionBrief && (
        <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Remotion DynamicScene Props JSON (@hyder/motion-engine)
          </div>
          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#090b10] p-3 text-[11px] text-slate-300">
            {JSON.stringify(remotionBrief, null, 2)}
          </pre>
        </div>
      )}

      {/* Optional Blender Section (collapsed by default) */}
      <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4">
        <button
          type="button"
          onClick={() => setShowOptionalBlender((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-400 hover:text-slate-200"
        >
          <span>Optional Headless 3D Engine (Blender 4.2 — Only if you want local 3D PNG sequences)</span>
          <ChevronDown className={`h-4 w-4 transition ${showOptionalBlender ? 'rotate-180' : ''}`} />
        </button>
        {showOptionalBlender && (
          <div className="mt-4 space-y-3 border-t border-slate-800 pt-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-xs text-white"
              >
                <option value={12}>12 fps</option>
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
              </select>
              <button
                type="button"
                disabled={!isPaired || renderingBlender}
                onClick={() => void handleRenderBlender()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {renderingBlender ? 'Rendering...' : 'Render Optional Blender PNG Sequence'}
              </button>
            </div>
            {blenderJob && previewPngUrl && (
              <div className="overflow-hidden rounded-lg border border-slate-800 bg-black p-2">
                <div className="mb-2 text-[11px] text-emerald-300">
                  {blenderJob.engine} · {blenderJob.frame_count} frames @ {blenderJob.fps} fps
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewPngUrl}
                  alt={`Blender output ${blenderJob.job_id}`}
                  className="mx-auto max-h-[300px] object-contain"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import { Box, Clapperboard, Sparkles, Code2, Download } from 'lucide-react';
import { ThreePreview } from '@/components/ThreePreview';
import { useStudio } from '@/components/StudioContext';
import {
  fetchMotionPreviewBlobUrl,
  fetchMotionVideoBlobUrl,
  generateRemotionBrief,
  renderView3Motion,
} from '@/lib/worker-client';

export default function MotionGraphicsPage() {
  const { isPaired, workerUrl, sessionToken } = useStudio();

  const [headline, setHeadline] = useState('HYDER AI STUDIO');
  const [subheadline, setSubheadline] = useState('View3 WebGL + Remotion Motion Engine');
  const [styleMode, setStyleMode] = useState('kinetic_typography');
  const [accentHex, setAccentHex] = useState('#38bdf8');
  const [durationSec, setDurationSec] = useState(3);
  const [fps, setFps] = useState(24);

  const [renderingView3, setRenderingView3] = useState(false);
  const [view3Job, setView3Job] = useState<{
    job_id: string;
    engine: string;
    frame_count: number;
    fps: number;
    video_path: string;
  } | null>(null);
  const [previewPngUrl, setPreviewPngUrl] = useState<string | null>(null);
  const [motionVideoUrl, setMotionVideoUrl] = useState<string | null>(null);

  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [remotionBrief, setRemotionBrief] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRenderView3 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setRenderingView3(true);
    setError(null);
    try {
      const res = await renderView3Motion(workerUrl, sessionToken, {
        headline,
        subtitle: subheadline,
        duration_seconds: Math.min(12, Math.max(1, durationSec)),
        fps,
        style: styleMode,
        accent_hex: accentHex,
      });
      setView3Job(res);
      const [pngUrl, vidUrl] = await Promise.all([
        fetchMotionPreviewBlobUrl(workerUrl, sessionToken, res.job_id),
        fetchMotionVideoBlobUrl(workerUrl, sessionToken, res.job_id),
      ]);
      setPreviewPngUrl(pngUrl);
      setMotionVideoUrl(vidUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'View3 motion render failed');
    } finally {
      setRenderingView3(false);
    }
  };

  const handleBuildRemotionBrief = async () => {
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

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Box className="h-5 w-5 text-blue-400" />
          View3 3D Motion Graphics (Three.js + WebGL + Remotion + FFmpeg)
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Zero-Blender programmatic 3D & kinetic motion graphics: interactive Three.js WebGL camera viewport, instant local 3D MP4 clip rendering, and Remotion scene creative briefs.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={(e) => void handleRenderView3(e)}
          className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Clapperboard className="h-4 w-4 text-blue-400" />
            View3 Creative Motion Brief
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">3D Headline Text</span>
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
              <span className="text-[11px] text-slate-400">View3 Preset</span>
              <select
                value={styleMode}
                onChange={(e) => setStyleMode(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-2 text-xs text-white"
              >
                <option value="kinetic_typography">Kinetic 3D Typography</option>
                <option value="3d_infographic_stage">3D Infographic Stage</option>
                <option value="animated_chart">Animated Stat Chart</option>
                <option value="lower_third_callout">Lower-Third Callout</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Duration (sec)</span>
              <input
                type="number"
                min={1}
                max={12}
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
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">Frame Rate (FPS)</span>
            <select
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-2 text-xs text-white"
            >
              <option value={24}>24 fps (Cinema)</option>
              <option value={30}>30 fps (Web / YouTube)</option>
            </select>
          </label>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="submit"
              disabled={!isPaired || renderingView3}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {renderingView3 ? 'Rendering View3 MP4...' : 'Render View3 Motion MP4'}
            </button>
            <button
              type="button"
              disabled={!isPaired || generatingBrief}
              onClick={() => void handleBuildRemotionBrief()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <Code2 className="h-3.5 w-3.5" />
              {generatingBrief ? 'Generating Brief...' : 'Generate Remotion Scene Brief'}
            </button>
          </div>
          {!isPaired && (
            <p className="text-[11px] text-amber-300">
              Interactive Three.js WebGL preview works live in-browser right now; pair your local worker in Settings to export View3 MP4 clips to disk.
            </p>
          )}
        </form>

        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Interactive View3 Three.js Viewport
          </div>
          <ThreePreview headline={headline} accentHex={accentHex} styleMode={styleMode} />
        </div>
      </div>

      {view3Job && (
        <div className="rounded-xl border border-emerald-500/30 bg-[#10131c] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-semibold text-emerald-300">
              View3 Render Complete · {view3Job.engine} ({view3Job.frame_count} frames @ {view3Job.fps} fps)
            </div>
            {motionVideoUrl && (
              <a
                href={motionVideoUrl}
                download={`${view3Job.job_id}.mp4`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" /> Download Motion MP4
              </a>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {motionVideoUrl && (
              <video
                controls
                loop
                src={motionVideoUrl}
                className="w-full rounded-lg border border-slate-800 bg-black"
              />
            )}
            {previewPngUrl && (
              <div className="overflow-hidden rounded-lg border border-slate-800 bg-black flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewPngUrl}
                  alt={`Rendered View3 frame for ${view3Job.job_id}`}
                  className="max-h-[300px] object-contain"
                />
              </div>
            )}
          </div>
        </div>
      )}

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
    </div>
  );
}

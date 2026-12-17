'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Video,
  Play,
  ShieldCheck,
  AlertTriangle,
  Download,
  RefreshCw,
} from 'lucide-react';
import type { MediaFile, MediaLibraryItem, RenderJob, Storyboard } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  fetchFiles,
  fetchPremiereXmlBlobUrl,
  fetchRenderJobs,
  fetchRenderedVideoBlobUrl,
  fetchStoryboards,
  renderVideoFromStoryboard,
  rerunRenderQc,
  searchLibrary,
} from '@/lib/worker-client';

export default function VideoStudioPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();
  const projectId = activeProjectId || 'proj_default';

  const [storyboards, setStoryboards] = useState<Storyboard[]>([]);
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [musicAssets, setMusicAssets] = useState<MediaLibraryItem[]>([]);
  const [sfxAssets, setSfxAssets] = useState<MediaLibraryItem[]>([]);
  const [renders, setRenders] = useState<RenderJob[]>([]);

  const [storyboardId, setStoryboardId] = useState('');
  const [sourceFileId, setSourceFileId] = useState('');
  const [musicId, setMusicId] = useState('');
  const [sfxId, setSfxId] = useState('');
  const [musicVolume, setMusicVolume] = useState(0.18);
  const [colorGrade, setColorGrade] = useState<'cinematic' | 'crisp' | 'warm' | 'natural'>('cinematic');
  const [captionStyle, setCaptionStyle] = useState<
    'kinetic_highlight' | 'roman_urdu_creator' | 'bold_hook' | 'clean_minimal'
  >('kinetic_highlight');
  const [captionPosition, setCaptionPosition] = useState<'bottom' | 'top' | 'center_safe'>('bottom');

  const [rendering, setRendering] = useState(false);
  const [rerunningQc, setRerunningQc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRender, setActiveRender] = useState<RenderJob | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    try {
      const [sbs, fls, mus, sfxList, rns] = await Promise.all([
        fetchStoryboards(workerUrl, sessionToken, projectId),
        fetchFiles(workerUrl, sessionToken, projectId),
        searchLibrary(workerUrl, sessionToken, '', 'music'),
        searchLibrary(workerUrl, sessionToken, '', 'sfx'),
        fetchRenderJobs(workerUrl, sessionToken, projectId),
      ]);
      setStoryboards(sbs);
      setFiles(fls);
      setMusicAssets(mus);
      setSfxAssets(sfxList);
      setRenders(rns);
      if (!storyboardId && sbs.length > 0) setStoryboardId(sbs[0].id);
      if (!sourceFileId && fls.length > 0) setSourceFileId(fls[0].id);
      if (!activeRender && rns.length > 0) setActiveRender(rns[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Video Studio');
    }
  }, [isPaired, sessionToken, workerUrl, projectId, storyboardId, sourceFileId, activeRender]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loadVideoPlayer = async (job: RenderJob) => {
    if (!sessionToken || !job.output_mp4_path) return;
    setActiveRender(job);
    try {
      const url = await fetchRenderedVideoBlobUrl(workerUrl, sessionToken, job.id);
      setVideoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stream rendered MP4');
    }
  };

  const handleRender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !storyboardId || !sourceFileId) return;
    setRendering(true);
    setError(null);
    try {
      const job = await renderVideoFromStoryboard(workerUrl, sessionToken, {
        storyboard_id: storyboardId,
        source_file_id: sourceFileId,
        music_library_id: musicId || null,
        music_volume: musicVolume,
        color_grade: colorGrade,
        caption_style: captionStyle,
        caption_position: captionPosition,
        sfx_library_id: sfxId || null,
      });
      await refresh();
      await loadVideoPlayer(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Render failed');
    } finally {
      setRendering(false);
    }
  };

  const handleRerunQc = async (jobId: string) => {
    if (!sessionToken) return;
    setRerunningQc(true);
    setError(null);
    try {
      const res = await rerunRenderQc(workerUrl, sessionToken, jobId);
      setActiveRender(res.render_job);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QC inspection failed');
    } finally {
      setRerunningQc(false);
    }
  };

  const handleExportPremiere = async () => {
    if (!sessionToken || !storyboardId || !sourceFileId) return;
    setError(null);
    try {
      const url = await fetchPremiereXmlBlobUrl(workerUrl, sessionToken, storyboardId, sourceFileId);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${storyboardId}_premiere.xml`;
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Premiere Pro XML export failed');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Video className="h-5 w-5 text-blue-400" />
          Video Studio, Premiere XML Export & Automated QC
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Executes approved storyboards locally with FFmpeg (punch-in reframing, color grading, sidechain music ducking, B-roll/Veo overlays, ASS subtitles), exports Adobe Premiere Pro CC XML timelines, and runs post-render QC.
        </p>
      </div>

      {!isPaired ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          Pair your local worker in Settings to render MP4 masters and run automated QC inspection.
        </div>
      ) : (
        <>
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => void handleRender(e)}
            className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4"
          >
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Storyboard (Must Be Approved)</span>
                <select
                  value={storyboardId}
                  onChange={(e) => setStoryboardId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">Select storyboard...</option>
                  {storyboards.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.approved ? 'Approved' : s.automatic_mode ? 'Auto' : 'Locked'})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Main Camera Source Footage</span>
                <select
                  value={sourceFileId}
                  onChange={(e) => setSourceFileId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">Select footage...</option>
                  {files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.original_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Background Music (Sidechain Ducked)</span>
                <select
                  value={musicId}
                  onChange={(e) => setMusicId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">No Background Music</option>
                  {musicAssets.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.filename}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Color Grade Profile</span>
                <select
                  value={colorGrade}
                  onChange={(e) =>
                    setColorGrade(e.target.value as 'cinematic' | 'crisp' | 'warm' | 'natural')
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="cinematic">Cinematic Contrast</option>
                  <option value="crisp">Crisp Unsharp</option>
                  <option value="warm">Warm Creator</option>
                  <option value="natural">Natural Neutral</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Caption Style</span>
                <select
                  value={captionStyle}
                  onChange={(e) =>
                    setCaptionStyle(
                      e.target.value as
                        | 'kinetic_highlight'
                        | 'roman_urdu_creator'
                        | 'bold_hook'
                        | 'clean_minimal',
                    )
                  }
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="kinetic_highlight">Kinetic Word Highlight</option>
                  <option value="roman_urdu_creator">Roman Urdu / Hindi Bold</option>
                  <option value="bold_hook">Bold Hook Headline</option>
                  <option value="clean_minimal">Minimal Documentary</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Caption Safe Position</span>
                <select
                  value={captionPosition}
                  onChange={(e) => setCaptionPosition(e.target.value as 'bottom' | 'top' | 'center_safe')}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="bottom">Bottom Safe</option>
                  <option value="top">Top Face-Clear</option>
                  <option value="center_safe">Center Focus</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Sound Design SFX Overlay</span>
                <select
                  value={sfxId}
                  onChange={(e) => setSfxId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">No SFX Layer</option>
                  {sfxAssets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.filename}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-3 text-xs text-slate-300">
                <span>Music Ducking Base Volume: {Math.round(musicVolume * 100)}%</span>
                <input
                  type="range"
                  min={0.05}
                  max={0.45}
                  step={0.02}
                  value={musicVolume}
                  onChange={(e) => setMusicVolume(Number(e.target.value))}
                  className="accent-blue-500"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!storyboardId || !sourceFileId}
                  onClick={() => void handleExportPremiere()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 px-3.5 py-2 text-xs font-medium text-purple-200 hover:bg-purple-500/25 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export Premiere Pro XML
                </button>
                <button
                  type="submit"
                  disabled={rendering || !storyboardId || !sourceFileId}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {rendering ? 'Rendering MP4 & Running QC...' : 'Render Approved Final MP4'}
                </button>
              </div>
            </div>
          </form>

          {/* Active Render Preview & QC Inspector */}
          {activeRender && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Output Master · {activeRender.id}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void loadVideoPlayer(activeRender)}
                      className="rounded border border-blue-500/40 bg-blue-500/15 px-2.5 py-1 text-blue-300 hover:bg-blue-500/25"
                    >
                      Load Video Player
                    </button>
                    {videoUrl && (
                      <a
                        href={videoUrl}
                        download={`${activeRender.id}.mp4`}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                      >
                        <Download className="h-3 w-3" /> MP4
                      </a>
                    )}
                  </div>
                </div>
                {videoUrl ? (
                  <video controls src={videoUrl} className="w-full rounded-lg border border-slate-800 bg-black" />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-800 py-14 text-center text-xs text-slate-500">
                    Click &quot;Load Video Player&quot; to stream local rendered MP4 from disk.
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    {activeRender.qc_report?.passed ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                    )}
                    Automated Quality Control Report
                  </div>
                  <button
                    type="button"
                    disabled={rerunningQc}
                    onClick={() => void handleRerunQc(activeRender.id)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {rerunningQc ? 'Inspecting...' : 'Re-run QC'}
                  </button>
                </div>

                {activeRender.qc_report ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded border border-slate-800 bg-[#0c0f17] p-2">
                        <div className="text-[10px] text-slate-400">Status</div>
                        <div
                          className={`font-semibold ${
                            activeRender.qc_report.passed ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {activeRender.qc_report.passed ? 'QC PASSED' : 'ISSUES FOUND'}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800 bg-[#0c0f17] p-2">
                        <div className="text-[10px] text-slate-400">Duration</div>
                        <div className="font-mono text-white">
                          {activeRender.qc_report.duration_seconds?.toFixed(2) ?? '—'}s / exp{' '}
                          {activeRender.qc_report.expected_duration_seconds?.toFixed(1) ?? '—'}s
                        </div>
                      </div>
                      <div className="rounded border border-slate-800 bg-[#0c0f17] p-2">
                        <div className="text-[10px] text-slate-400">Stream Check</div>
                        <div className="font-mono text-white">
                          {activeRender.qc_report.width ?? '?'}x{activeRender.qc_report.height ?? '?'} ·{' '}
                          {activeRender.qc_report.has_audio ? 'Audio OK' : 'No Audio'}
                        </div>
                      </div>
                    </div>
                    <div className="rounded border border-slate-800 bg-[#0c0f17] p-2.5 text-[11px] text-slate-300">
                      Subtitles Burned: {activeRender.qc_report.has_subtitles ? 'Yes' : 'No'} · Black Frame Intervals:{' '}
                      {activeRender.qc_report.black_frames.length} · Keyframe Captures:{' '}
                      {activeRender.qc_report.representative_frames.length}
                    </div>
                    {activeRender.qc_report.issues.length > 0 && (
                      <div className="rounded border border-rose-500/30 bg-rose-500/10 p-2.5 space-y-1 text-[11px] text-rose-200">
                        <div className="font-semibold">Correction Plan Required:</div>
                        {activeRender.qc_report.issues.map((iss, i) => (
                          <div key={i}>• {iss}</div>
                        ))}
                        {activeRender.qc_report.correction_plan.map((cp, i) => (
                          <div key={`cp-${i}`} className="text-amber-200">
                            → Fix: {cp}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-slate-400">No QC report recorded for this render yet.</p>
                )}
              </div>
            </div>
          )}

          {renders.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Render Job History
              </div>
              <div className="space-y-1.5">
                {renders.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void loadVideoPlayer(r)}
                    className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                      activeRender?.id === r.id
                        ? 'border-blue-500/50 bg-blue-500/10 text-white'
                        : 'border-slate-800 bg-[#0c0f17] text-slate-300'
                    }`}
                  >
                    <span>
                      {r.id} · Storyboard {r.storyboard_id} · {r.status.toUpperCase()} ·{' '}
                      {r.qc_report?.passed ? 'QC Passed' : 'QC Pending/Failed'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(r.created_at).toLocaleString()}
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

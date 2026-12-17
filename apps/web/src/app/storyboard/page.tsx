'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Clapperboard,
  CheckCircle2,
  RefreshCw,
  FileAudio,
  Film,
  Sparkles,
  Download,
  Lock,
} from 'lucide-react';
import type {
  FootageAnalysis,
  MediaLibraryItem,
  Storyboard,
  StoryboardScene,
  TranscriptionJob,
  MediaFile,
} from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  approveStoryboard,
  fetchAnalyses,
  fetchFiles,
  fetchPremiereXmlBlobUrl,
  fetchStoryboards,
  fetchTranscriptions,
  generateStoryboard,
  generateStoryboardCloud,
  patchStoryboardScene,
  regenerateStoryboardScene,
  runFootageAnalysis,
  runTranscription,
  searchLibrary,
} from '@/lib/worker-client';

export default function StoryboardPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();
  const projectId = activeProjectId || 'proj_default';

  const [files, setFiles] = useState<MediaFile[]>([]);
  const [transcriptions, setTranscriptions] = useState<TranscriptionJob[]>([]);
  const [analyses, setAnalyses] = useState<FootageAnalysis[]>([]);
  const [storyboards, setStoryboards] = useState<Storyboard[]>([]);
  const [libraryItems, setLibraryItems] = useState<MediaLibraryItem[]>([]);

  const [selectedFileId, setSelectedFileId] = useState('');
  const [language, setLanguage] = useState('auto');
  const [selectedTranscriptionId, setSelectedTranscriptionId] = useState('');
  const [selectedAnalysisId, setSelectedAnalysisId] = useState('');
  const [sbTitle, setSbTitle] = useState('Main Edit Storyboard');
  const [creativeBrief, setCreativeBrief] = useState(
    'Create a high-retention narrative edit with strong hook, intentional J/L cuts, clean B-roll, and clear subtitles.',
  );
  const [automaticMode, setAutomaticMode] = useState(false);

  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [cloudScript, setCloudScript] = useState('');
  const [cloudStoryboard, setCloudStoryboard] = useState<{
    title: string;
    storytelling_arc: string;
    scenes: Array<Record<string, unknown>>;
    provider: string;
    model: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeStoryboard, setActiveStoryboard] = useState<Storyboard | null>(null);
  const [regenNotes, setRegenNotes] = useState<Record<number, string>>({});

  const refreshAll = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    try {
      const [fList, tList, aList, sbList, libList] = await Promise.all([
        fetchFiles(workerUrl, sessionToken, projectId),
        fetchTranscriptions(workerUrl, sessionToken, projectId),
        fetchAnalyses(workerUrl, sessionToken, projectId),
        fetchStoryboards(workerUrl, sessionToken, projectId),
        searchLibrary(workerUrl, sessionToken, ''),
      ]);
      setFiles(fList);
      setTranscriptions(tList);
      setAnalyses(aList);
      setStoryboards(sbList);
      setLibraryItems(libList);
      if (!selectedFileId && fList.length > 0) setSelectedFileId(fList[0].id);
      if (!selectedTranscriptionId && tList.length > 0) setSelectedTranscriptionId(tList[0].id);
      if (!selectedAnalysisId && aList.length > 0) setSelectedAnalysisId(aList[0].id);
      if (sbList.length > 0 && !activeStoryboard) setActiveStoryboard(sbList[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load storyboard workspace');
    }
  }, [
    isPaired,
    sessionToken,
    workerUrl,
    projectId,
    selectedFileId,
    selectedTranscriptionId,
    selectedAnalysisId,
    activeStoryboard,
  ]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleTranscribe = async () => {
    if (!sessionToken || !selectedFileId) return;
    setBusyStep('transcribe');
    setError(null);
    setNotice(null);
    try {
      const tr = await runTranscription(workerUrl, sessionToken, {
        project_id: projectId,
        file_id: selectedFileId,
        language,
      });
      setSelectedTranscriptionId(tr.id);
      setNotice(
        `Transcribed ${tr.completed_chunks}/${tr.total_chunks} chunk(s) (${tr.language}) with verified timestamps.`,
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      setBusyStep(null);
    }
  };

  const handleAnalyzeFootage = async () => {
    if (!sessionToken || !selectedFileId) return;
    setBusyStep('analyze');
    setError(null);
    setNotice(null);
    try {
      const an = await runFootageAnalysis(workerUrl, sessionToken, {
        project_id: projectId,
        file_id: selectedFileId,
      });
      setSelectedAnalysisId(an.id);
      setNotice(
        `Detected ${an.scenes.length} scene(s), ${an.silences.length} silence(s), and extracted keyframes.`,
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Footage analysis failed');
    } finally {
      setBusyStep(null);
    }
  };

  const handleGenerateStoryboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !sbTitle.trim()) return;
    setBusyStep('storyboard');
    setError(null);
    setNotice(null);
    try {
      const created = await generateStoryboard(workerUrl, sessionToken, {
        project_id: projectId,
        title: sbTitle.trim(),
        transcription_id: selectedTranscriptionId || null,
        analysis_id: selectedAnalysisId || null,
        creative_brief: creativeBrief,
        automatic_mode: automaticMode,
      });
      setActiveStoryboard(created);
      setNotice(`Generated ${created.scenes.length}-scene storyboard (${created.provider || 'local'} / ${created.model || 'structured'}).`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Storyboard generation failed');
    } finally {
      setBusyStep(null);
    }
  };

  const handleScenePatch = async (sceneNumber: number, patch: Record<string, unknown>) => {
    if (!sessionToken || !activeStoryboard) return;
    setError(null);
    try {
      const updated = await patchStoryboardScene(
        workerUrl,
        sessionToken,
        activeStoryboard.id,
        sceneNumber,
        patch,
      );
      setActiveStoryboard(updated);
      setNotice(`Updated Scene ${sceneNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to update scene ${sceneNumber}`);
    }
  };

  const handleRegenerateScene = async (sceneNumber: number) => {
    if (!sessionToken || !activeStoryboard) return;
    setBusyStep(`regen-${sceneNumber}`);
    setError(null);
    try {
      const updated = await regenerateStoryboardScene(
        workerUrl,
        sessionToken,
        activeStoryboard.id,
        sceneNumber,
        regenNotes[sceneNumber] || 'Tighten pacing, refine B-roll rationale, and sharpen hook.',
      );
      setActiveStoryboard(updated);
      setNotice(`Regenerated Scene ${sceneNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to regenerate scene ${sceneNumber}`);
    } finally {
      setBusyStep(null);
    }
  };

  const handleApproveToggle = async (approved: boolean) => {
    if (!sessionToken || !activeStoryboard) return;
    setBusyStep('approve');
    setError(null);
    try {
      const updated = await approveStoryboard(
        workerUrl,
        sessionToken,
        activeStoryboard.id,
        approved,
        automaticMode,
      );
      setActiveStoryboard(updated);
      setNotice(
        approved
          ? 'Storyboard APPROVED! Video Studio render unlocked.'
          : 'Storyboard approval revoked (Render gate locked).',
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval update failed');
    } finally {
      setBusyStep(null);
    }
  };

  const handleExportPremiere = async () => {
    if (!sessionToken || !activeStoryboard || !selectedFileId) return;
    setError(null);
    try {
      const url = await fetchPremiereXmlBlobUrl(
        workerUrl,
        sessionToken,
        activeStoryboard.id,
        selectedFileId,
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeStoryboard.id}_premiere.xml`;
      a.click();
      setNotice('Exported Adobe Premiere Pro XMEML timeline XML with V1 cuts, V2 B-roll, and scene markers.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Premiere Pro XML export failed');
    }
  };

  const handleCloudStoryboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyStep('cloud-sb');
    setError(null);
    setNotice(null);
    try {
      const res = await generateStoryboardCloud({
        title: sbTitle.trim() || 'Cloud Storyboard Draft',
        creative_brief: creativeBrief,
        script: cloudScript,
      });
      setCloudStoryboard(res);
      setNotice(`Generated ${res.scenes.length}-scene storyboard in Cloud Mode (${res.model}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cloud storyboard generation failed');
    } finally {
      setBusyStep(null);
    }
  };

  const brollOptions = libraryItems.filter((i) => i.category === 'broll' || i.category === 'ai_clip');

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Clapperboard className="h-5 w-5 text-blue-400" />
          Transcription, Footage Analysis & Mandatory Storyboard Gate
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Step 1: Transcribe (Whisper.cpp Urdu/Hindi/English) & analyze scenes/keyframes. Step 2: Generate scene-by-scene AI Storyboard. Step 3: Edit, assign B-roll / Veo AI clips, approve storyboard, or export directly to Adobe Premiere Pro XML.
        </p>
      </div>

      {!isPaired ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Local worker is unpaired — using <strong>Cloud AI Storyboard Mode</strong> right on the website. Pair your local Windows agent in Settings for Whisper transcription, OpenCV shots, Premiere XML export, and FFmpeg MP4 rendering.
          </div>
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
              {notice}
            </div>
          )}
          <form onSubmit={(e) => void handleCloudStoryboard(e)} className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
            <input
              type="text"
              value={sbTitle}
              onChange={(e) => setSbTitle(e.target.value)}
              placeholder="Storyboard title"
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={2}
              value={creativeBrief}
              onChange={(e) => setCreativeBrief(e.target.value)}
              placeholder="Creative brief / video goal..."
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={3}
              value={cloudScript}
              onChange={(e) => setCloudScript(e.target.value)}
              placeholder="Optional spoken script (Hinglish / Urdu / Hindi / English)..."
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busyStep !== null}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {busyStep === 'cloud-sb' ? 'Generating Storyboard...' : 'Generate Cloud Storyboard'}
            </button>
          </form>
          {cloudStoryboard && (
            <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3 text-xs">
              <div className="font-semibold text-white">
                {cloudStoryboard.title} · {cloudStoryboard.scenes.length} Scenes
              </div>
              {cloudStoryboard.storytelling_arc && (
                <p className="text-slate-300">{cloudStoryboard.storytelling_arc}</p>
              )}
              <pre className="max-h-96 overflow-y-auto rounded-lg border border-slate-800 bg-[#090b10] p-3 text-[11px] text-slate-300">
                {JSON.stringify(cloudStoryboard.scenes, null, 2)}
              </pre>
            </div>
          )}
        </div>
      ) : (
        <>
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
              {notice}
            </div>
          )}

          {/* Step 1: Transcribe & Analyze */}
          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              1. Local Ingestion: Chunked Transcription & Scene Keyframing
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Uploaded Source Video / Audio</span>
                <select
                  value={selectedFileId}
                  onChange={(e) => setSelectedFileId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="">Select uploaded footage...</option>
                  {files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.original_name} ({f.media_kind})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Whisper Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                >
                  <option value="auto">Auto (Urdu / Hindi / English)</option>
                  <option value="ur">Urdu (ur)</option>
                  <option value="hi">Hindi (hi)</option>
                  <option value="en">English (en)</option>
                </select>
              </label>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  disabled={!selectedFileId || busyStep !== null}
                  onClick={() => void handleTranscribe()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  <FileAudio className="h-3.5 w-3.5 text-blue-400" />
                  {busyStep === 'transcribe' ? 'Transcribing...' : 'Run Whisper'}
                </button>
                <button
                  type="button"
                  disabled={!selectedFileId || busyStep !== null}
                  onClick={() => void handleAnalyzeFootage()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  <Film className="h-3.5 w-3.5 text-emerald-400" />
                  {busyStep === 'analyze' ? 'Analyzing...' : 'Detect Scenes'}
                </button>
              </div>
            </div>
          </div>

          {/* Step 2: Storyboard Generator */}
          <form
            onSubmit={(e) => void handleGenerateStoryboard(e)}
            className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-blue-400" />
              2. AI Director & Storyboard Generator
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <input
                type="text"
                required
                value={sbTitle}
                onChange={(e) => setSbTitle(e.target.value)}
                placeholder="Storyboard Title"
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
              <select
                value={selectedTranscriptionId}
                onChange={(e) => setSelectedTranscriptionId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              >
                <option value="">No Transcript Linked</option>
                {transcriptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    Transcript {t.id} ({t.segments.length} segs)
                  </option>
                ))}
              </select>
              <select
                value={selectedAnalysisId}
                onChange={(e) => setSelectedAnalysisId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              >
                <option value="">No Scene Analysis Linked</option>
                {analyses.map((a) => (
                  <option key={a.id} value={a.id}>
                    Analysis {a.id} ({a.scenes.length} shots)
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              value={creativeBrief}
              onChange={(e) => setCreativeBrief(e.target.value)}
              placeholder="Creative direction, audience psychology, pacing goals..."
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={automaticMode}
                  onChange={(e) => setAutomaticMode(e.target.checked)}
                  className="accent-blue-500"
                />
                Allow Automatic Mode (bypass manual render gate)
              </label>
              <button
                type="submit"
                disabled={busyStep !== null}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {busyStep === 'storyboard' ? 'Directing Scenes...' : 'Generate AI Storyboard'}
              </button>
            </div>
          </form>

          {/* Storyboard Selector & Editor */}
          {storyboards.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeStoryboard?.id || ''}
                    onChange={(e) => {
                      const found = storyboards.find((s) => s.id === e.target.value) || null;
                      setActiveStoryboard(found);
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-1.5 text-xs text-white"
                  >
                    {storyboards.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.scenes.length} scenes) {s.approved ? '· APPROVED' : '· DRAFT'}
                      </option>
                    ))}
                  </select>
                  {activeStoryboard && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        activeStoryboard.approved || activeStoryboard.automatic_mode
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {activeStoryboard.approved ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <Lock className="h-3 w-3" />
                      )}
                      {activeStoryboard.approved
                        ? 'Approved for Render'
                        : activeStoryboard.automatic_mode
                          ? 'Automatic Mode'
                          : 'Render Locked (Needs Approval)'}
                    </span>
                  )}
                </div>

                {activeStoryboard && (
                  <div className="flex flex-wrap gap-2">
                    {selectedFileId && (
                      <button
                        type="button"
                        onClick={() => void handleExportPremiere()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-500/25"
                      >
                        <Download className="h-3.5 w-3.5" /> Export Premiere Pro XML
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyStep === 'approve'}
                      onClick={() => void handleApproveToggle(!activeStoryboard.approved)}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                        activeStoryboard.approved
                          ? 'border border-amber-500/40 bg-amber-500/15 text-amber-200'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {activeStoryboard.approved ? 'Revoke Approval' : 'Approve Full Storyboard'}
                    </button>
                  </div>
                )}
              </div>

              {activeStoryboard && (
                <div className="space-y-3">
                  {activeStoryboard.storytelling_arc && (
                    <div className="rounded-lg border border-slate-800 bg-[#0c0f17] px-3 py-2 text-xs text-slate-300">
                      <span className="font-semibold text-blue-300">Storytelling Arc: </span>
                      {activeStoryboard.storytelling_arc}
                    </div>
                  )}

                  {activeStoryboard.scenes.map((sc: StoryboardScene) => (
                    <div
                      key={sc.scene_number}
                      className="rounded-xl border border-slate-800 bg-[#0c0f17] p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-white">
                          Scene {sc.scene_number} · {sc.start_time.toFixed(1)}s → {sc.end_time.toFixed(1)}s{' '}
                          <span className="ml-2 rounded bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-300">
                            {sc.editing_purpose}
                          </span>
                          <span className="ml-1.5 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                            {sc.audience_emotion}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400">
                          {sc.edit_technique} · Zoom {sc.zoom_factor.toFixed(2)}x · {sc.transition}
                        </span>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="space-y-1">
                          <div className="text-[11px] text-slate-400">Spoken Dialogue & Visual Plan</div>
                          <p className="text-slate-200">{sc.dialogue || '—'}</p>
                          <p className="text-slate-400 text-[11px]">{sc.visual_description}</p>
                          <p className="text-emerald-300/90 text-[11px]">Why chosen: {sc.reason_for_visual}</p>
                        </div>
                        <div className="space-y-2">
                          <div className="grid gap-2 sm:grid-cols-2">
                            <label className="block space-y-1">
                              <span className="text-[10px] text-slate-400">On-Screen Text (Editable)</span>
                              <input
                                type="text"
                                defaultValue={sc.on_screen_text}
                                onBlur={(e) => {
                                  if (e.target.value !== sc.on_screen_text) {
                                    void handleScenePatch(sc.scene_number, { on_screen_text: e.target.value });
                                  }
                                }}
                                className="w-full rounded border border-slate-700 bg-[#10131c] px-2 py-1 text-xs text-white"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[10px] text-slate-400">Assign B-Roll / Veo AI Clip</span>
                              <select
                                value={sc.ai_video_asset_id || sc.broll_asset_id || ''}
                                onChange={(e) => {
                                  const val = e.target.value || null;
                                  const item = libraryItems.find((i) => i.id === val);
                                  if (item?.category === 'ai_clip') {
                                    void handleScenePatch(sc.scene_number, {
                                      ai_video_asset_id: val,
                                      broll_asset_id: null,
                                    });
                                  } else {
                                    void handleScenePatch(sc.scene_number, {
                                      broll_asset_id: val,
                                      ai_video_asset_id: null,
                                    });
                                  }
                                }}
                                className="w-full rounded border border-slate-700 bg-[#10131c] px-2 py-1 text-xs text-white"
                              >
                                <option value="">Keep Main Camera Footage</option>
                                {brollOptions.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    [{b.category}] {b.filename}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <div className="grid gap-1 text-[11px] text-slate-400 sm:grid-cols-2">
                            <span>Camera: {sc.camera_movement}</span>
                            <span>Motion: {sc.text_animation} · {sc.motion_graphics_description}</span>
                            <span>SFX: {sc.sound_effect}</span>
                            <span>Music: {sc.music_direction}</span>
                          </div>
                          <div className="flex gap-2 pt-1">
                            <input
                              type="text"
                              value={regenNotes[sc.scene_number] || ''}
                              onChange={(e) =>
                                setRegenNotes((prev) => ({ ...prev, [sc.scene_number]: e.target.value }))
                              }
                              placeholder="Optional note to regenerate this scene..."
                              className="flex-1 rounded border border-slate-700 bg-[#10131c] px-2 py-1 text-xs text-white"
                            />
                            <button
                              type="button"
                              disabled={busyStep === `regen-${sc.scene_number}`}
                              onClick={() => void handleRegenerateScene(sc.scene_number)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                            >
                              <RefreshCw className="h-3 w-3" />
                              {busyStep === `regen-${sc.scene_number}` ? '...' : 'Regenerate'}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

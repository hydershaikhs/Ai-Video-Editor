'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Search, Upload, Sparkles, BookmarkCheck, Film } from 'lucide-react';
import type { MediaLibraryCategory, MediaLibraryItem } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import {
  fetchPreferences,
  savePreference,
  searchLibrary,
  uploadLibraryAsset,
  type StudioPreference,
} from '@/lib/worker-client';

const CATEGORIES: readonly MediaLibraryCategory[] = [
  'broll',
  'sfx',
  'music',
  'editing_reference',
  'motion_reference',
  'font',
  'logo',
  'brand_asset',
  'ai_clip',
  'previous_project',
];

const CATEGORY_LABELS: Record<string, string> = {
  broll: 'B-Roll Footage',
  sfx: 'Sound Effects',
  music: 'Background Music',
  editing_reference: 'Editing Reference',
  motion_reference: 'Motion Graphics Ref',
  font: 'Custom Font',
  logo: 'Logo / Watermark',
  brand_asset: 'Brand Asset',
  ai_clip: 'AI-Generated Clip (Flow/Veo)',
  previous_project: 'Previous Project Export',
};

export default function MediaLibraryPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();
  const projectId = activeProjectId || 'proj_default';

  const [items, setItems] = useState<Array<MediaLibraryItem & { relevance_score?: number }>>([]);
  const [preferences, setPreferences] = useState<StudioPreference[]>([]);
  const [query, setQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Upload form state
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<string>('broll');
  const [tags, setTags] = useState('');
  const [visualDesc, setVisualDesc] = useState('');
  const [audioDesc, setAudioDesc] = useState('');
  const [suitability, setSuitability] = useState('');
  const [uploading, setUploading] = useState(false);

  // Preference memory form state
  const [prefKey, setPrefKey] = useState('pacing_style');
  const [prefValue, setPrefValue] = useState('tight_j_cuts_with_clean_zoom_emphasis');
  const [savingPref, setSavingPref] = useState(false);

  const loadData = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    setLoading(true);
    setError(null);
    try {
      const [found, prefs] = await Promise.all([
        searchLibrary(workerUrl, sessionToken, query, filterCategory || undefined),
        fetchPreferences(workerUrl, sessionToken, projectId),
      ]);
      setItems(found);
      setPreferences(prefs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media library');
    } finally {
      setLoading(false);
    }
  }, [isPaired, sessionToken, workerUrl, query, filterCategory, projectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !file) return;
    setUploading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const created = await uploadLibraryAsset(workerUrl, sessionToken, file, {
        projectId,
        category,
        tags,
        visual_description: visualDesc,
        audio_description: audioDesc,
        scene_suitability: suitability,
      });
      setStatusMessage(`Indexed "${created.filename}" (${created.format}) in local library.`);
      setFile(null);
      setTags('');
      setVisualDesc('');
      setAudioDesc('');
      setSuitability('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleSavePreference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !prefKey.trim() || !prefValue.trim()) return;
    setSavingPref(true);
    setError(null);
    try {
      await savePreference(workerUrl, sessionToken, {
        project_id: projectId,
        pref_key: prefKey.trim(),
        pref_value: prefValue.trim(),
      });
      setStatusMessage(`Saved editing preference "${prefKey}" for project ${projectId}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preference');
    } finally {
      setSavingPref(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <FolderOpen className="h-5 w-5 text-blue-400" />
          Personal Media Library & Editing Memory
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Index B-roll, SFX, background music, AI-generated Google Flow/Veo clips, fonts, logos, and editing preferences locally on D:\. Preferences guide storyboard prompts without claiming model fine-tuning.
        </p>
      </div>

      {!isPaired ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          Pair your local worker in Settings to upload, probe, search, and manage local media assets.
        </div>
      ) : (
        <>
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}
          {statusMessage && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
              {statusMessage}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Upload & FFprobe Indexing Form */}
            <form
              onSubmit={(e) => void handleUpload(e)}
              className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3"
            >
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Upload className="h-4 w-4 text-blue-400" />
                Index Asset or AI Clip (FFprobe + SQLite)
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">File</span>
                  <input
                    type="file"
                    required
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-1.5 text-xs text-slate-200"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-2.5 py-2 text-xs text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c] || c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Comma tags (e.g. cyber, neon, cityscape, transition)"
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={visualDesc}
                onChange={(e) => setVisualDesc(e.target.value)}
                placeholder="Visual description (used for semantic storyboard matching)"
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={audioDesc}
                  onChange={(e) => setAudioDesc(e.target.value)}
                  placeholder="Audio mood / SFX profile"
                  className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  value={suitability}
                  onChange={(e) => setSuitability(e.target.value)}
                  placeholder="Scene suitability (hook, climax, outro)"
                  className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={uploading || !file}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {uploading ? 'Probing & Indexing...' : 'Upload & Index Asset'}
              </button>
            </form>

            {/* Editing Preferences Memory */}
            <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <BookmarkCheck className="h-4 w-4 text-emerald-400" />
                Project Editing Preference Memory
              </div>
              <p className="text-[11px] text-slate-400">
                Persist preferred pacing, color grade mood, subtitle styling, or audio rules in SQLite so the Storyboard & Director agents apply them consistently.
              </p>
              <form onSubmit={(e) => void handleSavePreference(e)} className="space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={prefKey}
                    onChange={(e) => setPrefKey(e.target.value)}
                    placeholder="Preference key"
                    className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={prefValue}
                    onChange={(e) => setPrefValue(e.target.value)}
                    placeholder="Preference value"
                    className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPref}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  {savingPref ? 'Saving...' : 'Save Preference'}
                </button>
              </form>
              <div className="max-h-36 overflow-y-auto space-y-1.5 pt-1">
                {preferences.length === 0 ? (
                  <p className="text-[11px] text-slate-500">No project preferences saved yet.</p>
                ) : (
                  preferences.map((pref) => (
                    <div
                      key={`${pref.project_id}-${pref.pref_key}`}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0c0f17] px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono text-emerald-300">{pref.pref_key}</span>
                      <span className="text-slate-300 truncate max-w-[60%]">
                        {typeof pref.pref_value === 'string'
                          ? pref.pref_value
                          : JSON.stringify(pref.pref_value)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Search & Asset Grid */}
          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Semantic search tags, visual scene descriptions, or mood..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f17] pl-8 pr-3 py-2 text-xs text-white"
                />
              </div>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c] || c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void loadData()}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                {loading ? 'Searching...' : 'Search Library'}
              </button>
            </div>

            {items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                No indexed media library assets match your filter. Upload B-roll, music, SFX, or Google Flow/Veo clips above.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-800 bg-[#0c0f17] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                          <Film className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                          <span className="truncate">{item.filename}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {CATEGORY_LABELS[item.category] || item.category} · {item.format.toUpperCase()}
                          {item.duration_seconds !== null ? ` · ${item.duration_seconds.toFixed(1)}s` : ''}
                        </div>
                      </div>
                      {typeof item.relevance_score === 'number' && query.trim() && (
                        <span className="inline-flex items-center gap-1 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
                          <Sparkles className="h-2.5 w-2.5" />
                          {(item.relevance_score * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                    {item.visual_description && (
                      <p className="text-[11px] text-slate-300 line-clamp-2">{item.visual_description}</p>
                    )}
                    {item.audio_description && (
                      <p className="text-[11px] text-slate-400">Audio: {item.audio_description}</p>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">ID: {item.id}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

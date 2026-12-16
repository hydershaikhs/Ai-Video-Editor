'use client';

import React, { useState } from 'react';
import { FolderPlus, FolderKanban, Check } from 'lucide-react';
import { useStudio } from '@/components/StudioContext';
import { createProject } from '@/lib/worker-client';

export default function ProjectsPage() {
  const { isPaired, workerUrl, sessionToken, projects, activeProjectId, setActiveProjectId, refreshProjects } =
    useStudio();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createProject(workerUrl, sessionToken, {
        name: name.trim(),
        description: description.trim(),
      });
      await refreshProjects();
      setActiveProjectId(created.id);
      setName('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <FolderKanban className="h-5 w-5 text-blue-400" />
          Projects Workspace (SQLite on D:)
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Every project isolates chat history, tasks, and ingested media folders inside D:\Antigravity Folder\Hyder--Ai--Agent\data.
        </p>
      </div>

      {!isPaired ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          Pair the local worker in Settings to create and manage SQLite projects.
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <FolderPlus className="h-4 w-4 text-blue-400" />
              Create New Project
            </div>
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Project name (e.g. Podcast Episode 14)"
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short description"
                className="rounded-lg border border-slate-700 bg-[#0c0f17] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create Project'}
            </button>
          </form>

          <div className="space-y-2">
            {projects.map((p) => {
              const active = p.id === activeProjectId;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl border p-4 ${
                    active
                      ? 'border-blue-500/50 bg-blue-600/10'
                      : 'border-slate-800 bg-[#10131c]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white">{p.name}</div>
                    <div className="text-xs text-slate-400">{p.description || 'No description'}</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 truncate">
                      {p.workspace_dir}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveProjectId(p.id)}
                    className={`ml-4 shrink-0 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
                      active
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'border border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    {active ? 'Active' : 'Select'}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

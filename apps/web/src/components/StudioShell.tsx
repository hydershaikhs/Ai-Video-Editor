'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  Bot,
  Box,
  Clapperboard,
  FolderKanban,
  HardDrive,
  History,
  LayoutDashboard,
  Library,
  Menu,
  Mic,
  MonitorCog,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useStudio } from '@/components/StudioContext';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  phaseBadge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/agent', label: 'AI Agent', icon: Bot },
  { href: '/video-studio', label: 'Video Studio', icon: Clapperboard, phaseBadge: 'P6' },
  { href: '/storyboard', label: 'Storyboard', icon: Sparkles, phaseBadge: 'P4' },
  { href: '/voice-studio', label: 'Voice Studio', icon: Mic, phaseBadge: 'P5' },
  { href: '/motion-graphics', label: '3D Motion Graphics', icon: Box, phaseBadge: 'P6' },
  { href: '/media-library', label: 'Media Library', icon: Library, phaseBadge: 'P3' },
  { href: '/computer-control', label: 'Computer Control', icon: MonitorCog, phaseBadge: 'P2' },
  { href: '/projects', label: 'Projects', icon: FolderKanban },
  { href: '/history', label: 'Task History', icon: History },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function StudioShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    isPaired,
    workerReachable,
    isTauri,
    projects,
    activeProjectId,
    setActiveProjectId,
    workerHealth,
  } = useStudio();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#0c0f17] border-r border-slate-800/80">
      <div>
        <div className="flex h-14 items-center justify-between border-b border-slate-800/80 px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white font-bold shadow-sm shadow-blue-500/30">
              H
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-slate-100">
                Hyder AI Studio
              </div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                {isTauri ? 'Desktop Shell' : 'Cloud Control'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="lg:hidden rounded p-1 text-slate-400 hover:text-white"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3 border-b border-slate-800/60">
          <label
            htmlFor="active-project-select"
            className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400"
          >
            Active Project
          </label>
          <select
            id="active-project-select"
            value={activeProjectId}
            onChange={(e) => setActiveProjectId(e.target.value)}
            className="w-full rounded-lg border border-slate-700/80 bg-[#131824] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            {projects.length === 0 ? (
              <option value="proj_default">Default Studio Workspace</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))
            )}
          </select>
        </div>

        <nav className="space-y-0.5 p-2" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/' ? pathname === '/' : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition ${
                  active
                    ? 'bg-blue-600/20 text-blue-300 border border-blue-500/30'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.phaseBadge && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {item.phaseBadge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-slate-800/80 p-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-slate-400">
            <Activity className="h-3.5 w-3.5" />
            Local Worker
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
              isPaired
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : workerReachable
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {isPaired ? 'Paired' : workerReachable ? 'Unpaired' : 'Offline'}
          </span>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5" />
            D: Storage
          </span>
          <span>
            {workerHealth?.disk_free_gb != null ? `${workerHealth.disk_free_gb} GB free` : '—'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
          <span>127.0.0.1 strict origin</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#090b10] text-slate-100">
      <aside className="hidden lg:block lg:w-64 lg:shrink-0">{navContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 shrink-0">{navContent}</div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800/80 bg-[#0c0f17]/80 px-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="lg:hidden rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:text-white"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-xs font-medium text-slate-400">
              Phase 1 Foundation · Personal Autonomous AI & Studio Control Plane
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!isPaired && (
              <Link
                href="/settings"
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition"
              >
                Pair Local Worker
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

import React from 'react';
import Link from 'next/link';
import { Clock, ShieldAlert } from 'lucide-react';

export function PhaseRoadmapNotice({
  title,
  phase,
  summary,
  plannedCapabilities,
}: {
  title: string;
  phase: string;
  summary: string;
  plannedCapabilities: string[];
}) {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="rounded-xl border border-slate-800 bg-[#10131c] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-white">{title}</h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/15 px-3 py-1 text-xs font-medium text-blue-300">
            <Clock className="h-3.5 w-3.5" />
            Scheduled for {phase}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">{summary}</p>
        <div className="rounded-lg border border-slate-800 bg-[#0c0f17] p-4 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Planned Real Implementation Scope
          </div>
          <ul className="list-disc pl-5 space-y-1 text-xs text-slate-400">
            {plannedCapabilities.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#0c0f17] p-3 text-[11px] text-slate-400">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <span>
            Phase 1 strictly avoids fake placeholders or simulated renders. Use{' '}
            <Link href="/agent" className="text-blue-400 hover:underline">
              AI Agent
            </Link>{' '}
            to upload footage, record voice notes, and verify system readiness.
          </span>
        </div>
      </div>
    </div>
  );
}

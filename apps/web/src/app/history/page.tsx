'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { History, RefreshCw, Shield, XCircle } from 'lucide-react';
import type { AuditLogEntry, TaskRecord } from '@hyder/shared';
import { useStudio } from '@/components/StudioContext';
import { cancelTask, fetchAuditLogs, fetchTasks } from '@/lib/worker-client';

export default function HistoryPage() {
  const { isPaired, workerUrl, sessionToken, activeProjectId } = useStudio();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [audits, setAudits] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!isPaired || !sessionToken) return;
    setLoading(true);
    try {
      const [t, a] = await Promise.all([
        fetchTasks(workerUrl, sessionToken, activeProjectId),
        fetchAuditLogs(workerUrl, sessionToken),
      ]);
      setTasks(t);
      setAudits(a);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, isPaired, sessionToken, workerUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCancel = async (taskId: string) => {
    if (!sessionToken) return;
    await cancelTask(workerUrl, sessionToken, taskId);
    await load();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <History className="h-5 w-5 text-blue-400" />
            Task History & Security Audit Log
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Persisted SQLite task records and append-only permission audit entries.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={!isPaired || loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131824] px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload
        </button>
      </div>

      {!isPaired ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          Pair the local worker in Settings to inspect tasks and audit logs.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">Executed Tasks</h2>
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {tasks.length === 0 ? (
                <p className="text-xs text-slate-500">No tasks recorded yet.</p>
              ) : (
                tasks.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white truncate">{t.title}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                          {t.status}
                        </span>
                        {(t.status === 'queued' || t.status === 'running') && (
                          <button
                            type="button"
                            onClick={() => void handleCancel(t.id)}
                            className="text-rose-400 hover:text-rose-300"
                            title="Cancel task"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {t.task_type} · {new Date(t.created_at).toLocaleString()}
                    </div>
                    {t.error_message && (
                      <div className="text-[11px] text-rose-300">
                        [{t.error_code}] {t.error_message}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#10131c] p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-emerald-400" />
              Audit Trail
            </h2>
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {audits.length === 0 ? (
                <p className="text-xs text-slate-500">No audit entries recorded yet.</p>
              ) : (
                audits.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-slate-800 bg-[#0c0f17] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-blue-300">{a.action}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                        {a.permission_tier}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Actor: {a.actor} · Outcome: {a.outcome} ·{' '}
                      {new Date(a.created_at).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

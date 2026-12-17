import { describe, expect, it } from 'vitest';
import {
  AgentRunSchema,
  ApprovalRequestSchema,
  PairExchangeResponseSchema,
  TaskRecordSchema,
  WorkerHealthSchema,
} from './contracts.js';

describe('@hyder/shared contracts', () => {
  it('validates worker health payload', () => {
    const parsed = WorkerHealthSchema.parse({
      status: 'healthy',
      service: 'hyder-local-worker',
      version: '0.1.0',
      uptime_seconds: 12.4,
      host: '127.0.0.1',
      port: 8742,
      data_dir: 'D:\\Antigravity Folder\\Hyder--Ai--Agent\\data',
      sqlite_ok: true,
      disk_free_gb: 94.8,
      capabilities: {
        ffmpeg: false,
        ffprobe: false,
        blender: false,
        ollama: false,
        whisper_cpp: false,
        gemini_configured: false,
        groq_configured: false,
      },
      timestamp: '2026-12-16T17:00:00Z',
    });
    expect(parsed.port).toBe(8742);
  });

  it('rejects malformed task status', () => {
    expect(() =>
      TaskRecordSchema.parse({
        id: 't1',
        project_id: null,
        task_type: 'chat',
        title: 'Test',
        status: 'invalid_state',
        progress: 0,
        provider: null,
        model: null,
        error_code: null,
        error_message: null,
        created_at: '2026-12-16T17:00:00Z',
        updated_at: '2026-12-16T17:00:00Z',
      }),
    ).toThrow();
  });

  it('validates pairing response', () => {
    const res = PairExchangeResponseSchema.parse({
      session_token: 'abc.def',
      expires_at: '2026-12-16T17:30:00Z',
      ttl_seconds: 1800,
      client_name: 'tauri-desktop',
    });
    expect(res.ttl_seconds).toBe(1800);
  });

  it('validates agent run and approval schemas', () => {
    const run = AgentRunSchema.parse({
      id: 'run_1',
      project_id: 'proj_default',
      goal: 'Inspect workspace files',
      status: 'awaiting_approval',
      current_step_index: 0,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      steps: [
        {
          step_id: 'step_1',
          title: 'Delete temp file',
          tool_name: 'delete_workspace_file',
          permission_tier: 'DESTRUCTIVE',
          requires_confirmation: true,
          rationale: 'Clean old export',
          args: { path: 'temp.txt' },
          status: 'awaiting_approval',
        },
      ],
      summary: null,
      error_code: null,
      error_message: null,
      created_at: '2026-12-17T07:00:00Z',
      updated_at: '2026-12-17T07:00:00Z',
    });
    expect(run.steps[0].permission_tier).toBe('DESTRUCTIVE');

    const approval = ApprovalRequestSchema.parse({
      id: 'apr_1',
      run_id: 'run_1',
      step_id: 'step_1',
      tool_name: 'delete_workspace_file',
      permission_tier: 'DESTRUCTIVE',
      summary: 'Delete temp.txt',
      args: { path: 'temp.txt' },
      status: 'pending',
      created_at: '2026-12-17T07:00:00Z',
      resolved_at: null,
    });
    expect(approval.status).toBe('pending');
  });
});

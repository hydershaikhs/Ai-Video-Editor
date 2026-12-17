import { describe, expect, it } from 'vitest';
import {
  AgentRunSchema,
  ApprovalRequestSchema,
  AudioEnhancementJobSchema,
  MediaLibraryItemSchema,
  PairExchangeResponseSchema,
  QCReportSchema,
  StoryboardSchema,
  TaskRecordSchema,
  TranscriptionJobSchema,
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
        webgl_view3: true,
        remotion: true,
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

  it('validates Phase 3-7 studio pipeline schemas', () => {
    const tr = TranscriptionJobSchema.parse({
      id: 'tr_1',
      project_id: 'proj_default',
      source_file_id: 'file_1',
      source_path: 'D:\\Antigravity Folder\\data\\sample.mp4',
      language: 'ur',
      status: 'completed',
      total_duration_seconds: 120,
      chunk_seconds: 60,
      total_chunks: 2,
      completed_chunks: 2,
      segments: [{ start: 0, end: 5, text: 'Salam', words: [] }],
      full_text: 'Salam',
      error_message: null,
      created_at: '2026-12-17T08:00:00Z',
      updated_at: '2026-12-17T08:01:00Z',
    });
    expect(tr.completed_chunks).toBe(2);

    const item = MediaLibraryItemSchema.parse({
      id: 'lib_1',
      project_id: 'proj_default',
      filename: 'veo_shot.mp4',
      category: 'ai_clip',
      format: 'mp4',
      duration_seconds: 5.2,
      tags: ['veo', 'cinematic'],
      storage_path: 'D:\\Antigravity Folder\\data\\library\\veo_shot.mp4',
      created_at: '2026-12-17T08:00:00Z',
    });
    expect(item.category).toBe('ai_clip');

    const sb = StoryboardSchema.parse({
      id: 'sb_1',
      project_id: 'proj_default',
      title: 'Episode 1',
      transcription_id: 'tr_1',
      analysis_id: null,
      approved: false,
      automatic_mode: false,
      provider: 'gemini',
      model: 'gemini-3.5-flash',
      scenes: [
        {
          scene_number: 1,
          start_time: 0,
          end_time: 5,
          dialogue: 'Welcome',
          visual_description: 'Wide shot',
          audience_emotion: 'curiosity',
          editing_purpose: 'hook',
          camera_movement: 'slow push-in',
          main_visual: 'A-roll',
          broll_recommendation: 'city drone',
          ai_video_requirement: 'none',
          on_screen_text: 'START HERE',
          text_animation: 'pop',
          motion_graphics_description: 'lower third',
          sound_effect: 'whoosh',
          music_direction: 'upbeat',
          transition: 'cut',
          reason_for_visual: 'Establish strong hook',
        },
      ],
      created_at: '2026-12-17T08:00:00Z',
      updated_at: '2026-12-17T08:00:00Z',
    });
    expect(sb.approved).toBe(false);

    const audio = AudioEnhancementJobSchema.parse({
      id: 'aud_1',
      project_id: 'proj_default',
      source_file_id: 'file_1',
      source_path: 'D:\\Antigravity Folder\\data\\voice.wav',
      intensity: 0.7,
      status: 'completed',
      enhanced_wav_path: 'D:\\Antigravity Folder\\data\\enh.wav',
      enhanced_aac_path: null,
      enhanced_mp3_path: null,
      error_message: null,
      created_at: '2026-12-17T08:00:00Z',
    });
    expect(audio.status).toBe('completed');

    const qc = QCReportSchema.parse({
      passed: true,
      duration_seconds: 12.0,
      expected_duration_seconds: 12.0,
      width: 1280,
      height: 720,
      fps: 30,
      has_video: true,
      has_audio: true,
      has_subtitles: true,
    });
    expect(qc.passed).toBe(true);
  });
});

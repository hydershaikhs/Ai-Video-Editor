import type {
  AgentRun,
  ApprovalRequest,
  AudioEnhancementJob,
  AuditLogEntry,
  ChatMessage,
  DeepHealth,
  DesktopWindow,
  DiscoveredApp,
  FootageAnalysis,
  MediaFile,
  MediaLibraryItem,
  PairExchangeResponse,
  Project,
  QCReport,
  RenderJob,
  Storyboard,
  TaskRecord,
  ToolDescriptor,
  TranscriptionJob,
  TypedApiError,
  WorkerHealth,
} from '@hyder/shared';

export class WorkerApiError extends Error {
  errorCode: string;
  status: number;
  recoverable: boolean;

  constructor(errorCode: string, message: string, status: number, recoverable = true) {
    super(message);
    this.name = 'WorkerApiError';
    this.errorCode = errorCode;
    this.status = status;
    this.recoverable = recoverable;
  }
}

export interface WebHealthResponse {
  status: string;
  service: string;
  version: string;
  runtime: string;
  node_version: string;
  providers: {
    gemini_configured: boolean;
    groq_configured: boolean;
  };
  timestamp: string;
}

export interface DesktopSupervisorStatus {
  running: boolean;
  pid: number | null;
  port: number;
  worker_url: string;
  managed_by_tauri: boolean;
  last_error: string | null;
}

export function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getDefaultWorkerUrl(): string {
  return process.env.NEXT_PUBLIC_DEFAULT_WORKER_URL || 'http://127.0.0.1:8742';
}

async function parseErrorResponse(res: Response): Promise<WorkerApiError> {
  try {
    const data = (await res.json()) as Partial<TypedApiError>;
    return new WorkerApiError(
      data.error_code || `HTTP_${res.status}`,
      data.message || res.statusText || 'Request failed',
      res.status,
      data.recoverable ?? true,
    );
  } catch {
    return new WorkerApiError(`HTTP_${res.status}`, res.statusText || 'Request failed', res.status, true);
  }
}

export async function fetchWebHealth(): Promise<WebHealthResponse> {
  const res = await fetch('/api/health', { cache: 'no-store' });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as WebHealthResponse;
}

export async function fetchWorkerHealth(workerUrl: string): Promise<WorkerHealth> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/health`, { cache: 'no-store' });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as WorkerHealth;
}

export async function exchangePairingCode(
  workerUrl: string,
  pairingCode: string,
  clientName = 'web-dashboard',
): Promise<PairExchangeResponse> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/pair/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairing_code: pairingCode.trim(), client_name: clientName }),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as PairExchangeResponse;
}

export async function refreshSessionToken(
  workerUrl: string,
  token: string,
): Promise<PairExchangeResponse> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/pair/refresh`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as PairExchangeResponse;
}

export async function revokeSessionToken(workerUrl: string, token: string): Promise<void> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  await fetch(`${cleanUrl}/pair/revoke`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => undefined);
}

async function authedJson<T>(
  workerUrl: string,
  token: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${cleanUrl}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as T;
}

export async function fetchDeepHealth(workerUrl: string, token: string): Promise<DeepHealth> {
  return authedJson<DeepHealth>(workerUrl, token, '/v1/health/deep');
}

export async function fetchProjects(workerUrl: string, token: string): Promise<Project[]> {
  const data = await authedJson<{ projects: Project[] }>(workerUrl, token, '/v1/projects');
  return data.projects;
}

export async function createProject(
  workerUrl: string,
  token: string,
  input: { name: string; description: string; workspace_dir?: string },
): Promise<Project> {
  const data = await authedJson<{ project: Project }>(workerUrl, token, '/v1/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.project;
}

export async function fetchTasks(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<TaskRecord[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ tasks: TaskRecord[] }>(workerUrl, token, `/v1/tasks${qs}`);
  return data.tasks;
}

export async function cancelTask(
  workerUrl: string,
  token: string,
  taskId: string,
): Promise<TaskRecord> {
  const data = await authedJson<{ task: TaskRecord }>(
    workerUrl,
    token,
    `/v1/tasks/${encodeURIComponent(taskId)}/cancel`,
    { method: 'POST' },
  );
  return data.task;
}

export async function fetchChatHistory(
  workerUrl: string,
  token: string,
  projectId: string,
): Promise<ChatMessage[]> {
  const data = await authedJson<{ messages: ChatMessage[] }>(
    workerUrl,
    token,
    `/v1/chat?project_id=${encodeURIComponent(projectId)}`,
  );
  return data.messages;
}

export async function sendWorkerChat(
  workerUrl: string,
  token: string,
  payload: {
    project_id: string;
    message: string;
    preferred_provider: string;
    deep_reasoning?: boolean;
    attachment_ids: string[];
  },
): Promise<{ user_message: ChatMessage; assistant_message: ChatMessage; task: TaskRecord }> {
  return authedJson(workerUrl, token, '/v1/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function recordWorkerChatTurn(
  workerUrl: string,
  token: string,
  payload: {
    project_id: string;
    user_message: string;
    assistant_message: string;
    provider: string;
    model: string;
    attachment_ids: string[];
  },
): Promise<{ user_message: ChatMessage; assistant_message: ChatMessage; task: TaskRecord }> {
  return authedJson(workerUrl, token, '/v1/chat/record', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function sendWebServerChat(payload: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  preferred_provider: string;
  deep_reasoning?: boolean;
}): Promise<{ content: string; provider: string; model: string }> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as { content: string; provider: string; model: string };
}

export async function analyzeWebsiteCloud(payload: {
  url: string;
  goal?: string;
  language?: string;
}): Promise<{ extracted: Record<string, unknown>; ad_strategy: Record<string, unknown> | null }> {
  const res = await fetch('/api/cloud/analyze-site', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as {
    extracted: Record<string, unknown>;
    ad_strategy: Record<string, unknown> | null;
  };
}

export async function generateStoryboardCloud(payload: {
  title: string;
  creative_brief: string;
  script?: string;
}): Promise<{
  title: string;
  storytelling_arc: string;
  scenes: Array<Record<string, unknown>>;
  provider: string;
  model: string;
}> {
  const res = await fetch('/api/cloud/storyboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as {
    title: string;
    storytelling_arc: string;
    scenes: Array<Record<string, unknown>>;
    provider: string;
    model: string;
  };
}

export async function uploadFileToWorker(
  workerUrl: string,
  token: string,
  file: File,
  options: { projectId: string; mediaKind?: MediaFile['media_kind']; durationSeconds?: number },
): Promise<{ file: MediaFile; task: TaskRecord }> {
  const form = new FormData();
  form.append('file', file);
  form.append('project_id', options.projectId);
  if (options.mediaKind) form.append('media_kind', options.mediaKind);
  if (typeof options.durationSeconds === 'number') {
    form.append('duration_seconds', String(options.durationSeconds));
  }
  return authedJson(workerUrl, token, '/v1/files/upload', {
    method: 'POST',
    body: form,
  });
}

export async function fetchFiles(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<MediaFile[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ files: MediaFile[] }>(workerUrl, token, `/v1/files${qs}`);
  return data.files;
}

export async function fetchFileBlobUrl(
  workerUrl: string,
  token: string,
  fileId: string,
): Promise<string> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/v1/files/${encodeURIComponent(fileId)}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchAuditLogs(
  workerUrl: string,
  token: string,
): Promise<AuditLogEntry[]> {
  const data = await authedJson<{ audit_logs: AuditLogEntry[] }>(workerUrl, token, '/v1/audit');
  return data.audit_logs;
}

// --- Tauri Desktop Bridge Helpers ---
export async function invokeTauriDesktopStatus(): Promise<DesktopSupervisorStatus | null> {
  if (!isTauriEnvironment()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopSupervisorStatus>('get_worker_status');
}

export async function invokeTauriAutoPair(): Promise<PairExchangeResponse | null> {
  if (!isTauriEnvironment()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<PairExchangeResponse>('exchange_desktop_session');
}

export async function invokeTauriGetBrowserPairingCode(): Promise<{
  pairing_code: string;
  ttl_seconds: number;
} | null> {
  if (!isTauriEnvironment()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<{ pairing_code: string; ttl_seconds: number }>('get_pairing_code');
}

export async function invokeTauriRestartWorker(): Promise<DesktopSupervisorStatus | null> {
  if (!isTauriEnvironment()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopSupervisorStatus>('restart_worker');
}

// --- Phase 2: Autonomous Agent & Computer Control ---
export async function fetchAgentTools(
  workerUrl: string,
  token: string,
): Promise<{ tools: ToolDescriptor[]; apps: DiscoveredApp[] }> {
  return authedJson(workerUrl, token, '/v1/agent/tools');
}

export async function fetchAgentAppsAndWindows(
  workerUrl: string,
  token: string,
): Promise<{ apps: DiscoveredApp[]; windows: DesktopWindow[] }> {
  return authedJson(workerUrl, token, '/v1/agent/apps');
}

export async function executeAgentTool(
  workerUrl: string,
  token: string,
  payload: { project_id: string; tool_name: string; args: Record<string, unknown> },
): Promise<{ requires_approval: boolean; approval?: ApprovalRequest; result?: Record<string, unknown> }> {
  return authedJson(workerUrl, token, '/v1/agent/tools/execute', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function startAgentRun(
  workerUrl: string,
  token: string,
  payload: {
    project_id: string;
    goal: string;
    preferred_provider?: string;
    explicit_steps?: Array<Record<string, unknown>>;
  },
): Promise<AgentRun> {
  const data = await authedJson<{ run: AgentRun }>(workerUrl, token, '/v1/agent/runs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.run;
}

export async function fetchAgentRuns(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<AgentRun[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ runs: AgentRun[] }>(workerUrl, token, `/v1/agent/runs${qs}`);
  return data.runs;
}

export async function cancelAgentRun(
  workerUrl: string,
  token: string,
  runId: string,
): Promise<AgentRun> {
  const data = await authedJson<{ run: AgentRun }>(
    workerUrl,
    token,
    `/v1/agent/runs/${encodeURIComponent(runId)}/cancel`,
    { method: 'POST' },
  );
  return data.run;
}

export async function fetchApprovalRequests(
  workerUrl: string,
  token: string,
  status?: 'pending' | 'approved' | 'rejected',
): Promise<ApprovalRequest[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const data = await authedJson<{ approvals: ApprovalRequest[] }>(
    workerUrl,
    token,
    `/v1/agent/approvals${qs}`,
  );
  return data.approvals;
}

export async function resolveApprovalRequest(
  workerUrl: string,
  token: string,
  approvalId: string,
  decision: 'approve' | 'reject',
): Promise<{
  approval: ApprovalRequest;
  run: AgentRun | null;
  execution: { result?: Record<string, unknown> } | null;
}> {
  return authedJson(
    workerUrl,
    token,
    `/v1/agent/approvals/${encodeURIComponent(approvalId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify({ decision }),
    },
  );
}

export async function fetchAgentScreenshotBlobUrl(
  workerUrl: string,
  token: string,
  filename: string,
): Promise<string> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}/v1/agent/screenshots/${encodeURIComponent(filename)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function saveWorkerProviderKey(
  workerUrl: string,
  token: string,
  provider: 'gemini' | 'groq',
  apiKey: string,
): Promise<{ saved: boolean; provider: string }> {
  return authedJson(workerUrl, token, '/v1/settings/provider-key', {
    method: 'POST',
    body: JSON.stringify({ provider, api_key: apiKey }),
  });
}

// --- Phases 3-7: Studio Video, Audio, Storyboard, Library & QC ---
async function authedBlobUrl(workerUrl: string, token: string, path: string): Promise<string> {
  const cleanUrl = workerUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function runTranscription(
  workerUrl: string,
  token: string,
  payload: { project_id: string; file_id: string; language: string; chunk_seconds?: number },
): Promise<TranscriptionJob> {
  const data = await authedJson<{ transcription: TranscriptionJob }>(
    workerUrl,
    token,
    '/v1/studio/transcribe',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.transcription;
}

export async function fetchTranscriptions(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<TranscriptionJob[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ transcriptions: TranscriptionJob[] }>(
    workerUrl,
    token,
    `/v1/studio/transcriptions${qs}`,
  );
  return data.transcriptions;
}

export async function runFootageAnalysis(
  workerUrl: string,
  token: string,
  payload: { project_id: string; file_id: string; sample_interval_sec?: number },
): Promise<FootageAnalysis> {
  const data = await authedJson<{ analysis: FootageAnalysis }>(
    workerUrl,
    token,
    '/v1/studio/analyze',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.analysis;
}

export async function fetchAnalyses(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<FootageAnalysis[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ analyses: FootageAnalysis[] }>(
    workerUrl,
    token,
    `/v1/studio/analyses${qs}`,
  );
  return data.analyses;
}

export async function uploadLibraryAsset(
  workerUrl: string,
  token: string,
  file: File,
  meta: {
    projectId: string;
    category: string;
    tags: string;
    visual_description: string;
    audio_description: string;
    scene_suitability: string;
  },
): Promise<MediaLibraryItem> {
  const form = new FormData();
  form.append('file', file);
  form.append('project_id', meta.projectId);
  form.append('category', meta.category);
  form.append('tags', meta.tags);
  form.append('visual_description', meta.visual_description);
  form.append('audio_description', meta.audio_description);
  form.append('scene_suitability', meta.scene_suitability);
  const data = await authedJson<{ item: MediaLibraryItem }>(
    workerUrl,
    token,
    '/v1/studio/library/upload',
    { method: 'POST', body: form },
  );
  return data.item;
}

export async function searchLibrary(
  workerUrl: string,
  token: string,
  query = '',
  category?: string,
): Promise<Array<MediaLibraryItem & { relevance_score?: number }>> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  if (category) params.set('category', category);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const data = await authedJson<{ items: Array<MediaLibraryItem & { relevance_score?: number }> }>(
    workerUrl,
    token,
    `/v1/studio/library${qs}`,
  );
  return data.items;
}

export async function generateStoryboard(
  workerUrl: string,
  token: string,
  payload: {
    project_id: string;
    title: string;
    transcription_id?: string | null;
    analysis_id?: string | null;
    creative_brief: string;
    automatic_mode: boolean;
  },
): Promise<Storyboard> {
  const data = await authedJson<{ storyboard: Storyboard }>(
    workerUrl,
    token,
    '/v1/studio/storyboards/generate',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.storyboard;
}

export async function fetchStoryboards(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<Storyboard[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ storyboards: Storyboard[] }>(
    workerUrl,
    token,
    `/v1/studio/storyboards${qs}`,
  );
  return data.storyboards;
}

export async function patchStoryboardScene(
  workerUrl: string,
  token: string,
  storyboardId: string,
  sceneNumber: number,
  patch: Record<string, unknown>,
): Promise<Storyboard> {
  const data = await authedJson<{ storyboard: Storyboard }>(
    workerUrl,
    token,
    `/v1/studio/storyboards/${encodeURIComponent(storyboardId)}/scenes/${sceneNumber}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );
  return data.storyboard;
}

export async function regenerateStoryboardScene(
  workerUrl: string,
  token: string,
  storyboardId: string,
  sceneNumber: number,
  instruction: string,
): Promise<Storyboard> {
  const data = await authedJson<{ storyboard: Storyboard }>(
    workerUrl,
    token,
    `/v1/studio/storyboards/${encodeURIComponent(storyboardId)}/scenes/${sceneNumber}/regenerate`,
    { method: 'POST', body: JSON.stringify({ instruction }) },
  );
  return data.storyboard;
}

export async function approveStoryboard(
  workerUrl: string,
  token: string,
  storyboardId: string,
  approved: boolean,
  automaticMode?: boolean,
): Promise<Storyboard> {
  const data = await authedJson<{ storyboard: Storyboard }>(
    workerUrl,
    token,
    `/v1/studio/storyboards/${encodeURIComponent(storyboardId)}/approve`,
    { method: 'POST', body: JSON.stringify({ approved, automatic_mode: automaticMode }) },
  );
  return data.storyboard;
}

export async function enhanceVoice(
  workerUrl: string,
  token: string,
  payload: { project_id: string; file_id: string; intensity: number; transcription_id?: string | null },
): Promise<AudioEnhancementJob> {
  const data = await authedJson<{ audio_job: AudioEnhancementJob }>(
    workerUrl,
    token,
    '/v1/studio/voice/enhance',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.audio_job;
}

export async function fetchVoiceJobs(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<AudioEnhancementJob[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ audio_jobs: AudioEnhancementJob[] }>(
    workerUrl,
    token,
    `/v1/studio/voice/jobs${qs}`,
  );
  return data.audio_jobs;
}

export function fetchVoiceAudioBlobUrl(
  workerUrl: string,
  token: string,
  jobId: string,
  variant: 'original' | 'wav' | 'aac' | 'mp3',
): Promise<string> {
  return authedBlobUrl(workerUrl, token, `/v1/studio/voice/jobs/${encodeURIComponent(jobId)}/audio/${variant}`);
}

export async function renderView3Motion(
  workerUrl: string,
  token: string,
  payload: {
    headline: string;
    subtitle?: string;
    duration_seconds: number;
    fps: number;
    style: string;
    accent_hex: string;
  },
): Promise<{ job_id: string; engine: string; frame_count: number; fps: number; video_path: string }> {
  const data = await authedJson<{
    motion_job: { job_id: string; engine: string; frame_count: number; fps: number; video_path: string };
  }>(workerUrl, token, '/v1/studio/motion/view3', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.motion_job;
}

export function fetchMotionPreviewBlobUrl(
  workerUrl: string,
  token: string,
  jobId: string,
): Promise<string> {
  return authedBlobUrl(workerUrl, token, `/v1/studio/motion/${encodeURIComponent(jobId)}/preview`);
}

export function fetchMotionVideoBlobUrl(
  workerUrl: string,
  token: string,
  jobId: string,
): Promise<string> {
  return authedBlobUrl(workerUrl, token, `/v1/studio/motion/${encodeURIComponent(jobId)}/video`);
}

export async function renderVideoFromStoryboard(
  workerUrl: string,
  token: string,
  payload: {
    storyboard_id: string;
    source_file_id: string;
    music_library_id?: string | null;
    music_volume?: number;
    color_grade?: 'cinematic' | 'crisp' | 'warm' | 'natural';
    caption_style?: 'kinetic_highlight' | 'roman_urdu_creator' | 'bold_hook' | 'clean_minimal';
    caption_position?: 'bottom' | 'top' | 'center_safe';
    sfx_library_id?: string | null;
  },
): Promise<RenderJob> {
  const data = await authedJson<{ render_job: RenderJob }>(
    workerUrl,
    token,
    '/v1/studio/render',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.render_job;
}

export async function fetchRenderJobs(
  workerUrl: string,
  token: string,
  projectId?: string,
): Promise<RenderJob[]> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
  const data = await authedJson<{ render_jobs: RenderJob[] }>(
    workerUrl,
    token,
    `/v1/studio/renders${qs}`,
  );
  return data.render_jobs;
}

export function fetchRenderedVideoBlobUrl(
  workerUrl: string,
  token: string,
  jobId: string,
): Promise<string> {
  return authedBlobUrl(workerUrl, token, `/v1/studio/renders/${encodeURIComponent(jobId)}/download`);
}

export async function rerunRenderQc(
  workerUrl: string,
  token: string,
  jobId: string,
): Promise<{ render_job: RenderJob; qc_report: QCReport }> {
  return authedJson(workerUrl, token, `/v1/studio/renders/${encodeURIComponent(jobId)}/qc`, {
    method: 'POST',
  });
}

export interface StudioPreference {
  project_id: string;
  pref_key: string;
  pref_value: unknown;
  updated_at?: string;
}

export async function fetchPreferences(
  workerUrl: string,
  token: string,
  projectId: string,
): Promise<StudioPreference[]> {
  const data = await authedJson<{ preferences: StudioPreference[] }>(
    workerUrl,
    token,
    `/v1/studio/preferences?project_id=${encodeURIComponent(projectId)}`,
  );
  return data.preferences;
}

export async function savePreference(
  workerUrl: string,
  token: string,
  payload: { project_id: string; pref_key: string; pref_value: string },
): Promise<StudioPreference> {
  const data = await authedJson<{ preference: StudioPreference }>(
    workerUrl,
    token,
    '/v1/studio/preferences',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.preference;
}

export async function generateRemotionBrief(
  workerUrl: string,
  token: string,
  payload: {
    title: string;
    subtitle?: string;
    style_mode?: string;
    accent_color?: string;
    duration_seconds: number;
  },
): Promise<Record<string, unknown>> {
  const data = await authedJson<{ brief: Record<string, unknown> }>(
    workerUrl,
    token,
    '/v1/studio/motion/remotion-brief',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.brief;
}

export function fetchPremiereXmlBlobUrl(
  workerUrl: string,
  token: string,
  storyboardId: string,
  sourceFileId: string,
): Promise<string> {
  return authedBlobUrl(
    workerUrl,
    token,
    `/v1/studio/storyboards/${encodeURIComponent(storyboardId)}/premiere-xml?source_file_id=${encodeURIComponent(sourceFileId)}`,
  );
}

export function fetchKeyframeBlobUrl(
  workerUrl: string,
  token: string,
  analysisId: string,
  filename: string,
): Promise<string> {
  return authedBlobUrl(
    workerUrl,
    token,
    `/v1/studio/keyframes/${encodeURIComponent(analysisId)}/${encodeURIComponent(filename)}`,
  );
}

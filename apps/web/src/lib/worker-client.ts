import type {
  AgentRun,
  ApprovalRequest,
  AuditLogEntry,
  ChatMessage,
  DeepHealth,
  DesktopWindow,
  DiscoveredApp,
  MediaFile,
  PairExchangeResponse,
  Project,
  TaskRecord,
  ToolDescriptor,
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
}): Promise<{ content: string; provider: string; model: string }> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as { content: string; provider: string; model: string };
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

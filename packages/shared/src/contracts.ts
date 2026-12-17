import { z } from 'zod';

export const ServiceStatusSchema = z.enum(['healthy', 'degraded', 'unavailable', 'unconfigured']);
export type ServiceStatus = z.infer<typeof ServiceStatusSchema>;

export const WorkerHealthSchema = z.object({
  status: ServiceStatusSchema,
  service: z.string(),
  version: z.string(),
  uptime_seconds: z.number(),
  host: z.string(),
  port: z.number(),
  data_dir: z.string(),
  sqlite_ok: z.boolean(),
  disk_free_gb: z.number().nullable(),
  capabilities: z.object({
    ffmpeg: z.boolean(),
    ffprobe: z.boolean(),
    blender: z.boolean(),
    ollama: z.boolean(),
    whisper_cpp: z.boolean(),
    gemini_configured: z.boolean(),
    groq_configured: z.boolean(),
  }),
  timestamp: z.string(),
});
export type WorkerHealth = z.infer<typeof WorkerHealthSchema>;

export const DeepHealthSchema = WorkerHealthSchema.extend({
  counts: z.object({
    projects: z.number(),
    tasks: z.number(),
    chat_messages: z.number(),
    media_files: z.number(),
    audit_logs: z.number(),
  }),
  active_sessions: z.number(),
  allowed_origins: z.array(z.string()),
});
export type DeepHealth = z.infer<typeof DeepHealthSchema>;

export const PairExchangeRequestSchema = z.object({
  pairing_code: z.string().min(6).max(32),
  client_name: z.string().min(1).max(64).default('web-dashboard'),
});

export const PairExchangeResponseSchema = z.object({
  session_token: z.string(),
  expires_at: z.string(),
  ttl_seconds: z.number(),
  client_name: z.string(),
});
export type PairExchangeResponse = z.infer<typeof PairExchangeResponseSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  workspace_dir: z.string().default(''),
  status: z.enum(['active', 'archived']).default('active'),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const TaskStatusSchema = z.enum(['queued', 'running', 'completed', 'failed', 'cancelled']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskRecordSchema = z.object({
  id: z.string(),
  project_id: z.string().nullable(),
  task_type: z.string(),
  title: z.string(),
  status: TaskStatusSchema,
  progress: z.number().min(0).max(100),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  error_code: z.string().nullable(),
  error_message: z.string().nullable(),
  metadata: z.record(z.unknown()).default({}),
  created_at: z.string(),
  updated_at: z.string(),
});
export type TaskRecord = z.infer<typeof TaskRecordSchema>;

export const MediaFileSchema = z.object({
  id: z.string(),
  project_id: z.string().nullable(),
  filename: z.string(),
  original_name: z.string(),
  media_kind: z.enum(['voice_recording', 'audio', 'video', 'image', 'document', 'other']),
  mime_type: z.string(),
  size_bytes: z.number(),
  sha256: z.string(),
  storage_path: z.string(),
  duration_seconds: z.number().nullable(),
  created_at: z.string(),
});
export type MediaFile = z.infer<typeof MediaFileSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  project_id: z.string().nullable(),
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  task_id: z.string().nullable(),
  attachment_ids: z.array(z.string()).default([]),
  error_code: z.string().nullable(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const AuditLogEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  permission_tier: z.enum([
    'READ_ONLY',
    'FILE_EDIT',
    'MEDIA_PROCESS',
    'APP_CONTROL',
    'BROWSER_INTERACTION',
    'DESTRUCTIVE',
  ]),
  actor: z.string(),
  outcome: z.enum(['allowed', 'denied', 'failed', 'completed']),
  details: z.record(z.unknown()).default({}),
  created_at: z.string(),
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export const TypedApiErrorSchema = z.object({
  error_code: z.string(),
  message: z.string(),
  recoverable: z.boolean().default(true),
  details: z.record(z.unknown()).optional(),
});
export type TypedApiError = z.infer<typeof TypedApiErrorSchema>;

export const PermissionTierSchema = z.enum([
  'READ_ONLY',
  'FILE_EDIT',
  'MEDIA_PROCESS',
  'APP_CONTROL',
  'BROWSER_INTERACTION',
  'DESTRUCTIVE',
]);
export type PermissionTier = z.infer<typeof PermissionTierSchema>;

export const ToolDescriptorSchema = z.object({
  name: z.string(),
  description: z.string(),
  permission_tier: PermissionTierSchema,
  requires_confirmation: z.boolean(),
});
export type ToolDescriptor = z.infer<typeof ToolDescriptorSchema>;

export const AgentStepStatusSchema = z.enum([
  'pending',
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'rejected',
  'cancelled',
]);
export type AgentStepStatus = z.infer<typeof AgentStepStatusSchema>;

export const AgentPlanStepSchema = z.object({
  step_id: z.string(),
  title: z.string(),
  tool_name: z.string(),
  permission_tier: PermissionTierSchema,
  requires_confirmation: z.boolean(),
  rationale: z.string(),
  args: z.record(z.unknown()).default({}),
  status: AgentStepStatusSchema,
  output: z.record(z.unknown()).nullable().optional(),
  error_message: z.string().nullable().optional(),
});
export type AgentPlanStep = z.infer<typeof AgentPlanStepSchema>;

export const AgentRunStatusSchema = z.enum([
  'planning',
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'cancelled',
]);
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>;

export const AgentRunSchema = z.object({
  id: z.string(),
  project_id: z.string().nullable(),
  goal: z.string(),
  status: AgentRunStatusSchema,
  current_step_index: z.number(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  steps: z.array(AgentPlanStepSchema),
  summary: z.string().nullable(),
  error_code: z.string().nullable(),
  error_message: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type AgentRun = z.infer<typeof AgentRunSchema>;

export const ApprovalRequestSchema = z.object({
  id: z.string(),
  run_id: z.string().nullable(),
  step_id: z.string().nullable(),
  tool_name: z.string(),
  permission_tier: PermissionTierSchema,
  summary: z.string(),
  args: z.record(z.unknown()).default({}),
  status: z.enum(['pending', 'approved', 'rejected']),
  created_at: z.string(),
  resolved_at: z.string().nullable(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const DiscoveredAppSchema = z.object({
  id: z.string(),
  label: z.string(),
  installed: z.boolean(),
  executable_path: z.string().nullable(),
});
export type DiscoveredApp = z.infer<typeof DiscoveredAppSchema>;

export const DesktopWindowSchema = z.object({
  title: z.string(),
  class_name: z.string(),
  pid: z.number(),
});
export type DesktopWindow = z.infer<typeof DesktopWindowSchema>;


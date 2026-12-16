import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as getHealth } from '@/app/api/health/route';
import { POST as postChat } from '@/app/api/chat/route';
import { getDefaultWorkerUrl, isTauriEnvironment } from '@/lib/worker-client';

describe('web control plane API & worker-client', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns healthy metadata without leaking secret values', async () => {
    const res = await getHealth();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe('healthy');
    expect(body.service).toBe('hyder-web-control-plane');
    expect(JSON.stringify(body)).not.toContain('AIza');
  });

  it('returns typed 503 error when no cloud AI keys are configured', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');

    const req = new Request('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }),
    });
    const res = await postChat(req);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error_code: string };
    expect(body.error_code).toBe('CLOUD_PROVIDER_NOT_CONFIGURED');
  });

  it('detects non-tauri node environment and default localhost worker URL', () => {
    expect(isTauriEnvironment()).toBe(false);
    expect(getDefaultWorkerUrl()).toBe('http://127.0.0.1:8742');
  });
});

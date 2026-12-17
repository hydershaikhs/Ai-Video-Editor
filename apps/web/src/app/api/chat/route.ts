import { NextResponse } from 'next/server';

export const maxDuration = 60;

const SYSTEM_PROMPT = `You are Hyder AI Agent — a Principal Systems Architect, Senior Full-Stack Engineer, Autonomous Windows 11 Orchestrator, Film Director, Creative Strategist, and QA Specialist.
Language fluency: Respond naturally in the user's language (Hinglish, Urdu, Hindi, or English).
Reasoning style:
- Think carefully step-by-step before giving recommendations: break complex creative or automation tasks into concrete ordered stages (Analysis -> Plan -> Approval Gate -> Execution -> Verification).
- Preserve the speaker's original voice, intent, and cultural tone.
- Never use Blender; motion graphics use Three.js WebGL (View3), GSAP, Remotion, SVG, and FFmpeg.
- Strict honesty: Never invent file paths, metrics, URLs, or claim to have run local desktop/FFmpeg operations unless a verified tool actually ran and reported them.`;

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      messages?: ChatTurn[];
      preferred_provider?: string;
      deep_reasoning?: boolean;
    };
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    if (messages.length === 0) {
      return NextResponse.json(
        { error_code: 'INVALID_REQUEST', message: 'At least one message is required.', recoverable: true },
        { status: 400 },
      );
    }

    const geminiKey = process.env.GEMINI_API_KEY || '';
    const groqKey = process.env.GROQ_API_KEY || '';
    const openrouterKey = process.env.OPENROUTER_API_KEY || '';
    const preferred = body?.preferred_provider || 'auto';
    const deepMode = Boolean(body?.deep_reasoning);

    const order =
      preferred === 'groq'
        ? (['groq', 'gemini', 'openrouter'] as const)
        : preferred === 'openrouter'
          ? (['openrouter', 'gemini', 'groq'] as const)
          : (['gemini', 'groq', 'openrouter'] as const);

    for (const provider of order) {
      if (provider === 'gemini' && geminiKey) {
        let lastErr = '';
        const models = deepMode
          ? ['gemini-3.5-flash', 'gemini-3.5-flash-lite']
          : ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];
        for (const model of models) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
              contents: messages.map((m) => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }],
              })),
              generationConfig: {
                temperature: deepMode ? 0.35 : 0.4,
                maxOutputTokens: deepMode ? 4096 : 1536,
                ...(model === 'gemini-3.5-flash'
                  ? { thinkingConfig: { thinkingBudget: deepMode ? 1024 : 0 } }
                  : {}),
              },
            }),
          });
          if (res.status === 404 || res.status === 429) {
            lastErr = `${model} (${res.status}): ${(await res.text()).slice(0, 180)}`;
            continue;
          }
          if (!res.ok) {
            const detail = await res.text();
            return NextResponse.json(
              {
                error_code: 'GEMINI_ERROR',
                message: `Gemini API failed (${res.status}): ${detail.slice(0, 240)}`,
                recoverable: true,
              },
              { status: 502 },
            );
          }
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const content =
            data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
          if (!content) {
            return NextResponse.json(
              { error_code: 'GEMINI_EMPTY', message: 'Gemini returned an empty reply.', recoverable: true },
              { status: 502 },
            );
          }
          return NextResponse.json({ content, provider: 'gemini', model });
        }
        if (lastErr && provider === order[order.length - 1]) {
          return NextResponse.json(
            { error_code: 'GEMINI_ERROR', message: `Gemini models failed: ${lastErr}`, recoverable: true },
            { status: 502 },
          );
        }
      }

      if (provider === 'groq' && groqKey) {
        const model = 'llama-3.3-70b-versatile';
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.35,
            messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = data.choices?.[0]?.message?.content?.trim() || '';
          if (content) return NextResponse.json({ content, provider: 'groq', model });
        }
      }

      if (provider === 'openrouter' && openrouterKey) {
        for (const model of [
          'deepseek/deepseek-r1:free',
          'qwen/qwen-2.5-72b-instruct:free',
          'meta-llama/llama-3.3-70b-instruct:free',
        ]) {
          const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openrouterKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.35,
              messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
            }),
          });
          if (!res.ok) continue;
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = data.choices?.[0]?.message?.content?.trim() || '';
          if (content) return NextResponse.json({ content, provider: 'openrouter', model });
        }
      }
    }

    return NextResponse.json(
      {
        error_code: 'CLOUD_PROVIDER_NOT_CONFIGURED',
        message:
          'No cloud AI provider key (GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY) is configured on the server.',
        recoverable: true,
      },
      { status: 503 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        error_code: 'CHAT_SERVER_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error',
        recoverable: true,
      },
      { status: 500 },
    );
  }
}

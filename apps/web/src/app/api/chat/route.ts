import { NextResponse } from 'next/server';

const SYSTEM_PROMPT =
  'You are Hyder AI Agent, a personal autonomous Windows 11 assistant and professional video production coordinator. Be accurate, concise, and honest. Never claim to have run desktop actions or video renders unless a verified tool executed them.';

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      messages?: ChatTurn[];
      preferred_provider?: string;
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
    const preferred = body?.preferred_provider || 'auto';

    const order =
      preferred === 'groq'
        ? (['groq', 'gemini'] as const)
        : (['gemini', 'groq'] as const);

    for (const provider of order) {
      if (provider === 'gemini' && geminiKey) {
        let lastErr = '';
        for (const model of ['gemini-3.5-flash-lite', 'gemini-3.5-flash']) {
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
              generationConfig: { temperature: 0.4 },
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
        return NextResponse.json(
          { error_code: 'GEMINI_ERROR', message: `Gemini models failed: ${lastErr}`, recoverable: true },
          { status: 502 },
        );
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
            temperature: 0.4,
            messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
          }),
        });
        if (!res.ok) {
          const detail = await res.text();
          return NextResponse.json(
            {
              error_code: 'GROQ_ERROR',
              message: `Groq API failed (${res.status}): ${detail.slice(0, 240)}`,
              recoverable: true,
            },
            { status: 502 },
          );
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content?.trim() || '';
        if (!content) {
          return NextResponse.json(
            { error_code: 'GROQ_EMPTY', message: 'Groq returned an empty reply.', recoverable: true },
            { status: 502 },
          );
        }
        return NextResponse.json({ content, provider: 'groq', model });
      }
    }

    return NextResponse.json(
      {
        error_code: 'CLOUD_PROVIDER_NOT_CONFIGURED',
        message:
          'No cloud AI provider key (GEMINI_API_KEY or GROQ_API_KEY) is configured on the web server, and no local provider responded.',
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

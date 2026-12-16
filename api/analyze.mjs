/**
 * Vercel Serverless Function: Viral Curiosity-Gap & Storyboard Analyzer
 * Uses Groq `openai/gpt-oss-120b` (with fallback to `llama-3.3-70b-versatile`), Gemini, or Claude.
 */

export async function POST(request) {
  try {
    const body = await request.json();
    const { provider = 'groq', apiKey, transcript, prompt, modelHint = 0 } = body || {};

    if (!transcript) {
      return Response.json({ error: 'Missing transcript payload' }, { status: 400 });
    }

    if (provider === 'groq') {
      const key = apiKey || process.env.GROQ_API_KEY;
      if (!key) {
        return Response.json({ error: 'GROQ_API_KEY is not configured.' }, { status: 400 });
      }

      const callGroq = async (model, useJsonFormat = true) => {
        const reqBody = {
          model,
          temperature: 0.35,
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: transcript },
          ],
        };
        if (useJsonFormat) reqBody.response_format = { type: 'json_object' };
        return fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify(reqBody),
        });
      };

      const baseModels = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
      const offset = Math.abs(Number(modelHint) || 0) % baseModels.length;
      const models = [...baseModels.slice(offset), ...baseModels.slice(0, offset)];
      let res = null;
      for (const m of models) {
        res = await callGroq(m, true);
        if (res.status === 400) res = await callGroq(m, false);
        if (res.ok) break;
      }
      if (!res || !res.ok) {
        const err = await res.text();
        const headers = new Headers({ 'Content-Type': 'application/json' });
        const retryAfter = res.headers.get('retry-after');
        if (retryAfter) headers.set('retry-after', retryAfter);
        return new Response(JSON.stringify({ error: err }), { status: res.status, headers });
      }
      const data = await res.json();
      const result = data?.choices?.[0]?.message?.content || '';
      return Response.json({ result });
    }

    if (provider === 'gemini') {
      const key = apiKey || process.env.GEMINI_API_KEY;
      if (!key) {
        return Response.json({ error: 'GEMINI_API_KEY is not configured.' }, { status: 400 });
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${prompt}\n\nTRANSCRIPT:\n${transcript}` }] }],
          generationConfig: { temperature: 0.5, responseMimeType: 'application/json' },
        }),
      });
      if (!res.ok) {
        return Response.json({ error: await res.text() }, { status: res.status });
      }
      const data = await res.json();
      const result = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return Response.json({ result });
    }

    if (provider === 'claude') {
      const key = apiKey || process.env.ANTHROPIC_API_KEY;
      if (!key) {
        return Response.json({ error: 'ANTHROPIC_API_KEY is not configured.' }, { status: 400 });
      }
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-7-sonnet-latest',
          max_tokens: 4096,
          messages: [{ role: 'user', content: `${prompt}\n\nTRANSCRIPT:\n${transcript}` }],
        }),
      });
      if (!res.ok) {
        return Response.json({ error: await res.text() }, { status: res.status });
      }
      const data = await res.json();
      const result = data?.content?.[0]?.text || '';
      return Response.json({ result });
    }

    return Response.json({ error: `Unsupported provider: ${provider}` }, { status: 400 });
  } catch (err) {
    return Response.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}

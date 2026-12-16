/**
 * Vercel Serverless Function: Audio Chunk Transcription Proxy (Groq Whisper)
 * Supports Hinglish/Roman Urdu continuation prompting, temperature=0, and word timestamps.
 */

export async function POST(request) {
  try {
    const incoming = await request.formData();
    const file = incoming.get('file');
    const clientKey = incoming.get('apiKey');
    const groqKey = (typeof clientKey === 'string' && clientKey.trim()) || process.env.GROQ_API_KEY;

    if (!file) {
      return Response.json({ error: 'Audio chunk file is required.' }, { status: 400 });
    }
    if (!groqKey) {
      return Response.json({ error: 'GROQ_API_KEY is not configured.' }, { status: 400 });
    }

    const forward = new FormData();
    forward.append('file', file);
    forward.append('model', incoming.get('model') || 'whisper-large-v3-turbo');
    forward.append('response_format', 'verbose_json');
    forward.append('temperature', incoming.get('temperature') || '0');
    forward.append('timestamp_granularities[]', 'word');
    forward.append('timestamp_granularities[]', 'segment');

    const prompt = incoming.get('prompt');
    if (typeof prompt === 'string' && prompt.trim()) {
      forward.append('prompt', prompt.trim());
    }
    const language = incoming.get('language');
    if (typeof language === 'string' && language.trim() && language !== 'auto') {
      forward.append('language', language.trim());
    }

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: forward,
    });

    if (!res.ok) {
      const err = await res.text();
      const headers = new Headers({ 'Content-Type': 'application/json' });
      const retryAfter = res.headers.get('retry-after');
      if (retryAfter) headers.set('retry-after', retryAfter);
      return new Response(JSON.stringify({ error: err }), { status: res.status, headers });
    }

    const data = await res.json();
    return Response.json(data);
  } catch (err) {
    return Response.json({ error: err.message || 'Transcription proxy error' }, { status: 500 });
  }
}

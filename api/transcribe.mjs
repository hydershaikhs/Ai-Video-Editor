/**
 * Vercel Serverless Function: Audio Chunk Transcription Proxy (Groq Whisper)
 * Receives small (<4.5MB for Hobby or chunked) audio slices for server-side key usage.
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
    forward.append('timestamp_granularities[]', 'word');
    forward.append('timestamp_granularities[]', 'segment');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: forward,
    });

    if (!res.ok) {
      const err = await res.text();
      return Response.json({ error: err }, { status: res.status });
    }

    const data = await res.json();
    return Response.json(data);
  } catch (err) {
    return Response.json({ error: err.message || 'Transcription proxy error' }, { status: 500 });
  }
}

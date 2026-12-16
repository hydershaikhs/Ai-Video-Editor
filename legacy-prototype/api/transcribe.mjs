/**
 * Vercel Serverless Function: AssemblyAI Transcription & Diarization Proxy
 * - POST: receives <4.5MB audio chunk, uploads to AssemblyAI /v2/upload, submits /v2/transcript with speaker_labels + universal-2
 * - GET ?id=<transcriptId>: polls AssemblyAI /v2/transcript/:id status/utterances/words
 */

const ASSEMBLY_BASE = 'https://api.assemblyai.com/v2';

export async function POST(request) {
  try {
    const incoming = await request.formData();
    const file = incoming.get('file');
    const clientKey = incoming.get('apiKey');
    const aaiKey = (typeof clientKey === 'string' && clientKey.trim()) || process.env.ASSEMBLYAI_API_KEY;

    if (!file) {
      return Response.json({ error: 'Audio file is required.' }, { status: 400 });
    }
    if (!aaiKey) {
      return Response.json({ error: 'ASSEMBLYAI_API_KEY is not configured.' }, { status: 400 });
    }

    const audioBytes = await file.arrayBuffer();
    const upRes = await fetch(`${ASSEMBLY_BASE}/upload`, {
      method: 'POST',
      headers: {
        Authorization: aaiKey,
        'Content-Type': 'application/octet-stream',
      },
      body: audioBytes,
    });

    if (!upRes.ok) {
      const err = await upRes.text();
      return Response.json({ error: err }, { status: upRes.status });
    }
    const { upload_url } = await upRes.json();

    const language = incoming.get('language');
    const transcriptBody = {
      audio_url: upload_url,
      speech_models: ['universal-2'],
      speaker_labels: true,
    };
    if (typeof language === 'string' && (language === 'en' || language === 'hi' || language === 'ur')) {
      transcriptBody.language_code = language;
    } else {
      transcriptBody.language_detection = true;
    }

    const trRes = await fetch(`${ASSEMBLY_BASE}/transcript`, {
      method: 'POST',
      headers: {
        Authorization: aaiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(transcriptBody),
    });

    const data = await trRes.json();
    if (!trRes.ok) {
      return Response.json({ error: data.error || 'AssemblyAI transcript submit failed' }, { status: trRes.status });
    }
    return Response.json(data);
  } catch (err) {
    return Response.json({ error: err.message || 'AssemblyAI proxy error' }, { status: 500 });
  }
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    const headerKey = request.headers.get('x-assemblyai-key');
    const aaiKey = (typeof headerKey === 'string' && headerKey.trim()) || process.env.ASSEMBLYAI_API_KEY;

    if (!id) return Response.json({ error: 'Transcript id is required.' }, { status: 400 });
    if (!aaiKey) return Response.json({ error: 'ASSEMBLYAI_API_KEY is not configured.' }, { status: 400 });

    const res = await fetch(`${ASSEMBLY_BASE}/transcript/${encodeURIComponent(id)}`, {
      headers: { Authorization: aaiKey },
    });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch (err) {
    return Response.json({ error: err.message || 'AssemblyAI poll error' }, { status: 500 });
  }
}

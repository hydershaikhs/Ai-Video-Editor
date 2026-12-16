/**
 * Vercel Serverless Function: Hybrid External FFmpeg Render Worker Proxy
 * Proxies render job submission/status to RENDER_WORKER_URL (keeps worker secret off frontend).
 */

export async function POST(request) {
  const workerUrl = process.env.RENDER_WORKER_URL;
  const secret = process.env.RENDER_WORKER_SECRET || '';
  if (!workerUrl) {
    return Response.json({ error: 'External RENDER_WORKER_URL is not configured. Use browser MP4 fallback.' }, { status: 400 });
  }

  try {
    const formData = await request.formData();
    const res = await fetch(`${workerUrl.replace(/\/$/, '')}/render`, {
      method: 'POST',
      headers: secret ? { Authorization: `Bearer ${secret}` } : {},
      body: formData,
    });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch (err) {
    return Response.json({ error: err.message || 'Render worker unreachable' }, { status: 502 });
  }
}

export async function GET(request) {
  const workerUrl = process.env.RENDER_WORKER_URL;
  const secret = process.env.RENDER_WORKER_SECRET || '';
  if (!workerUrl) {
    return Response.json({ error: 'RENDER_WORKER_URL not configured.' }, { status: 400 });
  }

  const url = new URL(request.url);
  const jobId = url.searchParams.get('jobId');
  const download = url.searchParams.get('download') === '1';
  if (!jobId) return Response.json({ error: 'Missing jobId' }, { status: 400 });

  const endpoint = download
    ? `${workerUrl.replace(/\/$/, '')}/jobs/${encodeURIComponent(jobId)}/download`
    : `${workerUrl.replace(/\/$/, '')}/jobs/${encodeURIComponent(jobId)}`;

  const res = await fetch(endpoint, {
    headers: secret ? { Authorization: `Bearer ${secret}` } : {},
  });

  if (download && res.ok) {
    return new Response(res.body, {
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Disposition': 'attachment; filename="reel_1080x1920.mp4"',
      },
    });
  }

  const data = await res.json();
  return Response.json(data, { status: res.status });
}

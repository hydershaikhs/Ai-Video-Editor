/**
 * Vercel Serverless Function: Safe YouTube Metadata Resolver
 * Resolves video title, channel author, and thumbnail via public oEmbed API.
 * Honest note: Direct server-side YouTube stream downloading is not available on serverless due to YouTube bot protection.
 */

function extractYouTubeId(rawUrl = '') {
  const s = String(rawUrl || '').trim();
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) return m[1];
  }
  return null;
}

export async function POST(request) {
  try {
    const { url } = (await request.json()) || {};
    const videoId = extractYouTubeId(url);
    if (!videoId) {
      return Response.json({ error: 'Please enter a valid YouTube podcast URL.' }, { status: 400 });
    }

    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`);
    if (!res.ok) {
      return Response.json({ error: `Could not read YouTube video metadata (${res.status}).` }, { status: 400 });
    }
    const meta = await res.json();
    return Response.json({
      ok: true,
      videoId,
      title: meta.title || 'YouTube Podcast',
      author: meta.author_name || '',
      thumbnailUrl: meta.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      streamSupported: false,
      message:
        'YouTube video identified! Because YouTube blocks automated cloud downloads on serverless functions, download the MP4 locally (e.g. via YouTube Studio or desktop downloader) and drop the file here for full 9:16 active-speaker processing.',
    });
  } catch (err) {
    return Response.json({ error: err.message || 'YouTube lookup failed' }, { status: 500 });
  }
}

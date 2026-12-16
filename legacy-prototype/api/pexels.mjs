/**
 * Vercel Serverless Function: Pexels Portrait B-Roll Search Proxy
 * Uses PEXELS_API_KEY from Vercel Environment Variables or client-provided key.
 */

export async function POST(request) {
  try {
    const { query, apiKey } = await request.json();
    const pexelsKey = (typeof apiKey === 'string' && apiKey.trim()) || process.env.PEXELS_API_KEY;

    if (!query) {
      return Response.json({ error: 'Missing B-roll search query.' }, { status: 400 });
    }
    if (!pexelsKey) {
      return Response.json({ items: [], fallback: true });
    }

    const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=3`;
    const res = await fetch(url, {
      headers: { Authorization: pexelsKey },
    });

    if (!res.ok) {
      return Response.json({ items: [], fallback: true });
    }

    const data = await res.json();
    const items = (data.videos || []).map((v) => {
      const hdFile =
        (v.video_files || []).find((f) => f.height >= 1080 && f.width < f.height) ||
        (v.video_files || []).find((f) => f.quality === 'hd') ||
        v.video_files?.[0];
      return {
        id: v.id,
        image: v.image,
        videoUrl: hdFile?.link || null,
        duration: v.duration || 5,
      };
    });

    return Response.json({ items, fallback: false });
  } catch {
    return Response.json({ items: [], fallback: true });
  }
}

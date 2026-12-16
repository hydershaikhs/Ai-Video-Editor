/**
 * B-Roll Media Manager (Pexels Portrait Video / Image + Procedural Cinema Fallback)
 * Fetches real Pexels B-roll when PEXELS_API_KEY is configured, and gracefully
 * caches loaded images/videos for smooth 60fps Canvas preview & zero-watermark export.
 */

export class BRollManager {
  constructor() {
    this.cache = new Map(); // query -> { status: 'loading'|'ready'|'fallback', img?, video?, url? }
  }

  async prefetchForReels(reels = [], { pexelsKey = '', useVercelApi = false } = {}) {
    const queries = new Set();
    for (const r of reels) {
      for (const s of r.scenes || []) {
        if (s.visualMode === 'broll-cutaway' && s.brollQuery) {
          queries.add(s.brollQuery.trim());
        }
      }
    }

    await Promise.all(
      Array.from(queries).map((q) => this.loadQuery(q, { pexelsKey, useVercelApi }))
    );
  }

  async loadQuery(query, { pexelsKey = '', useVercelApi = false } = {}) {
    if (!query) return null;
    if (this.cache.has(query)) return this.cache.get(query);

    const entry = { status: 'loading', query, img: null, video: null };
    this.cache.set(query, entry);

    try {
      let items = [];
      if (pexelsKey) {
        const res = await fetch(
          `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=2`,
          { headers: { Authorization: pexelsKey } }
        );
        if (res.ok) {
          const data = await res.json();
          items = (data.videos || []).map((v) => ({
            image: v.image,
            videoUrl:
              (v.video_files || []).find((f) => f.height >= 720 && f.width < f.height)?.link ||
              v.video_files?.[0]?.link,
          }));
        }
      } else if (useVercelApi) {
        const res = await fetch('/api/pexels', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query }),
        });
        if (res.ok) {
          const data = await res.json();
          items = data.items || [];
        }
      }

      const pick = items[0];
      if (pick?.videoUrl) {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.loop = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.src = pick.videoUrl;
        await new Promise((resolve) => {
          vid.onloadeddata = resolve;
          vid.onerror = resolve;
          setTimeout(resolve, 3500);
        });
        if (vid.readyState >= 2) {
          entry.video = vid;
          entry.status = 'ready';
          return entry;
        }
      }

      if (pick?.image) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = pick.image;
        await new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
          setTimeout(resolve, 3000);
        });
        if (img.complete && img.naturalWidth > 0) {
          entry.img = img;
          entry.status = 'ready';
          return entry;
        }
      }
    } catch {}

    entry.status = 'fallback';
    return entry;
  }

  getAsset(query) {
    return this.cache.get(query) || null;
  }
}

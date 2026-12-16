/**
 * CORS-Safe B-Roll Media Manager (Pexels Portrait Video / Photo)
 * Converts remote Pexels CDN assets into local `blob:` URLs before drawing to `<canvas>`
 * so `canvas.captureStream()` NEVER fails with a tainted-canvas SecurityError during export!
 */

export class BRollManager {
  constructor() {
    this.cache = new Map();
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

  async loadQuery(query, { pexelsKey = '', useVercelApi = false, forceRefresh = false } = {}) {
    if (!query) return null;
    if (!forceRefresh && this.cache.has(query)) return this.cache.get(query);

    const entry = { status: 'loading', query, img: null, video: null, objectUrl: null, sourceUrl: null };
    this.cache.set(query, entry);

    try {
      let items = [];
      if (pexelsKey) {
        const res = await fetch(
          `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=3`,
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
        entry.sourceUrl = pick.videoUrl;
        const blobRes = await fetch(pick.videoUrl, { mode: 'cors' });
        if (blobRes.ok) {
          const blob = await blobRes.blob();
          const objUrl = URL.createObjectURL(blob);
          entry.objectUrl = objUrl;
          const vid = document.createElement('video');
          vid.muted = true;
          vid.loop = true;
          vid.playsInline = true;
          vid.preload = 'auto';
          vid.src = objUrl;
          await new Promise((resolve) => {
            vid.onloadeddata = resolve;
            vid.onerror = resolve;
            setTimeout(resolve, 4000);
          });
          if (vid.readyState >= 2) {
            entry.video = vid;
            entry.status = 'ready';
            return entry;
          }
        }
      }

      if (pick?.image) {
        entry.sourceUrl = entry.sourceUrl || pick.image;
        const imgRes = await fetch(pick.image, { mode: 'cors' });
        if (imgRes.ok) {
          const blob = await imgRes.blob();
          const objUrl = URL.createObjectURL(blob);
          entry.objectUrl = objUrl;
          const img = new Image();
          img.src = objUrl;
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
      }
    } catch (err) {
      console.warn('Pexels CORS/fetch fallback for query:', query, err);
    }

    entry.status = 'fallback';
    return entry;
  }

  getAsset(query) {
    return this.cache.get(query) || null;
  }

  cleanup() {
    for (const entry of this.cache.values()) {
      if (entry.objectUrl) {
        try {
          URL.revokeObjectURL(entry.objectUrl);
        } catch {}
      }
    }
    this.cache.clear();
  }
}

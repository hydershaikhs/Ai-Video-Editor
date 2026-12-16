/**
 * CORS-Safe Multi-Option B-Roll Media Manager (Pexels Portrait Video / Photo)
 * - Fetches up to 6 candidates per query so users can preview, pick, replace, or remove B-roll.
 * - Converts selected Pexels media into local `blob:` URLs so `<canvas>` export is never tainted.
 * - Never injects fake placeholder bars if no relevant B-roll exists (returns `none` so speaker stays clean).
 */

export class BRollManager {
  constructor() {
    this.cache = new Map();
    this.searchCache = new Map();
  }

  async searchCandidates(query, { pexelsKey = '', useVercelApi = false, forceRefresh = false } = {}) {
    const q = (query || '').trim();
    if (!q) return [];
    if (!forceRefresh && this.searchCache.has(q)) return this.searchCache.get(q);

    let items = [];
    try {
      if (pexelsKey) {
        const res = await fetch(
          `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&orientation=portrait&per_page=6`,
          { headers: { Authorization: pexelsKey } }
        );
        if (res.ok) {
          const data = await res.json();
          const qTokens = q.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
          items = (data.videos || [])
            .map((v) => {
              const slug = String(v.url || '').toLowerCase();
              const hits = qTokens.filter((tok) => slug.includes(tok)).length;
              return {
                id: v.id,
                url: v.url || '',
                image: v.image,
                duration: v.duration || 8,
                relevance: hits,
                videoUrl:
                  (v.video_files || []).find((f) => f.height >= 720 && f.width < f.height)?.link ||
                  v.video_files?.[0]?.link,
              };
            })
            .sort((a, b) => b.relevance - a.relevance);
        }
      } else if (useVercelApi) {
        const res = await fetch('/api/pexels', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q }),
        });
        if (res.ok) {
          const data = await res.json();
          items = data.items || [];
        }
      }
    } catch (err) {
      console.warn('Pexels search failed:', q, err);
    }

    this.searchCache.set(q, items);
    return items;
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

  async loadQuery(query, { pexelsKey = '', useVercelApi = false, forceRefresh = false, pickIndex = 0 } = {}) {
    const q = (query || '').trim();
    if (!q) return null;
    const cacheKey = `${q}#${pickIndex}`;
    if (!forceRefresh && this.cache.has(cacheKey)) return this.cache.get(cacheKey);

    const entry = { status: 'loading', query: q, pickIndex, img: null, video: null, objectUrl: null, sourceUrl: null, candidates: [] };
    this.cache.set(q, entry);
    this.cache.set(cacheKey, entry);

    try {
      const items = await this.searchCandidates(q, { pexelsKey, useVercelApi, forceRefresh });
      entry.candidates = items;
      const pick = items[pickIndex] || items[0];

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
            setTimeout(resolve, 4500);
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
      console.warn('Pexels asset load skipped:', q, err);
    }

    entry.status = 'none';
    return entry;
  }

  getAsset(query, pickIndex = 0) {
    if (!query) return null;
    return this.cache.get(`${query.trim()}#${pickIndex}`) || this.cache.get(query.trim()) || null;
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
    this.searchCache.clear();
  }
}

/**
 * Full-Podcast Tone Analyzer, 5 Unique Viral Clips & Pinterest Template Engine
 * - Analyzes the full 1-3 hour podcast tone before selecting 5 spread-out 20-32s clips
 * - Assigns each clip a distinct Pinterest-inspired layout template & speaker-switch storyboard
 */

import { formatTimecode, interpolateWords } from './audio-processor.js';

export const PINTEREST_TEMPLATES = [
  {
    id: 'active-speaker-cut',
    name: 'Active Speaker Cut',
    badge: 'Auto Left ↔ Right',
    desc: 'Detects & centers whoever is talking in a 2-person 16:9 podcast',
    cropMode: 'active-speaker',
    captionStyle: 'editorial-blue',
    hookStyle: 'editorial-glass',
  },
  {
    id: 'dual-split',
    name: 'Pinterest Dual Split',
    badge: 'Top + Bottom',
    desc: 'Host on top, Guest on bottom with clean center captions on seam',
    cropMode: 'dual-split',
    captionStyle: 'shamani-bold',
    hookStyle: 'clean-white',
  },
  {
    id: 'pip-reaction',
    name: 'Reaction PiP Cam',
    badge: 'Main + Corner PiP',
    desc: 'Main speaker full 9:16 + listening speaker reaction bubble',
    cropMode: 'pip-reaction',
    captionStyle: 'editorial-blue',
    hookStyle: 'editorial-glass',
  },
  {
    id: 'doac-matte',
    name: 'DOAC Cinema Matte',
    badge: '16:9 Studio Frame',
    desc: 'Clean widescreen frame on obsidian matte + gold/blue highlights',
    cropMode: 'cinema-matte',
    captionStyle: 'cinema-clean',
    hookStyle: 'editorial-glass',
  },
  {
    id: 'editorial-kinetic',
    name: 'Minimalist Editorial',
    badge: 'Headline + Zoom',
    desc: 'Sharp editorial title + restrained mid-clip stat callout',
    cropMode: 'active-speaker',
    captionStyle: 'minimal-pill',
    hookStyle: 'clean-white',
  },
];

export const VIRAL_STORYBOARD_PROMPT = `You are an elite short-form podcast director & retention editor.
Analyze the ENTIRE 1-to-3 hour podcast transcript carefully:
1. First understand the overall PODCAST TONE (e.g., intense founder storytelling, candid comedy, contrarian debate, practical masterclass).
2. Spread your picks across the ENTIRE timeline (beginning, middle, climax, late insights) — NEVER pick all clips from the first 10 minutes.
3. Extract EXACTLY 5 unique, standalone 20-to-32-second Reels that feel genuinely viral for Instagram, Facebook, and TikTok.
4. Plan multi-speaker framing for 2-person YouTube 16:9 podcasts: mark which beat focuses on Host (Left), Guest (Right), or Auto-Track.
5. Keep motion graphics RESTRAINED (max 1-2 intentional graphic beats per clip) and pair every cut with transition & SFX design.

Return STRICT JSON ONLY (no markdown fences):
{
  "podcastTone": {
    "tone": "Candid Storytelling & Contrarian Advice",
    "pacing": "Fast conversational back-and-forth",
    "summary": "1-sentence summary of the full podcast's core theme and audience appeal"
  },
  "reels": [
    {
      "id": "reel-1",
      "title": "Punchy Viral Title (4-7 words)",
      "hookOverlay": "CLEAN 2-LINE HOOK (MAX 7 WORDS)",
      "category": "Curiosity Hook | Problem Solver | Humor / Laugh | Contrarian Truth | Emotional Peak",
      "templateId": "active-speaker-cut | dual-split | pip-reaction | doac-matte | editorial-kinetic",
      "problemSolved": "Specific real-life problem or curiosity this 25s clip solves",
      "whySelected": "Why this clip stands out across the full 2-3 hr episode",
      "viralScore": 96,
      "startSec": 420.0,
      "endSec": 446.5,
      "seo": {
        "reelTitle": "SEO Reel Title",
        "caption": "Engaging IG/FB/TikTok caption with question CTA",
        "hashtags": "#podcastclips #mindset #reels #viral #podcast"
      },
      "scenes": [
        {
          "label": "HOOK",
          "startOffset": 0,
          "endOffset": 3.0,
          "speakerFocus": "auto",
          "cameraMotion": "punch-in",
          "transition": "hard-cut",
          "showGraphic": true,
          "graphicType": "hook-headline",
          "graphicText": "WHY MOST FAIL EARLY",
          "sfx": "subtle-whoosh",
          "what": "Opener headline + tight active-speaker center punch-in",
          "how": "Auto-centers active speaker at 108% scale; title fades cleanly at 2.8s",
          "why": "Grabs attention immediately with zero visual clutter"
        },
        {
          "label": "REACTION / SWITCH",
          "startOffset": 3.0,
          "endOffset": 11.5,
          "speakerFocus": "guest-right",
          "cameraMotion": "clean-cut",
          "transition": "whip-pan",
          "showGraphic": false,
          "graphicType": "none",
          "graphicText": "",
          "sfx": "soft-pop",
          "what": "Cuts cleanly to second speaker centered in 9:16",
          "how": "Smooth horizontal pan onto guest + crisp lower-third subtitles",
          "why": "Creates real 2-camera podcast energy from a single wide YouTube video"
        },
        {
          "label": "KEY BEAT",
          "startOffset": 11.5,
          "endOffset": 19.0,
          "speakerFocus": "host-left",
          "cameraMotion": "slow-zoom",
          "transition": "smooth-zoom",
          "showGraphic": true,
          "graphicType": "editorial-stat",
          "graphicText": "1 MINDSET SHIFT",
          "sfx": "riser",
          "what": "Returns to host + single minimal editorial insight pill",
          "how": "1px blue-bordered glass pill appears for 2.6s then exits",
          "why": "Attention reset right before the final payoff"
        },
        {
          "label": "PAYOFF",
          "startOffset": 19.0,
          "endOffset": 26.5,
          "speakerFocus": "auto",
          "cameraMotion": "punch-in",
          "transition": "flash-cut",
          "showGraphic": false,
          "graphicType": "none",
          "graphicText": "",
          "sfx": "impact-hit",
          "what": "Final punchline / laugh / viral takeaway",
          "how": "Low-end impact hit + tight 109% push-in on final sentence",
          "why": "Drives shares, saves, and repeat views"
        }
      ]
    }
  ]
}`;

export async function transcribeChunksWithGroq({ chunks, groqKey, useVercelApi, onProgress }) {
  const results = new Array(chunks.length);
  let completed = 0;
  const CONCURRENCY = 3;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < chunks.length) {
      const i = nextIdx++;
      const chunk = chunks[i];
      const form = new FormData();
      form.append('file', chunk.blob, chunk.filename || `chunk_${i}.wav`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');

      let res;
      if (useVercelApi) {
        if (groqKey) form.append('apiKey', groqKey);
        res = await fetch('/api/transcribe', { method: 'POST', body: form });
      } else {
        res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${groqKey}` },
          body: form,
        });
      }

      if (!res.ok) {
        throw new Error(`Chunk ${i + 1} transcription failed: ${(await res.text()).slice(0, 180)}`);
      }

      results[i] = { data: await res.json(), offset: chunk.startSec || 0, endFallback: chunk.endSec };
      completed++;
      onProgress(
        Math.round((completed / chunks.length) * 100),
        `Fast parallel transcription: ${completed}/${chunks.length} chunks (${formatTimecode(chunk.endSec)})`
      );
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, () => worker()));

  const allSegments = [];
  for (const item of results) {
    if (!item) continue;
    const { data, offset, endFallback } = item;
    if (Array.isArray(data.segments) && data.segments.length > 0) {
      const words = Array.isArray(data.words) ? data.words : [];
      for (const seg of data.segments) {
        const sStart = (seg.start || 0) + offset;
        const sEnd = (seg.end || seg.start + 2) + offset;
        const segWords = words
          .filter((w) => w.start + offset >= sStart - 0.15 && w.end + offset <= sEnd + 0.15)
          .map((w) => ({ word: (w.word || '').trim(), start: w.start + offset, end: w.end + offset }))
          .filter((w) => w.word);

        allSegments.push({
          start: sStart,
          end: sEnd,
          text: (seg.text || '').trim(),
          words: segWords.length ? segWords : interpolateWords(seg.text || '', sStart, sEnd),
        });
      }
    } else if (data.text) {
      allSegments.push({
        start: offset,
        end: endFallback || offset + 30,
        text: data.text.trim(),
        words: interpolateWords(data.text.trim(), offset, endFallback || offset + 30),
      });
    }
  }

  return allSegments;
}

export function buildCompactTranscript(segments, maxChars = 115000) {
  const lines = segments.map((s) => `[${s.start.toFixed(1)}s-${s.end.toFixed(1)}s] ${s.text}`);
  const joined = lines.join('\n');
  if (joined.length <= maxChars) return joined;
  const step = Math.ceil(lines.length / 1900);
  return lines.filter((_, idx) => idx % step === 0).join('\n').slice(0, maxChars);
}

export async function analyzePodcastForViralReels({
  segments,
  provider,
  apiKey,
  useVercelApi,
  durationSec,
  preferredTemplate = 'auto-unique',
  onProgress = () => {},
}) {
  if (!segments || segments.length === 0) {
    throw new Error('No transcript segments available to analyze.');
  }

  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    onProgress(55, 'Understanding full podcast tone & curating 5 unique 20–30s viral angles...');
    const result = runLocalCuriosityAnalyzer(segments, durationSec, preferredTemplate);
    onProgress(100, `Curated ${result.reels.length} unique reels across the full episode.`);
    return result;
  }

  const compactTranscript = buildCompactTranscript(segments);
  onProgress(30, `Deep-analyzing full podcast tone & viral arcs with ${provider.toUpperCase()}...`);
  let rawJsonText = '';

  if (useVercelApi) {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, apiKey, transcript: compactTranscript, prompt: VIRAL_STORYBOARD_PROMPT }),
    });
    if (!res.ok) throw new Error(`Server analysis failed: ${(await res.text()).slice(0, 180)}`);
    const payload = await res.json();
    rawJsonText = typeof payload.result === 'string' ? payload.result : JSON.stringify(payload);
  } else if (provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${VIRAL_STORYBOARD_PROMPT}\n\nTRANSCRIPT:\n${compactTranscript}` }] }],
        generationConfig: { temperature: 0.5, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini error: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (provider === 'groq') {
    const callGroq = async (model) =>
      fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature: 0.45,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: VIRAL_STORYBOARD_PROMPT },
            { role: 'user', content: `TRANSCRIPT:\n${compactTranscript}` },
          ],
        }),
      });

    let res = await callGroq('openai/gpt-oss-120b');
    if (!res.ok) {
      res = await callGroq('llama-3.3-70b-versatile');
    }
    if (!res.ok) throw new Error(`Groq error: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    rawJsonText = data?.choices?.[0]?.message?.content || '';
  } else if (provider === 'claude') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: 'claude-3-7-sonnet-latest',
        max_tokens: 4096,
        messages: [{ role: 'user', content: `${VIRAL_STORYBOARD_PROMPT}\n\nTRANSCRIPT:\n${compactTranscript}` }],
      }),
    });
    if (!res.ok) throw new Error(`Claude error: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    rawJsonText = data?.content?.[0]?.text || '';
  }

  onProgress(85, 'Applying unique Pinterest templates, speaker switching & SFX...');
  const parsed = parseAiPayload(rawJsonText);
  const reels = hydrateReelsWithWords(parsed.reels, segments, preferredTemplate);
  onProgress(100, `Ready! ${reels.length} unique clips curated.`);
  return { podcastTone: parsed.podcastTone, reels };
}

function parseAiPayload(rawText) {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const obj = JSON.parse(cleaned);
  if (!Array.isArray(obj.reels) || obj.reels.length === 0) throw new Error('AI returned no clips.');
  return {
    podcastTone: obj.podcastTone || {
      tone: 'High-Retention Conversational Podcast',
      pacing: 'Dynamic 2-Speaker Dialogue',
      summary: 'Curated 5 distinct 20–30s arcs across the full episode.',
    },
    reels: obj.reels.slice(0, 5),
  };
}

export function extractWordsForRange(segments, startSec, endSec) {
  const clipSegments = (segments || []).filter((s) => s.end >= startSec && s.start <= endSec);
  const words = [];
  for (const seg of clipSegments) {
    const segWords = seg.words?.length ? seg.words : interpolateWords(seg.text, seg.start, seg.end);
    for (const w of segWords) {
      if (w.end >= startSec - 0.1 && w.start <= endSec + 0.1) {
        words.push({
          word: w.word,
          start: Math.max(0, w.start - startSec),
          end: Math.max(0.08, w.end - startSec),
        });
      }
    }
  }
  return words;
}

export function hydrateReelsWithWords(reels, segments, preferredTemplate = 'auto-unique') {
  return reels.slice(0, 5).map((reel, idx) => {
    const startSec = Math.max(0, Number(reel.startSec) || 0);
    const rawEnd = Number(reel.endSec) || startSec + 26;
    const endSec = Math.max(startSec + 16, Math.min(startSec + 34, rawEnd));
    const duration = endSec - startSec;
    const words = extractWordsForRange(segments, startSec, endSec);

    // Ensure every clip gets a unique Pinterest template when set to 'auto-unique'
    const fallbackTpl = PINTEREST_TEMPLATES[idx % PINTEREST_TEMPLATES.length];
    const tplId =
      preferredTemplate && preferredTemplate !== 'auto-unique'
        ? preferredTemplate
        : reel.templateId && PINTEREST_TEMPLATES.some((t) => t.id === reel.templateId)
        ? reel.templateId
        : fallbackTpl.id;
    const tpl = PINTEREST_TEMPLATES.find((t) => t.id === tplId) || fallbackTpl;

    const scenes =
      Array.isArray(reel.scenes) && reel.scenes.length > 0
        ? reel.scenes.map((s, sIdx) => ({
            ...s,
            speakerFocus: s.speakerFocus || (sIdx % 2 === 0 ? 'auto' : sIdx === 1 ? 'guest-right' : 'host-left'),
            transition: s.transition || (sIdx === 0 ? 'hard-cut' : sIdx === 1 ? 'whip-pan' : 'smooth-zoom'),
            showGraphic: s.showGraphic !== undefined ? Boolean(s.showGraphic) : s.graphicType !== 'none',
          }))
        : buildEditorialStoryboard(duration, reel.hookOverlay || reel.title, reel.category || 'Curiosity Hook');

    return {
      id: reel.id || `reel-${idx + 1}`,
      title: reel.title || `Podcast Clip #${idx + 1}`,
      hookOverlay: (reel.hookOverlay || reel.title || 'THE TRUTH NOBODY SAYS').toUpperCase(),
      category: reel.category || 'Curiosity Hook',
      templateId: tpl.id,
      cropMode: tpl.cropMode,
      captionStyle: tpl.captionStyle,
      hookStyle: tpl.hookStyle,
      accentColor: '#3B82F6',
      hostLeftPan: -56,
      guestRightPan: 56,
      problemSolved: reel.problemSolved || 'Delivers a sharp, practical perspective shift in under 30 seconds.',
      whySelected: reel.whySelected || 'Selected from across the full episode for strong hook and retention payoff.',
      viralScore: Math.min(99, Math.max(84, Number(reel.viralScore) || 95 - idx)),
      startSec,
      endSec,
      duration,
      seo: reel.seo || {
        reelTitle: `${reel.title} | Podcast Clip`,
        caption: `${reel.hookOverlay}\n\nSave this 25-second breakdown & comment your thoughts below 👇`,
        hashtags: '#podcastclips #mindset #growth #reelsinstagram #viralreels',
      },
      scenes,
      words,
      selected: true,
    };
  });
}

export function buildEditorialStoryboard(duration, hookText, category) {
  const b1 = Number(Math.min(3.0, duration * 0.14).toFixed(1));
  const b2 = Number((duration * 0.44).toFixed(1));
  const b3 = Number((duration * 0.74).toFixed(1));
  const end = Number(duration.toFixed(1));

  return [
    {
      label: 'HOOK',
      startOffset: 0,
      endOffset: b1,
      speakerFocus: 'host-left',
      cameraMotion: 'punch-in',
      transition: 'hard-cut',
      showGraphic: true,
      graphicType: 'hook-headline',
      graphicText: hookText.split(/\s+/).slice(0, 6).join(' '),
      sfx: 'subtle-whoosh',
      what: 'Host centered in 9:16 + clean 2-line hook title + 108% punch-in',
      how: 'Auto-crops left speaker to center; hook fades smoothly at 2.8s',
      why: 'Stops scroll instantly without AI neon clutter',
    },
    {
      label: 'SPEAKER SWITCH',
      startOffset: b1,
      endOffset: b2,
      speakerFocus: 'guest-right',
      cameraMotion: 'clean-cut',
      transition: 'whip-pan',
      showGraphic: false,
      graphicType: 'none',
      graphicText: '',
      sfx: 'soft-pop',
      what: 'Whip-pan / cut to second speaker centered in 9:16',
      how: 'Pans cleanly onto right speaker with crisp lower-third captions',
      why: 'Gives dynamic 2-camera podcast rhythm from one YouTube video',
    },
    {
      label: 'KEY INSIGHT',
      startOffset: b2,
      endOffset: b3,
      speakerFocus: 'auto',
      cameraMotion: 'slow-zoom',
      transition: 'smooth-zoom',
      showGraphic: true,
      graphicType: 'editorial-stat',
      graphicText: category === 'Humor / Laugh' ? 'WAIT FOR THIS...' : 'CORE TAKEAWAY',
      sfx: 'riser',
      what: 'Auto active-speaker tracking + single restrained blue glass callout',
      how: 'Shows 1 clean key-point badge for 2.6s then exits cleanly',
      why: 'Resets attention mid-reel without covering the speaker face',
    },
    {
      label: 'PAYOFF',
      startOffset: b3,
      endOffset: end,
      speakerFocus: 'auto',
      cameraMotion: 'punch-in',
      transition: 'flash-cut',
      showGraphic: false,
      graphicType: 'none',
      graphicText: '',
      sfx: 'impact-hit',
      what: 'Final punchline / solution + subtle bass impact hit',
      how: 'Smooth 1.00 -> 1.09 push-in ending cleanly on final sentence',
      why: 'Leaves a memorable punchline that boosts shares and saves',
    },
  ];
}

/**
 * Local Zero-API Full-Episode Tone & Multi-Zone 5-Clip Analyzer.
 * Divides the podcast into 5 timeline zones so clips come from the WHOLE episode, not just the start!
 */
export function runLocalCuriosityAnalyzer(segments, totalDuration = 0, preferredTemplate = 'auto-unique') {
  const fullText = segments.map((s) => s.text).join(' ');
  const tone = detectPodcastTone(fullText);

  const patterns = [
    { re: /\b(secret|nobody tells|truth is|actually|mistake|wrong|stop|never|lie|myth)\b/i, weight: 24, category: 'Contrarian Truth', problem: 'Breaks a widespread misconception with a sharp counter-intuitive truth.' },
    { re: /\b(how to|fix|solve|problem|struggling|stuck|reason why|rule|step|framework|money|focus|career)\b/i, weight: 21, category: 'Problem Solver', problem: 'Solves a real everyday pain point with a clear 25-second takeaway.' },
    { re: /\b(funny|laugh|crazy|insane|literally|bro|hilarious|accidentally|embarrassing|ego|haha)\b/i, weight: 20, category: 'Humor / Laugh', problem: 'High-relatability funny story engineered for comments & friend tags.' },
    { re: /\b(wait|imagine|what if|why do|have you ever|listen|99%|90%|million|crore|lakh)\b|\?/i, weight: 18, category: 'Curiosity Hook', problem: 'Creates an irresistible curiosity loop right from word one.' },
  ];

  const maxTime = totalDuration || segments[segments.length - 1]?.end || 3600;
  const zoneCount = 5;
  const zoneSize = maxTime / zoneCount;
  const picked = [];

  for (let z = 0; z < zoneCount; z++) {
    const zStart = z * zoneSize;
    const zEnd = (z + 1) * zoneSize;
    let zoneSegs = segments.filter((s) => s.start >= zStart && s.start < zEnd);
    if (!zoneSegs.length) zoneSegs = segments;

    let best = null;
    for (let i = 0; i < zoneSegs.length; i++) {
      const startSec = zoneSegs[i].start;
      const globalIdx = segments.indexOf(zoneSegs[i]);
      let endIdx = globalIdx;
      while (endIdx + 1 < segments.length && segments[endIdx + 1].end - startSec <= 28) {
        endIdx++;
      }
      const endSec = Math.min(startSec + 30, Math.max(startSec + 20, segments[endIdx].end));
      const windowText = segments.slice(globalIdx, endIdx + 1).map((s) => s.text).join(' ');
      const firstSentence = zoneSegs[i].text;

      let score = 76;
      let cat = 'Curiosity Hook';
      let prob = 'Captures a strong standalone insight from this chapter of the podcast.';

      for (const p of patterns) {
        if (p.re.test(firstSentence)) {
          score += p.weight;
          cat = p.category;
          prob = p.problem;
        } else if (p.re.test(windowText)) {
          score += Math.round(p.weight * 0.55);
        }
      }

      if (!best || score > best.score) {
        best = { startSec, endSec, score: Math.min(98, score), category: cat, problemSolved: prob, firstSentence };
      }
    }

    if (best && !picked.some((p) => Math.abs(p.startSec - best.startSec) < 8)) {
      picked.push(best);
    }
  }

  // Ensure 5 clips even if segments are sparse
  for (let i = 0; i < segments.length && picked.length < 5; i++) {
    const s = segments[i];
    if (!picked.some((p) => Math.abs(p.startSec - s.start) < 8)) {
      picked.push({
        startSec: s.start,
        endSec: Math.min(maxTime, Math.max(s.start + 22, s.end)),
        score: 86 - picked.length,
        category: 'Curiosity Hook',
        problemSolved: 'Standalone curiosity & retention highlight.',
        firstSentence: s.text,
      });
    }
  }

  const rawReels = picked.slice(0, 5).map((c, idx) => {
    const words = c.firstSentence.replace(/[^\w\s?']/g, '').split(/\s+/).filter(Boolean);
    const title = words.slice(0, 6).join(' ') || `Episode Highlight #${idx + 1}`;
    const hookOverlay = words.slice(0, 7).join(' ').toUpperCase() || 'NOBODY TALKS ABOUT THIS';
    const tpl = PINTEREST_TEMPLATES[idx % PINTEREST_TEMPLATES.length];

    return {
      id: `reel-${idx + 1}`,
      title,
      hookOverlay,
      category: c.category,
      templateId: tpl.id,
      problemSolved: c.problemSolved,
      whySelected: `Extracted from timeline zone #${idx + 1} (${formatTimecode(c.startSec)}) matching podcast tone "${tone.tone}".`,
      viralScore: c.score,
      startSec: Number(c.startSec.toFixed(2)),
      endSec: Number(c.endSec.toFixed(2)),
      seo: {
        reelTitle: `${title} | Podcast Insight`,
        caption: `${c.firstSentence.slice(0, 115)}...\n\nSave this & tag a friend who needs to hear it! 👇`,
        hashtags: '#podcastclips #reels #mindset #growth #rajshamani #viralreels',
      },
    };
  });

  return {
    podcastTone: tone,
    reels: hydrateReelsWithWords(rawReels, segments, preferredTemplate),
  };
}

function detectPodcastTone(fullText) {
  if (/\b(funny|laugh|haha|bro|crazy|ego|comedy|joke)\b/i.test(fullText) && /\b(business|money|views|growth|secret)\b/i.test(fullText)) {
    return {
      tone: 'Candid Storytelling, Humor & Practical Growth',
      pacing: 'High-energy conversational switch between Host & Guest',
      summary: 'Blends relatable humor with sharp creator/business truths — ideal for split-screen reactions & active speaker punch-ins.',
    };
  }
  if (/\b(money|startup|business|revenue|career|invest|market|sales)\b/i.test(fullText)) {
    return {
      tone: 'Tactical Business & Mindset Masterclass',
      pacing: 'Crisp insight-driven Q&A',
      summary: 'High-authority tactical breakdown — works best with clean DOAC mattes, active speaker zoom cuts & restrained stat callouts.',
    };
  }
  return {
    tone: 'Deep Conversational Podcast & Curiosity Hooks',
    pacing: 'Natural 2-person podcast dialogue',
    summary: 'Balanced mix of curiosity gaps, problem-solving insights, and authentic emotional moments.',
  };
}

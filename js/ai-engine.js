/**
 * Editorial Podcast Clip, SEO & Restrained Storyboard AI Engine
 * Modeled on Raj Shamani / Diary of a CEO (DOAC) short-form retention editing:
 * - Extracts EXACTLY 5 high-reach 20-35s clips (Curiosity, Problem-Solving, Humor, Deep Truth)
 * - Generates Instagram / Facebook / TikTok SEO (Viral Title, Caption, Hashtags)
 * - Builds restrained, cinema-grade Storyboards (what, how, why) — NEVER spams motion graphics!
 */

import { formatTimecode, interpolateWords } from './audio-processor.js';

export const VIRAL_STORYBOARD_PROMPT = `You are a senior short-form podcast video editor & retention strategist (Diary of a CEO / Raj Shamani Figuring Out style).
Analyze this 1-to-3 hour podcast transcript and extract EXACTLY 5 standalone vertical Reels (EACH MUST BE 20 TO 34 SECONDS LONG — punchy, zero fluff, ready for Instagram Reels, Facebook Reels, and TikTok).

CLIP SELECTION CRITERIA:
1. "In Medias Res" Opening: Start directly on the sharpest hook, bold claim, problem, or funny line — NEVER start with greetings or slow setups.
2. Diversity across the 5 clips: Aim for a mix of Curiosity Hook, Problem Solver (actionable value), Humor/Relatable Laugh, and Contrarian Truth.
3. Restrained Motion Graphics Philosophy: Real premium editors DO NOT spam motion graphics on every second. Place ONLY 1 to 2 clean, intentional graphic overlays per 25s clip (plus clean hook opener) so it feels human-edited, NOT AI-generated.

Return STRICT JSON ONLY (no markdown fences) matching this exact schema:
{
  "reels": [
    {
      "id": "reel-1",
      "title": "Punchy Editorial Title (4-7 words)",
      "hookOverlay": "CLEAN 2-LINE HOOK TEXT (MAX 7 WORDS)",
      "category": "Curiosity Hook | Problem Solver | Humor / Laugh | Contrarian Truth",
      "problemSolved": "Specific problem or mindset shift this 25s clip solves for viewers",
      "whySelected": "Why this exact moment drives high shares, saves, and watch-time",
      "viralScore": 96,
      "startSec": 120.0,
      "endSec": 146.5,
      "seo": {
        "reelTitle": "SEO-optimized Instagram/Facebook Reel title",
        "caption": "2-line engaging IG/FB caption with a question CTA to boost comments",
        "hashtags": "#podcastclips #mindset #rajshamani #selfgrowth #reelsindia"
      },
      "scenes": [
        {
          "label": "HOOK",
          "startOffset": 0,
          "endOffset": 3.0,
          "cameraMotion": "punch-in",
          "showGraphic": true,
          "graphicType": "hook-headline",
          "graphicText": "WHY 90% STAY STUCK",
          "sfx": "subtle-whoosh",
          "what": "Clean editorial opener headline + tight 107% punch-in on first word",
          "how": "2-line minimal typography card fades cleanly after 2.8s",
          "why": "Stops the scroll immediately without looking cluttered or AI-made"
        },
        {
          "label": "SETUP",
          "startOffset": 3.0,
          "endOffset": 11.5,
          "cameraMotion": "clean-cut",
          "showGraphic": false,
          "graphicType": "none",
          "graphicText": "",
          "sfx": "none",
          "what": "Pure speaker delivery with clean lower-third editorial subtitles",
          "how": "Remove graphics completely so viewer connects with facial expression",
          "why": "Restraint makes the edit feel human, premium, and trustworthy"
        },
        {
          "label": "KEY BEAT",
          "startOffset": 11.5,
          "endOffset": 19.0,
          "cameraMotion": "slow-zoom",
          "showGraphic": true,
          "graphicType": "editorial-stat",
          "graphicText": "1 RULE CHANGED IT ALL",
          "sfx": "soft-pop",
          "what": "One sleek minimal lower-upper callout pill highlighting the core insight",
          "how": "1px border obsidian-blue glass pill slides in for 2.6s then exits",
          "why": "Resets attention at the midpoint and reinforces the core takeaway"
        },
        {
          "label": "PAYOFF",
          "startOffset": 19.0,
          "endOffset": 26.5,
          "cameraMotion": "punch-in",
          "showGraphic": false,
          "graphicType": "none",
          "graphicText": "",
          "sfx": "impact-hit",
          "what": "Tighter crop on final punchline / laugh / twist",
          "how": "Subtle scale 1.0 -> 1.09 push-in ending cleanly on payoff word",
          "why": "Leaves an emotional/curiosity impression that drives saves & shares"
        }
      ]
    }
  ]
}`;

/**
 * Parallelized 3x concurrent Groq Whisper transcription for fast 2-3 hr podcasts.
 */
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
        const errText = await res.text();
        throw new Error(`Chunk ${i + 1} transcription failed: ${errText.slice(0, 180)}`);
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
  onProgress = () => {},
}) {
  if (!segments || segments.length === 0) {
    throw new Error('No transcript segments available to analyze.');
  }

  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    onProgress(55, 'Analyzing entire podcast for top 5 (20-30s) Curiosity & Problem-Solving reels...');
    const reels = runLocalCuriosityAnalyzer(segments, durationSec);
    onProgress(100, `Curated ${reels.length} editorial reels with SEO & restrained storyboards.`);
    return reels;
  }

  const compactTranscript = buildCompactTranscript(segments);
  onProgress(30, `Deep-scanning podcast with ${provider.toUpperCase()} for top 5 viral clips...`);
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
        generationConfig: { temperature: 0.45, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini error: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (provider === 'groq') {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: VIRAL_STORYBOARD_PROMPT },
          { role: 'user', content: `TRANSCRIPT:\n${compactTranscript}` },
        ],
      }),
    });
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

  onProgress(85, 'Building editorial storyboards, captions & SEO kits...');
  const parsed = parseAiReelsJson(rawJsonText);
  const enriched = hydrateReelsWithWords(parsed, segments);
  onProgress(100, `Ready! Extracted ${enriched.length} editorial clips.`);
  return enriched;
}

function parseAiReelsJson(rawText) {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const obj = JSON.parse(cleaned);
  if (!Array.isArray(obj.reels) || obj.reels.length === 0) throw new Error('AI returned no clips.');
  return obj.reels.slice(0, 5);
}

/**
 * Re-extract exact word timings for a reel whenever trim start/end changes.
 */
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

export function hydrateReelsWithWords(reels, segments) {
  return reels.slice(0, 5).map((reel, idx) => {
    const startSec = Math.max(0, Number(reel.startSec) || 0);
    // Target crisp 20-35s editorial window
    const rawEnd = Number(reel.endSec) || startSec + 26;
    const endSec = Math.max(startSec + 14, Math.min(startSec + 40, rawEnd));
    const duration = endSec - startSec;
    const words = extractWordsForRange(segments, startSec, endSec);

    const scenes =
      Array.isArray(reel.scenes) && reel.scenes.length > 0
        ? reel.scenes.map((s) => ({
            ...s,
            showGraphic: s.showGraphic !== undefined ? Boolean(s.showGraphic) : s.graphicType !== 'none',
          }))
        : buildEditorialStoryboard(duration, reel.hookOverlay || reel.title, reel.category || 'Curiosity Hook');

    return {
      id: reel.id || `reel-${idx + 1}`,
      title: reel.title || `Editorial Clip #${idx + 1}`,
      hookOverlay: (reel.hookOverlay || reel.title || 'THE TRUTH NOBODY SAYS').toUpperCase(),
      category: reel.category || 'Curiosity Hook',
      problemSolved: reel.problemSolved || 'Breaks a common myth and gives a clear mental framework.',
      whySelected: reel.whySelected || 'Starts mid-thought with an open loop and delivers a sharp 25s payoff.',
      viralScore: Math.min(99, Math.max(82, Number(reel.viralScore) || 95 - idx * 2)),
      startSec,
      endSec,
      duration,
      preset: idx % 2 === 0 ? 'shamani-clean' : 'doac-cinema',
      captionStyle: 'editorial-blue',
      accentColor: '#3B82F6',
      panX: 0, // -100 (left speaker) to +100 (right speaker)
      seo: reel.seo || {
        reelTitle: `${reel.title} | Podcast Breakdown`,
        caption: `${reel.hookOverlay}\n\nSave this 25-second insight if you needed to hear it today. Agree or disagree? 👇`,
        hashtags: '#podcastclips #mindset #growth #reelsinstagram #viralreels #podcast',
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
      cameraMotion: 'punch-in',
      showGraphic: true,
      graphicType: 'hook-headline',
      graphicText: hookText.split(/\s+/).slice(0, 6).join(' '),
      sfx: 'subtle-whoosh',
      what: 'Minimal editorial headline + 107% punch-in on first syllable',
      how: 'Clean dark-slate title fades out smoothly at 2.8s so face stays clear',
      why: 'Stops scroll in first 2 seconds without AI neon clutter',
    },
    {
      label: 'PURE DELIVERY',
      startOffset: b1,
      endOffset: b2,
      cameraMotion: 'clean-cut',
      showGraphic: false,
      graphicType: 'none',
      graphicText: '',
      sfx: 'none',
      what: 'Zero extra overlays — clean speaker framing & editorial subtitles',
      how: 'Medium shot breathing room with 2–3 word lower-third captions',
      why: 'Human pacing builds trust; avoiding graphic spam keeps it cinematic',
    },
    {
      label: 'KEY INSIGHT',
      startOffset: b2,
      endOffset: b3,
      cameraMotion: 'slow-zoom',
      showGraphic: true,
      graphicType: 'editorial-stat',
      graphicText: category === 'Humor / Laugh' ? 'WAIT FOR IT...' : 'CORE TAKEAWAY',
      sfx: 'soft-pop',
      what: 'Single subtle editorial glass pill for 2.6s on core realization',
      how: '1px blue-accent pill glides in smoothly and exits before payoff',
      why: 'Resets viewer attention mid-clip right before the conclusion',
    },
    {
      label: 'PAYOFF',
      startOffset: b3,
      endOffset: end,
      cameraMotion: 'punch-in',
      showGraphic: false,
      graphicType: 'none',
      graphicText: '',
      sfx: 'impact-hit',
      what: 'Tight framing cut on punchline / solution',
      how: 'Subtle 1.00 -> 1.08 push-in ending cleanly on final word',
      why: 'Strong emotional/value finish increases saves, comments, and shares',
    },
  ];
}

/**
 * Local Zero-API Analyzer tuned for 20-32s high-reach podcast clips.
 */
export function runLocalCuriosityAnalyzer(segments) {
  const patterns = [
    { re: /\b(secret|nobody tells|truth is|actually|mistake|wrong|stop|never|lie|myth)\b/i, weight: 24, category: 'Contrarian Truth', problem: 'Exposes a hidden trap most people fall into without noticing.' },
    { re: /\b(how to|fix|solve|problem|struggling|stuck|reason why|rule|step|framework|money|focus|career)\b/i, weight: 20, category: 'Problem Solver', problem: 'Gives a practical 25-second mental shift to fix a real everyday problem.' },
    { re: /\b(funny|laugh|crazy|insane|literally|bro|hilarious|accidentally|embarrassing|wtf|haha)\b/i, weight: 19, category: 'Humor / Laugh', problem: 'High-relatability story & comedic timing built for shares and tags.' },
    { re: /\b(wait|imagine|what if|why do|have you ever|listen|99%|90%|million|crore|lakh)\b|\?/i, weight: 18, category: 'Curiosity Hook', problem: 'Opens an irresistible curiosity loop in the first 3 seconds.' },
  ];

  const candidates = [];
  for (let i = 0; i < segments.length; i++) {
    const startSec = segments[i].start;
    let endIdx = i;
    while (endIdx + 1 < segments.length && segments[endIdx + 1].end - startSec <= 30) {
      endIdx++;
    }
    const endSec = Math.min(startSec + 32, Math.max(startSec + 20, segments[endIdx].end));
    const windowText = segments.slice(i, endIdx + 1).map((s) => s.text).join(' ');
    const firstSentence = segments[i].text;

    let score = 74;
    let bestCat = 'Curiosity Hook';
    let bestProblem = 'Captures a punchy, high-retention podcast insight.';

    for (const p of patterns) {
      if (p.re.test(firstSentence)) {
        score += p.weight;
        bestCat = p.category;
        bestProblem = p.problem;
      } else if (p.re.test(windowText)) {
        score += Math.round(p.weight * 0.55);
      }
    }

    const dur = endSec - startSec;
    if (dur >= 20 && dur <= 32) score += 7;

    candidates.push({
      startSec,
      endSec,
      score: Math.min(98, score),
      category: bestCat,
      problemSolved: bestProblem,
      firstSentence,
      windowText,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of candidates) {
    const overlaps = picked.some((p) => !(c.endSec <= p.startSec + 4 || c.startSec >= p.endSec - 4));
    if (!overlaps) {
      picked.push(c);
      if (picked.length === 5) break;
    }
  }

  // Fill up to 5 clips if transcript is short
  if (picked.length < 5 && segments.length >= 5) {
    const step = Math.max(1, Math.floor(segments.length / 5));
    for (let i = 0; i < segments.length && picked.length < 5; i += step) {
      const startSec = segments[i].start;
      const endSec = Math.min(segments[segments.length - 1].end, startSec + 26);
      if (!picked.some((p) => Math.abs(p.startSec - startSec) < 6)) {
        picked.push({
          startSec,
          endSec: Math.max(startSec + 18, endSec),
          score: 86 - picked.length,
          category: 'Curiosity Hook',
          problemSolved: 'Standalone high-retention takeaway.',
          firstSentence: segments[i].text,
          windowText: segments[i].text,
        });
      }
    }
  }

  const rawReels = picked.map((c, idx) => {
    const cleanWords = c.firstSentence.replace(/[^\w\s?']/g, '').split(/\s+/).filter(Boolean);
    const title = cleanWords.slice(0, 6).join(' ') || `Podcast Moment #${idx + 1}`;
    const hookOverlay = cleanWords.slice(0, 7).join(' ').toUpperCase() || 'NOBODY TELLS YOU THIS';

    return {
      id: `reel-${idx + 1}`,
      title,
      hookOverlay,
      category: c.category,
      problemSolved: c.problemSolved,
      whySelected: `Selected for its ${c.category.toLowerCase()} opener and crisp ${(c.endSec - c.startSec).toFixed(0)}s retention arc.`,
      viralScore: c.score,
      startSec: Number(c.startSec.toFixed(2)),
      endSec: Number(c.endSec.toFixed(2)),
      seo: {
        reelTitle: `${title} | Podcast Clip`,
        caption: `${c.firstSentence.slice(0, 110)}...\n\nSave this & share with someone who needs this perspective. What's your take? 👇`,
        hashtags: '#podcastclips #reels #mindset #growth #rajshamani #viral #podcast',
      },
    };
  });

  return hydrateReelsWithWords(rawReels, segments);
}

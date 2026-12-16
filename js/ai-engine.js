/**
 * AI Viral Hook, Curiosity-Gap & Motion-Graphics Storyboard Engine
 * Supports:
 * 1. Free Groq API (Whisper Large v3 Turbo + Llama 3.3 70B)
 * 2. Free Gemini API (Gemini 2.5 Flash / 2.0 Flash)
 * 3. Anthropic Claude API (if user provides key)
 * 4. Vercel Server Proxy (/api/transcribe & /api/analyze) when hosted on Vercel
 * 5. Built-in Zero-API Curiosity Heuristic Engine (always works offline/free)
 */

import { formatTimecode, interpolateWords } from './audio-processor.js';

export const VIRAL_STORYBOARD_PROMPT = `You are an elite short-form retention director (OpusClip / Hormozi / Iman Gadzhi style).
Analyze this podcast transcript (which may span up to 3 hours) and extract EXACTLY 6 to 7 standalone, high-retention vertical Reels (each 30 to 65 seconds long).

SELECTION RULES:
1. Prioritize CURIOSITY GAPS ("open loops" where the speaker says something counter-intuitive, controversial, shocking, or promises a hidden truth).
2. Every clip MUST start on a sharp hook sentence (first 3 seconds must stop the scroll).
3. Never start mid-sentence or cut off before the payoff/punchline.
4. Spread clips across different parts of the podcast if possible.

Return STRICT JSON ONLY (no markdown fences) matching this exact schema:
{
  "reels": [
    {
      "id": "reel-1",
      "title": "Short Punchy Title (4-7 words)",
      "hookOverlay": "3-SECOND SCROLL-STOPPING HOOK TEXT (ALL CAPS, MAX 8 WORDS)",
      "curiosityReason": "Why this triggers curiosity and watch-time (1 sentence)",
      "viralScore": 96,
      "curiosityScore": 94,
      "hookType": "Contrarian Truth | Secret Reveal | Mistake Warning | Pattern Interrupt",
      "startSec": 120.5,
      "endSec": 168.0,
      "captionStyle": "hormozi-pop",
      "accentColor": "#A855F7",
      "scenes": [
        {
          "label": "HOOK",
          "startOffset": 0,
          "endOffset": 3.5,
          "cameraMotion": "punch-in",
          "graphicType": "red-alert-badge",
          "graphicText": "STOP DOING THIS",
          "textAnimation": "slam-bounce",
          "sfx": "bass-drop",
          "directorNote": "Fast zoom 100% -> 118% on first word + hook banner slam"
        },
        {
          "label": "TENSION",
          "startOffset": 3.5,
          "endOffset": 18.0,
          "cameraMotion": "slow-zoom",
          "graphicType": "stat-counter",
          "graphicText": "90% FAIL HERE",
          "textAnimation": "hormozi-pop",
          "sfx": "whoosh-in",
          "directorNote": "Animated keyword highlights + top retention progress bar"
        },
        {
          "label": "INSIGHT",
          "startOffset": 18.0,
          "endOffset": 35.0,
          "cameraMotion": "split-focus",
          "graphicType": "broll-callout",
          "graphicText": "KEY SHIFT",
          "textAnimation": "karaoke-sweep",
          "sfx": "pop-click",
          "directorNote": "Floating glass callout card + kinetic underline on power words"
        },
        {
          "label": "PAYOFF",
          "startOffset": 35.0,
          "endOffset": 47.5,
          "cameraMotion": "shake-impact",
          "graphicType": "quote-card",
          "graphicText": "SAVE THIS CLIP",
          "textAnimation": "neon-underline",
          "sfx": "riser",
          "directorNote": "Punchy final takeaway card with loopable ending"
        }
      ]
    }
  ]
}`;

/**
 * Transcribe audio chunks via Groq Whisper (direct or /api/transcribe).
 */
export async function transcribeChunksWithGroq({ chunks, groqKey, useVercelApi, onProgress }) {
  const allSegments = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    onProgress(
      Math.round((i / chunks.length) * 100),
      `Transcribing chunk ${i + 1}/${chunks.length} (${formatTimecode(chunk.startSec)} – ${formatTimecode(chunk.endSec)})...`
    );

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
      throw new Error(`Transcription failed on chunk ${i + 1}: ${errText.slice(0, 220)}`);
    }

    const data = await res.json();
    const offset = chunk.startSec || 0;

    if (Array.isArray(data.segments) && data.segments.length > 0) {
      const words = Array.isArray(data.words) ? data.words : [];
      for (const seg of data.segments) {
        const sStart = (seg.start || 0) + offset;
        const sEnd = (seg.end || seg.start + 2) + offset;
        const segWords = words
          .filter((w) => (w.start + offset) >= sStart - 0.15 && (w.end + offset) <= sEnd + 0.15)
          .map((w) => ({
            word: (w.word || '').trim(),
            start: w.start + offset,
            end: w.end + offset,
          }))
          .filter((w) => w.word);

        allSegments.push({
          start: sStart,
          end: sEnd,
          text: (seg.text || '').trim(),
          words: segWords.length ? segWords : interpolateWords(seg.text || '', sStart, sEnd),
        });
      }
    } else if (data.text) {
      const sStart = offset;
      const sEnd = chunk.endSec || offset + 30;
      allSegments.push({
        start: sStart,
        end: sEnd,
        text: data.text.trim(),
        words: interpolateWords(data.text.trim(), sStart, sEnd),
      });
    }
  }

  onProgress(100, `Transcribed ${allSegments.length} segments successfully.`);
  return allSegments;
}

/**
 * Compact timestamped transcript string so even a 3-hour podcast fits cleanly in Gemini/Groq context.
 */
export function buildCompactTranscript(segments, maxChars = 110000) {
  const lines = segments.map((s) => `[${s.start.toFixed(1)}s-${s.end.toFixed(1)}s] ${s.text}`);
  const joined = lines.join('\n');
  if (joined.length <= maxChars) return joined;

  // Sample evenly across the 3-hour timeline preserving dense clusters
  const step = Math.ceil(lines.length / 1800);
  return lines.filter((_, idx) => idx % step === 0).join('\n').slice(0, maxChars);
}

/**
 * Analyze transcript using Gemini, Groq, Claude, Vercel API, or Local Curiosity Engine.
 */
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

  const compactTranscript = buildCompactTranscript(segments);

  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    onProgress(50, 'Running Zero-API Curiosity & Hook Analyzer...');
    const reels = runLocalCuriosityAnalyzer(segments, durationSec);
    onProgress(100, `Extracted ${reels.length} curiosity-driven reels.`);
    return reels;
  }

  onProgress(25, `Scanning transcript for curiosity gaps with ${provider.toUpperCase()}...`);
  let rawJsonText = '';

  if (useVercelApi) {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        apiKey,
        transcript: compactTranscript,
        prompt: VIRAL_STORYBOARD_PROMPT,
      }),
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(`Server analysis failed: ${msg.slice(0, 200)}`);
    }
    const payload = await res.json();
    rawJsonText = typeof payload.result === 'string' ? payload.result : JSON.stringify(payload);
  } else if (provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${VIRAL_STORYBOARD_PROMPT}\n\nTRANSCRIPT:\n${compactTranscript}` }],
          },
        ],
        generationConfig: {
          temperature: 0.5,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Gemini API error: ${err.slice(0, 200)}`);
    }
    const data = await res.json();
    rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (provider === 'groq') {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        temperature: 0.45,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: VIRAL_STORYBOARD_PROMPT },
          { role: 'user', content: `TRANSCRIPT:\n${compactTranscript}` },
        ],
      }),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Groq API error: ${err.slice(0, 200)}`);
    }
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
        messages: [
          {
            role: 'user',
            content: `${VIRAL_STORYBOARD_PROMPT}\n\nTRANSCRIPT:\n${compactTranscript}`,
          },
        ],
      }),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Claude API error: ${err.slice(0, 200)}`);
    }
    const data = await res.json();
    rawJsonText = data?.content?.[0]?.text || '';
  }

  onProgress(80, 'Building motion graphics timelines & word captions...');
  const parsed = parseAiReelsJson(rawJsonText);
  const enriched = hydrateReelsWithWords(parsed, segments);
  onProgress(100, `Generated ${enriched.length} storyboarded viral reels.`);
  return enriched;
}

function parseAiReelsJson(rawText) {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const obj = JSON.parse(cleaned);
  if (!Array.isArray(obj.reels) || obj.reels.length === 0) {
    throw new Error('AI returned no reels.');
  }
  return obj.reels.slice(0, 7);
}

/**
 * Attach exact word-level timings from transcript segments into each selected reel.
 */
export function hydrateReelsWithWords(reels, segments) {
  const palette = ['#A855F7', '#06B6D4', '#F43F5E', '#10B981', '#F59E0B', '#EC4899', '#6366F1'];

  return reels.map((reel, idx) => {
    const startSec = Number(reel.startSec) || 0;
    const endSec = Math.max(startSec + 12, Number(reel.endSec) || startSec + 38);
    const clipSegments = segments.filter((s) => s.end >= startSec && s.start <= endSec);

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

    const duration = endSec - startSec;
    const defaultScenes = buildDefaultStoryboardScenes(duration, reel.hookOverlay || reel.title);
    const scenes = Array.isArray(reel.scenes) && reel.scenes.length > 0 ? reel.scenes : defaultScenes;

    return {
      id: reel.id || `reel-${idx + 1}`,
      title: reel.title || `Viral Moment #${idx + 1}`,
      hookOverlay: (reel.hookOverlay || reel.title || 'WAIT FOR THIS...').toUpperCase(),
      curiosityReason: reel.curiosityReason || 'Strong open-loop hook with contrarian insight.',
      viralScore: Math.min(99, Math.max(78, Number(reel.viralScore) || 92 - idx)),
      curiosityScore: Math.min(99, Math.max(76, Number(reel.curiosityScore) || 94 - idx)),
      hookType: reel.hookType || 'Curiosity Gap',
      startSec,
      endSec,
      duration,
      captionStyle: reel.captionStyle || 'hormozi-pop',
      accentColor: reel.accentColor || palette[idx % palette.length],
      scenes,
      words,
      selected: true,
    };
  });
}

function buildDefaultStoryboardScenes(duration, hookText) {
  const s1 = Math.min(3.5, duration * 0.15);
  const s2 = duration * 0.45;
  const s3 = duration * 0.78;
  return [
    {
      label: 'HOOK',
      startOffset: 0,
      endOffset: Number(s1.toFixed(1)),
      cameraMotion: 'punch-in',
      graphicType: 'red-alert-badge',
      graphicText: hookText.split(' ').slice(0, 4).join(' '),
      textAnimation: 'slam-bounce',
      sfx: 'bass-drop',
      directorNote: 'Pattern-interrupt zoom 100% -> 118% with animated hook pill',
    },
    {
      label: 'TENSION',
      startOffset: Number(s1.toFixed(1)),
      endOffset: Number(s2.toFixed(1)),
      cameraMotion: 'slow-zoom',
      graphicType: 'stat-counter',
      graphicText: 'CURIOSITY LOOP',
      textAnimation: 'hormozi-pop',
      sfx: 'whoosh-in',
      directorNote: 'Build tension with word-by-word kinetic pop captions',
    },
    {
      label: 'INSIGHT',
      startOffset: Number(s2.toFixed(1)),
      endOffset: Number(s3.toFixed(1)),
      cameraMotion: 'split-focus',
      graphicType: 'broll-callout',
      graphicText: 'KEY BREAKDOWN',
      textAnimation: 'karaoke-sweep',
      sfx: 'pop-click',
      directorNote: 'Floating B-roll callout card + animated neon highlight',
    },
    {
      label: 'PAYOFF',
      startOffset: Number(s3.toFixed(1)),
      endOffset: Number(duration.toFixed(1)),
      cameraMotion: 'shake-impact',
      graphicType: 'quote-card',
      graphicText: 'SHARE THIS REEL',
      textAnimation: 'neon-underline',
      sfx: 'riser',
      directorNote: 'Final punchline card + loopable audio tail',
    },
  ];
}

/**
 * Local Zero-API Curiosity & Hook Scoring Engine.
 * Works immediately on any transcript or 3-hour SRT without paid keys.
 */
export function runLocalCuriosityAnalyzer(segments, totalDuration = 0) {
  const hookPatterns = [
    { re: /\b(secret|nobody tells|never told|truth is|actually|mistake|wrong|stop doing|why most|hidden|shocking|hack|viral|million|billion|rule|never)\b/i, weight: 22, type: 'Contrarian Truth' },
    { re: /\b(wait|listen|imagine|what if|how did|why do|have you ever|here is why|the reason|most people)\b/i, weight: 16, type: 'Curiosity Gap' },
    { re: /\?/, weight: 14, type: 'Open Question' },
    { re: /\b\d+%|\$\d+|\d+x|\b100\b|\b99\b/i, weight: 15, type: 'Data Hook' },
    { re: /\b(failed|broke|quit|changed my life|obsessed|insane|crazy|unbelievable|brutal)\b/i, weight: 14, type: 'Emotional Spike' },
  ];

  // Build candidate windows of 28-55 seconds across the entire podcast
  const candidates = [];
  for (let i = 0; i < segments.length; i++) {
    const startSec = segments[i].start;
    let endIdx = i;
    while (endIdx + 1 < segments.length && segments[endIdx + 1].end - startSec <= 48) {
      endIdx++;
    }
    const endSec = Math.max(startSec + 22, segments[endIdx].end);
    const windowText = segments.slice(i, endIdx + 1).map((s) => s.text).join(' ');
    const firstSentence = segments[i].text;

    let score = 70;
    let detectedType = 'Curiosity Gap';
    for (const p of hookPatterns) {
      if (p.re.test(firstSentence)) {
        score += p.weight;
        detectedType = p.type;
      } else if (p.re.test(windowText)) {
        score += Math.round(p.weight * 0.55);
      }
    }

    const wordCount = windowText.split(/\s+/).length;
    if (wordCount >= 55 && wordCount <= 165) score += 8;

    candidates.push({
      startSec,
      endSec,
      score: Math.min(98, score),
      hookType: detectedType,
      firstSentence,
      windowText,
    });
  }

  // Sort by score and pick 6-7 non-overlapping clips
  candidates.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of candidates) {
    const overlaps = picked.some((p) => !(c.endSec <= p.startSec + 4 || c.startSec >= p.endSec - 4));
    if (!overlaps) {
      picked.push(c);
      if (picked.length === 7) break;
    }
  }

  // Ensure at least 6 reels even for short demo transcripts
  if (picked.length < 6 && segments.length >= 6) {
    const step = Math.max(1, Math.floor(segments.length / 6));
    for (let i = 0; i < segments.length && picked.length < 6; i += step) {
      const startSec = segments[i].start;
      const endSec = Math.min(totalDuration || startSec + 35, startSec + 32);
      if (!picked.some((p) => Math.abs(p.startSec - startSec) < 8)) {
        picked.push({
          startSec,
          endSec,
          score: 84 - picked.length,
          hookType: 'Insight Clip',
          firstSentence: segments[i].text,
          windowText: segments[i].text,
        });
      }
    }
  }

  const rawReels = picked.map((c, idx) => {
    const hookWords = c.firstSentence.replace(/[^\w\s?']/g, '').split(/\s+/).slice(0, 7).join(' ').toUpperCase();
    return {
      id: `reel-${idx + 1}`,
      title: c.firstSentence.split(/\s+/).slice(0, 6).join(' ').replace(/[.,!?]+$/, '') || `Viral Clip ${idx + 1}`,
      hookOverlay: hookWords || 'NOBODY TALKS ABOUT THIS',
      curiosityReason: `Strong ${c.hookType.toLowerCase()} opening that creates an immediate open loop in the first 3 seconds.`,
      viralScore: c.score,
      curiosityScore: Math.min(99, c.score + 1),
      hookType: c.hookType,
      startSec: Number(c.startSec.toFixed(2)),
      endSec: Number(c.endSec.toFixed(2)),
      captionStyle: idx % 2 === 0 ? 'hormozi-pop' : 'neon-cyber',
    };
  });

  return hydrateReelsWithWords(rawReels, segments);
}

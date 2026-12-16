/**
 * Human-Level Podcast Editorial Psychology & Storyboard AI Engine
 * Trained on high-craft After Effects / Premiere Pro podcast editing (@yoons.work & @kreatize_):
 * 1. Analyzes the FULL 1-3 hr podcast tone before extracting 5 distinct 20-32s viral clips
 * 2. Strict Single-Active-Speaker 9:16 Centering (Host OR Guest — never both unless specified)
 * 3. Script-driven Storyboard deciding exact placement of Speaker Shots, Pexels B-Roll,
 *    iOS Viewer Mockups, Kinetic Metaphors, Bullet Cutouts & Sound Design SFX
 * 4. Extracts `emphasisWords[]` so subtitles highlight ONLY meaningful power words
 */

import { formatTimecode, interpolateWords } from './audio-processor.js';

export const VISUAL_MODES = [
  { id: 'speaker-only', label: 'Speaker Center Shot', desc: 'Clean single-speaker 9:16 crop (medium or tight close-up)' },
  { id: 'broll-cutaway', label: 'Pexels B-Roll Cutaway', desc: 'Contextual portrait video/image B-roll matching the script' },
  { id: 'ios-viewer', label: 'iOS Viewer Frame (@kreatize)', desc: 'Minimal iPhone Photos wrapper + serif keyword accent' },
  { id: 'ae-metaphor', label: 'AE Kinetic Metaphor (@yoons)', desc: 'Curved path / milestone motion graphic sequence' },
  { id: 'speaker-bullets', label: 'Masked Speaker + Bullets', desc: 'Circular speaker cutout + 3 animated takeaway bullets' },
];

export const VIRAL_STORYBOARD_PROMPT = `You are a world-class After Effects & Premiere Pro podcast reel editor (trained on @yoons.work, @kreatize_, Devin Jatho, and Diary of a CEO).
Read the ENTIRE 1-to-3 hour podcast transcript carefully:
1. Understand the overall PODCAST TONE and audience psychology.
2. Spread picks across the WHOLE episode (early, mid, climax, late insights) — NEVER cluster all clips at the beginning.
3. Extract EXACTLY 5 unique, standalone 20-to-32-second Reels with real viral potential for Instagram Reels, Facebook Reels, and TikTok.
4. SINGLE-SPEAKER 9:16 RULE: On talking-head beats, show ONLY the person speaking centered in 9:16 (alternate "host-left" vs "guest-right" vs "auto", with "medium" chest-up or "tight" close-up).
5. RESTRAINED VISUAL PSYCHOLOGY: DO NOT put motion graphics on the whole video! Place 1 Pexels B-roll cutaway OR 1 After-Effects style cutaway ONLY where the script genuinely calls for a visual metaphor or takeaway, keeping the rest clean speaker delivery.
6. SUBTITLE EMPHASIS: List 4-8 "emphasisWords" from the clip's script that deserve color/serif/hollow emphasis.

Return STRICT JSON ONLY (no markdown fences):
{
  "podcastTone": {
    "tone": "Candid Storytelling & Contrarian Strategy",
    "pacing": "High-retention conversational rhythm",
    "summary": "1-sentence summary of the full episode's tone and viral angle"
  },
  "reels": [
    {
      "id": "reel-1",
      "title": "Punchy Editorial Title (4-7 words)",
      "hookOverlay": "CLEAN 2-LINE HOOK (MAX 7 WORDS)",
      "category": "Curiosity Hook | Problem Solver | Humor / Laugh | Contrarian Truth",
      "problemSolved": "Specific problem or mindset shift this 25s clip solves",
      "whySelected": "Why this clip stands out across the full episode",
      "viralScore": 96,
      "startSec": 420.0,
      "endSec": 446.0,
      "emphasisWords": ["problem", "invisible", "million", "secret", "focus"],
      "seo": {
        "reelTitle": "SEO Viral Reel Title",
        "caption": "Engaging IG/FB/TikTok caption with question CTA",
        "hashtags": "#podcastclips #mindset #reels #viral #podcast"
      },
      "scenes": [
        {
          "label": "HOOK",
          "startOffset": 0,
          "endOffset": 3.5,
          "visualMode": "speaker-only",
          "speakerFocus": "auto",
          "cropTightness": "tight",
          "transition": "hard-cut",
          "sfx": "subtle-whoosh",
          "brollQuery": "",
          "displayKeyword": "",
          "bullets": [],
          "what": "Tight single-speaker close-up centered on active speaker",
          "how": "Starts mid-thought with clean editorial sans-serif opener",
          "why": "Builds immediate human eye-contact without AI clutter"
        },
        {
          "label": "CONTEXT B-ROLL",
          "startOffset": 3.5,
          "endOffset": 9.0,
          "visualMode": "broll-cutaway",
          "speakerFocus": "auto",
          "cropTightness": "medium",
          "transition": "whip-pan",
          "sfx": "camera-shutter",
          "brollQuery": "person working late night dark office",
          "displayKeyword": "Focus",
          "bullets": [],
          "what": "Moody Pexels B-roll illustrating the spoken scenario",
          "how": "2.5-5s portrait B-roll cutaway with subtle zoom & crisp subtitles",
          "why": "Visualizes the story so viewer stays hooked past the 4-second drop"
        },
        {
          "label": "AE KEY BEAT",
          "startOffset": 9.0,
          "endOffset": 17.5,
          "visualMode": "ae-metaphor",
          "speakerFocus": "guest-right",
          "cropTightness": "medium",
          "transition": "smooth-zoom",
          "sfx": "riser",
          "brollQuery": "",
          "displayKeyword": "Big Picture",
          "bullets": ["Cut distraction", "Master 1 skill", "Compound daily"],
          "what": "Clean After-Effects kinetic sequence illustrating the core concept",
          "how": "Curved milestone path / animated takeaway beat with RGB micro-split",
          "why": "Resets attention with craft-level motion design instead of generic popups"
        },
        {
          "label": "PAYOFF CLOSE",
          "startOffset": 17.5,
          "endOffset": 26.0,
          "visualMode": "speaker-only",
          "speakerFocus": "host-left",
          "cropTightness": "tight",
          "transition": "hard-cut",
          "sfx": "impact-hit",
          "brollQuery": "",
          "displayKeyword": "",
          "bullets": [],
          "what": "Returns to tight single-speaker close-up on the final punchline",
          "how": "Clean cut + subtle bass hit on payoff line with emphasized word highlight",
          "why": "Delivers an emotional/curious finish that drives saves & shares"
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
  onProgress = () => {},
}) {
  if (!segments || segments.length === 0) {
    throw new Error('No transcript segments available to analyze.');
  }

  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    onProgress(55, 'Analyzing full episode psychology, single-speaker cuts & script storyboards...');
    const result = runLocalCuriosityAnalyzer(segments, durationSec);
    onProgress(100, `Curated ${result.reels.length} unique edited clips.`);
    return result;
  }

  const compactTranscript = buildCompactTranscript(segments);
  onProgress(30, `Analyzing full podcast psychology & storyboarding 5 unique clips (${provider.toUpperCase()})...`);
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
    if (!res.ok) res = await callGroq('llama-3.3-70b-versatile');
    if (!res.ok) throw new Error(`Groq error: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    rawJsonText = data?.choices?.[0]?.message?.content || '';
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

  onProgress(85, 'Building script-synced subtitles, B-roll cues & AE beats...');
  const parsed = parseAiPayload(rawJsonText);
  const reels = hydrateReelsWithWords(parsed.reels, segments);
  onProgress(100, `Ready! ${reels.length} editorial clips built.`);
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
      pacing: 'Editorial 1-Speaker Active Cuts',
      summary: '5 distinct 20–32s stories extracted across the full episode.',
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

export function detectEmphasisWords(words = [], explicitList = []) {
  const set = new Set((explicitList || []).map((w) => w.toLowerCase().replace(/[^\w]/g, '')).filter(Boolean));
  if (set.size === 0) {
    const powerRegex = /^(\d+%?|\$?\d+[km]?|secret|truth|never|always|mistake|problem|money|focus|wrong|stop|million|crore|lakh|viral|mindset|goal|succeed|nothing|everything|first|only|why)$/i;
    for (const w of words) {
      const clean = w.word.toLowerCase().replace(/[^\w]/g, '');
      if (powerRegex.test(clean) || clean.length >= 8) {
        set.add(clean);
      }
    }
  }
  return Array.from(set).slice(0, 10);
}

export function hydrateReelsWithWords(reels, segments) {
  return reels.slice(0, 5).map((reel, idx) => {
    const startSec = Math.max(0, Number(reel.startSec) || 0);
    const rawEnd = Number(reel.endSec) || startSec + 25;
    const endSec = Math.max(startSec + 16, Math.min(startSec + 34, rawEnd));
    const duration = endSec - startSec;
    const words = extractWordsForRange(segments, startSec, endSec);
    const emphasisWords = detectEmphasisWords(words, reel.emphasisWords);

    const scenes =
      Array.isArray(reel.scenes) && reel.scenes.length > 0
        ? reel.scenes.map((s, sIdx) => ({
            ...s,
            visualMode: s.visualMode || 'speaker-only',
            speakerFocus: s.speakerFocus || (sIdx % 2 === 0 ? 'auto' : sIdx === 1 ? 'guest-right' : 'host-left'),
            cropTightness: s.cropTightness || (sIdx === 0 || sIdx === 3 ? 'tight' : 'medium'),
            transition: s.transition || (sIdx === 0 ? 'hard-cut' : 'whip-pan'),
            brollQuery: s.brollQuery || '',
            displayKeyword: s.displayKeyword || '',
            bullets: Array.isArray(s.bullets) ? s.bullets : [],
          }))
        : buildEditorialStoryboard(duration, reel.hookOverlay || reel.title, reel.category || 'Curiosity Hook', idx);

    return {
      id: reel.id || `reel-${idx + 1}`,
      title: reel.title || `Podcast Clip #${idx + 1}`,
      hookOverlay: (reel.hookOverlay || reel.title || 'THE TRUTH NOBODY SAYS').toUpperCase(),
      category: reel.category || 'Curiosity Hook',
      emphasisWords,
      accentColor: '#3B82F6',
      highlightColor: '#38BDF8',
      hostLeftPan: -56,
      guestRightPan: 56,
      problemSolved: reel.problemSolved || 'Solves a real mindset or practical problem in 25 seconds.',
      whySelected: reel.whySelected || 'Selected across the full podcast timeline for strong narrative payoff.',
      viralScore: Math.min(99, Math.max(85, Number(reel.viralScore) || 96 - idx)),
      startSec,
      endSec,
      duration,
      seo: reel.seo || {
        reelTitle: `${reel.title} | Podcast Breakdown`,
        caption: `${reel.hookOverlay}\n\nSave this & share with someone who needs to hear it 👇`,
        hashtags: '#podcastclips #mindset #growth #reelsinstagram #viralreels',
      },
      scenes,
      words,
      selected: true,
    };
  });
}

export function buildEditorialStoryboard(duration, hookText, category, variantIdx = 0) {
  const b1 = Number(Math.min(4.0, duration * 0.16).toFixed(1));
  const b2 = Number((duration * 0.44).toFixed(1));
  const b3 = Number((duration * 0.74).toFixed(1));
  const end = Number(duration.toFixed(1));

  // Vary the mid-clip craft sequence per reel so all 5 clips feel distinct & bespoke!
  const midModes = ['ae-metaphor', 'broll-cutaway', 'ios-viewer', 'speaker-bullets', 'broll-cutaway'];
  const midMode = midModes[variantIdx % midModes.length];

  const brollQueries = [
    'person working late night laptop',
    'city street night silhouette walking',
    'entrepreneur studio desk coffee',
    'creative studio editing desk',
    'sunrise city skyline cinematic',
  ];

  return [
    {
      label: 'HOOK (SPEAKER)',
      startOffset: 0,
      endOffset: b1,
      visualMode: 'speaker-only',
      speakerFocus: 'host-left',
      cropTightness: 'tight',
      transition: 'hard-cut',
      sfx: 'subtle-whoosh',
      brollQuery: '',
      displayKeyword: '',
      bullets: [],
      what: 'Tight single-speaker close-up centered on Host + clean editorial opener',
      how: 'Auto-crops left speaker to dead-center 9:16; no listener distraction',
      why: 'Immediate eye contact + sharp curiosity statement stops the scroll',
    },
    {
      label: 'VISUAL B-ROLL / CONTEXT',
      startOffset: b1,
      endOffset: b2,
      visualMode: midMode === 'broll-cutaway' ? 'broll-cutaway' : 'ios-viewer',
      speakerFocus: 'guest-right',
      cropTightness: 'medium',
      transition: 'whip-pan',
      sfx: 'camera-shutter',
      brollQuery: brollQueries[variantIdx % brollQueries.length],
      displayKeyword: category === 'Humor / Laugh' ? 'Plot Twist' : 'Big Picture',
      bullets: [],
      what: midMode === 'broll-cutaway' ? 'Pexels portrait B-roll cutaway matching spoken story' : 'iOS viewer wrapper + guest reaction centered cleanly',
      how: 'Transitions cleanly into contextual visual for ~5s with editorial subtitles',
      why: 'Resets viewer visual attention right before the 4-second drop-off point',
    },
    {
      label: 'AE MOTION / TAKEAWAY',
      startOffset: b2,
      endOffset: b3,
      visualMode: midMode === 'speaker-bullets' ? 'speaker-bullets' : 'ae-metaphor',
      speakerFocus: 'auto',
      cropTightness: 'medium',
      transition: 'smooth-zoom',
      sfx: 'riser',
      brollQuery: '',
      displayKeyword: hookText.split(/\s+/).slice(0, 2).join(' ') || 'Succeed',
      bullets: ['Stop guessing early', 'Focus on 1 bottleneck', 'Play the long game'],
      what: midMode === 'speaker-bullets' ? 'Masked speaker cutout + 3 animated takeaway bullets' : 'After-Effects style 3D milestone path / kinetic metaphor',
      how: 'Clean high-contrast typography + subtle RGB micro-split without AI clutter',
      why: 'Turns abstract advice into a memorable visual anchor people save & share',
    },
    {
      label: 'PAYOFF CLOSE',
      startOffset: b3,
      endOffset: end,
      visualMode: 'speaker-only',
      speakerFocus: 'auto',
      cropTightness: 'tight',
      transition: 'hard-cut',
      sfx: 'impact-hit',
      brollQuery: '',
      displayKeyword: '',
      bullets: [],
      what: 'Tight centered close-up on the active speaker delivering the final punchline',
      how: 'Low-end impact hit + emphasized power-word highlight in subtitles',
      why: 'Clean human emotional finish drives replays and comments',
    },
  ];
}

export function runLocalCuriosityAnalyzer(segments, totalDuration = 0) {
  const fullText = segments.map((s) => s.text).join(' ');
  const tone = detectPodcastTone(fullText);

  const patterns = [
    { re: /\b(secret|nobody tells|truth is|actually|mistake|wrong|stop|never|lie|myth)\b/i, weight: 24, category: 'Contrarian Truth', problem: 'Exposes a counter-intuitive truth that challenges common beliefs.' },
    { re: /\b(how to|fix|solve|problem|struggling|stuck|reason why|rule|step|framework|money|focus|career)\b/i, weight: 21, category: 'Problem Solver', problem: 'Gives a clear 25-second solution to a real audience bottleneck.' },
    { re: /\b(funny|laugh|crazy|insane|literally|bro|hilarious|accidentally|embarrassing|ego|haha)\b/i, weight: 20, category: 'Humor / Laugh', problem: 'Relatable comedic story engineered for friend tags and shares.' },
    { re: /\b(wait|imagine|what if|why do|have you ever|listen|99%|90%|million|crore|lakh)\b|\?/i, weight: 18, category: 'Curiosity Hook', problem: 'Opens a strong curiosity loop right from the first sentence.' },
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
      while (endIdx + 1 < segments.length && segments[endIdx + 1].end - startSec <= 27) endIdx++;
      const endSec = Math.min(startSec + 30, Math.max(startSec + 20, segments[endIdx].end));
      const windowText = segments.slice(globalIdx, endIdx + 1).map((s) => s.text).join(' ');
      const firstSentence = zoneSegs[i].text;

      let score = 76;
      let cat = 'Curiosity Hook';
      let prob = 'Strong standalone highlight extracted from this episode chapter.';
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
        best = { startSec, endSec, score: Math.min(98, score), category: cat, problemSolved: prob, firstSentence, windowText };
      }
    }
    if (best && !picked.some((p) => Math.abs(p.startSec - best.startSec) < 8)) picked.push(best);
  }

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
        windowText: s.text,
      });
    }
  }

  const rawReels = picked.slice(0, 5).map((c, idx) => {
    const words = c.firstSentence.replace(/[^\w\s?']/g, '').split(/\s+/).filter(Boolean);
    const title = words.slice(0, 6).join(' ') || `Episode Clip #${idx + 1}`;
    const hookOverlay = words.slice(0, 7).join(' ').toUpperCase() || 'NOBODY TALKS ABOUT THIS';
    const dur = c.endSec - c.startSec;

    return {
      id: `reel-${idx + 1}`,
      title,
      hookOverlay,
      category: c.category,
      problemSolved: c.problemSolved,
      whySelected: `Chapter #${idx + 1} (${formatTimecode(c.startSec)}) — matches "${tone.tone}" with bespoke AE pacing.`,
      viralScore: c.score,
      startSec: Number(c.startSec.toFixed(2)),
      endSec: Number(c.endSec.toFixed(2)),
      scenes: buildEditorialStoryboard(dur, hookOverlay, c.category, idx),
      seo: {
        reelTitle: `${title} | Podcast Clip`,
        caption: `${c.firstSentence.slice(0, 115)}...\n\nSave this & tag someone who needs to see it 👇`,
        hashtags: '#podcastclips #reels #mindset #growth #viralreels',
      },
    };
  });

  return { podcastTone: tone, reels: hydrateReelsWithWords(rawReels, segments) };
}

function detectPodcastTone(fullText) {
  if (/\b(funny|laugh|haha|bro|crazy|ego|comedy|joke)\b/i.test(fullText) && /\b(business|money|views|growth|secret)\b/i.test(fullText)) {
    return {
      tone: 'Candid Storytelling, Humor & Practical Growth',
      pacing: 'Active 1-Speaker Close-Ups + AE Metaphors',
      summary: 'Blends relatable humor with sharp lessons — uses tight speaker centering, Pexels cutaways & clean takeaway bullets.',
    };
  }
  if (/\b(money|startup|business|revenue|career|invest|market|sales)\b/i.test(fullText)) {
    return {
      tone: 'Tactical Business & Mindset Masterclass',
      pacing: 'Tight Documentary Cuts + B-Roll',
      summary: 'High-authority practical insights — pairs tight speaker close-ups with contextual B-roll and clean serif typography.',
    };
  }
  return {
    tone: 'Deep Conversational Podcast & Curiosity Hooks',
    pacing: 'Single-Speaker Focused Storytelling',
    summary: 'Balanced mix of curiosity gaps, problem-solving insights, and authentic emotional moments.',
  };
}

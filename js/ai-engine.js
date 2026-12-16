/**
 * 2-Pass Editorial Podcast Director AI Engine
 * - Supports English, Hindi (Devanagari), and Roman Urdu / Hinglish podcasts
 * - Pass 1: Scans full 1-3 hr podcast tone & selects 5 spread-out 20-32s viral scenes
 * - Pass 2: Dedicated per-clip Director analyzes exact word-by-word timestamps of each
 *   selected clip to align speaker turns, B-roll cutaways, original AE motion beats,
 *   millisecond SFX cues, and Romanized word-by-word highlighted captions!
 */

import { formatTimecode, interpolateWords } from './audio-processor.js';

export const VISUAL_MODES = [
  { id: 'speaker-only', label: 'Speaker Center Shot', desc: 'Clean single-speaker 9:16 crop (medium or tight close-up)' },
  { id: 'broll-cutaway', label: 'Pexels B-Roll Cutaway', desc: 'Contextual portrait B-roll matched to exact spoken phrase' },
  { id: 'cinema-quote-card', label: 'Cinema Quote Cutaway', desc: 'Original Black & Blue glass metaphor + RGB split emphasis' },
  { id: 'kinetic-data-arc', label: 'Kinetic Trajectory Arc', desc: 'Original 3D progress arc + milestone stat beat' },
  { id: 'speaker-takeaway', label: 'Masked Speaker + Points', desc: 'Circular speaker cutout + 3 animated takeaway points' },
];

export const PASS1_CURATION_PROMPT = `You are a senior podcast viral strategist & video editor.
Analyze the ENTIRE 1-to-3 hour podcast transcript (which may be in English, Hindi, Urdu, or Hinglish):
1. Understand the overall PODCAST TONE, conversation flow, and audience psychology.
2. Spread your picks across the WHOLE episode (early, middle, climax, late insights) — NEVER cluster all clips at the start.
3. Select EXACTLY 5 standalone, high-reach 20-to-32-second Reels for Instagram, Facebook, and TikTok (Curiosity Hooks, Problem Solvers, Humor/Laughs, Contrarian Truths).

Return STRICT JSON ONLY (no markdown fences):
{
  "podcastTone": {
    "tone": "Candid Storytelling & Practical Strategy",
    "pacing": "High-retention 2-speaker conversation",
    "summary": "1-sentence summary of the full episode's tone and viral angle"
  },
  "reels": [
    {
      "id": "reel-1",
      "title": "Punchy Editorial Title (4-7 words)",
      "hookOverlay": "CLEAN 2-LINE HOOK (MAX 7 WORDS)",
      "category": "Curiosity Hook | Problem Solver | Humor / Laugh | Contrarian Truth",
      "problemSolved": "Specific problem or curiosity this 25s clip answers",
      "whySelected": "Why this exact moment stands out across the full podcast",
      "viralScore": 96,
      "startSec": 420.0,
      "endSec": 446.0,
      "seo": {
        "reelTitle": "SEO Viral Reel Title",
        "caption": "Engaging IG/FB/TikTok caption with question CTA",
        "hashtags": "#podcastclips #mindset #reels #viral #podcast"
      }
    }
  ]
}`;

export function buildPass2DirectorPrompt(captionLanguage = 'roman') {
  const langRule =
    captionLanguage === 'roman'
      ? `LANGUAGE & SCRIPT RULE: Convert any Devanagari Hindi or Arabic Urdu words into clean, natural, viral ROMAN HINGLISH / ROMAN URDU (e.g., "Sabse badi galti yeh hoti hai bhai") while keeping English words in English. Every index "i" MUST match the original word timing 1:1.`
      : captionLanguage === 'english'
      ? `LANGUAGE & SCRIPT RULE: Keep clean English captions. Fix minor speech-to-text typos while preserving every word index "i".`
      : `LANGUAGE & SCRIPT RULE: Keep natural original script (Devanagari Hindi / English as spoken) while fixing minor typos for every word index "i".`;

  return `You are an elite After Effects & Premiere Pro Podcast Reel Director (inspired by clean editorial rhythm, never generic AI clutter).
You are given ONE selected 20-32 second podcast clip with EXACT indexed word timestamps [i @ seconds] "word".

YOUR TASK:
1. ${langRule}
2. Read the exact conversation flow: detect when Speaker 1 ("host-left") vs Speaker 2 ("guest-right") is speaking at exact word boundaries. Strictly show ONLY the speaking person centered in 9:16 on speaker shots!
3. Build 3 to 5 precision Storyboard Beats covering 0.0s to the end of the clip, locked to exact spoken timestamps:
   - Use "speaker-only" (medium or tight close-up) for most human delivery.
   - Place "broll-cutaway" (with a specific English Pexels "brollQuery") ONLY at the exact seconds where a visual story/scene is described.
   - Place at most ONE original graphic beat ("cinema-quote-card", "kinetic-data-arc", or "speaker-takeaway") at a high-impact realization moment.
4. Pick 4 to 8 "emphasisWords" (exact lowercase words from your normalizedWords) that carry emotional/curiosity weight.
5. Design exact timestamped "sfxCues" synced to transitions and punchlines ("subtle-whoosh", "camera-shutter", "soft-pop", "riser", "impact-hit").

Return STRICT JSON ONLY:
{
  "normalizedWords": [{"i": 0, "w": "Word"}],
  "emphasisWords": ["secret", "million", "focus"],
  "sfxCues": [
    {"at": 0.05, "type": "subtle-whoosh"},
    {"at": 6.40, "type": "camera-shutter"},
    {"at": 18.50, "type": "impact-hit"}
  ],
  "scenes": [
    {
      "label": "HOOK",
      "startOffset": 0,
      "endOffset": 4.2,
      "visualMode": "speaker-only",
      "speakerFocus": "host-left",
      "cropTightness": "tight",
      "transition": "hard-cut",
      "sfx": "subtle-whoosh",
      "brollQuery": "",
      "displayKeyword": "",
      "bullets": [],
      "what": "Tight single-speaker close-up on opening hook",
      "how": "Centers active speaker immediately at 115% scale",
      "why": "Locks viewer eye-contact in first 2 seconds"
    }
  ]
}`;
}

export async function transcribeChunksWithGroq({
  chunks,
  groqKey,
  useVercelApi,
  captionLanguage = 'roman',
  onProgress,
}) {
  const results = new Array(chunks.length);
  let completed = 0;
  const CONCURRENCY = 3;
  let nextIdx = 0;

  // Whisper continuation prompt trick to bias Hinglish/Roman Urdu output
  let whisperPrompt =
    'Yeh podcast ek casual baat-cheet hai jisme hum business, mindset, aur real life ke baare mein baat karte hain. Sabhi baatein Roman Hindi aur English mein hain, jaise bhai, yaar, matlab, kyunki, sabse bada secret.';
  let whisperLang = 'auto';

  if (captionLanguage === 'english') {
    whisperPrompt = "Welcome to the podcast. Today we're discussing practical business, mindset, and growth strategies.";
    whisperLang = 'en';
  } else if (captionLanguage === 'hindi') {
    whisperPrompt = 'नमस्ते दोस्तों, आज के पॉडकास्ट में हम बिजनेस, माइंडसेट और जीवन के बारे में बात करेंगे।';
    whisperLang = 'hi';
  }

  async function worker() {
    while (nextIdx < chunks.length) {
      const i = nextIdx++;
      const chunk = chunks[i];
      const form = new FormData();
      form.append('file', chunk.blob, chunk.filename || `chunk_${i}.wav`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('response_format', 'verbose_json');
      form.append('temperature', '0');
      form.append('prompt', whisperPrompt);
      if (whisperLang !== 'auto') form.append('language', whisperLang);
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
        `Transcribing speech: ${completed}/${chunks.length} chunks (${formatTimecode(chunk.endSec)})`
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

async function callLlmJson({ provider, apiKey, useVercelApi, systemPrompt, userPrompt }) {
  let rawJsonText = '';
  if (useVercelApi) {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, apiKey, transcript: userPrompt, prompt: systemPrompt }),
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
          temperature: 0.35,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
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
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
        generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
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
        messages: [{ role: 'user', content: `${systemPrompt}\n\n${userPrompt}` }],
      }),
    });
    if (!res.ok) throw new Error(`Claude error: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    rawJsonText = data?.content?.[0]?.text || '';
  }

  const cleaned = rawJsonText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

/**
 * 2-Pass Pipeline:
 * Pass 1 -> Pick 5 best scenes across the full episode.
 * Pass 2 -> Run dedicated per-clip word-synced Director for EACH clip!
 */
export async function analyzePodcastForViralReels({
  segments,
  provider,
  apiKey,
  useVercelApi,
  durationSec,
  captionLanguage = 'roman',
  onProgress = () => {},
}) {
  if (!segments || segments.length === 0) {
    throw new Error('No transcript segments available to analyze.');
  }

  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    onProgress(55, 'Curating 5 viral moments & building script-synced storyboards...');
    const result = runLocalCuriosityAnalyzer(segments, durationSec);
    onProgress(100, `Curated ${result.reels.length} unique edited clips.`);
    return result;
  }

  // PASS 1: Episode-wide curation
  const compactTranscript = buildCompactTranscript(segments);
  onProgress(20, `Pass 1/2: Deep-analyzing full podcast tone & selecting 5 viral clips (${provider.toUpperCase()})...`);
  const pass1 = await callLlmJson({
    provider,
    apiKey,
    useVercelApi,
    systemPrompt: PASS1_CURATION_PROMPT,
    userPrompt: `TRANSCRIPT:\n${compactTranscript}`,
  });

  if (!Array.isArray(pass1.reels) || pass1.reels.length === 0) {
    throw new Error('Pass 1 returned no clips.');
  }

  const baseReels = hydrateReelsWithWords(pass1.reels.slice(0, 5), segments);

  // PASS 2: Dedicated Per-Clip Word-Synced Director Pass (parallelized across all 5 clips!)
  onProgress(50, 'Pass 2/2: Word-by-word script directing, Romanization, B-roll & SFX timing for all 5 clips...');
  const pass2Prompt = buildPass2DirectorPrompt(captionLanguage);

  let directedCount = 0;
  await Promise.all(
    baseReels.map(async (reel, idx) => {
      if (!reel.words || reel.words.length === 0) return;
      const indexedScript = reel.words
        .map((w, wi) => `[${wi} @ ${w.start.toFixed(2)}s] ${w.word}`)
        .join('\n');

      try {
        const directed = await callLlmJson({
          provider,
          apiKey,
          useVercelApi,
          systemPrompt: pass2Prompt,
          userPrompt: `CLIP TITLE: ${reel.title}\nCLIP DURATION: ${reel.duration.toFixed(2)}s\nINDEXED WORD TIMELINE:\n${indexedScript}`,
        });

        // Apply index-matched normalized/Romanized words preserving exact Whisper timings!
        if (Array.isArray(directed.normalizedWords) && directed.normalizedWords.length > 0) {
          const map = new Map(directed.normalizedWords.map((nw) => [Number(nw.i), String(nw.w || '').trim()]));
          reel.words = reel.words.map((orig, wi) => ({
            ...orig,
            word: map.get(wi) || orig.word,
          }));
        }

        if (Array.isArray(directed.emphasisWords) && directed.emphasisWords.length > 0) {
          reel.emphasisWords = detectEmphasisWords(reel.words, directed.emphasisWords);
        }

        if (Array.isArray(directed.scenes) && directed.scenes.length > 0) {
          reel.scenes = directed.scenes.map((s) => ({
            ...s,
            visualMode: VISUAL_MODES.some((v) => v.id === s.visualMode) ? s.visualMode : 'speaker-only',
            speakerFocus: s.speakerFocus || 'auto',
            cropTightness: s.cropTightness || 'medium',
            transition: s.transition || 'hard-cut',
            sfx: s.sfx || 'none',
            brollQuery: s.brollQuery || '',
            displayKeyword: s.displayKeyword || '',
            bullets: Array.isArray(s.bullets) ? s.bullets : [],
          }));
        }

        if (Array.isArray(directed.sfxCues) && directed.sfxCues.length > 0) {
          reel.sfxCues = directed.sfxCues
            .map((c) => ({ at: Number(c.at) || 0, type: c.type || 'soft-pop' }))
            .filter((c) => c.at >= 0 && c.at <= reel.duration);
        }
      } catch (err) {
        console.warn(`Pass 2 Director skipped on clip ${idx + 1}, using calibrated storyboard:`, err);
      } finally {
        directedCount++;
        onProgress(50 + Math.round((directedCount / baseReels.length) * 45), `Directed clip ${directedCount}/${baseReels.length} word-by-word...`);
      }
    })
  );

  onProgress(100, `Ready! ${baseReels.length} clips fully directed word-by-word.`);
  return {
    podcastTone: pass1.podcastTone || {
      tone: 'High-Retention Conversational Podcast',
      pacing: 'Editorial 1-Speaker Active Cuts',
      summary: '5 distinct 20–32s stories directed word-by-word.',
    },
    reels: baseReels,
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
    const powerRegex = /^(\d+%?|\$?\d+[km]?|secret|truth|never|always|mistake|problem|money|focus|wrong|stop|million|crore|lakh|viral|mindset|goal|succeed|galti|sabse|kyunki|paisa|mehnat|asli)$/i;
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
        ? reel.scenes
        : buildEditorialStoryboard(duration, reel.hookOverlay || reel.title, reel.category || 'Curiosity Hook', idx);

    const sfxCues =
      Array.isArray(reel.sfxCues) && reel.sfxCues.length > 0
        ? reel.sfxCues
        : scenes.filter((s) => s.sfx && s.sfx !== 'none').map((s) => ({ at: s.startOffset + 0.05, type: s.sfx }));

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
      sfxCues,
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

  const midModes = ['cinema-quote-card', 'broll-cutaway', 'kinetic-data-arc', 'speaker-takeaway', 'broll-cutaway'];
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
      label: 'VISUAL B-ROLL',
      startOffset: b1,
      endOffset: b2,
      visualMode: 'broll-cutaway',
      speakerFocus: 'guest-right',
      cropTightness: 'medium',
      transition: 'whip-pan',
      sfx: 'camera-shutter',
      brollQuery: brollQueries[variantIdx % brollQueries.length],
      displayKeyword: category === 'Humor / Laugh' ? 'Plot Twist' : 'Context',
      bullets: [],
      what: 'Pexels portrait B-roll cutaway matching spoken story',
      how: 'Transitions cleanly into contextual visual for ~5s with editorial subtitles',
      why: 'Resets visual attention right before the 4-second drop-off point',
    },
    {
      label: 'KEY METAPHOR BEAT',
      startOffset: b2,
      endOffset: b3,
      visualMode: midMode,
      speakerFocus: 'auto',
      cropTightness: 'medium',
      transition: 'smooth-zoom',
      sfx: 'riser',
      brollQuery: brollQueries[(variantIdx + 1) % brollQueries.length],
      displayKeyword: hookText.split(/\s+/).slice(0, 2).join(' ') || 'Next Level',
      bullets: ['Stop guessing early', 'Focus on 1 bottleneck', 'Play the long game'],
      what: 'Original Black & Blue kinetic editorial sequence illustrating core insight',
      how: 'Clean high-contrast typography + subtle RGB micro-split without AI clutter',
      why: 'Turns spoken insight into a memorable visual anchor people save & share',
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
    { re: /\b(secret|nobody tells|truth is|actually|mistake|wrong|stop|never|lie|myth|galti|sach|asli)\b/i, weight: 24, category: 'Contrarian Truth', problem: 'Exposes a counter-intuitive truth that challenges common beliefs.' },
    { re: /\b(how to|fix|solve|problem|struggling|stuck|reason why|rule|step|framework|money|focus|career|kaise|tariqa)\b/i, weight: 21, category: 'Problem Solver', problem: 'Gives a clear 25-second solution to a real audience bottleneck.' },
    { re: /\b(funny|laugh|crazy|insane|literally|bro|hilarious|accidentally|embarrassing|ego|haha|bhai|yaar)\b/i, weight: 20, category: 'Humor / Laugh', problem: 'Relatable comedic story engineered for friend tags and shares.' },
    { re: /\b(wait|imagine|what if|why do|have you ever|listen|99%|90%|million|crore|lakh|suno|dekho)\b|\?/i, weight: 18, category: 'Curiosity Hook', problem: 'Opens a strong curiosity loop right from the first sentence.' },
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
        best = { startSec, endSec, score: Math.min(98, score), category: cat, problemSolved: prob, firstSentence };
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
  if (/\b(funny|laugh|haha|bro|crazy|ego|comedy|joke|bhai|yaar)\b/i.test(fullText) && /\b(business|money|views|growth|secret|paisa)\b/i.test(fullText)) {
    return {
      tone: 'Candid Storytelling, Humor & Practical Growth',
      pacing: 'Active 1-Speaker Close-Ups + Original Motion Beats',
      summary: 'Blends relatable Hinglish/English humor with sharp lessons — uses tight speaker centering, Pexels cutaways & clean takeaway bullets.',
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

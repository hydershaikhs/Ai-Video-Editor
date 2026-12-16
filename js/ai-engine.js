/**
 * 2-Pass AI Creative Director Engine
 * - Pass 1: Scans full 1-3 hour podcast transcript, detects language/tone, selects 5 distinct
 *   20-32s complete mini-stories with full 10-field editorial analysis & platform-specific SEO.
 * - Pass 2: Injects the A-K Editing Knowledge Base + explicit user creative preferences into a
 *   dedicated per-clip Director pass that assigns an Editing Personality, speaker turns,
 *   exact word-synced B-roll queries, restrained motion beats, SFX cues, and highlighted words.
 */

import { formatTimecode, interpolateWords } from './audio-processor.js';
import {
  EDITING_PERSONALITIES,
  loadCreativePreferences,
  retrieveKnowledgeRulesPrompt,
} from './editing-knowledge-base.js';

export const VISUAL_MODES = [
  { id: 'speaker-only', label: 'Speaker Center Shot', desc: 'Clean single-speaker 9:16 framing (medium or tight close-up)' },
  { id: 'broll-cutaway', label: 'Pexels B-Roll Cutaway', desc: 'Contextual portrait stock video/photo supporting spoken line' },
  { id: 'cinema-quote-card', label: 'Editorial Quote Card', desc: 'Restrained obsidian-blue glass emphasis beat' },
  { id: 'kinetic-data-arc', label: 'Kinetic Trajectory Arc', desc: 'Clean animated diagram/milestone beat for numbers or shifts' },
  { id: 'speaker-takeaway', label: 'Masked Speaker + Points', desc: 'Speaker cutout paired with 3 key takeaway lines' },
];

export const PASS1_CURATION_PROMPT = `You are an experienced Podcast Video Editor & Creative Director.
Analyze the ENTIRE podcast transcript (English, Hindi, Urdu, Roman Urdu, or Hinglish):
1. Do NOT cluster clips at the beginning — evaluate the entire podcast from start to finish.
2. For podcasts >= 3 minutes, select EXACTLY 6 completely different moments (each 20 to 32 seconds long) covering diverse angles: problem-solving, unexpected revelation, contrarian opinion, humor/funny story, emotional storytelling, and actionable blueprint. For short test videos under 3 minutes, select 1 to 6 valid clips fitting within the actual video duration.
3. Every clip MUST be a complete mini-story (opening hook -> meaningful context -> satisfying payoff).
4. NEVER invent dialogue, alter the speaker's meaning, or invent timestamps beyond the transcript end. Never output fake numeric viral scores.
5. Generate honest, non-spammy platform-specific SEO for Instagram Reels, Facebook Reels, and TikTok.

Return STRICT JSON ONLY:
{
  "podcastTone": {
    "tone": "Overall podcast emotional & conversational tone",
    "pacing": "Dialogue rhythm description",
    "detectedLanguage": "English | Hindi | Urdu | Hinglish",
    "summary": "1-sentence summary of the complete podcast"
  },
  "reels": [
    {
      "id": "reel-1",
      "title": "Clear Editorial Title (4-7 words)",
      "mainHook": "Punchy 2-line opening hook (max 7 words)",
      "category": "Problem Solver | Contrarian Truth | Unexpected Reveal | Humor / Story | Emotional Insight",
      "personality": "cinematic-documentary | premium-editorial | modern-podcast | minimalist-storytelling | kinetic-typography | educational-explainer | emotional-storytelling | dynamic-social",
      "startSec": 420.0,
      "endSec": 447.0,
      "contextSummary": "Complete context of what is happening in this conversation",
      "whySelected": "Why this clip stands out across the entire episode",
      "viewerValue": "Concrete takeaway or clarity this gives the viewer",
      "retentionReason": "Why a viewer watches from second 1 through the payoff",
      "suggestedAudience": "Target audience (e.g., Founders, Creators, Students)",
      "viralAssessment": "Qualitative assessment of shareability & save potential (no fake numbers)",
      "seo": {
        "title": "SEO-friendly descriptive title",
        "keywords": "keyword1, keyword2, keyword3",
        "instagramCaption": "Engaging IG Reels caption with question CTA",
        "facebookCaption": "Conversational Facebook Reels caption encouraging shares/comments",
        "tiktokCaption": "Short punchy TikTok caption",
        "hashtags": "#podcast #mindset #entrepreneurship"
      }
    }
  ]
}`;

export function buildPass2DirectorPrompt(captionLanguage = 'roman', prefs = loadCreativePreferences(), personalityId = 'modern-podcast') {
  const personality = EDITING_PERSONALITIES.find((p) => p.id === personalityId) || EDITING_PERSONALITIES[2];
  const kbPrompt = retrieveKnowledgeRulesPrompt(prefs);

  const langRule =
    captionLanguage === 'roman'
      ? `LANGUAGE RULE: Keep English words in English. Convert any Devanagari Hindi or Perso-Arabic Urdu script words into clean, natural ROMAN URDU / HINGLISH matching the spoken pronunciation (never rewrite meaning or translate English into Hindi or vice versa). Index "i" MUST match 1:1.`
      : captionLanguage === 'hindi'
      ? `LANGUAGE RULE: Keep spoken Hindi in accurate Devanagari script and English terms naturally. Fix minor ASR typos only while keeping index "i" 1:1.`
      : `LANGUAGE RULE: Preserve the speaker's original spoken words accurately while fixing minor ASR typos, keeping index "i" 1:1.`;

  return `You are a Premiere Pro / After Effects Creative Director directing ONE selected 20-32s podcast clip.
EDITING PERSONALITY FOR THIS CLIP: "${personality.name}" (${personality.desc})

${kbPrompt}

${langRule}

THINK STEP-BY-STEP BEFORE OUTPUTTING JSON:
- What is the speaker actually communicating and feeling?
- Detect consistent speaker turns ("host-left" vs "guest-right") based on dialogue Q&A boundaries — show ONLY the active speaker centered in 9:16.
- Place B-roll ("broll-cutaway") ONLY if a concrete visual improves comprehension, keeping it short (2.5-4.5s) and returning to the speaker.
- Place at most 1 restrained motion graphic beat ("cinema-quote-card", "kinetic-data-arc", or "speaker-takeaway") if it clarifies a number, shift, or key point. Do NOT add graphics just because they exist.
- Choose 4-8 "emphasisWords" from your normalizedWords and subtle timestamped "sfxCues".

Return STRICT JSON ONLY:
{
  "normalizedWords": [{"i": 0, "w": "Word"}],
  "emphasisWords": ["focus", "mistake"],
  "musicMood": "editorial | emotional | none",
  "sfxCues": [
    {"at": 0.05, "type": "subtle-whoosh"},
    {"at": 12.40, "type": "soft-pop"}
  ],
  "scenes": [
    {
      "label": "OPENING HOOK",
      "startOffset": 0,
      "endOffset": 4.0,
      "visualMode": "speaker-only",
      "speakerFocus": "host-left",
      "cropTightness": "tight",
      "transition": "hard-cut",
      "sfx": "subtle-whoosh",
      "brollQuery": "",
      "displayKeyword": "",
      "bullets": [],
      "what": "What the speaker says & visual shown",
      "how": "Framing, transition & pacing execution",
      "why": "Editorial reason this serves retention & emotion"
    }
  ]
}`;
}

function parseKeyList(rawKey = '') {
  return String(rawKey || '')
    .split(/[\n,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

function mapAssemblySpeaker(label) {
  if (!label || label === 'A') return 'host-left';
  if (label === 'B') return 'guest-right';
  const code = String(label).charCodeAt(0) || 65;
  return code % 2 === 1 ? 'host-left' : 'guest-right';
}

function buildSegmentsFromAssemblyResult(data, offsetSec = 0) {
  const segments = [];
  const utterances = Array.isArray(data?.utterances) && data.utterances.length > 0
    ? data.utterances
    : [{
        speaker: 'A',
        words: Array.isArray(data?.words) ? data.words : [],
        text: data?.text || '',
        start: 0,
        end: (data?.audio_duration || 30) * 1000,
      }];

  for (const utt of utterances) {
    const spk = mapAssemblySpeaker(utt.speaker);
    const rawWords = Array.isArray(utt.words) ? utt.words : [];
    if (rawWords.length === 0) {
      const txt = (utt.text || '').trim();
      if (!txt) continue;
      const s = offsetSec + (Number(utt.start) || 0) / 1000;
      const e = Math.max(s + 0.5, offsetSec + (Number(utt.end) || 0) / 1000);
      segments.push({ start: s, end: e, speaker: spk, text: txt, words: interpolateWords(txt, s, e) });
      continue;
    }

    let bucket = [];
    const flushBucket = () => {
      if (!bucket.length) return;
      const words = bucket.map((w) => ({
        word: (w.text || '').trim(),
        start: offsetSec + (Number(w.start) || 0) / 1000,
        end: Math.max(offsetSec + (Number(w.start) || 0) / 1000 + 0.08, offsetSec + (Number(w.end) || 0) / 1000),
      })).filter((w) => w.word);
      if (words.length) {
        segments.push({
          start: words[0].start,
          end: words[words.length - 1].end,
          speaker: spk,
          text: words.map((w) => w.word).join(' '),
          words,
        });
      }
      bucket = [];
    };

    for (const w of rawWords) {
      bucket.push(w);
      const t = (w.text || '').trim();
      const spanSec = ((Number(w.end) || 0) - (Number(bucket[0].start) || 0)) / 1000;
      if (/[.?!।]$/.test(t) || bucket.length >= 9 || spanSec >= 3.8) {
        flushBucket();
      }
    }
    flushBucket();
  }
  return segments;
}

/**
 * AssemblyAI Universal-2 Transcription + Exact Word Timestamps + Host/Guest Diarization
 * - Direct browser key: uploads compact MP3 in 1 single shot (zero 4.5MB Vercel limit, full-episode speaker IDs).
 * - Vercel Env proxy: submits 22-min <4MB MP3 chunks in parallel & polls /api/transcribe?id=...
 */
export async function transcribeWithAssemblyAI({
  chunks,
  assemblyaiKey,
  useVercelApi,
  captionLanguage = 'roman',
  shouldCancel = () => false,
  onProgress = () => {},
}) {
  const key = parseKeyList(assemblyaiKey)[0] || '';
  if (!key && !useVercelApi) {
    throw new Error('AssemblyAI API key is required. Add it in Settings or Vercel Env (ASSEMBLYAI_API_KEY).');
  }

  const langCode = captionLanguage === 'english' ? 'en' : captionLanguage === 'hindi' ? 'hi' : 'auto';
  const jobs = new Array(chunks.length);

  if (key) {
    // Direct browser 1-shot upload to AssemblyAI CDN (CORS enabled, supports up to 5GB)
    for (let i = 0; i < chunks.length; i++) {
      if (shouldCancel()) throw new Error('Cancelled by user.');
      const chunk = chunks[i];
      onProgress(
        Math.round((i / chunks.length) * 30) + 5,
        `Uploading compact audio to AssemblyAI (${(chunk.blob.size / (1024 * 1024)).toFixed(1)} MB)...`
      );
      const upRes = await fetch('https://api.assemblyai.com/v2/upload', {
        method: 'POST',
        headers: { Authorization: key, 'Content-Type': 'application/octet-stream' },
        body: chunk.blob,
      });
      if (!upRes.ok) throw new Error(`AssemblyAI upload failed (${upRes.status}): ${(await upRes.text()).slice(0, 180)}`);
      const { upload_url } = await upRes.json();

      const body = {
        audio_url: upload_url,
        speech_models: ['universal-2'],
        speaker_labels: true,
        ...(langCode !== 'auto' ? { language_code: langCode } : { language_detection: true }),
      };
      const trRes = await fetch('https://api.assemblyai.com/v2/transcript', {
        method: 'POST',
        headers: { Authorization: key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const trData = await trRes.json();
      if (!trRes.ok || !trData.id) throw new Error(`AssemblyAI submit error: ${trData.error || trRes.status}`);
      jobs[i] = { id: trData.id, offset: chunk.startSec || 0, data: null };
    }
  } else {
    // Vercel Env proxy: parallel submit of <4MB chunks
    await Promise.all(
      chunks.map(async (chunk, i) => {
        const form = new FormData();
        form.append('file', chunk.blob, chunk.filename || `chunk_${i}.mp3`);
        form.append('language', langCode);
        const res = await fetch('/api/transcribe', { method: 'POST', body: form });
        const data = await res.json();
        if (!res.ok || !data.id) throw new Error(`AssemblyAI proxy submit failed: ${data.error || res.status}`);
        jobs[i] = { id: data.id, offset: chunk.startSec || 0, data: null };
      })
    );
  }

  onProgress(40, `AssemblyAI transcribing & diarizing Host vs Guest (${jobs.length} job${jobs.length > 1 ? 's' : ''})...`);
  let pollRound = 0;
  while (jobs.some((j) => !j.data)) {
    if (shouldCancel()) throw new Error('Cancelled by user.');
    pollRound++;
    await Promise.all(
      jobs.map(async (job) => {
        if (job.data) return;
        const pollRes = key
          ? await fetch(`https://api.assemblyai.com/v2/transcript/${job.id}`, { headers: { Authorization: key } })
          : await fetch(`/api/transcribe?id=${encodeURIComponent(job.id)}`);
        const d = await pollRes.json();
        if (d.status === 'completed') job.data = d;
        else if (d.status === 'error') throw new Error(`AssemblyAI transcription error: ${d.error || 'unknown error'}`);
      })
    );
    const done = jobs.filter((j) => Boolean(j.data)).length;
    onProgress(
      Math.min(95, 40 + Math.round((done / jobs.length) * 55) + Math.min(20, pollRound * 2)),
      `AssemblyAI processing... (${done}/${jobs.length} completed)`
    );
    if (jobs.some((j) => !j.data)) await new Promise((r) => setTimeout(r, 2500));
  }

  const allSegments = [];
  for (const job of jobs) {
    allSegments.push(...buildSegmentsFromAssemblyResult(job.data, job.offset));
  }
  if (!allSegments.length) throw new Error('AssemblyAI returned an empty transcript (no clear speech found).');
  onProgress(100, `AssemblyAI ready: ${allSegments.length} diarized segments!`);
  return allSegments;
}

export function estimateTokens(text = '') {
  let ascii = 0;
  let nonAscii = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) < 128) ascii++;
    else nonAscii++;
  }
  return Math.ceil(ascii * 0.3 + nonAscii * 1.25);
}

export function buildCompactTranscript(segments, maxTokens = 3200) {
  const lines = segments.map((s) => `[${s.start.toFixed(1)}s-${s.end.toFixed(1)}s] ${s.speaker ? `[${s.speaker}] ` : ''}${s.text}`);
  const joined = lines.join('\n');
  if (estimateTokens(joined) <= maxTokens) return joined;

  // Evenly sample lines across the entire segment list while strictly staying under maxTokens
  let selected = [];
  let tok = 0;
  const estTotal = estimateTokens(joined);
  const ratio = estTotal / Math.max(400, maxTokens * 0.92);
  const step = Math.max(1, Math.ceil(ratio));
  for (let i = 0; i < lines.length; i += step) {
    const lineTok = estimateTokens(lines[i]) + 2;
    if (tok + lineTok > maxTokens) break;
    selected.push(lines[i]);
    tok += lineTok;
  }
  return selected.join('\n');
}

function buildEpisodeActs(segments, durationSec, maxActs = 6, maxTokensPerAct = 2800) {
  const startMin = segments[0]?.start || 0;
  const endMax = Math.max(durationSec || 0, segments[segments.length - 1]?.end || 60);
  const span = Math.max(1, endMax - startMin);
  const actCount = Math.max(1, Math.min(maxActs, Math.ceil(span / 480)));
  const actLen = span / actCount;

  const acts = [];
  for (let a = 0; a < actCount; a++) {
    const aStart = startMin + a * actLen;
    const aEnd = a === actCount - 1 ? endMax + 1 : aStart + actLen;
    const sliceSegs = segments.filter((s) => s.start >= aStart && s.start < aEnd);
    if (!sliceSegs.length) continue;
    acts.push({
      actIndex: a + 1,
      actTotal: actCount,
      startSec: aStart,
      endSec: aEnd,
      transcript: buildCompactTranscript(sliceSegs, maxTokensPerAct),
    });
  }
  return acts;
}

function parseWaitSeconds(errText = '', retryHeader = 0) {
  if (retryHeader && Number.isFinite(Number(retryHeader)) && Number(retryHeader) > 0) {
    return Math.min(65, Math.ceil(Number(retryHeader)) + 1);
  }
  const m = errText.match(/try again in\s*(?:(\d+)m)?\s*([\d.]+)s/i);
  if (!m) return 12;
  return Math.min(65, Math.max(4, Math.ceil(Number(m[1] || 0) * 60 + Number(m[2] || 0)) + 1));
}

async function callLlmJson({ provider, apiKey, useVercelApi, systemPrompt, userPrompt, modelHint = 0, onWait = null }) {
  const cleanKey = parseKeyList(apiKey)[0] || '';
  let rawJsonText = '';
  if (useVercelApi) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey: cleanKey, transcript: userPrompt, prompt: systemPrompt, modelHint: modelHint + attempt }),
      });
      if (res.ok) {
        const payload = await res.json();
        rawJsonText = typeof payload.result === 'string' ? payload.result : JSON.stringify(payload);
        break;
      }
      const errText = await res.text();
      if (res.status === 429 && attempt < 3) {
        const waitSec = parseWaitSeconds(errText, res.headers.get('retry-after'));
        if (onWait) onWait(`Groq TPM cooldown — waiting ${waitSec}s before continuing analysis...`);
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }
      throw new Error(`Server analysis failed: ${errText.slice(0, 180)}`);
    }
  } else if (provider === 'groq') {
    const keys = parseKeyList(apiKey);
    const callGroq = async (model, useJsonFormat = true, keyToUse = cleanKey) => {
      const body = {
        model,
        temperature: 0.35,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (useJsonFormat) body.response_format = { type: 'json_object' };
      return fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keyToUse}` },
        body: JSON.stringify(body),
      });
    };

    const baseModels = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
    const offset = Math.abs(Number(modelHint) || 0) % baseModels.length;
    const models = [...baseModels.slice(offset), ...baseModels.slice(0, offset)];
    let res = null;
    let lastErrText = '';

    for (let round = 0; round < 3; round++) {
      let sawRateLimit = false;
      let maxWait = 12;

      for (let mi = 0; mi < models.length; mi++) {
        const m = models[mi];
        const keyToUse = keys[(round + mi) % Math.max(1, keys.length)] || cleanKey;
        res = await callGroq(m, true, keyToUse);
        if (res.status === 400) res = await callGroq(m, false, keyToUse);
        if (res.ok) break;

        lastErrText = await res.text();
        if (res.status === 429) {
          sawRateLimit = true;
          maxWait = Math.max(maxWait, parseWaitSeconds(lastErrText, res.headers.get('retry-after')));
        }
      }
      if (res?.ok) break;
      if (sawRateLimit && round < 2) {
        if (onWait) onWait(`Groq TPM busy — waiting ${maxWait}s before resuming analysis...`);
        await new Promise((r) => setTimeout(r, maxWait * 1000));
        continue;
      }
      throw new Error(`Groq error: ${lastErrText.slice(0, 220)}`);
    }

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
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  return JSON.parse(slice);
}

/**
 * Full 2-Pass AI Creative Director Pipeline
 */
export async function analyzePodcastForViralReels({
  segments,
  provider,
  apiKey,
  useVercelApi,
  durationSec,
  captionLanguage = 'roman',
  creativePrefs = loadCreativePreferences(),
  onProgress = () => {},
}) {
  if (!segments || segments.length === 0) {
    throw new Error('No transcript segments available to analyze.');
  }

  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    throw new Error('Cloud AI provider (Groq / Gemini / Claude) is required for authentic creative analysis. Configure an API key or Vercel env.');
  }

  const fullLinesText = segments.map((s) => `[${s.start.toFixed(1)}s-${s.end.toFixed(1)}s] ${s.speaker ? `[${s.speaker}] ` : ''}${s.text}`).join('\n');
  const tokenLimit = provider === 'groq' ? 3200 : 28000;
  let pass1;
  let candidates = [];

  if (estimateTokens(fullLinesText) <= tokenLimit) {
    onProgress(20, `Pass 1/2: Analyzing complete podcast transcript (${provider.toUpperCase()})...`);
    pass1 = await callLlmJson({
      provider,
      apiKey,
      useVercelApi,
      systemPrompt: PASS1_CURATION_PROMPT,
      userPrompt: `COMPLETE PODCAST TRANSCRIPT:\n${fullLinesText}`,
      onWait: (m) => onProgress(22, m),
    });
  } else {
    // Hierarchical Map-Reduce scan across the entire 1-3 hour episode so we never exceed Groq's 8,000 TPM limit
    const acts = buildEpisodeActs(segments, durationSec, 3, 2000);
    const mapPrompt = `You are a Podcast Clip Scout analyzing ONE chronological section (Act) of a long podcast.
Select the BEST 3 distinct complete mini-story moments (20 to 32 seconds long) in this Act with strong curiosity hooks, humor, emotional storytelling, problem-solving, or surprising insights. Never invent timestamps outside the lines shown.
Return STRICT JSON:
{
  "actTone": "brief tone",
  "candidates": [
    {
      "startSec": 420.0,
      "endSec": 446.0,
      "title": "4-6 word title",
      "mainHook": "short punchy hook",
      "category": "Problem Solver | Contrarian Truth | Unexpected Reveal | Humor / Story | Emotional Insight | Actionable Blueprint",
      "whySelected": "1-sentence reason",
      "snippet": "brief 1-sentence summary of the spoken arc"
    }
  ]
}`;

    let lastMapError = '';
    for (let ai = 0; ai < acts.length; ai++) {
      const act = acts[ai];
      onProgress(
        10 + Math.round((ai / acts.length) * 28),
        `Pass 1A: Scanning podcast Act ${act.actIndex}/${act.actTotal} (${formatTimecode(act.startSec)}–${formatTimecode(act.endSec)})...`
      );
      try {
        const mapRes = await callLlmJson({
          provider,
          apiKey,
          useVercelApi,
          modelHint: ai,
          systemPrompt: mapPrompt,
          userPrompt: `ACT ${act.actIndex}/${act.actTotal}:\n${act.transcript}`,
          onWait: (m) => onProgress(15 + Math.round((ai / acts.length) * 25), m),
        });
        const list =
          (Array.isArray(mapRes?.candidates) && mapRes.candidates) ||
          (Array.isArray(mapRes?.clips) && mapRes.clips) ||
          (Array.isArray(mapRes?.moments) && mapRes.moments) ||
          (Array.isArray(mapRes?.reels) && mapRes.reels) ||
          [];
        if (list.length) candidates.push(...list);
      } catch (mapErr) {
        lastMapError = mapErr?.message || String(mapErr);
        console.warn(`Act ${act.actIndex} scan skipped:`, mapErr);
      }
    }

    if (!candidates.length) {
      if (lastMapError) {
        throw new Error(`Could not extract candidate highlights (${lastMapError}). Please retry.`);
      }
      // Fallback: distribute 6 evenly spaced 25s slices across the transcript so Stage 1B can refine them
      for (let k = 0; k < 6; k++) {
        const seg = segments[Math.min(segments.length - 1, Math.floor((k / 6) * segments.length))];
        if (seg) {
          candidates.push({
            startSec: seg.start,
            endSec: Math.min(durationSec || seg.start + 26, seg.start + 26),
            title: `Key Moment #${k + 1}`,
            mainHook: seg.text.slice(0, 60),
            category: 'Storytelling',
            whySelected: 'Selected highlight window from episode timeline',
            snippet: seg.text,
          });
        }
      }
    }

    const keptCandidates = [];
    for (const c of candidates) {
      if (estimateTokens(JSON.stringify([...keptCandidates, c])) > 1800 && keptCandidates.length >= 6) break;
      keptCandidates.push(c);
    }

    onProgress(40, `Pass 1B: Curating best 6 diverse reels from ${keptCandidates.length} episode candidates...`);
    pass1 = await callLlmJson({
      provider,
      apiKey,
      useVercelApi,
      modelHint: 0,
      systemPrompt: PASS1_CURATION_PROMPT,
      userPrompt: `SHORTLISTED EPISODE CANDIDATES ACROSS THE FULL PODCAST:\n${JSON.stringify(keptCandidates)}`,
      onWait: (m) => onProgress(42, m),
    });
  }

  let curatedReels = Array.isArray(pass1?.reels)
    ? pass1.reels
    : Array.isArray(pass1?.clips)
    ? pass1.clips
    : [];

  if (candidates.length > 0 && curatedReels.length < 6 && durationSec >= 180) {
    const usedStarts = new Set(curatedReels.map((r) => Math.round(Number(r.startSec) || 0)));
    for (const c of candidates) {
      if (curatedReels.length >= 6) break;
      const st = Math.round(Number(c.startSec) || 0);
      if (![...usedStarts].some((u) => Math.abs(u - st) < 15)) {
        usedStarts.add(st);
        curatedReels.push({ ...c, contextSummary: c.snippet || c.whySelected });
      }
    }
  }

  if (curatedReels.length === 0) {
    throw new Error('AI returned zero valid moments from the transcript.');
  }
  const baseReels = hydrateReelsWithWords(curatedReels.slice(0, 6), segments, creativePrefs);

  onProgress(50, 'Pass 2/2: Creative Director planning unique storyboards, speaker turns, B-roll & SFX...');
  let directedCount = 0;
  let nextReelIdx = 0;
  const runDirectorWorker = async () => {
    while (nextReelIdx < baseReels.length) {
      const idx = nextReelIdx++;
      const reel = baseReels[idx];
      if (!reel.words || reel.words.length === 0) {
        directedCount++;
        continue;
      }
      const indexedScript = reel.words.map((w, wi) => `[${wi} @ ${w.start.toFixed(2)}s] ${w.word}`).join('\n');
      const pass2Prompt = buildPass2DirectorPrompt(captionLanguage, creativePrefs, reel.personality);

      try {
        const directed = await callLlmJson({
          provider,
          apiKey,
          useVercelApi,
          modelHint: idx,
          systemPrompt: pass2Prompt,
          userPrompt: `CLIP TITLE: ${reel.title}\nCONTEXT: ${reel.contextSummary}\nDURATION: ${reel.duration.toFixed(2)}s\nINDEXED WORD TIMELINE:\n${indexedScript}`,
          onWait: (m) => onProgress(50 + Math.round((directedCount / baseReels.length) * 45), m),
        });

        if (Array.isArray(directed.normalizedWords) && directed.normalizedWords.length > 0) {
          const map = new Map(directed.normalizedWords.map((nw) => [Number(nw.i), String(nw.w || '').trim()]));
          reel.words = reel.words.map((orig, wi) => ({ ...orig, word: map.get(wi) || orig.word }));
        }

        if (Array.isArray(directed.emphasisWords) && directed.emphasisWords.length > 0) {
          reel.emphasisWords = detectEmphasisWords(reel.words, directed.emphasisWords);
        }

        if (directed.musicMood) reel.musicMood = directed.musicMood;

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
        console.warn(`Pass 2 Director fallback on clip ${idx + 1}:`, err);
      } finally {
        directedCount++;
        onProgress(50 + Math.round((directedCount / baseReels.length) * 45), `Directed clip ${directedCount}/${baseReels.length}...`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, baseReels.length) }, () => runDirectorWorker()));

  // Save clean snapshot for Reset button
  baseReels.forEach((r) => {
    r._originalSnapshot = JSON.stringify(r);
  });

  onProgress(100, `Complete! ${baseReels.length} uniquely directed reels ready.`);
  return {
    podcastTone: pass1.podcastTone || {
      tone: 'Conversational Podcast',
      pacing: 'Active Single-Speaker Cuts',
      detectedLanguage: captionLanguage,
      summary: '6 complete mini-stories extracted across the full episode.',
    },
    reels: baseReels,
  };
}

/**
 * Re-run Pass 2 Creative Director for a single selected clip (used by Clip Review "Regenerate" button).
 */
export async function regenerateSingleClipDirector({
  reel,
  provider,
  apiKey,
  useVercelApi,
  captionLanguage = 'roman',
  creativePrefs = loadCreativePreferences(),
}) {
  if (!reel || !reel.words?.length) throw new Error('Clip has no words to re-direct.');
  if (provider === 'local' || (!apiKey && !useVercelApi)) {
    throw new Error('Configure a cloud AI key (Groq / Gemini / Claude) to regenerate with AI.');
  }

  const indexedScript = reel.words.map((w, wi) => `[${wi} @ ${w.start.toFixed(2)}s] ${w.word}`).join('\n');
  const pass2Prompt = buildPass2DirectorPrompt(captionLanguage, creativePrefs, reel.personality);
  const directed = await callLlmJson({
    provider,
    apiKey,
    useVercelApi,
    systemPrompt: pass2Prompt,
    userPrompt: `REGENERATE CREATIVE DIRECTION WITH FRESH PACING.\nCLIP TITLE: ${reel.title}\nCONTEXT: ${reel.contextSummary}\nDURATION: ${reel.duration.toFixed(2)}s\nINDEXED WORD TIMELINE:\n${indexedScript}`,
  });

  if (Array.isArray(directed.normalizedWords) && directed.normalizedWords.length > 0) {
    const map = new Map(directed.normalizedWords.map((nw) => [Number(nw.i), String(nw.w || '').trim()]));
    reel.words = reel.words.map((orig, wi) => ({ ...orig, word: map.get(wi) || orig.word }));
  }
  if (Array.isArray(directed.emphasisWords) && directed.emphasisWords.length > 0) {
    reel.emphasisWords = detectEmphasisWords(reel.words, directed.emphasisWords);
  }
  if (directed.musicMood) reel.musicMood = directed.musicMood;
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
  return reel;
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
  const stripPunct = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const set = new Set((explicitList || []).flatMap((w) => String(w || '').split(/\s+/)).map(stripPunct).filter(Boolean));
  if (set.size === 0) {
    const powerRegex = /^(\d+%?|\$?\d+[km]?|secret|truth|never|always|mistake|problem|money|focus|wrong|stop|million|crore|lakh|mindset|goal|succeed|galti|sabse|kyunki|paisa|mehnat|asli)$/i;
    for (const w of words) {
      const clean = stripPunct(w.word);
      if (powerRegex.test(clean) || clean.length >= 8) set.add(clean);
    }
  }
  return Array.from(set).slice(0, 10);
}

export function hydrateReelsWithWords(reels, segments, creativePrefs = loadCreativePreferences()) {
  const personalities = EDITING_PERSONALITIES.map((p) => p.id);

  return reels.slice(0, 6).map((reel, idx) => {
    const startSec = Math.max(0, Number(reel.startSec) || 0);
    const rawEnd = Number(reel.endSec) || startSec + 25;
    const endSec = Math.max(startSec + 15, Math.min(startSec + 36, rawEnd));
    const duration = endSec - startSec;
    const words = extractWordsForRange(segments, startSec, endSec);
    const originalTranscript = words.map((w) => w.word).join(' ');
    const emphasisWords = detectEmphasisWords(words, reel.emphasisWords);
    const personality = EDITING_PERSONALITIES.some((p) => p.id === reel.personality)
      ? reel.personality
      : personalities[idx % personalities.length];

    const scenes =
      Array.isArray(reel.scenes) && reel.scenes.length > 0
        ? reel.scenes
        : buildEditorialStoryboard(duration, reel.mainHook || reel.title, reel.category || 'Storytelling', idx, creativePrefs);

    const sfxCues =
      Array.isArray(reel.sfxCues) && reel.sfxCues.length > 0
        ? reel.sfxCues
        : scenes.filter((s) => s.sfx && s.sfx !== 'none').map((s) => ({ at: s.startOffset + 0.05, type: s.sfx }));

    return {
      id: reel.id || `reel-${idx + 1}`,
      title: reel.title || `Clip #${idx + 1}`,
      hookOverlay: (reel.mainHook || reel.hookOverlay || reel.title || '').toUpperCase(),
      category: reel.category || 'Storytelling',
      personality,
      musicMood: 'editorial',
      originalTranscript,
      contextSummary: reel.contextSummary || reel.problemSolved || '',
      whySelected: reel.whySelected || '',
      viewerValue: reel.viewerValue || reel.problemSolved || '',
      retentionReason: reel.retentionReason || '',
      suggestedAudience: reel.suggestedAudience || 'General podcast & growth audience',
      viralAssessment: reel.viralAssessment || 'Strong standalone narrative arc with clear takeaway.',
      emphasisWords,
      accentColor: '#3B82F6',
      highlightColor: '#38BDF8',
      hostLeftPan: -56,
      guestRightPan: 56,
      startSec,
      endSec,
      duration,
      seo: reel.seo || {
        title: reel.title,
        keywords: '',
        instagramCaption: reel.mainHook || reel.title,
        facebookCaption: reel.mainHook || reel.title,
        tiktokCaption: reel.mainHook || reel.title,
        hashtags: '#podcast #reels',
      },
      scenes,
      sfxCues,
      words,
      selected: true,
    };
  });
}

export function buildEditorialStoryboard(duration, hookText, category, variantIdx = 0, prefs = loadCreativePreferences()) {
  const b1 = Number(Math.min(4.0, duration * 0.16).toFixed(1));
  const b2 = Number((duration * 0.44).toFixed(1));
  const b3 = Number((duration * 0.74).toFixed(1));
  const end = Number(duration.toFixed(1));

  const useMinimalGraphics = prefs.motionRestraint === 'minimal';
  const midMode = useMinimalGraphics
    ? 'speaker-only'
    : ['cinema-quote-card', 'broll-cutaway', 'kinetic-data-arc', 'speaker-takeaway', 'speaker-only'][variantIdx % 5];

  return [
    {
      label: 'OPENING HOOK',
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
      what: 'Tight single-speaker close-up on the opening claim',
      how: 'Centers active speaker immediately with clean lower-third subtitles',
      why: 'Creates instant eye-contact and curiosity without graphic spam',
    },
    {
      label: 'CONTEXT',
      startOffset: b1,
      endOffset: b2,
      visualMode: prefs.brollDensity === 'minimal' ? 'speaker-only' : 'broll-cutaway',
      speakerFocus: 'guest-right',
      cropTightness: 'medium',
      transition: 'whip-pan',
      sfx: 'camera-shutter',
      brollQuery: 'focused entrepreneur workspace cinematic',
      displayKeyword: 'Context',
      bullets: [],
      what: 'Supports spoken context with brief B-roll or speaker switch',
      how: 'Short visual cutaway before returning to the speaker',
      why: 'Maintains visual pacing past the 4-second retention drop',
    },
    {
      label: 'CORE INSIGHT',
      startOffset: b2,
      endOffset: b3,
      visualMode: midMode,
      speakerFocus: 'auto',
      cropTightness: 'medium',
      transition: 'smooth-zoom',
      sfx: 'soft-pop',
      brollQuery: 'city skyline night lights',
      displayKeyword: hookText.split(/\s+/).slice(0, 2).join(' ') || 'Key Shift',
      bullets: ['Identify root cause', 'Remove distraction', 'Execute consistently'],
      what: 'Highlights the central turning point of the clip',
      how: 'Restrained visual beat reinforcing the key phrase',
      why: 'Helps viewers remember and share the core lesson',
    },
    {
      label: 'PAYOFF',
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
      what: 'Returns to tight active-speaker close-up for conclusion',
      how: 'Subtle punch-in + soft bass impact on the closing sentence',
      why: 'Delivers human emotional closure and encourages replays',
    },
  ];
}

/**
 * 2-Pass AI Creative Director Engine
 * - Pass 1: Scans full 1-3 hour podcast transcript, detects language/tone, selects 5 distinct
 *   20-32s complete mini-stories with full 10-field editorial analysis & platform-specific SEO.
 * - Pass 2: Injects the A-K Editing Knowledge Base + explicit user creative preferences into a
 *   dedicated per-clip Director pass that assigns an Editing Personality, speaker turns,
 *   exact word-synced B-roll queries, restrained motion beats, SFX cues, and highlighted words.
 */

import { formatTimecode, interpolateWords, preserveWordsInLanguage } from './audio-processor.js';
import {
  EDITING_PERSONALITIES,
  loadCreativePreferences,
  retrieveKnowledgeRulesPrompt,
} from './editing-knowledge-base.js';

export const VISUAL_MODES = [
  { id: 'speaker-only', label: 'Speaker Center Shot', desc: 'Clean single-speaker 9:16 framing (medium or tight close-up)' },
  { id: 'broll-cutaway', label: 'Pexels B-Roll Cutaway', desc: 'Contextual portrait stock video/photo supporting spoken line' },
  { id: 'kinetic-callout', label: 'Kinetic Phrase Callout', desc: 'Non-blocking editorial callout card + directional pointer' },
  { id: 'stat-counter', label: 'Animated Number / Stat', desc: 'Live count-up statistic & meter bar from spoken numbers' },
  { id: 'growth-chart', label: 'Animated Growth Chart', desc: 'Multi-bar animated trajectory diagram for progress/shifts' },
  { id: 'process-flow', label: '3-Step Process Diagram', desc: 'Animated step-by-step workflow nodes with connectors' },
  { id: 'comparison-vs', label: 'Comparison Split (VS)', desc: '2-column contrast card (Old Way vs New / Mistake vs Truth)' },
  { id: 'speaker-takeaway', label: 'Speaker + Key Points', desc: 'Circular speaker frame paired with 3 key spoken takeaways' },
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
      "mainSpeaker": "Speaker A | Speaker B | Both",
      "previewTranscript": "Exact spoken quote formatted in the requested writing style (English / Roman Urdu / Hinglish / Hindi / Urdu)",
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

  return `You are a Premiere Pro / After Effects Creative Director directing ONE selected podcast clip.
EDITING PERSONALITY FOR THIS CLIP: "${personality.name}" (${personality.desc})

${kbPrompt}

STRICT ONE-SOURCE-OF-TRUTH RULES:
- You are given the EXACT numbered spoken Beats ([BEAT 0], [BEAT 1], ...) extracted from the audio with exact dialogue and diarized Speaker IDs.
- Do NOT rewrite spoken dialogue, do NOT invent timestamps, and do NOT invent unrelated graphics.
- Return ONE direction item in "beatDirections" for EVERY Beat index 0..N-1.
- Pick "highlightKeywords": 4 to 8 exact words/short phrases copied verbatim from the Beats that express the main problem, emotion, or insight.
- Pick "visualMode" per Beat strictly matching THAT Beat's exact sentence meaning:
  * "speaker-only": default strong human delivery & eye contact
  * "broll-cutaway": ONLY when Beat's concrete noun/action benefits from visual B-roll -> concise English "brollQuery" (2-4 words)
  * "kinetic-callout": short editorial punchphrase directly from THAT Beat -> fill graphicData.keyword + graphicData.label
  * "stat-counter": ONLY if THAT Beat speaks a number/metric -> fill graphicData.numberTarget, unit, prefix, label
  * "growth-chart": progression discussed in THAT Beat -> fill graphicData.keyword + graphicData.chartBars
  * "process-flow": 2-3 steps explained in THAT Beat -> fill graphicData.steps
  * "comparison-vs": explicit contrast in THAT Beat -> fill graphicData.leftTitle, leftDesc, rightTitle, rightDesc
  * "speaker-takeaway": concluding takeaway bullets directly from THIS clip -> fill graphicData.bullets
- Leave "speakerFocus" aligned to the Beat's diarized Speaker ID ("auto", "host-left", "guest-right", or "wide-safe").

Return STRICT JSON ONLY:
{
  "highlightKeywords": ["biggest", "problem", "management"],
  "musicMood": "editorial | emotional | tense | none",
  "subtitleConfig": {
    "style": "editorial-pop | minimal-gradient | kinetic-highlight | clean-boxless",
    "position": "lower-safe | mid-safe",
    "anim": "pop | slide | glow",
    "accentColor": "#38BDF8",
    "fontFamily": "Plus Jakarta Sans | Space Grotesk"
  },
  "beatDirections": [
    {
      "beatIndex": 0,
      "label": "OPENING HOOK",
      "visualMode": "speaker-only",
      "speakerFocus": "auto",
      "cropTightness": "tight",
      "cameraMovement": "subtle-punch-in",
      "transition": "hard-cut",
      "sfx": "subtle-whoosh",
      "brollQuery": "",
      "displayKeyword": "",
      "graphicData": {},
      "why": "Editorial reason tied strictly to this sentence"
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
 * STAGE 1 (Approval Gate): Analyze complete podcast & select 6 diverse candidate clips ONLY.
 * Does NOT generate storyboards or render yet — awaits user clip selection in Step 3!
 */
export async function analyzePodcastClipsOnly({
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

  const langHint =
    captionLanguage === 'roman'
      ? 'OUTPUT LANGUAGE STYLE: Format previewTranscript and titles in clean natural ROMAN URDU (preserving English words in English — NEVER use Devanagari Hindi script!).'
      : captionLanguage === 'hinglish'
      ? 'OUTPUT LANGUAGE STYLE: Format previewTranscript in natural HINGLISH (Latin script + English — NEVER Devanagari!).'
      : captionLanguage === 'urdu'
      ? 'OUTPUT LANGUAGE STYLE: Preserve Urdu script cleanly without converting to Hindi Devanagari.'
      : captionLanguage === 'hindi'
      ? 'OUTPUT LANGUAGE STYLE: Preserve Hindi Devanagari cleanly.'
      : 'OUTPUT LANGUAGE STYLE: Preserve English cleanly.';

  const fullLinesText = segments.map((s) => `[${s.start.toFixed(1)}s-${s.end.toFixed(1)}s] ${s.speaker ? `[${s.speaker}] ` : ''}${s.text}`).join('\n');
  const tokenLimit = provider === 'groq' ? 3200 : 28000;
  let pass1;
  let candidates = [];

  if (estimateTokens(fullLinesText) <= tokenLimit) {
    onProgress(20, `Scanning complete podcast for 6 standout moments (${provider.toUpperCase()})...`);
    pass1 = await callLlmJson({
      provider,
      apiKey,
      useVercelApi,
      systemPrompt: `${PASS1_CURATION_PROMPT}\n\n${langHint}`,
      userPrompt: `COMPLETE PODCAST TRANSCRIPT:\n${fullLinesText}`,
      onWait: (m) => onProgress(22, m),
    });
  } else {
    const acts = buildEpisodeActs(segments, durationSec, 3, 2000);
    const mapPrompt = `You are a Podcast Clip Scout analyzing ONE chronological section (Act) of a long podcast.
${langHint}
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
      "mainSpeaker": "Speaker A | Speaker B | Both",
      "category": "Problem Solver | Contrarian Truth | Unexpected Reveal | Humor / Story | Emotional Insight | Actionable Blueprint",
      "whySelected": "1-sentence reason",
      "snippet": "exact spoken quote formatted in requested language style"
    }
  ]
}`;

    let lastMapError = '';
    for (let ai = 0; ai < acts.length; ai++) {
      const act = acts[ai];
      onProgress(
        10 + Math.round((ai / acts.length) * 45),
        `Scanning full episode Act ${act.actIndex}/${act.actTotal} (${formatTimecode(act.startSec)}–${formatTimecode(act.endSec)})...`
      );
      try {
        const mapRes = await callLlmJson({
          provider,
          apiKey,
          useVercelApi,
          modelHint: ai,
          systemPrompt: mapPrompt,
          userPrompt: `ACT ${act.actIndex}/${act.actTotal}:\n${act.transcript}`,
          onWait: (m) => onProgress(15 + Math.round((ai / acts.length) * 40), m),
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
      if (lastMapError) throw new Error(`Could not extract candidate highlights (${lastMapError}). Please retry.`);
      for (let k = 0; k < 6; k++) {
        const seg = segments[Math.min(segments.length - 1, Math.floor((k / 6) * segments.length))];
        if (seg) {
          candidates.push({
            startSec: seg.start,
            endSec: Math.min(durationSec || seg.start + 26, seg.start + 26),
            title: `Key Moment #${k + 1}`,
            mainHook: seg.text.slice(0, 60),
            mainSpeaker: seg.speaker === 'guest-right' ? 'Speaker B' : 'Speaker A',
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

    onProgress(65, `Curating 6 diverse recommended clips from ${keptCandidates.length} episode candidates...`);
    pass1 = await callLlmJson({
      provider,
      apiKey,
      useVercelApi,
      modelHint: 0,
      systemPrompt: `${PASS1_CURATION_PROMPT}\n\n${langHint}`,
      userPrompt: `SHORTLISTED EPISODE CANDIDATES ACROSS THE FULL PODCAST:\n${JSON.stringify(keptCandidates)}`,
      onWait: (m) => onProgress(68, m),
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

  const baseReels = hydrateReelsWithWords(curatedReels.slice(0, 6), segments, creativePrefs, captionLanguage).map((r, i) => ({
    ...r,
    mainSpeaker: curatedReels[i]?.mainSpeaker || 'Auto Detected',
    previewTranscript: r.originalTranscript,
    selected: false, // Step 3 approval: user manually checks 1, multiple, or all 6!
    storyboardGenerated: false,
    storyboardApproved: false,
  }));

  onProgress(100, `${baseReels.length} clip candidates ready for preview & selection!`);
  return {
    podcastTone: pass1?.podcastTone || {
      tone: 'Conversational Podcast',
      pacing: 'Active Single-Speaker Cuts',
      detectedLanguage: captionLanguage,
      summary: `${baseReels.length} candidate mini-stories extracted across the full episode.`,
    },
    reels: baseReels,
  };
}

/**
 * STAGE 2 (Runs ONLY after user selects clips in Step 3):
 * Generates full content-driven scene-by-scene Storyboards + language-preserved word timings for selected clips.
 */
export async function generateStoryboardsForSelectedClips({
  reels = [],
  provider,
  apiKey,
  useVercelApi,
  captionLanguage = 'roman',
  creativePrefs = loadCreativePreferences(),
  onProgress = () => {},
}) {
  if (!reels.length) throw new Error('Select at least one clip before generating storyboards.');
  onProgress(10, `Creative Director storyboarding ${reels.length} selected clip(s)...`);

  let directedCount = 0;
  let nextReelIdx = 0;

  const runDirectorWorker = async () => {
    while (nextReelIdx < reels.length) {
      const idx = nextReelIdx++;
      const reel = reels[idx];
      if (!reel.words || reel.words.length === 0) {
        directedCount++;
        continue;
      }
      const canonicalBeats = buildCanonicalClauseBeats(reel.words, reel.hookOverlay, reel.category);
      const beatOutline = canonicalBeats
        .map((b) => `[BEAT ${b.beatIndex} @ ${b.startOffset.toFixed(2)}s–${b.endOffset.toFixed(2)}s | Diarized: ${b.speakerFocus === 'guest-right' ? 'Speaker B' : 'Speaker A'}]: "${b.dialogue}"`)
        .join('\n');
      const pass2Prompt = buildPass2DirectorPrompt(captionLanguage, creativePrefs, reel.personality);

      try {
        const directed = await callLlmJson({
          provider,
          apiKey,
          useVercelApi,
          modelHint: idx,
          systemPrompt: pass2Prompt,
          userPrompt: `CLIP TITLE: ${reel.title}\nSPEAKER CALIBRATION: ${reel.speakerProfile?.note || 'Auto'}\nCANONICAL TIMELINE BEATS (ONE SOURCE OF TRUTH):\n${beatOutline}`,
          onWait: (m) => onProgress(15 + Math.round((directedCount / reels.length) * 80), m),
        });

        const kwList = directed.highlightKeywords || directed.emphasisWords;
        if (Array.isArray(kwList) && kwList.length > 0) {
          reel.emphasisWords = detectEmphasisWords(reel.words, kwList);
        }

        if (directed.musicMood) reel.musicMood = directed.musicMood;
        if (directed.subtitleConfig) {
          const sc = directed.subtitleConfig;
          if (['editorial-pop', 'minimal-gradient', 'kinetic-highlight', 'clean-boxless'].includes(sc.style)) reel.subtitleStyle = sc.style;
          if (['lower-safe', 'mid-safe', 'top-safe'].includes(sc.position)) reel.subtitlePosition = sc.position;
          if (['pop', 'slide', 'glow', 'none'].includes(sc.anim)) reel.subtitleAnim = sc.anim;
          if (typeof sc.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(sc.accentColor)) reel.highlightColor = sc.accentColor;
          if (['Plus Jakarta Sans', 'Space Grotesk', 'Inter'].includes(sc.fontFamily)) reel.fontFamily = sc.fontFamily;
        }

        const dirList = Array.isArray(directed.beatDirections) ? directed.beatDirections : (Array.isArray(directed.scenes) ? directed.scenes : []);
        reel.scenes = canonicalBeats.map((beat, bi) => {
          const d = dirList.find((item) => Number(item.beatIndex) === bi) || dirList[bi] || {};
          const vis = VISUAL_MODES.some((v) => v.id === d.visualMode) ? d.visualMode : beat.visualMode;
          return {
            ...beat,
            label: d.label || beat.label,
            visualMode: vis,
            speakerFocus: d.speakerFocus && d.speakerFocus !== 'auto' ? d.speakerFocus : beat.speakerFocus,
            cropTightness: d.cropTightness || beat.cropTightness,
            cameraMovement: d.cameraMovement || beat.cameraMovement,
            transition: d.transition || beat.transition,
            sfx: d.sfx || beat.sfx,
            brollQuery: vis === 'broll-cutaway' ? (d.brollQuery || '') : '',
            displayKeyword: d.displayKeyword || d.graphicData?.keyword || beat.displayKeyword,
            graphicData: d.graphicData || beat.graphicData || {},
            bullets: Array.isArray(d.graphicData?.bullets) ? d.graphicData.bullets : (Array.isArray(d.bullets) ? d.bullets : beat.bullets || []),
            why: d.why || beat.why,
          };
        });
        reel.sfxCues = reel.scenes
          .filter((s) => s.sfx && s.sfx !== 'none')
          .map((s) => ({ at: Number((s.startOffset + 0.04).toFixed(2)), type: s.sfx }));
      } catch (err) {
        console.warn(`Pass 2 Director fallback on clip ${idx + 1}:`, err);
        reel.scenes = canonicalBeats;
        reel.sfxCues = canonicalBeats
          .filter((s) => s.sfx && s.sfx !== 'none')
          .map((s) => ({ at: Number((s.startOffset + 0.04).toFixed(2)), type: s.sfx }));
      } finally {
        reel.storyboardGenerated = true;
        reel._originalSnapshot = JSON.stringify(reel);
        directedCount++;
        onProgress(15 + Math.round((directedCount / reels.length) * 85), `Storyboard ready for clip ${directedCount}/${reels.length}...`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(3, reels.length) }, () => runDirectorWorker()));
  onProgress(100, `Detailed storyboards generated for ${reels.length} selected clip(s)!`);
  return reels;
}

/**
 * Full 2-Pass Pipeline wrapper (convenience for headless E2E & direct callers)
 */
export async function analyzePodcastForViralReels(opts) {
  const stage1 = await analyzePodcastClipsOnly(opts);
  stage1.reels.forEach((r) => (r.selected = true));
  await generateStoryboardsForSelectedClips({
    reels: stage1.reels,
    provider: opts.provider,
    apiKey: opts.apiKey,
    useVercelApi: opts.useVercelApi,
    captionLanguage: opts.captionLanguage,
    creativePrefs: opts.creativePrefs,
    onProgress: (p, m) => opts.onProgress && opts.onProgress(50 + Math.round(p * 0.5), m),
  });
  return stage1;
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

  const canonicalBeats = buildCanonicalClauseBeats(reel.words, reel.hookOverlay, reel.category);
  const beatOutline = canonicalBeats
    .map((b) => `[BEAT ${b.beatIndex} @ ${b.startOffset.toFixed(2)}s–${b.endOffset.toFixed(2)}s | Diarized: ${b.speakerFocus === 'guest-right' ? 'Speaker B' : 'Speaker A'}]: "${b.dialogue}"`)
    .join('\n');
  const pass2Prompt = buildPass2DirectorPrompt(captionLanguage, creativePrefs, reel.personality);
  const directed = await callLlmJson({
    provider,
    apiKey,
    useVercelApi,
    systemPrompt: pass2Prompt,
    userPrompt: `REGENERATE FRESH DIRECTION FOR CANONICAL BEATS.\nCLIP TITLE: ${reel.title}\n${beatOutline}`,
  });

  const kwList = directed.highlightKeywords || directed.emphasisWords;
  if (Array.isArray(kwList) && kwList.length > 0) {
    reel.emphasisWords = detectEmphasisWords(reel.words, kwList);
  }
  if (directed.musicMood) reel.musicMood = directed.musicMood;
  const dirList = Array.isArray(directed.beatDirections) ? directed.beatDirections : (Array.isArray(directed.scenes) ? directed.scenes : []);
  if (dirList.length > 0) {
    reel.scenes = canonicalBeats.map((beat, bi) => {
      const d = dirList.find((item) => Number(item.beatIndex) === bi) || dirList[bi] || {};
      const vis = VISUAL_MODES.some((v) => v.id === d.visualMode) ? d.visualMode : beat.visualMode;
      return {
        ...beat,
        label: d.label || beat.label,
        visualMode: vis,
        speakerFocus: d.speakerFocus && d.speakerFocus !== 'auto' ? d.speakerFocus : beat.speakerFocus,
        cropTightness: d.cropTightness || beat.cropTightness,
        cameraMovement: d.cameraMovement || beat.cameraMovement,
        transition: d.transition || beat.transition,
        sfx: d.sfx || beat.sfx,
        brollQuery: vis === 'broll-cutaway' ? (d.brollQuery || '') : '',
        displayKeyword: d.displayKeyword || d.graphicData?.keyword || beat.displayKeyword,
        graphicData: d.graphicData || beat.graphicData || {},
        bullets: Array.isArray(d.graphicData?.bullets) ? d.graphicData.bullets : (Array.isArray(d.bullets) ? d.bullets : beat.bullets || []),
        why: d.why || beat.why,
      };
    });
  }
  reel.sfxCues = reel.scenes
    .filter((s) => s.sfx && s.sfx !== 'none')
    .map((s) => ({ at: Number((s.startOffset + 0.04).toFixed(2)), type: s.sfx }));
  return reel;
}

export function snapRangeToSentenceBounds(segments = [], rawStart = 0, rawEnd = 25) {
  if (!segments.length) return { startSec: rawStart, endSec: rawEnd };
  const firstIdx = Math.max(0, segments.findIndex((s) => s.end > rawStart + 0.1));
  const snappedStart = segments[firstIdx]?.start ?? rawStart;

  let lastIdx = firstIdx;
  for (let i = firstIdx; i < segments.length; i++) {
    const dur = segments[i].end - snappedStart;
    if (dur <= 36) lastIdx = i;
    if (segments[i].end >= rawEnd && dur >= 15) {
      lastIdx = i;
      break;
    }
    if (dur > 36) break;
  }
  const snappedEnd = Math.max(snappedStart + 12, segments[lastIdx]?.end ?? rawEnd);
  return { startSec: Number(snappedStart.toFixed(2)), endSec: Number(snappedEnd.toFixed(2)) };
}

export function extractWordsForRange(segments, startSec, endSec, captionLanguage = 'roman') {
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
          speaker: seg.speaker || 'host-left',
        });
      }
    }
  }
  return preserveWordsInLanguage(words, captionLanguage);
}

/**
 * Builds Canonical Clause Beats directly from real spoken word timestamps + AssemblyAI diarization.
 */
export function buildCanonicalClauseBeats(words = [], hookText = '', category = 'Storytelling') {
  if (!words.length) return buildEditorialStoryboard(24, hookText, category);
  const beats = [];
  let bucket = [];
  let bucketStartIdx = 0;

  const flushBeat = (endIdx) => {
    if (!bucket.length) return;
    const spkCounts = { 'host-left': 0, 'guest-right': 0 };
    bucket.forEach((w) => {
      const s = w.speaker === 'guest-right' ? 'guest-right' : 'host-left';
      spkCounts[s]++;
    });
    const majoritySpk = spkCounts['guest-right'] > spkCounts['host-left'] ? 'guest-right' : 'host-left';
    const bIdx = beats.length;
    beats.push({
      beatIndex: bIdx,
      label: bIdx === 0 ? 'OPENING HOOK' : `BEAT ${bIdx + 1}`,
      startOffset: Number(bucket[0].start.toFixed(2)),
      endOffset: Number(Math.max(bucket[bucket.length - 1].end, bucket[0].start + 1.0).toFixed(2)),
      wordStartIdx: bucketStartIdx,
      wordEndIdx: endIdx,
      dialogue: bucket.map((w) => w.word).join(' '),
      visualMode: 'speaker-only',
      speakerFocus: majoritySpk,
      cropTightness: bIdx === 0 ? 'tight' : 'medium',
      cameraMovement: bIdx === 0 ? 'subtle-punch-in' : 'slow-push-in',
      transition: bIdx === 0 ? 'hard-cut' : 'smooth-pan',
      sfx: bIdx === 0 ? 'subtle-whoosh' : 'none',
      brollQuery: '',
      displayKeyword: '',
      graphicData: {},
      bullets: [],
      why: 'Aligned 1:1 to spoken clause timestamps & diarized active speaker',
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (bucket.length === 0) bucketStartIdx = i;
    bucket.push(w);

    const next = words[i + 1];
    const spanSec = w.end - bucket[0].start;
    const gap = next ? next.start - w.end : 0;
    const spkChanged = next && next.speaker && w.speaker && next.speaker !== w.speaker;
    const atPunct = /[.?!।]$/.test(w.word);

    if (
      !next ||
      (spkChanged && spanSec >= 1.5) ||
      (atPunct && spanSec >= 3.5) ||
      (gap > 0.48 && spanSec >= 3.0) ||
      (bucket.length >= 22 && spanSec >= 5.5)
    ) {
      flushBeat(i);
    }
  }

  // Merge tiny trailing beat (<1.2s) cleanly into previous if >1 beats exist
  if (beats.length > 1 && beats[beats.length - 1].endOffset - beats[beats.length - 1].startOffset < 1.2) {
    const tail = beats.pop();
    const prev = beats[beats.length - 1];
    prev.endOffset = tail.endOffset;
    prev.wordEndIdx = tail.wordEndIdx;
    prev.dialogue = `${prev.dialogue} ${tail.dialogue}`.trim();
  }
  return beats;
}

export function detectEmphasisWords(words = [], explicitList = []) {
  const stripPunct = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const spokenSet = new Set(words.map((w) => stripPunct(w.word)).filter(Boolean));
  const candidateTokens = (explicitList || []).flatMap((w) => String(w || '').split(/\s+/)).map(stripPunct).filter(Boolean);
  // Keep ONLY emphasis words that actually exist inside this clip's spoken transcript!
  const verified = Array.from(new Set(candidateTokens.filter((tok) => spokenSet.size === 0 || spokenSet.has(tok))));
  if (verified.length > 0) return verified.slice(0, 10);

  const fallback = [];
  const powerRegex = /^(\d+%?|\$?\d+[km]?|secret|truth|never|always|mistake|problem|money|focus|wrong|stop|million|crore|lakh|mindset|goal|succeed|galti|sabse|kyunki|paisa|mehnat|asli|perfect|time|future|decision|dreams)$/i;
  for (const w of words) {
    const clean = stripPunct(w.word);
    if ((powerRegex.test(clean) || clean.length >= 8) && !fallback.includes(clean)) fallback.push(clean);
  }
  return fallback.slice(0, 8);
}

export function hydrateReelsWithWords(reels, segments, creativePrefs = loadCreativePreferences(), captionLanguage = 'roman') {
  const personalities = EDITING_PERSONALITIES.map((p) => p.id);

  return reels.slice(0, 6).map((reel, idx) => {
    const snapped = snapRangeToSentenceBounds(segments, Math.max(0, Number(reel.startSec) || 0), Number(reel.endSec) || 25);
    const startSec = snapped.startSec;
    const endSec = snapped.endSec;
    const duration = Math.max(2, Number((endSec - startSec).toFixed(2)));
    const words = extractWordsForRange(segments, startSec, endSec, captionLanguage);
    const originalTranscript = words.map((w) => w.word).join(' ');
    const emphasisWords = detectEmphasisWords(words, reel.emphasisWords);
    const personality = EDITING_PERSONALITIES.some((p) => p.id === reel.personality)
      ? reel.personality
      : personalities[idx % personalities.length];

    const scenes =
      Array.isArray(reel.scenes) && reel.scenes.length > 0
        ? reel.scenes
        : buildCanonicalClauseBeats(words, reel.mainHook || reel.title, reel.category || 'Storytelling');

    const sfxCues =
      Array.isArray(reel.sfxCues) && reel.sfxCues.length > 0
        ? reel.sfxCues
        : scenes.filter((s) => s.sfx && s.sfx !== 'none').map((s) => ({ at: s.startOffset + 0.04, type: s.sfx }));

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
  const b2 = Number((duration * 0.48).toFixed(1));
  const b3 = Number((duration * 0.76).toFixed(1));
  const end = Number(duration.toFixed(1));
  const kw = (hookText || '').split(/\s+/).slice(0, 3).join(' ') || 'Key Shift';

  return [
    {
      label: 'OPENING HOOK',
      startOffset: 0,
      endOffset: b1,
      visualMode: 'speaker-only',
      speakerFocus: 'auto',
      cropTightness: 'tight',
      cameraMovement: 'subtle-punch-in',
      transition: 'hard-cut',
      sfx: 'subtle-whoosh',
      brollQuery: '',
      displayKeyword: kw,
      graphicData: {},
      what: 'Tight single-speaker center framing on the opening hook',
      how: 'Centers active speaker cleanly with lower-third animated captions',
      why: 'Creates immediate human eye-contact and curiosity gap',
    },
    {
      label: 'EXPLANATION',
      startOffset: b1,
      endOffset: b2,
      visualMode: 'speaker-only',
      speakerFocus: 'auto',
      cropTightness: 'medium',
      cameraMovement: 'smooth-pan',
      transition: 'smooth-pan',
      sfx: 'none',
      brollQuery: '',
      displayKeyword: '',
      graphicData: {},
      what: 'Tracks active speaker turns naturally across conversational setup',
      how: 'Audiovisual framing follows whoever is currently speaking',
      why: 'Maintains authentic multi-camera podcast rhythm',
    },
    {
      label: 'KEY POINT',
      startOffset: b2,
      endOffset: b3,
      visualMode: prefs.motionRestraint === 'minimal' ? 'speaker-only' : 'kinetic-callout',
      speakerFocus: 'auto',
      cropTightness: 'medium',
      cameraMovement: 'slow-push-in',
      transition: 'hard-cut',
      sfx: 'soft-pop',
      brollQuery: '',
      displayKeyword: kw,
      graphicData: { keyword: kw, label: category || 'Key Insight' },
      what: 'Highlights the central insight with a non-blocking editorial callout',
      how: 'Upper-safe keyword callout preserves speaker visibility',
      why: 'Reinforces viewer comprehension at the emotional peak',
    },
    {
      label: 'PAYOFF',
      startOffset: b3,
      endOffset: end,
      visualMode: 'speaker-only',
      speakerFocus: 'auto',
      cropTightness: 'tight',
      cameraMovement: 'subtle-punch-in',
      transition: 'hard-cut',
      sfx: 'impact-hit',
      brollQuery: '',
      displayKeyword: '',
      graphicData: {},
      what: 'Returns to tight active-speaker close-up for the closing payoff',
      how: 'Lets final spoken thought finish cleanly without cutting off',
      why: 'Delivers human closure and replay motivation',
    },
  ];
}

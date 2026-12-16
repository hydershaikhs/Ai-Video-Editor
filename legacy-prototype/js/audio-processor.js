/**
 * 1-3 Hour Podcast Audio Chunker & Transcript Parser (Client-Side)
 * - <= 220 MB: Fast native AudioContext 16kHz Mono WAV chunking (~3.5 MB / 110s)
 * - > 220 MB (Up to 4 GB 3-hour MP4/MOV): Uses FFmpeg.wasm WORKERFS mount (zero multi-GB RAM copy)
 *   to extract compact 48kbps MP3 speech chunks (~660 KB / 110s) cleanly under Vercel's 4.5 MB limit.
 */

export function formatTimecode(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSrtTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

export function parseTimeToSeconds(tc) {
  const clean = tc.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(clean) || 0;
}

export async function probeMediaFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
    const el = document.createElement(isAudio ? 'audio' : 'video');
    el.preload = 'metadata';
    el.muted = true;

    el.onloadedmetadata = () => {
      resolve({
        url,
        isAudio,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        width: el.videoWidth || 1920,
        height: el.videoHeight || 1080,
        sizeBytes: file.size,
        name: file.name,
      });
    };

    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Unsupported or corrupted media file. Supported: MP4, WebM, MOV, MP3, WAV, M4A.'));
    };

    el.src = url;
  });
}

export function encodeWav16k(samples, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function toSameOriginBlobUrl(url, mimeType, transform = null) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
  if (transform) {
    const code = transform(await res.text());
    return URL.createObjectURL(new Blob([code], { type: mimeType }));
  }
  const buf = await res.arrayBuffer();
  return URL.createObjectURL(new Blob([buf], { type: mimeType }));
}

let sharedFfmpeg = null;
export async function getFFmpegInstance(onLog = () => {}) {
  if (sharedFfmpeg) return sharedFfmpeg;
  const baseEsm = 'https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/esm';
  const coreBase = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
  const { FFmpeg } = await import(`${baseEsm}/index.js`);

  // Create same-origin blob: URLs so browser never throws cross-origin Worker SecurityError
  const [classWorkerURL, coreURL, wasmURL] = await Promise.all([
    toSameOriginBlobUrl(`${baseEsm}/worker.js`, 'application/javascript', (code) =>
      code
        .replace(/from\s+["']\.\/const\.js["']/g, `from "${baseEsm}/const.js"`)
        .replace(/from\s+["']\.\/errors\.js["']/g, `from "${baseEsm}/errors.js"`)
    ),
    toSameOriginBlobUrl(`${coreBase}/ffmpeg-core.js`, 'application/javascript'),
    toSameOriginBlobUrl(`${coreBase}/ffmpeg-core.wasm`, 'application/wasm'),
  ]);

  const ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({ message }) => onLog(message));
  await ffmpeg.load({ classWorkerURL, coreURL, wasmURL });
  sharedFfmpeg = ffmpeg;
  return ffmpeg;
}

/**
 * Extract lightweight 16kHz speech chunks without ever sending multi-GB video to Vercel.
 * - Direct browser Groq key: uses 45-min 24kbps MP3 chunks (~8.1 MB, < 25 MB Groq limit) -> 1-hr podcast = 2 chunks!
 * - Vercel /api/transcribe proxy: uses 22-min 24kbps MP3 chunks (~3.9 MB, < 4.5 MB Vercel limit) -> 1-hr podcast = 3 chunks!
 */
export async function extractAudioChunks(file, durationSec, onProgress = () => {}, options = {}) {
  const MAX_DIRECT_DECODE_BYTES = 120 * 1024 * 1024;
  const useVercelProxy = Boolean(options.useVercelProxy);
  const CHUNK_SECONDS = options.chunkSeconds || (useVercelProxy ? 115 : 580);
  const isLongPodcast = durationSec && durationSec > 900;

  if (file.size <= MAX_DIRECT_DECODE_BYTES && !isLongPodcast && !options.forceFfmpeg) {
    try {
      onProgress(10, 'Decoding audio track in browser...');
      const arrayBuf = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      onProgress(32, 'Downsampling to 16kHz mono speech...');
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const totalDuration = decoded.duration;
      const sampleRate = 16000;

      const offline = new OfflineAudioContext(1, Math.ceil(totalDuration * sampleRate), sampleRate);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      const channelData = rendered.getChannelData(0);
      await ctx.close();

      const chunks = [];
      const samplesPerChunk = CHUNK_SECONDS * sampleRate;
      const totalChunks = Math.max(1, Math.ceil(channelData.length / samplesPerChunk));

      for (let i = 0; i < totalChunks; i++) {
        const startSample = i * samplesPerChunk;
        const endSample = Math.min(channelData.length, startSample + samplesPerChunk);
        const slice = channelData.subarray(startSample, endSample);
        chunks.push({
          index: i,
          startSec: startSample / sampleRate,
          endSec: endSample / sampleRate,
          blob: encodeWav16k(slice, sampleRate),
          filename: `chunk_${i}.wav`,
        });
        onProgress(40 + Math.round(((i + 1) / totalChunks) * 55), `Prepared audio chunk ${i + 1}/${totalChunks}`);
      }
      return chunks;
    } catch (err) {
      console.warn('Direct AudioContext decode fallback to FFmpeg WORKERFS:', err);
    }
  }

  // Large 1-3 hour video (>220MB): Zero-RAM-copy WORKERFS mount via FFmpeg.wasm
  onProgress(15, 'Large podcast detected — mounting file stream via FFmpeg.wasm (no RAM spike)...');
  const ffmpeg = await getFFmpegInstance();
  try {
    await ffmpeg.createDir('/input');
  } catch {}
  await ffmpeg.mount('WORKERFS', { files: [file] }, '/input');

  try {
    const MP3_CHUNK_SEC = options.singleAudio ? 14400 : (options.chunkSeconds || (useVercelProxy ? 1320 : 2700));
    onProgress(
      35,
      options.singleAudio
        ? 'Extracting fast 24kbps speech track for 1-shot transcription...'
        : `Extracting compact 24kbps MP3 chunks (~${Math.round(MP3_CHUNK_SEC / 60)} min each)...`
    );
    await ffmpeg.exec([
      '-i', `/input/${file.name}`,
      '-vn',
      '-ar', '16000',
      '-ac', '1',
      '-f', 'segment',
      '-segment_time', String(MP3_CHUNK_SEC),
      '-c:a', 'libmp3lame',
      '-b:a', '24k',
      'out_%03d.mp3',
    ]);

    const chunks = [];
    for (let i = 0; i < 240; i++) {
      const name = `out_${String(i).padStart(3, '0')}.mp3`;
      try {
        const data = await ffmpeg.readFile(name);
        if (!data || data.length === 0) break;
        chunks.push({
          index: i,
          startSec: i * MP3_CHUNK_SEC,
          endSec: Math.min(durationSec || (i + 1) * MP3_CHUNK_SEC, (i + 1) * MP3_CHUNK_SEC),
          blob: new Blob([data.buffer], { type: 'audio/mpeg' }),
          filename: name,
        });
        await ffmpeg.deleteFile(name);
      } catch {
        break;
      }
    }

    if (!chunks.length) {
      throw new Error('FFmpeg produced zero audio chunks. Ensure the file has an audio track.');
    }
    onProgress(100, `Extracted ${chunks.length} lightweight MP3 speech chunks!`);
    return chunks;
  } finally {
    try {
      await ffmpeg.unmount('/input');
    } catch {}
  }
}

export function parseTranscriptText(rawText) {
  const text = (rawText || '').trim();
  if (!text) return [];

  const blocks = text.replace(/\r\n/g, '\n').split(/\n\n+/);
  const segments = [];
  const timeRangeRegex = /(\d{1,2}:?\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})/;

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length || lines[0] === 'WEBVTT') continue;

    let timeMatch = null;
    let textStartIdx = 0;
    for (let i = 0; i < Math.min(2, lines.length); i++) {
      const m = lines[i].match(timeRangeRegex);
      if (m) {
        timeMatch = m;
        textStartIdx = i + 1;
        break;
      }
    }

    if (timeMatch) {
      const start = parseTimeToSeconds(timeMatch[1]);
      const end = Math.max(start + 0.5, parseTimeToSeconds(timeMatch[2]));
      const segText = lines.slice(textStartIdx).join(' ').replace(/<[^>]+>/g, '').trim();
      if (segText) {
        segments.push({ start, end, text: segText, words: interpolateWords(segText, start, end) });
      }
    }
  }

  if (segments.length > 0) return segments;

  const lineRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–:]?\s*(.+)$/;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const timedLines = [];
  for (const line of lines) {
    const m = line.match(lineRegex);
    if (m) timedLines.push({ start: parseTimeToSeconds(m[1]), text: m[2].trim() });
  }

  if (timedLines.length > 0) {
    for (let i = 0; i < timedLines.length; i++) {
      const start = timedLines[i].start;
      const nextStart = timedLines[i + 1]?.start;
      const wordCount = timedLines[i].text.split(/\s+/).length;
      const end = nextStart && nextStart > start ? Math.min(nextStart, start + Math.max(2, wordCount * 0.42)) : start + Math.max(2, wordCount * 0.4);
      segments.push({
        start,
        end,
        text: timedLines[i].text,
        words: interpolateWords(timedLines[i].text, start, end),
      });
    }
    return segments;
  }

  const words = text.split(/\s+/).filter(Boolean);
  let cursor = 0;
  for (let i = 0; i < words.length; i += 10) {
    const chunkWords = words.slice(i, i + 10);
    const dur = Math.max(2.2, chunkWords.length / 2.7);
    const chunkText = chunkWords.join(' ');
    segments.push({
      start: cursor,
      end: cursor + dur,
      text: chunkText,
      words: interpolateWords(chunkText, cursor, cursor + dur),
    });
    cursor += dur;
  }
  return segments;
}

export function interpolateWords(text, start, end) {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const totalDur = Math.max(0.4, end - start);
  const totalChars = tokens.reduce((acc, w) => acc + Math.max(2, w.length), 0);
  let t = start;
  return tokens.map((word) => {
    const weight = Math.max(2, word.length) / totalChars;
    const wDur = totalDur * weight;
    const item = { word, start: t, end: t + wDur };
    t += wDur;
    return item;
  });
}

/**
 * Re-align edited subtitle text onto existing word timestamps without destroying timing sync.
 */
export function alignEditedWords(newText, existingWords = [], clipDuration = 25) {
  const newTokens = newText.split(/\s+/).filter(Boolean);
  if (!newTokens.length) return [];
  if (!existingWords.length) return interpolateWords(newText, 0, clipDuration);

  // If word count matches closely, keep exact timestamps 1:1
  if (newTokens.length === existingWords.length) {
    return newTokens.map((word, i) => ({
      word,
      start: existingWords[i].start,
      end: existingWords[i].end,
    }));
  }

  // Otherwise map across original word start/end span proportionally
  const firstStart = existingWords[0].start;
  const lastEnd = Math.max(firstStart + 1, existingWords[existingWords.length - 1].end);
  return newTokens.map((word, idx) => {
    const pos = idx / newTokens.length;
    const nextPos = (idx + 1) / newTokens.length;
    const refA = existingWords[Math.min(existingWords.length - 1, Math.floor(pos * existingWords.length))];
    const refB = existingWords[Math.min(existingWords.length - 1, Math.floor(nextPos * existingWords.length))];
    const start = refA.start;
    const end = Math.max(start + 0.12, refB.end <= start ? start + (lastEnd - firstStart) / newTokens.length : refB.end);
    return { word, start, end };
  });
}

const LOANWORD_ROMAN_MAP = {
  'क्या': 'kya', 'क्यूँ': 'kyun', 'क्यों': 'kyun', 'क्योंकि': 'kyunki', 'क्यूंकि': 'kyunki',
  'नहीं': 'nahi', 'नही': 'nahi', 'हैं': 'hain', 'है': 'hai', 'हो': 'ho', 'था': 'tha', 'थे': 'the', 'थी': 'thi',
  'में': 'mein', 'से': 'se', 'को': 'ko', 'का': 'ka', 'की': 'ki', 'के': 'ke', 'और': 'aur', 'पर': 'par', 'भी': 'bhi',
  'तो': 'toh', 'ये': 'ye', 'यह': 'yeh', 'वो': 'wo', 'वह': 'woh', 'इस': 'is', 'उस': 'us', 'जो': 'jo',
  'तुम': 'tum', 'तुम्हे': 'tumhe', 'तुम्हें': 'tumhe', 'तुम्हारा': 'tumhaara', 'तुम्हारी': 'tumhaari', 'तुम्हारे': 'tumhaare',
  'हम': 'hum', 'हमारा': 'hamaara', 'आप': 'aap', 'मैं': 'main', 'मेरा': 'mera', 'मेरी': 'meri', 'खुद': 'khud',
  'लोग': 'log', 'ज्यादातर': 'zyaadaatar', 'ज़्यादातर': 'zyaadaatar', 'हमेशा': 'hamesha', 'कोई': 'koi',
  'जानते': 'jaante', 'करते': 'karte', 'करना': 'karna', 'करने': 'karne', 'करो': 'karo', 'करता': 'karta',
  'रहते': 'rahte', 'पाते': 'paate', 'याद': 'yaad', 'रखना': 'rakhna', 'आयेगा': 'aayega', 'आएगा': 'aayega',
  'बदलने': 'badalne', 'उठना': 'uthna', 'होगा': 'hoga', 'होगी': 'hogi', 'मेहनत': 'mehnat', 'करनी': 'karni',
  'अपने': 'apne', 'लड़ना': 'ladna', 'लड़ना': 'ladna', 'आज': 'aaj', 'शुरू': 'shuru', 'लेकिन': 'lekin', 'लिए': 'liye',
  'परफेक्ट': 'perfect', 'टाइम': 'time', 'वेट': 'wait', 'लाइफ': 'life', 'ग्रो': 'grow', 'ड्रीम्स': 'dreams',
  'फ्यूचर': 'future', 'डिसिशन': 'decision', 'डिपेंड': 'depend', 'बिजनेस': 'business', 'प्रॉब्लम': 'problem',
  'मैनेजमेंट': 'management', 'मनी': 'money', 'फोकस': 'focus', 'वीडियो': 'video', 'पॉडकास्ट': 'podcast',
  'सीक्रेट': 'secret', 'सिस्टम': 'system', 'मिस्टेक': 'mistake', 'रिजल्ट': 'result', 'स्टार्ट': 'start',
  'करियर': 'career', 'फेल': 'fail', 'सक्सेस': 'success', 'टीम': 'team', 'मार्केटिंग': 'marketing',
  'कस्टमर': 'customer', 'प्रोडक्ट': 'product', 'कंपनी': 'company', 'पैसा': 'paisa', 'असली': 'asli', 'गलती': 'galti',
  'کیوں': 'kyun', 'کیونکہ': 'kyunki', 'نہیں': 'nahi', 'ہیں': 'hain', 'ہے': 'hai', 'میں': 'mein', 'اور': 'aur',
  'تم': 'tum', 'آپ': 'aap', 'ہم': 'hum', 'وہ': 'wo', 'یہ': 'ye', 'لوگ': 'log', 'وقت': 'waqt', 'محنت': 'mehnat',
  'زندگی': 'zindagi', 'خواب': 'khwaab', 'فیصلہ': 'faisla', 'آج': 'aaj', 'کل': 'kal', 'شروع': 'shuru',
};

const DEVA_CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f', 'य़': 'y',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f', 'य़': 'y',
};
const DEVA_INDEP_VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e',
};
const DEVA_MATRAS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const URDU_MAP = {
  'ا': 'a', 'آ': 'aa', 'ب': 'b', 'پ': 'p', 'ت': 't', 'ٹ': 't', 'ث': 's', 'ج': 'j', 'چ': 'ch',
  'ح': 'h', 'خ': 'kh', 'د': 'd', 'ڈ': 'd', 'ذ': 'z', 'ر': 'r', 'ڑ': 'r', 'ز': 'z', 'ژ': 'zh',
  'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'z', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f',
  'ق': 'q', 'ک': 'k', 'گ': 'g', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ں': 'n', 'و': 'o', 'ہ': 'h',
  'ھ': 'h', 'ء': '', 'ی': 'i', 'ے': 'e', 'ئ': 'y',
};

export function transliterateWordToRoman(word = '') {
  const raw = String(word || '');
  if (!/[\u0900-\u097F\u0600-\u06FF]/.test(raw)) return raw; // English/Latin completely untouched!

  const m = raw.match(/^([^a-zA-Z0-9\u0900-\u097F\u0600-\u06FF]*)(.*?)([^a-zA-Z0-9\u0900-\u097F\u0600-\u06FF]*)$/);
  const lead = m ? m[1] : '';
  const core = (m ? m[2] : raw).replace(/\u0964/g, '.');
  let trail = (m ? m[3] : '').replace(/\u0964/g, '.');
  if (core.endsWith('।')) trail = '.' + trail;
  const cleanCore = core.replace(/[।\u200C\u200D]/g, '');

  if (LOANWORD_ROMAN_MAP[cleanCore]) return `${lead}${LOANWORD_ROMAN_MAP[cleanCore]}${trail}`;

  // Phonetic Devanagari syllable converter
  if (/[\u0900-\u097F]/.test(cleanCore)) {
    const chars = Array.from(cleanCore);
    let out = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const next = chars[i + 1] || '';
      if (ch === '\u093C' || ch === '\u200D' || ch === '\u200C') continue;
      if (DEVA_INDEP_VOWELS[ch]) {
        out += DEVA_INDEP_VOWELS[ch];
        continue;
      }
      if (DEVA_CONSONANTS[ch] || (next === '\u093C' && DEVA_CONSONANTS[ch + next])) {
        const consKey = next === '\u093C' && DEVA_CONSONANTS[ch + next] ? ch + next : ch;
        if (next === '\u093C' && DEVA_CONSONANTS[ch + next]) i++;
        const cons = DEVA_CONSONANTS[consKey];
        const after = chars[i + 1] || '';
        out += cons;
        if (after === '्') {
          i++; // Virama suppresses inherent 'a'
        } else if (DEVA_MATRAS[after]) {
          out += DEVA_MATRAS[after];
          i++;
        } else if (i < chars.length - 1 && after !== 'ं' && after !== 'ँ') {
          out += 'a';
        }
        continue;
      }
      if (ch === 'ं' || ch === 'ँ') {
        out += 'n';
        continue;
      }
      if (ch === 'ः') {
        out += 'h';
        continue;
      }
      out += ch;
    }
    return `${lead}${out || cleanCore}${trail}`;
  }

  // Perso-Arabic Urdu basic converter
  let uOut = '';
  for (const ch of Array.from(cleanCore)) {
    uOut += URDU_MAP[ch] !== undefined ? URDU_MAP[ch] : ch;
  }
  return `${lead}${uOut || cleanCore}${trail}`;
}

export function preserveWordsInLanguage(words = [], captionLanguage = 'roman') {
  const needsRoman = captionLanguage === 'roman' || captionLanguage === 'hinglish';
  if (!needsRoman) return words.map((w) => ({ ...w }));
  return words.map((w, idx) => {
    let roman = transliterateWordToRoman(w.word);
    if (idx === 0 && /^[a-z]/.test(roman)) roman = roman[0].toUpperCase() + roman.slice(1);
    return { ...w, word: roman };
  });
}

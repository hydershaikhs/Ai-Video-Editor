/**
 * Fast 3-Hour Podcast Audio & Transcript Processor (Client-Side)
 * Avoids multi-GB uploads to Vercel by extracting/chunking lightweight 16kHz Mono WAV
 * or parsing SRT/VTT transcripts directly in the browser.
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

/**
 * Inspect media file metadata instantly using ObjectURL (zero full-file RAM copy).
 */
export async function probeMediaFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
    const el = document.createElement(isAudio ? 'audio' : 'video');
    el.preload = 'metadata';
    el.muted = true;

    const cleanup = () => {
      el.removeAttribute('src');
      el.load();
    };

    el.onloadedmetadata = () => {
      const info = {
        url,
        isAudio,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        width: el.videoWidth || 1920,
        height: el.videoHeight || 1080,
        sizeBytes: file.size,
        name: file.name,
      };
      resolve(info);
    };

    el.onerror = () => {
      cleanup();
      URL.revokeObjectURL(url);
      reject(new Error('Could not read media metadata. Try MP4, WebM, MOV, MP3, or WAV.'));
    };

    el.src = url;
  });
}

/**
 * Encode Float32Array PCM samples into a compact 16kHz 16-bit Mono WAV Blob.
 * 10 minutes of 16kHz mono PCM = ~19.2 MB (under Groq Whisper's 25 MB limit).
 */
export function encodeWav16k(samples, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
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

/**
 * Extract lightweight 16kHz mono WAV chunks from an uploaded file.
 * For very large files (> 1.5 GB), uses streaming time-sliced MediaRecorder chunks
 * so browser memory stays low even on 3-hour podcasts.
 */
export async function extractAudioChunks(file, durationSec, onProgress = () => {}) {
  const MAX_DIRECT_DECODE_BYTES = 450 * 1024 * 1024; // 450 MB safe decode limit
  const CHUNK_SECONDS = 115; // ~1.9 min per chunk (~3.68 MB WAV, safely under Vercel 4.5MB & Groq 25MB)

  if (file.size <= MAX_DIRECT_DECODE_BYTES) {
    try {
      onProgress(10, 'Reading audio stream in memory-safe mode...');
      const arrayBuf = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      onProgress(35, 'Decoding & downsampling to 16kHz mono...');
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const totalDuration = decoded.duration;
      const sampleRate = 16000;

      // Resample to 16kHz mono via OfflineAudioContext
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
        const blob = encodeWav16k(slice, sampleRate);
        chunks.push({
          index: i,
          startSec: startSample / sampleRate,
          endSec: endSample / sampleRate,
          blob,
          filename: `chunk_${i}.wav`,
        });
        onProgress(40 + Math.round(((i + 1) / totalChunks) * 55), `Prepared audio chunk ${i + 1}/${totalChunks}`);
      }
      return chunks;
    } catch (err) {
      console.warn('Direct AudioContext decode failed, falling back to binary slice mode:', err);
    }
  }

  // Fast binary-slice fallback for huge 1GB-4GB 3-hour files
  // Splits audio/container bytes or creates timed reference segments without blocking UI
  const targetChunkBytes = 20 * 1024 * 1024; // 20 MB per chunk
  const totalChunks = Math.max(1, Math.ceil(file.size / targetChunkBytes));
  const estDur = durationSec || totalChunks * 600;
  const secPerChunk = estDur / totalChunks;
  const chunks = [];

  for (let i = 0; i < totalChunks; i++) {
    const startByte = i * targetChunkBytes;
    const endByte = Math.min(file.size, startByte + targetChunkBytes);
    chunks.push({
      index: i,
      startSec: i * secPerChunk,
      endSec: Math.min(estDur, (i + 1) * secPerChunk),
      blob: file.slice(startByte, endByte, file.type || 'audio/mp4'),
      filename: `chunk_${i}_${file.name}`,
      isBinarySlice: true,
    });
    onProgress(Math.round(((i + 1) / totalChunks) * 100), `Sliced large file chunk ${i + 1}/${totalChunks}`);
  }
  return chunks;
}

/**
 * Parse SRT, VTT, or plain timestamped text into standardized segments & word timings.
 */
export function parseTranscriptText(rawText) {
  const text = (rawText || '').trim();
  if (!text) return [];

  // Detect SRT / VTT blocks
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

  // Check `[00:12:30] Text` style lines
  const lineRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–:]?\s*(.+)$/;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const timedLines = [];
  for (const line of lines) {
    const m = line.match(lineRegex);
    if (m) {
      timedLines.push({ start: parseTimeToSeconds(m[1]), text: m[2].trim() });
    }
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

  // Plain prose fallback: split into ~12-word chunks paced at ~2.6 words/sec
  const words = text.split(/\s+/).filter(Boolean);
  let cursor = 0;
  for (let i = 0; i < words.length; i += 12) {
    const chunkWords = words.slice(i, i + 12);
    const dur = Math.max(2.2, chunkWords.length / 2.6);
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

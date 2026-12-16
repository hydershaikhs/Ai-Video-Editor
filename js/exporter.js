/**
 * Zero-Watermark 9:16 Reel Exporter, SRT Generator & Editorial Storyboard Sheet
 */

import { formatSrtTime, formatTimecode } from './audio-processor.js';
import { ReelCanvasRenderer } from './canvas-renderer.js';
import { createDemoAudioStream } from './demo-podcast.js';

export function pickBestMimeType() {
  const candidates = [
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const type of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(type)) return type;
  }
  return 'video/webm';
}

export async function exportReelVideo({
  reel,
  mediaUrl = null,
  isAudioOnly = true,
  settings = {},
  resolution = { width: 1080, height: 1920 },
  onProgress = () => {},
}) {
  const offCanvas = document.createElement('canvas');
  const renderer = new ReelCanvasRenderer(offCanvas);
  renderer.setResolution(resolution.width, resolution.height);

  const mimeType = pickBestMimeType();
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  const fps = 30;
  const videoStream = offCanvas.captureStream(fps);

  let mediaEl = null;
  let audioCtx = null;
  let demoAudio = null;
  const combinedStream = new MediaStream();
  videoStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));

  if (mediaUrl) {
    mediaEl = document.createElement(isAudioOnly ? 'audio' : 'video');
    mediaEl.src = mediaUrl;
    mediaEl.crossOrigin = 'anonymous';
    mediaEl.preload = 'auto';
    mediaEl.muted = false;

    await new Promise((resolve, reject) => {
      mediaEl.onloadedmetadata = resolve;
      mediaEl.onerror = () => reject(new Error('Failed to load source media for export.'));
    });

    mediaEl.currentTime = reel.startSec;
    await new Promise((resolve) => {
      mediaEl.onseeked = resolve;
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    const srcNode = audioCtx.createMediaElementSource(mediaEl);
    const dest = audioCtx.createMediaStreamDestination();
    srcNode.connect(dest);
    dest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
  } else {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    demoAudio = createDemoAudioStream(audioCtx);
    demoAudio.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
  }

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: resolution.width >= 1080 ? 8_500_000 : 4_800_000,
  });

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const donePromise = new Promise((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      resolve({ blob, ext, filename: `${sanitizeFilename(reel.title)}_9x16.${ext}` });
    };
  });

  recorder.start(250);
  if (mediaEl) await mediaEl.play();

  const startWall = performance.now();
  const duration = Math.max(2, reel.duration);

  await new Promise((resolve) => {
    const step = () => {
      const clipTime = mediaEl
        ? Math.max(0, mediaEl.currentTime - reel.startSec)
        : (performance.now() - startWall) / 1000;

      renderer.renderFrame({
        reel,
        clipTimeSec: clipTime,
        videoEl: mediaEl,
        isAudioOnly,
        settings: { ...settings, panX: reel.panX ?? settings.panX ?? 0 },
        showSafeZones: false,
      });

      const pct = Math.min(99, Math.round((clipTime / duration) * 100));
      onProgress(pct, `Rendering ${resolution.width}×${resolution.height} (No Watermark) • ${clipTime.toFixed(1)}s / ${duration.toFixed(1)}s`);

      if (clipTime >= duration || (mediaEl && mediaEl.ended)) {
        resolve();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  recorder.stop();
  if (mediaEl) {
    mediaEl.pause();
    mediaEl.removeAttribute('src');
  }
  if (demoAudio) demoAudio.stop();
  if (audioCtx) {
    try {
      await audioCtx.close();
    } catch {}
  }

  onProgress(100, 'Finalizing clean 9:16 video...');
  return donePromise;
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function buildReelSrt(reel) {
  const words = reel.words || [];
  if (!words.length) return '';
  const lines = [];
  const CHUNK = 3;
  let index = 1;
  for (let i = 0; i < words.length; i += CHUNK) {
    const group = words.slice(i, i + CHUNK);
    const start = group[0].start;
    const end = Math.max(start + 0.3, group[group.length - 1].end);
    lines.push(`${index}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${group.map((w) => w.word).join(' ')}\n`);
    index++;
  }
  return lines.join('\n');
}

export function buildStoryboardSheet(reel) {
  const header = [
    `AI VIDEO EDITOR — EDITORIAL PODCAST STORYBOARD & SEO PACK`,
    `Title: ${reel.title}`,
    `Category: ${reel.category} | Viral Score: ${reel.viralScore}/100`,
    `Source Timecode: ${formatTimecode(reel.startSec)} -> ${formatTimecode(reel.endSec)} (${reel.duration.toFixed(1)}s)`,
    `Problem Solved: ${reel.problemSolved}`,
    `Why Selected: ${reel.whySelected}`,
    ``,
    `=== INSTAGRAM / FACEBOOK / TIKTOK SEO ===`,
    `SEO Reel Title: ${reel.seo?.reelTitle || reel.title}`,
    `Caption:\n${reel.seo?.caption || ''}`,
    `Hashtags: ${reel.seo?.hashtags || ''}`,
    ``,
    `=== RESTRAINED STORYBOARD (WHAT / HOW / WHY) ===`,
  ];

  const scenes = (reel.scenes || []).map(
    (s, i) =>
      `${i + 1}. [${s.label}] ${s.startOffset}s - ${s.endOffset}s | Cam: ${s.cameraMotion} | Graphic: ${s.showGraphic ? s.graphicText : 'OFF'} | SFX: ${s.sfx}\n` +
      `   WHAT: ${s.what || s.directorNote || ''}\n` +
      `   HOW:  ${s.how || ''}\n` +
      `   WHY:  ${s.why || ''}`
  );

  const script = `\n=== SPOKEN SCRIPT ===\n${(reel.words || []).map((w) => w.word).join(' ')}`;
  return [...header, ...scenes, script].join('\n');
}

function sanitizeFilename(name) {
  return (name || 'podcast_reel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
}

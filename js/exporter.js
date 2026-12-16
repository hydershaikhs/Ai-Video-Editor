/**
 * Zero-Watermark 9:16 Reel Exporter with Active-Speaker Tracking + Cinema Sound Effects
 */

import { formatSrtTime, formatTimecode } from './audio-processor.js';
import { ReelCanvasRenderer } from './canvas-renderer.js';
import { createDemoAudioStream } from './demo-podcast.js';
import { CinemaSoundEngine } from './sound-design.js';
import { ActiveSpeakerTracker } from './speaker-tracker.js';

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
  brollManager = null,
  settings = {},
  resolution = { width: 1080, height: 1920 },
  onProgress = () => {},
}) {
  const offCanvas = document.createElement('canvas');
  const renderer = new ReelCanvasRenderer(offCanvas);
  renderer.setResolution(resolution.width, resolution.height);

  const tracker = new ActiveSpeakerTracker();
  tracker.reset(reel.hostLeftPan ?? -56);
  const sfxEngine = new CinemaSoundEngine();

  const mimeType = pickBestMimeType();
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  const videoStream = offCanvas.captureStream(30);

  let mediaEl = null;
  let audioCtx = null;
  let demoAudio = null;
  let audioDest = null;
  const combinedStream = new MediaStream();
  videoStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioCtx();
  audioDest = audioCtx.createMediaStreamDestination();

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

    const srcNode = audioCtx.createMediaElementSource(mediaEl);
    srcNode.connect(audioDest);
    audioDest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
  } else {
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
  const enableSfx = settings.enableSfx !== false;

  await new Promise((resolve) => {
    const step = () => {
      const clipTime = mediaEl
        ? Math.max(0, mediaEl.currentTime - reel.startSec)
        : (performance.now() - startWall) / 1000;

      const activeSceneIdx = (reel.scenes || []).findIndex((s) => clipTime >= s.startOffset && clipTime <= s.endOffset);
      const activeScene = activeSceneIdx >= 0 ? reel.scenes[activeSceneIdx] : null;

      if (enableSfx) {
        if (reel.sfxCues?.length) {
          sfxEngine.triggerSfxCues(audioCtx, audioDest, reel.id, reel.sfxCues, clipTime, 0.45);
        } else if (activeScene) {
          sfxEngine.triggerIfBeatEntered(audioCtx, audioDest, reel.id, activeSceneIdx, activeScene, clipTime, 0.45);
        }
      }

      const activePanX = tracker.update({
        videoEl: mediaEl,
        speakerFocus: activeScene?.speakerFocus || 'auto',
        hostLeftPan: reel.hostLeftPan ?? -56,
        guestRightPan: reel.guestRightPan ?? 56,
        clipTimeSec: clipTime,
        transition: activeScene?.transition || 'smooth',
      });

      const brollAsset =
        brollManager && activeScene?.visualMode === 'broll-cutaway' && activeScene?.brollQuery
          ? brollManager.getAsset(activeScene.brollQuery)
          : null;

      renderer.renderFrame({
        reel,
        clipTimeSec: clipTime,
        videoEl: mediaEl,
        isAudioOnly,
        brollAsset,
        settings: {
          ...settings,
          hostLeftPan: reel.hostLeftPan ?? -56,
          guestRightPan: reel.guestRightPan ?? 56,
        },
        activePanX,
        activeSide: tracker.activeSide,
        showSafeZones: false,
      });

      const pct = Math.min(99, Math.round((clipTime / duration) * 100));
      onProgress(pct, `Rendering ${resolution.width}×${resolution.height} (SFX + Speaker Cut) • ${clipTime.toFixed(1)}s / ${duration.toFixed(1)}s`);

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
    `AI VIDEO EDITOR — EDITORIAL STORYBOARD, SPEAKER CUTS & SEO PACK`,
    `Title: ${reel.title} | Template: ${reel.templateId}`,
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
    `=== STORYBOARD (SPEAKER FOCUS / TRANSITION / SFX / WHAT-HOW-WHY) ===`,
  ];

  const scenes = (reel.scenes || []).map(
    (s, i) =>
      `${i + 1}. [${s.label}] ${s.startOffset}s - ${s.endOffset}s | Speaker: ${s.speakerFocus} | Trans: ${s.transition} | Cam: ${s.cameraMotion} | Graphic: ${s.showGraphic ? s.graphicText : 'OFF'} | SFX: ${s.sfx}\n` +
      `   WHAT: ${s.what || ''}\n` +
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

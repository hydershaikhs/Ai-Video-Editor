/**
 * Hybrid 1080x1920 MP4 (H.264 + AAC) & ZIP Exporter
 * - Supports 3-bus mixed audio routed through soft-knee DynamicsCompressor limiter (zero clipping)
 * - Uses full audiovisual ActiveSpeakerTracker + Face Calibration + Diarized Segments
 * - Transcodes MediaRecorder WebM -> true H.264 + AAC MP4 via FFmpeg.wasm when browser records WebM
 * - Packages all selected reels + SRT + Storyboard/SEO into a real `.zip` archive
 */

import { formatSrtTime, formatTimecode, getFFmpegInstance } from './audio-processor.js';
import { ReelCanvasRenderer } from './canvas-renderer.js';
import { CinemaSoundEngine } from './sound-design.js';
import { ActiveSpeakerTracker } from './speaker-tracker.js';
import { createZipBlob } from './zip-builder.js';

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

async function transcodeWebmToMp4(webmBlob, onProgress = () => {}) {
  try {
    onProgress(92, 'Converting to H.264 + AAC MP4 (1080×1920)...');
    const ffmpeg = await getFFmpegInstance();
    const inputBytes = new Uint8Array(await webmBlob.arrayBuffer());
    await ffmpeg.writeFile('render_in.webm', inputBytes);
    await ffmpeg.exec([
      '-y',
      '-i', 'render_in.webm',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      'render_out.mp4',
    ]);
    const mp4Bytes = await ffmpeg.readFile('render_out.mp4');
    await ffmpeg.deleteFile('render_in.webm').catch(() => {});
    await ffmpeg.deleteFile('render_out.mp4').catch(() => {});
    return { blob: new Blob([mp4Bytes.buffer], { type: 'video/mp4' }), ext: 'mp4', transcoded: true };
  } catch (err) {
    console.warn('FFmpeg.wasm MP4 transcode unavailable, delivering WebM fallback:', err);
    return { blob: webmBlob, ext: 'webm', transcoded: false };
  }
}

export async function exportReelVideo({
  reel,
  segments = [],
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
  tracker.reset(reel.speakerProfile || null);
  tracker.setPanOverrides(reel.hostLeftPan ?? -56, reel.guestRightPan ?? 56, reel.speakerProfile);
  const sfxEngine = new CinemaSoundEngine();

  const mimeType = pickBestMimeType();
  const videoStream = offCanvas.captureStream(30);

  let mediaEl = null;
  let audioCtx = null;
  let bgmHandle = null;
  const combinedStream = new MediaStream();
  videoStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioCtx();
  const audioDest = audioCtx.createMediaStreamDestination();
  const masterBus = sfxEngine.createMasterBus(audioCtx, audioDest);

  const originalVol = settings.originalMuted ? 0 : (settings.originalVolume ?? 1.0);
  const sfxVol = settings.sfxMuted ? 0 : (settings.sfxVolume ?? 0.4);
  const musicVol = settings.musicMuted ? 0 : (settings.musicVolume ?? 0.12);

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
      setTimeout(resolve, 1500);
    });

    const srcNode = audioCtx.createMediaElementSource(mediaEl);
    const speechGain = audioCtx.createGain();
    speechGain.gain.value = originalVol;
    srcNode.connect(speechGain);
    speechGain.connect(masterBus);
  }

  if (musicVol > 0.005) {
    bgmHandle = sfxEngine.startBackgroundMusic(audioCtx, masterBus, musicVol, reel.musicMood || 'editorial');
  }
  audioDest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: resolution.width >= 1080 ? 8_500_000 : 4_800_000,
  });

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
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

      const activeSceneIdx = (reel.scenes || []).findIndex((s) => clipTime >= s.startOffset && clipTime <= s.endOffset);
      const activeScene = activeSceneIdx >= 0 ? reel.scenes[activeSceneIdx] : null;

      if (sfxVol > 0.01) {
        if (reel.sfxCues?.length) {
          sfxEngine.triggerSfxCues(audioCtx, masterBus, reel.id, reel.sfxCues, clipTime, sfxVol);
        } else if (activeScene) {
          sfxEngine.triggerIfBeatEntered(audioCtx, masterBus, reel.id, activeSceneIdx, activeScene, clipTime, sfxVol);
        }
      }

      const cameraState = tracker.update({
        videoEl: mediaEl,
        speakerFocus: activeScene?.speakerFocus || 'auto',
        segments,
        absTimeSec: reel.startSec + clipTime,
        clipTimeSec: clipTime,
        hostLeftPan: reel.hostLeftPan ?? -56,
        guestRightPan: reel.guestRightPan ?? 56,
        calibration: reel.speakerProfile,
        cropTightness: activeScene?.cropTightness || 'medium',
        transition: activeScene?.transition || 'smooth-pan',
      });

      const brollAsset =
        brollManager && activeScene?.visualMode === 'broll-cutaway' && activeScene?.brollQuery
          ? brollManager.getAsset(activeScene.brollQuery, activeScene.brollPickIdx || 0)
          : null;

      renderer.renderFrame({
        reel,
        clipTimeSec: clipTime,
        videoEl: mediaEl,
        isAudioOnly,
        brollAsset,
        settings: {
          ...settings,
          accentColor: reel.accentColor || settings.accentColor,
          highlightColor: reel.highlightColor || settings.highlightColor,
          subtitleMainColor: reel.subtitleMainColor || settings.subtitleMainColor,
          subtitleStyle: reel.subtitleStyle || settings.subtitleStyle,
          subtitlePosition: reel.subtitlePosition || settings.subtitlePosition,
          subtitleAnim: reel.subtitleAnim || settings.subtitleAnim,
          subtitleBg: reel.subtitleBg || settings.subtitleBg,
          fontFamily: reel.fontFamily || 'Plus Jakarta Sans',
          fontSize: reel.fontSize || settings.fontSize || 58,
        },
        cameraState,
        showSafeZones: false,
      });

      const pct = Math.min(88, Math.round((clipTime / duration) * 88));
      onProgress(pct, `Rendering ${resolution.width}×${resolution.height} • ${clipTime.toFixed(1)}s / ${duration.toFixed(1)}s`);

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
  if (bgmHandle) bgmHandle.stop();
  if (audioCtx) {
    try {
      await audioCtx.close();
    } catch {}
  }

  const rawBlob = await stopPromise;
  let finalResult = { blob: rawBlob, ext: mimeType.includes('mp4') ? 'mp4' : 'webm' };

  if (!mimeType.includes('mp4')) {
    finalResult = await transcodeWebmToMp4(rawBlob, onProgress);
  }

  onProgress(100, `Ready (${finalResult.ext.toUpperCase()})!`);
  return {
    blob: finalResult.blob,
    ext: finalResult.ext,
    filename: `${sanitizeFilename(reel.title)}_1080x1920.${finalResult.ext}`,
  };
}

/**
 * Post-Render Autonomous Quality Inspector & Self-Correction Loop:
 * Renders MP4 -> inspects actual rendered video frames at each speaker beat with MediaPipe BlazeFace ->
 * verifies horizontal center (X ~ 540px on 1080w) -> auto-recalibrates & re-renders if off-center!
 */
export async function verifyAndAutoRepairReelMp4({
  reel,
  segments = [],
  mediaUrl = null,
  isAudioOnly = true,
  brollManager = null,
  settings = {},
  resolution = { width: 1080, height: 1920 },
  captionLanguage = 'roman',
  onProgress = () => {},
}) {
  const inspector = new ActiveSpeakerTracker();
  let finalRendered = null;
  let beatChecks = [];
  let repaired = false;

  for (let pass = 0; pass < 2; pass++) {
    onProgress(pass === 0 ? 5 : 55, pass === 0 ? `Rendering ${reel.title}...` : `Auto-correcting speaker centering & re-rendering ${reel.title}...`);
    finalRendered = await exportReelVideo({
      reel,
      segments,
      mediaUrl,
      isAudioOnly,
      brollManager,
      settings,
      resolution,
      onProgress: (p, m) => onProgress(Math.round(pass * 50 + p * 0.42), m),
    });

    if (isAudioOnly || !mediaUrl) {
      beatChecks = [];
      break;
    }

    onProgress(pass === 0 ? 48 : 96, 'Inspecting rendered MP4 frames with MediaPipe face detector...');
    const inspectUrl = URL.createObjectURL(finalRendered.blob);
    const v = document.createElement('video');
    v.src = inspectUrl;
    v.muted = true;
    v.preload = 'auto';

    beatChecks = [];
    try {
      await new Promise((r) => {
        v.onloadeddata = r;
        v.onerror = r;
        setTimeout(r, 4000);
      });

      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : reel.duration;
      const speakerScenes = (reel.scenes || []).filter((s) => s.visualMode !== 'broll-cutaway' && s.visualMode !== 'stat-counter' && s.visualMode !== 'growth-chart' && s.visualMode !== 'process-flow' && s.visualMode !== 'comparison-vs');

      for (const s of speakerScenes.slice(0, 4)) {
        const t = Math.max(0.25, Math.min(dur - 0.25, (s.startOffset + s.endOffset) / 2));
        await new Promise((r) => {
          v.onseeked = r;
          v.currentTime = t;
          setTimeout(r, 800);
        });
        const faces = await inspector.detectFacesFromVideo(v);
        const primary = faces[0] || null;
        const screenX = primary ? Math.round(primary.fx * resolution.width) : null;
        const screenY = primary ? Math.round(primary.fy * resolution.height) : null;
        const centered = screenX !== null ? Math.abs(screenX - resolution.width / 2) <= resolution.width * 0.16 : true;
        const headOk = screenY !== null ? screenY >= resolution.height * 0.10 && screenY <= resolution.height * 0.65 : true;
        beatChecks.push({
          label: s.label,
          t: Number(t.toFixed(1)),
          speakerFocus: s.speakerFocus || 'auto',
          facesDetected: faces.length,
          screenX,
          screenY,
          centered,
          headOk,
        });
      }

      const offCenterBeats = beatChecks.filter((b) => b.facesDetected > 0 && (!b.centered || !b.headOk));
      if (offCenterBeats.length === 0 || pass === 1 || !reel.speakerProfile || reel.speakerProfile.uncertain) {
        break;
      }

      // Auto-repair face X coordinates ONCE per speaker (averaged across off-center beats) using exact 9:16-in-16:9 width ratio (~0.28)
      repaired = true;
      const errA = [];
      const errB = [];
      for (const bad of offCenterBeats) {
        const err = (bad.screenX - resolution.width / 2) / resolution.width;
        if (bad.speakerFocus === 'guest-right' || bad.speakerFocus === 'speaker-b') errB.push(err);
        else errA.push(err);
      }
      if (errA.length) {
        const avgA = errA.reduce((a, b) => a + b, 0) / errA.length;
        reel.speakerProfile.speakerA.fx = Math.max(0.06, Math.min(0.94, reel.speakerProfile.speakerA.fx + avgA * 0.28));
      }
      if (errB.length) {
        const avgB = errB.reduce((a, b) => a + b, 0) / errB.length;
        reel.speakerProfile.speakerB.fx = Math.max(0.06, Math.min(0.94, reel.speakerProfile.speakerB.fx + avgB * 0.28));
      }
    } finally {
      v.removeAttribute('src');
      URL.revokeObjectURL(inspectUrl);
    }
  }

  const wordCount = (reel.words || []).length;
  const languageClean = (captionLanguage === 'roman' || captionLanguage === 'hinglish')
    ? !/[\u0900-\u097F]/.test((reel.words || []).map((w) => w.word).join(' '))
    : true;
  const detectedBeats = beatChecks.filter((b) => b.facesDetected > 0);
  const allCentered = detectedBeats.every((b) => b.centered && b.headOk);

  const objectUrl = URL.createObjectURL(finalRendered.blob);
  const qcReport = {
    passed: wordCount >= 5 && languageClean && allCentered,
    repaired,
    wordCount,
    languageClean,
    allCentered,
    beatChecks,
    summary: detectedBeats.length
      ? `${detectedBeats.map((b) => `${b.label}: X=${b.screenX}px`).join(' • ')}${repaired ? ' (Auto-Repaired)' : ''}`
      : 'Audio/graphic clip checks complete.',
  };

  reel._renderedBlob = finalRendered.blob;
  reel._renderedFilename = finalRendered.filename;
  reel._renderedUrl = objectUrl;
  reel._qcReport = qcReport;

  onProgress(100, `Verified ${finalRendered.filename}: ${qcReport.summary}`);
  return { ...finalRendered, objectUrl, qcReport };
}

export async function exportAllReelsAsZip({
  reels,
  segments = [],
  mediaUrl,
  isAudioOnly,
  brollManager,
  settings,
  resolution,
  onProgress = () => {},
}) {
  const zipEntries = [];
  for (let i = 0; i < reels.length; i++) {
    const reel = reels[i];
    const rendered = reel._renderedBlob
      ? { blob: reel._renderedBlob, filename: reel._renderedFilename || `${sanitizeFilename(reel.title)}_1080x1920.mp4` }
      : await exportReelVideo({
          reel,
          segments,
          mediaUrl,
          isAudioOnly,
          brollManager,
          settings: {
            ...settings,
            accentColor: reel.accentColor || settings.accentColor,
            highlightColor: reel.highlightColor || settings.highlightColor,
          },
          resolution,
          onProgress: (pct, msg) => onProgress(Math.round(((i + pct / 100) / reels.length) * 95), `Clip ${i + 1}/${reels.length}: ${msg}`),
        });

    const folder = `${String(i + 1).padStart(2, '0')}_${sanitizeFilename(reel.title)}`;
    zipEntries.push({ name: `${folder}/${rendered.filename}`, data: rendered.blob });
    zipEntries.push({ name: `${folder}/subtitles.srt`, data: buildReelSrt(reel) });
    zipEntries.push({ name: `${folder}/storyboard_and_seo.txt`, data: buildStoryboardSheet(reel) });
  }

  onProgress(98, `Packaging ${reels.length}-reel ZIP archive...`);
  const zipBlob = await createZipBlob(zipEntries);
  onProgress(100, 'ZIP archive ready!');
  return { blob: zipBlob, filename: `AI_VIDEO_EDITOR_${reels.length}_Reels_Pack.zip` };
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
    `AI VIDEO EDITOR — EDITORIAL STORYBOARD & SEO PACK`,
    `Title: ${reel.title} | Editing Personality: ${reel.personality || 'modern-podcast'}`,
    `Category: ${reel.category} | Main Speaker: ${reel.mainSpeaker || 'Auto'} | Audience: ${reel.suggestedAudience || 'General'}`,
    `Source Timecode: ${formatTimecode(reel.startSec)} -> ${formatTimecode(reel.endSec)} (${reel.duration.toFixed(1)}s)`,
    `Main Hook: ${reel.hookOverlay}`,
    `Context: ${reel.contextSummary || ''}`,
    `Why Selected: ${reel.whySelected || ''}`,
    `Viewer Value: ${reel.viewerValue || ''}`,
    ``,
    `=== PLATFORM SEO (INSTAGRAM / FACEBOOK / TIKTOK) ===`,
    `SEO Title: ${reel.seo?.title || reel.title}`,
    `Keywords: ${reel.seo?.keywords || ''}`,
    `Instagram Caption:\n${reel.seo?.instagramCaption || ''}`,
    `Facebook Caption:\n${reel.seo?.facebookCaption || ''}`,
    `TikTok Caption:\n${reel.seo?.tiktokCaption || ''}`,
    `Hashtags: ${reel.seo?.hashtags || ''}`,
    ``,
    `=== STORYBOARD TIMELINE ===`,
  ];

  const scenes = (reel.scenes || []).map(
    (s, i) =>
      `${i + 1}. [${s.label}] ${s.startOffset}s - ${s.endOffset}s | Mode: ${s.visualMode} | Speaker: ${s.speakerFocus} (${s.cropTightness}) | Move: ${s.cameraMovement || 'slow-push-in'} | Trans: ${s.transition} | SFX: ${s.sfx}` +
      (s.brollQuery ? ` | B-Roll: "${s.brollQuery}"` : '') +
      `\n   DIALOGUE: ${s.dialogue || ''}\n   WHAT: ${s.what || ''}\n   HOW:  ${s.how || ''}\n   WHY:  ${s.why || ''}`
  );

  const script = `\n=== SPOKEN TRANSCRIPT ===\n${reel.originalTranscript || (reel.words || []).map((w) => w.word).join(' ')}`;
  return [...header, ...scenes, script].join('\n');
}

function sanitizeFilename(name) {
  return (name || 'podcast_reel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
}

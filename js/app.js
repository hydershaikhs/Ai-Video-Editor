import {
  extractAudioChunks,
  formatTimecode,
  parseTranscriptText,
  probeMediaFile,
} from './audio-processor.js';
import {
  analyzePodcastForViralReels,
  transcribeChunksWithGroq,
} from './ai-engine.js';
import { ReelCanvasRenderer } from './canvas-renderer.js';
import {
  DEMO_PODCAST_DURATION,
  DEMO_PODCAST_TITLE,
  getDemoTranscriptSegments,
} from './demo-podcast.js';
import {
  buildReelSrt,
  buildStoryboardSheet,
  exportReelVideo,
  triggerDownload,
} from './exporter.js';

const STORAGE_KEY = 'ai_video_editor_settings_v1';

const state = {
  mediaFile: null,
  mediaUrl: null,
  isAudioOnly: true,
  durationSec: 0,
  podcastTitle: 'No podcast loaded yet',
  segments: [],
  reels: [],
  activeReelIdx: 0,
  isPlaying: false,
  clipTime: 0,
  rafId: null,
  lastTick: 0,
  showSafeZones: false,
  isExporting: false,
  config: {
    provider: 'local', // 'local' | 'gemini' | 'groq' | 'claude'
    geminiKey: '',
    groqKey: '',
    claudeKey: '',
    useVercelApi: false,
    cropMode: 'blur-split',
    captionStyle: 'hormozi-pop',
    hookStyle: 'red-alert',
    accentColor: '#A855F7',
    fontSize: 68,
    enableZoom: true,
    enableGraphics: true,
    enableProgressBar: true,
    enableWaveform: true,
    exportRes: '1080x1920',
  },
};

const el = {};
let renderer = null;

document.addEventListener('DOMContentLoaded', () => {
  cacheElements();
  loadSavedConfig();
  renderer = new ReelCanvasRenderer(el.previewCanvas);
  bindEvents();
  syncControlsFromConfig();
  loadDemoPodcast(false); // Start ready with studio demo so UI is alive immediately
});

function cacheElements() {
  const ids = [
    'dropZone',
    'fileInput',
    'podcastTitleBadge',
    'podcastDurationBadge',
    'statusBar',
    'statusText',
    'statusProgress',
    'loadDemoBtn',
    'openTranscriptBtn',
    'openSettingsBtn',
    'reelsList',
    'reelsCountBadge',
    'previewCanvas',
    'hiddenMediaVideo',
    'playPauseBtn',
    'playIcon',
    'timelineScrubber',
    'timecodeDisplay',
    'safeZoneBtn',
    'muteBtn',
    'cropModeSelect',
    'captionStyleSelect',
    'hookStyleSelect',
    'accentColorInput',
    'fontSizeInput',
    'toggleZoom',
    'toggleGraphics',
    'toggleProgress',
    'toggleWaveform',
    'storyboardContainer',
    'hookTextInput',
    'exportResSelect',
    'exportCurrentBtn',
    'batchExportBtn',
    'exportSrtBtn',
    'exportSheetBtn',
    'settingsModal',
    'closeSettingsBtn',
    'saveSettingsBtn',
    'providerSelect',
    'geminiKeyInput',
    'groqKeyInput',
    'claudeKeyInput',
    'useVercelApiCheck',
    'transcriptModal',
    'closeTranscriptBtn',
    'transcriptTextarea',
    'analyzeTranscriptBtn',
    'reanalyzeBtn',
    'curiositySummary',
  ];
  for (const id of ids) {
    el[id] = document.getElementById(id);
  }
}

function loadSavedConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      Object.assign(state.config, JSON.parse(raw));
    }
  } catch {}
}

function saveConfig() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config));
  } catch {}
}

function syncControlsFromConfig() {
  el.providerSelect.value = state.config.provider;
  el.geminiKeyInput.value = state.config.geminiKey;
  el.groqKeyInput.value = state.config.groqKey;
  el.claudeKeyInput.value = state.config.claudeKey;
  el.useVercelApiCheck.checked = state.config.useVercelApi;

  el.cropModeSelect.value = state.config.cropMode;
  el.captionStyleSelect.value = state.config.captionStyle;
  el.hookStyleSelect.value = state.config.hookStyle;
  el.accentColorInput.value = state.config.accentColor;
  el.fontSizeInput.value = state.config.fontSize;
  el.toggleZoom.checked = state.config.enableZoom;
  el.toggleGraphics.checked = state.config.enableGraphics;
  el.toggleProgress.checked = state.config.enableProgressBar;
  el.toggleWaveform.checked = state.config.enableWaveform;
  el.exportResSelect.value = state.config.exportRes;
}

function bindEvents() {
  // File upload & Drag/Drop
  el.dropZone.addEventListener('click', () => el.fileInput.click());
  el.fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) handleMediaUpload(e.target.files[0]);
  });
  el.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.dropZone.classList.add('border-purple-400', 'bg-purple-500/10');
  });
  el.dropZone.addEventListener('dragleave', () => {
    el.dropZone.classList.remove('border-purple-400', 'bg-purple-500/10');
  });
  el.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.dropZone.classList.remove('border-purple-400', 'bg-purple-500/10');
    if (e.dataTransfer.files?.[0]) handleMediaUpload(e.dataTransfer.files[0]);
  });

  // Demo & Modals
  el.loadDemoBtn.addEventListener('click', () => loadDemoPodcast(true));
  el.openSettingsBtn.addEventListener('click', () => el.settingsModal.classList.remove('hidden'));
  el.closeSettingsBtn.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
  el.saveSettingsBtn.addEventListener('click', () => {
    state.config.provider = el.providerSelect.value;
    state.config.geminiKey = el.geminiKeyInput.value.trim();
    state.config.groqKey = el.groqKeyInput.value.trim();
    state.config.claudeKey = el.claudeKeyInput.value.trim();
    state.config.useVercelApi = el.useVercelApiCheck.checked;
    saveConfig();
    el.settingsModal.classList.add('hidden');
    setStatus(100, `AI Engine updated: ${state.config.provider.toUpperCase()} mode active.`);
  });

  el.openTranscriptBtn.addEventListener('click', () => el.transcriptModal.classList.remove('hidden'));
  el.closeTranscriptBtn.addEventListener('click', () => el.transcriptModal.classList.add('hidden'));
  el.analyzeTranscriptBtn.addEventListener('click', handleManualTranscriptAnalyze);
  el.reanalyzeBtn.addEventListener('click', () => runViralAnalysis());

  // Playback Controls
  el.playPauseBtn.addEventListener('click', togglePlayback);
  el.timelineScrubber.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    state.clipTime = (Number(e.target.value) / 100) * reel.duration;
    if (state.mediaUrl && el.hiddenMediaVideo.src) {
      el.hiddenMediaVideo.currentTime = reel.startSec + state.clipTime;
    }
    drawCurrentFrame();
  });

  el.safeZoneBtn.addEventListener('click', () => {
    state.showSafeZones = !state.showSafeZones;
    el.safeZoneBtn.classList.toggle('bg-cyan-500/20', state.showSafeZones);
    el.safeZoneBtn.classList.toggle('text-cyan-300', state.showSafeZones);
    drawCurrentFrame();
  });

  el.muteBtn.addEventListener('click', () => {
    el.hiddenMediaVideo.muted = !el.hiddenMediaVideo.muted;
    el.muteBtn.textContent = el.hiddenMediaVideo.muted ? '🔇 Muted' : '🔊 Audio On';
  });

  // Style & Motion Controls
  el.cropModeSelect.addEventListener('change', (e) => {
    state.config.cropMode = e.target.value;
    saveConfig();
    drawCurrentFrame();
  });
  el.captionStyleSelect.addEventListener('change', (e) => {
    state.config.captionStyle = e.target.value;
    const reel = getActiveReel();
    if (reel) reel.captionStyle = e.target.value;
    saveConfig();
    drawCurrentFrame();
  });
  el.hookStyleSelect.addEventListener('change', (e) => {
    state.config.hookStyle = e.target.value;
    saveConfig();
    drawCurrentFrame();
  });
  el.accentColorInput.addEventListener('input', (e) => {
    state.config.accentColor = e.target.value;
    const reel = getActiveReel();
    if (reel) reel.accentColor = e.target.value;
    saveConfig();
    drawCurrentFrame();
  });
  el.fontSizeInput.addEventListener('input', (e) => {
    state.config.fontSize = Number(e.target.value);
    saveConfig();
    drawCurrentFrame();
  });
  el.toggleZoom.addEventListener('change', (e) => {
    state.config.enableZoom = e.target.checked;
    saveConfig();
    drawCurrentFrame();
  });
  el.toggleGraphics.addEventListener('change', (e) => {
    state.config.enableGraphics = e.target.checked;
    saveConfig();
    drawCurrentFrame();
  });
  el.toggleProgress.addEventListener('change', (e) => {
    state.config.enableProgressBar = e.target.checked;
    saveConfig();
    drawCurrentFrame();
  });
  el.toggleWaveform.addEventListener('change', (e) => {
    state.config.enableWaveform = e.target.checked;
    saveConfig();
    drawCurrentFrame();
  });

  el.hookTextInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.hookOverlay = e.target.value.toUpperCase();
    drawCurrentFrame();
  });

  el.exportResSelect.addEventListener('change', (e) => {
    state.config.exportRes = e.target.value;
    saveConfig();
  });

  // Exporters
  el.exportCurrentBtn.addEventListener('click', () => handleExportSingle());
  el.batchExportBtn.addEventListener('click', () => handleBatchExport());
  el.exportSrtBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    const srt = buildReelSrt(reel);
    triggerDownload(new Blob([srt], { type: 'text/plain;charset=utf-8' }), `${reel.id}_captions.srt`);
  });
  el.exportSheetBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    const txt = buildStoryboardSheet(reel);
    triggerDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `${reel.id}_storyboard.txt`);
  });
}

function setStatus(percent, msg) {
  el.statusBar.classList.remove('hidden');
  el.statusText.textContent = msg;
  el.statusProgress.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

async function handleMediaUpload(file) {
  stopPlayback();
  if (state.mediaUrl) URL.revokeObjectURL(state.mediaUrl);

  setStatus(5, `Reading "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB)...`);
  try {
    const info = await probeMediaFile(file);
    state.mediaFile = file;
    state.mediaUrl = info.url;
    state.isAudioOnly = info.isAudio;
    state.durationSec = info.duration || 3600;
    state.podcastTitle = file.name;

    el.podcastTitleBadge.textContent = file.name;
    el.podcastDurationBadge.textContent = `${formatTimecode(state.durationSec)} • ${info.isAudio ? 'Audio' : `${info.width}x${info.height}`}`;

    el.hiddenMediaVideo.src = info.url;
    el.hiddenMediaVideo.muted = false;

    const hasGroq = Boolean(state.config.groqKey || state.config.useVercelApi);
    if (hasGroq) {
      setStatus(12, 'Extracting fast 16kHz audio chunks (zero multi-GB server upload)...');
      const chunks = await extractAudioChunks(file, state.durationSec, (pct, m) => setStatus(Math.round(pct * 0.4), m));
      const segments = await transcribeChunksWithGroq({
        chunks,
        groqKey: state.config.groqKey,
        useVercelApi: state.config.useVercelApi,
        onProgress: (pct, m) => setStatus(40 + Math.round(pct * 0.4), m),
      });
      state.segments = segments;
      await runViralAnalysis();
    } else {
      setStatus(100, 'Media loaded! Add a Free Groq Key in AI Settings for auto-transcription, or paste SRT/Transcript to slice 6-7 reels.');
      el.transcriptModal.classList.remove('hidden');
    }
  } catch (err) {
    setStatus(0, `Error: ${err.message}`);
  }
}

async function handleManualTranscriptAnalyze() {
  const raw = el.transcriptTextarea.value.trim();
  if (!raw) return;
  const segments = parseTranscriptText(raw);
  if (!segments.length) {
    setStatus(0, 'Could not detect sentences in transcript.');
    return;
  }
  state.segments = segments;
  if (!state.mediaUrl) {
    state.podcastTitle = 'Custom Podcast Transcript';
    state.durationSec = segments[segments.length - 1].end;
    el.podcastTitleBadge.textContent = state.podcastTitle;
    el.podcastDurationBadge.textContent = formatTimecode(state.durationSec);
  }
  el.transcriptModal.classList.add('hidden');
  await runViralAnalysis();
}

async function loadDemoPodcast(notify = true) {
  stopPlayback();
  if (state.mediaUrl) {
    URL.revokeObjectURL(state.mediaUrl);
    state.mediaUrl = null;
  }
  state.mediaFile = null;
  state.isAudioOnly = true;
  state.durationSec = DEMO_PODCAST_DURATION;
  state.podcastTitle = DEMO_PODCAST_TITLE;
  state.segments = getDemoTranscriptSegments();

  el.podcastTitleBadge.textContent = DEMO_PODCAST_TITLE;
  el.podcastDurationBadge.textContent = '03:00:00 • Demo Studio';
  await runViralAnalysis(notify);
}

async function runViralAnalysis(showStatus = true) {
  try {
    const provider = state.config.provider;
    const apiKey =
      provider === 'gemini'
        ? state.config.geminiKey
        : provider === 'groq'
        ? state.config.groqKey
        : provider === 'claude'
        ? state.config.claudeKey
        : '';

    const reels = await analyzePodcastForViralReels({
      segments: state.segments,
      provider,
      apiKey,
      useVercelApi: state.config.useVercelApi,
      durationSec: state.durationSec,
      onProgress: (pct, msg) => {
        if (showStatus) setStatus(pct, msg);
      },
    });

    state.reels = reels;
    state.activeReelIdx = 0;
    state.clipTime = 0;
    renderReelsList();
    selectReel(0);
    if (showStatus) {
      setStatus(100, `Ready! Extracted ${reels.length} curiosity-driven reels with full motion graphics storyboards.`);
    }
  } catch (err) {
    setStatus(0, `AI Analysis Error: ${err.message} — Switching to Local Curiosity Engine.`);
    const fallbackReels = await analyzePodcastForViralReels({
      segments: state.segments,
      provider: 'local',
      durationSec: state.durationSec,
    });
    state.reels = fallbackReels;
    renderReelsList();
    selectReel(0);
  }
}

function getActiveReel() {
  return state.reels[state.activeReelIdx] || null;
}

function renderReelsList() {
  el.reelsCountBadge.textContent = `${state.reels.length} Reels`;
  el.reelsList.innerHTML = '';

  state.reels.forEach((reel, idx) => {
    const card = document.createElement('div');
    card.className = `reel-card rounded-xl p-3 cursor-pointer ${idx === state.activeReelIdx ? 'active' : ''}`;
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2 mb-1.5">
        <div class="flex items-center gap-2 min-w-0">
          <input type="checkbox" ${reel.selected ? 'checked' : ''} class="reel-check w-3.5 h-3.5 rounded accent-purple-500 cursor-pointer" data-idx="${idx}" />
          <span class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">#${idx + 1}</span>
          <span class="text-[11px] font-mono text-cyan-300">${formatTimecode(reel.startSec)}</span>
        </div>
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">${reel.viralScore} Viral</span>
      </div>
      <h4 class="text-sm font-semibold text-white leading-snug line-clamp-2 mb-1">${escapeHtml(reel.title)}</h4>
      <div class="flex items-center justify-between text-[11px] text-slate-400">
        <span class="truncate text-amber-300/90">⚡ ${escapeHtml(reel.hookType)}</span>
        <span class="font-mono shrink-0">${reel.duration.toFixed(0)}s</span>
      </div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.classList.contains('reel-check')) {
        state.reels[idx].selected = e.target.checked;
        return;
      }
      selectReel(idx);
    });
    el.reelsList.appendChild(card);
  });
}

function selectReel(idx) {
  stopPlayback();
  state.activeReelIdx = idx;
  state.clipTime = 0;
  const reel = getActiveReel();
  if (!reel) return;

  el.hookTextInput.value = reel.hookOverlay;
  el.curiositySummary.textContent = reel.curiosityReason;
  el.captionStyleSelect.value = reel.captionStyle || state.config.captionStyle;
  el.accentColorInput.value = reel.accentColor || state.config.accentColor;

  if (state.mediaUrl && el.hiddenMediaVideo.src) {
    el.hiddenMediaVideo.currentTime = reel.startSec;
  }

  renderReelsList();
  renderStoryboardPanel(reel);
  drawCurrentFrame();
}

function renderStoryboardPanel(reel) {
  el.storyboardContainer.innerHTML = '';
  (reel.scenes || []).forEach((scene, sIdx) => {
    const div = document.createElement('div');
    div.className = 'rounded-xl bg-[#16102b]/80 border border-white/10 p-3 space-y-2 hover:border-purple-400/40 transition';
    div.innerHTML = `
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="text-[11px] font-bold px-2 py-0.5 rounded bg-purple-500/25 text-purple-200">${escapeHtml(scene.label)}</span>
          <span class="text-xs font-mono text-slate-400">${scene.startOffset}s – ${scene.endOffset}s</span>
        </div>
        <button class="jump-scene text-[11px] text-cyan-300 hover:underline font-medium">Jump ▶</button>
      </div>
      <div class="grid grid-cols-2 gap-2 text-xs">
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Motion Graphic Text</label>
          <input type="text" value="${escapeHtml(scene.graphicText)}" class="scene-graphic-text w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:border-purple-400 outline-none" />
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Camera Motion</label>
          <select class="scene-cam w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="punch-in" ${scene.cameraMotion === 'punch-in' ? 'selected' : ''}>Punch-In Zoom</option>
            <option value="slow-zoom" ${scene.cameraMotion === 'slow-zoom' ? 'selected' : ''}>Slow Push-In</option>
            <option value="split-focus" ${scene.cameraMotion === 'split-focus' ? 'selected' : ''}>Dynamic Pulse</option>
            <option value="shake-impact" ${scene.cameraMotion === 'shake-impact' ? 'selected' : ''}>Impact Shake</option>
          </select>
        </div>
      </div>
      <div class="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
        <span>🔊 SFX: <strong class="text-slate-200">${escapeHtml(scene.sfx || 'whoosh')}</strong></span>
        <span>✨ ${escapeHtml(scene.graphicType)}</span>
      </div>
      <p class="text-[11px] text-slate-400 leading-relaxed">${escapeHtml(scene.directorNote)}</p>
    `;

    div.querySelector('.jump-scene').addEventListener('click', () => {
      state.clipTime = scene.startOffset + 0.05;
      if (state.mediaUrl && el.hiddenMediaVideo.src) {
        el.hiddenMediaVideo.currentTime = reel.startSec + state.clipTime;
      }
      drawCurrentFrame();
    });

    div.querySelector('.scene-graphic-text').addEventListener('input', (e) => {
      reel.scenes[sIdx].graphicText = e.target.value;
      drawCurrentFrame();
    });

    div.querySelector('.scene-cam').addEventListener('change', (e) => {
      reel.scenes[sIdx].cameraMotion = e.target.value;
      drawCurrentFrame();
    });

    el.storyboardContainer.appendChild(div);
  });
}

function togglePlayback() {
  if (state.isPlaying) {
    stopPlayback();
  } else {
    startPlayback();
  }
}

function startPlayback() {
  const reel = getActiveReel();
  if (!reel) return;
  state.isPlaying = true;
  el.playIcon.textContent = '⏸ Pause';
  state.lastTick = performance.now();

  if (state.mediaUrl && el.hiddenMediaVideo.src) {
    el.hiddenMediaVideo.currentTime = reel.startSec + state.clipTime;
    el.hiddenMediaVideo.play().catch(() => {});
  }

  const loop = (now) => {
    if (!state.isPlaying) return;
    const dt = (now - state.lastTick) / 1000;
    state.lastTick = now;

    if (state.mediaUrl && el.hiddenMediaVideo.src && !el.hiddenMediaVideo.paused) {
      state.clipTime = Math.max(0, el.hiddenMediaVideo.currentTime - reel.startSec);
    } else {
      state.clipTime += dt;
    }

    if (state.clipTime >= reel.duration) {
      state.clipTime = 0;
      if (state.mediaUrl && el.hiddenMediaVideo.src) {
        el.hiddenMediaVideo.currentTime = reel.startSec;
      }
    }

    drawCurrentFrame();
    state.rafId = requestAnimationFrame(loop);
  };
  state.rafId = requestAnimationFrame(loop);
}

function stopPlayback() {
  state.isPlaying = false;
  if (el.playIcon) el.playIcon.textContent = '▶ Play Reel';
  if (state.rafId) cancelAnimationFrame(state.rafId);
  if (el.hiddenMediaVideo && !el.hiddenMediaVideo.paused) {
    el.hiddenMediaVideo.pause();
  }
}

function drawCurrentFrame() {
  const reel = getActiveReel();
  if (!reel || !renderer) return;

  el.timelineScrubber.value = Math.min(100, (state.clipTime / Math.max(1, reel.duration)) * 100);
  el.timecodeDisplay.textContent = `${state.clipTime.toFixed(1)}s / ${reel.duration.toFixed(1)}s`;

  renderer.renderFrame({
    reel,
    clipTimeSec: state.clipTime,
    videoEl: state.mediaUrl ? el.hiddenMediaVideo : null,
    isAudioOnly: state.isAudioOnly,
    settings: {
      ...state.config,
      captionStyle: el.captionStyleSelect.value,
      accentColor: el.accentColorInput.value,
    },
    showSafeZones: state.showSafeZones,
  });
}

async function handleExportSingle() {
  const reel = getActiveReel();
  if (!reel || state.isExporting) return;
  stopPlayback();
  state.isExporting = true;
  el.exportCurrentBtn.disabled = true;

  const [w, h] = state.config.exportRes.split('x').map(Number);
  try {
    const result = await exportReelVideo({
      reel,
      mediaUrl: state.mediaUrl,
      isAudioOnly: state.isAudioOnly,
      settings: {
        ...state.config,
        captionStyle: el.captionStyleSelect.value,
        accentColor: el.accentColorInput.value,
      },
      resolution: { width: w || 1080, height: h || 1920 },
      onProgress: (pct, msg) => setStatus(pct, msg),
    });
    triggerDownload(result.blob, result.filename);
    setStatus(100, `Exported "${result.filename}" — 100% Free, Zero Watermark!`);
  } catch (err) {
    setStatus(0, `Export failed: ${err.message}`);
  } finally {
    state.isExporting = false;
    el.exportCurrentBtn.disabled = false;
  }
}

async function handleBatchExport() {
  const targets = state.reels.filter((r) => r.selected);
  if (!targets.length || state.isExporting) return;
  stopPlayback();
  state.isExporting = true;
  el.batchExportBtn.disabled = true;

  const [w, h] = state.config.exportRes.split('x').map(Number);
  try {
    for (let i = 0; i < targets.length; i++) {
      const reel = targets[i];
      const result = await exportReelVideo({
        reel,
        mediaUrl: state.mediaUrl,
        isAudioOnly: state.isAudioOnly,
        settings: {
          ...state.config,
          captionStyle: reel.captionStyle || state.config.captionStyle,
          accentColor: reel.accentColor || state.config.accentColor,
        },
        resolution: { width: w || 1080, height: h || 1920 },
        onProgress: (pct, msg) => setStatus(pct, `Batch (${i + 1}/${targets.length}): ${msg}`),
      });
      triggerDownload(result.blob, result.filename);
    }
    setStatus(100, `Batch exported ${targets.length} zero-watermark reels!`);
  } catch (err) {
    setStatus(0, `Batch export failed: ${err.message}`);
  } finally {
    state.isExporting = false;
    el.batchExportBtn.disabled = false;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

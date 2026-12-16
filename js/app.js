import {
  extractAudioChunks,
  formatTimecode,
  interpolateWords,
  parseTranscriptText,
  probeMediaFile,
} from './audio-processor.js';
import {
  analyzePodcastForViralReels,
  buildEditorialStoryboard,
  extractWordsForRange,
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

const STORAGE_KEY = 'ai_video_editor_blackblue_v2';

const state = {
  mediaFile: null,
  mediaUrl: null,
  isAudioOnly: true,
  durationSec: 0,
  podcastTitle: 'No podcast loaded',
  segments: [],
  reels: [],
  activeReelIdx: 0,
  isPlaying: false,
  clipTime: 0,
  rafId: null,
  lastTick: 0,
  showSafeZones: false,
  isExporting: false,
  activeRightTab: 'storyboard', // 'storyboard' | 'seo' | 'captions'
  config: {
    provider: 'local',
    geminiKey: '',
    groqKey: '',
    claudeKey: '',
    useVercelApi: false,
    cropMode: 'speaker-crop',
    captionStyle: 'editorial-blue',
    hookStyle: 'editorial-glass',
    accentColor: '#3B82F6',
    fontSize: 62,
    enableZoom: true,
    enableGraphics: true,
    enableProgressBar: true,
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
  loadDemoPodcast(false);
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
    'panXInput',
    'panXValue',
    'trimStartMinus',
    'trimStartPlus',
    'trimEndMinus',
    'trimEndPlus',
    'trimRangeBadge',
    'toggleZoom',
    'toggleGraphics',
    'toggleProgress',
    'tabStoryboardBtn',
    'tabSeoBtn',
    'tabCaptionsBtn',
    'panelStoryboard',
    'panelSeo',
    'panelCaptions',
    'storyboardContainer',
    'hookTextInput',
    'problemSolvedBox',
    'whySelectedBox',
    'seoTitleInput',
    'seoCaptionInput',
    'seoHashtagsInput',
    'copySeoBtn',
    'captionsEditorTextarea',
    'applyCaptionsBtn',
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
  ];
  for (const id of ids) el[id] = document.getElementById(id);
}

function loadSavedConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) Object.assign(state.config, JSON.parse(raw));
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
  el.exportResSelect.value = state.config.exportRes;
}

function bindEvents() {
  el.dropZone.addEventListener('click', () => el.fileInput.click());
  el.fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) handleMediaUpload(e.target.files[0]);
  });
  el.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.dropZone.classList.add('border-blue-400', 'bg-blue-500/10');
  });
  el.dropZone.addEventListener('dragleave', () => {
    el.dropZone.classList.remove('border-blue-400', 'bg-blue-500/10');
  });
  el.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.dropZone.classList.remove('border-blue-400', 'bg-blue-500/10');
    if (e.dataTransfer.files?.[0]) handleMediaUpload(e.dataTransfer.files[0]);
  });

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
    setStatus(100, `AI Engine saved: ${state.config.provider.toUpperCase()} mode ready.`);
  });

  el.openTranscriptBtn.addEventListener('click', () => el.transcriptModal.classList.remove('hidden'));
  el.closeTranscriptBtn.addEventListener('click', () => el.transcriptModal.classList.add('hidden'));
  el.analyzeTranscriptBtn.addEventListener('click', handleManualTranscriptAnalyze);
  el.reanalyzeBtn.addEventListener('click', () => runViralAnalysis(true));

  // Playback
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
    el.safeZoneBtn.classList.toggle('bg-blue-500/25', state.showSafeZones);
    el.safeZoneBtn.classList.toggle('text-sky-300', state.showSafeZones);
    drawCurrentFrame();
  });

  el.muteBtn.addEventListener('click', () => {
    el.hiddenMediaVideo.muted = !el.hiddenMediaVideo.muted;
    el.muteBtn.textContent = el.hiddenMediaVideo.muted ? '🔇 Muted' : '🔊 Audio On';
  });

  // Framing & Style Controls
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
  el.panXInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.panX = Number(e.target.value);
    el.panXValue.textContent = reel.panX === 0 ? 'Center' : reel.panX < 0 ? `Left ${Math.abs(reel.panX)}%` : `Right ${reel.panX}%`;
    drawCurrentFrame();
  });

  // Trim Start / End
  el.trimStartMinus.addEventListener('click', () => adjustTrim(-1, 0));
  el.trimStartPlus.addEventListener('click', () => adjustTrim(1, 0));
  el.trimEndMinus.addEventListener('click', () => adjustTrim(0, -1));
  el.trimEndPlus.addEventListener('click', () => adjustTrim(0, 1));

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

  // Right Panel Tabs
  el.tabStoryboardBtn.addEventListener('click', () => switchRightTab('storyboard'));
  el.tabSeoBtn.addEventListener('click', () => switchRightTab('seo'));
  el.tabCaptionsBtn.addEventListener('click', () => switchRightTab('captions'));

  el.hookTextInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.hookOverlay = e.target.value.toUpperCase();
    drawCurrentFrame();
  });

  // SEO Inputs & Copy
  el.seoTitleInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (reel) reel.seo.reelTitle = e.target.value;
  });
  el.seoCaptionInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (reel) reel.seo.caption = e.target.value;
  });
  el.seoHashtagsInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (reel) reel.seo.hashtags = e.target.value;
  });
  el.copySeoBtn.addEventListener('click', async () => {
    const reel = getActiveReel();
    if (!reel) return;
    const text = `${reel.seo.reelTitle}\n\n${reel.seo.caption}\n\n${reel.seo.hashtags}`;
    try {
      await navigator.clipboard.writeText(text);
      el.copySeoBtn.textContent = '✓ Copied SEO Pack!';
      setTimeout(() => (el.copySeoBtn.textContent = '📋 Copy Title + Caption + Hashtags'), 1800);
    } catch {
      setStatus(100, 'Copy failed — please select and copy from the boxes.');
    }
  });

  // Captions Script Editor
  el.applyCaptionsBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    const text = el.captionsEditorTextarea.value.trim();
    if (!text) return;
    reel.words = interpolateWords(text, 0, reel.duration);
    drawCurrentFrame();
    setStatus(100, 'Updated reel subtitles cleanly!');
  });

  el.exportResSelect.addEventListener('change', (e) => {
    state.config.exportRes = e.target.value;
    saveConfig();
  });

  // Export Actions
  el.exportCurrentBtn.addEventListener('click', () => handleExportSingle(state.activeReelIdx));
  el.batchExportBtn.addEventListener('click', () => handleBatchExport());
  el.exportSrtBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    triggerDownload(new Blob([buildReelSrt(reel)], { type: 'text/plain;charset=utf-8' }), `${reel.id}_captions.srt`);
  });
  el.exportSheetBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    triggerDownload(new Blob([buildStoryboardSheet(reel)], { type: 'text/plain;charset=utf-8' }), `${reel.id}_storyboard_seo.txt`);
  });
}

function switchRightTab(tab) {
  state.activeRightTab = tab;
  el.panelStoryboard.classList.toggle('hidden', tab !== 'storyboard');
  el.panelSeo.classList.toggle('hidden', tab !== 'seo');
  el.panelCaptions.classList.toggle('hidden', tab !== 'captions');

  const tabs = [
    [el.tabStoryboardBtn, 'storyboard'],
    [el.tabSeoBtn, 'seo'],
    [el.tabCaptionsBtn, 'captions'],
  ];
  tabs.forEach(([btn, name]) => {
    const active = tab === name;
    btn.classList.toggle('bg-blue-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white/5', !active);
    btn.classList.toggle('text-slate-300', !active);
  });
}

function adjustTrim(deltaStart, deltaEnd) {
  const reel = getActiveReel();
  if (!reel) return;
  const maxDur = state.durationSec || 10800;
  const newStart = Math.max(0, Math.min(reel.endSec - 8, reel.startSec + deltaStart));
  const newEnd = Math.min(maxDur, Math.max(newStart + 8, reel.endSec + deltaEnd));
  reel.startSec = Number(newStart.toFixed(1));
  reel.endSec = Number(newEnd.toFixed(1));
  reel.duration = Number((reel.endSec - reel.startSec).toFixed(1));
  reel.words = extractWordsForRange(state.segments, reel.startSec, reel.endSec);
  if (!reel.words.length && el.captionsEditorTextarea.value.trim()) {
    reel.words = interpolateWords(el.captionsEditorTextarea.value.trim(), 0, reel.duration);
  }
  reel.scenes = buildEditorialStoryboard(reel.duration, reel.hookOverlay, reel.category);
  state.clipTime = 0;

  if (state.mediaUrl && el.hiddenMediaVideo.src) {
    el.hiddenMediaVideo.currentTime = reel.startSec;
  }
  updateClipInspector(reel);
  renderReelsList();
  drawCurrentFrame();
}

function setStatus(percent, msg) {
  el.statusBar.classList.remove('hidden');
  el.statusText.textContent = msg;
  el.statusProgress.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

async function handleMediaUpload(file) {
  stopPlayback();
  if (state.mediaUrl) URL.revokeObjectURL(state.mediaUrl);

  setStatus(6, `Loading "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB)...`);
  try {
    const info = await probeMediaFile(file);
    state.mediaFile = file;
    state.mediaUrl = info.url;
    state.isAudioOnly = info.isAudio;
    state.durationSec = info.duration || 3600;
    state.podcastTitle = file.name;

    el.podcastTitleBadge.textContent = file.name;
    el.podcastDurationBadge.textContent = `${formatTimecode(state.durationSec)} • ${info.isAudio ? 'Audio' : `${info.width}×${info.height}`}`;

    el.hiddenMediaVideo.src = info.url;
    el.hiddenMediaVideo.muted = false;

    const hasGroq = Boolean(state.config.groqKey || state.config.useVercelApi);
    if (hasGroq) {
      setStatus(12, 'Extracting compact speech chunks locally (no multi-GB server upload)...');
      const chunks = await extractAudioChunks(file, state.durationSec, (pct, m) => setStatus(Math.round(pct * 0.4), m));
      const segments = await transcribeChunksWithGroq({
        chunks,
        groqKey: state.config.groqKey,
        useVercelApi: state.config.useVercelApi,
        onProgress: (pct, m) => setStatus(40 + Math.round(pct * 0.4), m),
      });
      state.segments = segments;
      await runViralAnalysis(true);
    } else {
      setStatus(100, 'Video ready! Add your Free Groq Key in AI Settings for auto-transcription, OR paste YouTube/Podcast Transcript/SRT.');
      el.transcriptModal.classList.remove('hidden');
    }
  } catch (err) {
    setStatus(0, `${err.message}`);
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
    state.podcastTitle = 'Podcast Transcript Analysis';
    state.durationSec = segments[segments.length - 1].end;
    el.podcastTitleBadge.textContent = state.podcastTitle;
    el.podcastDurationBadge.textContent = formatTimecode(state.durationSec);
  }
  el.transcriptModal.classList.add('hidden');
  await runViralAnalysis(true);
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
  el.podcastDurationBadge.textContent = '02:45:00 • Demo Studio';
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
      setStatus(100, `Done! Extracted ${reels.length} editorial clips (20–30s) with SEO & restrained Storyboards.`);
    }
  } catch (err) {
    setStatus(0, `AI Notice: ${err.message} — Using Local Curiosity Engine.`);
    const fallback = await analyzePodcastForViralReels({
      segments: state.segments,
      provider: 'local',
      durationSec: state.durationSec,
    });
    state.reels = fallback;
    renderReelsList();
    selectReel(0);
  }
}

function getActiveReel() {
  return state.reels[state.activeReelIdx] || null;
}

function renderReelsList() {
  el.reelsCountBadge.textContent = `${state.reels.length} Clips`;
  el.reelsList.innerHTML = '';

  state.reels.forEach((reel, idx) => {
    const card = document.createElement('div');
    card.className = `reel-card rounded-xl p-3 cursor-pointer ${idx === state.activeReelIdx ? 'active' : ''}`;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <div class="flex items-center gap-1.5">
          <input type="checkbox" ${reel.selected ? 'checked' : ''} class="reel-check w-3.5 h-3.5 accent-blue-500 cursor-pointer" />
          <span class="text-[11px] font-mono px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">#${idx + 1}</span>
          <span class="text-[11px] font-mono text-sky-300">${formatTimecode(reel.startSec)}</span>
        </div>
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-sky-300 border border-blue-500/30">${reel.viralScore} Reach</span>
      </div>
      <h4 class="text-xs sm:text-sm font-semibold text-white leading-snug mb-1">${escapeHtml(reel.title)}</h4>
      <p class="text-[11px] text-slate-400 line-clamp-2 mb-2">${escapeHtml(reel.problemSolved)}</p>
      <div class="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
        <span class="text-[10px] font-medium text-sky-400 truncate">${escapeHtml(reel.category)} • ${reel.duration.toFixed(0)}s</span>
        <div class="flex items-center gap-1.5 shrink-0">
          <button class="quick-edit-btn text-[10px] px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-200 font-semibold">Edit</button>
          <button class="quick-dl-btn text-[10px] px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold">⬇ Download</button>
        </div>
      </div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.classList.contains('reel-check')) {
        state.reels[idx].selected = e.target.checked;
        return;
      }
      if (e.target.classList.contains('quick-dl-btn')) {
        e.stopPropagation();
        selectReel(idx);
        handleExportSingle(idx);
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

  updateClipInspector(reel);

  if (state.mediaUrl && el.hiddenMediaVideo.src) {
    el.hiddenMediaVideo.currentTime = reel.startSec;
  }

  renderReelsList();
  drawCurrentFrame();
}

function updateClipInspector(reel) {
  el.hookTextInput.value = reel.hookOverlay;
  el.problemSolvedBox.textContent = reel.problemSolved;
  el.whySelectedBox.textContent = reel.whySelected;

  el.captionStyleSelect.value = reel.captionStyle || state.config.captionStyle;
  el.accentColorInput.value = reel.accentColor || state.config.accentColor;
  el.panXInput.value = reel.panX || 0;
  el.panXValue.textContent = !reel.panX ? 'Center' : reel.panX < 0 ? `Left ${Math.abs(reel.panX)}%` : `Right ${reel.panX}%`;
  el.trimRangeBadge.textContent = `${formatTimecode(reel.startSec)} – ${formatTimecode(reel.endSec)} (${reel.duration.toFixed(1)}s)`;

  el.seoTitleInput.value = reel.seo?.reelTitle || '';
  el.seoCaptionInput.value = reel.seo?.caption || '';
  el.seoHashtagsInput.value = reel.seo?.hashtags || '';
  el.captionsEditorTextarea.value = (reel.words || []).map((w) => w.word).join(' ');

  renderStoryboardPanel(reel);
}

function renderStoryboardPanel(reel) {
  el.storyboardContainer.innerHTML = '';
  (reel.scenes || []).forEach((scene, sIdx) => {
    const div = document.createElement('div');
    div.className = 'rounded-xl bg-[#0f172a]/85 border border-white/10 p-3 space-y-2 hover:border-blue-500/40 transition';
    div.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/20 text-sky-300 border border-blue-500/30">${escapeHtml(scene.label)}</span>
          <span class="text-[11px] font-mono text-slate-400">${scene.startOffset}s – ${scene.endOffset}s</span>
        </div>
        <div class="flex items-center gap-2">
          <label class="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer">
            <input type="checkbox" ${scene.showGraphic ? 'checked' : ''} class="scene-show-graphic accent-blue-500" />
            Graphic
          </label>
          <button class="jump-scene text-[11px] text-sky-400 hover:underline font-semibold">Jump ▶</button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 text-xs">
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Overlay Text (if enabled)</label>
          <input type="text" value="${escapeHtml(scene.graphicText || '')}" placeholder="Optional key callout" class="scene-graphic-text w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none focus:border-blue-400" />
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Camera Cut / Motion</label>
          <select class="scene-cam w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="punch-in" ${scene.cameraMotion === 'punch-in' ? 'selected' : ''}>Punch-In (108%)</option>
            <option value="slow-zoom" ${scene.cameraMotion === 'slow-zoom' ? 'selected' : ''}>Slow Push-In</option>
            <option value="clean-cut" ${scene.cameraMotion === 'clean-cut' ? 'selected' : ''}>Locked Clean Shot</option>
          </select>
        </div>
      </div>

      <div class="text-[11px] space-y-1 text-slate-300 bg-black/30 rounded-lg p-2 border border-white/5">
        <div><strong class="text-sky-300">What:</strong> ${escapeHtml(scene.what || scene.directorNote || '')}</div>
        <div><strong class="text-sky-300">How:</strong> ${escapeHtml(scene.how || '')}</div>
        <div><strong class="text-sky-300">Why:</strong> ${escapeHtml(scene.why || '')}</div>
        <div class="text-slate-400 pt-0.5">🔊 SFX Cue: <span class="text-slate-200">${escapeHtml(scene.sfx || 'none')}</span></div>
      </div>
    `;

    div.querySelector('.jump-scene').addEventListener('click', () => {
      state.clipTime = scene.startOffset + 0.05;
      if (state.mediaUrl && el.hiddenMediaVideo.src) {
        el.hiddenMediaVideo.currentTime = reel.startSec + state.clipTime;
      }
      drawCurrentFrame();
    });

    div.querySelector('.scene-show-graphic').addEventListener('change', (e) => {
      reel.scenes[sIdx].showGraphic = e.target.checked;
      if (e.target.checked && reel.scenes[sIdx].graphicType === 'none') {
        reel.scenes[sIdx].graphicType = 'editorial-stat';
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
  if (state.isPlaying) stopPlayback();
  else startPlayback();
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
      panX: reel.panX || 0,
    },
    showSafeZones: state.showSafeZones,
  });
}

async function handleExportSingle(idx = state.activeReelIdx) {
  const reel = state.reels[idx];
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
        captionStyle: reel.captionStyle || el.captionStyleSelect.value,
        accentColor: reel.accentColor || el.accentColorInput.value,
        panX: reel.panX || 0,
      },
      resolution: { width: w || 1080, height: h || 1920 },
      onProgress: (pct, msg) => setStatus(pct, msg),
    });
    triggerDownload(result.blob, result.filename);
    setStatus(100, `Downloaded "${result.filename}" — Zero Watermark, Ready for IG / FB / TikTok!`);
  } catch (err) {
    setStatus(0, `Export error: ${err.message}`);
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
          panX: reel.panX || 0,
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

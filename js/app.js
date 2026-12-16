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
  PINTEREST_TEMPLATES,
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
import { CinemaSoundEngine } from './sound-design.js';
import { ActiveSpeakerTracker } from './speaker-tracker.js';

const STORAGE_KEY = 'ai_video_editor_blackblue_v3';

const state = {
  mediaFile: null,
  mediaUrl: null,
  isAudioOnly: true,
  durationSec: 0,
  podcastTitle: 'No podcast loaded',
  podcastTone: null,
  segments: [],
  reels: [],
  activeReelIdx: 0,
  isPlaying: false,
  clipTime: 0,
  rafId: null,
  lastTick: 0,
  showSafeZones: false,
  isExporting: false,
  activeRightTab: 'storyboard',
  previewAudioCtx: null,
  serverCapabilities: { hasGroq: false, hasGemini: false, hasClaude: false },
  config: {
    provider: 'groq', // 'groq' | 'gemini' | 'claude' | 'local'
    geminiKey: '',
    groqKey: '',
    claudeKey: '',
    useVercelApi: true,
    accentColor: '#3B82F6',
    fontSize: 62,
    enableZoom: true,
    enableGraphics: true,
    enableSfx: true,
    enableProgressBar: true,
    exportRes: '1080x1920',
  },
};

const el = {};
let renderer = null;
const speakerTracker = new ActiveSpeakerTracker();
const sfxEngine = new CinemaSoundEngine();

document.addEventListener('DOMContentLoaded', async () => {
  cacheElements();
  loadSavedConfig();
  renderer = new ReelCanvasRenderer(el.previewCanvas);
  bindEvents();
  syncControlsFromConfig();
  renderTemplateGallery();
  await detectServerCapabilities();
  loadDemoPodcast(false);
});

async function detectServerCapabilities() {
  if (location.protocol === 'file:') return;
  try {
    const res = await fetch('/api/status');
    if (res.ok) {
      state.serverCapabilities = await res.json();
    }
  } catch {}
}

function cacheElements() {
  const ids = [
    'dropZone',
    'fileInput',
    'podcastTitleBadge',
    'podcastDurationBadge',
    'podcastPacingBadge',
    'podcastToneTitle',
    'podcastToneSummary',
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
    'templateGallery',
    'activeTemplateName',
    'hostLeftPanInput',
    'guestRightPanInput',
    'hostPanVal',
    'guestPanVal',
    'captionStyleSelect',
    'hookStyleSelect',
    'accentColorInput',
    'fontSizeInput',
    'trimStartMinus',
    'trimStartPlus',
    'trimEndMinus',
    'trimEndPlus',
    'trimRangeBadge',
    'toggleZoom',
    'toggleGraphics',
    'toggleSfx',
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

  el.accentColorInput.value = state.config.accentColor;
  el.fontSizeInput.value = state.config.fontSize;
  el.toggleZoom.checked = state.config.enableZoom;
  el.toggleGraphics.checked = state.config.enableGraphics;
  el.toggleSfx.checked = state.config.enableSfx;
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
    state.config.geminiKey = el.geminiKeyInput.value.trim();
    state.config.groqKey = el.groqKeyInput.value.trim();
    state.config.claudeKey = el.claudeKeyInput.value.trim();
    state.config.useVercelApi = el.useVercelApiCheck.checked;
    let chosenProvider = el.providerSelect.value;
    if (chosenProvider === 'local' && state.config.groqKey) chosenProvider = 'groq';
    else if (chosenProvider === 'local' && state.config.geminiKey) chosenProvider = 'gemini';
    state.config.provider = chosenProvider;
    el.providerSelect.value = chosenProvider;
    saveConfig();
    el.settingsModal.classList.add('hidden');
    setStatus(100, `AI Engine saved: ${state.config.provider.toUpperCase()} ready!`);
  });

  el.openTranscriptBtn.addEventListener('click', () => el.transcriptModal.classList.remove('hidden'));
  el.closeTranscriptBtn.addEventListener('click', () => el.transcriptModal.classList.add('hidden'));
  el.analyzeTranscriptBtn.addEventListener('click', handleManualTranscriptAnalyze);
  el.reanalyzeBtn.addEventListener('click', () => runViralAnalysis(true));

  el.playPauseBtn.addEventListener('click', togglePlayback);
  el.timelineScrubber.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    state.clipTime = (Number(e.target.value) / 100) * reel.duration;
    sfxEngine.reset();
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

  // Two-speaker Left/Right center calibration
  el.hostLeftPanInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.hostLeftPan = Number(e.target.value);
    el.hostPanVal.textContent = `${reel.hostLeftPan}%`;
    speakerTracker.reset(reel.hostLeftPan);
    drawCurrentFrame();
  });
  el.guestRightPanInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.guestRightPan = Number(e.target.value);
    el.guestPanVal.textContent = `+${reel.guestRightPan}%`;
    drawCurrentFrame();
  });

  el.captionStyleSelect.addEventListener('change', (e) => {
    const reel = getActiveReel();
    if (reel) reel.captionStyle = e.target.value;
    drawCurrentFrame();
  });
  el.hookStyleSelect.addEventListener('change', (e) => {
    const reel = getActiveReel();
    if (reel) reel.hookStyle = e.target.value;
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
  el.toggleSfx.addEventListener('change', (e) => {
    state.config.enableSfx = e.target.checked;
    saveConfig();
  });
  el.toggleProgress.addEventListener('change', (e) => {
    state.config.enableProgressBar = e.target.checked;
    saveConfig();
    drawCurrentFrame();
  });

  el.tabStoryboardBtn.addEventListener('click', () => switchRightTab('storyboard'));
  el.tabSeoBtn.addEventListener('click', () => switchRightTab('seo'));
  el.tabCaptionsBtn.addEventListener('click', () => switchRightTab('captions'));

  el.hookTextInput.addEventListener('input', (e) => {
    const reel = getActiveReel();
    if (!reel) return;
    reel.hookOverlay = e.target.value.toUpperCase();
    drawCurrentFrame();
  });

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
      setStatus(100, 'Copy failed — please select and copy from the fields.');
    }
  });

  el.applyCaptionsBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    const text = el.captionsEditorTextarea.value.trim();
    if (!text) return;
    reel.words = interpolateWords(text, 0, reel.duration);
    drawCurrentFrame();
    setStatus(100, 'Updated subtitles cleanly!');
  });

  el.exportResSelect.addEventListener('change', (e) => {
    state.config.exportRes = e.target.value;
    saveConfig();
  });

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

function renderTemplateGallery() {
  const activeReel = getActiveReel();
  el.templateGallery.innerHTML = '';

  PINTEREST_TEMPLATES.forEach((tpl) => {
    const isActive = activeReel?.templateId === tpl.id;
    const btn = document.createElement('button');
    btn.className = `text-left p-2 rounded-xl border transition ${
      isActive
        ? 'bg-blue-600/25 border-blue-400 text-white shadow-sm shadow-blue-500/25'
        : 'bg-black/40 border-white/10 text-slate-300 hover:border-blue-500/40'
    }`;
    btn.innerHTML = `
      <div class="text-[11px] font-bold truncate">${escapeHtml(tpl.name)}</div>
      <div class="text-[9px] text-sky-300 truncate">${escapeHtml(tpl.badge)}</div>
    `;
    btn.title = tpl.desc;
    btn.addEventListener('click', () => {
      const reel = getActiveReel();
      if (!reel) return;
      reel.templateId = tpl.id;
      reel.cropMode = tpl.cropMode;
      reel.captionStyle = tpl.captionStyle;
      reel.hookStyle = tpl.hookStyle;
      el.captionStyleSelect.value = tpl.captionStyle;
      el.hookStyleSelect.value = tpl.hookStyle;
      el.activeTemplateName.textContent = tpl.name;
      renderTemplateGallery();
      renderReelsList();
      drawCurrentFrame();
    });
    el.templateGallery.appendChild(btn);
  });
}

function switchRightTab(tab) {
  state.activeRightTab = tab;
  el.panelStoryboard.classList.toggle('hidden', tab !== 'storyboard');
  el.panelSeo.classList.toggle('hidden', tab !== 'seo');
  el.panelCaptions.classList.toggle('hidden', tab !== 'captions');

  [
    [el.tabStoryboardBtn, 'storyboard'],
    [el.tabSeoBtn, 'seo'],
    [el.tabCaptionsBtn, 'captions'],
  ].forEach(([btn, name]) => {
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

    const useServerGroq = Boolean(state.config.useVercelApi && state.serverCapabilities.hasGroq);
    const hasGroq = Boolean(state.config.groqKey || useServerGroq);
    if (hasGroq) {
      setStatus(12, 'Extracting lightweight speech chunks locally...');
      const chunks = await extractAudioChunks(file, state.durationSec, (pct, m) => setStatus(Math.round(pct * 0.4), m));
      const segments = await transcribeChunksWithGroq({
        chunks,
        groqKey: state.config.groqKey,
        useVercelApi: useServerGroq && !state.config.groqKey,
        onProgress: (pct, m) => setStatus(40 + Math.round(pct * 0.4), m),
      });
      state.segments = segments;
      await runViralAnalysis(true);
    } else {
      // Zero-blocking instant 5-clip timeline extraction even without API key
      state.segments = buildAutoHighlightSegments(state.durationSec);
      await runViralAnalysis(false);
      setStatus(
        100,
        'Video loaded with 5 auto-sliced clips! For automatic AI speech transcription & viral hooks, add your Groq key in ⚙ AI Keys (or Vercel GROQ_API_KEY).'
      );
    }
  } catch (err) {
    setStatus(0, `${err.message}`);
  }
}

function buildAutoHighlightSegments(durationSec) {
  const total = Math.max(150, durationSec || 1800);
  const zones = [0.08, 0.28, 0.48, 0.68, 0.85];
  const sampleLines = [
    'Opening hook highlight from your uploaded podcast episode.',
    'Key problem-solving insight extracted from the conversation.',
    'Candid reaction moment ready for split-screen and active cuts.',
    'Contrarian takeaway from the second half of the episode.',
    'Strong closing punchline ready for Instagram & TikTok.',
  ];
  return zones.map((pct, i) => {
    const start = Number((total * pct).toFixed(1));
    const end = Number(Math.min(total, start + 26).toFixed(1));
    return {
      start,
      end,
      text: sampleLines[i],
      words: interpolateWords(sampleLines[i], start, end),
    };
  });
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
  el.podcastDurationBadge.textContent = '02:45:00 • 2-Speaker Demo';
  await runViralAnalysis(notify);
}

async function runViralAnalysis(showStatus = true) {
  try {
    let provider = state.config.provider;
    const apiKey =
      provider === 'gemini'
        ? state.config.geminiKey
        : provider === 'groq'
        ? state.config.groqKey
        : provider === 'claude'
        ? state.config.claudeKey
        : '';

    const serverCanRun =
      state.config.useVercelApi &&
      ((provider === 'groq' && state.serverCapabilities.hasGroq) ||
        (provider === 'gemini' && state.serverCapabilities.hasGemini) ||
        (provider === 'claude' && state.serverCapabilities.hasClaude));

    if (!apiKey && !serverCanRun) {
      provider = 'local';
    }

    const result = await analyzePodcastForViralReels({
      segments: state.segments,
      provider,
      apiKey,
      useVercelApi: serverCanRun && !apiKey,
      durationSec: state.durationSec,
      preferredTemplate: 'auto-unique',
      onProgress: (pct, msg) => {
        if (showStatus) setStatus(pct, msg);
      },
    });

    state.podcastTone = result.podcastTone;
    state.reels = result.reels;
    state.activeReelIdx = 0;
    state.clipTime = 0;
    updateToneCard();
    renderReelsList();
    selectReel(0);
    if (showStatus) {
      setStatus(100, `Done! Extracted ${result.reels.length} unique 20–32s clips across the full episode.`);
    }
  } catch (err) {
    setStatus(0, `AI Notice: ${err.message} — Using Local Episode Analyzer.`);
    const fallback = await analyzePodcastForViralReels({
      segments: state.segments,
      provider: 'local',
      durationSec: state.durationSec,
    });
    state.podcastTone = fallback.podcastTone;
    state.reels = fallback.reels;
    updateToneCard();
    renderReelsList();
    selectReel(0);
  }
}

function updateToneCard() {
  if (!state.podcastTone) return;
  el.podcastToneTitle.textContent = state.podcastTone.tone;
  el.podcastPacingBadge.textContent = state.podcastTone.pacing;
  el.podcastToneSummary.textContent = state.podcastTone.summary;
}

function getActiveReel() {
  return state.reels[state.activeReelIdx] || null;
}

function renderReelsList() {
  el.reelsCountBadge.textContent = `${state.reels.length} Clips`;
  el.reelsList.innerHTML = '';

  state.reels.forEach((reel, idx) => {
    const tpl = PINTEREST_TEMPLATES.find((t) => t.id === reel.templateId);
    const card = document.createElement('div');
    card.className = `reel-card rounded-xl p-3 cursor-pointer ${idx === state.activeReelIdx ? 'active' : ''}`;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1">
        <div class="flex items-center gap-1.5">
          <input type="checkbox" ${reel.selected ? 'checked' : ''} class="reel-check w-3.5 h-3.5 accent-blue-500 cursor-pointer" />
          <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">#${idx + 1}</span>
          <span class="text-[10px] font-mono text-sky-300">${formatTimecode(reel.startSec)}</span>
        </div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-sky-300 border border-blue-500/30">${reel.viralScore} Viral</span>
      </div>
      <h4 class="text-xs sm:text-sm font-semibold text-white leading-snug mb-1">${escapeHtml(reel.title)}</h4>
      <div class="text-[10px] text-sky-400/90 mb-1.5 font-medium">🎨 ${escapeHtml(tpl?.name || 'Unique Style')} • ${escapeHtml(reel.category)}</div>
      <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-white/5">
        <span class="text-[10px] font-mono text-slate-400">${reel.duration.toFixed(0)}s Reel</span>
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
  sfxEngine.reset();
  const reel = getActiveReel();
  if (!reel) return;

  speakerTracker.reset(reel.hostLeftPan ?? -56);
  updateClipInspector(reel);
  renderTemplateGallery();

  if (state.mediaUrl && el.hiddenMediaVideo.src) {
    el.hiddenMediaVideo.currentTime = reel.startSec;
  }

  renderReelsList();
  drawCurrentFrame();
}

function updateClipInspector(reel) {
  const tpl = PINTEREST_TEMPLATES.find((t) => t.id === reel.templateId);
  el.activeTemplateName.textContent = tpl?.name || 'Active Speaker Cut';
  el.hookTextInput.value = reel.hookOverlay;
  el.problemSolvedBox.textContent = reel.problemSolved;
  el.whySelectedBox.textContent = reel.whySelected;

  el.captionStyleSelect.value = reel.captionStyle || 'editorial-blue';
  el.hookStyleSelect.value = reel.hookStyle || 'editorial-glass';
  el.accentColorInput.value = reel.accentColor || state.config.accentColor;

  const hPan = reel.hostLeftPan ?? -56;
  const gPan = reel.guestRightPan ?? 56;
  el.hostLeftPanInput.value = hPan;
  el.guestRightPanInput.value = gPan;
  el.hostPanVal.textContent = `${hPan}%`;
  el.guestPanVal.textContent = `+${gPan}%`;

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
          <label class="text-[10px] text-slate-400 block mb-0.5">Speaker Focus (Center)</label>
          <select class="scene-speaker w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="auto" ${scene.speakerFocus === 'auto' ? 'selected' : ''}>Auto-Track Active</option>
            <option value="host-left" ${scene.speakerFocus === 'host-left' ? 'selected' : ''}>Host (Left → Center)</option>
            <option value="guest-right" ${scene.speakerFocus === 'guest-right' ? 'selected' : ''}>Guest (Right → Center)</option>
            <option value="center" ${scene.speakerFocus === 'center' ? 'selected' : ''}>Center Wide</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Transition</label>
          <select class="scene-trans w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="hard-cut" ${scene.transition === 'hard-cut' ? 'selected' : ''}>Hard Cut</option>
            <option value="whip-pan" ${scene.transition === 'whip-pan' ? 'selected' : ''}>Smooth Whip Pan</option>
            <option value="smooth-zoom" ${scene.transition === 'smooth-zoom' ? 'selected' : ''}>Zoom Transition</option>
            <option value="flash-cut" ${scene.transition === 'flash-cut' ? 'selected' : ''}>Subtle Flash Cut</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Sound Effect (SFX)</label>
          <select class="scene-sfx w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="subtle-whoosh" ${scene.sfx === 'subtle-whoosh' ? 'selected' : ''}>Subtle Whoosh</option>
            <option value="soft-pop" ${scene.sfx === 'soft-pop' ? 'selected' : ''}>Soft Pop</option>
            <option value="riser" ${scene.sfx === 'riser' ? 'selected' : ''}>Cinema Riser</option>
            <option value="impact-hit" ${scene.sfx === 'impact-hit' ? 'selected' : ''}>Bass Impact Hit</option>
            <option value="none" ${scene.sfx === 'none' ? 'selected' : ''}>None</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Motion Graphic Text</label>
          <input type="text" value="${escapeHtml(scene.graphicText || '')}" placeholder="Optional beat callout" class="scene-graphic-text w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none focus:border-blue-400" />
        </div>
      </div>

      <div class="text-[11px] space-y-1 text-slate-300 bg-black/30 rounded-lg p-2 border border-white/5">
        <div><strong class="text-sky-300">What:</strong> ${escapeHtml(scene.what || '')}</div>
        <div><strong class="text-sky-300">How:</strong> ${escapeHtml(scene.how || '')}</div>
        <div><strong class="text-sky-300">Why:</strong> ${escapeHtml(scene.why || '')}</div>
      </div>
    `;

    div.querySelector('.jump-scene').addEventListener('click', () => {
      state.clipTime = scene.startOffset + 0.05;
      sfxEngine.reset();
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
    div.querySelector('.scene-speaker').addEventListener('change', (e) => {
      reel.scenes[sIdx].speakerFocus = e.target.value;
      drawCurrentFrame();
    });
    div.querySelector('.scene-trans').addEventListener('change', (e) => {
      reel.scenes[sIdx].transition = e.target.value;
      drawCurrentFrame();
    });
    div.querySelector('.scene-sfx').addEventListener('change', (e) => {
      reel.scenes[sIdx].sfx = e.target.value;
    });
    div.querySelector('.scene-graphic-text').addEventListener('input', (e) => {
      reel.scenes[sIdx].graphicText = e.target.value;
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
  if (!state.previewAudioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    state.previewAudioCtx = new AudioCtx();
  }
  if (state.previewAudioCtx.state === 'suspended') {
    state.previewAudioCtx.resume().catch(() => {});
  }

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
      sfxEngine.reset();
      if (state.mediaUrl && el.hiddenMediaVideo.src) {
        el.hiddenMediaVideo.currentTime = reel.startSec;
      }
    }

    // Trigger real cinema SFX on beat changes during preview
    const activeIdx = (reel.scenes || []).findIndex((s) => state.clipTime >= s.startOffset && state.clipTime <= s.endOffset);
    if (state.config.enableSfx && activeIdx >= 0 && !el.hiddenMediaVideo.muted) {
      sfxEngine.triggerIfBeatEntered(state.previewAudioCtx, null, reel.id, activeIdx, reel.scenes[activeIdx], state.clipTime, 0.35);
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

  const activeScene = (reel.scenes || []).find((s) => state.clipTime >= s.startOffset && state.clipTime <= s.endOffset);
  const activePanX = speakerTracker.update({
    videoEl: state.mediaUrl ? el.hiddenMediaVideo : null,
    speakerFocus: activeScene?.speakerFocus || 'auto',
    hostLeftPan: reel.hostLeftPan ?? -56,
    guestRightPan: reel.guestRightPan ?? 56,
    clipTimeSec: state.clipTime,
    transition: activeScene?.transition || 'whip-pan',
  });

  renderer.renderFrame({
    reel,
    clipTimeSec: state.clipTime,
    videoEl: state.mediaUrl ? el.hiddenMediaVideo : null,
    isAudioOnly: state.isAudioOnly,
    settings: {
      ...state.config,
      cropMode: reel.cropMode || 'active-speaker',
      captionStyle: reel.captionStyle || el.captionStyleSelect.value,
      hookStyle: reel.hookStyle || el.hookStyleSelect.value,
      accentColor: reel.accentColor || el.accentColorInput.value,
      hostLeftPan: reel.hostLeftPan ?? -56,
      guestRightPan: reel.guestRightPan ?? 56,
    },
    activePanX,
    activeSide: speakerTracker.activeSide,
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
        cropMode: reel.cropMode,
        captionStyle: reel.captionStyle,
        hookStyle: reel.hookStyle,
        accentColor: reel.accentColor || state.config.accentColor,
      },
      resolution: { width: w || 1080, height: h || 1920 },
      onProgress: (pct, msg) => setStatus(pct, msg),
    });
    triggerDownload(result.blob, result.filename);
    setStatus(100, `Downloaded "${result.filename}" — Zero Watermark, SFX + Auto Speaker Cut!`);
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
          cropMode: reel.cropMode,
          captionStyle: reel.captionStyle,
          hookStyle: reel.hookStyle,
          accentColor: reel.accentColor || state.config.accentColor,
        },
        resolution: { width: w || 1080, height: h || 1920 },
        onProgress: (pct, msg) => setStatus(pct, `Batch (${i + 1}/${targets.length}): ${msg}`),
      });
      triggerDownload(result.blob, result.filename);
    }
    setStatus(100, `Batch exported ${targets.length} unique zero-watermark reels!`);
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

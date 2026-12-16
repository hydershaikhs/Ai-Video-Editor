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
  detectEmphasisWords,
  extractWordsForRange,
  transcribeChunksWithGroq,
  VISUAL_MODES,
} from './ai-engine.js';
import { BRollManager } from './broll-engine.js';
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

const STORAGE_KEY = 'ai_video_editor_blackblue_v4';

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
  serverCapabilities: { hasGroq: false, hasGemini: false, hasClaude: false, hasPexels: false },
  config: {
    provider: 'groq',
    geminiKey: '',
    groqKey: '',
    claudeKey: '',
    pexelsKey: '',
    useVercelApi: true,
    accentColor: '#3B82F6',
    highlightColor: '#38BDF8',
    captionLanguage: 'roman',
    fontSize: 60,
    enableZoom: true,
    enableSfx: true,
    enableProgressBar: true,
    exportRes: '1080x1920',
  },
};

const el = {};
let renderer = null;
const speakerTracker = new ActiveSpeakerTracker();
const sfxEngine = new CinemaSoundEngine();
const brollManager = new BRollManager();

document.addEventListener('DOMContentLoaded', async () => {
  cacheElements();
  loadSavedConfig();
  renderer = new ReelCanvasRenderer(el.previewCanvas);
  bindEvents();
  syncControlsFromConfig();
  await detectServerCapabilities();
  loadDemoPodcast(false);
});

async function detectServerCapabilities() {
  if (location.protocol === 'file:') return;
  try {
    const res = await fetch('/api/status');
    if (res.ok) state.serverCapabilities = await res.json();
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
    'captionLanguageSelect',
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
    'hostLeftPanInput',
    'guestRightPanInput',
    'hostPanVal',
    'guestPanVal',
    'accentColorInput',
    'highlightColorInput',
    'fontSizeInput',
    'trimStartMinus',
    'trimStartPlus',
    'trimEndMinus',
    'trimEndPlus',
    'trimRangeBadge',
    'toggleZoom',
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
    'emphasisWordsInput',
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
    'pexelsKeyInput',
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
  el.pexelsKeyInput.value = state.config.pexelsKey;
  el.claudeKeyInput.value = state.config.claudeKey;
  el.useVercelApiCheck.checked = state.config.useVercelApi;

  el.accentColorInput.value = state.config.accentColor;
  el.highlightColorInput.value = state.config.highlightColor;
  el.captionLanguageSelect.value = state.config.captionLanguage || 'roman';
  el.fontSizeInput.value = state.config.fontSize;
  el.toggleZoom.checked = state.config.enableZoom;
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
  el.captionLanguageSelect.addEventListener('change', (e) => {
    state.config.captionLanguage = e.target.value;
    saveConfig();
    setStatus(100, `Caption language set to: ${e.target.options[e.target.selectedIndex].text}`);
  });
  el.openSettingsBtn.addEventListener('click', () => el.settingsModal.classList.remove('hidden'));
  el.closeSettingsBtn.addEventListener('click', () => el.settingsModal.classList.add('hidden'));
  el.saveSettingsBtn.addEventListener('click', async () => {
    state.config.geminiKey = el.geminiKeyInput.value.trim();
    state.config.groqKey = el.groqKeyInput.value.trim();
    state.config.pexelsKey = el.pexelsKeyInput.value.trim();
    state.config.claudeKey = el.claudeKeyInput.value.trim();
    state.config.useVercelApi = el.useVercelApiCheck.checked;

    let chosenProvider = el.providerSelect.value;
    if (chosenProvider === 'local' && state.config.groqKey) chosenProvider = 'groq';
    else if (chosenProvider === 'local' && state.config.geminiKey) chosenProvider = 'gemini';
    state.config.provider = chosenProvider;
    el.providerSelect.value = chosenProvider;

    saveConfig();
    el.settingsModal.classList.add('hidden');
    setStatus(100, `Saved! Engine: ${state.config.provider.toUpperCase()} • Refreshing B-roll...`);
    await prefetchAllBRoll();
    drawCurrentFrame();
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

  el.accentColorInput.addEventListener('input', (e) => {
    state.config.accentColor = e.target.value;
    const reel = getActiveReel();
    if (reel) reel.accentColor = e.target.value;
    saveConfig();
    drawCurrentFrame();
  });
  el.highlightColorInput.addEventListener('input', (e) => {
    state.config.highlightColor = e.target.value;
    const reel = getActiveReel();
    if (reel) reel.highlightColor = e.target.value;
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
    } catch {}
  });

  el.applyCaptionsBtn.addEventListener('click', () => {
    const reel = getActiveReel();
    if (!reel) return;
    const text = el.captionsEditorTextarea.value.trim();
    const emphRaw = el.emphasisWordsInput.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (text) {
      reel.words = interpolateWords(text, 0, reel.duration);
    }
    reel.emphasisWords = detectEmphasisWords(reel.words, emphRaw);
    drawCurrentFrame();
    setStatus(100, 'Updated script & highlighted power words!');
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

function switchRightTab(tab) {
  state.activeRightTab = tab;
  el.panelStoryboard.classList.toggle('hidden', tab !== 'storyboard');
  el.panelSeo.classList.toggle('hidden', tab !== 'seo');
  el.panelCaptions.classList.toggle('hidden', tab !== 'captions');

  [
    [el.tabStoryboardBtn, 'storyboard'],
    [el.tabCaptionsBtn, 'captions'],
    [el.tabSeoBtn, 'seo'],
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
  reel.scenes = buildEditorialStoryboard(reel.duration, reel.hookOverlay, reel.category, state.activeReelIdx);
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
      setStatus(12, 'Extracting compact speech chunks locally...');
      const chunks = await extractAudioChunks(file, state.durationSec, (pct, m) => setStatus(Math.round(pct * 0.4), m));
      const segments = await transcribeChunksWithGroq({
        chunks,
        groqKey: state.config.groqKey,
        useVercelApi: useServerGroq && !state.config.groqKey,
        captionLanguage: state.config.captionLanguage,
        onProgress: (pct, m) => setStatus(40 + Math.round(pct * 0.4), m),
      });
      state.segments = segments;
      await runViralAnalysis(true);
    } else {
      state.segments = buildAutoHighlightSegments(state.durationSec);
      await runViralAnalysis(false);
      setStatus(
        100,
        'Video loaded with 5 auto-edited reels! Add your Groq key in ⚙ AI & Pexels Keys for automatic speech transcription & AI storyboarding.'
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
    'The biggest problem creators face is hiding their real truth in the first three seconds.',
    'Once you fix this single focus bottleneck everything starts compounding fast.',
    'Nobody talks about the funny mistake behind every big breakthrough story.',
    'Here is the secret mindset shift that turns ordinary work into viral growth.',
    'Stop waiting for permission and execute the long game starting today.',
  ];
  return zones.map((pct, i) => {
    const start = Number((total * pct).toFixed(1));
    const end = Number(Math.min(total, start + 26).toFixed(1));
    return { start, end, text: sampleLines[i], words: interpolateWords(sampleLines[i], start, end) };
  });
}

async function handleManualTranscriptAnalyze() {
  const raw = el.transcriptTextarea.value.trim();
  if (!raw) return;
  const segments = parseTranscriptText(raw);
  if (!segments.length) return;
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

    if (!apiKey && !serverCanRun) provider = 'local';

    const result = await analyzePodcastForViralReels({
      segments: state.segments,
      provider,
      apiKey,
      useVercelApi: serverCanRun && !apiKey,
      durationSec: state.durationSec,
      captionLanguage: state.config.captionLanguage,
      onProgress: (pct, msg) => {
        if (showStatus) setStatus(pct, msg);
      },
    });

    state.podcastTone = result.podcastTone;
    state.reels = result.reels;
    state.activeReelIdx = 0;
    state.clipTime = 0;
    updateToneCard();
    await prefetchAllBRoll();
    renderReelsList();
    selectReel(0);
    if (showStatus) {
      setStatus(100, `Done! Generated ${result.reels.length} ready-made reels with single-speaker centering, B-roll & AE beats.`);
    }
  } catch (err) {
    setStatus(0, `AI Notice: ${err.message} — Using Local Editorial Engine.`);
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

async function prefetchAllBRoll() {
  const useVercel = Boolean(state.config.useVercelApi && state.serverCapabilities.hasPexels);
  await brollManager.prefetchForReels(state.reels, {
    pexelsKey: state.config.pexelsKey,
    useVercelApi: useVercel,
  });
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
      <p class="text-[11px] text-slate-400 line-clamp-2 mb-2">${escapeHtml(reel.problemSolved)}</p>
      <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-white/5">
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
  sfxEngine.reset();
  const reel = getActiveReel();
  if (!reel) return;

  speakerTracker.reset(reel.hostLeftPan ?? -56);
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

  el.accentColorInput.value = reel.accentColor || state.config.accentColor;
  el.highlightColorInput.value = reel.highlightColor || state.config.highlightColor;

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
  el.emphasisWordsInput.value = (reel.emphasisWords || []).join(', ');
  el.captionsEditorTextarea.value = (reel.words || []).map((w) => w.word).join(' ');

  renderStoryboardPanel(reel);
}

function renderStoryboardPanel(reel) {
  el.storyboardContainer.innerHTML = '';
  (reel.scenes || []).forEach((scene, sIdx) => {
    const modeOptions = VISUAL_MODES.map(
      (m) => `<option value="${m.id}" ${scene.visualMode === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
    ).join('');

    const div = document.createElement('div');
    div.className = 'rounded-xl bg-[#0f172a]/85 border border-white/10 p-3 space-y-2 hover:border-blue-500/40 transition';
    div.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/20 text-sky-300 border border-blue-500/30">${escapeHtml(scene.label)}</span>
          <span class="text-[11px] font-mono text-slate-400">${scene.startOffset}s – ${scene.endOffset}s</span>
        </div>
        <button class="jump-scene text-[11px] text-sky-400 hover:underline font-semibold">Jump ▶</button>
      </div>

      <div class="grid grid-cols-2 gap-2 text-xs">
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Visual Mode</label>
          <select class="scene-visual w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">${modeOptions}</select>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Speaker Focus (Center)</label>
          <select class="scene-speaker w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="auto" ${scene.speakerFocus === 'auto' ? 'selected' : ''}>Auto-Track Active</option>
            <option value="host-left" ${scene.speakerFocus === 'host-left' ? 'selected' : ''}>Speaker 1 (Left)</option>
            <option value="guest-right" ${scene.speakerFocus === 'guest-right' ? 'selected' : ''}>Speaker 2 (Right)</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Camera Tightness</label>
          <select class="scene-tight w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="medium" ${scene.cropTightness === 'medium' ? 'selected' : ''}>Medium Chest-Up</option>
            <option value="tight" ${scene.cropTightness === 'tight' ? 'selected' : ''}>Tight Close-Up</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Sound Effect (SFX)</label>
          <select class="scene-sfx w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none">
            <option value="subtle-whoosh" ${scene.sfx === 'subtle-whoosh' ? 'selected' : ''}>Subtle Whoosh</option>
            <option value="camera-shutter" ${scene.sfx === 'camera-shutter' ? 'selected' : ''}>Camera Shutter</option>
            <option value="soft-pop" ${scene.sfx === 'soft-pop' ? 'selected' : ''}>Soft Pop</option>
            <option value="riser" ${scene.sfx === 'riser' ? 'selected' : ''}>Cinema Riser</option>
            <option value="impact-hit" ${scene.sfx === 'impact-hit' ? 'selected' : ''}>Bass Impact Hit</option>
            <option value="none" ${scene.sfx === 'none' ? 'selected' : ''}>None</option>
          </select>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 text-xs">
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Pexels B-Roll Search</label>
          <div class="flex gap-1">
            <input type="text" value="${escapeHtml(scene.brollQuery || '')}" placeholder="e.g. night city walk" class="scene-broll w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none" />
            <button class="load-broll-btn px-2 py-1 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-sky-200 text-[10px]" title="Fetch Pexels B-Roll">🔍</button>
          </div>
        </div>
        <div>
          <label class="text-[10px] text-slate-400 block mb-0.5">Display Keyword / Title</label>
          <input type="text" value="${escapeHtml(scene.displayKeyword || '')}" placeholder="e.g. Focus / Goal" class="scene-keyword w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs outline-none" />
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

    div.querySelector('.scene-visual').addEventListener('change', async (e) => {
      reel.scenes[sIdx].visualMode = e.target.value;
      if (e.target.value === 'broll-cutaway' && reel.scenes[sIdx].brollQuery) {
        await brollManager.loadQuery(reel.scenes[sIdx].brollQuery, {
          pexelsKey: state.config.pexelsKey,
          useVercelApi: state.config.useVercelApi && state.serverCapabilities.hasPexels,
        });
      }
      drawCurrentFrame();
    });
    div.querySelector('.scene-speaker').addEventListener('change', (e) => {
      reel.scenes[sIdx].speakerFocus = e.target.value;
      drawCurrentFrame();
    });
    div.querySelector('.scene-tight').addEventListener('change', (e) => {
      reel.scenes[sIdx].cropTightness = e.target.value;
      drawCurrentFrame();
    });
    div.querySelector('.scene-sfx').addEventListener('change', (e) => {
      reel.scenes[sIdx].sfx = e.target.value;
    });
    div.querySelector('.scene-broll').addEventListener('input', (e) => {
      reel.scenes[sIdx].brollQuery = e.target.value;
    });
    div.querySelector('.load-broll-btn').addEventListener('click', async () => {
      const q = reel.scenes[sIdx].brollQuery.trim();
      if (!q) return;
      setStatus(50, `Fetching Pexels B-Roll for "${q}"...`);
      await brollManager.loadQuery(q, {
        pexelsKey: state.config.pexelsKey,
        useVercelApi: state.config.useVercelApi && state.serverCapabilities.hasPexels,
      });
      setStatus(100, `B-Roll ready for "${q}"!`);
      drawCurrentFrame();
    });
    div.querySelector('.scene-keyword').addEventListener('input', (e) => {
      reel.scenes[sIdx].displayKeyword = e.target.value;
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

    const activeIdx = (reel.scenes || []).findIndex((s) => state.clipTime >= s.startOffset && state.clipTime <= s.endOffset);
    if (state.config.enableSfx && !el.hiddenMediaVideo.muted) {
      if (reel.sfxCues?.length) {
        sfxEngine.triggerSfxCues(state.previewAudioCtx, null, reel.id, reel.sfxCues, state.clipTime, 0.35);
      } else if (activeIdx >= 0) {
        sfxEngine.triggerIfBeatEntered(state.previewAudioCtx, null, reel.id, activeIdx, reel.scenes[activeIdx], state.clipTime, 0.35);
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

  const activeScene = (reel.scenes || []).find((s) => state.clipTime >= s.startOffset && state.clipTime <= s.endOffset);
  const activePanX = speakerTracker.update({
    videoEl: state.mediaUrl ? el.hiddenMediaVideo : null,
    speakerFocus: activeScene?.speakerFocus || 'auto',
    hostLeftPan: reel.hostLeftPan ?? -56,
    guestRightPan: reel.guestRightPan ?? 56,
    clipTimeSec: state.clipTime,
    transition: activeScene?.transition || 'whip-pan',
  });

  const brollAsset =
    activeScene?.visualMode === 'broll-cutaway' && activeScene?.brollQuery
      ? brollManager.getAsset(activeScene.brollQuery)
      : null;

  renderer.renderFrame({
    reel,
    clipTimeSec: state.clipTime,
    videoEl: state.mediaUrl ? el.hiddenMediaVideo : null,
    isAudioOnly: state.isAudioOnly,
    brollAsset,
    settings: {
      ...state.config,
      accentColor: reel.accentColor || el.accentColorInput.value,
      highlightColor: reel.highlightColor || el.highlightColorInput.value,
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
      brollManager,
      settings: {
        ...state.config,
        accentColor: reel.accentColor || state.config.accentColor,
        highlightColor: reel.highlightColor || state.config.highlightColor,
      },
      resolution: { width: w || 1080, height: h || 1920 },
      onProgress: (pct, msg) => setStatus(pct, msg),
    });
    triggerDownload(result.blob, result.filename);
    setStatus(100, `Downloaded "${result.filename}" — Zero Watermark!`);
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
        brollManager,
        settings: {
          ...state.config,
          accentColor: reel.accentColor || state.config.accentColor,
          highlightColor: reel.highlightColor || state.config.highlightColor,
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

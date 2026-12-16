import { alignEditedWords, extractAudioChunks, formatTimecode, parseTranscriptText, probeMediaFile } from './audio-processor.js';
import {
  analyzePodcastClipsOnly,
  generateStoryboardsForSelectedClips,
  regenerateSingleClipDirector,
  transcribeWithAssemblyAI,
  VISUAL_MODES,
} from './ai-engine.js';
import { ActiveSpeakerTracker } from './speaker-tracker.js';
import { BRollManager } from './broll-engine.js';
import { EDITING_KNOWLEDGE_BASE, EDITING_PERSONALITIES, loadCreativePreferences } from './editing-knowledge-base.js';
import { VideoEditorController } from './editor-ui.js';
import { exportAllReelsAsZip, triggerDownload, verifyAndAutoRepairReelMp4 } from './exporter.js';
import {
  deleteProject,
  getLocalUser,
  getProject,
  getRealUsage,
  listProjects,
  recordUsage,
  saveLocalUser,
  saveProject,
} from './project-store.js';

const CONFIG_KEY = 'ai_video_editor_saas_cfg_v1';

const state = {
  currentView: 'dashboard',
  projects: [],
  activeProject: null,
  activeReelIdx: 0,
  mediaFile: null,
  mediaUrl: null,
  isAudioOnly: true,
  pendingWizardFile: null,
  pendingWizardSegments: null,
  pendingChunkCache: null,
  cancelRequested: false,
  creativePrefs: loadCreativePreferences(),
  serverCapabilities: { hasAssemblyAI: false, hasGroq: false, hasGemini: false, hasClaude: false, hasPexels: false, hasRenderWorker: false },
  config: {
    provider: 'groq',
    assemblyaiKey: '',
    groqKey: '',
    pexelsKey: '',
    geminiKey: '',
    claudeKey: '',
    useVercelApi: true,
    captionLanguage: 'roman',
    accentColor: '#2563EB',
    highlightColor: '#38BDF8',
    fontSize: 60,
    enableZoom: true,
    enableProgressBar: true,
    originalVolume: 1.0,
    musicVolume: 0.12,
    sfxVolume: 0.4,
    originalMuted: false,
    musicMuted: false,
    sfxMuted: false,
  },
};

const brollManager = new BRollManager();
let editorCtrl = null;
let pendingDeleteId = null;

document.addEventListener('DOMContentLoaded', async () => {
  loadConfig();
  editorCtrl = new VideoEditorController({
    state,
    brollManager,
    onProjectMutated: () => persistActiveProject(),
    onStatus: (p, m) => setGlobalProgress(p, m),
    onExportCompleted: () => {
      recordUsage({ exports: 1 });
      refreshUsageUi();
    },
  });
  editorCtrl.init();
  bindShellEvents();
  bindDashboardAndWizard();
  bindProjectsSettingsAndAuth();
  renderStylesAndKb();
  refreshUserUi();
  refreshUsageUi();
  await detectServerStatus();
  await refreshProjectsList();
  switchView('dashboard');
});

function loadConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) Object.assign(state.config, JSON.parse(raw));
  } catch {}
}

function saveConfig() {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(state.config));
  } catch {}
}

async function detectServerStatus() {
  if (location.protocol === 'file:') return;
  try {
    const res = await fetch('/api/status');
    if (res.ok) state.serverCapabilities = await res.json();
  } catch {}
  const el = document.getElementById('setServerStatusText');
  if (el) {
    const s = state.serverCapabilities;
    el.textContent = `Server Env — AssemblyAI: ${s.hasAssemblyAI ? 'Ready' : 'Not set'} | Groq AI: ${s.hasGroq ? 'Ready' : 'Not set'} | Pexels: ${s.hasPexels ? 'Ready' : 'Not set'} | Worker: ${s.hasRenderWorker ? 'Connected' : 'Browser'}`;
  }
}

function setGlobalProgress(pct, msg) {
  const bar = document.getElementById('globalProgressBar');
  const pill = document.getElementById('topStatusPill');
  bar.classList.remove('hidden');
  pill.classList.remove('hidden');
  pill.textContent = msg;
  document.getElementById('globalProgressText').textContent = msg;
  document.getElementById('globalProgressPct').textContent = `${Math.round(Math.max(0, Math.min(100, pct)))}%`;
  document.getElementById('globalProgressFill').style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.view-page').forEach((v) => v.classList.add('hidden'));
  document.getElementById(`view-${viewName}`)?.classList.remove('hidden');

  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
  });

  if (viewName === 'clips') renderClipReviewPage();
  if (viewName === 'projects') renderProjectsPage();
  if (viewName === 'editor' && state.activeProject) editorCtrl.loadActiveProject(state.activeReelIdx);
  if (viewName === 'help') refreshUsageUi();
}

function bindShellEvents() {
  document.getElementById('toggleSidebarBtn').addEventListener('click', () => {
    document.getElementById('appSidebar').classList.toggle('collapsed');
  });

  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
  });

  document.getElementById('navNewProjectBtn').addEventListener('click', () => {
    resetWizard();
    switchView('wizard');
  });
  document.getElementById('sidebarProfileBtn').addEventListener('click', () => switchView('auth'));
  document.getElementById('topAuthBtn').addEventListener('click', () => switchView('auth'));
  document.getElementById('dashViewAllProjectsBtn').addEventListener('click', () => switchView('projects'));
  document.getElementById('topNotificationsBtn').addEventListener('click', () => switchView('help'));

  // SRT Modal
  document.getElementById('closeSrtModalBtn').addEventListener('click', () => document.getElementById('srtModal').classList.add('hidden'));
  document.getElementById('submitSrtBtn').addEventListener('click', async () => {
    const raw = document.getElementById('srtTextarea').value.trim();
    const segs = parseTranscriptText(raw);
    if (!segs.length) {
      setGlobalProgress(0, 'Could not parse timestamped segments from pasted text.');
      return;
    }
    document.getElementById('srtModal').classList.add('hidden');
    state.pendingWizardSegments = segs;
    document.getElementById('wizSelectedFileLabel').textContent = `Imported transcript (${segs.length} segments)`;
    document.getElementById('wizStartAnalyzeBtn').disabled = false;
    switchView('wizard');
  });
}

function bindDashboardAndWizard() {
  const drop = document.getElementById('dashDropZone');
  const fileIn = document.getElementById('dashFileInput');

  drop.addEventListener('click', () => fileIn.click());
  document.getElementById('dashBrowseBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    fileIn.click();
  });
  document.getElementById('dashImportSrtBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('srtModal').classList.remove('hidden');
  });

  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('border-blue-500');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('border-blue-500'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('border-blue-500');
    if (e.dataTransfer.files?.[0]) handlePickedPodcastFile(e.dataTransfer.files[0]);
  });
  fileIn.addEventListener('change', (e) => {
    if (e.target.files?.[0]) handlePickedPodcastFile(e.target.files[0]);
  });

  document.getElementById('dashYoutubeBtn').addEventListener('click', async () => {
    const url = document.getElementById('dashYoutubeInput').value.trim();
    const note = document.getElementById('dashYoutubeNote');
    note.classList.remove('hidden');
    if (!url) {
      note.textContent = 'Enter a YouTube podcast URL first.';
      return;
    }
    note.textContent = 'Checking YouTube link...';
    try {
      const res = await fetch('/api/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        note.textContent = data.error || 'Could not inspect URL.';
        return;
      }
      if (!document.getElementById('wizTitleInput').value.trim()) {
        document.getElementById('wizTitleInput').value = data.title || 'YouTube Podcast';
      }
      note.innerHTML = `<strong>${esc(data.title)}</strong> (${esc(data.author)}) — ${esc(data.message)}`;
    } catch {
      note.textContent = 'Download the podcast MP4 locally and drop it above — direct browser WORKERFS processes up to 4GB cleanly.';
    }
  });

  // Wizard controls
  document.getElementById('wizPickFileBtn').addEventListener('click', () => fileIn.click());
  document.getElementById('wizPasteSrtBtn').addEventListener('click', () => document.getElementById('srtModal').classList.remove('hidden'));
  document.getElementById('wizStartAnalyzeBtn').addEventListener('click', () => runWizardAnalysis());
  document.getElementById('wizCancelBtn').addEventListener('click', () => {
    state.cancelRequested = true;
    document.getElementById('wizAnalyzeLog').textContent = 'Cancelled by user.';
    document.getElementById('wizRetryBtn').classList.remove('hidden');
  });
  document.getElementById('wizRetryBtn').addEventListener('click', () => runWizardAnalysis());
  document.getElementById('wizOpenSettingsBtn').addEventListener('click', () => switchView('settings'));

  document.getElementById('wizSelectAllBtn').addEventListener('click', () => {
    const reels = state.activeProject?.reels || [];
    const allChecked = reels.length > 0 && reels.every((r) => r.selected);
    reels.forEach((r) => (r.selected = !allChecked));
    renderWizardStep3(reels);
  });

  document.getElementById('wizToStyleBtn').addEventListener('click', () => enterStoryboardApprovalStep());
  document.getElementById('wizBackToClipsBtn').addEventListener('click', () => showWizardStep(3));
  document.getElementById('wizViewFinalReelsBtn').addEventListener('click', () => switchView('clips'));

  document.getElementById('wizFinishGenerateBtn').addEventListener('click', async () => {
    const reels = state.activeProject?.reels || [];
    const selectedReels = reels.filter((r) => r.selected);
    if (!selectedReels.length) return;

    selectedReels.forEach((r) => {
      r.storyboardApproved = true;
      if ((r.scenes || []).some((s) => s._dialogueEdited)) {
        const combined = (r.scenes || []).map((s) => s.dialogue || '').join(' ').trim();
        if (combined) {
          r.words = alignEditedWords(combined, r.words, r.duration);
          r.originalTranscript = combined;
        }
      }
      r.sfxCues = (r.scenes || [])
        .filter((s) => s.sfx && s.sfx !== 'none')
        .map((s) => ({ at: Number((s.startOffset + 0.04).toFixed(2)), type: s.sfx }));
    });

    showWizardStep(5);
    const logEl = document.getElementById('wizRenderLog');
    const fillEl = document.getElementById('wizRenderFill');
    const listEl = document.getElementById('wizRenderResultsList');
    const viewBtn = document.getElementById('wizViewFinalReelsBtn');
    viewBtn.classList.add('hidden');
    listEl.innerHTML = '';

    try {
      logEl.textContent = 'Preloading Pexels B-roll for approved scenes...';
      await brollManager.prefetchForReels(selectedReels, {
        pexelsKey: state.config.pexelsKey,
        useVercelApi: state.config.useVercelApi && state.serverCapabilities.hasPexels,
      });

      for (let i = 0; i < selectedReels.length; i++) {
        const r = selectedReels[i];
        const row = document.createElement('div');
        row.className = 'p-3 rounded-lg bg-zinc-950 border border-white/10 flex items-center justify-between gap-3';
        row.innerHTML = `<span class="text-white font-semibold truncate">#${i + 1} ${esc(r.title)}</span><span class="status text-sky-300 font-mono shrink-0">Rendering 1080×1920...</span>`;
        listEl.appendChild(row);
        const stSpan = row.querySelector('.status');

        const res = await verifyAndAutoRepairReelMp4({
          reel: r,
          segments: state.activeProject?.segments || [],
          mediaUrl: state.mediaUrl,
          isAudioOnly: state.isAudioOnly,
          brollManager,
          settings: state.config,
          resolution: { width: 1080, height: 1920 },
          captionLanguage: state.activeProject?.language || state.config.captionLanguage,
          onProgress: (p, m) => {
            const totalPct = Math.round(((i + p / 100) / selectedReels.length) * 100);
            fillEl.style.width = `${totalPct}%`;
            logEl.textContent = `Clip ${i + 1}/${selectedReels.length}: ${m}`;
            stSpan.textContent = m;
            setGlobalProgress(totalPct, `Clip ${i + 1}/${selectedReels.length}: ${m}`);
          },
        });

        stSpan.className = `status font-mono shrink-0 ${res.qcReport.passed ? 'text-emerald-400' : 'text-amber-300'}`;
        stSpan.textContent = res.qcReport.passed
          ? `QC Passed ✓ (${res.qcReport.summary})`
          : `Rendered (${res.qcReport.summary})`;
        recordUsage({ exports: 1 });
      }

      if (state.activeProject) state.activeProject.status = 'completed';
      await persistActiveProject();
      refreshUsageUi();
      const firstIdx = reels.findIndex((r) => r.selected);
      state.activeReelIdx = firstIdx >= 0 ? firstIdx : 0;
      fillEl.style.width = '100%';
      logEl.textContent = `All ${selectedReels.length} reel(s) rendered, inspected frame-by-frame, and verified ready!`;
      viewBtn.classList.remove('hidden');
    } catch (err) {
      logEl.textContent = `Render error: ${err.message}`;
      viewBtn.classList.remove('hidden');
      setGlobalProgress(0, err.message);
    }
  });

  document.getElementById('clipsDownloadZipBtn').addEventListener('click', async () => {
    const reels = (state.activeProject?.reels || []).filter((r) => r.selected);
    if (!reels.length) {
      setGlobalProgress(0, 'Check at least one clip to export.');
      return;
    }
    try {
      const zip = await exportAllReelsAsZip({
        reels,
        segments: state.activeProject?.segments || [],
        mediaUrl: state.mediaUrl,
        isAudioOnly: state.isAudioOnly,
        brollManager,
        settings: state.config,
        resolution: { width: 1080, height: 1920 },
        onProgress: (p, m) => setGlobalProgress(p, m),
      });
      triggerDownload(zip.blob, zip.filename);
      recordUsage({ exports: reels.length });
      refreshUsageUi();
    } catch (err) {
      setGlobalProgress(0, `ZIP Error: ${err.message}`);
    }
  });
}

async function handlePickedPodcastFile(file) {
  try {
    if (state.mediaUrl) URL.revokeObjectURL(state.mediaUrl);
    const info = await probeMediaFile(file);
    state.mediaFile = file;
    state.mediaUrl = info.url;
    state.isAudioOnly = info.isAudio;
    state.pendingWizardFile = { file, info };
    state.pendingWizardSegments = null;
    state.pendingChunkCache = null;

    document.getElementById('wizTitleInput').value = file.name.replace(/\.[^.]+$/, '');
    document.getElementById('wizSelectedFileLabel').textContent = `${file.name} (${formatTimecode(info.duration)} • ${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
    document.getElementById('wizStartAnalyzeBtn').disabled = false;
    switchView('wizard');
    showWizardStep(1);
  } catch (err) {
    setGlobalProgress(0, err.message);
  }
}

function resetWizard() {
  state.pendingWizardFile = null;
  state.pendingWizardSegments = null;
  state.pendingChunkCache = null;
  document.getElementById('wizTitleInput').value = '';
  document.getElementById('wizSelectedFileLabel').textContent = 'No file selected';
  document.getElementById('wizStartAnalyzeBtn').disabled = true;
  showWizardStep(1);
}

function showWizardStep(step) {
  [1, 2, 3, 4, 5].forEach((n) => {
    document.getElementById(`wizPanel${n}`)?.classList.toggle('hidden', n !== step);
  });
  [1, 2, 3, 4, 5].forEach((n) => {
    const pill = document.getElementById(`wizStep${n}`);
    if (!pill) return;
    pill.classList.remove('active', 'done');
    if (n < step) pill.classList.add('done');
    else if (n === step) pill.classList.add('active');
  });
}

async function runWizardAnalysis() {
  state.cancelRequested = false;
  showWizardStep(2);
  document.getElementById('wizRetryBtn').classList.add('hidden');
  document.getElementById('wizOpenSettingsBtn').classList.add('hidden');

  const logEl = document.getElementById('wizAnalyzeLog');
  const fillEl = document.getElementById('wizAnalyzeFill');
  const title = document.getElementById('wizTitleInput').value.trim() || state.pendingWizardFile?.file?.name || 'Untitled Podcast';
  const lang = document.getElementById('wizLangSelect').value;
  state.config.captionLanguage = lang;
  saveConfig();

  const updateWiz = (pct, msg) => {
    logEl.textContent = msg;
    fillEl.style.width = `${pct}%`;
    setGlobalProgress(pct, msg);
  };

  try {
    let segments = state.pendingWizardSegments;
    let durationSec = segments?.length ? segments[segments.length - 1].end : state.pendingWizardFile?.info?.duration || 0;

    if (!segments && state.pendingWizardFile) {
      const aaiKey = (state.config.assemblyaiKey || '').trim();
      if (!aaiKey && state.config.useVercelApi && !state.serverCapabilities.hasAssemblyAI) {
        await detectServerStatus();
      }
      const useServerAai = Boolean(state.config.useVercelApi && state.serverCapabilities.hasAssemblyAI);
      if (!aaiKey && !useServerAai) {
        throw new Error('AssemblyAI API key not configured. Add ASSEMBLYAI_API_KEY in Vercel Env or paste it in Settings.');
      }

      const useProxy = useServerAai && !aaiKey;
      const file = state.pendingWizardFile.file;
      const fileSig = `${file.name}|${file.size}|aai_${useProxy ? 'proxy' : 'direct'}`;
      let chunks;

      if (state.pendingChunkCache?.fileSig === fileSig && state.pendingChunkCache.chunks?.length) {
        chunks = state.pendingChunkCache.chunks;
        updateWiz(35, 'Reusing extracted audio track...');
      } else {
        updateWiz(10, useProxy ? 'Extracting compact 24kbps MP3 chunks for Vercel...' : 'Extracting single compact speech track for AssemblyAI...');
        chunks = await extractAudioChunks(
          file,
          durationSec,
          (p, m) => updateWiz(Math.round(p * 0.35), m),
          { useVercelProxy: useProxy, singleAudio: !useProxy }
        );
        state.pendingChunkCache = { fileSig, chunks, results: new Array(chunks.length) };
      }
      if (state.cancelRequested) return;

      segments = await transcribeWithAssemblyAI({
        chunks,
        assemblyaiKey: aaiKey,
        useVercelApi: useProxy,
        captionLanguage: lang,
        shouldCancel: () => state.cancelRequested,
        onProgress: (p, m) => updateWiz(35 + Math.round(p * 0.35), m),
      });
      // Cache completed transcript immediately so clicking Retry skips re-uploading audio!
      state.pendingWizardSegments = segments;
      durationSec = segments.length ? segments[segments.length - 1].end : durationSec;
    }

    if (state.cancelRequested) return;

    const provider = state.config.provider;
    const apiKey = provider === 'groq' ? state.config.groqKey : provider === 'gemini' ? state.config.geminiKey : state.config.claudeKey;
    const serverCanRun = state.config.useVercelApi && (
      (provider === 'groq' && state.serverCapabilities.hasGroq) ||
      (provider === 'gemini' && state.serverCapabilities.hasGemini) ||
      (provider === 'claude' && state.serverCapabilities.hasClaude)
    );

    const analysis = await analyzePodcastClipsOnly({
      segments,
      provider,
      apiKey,
      useVercelApi: serverCanRun && !apiKey,
      durationSec,
      captionLanguage: lang,
      creativePrefs: state.creativePrefs,
      onProgress: (p, m) => updateWiz(70 + Math.round(p * 0.22), m),
    });

    if (state.cancelRequested) return;

    // Audiovisual Speaker-to-Face calibration across the episode footage
    let episodeProfile = null;
    if (state.mediaUrl && !state.isAudioOnly) {
      updateWiz(94, 'Running audiovisual Speaker-to-Face matching on landscape video...');
      const tracker = new ActiveSpeakerTracker();
      const firstEnd = Math.min(durationSec || 60, (analysis.reels[0]?.endSec || 60));
      const firstStart = Math.max(0, analysis.reels[0]?.startSec || 0);
      episodeProfile = await tracker.calibrateAudiovisualSpeakers(state.mediaUrl, segments, firstStart, firstEnd);
      analysis.reels.forEach((r) => {
        r.speakerProfile = episodeProfile;
        if (episodeProfile?.speakerA) r.hostLeftPan = Math.round((episodeProfile.speakerA.fx - 0.5) * 220);
        if (episodeProfile?.speakerB) r.guestRightPan = Math.round((episodeProfile.speakerB.fx - 0.5) * 220);
      });
    }

    const project = {
      id: `proj_${Date.now()}`,
      title,
      status: 'clips_pending',
      durationSec,
      language: lang,
      podcastTone: analysis.podcastTone,
      speakerProfile: episodeProfile,
      segments,
      reels: analysis.reels,
    };

    state.activeProject = project;
    state.activeReelIdx = 0;
    document.getElementById('topProjectName').textContent = title;
    await persistActiveProject();
    recordUsage({ minutes: durationSec / 60, clips: analysis.reels.length });
    refreshUsageUi();

    renderWizardStep3(project.reels);
    showWizardStep(3);
  } catch (err) {
    logEl.textContent = `Error: ${err.message}`;
    document.getElementById('wizRetryBtn').classList.remove('hidden');
    document.getElementById('wizOpenSettingsBtn').classList.remove('hidden');
    setGlobalProgress(0, err.message);
  }
}

function updateSelectedCountUi() {
  const count = (state.activeProject?.reels || []).filter((r) => r.selected).length;
  const lbl = document.getElementById('wizSelectedCount');
  if (lbl) lbl.textContent = `${count} selected`;
  const btn = document.getElementById('wizSelectAllBtn');
  const total = (state.activeProject?.reels || []).length;
  if (btn) btn.textContent = count === total && total > 0 ? 'Unselect All' : `Select All ${total || 6}`;
}

function renderWizardStep3(reels) {
  const list = document.getElementById('wizClipsList');
  list.innerHTML = '';
  updateSelectedCountUi();

  reels.forEach((r, idx) => {
    const card = document.createElement('div');
    card.className = `surface-elevated rounded-xl p-3.5 space-y-2.5 text-xs border ${r.selected ? 'border-blue-500/70' : 'border-white/10'}`;

    const mediaPreviewHtml =
      state.mediaUrl && !state.isAudioOnly
        ? `<div class="relative rounded-lg overflow-hidden bg-black aspect-video">
             <video class="wiz-vid w-full h-full object-cover" playsinline preload="metadata"></video>
             <div class="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-2 bg-black/70 backdrop-blur px-2 py-1 rounded">
               <div class="flex items-center gap-1.5">
                 <button type="button" class="wiz-play px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-semibold">▶ Play</button>
                 <button type="button" class="wiz-replay px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[10px]">↺ Replay</button>
               </div>
               <span class="wiz-vtime font-mono text-[10px] text-sky-300">0.0s / ${r.duration.toFixed(0)}s</span>
             </div>
           </div>`
        : `<div class="rounded-lg bg-zinc-950 p-3 text-[11px] text-zinc-500 font-mono">Audio-only source (${formatTimecode(r.startSec)} – ${formatTimecode(r.endSec)})</div>`;

    card.innerHTML = `
      ${mediaPreviewHtml}
      <div class="flex items-start justify-between gap-2">
        <label class="flex items-center gap-2 font-semibold text-white cursor-pointer">
          <input type="checkbox" ${r.selected ? 'checked' : ''} class="wiz-clip-chk accent-blue-600 w-4 h-4" />
          <span>#${idx + 1} ${esc(r.title)}</span>
        </label>
        <span class="font-mono text-sky-300 shrink-0">${formatTimecode(r.startSec)} – ${formatTimecode(r.endSec)} (${r.duration.toFixed(0)}s)</span>
      </div>
      <div class="flex flex-wrap gap-1.5 text-[10px]">
        <span class="px-2 py-0.5 rounded bg-blue-600/20 text-sky-300">${esc(r.category || 'Topic')}</span>
        <span class="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">Speaker: ${esc(r.mainSpeaker || 'Auto')}</span>
      </div>
      <div class="text-[11px] text-white font-medium">Hook: "${esc(r.hookOverlay)}"</div>
      <p class="text-[11px] text-zinc-400"><strong>Why picked:</strong> ${esc(r.whySelected)}</p>
      <p class="text-[11px] text-zinc-400"><strong>Audience value:</strong> ${esc(r.viewerValue || r.contextSummary)}</p>
      <div class="p-2 rounded bg-zinc-950 border border-white/5 text-[11px] text-zinc-300 max-h-20 overflow-y-auto leading-relaxed">"${esc(r.previewTranscript || r.originalTranscript)}"</div>
    `;

    const chk = card.querySelector('.wiz-clip-chk');
    chk.addEventListener('change', (e) => {
      r.selected = e.target.checked;
      card.classList.toggle('border-blue-500/70', r.selected);
      card.classList.toggle('border-white/10', !r.selected);
      updateSelectedCountUi();
      persistActiveProject();
    });

    const vid = card.querySelector('.wiz-vid');
    if (vid && state.mediaUrl) {
      vid.src = state.mediaUrl;
      vid.onloadedmetadata = () => {
        vid.currentTime = Math.min(vid.duration || r.startSec, r.startSec + 0.5);
      };
      const playBtn = card.querySelector('.wiz-play');
      const replayBtn = card.querySelector('.wiz-replay');
      const timeLbl = card.querySelector('.wiz-vtime');

      vid.ontimeupdate = () => {
        const rel = Math.max(0, vid.currentTime - r.startSec);
        timeLbl.textContent = `${rel.toFixed(1)}s / ${r.duration.toFixed(0)}s`;
        if (vid.currentTime >= r.endSec) {
          vid.pause();
          playBtn.textContent = '▶ Play';
        }
      };

      playBtn.addEventListener('click', () => {
        if (!vid.paused) {
          vid.pause();
          playBtn.textContent = '▶ Play';
        } else {
          if (vid.currentTime < r.startSec || vid.currentTime >= r.endSec - 0.1) {
            vid.currentTime = r.startSec;
          }
          vid.play().catch(() => {});
          playBtn.textContent = '⏸ Pause';
        }
      });

      replayBtn.addEventListener('click', () => {
        vid.currentTime = r.startSec;
        vid.play().catch(() => {});
        playBtn.textContent = '⏸ Pause';
      });
    }

    list.appendChild(card);
  });
}

async function enterStoryboardApprovalStep() {
  const selected = (state.activeProject?.reels || []).filter((r) => r.selected);
  if (!selected.length) {
    setGlobalProgress(0, 'Select at least 1 clip checkbox to generate its storyboard.');
    return;
  }

  // Stop any playing Step 3 clip previews before proceeding
  document.querySelectorAll('.wiz-vid').forEach((v) => {
    try { v.pause(); } catch {}
  });

  showWizardStep(4);
  renderWizardStyleCards();
  const statusEl = document.getElementById('wizStoryboardStatus');
  const cardsEl = document.getElementById('wizStoryboardCards');
  const approveBtn = document.getElementById('wizFinishGenerateBtn');

  const ungenerated = selected.filter((r) => !r.storyboardGenerated);
  if (ungenerated.length > 0) {
    approveBtn.disabled = true;
    cardsEl.innerHTML = '<div class="p-6 text-center text-xs text-sky-300">Generating detailed creative storyboards & audiovisual speaker matching for your selected clips...</div>';
    try {
      const provider = state.config.provider;
      const apiKey = provider === 'groq' ? state.config.groqKey : provider === 'gemini' ? state.config.geminiKey : state.config.claudeKey;
      const serverCanRun = state.config.useVercelApi && (
        (provider === 'groq' && state.serverCapabilities.hasGroq) ||
        (provider === 'gemini' && state.serverCapabilities.hasGemini) ||
        (provider === 'claude' && state.serverCapabilities.hasClaude)
      );

      // Per-clip audiovisual calibration if multi-person video is active
      if (state.mediaUrl && !state.isAudioOnly) {
        const tracker = new ActiveSpeakerTracker();
        for (let i = 0; i < ungenerated.length; i++) {
          const r = ungenerated[i];
          statusEl.textContent = `Matching voices to faces for clip ${i + 1}/${ungenerated.length}...`;
          const prof = await tracker.calibrateAudiovisualSpeakers(state.mediaUrl, state.activeProject?.segments || [], r.startSec, r.endSec);
          r.speakerProfile = prof;
          r.hostLeftPan = Math.round((prof.speakerA.fx - 0.5) * 220);
          r.guestRightPan = Math.round((prof.speakerB.fx - 0.5) * 220);
        }
      }

      await generateStoryboardsForSelectedClips({
        reels: ungenerated,
        provider,
        apiKey,
        useVercelApi: serverCanRun && !apiKey,
        captionLanguage: state.activeProject?.language || state.config.captionLanguage,
        creativePrefs: state.creativePrefs,
        onProgress: (p, m) => {
          statusEl.textContent = m;
          setGlobalProgress(p, m);
        },
      });

      await brollManager.prefetchForReels(ungenerated, {
        pexelsKey: state.config.pexelsKey,
        useVercelApi: state.config.useVercelApi && state.serverCapabilities.hasPexels,
      });
      await persistActiveProject();
    } catch (err) {
      statusEl.textContent = `Storyboard error: ${err.message}`;
    } finally {
      approveBtn.disabled = false;
    }
  }

  statusEl.textContent = 'Review & customize scenes, dialogue, speaker tracking, motion graphics, or B-roll before approving.';
  renderWizardStep4();
}

function renderWizardStyleCards() {
  const box = document.getElementById('wizStyleCards');
  box.innerHTML = EDITING_PERSONALITIES.slice(0, 6)
    .map(
      (p) => `
      <button data-pers="${p.id}" class="wiz-pers-btn surface-elevated rounded-lg p-2.5 text-left hover:border-blue-500 transition">
        <div class="font-semibold text-white text-[11px] truncate">${esc(p.name)}</div>
      </button>`
    )
    .join('');

  box.querySelectorAll('.wiz-pers-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-pers');
      (state.activeProject?.reels || []).filter((r) => r.selected).forEach((r) => (r.personality = pid));
      box.querySelectorAll('.wiz-pers-btn').forEach((b) => b.classList.remove('border-blue-500'));
      btn.classList.add('border-blue-500');
      renderWizardStep4();
    });
  });
}

function renderWizardStep4() {
  renderWizardStyleCards();
  const box = document.getElementById('wizStoryboardCards');
  const selected = (state.activeProject?.reels || []).filter((r) => r.selected);
  box.innerHTML = '';

  selected.forEach((r) => {
    const clipCard = document.createElement('div');
    clipCard.className = 'surface-elevated rounded-xl p-4 space-y-3 text-xs';
    const prof = r.speakerProfile;
    const profBadge = prof
      ? `<span class="text-[10px] px-2 py-0.5 rounded ${prof.uncertain ? 'bg-amber-900/40 text-amber-300' : 'bg-emerald-900/40 text-emerald-300'}">${esc(prof.note)}</span>`
      : '';

    clipCard.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div>
          <span class="font-semibold text-white">${esc(r.title)}</span>
          <span class="ml-2 font-mono text-sky-300 text-[11px]">${formatTimecode(r.startSec)} – ${formatTimecode(r.endSec)}</span>
        </div>
        <div class="flex items-center gap-2">
          ${profBadge}
          <button type="button" class="sb-swap px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200">Swap L/R Speakers</button>
        </div>
      </div>
      <div class="sb-scenes space-y-2"></div>
    `;

    clipCard.querySelector('.sb-swap').addEventListener('click', () => {
      const old = r.hostLeftPan ?? -56;
      r.hostLeftPan = r.guestRightPan ?? 56;
      r.guestRightPan = old;
      if (r.speakerProfile) {
        const tmp = r.speakerProfile.speakerA;
        r.speakerProfile.speakerA = r.speakerProfile.speakerB;
        r.speakerProfile.speakerB = tmp;
        r.speakerProfile.uncertain = false;
        r.speakerProfile.note = 'Speaker A / B sides swapped manually.';
      }
      renderWizardStep4();
      persistActiveProject();
    });

    const scenesWrap = clipCard.querySelector('.sb-scenes');
    (r.scenes || []).forEach((s, si) => {
      const row = document.createElement('div');
      row.className = 'rounded-lg bg-zinc-950 border border-white/5 p-3 space-y-2';
      const modeOpts = VISUAL_MODES.map((m) => `<option value="${m.id}" ${s.visualMode === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('');
      row.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-semibold text-sky-300 text-[11px]">SCENE ${si + 1}: ${esc(s.label)} (${s.startOffset}s – ${s.endOffset}s)</span>
          <span class="text-[10px] text-zinc-500">${esc(s.why || '')}</span>
        </div>
        <textarea class="sb-dialogue w-full bg-zinc-900 border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] text-white" rows="2" placeholder="Scene dialogue...">${esc(s.dialogue || s.what || '')}</textarea>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <select class="sb-spk bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-white">
            <option value="auto" ${s.speakerFocus === 'auto' ? 'selected' : ''}>Auto Speaker</option>
            <option value="host-left" ${s.speakerFocus === 'host-left' ? 'selected' : ''}>Speaker A</option>
            <option value="guest-right" ${s.speakerFocus === 'guest-right' ? 'selected' : ''}>Speaker B</option>
            <option value="wide-safe" ${s.speakerFocus === 'wide-safe' ? 'selected' : ''}>Wide Safe</option>
          </select>
          <select class="sb-vis bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-white">${modeOpts}</select>
          <select class="sb-move bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-white">
            <option value="slow-push-in" ${(s.cameraMovement || 'slow-push-in') === 'slow-push-in' ? 'selected' : ''}>Slow Push-In</option>
            <option value="subtle-punch-in" ${s.cameraMovement === 'subtle-punch-in' ? 'selected' : ''}>Subtle Punch-In</option>
            <option value="smooth-pan" ${s.cameraMovement === 'smooth-pan' ? 'selected' : ''}>Smooth Pan</option>
            <option value="static" ${s.cameraMovement === 'static' ? 'selected' : ''}>Static Clean</option>
          </select>
          <select class="sb-sfx bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-white">
            <option value="none" ${s.sfx === 'none' ? 'selected' : ''}>No SFX</option>
            <option value="subtle-whoosh" ${s.sfx === 'subtle-whoosh' ? 'selected' : ''}>Whoosh</option>
            <option value="soft-pop" ${s.sfx === 'soft-pop' ? 'selected' : ''}>Soft Pop</option>
            <option value="camera-shutter" ${s.sfx === 'camera-shutter' ? 'selected' : ''}>Shutter</option>
            <option value="impact-hit" ${s.sfx === 'impact-hit' ? 'selected' : ''}>Soft Impact</option>
            <option value="riser" ${s.sfx === 'riser' ? 'selected' : ''}>Riser</option>
          </select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
          <input type="text" class="sb-kw bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-white" value="${esc(s.displayKeyword || '')}" placeholder="Graphic keyword..." />
          <input type="text" class="sb-broll bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-white" value="${esc(s.brollQuery || '')}" placeholder="B-roll concept / query..." />
          <div class="flex gap-1.5">
            <button type="button" class="sb-broll-clear px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-rose-300 text-[10px]">Remove B-Roll / GFX</button>
          </div>
        </div>`;

      row.querySelector('.sb-dialogue').addEventListener('input', (e) => {
        s.dialogue = e.target.value;
        s._dialogueEdited = true;
      });
      row.querySelector('.sb-spk').addEventListener('change', (e) => { s.speakerFocus = e.target.value; });
      row.querySelector('.sb-vis').addEventListener('change', (e) => { s.visualMode = e.target.value; });
      row.querySelector('.sb-move').addEventListener('change', (e) => { s.cameraMovement = e.target.value; });
      row.querySelector('.sb-sfx').addEventListener('change', (e) => { s.sfx = e.target.value; });
      row.querySelector('.sb-kw').addEventListener('input', (e) => {
        s.displayKeyword = e.target.value;
        s.graphicData = { ...(s.graphicData || {}), keyword: e.target.value };
      });
      row.querySelector('.sb-broll').addEventListener('input', (e) => { s.brollQuery = e.target.value; });
      row.querySelector('.sb-broll-clear').addEventListener('click', () => {
        s.visualMode = 'speaker-only';
        s.brollQuery = '';
        s.displayKeyword = '';
        renderWizardStep4();
      });

      scenesWrap.appendChild(row);
    });

    box.appendChild(clipCard);
  });
}

function renderClipReviewPage() {
  const grid = document.getElementById('clipReviewGrid');
  const reels = state.activeProject?.reels || [];
  if (!reels.length) {
    grid.innerHTML = '<div class="col-span-full surface-card rounded-xl p-8 text-center text-xs text-zinc-400">No clips in current project. Create a New Project or open one from My Projects.</div>';
    return;
  }

  grid.innerHTML = '';
  reels.forEach((r, idx) => {
    const pers = EDITING_PERSONALITIES.find((p) => p.id === r.personality);
    const qcBadge = r._qcReport
      ? `<div class="px-2 py-1 rounded text-[10px] font-mono ${r._qcReport.passed ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30' : 'bg-amber-950/60 text-amber-300 border border-amber-500/30'}">${esc(r._qcReport.summary)}</div>`
      : '';
    const videoPreview = r._renderedUrl
      ? `<video src="${r._renderedUrl}" controls playsinline class="w-full rounded-lg bg-black max-h-72 object-contain"></video>`
      : '';
    const card = document.createElement('div');
    card.className = 'surface-card rounded-xl p-4 flex flex-col justify-between gap-3 text-xs';
    card.innerHTML = `
      <div class="space-y-2">
        ${videoPreview}
        <div class="flex items-center justify-between">
          <label class="flex items-center gap-2 font-semibold text-white">
            <input type="checkbox" ${r.selected ? 'checked' : ''} class="rev-chk accent-blue-600" />
            #${idx + 1} ${esc(r.title)}
          </label>
          <span class="font-mono text-sky-300">${r.duration.toFixed(0)}s</span>
        </div>
        <div class="text-[11px] text-zinc-400 font-mono">${formatTimecode(r.startSec)} – ${formatTimecode(r.endSec)} • ${esc(pers?.name || r.personality)}</div>
        ${qcBadge}
        <p class="text-zinc-300 leading-relaxed">${esc(r.whySelected || r.contextSummary)}</p>
      </div>
      <div class="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/10">
        <button class="rev-edit py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-white font-semibold">Advanced Edit</button>
        <button class="rev-regen py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300 font-semibold">Re-Direct</button>
        <button class="rev-dl py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold">${r._renderedBlob ? 'Download MP4' : 'Render MP4'}</button>
      </div>`;

    card.querySelector('.rev-chk').addEventListener('change', (e) => {
      r.selected = e.target.checked;
      persistActiveProject();
    });
    card.querySelector('.rev-edit').addEventListener('click', () => {
      state.activeReelIdx = idx;
      switchView('editor');
    });
    card.querySelector('.rev-regen').addEventListener('click', async () => {
      try {
        setGlobalProgress(40, `Regenerating clip #${idx + 1} creative direction...`);
        const provider = state.config.provider;
        const apiKey = provider === 'groq' ? state.config.groqKey : provider === 'gemini' ? state.config.geminiKey : state.config.claudeKey;
        await regenerateSingleClipDirector({
          reel: r,
          provider,
          apiKey,
          useVercelApi: state.config.useVercelApi && !apiKey,
          captionLanguage: state.config.captionLanguage,
          creativePrefs: state.creativePrefs,
        });
        await persistActiveProject();
        renderClipReviewPage();
        setGlobalProgress(100, `Regenerated clip #${idx + 1}!`);
      } catch (err) {
        setGlobalProgress(0, err.message);
      }
    });
    card.querySelector('.rev-dl').addEventListener('click', async () => {
      if (r._renderedBlob) {
        triggerDownload(r._renderedBlob, r._renderedFilename || `${r.id}_1080x1920.mp4`);
        return;
      }
      const res = await verifyAndAutoRepairReelMp4({
        reel: r,
        segments: state.activeProject?.segments || [],
        mediaUrl: state.mediaUrl,
        isAudioOnly: state.isAudioOnly,
        brollManager,
        settings: state.config,
        resolution: { width: 1080, height: 1920 },
        captionLanguage: state.activeProject?.language || state.config.captionLanguage,
        onProgress: (p, m) => setGlobalProgress(p, m),
      });
      triggerDownload(res.blob, res.filename);
      renderClipReviewPage();
      recordUsage({ exports: 1 });
      refreshUsageUi();
    });
    grid.appendChild(card);
  });
}

async function persistActiveProject() {
  if (!state.activeProject) return;
  await saveProject(state.activeProject);
  await refreshProjectsList();
}

async function refreshProjectsList() {
  state.projects = await listProjects();
  renderDashboardProjects();
  if (state.currentView === 'projects') renderProjectsPage();
}

function renderDashboardProjects() {
  const grid = document.getElementById('dashProjectsGrid');
  if (!state.projects.length) {
    grid.innerHTML = '<div class="col-span-full surface-card rounded-xl p-6 text-center text-xs text-zinc-500">No projects yet. Upload your first podcast above to get started.</div>';
    return;
  }
  grid.innerHTML = state.projects.slice(0, 6).map((p) => projectCardHtml(p)).join('');
  bindProjectCardActions(grid);
}

function renderProjectsPage() {
  const q = document.getElementById('projSearchInput').value.trim().toLowerCase();
  const statusFilter = document.getElementById('projFilterSelect').value;
  const sortMode = document.getElementById('projSortSelect').value;

  let items = state.projects.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (q && !p.title.toLowerCase().includes(q)) return false;
    return true;
  });

  if (sortMode === 'name') items.sort((a, b) => a.title.localeCompare(b.title));
  else items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  const grid = document.getElementById('projectsTableGrid');
  if (!items.length) {
    grid.innerHTML = '<div class="col-span-full surface-card rounded-xl p-8 text-center text-xs text-zinc-500">No matching projects found.</div>';
    return;
  }
  grid.innerHTML = items.map((p) => projectCardHtml(p, true)).join('');
  bindProjectCardActions(grid);
}

function projectCardHtml(p, showManage = false) {
  const dateStr = new Date(p.updatedAt || p.createdAt || Date.now()).toLocaleDateString();
  const clipCount = (p.reels || []).length;
  return `
    <div class="surface-card rounded-xl p-4 space-y-2.5 text-xs">
      <div class="flex items-start justify-between gap-2">
        <div class="font-semibold text-white truncate">${esc(p.title)}</div>
        <span class="px-2 py-0.5 rounded bg-zinc-800 text-sky-300 text-[10px] capitalize shrink-0">${esc(p.status || 'completed')}</span>
      </div>
      <div class="text-[11px] text-zinc-400">${clipCount} clips • ${formatTimecode(p.durationSec || 0)} • Edited ${dateStr}</div>
      <div class="flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
        <button data-pid="${p.id}" class="proj-open px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold">Open</button>
        ${showManage ? `<button data-pid="${p.id}" class="proj-rename px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200">Rename</button>
        <button data-pid="${p.id}" class="proj-dup px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200">Duplicate</button>
        <button data-pid="${p.id}" class="proj-del px-2.5 py-1 rounded bg-zinc-900 hover:bg-rose-900/60 text-rose-300">Delete</button>` : ''}
      </div>
    </div>`;
}

function bindProjectCardActions(container) {
  container.querySelectorAll('.proj-open').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = await getProject(btn.getAttribute('data-pid'));
      if (!p) return;
      state.activeProject = p;
      state.activeReelIdx = 0;
      document.getElementById('topProjectName').textContent = p.title;
      switchView('clips');
    });
  });

  container.querySelectorAll('.proj-rename').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = await getProject(btn.getAttribute('data-pid'));
      if (!p) return;
      const nextName = prompt('Rename project:', p.title);
      if (nextName && nextName.trim()) {
        p.title = nextName.trim();
        await saveProject(p);
        await refreshProjectsList();
      }
    });
  });

  container.querySelectorAll('.proj-dup').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = await getProject(btn.getAttribute('data-pid'));
      if (!p) return;
      await saveProject({ ...p, id: `proj_${Date.now()}`, title: `${p.title} (Copy)`, createdAt: Date.now() });
      await refreshProjectsList();
    });
  });

  container.querySelectorAll('.proj-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      pendingDeleteId = btn.getAttribute('data-pid');
      document.getElementById('confirmDeleteModal').classList.remove('hidden');
    });
  });
}

function bindProjectsSettingsAndAuth() {
  ['projSearchInput', 'projFilterSelect', 'projSortSelect'].forEach((id) => {
    document.getElementById(id).addEventListener('input', () => renderProjectsPage());
  });

  document.getElementById('cancelDeleteBtn').addEventListener('click', () => {
    pendingDeleteId = null;
    document.getElementById('confirmDeleteModal').classList.add('hidden');
  });
  document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    if (pendingDeleteId) {
      await deleteProject(pendingDeleteId);
      if (state.activeProject?.id === pendingDeleteId) state.activeProject = null;
      pendingDeleteId = null;
      await refreshProjectsList();
    }
    document.getElementById('confirmDeleteModal').classList.add('hidden');
  });

  // Settings
  const u = getLocalUser();
  document.getElementById('setAccountName').value = u.name || '';
  document.getElementById('setAccountEmail').value = u.email || '';
  document.getElementById('setDefaultLang').value = state.config.captionLanguage;
  document.getElementById('setProvider').value = state.config.provider;
  document.getElementById('setAssemblyKey').value = state.config.assemblyaiKey || '';
  document.getElementById('setGroqKey').value = state.config.groqKey;
  document.getElementById('setPexelsKey').value = state.config.pexelsKey;
  document.getElementById('setGeminiKey').value = state.config.geminiKey;
  document.getElementById('setUseVercel').checked = state.config.useVercelApi;

  document.getElementById('saveAllSettingsBtn').addEventListener('click', () => {
    saveLocalUser({
      ...getLocalUser(),
      name: document.getElementById('setAccountName').value.trim() || 'Creator Studio',
      email: document.getElementById('setAccountEmail').value.trim() || 'local@studio.app',
    });
    state.config.captionLanguage = document.getElementById('setDefaultLang').value;
    state.config.provider = document.getElementById('setProvider').value;
    state.config.assemblyaiKey = document.getElementById('setAssemblyKey').value.trim();
    state.config.groqKey = document.getElementById('setGroqKey').value.trim();
    state.config.pexelsKey = document.getElementById('setPexelsKey').value.trim();
    state.config.geminiKey = document.getElementById('setGeminiKey').value.trim();
    state.config.useVercelApi = document.getElementById('setUseVercel').checked;
    saveConfig();
    refreshUserUi();
    setGlobalProgress(100, 'Settings saved.');
  });

  // Auth tabs
  let authMode = 'login';
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      authMode = btn.getAttribute('data-authmode');
      document.querySelectorAll('.auth-tab').forEach((b) => {
        b.classList.toggle('text-sky-300', b === btn);
        b.classList.toggle('text-zinc-400', b !== btn);
      });
      document.getElementById('authNameWrap').classList.toggle('hidden', authMode !== 'signup');
      document.getElementById('authPassWrap').classList.toggle('hidden', authMode === 'forgot');
    });
  });

  document.getElementById('authSubmitBtn').addEventListener('click', () => {
    const email = document.getElementById('authEmailInput').value.trim();
    const name = document.getElementById('authNameInput').value.trim();
    const msgEl = document.getElementById('authMsg');
    if (!email) {
      msgEl.textContent = 'Please enter an email address.';
      return;
    }
    if (authMode === 'forgot') {
      msgEl.textContent = 'Local session mode active — no external password reset server is configured.';
      return;
    }
    saveLocalUser({
      name: name || email.split('@')[0],
      email,
      signedIn: true,
    });
    refreshUserUi();
    msgEl.textContent = 'Signed in locally.';
    setTimeout(() => switchView('dashboard'), 500);
  });
}

function renderStylesAndKb() {
  const grid = document.getElementById('stylesGrid');
  grid.innerHTML = EDITING_PERSONALITIES.map(
    (p) => `<div class="surface-card rounded-xl p-3.5 text-xs space-y-1"><div class="font-semibold text-white">${esc(p.name)}</div><p class="text-zinc-400 leading-relaxed">${esc(p.desc)}</p></div>`
  ).join('');

  const kbBox = document.getElementById('kbPreviewBox');
  kbBox.innerHTML = `<h3 class="font-semibold text-white mb-2">Active Editing Knowledge Base (A–K)</h3>` +
    Object.entries(EDITING_KNOWLEDGE_BASE)
      .map(([k, rules]) => `<div><strong class="text-sky-300">${esc(k)}:</strong> <span class="text-zinc-400">${esc(rules.join(' '))}</span></div>`)
      .join('');
}

function refreshUserUi() {
  const u = getLocalUser();
  document.getElementById('sidebarUserName').textContent = u.name || 'Creator Studio';
  document.getElementById('sidebarUserPlan').textContent = u.signedIn ? u.email : 'Local Session';
  document.getElementById('userAvatarBadge').textContent = (u.name || 'CS').slice(0, 2).toUpperCase();
}

function refreshUsageUi() {
  const u = getRealUsage();
  document.getElementById('topUsagePill').textContent = `${u.minutesProcessed} min • ${u.exportsCompleted} exports`;
  document.getElementById('usageMinVal').textContent = `${u.minutesProcessed} min`;
  document.getElementById('usageClipsVal').textContent = String(u.clipsGenerated);
  document.getElementById('usageExportsVal').textContent = String(u.exportsCompleted);
}

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

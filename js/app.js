import { extractAudioChunks, formatTimecode, parseTranscriptText, probeMediaFile } from './audio-processor.js';
import {
  analyzePodcastForViralReels,
  regenerateSingleClipDirector,
  transcribeChunksWithGroq,
  transcribeWithDeepgram,
} from './ai-engine.js';
import { BRollManager } from './broll-engine.js';
import { EDITING_KNOWLEDGE_BASE, EDITING_PERSONALITIES, loadCreativePreferences } from './editing-knowledge-base.js';
import { VideoEditorController } from './editor-ui.js';
import { exportAllReelsAsZip, exportReelVideo, triggerDownload } from './exporter.js';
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
  serverCapabilities: { hasGroq: false, hasGemini: false, hasClaude: false, hasPexels: false, hasRenderWorker: false },
  config: {
    provider: 'groq',
    groqKey: '',
    deepgramKey: '',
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
    el.textContent = `Server Env — Groq: ${s.hasGroq ? 'Ready' : 'Not set'} | Pexels: ${s.hasPexels ? 'Ready' : 'Not set'} | FFmpeg Worker: ${s.hasRenderWorker ? 'Connected' : 'Browser Fallback'}`;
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

  document.getElementById('dashYoutubeBtn').addEventListener('click', () => {
    const url = document.getElementById('dashYoutubeInput').value.trim();
    const note = document.getElementById('dashYoutubeNote');
    note.classList.remove('hidden');
    if (!url) {
      note.textContent = 'Enter a YouTube podcast URL first.';
      return;
    }
    note.textContent =
      'Note: Direct YouTube video downloading is blocked in browsers and Vercel functions due to YouTube DRM/CORS restrictions. Download the MP4 locally or paste the YouTube transcript/SRT using "Import SRT / Transcript" above.';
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
  document.getElementById('wizToStyleBtn').addEventListener('click', () => showWizardStep(4));
  document.getElementById('wizFinishGenerateBtn').addEventListener('click', async () => {
    await persistActiveProject();
    switchView('clips');
  });

  document.getElementById('clipsDownloadZipBtn').addEventListener('click', async () => {
    const reels = (state.activeProject?.reels || []).filter((r) => r.selected);
    if (!reels.length) return;
    try {
      const zip = await exportAllReelsAsZip({
        reels,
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
  [1, 2, 3, 4].forEach((n) => {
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
      const hasDeepgram = Boolean(state.config.deepgramKey);
      if (!state.config.groqKey && state.config.useVercelApi && !state.serverCapabilities.hasGroq) {
        await detectServerStatus();
      }
      const useServerGroq = Boolean(state.config.useVercelApi && state.serverCapabilities.hasGroq);
      if (!hasDeepgram && !state.config.groqKey && !useServerGroq) {
        throw new Error('Transcription key not configured. Add GROQ_API_KEY in Vercel Env (or Settings), or add a Deepgram key.');
      }

      const useProxy = useServerGroq && !state.config.groqKey;
      const file = state.pendingWizardFile.file;
      const engineTag = hasDeepgram ? 'deepgram' : (useProxy ? 'proxy' : 'direct');
      const fileSig = `${file.name}|${file.size}|${engineTag}`;
      let chunks;

      if (state.pendingChunkCache?.fileSig === fileSig && state.pendingChunkCache.chunks?.length) {
        chunks = state.pendingChunkCache.chunks;
        const doneCount = state.pendingChunkCache.results.filter(Boolean).length;
        updateWiz(35, `Resuming from saved cache (${doneCount}/${chunks.length} chunks already transcribed)...`);
      } else {
        updateWiz(10, hasDeepgram ? 'Extracting single fast 24kbps speech track...' : 'Extracting compact 24kbps speech chunks locally...');
        chunks = await extractAudioChunks(
          file,
          durationSec,
          (p, m) => updateWiz(Math.round(p * 0.35), m),
          { useVercelProxy: useProxy, singleAudio: hasDeepgram }
        );
        state.pendingChunkCache = { fileSig, chunks, results: new Array(chunks.length) };
      }
      if (state.cancelRequested) return;

      if (hasDeepgram) {
        segments = await transcribeWithDeepgram({
          chunks,
          deepgramKey: state.config.deepgramKey,
          captionLanguage: lang,
          onProgress: (p, m) => updateWiz(35 + Math.round(p * 0.35), m),
        });
      } else {
        segments = await transcribeChunksWithGroq({
          chunks,
          groqKey: state.config.groqKey,
          useVercelApi: useProxy,
          captionLanguage: lang,
          existingResults: state.pendingChunkCache.results,
          onChunkDone: (idx, item) => {
            if (state.pendingChunkCache) state.pendingChunkCache.results[idx] = item;
          },
          onProgress: (p, m) => updateWiz(35 + Math.round(p * 0.35), m),
        });
      }
    }

    if (state.cancelRequested) return;

    const provider = state.config.provider;
    const apiKey = provider === 'groq' ? state.config.groqKey : provider === 'gemini' ? state.config.geminiKey : state.config.claudeKey;
    const serverCanRun = state.config.useVercelApi && (
      (provider === 'groq' && state.serverCapabilities.hasGroq) ||
      (provider === 'gemini' && state.serverCapabilities.hasGemini) ||
      (provider === 'claude' && state.serverCapabilities.hasClaude)
    );

    const analysis = await analyzePodcastForViralReels({
      segments,
      provider,
      apiKey,
      useVercelApi: serverCanRun && !apiKey,
      durationSec,
      captionLanguage: lang,
      creativePrefs: state.creativePrefs,
      onProgress: (p, m) => updateWiz(70 + Math.round(p * 0.3), m),
    });

    if (state.cancelRequested) return;

    const project = {
      id: `proj_${Date.now()}`,
      title,
      status: 'completed',
      durationSec,
      language: lang,
      podcastTone: analysis.podcastTone,
      segments,
      reels: analysis.reels,
    };

    state.activeProject = project;
    state.activeReelIdx = 0;
    document.getElementById('topProjectName').textContent = title;
    await persistActiveProject();
    recordUsage({ minutes: durationSec / 60, clips: analysis.reels.length });
    refreshUsageUi();

    await brollManager.prefetchForReels(project.reels, {
      pexelsKey: state.config.pexelsKey,
      useVercelApi: state.config.useVercelApi && state.serverCapabilities.hasPexels,
    });

    renderWizardStep3(project.reels);
    renderWizardStep4();
    showWizardStep(3);
  } catch (err) {
    logEl.textContent = `Error: ${err.message}`;
    document.getElementById('wizRetryBtn').classList.remove('hidden');
    document.getElementById('wizOpenSettingsBtn').classList.remove('hidden');
    setGlobalProgress(0, err.message);
  }
}

function renderWizardStep3(reels) {
  const list = document.getElementById('wizClipsList');
  list.innerHTML = reels
    .map(
      (r, idx) => `
      <div class="surface-elevated rounded-lg p-3 space-y-1 text-xs">
        <div class="flex items-center justify-between">
          <label class="flex items-center gap-2 font-semibold text-white">
            <input type="checkbox" data-wizidx="${idx}" ${r.selected ? 'checked' : ''} class="wiz-clip-chk accent-blue-600" />
            #${idx + 1} ${esc(r.title)}
          </label>
          <span class="font-mono text-sky-300">${formatTimecode(r.startSec)} – ${formatTimecode(r.endSec)} (${r.duration.toFixed(0)}s)</span>
        </div>
        <p class="text-zinc-400">${esc(r.whySelected || r.contextSummary)}</p>
        <p class="text-[11px] text-zinc-500 line-clamp-2">"${esc(r.originalTranscript)}"</p>
      </div>`
    )
    .join('');

  list.querySelectorAll('.wiz-clip-chk').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      const i = Number(e.target.getAttribute('data-wizidx'));
      if (state.activeProject?.reels[i]) state.activeProject.reels[i].selected = e.target.checked;
    });
  });
}

function renderWizardStep4() {
  const box = document.getElementById('wizStyleCards');
  box.innerHTML = EDITING_PERSONALITIES.slice(0, 6)
    .map(
      (p) => `
      <button data-pers="${p.id}" class="wiz-pers-btn surface-elevated rounded-lg p-3 text-left hover:border-blue-500 transition">
        <div class="font-semibold text-white text-xs">${esc(p.name)}</div>
        <div class="text-[11px] text-zinc-400 mt-1">${esc(p.desc)}</div>
      </button>`
    )
    .join('');

  box.querySelectorAll('.wiz-pers-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-pers');
      (state.activeProject?.reels || []).forEach((r) => (r.personality = pid));
      box.querySelectorAll('.wiz-pers-btn').forEach((b) => b.classList.remove('border-blue-500'));
      btn.classList.add('border-blue-500');
    });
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
    const card = document.createElement('div');
    card.className = 'surface-card rounded-xl p-4 flex flex-col justify-between gap-3 text-xs';
    card.innerHTML = `
      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <label class="flex items-center gap-2 font-semibold text-white">
            <input type="checkbox" ${r.selected ? 'checked' : ''} class="rev-chk accent-blue-600" />
            #${idx + 1} ${esc(r.title)}
          </label>
          <span class="font-mono text-sky-300">${r.duration.toFixed(0)}s</span>
        </div>
        <div class="text-[11px] text-zinc-400 font-mono">${formatTimecode(r.startSec)} – ${formatTimecode(r.endSec)} • ${esc(pers?.name || r.personality)}</div>
        <p class="text-zinc-300 leading-relaxed">${esc(r.whySelected || r.contextSummary)}</p>
      </div>
      <div class="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/10">
        <button class="rev-edit py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-white font-semibold">Edit</button>
        <button class="rev-regen py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300 font-semibold">Regenerate</button>
        <button class="rev-dl py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold">MP4</button>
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
      const res = await exportReelVideo({
        reel: r,
        mediaUrl: state.mediaUrl,
        isAudioOnly: state.isAudioOnly,
        brollManager,
        settings: state.config,
        resolution: { width: 1080, height: 1920 },
        onProgress: (p, m) => setGlobalProgress(p, m),
      });
      triggerDownload(res.blob, res.filename);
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
  document.getElementById('setGroqKey').value = state.config.groqKey;
  document.getElementById('setDeepgramKey').value = state.config.deepgramKey || '';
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
    state.config.groqKey = document.getElementById('setGroqKey').value.trim();
    state.config.deepgramKey = document.getElementById('setDeepgramKey').value.trim();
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

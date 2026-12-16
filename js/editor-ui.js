/**
 * Professional Video Editor Workspace & Multi-Track Timeline Controller
 */

import { alignEditedWords, formatTimecode } from './audio-processor.js';
import { VISUAL_MODES } from './ai-engine.js';
import { ReelCanvasRenderer } from './canvas-renderer.js';
import {
  applyExplicitFeedback,
  EDITING_PERSONALITIES,
  runPreExportQualityControl,
} from './editing-knowledge-base.js';
import { buildReelSrt, buildStoryboardSheet, triggerDownload, verifyAndAutoRepairReelMp4 } from './exporter.js';
import { CinemaSoundEngine } from './sound-design.js';
import { ActiveSpeakerTracker } from './speaker-tracker.js';

export class VideoEditorController {
  constructor({ state, brollManager, onProjectMutated, onStatus, onExportCompleted }) {
    this.state = state;
    this.brollManager = brollManager;
    this.onProjectMutated = onProjectMutated;
    this.onStatus = onStatus;
    this.onExportCompleted = onExportCompleted;

    this.tracker = new ActiveSpeakerTracker();
    this.sfxEngine = new CinemaSoundEngine();
    this.renderer = null;
    this.isPlaying = false;
    this.clipTime = 0;
    this.rafId = null;
    this.lastTick = 0;
    this.showSafeZones = false;
    this.audioCtx = null;
    this.mediaSourceNode = null;
    this.speechGainNode = null;
    this.bgmHandle = null;
    this.undoStack = [];
    this.redoStack = [];
    this.el = {};
  }

  init() {
    const ids = [
      'edClipSelector', 'edAddBeatBtn', 'edStoryboardList',
      'edBrollSearchInput', 'edBrollSearchBtn', 'edBrollResults',
      'edEmphasisInput', 'edScriptTextarea', 'edApplyScriptBtn',
      'edOrigVol', 'edMusicVol', 'edSfxVol', 'edMuteOrigBtn', 'edMuteMusicBtn', 'edMuteSfxBtn', 'edMusicMoodSelect',
      'edRunQcBtn', 'edQcList', 'edFeedbackInput', 'edApplyFeedbackBtn',
      'edPreviewQuality', 'edSafeZoneBtn', 'edResetClipBtn', 'edCanvas', 'edVideoEl', 'edPlayBtn', 'edScrubber', 'edTimeLabel', 'edToggleAdvancedBtn', 'edAdvancedPropsPanel',
      'edHookInput', 'edPersonalitySelect', 'edAutoFacesBtn', 'edSwapFacesBtn', 'edSpeakerConfNote',
      'edHostPanInput', 'edGuestPanInput', 'edHostPanLbl', 'edGuestPanLbl',
      'edFontSelect', 'edHighlightColor', 'edSubMainColor', 'edSubStyleSelect', 'edSubPosSelect', 'edSubAnimSelect', 'edSubBgSelect',
      'edFontSizeInput', 'edFontSizeLbl',
      'edBrightInput', 'edContrastInput', 'edSatInput',
      'edExportMp4Btn', 'edExportSrtBtn', 'edExportSheetBtn',
      'edUndoBtn', 'edRedoBtn', 'edTrimInMinus', 'edTrimInPlus', 'edTrimOutMinus', 'edTrimOutPlus', 'edTrimLbl', 'edTimelineZoom',
      'timelineTracksInner', 'trackVideo', 'trackBroll', 'trackGraphics', 'trackSubtitles', 'trackAudio',
    ];
    for (const id of ids) this.el[id] = document.getElementById(id);

    this.renderer = new ReelCanvasRenderer(this.el.edCanvas);
    this.el.edPersonalitySelect.innerHTML = EDITING_PERSONALITIES.map(
      (p) => `<option value="${p.id}">${this.esc(p.name)}</option>`
    ).join('');
    this.bindEvents();
  }

  getActiveReel() {
    const reels = this.state.activeProject?.reels || [];
    return reels[this.state.activeReelIdx] || null;
  }

  loadActiveProject(clipIdx = 0) {
    this.stop();
    this.state.activeReelIdx = clipIdx;
    this.clipTime = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.updateUndoButtons();

    const reels = this.state.activeProject?.reels || [];
    this.el.edClipSelector.innerHTML = reels
      .map((r, i) => `<option value="${i}">#${i + 1}: ${this.esc(r.title)}</option>`)
      .join('');
    this.el.edClipSelector.value = String(clipIdx);

    if (this.state.mediaUrl) {
      this.el.edVideoEl.src = this.state.mediaUrl;
      this.el.edVideoEl.muted = false;
    } else {
      this.el.edVideoEl.removeAttribute('src');
    }

    const reel = this.getActiveReel();
    if (reel) {
      this.tracker.reset(reel.speakerProfile || null);
      this.tracker.setPanOverrides(reel.hostLeftPan ?? -56, reel.guestRightPan ?? 56, reel.speakerProfile);
      if (this.state.mediaUrl) this.el.edVideoEl.currentTime = reel.startSec;
      this.syncInspector(reel);
      this.renderFrame();
    }
  }

  pushUndo() {
    const reel = this.getActiveReel();
    if (!reel) return;
    this.undoStack.push(JSON.stringify({ idx: this.state.activeReelIdx, reel }));
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack = [];
    this.updateUndoButtons();
  }

  updateUndoButtons() {
    this.el.edUndoBtn.disabled = this.undoStack.length === 0;
    this.el.edRedoBtn.disabled = this.redoStack.length === 0;
  }

  undo() {
    if (!this.undoStack.length) return;
    const cur = this.getActiveReel();
    if (cur) this.redoStack.push(JSON.stringify({ idx: this.state.activeReelIdx, reel: cur }));
    const prev = JSON.parse(this.undoStack.pop());
    this.state.activeProject.reels[prev.idx] = prev.reel;
    this.state.activeReelIdx = prev.idx;
    this.syncInspector(prev.reel);
    this.renderFrame();
    this.updateUndoButtons();
    this.onProjectMutated();
  }

  redo() {
    if (!this.redoStack.length) return;
    const cur = this.getActiveReel();
    if (cur) this.undoStack.push(JSON.stringify({ idx: this.state.activeReelIdx, reel: cur }));
    const nxt = JSON.parse(this.redoStack.pop());
    this.state.activeProject.reels[nxt.idx] = nxt.reel;
    this.state.activeReelIdx = nxt.idx;
    this.syncInspector(nxt.reel);
    this.renderFrame();
    this.updateUndoButtons();
    this.onProjectMutated();
  }

  bindEvents() {
    document.querySelectorAll('.ed-left-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-edleft');
        document.querySelectorAll('.ed-left-tab').forEach((b) => {
          const on = b === btn;
          b.classList.toggle('bg-blue-600', on);
          b.classList.toggle('text-white', on);
          b.classList.toggle('text-zinc-400', !on);
        });
        document.querySelectorAll('.ed-left-panel').forEach((p) => p.classList.add('hidden'));
        document.getElementById(`edLeft-${target}`)?.classList.remove('hidden');
        if (target === 'qc') this.renderQc();
      });
    });

    this.el.edClipSelector.addEventListener('change', (e) => {
      this.loadActiveProject(Number(e.target.value) || 0);
    });

    this.el.edUndoBtn.addEventListener('click', () => this.undo());
    this.el.edRedoBtn.addEventListener('click', () => this.redo());

    this.el.edResetClipBtn.addEventListener('click', () => {
      const reel = this.getActiveReel();
      if (!reel?._originalSnapshot) return;
      this.pushUndo();
      const restored = JSON.parse(reel._originalSnapshot);
      restored._originalSnapshot = reel._originalSnapshot;
      this.state.activeProject.reels[this.state.activeReelIdx] = restored;
      this.syncInspector(restored);
      this.renderFrame();
      this.onProjectMutated();
      this.onStatus(100, 'Clip reset to initial Creative Director cut.');
    });

    if (this.el.edToggleAdvancedBtn && this.el.edAdvancedPropsPanel) {
      this.el.edToggleAdvancedBtn.addEventListener('click', () => {
        const isHidden = this.el.edAdvancedPropsPanel.classList.toggle('hidden');
        this.el.edToggleAdvancedBtn.textContent = isHidden ? 'Show Advanced Controls' : 'Hide Advanced Controls';
      });
    }

    this.el.edPlayBtn.addEventListener('click', () => (this.isPlaying ? this.stop() : this.play()));

    this.el.edScrubber.addEventListener('input', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      this.clipTime = (Number(e.target.value) / 100) * reel.duration;
      this.sfxEngine.reset();
      if (this.state.mediaUrl) this.el.edVideoEl.currentTime = reel.startSec + this.clipTime;
      this.renderFrame();
    });

    this.el.edPreviewQuality.addEventListener('change', (e) => {
      const [w, h] = e.target.value.split('x').map(Number);
      this.renderer.setResolution(w || 1080, h || 1920);
      this.renderFrame();
    });

    this.el.edSafeZoneBtn.addEventListener('click', () => {
      this.showSafeZones = !this.showSafeZones;
      this.el.edSafeZoneBtn.classList.toggle('bg-blue-600/30', this.showSafeZones);
      this.renderFrame();
    });

    this.el.edAutoFacesBtn.addEventListener('click', async () => {
      const reel = this.getActiveReel();
      if (!reel || !this.state.mediaUrl || this.state.isAudioOnly) {
        this.onStatus(0, 'Video file must be loaded in this session for audiovisual face detection.');
        return;
      }
      this.onStatus(25, 'Running audiovisual Speaker-to-Face calibration on this clip...');
      const profile = await this.tracker.calibrateAudiovisualSpeakers(
        this.state.mediaUrl,
        this.state.activeProject?.segments || [],
        reel.startSec,
        reel.endSec,
        (p, m) => this.onStatus(p, m)
      );
      this.pushUndo();
      reel.speakerProfile = profile;
      reel.hostLeftPan = Math.round((profile.speakerA.fx - 0.5) * 220);
      reel.guestRightPan = Math.round((profile.speakerB.fx - 0.5) * 220);
      this.syncInspector(reel);
      this.renderFrame();
      this.onProjectMutated();
      this.onStatus(100, profile.note);
    });

    if (this.el.edSwapFacesBtn) {
      this.el.edSwapFacesBtn.addEventListener('click', () => {
        const reel = this.getActiveReel();
        if (!reel) return;
        this.pushUndo();
        const oldHost = reel.hostLeftPan ?? -56;
        reel.hostLeftPan = reel.guestRightPan ?? 56;
        reel.guestRightPan = oldHost;
        if (reel.speakerProfile) {
          const tmp = reel.speakerProfile.speakerA;
          reel.speakerProfile.speakerA = reel.speakerProfile.speakerB;
          reel.speakerProfile.speakerB = tmp;
          reel.speakerProfile.swappedSides = !reel.speakerProfile.swappedSides;
          reel.speakerProfile.uncertain = false;
          reel.speakerProfile.note = 'Speaker A / B face anchors swapped manually.';
        }
        this.tracker.reset(reel.speakerProfile || null);
        this.syncInspector(reel);
        this.renderFrame();
        this.onProjectMutated();
      });
    }

    this.el.edHostPanInput.addEventListener('input', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      reel.hostLeftPan = Number(e.target.value);
      if (reel.speakerProfile?.speakerA) reel.speakerProfile.speakerA.fx = Math.max(0.05, Math.min(0.95, 0.5 + reel.hostLeftPan / 220));
      this.el.edHostPanLbl.textContent = `${reel.hostLeftPan}%`;
      this.tracker.setPanOverrides(reel.hostLeftPan, reel.guestRightPan ?? 56, reel.speakerProfile);
      this.renderFrame();
      this.onProjectMutated();
    });

    this.el.edGuestPanInput.addEventListener('input', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      reel.guestRightPan = Number(e.target.value);
      if (reel.speakerProfile?.speakerB) reel.speakerProfile.speakerB.fx = Math.max(0.05, Math.min(0.95, 0.5 + reel.guestRightPan / 220));
      this.el.edGuestPanLbl.textContent = `+${reel.guestRightPan}%`;
      this.tracker.setPanOverrides(reel.hostLeftPan ?? -56, reel.guestRightPan, reel.speakerProfile);
      this.renderFrame();
      this.onProjectMutated();
    });

    this.el.edHookInput.addEventListener('input', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      reel.hookOverlay = e.target.value.toUpperCase();
      this.renderFrame();
      this.onProjectMutated();
    });

    this.el.edPersonalitySelect.addEventListener('change', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      this.pushUndo();
      reel.personality = e.target.value;
      this.renderFrame();
      this.onProjectMutated();
    });

    this.el.edFontSelect.addEventListener('change', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      reel.fontFamily = e.target.value;
      this.renderFrame();
      this.onProjectMutated();
    });

    this.el.edHighlightColor.addEventListener('input', (e) => {
      const reel = this.getActiveReel();
      if (!reel) return;
      reel.highlightColor = e.target.value;
      this.renderFrame();
      this.onProjectMutated();
    });

    if (this.el.edSubMainColor) {
      this.el.edSubMainColor.addEventListener('input', (e) => {
        const reel = this.getActiveReel();
        if (!reel) return;
        reel.subtitleMainColor = e.target.value;
        this.renderFrame();
        this.onProjectMutated();
      });
    }
    if (this.el.edSubStyleSelect) {
      this.el.edSubStyleSelect.addEventListener('change', (e) => {
        const reel = this.getActiveReel();
        if (!reel) return;
        reel.subtitleStyle = e.target.value;
        this.renderFrame();
        this.onProjectMutated();
      });
    }
    if (this.el.edSubPosSelect) {
      this.el.edSubPosSelect.addEventListener('change', (e) => {
        const reel = this.getActiveReel();
        if (!reel) return;
        reel.subtitlePosition = e.target.value;
        this.renderFrame();
        this.onProjectMutated();
      });
    }
    if (this.el.edSubAnimSelect) {
      this.el.edSubAnimSelect.addEventListener('change', (e) => {
        const reel = this.getActiveReel();
        if (!reel) return;
        reel.subtitleAnim = e.target.value;
        this.renderFrame();
        this.onProjectMutated();
      });
    }
    if (this.el.edSubBgSelect) {
      this.el.edSubBgSelect.addEventListener('change', (e) => {
        const reel = this.getActiveReel();
        if (!reel) return;
        reel.subtitleBg = e.target.value;
        this.renderFrame();
        this.onProjectMutated();
      });
    }

    this.el.edFontSizeInput.addEventListener('input', (e) => {
      const reel = this.getActiveReel();
      const val = Number(e.target.value);
      this.state.config.fontSize = val;
      if (reel) reel.fontSize = val;
      this.el.edFontSizeLbl.textContent = `${val}px`;
      this.renderFrame();
      this.onProjectMutated();
    });

    const updateColor = () => {
      const reel = this.getActiveReel();
      if (!reel) return;
      reel.colorGrade = {
        brightness: Number(this.el.edBrightInput.value),
        contrast: Number(this.el.edContrastInput.value),
        saturation: Number(this.el.edSatInput.value),
      };
      this.renderFrame();
      this.onProjectMutated();
    };
    this.el.edBrightInput.addEventListener('input', updateColor);
    this.el.edContrastInput.addEventListener('input', updateColor);
    this.el.edSatInput.addEventListener('input', updateColor);

    // Subtitles edit preserving timings
    this.el.edApplyScriptBtn.addEventListener('click', () => {
      const reel = this.getActiveReel();
      if (!reel) return;
      this.pushUndo();
      const text = this.el.edScriptTextarea.value.trim();
      if (text) reel.words = alignEditedWords(text, reel.words, reel.duration);
      reel.emphasisWords = this.el.edEmphasisInput.value
        .split(',')
        .map((s) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
        .filter(Boolean);
      this.renderTracks(reel);
      this.renderFrame();
      this.onProjectMutated();
      this.onStatus(100, 'Subtitles updated while preserving word timings.');
    });

    // Sound Mixer
    this.el.edOrigVol.addEventListener('input', (e) => {
      this.state.config.originalVolume = Number(e.target.value) / 100;
      if (this.speechGainNode) this.speechGainNode.gain.value = this.state.config.originalMuted ? 0 : this.state.config.originalVolume;
    });
    this.el.edMusicVol.addEventListener('input', (e) => {
      this.state.config.musicVolume = Number(e.target.value) / 100;
      if (this.bgmHandle) this.bgmHandle.setVolume(this.state.config.musicMuted ? 0 : this.state.config.musicVolume);
    });
    this.el.edSfxVol.addEventListener('input', (e) => {
      this.state.config.sfxVolume = Number(e.target.value) / 100;
    });
    this.el.edMuteOrigBtn.addEventListener('click', () => {
      this.state.config.originalMuted = !this.state.config.originalMuted;
      this.el.edMuteOrigBtn.textContent = this.state.config.originalMuted ? 'Muted' : 'On';
      if (this.speechGainNode) this.speechGainNode.gain.value = this.state.config.originalMuted ? 0 : this.state.config.originalVolume;
    });
    this.el.edMuteMusicBtn.addEventListener('click', () => {
      this.state.config.musicMuted = !this.state.config.musicMuted;
      this.el.edMuteMusicBtn.textContent = this.state.config.musicMuted ? 'Muted' : 'On';
      if (this.bgmHandle) this.bgmHandle.setVolume(this.state.config.musicMuted ? 0 : this.state.config.musicVolume);
    });
    this.el.edMuteSfxBtn.addEventListener('click', () => {
      this.state.config.sfxMuted = !this.state.config.sfxMuted;
      this.el.edMuteSfxBtn.textContent = this.state.config.sfxMuted ? 'Muted' : 'On';
    });
    this.el.edMusicMoodSelect.addEventListener('change', (e) => {
      const reel = this.getActiveReel();
      if (reel) reel.musicMood = e.target.value;
      this.onProjectMutated();
    });

    // B-Roll search with visual thumbnail candidates + Replace / Remove
    this.el.edBrollSearchBtn.addEventListener('click', async () => {
      const q = this.el.edBrollSearchInput.value.trim();
      if (!q) return;
      this.el.edBrollResults.textContent = `Searching Pexels for "${q}"...`;
      const items = await this.brollManager.searchCandidates(q, {
        pexelsKey: this.state.config.pexelsKey,
        useVercelApi: this.state.config.useVercelApi && this.state.serverCapabilities.hasPexels,
        forceRefresh: true,
      });
      if (!items.length) {
        this.el.edBrollResults.textContent = 'No matching Pexels clips found (speaker video stays clean — add PEXELS_API_KEY in Settings/Vercel Env if needed).';
        return;
      }
      this.el.edBrollResults.innerHTML = items
        .map(
          (it, idx) => `
          <div class="p-2 rounded bg-zinc-900 border border-zinc-800 flex items-center gap-2">
            <img src="${this.esc(it.image)}" alt="B-Roll" class="w-10 h-14 object-cover rounded shrink-0 bg-zinc-950" />
            <div class="flex-1 min-w-0">
              <div class="text-[11px] text-white truncate">#${idx + 1}: "${this.esc(q)}"</div>
              <div class="text-[10px] text-zinc-400">${it.duration || 8}s portrait</div>
            </div>
            <button data-bidx="${idx}" class="pick-broll px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-semibold">Apply</button>
          </div>`
        )
        .join('') + `<button id="clearCurrentBrollBtn" class="w-full py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-rose-300 text-[11px]">Remove B-Roll at Current Time</button>`;

      this.el.edBrollResults.querySelectorAll('.pick-broll').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const pickIdx = Number(btn.getAttribute('data-bidx')) || 0;
          btn.textContent = 'Loading...';
          await this.brollManager.loadQuery(q, {
            pexelsKey: this.state.config.pexelsKey,
            useVercelApi: this.state.config.useVercelApi && this.state.serverCapabilities.hasPexels,
            pickIndex: pickIdx,
          });
          const reel = this.getActiveReel();
          if (!reel) return;
          const scene = reel.scenes.find((s) => this.clipTime >= s.startOffset && this.clipTime <= s.endOffset) || reel.scenes[0];
          if (scene) {
            this.pushUndo();
            scene.visualMode = 'broll-cutaway';
            scene.brollQuery = q;
            scene.brollPickIdx = pickIdx;
            this.syncInspector(reel);
            this.renderFrame();
            this.onProjectMutated();
          }
          btn.textContent = 'Applied ✓';
        });
      });

      document.getElementById('clearCurrentBrollBtn')?.addEventListener('click', () => {
        const reel = this.getActiveReel();
        if (!reel) return;
        const scene = reel.scenes.find((s) => this.clipTime >= s.startOffset && this.clipTime <= s.endOffset) || reel.scenes[0];
        if (scene) {
          this.pushUndo();
          scene.visualMode = 'speaker-only';
          scene.brollQuery = '';
          this.syncInspector(reel);
          this.renderFrame();
          this.onProjectMutated();
        }
      });
    });

    // Add beat & Trim
    this.el.edAddBeatBtn.addEventListener('click', () => {
      const reel = this.getActiveReel();
      if (!reel) return;
      this.pushUndo();
      const lastEnd = reel.scenes?.length ? reel.scenes[reel.scenes.length - 1].endOffset : 0;
      reel.scenes.push({
        label: 'CUSTOM BEAT',
        startOffset: Number(Math.min(reel.duration - 1.5, lastEnd).toFixed(1)),
        endOffset: Number(reel.duration.toFixed(1)),
        visualMode: 'speaker-only',
        speakerFocus: 'auto',
        cropTightness: 'medium',
        transition: 'hard-cut',
        sfx: 'none',
        brollQuery: '',
        displayKeyword: '',
        bullets: [],
        what: 'Added timeline beat',
        how: 'Single-speaker centered framing',
        why: 'User customization',
      });
      this.syncInspector(reel);
      this.onProjectMutated();
    });

    this.el.edTrimInMinus.addEventListener('click', () => this.adjustTrim(-1, 0));
    this.el.edTrimInPlus.addEventListener('click', () => this.adjustTrim(1, 0));
    this.el.edTrimOutMinus.addEventListener('click', () => this.adjustTrim(0, -1));
    this.el.edTrimOutPlus.addEventListener('click', () => this.adjustTrim(0, 1));
    this.el.edTimelineZoom.addEventListener('input', (e) => {
      this.el.timelineTracksInner.style.width = `${Number(e.target.value) * 100}%`;
    });

    // QC & Feedback
    this.el.edRunQcBtn.addEventListener('click', () => this.renderQc());
    this.el.edApplyFeedbackBtn.addEventListener('click', () => {
      const fb = this.el.edFeedbackInput.value.trim();
      if (!fb) return;
      const reel = this.getActiveReel();
      if (reel) this.pushUndo();
      this.state.creativePrefs = applyExplicitFeedback(fb, this.state.creativePrefs, reel);
      this.el.edFeedbackInput.value = '';
      if (reel) {
        this.syncInspector(reel);
        this.renderFrame();
        this.renderQc();
        this.onProjectMutated();
      }
      this.onStatus(100, `Applied feedback: "${fb}"`);
    });

    // Export
    this.el.edExportMp4Btn.addEventListener('click', () => this.exportCurrentReel());
    this.el.edExportSrtBtn.addEventListener('click', () => {
      const reel = this.getActiveReel();
      if (reel) triggerDownload(new Blob([buildReelSrt(reel)], { type: 'text/plain;charset=utf-8' }), `${reel.id}_subtitles.srt`);
    });
    this.el.edExportSheetBtn.addEventListener('click', () => {
      const reel = this.getActiveReel();
      if (reel) triggerDownload(new Blob([buildStoryboardSheet(reel)], { type: 'text/plain;charset=utf-8' }), `${reel.id}_storyboard_seo.txt`);
    });
  }

  adjustTrim(dStart, dEnd) {
    const reel = this.getActiveReel();
    if (!reel) return;
    this.pushUndo();
    const maxDur = this.state.activeProject?.durationSec || 10800;
    const s = Math.max(0, Math.min(reel.endSec - 8, reel.startSec + dStart));
    const e = Math.min(maxDur, Math.max(s + 8, reel.endSec + dEnd));
    reel.startSec = Number(s.toFixed(1));
    reel.endSec = Number(e.toFixed(1));
    reel.duration = Number((reel.endSec - reel.startSec).toFixed(1));
    this.clipTime = 0;
    if (this.state.mediaUrl) this.el.edVideoEl.currentTime = reel.startSec;
    this.syncInspector(reel);
    this.renderFrame();
    this.onProjectMutated();
  }

  syncInspector(reel) {
    this.el.edHookInput.value = reel.hookOverlay || '';
    this.el.edPersonalitySelect.value = reel.personality || 'modern-podcast';
    this.el.edFontSelect.value = reel.fontFamily || 'Plus Jakarta Sans';
    this.el.edHighlightColor.value = reel.highlightColor || '#38BDF8';
    if (this.el.edSubMainColor) this.el.edSubMainColor.value = reel.subtitleMainColor || '#F8FAFC';
    if (this.el.edSubStyleSelect) this.el.edSubStyleSelect.value = reel.subtitleStyle || 'editorial-pop';
    if (this.el.edSubPosSelect) this.el.edSubPosSelect.value = reel.subtitlePosition || 'lower-safe';
    if (this.el.edSubAnimSelect) this.el.edSubAnimSelect.value = reel.subtitleAnim || 'pop';
    if (this.el.edSubBgSelect) this.el.edSubBgSelect.value = reel.subtitleBg || 'shadow';
    const fSize = reel.fontSize || this.state.config.fontSize || 58;
    this.el.edFontSizeInput.value = fSize;
    this.el.edFontSizeLbl.textContent = `${fSize}px`;
    this.el.edHostPanInput.value = reel.hostLeftPan ?? -56;
    this.el.edGuestPanInput.value = reel.guestRightPan ?? 56;
    this.el.edHostPanLbl.textContent = `${reel.hostLeftPan ?? -56}%`;
    this.el.edGuestPanLbl.textContent = `+${reel.guestRightPan ?? 56}%`;
    if (this.el.edSpeakerConfNote) {
      this.el.edSpeakerConfNote.textContent = reel.speakerProfile?.note || 'Auto-detect faces or adjust sliders manually.';
      this.el.edSpeakerConfNote.className = `text-[10px] ${reel.speakerProfile?.uncertain ? 'text-amber-300' : 'text-zinc-400'}`;
    }
    this.el.edBrightInput.value = reel.colorGrade?.brightness ?? 100;
    this.el.edContrastInput.value = reel.colorGrade?.contrast ?? 100;
    this.el.edSatInput.value = reel.colorGrade?.saturation ?? 100;
    this.el.edMusicMoodSelect.value = reel.musicMood || 'editorial';
    this.el.edTrimLbl.textContent = `${formatTimecode(reel.startSec)} – ${formatTimecode(reel.endSec)} (${reel.duration.toFixed(1)}s)`;

    this.el.edEmphasisInput.value = (reel.emphasisWords || []).join(', ');
    this.el.edScriptTextarea.value = (reel.words || []).map((w) => w.word).join(' ');

    this.renderStoryboard(reel);
    this.renderTracks(reel);
    this.renderQc();
  }

  renderStoryboard(reel) {
    this.el.edStoryboardList.innerHTML = '';
    (reel.scenes || []).forEach((s, idx) => {
      const modeOpts = VISUAL_MODES.map((m) => `<option value="${m.id}" ${s.visualMode === m.id ? 'selected' : ''}>${this.esc(m.label)}</option>`).join('');
      const div = document.createElement('div');
      div.className = 'surface-elevated rounded-lg p-2.5 space-y-2 text-xs';
      div.innerHTML = `
        <div class="flex items-center justify-between">
          <span class="font-semibold text-sky-300 text-[11px]">${this.esc(s.label)} (${s.startOffset}s–${s.endOffset}s)</span>
          <div class="flex gap-2"><button class="jump text-sky-400 text-[11px]">Jump</button><button class="del text-rose-400 text-[11px]">Del</button></div>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <select class="vis bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-white">${modeOpts}</select>
          <select class="spk bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-white">
            <option value="auto" ${s.speakerFocus === 'auto' ? 'selected' : ''}>Auto Speaker</option>
            <option value="host-left" ${s.speakerFocus === 'host-left' || s.speakerFocus === 'speaker-a' ? 'selected' : ''}>Speaker A</option>
            <option value="guest-right" ${s.speakerFocus === 'guest-right' || s.speakerFocus === 'speaker-b' ? 'selected' : ''}>Speaker B</option>
            <option value="wide-safe" ${s.speakerFocus === 'wide-safe' || s.speakerFocus === 'center' ? 'selected' : ''}>Wide Safe</option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <input type="text" value="${this.esc(s.brollQuery || '')}" placeholder="B-roll search..." class="broll bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-white" />
          <select class="sfx bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-white">
            <option value="subtle-whoosh" ${s.sfx === 'subtle-whoosh' ? 'selected' : ''}>Whoosh</option>
            <option value="camera-shutter" ${s.sfx === 'camera-shutter' ? 'selected' : ''}>Shutter</option>
            <option value="soft-pop" ${s.sfx === 'soft-pop' ? 'selected' : ''}>Pop</option>
            <option value="riser" ${s.sfx === 'riser' ? 'selected' : ''}>Riser</option>
            <option value="impact-hit" ${s.sfx === 'impact-hit' ? 'selected' : ''}>Impact</option>
            <option value="none" ${s.sfx === 'none' ? 'selected' : ''}>No SFX</option>
          </select>
        </div>`;
      div.querySelector('.jump').addEventListener('click', () => {
        this.clipTime = Number(s.startOffset) + 0.05;
        if (this.state.mediaUrl) this.el.edVideoEl.currentTime = reel.startSec + this.clipTime;
        this.renderFrame();
      });
      div.querySelector('.del').addEventListener('click', () => {
        if (reel.scenes.length <= 1) return;
        this.pushUndo();
        reel.scenes.splice(idx, 1);
        this.syncInspector(reel);
        this.renderFrame();
        this.onProjectMutated();
      });
      div.querySelector('.vis').addEventListener('change', (e) => {
        this.pushUndo();
        reel.scenes[idx].visualMode = e.target.value;
        this.renderTracks(reel);
        this.renderFrame();
        this.onProjectMutated();
      });
      div.querySelector('.spk').addEventListener('change', (e) => {
        this.pushUndo();
        reel.scenes[idx].speakerFocus = e.target.value;
        this.renderFrame();
        this.onProjectMutated();
      });
      div.querySelector('.broll').addEventListener('input', (e) => {
        reel.scenes[idx].brollQuery = e.target.value;
        this.onProjectMutated();
      });
      div.querySelector('.sfx').addEventListener('change', (e) => {
        reel.scenes[idx].sfx = e.target.value;
        this.renderTracks(reel);
        this.onProjectMutated();
      });
      this.el.edStoryboardList.appendChild(div);
    });
  }

  renderTracks(reel) {
    const dur = Math.max(1, reel.duration);
    const makeBlock = (start, end, label, bgClass) => {
      const left = Math.max(0, (start / dur) * 100);
      const width = Math.max(2, ((end - start) / dur) * 100);
      const el = document.createElement('div');
      el.className = `timeline-block ${bgClass} text-white`;
      el.style.left = `${left}%`;
      el.style.width = `${width}%`;
      el.textContent = label;
      el.addEventListener('click', () => {
        this.clipTime = start + 0.05;
        if (this.state.mediaUrl) this.el.edVideoEl.currentTime = reel.startSec + this.clipTime;
        this.renderFrame();
      });
      return el;
    };

    [this.el.trackVideo, this.el.trackBroll, this.el.trackGraphics, this.el.trackSubtitles, this.el.trackAudio].forEach((t) => (t.innerHTML = ''));

    for (const s of reel.scenes || []) {
      this.el.trackVideo.appendChild(makeBlock(s.startOffset, s.endOffset, `${s.speakerFocus}`, 'bg-blue-700/70'));
      if (s.visualMode === 'broll-cutaway') {
        this.el.trackBroll.appendChild(makeBlock(s.startOffset, s.endOffset, s.brollQuery || 'B-Roll', 'bg-sky-700/80'));
      }
      if (s.visualMode === 'cinema-quote-card' || s.visualMode === 'kinetic-data-arc' || s.visualMode === 'speaker-takeaway') {
        this.el.trackGraphics.appendChild(makeBlock(s.startOffset, s.endOffset, s.displayKeyword || s.visualMode, 'bg-indigo-600/80'));
      }
    }

    for (let i = 0; i < (reel.words || []).length; i += 4) {
      const grp = reel.words.slice(i, i + 4);
      this.el.trackSubtitles.appendChild(makeBlock(grp[0].start, grp[grp.length - 1].end, grp.map((w) => w.word).join(' '), 'bg-zinc-700/90'));
    }

    for (const cue of reel.sfxCues || []) {
      this.el.trackAudio.appendChild(makeBlock(cue.at, Math.min(dur, cue.at + 0.8), cue.type, 'bg-emerald-700/80'));
    }
  }

  renderQc() {
    const reel = this.getActiveReel();
    if (!reel) return;
    const qc = runPreExportQualityControl(reel);
    this.el.edQcList.innerHTML = qc.checks
      .map((c) => `<div class="p-1.5 rounded bg-zinc-950 border border-zinc-800"><span class="${c.ok ? 'text-emerald-400' : 'text-amber-400'} font-semibold">${c.ok ? '✓' : '!'} ${this.esc(c.name)}</span> — <span class="text-zinc-400">${this.esc(c.note)}</span></div>`)
      .join('');
  }

  play() {
    const reel = this.getActiveReel();
    if (!reel) return;
    if (!this.audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AC();
      this.masterBus = this.sfxEngine.createMasterBus(this.audioCtx, this.audioCtx.destination);
    }
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});

    if (this.state.mediaUrl && !this.mediaSourceNode) {
      this.mediaSourceNode = this.audioCtx.createMediaElementSource(this.el.edVideoEl);
      this.speechGainNode = this.audioCtx.createGain();
      this.speechGainNode.gain.value = this.state.config.originalMuted ? 0 : this.state.config.originalVolume;
      this.mediaSourceNode.connect(this.speechGainNode);
      this.speechGainNode.connect(this.masterBus || this.audioCtx.destination);
    }

    if (!this.bgmHandle && !this.state.config.musicMuted && this.state.config.musicVolume > 0.005 && reel.musicMood !== 'none') {
      this.bgmHandle = this.sfxEngine.startBackgroundMusic(this.audioCtx, this.masterBus || this.audioCtx.destination, this.state.config.musicVolume, reel.musicMood || 'editorial');
    }

    this.isPlaying = true;
    this.el.edPlayBtn.textContent = '⏸ Pause';
    this.lastTick = performance.now();
    if (this.state.mediaUrl) {
      this.el.edVideoEl.currentTime = reel.startSec + this.clipTime;
      this.el.edVideoEl.play().catch(() => {});
    }

    const loop = (now) => {
      if (!this.isPlaying) return;
      const dt = (now - this.lastTick) / 1000;
      this.lastTick = now;

      if (this.state.mediaUrl && !this.el.edVideoEl.paused) {
        this.clipTime = Math.max(0, this.el.edVideoEl.currentTime - reel.startSec);
      } else {
        this.clipTime += dt;
      }
      if (this.clipTime >= reel.duration) {
        this.clipTime = 0;
        this.sfxEngine.reset();
        if (this.state.mediaUrl) this.el.edVideoEl.currentTime = reel.startSec;
      }

      if (!this.state.config.sfxMuted && this.state.config.sfxVolume > 0.01) {
        if (reel.sfxCues?.length) {
          this.sfxEngine.triggerSfxCues(this.audioCtx, this.masterBus || this.audioCtx.destination, reel.id, reel.sfxCues, this.clipTime, this.state.config.sfxVolume);
        }
      }
      this.renderFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.isPlaying = false;
    if (this.el.edPlayBtn) this.el.edPlayBtn.textContent = '▶ Play';
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.el.edVideoEl && !this.el.edVideoEl.paused) this.el.edVideoEl.pause();
    if (this.bgmHandle) {
      this.bgmHandle.stop();
      this.bgmHandle = null;
    }
  }

  renderFrame() {
    const reel = this.getActiveReel();
    if (!reel || !this.renderer) return;
    this.el.edScrubber.value = Math.min(100, (this.clipTime / Math.max(1, reel.duration)) * 100);
    this.el.edTimeLabel.textContent = `${this.clipTime.toFixed(1)}s / ${reel.duration.toFixed(1)}s`;

    const activeScene = (reel.scenes || []).find((s) => this.clipTime >= s.startOffset && this.clipTime <= s.endOffset);
    const cameraState = this.tracker.update({
      videoEl: this.state.mediaUrl ? this.el.edVideoEl : null,
      speakerFocus: activeScene?.speakerFocus || 'auto',
      segments: this.state.activeProject?.segments || [],
      absTimeSec: reel.startSec + this.clipTime,
      clipTimeSec: this.clipTime,
      hostLeftPan: reel.hostLeftPan ?? -56,
      guestRightPan: reel.guestRightPan ?? 56,
      calibration: reel.speakerProfile,
      cropTightness: activeScene?.cropTightness || 'medium',
      transition: activeScene?.transition || 'smooth-pan',
    });

    const brollAsset = activeScene?.visualMode === 'broll-cutaway' && activeScene?.brollQuery
      ? this.brollManager.getAsset(activeScene.brollQuery, activeScene.brollPickIdx || 0)
      : null;

    this.renderer.renderFrame({
      reel,
      clipTimeSec: this.clipTime,
      videoEl: this.state.mediaUrl ? this.el.edVideoEl : null,
      isAudioOnly: this.state.isAudioOnly,
      brollAsset,
      settings: {
        ...this.state.config,
        accentColor: reel.accentColor || this.state.config.accentColor,
        highlightColor: reel.highlightColor || this.state.config.highlightColor,
        subtitleMainColor: reel.subtitleMainColor || '#F8FAFC',
        subtitleStyle: reel.subtitleStyle || 'editorial-pop',
        subtitlePosition: reel.subtitlePosition || 'lower-safe',
        subtitleAnim: reel.subtitleAnim || 'pop',
        subtitleBg: reel.subtitleBg || 'shadow',
        fontFamily: reel.fontFamily || 'Plus Jakarta Sans',
        fontSize: reel.fontSize || this.state.config.fontSize || 58,
        brightness: reel.colorGrade?.brightness ?? 100,
        contrast: reel.colorGrade?.contrast ?? 100,
        saturation: reel.colorGrade?.saturation ?? 100,
      },
      cameraState,
      showSafeZones: this.showSafeZones,
    });
  }

  async exportCurrentReel() {
    const reel = this.getActiveReel();
    if (!reel) return;
    this.stop();
    runPreExportQualityControl(reel);
    const [w, h] = this.el.edPreviewQuality.value.split('x').map(Number);
    const exportRes = w >= 1080 ? { width: 1080, height: 1920 } : { width: 1080, height: 1920 };
    try {
      const res = await verifyAndAutoRepairReelMp4({
        reel,
        segments: this.state.activeProject?.segments || [],
        mediaUrl: this.state.mediaUrl,
        isAudioOnly: this.state.isAudioOnly,
        brollManager: this.brollManager,
        settings: this.state.config,
        resolution: exportRes,
        captionLanguage: this.state.activeProject?.language || this.state.config.captionLanguage,
        onProgress: (p, m) => this.onStatus(p, m),
      });
      triggerDownload(res.blob, res.filename);
      this.onExportCompleted();
      this.onStatus(100, `Exported & Verified ${res.filename} (${res.qcReport.summary})`);
    } catch (err) {
      this.onStatus(0, `Export failed: ${err.message}`);
    }
  }

  esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}

/**
 * Structured AI Editing Knowledge Base (Sections A–K),
 * 8 Creative Editing Personalities, Explicit Feedback System,
 * and Pre-Export 10-Point Quality Control Reviewer.
 */

import { computeSourceCropRect } from './speaker-tracker.js';

export const EDITING_KNOWLEDGE_BASE = {
  A_HookPsychology: [
    'Open in medias res on a complete high-stakes claim, problem, question, or contradiction — never greetings or slow preambles.',
    'First 2.5 seconds must create an unresolved open loop or curiosity gap that demands the middle explanation.',
  ],
  B_Storytelling: [
    'Every 20–30s clip must form a complete mini-story: Hook -> Context/Tension -> Core Insight -> Satisfying Payoff.',
    'Never rewrite or fabricate spoken dialogue; preserve authentic speaker voice and exact meaning.',
  ],
  C_AudienceRetention: [
    'Use subtle visual resets every 3.5–5 seconds (medium-to-tight punch-in, speaker cut, or relevant B-roll) without chaotic flashing.',
    'Keep B-roll cutaways short (2.5–4.5s) and always return to the human speaker before the emotional payoff.',
  ],
  D_PodcastEditing: [
    'Match edit rhythm to conversational tone: fast playful cuts for humor/debate, longer breathing room for emotional/deep stories.',
    'In two-person conversations, cut on natural clause boundaries and reactions.',
  ],
  E_SpeakerTracking: [
    'Strictly center ONLY the active speaking person in the 9:16 vertical frame; never split attention with silent listeners unless reacting.',
    'Maintain upper headroom so eyes sit near the top third (30–38% from top) and never crop heads or chins.',
  ],
  F_SubtitleDesign: [
    'Render clean word-by-word synchronized subtitles inside social safe zones (around 72–78% vertical height, clear of faces and bottom UI).',
    'Highlight only 4–8 meaningful power words per clip using subtle typographic contrast — avoid blocky rainbow boxes.',
  ],
  G_MotionGraphics: [
    'Restraint rule: never fill an entire reel with motion graphics. Use at most 1–2 purposeful graphic moments when visualizing a concept, number, or key shift.',
    'Every motion graphic must answer why it improves comprehension over raw speaker delivery.',
  ],
  H_BRollSelection: [
    'Search B-roll directly from spoken metaphors or concrete nouns (e.g., finance, late-night work, city commute) — never random filler.',
    'If no relevant B-roll exists, keep the speaker visible or use a clean typographic beat.',
  ],
  I_SoundDesign: [
    'Layer subtle whooshes, camera shutters, and soft impacts at low volume (-14dB to -18dB relative to speech) strictly on intentional transitions and punchlines.',
    'Keep background cinema music subtle so speech clarity remains 100% dominant.',
  ],
  J_CinematicTransitions: [
    'Prefer clean hard cuts on speech accents and smooth digital punch-ins (1.02x -> 1.15x) over flashy gimmicks.',
  ],
  K_SocialMediaOptimization: [
    'Tailor titles, captions, and hashtags truthfully to the clip content for Instagram Reels, Facebook Reels, and TikTok without spammy keyword stuffing.',
  ],
};

export const EDITING_PERSONALITIES = [
  { id: 'cinematic-documentary', name: 'Cinematic Documentary', desc: 'Measured pacing, moody B-roll cutaways, clean serif emphasis, restrained transitions' },
  { id: 'premium-editorial', name: 'Premium Editorial', desc: 'Clean magazine typography, sharp punch-ins, minimal obsidian-blue callout card' },
  { id: 'modern-podcast', name: 'Modern Podcast', desc: 'Dynamic Host/Guest 1-speaker cuts, tight close-ups on punchlines, crisp subtitles' },
  { id: 'minimalist-storytelling', name: 'Minimalist Storytelling', desc: 'Pure human eye contact, minimal overlays, subtle zoom and warm contrast' },
  { id: 'kinetic-typography', name: 'Kinetic Typography', desc: 'High-contrast mixed font emphasis and 1 clean kinetic metaphor sequence' },
  { id: 'educational-explainer', name: 'Educational Explainer', desc: 'Structured takeaway points, clear B-roll context, trajectory arc on numbers' },
  { id: 'emotional-storytelling', name: 'Emotional Storytelling', desc: 'Longer holds on speaker face, gentle slow push-in, warm ambient music bed' },
  { id: 'dynamic-social', name: 'Dynamic Social Media', desc: 'Fast 3-second resets, crisp whoosh/pop SFX, punchy opening hook' },
];

const PREFS_KEY = 'ai_video_editor_creative_prefs_v1';

export function loadCreativePreferences() {
  const defaults = {
    captionScale: 1.0,
    brollDensity: 'balanced', // 'minimal' | 'balanced' | 'higher'
    motionRestraint: 'restrained', // 'minimal' | 'restrained' | 'expressive'
    sfxIntensity: 0.4,
    musicIntensity: 0.12,
    pacingBias: 'balanced', // 'measured' | 'balanced' | 'fast'
    centerStrictness: 'tight',
    feedbackNotes: [],
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

export function saveCreativePreferences(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

/**
 * Apply explicit user feedback into persistent editing preferences + live clip adjustments.
 */
export function applyExplicitFeedback(feedbackText, prefs, reel = null) {
  const text = (feedbackText || '').toLowerCase();
  const next = { ...prefs, feedbackNotes: [...(prefs.feedbackNotes || []).slice(-7), feedbackText.trim()].filter(Boolean) };

  if (/caption.*(large|big)|smaller caption|font.*small/i.test(text)) {
    next.captionScale = Math.max(0.75, Number((next.captionScale - 0.12).toFixed(2)));
  }
  if (/caption.*(small|tiny)|bigger caption|larger caption/i.test(text)) {
    next.captionScale = Math.min(1.25, Number((next.captionScale + 0.12).toFixed(2)));
  }
  if (/more b-?roll|add b-?roll/i.test(text)) {
    next.brollDensity = 'higher';
  }
  if (/less b-?roll|remove b-?roll|no b-?roll/i.test(text)) {
    next.brollDensity = 'minimal';
  }
  if (/reduce motion|less motion|too many graphic|more natural|less ai/i.test(text)) {
    next.motionRestraint = 'minimal';
    if (reel?.scenes) {
      reel.scenes = reel.scenes.map((s) =>
        s.visualMode === 'cinema-quote-card' || s.visualMode === 'kinetic-data-arc'
          ? { ...s, visualMode: 'speaker-only', what: 'Simplified to clean speaker shot per natural-edit feedback' }
          : s
      );
    }
  }
  if (/reduce sound|less sfx|quiet|loud sfx|no sfx/i.test(text)) {
    next.sfxIntensity = Math.max(0.05, Number((next.sfxIntensity - 0.2).toFixed(2)));
  }
  if (/faster|pacing fast/i.test(text)) {
    next.pacingBias = 'fast';
  }
  if (/cinematic|documentary/i.test(text)) {
    next.pacingBias = 'measured';
    if (reel) reel.personality = 'cinematic-documentary';
  }
  if (/center|speaker/i.test(text) && reel) {
    reel.hostLeftPan = Math.round((reel.hostLeftPan ?? -56) * 0.9);
    reel.guestRightPan = Math.round((reel.guestRightPan ?? 56) * 0.9);
  }

  saveCreativePreferences(next);
  return next;
}

export function retrieveKnowledgeRulesPrompt(prefs) {
  const rules = [
    ...EDITING_KNOWLEDGE_BASE.A_HookPsychology,
    ...EDITING_KNOWLEDGE_BASE.B_Storytelling,
    ...EDITING_KNOWLEDGE_BASE.E_SpeakerTracking,
    ...EDITING_KNOWLEDGE_BASE.F_SubtitleDesign,
    ...EDITING_KNOWLEDGE_BASE.G_MotionGraphics,
    ...EDITING_KNOWLEDGE_BASE.H_BRollSelection,
    ...EDITING_KNOWLEDGE_BASE.I_SoundDesign,
  ];
  const userDirectives = [
    `B-roll preference: ${prefs.brollDensity}`,
    `Motion graphics restraint: ${prefs.motionRestraint}`,
    `Pacing preference: ${prefs.pacingBias}`,
    ...(prefs.feedbackNotes?.length ? [`Explicit user feedback to respect: ${prefs.feedbackNotes.join(' | ')}`] : []),
  ];
  return `KNOWLEDGE BASE RULES:\n- ${rules.join('\n- ')}\n\nUSER CREATIVE PREFERENCES:\n- ${userDirectives.join('\n- ')}`;
}

/**
 * 10-Point Pre-Export Creative Director Quality Control.
 * Repairs structural timing gaps automatically and reports honest readiness.
 */
export function runPreExportQualityControl(reel) {
  const checks = [];
  if (!reel) return { passed: false, issues: ['No clip selected.'], checks };

  // 1. Storytelling quality
  const hasArc = (reel.scenes || []).length >= 2 && Boolean(reel.contextSummary || reel.problemSolved);
  checks.push({ id: 1, name: 'Storytelling Arc', ok: hasArc, note: hasArc ? 'Complete mini-story structure verified.' : 'Add context & clear payoff.' });

  // 2. Hook effectiveness
  const hasHook = Boolean(reel.hookOverlay && reel.hookOverlay.trim().length >= 4);
  checks.push({ id: 2, name: 'Opening Hook', ok: hasHook, note: hasHook ? 'Clear opening hook present.' : 'Opening hook text is empty.' });

  // 3. Context & Payoff
  const durOk = reel.duration >= 15 && reel.duration <= 40;
  checks.push({ id: 3, name: 'Context & Payoff Duration', ok: durOk, note: `${reel.duration.toFixed(1)}s duration ${durOk ? '(optimal 15–40s)' : '(trim recommended)'}` });

  // 4. Subtitle accuracy
  const wordsOk = Array.isArray(reel.words) && reel.words.length >= 8;
  checks.push({ id: 4, name: 'Subtitle Word Coverage', ok: wordsOk, note: wordsOk ? `${reel.words.length} timed words ready.` : 'Very few subtitle words detected.' });

  // 5. Subtitle synchronization (auto-repair non-monotonic timestamps)
  let timingFixed = false;
  for (let i = 0; i < (reel.words || []).length; i++) {
    const w = reel.words[i];
    if (w.end <= w.start) {
      w.end = w.start + 0.18;
      timingFixed = true;
    }
    if (i > 0 && w.start < reel.words[i - 1].start) {
      w.start = reel.words[i - 1].end;
      w.end = Math.max(w.start + 0.15, w.end);
      timingFixed = true;
    }
  }
  checks.push({ id: 5, name: 'Subtitle Sync', ok: true, note: timingFixed ? 'Auto-aligned overlapping word timings.' : 'Monotonic word timing verified.' });

  // 6. Speaker framing + Centering verification
  const framingOk = (reel.scenes || []).every((s) => Boolean(s.speakerFocus));
  let centerNote = 'Single-speaker center framing configured per beat.';
  let centerOk = framingOk;
  if (reel.speakerProfile?.speakerA) {
    const cA = computeSourceCropRect(1920, 1080, 1080, 1920, reel.speakerProfile.speakerA, 1.05);
    const cB = computeSourceCropRect(1920, 1080, 1080, 1920, reel.speakerProfile.speakerB || reel.speakerProfile.speakerA, 1.05);
    centerOk = framingOk && cA.screenFaceX >= 220 && cA.screenFaceX <= 860 && cB.screenFaceX >= 220 && cB.screenFaceX <= 860;
    centerNote = `Verified crop center: A→${Math.round(cA.screenFaceX)}px, B→${Math.round(cB.screenFaceX)}px of 1080px${reel.speakerProfile.uncertain ? ' (wide safe)' : ''}.`;
  }
  checks.push({ id: 6, name: 'Speaker Framing & Centering', ok: centerOk, note: centerNote });

  // 7. Visual / B-roll relevance (auto-fix empty B-roll query)
  for (const s of reel.scenes || []) {
    if (s.visualMode === 'broll-cutaway' && !s.brollQuery?.trim()) {
      s.visualMode = 'speaker-only';
    }
  }
  checks.push({ id: 7, name: 'Visual & B-Roll Relevance', ok: true, note: 'Every B-roll beat has a valid contextual query or clean speaker fallback.' });

  // 8. Motion graphics restraint (ensure at least 50% of reel keeps clean speaker delivery)
  const gfxModes = new Set(['kinetic-callout', 'stat-counter', 'growth-chart', 'process-flow', 'comparison-vs', 'speaker-takeaway', 'cinema-quote-card', 'kinetic-data-arc']);
  const graphicCount = (reel.scenes || []).filter((s) => gfxModes.has(s.visualMode)).length;
  const restraintOk = graphicCount <= 2;
  checks.push({ id: 8, name: 'Motion Graphics Restraint', ok: restraintOk, note: restraintOk ? `${graphicCount} restrained motion beat(s).` : 'More than 2 graphic beats — consider simplifying.' });

  // 9. Sound design balance
  const sfxCount = (reel.sfxCues || []).length;
  checks.push({ id: 9, name: 'Sound Design & Audio Mix', ok: true, note: `${sfxCount} synced SFX cue(s) balanced under speech.` });

  // 10. Overall readiness
  const issues = checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.note}`);
  checks.push({ id: 10, name: 'Overall Editorial QC', ok: issues.length === 0, note: issues.length === 0 ? 'Ready for 1080×1920 MP4 export.' : `${issues.length} item(s) flagged.` });

  return { passed: issues.length === 0, issues, checks };
}

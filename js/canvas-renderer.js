/**
 * Cinema-Grade Single-Speaker & After-Effects Editorial Renderer
 * Inspired directly by @yoons.work & @kreatize_ podcast edits:
 * - Strict Single-Speaker 9:16 Centering (medium chest-up <-> tight close-up)
 * - Script-timed Pexels B-Roll Cutaways
 * - iOS Photos Viewer Wrapper + Serif Keyword Accent
 * - AE Kinetic Metaphor Path / Dotted-Grid + Masked Speaker Bullets
 * - Clean Mixed-Font Word-by-Word Subtitles with Important Word Highlights
 * - Zero Watermark, Zero Logo, Zero AI Clutter
 */

export class ReelCanvasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1080;
    this.height = 1920;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  setResolution(width, height) {
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  renderFrame({
    reel,
    clipTimeSec,
    videoEl = null,
    isAudioOnly = true,
    brollAsset = null,
    settings = {},
    activePanX = 0,
    activeSide = 'left',
    showSafeZones = false,
  }) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const scale = W / 1080;

    const {
      accentColor = reel.accentColor || '#3B82F6',
      highlightColor = reel.highlightColor || '#38BDF8',
      fontSize = 60,
      enableZoom = true,
      enableProgressBar = true,
      hostLeftPan = reel.hostLeftPan ?? -56,
      guestRightPan = reel.guestRightPan ?? 56,
    } = settings;

    const activeScene = this.getActiveScene(reel.scenes, clipTimeSec);
    const sceneDur = activeScene ? Math.max(0.2, activeScene.endOffset - activeScene.startOffset) : 1;
    const sceneElapsed = activeScene ? Math.max(0, clipTimeSec - activeScene.startOffset) : 0;
    const sceneProgress = Math.min(1, sceneElapsed / sceneDur);
    const visualMode = activeScene?.visualMode || 'speaker-only';

    // Zoom: medium (1.02) vs tight close-up (1.16) + gentle push-in
    let baseZoom = activeScene?.cropTightness === 'tight' ? 1.15 : 1.02;
    if (enableZoom) {
      baseZoom += 0.05 * sceneProgress;
    }

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    const hasVideoFrame = videoEl && !isAudioOnly && videoEl.readyState >= 2 && videoEl.videoWidth > 0;

    // 1. Render Beat Visual Mode
    if (visualMode === 'broll-cutaway') {
      this.drawBRollCutaway(ctx, W, H, brollAsset, sceneProgress, clipTimeSec, accentColor, activeScene?.brollQuery, scale);
    } else if (visualMode === 'ios-viewer') {
      this.drawIosViewerFrame(ctx, W, H, videoEl, hasVideoFrame, brollAsset, activePanX, activeSide, baseZoom, activeScene, clipTimeSec, accentColor, scale);
    } else if (visualMode === 'ae-metaphor') {
      this.drawAeMetaphorScene(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'speaker-bullets') {
      this.drawMaskedSpeakerBullets(ctx, W, H, videoEl, hasVideoFrame, activePanX, activeSide, baseZoom, sceneProgress, activeScene, accentColor, highlightColor, scale);
    } else {
      // `speaker-only`: Strict Single Active Speaker centered in 9:16
      if (hasVideoFrame) {
        this.drawCenteredSpeakerCrop(ctx, videoEl, 0, 0, W, H, baseZoom, activePanX);
      } else {
        this.drawDemoSingleSpeaker(ctx, W, H, baseZoom, activePanX, activeSide, clipTimeSec, accentColor, scale, reel);
      }
    }

    // Subtle flash-cut / transition feel on beat entry
    if (activeScene?.transition === 'flash-cut' && sceneElapsed < 0.12) {
      ctx.fillStyle = `rgba(224, 242, 254, ${(1 - sceneElapsed / 0.12) * 0.3})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Editorial subtle top & bottom gradient for subtitle legibility (skip heavy darken on white iOS frame)
    if (visualMode !== 'ios-viewer') {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, 'rgba(5, 7, 11, 0.42)');
      grad.addColorStop(0.24, 'rgba(5, 7, 11, 0)');
      grad.addColorStop(0.65, 'rgba(5, 7, 11, 0.08)');
      grad.addColorStop(1, 'rgba(5, 7, 11, 0.80)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // 5px Sleek Top Retention Hairline
    if (enableProgressBar) {
      const pct = Math.min(1, Math.max(0, clipTimeSec / Math.max(1, reel.duration)));
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, 0, W, 5 * scale);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, W * pct, 5 * scale);
    }

    // Clean Editorial Opener Title (first 2.6s only, never boxy spam)
    if (clipTimeSec <= 2.8 && reel.hookOverlay && visualMode === 'speaker-only') {
      this.drawCleanHookOpener(ctx, W, H, clipTimeSec, reel.hookOverlay, accentColor, scale);
    }

    // Script-Synced Editorial Word-by-Word Subtitles with Important Word Highlights
    const subY = visualMode === 'ios-viewer' ? H * 0.72 : visualMode === 'speaker-bullets' ? H * 0.84 : H * 0.76;
    this.drawEditorialSubtitles(
      ctx,
      W,
      subY,
      reel.words,
      reel.emphasisWords || [],
      clipTimeSec,
      accentColor,
      highlightColor,
      fontSize * scale,
      scale,
      visualMode === 'ios-viewer'
    );

    if (showSafeZones) {
      this.drawSafeZones(ctx, W, H, scale);
    }

    ctx.restore();
  }

  getActiveScene(scenes = [], t) {
    return scenes.find((s) => t >= s.startOffset && t <= s.endOffset) || scenes[scenes.length - 1] || null;
  }

  drawCenteredSpeakerCrop(ctx, video, dx, dy, dw, dh, zoom, panPercent) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const baseScale = Math.max(dw / vw, dh / vh) * zoom;
    const rw = vw * baseScale;
    const rh = vh * baseScale;
    const maxOffset = Math.max(0, (rw - dw) / 2);
    const shiftX = -(panPercent / 100) * maxOffset;
    ctx.drawImage(video, dx + (dw - rw) / 2 + shiftX, dy + (dh - rh) / 2, rw, rh);
  }

  drawDemoSingleSpeaker(ctx, W, H, zoom, activePanX, activeSide, t, accentColor, scale, reel) {
    const bg = ctx.createRadialGradient(W / 2, H * 0.42, 40 * scale, W / 2, H * 0.5, H * 0.7);
    bg.addColorStop(0, activeSide === 'right' ? '#0D1B36' : '#0B1426');
    bg.addColorStop(1, '#05070B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Warm subtle studio rim bokeh
    ctx.save();
    ctx.fillStyle = activeSide === 'right' ? 'rgba(56, 189, 248, 0.14)' : 'rgba(59, 130, 246, 0.16)';
    ctx.beginPath();
    ctx.arc(W * 0.25, H * 0.3, 180 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Centered Single Speaker Silhouette (Host OR Guest — strictly one!)
    const cx = W / 2;
    const cy = H * 0.45;
    const r = 185 * scale * zoom;
    ctx.save();
    ctx.fillStyle = '#111827';
    ctx.strokeStyle = activeSide === 'right' ? '#38BDF8' : accentColor;
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.45, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.95, r * 1.05, Math.PI, 0);
    ctx.fill();
    ctx.stroke();

    // Subtle Shure-style mic silhouette in bottom-right foreground (like @yoons.work / @kreatize_)
    ctx.fillStyle = '#030407';
    this.roundRectPath(ctx, W * 0.66, H * 0.62, 130 * scale, 210 * scale, 52 * scale);
    ctx.fill();

    ctx.fillStyle = 'rgba(148,163,184,0.6)';
    ctx.font = `600 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    const label = activeSide === 'right' ? 'SPEAKER B (CENTERED)' : 'SPEAKER A (CENTERED)';
    ctx.fillText(label, W / 2, H * 0.06);
    ctx.restore();
  }

  drawBRollCutaway(ctx, W, H, brollAsset, progress, t, accentColor, query, scale) {
    const zoom = 1.04 + 0.08 * progress;
    if (brollAsset?.video && brollAsset.video.readyState >= 2) {
      if (brollAsset.video.paused) brollAsset.video.play().catch(() => {});
      ctx.save();
      ctx.filter = 'contrast(1.08) saturate(0.82) brightness(0.75)';
      this.drawCenteredSpeakerCrop(ctx, brollAsset.video, 0, 0, W, H, zoom, 0);
      ctx.restore();
    } else if (brollAsset?.img && brollAsset.img.complete) {
      const iw = brollAsset.img.naturalWidth;
      const ih = brollAsset.img.naturalHeight;
      const s = Math.max(W / iw, H / ih) * zoom;
      ctx.save();
      ctx.filter = 'contrast(1.08) saturate(0.82) brightness(0.75)';
      ctx.drawImage(brollAsset.img, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
      ctx.restore();
    } else {
      // Moody cinema atmospheric B-roll fallback when Pexels key isn't set
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#040812');
      bg.addColorStop(0.5, '#0B162C');
      bg.addColorStop(1, '#030509');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Architectural silhouette pillars + subtle light beam
      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
      const beamX = W * (0.2 + 0.4 * progress);
      ctx.beginPath();
      ctx.moveTo(beamX, 0);
      ctx.lineTo(beamX + 260 * scale, 0);
      ctx.lineTo(beamX + 520 * scale, H);
      ctx.lineTo(beamX - 120 * scale, H);
      ctx.closePath();
      ctx.fill();

      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = 'rgba(5, 8, 16, 0.72)';
        const px = ((i * 220 - progress * 80) * scale) % (W + 100 * scale);
        ctx.fillRect(px, 0, 58 * scale, H);
      }

      if (query) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = `600 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`B-ROLL SCENE: ${query.toUpperCase()}`, W / 2, H * 0.08);
      }
      ctx.restore();
    }
  }

  drawIosViewerFrame(ctx, W, H, videoEl, hasVideoFrame, brollAsset, activePanX, activeSide, zoom, scene, t, accentColor, scale) {
    // @kreatize_-inspired stark white iOS Photos Viewer wrapper
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, W, H);

    // iOS top bar
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${Math.round(30 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('‹', 52 * scale, 118 * scale);
    ctx.textAlign = 'center';
    ctx.font = `600 ${Math.round(28 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('Today', W / 2, 106 * scale);
    ctx.fillStyle = '#64748B';
    ctx.font = `500 ${Math.round(22 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('20:30', W / 2, 140 * scale);
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'right';
    ctx.fillText('•••', W - 52 * scale, 118 * scale);

    // Centered media window inside iOS viewer
    const boxX = 48 * scale;
    const boxY = 205 * scale;
    const boxW = W - 96 * scale;
    const boxH = H * 0.56;

    ctx.save();
    this.roundRectPath(ctx, boxX, boxY, boxW, boxH, 28 * scale);
    ctx.clip();
    if (hasVideoFrame) {
      this.drawCenteredSpeakerCrop(ctx, videoEl, boxX, boxY, boxW, boxH, zoom, activePanX);
    } else if (brollAsset?.img && brollAsset.img.complete) {
      const iw = brollAsset.img.naturalWidth;
      const ih = brollAsset.img.naturalHeight;
      const s = Math.max(boxW / iw, boxH / ih) * zoom;
      ctx.drawImage(brollAsset.img, boxX + (boxW - iw * s) / 2, boxY + (boxH - ih * s) / 2, iw * s, ih * s);
    } else {
      this.drawDemoSingleSpeaker(ctx, boxW, boxH, zoom, activePanX, activeSide, t, accentColor, scale * 0.85, { category: '' });
    }

    // Large bold white Serif accent keyword in top-right (inspired by @kreatize_ "Goal")
    if (scene?.displayKeyword) {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 16 * scale;
      ctx.font = `italic 700 ${Math.round(68 * scale)}px Georgia, serif`;
      ctx.textAlign = 'right';
      ctx.fillText(scene.displayKeyword, boxX + boxW - 36 * scale, boxY + 96 * scale);
    }
    ctx.restore();

    // Bottom iOS scrubber strip
    const barY = H - 230 * scale;
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i === 4 ? accentColor : '#CBD5E1';
      this.roundRectPath(ctx, 110 * scale + i * 96 * scale, barY, 76 * scale, 88 * scale, 10 * scale);
      ctx.fill();
    }
  }

  drawAeMetaphorScene(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    // @kreatize_ & @yoons.work inspired dark dotted-grid + 3D milestone path + RGB split text
    ctx.fillStyle = '#05070B';
    ctx.fillRect(0, 0, W, H);

    // Dotted grid
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
    const gap = 54 * scale;
    for (let x = gap / 2; x < W; x += gap) {
      for (let y = gap / 2; y < H; y += gap) {
        ctx.fillRect(x, y, 3 * scale, 3 * scale);
      }
    }
    ctx.restore();

    // Speed lines radiating from center
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 2 * scale;
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const r1 = 220 * scale;
      const r2 = (440 + ((progress * 200 + i * 37) % 300)) * scale;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(ang) * r1, H * 0.44 + Math.sin(ang) * r1);
      ctx.lineTo(W / 2 + Math.cos(ang) * r2, H * 0.44 + Math.sin(ang) * r2);
      ctx.stroke();
    }
    ctx.restore();

    // Winding milestone path with glowing progress trail
    const startY = H * 0.62;
    const endY = H * 0.26;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 34 * scale;
    ctx.beginPath();
    ctx.moveTo(W * 0.22, startY);
    ctx.bezierCurveTo(W * 0.85, H * 0.52, W * 0.15, H * 0.36, W * 0.56, endY);
    ctx.stroke();

    // Glowing active path
    ctx.strokeStyle = accentColor;
    ctx.shadowColor = highlightColor;
    ctx.shadowBlur = 24 * scale;
    ctx.lineWidth = 14 * scale;
    ctx.setLineDash([1200 * scale]);
    ctx.lineDashOffset = (1 - Math.min(1, progress * 1.15)) * 1200 * scale;
    ctx.beginPath();
    ctx.moveTo(W * 0.22, startY);
    ctx.bezierCurveTo(W * 0.85, H * 0.52, W * 0.15, H * 0.36, W * 0.56, endY);
    ctx.stroke();
    ctx.restore();

    // Milestone Node Badge + Target Keyword with subtle @yoons.work RGB micro-split
    const nodeY = endY;
    const nodeX = W * 0.56;
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = highlightColor;
    ctx.shadowBlur = 28 * scale;
    ctx.beginPath();
    ctx.arc(nodeX, nodeY, 54 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#05070B';
    ctx.font = `800 ${Math.round(34 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('01', nodeX, nodeY);

    const kw = (scene?.displayKeyword || 'NEXT LEVEL').toUpperCase();
    const rgbShift = elapsed < 0.45 ? 4 * scale : 1.5 * scale;
    ctx.font = `800 ${Math.round(72 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
    ctx.fillText(kw, W / 2 - rgbShift, H * 0.50);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.fillText(kw, W / 2 + rgbShift, H * 0.50);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(kw, W / 2, H * 0.50);
    ctx.restore();
  }

  drawMaskedSpeakerBullets(ctx, W, H, videoEl, hasVideoFrame, activePanX, activeSide, zoom, progress, scene, accentColor, highlightColor, scale) {
    // @kreatize_-inspired dark dotted-grid + circular masked speaker on left + 3 takeaway bullets on right
    ctx.fillStyle = '#06080F';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
    const gap = 48 * scale;
    for (let x = gap / 2; x < W; x += gap) {
      for (let y = gap / 2; y < H; y += gap) {
        ctx.fillRect(x, y, 2.5 * scale, 2.5 * scale);
      }
    }

    // 4-point glowing star sparkles
    const stars = [
      [W * 0.78, H * 0.22],
      [W * 0.88, H * 0.56],
      [W * 0.34, H * 0.19],
    ];
    stars.forEach(([sx, sy], i) => {
      ctx.fillStyle = i % 2 === 0 ? highlightColor : '#FACC15';
      ctx.beginPath();
      ctx.arc(sx, sy, 6 * scale, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // Left Circular/Pill Masked Speaker Cutout
    const maskX = 48 * scale;
    const maskY = H * 0.27;
    const maskW = 360 * scale;
    const maskH = 520 * scale;

    ctx.save();
    this.roundRectPath(ctx, maskX, maskY, maskW, maskH, 180 * scale);
    ctx.clip();
    if (hasVideoFrame) {
      this.drawCenteredSpeakerCrop(ctx, videoEl, maskX, maskY, maskW, maskH, zoom, activePanX);
    } else {
      this.drawDemoSingleSpeaker(ctx, maskW, maskH, zoom, activePanX, activeSide, progress * 10, accentColor, scale * 0.65, { category: '' });
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4 * scale;
    this.roundRectPath(ctx, maskX, maskY, maskW, maskH, 180 * scale);
    ctx.stroke();
    ctx.restore();

    // Right 3 Animated Bullet Takeaways with triangle markers
    const bullets = scene?.bullets?.length ? scene.bullets : ['Focus on 1 lever', 'Remove fluff fast', 'Deliver the payoff'];
    bullets.slice(0, 3).forEach((text, i) => {
      const enter = Math.min(1, Math.max(0, (progress - i * 0.18) * 3.5));
      if (enter <= 0.02) return;
      const by = H * 0.34 + i * 135 * scale + (1 - enter) * 20 * scale;
      const bx = 445 * scale;

      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = '#FACC15';
      ctx.font = `700 ${Math.round(28 * scale)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText('◀', bx, by);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `700 ${Math.round(34 * scale)}px "Plus Jakarta Sans", sans-serif`;
      const lines = this.wrapText(ctx, text, W - bx - 64 * scale);
      lines.forEach((ln, li) => ctx.fillText(ln, bx + 44 * scale, by + li * 42 * scale));
      ctx.restore();
    });
  }

  drawCleanHookOpener(ctx, W, H, t, hookText, accentColor, scale) {
    const enter = Math.min(1, t / 0.22);
    const exit = t > 2.3 ? Math.max(0, 1 - (t - 2.3) / 0.45) : 1;
    const alpha = enter * exit;
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${Math.round(42 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const lines = this.wrapText(ctx, hookText, W * 0.8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 18 * scale;
    lines.forEach((line, idx) => {
      const y = 175 * scale + idx * 54 * scale;
      ctx.fillStyle = idx === 0 ? '#FFFFFF' : '#38BDF8';
      ctx.fillText(line, W / 2, y);
    });
    ctx.restore();
  }

  /**
   * @yoons.work & @kreatize_ Editorial Word-by-Word Subtitles:
   * - Clean geometric typography with subtle shadow (no bulky AI boxes)
   * - Important words (`emphasisWords`) get contrasting color, serif italic, or hollow outline
   */
  drawEditorialSubtitles(ctx, W, captionY, words = [], emphasisWords = [], t, accentColor, highlightColor, fontSize, scale, darkModeOnLightBg = false) {
    if (!words || words.length === 0) return;

    const CHUNK = 3;
    let activeIdx = words.findIndex((w) => t >= w.start && t <= w.end);
    if (activeIdx === -1) {
      activeIdx = words.findIndex((w) => w.end >= t);
      if (activeIdx === -1) activeIdx = words.length - 1;
    }

    const groupStart = Math.floor(activeIdx / CHUNK) * CHUNK;
    const group = words.slice(groupStart, groupStart + CHUNK);
    if (!group.length) return;

    const emphSet = new Set(emphasisWords.map((w) => w.toLowerCase()));
    const spaceW = 16 * scale;

    const boxes = group.map((item) => {
      const clean = item.word.toLowerCase().replace(/[^\w]/g, '');
      const isImportant = emphSet.has(clean);
      const isActive = t >= item.start && t <= item.end + 0.08;
      const wFontSize = isImportant ? fontSize * 1.15 : fontSize;
      ctx.font = isImportant
        ? `italic 700 ${Math.round(wFontSize)}px Georgia, serif`
        : `700 ${Math.round(wFontSize)}px "Plus Jakarta Sans", sans-serif`;
      return {
        txt: item.word,
        w: ctx.measureText(item.word).width,
        wFontSize,
        isImportant,
        isActive,
      };
    });

    const totalW = boxes.reduce((a, b) => a + b.w, 0) + spaceW * Math.max(0, boxes.length - 1);
    let cursorX = (W - totalW) / 2;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const box of boxes) {
      ctx.font = box.isImportant
        ? `italic 700 ${Math.round(box.wFontSize)}px Georgia, serif`
        : `700 ${Math.round(box.wFontSize)}px "Plus Jakarta Sans", sans-serif`;

      ctx.save();
      if (!darkModeOnLightBg) {
        ctx.lineWidth = 7 * scale;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
        ctx.lineJoin = 'round';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
        ctx.shadowBlur = 14 * scale;
        ctx.strokeText(box.txt, cursorX, captionY);
      }

      if (box.isImportant && box.isActive) {
        ctx.fillStyle = '#FBBF24';
      } else if (box.isImportant) {
        ctx.fillStyle = highlightColor;
      } else if (box.isActive) {
        ctx.fillStyle = darkModeOnLightBg ? accentColor : '#FFFFFF';
      } else {
        ctx.fillStyle = darkModeOnLightBg ? '#0F172A' : 'rgba(241, 245, 249, 0.88)';
      }

      ctx.fillText(box.txt, cursorX, captionY);
      ctx.restore();

      cursorX += box.w + spaceW;
    }

    ctx.restore();
  }

  drawSafeZones(ctx, W, H, scale) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.setLineDash([12 * scale, 10 * scale]);
    ctx.lineWidth = 2.5 * scale;
    ctx.strokeRect(48 * scale, 130 * scale, W - 96 * scale, H - 480 * scale);
    ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
    ctx.fillRect(W - 140 * scale, H * 0.48, 120 * scale, H * 0.38);
    ctx.font = `600 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
    ctx.fillStyle = '#38BDF8';
    ctx.fillText('IG REELS / TIKTOK SAFE ZONE', 64 * scale, 112 * scale);
    ctx.restore();
  }

  wrapText(ctx, text, maxWidth) {
    const words = text.split(/\s+/);
    const lines = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 3);
  }

  roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}

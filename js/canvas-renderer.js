/**
 * Original Black & Blue Single-Speaker Editorial & Kinetic Renderer
 * Inspired by high-craft IG podcast reels (restraint, depth, typography hierarchy),
 * evolved into a unique Black & Blue aesthetic (not a literal copy!):
 * - `speaker-only`: Strict Single-Speaker 9:16 Centering (medium <-> tight)
 * - `broll-cutaway`: Pexels Portrait B-Roll + subtle cinema chapter pill
 * - `cinema-quote-card`: Original Black & Blue glass metaphor + RGB split keyword
 * - `kinetic-data-arc`: Original 3D trajectory arc + milestone counter
 * - `speaker-takeaway`: Circular masked speaker cutout + 3 animated points
 * - Exact Word-by-Word Subtitles with Important Power-Word Highlights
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
      accentColor = reel.accentColor || '#2563EB',
      highlightColor = reel.highlightColor || '#38BDF8',
      fontFamily = reel.fontFamily || 'Plus Jakarta Sans',
      fontSize = 60,
      enableZoom = true,
      enableProgressBar = true,
      brightness = reel.colorGrade?.brightness ?? 100,
      contrast = reel.colorGrade?.contrast ?? 100,
      saturation = reel.colorGrade?.saturation ?? 100,
    } = settings;

    const activeScene = this.getActiveScene(reel.scenes, clipTimeSec);
    const sceneDur = activeScene ? Math.max(0.2, activeScene.endOffset - activeScene.startOffset) : 1;
    const sceneElapsed = activeScene ? Math.max(0, clipTimeSec - activeScene.startOffset) : 0;
    const sceneProgress = Math.min(1, sceneElapsed / sceneDur);
    const visualMode = activeScene?.visualMode || 'speaker-only';

    let baseZoom = activeScene?.cropTightness === 'tight' ? 1.15 : 1.02;
    if (enableZoom) baseZoom += 0.05 * sceneProgress;

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    const hasVideoFrame = videoEl && !isAudioOnly && videoEl.readyState >= 2 && videoEl.videoWidth > 0;

    if (visualMode === 'broll-cutaway') {
      this.drawBRollCutaway(ctx, W, H, brollAsset, sceneProgress, sceneElapsed, activeScene, accentColor, scale);
    } else if (visualMode === 'cinema-quote-card') {
      this.drawCinemaQuoteCard(ctx, W, H, videoEl, hasVideoFrame, activePanX, activeSide, baseZoom, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'kinetic-data-arc') {
      this.drawKineticDataArc(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'speaker-takeaway') {
      this.drawMaskedSpeakerBullets(ctx, W, H, videoEl, hasVideoFrame, activePanX, activeSide, baseZoom, sceneProgress, activeScene, accentColor, highlightColor, scale);
    } else {
      if (hasVideoFrame) {
        ctx.save();
        if (brightness !== 100 || contrast !== 100 || saturation !== 100) {
          ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
        }
        this.drawCenteredSpeakerCrop(ctx, videoEl, 0, 0, W, H, baseZoom, activePanX);
        ctx.restore();
      } else {
        this.drawDemoSingleSpeaker(ctx, W, H, baseZoom, activeSide, accentColor, scale);
      }
    }

    if (activeScene?.transition === 'flash-cut' && sceneElapsed < 0.12) {
      ctx.fillStyle = `rgba(224, 242, 254, ${(1 - sceneElapsed / 0.12) * 0.28})`;
      ctx.fillRect(0, 0, W, H);
    }

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(5, 7, 11, 0.40)');
    grad.addColorStop(0.24, 'rgba(5, 7, 11, 0)');
    grad.addColorStop(0.65, 'rgba(5, 7, 11, 0.08)');
    grad.addColorStop(1, 'rgba(5, 7, 11, 0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (enableProgressBar) {
      const pct = Math.min(1, Math.max(0, clipTimeSec / Math.max(1, reel.duration)));
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, 0, W, 5 * scale);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, W * pct, 5 * scale);
    }

    if (clipTimeSec <= 2.8 && reel.hookOverlay && visualMode === 'speaker-only') {
      this.drawCleanHookOpener(ctx, W, clipTimeSec, reel.hookOverlay, highlightColor, scale);
    }

    const subY = visualMode === 'speaker-takeaway' ? H * 0.84 : H * 0.765;
    this.drawEditorialSubtitles(
      ctx,
      W,
      subY,
      reel.words,
      reel.emphasisWords || [],
      clipTimeSec,
      highlightColor,
      fontSize * scale,
      scale,
      fontFamily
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

  drawDemoSingleSpeaker(ctx, W, H, zoom, activeSide, accentColor, scale) {
    const bg = ctx.createRadialGradient(W / 2, H * 0.42, 40 * scale, W / 2, H * 0.5, H * 0.7);
    bg.addColorStop(0, activeSide === 'right' ? '#0D1B36' : '#0B1426');
    bg.addColorStop(1, '#05070B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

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

    ctx.fillStyle = '#030407';
    this.roundRectPath(ctx, W * 0.66, H * 0.62, 130 * scale, 210 * scale, 52 * scale);
    ctx.fill();

    ctx.fillStyle = 'rgba(148,163,184,0.6)';
    ctx.font = `600 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(activeSide === 'right' ? 'SPEAKER B (CENTERED)' : 'SPEAKER A (CENTERED)', W / 2, H * 0.06);
    ctx.restore();
  }

  drawBRollCutaway(ctx, W, H, brollAsset, progress, elapsed, scene, accentColor, scale) {
    const zoom = 1.04 + 0.08 * progress;
    if (brollAsset?.video && brollAsset.video.readyState >= 2) {
      if (brollAsset.video.paused) brollAsset.video.play().catch(() => {});
      ctx.save();
      ctx.filter = 'contrast(1.1) saturate(0.82) brightness(0.74)';
      this.drawCenteredSpeakerCrop(ctx, brollAsset.video, 0, 0, W, H, zoom, 0);
      ctx.restore();
    } else if (brollAsset?.img && brollAsset.img.complete) {
      const iw = brollAsset.img.naturalWidth;
      const ih = brollAsset.img.naturalHeight;
      const s = Math.max(W / iw, H / ih) * zoom;
      ctx.save();
      ctx.filter = 'contrast(1.1) saturate(0.82) brightness(0.74)';
      ctx.drawImage(brollAsset.img, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
      ctx.restore();
    } else {
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#040812');
      bg.addColorStop(0.5, '#0B162C');
      bg.addColorStop(1, '#030509');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
      const beamX = W * (0.2 + 0.4 * progress);
      ctx.beginPath();
      ctx.moveTo(beamX, 0);
      ctx.lineTo(beamX + 260 * scale, 0);
      ctx.lineTo(beamX + 520 * scale, H);
      ctx.lineTo(beamX - 120 * scale, H);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Subtle floating editorial context tag
    const tag = (scene?.displayKeyword || scene?.brollQuery || '').toUpperCase();
    if (tag) {
      const enter = Math.min(1, elapsed / 0.25);
      ctx.save();
      ctx.globalAlpha = enter * 0.92;
      ctx.fillStyle = 'rgba(5, 7, 11, 0.72)';
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.45)';
      ctx.lineWidth = 2 * scale;
      ctx.font = `700 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
      const tw = ctx.measureText(tag).width;
      const pw = Math.min(W * 0.72, tw + 52 * scale);
      this.roundRectPath(ctx, 52 * scale, 130 * scale, pw, 48 * scale, 12 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, 78 * scale, 154 * scale);
      ctx.restore();
    }
  }

  drawCinemaQuoteCard(ctx, W, H, videoEl, hasVideoFrame, activePanX, activeSide, zoom, progress, elapsed, scene, accentColor, highlightColor, scale) {
    // Original Black & Blue editorial split-focus metaphor over dimmed active speaker
    if (hasVideoFrame) {
      ctx.save();
      ctx.filter = 'blur(18px) brightness(0.32)';
      this.drawCenteredSpeakerCrop(ctx, videoEl, 0, 0, W, H, zoom, activePanX);
      ctx.restore();
    } else {
      ctx.fillStyle = '#05070B';
      ctx.fillRect(0, 0, W, H);
    }

    // Subtle radial sapphire glow
    const glow = ctx.createRadialGradient(W / 2, H * 0.44, 30 * scale, W / 2, H * 0.44, 460 * scale);
    glow.addColorStop(0, `${accentColor}26`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Floating editorial glass frame
    const cardW = W * 0.84;
    const cardH = 440 * scale;
    const cx = (W - cardW) / 2;
    const cy = H * 0.27;
    const enter = Math.min(1, elapsed / 0.3);
    const scalePop = 0.94 + 0.06 * (1 - Math.pow(1 - enter, 3));

    ctx.save();
    ctx.translate(W / 2, cy + cardH / 2);
    ctx.scale(scalePop, scalePop);
    ctx.translate(-W / 2, -(cy + cardH / 2));

    ctx.fillStyle = 'rgba(8, 12, 22, 0.86)';
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.45)';
    ctx.lineWidth = 2.5 * scale;
    this.roundRectPath(ctx, cx, cy, cardW, cardH, 28 * scale);
    ctx.fill();
    ctx.stroke();

    // Top thin blue accent line
    ctx.fillStyle = highlightColor;
    ctx.fillRect(cx + 64 * scale, cy + 46 * scale, 84 * scale, 5 * scale);

    // Mixed Sans + Italic Serif Keyword with subtle RGB micro-split
    const kw = (scene?.displayKeyword || 'KEY SHIFT').toUpperCase();
    const rgbShift = elapsed < 0.45 ? 4 * scale : 1.5 * scale;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(74 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
    ctx.fillText(kw, W / 2 - rgbShift, cy + cardH * 0.48);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.6)';
    ctx.fillText(kw, W / 2 + rgbShift, cy + cardH * 0.48);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(kw, W / 2, cy + cardH * 0.48);

    // Supporting note
    ctx.fillStyle = '#94A3B8';
    ctx.font = `italic 600 ${Math.round(30 * scale)}px Georgia, serif`;
    ctx.fillText(scene?.label || 'CORE INSIGHT', W / 2, cy + cardH * 0.76);
    ctx.restore();
  }

  drawKineticDataArc(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    ctx.fillStyle = '#05070B';
    ctx.fillRect(0, 0, W, H);

    // Subtle precision dot matrix
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
    const gap = 54 * scale;
    for (let x = gap / 2; x < W; x += gap) {
      for (let y = gap / 2; y < H; y += gap) ctx.fillRect(x, y, 2.5 * scale, 2.5 * scale);
    }
    ctx.restore();

    // Sweeping 3D trajectory arc
    const startY = H * 0.62;
    const endY = H * 0.25;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 30 * scale;
    ctx.beginPath();
    ctx.moveTo(W * 0.2, startY);
    ctx.bezierCurveTo(W * 0.85, H * 0.52, W * 0.16, H * 0.36, W * 0.58, endY);
    ctx.stroke();

    ctx.strokeStyle = accentColor;
    ctx.shadowColor = highlightColor;
    ctx.shadowBlur = 24 * scale;
    ctx.lineWidth = 12 * scale;
    ctx.setLineDash([1200 * scale]);
    ctx.lineDashOffset = (1 - Math.min(1, progress * 1.15)) * 1200 * scale;
    ctx.beginPath();
    ctx.moveTo(W * 0.2, startY);
    ctx.bezierCurveTo(W * 0.85, H * 0.52, W * 0.16, H * 0.36, W * 0.58, endY);
    ctx.stroke();
    ctx.restore();

    const nodeX = W * 0.58;
    const nodeY = endY;
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = highlightColor;
    ctx.shadowBlur = 28 * scale;
    ctx.beginPath();
    ctx.arc(nodeX, nodeY, 52 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#05070B';
    ctx.font = `800 ${Math.round(32 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('01', nodeX, nodeY);

    const kw = (scene?.displayKeyword || 'NEXT LEVEL').toUpperCase();
    ctx.font = `800 ${Math.round(68 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(kw, W / 2, H * 0.49);
    ctx.restore();
  }

  drawMaskedSpeakerBullets(ctx, W, H, videoEl, hasVideoFrame, activePanX, activeSide, zoom, progress, scene, accentColor, highlightColor, scale) {
    ctx.fillStyle = '#06080F';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
    const gap = 48 * scale;
    for (let x = gap / 2; x < W; x += gap) {
      for (let y = gap / 2; y < H; y += gap) ctx.fillRect(x, y, 2.5 * scale, 2.5 * scale);
    }
    ctx.restore();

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
      this.drawDemoSingleSpeaker(ctx, maskW, maskH, zoom, activeSide, accentColor, scale * 0.65);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4 * scale;
    this.roundRectPath(ctx, maskX, maskY, maskW, maskH, 180 * scale);
    ctx.stroke();
    ctx.restore();

    const bullets = scene?.bullets?.length ? scene.bullets : ['Focus on 1 lever', 'Remove fluff fast', 'Deliver the payoff'];
    bullets.slice(0, 3).forEach((text, i) => {
      const enter = Math.min(1, Math.max(0, (progress - i * 0.18) * 3.5));
      if (enter <= 0.02) return;
      const by = H * 0.34 + i * 135 * scale + (1 - enter) * 20 * scale;
      const bx = 445 * scale;

      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = highlightColor;
      ctx.font = `700 ${Math.round(28 * scale)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText('▸', bx, by);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `700 ${Math.round(34 * scale)}px "Plus Jakarta Sans", sans-serif`;
      const lines = this.wrapText(ctx, text, W - bx - 64 * scale);
      lines.forEach((ln, li) => ctx.fillText(ln, bx + 42 * scale, by + li * 42 * scale));
      ctx.restore();
    });
  }

  drawCleanHookOpener(ctx, W, t, hookText, highlightColor, scale) {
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
      ctx.fillStyle = idx === 0 ? '#FFFFFF' : highlightColor;
      ctx.fillText(line, W / 2, y);
    });
    ctx.restore();
  }

  drawEditorialSubtitles(ctx, W, captionY, words = [], emphasisWords = [], t, highlightColor, fontSize, scale, fontFamily = 'Plus Jakarta Sans') {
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
      const wFontSize = isImportant ? fontSize * 1.16 : fontSize;
      ctx.font = isImportant
        ? `italic 700 ${Math.round(wFontSize)}px Georgia, serif`
        : `700 ${Math.round(wFontSize)}px "${fontFamily}", sans-serif`;
      return { txt: item.word, w: ctx.measureText(item.word).width, wFontSize, isImportant, isActive };
    });

    const totalW = boxes.reduce((a, b) => a + b.w, 0) + spaceW * Math.max(0, boxes.length - 1);
    let cursorX = (W - totalW) / 2;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const box of boxes) {
      ctx.font = box.isImportant
        ? `italic 700 ${Math.round(box.wFontSize)}px Georgia, serif`
        : `700 ${Math.round(box.wFontSize)}px "${fontFamily}", sans-serif`;

      ctx.save();
      ctx.lineWidth = 7 * scale;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.90)';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 14 * scale;
      ctx.strokeText(box.txt, cursorX, captionY);

      if (box.isImportant && box.isActive) ctx.fillStyle = '#FBBF24';
      else if (box.isImportant) ctx.fillStyle = highlightColor;
      else if (box.isActive) ctx.fillStyle = '#FFFFFF';
      else ctx.fillStyle = 'rgba(241, 245, 249, 0.86)';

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

/**
 * Professional 9:16 Editorial, Motion Graphics & Animated Subtitle Renderer
 * - True face-centered 16:9 -> 9:16 framing via `computeCenteredCropRect` (zero stretch, zero cut heads)
 * - 6 Content-Driven Motion Graphics (kinetic-callout, stat-counter, growth-chart, process-flow, comparison-vs, speaker-takeaway)
 * - 5 Selectable Animated Subtitle Styles (Unicode-safe for English, Roman Urdu, Hinglish, Urdu, Hindi)
 * - Clean B-roll cutaways with graceful speaker-preserved fallback when no stock clip is attached
 */

import { computeSourceCropRect } from './speaker-tracker.js';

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
    cameraState = { fx: 0.5, fy: 0.36, zoom: 1.05, activeSide: 'speakerA' },
    showSafeZones = false,
  }) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const scale = W / 1080;

    const {
      accentColor = reel.accentColor || '#2563EB',
      highlightColor = reel.highlightColor || '#38BDF8',
      subtitleMainColor = reel.subtitleMainColor || '#F8FAFC',
      subtitleStyle = reel.subtitleStyle || 'editorial-pop',
      subtitlePosition = reel.subtitlePosition || 'lower-safe',
      subtitleAnim = reel.subtitleAnim || 'pop',
      subtitleBg = reel.subtitleBg || 'shadow',
      fontFamily = reel.fontFamily || 'Plus Jakarta Sans',
      fontSize = reel.fontSize || 58,
      enableZoom = true,
      enableProgressBar = true,
      brightness = reel.colorGrade?.brightness ?? 100,
      contrast = reel.colorGrade?.contrast ?? 100,
      saturation = reel.colorGrade?.saturation ?? 100,
    } = settings;

    const activeScene = this.getActiveScene(reel.scenes, clipTimeSec);
    const sceneDur = activeScene ? Math.max(0.25, activeScene.endOffset - activeScene.startOffset) : 1;
    const sceneElapsed = activeScene ? Math.max(0, clipTimeSec - activeScene.startOffset) : 0;
    const sceneProgress = Math.min(1, sceneElapsed / sceneDur);
    const rawMode = activeScene?.visualMode || 'speaker-only';
    const visualMode =
      rawMode === 'cinema-quote-card'
        ? 'kinetic-callout'
        : rawMode === 'kinetic-data-arc'
        ? 'growth-chart'
        : rawMode;

    // Controlled camera zoom / push-in based on scene cameraMovement
    let camZoom = cameraState.zoom ?? (activeScene?.cropTightness === 'tight' ? 1.18 : 1.05);
    const move = activeScene?.cameraMovement || 'slow-push-in';
    if (enableZoom) {
      if (move === 'subtle-punch-in') camZoom += 0.08 * Math.min(1, sceneElapsed / 0.35);
      else if (move === 'slow-push-in') camZoom += 0.05 * sceneProgress;
    }

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    const hasVideoFrame = videoEl && !isAudioOnly && videoEl.readyState >= 2 && videoEl.videoWidth > 0;
    const brollReady = brollAsset?.status === 'ready' && (brollAsset.video || brollAsset.img);

    const drawSpeakerBackdrop = (dim = false) => {
      if (hasVideoFrame) {
        ctx.save();
        const filters = [];
        if (brightness !== 100) filters.push(`brightness(${brightness}%)`);
        if (contrast !== 100) filters.push(`contrast(${contrast}%)`);
        if (saturation !== 100) filters.push(`saturate(${saturation}%)`);
        if (filters.length) ctx.filter = filters.join(' ');
        this.drawCenteredSpeakerCrop(ctx, videoEl, 0, 0, W, H, camZoom, cameraState);
        ctx.restore();
        if (dim) {
          ctx.fillStyle = 'rgba(5, 7, 11, 0.72)';
          ctx.fillRect(0, 0, W, H);
        }
      } else {
        this.drawMinimalPodcastStage(ctx, W, H, camZoom, cameraState.activeSide, accentColor, scale);
      }
    };

    if (visualMode === 'broll-cutaway' && brollReady) {
      this.drawBRollCutaway(ctx, W, H, brollAsset, sceneProgress, sceneElapsed, activeScene, accentColor, scale);
    } else if (visualMode === 'stat-counter') {
      drawSpeakerBackdrop(true);
      this.drawStatCounterGraphic(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'growth-chart') {
      drawSpeakerBackdrop(true);
      this.drawGrowthChartGraphic(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'process-flow') {
      drawSpeakerBackdrop(true);
      this.drawProcessFlowGraphic(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'comparison-vs') {
      drawSpeakerBackdrop(true);
      this.drawComparisonVsGraphic(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
    } else if (visualMode === 'speaker-takeaway') {
      this.drawMaskedSpeakerBullets(ctx, W, H, videoEl, hasVideoFrame, cameraState, camZoom, sceneProgress, activeScene, accentColor, highlightColor, scale);
    } else {
      // speaker-only, kinetic-callout (non-blocking top/editorial callout!), or B-roll fallback keeps speaker clean!
      drawSpeakerBackdrop(false);
      if (visualMode === 'kinetic-callout') {
        this.drawKineticCalloutOverlay(ctx, W, H, sceneProgress, sceneElapsed, activeScene, accentColor, highlightColor, scale);
      }
    }

    // Subtle flash cut transition (optional editorial accent)
    if (activeScene?.transition === 'flash-cut' && sceneElapsed < 0.12) {
      ctx.fillStyle = `rgba(224, 242, 254, ${(1 - sceneElapsed / 0.12) * 0.24})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Top/bottom cinema readability vignette (preserves center face brightness)
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(5, 7, 11, 0.42)');
    grad.addColorStop(0.2, 'rgba(5, 7, 11, 0)');
    grad.addColorStop(0.64, 'rgba(5, 7, 11, 0.06)');
    grad.addColorStop(1, 'rgba(5, 7, 11, 0.84)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle top progress bar
    if (enableProgressBar) {
      const pct = Math.min(1, Math.max(0, clipTimeSec / Math.max(1, reel.duration)));
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, 0, W, 5 * scale);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, W * pct, 5 * scale);
    }

    // Opening hook overlay cleanly placed in upper safe margin (above speaker's eyes)
    if (clipTimeSec <= 2.6 && reel.hookOverlay && visualMode === 'speaker-only') {
      this.drawCleanHookOpener(ctx, W, clipTimeSec, reel.hookOverlay, highlightColor, scale);
    }

    // Animated Subtitles in configurable safe vertical lane
    let subY = H * 0.765;
    if (subtitlePosition === 'mid-safe') subY = H * 0.63;
    else if (subtitlePosition === 'top-safe') subY = H * 0.19;
    if (visualMode === 'speaker-takeaway') subY = H * 0.84;

    this.drawEditorialSubtitles(ctx, W, subY, {
      words: reel.words || [],
      emphasisWords: reel.emphasisWords || [],
      t: clipTimeSec,
      mainColor: subtitleMainColor,
      highlightColor,
      fontSize: fontSize * scale,
      scale,
      fontFamily,
      subtitleStyle,
      subtitleAnim,
      subtitleBg,
    });

    if (showSafeZones) {
      this.drawSafeZones(ctx, W, H, scale);
    }

    ctx.restore();
  }

  getActiveScene(scenes = [], t) {
    return scenes.find((s) => t >= s.startOffset && t <= s.endOffset) || scenes[scenes.length - 1] || null;
  }

  drawCenteredSpeakerCrop(ctx, video, boxX, boxY, boxW, boxH, zoom, cameraState) {
    const rect = computeSourceCropRect(video.videoWidth, video.videoHeight, boxW, boxH, cameraState, zoom);
    ctx.drawImage(video, rect.sx, rect.sy, rect.sw, rect.sh, boxX, boxY, boxW, boxH);
    return rect;
  }

  drawMinimalPodcastStage(ctx, W, H, zoom, activeSide, accentColor, scale) {
    const bg = ctx.createRadialGradient(W / 2, H * 0.42, 40 * scale, W / 2, H * 0.5, H * 0.7);
    bg.addColorStop(0, activeSide === 'speakerB' ? '#0D1B36' : '#0B1426');
    bg.addColorStop(1, '#05070B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(148,163,184,0.65)';
    ctx.font = `600 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(activeSide === 'speakerB' ? 'SPEAKER B TRACK (AUDIO PREVIEW)' : 'SPEAKER A TRACK (AUDIO PREVIEW)', W / 2, H * 0.45);
  }

  drawBRollCutaway(ctx, W, H, brollAsset, progress, elapsed, scene, accentColor, scale) {
    const zoom = 1.04 + 0.08 * progress;
    if (brollAsset?.video && brollAsset.video.readyState >= 2) {
      if (brollAsset.video.paused) brollAsset.video.play().catch(() => {});
      ctx.save();
      ctx.filter = 'contrast(1.08) brightness(0.84)';
      this.drawCenteredSpeakerCrop(ctx, brollAsset.video, 0, 0, W, H, zoom, { fx: 0.5, fy: 0.5 });
      ctx.restore();
    } else if (brollAsset?.img && brollAsset.img.complete) {
      const iw = brollAsset.img.naturalWidth;
      const ih = brollAsset.img.naturalHeight;
      const s = Math.max(W / iw, H / ih) * zoom;
      ctx.save();
      ctx.filter = 'contrast(1.08) brightness(0.84)';
      ctx.drawImage(brollAsset.img, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
      ctx.restore();
    }

    const kw = (scene?.graphicData?.keyword || scene?.displayKeyword || '').toUpperCase();
    if (kw) {
      const enter = Math.min(1, elapsed / 0.25);
      ctx.save();
      ctx.globalAlpha = enter * 0.92;
      ctx.fillStyle = 'rgba(5, 7, 11, 0.72)';
      ctx.strokeStyle = `${accentColor}88`;
      ctx.lineWidth = 2 * scale;
      ctx.font = `700 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
      const pw = Math.min(W * 0.72, ctx.measureText(kw).width + 52 * scale);
      this.roundRectPath(ctx, 56 * scale, 130 * scale, pw, 48 * scale, 12 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(kw, 82 * scale, 154 * scale);
      ctx.restore();
    }
  }

  /**
   * 1. Non-blocking Kinetic Typography Callout Badge placed cleanly in upper safe lane (above speaker face)
   */
  drawKineticCalloutOverlay(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    const enter = 1 - Math.pow(1 - Math.min(1, elapsed / 0.32), 3);
    const kw = (scene?.graphicData?.keyword || scene?.displayKeyword || scene?.label || 'KEY POINT').toUpperCase();
    const sub = scene?.graphicData?.label || scene?.label || '';

    const cardW = Math.min(W * 0.84, Math.max(520 * scale, kw.length * 36 * scale + 120 * scale));
    const cardH = 165 * scale;
    const x = (W - cardW) / 2;
    const y = 138 * scale + (1 - enter) * -28 * scale;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = 'rgba(8, 12, 22, 0.82)';
    ctx.strokeStyle = `${accentColor}99`;
    ctx.lineWidth = 2.5 * scale;
    this.roundRectPath(ctx, x, y, cardW, cardH, 22 * scale);
    ctx.fill();
    ctx.stroke();

    // Vertical sapphire bar
    ctx.fillStyle = highlightColor;
    this.roundRectPath(ctx, x + 24 * scale, y + 28 * scale, 8 * scale, cardH - 56 * scale, 4 * scale);
    ctx.fill();

    // Primary animated keyword
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(52 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(kw.slice(0, 24), x + 54 * scale, y + 72 * scale, cardW - 90 * scale);

    if (sub) {
      ctx.fillStyle = highlightColor;
      ctx.font = `italic 600 ${Math.round(25 * scale)}px Georgia, serif`;
      ctx.fillText(sub.slice(0, 40), x + 54 * scale, y + 124 * scale, cardW - 90 * scale);
    }

    // Subtle pointing down arrow toward speaker
    ctx.strokeStyle = highlightColor;
    ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    ctx.moveTo(W / 2, y + cardH + 6 * scale);
    ctx.lineTo(W / 2, y + cardH + 26 * scale * enter);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * 2. Stat / Number Roll-Up Counter + Mini Bar Meter
   */
  drawStatCounterGraphic(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    const enter = 1 - Math.pow(1 - Math.min(1, elapsed / 0.35), 3);
    const countP = 1 - Math.pow(1 - Math.min(1, elapsed / 1.15), 2);
    const g = scene?.graphicData || {};
    const target = Number(g.numberTarget) || 90;
    const prefix = g.prefix || '';
    const unit = g.unit || '%';
    const label = (g.label || scene?.displayKeyword || 'KEY METRIC').toUpperCase();
    const currentNum = target % 1 === 0 ? Math.round(target * countP) : (target * countP).toFixed(1);

    const cardW = W * 0.84;
    const cardH = 440 * scale;
    const cx = (W - cardW) / 2;
    const cy = H * 0.25;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = 'rgba(7, 11, 20, 0.90)';
    ctx.strokeStyle = `${accentColor}88`;
    ctx.lineWidth = 2.5 * scale;
    this.roundRectPath(ctx, cx, cy, cardW, cardH, 28 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = highlightColor;
    ctx.font = `800 ${Math.round(126 * scale)}px "Space Grotesk", sans-serif`;
    ctx.fillText(`${prefix}${currentNum}${unit}`, W / 2, cy + 165 * scale);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 ${Math.round(34 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(label.slice(0, 34), W / 2, cy + 285 * scale);

    // Animated horizontal progress meter
    const barW = cardW * 0.72;
    const bx = (W - barW) / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    this.roundRectPath(ctx, bx, cy + 350 * scale, barW, 18 * scale, 9 * scale);
    ctx.fill();
    ctx.fillStyle = accentColor;
    this.roundRectPath(ctx, bx, cy + 350 * scale, barW * Math.min(1, Math.max(0.15, countP)), 18 * scale, 9 * scale);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 3. Animated Growth / Trajectory Chart
   */
  drawGrowthChartGraphic(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    const enter = Math.min(1, elapsed / 0.3);
    const drawP = Math.min(1, elapsed / 1.4);
    const g = scene?.graphicData || {};
    const title = (g.keyword || scene?.displayKeyword || 'GROWTH TRAJECTORY').toUpperCase();
    const bars = Array.isArray(g.chartBars) && g.chartBars.length >= 3 ? g.chartBars.slice(0, 5) : [18, 32, 48, 72, 96];

    const cardW = W * 0.84;
    const cardH = 480 * scale;
    const cx = (W - cardW) / 2;
    const cy = H * 0.24;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = 'rgba(7, 11, 20, 0.90)';
    ctx.strokeStyle = `${accentColor}88`;
    ctx.lineWidth = 2.5 * scale;
    this.roundRectPath(ctx, cx, cy, cardW, cardH, 28 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 ${Math.round(30 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(title.slice(0, 28), cx + 48 * scale, cy + 64 * scale);

    const chartX = cx + 64 * scale;
    const chartBottom = cy + cardH - 72 * scale;
    const chartW = cardW - 128 * scale;
    const chartH = 260 * scale;
    const stepW = chartW / bars.length;

    const pts = [];
    bars.forEach((val, idx) => {
      const localP = Math.min(1, Math.max(0, (drawP - idx * 0.1) * 2.2));
      const bh = (Math.min(100, Math.max(10, Number(val) || 40)) / 100) * chartH * localP;
      const bx = chartX + idx * stepW + stepW * 0.18;
      const bw = stepW * 0.64;
      const by = chartBottom - bh;

      ctx.fillStyle = idx === bars.length - 1 ? highlightColor : `${accentColor}AA`;
      this.roundRectPath(ctx, bx, by, bw, Math.max(8 * scale, bh), 8 * scale);
      ctx.fill();
      pts.push({ x: bx + bw / 2, y: by });
    });

    if (pts.length >= 2) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y - 14 * scale) : ctx.lineTo(p.x, p.y - 14 * scale)));
      ctx.stroke();
      pts.forEach((p) => {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.x, p.y - 14 * scale, 7 * scale, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.restore();
  }

  /**
   * 4. 3-Step Animated Process Timeline Diagram
   */
  drawProcessFlowGraphic(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    const g = scene?.graphicData || {};
    const steps = Array.isArray(g.steps) && g.steps.length >= 2 ? g.steps.slice(0, 3) : (scene?.bullets || ['Analyze', 'Execute', 'Compound']).slice(0, 3);
    const cardW = W * 0.84;
    const startY = H * 0.23;

    steps.forEach((label, idx) => {
      const enter = Math.min(1, Math.max(0, (elapsed - idx * 0.35) / 0.35));
      if (enter <= 0.02) return;
      const y = startY + idx * 175 * scale + (1 - enter) * 24 * scale;
      const x = (W - cardW) / 2;

      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = 'rgba(8, 12, 22, 0.88)';
      ctx.strokeStyle = idx === steps.length - 1 ? highlightColor : `${accentColor}88`;
      ctx.lineWidth = 2.5 * scale;
      this.roundRectPath(ctx, x, y, cardW, 130 * scale, 20 * scale);
      ctx.fill();
      ctx.stroke();

      // Number node
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.arc(x + 68 * scale, y + 65 * scale, 32 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${Math.round(30 * scale)}px "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), x + 68 * scale, y + 66 * scale);

      ctx.textAlign = 'left';
      ctx.font = `700 ${Math.round(33 * scale)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(String(label).slice(0, 34), x + 126 * scale, y + 65 * scale, cardW - 156 * scale);

      if (idx < steps.length - 1) {
        ctx.strokeStyle = highlightColor;
        ctx.lineWidth = 3 * scale;
        ctx.beginPath();
        ctx.moveTo(x + 68 * scale, y + 130 * scale);
        ctx.lineTo(x + 68 * scale, y + 175 * scale);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  /**
   * 5. Two-Column Comparison Card (Mistake vs Truth / Old vs New)
   */
  drawComparisonVsGraphic(ctx, W, H, progress, elapsed, scene, accentColor, highlightColor, scale) {
    const enter = 1 - Math.pow(1 - Math.min(1, elapsed / 0.32), 3);
    const g = scene?.graphicData || {};
    const leftTitle = g.leftTitle || 'OLD WAY';
    const leftDesc = g.leftDesc || 'Random cuts & noise';
    const rightTitle = g.rightTitle || 'PRO WAY';
    const rightDesc = g.rightDesc || 'Story-first retention';

    const colW = W * 0.41;
    const colH = 380 * scale;
    const topY = H * 0.27;
    const leftX = W * 0.07;
    const rightX = W * 0.52;

    const drawCol = (x, title, desc, borderCol, titleCol) => {
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = 'rgba(8, 12, 22, 0.90)';
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 3 * scale;
      this.roundRectPath(ctx, x, topY, colW, colH, 24 * scale);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = titleCol;
      ctx.font = `800 ${Math.round(28 * scale)}px "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(title.toUpperCase().slice(0, 18), x + colW / 2, topY + 64 * scale);

      ctx.fillStyle = '#F1F5F9';
      ctx.font = `600 ${Math.round(32 * scale)}px "Plus Jakarta Sans", sans-serif`;
      const lines = this.wrapText(ctx, desc, colW - 44 * scale);
      lines.forEach((ln, li) => ctx.fillText(ln, x + colW / 2, topY + 175 * scale + li * 44 * scale));
      ctx.restore();
    };

    drawCol(leftX, leftTitle, leftDesc, 'rgba(244, 63, 94, 0.55)', '#FB7185');
    drawCol(rightX, rightTitle, rightDesc, highlightColor, highlightColor);
  }

  /**
   * 6. Masked Active Speaker + Key Takeaways (uses real clip bullets only)
   */
  drawMaskedSpeakerBullets(ctx, W, H, videoEl, hasVideoFrame, cameraState, zoom, progress, scene, accentColor, highlightColor, scale) {
    ctx.fillStyle = '#06080F';
    ctx.fillRect(0, 0, W, H);

    const maskX = 48 * scale;
    const maskY = H * 0.26;
    const maskW = 360 * scale;
    const maskH = 520 * scale;

    ctx.save();
    this.roundRectPath(ctx, maskX, maskY, maskW, maskH, 180 * scale);
    ctx.clip();
    if (hasVideoFrame) {
      this.drawCenteredSpeakerCrop(ctx, videoEl, maskX, maskY, maskW, maskH, zoom, cameraState);
    } else {
      this.drawMinimalPodcastStage(ctx, maskW, maskH, zoom, cameraState.activeSide, accentColor, scale * 0.65);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4 * scale;
    this.roundRectPath(ctx, maskX, maskY, maskW, maskH, 180 * scale);
    ctx.stroke();
    ctx.restore();

    const rawBullets = scene?.graphicData?.bullets?.length ? scene.graphicData.bullets : scene?.bullets;
    const bullets = Array.isArray(rawBullets) && rawBullets.length ? rawBullets : [scene?.displayKeyword || scene?.label || 'Key Point'];
    bullets.slice(0, 3).forEach((text, i) => {
      const enter = Math.min(1, Math.max(0, (progress - i * 0.16) * 3.5));
      if (enter <= 0.02) return;
      const by = H * 0.34 + i * 135 * scale + (1 - enter) * 18 * scale;
      const bx = 445 * scale;

      ctx.save();
      ctx.globalAlpha = enter;
      ctx.fillStyle = highlightColor;
      ctx.font = `700 ${Math.round(28 * scale)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText('▸', bx, by);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `700 ${Math.round(33 * scale)}px "Plus Jakarta Sans", sans-serif`;
      const lines = this.wrapText(ctx, text, W - bx - 64 * scale);
      lines.forEach((ln, li) => ctx.fillText(ln, bx + 40 * scale, by + li * 40 * scale));
      ctx.restore();
    });
  }

  drawCleanHookOpener(ctx, W, t, hookText, highlightColor, scale) {
    const enter = Math.min(1, t / 0.22);
    const exit = t > 2.2 ? Math.max(0, 1 - (t - 2.2) / 0.4) : 1;
    const alpha = enter * exit;
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${Math.round(40 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const lines = this.wrapText(ctx, hookText, W * 0.8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.88)';
    ctx.shadowBlur = 18 * scale;
    lines.forEach((line, idx) => {
      const y = 148 * scale + idx * 50 * scale;
      ctx.fillStyle = idx === 0 ? '#FFFFFF' : highlightColor;
      ctx.fillText(line, W / 2, y);
    });
    ctx.restore();
  }

  /**
   * Configurable Professional Word-by-Word Subtitles
   * Preserves English, Roman Urdu, Hinglish, Urdu (RTL), and Hindi accurately.
   */
  drawEditorialSubtitles(ctx, W, captionY, opts) {
    const {
      words = [],
      emphasisWords = [],
      t = 0,
      mainColor = '#F8FAFC',
      highlightColor = '#38BDF8',
      fontSize = 58,
      scale = 1,
      fontFamily = 'Plus Jakarta Sans',
      subtitleStyle = 'editorial-pop',
      subtitleAnim = 'pop',
      subtitleBg = 'shadow',
    } = opts;
    if (!words || words.length === 0) return;

    // Group words strictly into natural spoken phrases (breaking on sentence punctuation or silence gap > 0.38s)
    const phrases = [];
    let cur = [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      cur.push(w);
      const next = words[i + 1];
      const gap = next ? next.start - w.end : 99;
      if (cur.length >= 4 || /[.?!।,]$/.test(w.word) || gap > 0.38) {
        phrases.push({
          start: cur[0].start,
          end: cur[cur.length - 1].end,
          words: cur,
        });
        cur = [];
      }
    }
    if (cur.length) {
      phrases.push({ start: cur[0].start, end: cur[cur.length - 1].end, words: cur });
    }

    // Strict synchronization: show caption ONLY while the active phrase is actually being spoken!
    const activePhrase = phrases.find((p) => t >= p.start - 0.04 && t <= p.end + 0.14);
    if (!activePhrase) return;
    const group = activePhrase.words;

    // Detect RTL Urdu Arabic script in current phrase
    const phraseStr = group.map((g) => g.word).join(' ');
    const isRtl = /[\u0600-\u06FF]/.test(phraseStr);
    const renderGroup = isRtl ? [...group].reverse() : group;

    const stripPunct = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const emphSet = new Set(emphasisWords.map(stripPunct).filter(Boolean));
    const spaceW = 15 * scale;
    const maxLineW = W * 0.82;

    const makeBox = (item) => {
      const clean = stripPunct(item.word);
      const isImportant = emphSet.has(clean);
      const isActive = t >= item.start && t <= item.end + 0.08;
      const elapsedWord = Math.max(0, t - item.start);
      let popScale = 1.0;
      if (isActive && subtitleAnim === 'pop') {
        popScale = 1 + 0.08 * Math.max(0, 1 - elapsedWord / 0.16);
      }
      const serifAccent = isImportant && subtitleStyle === 'editorial-pop' && !isRtl;
      const baseSz = isImportant ? fontSize * 1.13 : fontSize;
      const wFontSize = baseSz * popScale;
      const fontDecl = serifAccent
        ? `italic 700 ${Math.round(wFontSize)}px Georgia, serif`
        : `700 ${Math.round(wFontSize)}px "${fontFamily}", sans-serif`;
      ctx.font = fontDecl;
      return {
        txt: item.word,
        w: ctx.measureText(item.word).width,
        fontDecl,
        wFontSize,
        isImportant,
        isActive,
        slideOffsetY: isActive && subtitleAnim === 'slide' ? Math.max(0, 1 - elapsedWord / 0.14) * 10 * scale : 0,
      };
    };

    // Split cleanly into up to 2 balanced lines if total width exceeds social safe width
    const allBoxes = renderGroup.map(makeBox);
    const lines = [[]];
    let curLineW = 0;
    for (const box of allBoxes) {
      if (lines[lines.length - 1].length > 0 && curLineW + spaceW + box.w > maxLineW && lines.length < 2) {
        lines.push([box]);
        curLineW = box.w;
      } else {
        curLineW += (lines[lines.length - 1].length ? spaceW : 0) + box.w;
        lines[lines.length - 1].push(box);
      }
    }

    // Optional soft dark pill behind captions (strictly low-opacity subtle editorial card when chosen)
    if (subtitleBg === 'pill') {
      const pillW = Math.min(W * 0.88, maxLineW + 44 * scale);
      const pillH = lines.length * (fontSize * 1.32) + 26 * scale;
      ctx.save();
      ctx.fillStyle = 'rgba(5, 7, 11, 0.62)';
      this.roundRectPath(ctx, (W - pillW) / 2, captionY - pillH / 2 + (lines.length > 1 ? 26 * scale : 0), pillW, pillH, 18 * scale);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const lineSpacing = fontSize * 1.28;
    const baseLineY = captionY - ((lines.length - 1) * lineSpacing) / 2;

    lines.forEach((lineBoxes, li) => {
      const lineY = baseLineY + li * lineSpacing;
      const totalW = lineBoxes.reduce((a, b) => a + b.w, 0) + spaceW * Math.max(0, lineBoxes.length - 1);
      let cursorX = (W - totalW) / 2;

      for (const box of lineBoxes) {
        ctx.font = box.fontDecl;
        ctx.save();

        if (subtitleBg !== 'none') {
          ctx.lineWidth = 7 * scale;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.90)';
          ctx.lineJoin = 'round';
          ctx.shadowColor = subtitleAnim === 'glow' && box.isActive ? highlightColor : 'rgba(0, 0, 0, 0.82)';
          ctx.shadowBlur = subtitleAnim === 'glow' && box.isActive ? 22 * scale : 14 * scale;
          ctx.strokeText(box.txt, cursorX, lineY + box.slideOffsetY);
        }

        if (subtitleStyle === 'minimal-gradient' && (box.isImportant || box.isActive)) {
          const g = ctx.createLinearGradient(cursorX, lineY - 24 * scale, cursorX + box.w, lineY + 24 * scale);
          g.addColorStop(0, '#FFFFFF');
          g.addColorStop(1, highlightColor);
          ctx.fillStyle = g;
        } else if (box.isImportant && box.isActive) {
          ctx.fillStyle = '#FBBF24';
        } else if (box.isImportant || (subtitleStyle === 'kinetic-highlight' && box.isActive)) {
          ctx.fillStyle = highlightColor;
        } else if (box.isActive) {
          ctx.fillStyle = '#FFFFFF';
        } else {
          ctx.fillStyle = mainColor;
        }

        ctx.fillText(box.txt, cursorX, lineY + box.slideOffsetY);
        ctx.restore();
        cursorX += box.w + spaceW;
      }
    });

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
    const words = String(text || '').split(/\s+/).filter(Boolean);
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

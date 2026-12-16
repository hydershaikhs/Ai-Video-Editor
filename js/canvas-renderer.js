/**
 * 9:16 Vertical Motion Graphics & Kinetic Typography Canvas Renderer
 * Renders at full 1080x1920 (or 720x1280) with ZERO watermark.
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

  /**
   * Render a single frame of the reel at `clipTimeSec` (0 .. reel.duration).
   */
  renderFrame({
    reel,
    clipTimeSec,
    videoEl = null,
    isAudioOnly = true,
    settings = {},
    showSafeZones = false,
  }) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const scale = W / 1080; // Everything scales cleanly between 720p and 1080p

    const {
      cropMode = 'blur-split',
      captionStyle = reel.captionStyle || 'hormozi-pop',
      hookStyle = 'red-alert',
      accentColor = reel.accentColor || '#A855F7',
      fontSize = 68,
      enableZoom = true,
      enableGraphics = true,
      enableProgressBar = true,
      enableWaveform = true,
    } = settings;

    const activeScene = this.getActiveScene(reel.scenes, clipTimeSec);
    const sceneProgress = activeScene
      ? Math.min(1, Math.max(0, (clipTimeSec - activeScene.startOffset) / Math.max(0.2, activeScene.endOffset - activeScene.startOffset)))
      : 0;

    // 1. Compute Camera Motion Transform
    let camZoom = 1.0;
    let shakeX = 0;
    let shakeY = 0;
    if (enableZoom && activeScene) {
      const m = activeScene.cameraMotion;
      if (m === 'punch-in') {
        const ease = 1 - Math.pow(1 - Math.min(1, sceneProgress * 3), 3);
        camZoom = 1.0 + 0.14 * ease;
      } else if (m === 'slow-zoom') {
        camZoom = 1.02 + 0.08 * sceneProgress;
      } else if (m === 'split-focus') {
        camZoom = 1.08 + 0.04 * Math.sin(clipTimeSec * 2.2);
      } else if (m === 'shake-impact') {
        const decay = Math.max(0, 1 - sceneProgress * 2.5);
        camZoom = 1.12 - 0.06 * sceneProgress;
        shakeX = Math.sin(clipTimeSec * 42) * 14 * decay * scale;
        shakeY = Math.cos(clipTimeSec * 36) * 10 * decay * scale;
      }
    }

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    // 2. Background & Video Layer
    const hasVideoFrame = videoEl && !isAudioOnly && videoEl.readyState >= 2 && videoEl.videoWidth > 0;

    if (hasVideoFrame) {
      this.drawVideoFrame(ctx, videoEl, W, H, cropMode, camZoom, shakeX, shakeY, scale, accentColor);
    } else {
      this.drawStudioBackdrop(ctx, W, H, clipTimeSec, camZoom, shakeX, shakeY, scale, accentColor, reel);
    }

    // Subtle cinematic vignette for readability
    const vig = ctx.createLinearGradient(0, 0, 0, H);
    vig.addColorStop(0, 'rgba(7, 5, 16, 0.55)');
    vig.addColorStop(0.25, 'rgba(7, 5, 16, 0.08)');
    vig.addColorStop(0.62, 'rgba(7, 5, 16, 0.18)');
    vig.addColorStop(1, 'rgba(7, 5, 16, 0.85)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // 3. Top Retention Progress Bar
    if (enableProgressBar) {
      const pct = Math.min(1, Math.max(0, clipTimeSec / Math.max(1, reel.duration)));
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, 0, W, 12 * scale);
      const barGrad = ctx.createLinearGradient(0, 0, W * pct, 0);
      barGrad.addColorStop(0, accentColor);
      barGrad.addColorStop(1, '#22D3EE');
      ctx.fillStyle = barGrad;
      ctx.fillRect(0, 0, W * pct, 12 * scale);
    }

    // 4. First-3.5s Scroll-Stopping Hook Banner
    if (hookStyle !== 'off' && clipTimeSec <= 4.0) {
      this.drawHookBanner(ctx, W, H, clipTimeSec, reel.hookOverlay, hookStyle, accentColor, scale);
    }

    // 5. Storyboard Scene Motion Graphic Overlay
    if (enableGraphics && activeScene) {
      this.drawStoryboardMotionGraphic(ctx, W, H, activeScene, sceneProgress, clipTimeSec, accentColor, scale);
    }

    // 6. Live Audio Waveform Visualizer
    if (enableWaveform) {
      this.drawWaveform(ctx, W, H, clipTimeSec, accentColor, scale);
    }

    // 7. Kinetic Word-by-Word Captions
    this.drawCaptions(ctx, W, H, reel.words, clipTimeSec, captionStyle, accentColor, fontSize * scale, scale);

    // 8. Optional Safe-Zone Overlay (Preview Only, never on export)
    if (showSafeZones) {
      this.drawSafeZones(ctx, W, H, scale);
    }

    ctx.restore();
  }

  getActiveScene(scenes = [], t) {
    return scenes.find((s) => t >= s.startOffset && t <= s.endOffset) || scenes[scenes.length - 1] || null;
  }

  drawVideoFrame(ctx, video, W, H, cropMode, zoom, shakeX, shakeY, scale, accentColor) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (cropMode === 'blur-split') {
      // Blurred atmospheric fill background
      ctx.save();
      ctx.filter = `blur(${Math.round(28 * scale)}px) brightness(0.42)`;
      const bgScale = Math.max(W / vw, H / vh) * 1.15;
      const bw = vw * bgScale;
      const bh = vh * bgScale;
      ctx.drawImage(video, (W - bw) / 2, (H - bh) / 2, bw, bh);
      ctx.restore();

      // Sharp framed 16:9 / 4:5 center card with glow border
      const cardW = W * 0.92;
      const cardH = Math.min(H * 0.44, cardW * (vh / vw));
      const cardX = (W - cardW) / 2 + shakeX;
      const cardY = H * 0.23 + shakeY;

      ctx.save();
      this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 32 * scale);
      ctx.clip();

      const zw = cardW * zoom;
      const zh = cardH * zoom;
      ctx.drawImage(video, cardX - (zw - cardW) / 2, cardY - (zh - cardH) / 2, zw, zh);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4 * scale;
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 24 * scale;
      this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 32 * scale);
      ctx.stroke();
      ctx.restore();
    } else {
      // Full 9:16 Vertical Fill Crop
      const baseScale = Math.max(W / vw, H / vh) * zoom;
      const dw = vw * baseScale;
      const dh = vh * baseScale;
      ctx.drawImage(video, (W - dw) / 2 + shakeX, (H - dh) / 2 + shakeY, dw, dh);
    }
  }

  drawStudioBackdrop(ctx, W, H, t, zoom, shakeX, shakeY, scale, accentColor, reel) {
    // Rich animated podcast studio stage for audio-only or demo mode
    const grad = ctx.createRadialGradient(W * 0.5, H * 0.35, 60 * scale, W * 0.5, H * 0.5, H * 0.8);
    grad.addColorStop(0, '#241142');
    grad.addColorStop(0.55, '#110922');
    grad.addColorStop(1, '#06040C');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Floating ambient glow orbs
    const orbX = W * 0.5 + Math.sin(t * 0.9) * 140 * scale + shakeX;
    const orbY = H * 0.38 + Math.cos(t * 0.7) * 70 * scale + shakeY;
    const orb = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, 360 * scale * zoom);
    orb.addColorStop(0, `${accentColor}55`);
    orb.addColorStop(1, 'transparent');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, W, H);

    // Subtle studio grid
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1.5 * scale;
    const step = 90 * scale;
    for (let x = 0; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();

    // Central animated Podcast Speaker Visual Ring
    const cx = W / 2 + shakeX;
    const cy = H * 0.41 + shakeY;
    const pulse = 1 + 0.06 * Math.sin(t * 7.5);
    const radius = 165 * scale * zoom * pulse;

    ctx.save();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 6 * scale;
    ctx.shadowColor = accentColor;
    ctx.shadowBlur = 35 * scale;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(17, 10, 34, 0.86)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 14 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Dynamic radial audio bars around ring
    const bars = 36;
    for (let i = 0; i < bars; i++) {
      const ang = (i / bars) * Math.PI * 2 + t * 0.5;
      const amp = 18 + Math.abs(Math.sin(t * 8 + i * 0.7)) * 38;
      const r1 = radius + 14 * scale;
      const r2 = r1 + amp * scale;
      ctx.strokeStyle = i % 2 === 0 ? accentColor : '#22D3EE';
      ctx.lineWidth = 5 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
      ctx.stroke();
    }

    // Mic icon / Studio label inside ring
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(34 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PODCAST CLIP', cx, cy - 16 * scale);
    ctx.fillStyle = '#22D3EE';
    ctx.font = `700 ${Math.round(24 * scale)}px "Space Grotesk", sans-serif`;
    ctx.fillText(reel.hookType.toUpperCase(), cx, cy + 26 * scale);
    ctx.restore();
  }

  drawHookBanner(ctx, W, H, t, hookText, hookStyle, accentColor, scale) {
    if (!hookText) return;
    const enter = Math.min(1, t / 0.35);
    const exit = t > 3.4 ? Math.max(0, 1 - (t - 3.4) / 0.55) : 1;
    const spring = 1 - Math.pow(1 - enter, 3);
    const alpha = spring * exit;
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    const yOffset = (1 - spring) * -60 * scale;
    const boxW = W * 0.86;
    const boxX = (W - boxW) / 2;
    const boxY = 140 * scale + yOffset;

    ctx.font = `800 ${Math.round(42 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const lines = this.wrapText(ctx, hookText, boxW - 68 * scale);
    const lineH = 54 * scale;
    const boxH = lines.length * lineH + 54 * scale;

    if (hookStyle === 'red-alert') {
      ctx.fillStyle = '#EF4444';
      ctx.shadowColor = 'rgba(239, 68, 68, 0.55)';
      ctx.shadowBlur = 32 * scale;
      this.roundRectPath(ctx, boxX, boxY, boxW, boxH, 24 * scale);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
    } else if (hookStyle === 'glass-pill') {
      ctx.fillStyle = 'rgba(15, 10, 30, 0.82)';
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4 * scale;
      this.roundRectPath(ctx, boxX, boxY, boxW, boxH, 24 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 24 * scale;
      this.roundRectPath(ctx, boxX, boxY, boxW, boxH, 20 * scale);
      ctx.fill();
      ctx.fillStyle = '#09090B';
    }

    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      const ly = boxY + 28 * scale + lineH * (idx + 0.5);
      ctx.fillText(line, W / 2, ly);
    });
    ctx.restore();
  }

  drawStoryboardMotionGraphic(ctx, W, H, scene, progress, t, accentColor, scale) {
    const enter = Math.min(1, progress * 4.5);
    const exit = progress > 0.85 ? Math.max(0, (1 - progress) / 0.15) : 1;
    const alpha = enter * exit;
    if (alpha <= 0.02 || !scene.graphicText) return;

    const slideY = (1 - Math.pow(enter, 0.5)) * 30 * scale;
    ctx.save();
    ctx.globalAlpha = alpha;

    const tagY = H * 0.175 + slideY;
    const labelText = scene.graphicText.toUpperCase();
    ctx.font = `700 ${Math.round(28 * scale)}px "Space Grotesk", sans-serif`;
    const textW = ctx.measureText(labelText).width;
    const pillW = Math.min(W * 0.78, textW + 84 * scale);
    const pillH = 64 * scale;
    const pillX = (W - pillW) / 2;

    if (scene.graphicType === 'stat-counter' || scene.graphicType === 'red-alert-badge') {
      ctx.fillStyle = 'rgba(12, 10, 24, 0.88)';
      ctx.strokeStyle = scene.graphicType === 'red-alert-badge' ? '#F43F5E' : '#22D3EE';
      ctx.lineWidth = 3 * scale;
      this.roundRectPath(ctx, pillX, tagY, pillW, pillH, 999);
      ctx.fill();
      ctx.stroke();

      // Pulsing dot
      ctx.fillStyle = scene.graphicType === 'red-alert-badge' ? '#F43F5E' : '#22D3EE';
      ctx.beginPath();
      ctx.arc(pillX + 34 * scale, tagY + pillH / 2, (8 + Math.sin(t * 8) * 2) * scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, W / 2 + 12 * scale, tagY + pillH / 2);
    } else {
      // B-roll / Quote Callout Card
      ctx.fillStyle = 'rgba(18, 12, 38, 0.85)';
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3 * scale;
      this.roundRectPath(ctx, pillX, tagY, pillW, pillH, 18 * scale);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accentColor;
      ctx.fillRect(pillX + 14 * scale, tagY + 14 * scale, 8 * scale, pillH - 28 * scale);

      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, W / 2 + 6 * scale, tagY + pillH / 2);
    }

    ctx.restore();
  }

  drawWaveform(ctx, W, H, t, accentColor, scale) {
    const barCount = 28;
    const totalW = W * 0.56;
    const startX = (W - totalW) / 2;
    const baseY = H * 0.865;
    const gap = totalW / barCount;

    ctx.save();
    for (let i = 0; i < barCount; i++) {
      const h = (10 + Math.abs(Math.sin(t * 9 + i * 0.55) * Math.cos(t * 3.1 + i * 0.2)) * 42) * scale;
      const x = startX + i * gap;
      ctx.fillStyle = i % 3 === 0 ? '#22D3EE' : accentColor;
      ctx.globalAlpha = 0.78;
      this.roundRectPath(ctx, x, baseY - h / 2, Math.max(4 * scale, gap * 0.52), h, 4 * scale);
      ctx.fill();
    }
    ctx.restore();
  }

  drawCaptions(ctx, W, H, words = [], t, style, accentColor, fontSize, scale) {
    if (!words || words.length === 0) return;

    // Group words into 3-word punchy kinetic phrases
    const CHUNK = 3;
    let activeIdx = words.findIndex((w) => t >= w.start && t <= w.end);
    if (activeIdx === -1) {
      // Find nearest upcoming or past word inside 0.6s window
      activeIdx = words.findIndex((w) => w.end >= t);
      if (activeIdx === -1) activeIdx = words.length - 1;
    }

    const groupStart = Math.floor(activeIdx / CHUNK) * CHUNK;
    const group = words.slice(groupStart, groupStart + CHUNK);
    if (!group.length) return;

    const groupEnter = Math.min(1, Math.max(0, (t - group[0].start) / 0.14));
    const popScale = style === 'kinetic-slam' ? 0.82 + 0.18 * (1 - Math.pow(1 - groupEnter, 3)) : 1.0;

    ctx.save();
    const captionY = H * 0.745;
    ctx.translate(W / 2, captionY);
    ctx.scale(popScale, popScale);
    ctx.translate(-W / 2, -captionY);

    ctx.font = `800 ${Math.round(fontSize)}px "Plus Jakarta Sans", sans-serif`;
    const spaceW = 20 * scale;
    const wordBoxes = group.map((item) => {
      const txt = style === 'clean-minimal' ? item.word : item.word.toUpperCase();
      const w = ctx.measureText(txt).width;
      const isActive = t >= item.start && t <= item.end + 0.08;
      return { item, txt, w, isActive };
    });

    const totalW = wordBoxes.reduce((acc, b) => acc + b.w, 0) + spaceW * Math.max(0, wordBoxes.length - 1);
    let cursorX = (W - totalW) / 2;

    if (style === 'clean-minimal') {
      ctx.fillStyle = 'rgba(8, 8, 16, 0.78)';
      this.roundRectPath(ctx, cursorX - 28 * scale, captionY - fontSize * 0.72, totalW + 56 * scale, fontSize * 1.45, 22 * scale);
      ctx.fill();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const box of wordBoxes) {
      if (box.isActive && (style === 'hormozi-pop' || style === 'kinetic-slam')) {
        ctx.save();
        ctx.fillStyle = accentColor;
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = 22 * scale;
        this.roundRectPath(
          ctx,
          cursorX - 14 * scale,
          captionY - fontSize * 0.65,
          box.w + 28 * scale,
          fontSize * 1.32,
          16 * scale
        );
        ctx.fill();
        ctx.restore();
      }

      if (box.isActive && style === 'neon-cyber') {
        ctx.save();
        ctx.fillStyle = '#22D3EE';
        ctx.fillRect(cursorX, captionY + fontSize * 0.56, box.w, 7 * scale);
        ctx.restore();
      }

      // Stroke + Fill
      ctx.save();
      ctx.lineWidth = 10 * scale;
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineJoin = 'round';
      if (box.isActive && (style === 'hormozi-pop' || style === 'kinetic-slam')) {
        ctx.translate(cursorX + box.w / 2, captionY);
        ctx.scale(1.08, 1.08);
        ctx.translate(-(cursorX + box.w / 2), -captionY);
      }

      ctx.strokeText(box.txt, cursorX, captionY);

      if (box.isActive) {
        ctx.fillStyle = style === 'neon-cyber' ? '#22D3EE' : style === 'karaoke-sweep' ? '#FACC15' : '#FFFFFF';
      } else {
        ctx.fillStyle = style === 'karaoke-sweep' && t > box.item.end ? '#FACC15' : '#F1F5F9';
      }
      ctx.fillText(box.txt, cursorX, captionY);
      ctx.restore();

      cursorX += box.w + spaceW;
    }

    ctx.restore();
  }

  drawSafeZones(ctx, W, H, scale) {
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
    ctx.setLineDash([12 * scale, 10 * scale]);
    ctx.lineWidth = 2.5 * scale;
    // Top UI safe zone
    ctx.strokeRect(48 * scale, 120 * scale, W - 96 * scale, H - 460 * scale);
    // Right-side Reels/TikTok buttons safe zone
    ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
    ctx.fillRect(W - 140 * scale, H * 0.48, 120 * scale, H * 0.38);
    ctx.font = `600 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
    ctx.fillStyle = 'rgba(34, 211, 238, 0.9)';
    ctx.fillText('REELS / SHORTS SAFE ZONE', 64 * scale, 104 * scale);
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

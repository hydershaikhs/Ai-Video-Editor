/**
 * Cinema-Grade 9:16 Podcast Renderer
 * Supports 4 Distinct Framing Layouts for 16:9 Two-Person Podcasts:
 * 1. `active-speaker`: Auto-zooms & centers whoever is talking (Left Host <-> Right Guest)
 * 2. `dual-split`: Pinterest Stacked Top (Host) / Bottom (Guest) with seam captions
 * 3. `pip-reaction`: Full 9:16 Active Speaker + Corner Reaction PiP Bubble
 * 4. `cinema-matte`: 16:9 DOAC Widescreen Letterbox on Obsidian Matte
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
      cropMode = reel.cropMode || 'active-speaker',
      captionStyle = reel.captionStyle || 'editorial-blue',
      hookStyle = reel.hookStyle || 'editorial-glass',
      accentColor = reel.accentColor || '#3B82F6',
      fontSize = 62,
      enableZoom = true,
      enableGraphics = true,
      enableProgressBar = true,
      hostLeftPan = reel.hostLeftPan ?? -56,
      guestRightPan = reel.guestRightPan ?? 56,
    } = settings;

    const activeScene = this.getActiveScene(reel.scenes, clipTimeSec);
    const sceneDur = activeScene ? Math.max(0.2, activeScene.endOffset - activeScene.startOffset) : 1;
    const sceneElapsed = activeScene ? Math.max(0, clipTimeSec - activeScene.startOffset) : 0;
    const sceneProgress = Math.min(1, sceneElapsed / sceneDur);

    // Subtle editorial camera push-in / punch-in
    let camZoom = 1.0;
    if (enableZoom && activeScene) {
      if (activeScene.cameraMotion === 'punch-in') {
        const ease = 1 - Math.pow(1 - Math.min(1, sceneProgress * 2.5), 3);
        camZoom = 1.0 + 0.08 * ease;
      } else if (activeScene.cameraMotion === 'slow-zoom') {
        camZoom = 1.0 + 0.05 * sceneProgress;
      }
    }

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    const hasVideoFrame = videoEl && !isAudioOnly && videoEl.readyState >= 2 && videoEl.videoWidth > 0;
    if (hasVideoFrame) {
      this.drawVideoLayout(ctx, videoEl, W, H, cropMode, camZoom, activePanX, hostLeftPan, guestRightPan, activeSide, accentColor, scale);
    } else {
      this.drawDemoTwoSpeakerStage(ctx, W, H, clipTimeSec, cropMode, camZoom, activePanX, activeSide, accentColor, scale, reel);
    }

    // Subtle flash-cut transition at beat entry if selected
    if (activeScene?.transition === 'flash-cut' && sceneElapsed < 0.14) {
      ctx.fillStyle = `rgba(219, 234, 254, ${(1 - sceneElapsed / 0.14) * 0.35})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Contrast gradient for clean readability (skip strong top darken on dual-split so top speaker stays crisp)
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, cropMode === 'dual-split' ? 'rgba(5,7,11,0.22)' : 'rgba(5,7,11,0.50)');
    grad.addColorStop(0.25, 'rgba(5,7,11,0)');
    grad.addColorStop(0.7, 'rgba(5,7,11,0.05)');
    grad.addColorStop(1, cropMode === 'dual-split' ? 'rgba(5,7,11,0.35)' : 'rgba(5,7,11,0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 6px Sleek Top Progress Hairline
    if (enableProgressBar) {
      const pct = Math.min(1, Math.max(0, clipTimeSec / Math.max(1, reel.duration)));
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, 0, W, 6 * scale);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, W * pct, 6 * scale);
    }

    // Beat 1: Editorial Hook Opener (first 2.8s, positioned cleanly)
    if (hookStyle !== 'off' && clipTimeSec <= 3.1) {
      const hookY = cropMode === 'dual-split' ? 110 * scale : 170 * scale;
      this.drawEditorialHook(ctx, W, hookY, clipTimeSec, reel.hookOverlay, hookStyle, accentColor, scale);
    }

    // Restrained Mid-Clip Motion Graphic ONLY on beats with `showGraphic: true`
    if (
      enableGraphics &&
      activeScene &&
      activeScene.showGraphic &&
      activeScene.graphicType !== 'hook-headline' &&
      activeScene.graphicType !== 'none' &&
      activeScene.graphicText
    ) {
      if (sceneElapsed >= 0.1 && sceneElapsed <= 2.9) {
        const pillY = cropMode === 'dual-split' ? H * 0.415 : H * 0.165;
        this.drawEditorialCallout(ctx, W, pillY, sceneElapsed, 2.8, activeScene.graphicText, accentColor, scale);
      }
    }

    // Subtitles: Seam center for Dual Split, Lower-third for single-speaker layouts
    const captionY = cropMode === 'dual-split' ? H * 0.50 : H * 0.77;
    this.drawCaptions(ctx, W, captionY, reel.words, clipTimeSec, captionStyle, accentColor, fontSize * scale, scale);

    if (showSafeZones) {
      this.drawSafeZones(ctx, W, H, scale);
    }

    ctx.restore();
  }

  getActiveScene(scenes = [], t) {
    return scenes.find((s) => t >= s.startOffset && t <= s.endOffset) || scenes[scenes.length - 1] || null;
  }

  drawCropBox(ctx, video, dx, dy, dw, dh, zoom, panPercent) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const baseScale = Math.max(dw / vw, dh / vh) * zoom;
    const rw = vw * baseScale;
    const rh = vh * baseScale;
    const maxOffset = Math.max(0, (rw - dw) / 2);
    const shiftX = -(panPercent / 100) * maxOffset;
    ctx.drawImage(video, dx + (dw - rw) / 2 + shiftX, dy + (dh - rh) / 2, rw, rh);
  }

  drawVideoLayout(ctx, video, W, H, cropMode, zoom, activePanX, hostLeftPan, guestRightPan, activeSide, accentColor, scale) {
    if (cropMode === 'dual-split') {
      const halfH = H / 2;
      // Top Half: Host (Left side of 16:9)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, halfH - 2 * scale);
      ctx.clip();
      this.drawCropBox(ctx, video, 0, 0, W, halfH, activeSide === 'left' ? zoom : 1.0, hostLeftPan);
      ctx.restore();

      // Bottom Half: Guest (Right side of 16:9)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, halfH + 2 * scale, W, halfH);
      ctx.clip();
      this.drawCropBox(ctx, video, 0, halfH, W, halfH, activeSide === 'right' ? zoom : 1.0, guestRightPan);
      ctx.restore();

      // Crisp Black & Blue center divider
      ctx.fillStyle = '#05070B';
      ctx.fillRect(0, halfH - 4 * scale, W, 8 * scale);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, halfH - 1 * scale, W, 2 * scale);
      return;
    }

    if (cropMode === 'pip-reaction') {
      // Full 9:16 tracks active speaker
      this.drawCropBox(ctx, video, 0, 0, W, H, zoom, activePanX);

      // Corner PiP bubble shows the OTHER speaker reacting
      const otherPan = activePanX <= 0 ? guestRightPan : hostLeftPan;
      const pipW = 280 * scale;
      const pipH = 360 * scale;
      const pipX = W - pipW - 44 * scale;
      const pipY = 140 * scale;

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 24 * scale;
      this.roundRectPath(ctx, pipX, pipY, pipW, pipH, 26 * scale);
      ctx.clip();
      this.drawCropBox(ctx, video, pipX, pipY, pipW, pipH, 1.05, otherPan);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3 * scale;
      this.roundRectPath(ctx, pipX, pipY, pipW, pipH, 26 * scale);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (cropMode === 'cinema-matte') {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      ctx.save();
      ctx.filter = `blur(${Math.round(32 * scale)}px) brightness(0.28)`;
      const bgScale = Math.max(W / vw, H / vh) * 1.1;
      ctx.drawImage(video, (W - vw * bgScale) / 2, (H - vh * bgScale) / 2, vw * bgScale, vh * bgScale);
      ctx.restore();

      const cardW = W * 0.94;
      const cardH = Math.min(H * 0.46, cardW * (vh / vw));
      const cardX = (W - cardW) / 2;
      const cardY = H * 0.25;

      ctx.save();
      this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 20 * scale);
      ctx.clip();
      const zw = cardW * zoom;
      const zh = cardH * zoom;
      ctx.drawImage(video, cardX - (zw - cardW) / 2, cardY - (zh - cardH) / 2, zw, zh);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
      ctx.lineWidth = 2 * scale;
      this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 20 * scale);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Default: `active-speaker` centered 9:16 crop tracking activePanX
    this.drawCropBox(ctx, video, 0, 0, W, H, zoom, activePanX);
  }

  /**
   * Studio Simulation for Demo Mode so user can preview Active Speaker Switch,
   * Dual Split-Screen, and Reaction PiP before uploading a real MP4!
   */
  drawDemoTwoSpeakerStage(ctx, W, H, t, cropMode, zoom, activePanX, activeSide, accentColor, scale, reel) {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070B14');
    bg.addColorStop(0.55, '#05070B');
    bg.addColorStop(1, '#030407');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const drawSpeakerPanel = (x, y, w, h, label, role, isTalking, color) => {
      ctx.save();
      this.roundRectPath(ctx, x, y, w, h, 24 * scale);
      ctx.clip();

      const g = ctx.createRadialGradient(x + w / 2, y + h * 0.42, 20 * scale, x + w / 2, y + h * 0.45, w * 0.75);
      g.addColorStop(0, isTalking ? `${color}38` : 'rgba(30, 41, 59, 0.28)');
      g.addColorStop(1, '#060913');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);

      // Minimalist stylized silhouette avatar
      const cx = x + w / 2;
      const cy = y + h * 0.43;
      const r = Math.min(w, h) * 0.16 * (isTalking ? zoom : 1);
      ctx.fillStyle = isTalking ? '#1E293B' : '#0F172A';
      ctx.strokeStyle = isTalking ? color : 'rgba(148,163,184,0.25)';
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.35, r * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.95, r * 1.05, Math.PI, 0);
      ctx.fill();
      ctx.stroke();

      // Label badge
      ctx.fillStyle = isTalking ? color : '#64748B';
      ctx.font = `700 ${Math.round(22 * scale)}px "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`${role} ${isTalking ? '• SPEAKING' : '• LISTENING'}`, cx, y + h - 42 * scale);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = isTalking ? color : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = (isTalking ? 3 : 1.5) * scale;
      this.roundRectPath(ctx, x, y, w, h, 24 * scale);
      ctx.stroke();
      ctx.restore();
    };

    const leftTalking = activeSide !== 'right';
    if (cropMode === 'dual-split') {
      drawSpeakerPanel(24 * scale, 24 * scale, W - 48 * scale, H / 2 - 36 * scale, 'HOST', 'HOST (LEFT CAM)', leftTalking, accentColor);
      drawSpeakerPanel(24 * scale, H / 2 + 12 * scale, W - 48 * scale, H / 2 - 36 * scale, 'GUEST', 'GUEST (RIGHT CAM)', !leftTalking, '#38BDF8');
    } else if (cropMode === 'pip-reaction') {
      const mainRole = leftTalking ? 'HOST (LEFT CAM)' : 'GUEST (RIGHT CAM)';
      const pipRole = leftTalking ? 'GUEST' : 'HOST';
      drawSpeakerPanel(0, 0, W, H, mainRole, mainRole, true, accentColor);
      drawSpeakerPanel(W - 310 * scale, 140 * scale, 265 * scale, 330 * scale, pipRole, pipRole, false, '#38BDF8');
    } else if (cropMode === 'cinema-matte') {
      drawSpeakerPanel(32 * scale, H * 0.25, W - 64 * scale, H * 0.44, 'WIDE 16:9', '2-SPEAKER PODCAST', true, accentColor);
    } else {
      const role = activePanX > 10 ? 'GUEST (CENTERED)' : activePanX < -10 ? 'HOST (CENTERED)' : 'ACTIVE SPEAKER';
      drawSpeakerPanel(0, 0, W, H, role, role, true, accentColor);
    }

    // Subtle topic tag
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = `600 ${Math.round(20 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(reel.category.toUpperCase(), W / 2, H * 0.04);
    ctx.restore();
  }

  drawEditorialHook(ctx, W, boxY, t, hookText, hookStyle, accentColor, scale) {
    if (!hookText) return;
    const enter = Math.min(1, t / 0.25);
    const exit = t > 2.55 ? Math.max(0, 1 - (t - 2.55) / 0.5) : 1;
    const ease = 1 - Math.pow(1 - enter, 3);
    const alpha = ease * exit;
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    const slideY = (1 - ease) * -20 * scale;
    const boxW = W * 0.84;
    const boxX = (W - boxW) / 2;
    const y = boxY + slideY;

    ctx.font = `800 ${Math.round(38 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const lines = this.wrapText(ctx, hookText, boxW - 68 * scale);
    const lineH = 48 * scale;
    const boxH = lines.length * lineH + 42 * scale;

    if (hookStyle === 'clean-white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 22 * scale;
      this.roundRectPath(ctx, boxX, y, boxW, boxH, 16 * scale);
      ctx.fill();
      ctx.fillStyle = '#090D16';
    } else {
      ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.6)';
      ctx.lineWidth = 2.5 * scale;
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 24 * scale;
      this.roundRectPath(ctx, boxX, y, boxW, boxH, 18 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
    }

    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => ctx.fillText(line, W / 2, y + 22 * scale + lineH * (idx + 0.5)));
    ctx.restore();
  }

  drawEditorialCallout(ctx, W, pillY, elapsed, totalWin, text, accentColor, scale) {
    const enter = Math.min(1, elapsed / 0.25);
    const exit = elapsed > totalWin - 0.35 ? Math.max(0, (totalWin - elapsed) / 0.35) : 1;
    const alpha = enter * exit;
    if (alpha <= 0.02) return;

    const slideY = (1 - Math.pow(enter, 0.5)) * 16 * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${Math.round(27 * scale)}px "Space Grotesk", sans-serif`;
    const label = text.toUpperCase();
    const tw = ctx.measureText(label).width;
    const pillW = Math.min(W * 0.78, tw + 74 * scale);
    const pillH = 56 * scale;
    const pillX = (W - pillW) / 2;
    const y = pillY + slideY;

    ctx.fillStyle = 'rgba(8, 13, 24, 0.9)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2 * scale;
    this.roundRectPath(ctx, pillX, y, pillW, pillH, 14 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.fillRect(pillX + 14 * scale, y + 13 * scale, 6 * scale, pillH - 26 * scale);

    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, W / 2 + 6 * scale, y + pillH / 2);
    ctx.restore();
  }

  drawCaptions(ctx, W, captionY, words = [], t, style, accentColor, fontSize, scale) {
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

    ctx.save();
    const useUpper = style === 'shamani-bold' || style === 'editorial-blue';
    ctx.font = `800 ${Math.round(fontSize)}px "Plus Jakarta Sans", sans-serif`;
    const spaceW = 18 * scale;

    const boxes = group.map((item) => {
      const txt = useUpper ? item.word.toUpperCase() : item.word;
      return { item, txt, w: ctx.measureText(txt).width, isActive: t >= item.start && t <= item.end + 0.08 };
    });

    const totalW = boxes.reduce((a, b) => a + b.w, 0) + spaceW * Math.max(0, boxes.length - 1);
    let cursorX = (W - totalW) / 2;

    if (style === 'minimal-pill') {
      ctx.fillStyle = 'rgba(5, 8, 16, 0.85)';
      this.roundRectPath(ctx, cursorX - 24 * scale, captionY - fontSize * 0.72, totalW + 48 * scale, fontSize * 1.44, 16 * scale);
      ctx.fill();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const box of boxes) {
      if (box.isActive && style === 'shamani-bold') {
        ctx.save();
        ctx.fillStyle = accentColor;
        this.roundRectPath(ctx, cursorX - 12 * scale, captionY - fontSize * 0.62, box.w + 24 * scale, fontSize * 1.26, 12 * scale);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.lineWidth = 8 * scale;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
      ctx.shadowBlur = 12 * scale;
      ctx.strokeText(box.txt, cursorX, captionY);

      if (box.isActive) {
        if (style === 'editorial-blue') ctx.fillStyle = '#38BDF8';
        else if (style === 'cinema-clean') ctx.fillStyle = '#FBBF24';
        else ctx.fillStyle = '#FFFFFF';
      } else {
        ctx.fillStyle = style === 'cinema-clean' ? '#E2E8F0' : '#FFFFFF';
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

/**
 * Cinema-Grade 9:16 Editorial Podcast Renderer
 * - Zero Watermark, Zero Logo, Zero AI Neon Spam
 * - Restrained motion graphics placed ONLY on intentional Storyboard beats
 * - Horizontal Speaker Pan (panX) for framing left/right speakers in 16:9 podcasts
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
    showSafeZones = false,
  }) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const scale = W / 1080;

    const {
      cropMode = 'speaker-crop', // 'speaker-crop' | 'cinema-matte'
      captionStyle = reel.captionStyle || 'editorial-blue',
      hookStyle = 'editorial-glass', // 'editorial-glass' | 'clean-white' | 'off'
      accentColor = reel.accentColor || '#3B82F6',
      fontSize = 62,
      enableZoom = true,
      enableGraphics = true,
      enableProgressBar = true,
      panX = reel.panX || 0,
    } = settings;

    const activeScene = this.getActiveScene(reel.scenes, clipTimeSec);
    const sceneDur = activeScene ? Math.max(0.2, activeScene.endOffset - activeScene.startOffset) : 1;
    const sceneProgress = activeScene
      ? Math.min(1, Math.max(0, (clipTimeSec - activeScene.startOffset) / sceneDur))
      : 0;

    // Subtle editorial camera push-in / punch-in (Premiere Pro style, never cartoonish)
    let camZoom = 1.0;
    if (enableZoom && activeScene) {
      if (activeScene.cameraMotion === 'punch-in') {
        const ease = 1 - Math.pow(1 - Math.min(1, sceneProgress * 2.5), 3);
        camZoom = 1.0 + 0.08 * ease;
      } else if (activeScene.cameraMotion === 'slow-zoom') {
        camZoom = 1.0 + 0.05 * sceneProgress;
      } else {
        camZoom = 1.0; // clean-cut locked frame
      }
    }

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    const hasVideoFrame = videoEl && !isAudioOnly && videoEl.readyState >= 2 && videoEl.videoWidth > 0;
    if (hasVideoFrame) {
      this.drawVideoFrame(ctx, videoEl, W, H, cropMode, camZoom, panX, scale);
    } else {
      this.drawMinimalPodcastStage(ctx, W, H, clipTimeSec, camZoom, scale, accentColor, reel);
    }

    // Subtle lower & upper editorial contrast gradient so white subtitles always pop cleanly
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(5, 7, 11, 0.55)');
    grad.addColorStop(0.22, 'rgba(5, 7, 11, 0.0)');
    grad.addColorStop(0.62, 'rgba(5, 7, 11, 0.05)');
    grad.addColorStop(1, 'rgba(5, 7, 11, 0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Sleek 6px hairline retention progress bar at very top
    if (enableProgressBar) {
      const pct = Math.min(1, Math.max(0, clipTimeSec / Math.max(1, reel.duration)));
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, 0, W, 6 * scale);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, W * pct, 6 * scale);
    }

    // Beat 1: Editorial Hook Opener (only first ~2.8s, then exits cleanly)
    if (hookStyle !== 'off' && clipTimeSec <= 3.1) {
      this.drawEditorialHook(ctx, W, H, clipTimeSec, reel.hookOverlay, hookStyle, accentColor, scale);
    }

    // Restrained Mid-Clip Motion Graphic ONLY when active Storyboard Beat enables `showGraphic`
    if (
      enableGraphics &&
      activeScene &&
      activeScene.showGraphic &&
      activeScene.graphicType !== 'hook-headline' &&
      activeScene.graphicType !== 'none' &&
      activeScene.graphicText
    ) {
      // Show cleanly for ~2.6s within the beat so it never clutters the whole video
      const elapsedInScene = clipTimeSec - activeScene.startOffset;
      if (elapsedInScene >= 0.1 && elapsedInScene <= 2.9) {
        this.drawEditorialCallout(ctx, W, H, elapsedInScene, 2.8, activeScene.graphicText, accentColor, scale);
      }
    }

    // Clean Editorial Word-by-Word Subtitles
    this.drawCaptions(ctx, W, H, reel.words, clipTimeSec, captionStyle, accentColor, fontSize * scale, scale);

    // Optional Preview Safe Zones (never exported)
    if (showSafeZones) {
      this.drawSafeZones(ctx, W, H, scale);
    }

    ctx.restore();
  }

  getActiveScene(scenes = [], t) {
    return scenes.find((s) => t >= s.startOffset && t <= s.endOffset) || scenes[scenes.length - 1] || null;
  }

  drawVideoFrame(ctx, video, W, H, cropMode, zoom, panX, scale) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (cropMode === 'cinema-matte') {
      // Dark ambient blurred backdrop + crisp framed 16:9 cinema container
      ctx.save();
      ctx.filter = `blur(${Math.round(32 * scale)}px) brightness(0.28)`;
      const bgScale = Math.max(W / vw, H / vh) * 1.1;
      const bw = vw * bgScale;
      const bh = vh * bgScale;
      ctx.drawImage(video, (W - bw) / 2, (H - bh) / 2, bw, bh);
      ctx.restore();

      const cardW = W * 0.94;
      const cardH = Math.min(H * 0.46, cardW * (vh / vw));
      const cardX = (W - cardW) / 2;
      const cardY = H * 0.24;

      ctx.save();
      this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 22 * scale);
      ctx.clip();
      const zw = cardW * zoom;
      const zh = cardH * zoom;
      ctx.drawImage(video, cardX - (zw - cardW) / 2, cardY - (zh - cardH) / 2, zw, zh);
      ctx.restore();

      // Subtle 1px studio frame edge
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2 * scale;
      this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 22 * scale);
      ctx.stroke();
      ctx.restore();
    } else {
      // Full 9:16 Speaker Crop with Horizontal Pan (-100 left .. +100 right)
      const baseScale = Math.max(W / vw, H / vh) * zoom;
      const dw = vw * baseScale;
      const dh = vh * baseScale;
      const maxOffset = Math.max(0, (dw - W) / 2);
      const shiftX = -(panX / 100) * maxOffset;
      ctx.drawImage(video, (W - dw) / 2 + shiftX, (H - dh) / 2, dw, dh);
    }
  }

  drawMinimalPodcastStage(ctx, W, H, t, zoom, scale, accentColor, reel) {
    // Sleek Black & Blue cinema studio matte for audio-only / demo mode (no AI clutter)
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070B14');
    bg.addColorStop(0.5, '#05070B');
    bg.addColorStop(1, '#030407');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle soft key-light behind speaker position
    const keyLight = ctx.createRadialGradient(W * 0.5, H * 0.4, 40 * scale, W * 0.5, H * 0.42, 460 * scale * zoom);
    keyLight.addColorStop(0, 'rgba(37, 99, 235, 0.20)');
    keyLight.addColorStop(1, 'transparent');
    ctx.fillStyle = keyLight;
    ctx.fillRect(0, 0, W, H);

    // Clean cinema editorial topic card in center stage
    const cardW = W * 0.84;
    const cardH = 380 * scale;
    const cx = (W - cardW) / 2;
    const cy = H * 0.28;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 15, 28, 0.78)';
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.28)';
    ctx.lineWidth = 2 * scale;
    this.roundRectPath(ctx, cx, cy, cardW, cardH, 28 * scale);
    ctx.fill();
    ctx.stroke();

    // Subtle animated speech level bars inside stage
    const barCount = 24;
    const barsW = cardW * 0.6;
    const startX = (W - barsW) / 2;
    const barY = cy + cardH - 74 * scale;
    const step = barsW / barCount;
    for (let i = 0; i < barCount; i++) {
      const h = (10 + Math.abs(Math.sin(t * 7 + i * 0.6)) * 34) * scale;
      ctx.fillStyle = i % 4 === 0 ? '#38BDF8' : accentColor;
      ctx.globalAlpha = 0.75;
      this.roundRectPath(ctx, startX + i * step, barY - h / 2, Math.max(4 * scale, step * 0.45), h, 4 * scale);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Category pill + Clip Title
    ctx.fillStyle = '#38BDF8';
    ctx.font = `700 ${Math.round(24 * scale)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(reel.category.toUpperCase(), W / 2, cy + 72 * scale);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 ${Math.round(42 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const lines = this.wrapText(ctx, reel.title, cardW - 90 * scale);
    lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, cy + 150 * scale + i * 54 * scale);
    });
    ctx.restore();
  }

  drawEditorialHook(ctx, W, H, t, hookText, hookStyle, accentColor, scale) {
    if (!hookText) return;
    const enter = Math.min(1, t / 0.25);
    const exit = t > 2.55 ? Math.max(0, 1 - (t - 2.55) / 0.5) : 1;
    const ease = 1 - Math.pow(1 - enter, 3);
    const alpha = ease * exit;
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    const slideY = (1 - ease) * -22 * scale;
    const boxW = W * 0.84;
    const boxX = (W - boxW) / 2;
    const boxY = 170 * scale + slideY;

    ctx.font = `800 ${Math.round(40 * scale)}px "Plus Jakarta Sans", sans-serif`;
    const lines = this.wrapText(ctx, hookText, boxW - 72 * scale);
    const lineH = 52 * scale;
    const boxH = lines.length * lineH + 46 * scale;

    if (hookStyle === 'clean-white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24 * scale;
      this.roundRectPath(ctx, boxX, boxY, boxW, boxH, 16 * scale);
      ctx.fill();
      ctx.fillStyle = '#090D16';
    } else {
      // Sleek Obsidian Black & Sapphire Blue editorial card
      ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.55)';
      ctx.lineWidth = 2.5 * scale;
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 24 * scale;
      this.roundRectPath(ctx, boxX, boxY, boxW, boxH, 18 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
    }

    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, boxY + 24 * scale + lineH * (idx + 0.5));
    });
    ctx.restore();
  }

  drawEditorialCallout(ctx, W, H, elapsed, totalWin, text, accentColor, scale) {
    const enter = Math.min(1, elapsed / 0.25);
    const exit = elapsed > totalWin - 0.35 ? Math.max(0, (totalWin - elapsed) / 0.35) : 1;
    const alpha = enter * exit;
    if (alpha <= 0.02) return;

    const slideY = (1 - Math.pow(enter, 0.5)) * 18 * scale;
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.font = `700 ${Math.round(28 * scale)}px "Space Grotesk", sans-serif`;
    const label = text.toUpperCase();
    const tw = ctx.measureText(label).width;
    const pillW = Math.min(W * 0.78, tw + 76 * scale);
    const pillH = 60 * scale;
    const pillX = (W - pillW) / 2;
    const pillY = H * 0.165 + slideY;

    ctx.fillStyle = 'rgba(8, 13, 24, 0.88)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2 * scale;
    this.roundRectPath(ctx, pillX, pillY, pillW, pillH, 14 * scale);
    ctx.fill();
    ctx.stroke();

    // Clean vertical blue accent bar on left
    ctx.fillStyle = accentColor;
    ctx.fillRect(pillX + 14 * scale, pillY + 14 * scale, 6 * scale, pillH - 28 * scale);

    ctx.fillStyle = '#F1F5F9';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, W / 2 + 6 * scale, pillY + pillH / 2);
    ctx.restore();
  }

  drawCaptions(ctx, W, H, words = [], t, style, accentColor, fontSize, scale) {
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
    const captionY = H * 0.765;
    const useUpper = style === 'shamani-bold' || style === 'editorial-blue';
    ctx.font = `800 ${Math.round(fontSize)}px "Plus Jakarta Sans", sans-serif`;
    const spaceW = 18 * scale;

    const boxes = group.map((item) => {
      const txt = useUpper ? item.word.toUpperCase() : item.word;
      return {
        item,
        txt,
        w: ctx.measureText(txt).width,
        isActive: t >= item.start && t <= item.end + 0.08,
      };
    });

    const totalW = boxes.reduce((a, b) => a + b.w, 0) + spaceW * Math.max(0, boxes.length - 1);
    let cursorX = (W - totalW) / 2;

    if (style === 'minimal-pill') {
      ctx.fillStyle = 'rgba(5, 8, 16, 0.80)';
      this.roundRectPath(ctx, cursorX - 24 * scale, captionY - fontSize * 0.72, totalW + 48 * scale, fontSize * 1.44, 16 * scale);
      ctx.fill();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const box of boxes) {
      if (box.isActive && style === 'shamani-bold') {
        ctx.save();
        ctx.fillStyle = accentColor;
        this.roundRectPath(
          ctx,
          cursorX - 12 * scale,
          captionY - fontSize * 0.62,
          box.w + 24 * scale,
          fontSize * 1.26,
          12 * scale
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.lineWidth = 8 * scale;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.90)';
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

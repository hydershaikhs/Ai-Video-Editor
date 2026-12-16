/**
 * Audiovisual Active-Speaker Tracker & Precision 9:16 Camera Framing
 * - Combines AssemblyAI speaker diarization + Chromium FaceDetector / Portrait ROI detection
 *   + mouth-region optical motion correlation across speaking intervals.
 * - Does NOT assume Host is always Left or Guest is always Right: learns true speaker-to-face
 *   bounding boxes `(fx, fy, fw, fh)` per episode, or flags uncertainty & widens safely.
 * - Never stretches, tilts, or crops foreheads/chins when computing 9:16 vertical camera crops.
 */

export function computeCenteredCropRect(vw, vh, dw, dh, target = {}, zoom = 1.04) {
  const fx = clamp01(target.fx ?? 0.5);
  const fy = clamp01(target.fy ?? 0.36);

  // Ensure enough horizontal zoom when speaker sits near left/right edges without leaving black bars
  const baseScale = Math.max(dw / vw, dh / vh) * Math.max(1.0, zoom);
  const rw = vw * baseScale;
  const rh = vh * baseScale;

  // Place speaker horizontally centered at dw/2 and eyes/face near upper third (0.37 * dh) for natural headroom
  const rawX = dw / 2 - fx * rw;
  const rawY = dh * 0.37 - fy * rh;

  const minX = dw - rw;
  const minY = dh - rh;

  return {
    dx: clamp(rawX, minX, 0),
    dy: clamp(rawY, minY, 0),
    dw: rw,
    dh: rh,
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v) {
  return Math.max(0.05, Math.min(0.95, v));
}

export class ActiveSpeakerTracker {
  constructor() {
    this.W = 320;
    this.H = 180;
    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = this.W;
    this.probeCanvas.height = this.H;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });
    this.prevFrame = null;

    this.curX = 0.5;
    this.curY = 0.36;
    this.curZoom = 1.05;
    this.targetX = 0.5;
    this.targetY = 0.36;
    this.targetZoom = 1.05;

    this.leftEnergy = 0;
    this.rightEnergy = 0;
    this.lastSwitchAt = -10;
    this.lastFaceCheckAt = -10;
    this.activeSide = 'speakerA';
    this.uncertain = false;

    // Learned speaker face anchors in normalized video coordinates (0..1)
    this.faces = {
      speakerA: { fx: 0.25, fy: 0.34, fw: 0.14, fh: 0.24 }, // Primary speaker A
      speakerB: { fx: 0.75, fy: 0.34, fw: 0.14, fh: 0.24 }, // Secondary speaker B
      centerWide: { fx: 0.5, fy: 0.38, fw: 0.4, fh: 0.35 },
    };

    this.faceDetector = typeof window !== 'undefined' && 'FaceDetector' in window
      ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 5 })
      : null;
  }

  reset(profile = null) {
    this.prevFrame = null;
    if (profile?.speakerA) this.faces.speakerA = { ...profile.speakerA };
    if (profile?.speakerB) this.faces.speakerB = { ...profile.speakerB };
    this.uncertain = Boolean(profile?.uncertain);

    const startFace = this.uncertain ? this.faces.centerWide : this.faces.speakerA;
    this.curX = startFace.fx;
    this.curY = startFace.fy;
    this.curZoom = this.uncertain ? 1.0 : 1.06;
    this.targetX = this.curX;
    this.targetY = this.curY;
    this.targetZoom = this.curZoom;
    this.leftEnergy = 0;
    this.rightEnergy = 0;
    this.lastSwitchAt = -10;
    this.lastFaceCheckAt = -10;
    this.activeSide = 'speakerA';
  }

  setPanOverrides(hostLeftPan = -56, guestRightPan = 56, calibration = null) {
    if (calibration?.speakerA && calibration?.speakerB) {
      this.faces.speakerA = { ...calibration.speakerA };
      this.faces.speakerB = { ...calibration.speakerB };
      this.uncertain = Boolean(calibration.uncertain);
      return;
    }
    // Convert legacy -100..+100 pan percentage sliders into normalized 0..1 face X coordinates cleanly
    this.faces.speakerA.fx = clamp01(0.5 + hostLeftPan / 220);
    this.faces.speakerB.fx = clamp01(0.5 + guestRightPan / 220);
  }

  /**
   * Detect faces via native FaceDetector, or fallback to upper-frame skin/contrast ROI clusters.
   */
  async detectFacesFromVideo(videoEl) {
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0) return [];
    this.probeCtx.drawImage(videoEl, 0, 0, this.W, this.H);

    if (this.faceDetector) {
      try {
        const raw = await this.faceDetector.detect(this.probeCanvas);
        if (raw && raw.length > 0) {
          return raw
            .map((f) => ({
              fx: (f.boundingBox.x + f.boundingBox.width / 2) / this.W,
              fy: (f.boundingBox.y + f.boundingBox.height * 0.45) / this.H,
              fw: f.boundingBox.width / this.W,
              fh: f.boundingBox.height / this.H,
            }))
            .filter((b) => b.fw > 0.04 && b.fh > 0.06)
            .sort((a, b) => a.fx - b.fx);
        }
      } catch {}
    }

    // Universal skin-luminance + upper-body ROI cluster fallback (works cleanly across headless & all browsers)
    const img = this.probeCtx.getImageData(0, 0, this.W, this.H).data;
    const findSidePeak = (xStart, xEnd) => {
      let sumX = 0;
      let sumY = 0;
      let weight = 0;
      for (let y = Math.floor(this.H * 0.12); y < Math.floor(this.H * 0.65); y += 2) {
        for (let x = xStart; x < xEnd; x += 2) {
          const idx = (y * this.W + x) * 4;
          const r = img[idx];
          const g = img[idx + 1];
          const b = img[idx + 2];
          // Broad skin / illuminated face highlight cue
          const isSkin = r > 70 && g > 45 && b > 25 && r > g && r > b && Math.abs(r - g) > 10;
          if (isSkin) {
            sumX += x;
            sumY += y;
            weight++;
          }
        }
      }
      if (weight < 45) return null;
      return {
        fx: clamp01(sumX / weight / this.W),
        fy: clamp01(sumY / weight / this.H),
        fw: 0.14,
        fh: 0.24,
        weight,
      };
    };

    const left = findSidePeak(12, Math.floor(this.W * 0.46));
    const right = findSidePeak(Math.floor(this.W * 0.54), this.W - 12);
    const out = [];
    if (left) out.push(left);
    if (right) out.push(right);
    return out;
  }

  /**
   * Measure mouth-region motion energy inside two normalized face boxes between two adjacent frames.
   */
  _measureRoiMotion(prevData, currData, box) {
    const x0 = Math.max(0, Math.floor((box.fx - box.fw * 0.45) * this.W));
    const x1 = Math.min(this.W - 1, Math.ceil((box.fx + box.fw * 0.45) * this.W));
    // Lower half of face box (mouth & jaw zone) + upper chest subtle breath
    const y0 = Math.max(0, Math.floor(box.fy * this.H));
    const y1 = Math.min(this.H - 1, Math.ceil((box.fy + box.fh * 0.65) * this.H));

    let total = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = (y * this.W + x) * 4;
        total +=
          Math.abs(currData[i] - prevData[i]) +
          Math.abs(currData[i + 1] - prevData[i + 1]) +
          Math.abs(currData[i + 2] - prevData[i + 2]);
        count++;
      }
    }
    return count > 0 ? total / count : 0;
  }

  /**
   * Audiovisual Calibration: binds AssemblyAI Speaker IDs (`host-left` / `guest-right` = Speaker A / B)
   * to actual detected face boxes by sampling mouth motion during their spoken segments!
   */
  async calibrateAudiovisualSpeakers(mediaUrl, segments = [], rangeStart = 0, rangeEnd = 60, onProgress = () => {}) {
    const fallback = {
      speakerA: { fx: 0.25, fy: 0.34, fw: 0.14, fh: 0.24 },
      speakerB: { fx: 0.75, fy: 0.34, fw: 0.14, fh: 0.24 },
      confidence: 0.25,
      uncertain: true,
      swappedSides: false,
      note: 'No video frames sampled — using balanced safe framing until manual check.',
    };
    if (!mediaUrl) return fallback;

    const offVideo = document.createElement('video');
    offVideo.src = mediaUrl;
    offVideo.muted = true;
    offVideo.preload = 'auto';
    offVideo.crossOrigin = 'anonymous';

    try {
      await new Promise((resolve, reject) => {
        offVideo.onloadeddata = resolve;
        offVideo.onerror = reject;
        setTimeout(resolve, 4000);
      });
      if (offVideo.readyState < 2 || offVideo.videoWidth === 0) return fallback;

      const seekTo = (t) =>
        new Promise((resolve) => {
          const onSeeked = () => {
            offVideo.removeEventListener('seeked', onSeeked);
            resolve();
          };
          offVideo.addEventListener('seeked', onSeeked);
          offVideo.currentTime = Math.max(0, Math.min(offVideo.duration || t, t));
          setTimeout(resolve, 700);
        });

      // Pick representative sample frames in range to detect face boxes
      const probeTimes = [
        rangeStart + 0.4,
        rangeStart + (rangeEnd - rangeStart) * 0.35,
        rangeStart + (rangeEnd - rangeStart) * 0.7,
      ];
      let bestFaces = [];
      for (const pt of probeTimes) {
        await seekTo(pt);
        const found = await this.detectFacesFromVideo(offVideo);
        if (found.length >= 2) {
          bestFaces = [found[0], found[found.length - 1]];
          break;
        }
        if (found.length === 1 && bestFaces.length === 0) {
          bestFaces = [found[0]];
        }
      }

      if (bestFaces.length === 0) {
        return fallback;
      }
      if (bestFaces.length === 1) {
        // Single-person solo camera or close-up episode! High certainty for single face
        return {
          speakerA: bestFaces[0],
          speakerB: bestFaces[0],
          confidence: 0.85,
          uncertain: false,
          swappedSides: false,
          faceCount: 1,
          note: `Single face locked at x=${Math.round(bestFaces[0].fx * 100)}%, y=${Math.round(bestFaces[0].fy * 100)}%.`,
        };
      }

      const [leftBox, rightBox] = bestFaces;

      // Correlate mouth motion energy on Left vs Right face during Speaker A vs Speaker B audio segments
      const segsA = segments.filter((s) => (s.speaker || 'host-left') === 'host-left' && s.end > rangeStart && s.start < rangeEnd);
      const segsB = segments.filter((s) => s.speaker === 'guest-right' && s.end > rangeStart && s.start < rangeEnd);

      const sampleWindow = async (seg) => {
        const mid = Math.max(rangeStart, Math.min(rangeEnd - 0.3, (seg.start + seg.end) / 2));
        await seekTo(mid);
        this.probeCtx.drawImage(offVideo, 0, 0, this.W, this.H);
        const f1 = new Uint8ClampedArray(this.probeCtx.getImageData(0, 0, this.W, this.H).data);
        await seekTo(mid + 0.16);
        this.probeCtx.drawImage(offVideo, 0, 0, this.W, this.H);
        const f2 = this.probeCtx.getImageData(0, 0, this.W, this.H).data;
        return {
          left: this._measureRoiMotion(f1, f2, leftBox),
          right: this._measureRoiMotion(f1, f2, rightBox),
        };
      };

      let aLeft = 0;
      let aRight = 0;
      let bLeft = 0;
      let bRight = 0;

      for (let i = 0; i < Math.min(3, segsA.length); i++) {
        onProgress(Math.round(((i + 1) / 6) * 100), 'Matching Speaker A voice to face...');
        const m = await sampleWindow(segsA[i]);
        aLeft += m.left;
        aRight += m.right;
      }
      for (let i = 0; i < Math.min(3, segsB.length); i++) {
        onProgress(Math.round(((i + 4) / 6) * 100), 'Matching Speaker B voice to face...');
        const m = await sampleWindow(segsB[i]);
        bLeft += m.left;
        bRight += m.right;
      }

      const aTotal = aLeft + aRight;
      const bTotal = bLeft + bRight;
      const aRatio = aTotal > 0 ? (aLeft - aRight) / aTotal : 0;
      const bRatio = bTotal > 0 ? (bRight - bLeft) / bTotal : 0;

      // Positive (aRatio + bRatio) means Speaker A is Left & Speaker B is Right; negative means Swapped!
      const correlation = (aRatio + bRatio) / (segsB.length ? 2 : 1);
      const swappedSides = correlation < -0.12;
      const confidence = clamp(0.45 + Math.abs(correlation) * 0.55, 0.25, 0.96);
      const uncertain = segsB.length > 0 && Math.abs(correlation) < 0.08;

      const profile = {
        speakerA: swappedSides ? rightBox : leftBox,
        speakerB: swappedSides ? leftBox : rightBox,
        confidence: Number(confidence.toFixed(2)),
        uncertain,
        swappedSides,
        faceCount: 2,
        note: uncertain
          ? 'Both faces moved similarly — safe wider framing enabled; manual speaker anchor check recommended.'
          : `Audiovisual match (${Math.round(confidence * 100)}%): Speaker A on ${swappedSides ? 'Right' : 'Left'}, Speaker B on ${swappedSides ? 'Left' : 'Right'}.`,
      };
      this.reset(profile);
      return profile;
    } catch {
      return fallback;
    } finally {
      offVideo.removeAttribute('src');
    }
  }

  /**
   * Look up AssemblyAI diarized active speaker at absolute video timestamp.
   */
  getDiarizedSpeaker(segments = [], absSec = 0) {
    if (!segments?.length) return null;
    const hit = segments.find((s) => absSec >= s.start - 0.15 && absSec <= s.end + 0.15);
    return hit?.speaker || null;
  }

  update({
    videoEl,
    speakerFocus = 'auto',
    segments = [],
    absTimeSec = 0,
    clipTimeSec = 0,
    hostLeftPan = -56,
    guestRightPan = 56,
    calibration = null,
    cropTightness = 'medium',
    transition = 'smooth-pan',
  }) {
    if (calibration) this.setPanOverrides(hostLeftPan, guestRightPan, calibration);

    let desired = 'speakerA';
    let targetZoom = cropTightness === 'tight' ? 1.18 : 1.05;

    if (speakerFocus === 'host-left' || speakerFocus === 'speaker-a') {
      desired = 'speakerA';
    } else if (speakerFocus === 'guest-right' || speakerFocus === 'speaker-b') {
      desired = 'speakerB';
    } else if (speakerFocus === 'wide-safe' || speakerFocus === 'center') {
      desired = 'centerWide';
      targetZoom = 1.0;
    } else {
      // AUTO: fuse AssemblyAI diarization timestamp + visual mouth-motion hysteresis
      const diarized = this.getDiarizedSpeaker(segments, absTimeSec);
      if (diarized === 'guest-right') {
        desired = 'speakerB';
      } else if (diarized === 'host-left') {
        desired = 'speakerA';
      } else {
        desired = this.activeSide;
      }

      if (this.uncertain && !diarized) {
        desired = 'centerWide';
        targetZoom = 1.0;
      }

      // Live mouth-motion refinement ONLY when video frames are running & speaker isn't strictly locked by diarization
      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && !diarized) {
        this.probeCtx.drawImage(videoEl, 0, 0, this.W, this.H);
        const frameData = this.probeCtx.getImageData(0, 0, this.W, this.H).data;
        if (this.prevFrame) {
          const eA = this._measureRoiMotion(this.prevFrame, frameData, this.faces.speakerA);
          const eB = this._measureRoiMotion(this.prevFrame, frameData, this.faces.speakerB);
          this.leftEnergy = this.leftEnergy * 0.8 + eA * 0.2;
          this.rightEnergy = this.rightEnergy * 0.8 + eB * 0.2;

          if (clipTimeSec - this.lastSwitchAt > 1.7) {
            if (this.leftEnergy > this.rightEnergy * 1.32) {
              this.activeSide = 'speakerA';
              this.lastSwitchAt = clipTimeSec;
            } else if (this.rightEnergy > this.leftEnergy * 1.32) {
              this.activeSide = 'speakerB';
              this.lastSwitchAt = clipTimeSec;
            }
          }
          desired = this.activeSide;
        }
        this.prevFrame = new Uint8ClampedArray(frameData);
      } else if (desired !== this.activeSide && clipTimeSec - this.lastSwitchAt > 0.7) {
        this.activeSide = desired;
        this.lastSwitchAt = clipTimeSec;
      }
    }

    const box =
      desired === 'speakerB'
        ? this.faces.speakerB
        : desired === 'centerWide'
        ? this.faces.centerWide
        : this.faces.speakerA;

    this.targetX = box.fx;
    this.targetY = box.fy;
    this.targetZoom = targetZoom;

    if (transition === 'hard-cut' || transition === 'flash-cut') {
      this.curX = this.targetX;
      this.curY = this.targetY;
      this.curZoom = this.targetZoom;
    } else {
      const alpha = transition === 'whip-pan' ? 0.34 : 0.16;
      this.curX += (this.targetX - this.curX) * alpha;
      this.curY += (this.targetY - this.curY) * alpha;
      this.curZoom += (this.targetZoom - this.curZoom) * alpha;
    }

    return {
      fx: this.curX,
      fy: this.curY,
      zoom: this.curZoom,
      activeSide: desired,
      uncertain: this.uncertain,
    };
  }
}

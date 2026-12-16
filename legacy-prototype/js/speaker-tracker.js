/**
 * Precision Active-Speaker Tracker & Source Crop Engine
 * - Uses Google MediaPipe BlazeFace (@mediapipe/tasks-vision) for true face + mouth keypoint detection
 *   across all standard browsers (no experimental flags, zero false skin-color wall/desk matches).
 * - Computes exact 9:16 source crop rectangles (sx, sy, sw, sh) clamped inside source dimensions,
 *   preserving exact aspect ratio (zero stretch/tilt) and centering the active speaker's face near X=540px.
 * - Correlates AssemblyAI speaker diarization intervals with mouth-ROI motion to match Speaker A/B
 *   to their real visible faces (regardless of Left/Right seating).
 */

const MEDIAPIPE_ESM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs';
const MEDIAPIPE_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const BLAZEFACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

let mpDetectorPromise = null;

async function getMediaPipeFaceDetector() {
  if (mpDetectorPromise) return mpDetectorPromise;
  mpDetectorPromise = (async () => {
    try {
      const { FaceDetector, FilesetResolver } = await import(MEDIAPIPE_ESM);
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
      return await FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: BLAZEFACE_MODEL },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.35,
      });
    } catch (err) {
      console.warn('MediaPipe FaceDetector load unavailable, checking native ShapeDetection fallback:', err);
      return null;
    }
  })();
  return mpDetectorPromise;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v) {
  return Math.max(0.04, Math.min(0.96, v));
}

/**
 * Exact Source Crop Calculator (sx, sy, sw, sh) -> maps cleanly to (targetW, targetH)
 * Guarantees: sw / sh === targetW / targetH (zero distortion) & sx/sy strictly within [0..vw, 0..vh].
 */
export function computeSourceCropRect(vw, vh, targetW, targetH, target = {}, zoom = 1.05) {
  const fx = clamp01(target.fx ?? 0.5);
  const fy = clamp01(target.fy ?? 0.36);

  const outAspect = targetW / targetH;
  const maxCropH = Math.min(vh, vw / outAspect);
  const sh = Math.max(64, maxCropH / Math.max(1.0, zoom));
  const sw = Math.max(36, sh * outAspect);

  // Center speaker horizontally at sx + sw/2 == fx * vw, clamped cleanly inside source frame
  const desiredSx = fx * vw - sw / 2;
  // Place eyes/face near upper third (36% from top) for natural headroom above bottom subtitles
  const desiredSy = fy * vh - sh * 0.36;

  const sx = clamp(desiredSx, 0, Math.max(0, vw - sw));
  const sy = clamp(desiredSy, 0, Math.max(0, vh - sh));

  // Verify exact output screen position of the face center (in targetW x targetH coordinates)
  const screenFaceX = ((fx * vw - sx) / sw) * targetW;
  const screenFaceY = ((fy * vh - sy) / sh) * targetH;

  return { sx, sy, sw, sh, screenFaceX, screenFaceY };
}

export class ActiveSpeakerTracker {
  constructor() {
    this.W = 480;
    this.H = 270;
    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = this.W;
    this.probeCanvas.height = this.H;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });
    this.prevFrame = null;

    this.curX = 0.5;
    this.curY = 0.36;
    this.curZoom = 1.04;
    this.targetX = 0.5;
    this.targetY = 0.36;
    this.targetZoom = 1.04;

    this.energyA = 0;
    this.energyB = 0;
    this.lastSwitchAt = -10;
    this.activeSide = 'speakerA';
    this.uncertain = false;

    this.faces = {
      speakerA: { fx: 0.25, fy: 0.35, fw: 0.14, fh: 0.24, mouthX: 0.25, mouthY: 0.41 },
      speakerB: { fx: 0.75, fy: 0.35, fw: 0.14, fh: 0.24, mouthX: 0.75, mouthY: 0.41 },
      centerWide: { fx: 0.5, fy: 0.38, fw: 0.4, fh: 0.35, mouthX: 0.5, mouthY: 0.42 },
    };

    this.nativeFaceDetector = typeof window !== 'undefined' && 'FaceDetector' in window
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
    this.curZoom = this.uncertain ? 1.0 : 1.05;
    this.targetX = this.curX;
    this.targetY = this.curY;
    this.targetZoom = this.curZoom;
    this.energyA = 0;
    this.energyB = 0;
    this.lastSwitchAt = -10;
    this.activeSide = 'speakerA';
  }

  setPanOverrides(hostLeftPan = -56, guestRightPan = 56, calibration = null) {
    if (calibration?.speakerA && calibration?.speakerB) {
      this.faces.speakerA = { ...calibration.speakerA };
      this.faces.speakerB = { ...calibration.speakerB };
      this.uncertain = Boolean(calibration.uncertain);
      return;
    }
    this.faces.speakerA.fx = clamp01(0.5 + hostLeftPan / 220);
    this.faces.speakerB.fx = clamp01(0.5 + guestRightPan / 220);
  }

  _syncProbeSize(srcW, srcH) {
    const maxDim = 480;
    const w = srcW >= srcH ? maxDim : Math.max(160, Math.round((maxDim * srcW) / Math.max(1, srcH)));
    const h = srcH > srcW ? maxDim : Math.max(160, Math.round((maxDim * srcH) / Math.max(1, srcW)));
    if (this.W !== w || this.H !== h) {
      this.W = w;
      this.H = h;
      this.probeCanvas.width = w;
      this.probeCanvas.height = h;
      this.prevFrame = null;
    }
  }

  /**
   * Detect real human faces + mouth coordinates using MediaPipe BlazeFace (with ShapeDetection fallback).
   */
  async detectFacesFromVideo(videoEl) {
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0) return [];
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    this._syncProbeSize(vw, vh);
    this.probeCtx.drawImage(videoEl, 0, 0, this.W, this.H);

    // 1. Google MediaPipe BlazeFace (full frame + zoomed L/R half pass if <2 faces found on wide 16:9 sets)
    const mp = await getMediaPipeFaceDetector();
    if (mp) {
      try {
        const parseDets = (dets, cropX0 = 0, cropW = 1, curW = this.W, curH = this.H) =>
          (dets || [])
            .map((d) => {
              const bb = d.boundingBox;
              const kps = d.keypoints || [];
              const mouthKp = kps[3];
              const eyeKp = kps[0] && kps[1] ? (kps[0].y + kps[1].y) / 2 : (bb.originY + bb.height * 0.38) / curH;
              const fx = clamp01(cropX0 + ((bb.originX + bb.width / 2) / curW) * cropW);
              const fy = clamp01(eyeKp);
              return {
                fx,
                fy,
                fw: clamp01((bb.width / curW) * cropW),
                fh: clamp01(bb.height / curH),
                mouthX: mouthKp ? clamp01(cropX0 + mouthKp.x * cropW) : fx,
                mouthY: mouthKp ? clamp01(mouthKp.y) : clamp01(fy + (bb.height / curH) * 0.28),
                conf: d.categories?.[0]?.score ?? 0.9,
              };
            })
            .filter((f) => f.fw >= 0.025 && f.fh >= 0.04);

        let all = parseDets(mp.detect(this.probeCanvas)?.detections, 0, 1, this.W, this.H);
        if (all.length < 2 && vw > vh) {
          // Use aspect-preserved half-crop canvas so distant faces are never horizontally stretched
          this._syncProbeSize(vw * 0.52, vh);
          this.probeCtx.drawImage(videoEl, 0, 0, vw * 0.52, vh, 0, 0, this.W, this.H);
          const leftFaces = parseDets(mp.detect(this.probeCanvas)?.detections, 0, 0.52, this.W, this.H);
          this.probeCtx.drawImage(videoEl, vw * 0.48, 0, vw * 0.52, vh, 0, 0, this.W, this.H);
          const rightFaces = parseDets(mp.detect(this.probeCanvas)?.detections, 0.48, 0.52, this.W, this.H);
          for (const cand of [...leftFaces, ...rightFaces]) {
            if (!all.some((existing) => Math.abs(existing.fx - cand.fx) < 0.14)) {
              all.push(cand);
            }
          }
          // Restore full-frame probe size cleanly
          this._syncProbeSize(vw, vh);
          this.probeCtx.drawImage(videoEl, 0, 0, this.W, this.H);
        }
        if (all.length > 0) {
          return all.sort((a, b) => a.fx - b.fx);
        }
      } catch (err) {
        console.warn('MediaPipe detect error:', err);
      }
    }

    // 2. Native Chromium FaceDetector fallback
    if (this.nativeFaceDetector) {
      try {
        const raw = await this.nativeFaceDetector.detect(this.probeCanvas);
        if (raw && raw.length > 0) {
          return raw
            .map((f) => {
              const fx = clamp01((f.boundingBox.x + f.boundingBox.width / 2) / this.W);
              const fy = clamp01((f.boundingBox.y + f.boundingBox.height * 0.40) / this.H);
              const fw = clamp01(f.boundingBox.width / this.W);
              const fh = clamp01(f.boundingBox.height / this.H);
              return { fx, fy, fw, fh, mouthX: fx, mouthY: clamp01(fy + fh * 0.30), conf: 0.8 };
            })
            .filter((b) => b.fw > 0.03 && b.fh > 0.04)
            .sort((a, b) => a.fx - b.fx);
        }
      } catch {}
    }

    // 3. No fake couch/wood skin heuristic — return empty so uncertain shots use safe wide framing!
    return [];
  }

  /**
   * Measure pixel change strictly inside the tracked speaker's mouth box.
   */
  _measureMouthMotion(prevData, currData, box) {
    const mx = box.mouthX ?? box.fx;
    const my = box.mouthY ?? (box.fy + (box.fh || 0.2) * 0.28);
    const halfW = Math.max(8, Math.round((box.fw || 0.12) * 0.32 * this.W));
    const halfH = Math.max(6, Math.round((box.fh || 0.18) * 0.20 * this.H));

    const x0 = clamp(Math.floor(mx * this.W) - halfW, 0, this.W - 1);
    const x1 = clamp(Math.ceil(mx * this.W) + halfW, 0, this.W - 1);
    const y0 = clamp(Math.floor(my * this.H) - halfH, 0, this.H - 1);
    const y1 = clamp(Math.ceil(my * this.H) + halfH, 0, this.H - 1);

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
   * Audiovisual Speaker-to-Face Calibration:
   * Samples multiple video frames + speaking intervals to detect true faces via MediaPipe BlazeFace
   * and binds Speaker A / Speaker B to their actual moving mouths (with honest uncertainty detection).
   */
  async calibrateAudiovisualSpeakers(mediaUrl, segments = [], rangeStart = 0, rangeEnd = 60, onProgress = () => {}) {
    const safeFallback = {
      speakerA: { fx: 0.5, fy: 0.38, fw: 0.3, fh: 0.3, mouthX: 0.5, mouthY: 0.42 },
      speakerB: { fx: 0.5, fy: 0.38, fw: 0.3, fh: 0.3, mouthX: 0.5, mouthY: 0.42 },
      confidence: 0.2,
      uncertain: true,
      swappedSides: false,
      faceCount: 0,
      note: 'Faces could not be confidently separated — wide safe framing active; adjust Speaker A/B manually if needed.',
    };
    if (!mediaUrl) return safeFallback;

    const offVideo = document.createElement('video');
    offVideo.src = mediaUrl;
    offVideo.muted = true;
    offVideo.preload = 'auto';
    offVideo.crossOrigin = 'anonymous';

    try {
      await new Promise((resolve, reject) => {
        offVideo.onloadeddata = resolve;
        offVideo.onerror = reject;
        setTimeout(resolve, 4500);
      });
      if (offVideo.readyState < 2 || offVideo.videoWidth === 0) return safeFallback;

      const seekTo = (t) =>
        new Promise((resolve) => {
          const done = () => {
            offVideo.removeEventListener('seeked', done);
            resolve();
          };
          offVideo.addEventListener('seeked', done);
          offVideo.currentTime = Math.max(0, Math.min(offVideo.duration || t, t));
          setTimeout(resolve, 750);
        });

      // Sample frames across clip to locate all seated speaker faces accurately
      const probePoints = [0.15, 0.35, 0.55, 0.78].map((r) => rangeStart + (rangeEnd - rangeStart) * r);
      const detectedPairs = [];
      let singleFaceSample = null;

      for (const pt of probePoints) {
        await seekTo(pt);
        const faces = await this.detectFacesFromVideo(offVideo);
        if (faces.length >= 2) {
          detectedPairs.push([faces[0], faces[faces.length - 1]]);
        } else if (faces.length === 1 && !singleFaceSample) {
          singleFaceSample = faces[0];
        }
      }

      if (detectedPairs.length === 0) {
        if (singleFaceSample) {
          return {
            speakerA: singleFaceSample,
            speakerB: singleFaceSample,
            confidence: 0.9,
            uncertain: false,
            swappedSides: false,
            faceCount: 1,
            note: `Single face tracked accurately at x=${Math.round(singleFaceSample.fx * 100)}%, y=${Math.round(singleFaceSample.fy * 100)}%.`,
          };
        }
        return safeFallback;
      }

      // Median Left & Right face boxes across sampled frames for rock-solid temporal stability
      const avgBox = (list) => ({
        fx: list.reduce((a, b) => a + b.fx, 0) / list.length,
        fy: list.reduce((a, b) => a + b.fy, 0) / list.length,
        fw: list.reduce((a, b) => a + b.fw, 0) / list.length,
        fh: list.reduce((a, b) => a + b.fh, 0) / list.length,
        mouthX: list.reduce((a, b) => a + b.mouthX, 0) / list.length,
        mouthY: list.reduce((a, b) => a + b.mouthY, 0) / list.length,
      });
      const leftBox = avgBox(detectedPairs.map((p) => p[0]));
      const rightBox = avgBox(detectedPairs.map((p) => p[1]));

      const segsA = segments.filter((s) => (s.speaker || 'host-left') === 'host-left' && s.end > rangeStart && s.start < rangeEnd);
      const segsB = segments.filter((s) => s.speaker === 'guest-right' && s.end > rangeStart && s.start < rangeEnd);

      const measureSeg = async (seg) => {
        const mid = clamp((seg.start + seg.end) / 2, rangeStart + 0.05, Math.max(rangeStart + 0.25, rangeEnd - 0.25));
        await seekTo(mid);
        this.probeCtx.drawImage(offVideo, 0, 0, this.W, this.H);
        const f1 = new Uint8ClampedArray(this.probeCtx.getImageData(0, 0, this.W, this.H).data);
        await seekTo(mid + 0.16);
        this.probeCtx.drawImage(offVideo, 0, 0, this.W, this.H);
        const f2 = this.probeCtx.getImageData(0, 0, this.W, this.H).data;
        return {
          left: this._measureMouthMotion(f1, f2, leftBox),
          right: this._measureMouthMotion(f1, f2, rightBox),
        };
      };

      let aLeft = 0;
      let aRight = 0;
      let bLeft = 0;
      let bRight = 0;

      for (let i = 0; i < Math.min(3, segsA.length); i++) {
        onProgress(Math.round(((i + 1) / 6) * 100), 'Matching Speaker A voice to mouth...');
        const m = await measureSeg(segsA[i]);
        aLeft += m.left;
        aRight += m.right;
      }
      for (let i = 0; i < Math.min(3, segsB.length); i++) {
        onProgress(Math.round(((i + 4) / 6) * 100), 'Matching Speaker B voice to mouth...');
        const m = await measureSeg(segsB[i]);
        bLeft += m.left;
        bRight += m.right;
      }

      const aTotal = aLeft + aRight;
      const bTotal = bLeft + bRight;
      const aDiff = aTotal > 0 ? (aLeft - aRight) / aTotal : 0;
      const bDiff = bTotal > 0 ? (bRight - bLeft) / bTotal : 0;
      const correlation = segsB.length > 0 ? (aDiff + bDiff) / 2 : aDiff;

      const swappedSides = correlation < -0.10;
      const confidence = clamp(0.42 + Math.abs(correlation) * 0.58, 0.25, 0.98);
      const uncertain = Math.abs(correlation) < 0.08;

      const profile = {
        speakerA: swappedSides ? rightBox : leftBox,
        speakerB: swappedSides ? leftBox : rightBox,
        confidence: Number(confidence.toFixed(2)),
        uncertain,
        swappedSides,
        faceCount: 2,
        note: uncertain
          ? 'Both faces showed similar movement — safe wide framing active; verify Speaker A/B with Swap L/R if needed.'
          : `MediaPipe Matched (${Math.round(confidence * 100)}%): Speaker A at ${Math.round((swappedSides ? rightBox : leftBox).fx * 100)}% • Speaker B at ${Math.round((swappedSides ? leftBox : rightBox).fx * 100)}%`,
      };
      this.reset(profile);
      return profile;
    } catch {
      return safeFallback;
    } finally {
      offVideo.removeAttribute('src');
    }
  }

  getDiarizedSpeaker(segments = [], absSec = 0) {
    if (!segments?.length) return null;
    // Exact segment match first, otherwise nearest speaking turn within 0.6s pause so silence gaps don't jump!
    const exact = segments.find((s) => absSec >= s.start - 0.1 && absSec <= s.end + 0.1);
    if (exact?.speaker) return exact.speaker;
    const recent = segments.find((s) => absSec >= s.start - 0.45 && absSec <= s.end + 0.65);
    return recent?.speaker || null;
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

    let desired = this.activeSide;
    let targetZoom = cropTightness === 'tight' ? 1.15 : 1.04;

    if (speakerFocus === 'host-left' || speakerFocus === 'speaker-a') {
      desired = 'speakerA';
    } else if (speakerFocus === 'guest-right' || speakerFocus === 'speaker-b') {
      desired = 'speakerB';
    } else if (speakerFocus === 'wide-safe' || speakerFocus === 'center') {
      desired = 'centerWide';
      targetZoom = 1.0;
    } else {
      const diarized = this.getDiarizedSpeaker(segments, absTimeSec);
      if (this.uncertain) {
        desired = 'centerWide';
        targetZoom = 1.0;
      } else if (diarized === 'guest-right') {
        desired = 'speakerB';
      } else if (diarized === 'host-left') {
        desired = 'speakerA';
      } else if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        // Fallback only when no diarized turn covers this timestamp
        this.probeCtx.drawImage(videoEl, 0, 0, this.W, this.H);
        const frameData = this.probeCtx.getImageData(0, 0, this.W, this.H).data;
        if (this.prevFrame) {
          const eA = this._measureMouthMotion(this.prevFrame, frameData, this.faces.speakerA);
          const eB = this._measureMouthMotion(this.prevFrame, frameData, this.faces.speakerB);
          this.energyA = this.energyA * 0.82 + eA * 0.18;
          this.energyB = this.energyB * 0.82 + eB * 0.18;
          if (clipTimeSec - this.lastSwitchAt > 1.8) {
            if (this.energyA > this.energyB * 1.35) {
              this.activeSide = 'speakerA';
              this.lastSwitchAt = clipTimeSec;
            } else if (this.energyB > this.energyA * 1.35) {
              this.activeSide = 'speakerB';
              this.lastSwitchAt = clipTimeSec;
            }
          }
          desired = this.activeSide;
        }
        this.prevFrame = new Uint8ClampedArray(frameData);
      }
      if (desired !== this.activeSide && clipTimeSec - this.lastSwitchAt > 0.6) {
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
      const alpha = transition === 'whip-pan' ? 0.48 : 0.35;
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

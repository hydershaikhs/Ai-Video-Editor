/**
 * Real Face-Box & Active-Speaker Tracker for 16:9 Two-Person Podcasts
 * - Uses native Chromium FaceDetector API (when available) to locate exact Left & Right speaker faces
 *   so heads/eyes are never cut off and speakers stay dead-center in 9:16!
 * - Falls back to upper-frame mouth/head motion energy differential when FaceDetector is unavailable.
 */

export class ActiveSpeakerTracker {
  constructor() {
    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = 192;
    this.probeCanvas.height = 108;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });
    this.prevFrame = null;
    this.currentPanX = 0;
    this.targetPanX = 0;
    this.leftEnergy = 0;
    this.rightEnergy = 0;
    this.lastSwitchAt = 0;
    this.lastFaceCheckAt = -1;
    this.activeSide = 'left';
    this.detectedHostPan = null;
    this.detectedGuestPan = null;
    this.faceDetector = typeof window !== 'undefined' && 'FaceDetector' in window
      ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 4 })
      : null;
  }

  reset(initialPan = 0) {
    this.prevFrame = null;
    this.currentPanX = initialPan;
    this.targetPanX = initialPan;
    this.leftEnergy = 0;
    this.rightEnergy = 0;
    this.lastSwitchAt = 0;
    this.lastFaceCheckAt = -1;
  }

  /**
   * Detect two speaker horizontal centers (-100% left .. +100% right) from current video frame.
   */
  async calibrateFacesFromVideo(videoEl) {
    if (!this.faceDetector || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0) {
      return null;
    }
    try {
      this.probeCtx.drawImage(videoEl, 0, 0, 192, 108);
      const faces = await this.faceDetector.detect(this.probeCanvas);
      if (!faces || faces.length === 0) return null;

      // Convert face bounding box centers into -100..+100 pan offset
      const centers = faces
        .map((f) => {
          const cx = f.boundingBox.x + f.boundingBox.width / 2;
          return Math.round(((cx / 192) - 0.5) * 200);
        })
        .sort((a, b) => a - b);

      if (centers.length >= 2) {
        this.detectedHostPan = Math.max(-90, Math.min(-10, centers[0]));
        this.detectedGuestPan = Math.min(90, Math.max(10, centers[centers.length - 1]));
        return { hostLeftPan: this.detectedHostPan, guestRightPan: this.detectedGuestPan, count: centers.length };
      }
      return { hostLeftPan: centers[0], guestRightPan: centers[0], count: 1 };
    } catch {
      return null;
    }
  }

  update({
    videoEl,
    speakerFocus = 'auto',
    hostLeftPan = -56,
    guestRightPan = 56,
    clipTimeSec = 0,
    transition = 'smooth',
  }) {
    const effectiveHostPan = this.detectedHostPan ?? hostLeftPan;
    const effectiveGuestPan = this.detectedGuestPan ?? guestRightPan;

    if (speakerFocus === 'host-left') {
      this.targetPanX = hostLeftPan;
      this.activeSide = 'left';
    } else if (speakerFocus === 'guest-right') {
      this.targetPanX = guestRightPan;
      this.activeSide = 'right';
    } else if (speakerFocus === 'center') {
      this.targetPanX = 0;
      this.activeSide = 'center';
    } else if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      // Periodically refine face boxes if FaceDetector is available (every ~1.5s)
      if (this.faceDetector && Math.abs(clipTimeSec - this.lastFaceCheckAt) > 1.5) {
        this.lastFaceCheckAt = clipTimeSec;
        this.calibrateFacesFromVideo(videoEl);
      }

      // Compute L/R mouth & upper-body motion energy
      this.probeCtx.drawImage(videoEl, 0, 0, 192, 108);
      const data = this.probeCtx.getImageData(0, 0, 192, 108).data;

      if (this.prevFrame) {
        let lSum = 0;
        let rSum = 0;
        for (let y = 12; y < 86; y += 2) {
          for (let x = 8; x < 184; x += 2) {
            const idx = (y * 192 + x) * 4;
            const diff =
              Math.abs(data[idx] - this.prevFrame[idx]) +
              Math.abs(data[idx + 1] - this.prevFrame[idx + 1]) +
              Math.abs(data[idx + 2] - this.prevFrame[idx + 2]);
            if (x < 92) lSum += diff;
            else if (x > 100) rSum += diff;
          }
        }
        this.leftEnergy = this.leftEnergy * 0.78 + lSum * 0.22;
        this.rightEnergy = this.rightEnergy * 0.78 + rSum * 0.22;

        if (clipTimeSec - this.lastSwitchAt > 1.8 || this.lastSwitchAt === 0) {
          if (this.leftEnergy > this.rightEnergy * 1.25 && this.activeSide !== 'left') {
            this.activeSide = 'left';
            this.targetPanX = effectiveHostPan;
            this.lastSwitchAt = clipTimeSec;
          } else if (this.rightEnergy > this.leftEnergy * 1.25 && this.activeSide !== 'right') {
            this.activeSide = 'right';
            this.targetPanX = effectiveGuestPan;
            this.lastSwitchAt = clipTimeSec;
          }
        }
      }
      this.prevFrame = new Uint8ClampedArray(data);
    }

    if (transition === 'hard-cut') {
      this.currentPanX = this.targetPanX;
    } else {
      this.currentPanX += (this.targetPanX - this.currentPanX) * 0.22;
    }

    return this.currentPanX;
  }
}

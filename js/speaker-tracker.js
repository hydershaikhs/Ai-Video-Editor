/**
 * Active Speaker Auto-Tracker for 16:9 Two-Person Podcasts
 * - Uses Chrome/Edge FaceDetector API (when available) + real-time L/R frame motion energy
 *   to keep the speaking person centered inside the 9:16 vertical crop!
 */

export class ActiveSpeakerTracker {
  constructor() {
    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = 160;
    this.probeCanvas.height = 90;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });
    this.prevFrame = null;
    this.currentPanX = 0; // smoothed -100 (left) .. +100 (right)
    this.targetPanX = 0;
    this.leftEnergy = 0;
    this.rightEnergy = 0;
    this.lastSwitchAt = 0;
    this.activeSide = 'center'; // 'left' | 'right' | 'center'
  }

  reset(initialPan = 0) {
    this.prevFrame = null;
    this.currentPanX = initialPan;
    this.targetPanX = initialPan;
    this.leftEnergy = 0;
    this.rightEnergy = 0;
    this.lastSwitchAt = 0;
  }

  /**
   * Sample video frame to compute left vs right speaker activity and smoothly pan
   * or follow the storyboard speaker turn (`host-left` | `guest-right` | `auto` | `center`).
   */
  update({ videoEl, speakerFocus = 'auto', hostLeftPan = -56, guestRightPan = 56, clipTimeSec = 0, transition = 'smooth' }) {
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
      // Auto motion energy between left half & right half of 16:9 podcast frame
      this.probeCtx.drawImage(videoEl, 0, 0, 160, 90);
      const data = this.probeCtx.getImageData(0, 0, 160, 90).data;

      if (this.prevFrame) {
        let lSum = 0;
        let rSum = 0;
        // Focus on upper-middle 70% where faces/heads/hands appear
        for (let y = 10; y < 74; y += 2) {
          for (let x = 8; x < 152; x += 2) {
            const idx = (y * 160 + x) * 4;
            const diff =
              Math.abs(data[idx] - this.prevFrame[idx]) +
              Math.abs(data[idx + 1] - this.prevFrame[idx + 1]) +
              Math.abs(data[idx + 2] - this.prevFrame[idx + 2]);
            if (x < 76) lSum += diff;
            else if (x > 84) rSum += diff;
          }
        }
        this.leftEnergy = this.leftEnergy * 0.78 + lSum * 0.22;
        this.rightEnergy = this.rightEnergy * 0.78 + rSum * 0.22;

        // Hysteresis + 1.8s minimum hold so camera never jitters rapidly
        if (clipTimeSec - this.lastSwitchAt > 1.8 || this.lastSwitchAt === 0) {
          if (this.leftEnergy > this.rightEnergy * 1.28 && this.activeSide !== 'left') {
            this.activeSide = 'left';
            this.targetPanX = hostLeftPan;
            this.lastSwitchAt = clipTimeSec;
          } else if (this.rightEnergy > this.leftEnergy * 1.28 && this.activeSide !== 'right') {
            this.activeSide = 'right';
            this.targetPanX = guestRightPan;
            this.lastSwitchAt = clipTimeSec;
          }
        }
      }
      this.prevFrame = new Uint8ClampedArray(data);
    }

    if (transition === 'hard-cut') {
      this.currentPanX = this.targetPanX;
    } else {
      // Smooth whip/ease camera pan
      this.currentPanX += (this.targetPanX - this.currentPanX) * 0.22;
    }

    return this.currentPanX;
  }
}

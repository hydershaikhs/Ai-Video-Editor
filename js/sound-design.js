/**
 * Procedural WebAudio Cinema Sound Design Engine
 * Triggers exact word-synced SFX cues (`sfxCues[]`) & beat transitions
 * in both Live Preview and Zero-Watermark Export.
 */

export class CinemaSoundEngine {
  constructor() {
    this.firedKeys = new Set();
  }

  reset() {
    this.firedKeys.clear();
  }

  triggerSfxCues(audioCtx, destNode, reelId, sfxCues = [], clipTimeSec, sfxVolume = 0.45) {
    if (!audioCtx || !sfxCues.length || sfxVolume <= 0.01) return;
    sfxCues.forEach((cue, idx) => {
      if (!cue || !cue.type || cue.type === 'none') return;
      const diff = clipTimeSec - cue.at;
      if (diff >= 0 && diff <= 0.22) {
        const key = `${reelId}_c${idx}_${cue.at}`;
        if (!this.firedKeys.has(key)) {
          this.firedKeys.add(key);
          this.playSfx(audioCtx, destNode, cue.type, sfxVolume);
        }
      }
    });
  }

  triggerIfBeatEntered(audioCtx, destNode, reelId, sceneIdx, scene, clipTimeSec, sfxVolume = 0.45) {
    if (!audioCtx || !scene || !scene.sfx || scene.sfx === 'none' || sfxVolume <= 0.01) return;
    const elapsed = clipTimeSec - scene.startOffset;
    if (elapsed < 0 || elapsed > 0.22) return;

    const key = `${reelId}_s${sceneIdx}`;
    if (this.firedKeys.has(key)) return;
    this.firedKeys.add(key);
    this.playSfx(audioCtx, destNode, scene.sfx, sfxVolume);
  }

  playSfx(ctx, destNode, type, volume = 0.45) {
    const now = ctx.currentTime;
    const out = destNode || ctx.destination;

    if (type === 'subtle-whoosh' || type === 'whoosh') {
      this._playWhoosh(ctx, out, now, 0.32, volume * 0.45);
    } else if (type === 'impact-hit' || type === 'bass-drop') {
      this._playImpact(ctx, out, now, volume * 0.65);
    } else if (type === 'soft-pop' || type === 'pop-click') {
      this._playPop(ctx, out, now, volume * 0.4);
    } else if (type === 'camera-shutter') {
      this._playPop(ctx, out, now, volume * 0.35);
      this._playWhoosh(ctx, out, now + 0.04, 0.14, volume * 0.28);
    } else if (type === 'riser') {
      this._playWhoosh(ctx, out, now, 0.55, volume * 0.4, true);
    }
  }

  _playWhoosh(ctx, out, now, dur, vol, rising = false) {
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(rising ? 240 : 1200, now);
    filter.frequency.exponentialRampToValueAtTime(rising ? 2200 : 280, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    noise.start(now);
    noise.stop(now + dur);
  }

  _playImpact(ctx, out, now, vol) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.36);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  _playPop(ctx, out, now, vol) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.06);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }
}

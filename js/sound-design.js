/**
 * 3-Bus Cinema Sound Design & Background Music Engine
 * - Bus 1: Original Podcast Speech
 * - Bus 2: Procedural SFX (Whoosh, Camera Shutter, Soft Pop, Riser, Impact Hit)
 * - Bus 3: Subtle Emotional Ambient Music Bed (Original WebAudio synthesis, 100% royalty-free)
 */

export class CinemaSoundEngine {
  constructor() {
    this.firedKeys = new Set();
  }

  reset() {
    this.firedKeys.clear();
  }

  triggerSfxCues(audioCtx, destNode, reelId, sfxCues = [], clipTimeSec, sfxVolume = 0.4) {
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

  triggerIfBeatEntered(audioCtx, destNode, reelId, sceneIdx, scene, clipTimeSec, sfxVolume = 0.4) {
    if (!audioCtx || !scene || !scene.sfx || scene.sfx === 'none' || sfxVolume <= 0.01) return;
    const elapsed = clipTimeSec - scene.startOffset;
    if (elapsed < 0 || elapsed > 0.22) return;

    const key = `${reelId}_s${sceneIdx}`;
    if (this.firedKeys.has(key)) return;
    this.firedKeys.add(key);
    this.playSfx(audioCtx, destNode, scene.sfx, sfxVolume);
  }

  /**
   * Creates a subtle, warm, non-distracting ambient cinema pad for background music mixing.
   */
  startBackgroundMusic(ctx, destNode, volume = 0.1, mood = 'editorial') {
    if (!ctx || volume <= 0.005) return { setVolume: () => {}, stop: () => {} };
    const out = destNode || ctx.destination;
    const master = ctx.createGain();
    master.gain.value = volume * 0.22;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.connect(master);
    master.connect(out);

    const chords =
      mood === 'emotional'
        ? [110, 130.81, 164.81, 220] // Am warm
        : [98.0, 146.83, 196.0, 246.94]; // Gmaj9 documentary

    const oscs = chords.map((freq) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0.14;
      o.connect(g);
      g.connect(filter);
      o.start();
      return o;
    });

    return {
      setVolume: (v) => {
        master.gain.setTargetAtTime(Math.max(0, v) * 0.22, ctx.currentTime, 0.05);
      },
      stop: () => {
        oscs.forEach((o) => {
          try {
            o.stop();
          } catch {}
        });
      },
    };
  }

  playSfx(ctx, destNode, type, volume = 0.4) {
    const now = ctx.currentTime;
    const out = destNode || ctx.destination;

    if (type === 'subtle-whoosh' || type === 'whoosh') {
      this._playWhoosh(ctx, out, now, 0.32, volume * 0.42);
    } else if (type === 'impact-hit' || type === 'bass-drop') {
      this._playImpact(ctx, out, now, volume * 0.6);
    } else if (type === 'soft-pop' || type === 'pop-click') {
      this._playPop(ctx, out, now, volume * 0.38);
    } else if (type === 'camera-shutter') {
      this._playPop(ctx, out, now, volume * 0.32);
      this._playWhoosh(ctx, out, now + 0.04, 0.14, volume * 0.26);
    } else if (type === 'riser') {
      this._playWhoosh(ctx, out, now, 0.55, volume * 0.36, true);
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

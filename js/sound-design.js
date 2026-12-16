/**
 * 3-Bus Professional Cinema Sound Design & Limiter Engine
 * - Bus 1: Original Podcast Dialogue (always clear & dominant)
 * - Bus 2: Procedural Editorial SFX (Whoosh, Camera Shutter, Soft Pop, Riser, Impact Hit)
 * - Bus 3: Subtle Breathing Ambient Music Bed (warm filtered pad with slow movement, ~ -18dB)
 */

export class CinemaSoundEngine {
  constructor() {
    this.firedKeys = new Set();
  }

  reset() {
    this.firedKeys.clear();
  }

  /**
   * Create a soft-knee master compressor/limiter so mixed dialogue + SFX + music never clips.
   */
  createMasterBus(ctx, destination) {
    const out = destination || ctx.destination;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -3;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.15;
    comp.connect(out);
    return comp;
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

  startBackgroundMusic(ctx, destNode, volume = 0.12, mood = 'editorial') {
    if (!ctx || volume <= 0.005 || mood === 'none') return { setVolume: () => {}, stop: () => {} };
    const out = destNode || ctx.destination;
    const master = ctx.createGain();
    master.gain.value = volume * 0.18;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = mood === 'tense' ? 520 : 380;
    filter.Q.value = 0.9;
    filter.connect(master);
    master.connect(out);

    // Subtle LFO filter sweep so pad breathes naturally instead of droning statically
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.18;
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const chords =
      mood === 'emotional'
        ? [110, 130.81, 164.81, 196.0] // Am7 warm
        : mood === 'tense'
        ? [92.5, 138.59, 146.83, 220] // Dark suspense
        : [98.0, 146.83, 196.0, 246.94]; // Gmaj9 documentary

    const oscs = chords.map((freq, idx) => {
      const o = ctx.createOscillator();
      o.type = idx % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.value = freq;
      o.detune.value = idx % 2 === 0 ? -4 : 4;
      const g = ctx.createGain();
      g.gain.value = 0.11;
      o.connect(g);
      g.connect(filter);
      o.start();
      return o;
    });

    return {
      setVolume: (v) => {
        master.gain.setTargetAtTime(Math.max(0, v) * 0.18, ctx.currentTime, 0.06);
      },
      stop: () => {
        try { lfo.stop(); } catch {}
        oscs.forEach((o) => {
          try { o.stop(); } catch {}
        });
      },
    };
  }

  playSfx(ctx, destNode, type, volume = 0.4) {
    const now = ctx.currentTime;
    const out = destNode || ctx.destination;

    if (type === 'subtle-whoosh' || type === 'whoosh') {
      this._playWhoosh(ctx, out, now, 0.28, volume * 0.34);
    } else if (type === 'impact-hit' || type === 'bass-drop') {
      this._playImpact(ctx, out, now, volume * 0.48);
    } else if (type === 'soft-pop' || type === 'pop-click') {
      this._playPop(ctx, out, now, volume * 0.32);
    } else if (type === 'camera-shutter') {
      this._playPop(ctx, out, now, volume * 0.26);
      this._playWhoosh(ctx, out, now + 0.03, 0.12, volume * 0.22);
    } else if (type === 'riser') {
      this._playWhoosh(ctx, out, now, 0.55, volume * 0.32, true);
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
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(rising ? 220 : 1400, now);
    filter.frequency.exponentialRampToValueAtTime(rising ? 2400 : 260, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + dur * 0.3);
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
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.32);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  _playPop(ctx, out, now, vol) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.055);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.09);
  }
}

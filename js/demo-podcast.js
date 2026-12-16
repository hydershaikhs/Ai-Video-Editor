/**
 * Built-in Podcast Studio Demo Generator
 * Lets the user test the full pipeline (7 viral reels, animated motion graphics,
 * storyboard editing, and zero-watermark video export) in 1 click without needing
 * a 3-hour file or paid API key first.
 */

import { interpolateWords } from './audio-processor.js';

export const DEMO_PODCAST_TITLE = 'Founder Secrets & Viral Growth — Episode #142 (3-Hr Simulation)';
export const DEMO_PODCAST_DURATION = 10800; // 3 hours simulated timeline

export function getDemoTranscriptSegments() {
  const rawEntries = [
    {
      start: 42,
      end: 78,
      text: "Stop posting boring podcast clips! The biggest mistake creators make is starting with 'Hi guys welcome back'. Nobody cares until you open a curiosity loop in the first two seconds. Watch what happened when we flipped our intro: retention jumped 340 percent overnight.",
    },
    {
      start: 740,
      end: 782,
      text: "Here is the secret nobody tells you about the algorithm: it does not push high production quality, it pushes unresolved tension. If the viewer's brain asks 'wait how did that happen?' in second three, they physically cannot scroll past your reel.",
    },
    {
      start: 2150,
      end: 2196,
      text: "Most editors think motion graphics are just fancy transitions. Wrong! Motion graphics exist to reset human attention every four seconds. Every zoom punch, every kinetic text pop, and every sound hit is a micro-hook keeping dopamine alive.",
    },
    {
      start: 4320,
      end: 4364,
      text: "We lost fifty thousand dollars in ninety days because we scaled ads before fixing our hook. The truth is your first three seconds decide ninety percent of your views. Fix the hook, and even a phone recording beats a cinema camera.",
    },
    {
      start: 6480,
      end: 6525,
      text: "Why do 99 percent of three-hour podcasts die with two hundred views? Because editors cut random funny moments instead of emotional spikes. A real viral clip needs three beats: shock, tension, and a contrarian payoff.",
    },
    {
      start: 8510,
      end: 8556,
      text: "Imagine editing six viral reels from a three-hour podcast in four minutes without paying monthly watermark subscriptions. When AI builds the storyboard and kinetic captions automatically, one editor can run an entire media agency.",
    },
    {
      start: 9920,
      end: 9962,
      text: "Never end a reel with 'follow for more'. Instead, loop your final sentence straight back into your opening hook so viewers watch twice by accident. That single trick doubled our average watch time.",
    },
  ];

  return rawEntries.map((item) => ({
    start: item.start,
    end: item.end,
    text: item.text,
    words: interpolateWords(item.text, item.start, item.end),
  }));
}

/**
 * Generates an ambient synthesized stereo podcast studio audio track (WebAudio)
 * for demo playback & export when no video file is loaded yet.
 */
export function createDemoAudioStream(ctx) {
  const dest = ctx.createMediaStreamDestination();
  const master = ctx.createGain();
  master.gain.value = 0.14;
  master.connect(dest);
  master.connect(ctx.destination);

  // Subtle warm studio pad chord
  const freqs = [110, 164.81, 220, 277.18];
  const oscs = freqs.map((f) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = 0.08;
    o.connect(g);
    g.connect(master);
    o.start();
    return o;
  });

  return {
    stream: dest.stream,
    stop: () => {
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {}
      });
    },
  };
}

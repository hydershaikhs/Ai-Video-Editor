/**
 * Realistic 5-Clip Podcast Studio Demo (Raj Shamani / DOAC Pacing)
 * Represents a 2h 45m podcast analyzed into 5 crisp 22-28s clips:
 * Curiosity Hook, Problem Solver, Humor/Relatable, Contrarian Truth, Deep Payoff.
 */

import { interpolateWords } from './audio-processor.js';

export const DEMO_PODCAST_TITLE = 'Founder & Creator Mindset Podcast — Ep. 142 (2h 45m Demo)';
export const DEMO_PODCAST_DURATION = 9900; // 2h 45m timeline

export function getDemoTranscriptSegments() {
  const entries = [
    {
      start: 118,
      end: 143,
      text: "Stop blaming the algorithm for low views. The real problem is your first two seconds feel like a boring lecture. When you start right inside the tension, people physically cannot scroll away.",
    },
    {
      start: 1420,
      end: 1446,
      text: "How do top 1% creators stay consistent when nobody is watching? They follow the 90-day boring rule: fix one small bottleneck every single morning instead of chasing shiny new shortcuts.",
    },
    {
      start: 3890,
      end: 3914,
      text: "Bro I literally spent forty thousand rupees on a fancy cinema camera and got 180 views. Then my friend shot a 24-second truth bomb on a cracked phone and hit two million overnight. That hurt my ego so bad!",
    },
    {
      start: 6210,
      end: 6236,
      text: "Nobody tells you this secret about money and careers: working hard in the wrong room only makes you tired faster. One right conversation can save you five years of silent struggle.",
    },
    {
      start: 8450,
      end: 8475,
      text: "Why do most three-hour podcasts never go viral? Because editors put flashy graphics on every second. Real luxury editing knows when to stay invisible so the story hits harder.",
    },
  ];

  return entries.map((item) => ({
    start: item.start,
    end: item.end,
    text: item.text,
    words: interpolateWords(item.text, item.start, item.end),
  }));
}

export function createDemoAudioStream(ctx) {
  const dest = ctx.createMediaStreamDestination();
  const master = ctx.createGain();
  master.gain.value = 0.08;
  master.connect(dest);
  master.connect(ctx.destination);

  const freqs = [98.0, 146.83, 196.0];
  const oscs = freqs.map((f) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = 0.06;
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

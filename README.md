# AI VIDEO EDITOR — Single-Speaker Podcast Reels Studio

A **free, zero-watermark, Black & Blue** studio that converts 1–3 hour 16:9 two-speaker podcasts into **5 ready-made 20–32s vertical Reels** using editorial psychology, single-speaker centering, Pexels B-roll cutaways, After-Effects style motion sequences, sound design, and word-by-word highlighted subtitles.

## Core Pipeline
1. **Full Podcast Analysis (`openai/gpt-oss-120b` / Gemini / Local):** Understands episode tone and selects 5 distinct viral moments spread across the entire episode.
2. **Strict Single-Speaker 9:16 Centering:** Displays ONLY the person speaking (centered dead-on in 9:16), alternating between medium chest-up and tight close-up punch-ins, switching cleanly when the second speaker talks.
3. **Script-Driven Storyboarding:** Places Pexels B-roll cutaways (`api/pexels.mjs` + `js/broll-engine.js`), iOS viewer frames, dotted-grid masked speaker bullets, and curved milestone kinetic beats ONLY where the script calls for them.
4. **Word-by-Word Editorial Subtitles:** Highlights only key emotional/power words with serif italics & color contrast — zero boxy AI clutter.
5. **Cinema SFX & Zero-Watermark Export:** Synthesized Whoosh, Camera Shutter, Pop, Riser & Bass Impact synced to cuts.

## Optional Vercel Environment Variables
- `GROQ_API_KEY` — Auto speech-to-text + `openai/gpt-oss-120b` storyboarding
- `PEXELS_API_KEY` — Real portrait HD B-roll cutaways from Pexels
- `GEMINI_API_KEY` — Optional Gemini 2.5 Flash analyzer

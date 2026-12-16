# AI VIDEO EDITOR — Podcast-to-Reels Studio

A **Hybrid Rendering + Cloud-First AI** podcast editing studio built for **Vercel** and **1–3 hour podcasts** in English, Hindi, Urdu, Roman Urdu, and Hinglish.

## Architecture Decisions & Trade-Offs
- **Frontend & Cloud AI Orchestration (Vercel):** `index.html`, `js/*.js`, and Node.js serverless proxies (`api/transcribe.mjs`, `api/analyze.mjs`, `api/pexels.mjs`, `api/render-job.mjs`, `api/status.mjs`). Zero multi-GB video uploads hit Vercel (`4.5 MB` payload limit respected).
- **Large Podcast Audio Extraction (`js/audio-processor.js`):** Extracts compact `16kHz` WAV (`<=220MB`) or `48kbps` MP3 chunks via FFmpeg.wasm `WORKERFS` mount (`>220MB`, zero multi-GB RAM copy) and transcribes via Groq Whisper (`whisper-large-v3-turbo`) in parallel.
- **2-Pass AI Creative Director (`js/ai-engine.js` + `js/editing-knowledge-base.js`):**
  - Pass 1 analyzes the complete episode and selects 5 distinct 20–32s complete mini-stories.
  - Pass 2 applies the A–K Editing Knowledge Base, 8 Editing Personalities, and explicit user feedback preferences to direct speaker turns, B-roll queries, restrained motion beats, SFX cues, and word-level highlighted subtitles.
- **Hybrid Rendering:**
  - External Docker/FFmpeg Render Worker (`worker/server.mjs`) for server-side `1080×1920` H.264/AAC MP4 rendering.
  - Browser fallback (`js/exporter.js`) with 3-bus WebAudio mixing (Speech + Music + SFX), FFmpeg.wasm WebM→MP4 transcode, and pure-JS `.zip` packaging (`js/zip-builder.js`).

## Free-Tier Limitations (Honest Disclosure)
- **Groq Free Tier:** Rate-limited per minute/day; a 3-hour podcast (~98 chunks) may require staggered chunking or a paid tier for instant concurrent runs.
- **Speaker Diarization:** Groq Whisper provides word-level timestamps without native acoustic speaker IDs; speaker attribution combines visual face/motion tracking (`js/speaker-tracker.js`) with Pass-2 conversational turn analysis and manual per-beat override.
- **Browser MP4 Transcode:** Without an external `RENDER_WORKER_URL`, `ffmpeg.wasm` runs on user CPU and can take 1–2× real-time per reel.

## Required Vercel Environment Variables
- `GROQ_API_KEY` (required for speech transcription & `openai/gpt-oss-120b` analysis)
- `PEXELS_API_KEY` (optional, for portrait HD stock B-roll)
- `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` (optional alternative LLMs)
- `RENDER_WORKER_URL` & `RENDER_WORKER_SECRET` (optional external FFmpeg render worker)

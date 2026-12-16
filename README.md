# AI VIDEO EDITOR — 3-Hour Podcast to Viral Reels Studio

A **free, zero-watermark**, Vercel-ready AI podcast clipping and motion-graphics storyboarding studio.

## Features
- **Fast 3-Hour Podcast Ingestion:** Extracts lightweight 16kHz mono WAV audio chunks (`~3.68 MB` each) directly in the browser so multi-GB video files never hit Vercel's `4.5 MB` serverless payload limit.
- **6–7 High-Curiosity Viral Reels:** Analyzes full transcripts (via **Free Gemini 2.5 Flash**, **Free Groq Llama 3.3 / Whisper**, optional **Claude**, or the built-in **Zero-API Curiosity Engine**) to find pattern-interrupt hooks, open loops, and contrarian insights.
- **Motion Graphics & Kinetic Typography:** Real-time 1080×1920 9:16 HTML5 Canvas engine with Hormozi Pop, Neon Cyber, Kinetic Slam, Karaoke Sweep, and Clean Minimal captions, punch-in camera zooms, hook alert cards, stat/callout badges, retention bar, and waveform visualizer.
- **Scene-by-Scene Storyboarding:** Editable `HOOK → TENSION → INSIGHT → PAYOFF` storyboard cards with camera motion, graphic overlays, SFX cues, and downloadable `.SRT` + Production Shot-List.
- **100% Free & Zero Watermark Export:** Renders 9:16 video directly in-browser via Canvas + WebAudio + MediaRecorder.

## Project Structure
```text
AI VIDEO EDITOR/
├── index.html             # Studio UI
├── vercel.json            # Vercel Fluid Compute & security headers
├── css/style.css          # Dark studio styling
├── js/
│   ├── app.js             # Main studio controller
│   ├── audio-processor.js # Fast 3-hr browser audio chunker & SRT/VTT parser
│   ├── ai-engine.js       # Gemini / Groq / Claude / Local Curiosity engine
│   ├── canvas-renderer.js # 1080x1920 motion graphics & text animation engine
│   ├── exporter.js        # Zero-watermark video, SRT & storyboard exporter
│   └── demo-podcast.js    # 1-click 3-hr studio demo
└── api/
    ├── analyze.mjs        # Vercel Node.js serverless AI proxy
    └── transcribe.mjs     # Vercel Node.js serverless Groq Whisper proxy
```

## Deploy to Vercel
1. Upload this folder to a GitHub repository (or use **Vercel Drop** / `vercel --prod`).
2. Optional Environment Variables in Vercel Project Settings (if enabling server proxy mode):
   - `GEMINI_API_KEY` (Free tier at Google AI Studio)
   - `GROQ_API_KEY` (Free tier at Groq Console)
   - `ANTHROPIC_API_KEY` (Optional)

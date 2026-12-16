# External FFmpeg Render Worker (Hybrid Rendering)

Deploy this worker on **Render**, **Railway**, **Fly.io**, **Modal**, or any Docker host for true server-side **1080×1920 H.264 + AAC `.mp4`** rendering.

## Setup
```bash
docker build -t ai-video-editor-worker .
docker run -p 8080:8080 -e RENDER_WORKER_SECRET="your-secret" ai-video-editor-worker
```

Then in **Vercel Project → Settings → Environment Variables**, set:
- `RENDER_WORKER_URL` = `https://your-worker-url`
- `RENDER_WORKER_SECRET` = `your-secret`

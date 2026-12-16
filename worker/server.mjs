import express from 'express';
import multer from 'multer';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const app = express();
const PORT = process.env.PORT || 8080;
const WORKER_SECRET = process.env.RENDER_WORKER_SECRET || '';
const TMP_DIR = '/tmp/render-jobs';

await fs.mkdir(TMP_DIR, { recursive: true });
const upload = multer({ dest: TMP_DIR, limits: { fileSize: 500 * 1024 * 1024 } });
const jobs = new Map();

function checkAuth(req, res, next) {
  if (!WORKER_SECRET) return next();
  const auth = req.headers.authorization || '';
  if (auth !== `Bearer ${WORKER_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized render worker request.' });
  }
  return next();
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'ai-video-editor-ffmpeg-worker' });
});

/**
 * Accepts a pre-trimmed source segment + storyboard/ASS subtitles JSON,
 * renders broadcast-grade 1080x1920 H.264 MP4 (AAC audio) with FFmpeg.
 */
app.post('/render', checkAuth, upload.single('source'), async (req, res) => {
  const jobId = crypto.randomUUID();
  const sourceFile = req.file;
  const specRaw = req.body?.spec;

  if (!sourceFile || !specRaw) {
    return res.status(400).json({ error: 'Both source media and spec JSON are required.' });
  }

  let spec;
  try {
    spec = JSON.parse(specRaw);
  } catch {
    return res.status(400).json({ error: 'Invalid spec JSON.' });
  }

  const outPath = path.join(TMP_DIR, `${jobId}.mp4`);
  const assPath = path.join(TMP_DIR, `${jobId}.ass`);
  jobs.set(jobId, { status: 'rendering', progress: 10, outPath });
  res.json({ jobId, status: 'rendering' });

  try {
    const assContent = buildAssSubtitles(spec.words || [], spec.emphasisWords || [], spec.highlightColor || '#38BDF8');
    await fs.writeFile(assPath, assContent, 'utf8');

    const panX = Number(spec.hostLeftPan ?? -56);
    const cropExpr = `scale=-2:1920,crop=1080:1920:(iw-1080)/2+(${panX}/100)*((iw-1080)/2):0`;
    const vf = `${cropExpr},ass=${assPath.replace(/\\/g, '/')}`;

    await runFfmpeg([
      '-y',
      '-i', sourceFile.path,
      '-vf', vf,
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      outPath,
    ]);

    jobs.set(jobId, { status: 'done', progress: 100, outPath });
  } catch (err) {
    jobs.set(jobId, { status: 'failed', error: err.message || 'FFmpeg failed' });
  } finally {
    await fs.unlink(sourceFile.path).catch(() => {});
    await fs.unlink(assPath).catch(() => {});
  }
});

app.get('/jobs/:id', checkAuth, (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ id: req.params.id, status: job.status, progress: job.progress || 0, error: job.error || null });
});

app.get('/jobs/:id/download', checkAuth, async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== 'done') return res.status(404).json({ error: 'Render not ready' });
  res.download(job.outPath, 'reel_1080x1920.mp4', async () => {
    await fs.unlink(job.outPath).catch(() => {});
    jobs.delete(req.params.id);
  });
});

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args);
    let stderr = '';
    proc.stderr.on('data', (d) => (stderr += d.toString()));
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited ${code}: ${stderr.slice(-300)}`));
    });
  });
}

function buildAssSubtitles(words, emphasisWords, highlightHex) {
  const emph = new Set((emphasisWords || []).map((w) => w.toLowerCase().replace(/[^\w]/g, '')));
  const assHighlight = hexToAssBgr(highlightHex);
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,62,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,2,60,60,420,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const events = [];
  for (let i = 0; i < words.length; i += 3) {
    const chunk = words.slice(i, i + 3);
    const s = formatAssTime(chunk[0].start);
    const e = formatAssTime(Math.max(chunk[0].start + 0.3, chunk[chunk.length - 1].end));
    const line = chunk
      .map((w) => {
        const clean = w.word.toLowerCase().replace(/[^\w]/g, '');
        return emph.has(clean) ? `{\\c${assHighlight}\\i1}${w.word}{\\r}` : w.word;
      })
      .join(' ');
    events.push(`Dialogue: 0,${s},${e},Default,,0,0,0,,${line}`);
  }
  return `${header}\n${events.join('\n')}\n`;
}

function formatAssTime(sec) {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const rem = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(rem).padStart(2, '0')}`;
}

function hexToAssBgr(hex) {
  const clean = (hex || '#38BDF8').replace('#', '').padEnd(6, 'F');
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}`;
}

app.listen(PORT, () => {
  console.log(`AI Video Editor FFmpeg Worker listening on port ${PORT}`);
});

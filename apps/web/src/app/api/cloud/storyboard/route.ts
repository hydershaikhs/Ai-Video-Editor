import { NextResponse } from 'next/server';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      title?: string;
      creative_brief?: string;
      script?: string;
    };
    const brief = (body?.creative_brief || '').trim();
    const script = (body?.script || '').trim();
    if (!brief && !script) {
      return NextResponse.json(
        { error_code: 'INVALID_REQUEST', message: 'Provide a creative brief or spoken script.' },
        { status: 400 },
      );
    }

    const geminiKey = process.env.GEMINI_API_KEY || '';
    if (!geminiKey) {
      return NextResponse.json(
        { error_code: 'CLOUD_PROVIDER_NOT_CONFIGURED', message: 'GEMINI_API_KEY is not configured.' },
        { status: 503 },
      );
    }

    const prompt = `You are a Film Director & Lead Video Editor. Create a detailed JSON storyboard from the user's creative brief & script.
Every scene MUST include all 17 creative fields without inventing fake local file paths.
Title: ${body?.title || 'Cloud Storyboard Draft'}
Creative Brief: ${brief}
Script: ${script}

Return strict JSON:
{
  "storytelling_arc": "...",
  "scenes": [
    {
      "scene_number": 1,
      "start_time": 0,
      "end_time": 6,
      "dialogue": "...",
      "visual_description": "...",
      "audience_emotion": "...",
      "editing_purpose": "hook|buildup|proof|climax|cta",
      "camera_movement": "...",
      "main_visual": "...",
      "broll_recommendation": "...",
      "ai_video_requirement": "...",
      "on_screen_text": "...",
      "text_animation": "...",
      "motion_graphics_description": "...",
      "sound_effect": "...",
      "music_direction": "...",
      "transition": "...",
      "reason_for_visual": "..."
    }
  ]
}`;

    let lastErr = '';
    for (const model of ['gemini-3.5-flash-lite', 'gemini-3.5-flash']) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(22_000),
        },
      );
      if (!res.ok) {
        const txt = await res.text();
        lastErr = `${model} HTTP ${res.status}: ${txt.slice(0, 180)}`;
        continue;
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '{}';
      const parsed = JSON.parse(raw) as { storytelling_arc?: string; scenes?: unknown[] };
      return NextResponse.json({
        title: body?.title || 'Cloud Storyboard Draft',
        storytelling_arc: parsed.storytelling_arc || '',
        scenes: Array.isArray(parsed.scenes) ? parsed.scenes : [],
        provider: 'gemini',
        model,
      });
    }
    return NextResponse.json(
      { error_code: 'GEMINI_ERROR', message: lastErr || 'Gemini cloud storyboard failed' },
      { status: 502 },
    );
  } catch (err) {
    return NextResponse.json(
      { error_code: 'CLOUD_STORYBOARD_FAILED', message: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}

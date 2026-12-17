import { NextResponse } from 'next/server';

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

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.35, responseMimeType: 'application/json' },
        }),
      },
    );
    if (!res.ok) {
      const txt = await res.text();
      return NextResponse.json(
        { error_code: 'GEMINI_ERROR', message: `Gemini HTTP ${res.status}: ${txt.slice(0, 220)}` },
        { status: 502 },
      );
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
      model: 'gemini-3.5-flash',
    });
  } catch (err) {
    return NextResponse.json(
      { error_code: 'CLOUD_STORYBOARD_FAILED', message: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}

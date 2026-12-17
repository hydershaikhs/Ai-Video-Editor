import { NextResponse } from 'next/server';

function isPublicHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      h.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      url?: string;
      goal?: string;
      language?: string;
    };
    const safeUrl = isPublicHttpUrl(body?.url || '');
    if (!safeUrl) {
      return NextResponse.json(
        { error_code: 'INVALID_PUBLIC_URL', message: 'Provide a valid public http(s) URL.' },
        { status: 400 },
      );
    }

    const res = await fetch(safeUrl.toString(), {
      headers: { 'User-Agent': 'HyderAI-CloudAnalyzer/1.0' },
      signal: AbortSignal.timeout(12_000),
    });
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const metaDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i);
    const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)]
      .map((m) => m[1].replace(/<[^>]+>/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 8);
    const h2Matches = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
      .map((m) => m[1].replace(/<[^>]+>/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 12);
    const hexColors = [...new Set((html.match(/#[0-9a-fA-F]{6}\b/g) || []).slice(0, 12))];
    const plainText = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 5000);

    const extracted = {
      url: safeUrl.toString(),
      status_code: res.status,
      title: titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '',
      meta_description: metaDescMatch ? metaDescMatch[1].trim() : '',
      h1: h1Matches,
      h2: h2Matches,
      brand_colors_detected: hexColors,
      text_excerpt: plainText,
    };

    const geminiKey = process.env.GEMINI_API_KEY || '';
    if (!geminiKey) {
      return NextResponse.json({ extracted, ad_strategy: null, note: 'GEMINI_API_KEY not configured on Vercel.' });
    }

    const prompt = `You are a Principal Creative Director & Brand Strategist.
Analyze this real extracted website telemetry (never invent unseen products or claims):
${JSON.stringify(extracted, null, 2)}

User Goal: ${body?.goal || 'Understand the brand, products, target audience, visual style, and create a high-converting 4-scene commercial ad concept + storyboard.'}
Language Preference: ${body?.language || 'Hinglish / English'}

Return valid JSON only:
{
  "brand_purpose": "...",
  "target_audience": "...",
  "visual_identity": {"colors": ["#..."], "typography_tone": "..."},
  "ad_hook": "...",
  "scenes": [
    {
      "scene_number": 1,
      "start_time": 0,
      "end_time": 5,
      "dialogue": "...",
      "visual_description": "...",
      "on_screen_text": "...",
      "motion_graphics": "...",
      "sound_effect": "...",
      "reason": "..."
    }
  ]
}`;

    const aiRes = await fetch(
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

    if (!aiRes.ok) {
      return NextResponse.json({ extracted, ad_strategy: null, ai_error: `HTTP ${aiRes.status}` });
    }

    const aiData = (await aiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = aiData.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '{}';
    let parsedStrategy: unknown = null;
    try {
      parsedStrategy = JSON.parse(rawText);
    } catch {
      parsedStrategy = { raw: rawText };
    }

    return NextResponse.json({ extracted, ad_strategy: parsedStrategy });
  } catch (err) {
    return NextResponse.json(
      { error_code: 'CLOUD_SITE_ANALYSIS_FAILED', message: err instanceof Error ? err.message : 'Failed to analyze URL' },
      { status: 500 },
    );
  }
}

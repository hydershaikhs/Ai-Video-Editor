import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    status: 'healthy',
    service: 'hyder-web-control-plane',
    version: '0.1.0',
    runtime: 'nextjs-app-router',
    node_version: process.version,
    providers: {
      gemini_configured: Boolean(process.env.GEMINI_API_KEY),
      groq_configured: Boolean(process.env.GROQ_API_KEY),
    },
    timestamp: new Date().toISOString(),
  });
}

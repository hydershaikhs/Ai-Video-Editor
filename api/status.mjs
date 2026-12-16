/**
 * Vercel Serverless Function: Safe Provider Availability Check
 * Returns booleans only (never exposes actual API keys).
 */

export async function GET() {
  return Response.json({
    hasAssemblyAI: Boolean(process.env.ASSEMBLYAI_API_KEY),
    hasGroq: Boolean(process.env.GROQ_API_KEY),
    hasGemini: Boolean(process.env.GEMINI_API_KEY),
    hasClaude: Boolean(process.env.ANTHROPIC_API_KEY),
    hasPexels: Boolean(process.env.PEXELS_API_KEY),
    hasRenderWorker: Boolean(process.env.RENDER_WORKER_URL),
  });
}

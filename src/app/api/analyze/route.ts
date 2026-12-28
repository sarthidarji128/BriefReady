// Same-origin API, used when NEXT_PUBLIC_API_URL is not set (single-host deploys
// and local development). In the split deployment the browser calls the Express
// backend on Render instead; both use the same handler.
import { handleAnalyze, handleStatus } from "@/lib/api/handler";

export const maxDuration = 60;

export async function GET() {
  const r = handleStatus();
  return Response.json(r.body, { status: r.status });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Send JSON: { "text": "..." }' }, { status: 400 });
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const r = await handleAnalyze(body, ip);
  return Response.json(r.body, { status: r.status });
}

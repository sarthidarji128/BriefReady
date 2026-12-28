import { aiConfigured, AiUnavailableError, analyzeWithClaude, MODEL } from "@/lib/ai";
import { analyzeWithRules, MAX_REQUEST_LENGTH } from "@/lib/engine/analyze";
import { maskPII } from "@/lib/engine/mask";
import { mergeAiResult } from "@/lib/engine/merge";

export const maxDuration = 60;

// Best-effort, per-instance rate limit. Requests are never stored.
const WINDOW_MS = 10 * 60 * 1000;
const LIMIT = 30;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > LIMIT;
}

export async function GET() {
  return Response.json({ aiEnabled: aiConfigured(), model: aiConfigured() ? MODEL : null });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send JSON: { \"text\": \"...\" }" }, { status: 400 });
  }
  const text = typeof (body as { text?: unknown })?.text === "string" ? (body as { text: string }).text : "";
  const mask = (body as { mask?: unknown })?.mask !== false;

  if (!text.trim()) return Response.json({ error: "Paste a project request first." }, { status: 400 });
  if (text.length > MAX_REQUEST_LENGTH * 2) {
    return Response.json({ error: `Requests are limited to ${MAX_REQUEST_LENGTH.toLocaleString()} characters.` }, { status: 413 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const rules = analyzeWithRules(text);

  if (!aiConfigured()) {
    return Response.json({ analysis: rules, ai: { used: false, reason: "not-configured" } });
  }
  if (rateLimited(ip)) {
    return Response.json({
      analysis: { ...rules, warnings: [...rules.warnings, "AI review is rate-limited for a few minutes; showing the rule-based review."] },
      ai: { used: false, reason: "rate-limited" },
    });
  }

  const original = rules.request; // already capped at MAX_REQUEST_LENGTH
  const masked = mask ? maskPII(original) : { text: original, count: 0 };
  try {
    const started = Date.now();
    const ai = await analyzeWithClaude(masked.text);
    const merged = mergeAiResult(original, masked.text, rules, ai);
    if (masked.count > 0) {
      merged.warnings = [
        ...merged.warnings,
        `${masked.count} email address${masked.count === 1 ? "" : "es"} or phone number${masked.count === 1 ? "" : "s"} were masked before AI analysis.`,
      ];
    }
    return Response.json({ analysis: merged, ai: { used: true, model: MODEL, ms: Date.now() - started } });
  } catch (error) {
    const reason = error instanceof AiUnavailableError ? error.message : "The AI review failed unexpectedly.";
    if (!(error instanceof AiUnavailableError)) console.error("AI analysis failed", error);
    return Response.json({
      analysis: { ...rules, warnings: [...rules.warnings, `${reason} Showing the rule-based review instead.`] },
      ai: { used: false, reason: "error" },
    });
  }
}

// Framework-free request handling, shared by the Express backend (server/index.ts,
// deployed on Render) and the Next.js API route (fallback for single-host deploys).
// Uses relative imports only, so it runs under plain Node as well as Next.js.

import { AiFailure, aiConfigured, AiUnavailableError, analyzeWithAI, MODEL } from "../ai";
import { analyzeWithRules, MAX_REQUEST_LENGTH } from "../engine/analyze";
import { maskPII } from "../engine/mask";
import { mergeAiResult } from "../engine/merge";

export interface HandlerResult {
  status: number;
  body: unknown;
}

// Best-effort, per-instance rate limit that protects the free AI quota.
// Requests are never stored.
const WINDOW_MS = 10 * 60 * 1000;
const LIMIT = Number(process.env.RATE_LIMIT_PER_10_MIN) || 20;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > LIMIT;
}

export function handleStatus(): HandlerResult {
  const on = aiConfigured();
  return { status: 200, body: { aiEnabled: on, provider: on ? "gemini" : null, model: on ? MODEL : null } };
}

export async function handleAnalyze(body: unknown, ip: string): Promise<HandlerResult> {
  const text = typeof (body as { text?: unknown })?.text === "string" ? (body as { text: string }).text : "";
  const mask = (body as { mask?: unknown })?.mask !== false;

  if (!text.trim()) return { status: 400, body: { error: "Paste a project request first." } };
  if (text.length > MAX_REQUEST_LENGTH * 2) {
    return { status: 413, body: { error: `Requests are limited to ${MAX_REQUEST_LENGTH.toLocaleString()} characters.` } };
  }

  const rules = analyzeWithRules(text);

  if (!aiConfigured()) return { status: 200, body: { analysis: rules, ai: { used: false, reason: "not-configured" } } };
  if (rateLimited(ip)) {
    return {
      status: 200,
      body: {
        analysis: { ...rules, warnings: [...rules.warnings, "AI review is rate-limited for a few minutes; showing the rule-based review."] },
        ai: { used: false, reason: "rate-limited" },
      },
    };
  }

  const original = rules.request; // already capped at MAX_REQUEST_LENGTH
  const masked = mask ? maskPII(original) : { text: original, count: 0 };
  try {
    const started = Date.now();
    const { result: ai, attempts } = await analyzeWithAI(masked.text);
    const merged = mergeAiResult(original, masked.text, rules, ai);
    if (masked.count > 0) {
      merged.warnings = [
        ...merged.warnings,
        `${masked.count} email address${masked.count === 1 ? "" : "es"} or phone number${masked.count === 1 ? "" : "s"} were masked before AI analysis.`,
      ];
    }
    return { status: 200, body: { analysis: merged, ai: { used: true, provider: "gemini", model: MODEL, ms: Date.now() - started, attempts } } };
  } catch (error) {
    const reason = error instanceof AiUnavailableError ? error.message : "The AI review failed unexpectedly.";
    if (!(error instanceof AiUnavailableError)) console.error("AI analysis failed", error);
    return {
      status: 200,
      body: {
        analysis: { ...rules, warnings: [...rules.warnings, `${reason} Showing the rule-based review instead.`] },
        ai: { used: false, reason: "error", attempts: error instanceof AiFailure ? error.attempts : [] },
      },
    };
  }
}

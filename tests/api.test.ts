import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AiUnavailableError, parseAiResult } from "@/lib/ai";
import { handleAnalyze, handleStatus } from "@/lib/api/handler";

const VALID = {
  project_type: "website",
  items: [{ category: "page", status: "confirmed", statement: "Pages: Home", quotes: ["home page"], note: "", question: "", priority: "high" }],
  vague_terms: [{ term: "modern", group: "subjective", reason: "Subjective" }],
};

describe("parseAiResult (Gemini JSON output)", () => {
  it("accepts schema-valid JSON", () => {
    expect(parseAiResult(JSON.stringify(VALID)).items[0].statement).toBe("Pages: Home");
  });

  it("tolerates a Markdown code fence", () => {
    expect(parseAiResult("```json\n" + JSON.stringify(VALID) + "\n```").project_type).toBe("website");
  });

  it("rejects empty, non-JSON and off-schema output", () => {
    expect(() => parseAiResult(undefined)).toThrow(AiUnavailableError);
    expect(() => parseAiResult("Sure! Here is the analysis…")).toThrow(AiUnavailableError);
    expect(() => parseAiResult(JSON.stringify({ ...VALID, project_type: "spaceship" }))).toThrow(AiUnavailableError);
    expect(() => parseAiResult(JSON.stringify({ items: [] }))).toThrow(AiUnavailableError);
  });
});

describe("API handler without an AI key", () => {
  const saved = { a: process.env.GEMINI_API_KEY, b: process.env.GOOGLE_API_KEY };
  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
  });
  afterEach(() => {
    if (saved.a !== undefined) process.env.GEMINI_API_KEY = saved.a;
    if (saved.b !== undefined) process.env.GOOGLE_API_KEY = saved.b;
  });

  it("reports AI as disabled", () => {
    expect(handleStatus().body).toEqual({ aiEnabled: false, provider: null, model: null });
  });

  it("returns the rule-based review", async () => {
    const r = await handleAnalyze({ text: "Build a modern website quickly." }, "1.2.3.4");
    expect(r.status).toBe(200);
    const body = r.body as { analysis: { mode: string; items: unknown[] }; ai: { used: boolean; reason: string } };
    expect(body.ai).toEqual({ used: false, reason: "not-configured" });
    expect(body.analysis.mode).toBe("rules");
    expect(body.analysis.items.length).toBeGreaterThan(3);
  });

  it("validates input", async () => {
    expect((await handleAnalyze({}, "x")).status).toBe(400);
    expect((await handleAnalyze({ text: "   " }, "x")).status).toBe(400);
    expect((await handleAnalyze({ text: 42 }, "x")).status).toBe(400);
    expect((await handleAnalyze({ text: "a".repeat(20_000) }, "x")).status).toBe(413);
  });
});

import { describe, expect, it } from "vitest";
import { analyzeWithRules } from "@/lib/engine/analyze";
import { compose, questionsAsMessage, TBC } from "@/lib/engine/compose";
import { maskPII } from "@/lib/engine/mask";
import { mergeAiResult, type AiResult } from "@/lib/engine/merge";
import { isEvidenceValid } from "@/lib/engine/verify";
import { SAMPLES } from "@/lib/samples";

const BAKERY = SAMPLES.find((s) => s.id === "bakery")!.text;

describe("composer", () => {
  const a = analyzeWithRules(BAKERY);
  const c = compose(a.items, a.projectType);

  it("builds the brief from confirmed items only and marks the rest To be confirmed", () => {
    const timeline = c.brief.find((f) => f.key === "timeline")!;
    expect(timeline.value).toBe(TBC);
    expect(timeline.state).toBe("tbc");
    expect(timeline.hint).toContain("ASAP");
    const pages = c.brief.find((f) => f.key === "pages")!;
    expect(pages.value).toContain("Home, Menu, Contact");
    const budget = c.brief.find((f) => f.key === "budget")!;
    expect(budget.value).toBe(TBC); // "around 40,000" is not a confirmed budget
  });

  it("never puts unclear points into the checklist", () => {
    const text = c.checklist.map((x) => x.text).join(" | ");
    expect(text).toContain("Home page");
    expect(text).not.toMatch(/online ordering/i);
    expect(text).not.toMatch(/photos/i);
  });

  it("ranks questions by impact, one per decision", () => {
    for (let i = 1; i < c.questions.length; i++) {
      expect(c.questions[i - 1].impact).toBeGreaterThanOrEqual(c.questions[i].impact);
    }
    expect(c.questions[0].text).toMatch(/exact date/);
    const ids = c.questions.map((q) => a.items.find((it) => it.id === q.itemId)?.decisionId).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("renders a ready-to-send message in both tones", () => {
    expect(questionsAsMessage(c.questions.slice(0, 3), "formal")).toMatch(/^Dear \[Client name\]/);
    expect(questionsAsMessage(c.questions.slice(0, 3), "friendly")).toMatch(/^Hi \[Client name\]/);
  });
});

describe("AI merge through the verifier", () => {
  const rules = analyzeWithRules(BAKERY);

  const ai: AiResult = {
    project_type: "website",
    items: [
      // Correct, grounded.
      { category: "page", status: "confirmed", statement: "Pages: Home, Menu, Contact", quotes: ["home page, menu, and a contact page"], note: "", question: "", priority: "high" },
      // Hallucinated: not in the request. Must be downgraded.
      { category: "feature", status: "confirmed", statement: "Stripe checkout", quotes: ["pay with Stripe"], note: "", question: "", priority: "high" },
      // Over-confident: the rules say "around 40,000" is unclear. Cautious status must win.
      { category: "budget", status: "confirmed", statement: "Budget of 40,000", quotes: ["Budget is around 40,000"], note: "", question: "", priority: "medium" },
      // Paraphrased quote: must not verify.
      { category: "timeline", status: "confirmed", statement: "Launch next month", quotes: ["launching next month"], note: "", question: "", priority: "high" },
      // Missing item with a quote attached: quote must be stripped.
      { category: "acceptance", status: "missing", statement: "Number of revisions", quotes: ["modern website"], note: "", question: "How many revision rounds?", priority: "high" },
    ],
    vague_terms: [{ term: "simple and clean", group: "subjective", reason: "Subjective" }, { term: "invented phrase", group: "hedge", reason: "x" }],
  };

  const merged = mergeAiResult(rules.request, rules.request, rules, ai);
  const byStatement = (s: string) => merged.items.find((i) => i.statement === s);

  it("marks the result as AI mode and counts downgrades", () => {
    expect(merged.mode).toBe("ai");
    expect(merged.verifierDowngrades).toBe(2);
    expect(merged.warnings.some((w) => /verifier downgraded 2/.test(w))).toBe(true);
  });

  it("downgrades invented or paraphrased claims", () => {
    expect(byStatement("Stripe checkout")?.status).toBe("unclear");
    expect(byStatement("Stripe checkout")?.downgraded).toBe(true);
    expect(byStatement("Launch next month")?.status).toBe("unclear");
  });

  it("lets the cautious rule status win on the same evidence", () => {
    expect(byStatement("Budget of 40,000")?.status).toBe("unclear");
  });

  it("strips quotes from missing items and keeps uncovered rule decisions", () => {
    expect(byStatement("Number of revisions")?.evidence).toHaveLength(0);
    // The rules' "Revisions and sign-off" is covered by the AI item, so not duplicated.
    expect(merged.items.filter((i) => /revision/i.test(i.statement))).toHaveLength(1);
    // Rule-detected decisions the AI ignored are still there.
    expect(merged.items.some((i) => i.decisionId === "hosting" && i.status === "missing")).toBe(true);
  });

  it("only accepts AI vague terms that occur in the request", () => {
    expect(merged.vagueTerms.some((v) => v.term === "invented phrase")).toBe(false);
  });

  it("keeps every piece of evidence valid", () => {
    for (const it of merged.items) for (const e of it.evidence) expect(isEvidenceValid(rules.request, e)).toBe(true);
    expect(merged.items.filter((i) => i.status === "confirmed").every((i) => i.evidence.length > 0)).toBe(true);
  });

  it("maps quotes found in PII-masked text back to the original characters", () => {
    const text = "Need a site. Email me at priya@bakery.in about the home page and menu pages.";
    const r = analyzeWithRules(text);
    const masked = maskPII(text).text;
    const m = mergeAiResult(text, masked, r, {
      project_type: "website",
      items: [{ category: "page", status: "confirmed", statement: "Pages: Home, Menu", quotes: ["home page and menu pages"], note: "", question: "", priority: "high" }],
      vague_terms: [],
    });
    const item = m.items.find((i) => i.statement === "Pages: Home, Menu")!;
    expect(item.evidence[0].quote).toBe("home page and menu pages");
    expect(isEvidenceValid(text, item.evidence[0])).toBe(true);
  });
});

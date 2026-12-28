import { describe, expect, it } from "vitest";
import { enforceGrounding, isEvidenceValid, verifyQuote } from "@/lib/engine/verify";
import type { Item } from "@/lib/engine/types";

const SRC = "We need a modern website ASAP.\nIt should have a “home page”, menu   and contact page.";

const base = (status: Item["status"]): Item => ({
  id: "x",
  category: "feature",
  status,
  statement: "test",
  evidence: [],
  source: "ai",
});

describe("verifyQuote", () => {
  it("finds an exact quote and returns original offsets", () => {
    const ev = verifyQuote(SRC, "modern website")!;
    expect(ev).not.toBeNull();
    expect(SRC.slice(ev.start, ev.end)).toBe("modern website");
    expect(isEvidenceValid(SRC, ev)).toBe(true);
  });

  it("tolerates case, whitespace runs and curly vs straight quotes", () => {
    const ev = verifyQuote(SRC, 'a "HOME PAGE", menu and contact page')!;
    expect(ev).not.toBeNull();
    // The evidence keeps the client's own characters, not the model's.
    expect(ev.quote).toBe("a “home page”, menu   and contact page");
  });

  it("strips wrapping quotation marks and trailing punctuation a model adds", () => {
    expect(verifyQuote(SRC, "“modern website ASAP.”")?.quote).toBe("modern website ASAP");
  });

  it("rejects paraphrases and invented text", () => {
    expect(verifyQuote(SRC, "a modern site as soon as possible")).toBeNull();
    expect(verifyQuote(SRC, "five pages")).toBeNull();
    expect(verifyQuote(SRC, "online payments")).toBeNull();
  });

  it("rejects trivially short quotes", () => {
    expect(verifyQuote(SRC, "a")).toBeNull();
    expect(verifyQuote(SRC, "  ")).toBeNull();
  });
});

describe("enforceGrounding (Quote or Query)", () => {
  it("downgrades a confirmed claim whose quote is not in the request", () => {
    const res = enforceGrounding(SRC, base("confirmed"), ["Stripe checkout"]);
    expect(res.downgraded).toBe(true);
    expect(res.item.status).toBe("unclear");
    expect(res.item.evidence).toHaveLength(0);
  });

  it("keeps a confirmed claim with a verified quote", () => {
    const res = enforceGrounding(SRC, base("confirmed"), ["contact page", "not in text"]);
    expect(res.item.status).toBe("confirmed");
    expect(res.item.evidence.map((e) => e.quote)).toEqual(["contact page"]);
  });

  it("turns an unanchored unclear point into a missing decision", () => {
    const res = enforceGrounding(SRC, base("unclear"), ["something else"]);
    expect(res.item.status).toBe("missing");
  });

  it("never lets a missing item carry evidence", () => {
    const res = enforceGrounding(SRC, base("missing"), ["modern website"]);
    expect(res.item.evidence).toHaveLength(0);
  });
});

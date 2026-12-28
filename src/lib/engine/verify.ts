// Grounding verifier: the deterministic safeguard behind "Quote or Query".
//
// A quote is accepted only if it occurs in the original request. Matching
// ignores differences in letter case, runs of whitespace, curly vs straight
// quotation marks and dash variants. It does not accept paraphrases. The
// returned evidence always carries the client's original characters and
// offsets, never the model's spelling.

import type { Evidence, Item } from "./types";

const CHAR_MAP: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201A": "'",
  "\u201B": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u201E": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2212": "-",
  "\u00A0": " ",
};

interface Normalised {
  text: string;
  /** map[i] = index in the original string of normalised character i */
  map: number[];
}

function normalise(input: string): Normalised {
  let text = "";
  const map: number[] = [];
  let lastWasSpace = false;
  for (let i = 0; i < input.length; i++) {
    let ch = input[i];
    ch = CHAR_MAP[ch] ?? ch;
    if (/\s/.test(ch)) {
      if (lastWasSpace) continue;
      ch = " ";
      lastWasSpace = true;
    } else {
      lastWasSpace = false;
    }
    text += ch.toLowerCase();
    map.push(i);
  }
  return { text, map };
}

/** Strip wrapping quotation marks, ellipses and stray punctuation a model may add. */
function cleanQuote(raw: string): string {
  let q = raw.trim();
  q = q.replace(/^(\.\.\.|\u2026)+|(\.\.\.|\u2026)+$/g, "").trim();
  q = q.replace(/^["'\u2018\u2019\u201C\u201D`]+|["'\u2018\u2019\u201C\u201D`]+$/g, "").trim();
  q = q.replace(/[.,;:!?]+$/g, "").trim();
  return q;
}

// One-entry memo: an analysis verifies many quotes against the same request.
let lastSource = "";
let lastNorm: Normalised | null = null;

function normalisedSource(source: string): Normalised {
  if (source === lastSource && lastNorm) return lastNorm;
  lastSource = source;
  lastNorm = normalise(source);
  return lastNorm;
}

/**
 * Locate a quote in the source. Returns verified evidence with original
 * characters and offsets, or null if the quote does not occur.
 */
export function verifyQuote(source: string, rawQuote: string, fromIndex = 0): Evidence | null {
  if (!rawQuote) return null;
  const quote = cleanQuote(rawQuote);
  // Reject trivially short quotes: they can match almost anything.
  if (quote.replace(/\s/g, "").length < 2) return null;

  const src = normalisedSource(source);
  const q = normalise(quote).text.trim();
  if (!q) return null;

  // Translate fromIndex (original offset) into a normalised offset.
  let normFrom = 0;
  if (fromIndex > 0) {
    normFrom = src.map.findIndex((orig) => orig >= fromIndex);
    if (normFrom < 0) normFrom = src.text.length;
  }

  let at = src.text.indexOf(q, normFrom);
  if (at < 0 && normFrom > 0) at = src.text.indexOf(q);
  if (at < 0) return null;

  const start = src.map[at];
  const end = src.map[at + q.length - 1] + 1;
  return { quote: source.slice(start, end), start, end };
}

/** True when a span of the source is exactly the given evidence. */
export function isEvidenceValid(source: string, ev: Evidence): boolean {
  return (
    ev.start >= 0 &&
    ev.end <= source.length &&
    ev.start < ev.end &&
    source.slice(ev.start, ev.end) === ev.quote
  );
}

export interface VerifyResult {
  item: Item;
  /** True when a confirmed claim was downgraded to unclear. */
  downgraded: boolean;
  /** True when the item had to be dropped entirely. */
  dropped: boolean;
}

/**
 * Enforce the Quote or Query rule on a single item.
 *  - Confirmed: needs at least one verified quote, otherwise downgraded to Unclear.
 *  - Unclear: keeps only verified quotes; with none, it is kept but flagged as unsupported.
 *  - Missing: must not carry quotes (the client did not say it).
 */
export function enforceGrounding(source: string, item: Item, rawQuotes: string[]): VerifyResult {
  const evidence: Evidence[] = [];
  for (const raw of rawQuotes) {
    const ev = verifyQuote(source, raw);
    if (ev && !evidence.some((e) => e.start === ev.start && e.end === ev.end)) evidence.push(ev);
  }

  if (item.status === "missing") {
    return { item: { ...item, evidence: [] }, downgraded: false, dropped: false };
  }

  if (item.status === "confirmed" && evidence.length === 0) {
    return {
      item: {
        ...item,
        status: "unclear",
        evidence: [],
        downgraded: true,
        note:
          "The deep review suggested this as confirmed, but the verifier could not find the client's words for it in the request. Treat it as an assumption until the client confirms it.",
      },
      downgraded: true,
      dropped: false,
    };
  }

  if (item.status === "unclear" && evidence.length === 0) {
    // An unclear point with no anchor is really a missing decision.
    return {
      item: { ...item, status: "missing", evidence: [] },
      downgraded: false,
      dropped: false,
    };
  }

  return { item: { ...item, evidence }, downgraded: false, dropped: false };
}

// Vague-term lexicon. Each entry explains WHY the wording needs clarification,
// so the interface never flags a word without a reason.

import type { VagueGroup } from "./types";

export interface LexiconEntry {
  /** Regular-expression source, matched case-insensitively on word boundaries. */
  pattern: string;
  group: VagueGroup;
  reason: string;
}

const subjective = (words: string[], reason: string): LexiconEntry[] =>
  words.map((w) => ({ pattern: w, group: "subjective", reason }));

export const LEXICON: LexiconEntry[] = [
  // Subjective style and quality words
  ...subjective(
    [
      "modern",
      "sleek",
      "clean",
      "simple",
      "minimal(?:ist|istic)?",
      "elegant",
      "stylish",
      "fresh",
      "trendy",
      "cool",
      "classy",
      "premium",
      "luxur(?:y|ious)",
      "beautiful",
      "attractive",
      "eye[- ]catching",
      "stunning",
      "nice",
      "good[- ]looking",
      "catchy",
      "unique",
      "creative",
      "vibrant",
      "bold",
      "fun",
      "playful",
    ],
    "Subjective style word: two people can picture completely different designs. Ask for reference examples."
  ),
  ...subjective(
    ["fast", "lightweight", "smooth"],
    "Speed word: it could mean delivery speed or performance. Agree what it means and how it will be measured."
  ),
  ...subjective(
    ["professional", "high[- ]quality", "top[- ]notch", "world[- ]class", "polished", "best"],
    "Quality word with no measurable standard. Agree what 'good enough' looks like before work starts."
  ),
  ...subjective(
    ["user[- ]friendly", "easy to use", "intuitive", "seamless", "engaging", "interactive"],
    "Experience goal with no test attached. Ask who the users are and what they must be able to do."
  ),
  ...subjective(
    ["basic", "standard", "normal", "typical", "the usual", "all the features", "everything you think"],
    "Scope word that assumes a shared definition. List the exact features instead."
  ),

  // Time
  {
    pattern: "asap|a\\.s\\.a\\.p|as soon as possible|at the earliest|right away|immediately|urgent(?:ly)?",
    group: "temporal",
    reason: "Urgency without a date. The deadline, and whether it is fixed, must be agreed.",
  },
  {
    pattern: "quick(?:ly)?|soon|shortly|in no time|real quick",
    group: "temporal",
    reason: "Speed word with no date. 'Quickly' could mean days or months.",
  },
  {
    pattern:
      "next (?:week|month|year|quarter)|this (?:week|month|weekend)|end of (?:the )?(?:week|month)|in a few (?:days|weeks|months)|in a couple of (?:days|weeks)|before (?:the |our |my )?(?:launch|opening|event|festival|season|exams?|holidays?|wedding|diwali|christmas|new year|summer|winter|sale)",
    group: "temporal",
    reason: "Relative date: it depends on when the message was sent. Confirm the exact calendar date.",
  },

  // Hedges and optional scope
  {
    pattern:
      "if possible|if you can|maybe|perhaps|possibly|ideally|hopefully|would be nice|nice to have|optional(?:ly)?|might|could also|we'?ll see|not sure|or something|something like|kind of|sort of",
    group: "hedge",
    reason: "Hedged wording: it is not clear whether this is in scope. Ask for a yes or no.",
  },
  {
    pattern: "etc\\.?|and so on|and more|and stuff|and things like that",
    group: "hedge",
    reason: "Open-ended list: the remaining items are unknown and could expand the scope.",
  },
  {
    pattern: "later|at some point|eventually|in (?:the )?future|down the line",
    group: "hedge",
    reason: "Deferred item with no date. Confirm whether it belongs to this project and when.",
  },

  // Quantities and money
  {
    pattern: "a few|some|several|many|lots of|a lot of|a couple of|various|multiple|a bunch of|handful of",
    group: "quantity",
    reason: "Unspecified quantity. The number directly affects effort and price.",
  },
  {
    pattern: "around|about|approx(?:\\.|imately)?|roughly|ish|more or less",
    group: "quantity",
    reason: "Approximate figure. Confirm the exact number or the upper limit.",
  },
  {
    pattern: "cheap|affordable|low[- ]budget|reasonable|budget[- ]friendly|not too expensive|small budget|flexible",
    group: "quantity",
    reason: "Budget described without a figure. Agree an amount before scoping.",
  },
];

interface Compiled extends LexiconEntry {
  re: RegExp;
}

const COMPILED: Compiled[] = LEXICON.map((e) => ({
  ...e,
  // Word boundaries that also work next to punctuation such as "ASAP!".
  re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${e.pattern})(?![\\p{L}\\p{N}])`, "giu"),
}));

export interface LexiconHit {
  term: string;
  group: VagueGroup;
  reason: string;
  start: number;
  end: number;
}

/** Words that are only vague in some contexts. */
function isFalsePositive(text: string, start: number, end: number, term: string): boolean {
  const t = term.toLowerCase();
  const before = text.slice(Math.max(0, start - 24), start).toLowerCase();
  const after = text.slice(end, end + 24).toLowerCase();
  // "about us" / "about page" is a page name, not an approximation.
  if (t === "about" && /^\s*(us|page|section|me)\b/.test(after)) return true;
  // "about the business" / "talk about" – descriptive, not a quantity.
  if (t === "about" && !/^\s*[₹$€£]?\s*\d/.test(after)) return true;
  if (t === "around" && !/^\s*[₹$€£]?\s*\d/.test(after) && !/^\s*(rs|inr|usd)/.test(after)) return true;
  // "fast food", "fast delivery" for a restaurant are product facts, not deadlines.
  if (t === "fast" && /^\s*(food|delivery)/.test(after)) return true;
  // "some" before a number ("some 20 pages") is approximate, otherwise generic.
  // "some" before a countable noun is an unspecified quantity; "some point" etc. is not.
  if (t === "some" && /^\s*(point|time|day|way|kind|sort|one|thing|reason)\b/.test(after)) return true;
  // "simple" in "simple contact form" etc. is still vague, keep it.
  // "best" in "best regards" is a sign-off.
  if (t === "best" && /^\s*(regards|wishes)/.test(after)) return true;
  // "might" / "fun" etc. inside a longer word are already excluded by boundaries.
  if (t === "standard" && /\b(industry|iso|wcag)\s*$/.test(before)) return true;
  if (t === "multiple" && /^\s*(choice)/.test(after)) return true;
  if (t === "later" && /\b(no|not)\s*$/.test(before)) return true;
  return false;
}

export function scanVagueTerms(text: string): LexiconHit[] {
  const hits: LexiconHit[] = [];
  for (const entry of COMPILED) {
    entry.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = entry.re.exec(text))) {
      const start = m.index;
      const end = start + m[0].length;
      if (isFalsePositive(text, start, end, m[0])) continue;
      hits.push({ term: m[0], group: entry.group, reason: entry.reason, start, end });
    }
  }
  // Remove hits contained in a longer hit ("as soon as possible" vs "soon").
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const result: LexiconHit[] = [];
  for (const h of hits) {
    const last = result[result.length - 1];
    if (last && h.start >= last.start && h.end <= last.end) continue;
    result.push(h);
  }
  return result;
}

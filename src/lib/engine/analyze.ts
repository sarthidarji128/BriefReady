// Rule-based analysis pipeline. Runs anywhere (browser or server) with no
// network access, so BriefReady always produces a grounded review, even when
// the AI service is unavailable.

import { classifyProject, decisionsFor, PROJECT_TYPE_LABELS, type Decision } from "./decisions";
import {
  extractBrandName,
  extractBudget,
  extractConstraints,
  extractDeliverable,
  extractFeatures,
  extractPages,
  extractQuantities,
  extractResponsibilities,
  extractTimeline,
  extractVagueLeftovers,
  makeContext,
  type ExtractContext,
} from "./extract";
import { scanVagueTerms } from "./lexicon";
import { clauses, overlaps, segmentAt } from "./text";
import { isEvidenceValid } from "./verify";
import type { Analysis, Item, ProjectType } from "./types";

export const MAX_REQUEST_LENGTH = 8000;

/** Drop items whose evidence and category duplicate an earlier item. */
export function dedupe(items: Item[]): Item[] {
  const out: Item[] = [];
  for (const it of items) {
    const dup = out.find(
      (o) =>
        o.category === it.category &&
        o.statement.toLowerCase() === it.statement.toLowerCase()
    );
    if (dup) continue;
    out.push(it);
  }
  return out;
}

/** A decision is addressed if an item is linked to it. Returns the regex hit otherwise. */
function decisionCoverage(
  ctx: ExtractContext,
  d: Decision,
  items: Item[]
): { addressed: boolean; hit?: { start: number; end: number } } {
  if (items.some((it) => it.decisionId === d.id)) return { addressed: true };
  if (d.addressedByCategory && items.some((it) => it.category === d.addressedByCategory && it.status === "confirmed")) {
    return { addressed: true };
  }
  for (const re of d.addressedBy) {
    const m = new RegExp(re.source, re.flags.replace("g", "")).exec(ctx.text);
    if (m) return { addressed: false, hit: { start: m.index, end: m.index + m[0].length } };
  }
  return { addressed: false };
}

function decisionItems(ctx: ExtractContext, decisions: Decision[], items: Item[]): Item[] {
  const out: Item[] = [];
  for (const d of decisions) {
    const cov = decisionCoverage(ctx, d, items);
    if (cov.addressed) continue;
    if (cov.hit) {
      // Mentioned but not settled: anchor it to the sentence that mentions it.
      const sentence = segmentAt(ctx.sentences, cov.hit.start);
      const clause = sentence ? segmentAt(clauses(ctx.text, sentence), cov.hit.start) ?? sentence : undefined;
      const span = clause ?? cov.hit;
      // Avoid a second item on a span that an extractor already explained.
      if (items.some((it) => it.evidence.some((e) => overlaps(e, span)) && it.category === d.category)) continue;
      // One "mentioned, but not settled" item per span.
      if (out.some((it) => it.evidence.some((e) => overlaps(e, span)))) continue;
      out.push({
        id: ctx.nextId(),
        source: "rule",
        category: d.category,
        status: "unclear",
        statement: `${d.label}: mentioned, but not settled`,
        evidence: [{ quote: ctx.text.slice(span.start, span.end), start: span.start, end: span.end }],
        decisionId: d.id,
        note: `The request touches on this, but does not settle it. ${d.why}`,
        question: d.question,
        priority: d.priority,
        impact: d.impact,
      });
      continue;
    }
    out.push({
      id: ctx.nextId(),
      source: "rule",
      category: d.category,
      status: "missing",
      statement: d.label,
      evidence: [],
      decisionId: d.id,
      note: d.why,
      question: d.question,
      priority: d.priority,
      impact: d.impact,
    });
  }
  return out;
}

/** Give every unclear item a question and every item a priority/impact. */
function finalise(items: Item[], decisions: Decision[]): Item[] {
  return items.map((it) => {
    if (it.status === "confirmed") return it;
    const d = decisions.find((x) => x.id === it.decisionId);
    return {
      ...it,
      question: it.question ?? d?.question ?? `Could you clarify: ${it.statement.toLowerCase()}?`,
      priority: it.priority ?? d?.priority ?? "medium",
      impact: it.impact ?? d?.impact ?? 5,
    };
  });
}

export function analyzeWithRules(rawText: string, forcedType?: ProjectType): Analysis {
  const text = rawText.slice(0, MAX_REQUEST_LENGTH);
  const warnings: string[] = [];
  if (rawText.length > MAX_REQUEST_LENGTH) {
    warnings.push(`The request was longer than ${MAX_REQUEST_LENGTH.toLocaleString()} characters; only the first part was reviewed.`);
  }

  const classification = classifyProject(text);
  const type = forcedType ?? classification.type;
  const vague = scanVagueTerms(text);
  const ctx = makeContext(text, type, vague);

  const deliverable = extractDeliverable(ctx, forcedType ? undefined : classification.matched, PROJECT_TYPE_LABELS[type]);
  const pages = extractPages(ctx);
  const features = extractFeatures(ctx, pages);
  const timeline = extractTimeline(ctx);
  const budget = extractBudget(ctx);
  const responsibilities = extractResponsibilities(ctx);
  const constraints = extractConstraints(ctx);
  const quantities = extractQuantities(ctx);
  const brand = type === "branding" ? extractBrandName(ctx) : [];

  let items = dedupe([
    ...deliverable,
    ...pages,
    ...features,
    ...timeline,
    ...budget,
    ...responsibilities,
    ...constraints,
    ...quantities,
    ...brand,
  ]);
  items = [...items, ...extractVagueLeftovers(ctx, items)];

  const decisions = decisionsFor(type, text);
  items = [...items, ...decisionItems(ctx, decisions, items)];
  items = finalise(items, decisions);

  // Defence in depth: every rule-produced quote must be a literal slice.
  items = items.filter((it) => it.evidence.every((e) => isEvidenceValid(text, e)));

  if (type === "general") {
    warnings.push("The project type could not be identified, so a general checklist of decisions was used.");
  }
  if (text.trim().split(/\s+/).length < 6) {
    warnings.push("The request is very short. Most details will need to come from the client.");
  }

  return {
    request: text,
    projectType: type,
    projectTypeLabel: PROJECT_TYPE_LABELS[type],
    items,
    vagueTerms: vague.map((v) => ({ term: v.term, group: v.group, reason: v.reason, start: v.start, end: v.end })),
    mode: "rules",
    verifierDowngrades: 0,
    warnings,
    generatedAt: new Date().toISOString(),
  };
}

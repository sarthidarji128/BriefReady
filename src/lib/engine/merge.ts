// Merges the model's proposals into the rule-based analysis.
//
// The model can PROPOSE items, but every quote it gives is checked by the
// grounding verifier first. When the model and the rules disagree about the
// same span, the more cautious status wins: Unclear beats Confirmed.

import { decisionsFor, PROJECT_TYPE_LABELS } from "./decisions";
import { overlaps } from "./text";
import { enforceGrounding, verifyQuote } from "./verify";
import type { Analysis, Category, Item, Priority, ProjectType, Status, VagueGroup, VagueTerm } from "./types";

export interface AiItem {
  category: Category;
  status: Status;
  statement: string;
  quotes: string[];
  note: string;
  question: string;
  priority: Priority;
}

export interface AiResult {
  project_type: ProjectType;
  items: AiItem[];
  vague_terms: { term: string; group: VagueGroup; reason: string }[];
}

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "will", "should", "what", "which", "who", "how",
  "not", "client", "project", "need", "needs", "stated", "specified", "mentioned", "unclear", "missing",
  "confirmed", "required", "provide", "provided", "details", "detail", "about", "there", "their", "your",
]);

const SYNONYMS: Record<string, string[]> = {
  deadline: ["date", "launch", "timeline", "deliver", "delivery", "time"],
  budget: ["cost", "price", "money", "pay", "payment"],
  copy: ["text", "content", "copywriting", "writing", "wording"],
  images: ["photo", "photos", "image", "images", "pictures"],
  hosting: ["domain", "hosting", "server"],
  acceptance: ["revision", "revisions", "approval", "sign", "done", "acceptance"],
  updates: ["maintenance", "update", "updates", "cms", "edit"],
  pages: ["pages", "page", "sitemap"],
  payments: ["payment", "payments", "checkout", "gateway"],
  devices: ["mobile", "responsive", "devices"],
  branding: ["logo", "brand", "colours", "colors", "fonts"],
  platforms: ["ios", "android", "platform", "platforms"],
  accounts: ["login", "accounts", "account", "signup"],
};

function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
  );
}

/** Does an AI item talk about the same decision as a rule-generated missing item? */
function sameDecision(ai: Item, rule: Item): boolean {
  if (rule.decisionId && SYNONYMS[rule.decisionId]) {
    const aiWords = words(`${ai.statement} ${ai.question ?? ""}`);
    if (SYNONYMS[rule.decisionId].some((w) => aiWords.has(w))) {
      return ai.category === rule.category || ai.status !== "confirmed";
    }
  }
  const a = words(ai.statement);
  const b = words(rule.statement);
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared >= 1 && ai.category === rule.category;
}

const RANK: Record<Status, number> = { confirmed: 0, unclear: 1, missing: 2 };
const IMPACT: Record<Priority, number> = { high: 8, medium: 6, low: 4 };
const VAGUE_GROUPS: VagueGroup[] = ["subjective", "temporal", "hedge", "quantity"];

export function mergeAiResult(
  original: string,
  analysedText: string,
  rules: Analysis,
  ai: AiResult
): Analysis {
  const type: ProjectType = ai.project_type && ai.project_type !== "general" ? ai.project_type : rules.projectType;
  let downgrades = 0;
  let n = 0;

  // 1. Verify every AI item. Quotes are checked against the text the model saw
  //    (PII-masked, same length), then re-read from the original request.
  const aiItems: Item[] = [];
  for (const raw of ai.items.slice(0, 40)) {
    if (!raw.statement?.trim()) continue;
    const candidate: Item = {
      id: `a${++n}`,
      source: "ai",
      category: raw.category,
      status: raw.status,
      statement: raw.statement.trim(),
      evidence: [],
      note: raw.note?.trim() || undefined,
      question: raw.status === "confirmed" ? undefined : raw.question?.trim() || undefined,
      priority: raw.priority,
      impact: IMPACT[raw.priority] ?? 5,
    };
    const res = enforceGrounding(analysedText, candidate, raw.quotes ?? []);
    if (res.downgraded) downgrades++;
    const item = res.item;
    item.evidence = item.evidence.map((e) => ({ ...e, quote: original.slice(e.start, e.end) }));
    aiItems.push(item);
  }

  // 2. Reconcile with rule items that carry evidence.
  const keptRules: Item[] = [];
  for (const rule of rules.items) {
    if (rule.status === "missing") continue;
    const twin = aiItems.find(
      (a) =>
        a.evidence.some((e) => rule.evidence.some((r) => overlaps(e, r))) &&
        (a.category === rule.category || a.status === rule.status)
    );
    if (!twin) {
      keptRules.push(rule);
      continue;
    }
    // Cautious status wins.
    if (RANK[rule.status] > RANK[twin.status]) {
      twin.status = rule.status;
      twin.note = rule.note ?? twin.note;
      twin.question = twin.question ?? rule.question;
      twin.priority = rule.priority ?? twin.priority;
      twin.impact = rule.impact ?? twin.impact;
    }
    twin.decisionId = twin.decisionId ?? rule.decisionId;
    twin.parts = twin.parts ?? rule.parts;
    for (const e of rule.evidence) {
      if (!twin.evidence.some((x) => x.start === e.start && x.end === e.end)) twin.evidence.push(e);
    }
  }

  // 3. Add rule-detected missing decisions the model did not cover.
  const merged = [...aiItems, ...keptRules];
  const decisionIds = new Set(decisionsFor(type, original).map((d) => d.id));
  for (const rule of rules.items) {
    if (rule.status !== "missing") continue;
    if (rule.decisionId && !decisionIds.has(rule.decisionId) && type !== rules.projectType) continue;
    const covered = merged.some((m) => (m.decisionId && m.decisionId === rule.decisionId) || sameDecision(m, rule));
    if (!covered) merged.push(rule);
  }

  // 4. Every open item needs a question.
  const items = merged.map((it) =>
    it.status === "confirmed"
      ? { ...it, question: undefined }
      : {
          ...it,
          question: it.question ?? `Could you clarify: ${it.statement.replace(/\.$/, "").toLowerCase()}?`,
          priority: it.priority ?? "medium",
          impact: it.impact ?? 5,
        }
  );

  // 5. Vague terms: rule hits plus verified AI hits.
  const vague: VagueTerm[] = [...rules.vagueTerms];
  for (const v of ai.vague_terms ?? []) {
    const evd = verifyQuote(analysedText, v.term);
    if (!evd || vague.some((x) => overlaps(x, evd))) continue;
    vague.push({
      term: original.slice(evd.start, evd.end),
      group: VAGUE_GROUPS.includes(v.group) ? v.group : "subjective",
      reason: v.reason || "Flagged by the deep review as open to interpretation.",
      start: evd.start,
      end: evd.end,
    });
  }
  vague.sort((a, b) => a.start - b.start);

  const warnings = [...rules.warnings.filter((w) => !/project type could not be identified/.test(w))];
  if (downgrades > 0) {
    warnings.push(
      `The verifier downgraded ${downgrades} suggestion${downgrades === 1 ? "" : "s"} from Confirmed to Unclear because the quoted words could not be found in the request.`
    );
  }

  return {
    ...rules,
    projectType: type,
    projectTypeLabel: PROJECT_TYPE_LABELS[type],
    items,
    vagueTerms: vague,
    mode: "ai",
    verifierDowngrades: downgrades,
    warnings,
    generatedAt: new Date().toISOString(),
  };
}

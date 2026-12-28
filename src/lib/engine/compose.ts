// Builds the brief, checklist and client questions from reviewed items.
// The brief and checklist use ONLY confirmed items; anything else is shown
// as "To be confirmed".

import type { BriefField, Category, ChecklistEntry, Composed, Item, ProjectType, Question } from "./types";

export const TBC = "To be confirmed";

interface FieldSpec {
  key: string;
  label: string;
  categories: Category[];
  /** Only include for these project types (all when omitted). */
  types?: ProjectType[];
}

const FIELDS: FieldSpec[] = [
  { key: "deliverable", label: "Deliverable", categories: ["deliverable"] },
  { key: "pages", label: "Pages / screens", categories: ["page"], types: ["website", "mobile_app", "web_app", "general"] },
  { key: "features", label: "Features", categories: ["feature"] },
  { key: "content", label: "Content and materials", categories: ["content"] },
  { key: "timeline", label: "Timeline", categories: ["timeline"] },
  { key: "budget", label: "Budget", categories: ["budget"] },
  { key: "constraints", label: "Technical constraints and exclusions", categories: ["constraint"] },
  { key: "style", label: "Style and design direction", categories: ["style"] },
  { key: "acceptance", label: "Revisions and sign-off", categories: ["acceptance"] },
];

const bullet = (s: string) => `• ${s}`;
const capitaliseFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function composeBrief(items: Item[], type: ProjectType): BriefField[] {
  return FIELDS.filter((f) => !f.types || f.types.includes(type)).map((f) => {
    const relevant = items.filter((it) => f.categories.includes(it.category));
    const confirmed = relevant.filter((it) => it.status === "confirmed");
    const open = relevant.filter((it) => it.status !== "confirmed");
    const hintParts = open.map((it) =>
      it.status === "unclear" && it.evidence.length
        ? `${it.statement}`
        : `Not stated: ${it.statement.toLowerCase()}`
    );
    if (confirmed.length === 0) {
      return {
        key: f.key,
        label: f.label,
        value: TBC,
        state: "tbc",
        hint: hintParts.length ? hintParts.join(" · ") : "Not mentioned in the request.",
        itemIds: relevant.map((it) => it.id),
      };
    }
    const lines = confirmed.map((it) => bullet(f.key === "deliverable" ? capitaliseFirst(it.statement.replace(/^Deliverable:\s*/i, "")) : it.statement));
    if (open.length) lines.push(`${TBC}: ${open.map((it) => it.statement.replace(/^[^:]+:\s*/, "")).join("; ")}`);
    return {
      key: f.key,
      label: f.label,
      value: lines.join("\n"),
      state: "confirmed",
      hint: open.length ? hintParts.join(" · ") : undefined,
      itemIds: relevant.map((it) => it.id),
    };
  });
}

export function composeChecklist(items: Item[]): ChecklistEntry[] {
  const out: ChecklistEntry[] = [];
  for (const it of items) {
    if (it.status !== "confirmed") continue;
    switch (it.category) {
      case "deliverable":
        out.push({ id: `c-${it.id}`, text: `Deliver the ${it.statement.replace(/^Deliverable:\s*/i, "")}`, itemId: it.id });
        break;
      case "page":
        if (it.parts?.length) {
          it.parts.forEach((p, i) => out.push({ id: `c-${it.id}-${i}`, text: `Build the ${p}`, itemId: it.id }));
        } else {
          out.push({ id: `c-${it.id}`, text: it.statement, itemId: it.id });
        }
        break;
      case "feature":
        out.push({ id: `c-${it.id}`, text: `Implement: ${it.statement}`, itemId: it.id });
        break;
      case "content":
        out.push({
          id: `c-${it.id}`,
          text: /client/i.test(it.statement)
            ? `Collect from client: ${it.statement.replace(/\s+(supplied by client.*|already held by client|to be supplied by client)$/i, "")}`
            : it.statement,
          itemId: it.id,
        });
        break;
      case "constraint":
      case "style":
        out.push({ id: `c-${it.id}`, text: `Respect: ${it.statement}`, itemId: it.id });
        break;
      case "acceptance":
        out.push({ id: `c-${it.id}`, text: `Agreed: ${it.statement}`, itemId: it.id });
        break;
      case "timeline":
        out.push({ id: `c-${it.id}`, text: `Plan around: ${it.statement.replace(/^(Date mentioned|Timeframe):\s*/i, "")}`, itemId: it.id });
        break;
      default:
        break;
    }
  }
  return out;
}

const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 } as const;

export function composeQuestions(items: Item[]): Question[] {
  const candidates = items
    .filter((it) => it.status !== "confirmed" && it.question)
    .map<Question>((it) => ({
      id: `q-${it.id}`,
      text: it.question!,
      priority: it.priority ?? "medium",
      impact: it.impact ?? 5,
      why: it.note ?? "",
      itemId: it.id,
    }));

  // One question per decision: prefer the more specific (unclear) wording.
  const byDecision = new Map<string, Question>();
  const rest: Question[] = [];
  for (const q of candidates) {
    const it = items.find((x) => x.id === q.itemId);
    const key = it?.decisionId;
    if (!key) {
      rest.push(q);
      continue;
    }
    const existing = byDecision.get(key);
    const existingItem = existing && items.find((x) => x.id === existing.itemId);
    if (!existing || (existingItem?.status === "missing" && it?.status === "unclear") || q.impact > existing.impact) {
      byDecision.set(key, q);
    }
  }
  const all = [...byDecision.values(), ...rest];
  // Drop near-identical wording.
  const seen = new Set<string>();
  const unique = all.filter((q) => {
    const k = q.text.toLowerCase().replace(/[^a-z]/g, "").slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique.sort(
    (a, b) => b.impact - a.impact || PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority]
  );
}

export function compose(items: Item[], type: ProjectType): Composed {
  return {
    brief: composeBrief(items, type),
    checklist: composeChecklist(items),
    questions: composeQuestions(items),
  };
}

// ------------------------------------------------------------------ formats

export const RECOMMENDED_QUESTION_COUNT = 7;

export type Tone = "friendly" | "formal";

export function questionsAsList(questions: Question[]): string {
  return questions.map((q, i) => `${i + 1}. ${q.text}`).join("\n");
}

export function questionsAsMessage(questions: Question[], tone: Tone): string {
  const list = questionsAsList(questions);
  if (tone === "formal") {
    return [
      "Dear [Client name],",
      "",
      "Thank you for sharing the details of your project. Before I prepare a quotation and timeline, could you please confirm the following points?",
      "",
      list,
      "",
      "Once I have your answers, I will send over a written brief for your approval.",
      "",
      "Kind regards,",
      "[Your name]",
    ].join("\n");
  }
  return [
    "Hi [Client name],",
    "",
    "Thanks for reaching out, this sounds like a great project! To make sure I build exactly what you have in mind, could you help me with a few quick questions?",
    "",
    list,
    "",
    "Once I have these, I'll send you a short written brief to confirm everything before we start.",
    "",
    "Thanks!",
    "[Your name]",
  ].join("\n");
}

export function briefAsText(brief: BriefField[], markdown: boolean): string {
  const lines: string[] = [];
  lines.push(markdown ? "# Project brief (draft)" : "PROJECT BRIEF (DRAFT)");
  lines.push("");
  for (const f of brief) {
    lines.push(markdown ? `## ${f.label}` : f.label.toUpperCase());
    lines.push(f.value.split("\n").map((l) => (markdown ? l.replace(/^•\s/, "- ") : l)).join("\n"));
    lines.push("");
  }
  lines.push(markdown ? "_Draft generated with BriefReady. Items marked “To be confirmed” still need the client's answer._" : "Draft generated with BriefReady. Items marked 'To be confirmed' still need the client's answer.");
  return lines.join("\n");
}

export function checklistAsText(entries: (ChecklistEntry & { done?: boolean })[], markdown: boolean): string {
  return entries.map((e) => (markdown ? `- [${e.done ? "x" : " "}] ${e.text}` : `${e.done ? "☑" : "☐"} ${e.text}`)).join("\n");
}

const STATUS_LABEL = { confirmed: "Confirmed", unclear: "Unclear", missing: "Missing" } as const;

export function fullReport(args: {
  request: string;
  projectTypeLabel: string;
  items: Item[];
  brief: BriefField[];
  checklist: (ChecklistEntry & { done?: boolean })[];
  questions: Question[];
}): string {
  const { request, projectTypeLabel, items, brief, checklist, questions } = args;
  const out: string[] = [];
  out.push("# BriefReady review");
  out.push("");
  out.push(`**Project type:** ${projectTypeLabel}`);
  out.push("");
  out.push("## Original request");
  out.push("");
  out.push(request.split("\n").map((l) => `> ${l}`).join("\n"));
  out.push("");
  for (const status of ["confirmed", "unclear", "missing"] as const) {
    const group = items.filter((it) => it.status === status);
    if (!group.length) continue;
    out.push(`## ${STATUS_LABEL[status]} (${group.length})`);
    out.push("");
    for (const it of group) {
      const quotes = it.evidence.map((e) => `“${e.quote}”`).join(", ");
      out.push(`- **${it.statement}**${quotes ? `: ${quotes}` : ""}${it.note ? `  \n  _${it.note}_` : ""}`);
    }
    out.push("");
  }
  out.push(briefAsText(brief, true).replace(/^# .*\n\n/, "## Draft brief\n\n").replace(/^## /gm, "### ").replace(/^### Draft brief/m, "## Draft brief"));
  out.push("");
  out.push("## Deliverables checklist");
  out.push("");
  out.push(checklist.length ? checklistAsText(checklist, true) : "_No confirmed deliverables yet._");
  out.push("");
  out.push("## Questions for the client");
  out.push("");
  out.push(questionsAsList(questions));
  return out.join("\n");
}

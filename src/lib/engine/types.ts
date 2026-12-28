// Core data model for BriefReady.
// Every Confirmed or Unclear item must carry at least one piece of verified
// evidence: a verbatim span of the original request ("Quote or Query").

export type Status = "confirmed" | "unclear" | "missing";

export type Category =
  | "deliverable"
  | "page"
  | "feature"
  | "content"
  | "timeline"
  | "budget"
  | "constraint"
  | "acceptance"
  | "style"
  | "other";

export type Source = "rule" | "ai" | "user";

export type ProjectType =
  | "website"
  | "mobile_app"
  | "web_app"
  | "branding"
  | "content"
  | "general";

export interface Evidence {
  /** Exact text as it appears in the original request. */
  quote: string;
  /** Character offsets into the original request (end exclusive). */
  start: number;
  end: number;
}

export interface Item {
  id: string;
  category: Category;
  status: Status;
  /** Plain-language statement of the point. */
  statement: string;
  /** Verified evidence. Required (non-empty) for confirmed and unclear items. */
  evidence: Evidence[];
  /** Why the point matters or why it is unclear. */
  note?: string;
  /** Suggested client question for unclear / missing items. */
  question?: string;
  priority?: Priority;
  source: Source;
  /** Links the item to a decision in the project-type decision map. */
  decisionId?: string;
  /** True when the AI claimed this was confirmed but the verifier could not find the quote. */
  downgraded?: boolean;
  /** True once the user has edited the item by hand. */
  edited?: boolean;
  /** Sub-parts used to build checklist entries, e.g. individual page names. */
  parts?: string[];
  /** Impact score (1-10) for the generated question. */
  impact?: number;
}

export type VagueGroup = "subjective" | "temporal" | "hedge" | "quantity";

export interface VagueTerm {
  term: string;
  group: VagueGroup;
  reason: string;
  start: number;
  end: number;
}

export type Priority = "high" | "medium" | "low";

export interface Question {
  id: string;
  text: string;
  priority: Priority;
  /** 1-10: expected effect on cost, timeline or acceptance. */
  impact: number;
  why: string;
  itemId?: string;
}

export interface BriefField {
  key: string;
  label: string;
  value: string;
  /** "confirmed" when backed by confirmed items, otherwise "tbc". */
  state: "confirmed" | "tbc";
  /** Context shown under a TBC field, e.g. what the client actually said. */
  hint?: string;
  itemIds: string[];
}

export interface ChecklistEntry {
  id: string;
  text: string;
  itemId?: string;
}

export type AnalysisMode = "rules" | "ai";

export interface Analysis {
  request: string;
  projectType: ProjectType;
  projectTypeLabel: string;
  items: Item[];
  vagueTerms: VagueTerm[];
  mode: AnalysisMode;
  /** Number of AI claims the verifier rejected or downgraded. */
  verifierDowngrades: number;
  warnings: string[];
  generatedAt: string;
}

export interface Composed {
  brief: BriefField[];
  checklist: ChecklistEntry[];
  questions: Question[];
}

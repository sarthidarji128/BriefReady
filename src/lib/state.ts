// Workspace state. Items are the single source of truth; the brief, checklist
// and questions are derived from them, with the user's edits layered on top
// so that changing an item never silently wipes out a hand-written edit.

import { compose, type Tone } from "./engine/compose";
import type { Analysis, BriefField, Category, ChecklistEntry, Item, Question, Status } from "./engine/types";

export interface WorkState {
  analysis: Analysis;
  items: Item[];
  briefEdits: Record<string, string>;
  checklist: {
    removed: string[];
    text: Record<string, string>;
    done: Record<string, boolean>;
    added: ChecklistEntry[];
  };
  questions: {
    removed: string[];
    text: Record<string, string>;
    added: Question[];
    order: string[] | null;
  };
  tone: Tone;
  /** True once the user has changed anything by hand. */
  dirty: boolean;
}

export type Action =
  | { type: "load"; analysis: Analysis }
  | { type: "item/update"; id: string; patch: Partial<Pick<Item, "statement" | "status" | "category" | "note" | "question">> }
  | { type: "item/delete"; id: string }
  | { type: "item/add"; status: Status; category?: Category }
  | { type: "brief/edit"; key: string; value: string }
  | { type: "brief/reset"; key: string }
  | { type: "check/toggle"; id: string }
  | { type: "check/edit"; id: string; text: string }
  | { type: "check/remove"; id: string }
  | { type: "check/add"; text: string }
  | { type: "q/edit"; id: string; text: string }
  | { type: "q/remove"; id: string }
  | { type: "q/add"; text: string }
  | { type: "q/move"; id: string; dir: -1 | 1; currentOrder: string[] }
  | { type: "tone"; tone: Tone };

export function initialState(analysis: Analysis): WorkState {
  return {
    analysis,
    items: analysis.items,
    briefEdits: {},
    checklist: { removed: [], text: {}, done: {}, added: [] },
    questions: { removed: [], text: {}, added: [], order: null },
    tone: "friendly",
    dirty: false,
  };
}

let uid = 0;
const newId = (p: string) => `${p}${Date.now().toString(36)}${(uid++).toString(36)}`;

const DEFAULT_QUESTION: Record<Status, string> = {
  confirmed: "",
  unclear: "Could you clarify this point?",
  missing: "Could you tell me more about this?",
};

export function reducer(state: WorkState, action: Action): WorkState {
  switch (action.type) {
    case "load":
      return initialState(action.analysis);
    case "item/update": {
      const items = state.items.map((it) => {
        if (it.id !== action.id) return it;
        const next: Item = { ...it, ...action.patch, edited: true };
        if (action.patch.status && action.patch.status !== it.status) {
          if (action.patch.status === "confirmed") next.question = undefined;
          else next.question = it.question ?? DEFAULT_QUESTION[action.patch.status];
          if (action.patch.status === "missing") next.evidence = [];
          next.priority = next.priority ?? "medium";
          next.impact = next.impact ?? 6;
        }
        return next;
      });
      return { ...state, items, dirty: true };
    }
    case "item/delete":
      return { ...state, items: state.items.filter((it) => it.id !== action.id), dirty: true };
    case "item/add": {
      const item: Item = {
        id: newId("u"),
        category: action.category ?? "other",
        status: action.status,
        statement: "",
        evidence: [],
        source: "user",
        edited: true,
        question: action.status === "confirmed" ? undefined : "",
        priority: "medium",
        impact: 6,
      };
      return { ...state, items: [...state.items, item], dirty: true };
    }
    case "brief/edit":
      return { ...state, briefEdits: { ...state.briefEdits, [action.key]: action.value }, dirty: true };
    case "brief/reset": {
      const briefEdits = { ...state.briefEdits };
      delete briefEdits[action.key];
      return { ...state, briefEdits };
    }
    case "check/toggle":
      return {
        ...state,
        checklist: { ...state.checklist, done: { ...state.checklist.done, [action.id]: !state.checklist.done[action.id] } },
      };
    case "check/edit":
      return { ...state, checklist: { ...state.checklist, text: { ...state.checklist.text, [action.id]: action.text } }, dirty: true };
    case "check/remove":
      return {
        ...state,
        checklist: {
          ...state.checklist,
          removed: [...state.checklist.removed, action.id],
          added: state.checklist.added.filter((a) => a.id !== action.id),
        },
        dirty: true,
      };
    case "check/add":
      return {
        ...state,
        checklist: { ...state.checklist, added: [...state.checklist.added, { id: newId("cu"), text: action.text }] },
        dirty: true,
      };
    case "q/edit":
      return { ...state, questions: { ...state.questions, text: { ...state.questions.text, [action.id]: action.text } }, dirty: true };
    case "q/remove":
      return {
        ...state,
        questions: {
          ...state.questions,
          removed: [...state.questions.removed, action.id],
          added: state.questions.added.filter((q) => q.id !== action.id),
        },
        dirty: true,
      };
    case "q/add": {
      const q: Question = { id: newId("qu"), text: action.text, priority: "medium", impact: 5, why: "Added by you." };
      const order = state.questions.order ? [...state.questions.order, q.id] : null;
      return { ...state, questions: { ...state.questions, added: [...state.questions.added, q], order }, dirty: true };
    }
    case "q/move": {
      const order = [...action.currentOrder];
      const i = order.indexOf(action.id);
      const j = i + action.dir;
      if (i < 0 || j < 0 || j >= order.length) return state;
      [order[i], order[j]] = [order[j], order[i]];
      return { ...state, questions: { ...state.questions, order }, dirty: true };
    }
    case "tone":
      return { ...state, tone: action.tone };
  }
}

export interface DerivedBriefField extends BriefField {
  edited: boolean;
}

export interface Derived {
  brief: DerivedBriefField[];
  checklist: (ChecklistEntry & { done: boolean })[];
  questions: Question[];
}

export function derive(state: WorkState): Derived {
  const usable = state.items.filter((it) => it.statement.trim() !== "");
  const base = compose(usable, state.analysis.projectType);

  const brief = base.brief.map((f) => ({
    ...f,
    value: state.briefEdits[f.key] ?? f.value,
    edited: f.key in state.briefEdits,
  }));

  const checklist = [...base.checklist.filter((c) => !state.checklist.removed.includes(c.id)), ...state.checklist.added].map(
    (c) => ({ ...c, text: state.checklist.text[c.id] ?? c.text, done: !!state.checklist.done[c.id] })
  );

  let questions = [...base.questions, ...state.questions.added]
    .filter((q) => !state.questions.removed.includes(q.id))
    .map((q) => ({ ...q, text: state.questions.text[q.id] ?? q.text }))
    .filter((q) => q.text.trim() !== "" || state.questions.added.some((a) => a.id === q.id));
  if (state.questions.order) {
    const pos = new Map(state.questions.order.map((id, i) => [id, i]));
    questions = [...questions].sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6));
  }
  return { brief, checklist, questions };
}

// ---------------------------------------------------------------- persistence

const KEY = "briefready:session:v1";

export function saveSession(data: { text: string; state: WorkState | null }) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable: the app works without it */
  }
}

export function loadSession(): { text: string; state: WorkState | null } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.text !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

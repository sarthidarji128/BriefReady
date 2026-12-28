"use client";

import { useState, type Dispatch } from "react";
import {
  briefAsText,
  checklistAsText,
  fullReport,
  questionsAsList,
  questionsAsMessage,
  RECOMMENDED_QUESTION_COUNT,
  TBC,
} from "@/lib/engine/compose";
import type { Item, Question } from "@/lib/engine/types";
import type { Action, Derived, WorkState } from "@/lib/state";
import { AutoTextarea, Button, CopyButton, Icon, PriorityBadge } from "./ui";

function SectionHeader({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        {sub && <p className="mt-0.5 max-w-xl text-sm text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------- brief

export function BriefTab({ derived, dispatch }: { derived: Derived; dispatch: Dispatch<Action> }) {
  const tbcCount = derived.brief.filter((f) => f.value.trim() === TBC).length;
  return (
    <div>
      <SectionHeader
        title="Draft brief"
        sub={`Built only from confirmed points. ${tbcCount} field${tbcCount === 1 ? "" : "s"} still marked “To be confirmed”. Every field is editable.`}
        actions={
          <>
            <CopyButton label="Copy as text" getText={() => briefAsText(derived.brief, false)} />
            <CopyButton label="Copy Markdown" getText={() => briefAsText(derived.brief, true)} />
          </>
        }
      />
      <div className="space-y-3">
        {derived.brief.map((f) => {
          const tbc = f.value.trim() === TBC;
          return (
            <div
              key={f.key}
              className={`rounded-xl border bg-surface p-3.5 ${tbc ? "border-warn/40 border-l-4 border-l-warn" : "border-line border-l-4 border-l-ok"}`}
            >
              <div className="flex items-center gap-2">
                <label htmlFor={`brief-${f.key}`} className="text-[12px] font-semibold uppercase tracking-wider text-navy">
                  {f.label}
                </label>
                {tbc && <span className="rounded bg-warn-bg px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warn">To be confirmed</span>}
                {f.edited && (
                  <button
                    onClick={() => dispatch({ type: "brief/reset", key: f.key })}
                    className="ml-auto text-[11px] text-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    Reset to generated
                  </button>
                )}
              </div>
              <AutoTextarea
                id={`brief-${f.key}`}
                value={f.value}
                onChange={(e) => dispatch({ type: "brief/edit", key: f.key, value: e.target.value })}
                className={`mt-1 w-full rounded-md bg-transparent px-1 py-0.5 text-[15px] leading-relaxed hover:bg-surface-2 focus:bg-surface-2 focus:outline-none ${
                  tbc ? "italic text-warn" : "text-ink"
                }`}
              />
              {f.hint && <p className="mt-1 px-1 text-xs leading-relaxed text-muted">{f.hint}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ checklist

export function ChecklistTab({ derived, dispatch }: { derived: Derived; dispatch: Dispatch<Action> }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!draft.trim()) return;
    dispatch({ type: "check/add", text: draft.trim() });
    setDraft("");
  };
  return (
    <div>
      <SectionHeader
        title="Deliverables checklist"
        sub="Generated from confirmed points only. Unclear and missing points stay out until the client confirms them."
        actions={
          <>
            <CopyButton label="Copy as text" getText={() => checklistAsText(derived.checklist, false)} />
            <CopyButton label="Copy Markdown" getText={() => checklistAsText(derived.checklist, true)} />
          </>
        }
      />
      {derived.checklist.length === 0 && (
        <p className="mb-3 rounded-lg border border-dashed border-line px-4 py-3 text-sm text-muted">
          No confirmed deliverables yet. That is itself a finding: the request needs the client&apos;s answers before work can be scoped.
        </p>
      )}
      <ul className="space-y-1.5">
        {derived.checklist.map((c) => (
          <li key={c.id} className="group flex items-start gap-3 rounded-lg border border-line bg-surface px-3 py-2">
            <input
              type="checkbox"
              checked={c.done}
              onChange={() => dispatch({ type: "check/toggle", id: c.id })}
              className="mt-1.5 h-4 w-4 cursor-pointer accent-[var(--ok)]"
              aria-label={`Mark “${c.text}” done`}
            />
            <AutoTextarea
              value={c.text}
              onChange={(e) => dispatch({ type: "check/edit", id: c.id, text: e.target.value })}
              aria-label="Checklist item"
              className={`w-full bg-transparent py-0.5 text-[15px] focus:outline-none ${c.done ? "text-muted line-through" : "text-ink"}`}
            />
            <button
              onClick={() => dispatch({ type: "check/remove", id: c.id })}
              className="rounded p-1 text-muted opacity-60 hover:bg-miss-bg hover:text-miss group-hover:opacity-100"
              aria-label={`Remove “${c.text}”`}
            >
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a deliverable…"
          aria-label="New checklist item"
          className="h-9 flex-1 rounded-lg border border-line bg-surface px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--focus)]"
        />
        <Button type="submit" disabled={!draft.trim()}>
          <Icon name="plus" /> Add
        </Button>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ questions

export function QuestionsTab({
  derived,
  state,
  dispatch,
  items,
}: {
  derived: Derived;
  state: WorkState;
  dispatch: Dispatch<Action>;
  items: Item[];
}) {
  const [includeOptional, setIncludeOptional] = useState(false);
  const [draft, setDraft] = useState("");
  const qs = derived.questions;
  const order = qs.map((q) => q.id);
  const recommended = qs.slice(0, RECOMMENDED_QUESTION_COUNT);
  const optional = qs.slice(RECOMMENDED_QUESTION_COUNT);
  const toSend = includeOptional ? qs : recommended;
  const message = questionsAsMessage(toSend, state.tone);

  const row = (q: Question, i: number) => {
    const item = items.find((it) => it.id === q.itemId);
    return (
      <li key={q.id} className="group flex items-start gap-3 rounded-xl border border-line bg-surface p-3">
        <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-sm text-muted">{i + 1}.</span>
        <div className="min-w-0 flex-1">
          <AutoTextarea
            value={q.text}
            onChange={(e) => dispatch({ type: "q/edit", id: q.id, text: e.target.value })}
            aria-label={`Question ${i + 1}`}
            className="w-full bg-transparent text-[15px] leading-snug text-ink focus:outline-none"
          />
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <PriorityBadge priority={q.priority} />
            {item && <span>Resolves: {item.statement}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col opacity-60 group-hover:opacity-100">
          <button
            onClick={() => dispatch({ type: "q/move", id: q.id, dir: -1, currentOrder: order })}
            disabled={i === 0}
            className="rounded p-0.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
            aria-label="Move up"
          >
            <Icon name="up" />
          </button>
          <button
            onClick={() => dispatch({ type: "q/move", id: q.id, dir: 1, currentOrder: order })}
            disabled={i === qs.length - 1}
            className="rounded p-0.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
            aria-label="Move down"
          >
            <Icon name="down" />
          </button>
        </div>
        <button
          onClick={() => dispatch({ type: "q/remove", id: q.id })}
          className="rounded p-1 text-muted opacity-60 hover:bg-miss-bg hover:text-miss group-hover:opacity-100"
          aria-label="Remove question"
        >
          <Icon name="trash" />
        </button>
      </li>
    );
  };

  return (
    <div>
      <SectionHeader
        title="Questions for the client"
        sub={`Ranked by their effect on cost, timeline and sign-off. The top ${Math.min(RECOMMENDED_QUESTION_COUNT, qs.length)} are recommended, so the client actually replies.`}
        actions={<CopyButton label="Copy list" getText={() => questionsAsList(toSend)} />}
      />
      {qs.length === 0 && <p className="text-sm text-muted">No open questions. Every point is confirmed.</p>}
      <ol className="space-y-2">{recommended.map((q, i) => row(q, i))}</ol>
      {optional.length > 0 && (
        <>
          <div className="my-4 flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-muted">
            <span className="h-px flex-1 bg-line" /> Optional follow-ups ({optional.length}) <span className="h-px flex-1 bg-line" />
          </div>
          <ol className="space-y-2">{optional.map((q, i) => row(q, i + recommended.length))}</ol>
        </>
      )}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          dispatch({ type: "q/add", text: draft.trim() });
          setDraft("");
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add your own question…"
          aria-label="New question"
          className="h-9 flex-1 rounded-lg border border-line bg-surface px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--focus)]"
        />
        <Button type="submit" disabled={!draft.trim()}>
          <Icon name="plus" /> Add
        </Button>
      </form>

      <div className="mt-8 rounded-2xl border border-line bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-ink">Ready-to-send message</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-line p-0.5 text-xs" role="radiogroup" aria-label="Tone">
              {(["friendly", "formal"] as const).map((t) => (
                <button
                  key={t}
                  role="radio"
                  aria-checked={state.tone === t}
                  onClick={() => dispatch({ type: "tone", tone: t })}
                  className={`rounded-md px-2.5 py-1 capitalize ${state.tone === t ? "bg-navy text-bg" : "text-muted hover:text-ink"}`}
                >
                  {t}
                </button>
              ))}
            </div>
            {optional.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input type="checkbox" checked={includeOptional} onChange={(e) => setIncludeOptional(e.target.checked)} />
                Include follow-ups
              </label>
            )}
            <CopyButton label="Copy message" variant="primary" getText={() => message} />
          </div>
        </div>
        <pre className="whitespace-pre-wrap rounded-lg bg-surface-2 p-3 font-sans text-[14px] leading-relaxed text-ink">{message}</pre>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- export

export function ExportTab({ state, derived }: { state: WorkState; derived: Derived }) {
  const report = fullReport({
    request: state.analysis.request,
    projectTypeLabel: state.analysis.projectTypeLabel,
    items: state.items.filter((it) => it.statement.trim()),
    brief: derived.brief,
    checklist: derived.checklist,
    questions: derived.questions,
  });
  const download = () => {
    const blob = new Blob([report], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `briefready-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div>
      <SectionHeader
        title="Export"
        sub="The full review: original request, every labelled point with its evidence, the brief, the checklist and the questions. Includes all of your edits."
        actions={
          <>
            <CopyButton label="Copy report" getText={() => report} variant="primary" />
            <Button size="sm" onClick={download}>
              <Icon name="download" /> Download .md
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              Print
            </Button>
          </>
        }
      />
      <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-surface p-4 font-mono text-[12.5px] leading-relaxed text-ink">
        {report}
      </pre>
    </div>
  );
}

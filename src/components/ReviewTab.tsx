"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";
import type { Category, Item, Status, VagueTerm } from "@/lib/engine/types";
import type { Action } from "@/lib/state";
import type { Span } from "./SourcePane";
import { AutoTextarea, Button, Icon, STATUS_META, StatusBadge } from "./ui";

const CATEGORY_LABEL: Record<Category, string> = {
  deliverable: "Deliverable",
  page: "Pages",
  feature: "Feature",
  content: "Content",
  timeline: "Timeline",
  budget: "Budget",
  constraint: "Constraint",
  acceptance: "Sign-off",
  style: "Style",
  other: "Other",
};

const SOURCE_LABEL = {
  rule: "Rule engine",
  ai: "Deep review · verified",
  user: "Added by you",
} as const;

type Filter = "all" | Status | "vague";

export function ReviewTab({
  items,
  vague,
  dispatch,
  activeIds,
  onQuote,
  onClearActive,
}: {
  items: Item[];
  vague: VagueTerm[];
  dispatch: Dispatch<Action>;
  activeIds: string[];
  onQuote: (span: Span) => void;
  onClearActive: () => void;
}) {
  const [chosen, setChosen] = useState<Filter>("all");
  // When the user clicks a highlight, make sure the matching items are visible.
  const hidden = activeIds.length > 0 && chosen !== "all" && items.some((i) => activeIds.includes(i.id) && i.status !== chosen);
  const filter: Filter = hidden ? "all" : chosen;
  const setFilter = (f: Filter) => {
    setChosen(f);
    onClearActive();
  };
  const counts = {
    confirmed: items.filter((i) => i.status === "confirmed").length,
    unclear: items.filter((i) => i.status === "unclear").length,
    missing: items.filter((i) => i.status === "missing").length,
  };

  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All", count: items.length },
    { id: "confirmed", label: "Confirmed", count: counts.confirmed },
    { id: "unclear", label: "Unclear", count: counts.unclear },
    { id: "missing", label: "Missing", count: counts.missing },
    { id: "vague", label: "Vague terms", count: vague.length },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter items">
        {filters.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition ${
              filter === f.id ? "bg-ink text-bg ring-transparent" : "bg-surface text-muted ring-line backdrop-blur hover:text-ink hover:ring-line-strong"
            }`}
          >
            {f.label} <span className="opacity-70">{f.count}</span>
          </button>
        ))}
      </div>

      {filter === "vague" ? (
        <VagueList vague={vague} onQuote={onQuote} />
      ) : (
        (["confirmed", "unclear", "missing"] as Status[])
          .filter((s) => filter === "all" || filter === s)
          .map((status) => (
            <section key={status} className="mb-8">
              <div className="mb-3 flex items-center gap-3">
                <StatusBadge status={status} />
                <span className="text-[13px] text-muted">{STATUS_META[status].desc}</span>
                <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
              </div>
              <ul className="space-y-2">
                {items
                  .filter((i) => i.status === status)
                  .map((it) => (
                    <ItemCard key={it.id} item={it} dispatch={dispatch} active={activeIds.includes(it.id)} onQuote={onQuote} />
                  ))}
                {items.filter((i) => i.status === status).length === 0 && (
                  <li className="rounded-2xl border border-dashed border-line px-4 py-3 text-sm text-faint">Nothing here.</li>
                )}
              </ul>
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => dispatch({ type: "item/add", status })}>
                <Icon name="plus" /> Add {STATUS_META[status].label.toLowerCase()} point
              </Button>
            </section>
          ))
      )}
    </div>
  );
}

function ItemCard({
  item,
  dispatch,
  active,
  onQuote,
}: {
  item: Item;
  dispatch: Dispatch<Action>;
  active: boolean;
  onQuote: (span: Span) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active]);

  const sourceLabel = item.edited && item.source !== "user" ? "Edited by you" : SOURCE_LABEL[item.source];

  return (
    <li
      ref={ref}
      className={`glass rise group relative overflow-hidden rounded-2xl p-4 pl-5 transition duration-200 hover:-translate-y-px hover:border-line-strong ${
        active ? "flash !border-accent" : ""
      }`}
    >
      <span className={`absolute inset-y-3 left-0 w-[3px] rounded-r-full ${STATUS_META[item.status].bar} opacity-80`} aria-hidden />
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`status-${item.id}`}>
          Status
        </label>
        <select
          id={`status-${item.id}`}
          value={item.status}
          onChange={(e) => dispatch({ type: "item/update", id: item.id, patch: { status: e.target.value as Status } })}
          className={`cursor-pointer rounded-full border-0 py-0.5 pl-2.5 pr-7 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${STATUS_META[item.status].cls}`}
        >
          <option value="confirmed">Confirmed</option>
          <option value="unclear">Unclear</option>
          <option value="missing">Missing</option>
        </select>
        <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">{CATEGORY_LABEL[item.category]}</span>
        <span className="ml-auto flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] text-muted">
          {item.source === "ai" && <Icon name="shield" className="h-3.5 w-3.5" />}
          {sourceLabel}
        </span>
        <button
          onClick={() => dispatch({ type: "item/delete", id: item.id })}
          className="rounded p-1 text-muted opacity-60 transition hover:bg-miss-bg hover:text-miss group-hover:opacity-100"
          aria-label={`Delete “${item.statement || "new point"}”`}
          title="Delete"
        >
          <Icon name="trash" />
        </button>
      </div>

      <label className="sr-only" htmlFor={`stmt-${item.id}`}>
        Statement
      </label>
      <AutoTextarea
        id={`stmt-${item.id}`}
        value={item.statement}
        placeholder="Describe the point…"
        onChange={(e) => dispatch({ type: "item/update", id: item.id, patch: { statement: e.target.value } })}
        className="mt-2 w-full rounded-lg bg-transparent px-1.5 py-1 text-[15.5px] font-medium leading-snug tracking-[-0.005em] text-ink transition hover:bg-surface-2 focus:bg-surface-2 focus:outline-none"
      />

      {item.evidence.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {item.evidence.map((e) => (
            <button
              key={`${e.start}-${e.end}`}
              onClick={() => onQuote({ start: e.start, end: e.end })}
              className="group/q inline-flex max-w-full items-start gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-left font-serif text-[14px] italic text-ink/85 ring-1 ring-inset ring-line transition hover:text-ink hover:ring-accent/60"
              title="Show in the original request"
            >
              <Icon name="quote" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="line-clamp-2">{e.quote}</span>
            </button>
          ))}
        </div>
      )}
      {item.status === "missing" && item.evidence.length === 0 && (
        <p className="mt-1 px-1.5 text-xs text-faint">Not mentioned anywhere in the request.</p>
      )}
      {item.downgraded && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warn-bg px-2.5 py-1.5 text-xs text-warn ring-1 ring-inset ring-warn/20">
          <Icon name="shield" className="mt-px h-3.5 w-3.5 shrink-0" />
          <strong>Verifier:</strong> the deep review called this confirmed, but its quote was not found in the request, so it was downgraded.
        </p>
      )}
      {item.note && !item.downgraded && <p className="mt-1.5 px-1.5 text-[13px] leading-relaxed text-muted">{item.note}</p>}
      {item.status !== "confirmed" && (
        <div className="mt-2.5 flex items-start gap-2.5 rounded-xl bg-gradient-to-r from-accent/10 to-transparent px-3 py-2 ring-1 ring-inset ring-accent/15">
          <span className="mt-0.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-accent">
            <Icon name="question" className="h-3.5 w-3.5" /> Ask
          </span>
          <label className="sr-only" htmlFor={`q-${item.id}`}>
            Question for the client
          </label>
          <AutoTextarea
            id={`q-${item.id}`}
            value={item.question ?? ""}
            placeholder="Question to ask the client…"
            onChange={(e) => dispatch({ type: "item/update", id: item.id, patch: { question: e.target.value } })}
            className="w-full bg-transparent text-[13.5px] leading-snug text-ink focus:outline-none"
          />
        </div>
      )}
    </li>
  );
}

function VagueList({ vague, onQuote }: { vague: VagueTerm[]; onQuote: (span: Span) => void }) {
  if (!vague.length) return <p className="text-sm text-muted">No vague terms found.</p>;
  return (
    <ul className="space-y-2">
      {vague.map((v) => (
        <li key={`${v.start}-${v.end}`} className="glass rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => onQuote({ start: v.start, end: v.end })}
              className="rounded bg-warn-mark px-1.5 font-serif text-[15px] italic text-ink underline decoration-warn decoration-dotted underline-offset-4 hover:brightness-95"
            >
              {v.term}
            </button>
            <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">{v.group}</span>
          </div>
          <p className="mt-1 text-[13px] text-muted">{v.reason}</p>
        </li>
      ))}
    </ul>
  );
}

"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Item, VagueTerm } from "@/lib/engine/types";

export interface Span {
  start: number;
  end: number;
}

interface Mark extends Span {
  kind: "confirmed" | "unclear" | "vague";
  itemId?: string;
  label: string;
}

interface Piece extends Span {
  text: string;
  marks: Mark[];
}

function buildPieces(text: string, marks: Mark[]): Piece[] {
  const cuts = new Set<number>([0, text.length]);
  for (const m of marks) {
    cuts.add(Math.max(0, Math.min(text.length, m.start)));
    cuts.add(Math.max(0, Math.min(text.length, m.end)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const pieces: Piece[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    pieces.push({ start, end, text: text.slice(start, end), marks: marks.filter((m) => m.start < end && m.end > start) });
  }
  return pieces;
}

export function SourcePane({
  text,
  items,
  vague,
  selected,
  onPick,
}: {
  text: string;
  items: Item[];
  vague: VagueTerm[];
  selected: Span | null;
  onPick: (span: Span, itemIds: string[]) => void;
}) {
  const marks = useMemo<Mark[]>(() => {
    const out: Mark[] = [];
    for (const it of items) {
      if (it.status === "missing") continue;
      for (const e of it.evidence) out.push({ start: e.start, end: e.end, kind: it.status, itemId: it.id, label: it.statement });
    }
    for (const v of vague) out.push({ start: v.start, end: v.end, kind: "vague", label: `Vague: “${v.term}”. ${v.reason}` });
    return out;
  }, [items, vague]);

  const pieces = useMemo(() => buildPieces(text, marks), [text, marks]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selected) return;
    containerRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  return (
    <div ref={containerRef} className="font-serif text-[18px] leading-[1.9] text-ink whitespace-pre-wrap break-words">
      {pieces.map((p) => {
        if (p.marks.length === 0) return <span key={p.start}>{p.text}</span>;
        const hasUnclear = p.marks.some((m) => m.kind === "unclear");
        const hasConfirmed = p.marks.some((m) => m.kind === "confirmed");
        const hasVague = p.marks.some((m) => m.kind === "vague");
        const isSelected = !!selected && p.start < selected.end && p.end > selected.start;
        const bg = hasUnclear ? "bg-warn-mark" : hasConfirmed ? "bg-ok-mark" : "";
        const underline = hasVague ? "underline decoration-warn decoration-dotted decoration-2 underline-offset-4" : "";
        const itemIds = [...new Set(p.marks.map((m) => m.itemId).filter(Boolean) as string[])];
        const title = [...new Set(p.marks.map((m) => m.label))].join("\n");
        return (
          <mark
            key={p.start}
            data-selected={isSelected ? "true" : undefined}
            title={title}
            role="button"
            tabIndex={0}
            aria-label={`${p.text}: ${title}`}
            onClick={() => onPick({ start: p.start, end: p.end }, itemIds)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPick({ start: p.start, end: p.end }, itemIds);
              }
            }}
            className={`cursor-pointer rounded-[5px] px-[2px] py-[1px] text-inherit transition duration-200 [box-decoration-break:clone] ${bg || "bg-transparent"} ${underline} ${
              isSelected ? "outline-2 outline-offset-2 outline-accent shadow-[0_0_0_6px_color-mix(in_srgb,var(--accent)_18%,transparent)] outline" : "hover:brightness-110"
            }`}
          >
            {p.text}
          </mark>
        );
      })}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { Status } from "@/lib/engine/types";
import { StatusBadge } from "./ui";

// A scripted, illustrative walk-through for the landing page. It shows the
// shape of the output; the real analysis runs when the user submits a request.
type Seg = { text: string; kind?: Exclude<Status, "missing"> };

const SEGMENTS: Seg[] = [
  { text: "Need a " },
  { text: "modern", kind: "unclear" },
  { text: " " },
  { text: "website", kind: "confirmed" },
  { text: " " },
  { text: "ASAP", kind: "unclear" },
  { text: ". It should have a " },
  { text: "home page, menu and contact page", kind: "confirmed" },
  { text: ". " },
  { text: "Online orders if possible", kind: "unclear" },
  { text: ". Budget is " },
  { text: "around 40k", kind: "unclear" },
  { text: "." },
];

const OUTPUTS: { status: Status; text: string; after: number }[] = [
  { status: "unclear", text: "Style: “modern” needs reference examples", after: 1 },
  { status: "confirmed", text: "Deliverable: website", after: 3 },
  { status: "unclear", text: "Deadline: what exact date is “ASAP”?", after: 5 },
  { status: "confirmed", text: "Pages: Home, Menu, Contact", after: 7 },
  { status: "unclear", text: "Online ordering: in scope or later?", after: 9 },
  { status: "unclear", text: "Budget: firm limit, and which currency?", after: 11 },
  { status: "missing", text: "Who writes the page copy?", after: 13 },
  { status: "missing", text: "How many revision rounds?", after: 13 },
];

const STEP_MS = 650;
const HOLD_STEPS = 6;

export function LiveDemo() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      const t = setTimeout(() => setStep(SEGMENTS.length), 0);
      return () => clearTimeout(t);
    }
    const id = setInterval(() => setStep((s) => (s >= SEGMENTS.length + HOLD_STEPS ? 0 : s + 1)), STEP_MS);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="mt-6 grid gap-4 md:grid-cols-[1.1fr_1fr]">
      <div className="rounded-2xl bg-surface-2 p-5 ring-1 ring-inset ring-line">
        <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">Client message</p>
        <p className="font-serif text-[16.5px] leading-[1.9] text-ink">
          {SEGMENTS.map((s, i) => {
            const shown = s.kind && i < step;
            const bg = s.kind === "confirmed" ? "var(--ok-mark)" : "var(--warn-mark)";
            return (
              <span
                key={i}
                className="rounded-[4px] transition-[background-size] duration-500 ease-out"
                style={
                  s.kind
                    ? {
                        backgroundImage: `linear-gradient(${bg}, ${bg})`,
                        backgroundRepeat: "no-repeat",
                        backgroundSize: shown ? "100% 100%" : "0% 100%",
                        padding: "1px 2px",
                      }
                    : undefined
                }
              >
                {s.text}
              </span>
            );
          })}
          <span className={`ml-0.5 inline-block h-5 w-[2px] translate-y-1 bg-accent ${step < SEGMENTS.length ? "pulse-dot" : "opacity-0"}`} />
        </p>
      </div>
      <ul className="space-y-1.5" aria-label="Example output">
        {OUTPUTS.map((o) => {
          const shown = step >= o.after;
          return (
            <li
              key={o.text}
              className="flex items-center gap-2.5 rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-ink ring-1 ring-inset ring-line transition-all duration-500"
              style={{ opacity: shown ? 1 : 0.18, transform: shown ? "none" : "translateY(4px)", filter: shown ? "none" : "blur(1px)" }}
            >
              <StatusBadge status={o.status} className="shrink-0" />
              <span className="truncate">{o.text}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

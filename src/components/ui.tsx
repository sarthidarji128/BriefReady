"use client";

import { useEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from "react";
import type { Priority, Status } from "@/lib/engine/types";

export const STATUS_META: Record<Status, { label: string; cls: string; dot: string; bar: string; text: string; desc: string }> = {
  confirmed: {
    label: "Confirmed",
    cls: "bg-ok-bg text-ok ring-1 ring-inset ring-ok/20",
    dot: "bg-ok shadow-[0_0_8px_var(--ok)]",
    bar: "bg-ok",
    text: "text-ok",
    desc: "Stated explicitly by the client, with a quote to prove it.",
  },
  unclear: {
    label: "Unclear",
    cls: "bg-warn-bg text-warn ring-1 ring-inset ring-warn/25",
    dot: "bg-warn shadow-[0_0_8px_var(--warn)]",
    bar: "bg-warn",
    text: "text-warn",
    desc: "Mentioned, but vague, hedged, approximate or relative.",
  },
  missing: {
    label: "Missing",
    cls: "bg-miss-bg text-miss ring-1 ring-inset ring-miss/20",
    dot: "bg-miss shadow-[0_0_8px_var(--miss)]",
    bar: "bg-miss",
    text: "text-miss",
    desc: "An important decision the request does not mention.",
  },
};

export function StatusBadge({ status, className = "" }: { status: Status; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${m.cls} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} aria-hidden />
      {m.label}
    </span>
  );
}

const PRIORITY_CLS: Record<Priority, string> = {
  high: "bg-gradient-accent text-accent-ink",
  medium: "bg-surface-2 text-ink ring-1 ring-inset ring-line",
  low: "bg-surface-2 text-muted",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.1em] ${PRIORITY_CLS[priority]}`}>
      {priority}
    </span>
  );
}

export function Button({
  children,
  onClick,
  variant = "secondary",
  size = "md",
  type = "button",
  disabled,
  title,
  className = "",
  ...rest
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  type?: "button" | "submit";
  disabled?: boolean;
  title?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const v = {
    primary:
      "bg-gradient-accent text-accent-ink font-semibold shadow-[0_8px_24px_-8px_var(--accent),inset_0_1px_0_rgba(255,255,255,0.25)] hover:shadow-[0_10px_30px_-6px_var(--accent),inset_0_1px_0_rgba(255,255,255,0.3)] hover:-translate-y-px active:translate-y-0",
    secondary: "glass text-ink hover:border-line-strong hover:bg-surface-2",
    ghost: "text-muted hover:text-ink hover:bg-surface-2",
  }[variant];
  const s = { sm: "h-8 px-3 text-xs", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-[15px]" }[size];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-all duration-200 disabled:pointer-events-none disabled:opacity-40 ${v} ${s} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers that block the async clipboard API.
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function CopyButton({
  getText,
  label = "Copy",
  variant = "secondary",
  size = "sm",
}: {
  getText: () => string;
  label?: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
}) {
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 1800);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <Button
      variant={variant}
      size={size}
      onClick={async () => setState((await copyText(getText())) ? "ok" : "fail")}
      aria-label={label}
    >
      {state === "ok" ? <Icon name="check" className={`h-4 w-4 ${variant === "primary" ? "" : "text-ok"}`} /> : <Icon name="copy" />}
      <span aria-live="polite">{state === "ok" ? "Copied" : state === "fail" ? "Copy failed" : label}</span>
    </Button>
  );
}

/** Textarea that grows with its content. */
export function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} className={`resize-none overflow-hidden ${props.className ?? ""}`} />;
}

/** Circular progress ring with a gradient stroke. */
export function ScoreRing({ value, size = 64, stroke = 6, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  const id = `ring-${size}`;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} role="img" aria-label={label ?? `${Math.round(pct)}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={id} x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="55%" stopColor="var(--accent-2)" />
            <stop offset="100%" stopColor="var(--ok)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: "stroke-dashoffset 900ms cubic-bezier(0.2,0.7,0.2,1)" }}
        />
      </svg>
      <span className="absolute font-display text-[22px] leading-none tabular-nums text-ink">{Math.round(pct)}</span>
    </div>
  );
}

const PATHS: Record<string, string> = {
  copy: "M8 8h10v12H8zM6 16H4V4h12v2",
  check: "M5 12l5 5L20 7",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  back: "M15 6l-6 6 6 6",
  arrow: "M5 12h14M13 6l6 6-6 6",
  quote: "M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6",
  info: "M12 8h.01M11 12h1v5h1M12 3a9 9 0 110 18 9 9 0 010-18z",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 018 0v3",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
  question: "M9.5 9a2.5 2.5 0 115 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01M12 3a9 9 0 110 18 9 9 0 010-18z",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  printer: "M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z",
  github: "M9 19c-4 1.5-4-2-6-2.5m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.2 4.2 0 00-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 00-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 00-.1 3.2A4.6 4.6 0 004 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21",
};

export function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={PATHS[name] ?? ""} />
    </svg>
  );
}

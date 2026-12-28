"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from "react";
import { analyzeWithRules, MAX_REQUEST_LENGTH } from "@/lib/engine/analyze";
import type { Analysis } from "@/lib/engine/types";
import { SAMPLES } from "@/lib/samples";
import { clearSession, derive, initialState, loadSession, reducer, saveSession, type Action, type WorkState } from "@/lib/state";
import { LiveDemo } from "./LiveDemo";
import { BriefTab, ChecklistTab, ExportTab, QuestionsTab } from "./OutputTabs";
import { ReviewTab } from "./ReviewTab";
import { SourcePane, type Span } from "./SourcePane";
import { Button, Icon, ScoreRing, StatusBadge, STATUS_META } from "./ui";

type Tab = "review" | "brief" | "checklist" | "questions" | "export";

interface AiStatus {
  enabled: boolean | null;
  pending: boolean;
  /** An AI result that arrived after the user had started editing. */
  waiting: Analysis | null;
  message: string | null;
  /** When the current AI request started (for the elapsed-time indicator). */
  startedAt: number | null;
}

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "warn";
}

const REPO_URL = "https://github.com/sarthidarji128/BriefReady";
/**
 * Where the API lives. Split deployment: set NEXT_PUBLIC_API_URL on Vercel to the
 * Render backend URL. Unset: same-origin Next.js route (local dev, single host).
 */
const API_URL = `${(process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "")}/api/analyze`;
/** Render's free tier can take ~50 s to wake up; the rule-based review is shown meanwhile. */
const AI_TIMEOUT_MS = 75_000;

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = AI_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return { res, data: await res.json() };
  } finally {
    clearTimeout(timer);
  }
}
/** Short reveal so the user sees the request being read; skipped for reduced motion. */
const SCAN_MS = 900;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function BriefReadyApp() {
  // This component renders on the client only (see AppLoader), so the saved
  // session can be read synchronously when state is first created.
  const [text, setText] = useState(() => loadSession()?.text ?? "");
  const [work, setWork] = useState<WorkState | null>(() => loadSession()?.state ?? null);
  const [mask, setMask] = useState(true);
  const [scanning, setScanning] = useState<string | null>(null);
  const [ai, setAi] = useState<AiStatus>({ enabled: null, pending: false, waiting: null, message: null, startedAt: null });
  const [toast, setToast] = useState<Toast | null>(null);
  const notify = useCallback((text: string, tone: Toast["tone"] = "ok") => setToast({ id: Date.now(), text, tone }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);
  const requestSeq = useRef(0);
  const workRef = useRef<WorkState | null>(null);
  useEffect(() => {
    workRef.current = work;
  }, [work]);

  useEffect(() => {
    // Also wakes a sleeping backend, so it is ready by the time the user submits.
    fetchJson(API_URL)
      .then(({ data: d }) => setAi((a) => ({ ...a, enabled: !!d.aiEnabled })))
      .catch(() => setAi((a) => ({ ...a, enabled: false })));
  }, []);

  /** AI review, merged through the verifier on the server. Never blocks the rule-based result. */
  const requestAi = useCallback(
    async (trimmed: string, seq: number, minDelay: number) => {
      setAi((a) => ({ ...a, waiting: null, message: null, pending: true, startedAt: Date.now() }));
      try {
        const { res, data } = await fetchJson(API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: trimmed, mask }),
        });
        if (seq !== requestSeq.current) return;
        if (!res.ok) throw new Error(data?.error || "Request failed");
        const analysis: Analysis = data.analysis;
        if (!data.ai?.used) {
          const note = analysis.warnings.find((w) => /AI|rate-limited/i.test(w));
          setAi((a) => ({
            ...a,
            pending: false,
            startedAt: null,
            enabled: data.ai?.reason === "not-configured" ? false : a.enabled,
            message: note ?? null,
          }));
          return;
        }
        await new Promise((r) => setTimeout(r, minDelay));
        if (seq !== requestSeq.current) return;
        const secs = Math.max(1, Math.round((data.ai.ms ?? 0) / 1000));
        const verified = analysis.verifierDowngrades
          ? `${analysis.verifierDowngrades} unsupported claim${analysis.verifierDowngrades === 1 ? "" : "s"} downgraded`
          : "every quote verified";
        if (workRef.current?.dirty) {
          setAi((a) => ({ ...a, pending: false, startedAt: null, waiting: analysis }));
          notify("The AI review is ready. Apply it when you’re done editing.");
        } else {
          setWork(initialState(analysis));
          setAi((a) => ({ ...a, pending: false, startedAt: null, message: null }));
          notify(`AI review applied in ${secs}s · ${verified}`);
        }
      } catch {
        if (seq !== requestSeq.current) return;
        setAi((a) => ({
          ...a,
          pending: false,
          startedAt: null,
          message: "The AI review could not be reached. The rule-based review below is complete and grounded.",
        }));
      }
    },
    [mask, notify]
  );

  const run = useCallback(
    (input: string) => {
      const trimmed = input.trim();
      if (!trimmed) return;
      const seq = ++requestSeq.current;
      // 1. Instant, fully grounded rule-based review.
      const rules = analyzeWithRules(trimmed);
      setAi((a) => ({ ...a, waiting: null, message: null, pending: false, startedAt: null }));
      const reveal = prefersReducedMotion() ? 0 : SCAN_MS;
      setScanning(reveal ? trimmed : null);
      setTimeout(() => {
        if (seq !== requestSeq.current) return;
        setScanning(null);
        setWork(initialState(rules));
      }, reveal);
      // 2. AI review in the background.
      if (ai.enabled !== false) void requestAi(trimmed, seq, reveal + 50);
    },
    [ai.enabled, requestAi]
  );

  const retryAi = useCallback(() => {
    const request = workRef.current?.analysis.request;
    if (!request) return;
    void requestAi(request, requestSeq.current, 0);
  }, [requestAi]);

  // Drafts live only in this browser tab (sessionStorage).
  useEffect(() => {
    saveSession({ text, state: work });
  }, [text, work]);

  const reset = () => {
    requestSeq.current++;
    setScanning(null);
    setWork(null);
    setAi((a) => ({ ...a, pending: false, waiting: null, message: null, startedAt: null }));
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header aiEnabled={ai.enabled} onHome={work ? reset : undefined} />
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-20 sm:px-6">
        {scanning ? (
          <Scanning text={scanning} />
        ) : work ? (
          <Workspace
            key={work.analysis.generatedAt}
            work={work}
            setWork={setWork}
            ai={ai}
            onApplyAi={() => {
              if (ai.waiting) setWork(initialState(ai.waiting));
              setAi((a) => ({ ...a, waiting: null }));
            }}
            onDismissAi={() => setAi((a) => ({ ...a, waiting: null }))}
            onRetryAi={retryAi}
            onNew={reset}
          />
        ) : (
          <InputScreen
            text={text}
            setText={setText}
            mask={mask}
            setMask={setMask}
            aiEnabled={ai.enabled}
            onSubmit={() => run(text)}
            onClear={() => {
              setText("");
              clearSession();
            }}
          />
        )}
      </main>
      <Footer />
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4" role="status" aria-live="polite">
          <div
            key={toast.id}
            className="glass-strong rise pointer-events-auto flex items-center gap-2.5 rounded-full px-4 py-2.5 text-sm text-ink shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)]"
          >
            <span className={`grid h-5 w-5 place-items-center rounded-full ${toast.tone === "ok" ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn"}`}>
              <Icon name={toast.tone === "ok" ? "check" : "info"} className="h-3.5 w-3.5" />
            </span>
            {toast.text}
            <button onClick={() => setToast(null)} className="ml-1 text-faint hover:text-ink" aria-label="Dismiss">
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------- AI status

function AiStatusStrip({ ai, onRetry }: { ai: AiStatus; onRetry: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ai.pending) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ai.pending]);

  if (ai.pending) {
    const secs = ai.startedAt ? Math.max(0, Math.round((now - ai.startedAt) / 1000)) : 0;
    return (
      <div className="glass relative mb-5 overflow-hidden rounded-2xl px-4 py-3">
        <div className="shimmer absolute inset-0 opacity-60" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-3 text-sm">
          <span className="relative grid h-7 w-7 place-items-center rounded-lg bg-violet/15 text-violet">
            <Icon name="spark" className="h-4 w-4" />
            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-violet pulse-dot" />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-ink">AI is double-checking every point</p>
            <p className="text-xs text-muted">
              The rule-based review below is already complete. The AI review is merged in when it arrives
              {secs > 12 ? " (the free server may be waking up)" : ""}.
            </p>
          </div>
          <span className="ml-auto font-mono text-xs tabular-nums text-faint">{secs}s</span>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-line">
          <div className="h-full w-1/3 animate-[br-slide_1.6s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-violet to-transparent" />
        </div>
      </div>
    );
  }
  if (ai.message && ai.enabled !== false) {
    return (
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-warn-bg px-4 py-3 text-sm ring-1 ring-inset ring-warn/25">
        <Icon name="info" className="h-4 w-4 shrink-0 text-warn" />
        <span className="min-w-0 flex-1 text-ink">{ai.message}</span>
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <Icon name="spark" /> Retry AI review
        </Button>
      </div>
    );
  }
  return null;
}

// ------------------------------------------------------------ top questions

function TopQuestions({ questions, onOpen }: { questions: { id: string; text: string; priority: string }[]; onOpen: () => void }) {
  if (!questions.length) return null;
  return (
    <div className="glass mt-4 rounded-3xl p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-faint">
          <Icon name="question" className="h-3.5 w-3.5 text-accent" /> Ask these first
        </h2>
        <button onClick={onOpen} className="flex items-center gap-1 text-xs font-medium text-muted transition hover:text-ink">
          All questions <Icon name="arrow" className="h-3.5 w-3.5" />
        </button>
      </div>
      <ol className="space-y-2">
        {questions.slice(0, 3).map((q, i) => (
          <li key={q.id} className="flex gap-3 text-[13.5px] leading-snug text-ink">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-ink font-mono text-[10px] text-bg">{i + 1}</span>
            <span>{q.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------- shell

function Logo() {
  return (
    <span className="relative grid h-8 w-8 place-items-center overflow-hidden rounded-[10px] bg-gradient-accent text-accent-ink shadow-[0_6px_18px_-6px_var(--accent)]">
      <Icon name="quote" className="h-[18px] w-[18px]" />
      <span className="absolute inset-0 rounded-[10px] ring-1 ring-inset ring-white/25" />
    </span>
  );
}

function Header({ aiEnabled, onHome }: { aiEnabled: boolean | null; onHome?: () => void }) {
  return (
    <header className="no-print sticky top-0 z-30 px-3 pt-3 sm:px-5">
      <div className="glass-strong mx-auto flex h-14 max-w-[1440px] items-center gap-3 rounded-2xl px-3 sm:px-4">
        <button onClick={onHome} disabled={!onHome} className="flex items-center gap-2.5 disabled:cursor-default" aria-label="BriefReady home">
          <Logo />
          <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink">BriefReady</span>
        </button>
        <span className="hidden h-5 w-px bg-line md:block" />
        <span className="hidden text-[13px] text-muted md:inline">Quote or Query: every point is quoted, or asked.</span>
        <div className="ml-auto flex items-center gap-2">
          {aiEnabled !== null && (
            <span
              className="hidden items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-medium text-muted ring-1 ring-inset ring-line sm:inline-flex"
              title={
                aiEnabled
                  ? "AI proposes points; a deterministic verifier checks every quote before anything counts as confirmed."
                  : "Running on the built-in rule engine. Every point is grounded in the request text."
              }
            >
              <span className={`h-1.5 w-1.5 rounded-full ${aiEnabled ? "bg-violet shadow-[0_0_8px_var(--violet)]" : "bg-ok shadow-[0_0_8px_var(--ok)]"}`} />
              {aiEnabled ? "AI + verifier" : "Rule engine · online"}
            </span>
          )}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Icon name="github" /> <span className="hidden sm:inline">Source</span>
          </a>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="no-print mx-auto w-full max-w-[1440px] px-6 pb-8 pt-4">
      <div className="flex flex-col items-center justify-between gap-2 border-t border-line pt-6 text-xs text-faint sm:flex-row">
        <p className="flex items-center gap-1.5">
          <Icon name="lock" className="h-3.5 w-3.5" /> Nothing is stored on a server. Drafts stay in this browser tab until you close it or press “Clear”.
        </p>
        <p>Built by Sarthi Darji (team TheVision) · HackTheFuture 2026</p>
      </div>
    </footer>
  );
}

// --------------------------------------------------------------- input screen

function InputScreen({
  text,
  setText,
  mask,
  setMask,
  aiEnabled,
  onSubmit,
  onClear,
}: {
  text: string;
  setText: (t: string) => void;
  mask: boolean;
  setMask: (m: boolean) => void;
  aiEnabled: boolean | null;
  onSubmit: () => void;
  onClear: () => void;
}) {
  const over = text.length > MAX_REQUEST_LENGTH;
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="mx-auto max-w-[1180px]">
      <section className="mx-auto max-w-[860px] pt-14 text-center sm:pt-20">
        <span className="rise inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1 text-xs font-medium text-muted ring-1 ring-inset ring-line backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-accent pulse-dot" />
          Brief review for freelancers and small agencies
        </span>
        <h1 className="rise mt-6 font-display text-[46px] leading-[0.98] tracking-[-0.02em] text-ink sm:text-[78px]" style={{ animationDelay: "60ms" }}>
          Know what your client <em className="text-gradient pr-1">actually</em> asked for.
        </h1>
        <p className="rise mx-auto mt-6 max-w-[640px] text-[16.5px] leading-relaxed text-muted sm:text-lg" style={{ animationDelay: "120ms" }}>
          Paste a vague request. Get back what is <span className="font-medium text-ok">confirmed</span>, what is{" "}
          <span className="font-medium text-warn">unclear</span> and what is <span className="font-medium text-miss">missing</span>, each
          quoted from the client&apos;s own words, with a draft brief, a checklist and the questions to send back.
        </p>
      </section>

      <form
        className="rise relative mx-auto mt-10 max-w-[860px]"
        style={{ animationDelay: "180ms" }}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <label htmlFor="request" className="sr-only">
          Project request
        </label>
        <div className="glow-border glass-strong rounded-[22px] p-2">
          <textarea
            id="request"
            ref={ref}
            value={text}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onSubmit();
            }}
            rows={6}
            placeholder="Paste the client's message here…  e.g. “Hi! We need a modern website for our bakery ASAP. Home page, menu and contact page. Budget is around 40k.”"
            className="block min-h-[168px] w-full resize-y rounded-2xl bg-transparent px-4 py-3.5 font-serif text-[18px] leading-relaxed text-ink placeholder:text-faint focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-3 px-2 pb-1 pt-2">
            <span className={`font-mono text-[11px] tabular-nums ${over ? "text-miss" : "text-faint"}`}>
              {text.length.toLocaleString()} / {MAX_REQUEST_LENGTH.toLocaleString()}
            </span>
            {aiEnabled && (
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted" title="Emails and phone numbers are hidden from the AI model. Offsets are preserved.">
                <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} className="accent-[var(--accent)]" />
                Mask emails &amp; phone numbers before AI analysis
              </label>
            )}
            <div className="ml-auto flex items-center gap-2">
              {text && (
                <Button variant="ghost" size="md" onClick={onClear}>
                  Clear
                </Button>
              )}
              <Button type="submit" variant="primary" size="md" disabled={!text.trim()}>
                Review request
                <span className="hidden items-center gap-0.5 rounded-md bg-black/15 px-1.5 py-0.5 font-mono text-[10px] sm:inline-flex">⌘↵</span>
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <span className="mr-1 text-xs text-faint">Try an example</span>
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setText(s.text);
                ref.current?.focus();
              }}
              className="glass rounded-full px-3.5 py-1.5 text-[13px] text-ink transition hover:-translate-y-px hover:border-line-strong"
            >
              {s.label}
            </button>
          ))}
        </div>
      </form>

      {/* Bento: how it works */}
      <section className="mt-24 grid gap-4 lg:grid-cols-6" aria-label="How BriefReady works">
        <div className="glass ring-gradient relative overflow-hidden rounded-3xl p-6 lg:col-span-4 lg:row-span-2">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-faint">Live preview</p>
          <h2 className="mt-2 font-display text-3xl tracking-[-0.01em] text-ink">Every word is accounted for.</h2>
          <p className="mt-1 max-w-md text-sm text-muted">The request is read clause by clause. Each phrase becomes a confirmed fact, an open question, or a gap.</p>
          <LiveDemo />
        </div>
        <BentoTile
          className="lg:col-span-2"
          icon="shield"
          title="Quote or Query"
          body="A point is confirmed only if its quote appears in the request, character for character. If the AI invents a quote, the verifier downgrades it."
        />
        <BentoTile
          className="lg:col-span-2"
          icon="question"
          title="Questions that get answered"
          body="One question per open decision, ranked by effect on cost, timeline and sign-off. The top seven become a ready-to-send message."
        />
        {(["confirmed", "unclear", "missing"] as const).map((s, i) => (
          <div key={s} className="glass rounded-3xl p-5 lg:col-span-2">
            <StatusBadge status={s} />
            <p className="mt-3 text-[14px] leading-relaxed text-muted">
              {
                [
                  "Stated plainly and quoted. Only these go into the brief and the checklist.",
                  "Mentioned, but vague (“modern”), hedged (“if possible”) or relative (“ASAP”).",
                  "Decisions the request never settles: copywriting, revisions, hosting and more.",
                ][i]
              }
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}

function BentoTile({ icon, title, body, className = "" }: { icon: string; title: string; body: string; className?: string }) {
  return (
    <div className={`glass group rounded-3xl p-6 transition hover:-translate-y-0.5 ${className}`}>
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface-2 text-accent ring-1 ring-inset ring-line transition group-hover:scale-105">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
      <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{body}</p>
    </div>
  );
}

// ------------------------------------------------------------------- scanning

function Scanning({ text }: { text: string }) {
  const steps = ["Splitting the request into clauses", "Checking every quote against the original", "Mapping decisions the client did not mention"];
  return (
    <div className="mx-auto max-w-[760px] pt-20" role="status" aria-live="polite">
      <div className="glass-strong relative overflow-hidden rounded-3xl p-7">
        <div className="scanline" aria-hidden />
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-faint">Reading the request</p>
        <p className="mt-3 line-clamp-6 font-serif text-[17px] leading-[1.8] text-ink/80">{text}</p>
        <ul className="mt-6 space-y-2.5 border-t border-line pt-5">
          {steps.map((s, i) => (
            <li key={s} className="rise flex items-center gap-3 text-sm text-muted" style={{ animationDelay: `${i * 220}ms` }}>
              <span className="relative grid h-5 w-5 place-items-center">
                <span className="absolute inset-0 rounded-full bg-accent/20 pulse-dot" />
                <span className="h-2 w-2 rounded-full bg-accent" />
              </span>
              {s}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ workspace

function Workspace({
  work,
  setWork,
  ai,
  onApplyAi,
  onDismissAi,
  onRetryAi,
  onNew,
}: {
  work: WorkState;
  setWork: (fn: (w: WorkState | null) => WorkState | null) => void;
  ai: AiStatus;
  onApplyAi: () => void;
  onDismissAi: () => void;
  onRetryAi: () => void;
  onNew: () => void;
}) {
  const [state, dispatchLocal] = useReducer(reducer, work);
  const [tab, setTabState] = useState<Tab>("review");
  const navRef = useRef<HTMLElement>(null);
  // Switching view brings the tab bar back into sight if the user had scrolled past it.
  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    const nav = navRef.current;
    if (nav && (nav.getBoundingClientRect().top < 0 || nav.getBoundingClientRect().top > window.innerHeight * 0.7)) {
      window.scrollTo({ top: window.scrollY + nav.getBoundingClientRect().top - 96, behavior: "smooth" });
    }
  }, []);
  const [selected, setSelected] = useState<Span | null>(null);
  const [activeIds, setActiveIds] = useState<string[]>([]);

  // Keep the parent copy in sync (for session persistence and AI merge decisions).
  useEffect(() => {
    setWork(() => state);
  }, [state, setWork]);

  const dispatch: Dispatch<Action> = dispatchLocal;
  const derived = useMemo(() => derive(state), [state]);
  const { analysis, items } = state;

  const counts = {
    confirmed: items.filter((i) => i.status === "confirmed").length,
    unclear: items.filter((i) => i.status === "unclear").length,
    missing: items.filter((i) => i.status === "missing").length,
  };
  const total = counts.confirmed + counts.unclear + counts.missing;
  // Share of points that are settled; unclear points count for half (mentioned, not settled).
  const readiness = total ? ((counts.confirmed + counts.unclear * 0.5) / total) * 100 : 0;

  const tabs: { id: Tab; label: string; icon: string; badge?: number }[] = [
    { id: "review", label: "Review", icon: "eye", badge: items.length },
    { id: "brief", label: "Brief", icon: "doc" },
    { id: "checklist", label: "Checklist", icon: "list", badge: derived.checklist.length },
    { id: "questions", label: "Questions", icon: "question", badge: derived.questions.length },
    { id: "export", label: "Export", icon: "download" },
  ];

  // Keyboard: 1–5 switch views when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input, textarea, select, [contenteditable]")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 5) setTab((["review", "brief", "checklist", "questions", "export"] as Tab[])[n - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setTab]);

  return (
    <div className="pt-6">
      {/* Summary bar */}
      <div className="glass rise mb-5 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-3xl px-5 py-4">
        <div className="flex items-center gap-4">
          <ScoreRing value={readiness} label={`Brief readiness ${Math.round(readiness)} out of 100`} />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">Brief readiness</p>
            <p className="mt-0.5 text-sm text-ink">
              {readiness >= 75 ? "Nearly ready to scope" : readiness >= 45 ? "Needs a few answers" : "Too vague to quote yet"}
            </p>
            <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
              <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium text-ink ring-1 ring-inset ring-line">{analysis.projectTypeLabel}</span>
              <span
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 ring-1 ring-inset ${
                  analysis.mode === "ai" ? "bg-violet/10 text-violet ring-violet/25" : "ring-line"
                }`}
              >
                <Icon name={analysis.mode === "ai" ? "spark" : "shield"} className="h-3.5 w-3.5" />
                {analysis.mode === "ai" ? "AI review, checked by the verifier" : "Rule engine"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-stretch gap-2">
          {(["confirmed", "unclear", "missing"] as const).map((s) => (
            <div key={s} className="min-w-[92px] rounded-2xl bg-surface-2 px-3.5 py-2.5 ring-1 ring-inset ring-line">
              <div className={`font-display text-[30px] leading-none tabular-nums ${STATUS_META[s].text}`}>{counts[s]}</div>
              <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">{STATUS_META[s].label}</div>
            </div>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Button variant="secondary" size="md" onClick={onNew}>
            <Icon name="back" /> New request
          </Button>
          <Button variant="primary" size="md" onClick={() => setTab("questions")}>
            Ask the client <Icon name="arrow" />
          </Button>
        </div>
      </div>

      <AiStatusStrip ai={ai} onRetry={onRetryAi} />

      {(ai.waiting || analysis.warnings.length > 0 || (ai.message && ai.enabled === false)) && (
        <div className="mb-5 space-y-2">
          {ai.waiting && (
            <div className="glass ring-gradient flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
              <Icon name="spark" className="h-4 w-4 text-violet" />
              <span className="text-ink">The AI review is ready. Applying it will replace your edits.</span>
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="ghost" onClick={onDismissAi}>
                  Keep my edits
                </Button>
                <Button size="sm" variant="primary" onClick={onApplyAi}>
                  Apply AI review
                </Button>
              </div>
            </div>
          )}
          {[...(ai.message && ai.enabled === false ? [ai.message] : []), ...analysis.warnings.filter((w) => w !== ai.message)].map((w) => (
            <p key={w} className="flex items-start gap-2 rounded-xl bg-surface-2 px-3.5 py-2 text-[13px] text-muted ring-1 ring-inset ring-line">
              <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" /> {w}
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Original request */}
        <aside className="lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-108px)] lg:self-start lg:overflow-auto no-scrollbar">
          <div className="glass rounded-3xl p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-faint">
                <Icon name="quote" className="h-3.5 w-3.5 text-accent" /> Original request
              </h2>
              <span className="text-[11.5px] text-faint">Click a highlight to trace it</span>
            </div>
            <SourcePane
              text={analysis.request}
              items={items}
              vague={analysis.vagueTerms}
              selected={selected}
              onPick={(span, ids) => {
                setSelected(span);
                setActiveIds(ids);
                if (ids.length) setTab("review");
              }}
            />
            <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-4 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-5 rounded-full bg-ok-mark ring-1 ring-inset ring-ok/30" /> Confirmed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-5 rounded-full bg-warn-mark ring-1 ring-inset ring-warn/30" /> Unclear
              </span>
              <span className="flex items-center gap-1.5">
                <span className="underline decoration-warn decoration-dotted decoration-2 underline-offset-4">vague</span> Vague term
              </span>
            </div>
          </div>
          <TopQuestions questions={derived.questions} onOpen={() => setTab("questions")} />
        </aside>

        {/* Review and outputs */}
        <section className="min-w-0">
          <nav ref={navRef} className="glass no-scrollbar mb-5 flex gap-1 overflow-x-auto rounded-2xl p-1" role="tablist" aria-label="Views">
            {tabs.map((t, i) => {
              const on = tab === t.id;
              return (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(t.id)}
                  title={`${t.label} (press ${i + 1})`}
                  className={`flex shrink-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-200 ${
                    on ? "bg-ink text-bg shadow-[0_6px_16px_-8px_rgba(0,0,0,0.5)]" : "text-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <Icon name={t.icon} className="h-4 w-4" />
                  {t.label}
                  {t.badge !== undefined && (
                    <span className={`rounded-full px-1.5 text-[10.5px] tabular-nums ${on ? "bg-bg/20" : "bg-surface-2"}`}>{t.badge}</span>
                  )}
                  <kbd className={`hidden 2xl:inline ${on ? "border-bg/30 text-bg/70" : ""}`}>{i + 1}</kbd>
                </button>
              );
            })}
          </nav>
          <div role="tabpanel" key={tab} className="rise">
            {tab === "review" && (
              <ReviewTab
                items={items}
                vague={analysis.vagueTerms}
                dispatch={dispatch}
                activeIds={activeIds}
                onQuote={(span) => {
                  setSelected(span);
                  setActiveIds([]);
                }}
                onClearActive={() => setActiveIds([])}
              />
            )}
            {tab === "brief" && <BriefTab derived={derived} dispatch={dispatch} />}
            {tab === "checklist" && <ChecklistTab derived={derived} dispatch={dispatch} />}
            {tab === "questions" && <QuestionsTab derived={derived} state={state} dispatch={dispatch} items={items} />}
            {tab === "export" && <ExportTab state={state} derived={derived} />}
          </div>
        </section>
      </div>
    </div>
  );
}

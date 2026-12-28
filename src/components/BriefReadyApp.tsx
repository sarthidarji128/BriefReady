"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from "react";
import { analyzeWithRules, MAX_REQUEST_LENGTH } from "@/lib/engine/analyze";
import type { Analysis } from "@/lib/engine/types";
import { SAMPLES } from "@/lib/samples";
import { clearSession, derive, initialState, loadSession, reducer, saveSession, type Action, type WorkState } from "@/lib/state";
import { BriefTab, ChecklistTab, ExportTab, QuestionsTab } from "./OutputTabs";
import { ReviewTab } from "./ReviewTab";
import { SourcePane, type Span } from "./SourcePane";
import { Button, Icon, StatusBadge } from "./ui";

type Tab = "review" | "brief" | "checklist" | "questions" | "export";

interface AiStatus {
  enabled: boolean | null;
  pending: boolean;
  /** An AI result that arrived after the user had started editing. */
  waiting: Analysis | null;
  message: string | null;
}

const REPO_URL = "https://github.com/sarthidarji128/BriefReady";

export default function BriefReadyApp() {
  // This component renders on the client only (see AppLoader), so the saved
  // session can be read synchronously when state is first created.
  const [text, setText] = useState(() => loadSession()?.text ?? "");
  const [work, setWork] = useState<WorkState | null>(() => loadSession()?.state ?? null);
  const [mask, setMask] = useState(true);
  const [ai, setAi] = useState<AiStatus>({ enabled: null, pending: false, waiting: null, message: null });
  const requestSeq = useRef(0);
  const workRef = useRef<WorkState | null>(null);
  useEffect(() => {
    workRef.current = work;
  }, [work]);

  useEffect(() => {
    fetch("/api/analyze")
      .then((r) => r.json())
      .then((d) => setAi((a) => ({ ...a, enabled: !!d.aiEnabled })))
      .catch(() => setAi((a) => ({ ...a, enabled: false })));
  }, []);

  const run = useCallback(
    async (input: string) => {
      const trimmed = input.trim();
      if (!trimmed) return;
      const seq = ++requestSeq.current;
      // 1. Instant, fully grounded rule-based review.
      const rules = analyzeWithRules(trimmed);
      setWork(initialState(rules));
      setAi((a) => ({ ...a, waiting: null, message: null, pending: a.enabled !== false }));
      if (ai.enabled === false) return;
      // 2. AI review, merged through the verifier on the server.
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: trimmed, mask }),
        });
        const data = await res.json();
        if (seq !== requestSeq.current) return;
        if (!res.ok) throw new Error(data?.error || "Request failed");
        const analysis: Analysis = data.analysis;
        if (!data.ai?.used) {
          const note = analysis.warnings.find((w) => /AI|rate-limited/i.test(w));
          setAi((a) => ({ ...a, pending: false, enabled: data.ai?.reason === "not-configured" ? false : a.enabled, message: note ?? null }));
          return;
        }
        if (workRef.current?.dirty) {
          setAi((a) => ({ ...a, pending: false, waiting: analysis }));
        } else {
          setWork(initialState(analysis));
          setAi((a) => ({ ...a, pending: false, message: null }));
        }
      } catch {
        if (seq !== requestSeq.current) return;
        setAi((a) => ({ ...a, pending: false, message: "The AI review could not be reached. The rule-based review below is complete and grounded." }));
      }
    },
    [ai.enabled, mask]
  );

  // Drafts live only in this browser tab (sessionStorage).
  useEffect(() => {
    saveSession({ text, state: work });
  }, [text, work]);

  const reset = () => {
    requestSeq.current++;
    setWork(null);
    setAi((a) => ({ ...a, pending: false, waiting: null, message: null }));
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header aiEnabled={ai.enabled} onHome={work ? reset : undefined} />
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-16 sm:px-6">
        {work ? (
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
    </div>
  );
}

// ---------------------------------------------------------------------- shell

function Header({ aiEnabled, onHome }: { aiEnabled: boolean | null; onHome?: () => void }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 sm:px-6">
        <button onClick={onHome} disabled={!onHome} className="flex items-center gap-2 disabled:cursor-default" aria-label="BriefReady home">
          <span className="grid h-7 w-7 place-items-center rounded-md bg-navy text-bg">
            <Icon name="quote" className="h-4 w-4" />
          </span>
          <span className="text-[17px] font-semibold tracking-tight text-ink">BriefReady</span>
        </button>
        <span className="hidden text-sm text-muted md:inline">· Quote or Query</span>
        <div className="ml-auto flex items-center gap-2">
          {aiEnabled !== null && (
            <span
              className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-muted sm:inline-flex"
              title={
                aiEnabled
                  ? "Claude proposes points; a deterministic verifier checks every quote before anything counts as confirmed."
                  : "Running on the built-in rule engine. Every point is grounded in the request text."
              }
            >
              <Icon name={aiEnabled ? "spark" : "shield"} className="h-3.5 w-3.5" />
              {aiEnabled ? "AI + verifier" : "Rule engine"}
            </span>
          )}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-muted hover:bg-surface-2 hover:text-ink"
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
    <footer className="border-t border-line py-6 text-center text-xs text-muted">
      <p>
        BriefReady never stores your request on a server. Drafts stay in this browser tab until you close it or press “Clear”.
      </p>
      <p className="mt-1">Built by Sarthi Darji (team TheVision) for HackTheFuture 2026.</p>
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
  return (
    <div className="mx-auto max-w-3xl pt-10 sm:pt-16">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Project brief review</p>
      <h1 className="mt-3 font-serif text-4xl leading-[1.1] text-ink sm:text-[52px]">
        Know what your client <em>actually</em> asked for.
      </h1>
      <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-muted">
        Paste a project request from chat or email. BriefReady separates what is <strong className="text-ok">confirmed</strong> from
        what is <strong className="text-warn">unclear</strong> or <strong className="text-miss">missing</strong>, quotes the
        client&apos;s own words, and drafts a brief, a checklist and the questions to send back. It never fills a gap with a guess.
      </p>

      <form
        className="mt-8"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <label htmlFor="request" className="sr-only">
          Project request
        </label>
        <div className="rounded-2xl border border-line bg-surface p-2 shadow-sm focus-within:ring-2 focus-within:ring-[var(--focus)]">
          <textarea
            id="request"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onSubmit();
            }}
            rows={8}
            placeholder="e.g. “Hi! We need a modern website for our bakery ASAP. Home page, menu and contact page. Budget is around 40k…”"
            className="block w-full resize-y rounded-xl bg-transparent px-3 py-2.5 font-serif text-[17px] leading-relaxed text-ink placeholder:text-muted/70 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-2 pt-2">
            <span className={`text-xs ${over ? "text-miss" : "text-muted"}`}>
              {text.length.toLocaleString()} / {MAX_REQUEST_LENGTH.toLocaleString()}
            </span>
            {aiEnabled && (
              <label className="flex items-center gap-1.5 text-xs text-muted" title="Emails and phone numbers are hidden from the AI model. Offsets are preserved.">
                <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} />
                Mask emails &amp; phone numbers before AI analysis
              </label>
            )}
            <div className="ml-auto flex gap-2">
              {text && (
                <Button variant="ghost" size="md" onClick={onClear}>
                  Clear
                </Button>
              )}
              <Button type="submit" variant="primary" size="md" disabled={!text.trim()}>
                Review request <span className="hidden text-xs opacity-70 sm:inline">⌘↵</span>
              </Button>
            </div>
          </div>
        </div>
      </form>

      <div className="mt-5">
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">Or try an example</p>
        <div className="flex flex-wrap gap-2">
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              onClick={() => setText(s.text)}
              className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink transition hover:border-accent hover:text-accent"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-12 grid gap-3 sm:grid-cols-3">
        {(
          [
            ["confirmed", "Quoted from the request. Only these go into the brief and checklist."],
            ["unclear", "Mentioned, but vague (“modern”), hedged (“if possible”) or relative (“ASAP”)."],
            ["missing", "Decisions the request never settles, such as content, revisions or hosting."],
          ] as const
        ).map(([s, d]) => (
          <div key={s} className="rounded-xl border border-line bg-surface p-4">
            <StatusBadge status={s} />
            <p className="mt-2 text-sm leading-relaxed text-muted">{d}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-xl border border-line bg-surface-2 p-4 text-sm leading-relaxed text-muted">
        <strong className="text-ink">Quote or Query.</strong> Every point is either anchored to the client&apos;s exact words or turned into
        a question. When AI is used, a verifier checks each quote character by character; anything it cannot find is downgraded,
        never presented as fact.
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
  onNew,
}: {
  work: WorkState;
  setWork: (fn: (w: WorkState | null) => WorkState | null) => void;
  ai: AiStatus;
  onApplyAi: () => void;
  onDismissAi: () => void;
  onNew: () => void;
}) {
  const [state, dispatchLocal] = useReducer(reducer, work);
  const [tab, setTab] = useState<Tab>("review");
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

  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: "review", label: "Review", badge: items.length },
    { id: "brief", label: "Brief" },
    { id: "checklist", label: "Checklist", badge: derived.checklist.length },
    { id: "questions", label: "Questions", badge: derived.questions.length },
    { id: "export", label: "Export" },
  ];

  return (
    <div className="pt-6">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onNew}>
          <Icon name="back" /> New request
        </Button>
        <span className="rounded-full bg-navy/10 px-2.5 py-1 text-xs font-semibold text-navy">{analysis.projectTypeLabel}</span>
        <span className="flex items-center gap-1 text-xs text-muted">
          <Icon name={analysis.mode === "ai" ? "spark" : "shield"} className="h-3.5 w-3.5" />
          {analysis.mode === "ai" ? "AI review, checked by the verifier" : "Rule-engine review"}
          {ai.pending && <span className="ml-1 animate-pulse text-accent">· AI review in progress…</span>}
        </span>
      </div>

      {(ai.waiting || ai.message || analysis.warnings.length > 0) && (
        <div className="mb-5 space-y-2">
          {ai.waiting && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-surface px-4 py-3 text-sm">
              <Icon name="spark" className="h-4 w-4 text-accent" />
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
          {[...(ai.message ? [ai.message] : []), ...analysis.warnings.filter((w) => w !== ai.message)].map((w) => (
            <p key={w} className="flex items-start gap-2 rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-muted">
              <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" /> {w}
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Original request */}
        <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-auto">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[12px] font-semibold uppercase tracking-wider text-navy">Original request</h2>
              <span className="text-xs text-muted">Click a highlight to see its points</span>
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
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded-sm bg-ok-mark" /> Confirmed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-5 rounded-sm bg-warn-mark" /> Unclear
              </span>
              <span className="flex items-center gap-1.5">
                <span className="underline decoration-warn decoration-dotted decoration-2 underline-offset-4">vague</span> Vague term
              </span>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {(["confirmed", "unclear", "missing"] as const).map((s) => (
              <div key={s} className="rounded-xl border border-line bg-surface px-3 py-2.5">
                <div className="text-2xl font-semibold tabular-nums text-ink">{counts[s]}</div>
                <StatusBadge status={s} className="mt-1" />
              </div>
            ))}
          </div>
        </aside>

        {/* Review and outputs */}
        <section className="min-w-0">
          <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label="Views">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition ${
                  tab === t.id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {t.label}
                {t.badge !== undefined && <span className="rounded-full bg-surface-2 px-1.5 text-[11px] tabular-nums text-muted">{t.badge}</span>}
              </button>
            ))}
          </nav>
          <div role="tabpanel">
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

# BriefReady

**Turn a vague client request into an honest project brief.**

Paste a project request from chat or email. BriefReady separates what is **confirmed** from what is **unclear** or **missing**, quotes the client's own words for every point, and drafts a brief, a deliverables checklist and the questions to send back. It never fills a gap with a guess.

Built by **Sarthi Darji** (team **TheVision**) for **HackTheFuture 2026**, Round 2.

![BriefReady landing page](docs/home.jpg)

## Try it in 30 seconds

1. Open the app and click **Bakery website** under the input box (or paste any request).
2. Press **Review request**.
3. Click any highlighted phrase in the original request to see the points it produced. Click any quote chip to find it in the request.
4. Change a status, edit any text, then open **Brief**, **Checklist** and **Questions**. Your edits flow through.
5. On **Questions**, pick a tone and press **Copy message**. That is the reply to send the client.

No sign-in, no setup. Keys **1–5** switch views.

![Workspace](docs/workspace-dark.jpg)

## The core idea: Quote or Query

Every point is either anchored to the client's exact words or turned into a question.

| Status | Meaning | Goes into the brief? |
|---|---|---|
| **Confirmed** | Stated plainly, with a quote that appears verbatim in the request | Yes |
| **Unclear** | Mentioned, but vague ("modern"), hedged ("if possible"), approximate ("around 40k") or relative ("ASAP") | No, it becomes a question |
| **Missing** | A decision that projects of this type need, and the request never mentions (copywriting, revisions, hosting…) | No, it becomes a question |

A deterministic **grounding verifier** checks every quote character by character (ignoring only case, whitespace runs and quote/dash styles). If a model claims something is confirmed and its quote is not in the request, the point is **downgraded** and the UI says so. When the AI and the rules disagree, the more cautious status wins.

## Features (Round 2)

- **Highlighted original request.** Confirmed (green) and unclear (amber) spans, dotted underlines on vague terms. Tracing works both ways: highlight to points, quote to highlight.
- **Review board.** Every point with status, category, quotes, reason and a suggested question. Change status, edit, delete or add points.
- **Draft brief.** Nine standard fields built **only** from confirmed points. Everything else reads "To be confirmed", with a hint saying why. Every field is editable, with reset.
- **Deliverables checklist.** Generated from confirmed points only. Tick, edit, remove, add.
- **Client questions.** One per open decision, ranked by effect on cost, timeline and sign-off. The top 7 are recommended. Reorder, edit, add. Friendly or formal ready-to-send message.
- **Export.** Copy the brief, checklist or questions as text or Markdown. Download or print the full report.
- **Brief readiness score.** Share of settled points, with unclear points counting half.
- **Works without AI.** The rule engine runs instantly in the browser. With a free Google Gemini API key, Gemini's review is merged through the verifier on the server.
- **Privacy.** Nothing is stored on a server. Drafts live in `sessionStorage` (this tab only). Emails and phone numbers can be masked before AI analysis.
- **Accessible.** Keyboard-operable highlights, labelled controls, light and dark themes, reduced-motion support, responsive down to 360 px.

## Architecture

```
Frontend: Vercel (Next.js)                        Backend: Render (Express, Node)
┌──────────────────────────────────────┐        ┌───────────────────────────────────────┐
│ Rule engine  (instant, offline)      │  POST  │ Rule engine (same code)               │
│   classify → extract → decision maps │ ─────▶ │ PII mask → Gemini (JSON schema mode)  │
│ Review UI · Brief · Checklist · Q's  │  CORS  │ Grounding verifier → merge            │
│ Edits in a reducer, sessionStorage   │ ◀───── │ Falls back to rules on any failure    │
└──────────────────────────────────────┘        └───────────────────────────────────────┘
```

The API key lives only on the backend. The frontend reads `NEXT_PUBLIC_API_URL` to find it; if that is unset, it uses the built-in Next.js route `/api/analyze` (same handler), so a single-host deploy also works. There is no database: requests are never stored.

| Path | What it does |
|---|---|
| `src/lib/engine/verify.ts` | Grounding verifier: normalised verbatim matching mapped back to original offsets |
| `src/lib/engine/lexicon.ts` | Vague-term lexicon (subjective, temporal, hedge, open-list, deferred, quantity, approximate) with false-positive guards |
| `src/lib/engine/decisions.ts` | Project-type classifier and per-type decision maps (website, mobile app, web app, branding, content, general) |
| `src/lib/engine/extract.ts` | Extractors for deliverables, pages, features, timeline, budget, responsibilities, constraints, exclusions |
| `src/lib/engine/analyze.ts` | Orchestrates the rule engine; every non-missing item must carry valid evidence |
| `src/lib/engine/merge.ts` | Merges an AI result: verifies quotes, reconciles with rules (cautious status wins), keeps uncovered decisions |
| `src/lib/engine/compose.ts` | Brief, checklist, ranked questions, message templates, Markdown report |
| `src/lib/ai.ts` | Gemini call in JSON-schema mode, Zod validation of the reply, timeout, quota and safety-block handling |
| `src/lib/api/handler.ts` | Framework-free API logic: validation, rate limit, masking, AI with graceful fallback |
| `server/index.ts` | Express backend for Render: CORS allow-list, `/health`, `/api/analyze` |
| `src/app/api/analyze/route.ts` | Same handler as a Next.js route (local dev or single-host deploy) |
| `src/lib/state.ts` | Reducer for all edits; derived brief, checklist and questions |

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Express 5 · Google Gen AI SDK (`gemini-4-hydrogen` with automatic fallbacks, JSON-schema output) · Zod · Vitest.

## Run locally

```bash
npm install
npm run dev          # frontend + built-in API route  → http://localhost:3000
```

To run the separate backend as in production:

```bash
cp .env.example .env.local          # put GEMINI_API_KEY here (optional)
npm run dev:api                     # Express API → http://localhost:8080
NEXT_PUBLIC_API_URL=http://localhost:8080 npm run dev
```

A free Gemini key comes from Google AI Studio (aistudio.google.com/apikey). Without a key, everything still works on the rule engine.

```bash
npm test             # 48 unit tests: verifier, engine invariants, composer, AI merge, Gemini parsing, API handler, PII masking
npm run eval         # metrics over the annotated set → eval/RESULTS.md
npm run typecheck && npm run lint && npm run build
```

## Deploy: backend on Render, frontend on Vercel

**1. Backend (Render).** Dashboard → **New → Blueprint** → select this repository. `render.yaml` sets everything up. When asked, enter:

| Variable | Value |
|---|---|
| `GEMINI_API_KEY` | your Gemini key (stays on Render, never in the browser) |
| `ALLOWED_ORIGINS` | your Vercel URL, e.g. `https://briefready.vercel.app` (add it after step 2, then redeploy) |

Check `https://<your-service>.onrender.com/health` returns `{"ok":true}`.

**2. Frontend (Vercel).** vercel.com/new → import this repository (preset: Next.js). Add one environment variable, then deploy:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://<your-service>.onrender.com` |

**3.** Put the Vercel URL into `ALLOWED_ORIGINS` on Render, then open the Vercel URL in a private window to confirm it works without sign-in.

Render's free tier sleeps after inactivity, and the first request can take about 50 seconds. BriefReady shows the rule-based review instantly and adds the AI review when the backend responds. Opening the page also wakes the backend.

## Evaluation

`npm run eval` runs the engine over 10 hand-annotated requests and reports the metrics from the Round 1 plan. Current results are in [`eval/RESULTS.md`](eval/RESULTS.md): 0% false confirmations and 100% citation validity on this set. **Caveat:** the set is synthetic and was annotated by the developer, and the rules were tuned on it. The history section in that file lists the first-run numbers.

## Changes from the Round 1 plan

| Plan | Built | Why |
|---|---|---|
| Next.js front end + separate FastAPI (Python, Pydantic) service | One Next.js app with an API route; engine in TypeScript, validation with Zod | One deploy, no cold-start gap between services, and the engine can run in the browser |
| Model as the main analyser; rule layer as a degraded "offline mode" | Rule engine runs first in the browser and gives a complete grounded review instantly; the AI review upgrades it and is optional | Output appears immediately and the live link works with no API key; AI never blocks the workflow |
| No accounts or cloud storage (out of scope) | Unchanged; drafts kept in the browser tab so a refresh loses nothing | Keeps the privacy stance and the no-sign-in rule while protecting the user's edits |
| Not in the plan | Brief readiness score, scanning transition, keys 1–5, light and dark themes | Added after using the prototype, to make the state of a brief readable at a glance |

## Round 3: next three improvements

1. **Reply loop.** Paste the client's answers. BriefReady maps each answer to its open question, re-verifies quotes against the reply, and promotes points to confirmed with the new evidence. Then the brief is regenerated, with a version history.
2. **Scope-change detector.** Compare new client messages with the agreed brief and flag additions ("can you also add a blog?") as change requests, with their effect on timeline and budget.
3. **Custom intake standards.** Let a freelancer or agency edit the decision maps (their own must-ask list per project type), add project types, and evaluate on a held-out set annotated by other freelancers.

## Disclosures

- **Boilerplate.** The project was scaffolded with `create-next-app` (first commit, unmodified). Everything after that commit was written during the Round 2 build window.
- **AI assistance.** Development was assisted by Claude (Anthropic) through Claude Code, for code generation, review and testing. Design decisions, product scope and final review are the author's.
- **Third-party libraries:** listed in `package.json`. Fonts: Geist, Instrument Serif and Source Serif 4 via `next/font`.
- **Evaluation data** is synthetic (see Evaluation above). No user-testing results are claimed here.

## License

MIT

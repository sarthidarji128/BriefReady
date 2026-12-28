// BriefReady API: standalone Express server for Render (or any Node host).
//
//   GET  /health        → liveness probe for Render
//   GET  /api/analyze   → { aiEnabled, provider, model }
//   POST /api/analyze   → { text, mask? } → { analysis, ai }
//
// Environment: GEMINI_API_KEY (optional), GEMINI_MODEL, ALLOWED_ORIGINS, PORT.
// Nothing is stored: there is no database and requests are not logged.

import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { handleAnalyze, handleStatus } from "../src/lib/api/handler";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // Render sits behind one proxy; gives the real client IP for rate limiting.

// CORS: comma-separated list of allowed frontend origins, e.g.
// ALLOWED_ORIGINS=https://briefready.vercel.app,http://localhost:3000
// Unset means any origin (fine for local testing; set it in production).
// Entries are normalised, so "brief-x.vercel.app", "https://brief-x.vercel.app/" and
// "https://brief-x.vercel.app/some/path" all mean the origin https://brief-x.vercel.app.
function normaliseOrigin(raw: string): string {
  const v = raw.trim().replace(/^["']|["']$/g, "");
  if (!v) return "";
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).origin.toLowerCase();
  } catch {
    return "";
  }
}
const allowed = (process.env.ALLOWED_ORIGINS || "").split(/[,\s]+/).map(normaliseOrigin).filter(Boolean);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowed.length === 0 || allowed.includes(origin.toLowerCase())) return cb(null, true);
      origin = origin.toLowerCase();
      // Also allow Vercel preview deployments of an allowed project: *.vercel.app with the same prefix.
      const ok = allowed.some((a) => a.endsWith(".vercel.app") && origin.endsWith(".vercel.app") && origin.startsWith(a.replace(".vercel.app", "-")));
      cb(null, ok);
    },
    methods: ["GET", "POST", "OPTIONS"],
    maxAge: 86400,
  })
);
app.use(express.json({ limit: "64kb" }));

app.get("/", (_req, res) => {
  res.json({ name: "BriefReady API", health: "/health", endpoints: ["GET /api/analyze", "POST /api/analyze"] });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/analyze", (_req, res) => {
  const r = handleStatus();
  res.status(r.status).json(r.body);
});

app.post("/api/analyze", async (req, res, next) => {
  try {
    const r = await handleAnalyze(req.body, req.ip || "unknown");
    res.status(r.status).json(r.body);
  } catch (error) {
    next(error);
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Malformed JSON and unexpected failures: no stack traces to clients.
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: 'Send JSON: { "text": "..." }' });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "Request body too large." });
  console.error("Unhandled error", err.message);
  res.status(500).json({ error: "Internal error" });
});

const port = Number(process.env.PORT) || 8080;
app.listen(port, () => {
  const { aiEnabled } = handleStatus().body as { aiEnabled: boolean };
  console.log(`BriefReady API listening on :${port} (AI review ${aiEnabled ? "on" : "off"})`);
  console.log(`CORS allowed origins: ${allowed.length ? allowed.join(", ") : "any"}`);
});

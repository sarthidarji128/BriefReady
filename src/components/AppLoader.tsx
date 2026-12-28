"use client";

import dynamic from "next/dynamic";

// The workspace reads the browser session on start-up, so it renders on the
// client only. The placeholder keeps the first paint stable.
const BriefReadyApp = dynamic(() => import("./BriefReadyApp"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center text-sm text-muted">Loading BriefReady…</div>
  ),
});

export default function AppLoader() {
  return <BriefReadyApp />;
}

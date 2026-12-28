import { analyzeWithRules } from "../src/lib/engine/analyze";
import { compose } from "../src/lib/engine/compose";
import { SAMPLES } from "../src/lib/samples";
const only = process.argv[2];
for (const s of SAMPLES.filter((x) => !only || x.id === only)) {
  const a = analyzeWithRules(s.text);
  console.log(`\n=== ${s.label} → ${a.projectTypeLabel}`);
  for (const it of a.items) console.log(`  [${it.status.padEnd(9)}] ${it.category.padEnd(11)} ${it.statement}  ${it.evidence.map((e) => `«${e.quote}»`).join(" ")}`);
  console.log("  vague:", a.vagueTerms.map((v) => v.term).join(", "));
  const c = compose(a.items, a.projectType);
  console.log("  Q:"); c.questions.slice(0, 8).forEach((q) => console.log(`   (${q.impact}) ${q.text}`));
  console.log("  CHECK:", c.checklist.map((x) => x.text).join(" | "));
}

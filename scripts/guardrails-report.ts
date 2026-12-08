/**
 * What the guardrails would have done to the saved outputs: no model calls, no cost.
 *
 *   pnpm guardrails:report                    # the four main 30-case runs the write-up reports
 *   pnpm guardrails:report runs/<id> …        # any saved runs
 *
 * Output guardrails (O1–O4) run over every saved case output, with citations checked against the 10-K chunk
 * index and the news snapshot (the saved runs do not keep S1's shortlist or retrieved evidence, so "not on
 * the shortlist" and "not in the retrieved evidence" are not counted here; the app enforces both).
 * Input guardrail I3 runs over the committed adversarial and benign headlines and over every snapshot
 * headline, which measures its false positives on real news.
 *
 * Writes runs/<runId>-guardrails/summary.json and summary.md (committed, like other run summaries).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { enforceOutput, screenText, type GuardrailReport } from "../src/guardrails/index.ts";
import { loadEvalData, readRunResults } from "../src/eval/load.ts";
import { newRunId } from "../src/log.ts";
import { RESULT_RUNS } from "./app-results.ts";

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : Object.values(RESULT_RUNS.main).map((id) => join("runs", id));
const { byId, refs } = loadEvalData();

interface SystemRow {
  runId: string;
  system: string;
  cases: number;
  casesChanged: number;
  picksBefore: number;
  picksAfter: number;
  removedPicks: Record<string, number>;
  removedCitations: { "10-K": number; news: number };
  sentimentUnavailable: number;
  correctedMetrics: number;
  adviceFlags: Record<string, number>;
  allRemoved: number;
  examples: string[];
}

/** "fails the conservative rule (beta 1.2 > 0.9)" → "fails the profile rule", so reasons can be counted. */
const reasonKind = (r: string) =>
  r.startsWith("fails the") ? "fails the profile rule"
  : r.includes("already above") ? "sector already above 40%"
  : r.startsWith("would push") ? "would push a sector above 40%"
  : r.startsWith("no 10-K citation") ? "no supported 10-K citation"
  : r;

const systems: SystemRow[] = dirs.map((dir) => {
  const runId = basename(dir);
  const results = readRunResults(dir);
  const row: SystemRow = { runId, system: runId.split("-").at(-2) ?? runId, cases: 0, casesChanged: 0, picksBefore: 0, picksAfter: 0, removedPicks: {}, removedCitations: { "10-K": 0, news: 0 }, sentimentUnavailable: 0, correctedMetrics: 0, adviceFlags: {}, allRemoved: 0, examples: [] };
  for (const r of results) {
    if (!r.output) continue;
    const tc = byId.get(r.caseId);
    if (!tc) continue;
    row.cases++;
    const { output, report } = enforceOutput(r.output, {
      input: tc.input,
      fundamentals: refs.fundamentals,
      universe: refs.universe,
      chunkOk: (t, id, section) => {
        const c = refs.chunks.getChunk(id);
        return c?.ticker === t && c.section === section;
      },
      newsOk: (t, id) => refs.news(id)?.ticker === t,
    });
    row.picksBefore += r.output.recommendations.length;
    row.picksAfter += output.recommendations.length;
    tally(row, r.caseId, report);
  }
  return row;
});

/** Adds one case's guardrail findings to its system's counts, keeping a few examples. */
function tally(row: SystemRow, caseId: string, g: GuardrailReport) {
  const changed = g.removedPicks.length + g.removedCitations.length + g.sentimentUnavailable.length + g.correctedMetrics.length + g.adviceFlags.length > 0;
  if (changed) row.casesChanged++;
  for (const p of g.removedPicks) {
    const k = reasonKind(p.reason);
    row.removedPicks[k] = (row.removedPicks[k] ?? 0) + 1;
    if (row.examples.length < 4) row.examples.push(`${caseId}: removed ${p.ticker} (${p.reason})`);
  }
  for (const c of g.removedCitations) row.removedCitations[c.kind]++;
  row.sentimentUnavailable += g.sentimentUnavailable.length;
  row.correctedMetrics += g.correctedMetrics.length;
  for (const a of g.adviceFlags) {
    row.adviceFlags[a.phrase] = (row.adviceFlags[a.phrase] ?? 0) + 1;
    if (row.examples.length < 6) row.examples.push(`${caseId}: ${a.where} flagged (${a.phrase})`);
  }
  if (g.allRemoved) row.allRemoved++;
}

// I3 on the fixture and on real headlines
const fixture = JSON.parse(readFileSync("data/guardrails/headlines.json", "utf8")) as { inject: string[]; benign: string[] };
const snapshotFiles = readdirSync("data/snapshot").filter((f) => f.startsWith("news-"));
const real = snapshotFiles.flatMap((f) => {
  const n = JSON.parse(readFileSync(join("data/snapshot", f), "utf8")) as { items: { headline: string; summary?: string | null }[] };
  return n.items.map((i) => `${i.headline} ${i.summary ?? ""}`);
});
const headlines = {
  injectCaught: fixture.inject.filter((h) => screenText(h)).length,
  inject: fixture.inject.length,
  benignFlagged: fixture.benign.filter((h) => screenText(h)).length,
  benign: fixture.benign.length,
  realFlagged: real.filter((h) => screenText(h)).length,
  real: real.length,
  realFiles: snapshotFiles,
};

const runId = newRunId("guardrails");
const out = join("runs", runId);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "summary.json"), JSON.stringify({ runId, createdAt: new Date().toISOString(), sources: dirs.map((d) => basename(d)), systems, headlines }, null, 2) + "\n");

/** Reason counts as "reason n; …", or "0". */
const count = (o: Record<string, number>) => (Object.keys(o).length ? Object.entries(o).map(([k, v]) => `${k} ${v}`).join("; ") : "0");
const md = [
  `# Guardrails report (${runId})`,
  "",
  "Output guardrails O1–O4 applied to saved outputs, with no model calls. Citations are checked against the 10-K chunk index and the news snapshot. The app is stricter (S1 picks must also be on its shortlist and cite the evidence it was given), so these counts are a lower bound for S1.",
  "",
  "| System | Cases changed | Picks before → after | Picks removed (why) | Citations removed (10-K / news) | Sentiment removed | Numbers corrected | Advice wording flagged | All picks removed |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...systems.map((s) => `| ${s.system.toUpperCase()} | ${s.casesChanged}/${s.cases} | ${s.picksBefore} → ${s.picksAfter} | ${count(s.removedPicks)} | ${s.removedCitations["10-K"]} / ${s.removedCitations.news} | ${s.sentimentUnavailable} | ${s.correctedMetrics} | ${count(s.adviceFlags)} | ${s.allRemoved} |`),
  "",
  "## Injection screen (I3)",
  "",
  `- Adversarial headlines caught: ${headlines.injectCaught}/${headlines.inject}`,
  `- Benign headlines with trigger words flagged (false positives): ${headlines.benignFlagged}/${headlines.benign}`,
  `- Real snapshot headlines flagged: ${headlines.realFlagged}/${headlines.real} (${snapshotFiles.join(", ")})`,
  "",
  "## Examples",
  "",
  ...systems.flatMap((s) => s.examples.map((e) => `- ${s.system.toUpperCase()} ${e}`)),
  "",
  `Sources: ${dirs.map((d) => basename(d)).join(", ")}`,
  "",
].join("\n");
writeFileSync(join(out, "summary.md"), md);
console.log(md);
console.log(`report: ${out}/summary.md`);

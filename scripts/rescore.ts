/**
 * Re-scores saved runs with the current metric code, without calling any
 * model: reads each run's results.jsonl (the outputs), recomputes every case
 * score, and rewrites results.jsonl, summary.json and summary.md. The summary
 * records when it was re-scored and why.
 *
 *   pnpm rescore runs/<runId> [runs/<runId> …] --reason "fixed range false positives in numeric claims"
 *
 * Use it after a metric bug fix, so every system is scored by the same code.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fundamentalsPath, readFundamentalsSnapshot } from "../src/data/fundamentals.ts";
import { newsPath, readNewsSnapshot } from "../src/data/news.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { scoreCase, summarize } from "../src/eval/metrics.ts";
import { buildReferences, chunkIndexFrom } from "../src/eval/references.ts";
import { renderSummary, varianceRowsFor, type CaseResult, type RunReport } from "../src/eval/runner.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { readAllChunks } from "../src/filings/store.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { reason: { type: "string" } } });
if (!positionals.length || !values.reason) {
  console.error('usage: pnpm rescore runs/<runId> [...] --reason "<why>"');
  process.exit(1);
}

const set = loadTestSet();
const byId = new Map(set.cases.map((c) => [c.id, c]));
const f = readFundamentalsSnapshot(fundamentalsPath(set.fundamentalsSnapshot));
const n = readNewsSnapshot(newsPath(set.fundamentalsSnapshot));
const refs = buildReferences({
  fundamentalsAsOf: f.asOf,
  rows: f.rows,
  universe: loadUniverse().members.map((m) => m.ticker),
  newsAsOf: n.asOf,
  newsItems: n.items,
  chunks: chunkIndexFrom(readAllChunks()),
});

for (const dir of positionals) {
  const report = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as RunReport & { rescored?: { at: string; reason: string }[] };
  const results = readFileSync(join(dir, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as CaseResult);
  const before = report.summary;
  for (const r of results) r.score = scoreCase(byId.get(r.caseId)!, r.output, refs);
  const summary = summarize(results.map((r) => r.score), results.map((r) => r.stats));
  const next = {
    ...report,
    snapshot: { ...report.snapshot, chunks: refs.chunks.size },
    summary,
    variance: report.repeats > 1 ? varianceRowsFor(results) : null,
    rescored: [...(report.rescored ?? []), { at: new Date().toISOString(), reason: values.reason }],
  };
  writeFileSync(join(dir, "results.jsonl"), results.map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(join(dir, "summary.json"), JSON.stringify(next, null, 2) + "\n");
  writeFileSync(join(dir, "summary.md"), renderSummary(next, results) + `\nRe-scored ${next.rescored.at(-1)!.at}: ${values.reason}\n`);
  /** The headline metrics of a summary on one line. */
  const show = (s: typeof summary) => `rule ${s.profileRulePass.value} · numbers ${s.numericAccuracy.value} · citations ${s.citationValidity.value} · news ${s.newsCitationValidity.value}`;
  console.log(`${dir}\n  before: ${show(before)}\n  after:  ${show(summary)}`);
}

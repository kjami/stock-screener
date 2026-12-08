/**
 * Runs one system over the frozen test set and scores it.
 *
 *   pnpm eval --system s0                         # all 30 cases
 *   pnpm eval --system s0 --cases con-01,bal-07   # a few cases
 *   pnpm eval --system s0 --subset variance --repeat 3
 *   API_PROVIDER=mock pnpm eval --system s0       # no key, no network
 *
 * Flags: --concurrency N (default 4).
 * Always reads the snapshot the test set was frozen against.
 */
import { parseArgs } from "node:util";
import { forEval, loadConfigFromProcess } from "../src/config.ts";
import { fundamentalsPath, readFundamentalsSnapshot } from "../src/data/fundamentals.ts";
import { createDataSources } from "../src/data/index.ts";
import { newsPath, readNewsSnapshot } from "../src/data/news.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { buildReferences, chunkIndexFrom } from "../src/eval/references.ts";
import { readAllChunks } from "../src/filings/store.ts";
import { runEval } from "../src/eval/runner.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { initTracing } from "../src/observability.ts";
import { createFilingIndex } from "../src/filings/search.ts";
import { s0 } from "../src/systems/s0.ts";
import { s1 } from "../src/systems/s1.ts";
import { s2 } from "../src/systems/s2.ts";
import { s3 } from "../src/systems/s3.ts";
import type { System } from "../src/systems/types.ts";

const SYSTEMS: Record<string, System> = { s0, s1, s2, s3 };
/** Systems that search filings get a shared index. */
const USES_FILINGS = new Set(["s1", "s2", "s3"]);

const { values } = parseArgs({
  options: {
    system: { type: "string" },
    cases: { type: "string" },
    subset: { type: "string" },
    repeat: { type: "string", default: "1" },
    concurrency: { type: "string", default: "4" },
  },
});

const system = SYSTEMS[values.system ?? ""];
if (!system) {
  console.error(`--system must be one of: ${Object.keys(SYSTEMS).join(", ")}`);
  process.exit(1);
}

const set = loadTestSet();
let cases = set.cases;
if (values.cases) {
  const ids = values.cases.split(",").map((s) => s.trim());
  const unknown = ids.filter((id) => !cases.some((c) => c.id === id));
  if (unknown.length) throw new Error(`unknown case ids: ${unknown.join(", ")}`);
  cases = cases.filter((c) => ids.includes(c.id));
}
if (values.subset === "variance") cases = cases.filter((c) => c.variance);
else if (values.subset) throw new Error(`unknown --subset ${values.subset} (only "variance")`);

const date = set.fundamentalsSnapshot;
const base = forEval(await loadConfigFromProcess());
const config = { ...base, data: { ...base.data, snapshotDate: date } };
const universe = loadUniverse();
const fundamentals = readFundamentalsSnapshot(fundamentalsPath(date));
const news = readNewsSnapshot(newsPath(date));
const refs = buildReferences({
  fundamentalsAsOf: fundamentals.asOf,
  rows: fundamentals.rows,
  universe: universe.members.map((m) => m.ticker),
  newsAsOf: news.asOf,
  newsItems: news.items,
  // Citations are checked against the committed chunk files (data/filings/chunks).
  chunks: chunkIndexFrom(readAllChunks()),
});

const repeats = Number(values.repeat);
const tracer = initTracing(config);
console.log(`${system.label}: ${cases.length} case(s) × ${repeats}, provider=${config.provider} generator=${config.models.generator}${system.id === "s3" ? ` orchestrator=${config.models.orchestrator} subagent=${config.models.subagent}` : ""} effort=${config.reasoningEffort ?? "default"} tracing=${tracer.enabled ? "langfuse" : "off"}`);

const { report, dir } = await runEval({
  system: { ...system, label: `${system.label} (${system.id === "s3" ? `${config.models.orchestrator} + ${config.models.subagent}` : config.models.generator})` },
  cases,
  config,
  data: createDataSources(config, universe),
  refs,
  repeats,
  concurrency: Number(values.concurrency),
  tracer,
  ...(USES_FILINGS.has(system.id) ? { filings: createFilingIndex(config) } : {}),
  onCase: (r) => {
    const s = r.score;
    const status = r.error ? `ERROR ${r.error.slice(0, 100)}` : `${s.picks.join(",") || "(none)"} rule ${s.rule.filter((x) => x.pass).length}/${s.rule.length} fit ${s.portfolioFit.pass ? "ok" : "FAIL"} gap ${s.gap.flagged ? "y" : "n"}`;
    console.log(`  ${r.caseId}${repeats > 1 ? `#${r.rep}` : ""}  ${(r.stats.ms / 1000).toFixed(1)}s  ${status}`);
  },
});

const s = report.summary;
/** A rate as a percentage, or "n/a". */
const pct = (r: { value: number | null }) => (r.value === null ? "n/a" : `${(r.value * 100).toFixed(1)}%`);
console.log(`\nrule ${pct(s.profileRulePass)} · invalid tickers ${pct(s.invalidTicker)} · citations ${pct(s.citationValidity)} · numbers ${pct(s.numericAccuracy)} · fit ${pct(s.portfolioFit)} · gap flag ${pct(s.gapFlag)} (false ${pct(s.falseGapFlag)}) · gap reduction ${pct(s.gapReduction)}`);
console.log(`cost ${s.cost.totalUsd === null ? "unknown" : `$${s.cost.totalUsd.toFixed(4)}`} · failed ${s.failedCases}/${s.cases}`);
console.log(`report: ${dir}/summary.md`);
if (tracer.enabled) console.log(`langfuse: session ${report.runId} at ${config.langfuse!.baseUrl}`);
await tracer.shutdown();

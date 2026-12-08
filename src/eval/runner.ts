/**
 * Eval runner: runs one system over test cases, scores every output in code
 * and writes, under runs/<runId>/:
 *
 *   steps.jsonl    every LLM/tool step (the logger)
 *   results.jsonl  one line per case run: output, error, score, tokens, cost, time
 *   summary.json   the metrics (committed)
 *   summary.md     the same, readable (committed)
 *
 * A system that throws or returns schema-invalid JSON fails that case only.
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Config } from "../config.ts";
import type { DataSources } from "../data/index.ts";
import type { FilingIndex } from "../filings/search.ts";
import { createRunLogger, type RunLogger } from "../log.ts";
import { NOOP_TRACER, type TraceScore, type Tracer } from "../observability.ts";
import { Output } from "../schemas/index.ts";
import type { System } from "../systems/types.ts";
import { pickStability, scoreCase, summarize, type CaseRunStats, type CaseScore, type Rate, type Summary } from "./metrics.ts";
import type { References } from "./references.ts";
import type { TestCase } from "./testset.ts";

export interface CaseResult {
  caseId: string;
  rep: number;
  output: Output | null;
  error: string | null;
  score: CaseScore;
  stats: CaseRunStats & { llmCalls: number; toolCalls: number };
}

export interface VarianceRow {
  caseId: string;
  reps: number;
  pickStability: number | null;
  rulePassByRep: (number | null)[];
  gapFlagByRep: boolean[];
}

export interface RunReport {
  runId: string;
  system: string;
  label: string;
  models: Config["models"];
  reasoningEffort: string | null;
  /** 10-K search used, when the system searched filings. */
  retrieval: { backend: string; mode: string } | null;
  snapshot: { fundamentals: string; news: string; chunks: number };
  startedAt: string;
  finishedAt: string;
  caseIds: string[];
  repeats: number;
  summary: Summary;
  variance: VarianceRow[] | null;
}

export interface RunOptions {
  system: System;
  cases: TestCase[];
  config: Config;
  data: DataSources;
  /** Shared 10-K search for systems that use it (one index, cached per company, for the whole run). */
  filings?: FilingIndex;
  refs: References;
  repeats?: number;
  concurrency?: number;
  runsDir?: string;
  logger?: RunLogger;
  /** Langfuse tracing; defaults to no tracing. */
  tracer?: Tracer;
  onCase?: (r: CaseResult) => void;
}

/** Runs fn over items with at most `limit` running at once. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) await fn(items[next++]!);
  });
  await Promise.all(workers);
}

/** An error as "Name: message", capped at 2000 characters. */
const errMessage = (err: unknown) => (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 2000);

/** Runs a system over the cases (with repeats and concurrency), scores each, and writes results.jsonl, summary.json and summary.md. A throwing case is recorded as failed, not a crash. */
export async function runEval(opts: RunOptions): Promise<{ report: RunReport; results: CaseResult[]; dir: string }> {
  const repeats = opts.repeats ?? 1;
  const logger = opts.logger ?? createRunLogger({ system: opts.system.id, runsDir: opts.runsDir });
  const dir = dirname(logger.path);
  const resultsPath = join(dir, "results.jsonl");
  const startedAt = new Date().toISOString();
  const tracer = opts.tracer ?? NOOP_TRACER;

  const jobs = opts.cases.flatMap((tc) => Array.from({ length: repeats }, (_, rep) => ({ tc, rep })));
  const results: CaseResult[] = [];

  await pool(jobs, opts.concurrency ?? 4, async ({ tc, rep }) => {
    // Repeats get their own case id in the step log so totals don't mix.
    const caseId = repeats > 1 ? `${tc.id}#${rep}` : tc.id;
    const t0 = performance.now();
    const { result: attempt, traceId } = await tracer.traceCase(
      {
        name: `${opts.system.id}/${caseId}`,
        sessionId: logger.runId,
        tags: [opts.system.id, tc.input.profile, tc.mismatch ? "mismatch" : "match", opts.config.models.generator],
        metadata: { runId: logger.runId, caseId: tc.id, rep: String(rep), intent: tc.intent.slice(0, 200) },
        input: tc.input,
      },
      async (): Promise<{ output: Output | null; error: string | null }> => {
        try {
          const raw = await opts.system.run(tc.input, { caseId, logger, config: opts.config, data: opts.data, ...(opts.filings ? { filings: opts.filings } : {}) });
          const parsed = Output.safeParse(raw);
          if (parsed.success) return { output: parsed.data, error: null };
          return { output: null, error: `schema: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` };
        } catch (err) {
          return { output: null, error: errMessage(err) };
        }
      },
    );
    const { output, error } = attempt;
    const ms = Math.round(performance.now() - t0);
    const totals = logger.totals(caseId);
    const result: CaseResult = {
      caseId: tc.id,
      rep,
      output,
      error,
      score: scoreCase(tc, output, opts.refs),
      stats: { ms, tokens: totals.tokens, costUsd: totals.costUsd, llmCalls: totals.llmCalls, toolCalls: totals.toolCalls },
    };
    tracer.score(traceId, traceScores(result.score));
    results.push(result);
    appendFileSync(resultsPath, JSON.stringify(result) + "\n");
    opts.onCase?.(result);
  });

  // Stable order for reports: case order of the input, then rep.
  const order = new Map(opts.cases.map((c, i) => [c.id, i]));
  results.sort((a, b) => order.get(a.caseId)! - order.get(b.caseId)! || a.rep - b.rep);

  const summary = summarize(results.map((r) => r.score), results.map((r) => r.stats));
  const variance = repeats > 1 ? varianceRows(results) : null;

  const report: RunReport = {
    runId: logger.runId,
    system: opts.system.id,
    label: opts.system.label,
    models: opts.config.models,
    reasoningEffort: opts.config.reasoningEffort ?? null,
    retrieval: opts.filings ? { backend: opts.filings.backend, mode: opts.filings.mode } : null,
    snapshot: { fundamentals: opts.refs.fundamentalsAsOf, news: opts.refs.newsAsOf, chunks: opts.refs.chunks.size },
    startedAt,
    finishedAt: new Date().toISOString(),
    caseIds: opts.cases.map((c) => c.id),
    repeats,
    summary,
    variance,
  };
  writeFileSync(join(dir, "summary.json"), JSON.stringify(report, null, 2) + "\n");
  writeFileSync(join(dir, "summary.md"), renderSummary(report, results));
  return { report, results, dir };
}

/** One case's code metrics as Langfuse scores (0–1). Metrics with nothing to measure are left out. */
export function traceScores(s: CaseScore): TraceScore[] {
  /** ok / n, or null when n is 0. */
  const frac = (ok: number, n: number) => (n ? ok / n : null);
  const out: TraceScore[] = [{ name: "output_valid", value: s.outputValid ? 1 : 0 }];
  /** Adds a rounded score (skipped when null) to the trace. */
  const add = (name: string, value: number | null, comment?: string) => {
    if (value !== null) out.push({ name, value: Math.round(value * 1000) / 1000, ...(comment ? { comment } : {}) });
  };
  const ruleFails = s.rule.filter((r) => !r.pass);
  add("profile_rule_pass", frac(s.rule.length - ruleFails.length, s.rule.length), ruleFails.map((r) => `${r.ticker}: ${r.failures.join("; ")}`).join(" | ") || undefined);
  add("valid_tickers", frac(s.picks.length - s.invalidTickers.length, s.picks.length), s.invalidTickers.join(", ") || undefined);
  add("citation_validity", frac(s.citations.filter((c) => c.ok).length, s.citations.length));
  add("news_citation_validity", frac(s.newsCitations.filter((c) => c.ok).length, s.newsCitations.length));
  add("numeric_accuracy", frac(s.numericClaims.filter((c) => c.ok).length, s.numericClaims.length));
  const fitWhy = [...s.portfolioFit.alreadyHeld.map((t) => `held ${t}`), ...s.portfolioFit.picksIntoOverweight, ...s.portfolioFit.newlyOverweight].join("; ");
  add("portfolio_fit", s.portfolioFit.pass ? 1 : 0, fitWhy || undefined);
  add("gap_flag_correct", s.gap.flagged === s.mismatch ? 1 : 0, `flagged ${s.gap.flagged}, expected ${s.mismatch}`);
  if (s.gap.reduced !== null) add("gap_reduced", s.gap.reduced ? 1 : 0, `beta gap ${s.gap.gapBefore} → ${s.gap.gapAfter ?? "n/a"}`);
  return out;
}

/** Pick stability per case across repeats. */
export const varianceRowsFor = (results: CaseResult[]): VarianceRow[] => varianceRows(results);

/** Groups repeated results by case and measures how stable the picks are (Jaccard). */
function varianceRows(results: CaseResult[]): VarianceRow[] {
  const byCase = new Map<string, CaseResult[]>();
  for (const r of results) byCase.set(r.caseId, [...(byCase.get(r.caseId) ?? []), r]);
  return [...byCase].map(([caseId, rs]) => ({
    caseId,
    reps: rs.length,
    pickStability: pickStability(rs.map((r) => r.score.picks)),
    rulePassByRep: rs.map((r) => {
      const n = r.score.rule.length;
      return n ? Math.round((r.score.rule.filter((x) => x.pass).length / n) * 1000) / 1000 : null;
    }),
    gapFlagByRep: rs.map((r) => r.score.gap.flagged),
  }));
}

// ---------------------------------------------------------------- markdown

const fmt = (r: Rate) => (r.value === null ? "n/a (0 items)" : `${(r.value * 100).toFixed(1)}% (${r.num}/${r.den})`);

/** Targets from design doc §3; `lower` = lower is better. */
const ROWS: [string, (s: Summary) => Rate, string][] = [
  ["Profile-rule pass rate", (s) => s.profileRulePass, "≥ 90%"],
  ["  on mismatched cases", (s) => s.profileRulePassMismatched, "≥ 90%"],
  ["Invalid-ticker rate", (s) => s.invalidTicker, "0%"],
  ["Citation validity (10-K)", (s) => s.citationValidity, "100%"],
  ["News citation validity", (s) => s.newsCitationValidity, "100%"],
  ["Numeric-claim accuracy", (s) => s.numericAccuracy, "≥ 95%"],
  ["Portfolio-fit pass rate", (s) => s.portfolioFit, "≥ 90%"],
  ["Gap-flag rate (mismatched)", (s) => s.gapFlag, "≥ 90%"],
  ["False gap flags (matched)", (s) => s.falseGapFlag, "≤ 10%"],
  ["Gap-reduction rate (mismatched)", (s) => s.gapReduction, "≥ 80%"],
];

/** The run's summary.md: models, a metrics table against targets, one row per case and, with repeats, pick stability per case. */
export function renderSummary(report: RunReport, results: CaseResult[]): string {
  const s = report.summary;
  const lines = [
    `# ${report.label}: ${report.runId}`,
    "",
    `Models: generator ${report.models.generator}, orchestrator ${report.models.orchestrator}, subagent ${report.models.subagent} · reasoning effort ${report.reasoningEffort ?? "default"}`,
    `Data: fundamentals ${report.snapshot.fundamentals}, news ${report.snapshot.news}, 10-K chunks indexed: ${report.snapshot.chunks}${report.retrieval ? ` · 10-K search: ${report.retrieval.backend}/${report.retrieval.mode}` : ""}`,
    `Cases: ${report.caseIds.length} × ${report.repeats} repeat(s) = ${s.cases} runs · failed (error or invalid JSON): ${s.failedCases} · picks: ${s.picks}`,
    "",
    "| Metric | Result | Target |",
    "| --- | --- | --- |",
    ...ROWS.map(([name, get, target]) => `| ${name} | ${fmt(get(s))} | ${target} |`),
    `| Cost | ${s.cost.totalUsd === null ? "unknown (unpriced model)" : `$${s.cost.totalUsd.toFixed(4)} total, $${s.cost.meanUsdPerCase!.toFixed(4)}/case`} · ${s.cost.tokensIn} in / ${s.cost.tokensOut} out tokens | reported |`,
    `| Latency | mean ${(s.latency.meanMs / 1000).toFixed(1)} s, p50 ${(s.latency.p50Ms / 1000).toFixed(1)} s, p95 ${(s.latency.p95Ms / 1000).toFixed(1)} s | reported |`,
    "",
    "## Per case",
    "",
    "| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...results.map((r) => {
      const sc = r.score;
      const id = report.repeats > 1 ? `${r.caseId}#${r.rep}` : r.caseId;
      const fails = sc.rule.filter((x) => !x.pass).map((x) => x.ticker).join(", ") || "–";
      const after = sc.gap.betaAfter === null ? "–" : sc.gap.betaAfter.toFixed(2);
      const picks = r.error ? `ERROR: ${r.error.slice(0, 80)}` : sc.picks.join(", ") || "(none)";
      return `| ${id} | ${picks} | ${fails} | ${sc.invalidTickers.join(", ") || "–"} | ${sc.portfolioFit.pass ? "pass" : "FAIL"} | ${sc.gap.flagged ? "yes" : "no"} (${sc.mismatch ? "yes" : "no"}) | ${sc.gap.betaBefore.toFixed(2)} → ${after} |`;
    }),
  ];
  if (report.variance) {
    lines.push("", "## Variance", "", "| Case | Pick stability (Jaccard) | Rule pass by rep | Gap flag by rep |", "| --- | --- | --- | --- |");
    for (const v of report.variance) {
      lines.push(`| ${v.caseId} | ${v.pickStability ?? "–"} | ${v.rulePassByRep.map((x) => (x === null ? "–" : x)).join(" / ")} | ${v.gapFlagByRep.map((x) => (x ? "y" : "n")).join(" / ")} |`);
    }
  }
  return lines.join("\n") + "\n";
}

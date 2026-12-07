/**
 * Release gate: fails (exit 1) when an eval run's summary misses the thresholds below.
 * CI runs it after `pnpm eval` and deploys only when it passes.
 *
 *   pnpm eval:gate runs/<runId>          # quality gate for a real-model run
 *   pnpm eval:gate runs/<runId> --mock   # mock run: only checks that every case ran
 *
 * Thresholds sit a little under S1's 30-case results (run 2026-12-04T22-09-33Z-s1-d52a09:
 * rule pass, citations, numbers and portfolio fit all 100%, $0.024 a case) so one unlucky pick
 * on a 6-case subset does not block a deploy, but a real regression does.
 * A rate the subset could not measure (n/a) is reported and skipped, not failed.
 * When GITHUB_STEP_SUMMARY is set, the table is also written to the job summary.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Summary } from "../src/eval/metrics.ts";

type Check = { name: string; value: number | null; op: ">=" | "<="; limit: number };

const { values, positionals } = parseArgs({ allowPositionals: true, options: { mock: { type: "boolean", default: false } } });
const dir = positionals[0];
if (!dir) {
  console.error("usage: pnpm eval:gate runs/<runId> [--mock]");
  process.exit(2);
}
const file = join(dir, "summary.json");
if (!existsSync(file)) {
  console.error(`no ${file}: did the eval finish?`);
  process.exit(2);
}
const report = JSON.parse(readFileSync(file, "utf8")) as { runId: string; label: string; summary: Summary };
const s = report.summary;

const checks: Check[] = [
  { name: "cases ran", value: s.cases, op: ">=", limit: 1 },
  { name: "failed cases", value: s.failedCases, op: "<=", limit: 0 },
];
if (!values.mock)
  checks.push(
    { name: "profile rule pass", value: s.profileRulePass.value, op: ">=", limit: 0.95 },
    { name: "invalid tickers", value: s.invalidTicker.value, op: "<=", limit: 0 },
    { name: "citation validity", value: s.citationValidity.value, op: ">=", limit: 0.95 },
    { name: "numeric accuracy", value: s.numericAccuracy.value, op: ">=", limit: 0.95 },
    { name: "portfolio fit", value: s.portfolioFit.value, op: ">=", limit: 0.9 },
    { name: "mean cost per case (USD)", value: s.cost.meanUsdPerCase, op: "<=", limit: 0.05 },
  );

const rows = checks.map((c) => {
  const status = c.value === null ? "skipped (n/a)" : (c.op === ">=" ? c.value >= c.limit : c.value <= c.limit) ? "pass" : "FAIL";
  return { ...c, status };
});
const failed = rows.filter((r) => r.status === "FAIL");

const table = [
  `### Eval gate: ${report.label} (${report.runId})${values.mock ? " [mock]" : ""}`,
  "",
  "| Check | Value | Limit | Result |",
  "| --- | --- | --- | --- |",
  ...rows.map((r) => `| ${r.name} | ${r.value ?? "n/a"} | ${r.op} ${r.limit} | ${r.status} |`),
  "",
  failed.length ? `**Gate failed:** ${failed.map((r) => r.name).join(", ")}` : "**Gate passed.**",
  "",
].join("\n");

console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table + "\n");
process.exit(failed.length ? 1 : 0);

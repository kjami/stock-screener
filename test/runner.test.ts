import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { createDataSources } from "../src/data/index.ts";
import { buildReferences } from "../src/eval/references.ts";
import { runEval, traceScores, type CaseResult } from "../src/eval/runner.ts";
import type { CaseTrace, TraceScore, Tracer } from "../src/observability.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { fundamentalsPath, readFundamentalsSnapshot } from "../src/data/fundamentals.ts";
import { newsPath, readNewsSnapshot } from "../src/data/news.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { s0, S0_SYSTEM } from "../src/systems/s0.ts";
import { caseText } from "../src/systems/prompt.ts";
import type { System } from "../src/systems/types.ts";

let runsDir: string;
beforeEach(() => { runsDir = mkdtempSync(join(tmpdir(), "screener-eval-")); });
afterEach(() => rmSync(runsDir, { recursive: true, force: true }));

const set = loadTestSet();
const date = set.fundamentalsSnapshot;
const config = { ...loadConfig({ API_PROVIDER: "mock" }), data: { ...loadConfig({ API_PROVIDER: "mock" }).data, snapshotDate: date } };
const universe = loadUniverse();
const f = readFundamentalsSnapshot(fundamentalsPath(date));
const n = readNewsSnapshot(newsPath(date));
const refs = buildReferences({
  fundamentalsAsOf: f.asOf, rows: f.rows, universe: universe.members.map((m) => m.ticker), newsAsOf: n.asOf, newsItems: n.items,
});
const data = createDataSources(config, universe);
const twoCases = set.cases.filter((c) => c.id === "con-01" || c.id === "con-07");

describe("runEval", () => {
  it("runs S0 on the mock model, scores each case and writes the run files", async () => {
    const { report, results, dir } = await runEval({ system: s0, cases: twoCases, config, data, refs, runsDir });
    expect(results.map((r) => r.caseId)).toEqual(["con-01", "con-07"]);
    expect(results.every((r) => r.error === null && r.output !== null)).toBe(true);
    // The mock answers KO for every case: con-01 already holds KO.
    expect(results[0]!.score.portfolioFit.alreadyHeld).toEqual(["KO"]);
    expect(results[0]!.stats.llmCalls).toBe(1);
    expect(report.summary.cases).toBe(2);
    expect(report.summary.citationValidity.value).toBe(0); // no 10-K index yet
    expect(report.snapshot).toEqual({ fundamentals: date, news: date, chunks: 0 });

    for (const file of ["steps.jsonl", "results.jsonl", "summary.json", "summary.md"]) expect(existsSync(join(dir, file))).toBe(true);
    const lines = readFileSync(join(dir, "results.jsonl"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(readFileSync(join(dir, "summary.md"), "utf8")).toContain("| Profile-rule pass rate |");
  });

  it("turns a throwing system into a failed case without stopping the run", async () => {
    let calls = 0;
    const flaky: System = {
      id: "s0",
      label: "flaky",
      async run(input, ctx) {
        if (calls++ === 0) throw new Error("boom");
        return s0.run(input, ctx);
      },
    };
    const { report, results } = await runEval({ system: flaky, cases: twoCases, config, data, refs, runsDir, concurrency: 1 });
    expect(results[0]!.error).toBe("Error: boom");
    expect(results[0]!.score.outputValid).toBe(false);
    expect(results[1]!.error).toBeNull();
    expect(report.summary.failedCases).toBe(1);
  });

  it("repeats cases and reports variance", async () => {
    const seen: CaseResult[] = [];
    const { report } = await runEval({ system: s0, cases: twoCases, config, data, refs, runsDir, repeats: 3, onCase: (r) => seen.push(r) });
    expect(seen).toHaveLength(6);
    expect(report.variance?.map((v) => [v.caseId, v.reps, v.pickStability])).toEqual([["con-01", 3, 1], ["con-07", 3, 1]]);
  });
});

describe("tracing hooks", () => {
  it("opens one trace per case run and attaches that case's metric scores", async () => {
    const traces: CaseTrace[] = [];
    const scored: [string | undefined, TraceScore[]][] = [];
    const fake: Tracer = {
      enabled: true,
      async traceCase(trace, fn) {
        traces.push(trace);
        return { result: await fn(), traceId: `trace-${trace.name}` };
      },
      score: (id, s) => void scored.push([id, s]),
      async shutdown() {},
    };
    const { report } = await runEval({ system: s0, cases: twoCases, config, data, refs, runsDir, tracer: fake, concurrency: 1 });
    expect(traces.map((t) => t.name)).toEqual(["s0/con-01", "s0/con-07"]);
    expect(traces[0]).toMatchObject({ sessionId: report.runId, tags: ["s0", "conservative", "match", "mock-generator"] });
    expect(scored.map(([id]) => id)).toEqual(["trace-s0/con-01", "trace-s0/con-07"]);
    const fit = scored[0]![1].find((x) => x.name === "portfolio_fit");
    expect(fit).toEqual({ name: "portfolio_fit", value: 0, comment: "held KO; Consumer Staples 40% → 43%" });
  });

  it("traceScores leaves out metrics with nothing to measure and keeps gap_reduced for mismatched cases only", async () => {
    const { results } = await runEval({ system: s0, cases: twoCases, config, data, refs, runsDir });
    const matched = traceScores(results[0]!.score).map((x) => x.name);
    const mismatched = traceScores(results[1]!.score).map((x) => x.name);
    expect(matched).not.toContain("gap_reduced");
    expect(matched).not.toContain("numeric_accuracy"); // the mock states no metrics
    expect(mismatched).toContain("gap_reduced");
    expect(traceScores(results[1]!.score).every((x) => x.value >= 0 && x.value <= 1)).toBe(true);
  });
});

describe("S0 prompt", () => {
  it("states the profile rule and band from src/rules, and tells S0 not to invent citations", () => {
    const text = caseText(set.cases.find((c) => c.id === "bal-07")!.input);
    expect(text).toContain("beta between 0.8 and 1.2, free cash flow > 0");
    expect(text).toContain("Profile band for the portfolio's weighted beta: between 0.8 and 1.2");
    expect(S0_SYSTEM).toContain('chunkId "unavailable"');
    expect(S0_SYSTEM).toContain("no pick in a sector already above 40%");
  });
});

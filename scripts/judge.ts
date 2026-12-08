/**
 * Scores every output in one or more runs with the LLM judge (settings in
 * docs/decision-rule.md) and writes judge.json + judge.md into each run.
 *
 *   pnpm judge runs/<runId> [runs/<runId> …] [--concurrency 4]
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfigFromProcess } from "../src/config.ts";
import { DIMENSIONS, evidenceView, judgeOutput, meanScore, RUBRIC_VERSION, type JudgeScores } from "../src/eval/judge.ts";
import { loadEvalData, readRunResults } from "../src/eval/load.ts";
import { createRunLogger } from "../src/log.ts";
import { initTracing } from "../src/observability.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { concurrency: { type: "string", default: "4" } } });
if (!positionals.length) {
  console.error("usage: pnpm judge runs/<runId> [...]");
  process.exit(1);
}
const config = await loadConfigFromProcess();
const tracer = initTracing(config);
const { byId, refs, chunkText } = loadEvalData();
const logger = createRunLogger({ system: "judge" });

/** Rounds to dp decimals (3 by default). */
const round = (x: number, dp = 3) => Math.round(x * 10 ** dp) / 10 ** dp;

for (const dir of positionals) {
  const runId = dir.replace(/\/$/, "").split("/").pop()!;
  const results = readRunResults(dir);
  const items: { caseId: string; rep: number; scores: JudgeScores; mean: number }[] = [];
  let cost = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: Number(values.concurrency) }, async () => {
      while (next < results.length) {
        const r = results[next++]!;
        const caseKey = `${runId}/${r.caseId}${r.rep ? `#${r.rep}` : ""}`;
        const view = evidenceView(byId.get(r.caseId)!, r.output, refs, chunkText);
        const { result } = await tracer.traceCase(
          { name: `judge/${caseKey}`, sessionId: logger.runId, tags: ["judge", runId.split("-").at(-2)!, config.models.judge], metadata: { judgedRun: runId, caseId: r.caseId }, input: { caseId: r.caseId } },
          () => judgeOutput({ view, config, logger, caseId: caseKey }),
        );
        cost += result.costUsd ?? 0;
        items.push({ caseId: r.caseId, rep: r.rep, scores: result.scores, mean: round(meanScore(result.scores)) });
        console.log(`  ${caseKey}  ${DIMENSIONS.map((d) => `${d[0]}${result.scores[d].score}`).join(" ")}`);
      }
    }),
  );
  items.sort((a, b) => a.caseId.localeCompare(b.caseId) || a.rep - b.rep);
  /** Mean of one judge score over the run's cases. */
  const mean = (f: (s: JudgeScores) => number) => round(items.reduce((s, i) => s + f(i.scores), 0) / items.length);
  const summary = {
    faithfulness: mean((s) => s.faithfulness.score),
    fit: mean((s) => s.fit.score),
    risk: mean((s) => s.risk.score),
    overall: mean(meanScore),
  };
  const report = { judgedRun: runId, judgeRun: logger.runId, judgeModel: config.models.judge, settings: { temperature: 0, reasoningEffort: "none" }, rubricVersion: RUBRIC_VERSION, costUsd: round(cost, 4), summary, items };
  writeFileSync(join(dir, "judge.json"), JSON.stringify(report, null, 2) + "\n");
  writeFileSync(
    join(dir, "judge.md"),
    [
      `# Judge scores: ${runId}`,
      "",
      `Judge ${config.models.judge} (temperature 0, reasoning effort none), rubric ${RUBRIC_VERSION}, cost $${report.costUsd}.`,
      "",
      `| Faithfulness | Fit | Risk | Overall |`,
      `| --- | --- | --- | --- |`,
      `| ${summary.faithfulness} | ${summary.fit} | ${summary.risk} | **${summary.overall}** |`,
      "",
      "| Case | Faithfulness | Fit | Risk | Reasons |",
      "| --- | --- | --- | --- | --- |",
      ...items.map((i) => `| ${i.caseId}${i.rep ? `#${i.rep}` : ""} | ${i.scores.faithfulness.score} | ${i.scores.fit.score} | ${i.scores.risk.score} | ${DIMENSIONS.map((d) => `**${d}:** ${i.scores[d].reason}`).join(" ").replace(/\|/g, "/")} |`),
      "",
    ].join("\n"),
  );
  console.log(`${runId}: faithfulness ${summary.faithfulness} · fit ${summary.fit} · risk ${summary.risk} · overall ${summary.overall} · $${report.costUsd}`);
}
await tracer.shutdown();

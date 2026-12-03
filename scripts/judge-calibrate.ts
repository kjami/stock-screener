/**
 * Judge calibration (docs/decision-rule.md): runs the judge on the 15 blind
 * items the author hand-scored and reports agreement. The judge is trusted
 * if it is within 1 point of the author on >= 80% of the 45
 * (item, dimension) pairs.
 *
 *   pnpm judge:calibrate
 *
 * Writes data/judge/calibration-report.json + .md.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadConfigFromProcess } from "../src/config.ts";
import { DIMENSIONS, judgeOutput, RUBRIC_VERSION, type Dimension, type EvidenceView, type JudgeScores } from "../src/eval/judge.ts";
import { createRunLogger } from "../src/log.ts";
import { initTracing } from "../src/observability.ts";

export const PASS_WITHIN_ONE = 0.8;

const set = JSON.parse(readFileSync("data/judge/calibration-set.json", "utf8")) as { rubricVersion: string; items: { itemId: string; view: EvidenceView }[] };
const key = JSON.parse(readFileSync("data/judge/calibration-key.json", "utf8")) as Record<string, { system: string; caseId: string }>;
const human = JSON.parse(readFileSync("data/judge/human-scores.json", "utf8")) as { scores: Record<string, Record<Dimension, { score: number | null; note: string }>> };

const missing = set.items.flatMap((it) => DIMENSIONS.filter((d) => !human.scores[it.itemId]?.[d]?.score).map((d) => `${it.itemId}/${d}`));
if (missing.length) {
  console.error(`hand scores missing for ${missing.length} of 45: ${missing.join(", ")}`);
  process.exit(1);
}
if (set.rubricVersion !== RUBRIC_VERSION) console.warn(`note: the sample was drawn with rubric ${set.rubricVersion}; the judge now uses ${RUBRIC_VERSION}`);

const config = await loadConfigFromProcess();
const tracer = initTracing(config);
const logger = createRunLogger({ system: "judge" });

const judged: Record<string, JudgeScores> = {};
await Promise.all(
  set.items.map(async (it) => {
    const { result } = await tracer.traceCase(
      { name: `judge-calibration/${it.itemId}`, sessionId: logger.runId, tags: ["judge", "calibration"], metadata: { itemId: it.itemId }, input: { itemId: it.itemId } },
      () => judgeOutput({ view: it.view, config, logger, caseId: it.itemId }),
    );
    judged[it.itemId] = result.scores;
  }),
);

const pairs = set.items.flatMap((it) => DIMENSIONS.map((d) => ({ itemId: it.itemId, system: key[it.itemId]!.system, dim: d, human: human.scores[it.itemId]![d].score!, judge: judged[it.itemId]![d].score, reason: judged[it.itemId]![d].reason })));
const share = (ps: typeof pairs, f: (p: (typeof pairs)[number]) => boolean) => (ps.length ? Math.round((ps.filter(f).length / ps.length) * 1000) / 1000 : null);
const within1 = (p: (typeof pairs)[number]) => Math.abs(p.human - p.judge) <= 1;
const exact = (p: (typeof pairs)[number]) => p.human === p.judge;
const withinOne = share(pairs, within1)!;
const pass = withinOne >= PASS_WITHIN_ONE;
const bias = Math.round((pairs.reduce((s, p) => s + (p.judge - p.human), 0) / pairs.length) * 100) / 100;

const report = {
  judgeRun: logger.runId,
  judgeModel: config.models.judge,
  rubricVersion: RUBRIC_VERSION,
  rule: `within 1 point on >= ${PASS_WITHIN_ONE * 100}% of 45 (item, dimension) pairs`,
  pass,
  withinOne,
  exact: share(pairs, exact),
  meanJudgeMinusHuman: bias,
  byDimension: Object.fromEntries(DIMENSIONS.map((d) => [d, { withinOne: share(pairs.filter((p) => p.dim === d), within1), exact: share(pairs.filter((p) => p.dim === d), exact) }])),
  bySystem: Object.fromEntries(["s1", "s2", "s3"].map((s) => [s, { withinOne: share(pairs.filter((p) => p.system === s), within1) }])),
  pairs,
};
writeFileSync("data/judge/calibration-report.json", JSON.stringify(report, null, 2) + "\n");
writeFileSync(
  "data/judge/calibration-report.md",
  [
    `# Judge calibration: ${pass ? "PASS" : "FAIL"}`,
    "",
    `Judge ${report.judgeModel} (temperature 0, reasoning effort none), rubric ${RUBRIC_VERSION}. Rule: ${report.rule}.`,
    "",
    `**Within 1 point: ${(withinOne * 100).toFixed(1)}%** · exact: ${((report.exact ?? 0) * 100).toFixed(1)}% · mean (judge − author): ${bias >= 0 ? "+" : ""}${bias}`,
    "",
    "| Dimension | Within 1 | Exact |",
    "| --- | --- | --- |",
    ...DIMENSIONS.map((d) => `| ${d} | ${((report.byDimension[d]!.withinOne ?? 0) * 100).toFixed(0)}% | ${((report.byDimension[d]!.exact ?? 0) * 100).toFixed(0)}% |`),
    "",
    "| Item | System | Dimension | Author | Judge | Judge's reason |",
    "| --- | --- | --- | --- | --- | --- |",
    ...pairs.map((p) => `| ${p.itemId} | ${p.system} | ${p.dim} | ${p.human} | ${p.judge}${within1(p) ? "" : " ⚠"} | ${p.reason.replace(/\|/g, "/")} |`),
    "",
  ].join("\n"),
);
console.log(`calibration ${pass ? "PASS" : "FAIL"}: within 1 point on ${(withinOne * 100).toFixed(1)}% of 45 pairs (exact ${((report.exact ?? 0) * 100).toFixed(1)}%, judge − author ${bias}); report: data/judge/calibration-report.md`);
await tracer.shutdown();

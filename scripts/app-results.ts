/**
 * Data for the test UI's Results tab, read from the committed evaluation files
 * (run summaries, judge scores, calibration report) and the decision rule in
 * docs/decision-rule.md, so the tab always shows what the repository records.
 */
import { existsSync, readFileSync } from "node:fs";

/** The runs the write-up reports: the 30-case runs, the 10-case × 3 variance runs, retrieval and sentiment. */
export const RESULT_RUNS = {
  main: {
    s0: "2026-12-02T22-50-47Z-s0-b23100",
    s1: "2026-12-03T04-56-43Z-s1-ad9fa5",
    s2: "2026-12-03T05-12-11Z-s2-71856f",
    s3: "2026-12-03T05-25-07Z-s3-3de8f2",
  },
  variance: {
    s1: "2026-12-04T22-09-33Z-s1-d52a09",
    s2: "2026-12-04T22-09-33Z-s2-a8e8af",
    s3: "2026-12-04T22-09-33Z-s3-7e5d5a",
  },
  retrieval: "2026-12-03T04-39-19Z-retrieval-255c86",
  sentiment: "2026-12-03T05-00-20Z-sentiment-6869f8",
} as const;

/** docs/decision-rule.md, fixed before any judge score existed. */
export const DECISION_RULE = { budgetUsdPerCase: 0.15, minRulePass: 0.9, minCitationValidity: 1, tieBand: 0.3 };

const LABELS: Record<string, string> = { s0: "S0 closed-book", s1: "S1 workflow", s2: "S2 ReAct agent", s3: "S3 orchestrator + sub-agents" };

/** Parsed JSON at path, or null when the file is missing. */
const read = (path: string) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
type Ratio = { value: number | null; num: number; den: number };

/** The page's Results tab: each system's metrics, judge scores and pick stability, plus calibration, retrieval and sentiment results, read from the committed run summaries. */
export function buildResults() {
  const systems = Object.entries(RESULT_RUNS.main).map(([id, runId]) => {
    const s = read(`runs/${runId}/summary.json`);
    const j = read(`runs/${runId}/judge.json`);
    const v = id in RESULT_RUNS.variance ? read(`runs/${RESULT_RUNS.variance[id as keyof typeof RESULT_RUNS.variance]}/summary.json`) : null;
    const m = s.summary;
    const stability = v?.variance ? v.variance.reduce((a: number, r: { pickStability: number }) => a + r.pickStability, 0) / v.variance.length : null;
    return {
      id,
      label: LABELS[id],
      models: id === "s3" ? `${s.models.orchestrator} + ${s.models.subagent}` : s.models.generator,
      runId,
      rulePass: m.profileRulePass as Ratio,
      citationValidity: m.citationValidity as Ratio,
      newsCitationValidity: m.newsCitationValidity as Ratio,
      numericAccuracy: m.numericAccuracy as Ratio,
      portfolioFit: m.portfolioFit as Ratio,
      gapReduction: m.gapReduction as Ratio,
      judge: j?.summary as { faithfulness: number; fit: number; risk: number; overall: number } | null,
      costPerCase: m.cost.meanUsdPerCase as number,
      latencyMs: m.latency.meanMs as number,
      pickStability: stability,
    };
  });

  // Steps 1–4 of the decision rule.
  const r = DECISION_RULE;
  const steps = systems.map((s) => {
    const overBudget = s.costPerCase > r.budgetUsdPerCase;
    const belowFloor = (s.rulePass.value ?? 0) < r.minRulePass || (s.citationValidity.value ?? 0) < r.minCitationValidity;
    return { id: s.id, overBudget, belowFloor, eligible: !overBudget && !belowFloor, judge: s.judge?.overall ?? null, cost: s.costPerCase };
  });
  const eligible = steps.filter((s) => s.eligible && s.judge !== null);
  const best = Math.max(...eligible.map((s) => s.judge!));
  const tied = eligible.filter((s) => best - s.judge! <= r.tieBand + 1e-9);
  const winner = [...tied].sort((a, b) => a.cost - b.cost)[0]!;

  const calibration = read("data/judge/calibration-report.json");
  const retrieval = read(`runs/${RESULT_RUNS.retrieval}/summary.json`);
  const sentiment = read(`runs/${RESULT_RUNS.sentiment}/summary.json`);

  return {
    systems,
    decision: {
      rule: r,
      steps,
      best: { id: eligible.find((s) => s.judge === best)!.id, score: best },
      tied: tied.map((s) => s.id),
      winner: winner.id,
    },
    calibration: calibration && {
      judgeModel: calibration.judgeModel,
      pass: calibration.pass,
      withinOne: calibration.withinOne,
      exact: calibration.exact,
      bias: calibration.meanJudgeMinusHuman,
      byDimension: calibration.byDimension,
    },
    retrieval: retrieval && {
      k: retrieval.k,
      questions: retrieval.summaries[0].recallAtK.den,
      modes: retrieval.summaries
        .filter((x: { backend: string }) => x.backend === "local")
        .map((x: { mode: string; recallAtK: Ratio; recallAt1: Ratio; mrrAtK: number }) => ({ mode: x.mode, recallAtK: x.recallAtK.value, recallAt1: x.recallAt1.value, mrr: x.mrrAtK })),
    },
    sentiment: sentiment && { accuracy: sentiment.accuracy as Ratio, model: sentiment.model },
  };
}

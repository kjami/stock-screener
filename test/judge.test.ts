import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.ts";
import type { Output } from "../src/schemas/index.ts";
import { createMockModel } from "../src/testing/mock-model.ts";

const judgeReply = { faithfulness: { score: 4, reason: "mostly supported" }, fit: { score: 5, reason: "suits the profile" }, risk: { score: 3, reason: "generic" } };
const judgeModel = createMockModel({ modelId: "mock-judge", response: judgeReply });
vi.mock("../src/providers.ts", async (orig) => ({ ...(await orig<typeof import("../src/providers.ts")>()), getLanguageModel: () => judgeModel }));
const { evidenceView, renderEvidence, judgeOutput, JUDGE_SYSTEM, NO_OUTPUT_SCORES, RUBRIC_VERSION, meanScore } = await import("../src/eval/judge.ts");
const { loadEvalData } = await import("../src/eval/load.ts");
const { createRunLogger } = await import("../src/log.ts");

const { byId, refs, chunkText } = loadEvalData();
const tc = byId.get("con-07")!; // mismatched conservative portfolio
const output: Output = {
  recommendations: [
    {
      ticker: "KO",
      keyMetrics: { beta: 0.22, dividendYieldPct: 3, revenueGrowthPct: null, freeCashFlowUsd: null, sector: "Consumer Staples" },
      rationale: "Low beta and a steady dividend.",
      citations: [{ chunkId: "KO-1A-0014", ticker: "KO", section: "1A" }, { chunkId: "KO-1A-9999", ticker: "KO", section: "1A" }],
      mainRisk: "Health concerns about sugary drinks.",
      fitEffect: { sectorConcentration: "adds Staples", overlap: "none", gapEffect: "lowers beta" },
      newsSentiment: { label: "neutral", reason: "mixed", citations: [{ newsId: "KO-0", ticker: "KO" }] },
    },
  ],
  profileGap: { detected: true, explanation: "Beta is far above 0.9." },
};
const runsDir = mkdtempSync(join(tmpdir(), "screener-judge-"));
afterAll(() => rmSync(runsDir, { recursive: true, force: true }));

describe("evidence view", () => {
  it("shows the code-computed gap, snapshot truth and the full text of cited chunks, flagging ids that don't exist", () => {
    const v = evidenceView(tc, output, refs, chunkText);
    expect(v.computed.mismatch).toBe(true);
    expect(v.computed.weightedBeta).toBeGreaterThan(1.4);
    expect(v.picks[0]!.snapshot?.sector).toBe("Consumer Staples");
    expect(v.picks[0]!.citedPassages[0]!.text).toContain("Obesity");
    expect(v.picks[0]!.citedPassages[1]!.text).toBeNull();
    expect(v.picks[0]!.citedHeadlines[0]!.headline).toBeNull();
    const text = renderEvidence(v);
    expect(text).toContain("MISMATCH");
    expect(text).toContain("[KO-1A-9999] (Item 1A) (cited id does not exist in the 10-K index)");
    expect(text).not.toMatch(/\bS[0-3]\b|workflow|orchestrator|ReAct/);
  });

  it("marks an empty answer and a missing output", () => {
    expect(evidenceView(tc, { recommendations: [], profileGap: { detected: true, explanation: "x" } }, refs, chunkText).picks).toEqual([]);
    expect(renderEvidence(evidenceView(tc, null, refs, chunkText))).toContain("(the system produced no valid output)");
  });
});

describe("judge call", () => {
  const config = loadConfig({ API_PROVIDER: "mock" });

  it("scores with the rubric at temperature 0 and reasoning effort none", async () => {
    const logger = createRunLogger({ system: "judge", runsDir });
    const res = await judgeOutput({ view: evidenceView(tc, output, refs, chunkText), config, logger, caseId: "con-07" });
    expect(res.scores).toEqual(judgeReply);
    expect(meanScore(res.scores)).toBe(4);
    const call = judgeModel.doGenerateCalls.at(-1)!;
    expect(call.temperature).toBe(0);
    expect(call.providerOptions).toEqual({ openai: { reasoningEffort: "none" } });
    expect(JUDGE_SYSTEM).toContain("FAITHFULNESS");
    expect(RUBRIC_VERSION).toMatch(/^[0-9a-f]{10}$/);
  });

  it("gives a missing output the floor score without calling the model", async () => {
    const before = judgeModel.doGenerateCalls.length;
    const res = await judgeOutput({ view: evidenceView(tc, null, refs, chunkText), config, logger: createRunLogger({ system: "judge", runsDir }), caseId: "x" });
    expect(res.scores).toEqual(NO_OUTPUT_SCORES);
    expect(judgeModel.doGenerateCalls.length).toBe(before);
  });
});

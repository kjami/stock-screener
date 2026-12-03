import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig, type Config } from "../src/config.ts";
import { createDataSources } from "../src/data/index.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { localFilingIndex } from "../src/filings/search.ts";
import { ensureDirs, writeManifest } from "../src/filings/store.ts";
import { createRunLogger, type StepRecord } from "../src/log.ts";
import { Output } from "../src/schemas/index.ts";
import { MOCK_OUTPUT } from "../src/testing/mock-model.ts";

/**
 * One scripted model for every agent: it tells them apart by their system
 * prompt and replays that agent's script, so concurrent sub-agent calls get
 * the right replies.
 */
type Reply = { toolCalls: { name: string; input: object }[] } | { text: string };
const scripts: Record<string, Reply[]> = {};
const seen: string[] = [];
const agentOf = (system: string) =>
  system.includes("orchestrator of a team") ? "orchestrator"
  : system.includes("You are the Screener") ? "screener"
  : system.includes("Filings Researcher") ? "researcher"
  : system.includes("News Sentiment Analyst") ? "news"
  : system.includes("Portfolio-fit Critic") ? "critic"
  : "unknown";
const usage = { inputTokens: { total: 500, noCache: 500, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 50, text: 50, reasoning: 0 } };
const model = new MockLanguageModelV4({
  provider: "mock",
  modelId: "mock",
  doGenerate: async ({ prompt }) => {
    const sys = prompt.find((m) => m.role === "system");
    const agent = agentOf(typeof sys?.content === "string" ? sys.content : "");
    seen.push(agent);
    const reply = scripts[agent]?.shift() ?? { text: "{}" };
    if ("text" in reply) return { content: [{ type: "text", text: reply.text }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [] };
    return {
      content: reply.toolCalls.map((c, i) => ({ type: "tool-call" as const, toolCallId: `${agent}-${seen.length}-${i}`, toolName: c.name, input: JSON.stringify(c.input) })),
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage,
      warnings: [],
    };
  },
});
vi.mock("../src/providers.ts", async (orig) => ({ ...(await orig<typeof import("../src/providers.ts")>()), getLanguageModel: () => model }));
const { s3 } = await import("../src/systems/s3.ts");

const set = loadTestSet();
const base = loadConfig({ API_PROVIDER: "mock" });
const config: Config = { ...base, data: { ...base.data, snapshotDate: set.fundamentalsSnapshot } };
const data = createDataSources(config, loadUniverse());
const tc = set.cases.find((c) => c.id === "con-07")!;
let dir: string, runsDir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "screener-s3-"));
  runsDir = mkdtempSync(join(tmpdir(), "screener-s3-runs-"));
  ensureDirs(dir);
  writeManifest({ asOf: set.fundamentalsSnapshot, chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: 64 }, filings: [], failed: [] }, dir);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(runsDir, { recursive: true, force: true });
});

const metrics = { beta: 0.22, dividendYieldPct: 3, revenueGrowthPct: 3, freeCashFlowUsd: 1e10, sector: "Consumer Staples" };

describe("S3 orchestrator + sub-agents", () => {
  it("delegates screener → researcher + news → critic, each with its own tools, then merges", async () => {
    scripts.orchestrator = [
      { toolCalls: [{ name: "screener", input: {} }] },
      { toolCalls: [{ name: "filingsResearcher", input: { tickers: ["KO"] } }, { name: "newsAnalyst", input: { tickers: ["KO"] } }] },
      { toolCalls: [{ name: "fitCritic", input: { picks: ["KO"] } }] },
      { text: JSON.stringify(MOCK_OUTPUT) },
    ];
    scripts.screener = [
      { toolCalls: [{ name: "getExposure", input: { holdings: tc.input.holdings, profile: "conservative" } }] },
      { text: JSON.stringify({ portfolio: { weightedBeta: 1.48, betaGap: 0.58, mismatch: true, topSector: "Information Technology", topSectorWeight: 0.8 }, candidates: [{ ticker: "KO", metrics, why: "low beta" }] }) },
    ];
    scripts.researcher = [{ text: JSON.stringify({ stocks: [{ ticker: "KO", metrics, thesis: "t", mainRisk: "r", evidence: [{ chunkId: "KO-1A-0001", section: "1A", point: "p" }] }] }) }];
    scripts.news = [{ toolCalls: [{ name: "getNews", input: { ticker: "KO" } }] }, { text: JSON.stringify({ stocks: [{ ticker: "KO", label: "neutral", reason: "mixed", newsIds: [] }] }) }];
    scripts.critic = [{ text: JSON.stringify({ fitPass: true, problems: [], portfolio: { betaBefore: 1.48, betaAfter: 1.42, gapBefore: 0.58, gapAfter: 0.52, mismatch: true }, perPick: [{ ticker: "KO", sectorConcentration: "s", overlap: "o", gapEffect: "g" }], gapExplanation: "e" }) }];
    seen.length = 0;

    const logger = createRunLogger({ system: "s3", runsDir });
    const out = await s3.run(tc.input, { caseId: tc.id, logger, config, data, filings: localFilingIndex(config, dir) });
    expect(Output.parse(out)).toEqual(MOCK_OUTPUT);

    const steps = readFileSync(logger.path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as StepRecord);
    const llmActors = steps.filter((s) => s.kind === "llm").map((s) => s.actor);
    expect(llmActors.filter((a) => a === "orchestrator")).toHaveLength(4);
    expect(new Set(llmActors)).toEqual(new Set(["orchestrator", "screener", "filings-researcher", "news-analyst", "fit-critic"]));
    // Sub-agents' tool calls are logged under their own name; the orchestrator calls no data tools.
    const toolsBy = (actor: string) => steps.filter((s) => s.kind === "tool" && s.actor === actor).map((s) => s.name);
    expect(toolsBy("screener")).toEqual(["getExposure"]);
    expect(toolsBy("news-analyst")).toEqual(["getNews"]);
    expect(toolsBy("orchestrator")).toEqual([]);
  });

  it("hands a sub-agent failure back to the orchestrator as an error instead of crashing", async () => {
    scripts.orchestrator = [{ toolCalls: [{ name: "screener", input: {} }] }, { text: JSON.stringify(MOCK_OUTPUT) }];
    scripts.screener = [{ text: JSON.stringify({ wrong: "shape" }) }];
    const logger = createRunLogger({ system: "s3", runsDir });
    const out = await s3.run(tc.input, { caseId: tc.id, logger, config, data, filings: localFilingIndex(config, dir) });
    expect(out).toEqual(MOCK_OUTPUT);
  });
});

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

/** Scripted model: each doGenerate call returns the next response; records the call options. */
type Reply = { toolCalls: { name: string; input: object }[] } | { text: string };
const script: Reply[] = [];
const calls: { toolChoice?: unknown }[] = [];
const scripted = new MockLanguageModelV4({
  provider: "mock",
  modelId: "mock-generator",
  doGenerate: async (options) => {
    calls.push({ toolChoice: options.toolChoice });
    const reply = script.shift() ?? { text: JSON.stringify(MOCK_OUTPUT) };
    const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
    if ("text" in reply) return { content: [{ type: "text", text: reply.text }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [] };
    return {
      content: reply.toolCalls.map((c, i) => ({ type: "tool-call" as const, toolCallId: `call-${calls.length}-${i}`, toolName: c.name, input: JSON.stringify(c.input) })),
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage,
      warnings: [],
    };
  },
});
vi.mock("../src/providers.ts", async (orig) => ({ ...(await orig<typeof import("../src/providers.ts")>()), getLanguageModel: () => scripted }));
const { s2 } = await import("../src/systems/s2.ts");

const set = loadTestSet();
const base = loadConfig({ API_PROVIDER: "mock" });
const config: Config = { ...base, data: { ...base.data, snapshotDate: set.fundamentalsSnapshot }, caps: { maxSteps: 4, maxTokensPerCase: 200_000 } };
const data = createDataSources(config, loadUniverse());
const tc = set.cases.find((c) => c.id === "con-07")!;
let dir: string, runsDir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "screener-s2-"));
  runsDir = mkdtempSync(join(tmpdir(), "screener-s2-runs-"));
  ensureDirs(dir);
  writeManifest({ asOf: set.fundamentalsSnapshot, chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: 64 }, filings: [], failed: [] }, dir);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(runsDir, { recursive: true, force: true });
});

const readSteps = (path: string) => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as StepRecord);

describe("S2 agent loop", () => {
  it("calls tools, feeds results back, and returns the schema-valid final answer", async () => {
    script.length = 0;
    calls.length = 0;
    script.push(
      { toolCalls: [{ name: "getExposure", input: { holdings: tc.input.holdings, profile: "conservative" } }, { name: "screenUniverse", input: { profile: "conservative", limit: 5 } }] },
      { toolCalls: [{ name: "getNews", input: { ticker: "KO" } }, { name: "getFundamentals", input: { ticker: "ZZZZ" } }] },
      { text: JSON.stringify(MOCK_OUTPUT) },
    );
    const logger = createRunLogger({ system: "s2", runsDir });
    const out = await s2.run(tc.input, { caseId: tc.id, logger, config, data, filings: localFilingIndex(config, dir) });
    expect(Output.parse(out)).toEqual(MOCK_OUTPUT);

    const steps = readSteps(logger.path);
    expect(steps.filter((s) => s.kind === "llm")).toHaveLength(3);
    // Tools within one step run concurrently, so compare each step's calls as a set.
    const toolNames = steps.filter((s) => s.kind === "tool").map((s) => s.name);
    expect(toolNames.slice(0, 2).sort()).toEqual(["getExposure", "screenUniverse"]);
    expect(toolNames.slice(2).sort()).toEqual(["getFundamentals", "getNews"]);
    // A bad ticker comes back to the model as an error, not a crash.
    expect(steps.find((s) => s.name === "getFundamentals")!.error).toMatch(/ZZZZ/);
    const first = steps.find((s) => s.kind === "llm")!;
    expect(first.tokens).toEqual({ input: 1000, output: 100 });
    expect(first.output).toMatchObject({ finishReason: "tool-calls", toolCalls: [{ tool: "getExposure" }, { tool: "screenUniverse" }] });
  });

  it("switches tools off on the last allowed step so the agent must answer", async () => {
    script.length = 0;
    calls.length = 0;
    // The model would keep calling tools forever; the 4th (last) step must have tools disabled.
    for (let i = 0; i < 3; i++) script.push({ toolCalls: [{ name: "getNews", input: { ticker: "KO" } }] });
    script.push({ text: JSON.stringify(MOCK_OUTPUT) });
    const logger = createRunLogger({ system: "s2", runsDir });
    const out = await s2.run(tc.input, { caseId: tc.id, logger, config, data, filings: localFilingIndex(config, dir) });
    expect(out).toEqual(MOCK_OUTPUT);
    expect(calls).toHaveLength(4);
    expect(calls[3]!.toolChoice).toEqual({ type: "none" });
    expect(calls[0]!.toolChoice).not.toEqual({ type: "none" });
  });

  it("fails the case, with a reason, when the final answer doesn't match the schema", async () => {
    script.length = 0;
    script.push({ text: JSON.stringify({ recommendations: "not a list" }) });
    const logger = createRunLogger({ system: "s2", runsDir });
    await expect(s2.run(tc.input, { caseId: tc.id, logger, config, data, filings: localFilingIndex(config, dir) })).rejects.toThrow();
  });
});

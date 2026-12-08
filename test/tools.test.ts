import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { createDataSources } from "../src/data/index.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { embedTexts } from "../src/filings/embed.ts";
import { localFilingIndex } from "../src/filings/search.ts";
import { ensureDirs, writeChunks, writeManifest, writeVectors } from "../src/filings/store.ts";
import { createRunLogger, type StepRecord } from "../src/log.ts";
import { MAX_SECTOR_WEIGHT } from "../src/rules/exposure.ts";
import { checkProfile } from "../src/rules/profile.ts";
import { Output } from "../src/schemas/index.ts";
import { MAX_PER_SECTOR, s1, S1_QUERIES, s1Prompt, shortlist, SHORTLIST_SIZE } from "../src/systems/s1.ts";
import { aiTools, createToolContext, getExposure, getFundamentals, getNews, isToolError, screenUniverse, searchFilings, type ToolContext } from "../src/tools/index.ts";

const set = loadTestSet();
const date = set.fundamentalsSnapshot;
const base = loadConfig({ API_PROVIDER: "mock" });
const config = { ...base, data: { ...base.data, snapshotDate: date } };
const universe = loadUniverse();
const data = createDataSources(config, universe);

let dir: string;
let ctx: ToolContext;
let runsDir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "screener-tools-"));
  runsDir = mkdtempSync(join(tmpdir(), "screener-tools-runs-"));
  ensureDirs(dir);
  // A tiny corpus: two chunks for JNJ, embedded with the mock model.
  const texts = ["talc litigation and product liability claims", "pharmaceutical sales growth driven by oncology"];
  writeChunks("JNJ", texts.map((text, i) => ({ chunkId: `JNJ-${i ? "7" : "1A"}-000${i}`, ticker: "JNJ", section: (i ? "7" : "1A") as "1A" | "7", filingDate: "2026-02-11", seq: i, tokens: 8, text })), dir);
  const { vectors } = await embedTexts(config, texts);
  writeVectors("JNJ", vectors, dir);
  writeManifest({ asOf: date, chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: vectors[0]!.length }, filings: [], failed: [] }, dir);
  ctx = await createToolContext({ caseId: "t1", logger: createRunLogger({ system: "s1", runsDir }), data, filings: localFilingIndex(config, dir), actor: "test" });
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(runsDir, { recursive: true, force: true });
});

describe("tools", () => {
  it("screenUniverse applies the profile rule, exclusions, sorting and limit", async () => {
    const res = await screenUniverse(ctx, { profile: "conservative", excludeTickers: ["KO"], sortBy: "dividendYieldPct", limit: 5 });
    if (isToolError(res)) throw new Error(res.error);
    expect(res.rows).toHaveLength(5);
    expect(res.matched).toBeGreaterThanOrEqual(5);
    expect(res.rows.every((r) => checkProfile(r, "conservative").pass && r.ticker !== "KO")).toBe(true);
    expect(res.rows.map((r) => r.dividendYieldPct)).toEqual([...res.rows.map((r) => r.dividendYieldPct)].sort((a, b) => b - a));
    const it2 = await screenUniverse(ctx, { sectors: ["Utilities"] });
    if (isToolError(it2)) throw new Error(it2.error);
    expect(it2.rows.every((r) => r.sector === "Utilities")).toBe(true);
  });

  it("getFundamentals returns a row with its as-of date, or an error for an unknown ticker", async () => {
    expect(await getFundamentals(ctx, "jnj")).toMatchObject({ ticker: "JNJ", asOf: date });
    expect(await getFundamentals(ctx, "ZZZZ")).toEqual({ error: "ZZZZ is not in the S&P 100 fundamentals snapshot" });
  });

  it("searchFilings returns chunk ids and text; getNews returns ids", async () => {
    const res = await searchFilings(ctx, { ticker: "JNJ", query: "talc litigation", k: 1 });
    if (isToolError(res)) throw new Error(res.error);
    expect(res.hits[0]).toMatchObject({ chunkId: "JNJ-1A-0000", section: "1A" });
    expect(isToolError(await searchFilings(ctx, { ticker: "ZZZZ", query: "anything" }))).toBe(true);
    const news = await getNews(ctx, "AAPL");
    if (isToolError(news)) throw new Error(news.error);
    expect(news.headlines.length).toBeGreaterThan(0);
    expect(news.headlines.every((h) => h.newsId.startsWith("AAPL-"))).toBe(true);
  });

  it("getExposure computes before/after, the beta gap and the fit check in code", async () => {
    const c07 = set.cases.find((c) => c.id === "con-07")!;
    const res = await getExposure(ctx, { holdings: c07.input.holdings, profile: "conservative", picks: ["KO", "DUK", "NVDA"] });
    if (isToolError(res)) throw new Error(res.error);
    expect(res.before.weightedBeta).toBeCloseTo(1.48, 1);
    expect(res.before.betaGap).toBeGreaterThan(0.5);
    expect(res.profileBand).toEqual({ min: null, max: 0.9 });
    expect(res.after!.weightedBeta).toBeLessThan(res.before.weightedBeta);
    expect(res.fit!.alreadyHeld).toEqual(["NVDA"]);
    expect(res.fit!.pass).toBe(false);
  });

  it("logs every call as a tool step, errors included", () => {
    const steps = readFileSync(ctx.logger.path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as StepRecord);
    expect(steps.every((s) => s.kind === "tool" && s.actor === "test")).toBe(true);
    expect(steps.find((s) => s.name === "getFundamentals" && s.error)?.error).toMatch(/ZZZZ/);
  });

  it("exposes the same five tools to a model", () => {
    expect(Object.keys(aiTools(ctx)).sort()).toEqual(["getExposure", "getFundamentals", "getNews", "screenUniverse", "searchFilings"]);
  });
});

describe("S1 shortlist rule", () => {
  it("on every test case: passes the rule, not held, concentration-safe, at most 2 per sector, at most 10, deterministic", async () => {
    const all = [...ctx.rows.values()];
    for (const tc of set.cases) {
      const screened = all.filter((r) => checkProfile(r, tc.input.profile).pass);
      const { candidates, mismatch } = shortlist(tc.input, screened, ctx.rows);
      const held = new Set(tc.input.holdings.map((h) => h.ticker));
      expect(mismatch, tc.id).toBe(tc.mismatch);
      expect(candidates.length, tc.id).toBeGreaterThanOrEqual(5);
      expect(candidates.length, tc.id).toBeLessThanOrEqual(SHORTLIST_SIZE);
      expect(candidates.every((c) => !held.has(c.row.ticker) && c.sectorWeightBefore <= MAX_SECTOR_WEIGHT && c.alone.sectorWeight <= MAX_SECTOR_WEIGHT), tc.id).toBe(true);
      const perSector = Object.values(Object.groupBy(candidates, (c) => c.row.sector)).map((g) => g!.length);
      expect(Math.max(...perSector), tc.id).toBeLessThanOrEqual(MAX_PER_SECTOR);
      if (tc.mismatch) expect(candidates.every((c) => c.betaMove > 0), tc.id).toBe(true);
      expect(shortlist(tc.input, [...screened].reverse(), ctx.rows).candidates.map((c) => c.row.ticker), tc.id).toEqual(candidates.map((c) => c.row.ticker));
    }
  });
});

describe("S1 end to end (mock model)", () => {
  it("runs the tools, builds the prompt from code-computed numbers and returns a valid Output", async () => {
    const tc = set.cases.find((c) => c.id === "bal-09")!;
    const logger = createRunLogger({ system: "s1", runsDir });
    const out = await s1.run(tc.input, { caseId: tc.id, logger, config, data, filings: localFilingIndex(config, dir) });
    expect(Output.parse(out)).toEqual(out);
    const steps = readFileSync(logger.path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as StepRecord);
    const names = steps.map((s) => s.name);
    expect(names.slice(0, 2)).toEqual(["getExposure", "screenUniverse"]);
    expect(names.filter((n) => n === "searchFilings").length).toBe(names.filter((n) => n === "getNews").length * S1_QUERIES.length);
    const llm = steps.find((s) => s.kind === "llm")!;
    const prompt = (llm.input as { prompt: string }).prompt;
    expect(prompt).toContain("OUTSIDE the band");
    expect(prompt).toContain("Shortlist (");
    expect(prompt).toContain("If added alone at 5%");
  });

  it("prompt lists each stock's chunk ids and news ids for citing", () => {
    const tc = set.cases.find((c) => c.id === "con-01")!;
    const row = ctx.rows.get("JNJ")!;
    const prompt = s1Prompt(
      tc.input,
      { asOf: date, profileBand: { min: null, max: 0.9 }, before: { sectorWeights: { "Health Care": 1 }, weightedBeta: 0.3, weightedDividendYieldPct: 3, weightedRevenueGrowthPct: 4, topSector: { sector: "Health Care", weight: 1 }, betaGap: 0, unknownTickers: [] }, after: null, fit: null },
      [{ row, sectorWeightBefore: 0.1, alone: { sectorWeight: 0.145, weightedBeta: 0.3, betaGap: 0 }, betaMove: 0 }],
      new Map([["JNJ", { filings: [{ chunkId: "JNJ-1A-0000", section: "1A" as const, filingDate: "2026-02-11", text: "talc" }], news: [{ newsId: "JNJ-1", publishedAt: "2026-11-20T00:00:00Z", headline: "h", summary: "", source: "s" }] }]]),
    );
    expect(prompt).toContain("[JNJ-1A-0000] (Item 1A)");
    expect(prompt).toContain('[JNJ-1] 2026-11-20 <source type="news" id="JNJ-1">h</source>');
    expect(prompt).toContain('<source type="10-K" id="JNJ-1A-0000">talc</source>');
    expect(prompt).toContain("inside the band");
  });
});

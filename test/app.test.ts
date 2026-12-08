import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { alternatives, alternativesShortlist, consideredStock, explore, runSystem, SAME_SECTOR_ALTERNATIVES, type AppDeps, type AppEvent } from "../src/app/stream.ts";
import { loadConfig } from "../src/config.ts";
import type { Output } from "../src/schemas/index.ts";
import { createDataSources } from "../src/data/index.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import type { FilingIndex } from "../src/filings/search.ts";
import { readChunks } from "../src/filings/store.ts";
import { createRunLogger } from "../src/log.ts";
import { checkProfile } from "../src/rules/profile.ts";
import { eligibleCandidates, MAX_PER_SECTOR, SHORTLIST_SIZE, shortlist } from "../src/systems/s1.ts";

const set = loadTestSet();
const config = { ...loadConfig({ API_PROVIDER: "mock" }), data: { ...loadConfig({ API_PROVIDER: "mock" }).data, snapshotDate: set.fundamentalsSnapshot } };
const data = createDataSources(config);
const rows = new Map((await data.fundamentals.getAll()).map((r) => [r.ticker, r]));
const runsDir = mkdtempSync(join(tmpdir(), "screener-app-"));
afterAll(() => rmSync(runsDir, { recursive: true, force: true }));

/** The committed chunk files, first k per section: real ids without embeddings. */
const filings: FilingIndex = {
  backend: "local",
  mode: "dense",
  async search(ticker, _q, opts = {}) {
    return readChunks(ticker)
      .filter((c) => !opts.section || c.section === opts.section)
      .slice(0, opts.k ?? 5)
      .map((c) => ({ chunkId: c.chunkId, ticker: c.ticker, section: c.section, filingDate: c.filingDate, score: 1, text: c.text }));
  },
};
const deps: AppDeps = { config, data, filings, logger: createRunLogger({ system: "app", runsDir }) };
const caseInput = (id: string) => set.cases.find((c) => c.id === id)!.input;

async function collect(gen: AsyncGenerator<AppEvent>) {
  const events: AppEvent[] = [];
  for await (const e of gen) events.push(e);
  return events;
}

describe("S1 refactor", () => {
  it("shortlist is the per-sector-capped head of the eligible list", () => {
    const input = caseInput("con-07");
    const screened = [...rows.values()].filter((r) => checkProfile(r, input.profile).pass);
    const { eligible } = eligibleCandidates(input, screened, rows);
    const { candidates } = shortlist(input, screened, rows);
    expect(candidates.length).toBe(SHORTLIST_SIZE);
    const eligibleTickers = new Set(eligible.map((c) => c.row.ticker));
    expect(candidates.every((c) => eligibleTickers.has(c.row.ticker))).toBe(true);
    const perSector = Object.values(Object.groupBy(candidates, (c) => c.row.sector)).map((g) => g!.length);
    expect(Math.max(...perSector)).toBeLessThanOrEqual(MAX_PER_SECTOR);
  });
});

describe("alternatives shortlist", () => {
  it("puts eligible stocks from the considered stock's sector first, never the stock itself", () => {
    const input = caseInput("agg-07");
    const screened = [...rows.values()].filter((r) => checkProfile(r, input.profile).pass);
    const { eligible } = eligibleCandidates(input, screened, rows);
    const target = eligible.find((c) => c.row.sector === "Information Technology")!.row;
    const list = alternativesShortlist(eligible, target.ticker, target.sector);
    const sameSector = list.filter((c) => c.row.sector === target.sector);
    expect(list.map((c) => c.row.ticker)).not.toContain(target.ticker);
    expect(sameSector.length).toBeGreaterThan(0);
    expect(sameSector.length).toBeLessThanOrEqual(SAME_SECTOR_ALTERNATIVES);
    expect(list.slice(0, sameSector.length).every((c) => c.row.sector === target.sector)).toBe(true);
    expect(list.length).toBeLessThanOrEqual(SHORTLIST_SIZE);
  });

  it("checks the considered stock in code: rule, held, concentration", () => {
    const input = caseInput("agg-07"); // holds KO, aggressive
    const ko = consideredStock(input, rows.get("KO")!, "Coca-Cola", rows, []);
    expect(ko.held).toBe(true);
    expect(ko.rule.pass).toBe(false);
    expect(ko.ifAdded).toBeNull();
    const nvda = consideredStock(input, rows.get("NVDA")!, "NVIDIA", rows, []);
    expect(nvda.held).toBe(false);
    expect(nvda.ifAdded!.weightedBeta).toBeGreaterThan(nvda.ifAdded!.weightedBetaBefore);
  });
});

describe("streamed actions (mock provider)", () => {
  it("explore streams stage, context, partials and a checked final answer", async () => {
    const events = await collect(explore(caseInput("con-07"), deps, "t-explore"));
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("stage");
    expect(types).toContain("context");
    expect(types.filter((t) => t === "partial").length).toBeGreaterThan(1);
    const done = events.at(-1)!;
    expect(done.type).toBe("done");
    if (done.type !== "done") return;
    expect(done.checks.length).toBeGreaterThan(0);
    for (const c of done.checks) expect(c).toMatchObject({ inShortlist: true, passesProfile: true, invalidChunkIds: [], invalidNewsIds: [] });
  });

  it("alternatives includes the considered stock and a verdict", async () => {
    const events = await collect(alternatives(caseInput("agg-07"), "ko", deps, "t-alt"));
    const ctx = events.find((e) => e.type === "context");
    expect(ctx?.type === "context" && ctx.considered?.ticker).toBe("KO");
    const done = events.at(-1)!;
    expect(done.type === "done" && (done.output as { considered: { verdict: string } }).considered.verdict).toContain("KO");
  });

  it("rejects invalid input before any model call", async () => {
    await expect(collect(explore({ profile: "balanced", holdings: [{ ticker: "AAPL", weight: 0.5 }] }, deps, "t-bad"))).rejects.toThrow(/sum to 1/);
  });

  it("runs another system (S0) and the guardrails remove its canned pick", async () => {
    // con-01 holds KO: removed as held, before its made-up citation is even checked.
    const held = (await collect(runSystem("s0", caseInput("con-01"), deps, "t-s0"))).at(-1)!;
    if (held.type !== "done") throw new Error("no done event");
    expect(held.guardrails.removedPicks).toEqual([{ ticker: "KO", reason: "already held" }]);
    expect((held.output as Output).recommendations).toEqual([]);
    expect(held.guardrails.allRemoved).toBe(true);

    // Not held: removed because its only 10-K citation does not exist.
    const events = await collect(runSystem("s0", { profile: "conservative", holdings: [{ ticker: "JNJ", weight: 1 }] }, deps, "t-s0b"));
    expect(events.some((e) => e.type === "step" && e.kind === "llm")).toBe(true);
    const done = events.at(-1)!;
    if (done.type !== "done") throw new Error("no done event");
    expect(done.guardrails.removedCitations).toEqual([{ ticker: "KO", id: "MOCK-CHUNK", kind: "10-K", reason: "not in this stock's 10-K evidence" }]);
    expect(done.guardrails.removedPicks).toEqual([{ ticker: "KO", reason: "no 10-K citation left after removing unsupported ones" }]);
  });

  it("rejects holdings outside the S&P 100 before any model call", async () => {
    await expect(collect(explore({ profile: "balanced", holdings: [{ ticker: "GME", weight: 1 }] }, deps, "t-gme"))).rejects.toThrow(/GME is not in the S&P 100/);
    await expect(collect(alternatives(caseInput("con-01"), "ZZZZ", deps, "t-zzzz"))).rejects.toThrow(/ZZZZ is not in the S&P 100/);
  });

  it("passes S1's mock picks through the guardrails unchanged", async () => {
    const done = (await collect(explore(caseInput("con-01"), deps, "t-guard"))).at(-1)!;
    if (done.type !== "done") throw new Error("no done event");
    expect(done.guardrails.removedPicks).toEqual([]);
    expect(done.guardrails.removedCitations).toEqual([]);
  });
});

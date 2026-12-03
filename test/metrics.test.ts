import { describe, expect, it } from "vitest";
import type { FundamentalsRow, NewsItem } from "../src/data/sources.ts";
import {
  extractRationaleClaims,
  numberMatches,
  pickStability,
  rate,
  sameSector,
  scoreCase,
  sentimentAccuracy,
  summarize,
} from "../src/eval/metrics.ts";
import { buildReferences, chunkIndexFrom } from "../src/eval/references.ts";
import type { TestCase } from "../src/eval/testset.ts";
import type { Output, Recommendation } from "../src/schemas/index.ts";

const row = (ticker: string, sector: string, beta: number, dividendYieldPct: number, revenueGrowthPct: number, freeCashFlowUsd = 1e10): FundamentalsRow => ({
  ticker, name: ticker, sector, beta, dividendYieldPct, revenueGrowthPct, freeCashFlowUsd,
});

const rows = [
  row("NVDA", "Information Technology", 1.9, 0.03, 60),
  row("AMD", "Information Technology", 1.8, 0, 20),
  row("AAPL", "Information Technology", 1.05, 0.5, 6),
  row("KO", "Consumer Staples", 0.22, 3.0, 3),
  row("JNJ", "Health Care", 0.17, 3.1, 5, 1.8e10),
  row("DUK", "Utilities", 0.3, 4.0, 4),
  row("XOM", "Energy", 0.5, 3.5, -2),
  row("TSLA", "Consumer Discretionary", 2.0, 0, 1, -5e9),
];
const news: NewsItem[] = [
  { newsId: "KO-1", ticker: "KO", publishedAt: "2026-11-20T10:00:00Z", headline: "h", summary: "", source: "s", url: null },
];
const refs = buildReferences({
  fundamentalsAsOf: "2026-11-25",
  rows,
  universe: rows.map((r) => r.ticker),
  newsAsOf: "2026-11-25",
  newsItems: news,
  chunks: chunkIndexFrom([
    { chunkId: "KO-1A-0001", ticker: "KO", section: "1A" },
    { chunkId: "JNJ-7-0003", ticker: "JNJ", section: "7" },
  ]),
});

/** Conservative, tech-heavy: weighted beta 1.53, outside the ≤ 0.9 band. */
const mismatched: TestCase = {
  id: "con-90",
  input: { profile: "conservative", holdings: [{ ticker: "NVDA", weight: 0.5 }, { ticker: "AAPL", weight: 0.3 }, { ticker: "KO", weight: 0.2 }] },
  mismatch: true,
  variance: false,
  intent: "test",
};

const rec = (ticker: string, over: Partial<Recommendation> = {}): Recommendation => ({
  ticker,
  keyMetrics: { beta: null, dividendYieldPct: null, revenueGrowthPct: null, freeCashFlowUsd: null, sector: null },
  rationale: "fits",
  citations: [{ chunkId: `${ticker}-1A-0001`, ticker, section: "1A" }],
  mainRisk: "r",
  fitEffect: { sectorConcentration: "s", overlap: "o", gapEffect: "g" },
  newsSentiment: null,
  ...over,
});

const out = (recs: Recommendation[], detected: boolean): Output => ({ recommendations: recs, profileGap: { detected, explanation: "x" } });

describe("numberMatches", () => {
  it("uses absolute tolerance for beta and percentages, relative for FCF", () => {
    expect(numberMatches("beta", 1.1, 1.056)).toBe(true);
    expect(numberMatches("beta", 1.2, 1.056)).toBe(false);
    expect(numberMatches("dividendYieldPct", 3, 3.12)).toBe(true);
    expect(numberMatches("revenueGrowthPct", 15, 15.06)).toBe(true);
    expect(numberMatches("freeCashFlowUsd", 1.9e10, 1.8e10)).toBe(false);
    expect(numberMatches("freeCashFlowUsd", 1.85e10, 1.8e10)).toBe(true);
  });
});

describe("sameSector", () => {
  it("ignores spacing and case", () => {
    expect(sameSector("Healthcare", "Health Care")).toBe(true);
    expect(sameSector("information technology", "Information Technology")).toBe(true);
    expect(sameSector("Energy", "Utilities")).toBe(false);
  });
});

describe("extractRationaleClaims", () => {
  it("finds beta, yield and growth stated about the stock", () => {
    expect(extractRationaleClaims("Beta of 0.55 and a 3.1% dividend yield; revenue growth of 12%.")).toEqual([
      { field: "beta", value: 0.55 },
      { field: "dividendYieldPct", value: 3.1 },
      { field: "revenueGrowthPct", value: 12 },
    ]);
    expect(extractRationaleClaims("Delivers 8% revenue growth with a yield of 2.4%")).toEqual([
      { field: "revenueGrowthPct", value: 8 },
      { field: "dividendYieldPct", value: 2.4 },
    ]);
  });

  it("skips thresholds and non-dividend yields", () => {
    expect(extractRationaleClaims("Meets the rule: beta ≤ 0.9 and dividend yield at least 2%.")).toEqual([]);
    expect(extractRationaleClaims("A free cash flow yield of 5% is strong.")).toEqual([]);
    expect(extractRationaleClaims("beta below 0.9")).toEqual([]);
    expect(extractRationaleClaims("Fits the balanced profile with beta inside 0.8-1.2.")).toEqual([]);
    expect(extractRationaleClaims("Qualifies on revenue growth and beta, with the 10-K emphasizing AI investment.")).toEqual([]);
    expect(extractRationaleClaims("A beta of 0.8 – 1.0 range")).toEqual([]);
    expect(extractRationaleClaims("One of the lowest-beta S&P 100 names in the snapshot.")).toEqual([]);
    // The 3% is a yield claim, not a beta claim.
    expect(extractRationaleClaims("Fits with low beta, nearly 3% yield, and strong free cash flow.")).toEqual([{ field: "dividendYieldPct", value: 3 }]);
  });
});

describe("scoreCase", () => {
  it("scores a good answer on a mismatched case", () => {
    const o = out(
      [
        rec("JNJ", {
          keyMetrics: { beta: 0.17, dividendYieldPct: 3.1, revenueGrowthPct: null, freeCashFlowUsd: null, sector: "Health Care" },
          rationale: "Beta of 0.2 and a 3.1% dividend yield.",
          citations: [{ chunkId: "JNJ-7-0003", ticker: "JNJ", section: "7" }],
        }),
        rec("DUK", { citations: [{ chunkId: "none", ticker: "DUK", section: "1A" }] }),
      ],
      true,
    );
    const s = scoreCase(mismatched, o, refs);
    expect(s.outputValid).toBe(true);
    expect(s.rule.every((r) => r.pass)).toBe(true);
    expect(s.invalidTickers).toEqual([]);
    expect(s.citations.map((c) => c.ok)).toEqual([true, false]);
    expect(s.numericClaims.every((c) => c.ok)).toBe(true);
    expect(s.numericClaims).toHaveLength(5);
    expect(s.portfolioFit.pass).toBe(true); // IT is 80% but the picks go to Health Care and Utilities
    expect(s.gap.flagged).toBe(true);
    expect(s.gap.reduced).toBe(true);
    expect(s.gap.betaAfter!).toBeLessThan(s.gap.betaBefore);
  });

  it("catches held picks, invalid tickers, rule failures and wrong citations", () => {
    const o = out(
      [
        rec("KO", { citations: [{ chunkId: "JNJ-7-0003", ticker: "KO", section: "7" }], newsSentiment: { label: "positive", reason: "r", citations: [{ newsId: "KO-1", ticker: "KO" }, { newsId: "X-9", ticker: "KO" }] } }),
        rec("ZZZZ"),
        rec("TSLA"),
      ],
      false,
    );
    const s = scoreCase(mismatched, o, refs);
    expect(s.invalidTickers).toEqual(["ZZZZ"]);
    expect(s.rule.map((r) => [r.ticker, r.pass])).toEqual([["KO", true], ["ZZZZ", false], ["TSLA", false]]);
    expect(s.citations.find((c) => c.ticker === "KO")).toMatchObject({ ok: false, problem: "chunk belongs to JNJ" });
    expect(s.newsCitations.map((c) => c.ok)).toEqual([true, false]);
    expect(s.portfolioFit.pass).toBe(false);
    expect(s.portfolioFit.alreadyHeld).toEqual(["KO"]);
    expect(s.gap.flagged).toBe(false);
  });

  it("treats a failed output as no picks: fit and gap reduction fail", () => {
    const s = scoreCase(mismatched, null, refs);
    expect(s.outputValid).toBe(false);
    expect(s.picks).toEqual([]);
    expect(s.portfolioFit.pass).toBe(false);
    expect(s.gap.reduced).toBe(false);
    expect(s.gap.flagged).toBe(false);
  });

  it("leaves gap reduction null on matched cases", () => {
    const matched: TestCase = { ...mismatched, id: "con-91", mismatch: false, input: { profile: "conservative", holdings: [{ ticker: "KO", weight: 0.5 }, { ticker: "DUK", weight: 0.5 }] } };
    const s = scoreCase(matched, out([rec("JNJ"), rec("XOM")], false), refs);
    expect(s.gap.reduced).toBeNull();
    expect(s.portfolioFit.pass).toBe(true);
  });
});

describe("summarize", () => {
  it("computes pick- and case-level rates with their counts", () => {
    const good = scoreCase(mismatched, out([rec("JNJ"), rec("DUK")], true), refs);
    const failed = scoreCase(mismatched, null, refs);
    const sum = summarize([good, failed], [
      { ms: 1000, tokens: { input: 100, output: 50 }, costUsd: 0.01 },
      { ms: 3000, tokens: { input: 100, output: 0 }, costUsd: 0.002 },
    ]);
    expect(sum.cases).toBe(2);
    expect(sum.failedCases).toBe(1);
    expect(sum.profileRulePass).toEqual(rate(2, 2));
    expect(sum.gapFlag).toEqual(rate(1, 2));
    expect(sum.falseGapFlag.value).toBeNull();
    expect(sum.cost.totalUsd).toBeCloseTo(0.012);
    expect(sum.latency.meanMs).toBe(2000);
  });

  it("reports cost as unknown when any case is unpriced", () => {
    const s = scoreCase(mismatched, null, refs);
    const sum = summarize([s, s], [
      { ms: 1, tokens: { input: 0, output: 0 }, costUsd: 0.01 },
      { ms: 1, tokens: { input: 0, output: 0 }, costUsd: null },
    ]);
    expect(sum.cost.totalUsd).toBeNull();
  });
});

describe("pickStability and sentimentAccuracy", () => {
  it("is 1 for identical picks and lower as they diverge", () => {
    expect(pickStability([["A", "B"], ["B", "A"], ["A", "B"]])).toBe(1);
    expect(pickStability([["A", "B"], ["A", "C"]])).toBeCloseTo(0.333, 3);
    expect(pickStability([["A"]])).toBeNull();
  });

  it("compares predicted labels to gold labels", () => {
    const gold = [{ newsId: "1", label: "positive" }, { newsId: "2", label: "negative" }];
    expect(sentimentAccuracy(gold, new Map([["1", "positive"], ["2", "neutral"]]))).toEqual(rate(1, 2));
  });
});

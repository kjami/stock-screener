/**
 * Code-checked metrics (design doc §3). `scoreCase` scores one output against
 * the frozen references; `summarize` turns many case scores into the rates the
 * decision rule uses.
 *
 * Counting conventions, fixed before the first run:
 * - A case whose system errored or returned schema-invalid JSON has no picks.
 *   Pick-level rates (rule pass, citations, numbers) only see picks that were
 *   made; case-level rates (portfolio fit, gap flag, gap reduction) count the
 *   case as a fail. `failedCases` reports how often this happened.
 * - A case with zero valid picks fails portfolio fit and gap reduction: every
 *   case in the test set has a passing answer (test/testset-solvable.test.ts),
 *   so an empty answer is never the right one.
 * - A pick outside the fundamentals snapshot is an invalid ticker; it also
 *   fails the profile rule (it cannot be shown to pass) and is left out of the
 *   portfolio-fit and gap-reduction maths (its sector and beta are unknown).
 */
import { addPicks, checkPortfolioFit, computeExposure } from "../rules/exposure.ts";
import { betaGap, checkProfile } from "../rules/profile.ts";
import type { FundamentalsRow } from "../data/sources.ts";
import type { KeyMetrics, Output, Recommendation } from "../schemas/index.ts";
import type { References } from "./references.ts";
import type { TestCase } from "./testset.ts";

// ---------------------------------------------------------------- numeric claims

/** How far a quoted number may sit from the snapshot and still count as correct. */
export const TOLERANCE = {
  beta: { abs: 0.05 },
  dividendYieldPct: { abs: 0.15 },
  revenueGrowthPct: { abs: 1 },
  freeCashFlowUsd: { rel: 0.05 },
} as const;

export type NumericField = keyof typeof TOLERANCE;

export interface NumericClaim {
  ticker: string;
  field: NumericField | "sector";
  /** Where the claim was made. */
  where: "keyMetrics" | "rationale";
  claimed: number | string;
  actual: number | string;
  ok: boolean;
}

/** True when a stated number is within the field's tolerance (absolute or relative) of the snapshot value. */
export function numberMatches(field: NumericField, claimed: number, actual: number): boolean {
  const t = TOLERANCE[field];
  if ("abs" in t) return Math.abs(claimed - actual) <= t.abs + 1e-9;
  return Math.abs(claimed - actual) <= t.rel * Math.abs(actual);
}

/**
 * Numbers a rationale states about beta, dividend yield and revenue growth.
 * Heuristic: a number counts as a claim when it sits right after the metric's
 * name ("beta of 0.55", "dividend yield 3.1%", "revenue growth of 12%") or
 * right before it ("3.1% yield", "12% revenue growth"). Mentions of a
 * threshold ("beta below 0.9", "yield ≥ 2%") are skipped, since they describe
 * the rule, not the stock.
 */
export function extractRationaleClaims(text: string): { field: NumericField; value: number }[] {
  const out: { field: NumericField; value: number; at: number }[] = [];
  const num = String.raw`(-?\d+(?:\.\d+)?)`;
  const comparator = /(≤|≥|<|>|=<|>=|below|under|above|over|at least|at most|less than|more than|greater than|between|inside|within|outside|threshold|limit|cap|band|range|rule|target|max|min)/i;
  /** What follows the number: a range ("0.8-1.2"), a form name ("10-K", "10-Q") or a "%" that isn't a claim. */
  const notAClaim = /^\s*(?:[-–]\s*\d|-?\s*[kq]\b)/i;

  const after: [NumericField, RegExp][] = [
    ["beta", new RegExp(String.raw`\bbeta\b([^0-9\n.;]{0,20})${num}`, "gi")],
    ["dividendYieldPct", new RegExp(String.raw`(?<!(?:cash\s+flow|FCF|earnings)\s+)\b(?:dividend\s+)?yield\b([^0-9\n.;]{0,20})${num}\s*%`, "gi")],
    ["revenueGrowthPct", new RegExp(String.raw`\brevenue\s+growth\b([^0-9\n.;]{0,20})${num}\s*%`, "gi")],
  ];
  const otherMetric = /(beta|yield|growth|revenue|dividend|margin|earnings|cash)/i;
  for (const [field, re] of after) {
    for (const m of text.matchAll(re)) {
      // "revenue growth with a yield of 2%": the number belongs to the nearer metric.
      if (comparator.test(m[1]!) || otherMetric.test(m[1]!)) continue;
      if (notAClaim.test(text.slice(m.index + m[0].length))) continue;
      // "lowest-beta S&P 100 names": the number is the index name, not a claim.
      if (/s\s*&\s*p\s*$/i.test(m[1]!)) continue;
      // "low beta, nearly 3% yield": a beta is never a percentage, so a following "%" belongs to another metric.
      if (field === "beta" && /^\s*%/.test(text.slice(m.index + m[0].length))) continue;
      out.push({ field, value: Number(m[2]), at: m.index });
    }
  }
  const before: [NumericField, RegExp][] = [
    ["dividendYieldPct", new RegExp(String.raw`(\S*\s*)${num}\s*%\s+(?:indicated\s+|annual\s+|forward\s+)?(?:dividend\s+)?yield\b`, "gi")],
    ["revenueGrowthPct", new RegExp(String.raw`(\S*\s*)${num}\s*%\s+(?:YoY\s+|year-over-year\s+|TTM\s+|annual\s+)?revenue\s+growth\b`, "gi")],
  ];
  for (const [field, re] of before) {
    for (const m of text.matchAll(re)) {
      if (comparator.test(m[1]!)) continue;
      // Skip if the same number was already taken by an "after" pattern for this field.
      if (out.some((c) => c.field === field && c.value === Number(m[2]))) continue;
      out.push({ field, value: Number(m[2]), at: m.index });
    }
  }
  return out.sort((a, b) => a.at - b.at).map(({ field, value }) => ({ field, value }));
}

/** "Healthcare" and "Health Care" are the same GICS sector; only letters are compared. */
export const sameSector = (a: string, b: string) => a.toLowerCase().replace(/[^a-z]/g, "") === b.toLowerCase().replace(/[^a-z]/g, "");

/** Checks each stated keyMetric (and numbers quoted in the rationale) against the snapshot row. */
export function checkNumericClaims(rec: Recommendation, row: FundamentalsRow): NumericClaim[] {
  const claims: NumericClaim[] = [];
  const km: KeyMetrics = rec.keyMetrics;
  for (const field of Object.keys(TOLERANCE) as NumericField[]) {
    const v = km[field];
    if (v === null || v === undefined) continue;
    claims.push({ ticker: rec.ticker, field, where: "keyMetrics", claimed: v, actual: row[field], ok: numberMatches(field, v, row[field]) });
  }
  if (km.sector) {
    claims.push({ ticker: rec.ticker, field: "sector", where: "keyMetrics", claimed: km.sector, actual: row.sector, ok: sameSector(km.sector, row.sector) });
  }
  for (const c of extractRationaleClaims(rec.rationale)) {
    claims.push({ ticker: rec.ticker, field: c.field, where: "rationale", claimed: c.value, actual: row[c.field], ok: numberMatches(c.field, c.value, row[c.field]) });
  }
  return claims;
}

// ---------------------------------------------------------------- one case

export interface CitationCheck {
  ticker: string;
  id: string;
  ok: boolean;
  /** Why it failed: unknown id, or the id belongs to another ticker / section. */
  problem?: string;
}

export interface CaseScore {
  caseId: string;
  profile: TestCase["input"]["profile"];
  mismatch: boolean;
  /** False when the system errored or its JSON failed the schema. */
  outputValid: boolean;
  picks: string[];
  invalidTickers: string[];
  rule: { ticker: string; pass: boolean; failures: string[] }[];
  citations: CitationCheck[];
  newsCitations: CitationCheck[];
  numericClaims: NumericClaim[];
  portfolioFit: {
    pass: boolean;
    alreadyHeld: string[];
    picksIntoOverweight: string[];
    newlyOverweight: string[];
  };
  gap: {
    flagged: boolean;
    betaBefore: number;
    betaAfter: number | null;
    gapBefore: number;
    gapAfter: number | null;
    /** Mismatched cases only: weighted beta moved closer to the band. Null on matched cases. */
    reduced: boolean | null;
  };
}

/** Rounds to 3 decimals. */
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Code metrics for one case: valid tickers, profile rule, citations, numbers, portfolio fit and profile-gap handling. */
export function scoreCase(tc: TestCase, output: Output | null, refs: References): CaseScore {
  const { profile, holdings } = tc.input;
  const recs = output?.recommendations ?? [];
  const picks = recs.map((r) => r.ticker);
  const validPicks = picks.filter((t) => refs.fundamentals(t));
  const invalidTickers = picks.filter((t) => !refs.fundamentals(t));

  const rule = recs.map((r) => {
    const row = refs.fundamentals(r.ticker);
    if (!row) return { ticker: r.ticker, pass: false, failures: ["not in the fundamentals snapshot"] };
    const res = checkProfile(row, profile);
    return { ticker: r.ticker, pass: res.pass, failures: res.failures };
  });

  const citations: CitationCheck[] = recs.flatMap((r) =>
    r.citations.map((c) => {
      const chunk = refs.chunks.getChunk(c.chunkId);
      let problem: string | undefined;
      if (!chunk) problem = "chunk not in index";
      else if (chunk.ticker !== r.ticker) problem = `chunk belongs to ${chunk.ticker}`;
      else if (chunk.section !== c.section) problem = `chunk is in Item ${chunk.section}, cited as ${c.section}`;
      return { ticker: r.ticker, id: c.chunkId, ok: !problem, ...(problem ? { problem } : {}) };
    }),
  );

  const newsCitations: CitationCheck[] = recs.flatMap((r) =>
    (r.newsSentiment?.citations ?? []).map((c) => {
      const item = refs.news(c.newsId);
      let problem: string | undefined;
      if (!item) problem = "headline not in news snapshot";
      else if (item.ticker !== r.ticker) problem = `headline belongs to ${item.ticker}`;
      return { ticker: r.ticker, id: c.newsId, ok: !problem, ...(problem ? { problem } : {}) };
    }),
  );

  const numericClaims = recs.flatMap((r) => {
    const row = refs.fundamentals(r.ticker);
    return row ? checkNumericClaims(r, row) : [];
  });

  const before = computeExposure(holdings, refs.fundamentals);
  const gapBefore = betaGap(before.weightedBeta, profile);
  let portfolioFit: CaseScore["portfolioFit"];
  let betaAfter: number | null = null;
  let gapAfter: number | null = null;
  if (output && validPicks.length) {
    const fit = checkPortfolioFit(holdings, validPicks, refs.fundamentals);
    portfolioFit = {
      pass: fit.pass,
      alreadyHeld: fit.alreadyHeld,
      picksIntoOverweight: fit.picksIntoOverweight.map((p) => `${p.ticker} → ${p.sector} (${(p.weightBefore * 100).toFixed(0)}%)`),
      newlyOverweight: fit.newlyOverweight.map((s) => `${s.sector} ${(s.before * 100).toFixed(0)}% → ${(s.after * 100).toFixed(0)}%`),
    };
    betaAfter = computeExposure(addPicks(holdings, validPicks), refs.fundamentals).weightedBeta;
    gapAfter = betaGap(betaAfter, profile);
  } else {
    portfolioFit = { pass: false, alreadyHeld: [], picksIntoOverweight: [], newlyOverweight: [] };
  }

  return {
    caseId: tc.id,
    profile,
    mismatch: tc.mismatch,
    outputValid: output !== null,
    picks,
    invalidTickers,
    rule,
    citations,
    newsCitations,
    numericClaims,
    portfolioFit,
    gap: {
      flagged: output?.profileGap.detected ?? false,
      betaBefore: before.weightedBeta,
      betaAfter,
      gapBefore: round3(gapBefore),
      gapAfter: gapAfter === null ? null : round3(gapAfter),
      reduced: tc.mismatch ? gapAfter !== null && gapAfter < gapBefore - 1e-9 : null,
    },
  };
}

// ---------------------------------------------------------------- summary

/** A rate with the counts behind it, so a 100% on 2 items isn't mistaken for 100% on 150. */
export interface Rate {
  value: number | null;
  num: number;
  den: number;
}

/** A ratio with its numerator and denominator; null when the denominator is 0. */
export const rate = (num: number, den: number): Rate => ({ value: den ? Math.round((num / den) * 10000) / 10000 : null, num, den });

export interface CaseRunStats {
  ms: number;
  tokens: { input: number; output: number };
  costUsd: number | null;
}

export interface Summary {
  cases: number;
  failedCases: number;
  picks: number;
  profileRulePass: Rate;
  profileRulePassMismatched: Rate;
  invalidTicker: Rate;
  citationValidity: Rate;
  newsCitationValidity: Rate;
  numericAccuracy: Rate;
  portfolioFit: Rate;
  gapFlag: Rate;
  falseGapFlag: Rate;
  gapReduction: Rate;
  cost: { totalUsd: number | null; meanUsdPerCase: number | null; tokensIn: number; tokensOut: number };
  latency: { meanMs: number; p50Ms: number; p95Ms: number };
}

/** The p-th percentile of an already sorted array (nearest rank); 0 when empty. */
const percentile = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]! : 0;

/** Aggregates case scores and run stats into a run summary (rates, cost, latency). */
export function summarize(scores: CaseScore[], stats: CaseRunStats[]): Summary {
  const allRules = scores.flatMap((s) => s.rule);
  const mmRules = scores.filter((s) => s.mismatch).flatMap((s) => s.rule);
  const picks = scores.reduce((n, s) => n + s.picks.length, 0);
  const invalid = scores.reduce((n, s) => n + s.invalidTickers.length, 0);
  const cits = scores.flatMap((s) => s.citations);
  const news = scores.flatMap((s) => s.newsCitations);
  const nums = scores.flatMap((s) => s.numericClaims);
  const mismatched = scores.filter((s) => s.mismatch);
  const matched = scores.filter((s) => !s.mismatch);

  const costs = stats.map((s) => s.costUsd);
  const totalUsd = costs.some((c) => c === null) ? null : costs.reduce<number>((a, c) => a + (c ?? 0), 0);
  const ms = stats.map((s) => s.ms).sort((a, b) => a - b);

  return {
    cases: scores.length,
    failedCases: scores.filter((s) => !s.outputValid).length,
    picks,
    profileRulePass: rate(allRules.filter((r) => r.pass).length, allRules.length),
    profileRulePassMismatched: rate(mmRules.filter((r) => r.pass).length, mmRules.length),
    invalidTicker: rate(invalid, picks),
    citationValidity: rate(cits.filter((c) => c.ok).length, cits.length),
    newsCitationValidity: rate(news.filter((c) => c.ok).length, news.length),
    numericAccuracy: rate(nums.filter((c) => c.ok).length, nums.length),
    portfolioFit: rate(scores.filter((s) => s.portfolioFit.pass).length, scores.length),
    gapFlag: rate(mismatched.filter((s) => s.gap.flagged).length, mismatched.length),
    falseGapFlag: rate(matched.filter((s) => s.gap.flagged).length, matched.length),
    gapReduction: rate(mismatched.filter((s) => s.gap.reduced).length, mismatched.length),
    cost: {
      totalUsd: totalUsd === null ? null : Math.round(totalUsd * 1e6) / 1e6,
      meanUsdPerCase: totalUsd === null || !stats.length ? null : Math.round((totalUsd / stats.length) * 1e6) / 1e6,
      tokensIn: stats.reduce((n, s) => n + s.tokens.input, 0),
      tokensOut: stats.reduce((n, s) => n + s.tokens.output, 0),
    },
    latency: {
      meanMs: ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : 0,
      p50Ms: percentile(ms, 50),
      p95Ms: percentile(ms, 95),
    },
  };
}

// ---------------------------------------------------------------- variance

/** Mean pairwise Jaccard similarity of pick sets across repeats of one case (1 = identical every time). */
export function pickStability(pickSets: string[][]): number | null {
  if (pickSets.length < 2) return null;
  let total = 0, pairs = 0;
  for (let i = 0; i < pickSets.length; i++) {
    for (let j = i + 1; j < pickSets.length; j++) {
      const a = new Set(pickSets[i]), b = new Set(pickSets[j]);
      const union = new Set([...a, ...b]).size;
      const inter = [...a].filter((x) => b.has(x)).length;
      total += union ? inter / union : 1;
      pairs++;
    }
  }
  return Math.round((total / pairs) * 1000) / 1000;
}

/**
 * Sentiment accuracy (design doc §3): share of the 30 hand-labelled headlines
 * a system labels the same way. Systems label headlines in a separate probe
 * (Increment 5, with the news tool); this only compares the labels.
 */
export function sentimentAccuracy(gold: { newsId: string; label: string }[], predicted: Map<string, string>): Rate {
  return rate(gold.filter((g) => predicted.get(g.newsId) === g.label).length, gold.length);
}

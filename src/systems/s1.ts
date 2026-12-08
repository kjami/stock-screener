/**
 * S1: workflow, no agent loop. Code does the screening and retrieval; one
 * LLM call ranks and explains.
 *
 *   1. getExposure(holdings)        weighted beta, sector weights, profile gap
 *   2. screenUniverse(profile)      stocks passing the profile rule, not held
 *   3. shortlist (code, fixed rule) drop sectors already above 40% and picks that would push one above it;
 *                                   rank, cap 2 per sector, keep SHORTLIST_SIZE
 *   4. searchFilings × 2 per stock  fixed queries: risks (Item 1A) and growth drivers (Item 7)
 *   5. getNews per stock            top 5 headlines
 *   6. one LLM call                 pick up to 5 FROM THE SHORTLIST, cite the chunk and news ids given
 *
 * The shortlist rule and the retrieval queries were fixed before S1's first
 * run and are not tuned on the test cases.
 */
import { callStructured } from "../llm.ts";
import { getLanguageModel } from "../providers.ts";
import { addPicks, computeExposure, MAX_SECTOR_WEIGHT } from "../rules/exposure.ts";
import { betaGap } from "../rules/profile.ts";
import type { FundamentalsRow } from "../data/sources.ts";
import { Output, type FilingSection, type InvestorInput, type Profile } from "../schemas/index.ts";
import { createFilingIndex } from "../filings/search.ts";
import {
  createToolContext,
  getExposure,
  getNews,
  isToolError,
  screenUniverse,
  searchFilings,
  type ExposureResult,
  type FilingsResult,
  type NewsResult,
  type ToolContext,
} from "../tools/index.ts";
import { cleanSourceText, fence, MAX_HEADLINE_CHARS, MAX_PASSAGE_CHARS, MAX_SUMMARY_CHARS, SOURCE_RULE } from "../guardrails/input.ts";
import { caseText, TASK } from "./prompt.ts";
import type { System } from "./types.ts";

export const SHORTLIST_SIZE = 10;
export const MAX_PER_SECTOR = 2;

/** Fixed retrieval queries, the same for every stock and case. */
export const S1_QUERIES: { section: FilingSection; query: string; k: number }[] = [
  { section: "1A", query: "principal risks that could materially harm the business", k: 2 },
  { section: "7", query: "drivers of revenue growth, results of operations and outlook", k: 2 },
];

export interface Candidate {
  row: FundamentalsRow;
  /** Sector weight in the holdings before any pick. */
  sectorWeightBefore: number;
  /** If this stock alone were added at 5%: its sector's weight and the portfolio's weighted beta. */
  alone: { sectorWeight: number; weightedBeta: number; betaGap: number };
  /** How much this pick alone shrinks the beta gap (positive = closer to the band). */
  betaMove: number;
}

/** Profile-specific tie-breaker: higher is better. */
const profileStrength: Record<Profile, (r: FundamentalsRow) => number> = {
  conservative: (r) => r.dividendYieldPct,
  balanced: (r) => -Math.abs(r.beta - 1),
  aggressive: (r) => r.revenueGrowthPct,
};

/**
 * The fixed shortlist rule.
 *   eligible: passes the profile rule (screened), not held, its sector is at or below 40% now and stays
 *             at or below 40% when this stock alone is added
 *   order:    mismatched portfolio → largest beta-gap reduction first; then least-held sector first;
 *             then the profile's tie-breaker (yield / beta nearest 1 / revenue growth); then ticker
 *   select:   at most MAX_PER_SECTOR per sector, first SHORTLIST_SIZE
 */
export function shortlist(input: InvestorInput, screened: FundamentalsRow[], rows: Map<string, FundamentalsRow>): { candidates: Candidate[]; mismatch: boolean } {
  const { eligible, mismatch } = eligibleCandidates(input, screened, rows);
  return { candidates: capPerSector(eligible, SHORTLIST_SIZE), mismatch };
}

/** Every stock that passes the shortlist's eligibility test, in the shortlist's order (before the per-sector cap). */
export function eligibleCandidates(input: InvestorInput, screened: FundamentalsRow[], rows: Map<string, FundamentalsRow>): { eligible: Candidate[]; mismatch: boolean } {
  /** Fundamentals row for a ticker, for the exposure maths. */
  const lookup = (t: string) => rows.get(t);
  const held = new Set(input.holdings.map((h) => h.ticker));
  const before = computeExposure(input.holdings, lookup);
  const gapBefore = betaGap(before.weightedBeta, input.profile);
  const mismatch = gapBefore > 0;

  const eligible: Candidate[] = [];
  for (const row of screened) {
    if (held.has(row.ticker)) continue;
    const sectorWeightBefore = before.sectorWeights[row.sector] ?? 0;
    if (sectorWeightBefore > MAX_SECTOR_WEIGHT) continue;
    const after = computeExposure(addPicks(input.holdings, [row.ticker]), lookup);
    const sectorWeight = after.sectorWeights[row.sector] ?? 0;
    if (sectorWeight > MAX_SECTOR_WEIGHT) continue;
    const gapAfter = betaGap(after.weightedBeta, input.profile);
    eligible.push({ row, sectorWeightBefore, alone: { sectorWeight, weightedBeta: after.weightedBeta, betaGap: Math.round(gapAfter * 10000) / 10000 }, betaMove: gapBefore - gapAfter });
  }

  const strength = profileStrength[input.profile];
  eligible.sort(
    (a, b) =>
      (mismatch ? b.betaMove - a.betaMove : 0) ||
      a.sectorWeightBefore - b.sectorWeightBefore ||
      strength(b.row) - strength(a.row) ||
      a.row.ticker.localeCompare(b.row.ticker),
  );
  return { eligible, mismatch };
}

/** First `size` candidates, at most MAX_PER_SECTOR per sector. */
export function capPerSector(ordered: Candidate[], size: number, perSector = new Map<string, number>()): Candidate[] {
  const out: Candidate[] = [];
  for (const c of ordered) {
    if (out.length >= size) break;
    const n = perSector.get(c.row.sector) ?? 0;
    if (n >= MAX_PER_SECTOR) continue;
    perSector.set(c.row.sector, n + 1);
    out.push(c);
  }
  return out;
}

export const S1_INSTRUCTIONS = `You are given everything you need below; you have no tools.
- Choose up to 5 picks ONLY from the shortlist. Every shortlisted stock already passes the profile rule and the
  sector-concentration rule on its own; when choosing several, keep sectors diverse.
- keyMetrics: copy the values exactly as given for that stock.
- Citations: cite only chunkIds listed under that stock's 10-K passages, exactly as written. Base the rationale and
  main risk on those passages.
- News sentiment: judge the stock's headlines as a whole (positive / neutral / negative) and cite the newsIds you
  relied on. If a stock has no headlines, use label "unavailable" with no citations.
- ${SOURCE_RULE}
- Profile gap: use the computed portfolio numbers given; do not re-estimate beta.
- fitEffect: use the computed "if added" numbers given for each stock.`;

export const S1_SYSTEM = `${TASK}\n\n${S1_INSTRUCTIONS}`;

/** 0.153 → "15.3%". */
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
/** Dollars → "12.3B USD". */
const usd = (x: number) => `${(x / 1e9).toFixed(1)}B USD`;

/** S1's user prompt: the case, the computed exposure, and each shortlisted stock with its metrics, if-added effect, fenced 10-K passages and headlines. */
export function s1Prompt(
  input: InvestorInput,
  exposure: ExposureResult,
  candidates: Candidate[],
  evidence: Evidence,
): string {
  const b = exposure.before;
  const gapLine =
    b.betaGap && b.betaGap > 0
      ? `OUTSIDE the band by ${b.betaGap.toFixed(3)}: the holdings do not match the stated profile (mismatch).`
      : "inside the band: the holdings match the stated profile.";
  const sectors = Object.entries(b.sectorWeights)
    .sort((x, y) => y[1] - x[1])
    .map(([s, w]) => `${s} ${pct(w)}`)
    .join(", ");

  const blocks = candidates.map((c, i) => {
    const r = c.row;
    const ev = evidence.get(r.ticker)!;
    // Guardrail I2: quoted text sits in <source> blocks it cannot close, ids stay outside so they can be cited.
    const passages = ev.filings.map((h) => `  [${h.chunkId}] (Item ${h.section})\n  ${fence("10-K", h.chunkId, h.text, MAX_PASSAGE_CHARS)}`).join("\n\n");
    const news =
      ev.news === null
        ? "  (news unavailable)"
        : ev.news.length
          ? ev.news.map((n) => `  [${n.newsId}] ${n.publishedAt.slice(0, 10)} ${fence("news", n.newsId, `${cleanSourceText(n.headline, MAX_HEADLINE_CHARS)}${n.summary ? ` — ${cleanSourceText(n.summary, MAX_SUMMARY_CHARS)}` : ""}`, MAX_HEADLINE_CHARS + MAX_SUMMARY_CHARS + 3)}`).join("\n")
          : "  (no recent headlines)";
    return `### ${i + 1}. ${r.ticker} — ${r.name}
keyMetrics: beta ${r.beta}, dividendYieldPct ${r.dividendYieldPct}, revenueGrowthPct ${r.revenueGrowthPct}, freeCashFlowUsd ${r.freeCashFlowUsd} (${usd(r.freeCashFlowUsd)}), sector ${r.sector}
If added alone at 5%: ${r.sector} goes from ${pct(c.sectorWeightBefore)} to ${pct(c.alone.sectorWeight)}; portfolio weighted beta ${b.weightedBeta.toFixed(3)} → ${c.alone.weightedBeta.toFixed(3)} (gap to band ${c.alone.betaGap.toFixed(3)}).
10-K passages:
${passages || "  (none found)"}
Recent headlines:
${news}`;
  });

  return `${caseText(input)}

Computed portfolio exposure (snapshot ${exposure.asOf}):
- Weighted beta ${b.weightedBeta.toFixed(3)}; ${gapLine}
- Weighted dividend yield ${b.weightedDividendYieldPct.toFixed(2)}%, weighted revenue growth ${b.weightedRevenueGrowthPct.toFixed(2)}%
- Sector weights: ${sectors}

Shortlist (${candidates.length} stocks, screened and ranked in code):

${blocks.join("\n\n")}`;
}

export type Evidence = Map<string, { filings: FilingsResult["hits"]; news: NewsResult["headlines"] | null }>;

/** Steps 1, 2, 4 and 5 for a given shortlist rule: exposure, screen, evidence per candidate. */
export async function prepareS1(
  input: InvestorInput,
  tctx: ToolContext,
  pick: (eligible: Candidate[], screened: FundamentalsRow[]) => Candidate[] = (eligible) => capPerSector(eligible, SHORTLIST_SIZE),
): Promise<{ exposure: ExposureResult; candidates: Candidate[]; evidence: Evidence; searches: SearchTally; screenedNews: { ticker: string; newsId: string; pattern: string }[] }> {
  const exposure = await getExposure(tctx, { holdings: input.holdings, profile: input.profile });
  if (isToolError(exposure)) throw new Error(`getExposure: ${exposure.error}`);
  const screened = await screenUniverse(tctx, { profile: input.profile, excludeTickers: input.holdings.map((h) => h.ticker), limit: 100 });
  if (isToolError(screened)) throw new Error(`screenUniverse: ${screened.error}`);

  const { eligible } = eligibleCandidates(input, screened.rows, tctx.rows);
  const candidates = pick(eligible, screened.rows);
  if (!candidates.length) throw new Error("shortlist is empty: no stock passes the profile and concentration rules");

  const evidence: Evidence = new Map();
  const searches = newSearchTally();
  const screenedNews: { ticker: string; newsId: string; pattern: string }[] = [];
  await Promise.all(
    candidates.map(async ({ row }) => {
      const results = await Promise.all(S1_QUERIES.map((q) => searchFilings(tctx, { ticker: row.ticker, query: q.query, section: q.section, k: q.k })));
      const news = await getNews(tctx, row.ticker);
      for (const r of results) tallySearch(searches, r);
      if (!isToolError(news)) for (const d of news.screenedOut ?? []) screenedNews.push({ ticker: row.ticker, ...d });
      evidence.set(row.ticker, {
        filings: results.flatMap((r) => (isToolError(r) ? [] : r.hits)),
        news: isToolError(news) ? null : news.headlines,
      });
    }),
  );
  return { exposure, candidates, evidence, searches, screenedNews };
}

/** How the 10-K searches went: a failed one gives a stock no passages; a keyword-only one ranks them by BM25 alone. */
export interface SearchTally {
  total: number;
  failed: number;
  keywordOnly: number;
  firstError: string | null;
  /** Why the first keyword-only search could not embed its query (the provider's error message). */
  keywordReason: string | null;
}

/** An empty search tally. */
export const newSearchTally = (): SearchTally => ({ total: 0, failed: 0, keywordOnly: 0, firstError: null, keywordReason: null });

/** The embedding error inside a keyword-only search's note, without the note's wrapper text. */
export function keywordOnlyReason(note: string): string {
  const m = note.match(/could not be embedded \((.*)\)\)\.?$/s);
  return m ? m[1]! : note;
}

/** Counts one search result as normal, failed or keyword-only, keeping the first error and fallback reason. */
export function tallySearch(t: SearchTally, r: FilingsResult | { error: string }): void {
  t.total++;
  if (isToolError(r)) {
    t.failed++;
    t.firstError ??= r.error;
  } else if (r.note) {
    t.keywordOnly++;
    t.keywordReason ??= keywordOnlyReason(r.note);
  }
}

export const s1: System = {
  id: "s1",
  label: "S1 workflow",
  /** Code screens, shortlists and gathers evidence (prepareS1), then one structured call picks and explains. */
  async run(input, ctx) {
    const filings = ctx.filings ?? createFilingIndex(ctx.config);
    const tctx: ToolContext = await createToolContext({ caseId: ctx.caseId, logger: ctx.logger, data: ctx.data, filings, actor: "s1", traceSpans: true });
    const { exposure, candidates, evidence } = await prepareS1(input, tctx);

    const res = await callStructured({
      model: getLanguageModel(ctx.config, "generator"),
      schema: Output,
      system: S1_SYSTEM,
      prompt: s1Prompt(input, exposure, candidates, evidence),
      logger: ctx.logger,
      caseId: ctx.caseId,
      actor: "generator",
      reasoningEffort: ctx.config.reasoningEffort,
    });
    return Output.parse(res.output);
  },
};

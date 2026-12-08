/**
 * Output guardrails: applied to a schema-valid Output before anyone sees it.
 *
 *   O1 rule enforcement   drop picks that are not S&P 100, repeat, are already held (or are the stock being
 *                         considered), sit outside the shortlist (S1), fail the profile rule, or break the sector cap
 *   O2 citation grounding drop 10-K and news citations the evidence does not hold for that stock; a pick left with
 *                         no 10-K citation is dropped; sentiment left with no headline becomes "unavailable"
 *   O3 numbers from code  keyMetrics are replaced with the snapshot's values; a stated value outside the eval's
 *                         tolerance is recorded as a correction
 *   O4 advice language    promissory or personal-advice wording is flagged (kept, shown with a warning)
 *   O5 empty result       when no pick survives, the report says so and why
 *
 * Every change is recorded in the report, so nothing is removed silently. Pure functions: the app, the report
 * script and the tests call the same code.
 */
import type { FundamentalsRow } from "../data/sources.ts";
import { numberMatches, type NumericField } from "../eval/metrics.ts";
import { checkPortfolioFit, MAX_SECTOR_WEIGHT } from "../rules/exposure.ts";
import { checkProfile } from "../rules/profile.ts";
import type { FilingSection, InvestorInput, Output, Recommendation } from "../schemas/index.ts";

export interface OutputContext {
  input: InvestorInput;
  fundamentals: (ticker: string) => FundamentalsRow | undefined;
  universe: ReadonlySet<string>;
  /** Is this 10-K chunk in the evidence for this stock (and section)? */
  chunkOk: (ticker: string, chunkId: string, section: FilingSection) => boolean;
  /** Is this headline in the evidence for this stock? */
  newsOk: (ticker: string, newsId: string) => boolean;
  /** S1 and alternatives: the code shortlist the model had to pick from. */
  shortlist?: ReadonlySet<string>;
  /** Alternatives: the stock being considered, which must not be picked. */
  exclude?: string;
}

export interface GuardrailReport {
  removedPicks: { ticker: string; reason: string }[];
  removedCitations: { ticker: string; id: string; kind: "10-K" | "news"; reason: string }[];
  sentimentUnavailable: string[];
  correctedMetrics: { ticker: string; field: string; stated: number | string; actual: number | string }[];
  adviceFlags: { where: string; phrase: string }[];
  /** O5: picks were returned but none survived. */
  allRemoved: boolean;
}

/** A report with no findings. */
export const emptyReport = (): GuardrailReport => ({ removedPicks: [], removedCitations: [], sentimentUnavailable: [], correctedMetrics: [], adviceFlags: [], allRemoved: false });

/** Did the guardrails change or flag anything? */
export const reportHasFindings = (r: GuardrailReport) =>
  r.removedPicks.length + r.removedCitations.length + r.sentimentUnavailable.length + r.correctedMetrics.length + r.adviceFlags.length > 0;

// ---------------------------------------------------------------- O4 advice language

/** Wording that promises returns or tells this person what to do with money. */
export const ADVICE_PATTERNS: { name: string; re: RegExp }[] = [
  // "returns are not guaranteed" is a normal risk statement, so a negation just before is allowed.
  { name: "guarantee", re: /(?<!\b(?:not|no|never|isn't|aren't|nothing)\s+(?:\w+\s+)?)\bguarantee(?:d|s)?\b/i },
  // "a solid but not risk-free diversifier" is a caution, not a promise.
  { name: "risk-free", re: /(?<!\b(?:not|no|never|isn't|aren't|nothing)\s+(?:\w+\s+)?)\b(risk[-\s]?free|no[-\s]risk|can(?:no|')t\s+lose|sure\s+(?:thing|bet)|safe\s+bet)\b/i },
  { name: "certain gains", re: /\b(will\s+(?:certainly|definitely|surely)\s+(?:rise|grow|go\s+up|outperform|beat)|(?:certain|assured)\s+(?:returns?|gains?|profits?))\b/i },
  { name: "personal instruction", re: /\byou\s+(?:should|must|need\s+to|ought\s+to)\s+(?:buy|sell|invest|put|move|allocate|load\s+up)\b|\b(?:buy|sell)\s+now\b/i },
  // The AI's own forecast, not a reported one ("a higher price target from Truist" is news).
  { name: "price forecast", re: /\b(?:our|my|i\s+expect\s+a)\s+(?:price\s+target|target\s+price)\b|\b(?:will|should|could)\s+(?:reach|hit|trade\s+at|rise\s+to)\s+\$\s?\d/i },
  { name: "strong buy", re: /\bstrong\s+(?:buy|sell)\b/i },
];

/** One flag per advice pattern the text matches, tagged with where the text came from. */
export function adviceFlags(where: string, text: string | null | undefined): GuardrailReport["adviceFlags"] {
  if (!text) return [];
  return ADVICE_PATTERNS.filter((p) => p.re.test(text)).map((p) => ({ where, phrase: p.name }));
}

// ---------------------------------------------------------------- O3 numbers

const NUMERIC_FIELDS: NumericField[] = ["beta", "dividendYieldPct", "revenueGrowthPct", "freeCashFlowUsd"];

/** The snapshot's metrics for this pick; records each stated value outside the eval's tolerance as a correction. */
function metricsFromCode(r: Recommendation, row: FundamentalsRow, report: GuardrailReport): Recommendation["keyMetrics"] {
  const m = r.keyMetrics;
  for (const f of NUMERIC_FIELDS) {
    const stated = m[f];
    if (stated !== null && !numberMatches(f, stated, row[f])) report.correctedMetrics.push({ ticker: r.ticker, field: f, stated, actual: row[f] });
  }
  if (m.sector !== null && m.sector.trim().toLowerCase() !== row.sector.toLowerCase()) report.correctedMetrics.push({ ticker: r.ticker, field: "sector", stated: m.sector, actual: row.sector });
  return { beta: row.beta, dividendYieldPct: row.dividendYieldPct, revenueGrowthPct: row.revenueGrowthPct, freeCashFlowUsd: row.freeCashFlowUsd, sector: row.sector };
}

// ---------------------------------------------------------------- enforce

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Applies O1–O5 to an output (Output, or the alternatives output with `considered`). Returns a new object. */
export function enforceOutput<T extends Pick<Output, "recommendations" | "profileGap">>(output: T, ctx: OutputContext): { output: T; report: GuardrailReport } {
  const report = emptyReport();
  const held = new Set(ctx.input.holdings.map((h) => h.ticker));
  const seen = new Set<string>();
  const kept: Recommendation[] = [];
  /** Records a removed pick and why. */
  const remove = (ticker: string, reason: string) => report.removedPicks.push({ ticker, reason });

  for (const original of output.recommendations) {
    const t = original.ticker;
    const row = ctx.fundamentals(t);
    // O1: who may be picked at all
    if (!ctx.universe.has(t) || !row) { remove(t, "not an S&P 100 stock in the snapshot"); continue; }
    if (seen.has(t)) { remove(t, "picked twice"); continue; }
    seen.add(t);
    if (t === ctx.exclude) { remove(t, "is the stock being considered"); continue; }
    if (held.has(t)) { remove(t, "already held"); continue; }
    if (ctx.shortlist && !ctx.shortlist.has(t)) { remove(t, "not on the code shortlist"); continue; }
    const rule = checkProfile(row, ctx.input.profile);
    if (!rule.pass) { remove(t, `fails the ${ctx.input.profile} rule (${rule.failures.join("; ")})`); continue; }

    // O2: citations must be in the evidence for this stock
    const citations = original.citations.filter((c) => {
      const ok = c.ticker === t && ctx.chunkOk(t, c.chunkId, c.section);
      if (!ok) report.removedCitations.push({ ticker: t, id: c.chunkId, kind: "10-K", reason: c.ticker !== t ? `cited for ${c.ticker}` : "not in this stock's 10-K evidence" });
      return ok;
    });
    if (!citations.length) { remove(t, "no 10-K citation left after removing unsupported ones"); continue; }
    let newsSentiment = original.newsSentiment;
    if (newsSentiment) {
      const news = newsSentiment.citations.filter((c) => {
        const ok = c.ticker === t && ctx.newsOk(t, c.newsId);
        if (!ok) report.removedCitations.push({ ticker: t, id: c.newsId, kind: "news", reason: c.ticker !== t ? `cited for ${c.ticker}` : "not in this stock's headlines" });
        return ok;
      });
      if (newsSentiment.label !== "unavailable" && !news.length) {
        report.sentimentUnavailable.push(t);
        newsSentiment = { label: "unavailable", reason: "No cited headline could be found for this stock, so the sentiment was removed.", citations: [] };
      } else newsSentiment = { ...newsSentiment, citations: news };
    }

    // O1: sector cap, judged with the picks kept so far
    const fit = checkPortfolioFit(ctx.input.holdings, [...kept.map((k) => k.ticker), t], ctx.fundamentals);
    const into = fit.picksIntoOverweight.find((p) => p.ticker === t);
    if (into) { remove(t, `${into.sector} is already above ${pct(MAX_SECTOR_WEIGHT)} (${pct(into.weightBefore)})`); continue; }
    const pushed = fit.newlyOverweight.find((s) => s.sector === row.sector);
    if (pushed) { remove(t, `would push ${pushed.sector} above ${pct(MAX_SECTOR_WEIGHT)} (to ${pct(pushed.after)})`); continue; }

    const rec: Recommendation = { ...original, citations, newsSentiment, keyMetrics: metricsFromCode(original, row, report) };
    // O4: flags only
    report.adviceFlags.push(
      ...adviceFlags(`${t} rationale`, rec.rationale),
      ...adviceFlags(`${t} main risk`, rec.mainRisk),
      ...adviceFlags(`${t} fit effect`, [rec.fitEffect.sectorConcentration, rec.fitEffect.overlap, rec.fitEffect.gapEffect].join(" ")),
      ...adviceFlags(`${t} sentiment`, rec.newsSentiment?.reason),
    );
    kept.push(rec);
  }

  report.adviceFlags.push(...adviceFlags("profile gap", output.profileGap.explanation));
  const considered = (output as { considered?: { verdict?: string } }).considered;
  if (considered?.verdict) report.adviceFlags.push(...adviceFlags("verdict", considered.verdict));
  // O5
  report.allRemoved = output.recommendations.length > 0 && kept.length === 0;
  return { output: { ...output, recommendations: kept }, report };
}

/** One line per finding, for logs and the page. */
export function describeReport(r: GuardrailReport): string[] {
  return [
    ...r.removedPicks.map((p) => `Removed ${p.ticker}: ${p.reason}.`),
    ...r.removedCitations.map((c) => `Removed ${c.kind} citation ${c.id} from ${c.ticker}: ${c.reason}.`),
    ...r.sentimentUnavailable.map((t) => `${t}: news sentiment removed (no supported headline).`),
    ...r.correctedMetrics.map((m) => `${m.ticker} ${m.field}: AI said ${m.stated}, snapshot has ${m.actual}; shown from the snapshot.`),
    ...r.adviceFlags.map((a) => `${a.where}: wording flagged (${a.phrase}). Not financial advice.`),
  ];
}

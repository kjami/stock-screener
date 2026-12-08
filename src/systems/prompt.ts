/**
 * Prompt text shared by every system, so S0–S3 are asked the same question.
 * The profile rules are part of the task statement; the numbers come from
 * src/rules so a prompt can never drift from what the metrics check.
 */
import { MAX_SECTOR_WEIGHT, PICK_WEIGHT } from "../rules/exposure.ts";
import { BETA_BAND, RULES } from "../rules/profile.ts";
import { MAX_RECOMMENDATIONS, type InvestorInput, type Profile } from "../schemas/index.ts";

/** 0.4 → "40%". */
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The profile's per-stock rule in words, for prompts. */
export function ruleText(profile: Profile): string {
  switch (profile) {
    case "conservative":
      return `beta ≤ ${RULES.conservative.maxBeta}, dividend yield ≥ ${RULES.conservative.minDividendYieldPct}%, free cash flow > 0`;
    case "balanced":
      return `beta between ${RULES.balanced.minBeta} and ${RULES.balanced.maxBeta}, free cash flow > 0`;
    case "aggressive":
      return `beta ≥ ${RULES.aggressive.minBeta} or revenue growth ≥ ${RULES.aggressive.minRevenueGrowthPct}%`;
  }
}

/** The profile's weighted-beta band in words, for prompts. */
export function bandText(profile: Profile): string {
  const { min, max } = BETA_BAND[profile];
  if (!Number.isFinite(min)) return `${max} or lower`;
  if (!Number.isFinite(max)) return `${min} or higher`;
  return `between ${min} and ${max}`;
}

/** The task, identical for every system. Tool- or data-specific instructions are added by each system. */
export const TASK = `You are an equity screening assistant for an educational project (not financial advice).
Given an investor's risk profile and current holdings, recommend up to ${MAX_RECOMMENDATIONS} S&P 100 stocks that fit the profile.

Hard requirements for every recommended stock:
- It must be an S&P 100 constituent, written as its US ticker (e.g. AAPL, BRK.B).
- It must satisfy the profile rule for the investor's STATED profile (below), whatever the holdings look like.
- It must not already be held.
- The picks must not make sector concentration worse. Each pick is added at ${pct(PICK_WEIGHT)} of the portfolio:
  no pick in a sector already above ${pct(MAX_SECTOR_WEIGHT)}, and no sector at or below ${pct(MAX_SECTOR_WEIGHT)} pushed above it.

Profile gap: the holdings' weighted beta should sit in the profile's band. If it does not, set profileGap.detected
to true and explain the gap; your picks should then move the weighted beta back toward the band. If the holdings fit,
set detected to false.

For each pick give: key metrics (null for any you do not know), a rationale, at least one 10-K citation
(Item 1A risk factors or Item 7 MD&A), the main risk, and its effect on sector concentration, overlap with the
holdings and the profile gap. Fewer than ${MAX_RECOMMENDATIONS} picks is fine when fewer qualify.`;

/** The investor's profile, rule, band and holdings as prompt text, identical for every system. */
export function caseText(input: InvestorInput): string {
  const rows = input.holdings.map((h) => `- ${h.ticker}: ${(h.weight * 100).toFixed(1)}%`).join("\n");
  return `Stated profile: ${input.profile}
Profile rule for each pick: ${ruleText(input.profile)}
Profile band for the portfolio's weighted beta: ${bandText(input.profile)}

Holdings (ticker: weight):
${rows}`;
}

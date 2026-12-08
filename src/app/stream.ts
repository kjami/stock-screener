/**
 * The test UI's two AI actions, built on S1 (the system the decision rule
 * picked) and streamed so the page can render picks as they arrive.
 *
 *   explore(input)                S1 as evaluated: shortlist in code, one LLM call, up to 5 picks
 *   alternatives(input, ticker)   the investor is considering `ticker`: code checks it against the
 *                                 profile and portfolio, the shortlist favours its sector, and one LLM
 *                                 call gives a verdict plus up to 5 alternatives that fit
 *
 * Both yield events: stage messages, the code-computed context (exposure,
 * shortlist, evidence), partial outputs while the model writes, and a final
 * output with code checks on every pick. The alternatives path is a UI
 * feature and was not part of the evaluation.
 */
import { Output as AiOutput, streamText } from "ai";
import { z } from "zod";
import type { Config } from "../config.ts";
import { costUsd } from "../config.ts";
import type { DataSources } from "../data/index.ts";
import type { FundamentalsRow } from "../data/sources.ts";
import type { FilingIndex } from "../filings/search.ts";
import { reasoningOptions } from "../llm.ts";
import type { RunLogger, StepInput } from "../log.ts";
import { getLanguageModel } from "../providers.ts";
import { createMockModel } from "../testing/mock-model.ts";
import { addPicks, computeExposure, MAX_SECTOR_WEIGHT } from "../rules/exposure.ts";
import { betaGap, checkProfile } from "../rules/profile.ts";
import { InvestorInput, Output, ProfileGap, Recommendation, Ticker, type Profile } from "../schemas/index.ts";
import { capPerSector, MAX_PER_SECTOR, newSearchTally, prepareS1, tallySearch, type SearchTally, S1_INSTRUCTIONS, s1Prompt, SHORTLIST_SIZE, type Candidate, type Evidence } from "../systems/s1.ts";
import { TASK } from "../systems/prompt.ts";
import { createToolContext, getNews, isToolError, type ExposureResult, type ToolContext } from "../tools/index.ts";
import { readChunks } from "../filings/store.ts";
import { s0 } from "../systems/s0.ts";
import { s2 } from "../systems/s2.ts";
import { s3 } from "../systems/s3.ts";
import type { System } from "../systems/types.ts";
import { checkInvestorInput, checkTicker, describeReport, enforceOutput, reportHasFindings, type GuardrailReport, type OutputContext } from "../guardrails/index.ts";

/** Most same-sector stocks the alternatives shortlist holds. */
export const SAME_SECTOR_ALTERNATIVES = 4;

export interface AppDeps {
  config: Config;
  data: DataSources;
  filings: FilingIndex;
  logger: RunLogger;
}

export interface PickCheck {
  ticker: string;
  /** Null for systems without a code shortlist (S0, S2, S3). */
  inShortlist: boolean | null;
  passesProfile: boolean;
  invalidChunkIds: string[];
  invalidNewsIds: string[];
}

export type AppEvent =
  | { type: "stage"; message: string }
  | { type: "context"; exposure: ExposureResult; shortlist: ShortlistItem[]; evidence: Record<string, EvidenceItem>; considered?: ConsideredStock }
  | { type: "partial"; output: unknown }
  | { type: "warning"; key: string; message: string }
  | { type: "step"; kind: "llm" | "tool"; actor: string | null; name: string; detail: string; error: string | null; ms: number }
  | { type: "done"; output: unknown; checks: PickCheck[]; guardrails: GuardrailReport; usage: { model: string; inputTokens: number; outputTokens: number; costUsd: number | null; ms: number } }
  | { type: "error"; message: string };

export interface ShortlistItem {
  ticker: string;
  name: string;
  sector: string;
  beta: number;
  dividendYieldPct: number;
  revenueGrowthPct: number;
  freeCashFlowUsd: number;
  ifAdded: { sectorWeight: number; weightedBeta: number; betaGap: number };
}

export type EvidenceItem = { filings: { chunkId: string; section: string; text: string }[]; news: { newsId: string; publishedAt: string; headline: string; source: string | null }[] | null };

export interface ConsideredStock {
  ticker: string;
  name: string;
  sector: string;
  held: boolean;
  metrics: Pick<FundamentalsRow, "beta" | "dividendYieldPct" | "revenueGrowthPct" | "freeCashFlowUsd">;
  rule: { pass: boolean; failures: string[] };
  /** If added at 5%: the sector's weight and portfolio beta afterwards (null when already held). */
  ifAdded: { sectorWeightBefore: number; sectorWeight: number; weightedBetaBefore: number; weightedBeta: number; betaGapBefore: number; betaGap: number; concentrationOk: boolean } | null;
  headlines: { newsId: string; publishedAt: string; headline: string }[];
}

// ---------------------------------------------------------------- explore (S1)

export async function* explore(rawInput: unknown, deps: AppDeps, caseId: string): AsyncGenerator<AppEvent> {
  const input = checkInvestorInput(rawInput, universeOf(deps));
  const tctx = await toolContext(deps, caseId);
  yield { type: "stage", message: "Screening the S&P 100 and reading 10-K passages and headlines" };
  const { exposure, candidates, evidence, searches, screenedNews } = await prepareS1(input, tctx);
  yield { type: "context", exposure, shortlist: candidates.map(shortlistItem), evidence: evidenceRecord(evidence) };
  const warn = searchWarning(searches);
  if (warn) yield warn;
  const newsWarn = screenedNewsWarning(screenedNews);
  if (newsWarn) yield newsWarn;
  yield { type: "stage", message: "AI is choosing picks from the shortlist" };
  yield* streamPicks({
    deps,
    caseId,
    schema: Output,
    system: `${TASK}\n\n${S1_INSTRUCTIONS}`,
    prompt: s1Prompt(input, exposure, candidates, evidence),
    check: (out) => checkPicks(out.recommendations ?? [], input.profile, candidates, evidence, tctx),
    guard: (out) => enforceOutput(out, evidenceContext(input, tctx, candidates, evidence, deps)),
    mock: () => ({ recommendations: mockPicks(candidates, evidence), profileGap: mockGap(exposure) }),
  });
}

// ---------------------------------------------------------------- alternatives to one stock

export const AlternativesOutput = z.object({
  considered: z.object({
    ticker: Ticker,
    verdict: z.string().min(1),
  }),
  recommendations: z.array(Recommendation).max(5),
  profileGap: ProfileGap,
});
export type AlternativesOutput = z.infer<typeof AlternativesOutput>;

export const ALTERNATIVES_INSTRUCTIONS = `${S1_INSTRUCTIONS}
- The investor is considering one specific stock (below). In considered.verdict, say in 1–2 sentences whether it suits
  them, using ONLY the code-computed checks given for it (profile rule, sector concentration, beta effect, held or not).
- The picks are alternatives to that stock: prefer stocks in its sector when they qualify, and in each rationale say
  why the pick suits this investor better than (or as well as) the considered stock. Never pick the considered stock.`;

/** Shortlist for alternatives: up to 4 eligible stocks from the considered stock's sector, then the usual S1 order. */
export function alternativesShortlist(eligible: Candidate[], considered: string, sector: string): Candidate[] {
  const pool = eligible.filter((c) => c.row.ticker !== considered);
  const same = pool.filter((c) => c.row.sector === sector).slice(0, SAME_SECTOR_ALTERNATIVES);
  const taken = new Set(same.map((c) => c.row.ticker));
  const perSector = new Map([[sector, Math.max(same.length, MAX_PER_SECTOR)]]);
  return [...same, ...capPerSector(pool.filter((c) => !taken.has(c.row.ticker)), SHORTLIST_SIZE - same.length, perSector)];
}

/** Code checks for the stock the investor searched: the profile rule, whether it is held, and its effect on sector weight and beta if added at 5%. */
export function consideredStock(input: InvestorInput, row: FundamentalsRow, name: string, rows: Map<string, FundamentalsRow>, headlines: ConsideredStock["headlines"]): ConsideredStock {
  /** Fundamentals row for a ticker, for the exposure maths. */
  const lookup = (t: string) => rows.get(t);
  const held = input.holdings.some((h) => h.ticker === row.ticker);
  const rule = checkProfile(row, input.profile);
  let ifAdded: ConsideredStock["ifAdded"] = null;
  if (!held) {
    const before = computeExposure(input.holdings, lookup);
    const after = computeExposure(addPicks(input.holdings, [row.ticker]), lookup);
    const sectorWeightBefore = before.sectorWeights[row.sector] ?? 0;
    const sectorWeight = after.sectorWeights[row.sector] ?? 0;
    ifAdded = {
      sectorWeightBefore,
      sectorWeight,
      weightedBetaBefore: before.weightedBeta,
      weightedBeta: after.weightedBeta,
      betaGapBefore: betaGap(before.weightedBeta, input.profile),
      betaGap: betaGap(after.weightedBeta, input.profile),
      concentrationOk: sectorWeightBefore <= MAX_SECTOR_WEIGHT && sectorWeight <= MAX_SECTOR_WEIGHT,
    };
  }
  const { beta, dividendYieldPct, revenueGrowthPct, freeCashFlowUsd } = row;
  return { ticker: row.ticker, name, sector: row.sector, held, metrics: { beta, dividendYieldPct, revenueGrowthPct, freeCashFlowUsd }, rule, ifAdded, headlines };
}

/** The searched stock's code checks and headlines as prompt text, so the AI's verdict rests on them. */
export function consideredText(c: ConsideredStock, profile: Profile): string {
  /** 0.153 → "15.3%". */
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const m = c.metrics;
  const lines = [
    `## Stock the investor is considering: ${c.ticker} — ${c.name} (${c.sector})`,
    `Metrics: beta ${m.beta}, dividendYieldPct ${m.dividendYieldPct}, revenueGrowthPct ${m.revenueGrowthPct}, freeCashFlowUsd ${m.freeCashFlowUsd}`,
    `Profile rule (${profile}): ${c.rule.pass ? "PASSES" : `FAILS — ${c.rule.failures.join("; ")}`}`,
    c.held
      ? "Already held by the investor."
      : `If added at 5%: ${c.sector} ${pct(c.ifAdded!.sectorWeightBefore)} → ${pct(c.ifAdded!.sectorWeight)} (${c.ifAdded!.concentrationOk ? "within" : "BREAKS"} the ${pct(MAX_SECTOR_WEIGHT)} sector limit); weighted beta ${c.ifAdded!.weightedBetaBefore.toFixed(3)} → ${c.ifAdded!.weightedBeta.toFixed(3)} (gap to band ${c.ifAdded!.betaGapBefore.toFixed(3)} → ${c.ifAdded!.betaGap.toFixed(3)})`,
    "Recent headlines:",
    ...(c.headlines.length ? c.headlines.map((h) => `  ${h.publishedAt.slice(0, 10)} ${h.headline}`) : ["  (none)"]),
  ];
  return lines.join("\n");
}

/** Searched-stock flow: checks the stock in code, then streams S1-style alternatives that suit the investor better, through the output guardrails. */
export async function* alternatives(rawInput: unknown, ticker: string, deps: AppDeps, caseId: string): AsyncGenerator<AppEvent> {
  const input = checkInvestorInput(rawInput, universeOf(deps));
  const t = checkTicker(ticker, universeOf(deps));
  const tctx = await toolContext(deps, caseId);
  const row = tctx.rows.get(t);
  if (!row) throw new Error(`${t} has no fundamentals in the snapshot`);
  const name = deps.data.universe.members.find((m) => m.ticker === t)?.name ?? t;
  const news = await getNews(tctx, t);
  const considered = consideredStock(input, row, name, tctx.rows, isToolError(news) ? [] : news.headlines.map(({ newsId, publishedAt, headline }) => ({ newsId, publishedAt, headline })));

  yield { type: "stage", message: `Checking ${t} against the profile, then finding alternatives` };
  const { exposure, candidates, evidence, searches, screenedNews } = await prepareS1(input, tctx, (eligible) => alternativesShortlist(eligible, t, row.sector));
  yield { type: "context", exposure, shortlist: candidates.map(shortlistItem), evidence: evidenceRecord(evidence), considered };
  const warn = searchWarning(searches);
  if (warn) yield warn;
  const newsWarn = screenedNewsWarning(screenedNews);
  if (newsWarn) yield newsWarn;
  yield { type: "stage", message: "AI alternatives are loading" };
  yield* streamPicks({
    deps,
    caseId,
    schema: AlternativesOutput,
    system: `${TASK}\n\n${ALTERNATIVES_INSTRUCTIONS}`,
    prompt: `${s1Prompt(input, exposure, candidates, evidence)}\n\n${consideredText(considered, input.profile)}`,
    check: (out) => checkPicks((out.recommendations ?? []).filter((r) => r.ticker !== t), input.profile, candidates, evidence, tctx),
    guard: (out) => enforceOutput(out, { ...evidenceContext(input, tctx, candidates, evidence, deps), exclude: t }),
    mock: () => ({
      considered: { ticker: t, verdict: `MOCK OUTPUT: ${t} ${considered.rule.pass ? "passes" : "fails"} the ${input.profile} rule${considered.held ? " and is already held" : ""}.` },
      recommendations: mockPicks(candidates, evidence),
      profileGap: mockGap(exposure),
    }),
  });
}

// ---------------------------------------------------------------- shared

/**
 * Provider errors can quote part of the key ("Incorrect API key provided: sk-proj-****abcd"); the
 * warning goes to every visitor, and the key may be the server's, so key-like tokens are cut to a prefix.
 */
export const maskKeys = (s: string) => s.replace(/\b(sk|pk|AIza)[-_A-Za-z0-9*]{6,}/g, "$1-…");

/** A page warning when any 10-K search failed or fell back to keyword-only ranking; null when all went normally. */
export function searchWarning(t: SearchTally): AppEvent | null {
  if (!t.failed && !t.keywordOnly) return null;
  const parts: string[] = [];
  if (t.keywordOnly) parts.push(`${t.keywordOnly} of ${t.total} 10-K searches used keyword ranking only because the embedding service was unavailable${t.keywordReason ? ` (${maskKeys(t.keywordReason).slice(0, 160)})` : ""}, so passages may be less relevant than usual`);
  if (t.failed) parts.push(`${t.failed} of ${t.total} 10-K searches failed${t.firstError ? ` (${maskKeys(t.firstError).slice(0, 140)})` : ""}, so some stocks have no 10-K passages to cite`);
  return { type: "warning", key: "filings", message: `${parts.join(". ")}.` };
}

/** API_PROVIDER=mock: the first 3 shortlisted stocks with their real ids, every text marked as mock. */
function mockPicks(candidates: Candidate[], evidence: Evidence): Output["recommendations"] {
  return candidates.slice(0, 3).map((c) => {
    const ev = evidence.get(c.row.ticker);
    const news = ev?.news?.slice(0, 2) ?? [];
    const { beta, dividendYieldPct, revenueGrowthPct, freeCashFlowUsd, sector } = c.row;
    return {
      ticker: c.row.ticker,
      keyMetrics: { beta, dividendYieldPct, revenueGrowthPct, freeCashFlowUsd, sector },
      rationale: `MOCK OUTPUT: canned text from the mock provider for ${c.row.name}, not a real recommendation. It shows how a pick's rationale streams in and wraps across several lines.`,
      citations: (ev?.filings ?? []).slice(0, 2).map((f) => ({ chunkId: f.chunkId, ticker: c.row.ticker, section: f.section })),
      mainRisk: "MOCK OUTPUT: main risk would be drawn from the cited Item 1A passage.",
      fitEffect: {
        sectorConcentration: `MOCK: ${sector} goes to ${(c.alone.sectorWeight * 100).toFixed(1)}%`,
        overlap: "MOCK: not held",
        gapEffect: `MOCK: weighted beta becomes ${c.alone.weightedBeta.toFixed(3)}`,
      },
      newsSentiment: news.length ? { label: "neutral" as const, reason: "MOCK OUTPUT", citations: news.map((n) => ({ newsId: n.newsId, ticker: c.row.ticker })) } : { label: "unavailable" as const, reason: "MOCK OUTPUT", citations: [] },
    };
  });
}

/** Profile gap for API_PROVIDER=mock, computed from the exposure numbers. */
const mockGap = (exposure: ExposureResult) => {
  const gap = exposure.before.betaGap ?? 0;
  return { detected: gap > 0, explanation: `MOCK OUTPUT: weighted beta ${exposure.before.weightedBeta.toFixed(3)}, ${gap > 0 ? `outside the band by ${gap.toFixed(3)}` : "inside the band"}.` };
};

/** Tool context for one app request, logged under the app's run. */
async function toolContext(deps: AppDeps, caseId: string): Promise<ToolContext> {
  return createToolContext({ caseId, logger: deps.logger, data: deps.data, filings: deps.filings, actor: "app" });
}

/** A shortlist candidate as the page shows it. */
const shortlistItem = (c: Candidate): ShortlistItem => ({
  ticker: c.row.ticker,
  name: c.row.name,
  sector: c.row.sector,
  beta: c.row.beta,
  dividendYieldPct: c.row.dividendYieldPct,
  revenueGrowthPct: c.row.revenueGrowthPct,
  freeCashFlowUsd: c.row.freeCashFlowUsd,
  ifAdded: c.alone,
});

/** Evidence map → plain object of 10-K passages and headlines per ticker, for the page. */
const evidenceRecord = (ev: Evidence): Record<string, EvidenceItem> =>
  Object.fromEntries(
    [...ev].map(([t, e]) => [
      t,
      {
        filings: e.filings.map(({ chunkId, section, text }) => ({ chunkId, section, text })),
        news: e.news && e.news.map(({ newsId, publishedAt, headline, source }) => ({ newsId, publishedAt, headline, source: source ?? null })),
      },
    ]),
  );

/** Code checks on the final picks, shown next to each one in the UI. */
export function checkPicks(
  recs: { ticker: string; citations: { chunkId: string }[]; newsSentiment: { citations: { newsId: string }[] } | null }[],
  profile: Profile,
  candidates: Candidate[],
  evidence: Evidence,
  tctx: Pick<ToolContext, "rows">,
): PickCheck[] {
  const listed = new Set(candidates.map((c) => c.row.ticker));
  return recs.map((r) => {
    const ev = evidence.get(r.ticker);
    const chunkIds = new Set(ev?.filings.map((f) => f.chunkId) ?? []);
    const newsIds = new Set(ev?.news?.map((n) => n.newsId) ?? []);
    const row = tctx.rows.get(r.ticker);
    return {
      ticker: r.ticker,
      inShortlist: listed.has(r.ticker),
      passesProfile: row ? checkProfile(row, profile).pass : false,
      invalidChunkIds: r.citations.map((c) => c.chunkId).filter((id) => !chunkIds.has(id)),
      invalidNewsIds: (r.newsSentiment?.citations ?? []).map((c) => c.newsId).filter((id) => !newsIds.has(id)),
    };
  });
}

/** One streamed LLM call: yields partial outputs as the model writes, then the guarded final output with its code checks, guardrail report and usage. */
async function* streamPicks<S extends z.ZodType<{ recommendations: unknown[] }>>(opts: {
  deps: AppDeps;
  caseId: string;
  schema: S;
  system: string;
  prompt: string;
  check: (out: z.infer<S>) => PickCheck[];
  /** Output guardrails (O1–O5): what the page gets instead of the raw output. */
  guard: (out: z.infer<S>) => { output: z.infer<S>; report: GuardrailReport };
  /** Canned answer for API_PROVIDER=mock, so the UI can be tried without a key. */
  mock: () => z.infer<S>;
}): AsyncGenerator<AppEvent> {
  const { config, logger } = opts.deps;
  const model = config.provider === "mock" ? createMockModel({ modelId: "mock-generator", response: opts.mock(), streamDelayMs: 15 }) : getLanguageModel(config, "generator");
  const name = typeof model === "string" ? model : model.modelId;
  const t0 = performance.now();
  // streamText reports provider errors (quota, auth, rate limit) here rather than throwing from the stream.
  let streamError: unknown = null;
  const result = streamText({
    onError: ({ error }) => {
      streamError ??= error;
    },
    model,
    system: opts.system,
    prompt: opts.prompt,
    providerOptions: reasoningOptions(config.reasoningEffort),
    telemetry: { functionId: "app" },
    output: AiOutput.object({ schema: opts.schema }),
  });
  let last = "";
  for await (const partial of result.partialOutputStream) {
    const json = JSON.stringify(partial);
    if (json === last) continue;
    last = json;
    yield { type: "partial", output: partial };
  }
  if (streamError) throw streamError instanceof Error ? streamError : new Error(String(streamError));
  const output = opts.schema.parse(await result.output);
  const usage = await result.totalUsage;
  const ms = Math.round(performance.now() - t0);
  const tokens = { input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0 };
  const cost = costUsd(name, tokens.input, tokens.output);
  logger.log({ caseId: opts.caseId, kind: "llm", name, actor: "app", input: { system: opts.system, prompt: opts.prompt }, output, tokens, costUsd: cost, ms });
  const guarded = opts.guard(output);
  logGuardrails(logger, opts.caseId, guarded.report);
  yield { type: "done", output: guarded.output, checks: opts.check(guarded.output), guardrails: guarded.report, usage: { model: name, inputTokens: tokens.input, outputTokens: tokens.output, costUsd: cost, ms } };
}

// ---------------------------------------------------------------- the other evaluated systems (S0, S2, S3)

export const OTHER_SYSTEMS: Record<"s0" | "s2" | "s3", System> = { s0, s2, s3 };
export type AppSystemId = "s1" | keyof typeof OTHER_SYSTEMS;

/** Shortens a value (string or JSON) to n characters for a step line. */
const clip = (x: unknown, n = 140) => {
  const t = typeof x === "string" ? x : JSON.stringify(x);
  return t && t.length > n ? `${t.slice(0, n)}…` : (t ?? "");
};

/**
 * Runs S0, S2 or S3 exactly as evaluated. They don't stream their answer, so this streams their
 * logged steps (tool calls, model calls) while they work, then the final output with code checks.
 */
export async function* runSystem(id: keyof typeof OTHER_SYSTEMS, rawInput: unknown, deps: AppDeps, caseId: string): AsyncGenerator<AppEvent> {
  const input = checkInvestorInput(rawInput, universeOf(deps));
  const system = OTHER_SYSTEMS[id];
  const queue: AppEvent[] = [];
  const searches = newSearchTally();
  let wake: (() => void) | null = null;
  /** Queues an event for the generator and wakes it if it is waiting. */
  const push = (e: AppEvent) => {
    queue.push(e);
    wake?.();
  };
  const base = deps.logger;
  const logger: RunLogger = {
    runId: base.runId,
    system: base.system,
    path: base.path,
    totals: (c) => base.totals(c),
    /** Logs the step, then turns it into a page event (and a search warning for 10-K searches). */
    log(entry: StepInput) {
      const rec = base.log(entry);
      if (entry.kind === "tool" && entry.name === "searchFilings" && entry.output && typeof entry.output === "object") {
        tallySearch(searches, entry.output as Parameters<typeof tallySearch>[1]);
        const warn = searchWarning(searches);
        if (warn) push(warn);
      }
      push({
        type: "step",
        kind: entry.kind,
        actor: entry.actor ?? null,
        name: entry.name,
        detail: entry.kind === "tool" ? clip(entry.input) : entry.tokens ? `${entry.tokens.input.toLocaleString()} in / ${entry.tokens.output.toLocaleString()} out tokens` : "",
        error: entry.error ?? null,
        ms: entry.ms,
      });
      return rec;
    },
  };

  yield { type: "stage", message: `${system.label} is working` };
  const t0 = performance.now();
  let settled = false;
  let output: Output | null = null;
  let failure: unknown = null;
  const run = system
    .run(input, { caseId, logger, config: deps.config, data: deps.data, filings: deps.filings })
    .then((o) => (output = o), (err) => (failure = err))
    .finally(() => {
      settled = true;
      wake?.();
    });
  while (!settled || queue.length) {
    if (!queue.length) await new Promise<void>((r) => (wake = r));
    wake = null;
    while (queue.length) yield queue.shift()!;
  }
  await run;
  if (failure) throw failure instanceof Error ? failure : new Error(String(failure));
  const raw = output as unknown as Output;
  const totals = base.totals(caseId);
  const rows = new Map((await deps.data.fundamentals.getAll()).map((r) => [r.ticker, r]));
  const guarded = enforceOutput(raw, await corpusContext(input, raw, rows, deps));
  logGuardrails(base, caseId, guarded.report);
  const out = guarded.output;
  yield {
    type: "done",
    output: out,
    checks: await checkAnyPicks(out.recommendations, input.profile, rows, deps),
    guardrails: guarded.report,
    usage: { model: system.label, inputTokens: totals.tokens.input, outputTokens: totals.tokens.output, costUsd: totals.costUsd, ms: Math.round(performance.now() - t0) },
  };
}

/** Code checks without a shortlist: the profile rule, and whether each cited 10-K chunk and headline exists for that stock. */
export async function checkAnyPicks(recs: Output["recommendations"], profile: Profile, rows: Map<string, FundamentalsRow>, deps: Pick<AppDeps, "data">): Promise<PickCheck[]> {
  return Promise.all(
    recs.map(async (r) => {
      const row = rows.get(r.ticker);
      const chunkIds = new Set(readChunks(r.ticker).map((c) => c.chunkId));
      const newsIds = new Set((await deps.data.news.getTopNews(r.ticker).catch(() => [])).map((n) => n.newsId));
      return {
        ticker: r.ticker,
        inShortlist: null,
        passesProfile: row ? checkProfile(row, profile).pass : false,
        invalidChunkIds: r.citations.map((c) => c.chunkId).filter((cid) => !chunkIds.has(cid)),
        invalidNewsIds: (r.newsSentiment?.citations ?? []).map((c) => c.newsId).filter((nid) => !newsIds.has(nid)),
      };
    }),
  );
}

// ---------------------------------------------------------------- guardrails

const universes = new WeakMap<DataSources, ReadonlySet<string>>();
/** The universe as a set, built once per data source. */
export function universeOf(deps: Pick<AppDeps, "data">): ReadonlySet<string> {
  let u = universes.get(deps.data);
  if (!u) universes.set(deps.data, (u = new Set(deps.data.universe.members.map((m) => m.ticker))));
  return u;
}

/** S1 and alternatives: picks must come from the shortlist and cite only the evidence the model was given. */
export function evidenceContext(input: InvestorInput, tctx: Pick<ToolContext, "rows">, candidates: Candidate[], evidence: Evidence, deps: Pick<AppDeps, "data">): OutputContext {
  return {
    input,
    fundamentals: (t) => tctx.rows.get(t),
    universe: universeOf(deps),
    shortlist: new Set(candidates.map((c) => c.row.ticker)),
    chunkOk: (t, id, section) => evidence.get(t)?.filings.some((f) => f.chunkId === id && f.section === section) ?? false,
    newsOk: (t, id) => evidence.get(t)?.news?.some((n) => n.newsId === id) ?? false,
  };
}

/** S0, S2, S3: no shortlist; citations must exist in that stock's 10-K chunks and headlines. */
export async function corpusContext(input: InvestorInput, out: Output, rows: Map<string, FundamentalsRow>, deps: Pick<AppDeps, "data">): Promise<OutputContext> {
  const tickers = [...new Set(out.recommendations.map((r) => r.ticker))].filter((t) => rows.has(t));
  const chunks = new Map(tickers.map((t) => [t, new Map(readChunks(t).map((c) => [c.chunkId, c.section]))]));
  const news = new Map(await Promise.all(tickers.map(async (t) => [t, new Set((await deps.data.news.getTopNews(t).catch(() => [])).map((n) => n.newsId))] as const)));
  return {
    input,
    fundamentals: (t) => rows.get(t),
    universe: universeOf(deps),
    chunkOk: (t, id, section) => chunks.get(t)?.get(id) === section,
    newsOk: (t, id) => news.get(t)?.has(id) ?? false,
  };
}

/** Guardrail I3 on the page: headlines held back because they read like instructions to a model. */
export function screenedNewsWarning(dropped: { ticker: string; newsId: string; pattern: string }[]): AppEvent | null {
  if (!dropped.length) return null;
  const which = dropped.map((d) => `${d.ticker} ${d.newsId} (${d.pattern})`).join(", ");
  return { type: "warning", key: "news-screen", message: `${dropped.length} headline${dropped.length === 1 ? " was" : "s were"} left out because ${dropped.length === 1 ? "it reads" : "they read"} like instructions to an AI rather than news: ${which}.` };
}

/** One logged step per answer the guardrails changed, so runs/ and the server log show what happened. */
function logGuardrails(logger: RunLogger, caseId: string, report: GuardrailReport): void {
  if (!reportHasFindings(report)) return;
  logger.log({ caseId, kind: "tool", name: "guardrails", actor: "guardrails", input: null, output: report, ms: 0 });
  for (const line of describeReport(report)) console.log(`[guardrails] ${caseId}: ${line}`);
}

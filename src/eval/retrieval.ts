/**
 * Retrieval evaluation (design doc §3, "Retrieval Recall@5"): 30 hand-labelled
 * question → chunk pairs. Each question is searched within its company's
 * 10-K (the same ticker scoping searchFilings uses), with no section filter.
 *
 *   Recall@5   share of questions with at least one relevant chunk in the top 5 (the headline metric)
 *   Recall@1   same, top 1
 *   MRR@5      mean reciprocal rank of the first relevant chunk (0 if none in the top 5)
 *   Coverage@5 share of ALL relevant chunks found in their question's top 5 (stricter: multi-chunk answers)
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { FilingIndex } from "../filings/search.ts";
import { FilingSection } from "../schemas/index.ts";
import { rate, type Rate } from "./metrics.ts";

export const RETRIEVAL_LABELS_PATH = "data/testset/retrieval-labels.json";

export const RetrievalLabels = z.object({
  status: z.enum(["draft", "reviewed"]),
  corpus: z.object({ asOf: z.string(), chunker: z.object({ targetTokens: z.number(), maxTokens: z.number() }) }),
  instructions: z.string(),
  /** What the human review changed (present once status is "reviewed"). */
  review: z.object({ date: z.string(), by: z.string(), changes: z.array(z.string()) }).optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        ticker: z.string(),
        section: FilingSection,
        question: z.string().min(10),
        relevant: z.array(z.string()).min(1),
        evidence: z.array(z.object({ chunkId: z.string(), excerpt: z.string() })),
      }),
    )
    .length(30),
});
export type RetrievalLabels = z.infer<typeof RetrievalLabels>;

/** Reads and validates the hand-labelled retrieval questions. */
export function loadRetrievalLabels(path = RETRIEVAL_LABELS_PATH): RetrievalLabels {
  return RetrievalLabels.parse(JSON.parse(readFileSync(path, "utf8")));
}

export interface RetrievalCase {
  id: string;
  ticker: string;
  question: string;
  relevant: string[];
  retrieved: string[];
  /** 1-based rank of the first relevant chunk in the top k, or null. */
  firstRelevantRank: number | null;
  foundRelevant: number;
  ms: number;
}

export interface RetrievalSummary {
  backend: string;
  mode: string;
  k: number;
  recallAtK: Rate;
  recallAt1: Rate;
  mrrAtK: number;
  coverageAtK: Rate;
  latency: { p50Ms: number; p95Ms: number };
  misses: string[];
}

/** Rank of the first relevant chunk in the results (null if none) and how many relevant chunks were found. */
export function scoreRetrieval(relevant: string[], retrieved: string[]): { firstRelevantRank: number | null; foundRelevant: number } {
  const rel = new Set(relevant);
  const idx = retrieved.findIndex((id) => rel.has(id));
  return { firstRelevantRank: idx < 0 ? null : idx + 1, foundRelevant: retrieved.filter((id) => rel.has(id)).length };
}

/** Recall@k, recall@1, MRR@k, coverage and latency over all labelled questions. */
export function summarizeRetrieval(backend: string, k: number, cases: RetrievalCase[], mode = "dense"): RetrievalSummary {
  const ms = cases.map((c) => c.ms).sort((a, b) => a - b);
  /** The p-th percentile search latency (nearest rank). */
  const pct = (p: number) => (ms.length ? ms[Math.min(ms.length - 1, Math.ceil((p / 100) * ms.length) - 1)]! : 0);
  return {
    backend,
    mode,
    k,
    recallAtK: rate(cases.filter((c) => c.firstRelevantRank !== null).length, cases.length),
    recallAt1: rate(cases.filter((c) => c.firstRelevantRank === 1).length, cases.length),
    mrrAtK: cases.length ? Math.round((cases.reduce((s, c) => s + (c.firstRelevantRank ? 1 / c.firstRelevantRank : 0), 0) / cases.length) * 1000) / 1000 : 0,
    coverageAtK: rate(cases.reduce((n, c) => n + c.foundRelevant, 0), cases.reduce((n, c) => n + c.relevant.length, 0)),
    latency: { p50Ms: pct(50), p95Ms: pct(95) },
    misses: cases.filter((c) => c.firstRelevantRank === null).map((c) => c.id),
  };
}

/** Runs every labelled question through the index and scores it. Stops on a keyword-only search, which would not measure embeddings. */
export async function runRetrievalEval(index: FilingIndex, labels: RetrievalLabels, k = 5): Promise<{ summary: RetrievalSummary; cases: RetrievalCase[] }> {
  const cases: RetrievalCase[] = [];
  for (const item of labels.items) {
    const t0 = performance.now();
    const hits = await index.search(item.ticker, item.question, { k });
    const ms = Math.round(performance.now() - t0);
    // A keyword-only fallback would measure a different search than the one named: stop instead.
    const degraded = hits.find((h) => h.degraded)?.degraded;
    if (degraded) throw new Error(`retrieval eval stopped on ${item.id}: ${degraded}`);
    const retrieved = hits.map((h) => h.chunkId);
    cases.push({ id: item.id, ticker: item.ticker, question: item.question, relevant: item.relevant, retrieved, ...scoreRetrieval(item.relevant, retrieved), ms });
  }
  return { summary: summarizeRetrieval(index.backend, k, cases, index.mode), cases };
}

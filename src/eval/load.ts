/**
 * Loads everything the evaluator checks against, for scripts: the frozen test
 * set, references (fundamentals, news, universe, 10-K chunk ids) and chunk
 * text for the judge.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fundamentalsPath, readFundamentalsSnapshot } from "../data/fundamentals.ts";
import { newsPath, readNewsSnapshot } from "../data/news.ts";
import { loadUniverse } from "../data/universe.ts";
import { readAllChunks } from "../filings/store.ts";
import type { Output } from "../schemas/index.ts";
import { buildReferences, chunkIndexFrom, type References } from "./references.ts";
import type { CaseResult } from "./runner.ts";
import { loadTestSet, type TestCase, type TestSet } from "./testset.ts";

export interface EvalData {
  set: TestSet;
  byId: Map<string, TestCase>;
  refs: References;
  chunkText: (chunkId: string) => string | undefined;
}

/** Loads the test set and everything outputs are checked against: fundamentals, news, universe and the 10-K chunk index. */
export function loadEvalData(): EvalData {
  const set = loadTestSet();
  const f = readFundamentalsSnapshot(fundamentalsPath(set.fundamentalsSnapshot));
  const n = readNewsSnapshot(newsPath(set.fundamentalsSnapshot));
  const chunks = readAllChunks();
  const text = new Map(chunks.map((c) => [c.chunkId, c.text]));
  return {
    set,
    byId: new Map(set.cases.map((c) => [c.id, c])),
    refs: buildReferences({
      fundamentalsAsOf: f.asOf,
      rows: f.rows,
      universe: loadUniverse().members.map((m) => m.ticker),
      newsAsOf: n.asOf,
      newsItems: n.items,
      chunks: chunkIndexFrom(chunks),
    }),
    chunkText: (id) => text.get(id),
  };
}

/** Reads a run's per-case results (runs/<id>/results.jsonl). */
export function readRunResults(runDir: string): (CaseResult & { output: Output | null })[] {
  return readFileSync(join(runDir, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as CaseResult);
}

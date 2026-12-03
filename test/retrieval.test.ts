import { describe, expect, it } from "vitest";
import { loadRetrievalLabels, runRetrievalEval, scoreRetrieval, summarizeRetrieval, type RetrievalLabels } from "../src/eval/retrieval.ts";
import type { FilingIndex } from "../src/filings/search.ts";
import { readChunks } from "../src/filings/store.ts";

describe("scoreRetrieval", () => {
  it("finds the rank of the first relevant chunk and counts every relevant one", () => {
    expect(scoreRetrieval(["b", "d"], ["a", "b", "c", "d", "e"])).toEqual({ firstRelevantRank: 2, foundRelevant: 2 });
    expect(scoreRetrieval(["z"], ["a", "b"])).toEqual({ firstRelevantRank: null, foundRelevant: 0 });
  });
});

describe("runRetrievalEval", () => {
  it("scores each question against a backend and summarises Recall@k, Recall@1, MRR and coverage", async () => {
    const answers: Record<string, string[]> = { "q-hit1": ["A-1A-0001", "x"], "q-hit3": ["x", "y", "B-7-0002"], "q-miss": ["x", "y"] };
    const fake: FilingIndex = {
      backend: "local",
      mode: "dense",
      search: async (_t, query) => answers[query]!.map((chunkId) => ({ chunkId, ticker: "T", section: "1A" as const, filingDate: "", score: 1, text: "" })),
    };
    const item = (id: string, relevant: string[]) => ({ id, ticker: "T", section: "1A" as const, question: id, relevant, evidence: [] });
    const labels = { items: [item("q-hit1", ["A-1A-0001"]), item("q-hit3", ["B-7-0002", "B-7-0003"]), item("q-miss", ["C-1A-0009"])] } as unknown as RetrievalLabels;
    const { summary, cases } = await runRetrievalEval(fake, labels, 5);
    expect(cases.map((c) => c.firstRelevantRank)).toEqual([1, 3, null]);
    expect(summary.recallAtK).toEqual({ value: 0.6667, num: 2, den: 3 });
    expect(summary.recallAt1).toEqual({ value: 0.3333, num: 1, den: 3 });
    expect(summary.mrrAtK).toBeCloseTo((1 + 1 / 3) / 3, 3);
    expect(summary.coverageAtK).toEqual({ value: 0.5, num: 2, den: 4 });
    expect(summary.misses).toEqual(["q-miss"]);
    expect(summarizeRetrieval("local", 5, []).recallAtK.value).toBeNull();
  });
});

describe("retrieval labels file", () => {
  const labels = loadRetrievalLabels();
  it("has 30 questions whose relevant chunks exist in the corpus, in the stated section", () => {
    expect(labels.items).toHaveLength(30);
    expect(new Set(labels.items.map((i) => i.id)).size).toBe(30);
    for (const item of labels.items) {
      const ids = new Map(readChunks(item.ticker).map((c) => [c.chunkId, c.section]));
      for (const id of item.relevant) {
        expect(ids.has(id), `${item.id}: ${id}`).toBe(true);
        expect(ids.get(id), `${item.id}: ${id} section`).toBe(item.section);
      }
    }
  });
});

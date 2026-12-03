import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { Bm25Index, reciprocalRankFusion, RRF_K, tokenize } from "../src/filings/bm25.ts";
import { embedTexts } from "../src/filings/embed.ts";
import { localFilingIndex } from "../src/filings/search.ts";
import { ensureDirs, writeChunks, writeManifest, writeVectors } from "../src/filings/store.ts";

describe("tokenize", () => {
  it("lower-cases, drops stopwords and possessives, keeps numbers", () => {
    expect(tokenize("Why did U.S. Bancorp's net interest margin change in 2025?")).toEqual(["bancorp", "net", "interest", "margin", "change", "2025"]);
    expect(tokenize("Asset & Wealth Management")).toEqual(["asset", "wealth", "management"]);
  });
});

describe("Bm25Index", () => {
  const filler = "the business reported results for the year and discussed operations in detail";
  const docs = [
    { id: "overview", text: `${filler} interest rates moved during the year` },
    { id: "nim", text: `net interest margin increased because of higher yields; net interest margin was 2.72 percent` },
    { id: "nim-once", text: `${filler} net interest margin` },
    { id: "other", text: `${filler} ${filler}` },
  ];
  const index = new Bm25Index(docs);

  it("weights rare terms above common ones", () => {
    expect(index.idf("margin")).toBeGreaterThan(index.idf("business"));
    expect(index.idf("missing-term")).toBeGreaterThan(index.idf("margin"));
  });

  it("ranks the chunk that uses the query terms first and leaves out chunks with no match", () => {
    const res = index.search("net interest margin");
    expect(res[0]!.id).toBe("nim");
    expect(res.map((r) => r.id)).not.toContain("other");
  });

  it("saturates term frequency: repeating a term helps less and less", () => {
    const ix = new Bm25Index([
      { id: "x1", text: "hess production" },
      { id: "x2", text: "hess hess production" },
      { id: "x5", text: "hess hess hess hess hess production" },
      { id: "none", text: "permian basin" },
    ]);
    const s = Object.fromEntries(ix.search("hess").map((r) => [r.id, r.score]));
    expect(s.x2! - s.x1!).toBeGreaterThan(0);
    expect(s.x5! / s.x1!).toBeLessThan(2.2); // k1 + 1 caps the gain
  });

  it("applies a filter to the ranked ids", () => {
    expect(index.search("net interest margin", (id) => id !== "nim")[0]!.id).toBe("nim-once");
  });
});

describe("reciprocalRankFusion", () => {
  it("scores 1/(k + rank) per list and favours items found by both lists", () => {
    const fused = reciprocalRankFusion([
      ["a", "b", "c"],
      ["c", "b", "d"],
    ]);
    // c (3rd + 1st) edges out b (2nd + 2nd); both beat a and d, which only one list found.
    expect(fused.map((f) => f.id)).toEqual(["c", "b", "a", "d"]);
    expect(fused[0]!.score).toBeCloseTo(1 / (RRF_K + 3) + 1 / (RRF_K + 1), 12);
    expect(fused[1]!.score).toBeCloseTo(2 / (RRF_K + 2), 12);
  });
});

describe("hybrid search", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "screener-hybrid-"));
    ensureDirs(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("fuses dense and keyword rankings and reports the RRF score", async () => {
    const config = loadConfig({ API_PROVIDER: "mock" });
    const texts = ["overview of the year and results", "net interest margin rose on higher yields", "deposits and funding costs", "net income per share"];
    writeChunks("USB", texts.map((text, i) => ({ chunkId: `USB-7-000${i}`, ticker: "USB", section: "7" as const, filingDate: "2026-02-23", seq: i, tokens: 8, text })), dir);
    const { vectors } = await embedTexts(config, texts);
    writeVectors("USB", vectors, dir);
    writeManifest({ asOf: "2026-11-25", chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: vectors[0]!.length }, filings: [], failed: [] }, dir);

    const hybrid = localFilingIndex(config, dir, "hybrid");
    expect(hybrid.mode).toBe("hybrid");
    const hits = await hybrid.search("USB", "net interest margin", { k: 2 });
    expect(hits[0]!.chunkId).toBe("USB-7-0001");
    expect(hits[0]!.score).toBeCloseTo(2 / (RRF_K + 1), 4);
    expect(localFilingIndex(config, dir).mode).toBe("hybrid"); // the configured default
    expect(localFilingIndex(config, dir, "dense").mode).toBe("dense");
  });
});

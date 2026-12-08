import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.ts";

// The embedding API refuses every call, as it does when the OpenAI project hits its spend limit.
vi.mock("../src/filings/embed.ts", async (orig) => ({
  ...(await orig<typeof import("../src/filings/embed.ts")>()),
  embedQuery: async () => {
    throw new Error("Your project has reached its configured enforced spend limit.");
  },
}));
const { localFilingIndex } = await import("../src/filings/search.ts");
const { ensureDirs, writeChunks, writeManifest, writeVectors } = await import("../src/filings/store.ts");
const { searchFilings } = await import("../src/tools/index.ts");
const { runRetrievalEval } = await import("../src/eval/retrieval.ts");
const { maskKeys, searchWarning } = await import("../src/app/stream.ts");
const { newSearchTally, tallySearch } = await import("../src/systems/s1.ts");
const { createRunLogger } = await import("../src/log.ts");

const dir = mkdtempSync(join(tmpdir(), "screener-fallback-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
ensureDirs(dir);
const texts = ["talc litigation claims and settlements", "pharmaceutical sales growth in oncology", "litigation reserves for talc lawsuits rose"];
writeChunks("JNJ", texts.map((text, i) => ({ chunkId: `JNJ-${i < 2 ? "1A" : "7"}-000${i}`, ticker: "JNJ", section: (i < 2 ? "1A" : "7") as "1A" | "7", filingDate: "2026-02-11", seq: i, tokens: 10, text })), dir);
writeVectors("JNJ", texts.map(() => [1, 0]), dir);
writeManifest({ asOf: "2026-11-25", chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: 2 }, filings: [], failed: [] }, dir);
const config = loadConfig({ API_PROVIDER: "mock" });

describe("filing search when the query can't be embedded", () => {
  it.each(["hybrid", "dense"] as const)("%s mode falls back to keyword ranking and marks every hit", async (mode) => {
    const hits = await localFilingIndex(config, dir, mode).search("JNJ", "talc litigation", { k: 2 });
    expect(hits.map((h) => h.chunkId)).toEqual(["JNJ-1A-0000", "JNJ-7-0002"]);
    expect(hits.every((h) => h.degraded?.startsWith("keyword-only"))).toBe(true);
    expect(hits[0]!.degraded).toContain("spend limit");
  });

  it("the searchFilings tool passes the fallback on as a note", async () => {
    const res = await searchFilings(
      { caseId: "t", logger: createRunLogger({ system: "app", runsDir: dir }), data: {} as never, filings: localFilingIndex(config, dir, "hybrid"), rows: new Map(), fundamentalsAsOf: "2026-11-25" },
      { ticker: "JNJ", query: "talc litigation", section: "1A", k: 1 },
    );
    expect("hits" in res && res.hits.map((h) => h.chunkId)).toEqual(["JNJ-1A-0000"]);
    expect("note" in res && res.note).toMatch(/keyword match only/);
  });

  it("the retrieval eval stops rather than score a keyword-only search", async () => {
    const labels = { status: "reviewed", items: [{ id: "r01", ticker: "JNJ", question: "talc litigation", relevant: ["JNJ-1A-0000"] }] } as never;
    await expect(runRetrievalEval(localFilingIndex(config, dir, "hybrid"), labels)).rejects.toThrow(/stopped on r01: keyword-only/);
  });
});

describe("app warning", () => {
  it("is silent when every search went normally and names failures and fallbacks otherwise", () => {
    expect(searchWarning(newSearchTally())).toBeNull();
    const w = searchWarning({ total: 20, failed: 2, keywordOnly: 18, firstError: "spend limit reached", keywordReason: null });
    expect(w?.type === "warning" && w.message).toMatch(/18 of 20 10-K searches used keyword ranking only.*2 of 20 10-K searches failed \(spend limit reached\)/);
  });

  it("says why searches fell back to keywords, without quoting the key", () => {
    const t = newSearchTally();
    // Built the way searchFilings wraps the index's degraded reason.
    const reason = "Incorrect API key provided: sk-proj-****abcd. See docs (link)";
    const note = `Embedding search was unavailable, so these passages are ranked by keyword match only (keyword-only: the query could not be embedded (${reason})).`;
    tallySearch(t, { ticker: "JNJ", hits: [], note });
    tallySearch(t, { ticker: "KO", hits: [], note: note.replace("Incorrect", "Other") });
    expect(t.keywordReason).toBe(reason);
    const w = searchWarning(t);
    expect(w?.type === "warning" && w.message).toContain("embedding service was unavailable (Incorrect API key provided: sk-…. See docs (link))");
    expect(w?.type === "warning" && w.message).not.toContain("abcd");
  });

  it("masks key-like tokens from any provider", () => {
    expect(maskKeys("bad key sk-ant-api03-XYZ123456 and AIzaSyABCDEF123456")).toBe("bad key sk-… and AIza-…");
    expect(maskKeys("OpenAI API key is missing")).toBe("OpenAI API key is missing");
  });
});

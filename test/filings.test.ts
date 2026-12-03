import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.ts";
import { chunkSection, MAX_TOKENS } from "../src/filings/chunk.ts";
import { EdgarClient, secTicker } from "../src/filings/edgar.ts";
import { embedTexts } from "../src/filings/embed.ts";
import { extractFromExhibit13, extractSection, htmlToText } from "../src/filings/extract.ts";
import { localFilingIndex } from "../src/filings/search.ts";
import { ensureDirs, l2normalise, readVectors, writeChunks, writeManifest, writeVectors } from "../src/filings/store.ts";

const para = (topic: string, n = 24) => Array.from({ length: n }, (_, i) => `${topic} sentence ${i} explains how the business is exposed to this matter in some detail.`).join(" ");

describe("htmlToText", () => {
  it("keeps block structure as lines, decodes entities and drops the inline-XBRL header", () => {
    const html = `<html><body><ix:header><ix:hidden>0000200406</ix:hidden></ix:header><div>Item 1A.&#160;Risk factors</div><p>We face <b>risk</b> &amp; uncertainty.</p><p>Second&nbsp;para.</p></body></html>`;
    expect(htmlToText(html)).toBe("Item 1A. Risk factors\nWe face risk & uncertainty.\nSecond para.");
  });
});

describe("extractSection", () => {
  const doc = [
    "Table of Contents",
    "Item 1A. Risk Factors 12",
    "Item 1B. Unresolved Staff Comments 30",
    "Item 7. Management's Discussion and Analysis 40",
    "Item 7A. Quantitative and Qualitative Disclosures 60",
    "Item 1. Business",
    para("Business"),
    "Item 1A. Risk Factors",
    para("Competition risk"),
    para("Regulatory risk"),
    "Item 1B. Unresolved Staff Comments",
    "None.",
    "Item 7. Management's Discussion and Analysis of Financial Condition and Results of Operations",
    para("Revenue grew"),
    para("Margins"),
    "Item 7A. Quantitative and Qualitative Disclosures About Market Risk",
    para("Interest rate"),
  ].join("\n");

  it("takes the real section, not the table-of-contents entry", () => {
    const r = extractSection(doc, "1A");
    expect(r.method).toBe("item-heading");
    expect(r.text).toContain("Competition risk sentence 0");
    expect(r.text).toContain("Regulatory risk sentence 23");
    expect(r.text).not.toContain("Unresolved");
    const m = extractSection(doc, "7");
    expect(m.text).toContain("Margins sentence 3");
    expect(m.text).not.toContain("Interest rate");
  });

  it("falls back to titles, ignoring running headers, and stops at the next top-level section", () => {
    const custom = [
      "Management's Discussion and Analysis 21",
      "Risk Factors 37",
      "Other Key Information 52",
      "Management's Discussion and Analysis",
      para("Overview of the year"),
      "Management's Discussion and Analysis",
      para("Segment results"),
      "Risk Factors",
      para("Foundry risk"),
      "Risk Factors",
      "38",
      para("Supply chain risk"),
      "Other Key Information",
      para("Executive officers"),
    ].join("\n");
    const rf = extractSection(custom, "1A");
    expect(rf.method).toBe("title-heading");
    expect(rf.text).toContain("Foundry risk sentence 0");
    expect(rf.text).toContain("Supply chain risk sentence 23");
    expect(rf.text).not.toContain("Executive officers");
    const md = extractSection(custom, "7");
    expect(md.text).toContain("Overview of the year sentence 0");
    expect(md.text).toContain("Segment results sentence 23");
    expect(md.text).not.toContain("Foundry");
  });

  it("reports a cross-reference to the annual report instead of guessing", () => {
    const stub = "Item 7. Management's Discussion and Analysis\nRefer to pages 6 through 38 of the 2025 Annual Report to Stockholders, which are incorporated herein by reference.\nItem 7A. Quantitative\nx";
    const r = extractSection(stub, "7");
    expect(r.text).toBeNull();
    expect(r.problem).toMatch(/^incorporated by reference/);
  });

  it("reads MD&A from an annual report exhibit under its own title", () => {
    const ex13 = ["Financial Review", "Overview 2", "Risk Factors 60", "Financial Review", para("Net interest income", 40), "Risk Factors", para("Credit risk")].join("\n");
    const r = extractFromExhibit13(ex13, "7");
    expect(r.method).toBe("exhibit-13");
    expect(r.text).toContain("Net interest income sentence 0");
    expect(r.text).not.toContain("Credit risk");
  });
});

describe("chunkSection", () => {
  it("packs paragraphs, numbers chunks in order and keeps headings with their body", () => {
    const text = ["Market risks", para("Demand", 30), para("Pricing", 30), "Short heading line here, still a heading", para("Tail", 3)].join("\n");
    const chunks = chunkSection(text, { ticker: "BRK.B", section: "1A", filingDate: "2026-02-28" });
    expect(chunks.map((c) => c.chunkId)).toEqual(chunks.map((_, i) => `BRK.B-1A-${String(i).padStart(4, "0")}`));
    expect(chunks[0]!.text.startsWith("Market risks\nDemand sentence 0")).toBe(true);
    expect(chunks.every((c) => c.tokens <= MAX_TOKENS + 120)).toBe(true);
    expect(chunks.map((c) => c.text).join("\n")).toContain("Tail sentence 2");
  });

  it("splits a paragraph longer than the maximum on sentence boundaries", () => {
    const chunks = chunkSection(para("Very long", 120), { ticker: "X", section: "7", filingDate: "2026-01-01" });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => /\.$/.test(c.text))).toBe(true);
  });
});

describe("vectors and local search", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "screener-filings-"));
    ensureDirs(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const config = loadConfig({ API_PROVIDER: "mock" });

  it("normalises vectors and round-trips them through the float32 file", () => {
    const v = l2normalise([3, 4]);
    expect(v).toEqual([0.6, 0.8]);
    writeVectors("T", [v, l2normalise([1, 0])], dir);
    const back = readVectors("T", 2, dir)!;
    expect(back).toHaveLength(2);
    expect(Array.from(back[0]!)).toEqual([Math.fround(0.6), Math.fround(0.8)]);
  });

  it("returns the most similar chunks of one ticker, filters by section, and is empty for unknown tickers", async () => {
    const texts = ["talc litigation claims and settlements", "pharmaceutical sales growth in oncology", "litigation reserves for talc lawsuits rose"];
    const chunks = texts.map((text, i) => ({ chunkId: `JNJ-${i < 2 ? "1A" : "7"}-000${i}`, ticker: "JNJ", section: (i < 2 ? "1A" : "7") as "1A" | "7", filingDate: "2026-02-11", seq: i, tokens: 10, text }));
    writeChunks("JNJ", chunks, dir);
    const { vectors } = await embedTexts(config, texts);
    writeVectors("JNJ", vectors, dir);
    writeManifest({ asOf: "2026-11-25", chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: vectors[0]!.length }, filings: [], failed: [] }, dir);

    const index = localFilingIndex(config, dir, "dense");
    const hits = await index.search("JNJ", "talc litigation", { k: 2 });
    expect(hits.map((h) => h.chunkId)).toEqual(["JNJ-1A-0000", "JNJ-7-0002"]);
    expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score);
    expect(hits[0]!.text).toBe(texts[0]);
    expect((await index.search("JNJ", "talc litigation", { section: "7" })).map((h) => h.chunkId)).toEqual(["JNJ-7-0002"]);
    expect(await index.search("ZZZ", "anything")).toEqual([]);
  });

  it("refuses to search with vectors that don't match the chunk file", async () => {
    writeChunks("KO", [{ chunkId: "KO-1A-0000", ticker: "KO", section: "1A", filingDate: "2026-02-20", seq: 0, tokens: 5, text: "sugar taxes" }], dir);
    writeManifest({ asOf: "2026-11-25", chunker: { targetTokens: 500, maxTokens: 700 }, embedding: { model: "mock-embedding", dimensions: 64 }, filings: [], failed: [] }, dir);
    await expect(localFilingIndex(config, dir).search("KO", "tax")).rejects.toThrow(/missing or stale/);
  });
});

describe("EdgarClient", () => {
  const fakeFetch = (routes: Record<string, unknown>): typeof fetch =>
    (async (url: string | URL) => {
      const body = routes[String(url)];
      if (body === undefined) return new Response("not found", { status: 404 });
      return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
    }) as typeof fetch;

  const tickers = { "0": { cik_str: 200406, ticker: "JNJ" }, "1": { cik_str: 1067983, ticker: "BRK-B" } };
  const submissions = {
    filings: {
      recent: {
        form: ["10-K/A", "10-K", "8-K", "10-K"],
        accessionNumber: ["a-amend", "0000200406-26-000016", "a-8k", "0000200406-25-000010"],
        filingDate: ["2026-12-01", "2026-02-11", "2026-03-01", "2025-02-13"],
        reportDate: ["2025-12-28", "2025-12-28", "", "2024-12-29"],
        primaryDocument: ["amend.htm", "jnj-20251228.htm", "8k.htm", "jnj-20241229.htm"],
      },
    },
  };

  it("picks the latest original 10-K filed on or before the as-of date", async () => {
    const edgar = new EdgarClient({
      minIntervalMs: 0,
      fetchImpl: fakeFetch({
        "https://www.sec.gov/files/company_tickers.json": tickers,
        "https://data.sec.gov/submissions/CIK0000200406.json": submissions,
      }),
    });
    const ref = await edgar.latest10K("JNJ", "2026-11-25");
    expect(ref).toMatchObject({ accession: "0000200406-26-000016", filingDate: "2026-02-11", form: "10-K" });
    expect(ref.url).toBe("https://www.sec.gov/Archives/edgar/data/200406/000020040626000016/jnj-20251228.htm");
    expect((await edgar.latest10K("JNJ", "2025-12-31")).filingDate).toBe("2025-02-13");
    expect(secTicker("BRK.B")).toBe("BRK-B");
    expect(await edgar.cikFor("BRK.B")).toBe("0001067983");
    expect(await edgar.cikFor("XOM")).toBe("0000034088"); // documented override
  });

  it("finds the EX-13 annual report in a filing index", async () => {
    const index = `<table><tr><td>1</td><td>FORM 10-K</td><td><a href="/ix?doc=/Archives/edgar/data/72971/x/wfc-10k.htm">wfc-10k.htm</a></td><td>10-K</td></tr>
      <tr><td>6</td><td>EXHIBIT 13</td><td><a href="/ix?doc=/Archives/edgar/data/72971/x/wfc-ar.htm">wfc-ar.htm</a></td><td>EX-13</td></tr></table>`;
    const ref = { ticker: "WFC", cik: "0000072971", accession: "0000072971-26-000133", form: "10-K" as const, filingDate: "", reportDate: "", primaryDocument: "", url: "" };
    const edgar = new EdgarClient({ minIntervalMs: 0, fetchImpl: fakeFetch({ "https://www.sec.gov/Archives/edgar/data/72971/000007297126000133/0000072971-26-000133-index.htm": index }) });
    expect(await edgar.exhibit13(ref)).toBe("https://www.sec.gov/Archives/edgar/data/72971/x/wfc-ar.htm");
  });
});

describe("vector-store config", () => {
  const base = { API_PROVIDER: "openai", API_KEY: "sk-test" };
  it("defaults to local search and the stock-screener-10k index", () => {
    const c = loadConfig(base);
    expect(c.filings).toEqual({ vectorStore: "local", searchMode: "hybrid", pinecone: undefined, secUserAgent: undefined });
    expect(loadConfig({ ...base, SEARCH_MODE: "Dense" }).filings.searchMode).toBe("dense");
    expect(loadConfig({ ...base, PINECONE_API_KEY: "pc" }).filings.pinecone).toEqual({ apiKey: "pc", index: "stock-screener-10k" });
  });
  it("needs a Pinecone key for VECTOR_STORE=pinecone", () => {
    expect(() => loadConfig({ ...base, VECTOR_STORE: "pinecone" })).toThrow(ConfigError);
    expect(loadConfig({ ...base, VECTOR_STORE: "Pinecone", PINECONE_API_KEY: "pc", PINECONE_INDEX: "cohort" }).filings).toMatchObject({ vectorStore: "pinecone", pinecone: { index: "cohort" } });
  });
});

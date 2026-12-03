/**
 * Writes the DRAFT retrieval test set (data/testset/retrieval-labels.json):
 * 30 questions, each paired with the 10-K chunk(s) that answer it, for the
 * Recall@5 metric.
 *
 * How the drafts were made: for each question, candidate chunks were found by
 * KEYWORD search over the chunk files (not by the embedding retriever being
 * measured), and the chunk(s) that answer the question were picked from those
 * candidates. Each label carries a short evidence excerpt so a human can check
 * it. Status stays "draft" until reviewed; Recall@5 refuses to run on a draft.
 *
 *   pnpm testset:retrieval            # refuses to overwrite an existing file
 */
import { existsSync, writeFileSync } from "node:fs";
import { readChunks, readManifest } from "../src/filings/store.ts";
import type { FilingSection } from "../src/schemas/index.ts";

const OUT = "data/testset/retrieval-labels.json";
if (existsSync(OUT)) {
  console.error(`${OUT} already exists; refusing to overwrite reviewed labels. Delete it first if you really mean to redraft.`);
  process.exit(1);
}

/** [id, ticker, section, question, relevant chunk ids, evidence keyword] */
const DRAFT: [string, string, FilingSection, string, string[], string][] = [
  ["r01", "NVDA", "1A", "How have U.S. export restrictions on AI chips to China affected Nvidia's business?", ["NVDA-1A-0046", "NVDA-1A-0048", "NVDA-1A-0050"], "export control"],
  ["r02", "JNJ", "1A", "What litigation does Johnson & Johnson face over talc-containing baby powder?", ["JNJ-1A-0008"], "talc"],
  ["r03", "AAPL", "7", "Why did iPhone net sales change during the fiscal year?", ["AAPL-7-0003"], "iPhone net sales"],
  ["r04", "KO", "1A", "Could obesity and health concerns about sugary drinks reduce demand for Coca-Cola's products?", ["KO-1A-0014", "KO-1A-0015"], "obesity"],
  ["r05", "XOM", "7", "How does ExxonMobil describe its Upstream exploration and development portfolio?", ["XOM-7-0021"], "Upstream"],
  ["r06", "JPM", "7", "What does JPMorgan management expect net interest income to be in 2026?", ["JPM-7-0009"], "expects net interest income"],
  ["r07", "WFC", "1A", "What regulatory consent orders is Wells Fargo subject to, and what happens if it fails to comply?", ["WFC-1A-0018", "WFC-1A-0019", "WFC-1A-0048"], "consent order"],
  ["r08", "USB", "7", "Why did U.S. Bancorp's net interest margin change in 2025?", ["USB-7-0005"], "net interest margin"],
  ["r09", "IBM", "7", "How fast did IBM's Software revenue grow in 2025?", ["IBM-7-0007"], "Software revenue"],
  ["r10", "BNY", "1A", "What risks does BNY face from failures of its technology or communications systems?", ["BNY-1A-0005", "BNY-1A-0006"], "technology"],
  ["r11", "TSLA", "1A", "How dependent is Tesla on Elon Musk?", ["TSLA-1A-0022", "TSLA-1A-0023"], "Musk"],
  ["r12", "LLY", "7", "What share of Eli Lilly's revenue came from Mounjaro and Zepbound?", ["LLY-7-0008"], "accounted for"],
  ["r13", "PFE", "1A", "How will patent and regulatory exclusivity expirations affect Pfizer's revenue in the coming years?", ["PFE-1A-0005"], "exclusivity"],
  ["r14", "BA", "1A", "What are the risks in Boeing's plans to increase 737 production rates?", ["BA-1A-0004", "BA-1A-0005"], "737"],
  ["r15", "DUK", "1A", "How could hurricanes and other severe weather hurt Duke Energy's operations and finances?", ["DUK-1A-0021", "DUK-1A-0022"], "severe weather"],
  ["r16", "MSFT", "7", "How much did Azure and other cloud services revenue grow, and what drove it?", ["MSFT-7-0009", "MSFT-7-0001"], "Azure"],
  ["r17", "META", "1A", "How has the EU Digital Markets Act affected Meta's subscription-for-no-ads model?", ["META-1A-0013"], "subscription"],
  ["r18", "AMZN", "7", "How much is Amazon investing in technology infrastructure to support AWS growth?", ["AMZN-7-0009"], "AWS"],
  ["r19", "INTC", "1A", "What happens if Intel cannot win a significant external foundry customer for Intel 14A?", ["INTC-1A-0012", "INTC-1A-0016"], "14A"],
  ["r20", "CVX", "7", "How did the Hess acquisition affect Chevron's oil-equivalent production in 2025?", ["CVX-7-0013", "CVX-7-0020"], "Hess"],
  ["r21", "GE", "7", "Why did GE Aerospace's remaining performance obligation increase in 2025?", ["GE-7-0004"], "RPO increased"],
  ["r22", "MCD", "1A", "Why do McDonald's results depend on the financial health of its franchisees?", ["MCD-1A-0010"], "financial success"],
  ["r23", "MS", "7", "How much in net new assets did Morgan Stanley's Wealth Management business add in 2025?", ["MS-7-0003", "MS-7-0023"], "net new assets"],
  ["r24", "C", "1A", "What do the 2020 Federal Reserve and OCC consent orders require of Citigroup?", ["C-1A-0047", "C-1A-0048"], "Consent Order"],
  ["r25", "WMT", "7", "How much did eCommerce contribute to Walmart U.S. comparable sales?", ["WMT-7-0004", "WMT-7-0016"], "eCommerce sales positively"],
  ["r26", "UNH", "1A", "What happens to UnitedHealth's profitability if it fails to price for and manage medical costs?", ["UNH-1A-0001", "UNH-1A-0002"], "medical cost"],
  ["r27", "GS", "7", "Why did Goldman Sachs' Asset & Wealth Management net revenues change in 2025?", ["GS-7-0003"], "Asset & Wealth Management were"],
  ["r28", "PLTR", "1A", "Can Palantir's government customers terminate their contracts for convenience?", ["PLTR-1A-0008"], "termination for convenience"],
  ["r29", "T", "7", "What drove the growth in AT&T's fiber broadband revenues?", ["T-7-0009"], "fiber revenues"],
  ["r30", "SO", "7", "What upgrades does Southern Company plan at Plant Vogtle Units 1 and 2?", ["SO-7-0006"], "Vogtle Units 1 and 2"],
];

const manifest = readManifest();
if (!manifest) throw new Error("no filings manifest; run pnpm ingest first");

const items = DRAFT.map(([id, ticker, section, question, relevant, keyword]) => {
  const chunks = new Map(readChunks(ticker).map((c) => [c.chunkId, c]));
  const evidence = relevant.map((chunkId) => {
    const c = chunks.get(chunkId);
    if (!c) throw new Error(`${id}: ${chunkId} not in the corpus`);
    if (c.section !== section) throw new Error(`${id}: ${chunkId} is in Item ${c.section}, not ${section}`);
    const at = Math.max(0, c.text.toLowerCase().indexOf(keyword.toLowerCase()));
    return { chunkId, excerpt: c.text.slice(Math.max(0, at - 100), at + 300).replace(/\s+/g, " ").trim() };
  });
  return { id, ticker, section, question, relevant, evidence };
});

writeFileSync(
  OUT,
  JSON.stringify(
    {
      status: "draft",
      corpus: { asOf: manifest.asOf, chunker: manifest.chunker },
      instructions:
        "For each question, check that every chunk in `relevant` actually answers it (read the excerpt, or the full chunk in data/filings/chunks/<TICKER>.jsonl). Remove chunks that don't; add any other chunk ids that clearly answer it. Reword a question if it is unclear. Then set status to \"reviewed\" and commit before running Recall@5.",
      items,
    },
    null,
    2,
  ) + "\n",
);
console.log(`wrote ${OUT}: ${items.length} questions, ${items.reduce((n, i) => n + i.relevant.length, 0)} relevant chunks (status: draft)`);

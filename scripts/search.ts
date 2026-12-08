/**
 * Tries searchFilings from the command line.
 *
 *   pnpm filings JNJ "talc litigation"
 *   pnpm filings JNJ "talc litigation" --store pinecone --section 1A --k 3
 *   pnpm filings JNJ "talc litigation" --store both     # local vs Pinecone side by side
 *   pnpm filings USB "net interest margin" --mode both  # dense vs hybrid side by side
 */
import { parseArgs } from "node:util";
import { loadConfigFromProcess } from "../src/config.ts";
import { createFilingIndex, type FilingHit, type SearchMode } from "../src/filings/search.ts";
import type { FilingSection } from "../src/schemas/index.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { store: { type: "string" }, mode: { type: "string" }, section: { type: "string" }, k: { type: "string", default: "5" } },
});
const [ticker, ...words] = positionals;
if (!ticker || !words.length) {
  console.error('usage: pnpm filings <TICKER> "<query>" [--store local|pinecone|both] [--mode dense|hybrid|both] [--section 1A|7] [--k 5]');
  process.exit(1);
}
const config = await loadConfigFromProcess();
const query = words.join(" ");
const stores = values.store === "both" ? (["local", "pinecone"] as const) : ([values.store ?? config.filings.vectorStore] as ("local" | "pinecone")[]);

/** Hits as numbered lines: chunk id, score and the start of the text. */
const show = (hits: FilingHit[]) =>
  hits.map((h, i) => `  ${i + 1}. ${h.chunkId}  ${h.score.toFixed(4)}  ${h.text.slice(0, 110).replace(/\s+/g, " ")}…`).join("\n");

const modes: SearchMode[] = values.mode === "both" ? ["dense", "hybrid"] : [(values.mode as SearchMode | undefined) ?? config.filings.searchMode];
for (const store of stores) for (const mode of modes) {
  const index = createFilingIndex(config, store, mode);
  const t0 = performance.now();
  const hits = await index.search(ticker.toUpperCase(), query, { k: Number(values.k), section: values.section as FilingSection | undefined });
  console.log(`[${store}/${mode}] ${ticker.toUpperCase()} "${query}" (${Math.round(performance.now() - t0)} ms incl. query embedding)\n${show(hits) || "  (no hits)"}`);
}

/**
 * Recall@5 on the 30 hand-labelled retrieval questions.
 *
 *   pnpm eval:retrieval                    # backend from VECTOR_STORE
 *   pnpm eval:retrieval --store both       # local and Pinecone, side by side
 *   pnpm eval:retrieval --mode both        # dense and hybrid (BM25 + dense, RRF), side by side
 *
 * Writes runs/<runId>/summary.json + summary.md (committed) and cases.jsonl.
 * Refuses to run while the labels are still a draft.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfigFromProcess } from "../src/config.ts";
import { loadRetrievalLabels, runRetrievalEval, type RetrievalSummary } from "../src/eval/retrieval.ts";
import { createFilingIndex, type SearchMode } from "../src/filings/search.ts";
import { readManifest } from "../src/filings/store.ts";
import { newRunId } from "../src/log.ts";

const { values } = parseArgs({ options: { store: { type: "string" }, mode: { type: "string" }, k: { type: "string", default: "5" } } });
const config = await loadConfigFromProcess();
const labels = loadRetrievalLabels();
if (labels.status !== "reviewed") {
  console.error('Retrieval labels are still a draft. Review data/testset/retrieval-labels.json, set "status": "reviewed", commit, then re-run.');
  process.exit(1);
}
const manifest = readManifest();
const k = Number(values.k);
const stores = values.store === "both" ? (["local", "pinecone"] as const) : ([values.store ?? config.filings.vectorStore] as ("local" | "pinecone")[]);

const modes: SearchMode[] = values.mode === "both" ? ["dense", "hybrid"] : [(values.mode as SearchMode | undefined) ?? config.filings.searchMode];
const runId = newRunId("retrieval");
const dir = join("runs", runId);
mkdirSync(dir, { recursive: true });
const summaries: RetrievalSummary[] = [];
for (const store of stores) for (const mode of modes) {
  const { summary, cases } = await runRetrievalEval(createFilingIndex(config, store, mode), labels, k);
  summaries.push(summary);
  for (const c of cases) appendFileSync(join(dir, "cases.jsonl"), JSON.stringify({ backend: store, mode, ...c }) + "\n");
  /** A rate as "76.7% (23/30)". */
  const f = (r: { value: number | null; num: number; den: number }) => `${((r.value ?? 0) * 100).toFixed(1)}% (${r.num}/${r.den})`;
  console.log(`[${store}/${mode}] Recall@${k} ${f(summary.recallAtK)} · Recall@1 ${f(summary.recallAt1)} · MRR ${summary.mrrAtK} · coverage ${f(summary.coverageAtK)} · p50 ${summary.latency.p50Ms} ms · misses: ${summary.misses.join(", ") || "none"}`);
}

const report = { runId, k, embedding: manifest?.embedding, corpus: labels.corpus, labelsStatus: labels.status, summaries };
writeFileSync(join(dir, "summary.json"), JSON.stringify(report, null, 2) + "\n");
/** A rate as "76.7% (23/30)". */
const pct = (r: { value: number | null; num: number; den: number }) => `${((r.value ?? 0) * 100).toFixed(1)}% (${r.num}/${r.den})`;
writeFileSync(
  join(dir, "summary.md"),
  [
    `# Retrieval eval: ${runId}`,
    "",
    `Embedding: ${manifest?.embedding?.model} (${manifest?.embedding?.dimensions} dims) · corpus as of ${labels.corpus.asOf} · 30 questions, searched within each company's 10-K, no section filter.`,
    "",
    `| Backend | Mode | Recall@${k} (target ≥ 0.8) | Recall@1 | MRR@${k} | Coverage@${k} | p50 / p95 latency | Misses |`,
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...summaries.map((s) => `| ${s.backend} | ${s.mode} | ${pct(s.recallAtK)} | ${pct(s.recallAt1)} | ${s.mrrAtK} | ${pct(s.coverageAtK)} | ${s.latency.p50Ms} / ${s.latency.p95Ms} ms | ${s.misses.join(", ") || "none"} |`),
    "",
    "Latency includes embedding the question. Hybrid = dense + BM25 (k1 1.2, b 0.75) merged by Reciprocal Rank Fusion (k 60), each ranking 50 deep.",
    "",
  ].join("\n"),
);
console.log(`report: ${dir}/summary.md`);

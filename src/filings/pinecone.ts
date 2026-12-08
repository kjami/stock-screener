/**
 * Copies the local vectors into a Pinecone serverless index (created on
 * first use: cosine metric, AWS us-east-1), one namespace per ticker.
 * Records carry ticker, section and filing date as metadata; the chunk text
 * stays in the committed chunk files.
 */
import { Pinecone } from "@pinecone-database/pinecone";
import type { Config } from "../config.ts";
import { readChunks, readVectors } from "./store.ts";

const BATCH = 200;

/** Creates the Pinecone index if missing (cosine), then upserts each ticker's vectors into its own namespace. */
export async function upsertToPinecone(
  config: Config,
  embedding: { model: string; dimensions: number },
  tickers: string[],
  log: (s: string) => void = (s) => process.stdout.write(s),
): Promise<{ index: string; vectors: number; namespaces: number }> {
  const pcfg = config.filings.pinecone;
  if (!pcfg) throw new Error("set PINECONE_API_KEY to upsert to Pinecone");
  const pc = new Pinecone({ apiKey: pcfg.apiKey });

  const existing = await pc.listIndexes();
  const found = existing.indexes?.find((i) => i.name === pcfg.index);
  if (!found) {
    log(`creating Pinecone index "${pcfg.index}" (${embedding.dimensions} dims, cosine)… `);
    await pc.indexes.create({
      name: pcfg.index,
      schema: { fields: { _values: { type: "dense_vector", dimension: embedding.dimensions, metric: "cosine" } } },
      waitUntilReady: true,
      suppressConflicts: true,
    });
    log("ready\n");
  } else if (found.dimension && found.dimension !== embedding.dimensions) {
    throw new Error(`Pinecone index "${pcfg.index}" has ${found.dimension} dims but the vectors have ${embedding.dimensions}; delete it or set PINECONE_INDEX`);
  }

  const index = pc.index({ name: pcfg.index });
  let vectors = 0, namespaces = 0;
  for (const t of tickers) {
    const chunks = readChunks(t);
    const vecs = readVectors(t, embedding.dimensions);
    if (!chunks.length) continue;
    if (!vecs || vecs.length !== chunks.length) throw new Error(`vectors for ${t} are missing or stale; run --stage embed`);
    // Replace the namespace so chunks removed by a re-extract don't linger.
    await index.deleteAll({ namespace: t }).catch(() => undefined);
    for (let i = 0; i < chunks.length; i += BATCH) {
      await index.upsert({
        namespace: t,
        records: chunks.slice(i, i + BATCH).map((c, j) => ({
          id: c.chunkId,
          values: Array.from(vecs[i + j]!),
          metadata: { ticker: c.ticker, section: c.section, filingDate: c.filingDate, seq: c.seq },
        })),
      });
    }
    vectors += chunks.length;
    namespaces++;
    log(`${t} `);
  }
  log("\n");
  return { index: pcfg.index, vectors, namespaces };
}

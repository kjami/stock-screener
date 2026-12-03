/**
 * searchFilings(ticker, query, k): semantic search over one company's 10-K
 * chunks. Two interchangeable backends, chosen by VECTOR_STORE:
 *
 *   local     exact cosine search over data/filings/vectors (vectors are
 *             unit length, so cosine = dot product). Every search is scoped
 *             to one ticker (~100 chunks), so brute force is sub-millisecond.
 *   pinecone  the same vectors in a Pinecone serverless index, one namespace
 *             per ticker (approximate nearest-neighbour search).
 *
 * Both return the same hit shape, with the chunk text read from the
 * committed chunk files, so systems can't tell which backend they're on.
 */
import { Pinecone } from "@pinecone-database/pinecone";
import type { Config } from "../config.ts";
import type { FilingSection } from "../schemas/index.ts";
import type { Chunk } from "./chunk.ts";
import { embedQuery } from "./embed.ts";
import { readChunks, readManifest, readVectors } from "./store.ts";

export interface FilingHit {
  chunkId: string;
  ticker: string;
  section: FilingSection;
  filingDate: string;
  score: number;
  text: string;
}

export interface SearchOptions {
  k?: number;
  /** Only search one section (1A risk factors or 7 MD&A). */
  section?: FilingSection;
}

export interface FilingIndex {
  readonly backend: "local" | "pinecone";
  /** Empty array for a ticker with no chunks (not in the corpus, or extraction failed). */
  search(ticker: string, query: string, opts?: SearchOptions): Promise<FilingHit[]>;
}

export const DEFAULT_K = 5;

/** Embeds the query once, then asks the backend for the nearest chunks. */
type VectorSearch = (ticker: string, vector: number[], k: number, section?: FilingSection) => Promise<{ chunkId: string; score: number }[]>;

function makeIndex(config: Config, backend: FilingIndex["backend"], nearest: VectorSearch, dir?: string): FilingIndex {
  const chunkCache = new Map<string, Map<string, Chunk>>();
  const chunksOf = (t: string) => {
    let m = chunkCache.get(t);
    if (!m) chunkCache.set(t, (m = new Map(readChunks(t, dir).map((c) => [c.chunkId, c]))));
    return m;
  };
  return {
    backend,
    async search(ticker, query, opts = {}) {
      const chunks = chunksOf(ticker);
      if (!chunks.size) return [];
      const { vector } = await embedQuery(config, query);
      const hits = await nearest(ticker, vector, opts.k ?? DEFAULT_K, opts.section);
      return hits.flatMap(({ chunkId, score }) => {
        const c = chunks.get(chunkId);
        return c ? [{ chunkId, ticker: c.ticker, section: c.section, filingDate: c.filingDate, score: Math.round(score * 10000) / 10000, text: c.text }] : [];
      });
    },
  };
}

export function localFilingIndex(config: Config, dir?: string): FilingIndex {
  const dims = readManifest(dir)?.embedding?.dimensions;
  const cache = new Map<string, { chunks: Chunk[]; vectors: Float32Array[] }>();
  const load = (t: string) => {
    let e = cache.get(t);
    if (!e) {
      const chunks = readChunks(t, dir);
      const vectors = dims ? readVectors(t, dims, dir) : undefined;
      if (chunks.length && (!vectors || vectors.length !== chunks.length)) {
        throw new Error(`vectors for ${t} are missing or stale; run \`pnpm ingest --stage embed\``);
      }
      cache.set(t, (e = { chunks, vectors: vectors ?? [] }));
    }
    return e;
  };
  return makeIndex(
    config,
    "local",
    async (ticker, q, k, section) => {
      const { chunks, vectors } = load(ticker);
      const scored: { chunkId: string; score: number }[] = [];
      for (let i = 0; i < chunks.length; i++) {
        if (section && chunks[i]!.section !== section) continue;
        const v = vectors[i]!;
        let dot = 0;
        for (let j = 0; j < v.length; j++) dot += v[j]! * q[j]!;
        scored.push({ chunkId: chunks[i]!.chunkId, score: dot });
      }
      return scored.sort((a, b) => b.score - a.score).slice(0, k);
    },
    dir,
  );
}

export function pineconeFilingIndex(config: Config, dir?: string): FilingIndex {
  const pc = config.filings.pinecone;
  if (!pc) throw new Error("VECTOR_STORE=pinecone needs PINECONE_API_KEY");
  const index = new Pinecone({ apiKey: pc.apiKey }).index({ name: pc.index });
  return makeIndex(
    config,
    "pinecone",
    async (ticker, vector, k, section) => {
      const res = await index.query({ vector, topK: k, namespace: ticker, ...(section ? { filter: { section: { $eq: section } } } : {}) });
      return res.matches.map((m) => ({ chunkId: m.id, score: m.score ?? 0 }));
    },
    dir,
  );
}

export function createFilingIndex(config: Config, backend = config.filings.vectorStore): FilingIndex {
  return backend === "pinecone" ? pineconeFilingIndex(config) : localFilingIndex(config);
}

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
 *
 * SEARCH_MODE=hybrid adds BM25 keyword ranking over the same company's chunk
 * text (in memory, so it works with either backend) and merges it with the
 * dense ranking by Reciprocal Rank Fusion. The hit `score` is then the RRF
 * score, not a cosine similarity.
 */
import { Pinecone } from "@pinecone-database/pinecone";
import { Bm25Index, reciprocalRankFusion } from "./bm25.ts";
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
  /**
   * Set when the query could not be embedded (e.g. the embedding API refused the call) and the
   * hits are ranked by keyword (BM25) alone; says why. Absent on a normal search.
   */
  degraded?: string;
}

export interface SearchOptions {
  k?: number;
  /** Only search one section (1A risk factors or 7 MD&A). */
  section?: FilingSection;
}

export type SearchMode = "dense" | "hybrid";

export interface FilingIndex {
  readonly backend: "local" | "pinecone";
  readonly mode: SearchMode;
  /** Empty array for a ticker with no chunks (not in the corpus, or extraction failed). */
  search(ticker: string, query: string, opts?: SearchOptions): Promise<FilingHit[]>;
  /** The same index (and caches) embedding queries with another config's key; the web app's per-user keys. */
  withConfig?(config: Config): FilingIndex;
}

export const DEFAULT_K = 5;
/** How deep each ranking goes before fusion; a company has ~100 chunks, so 50 covers the plausible candidates. */
export const HYBRID_DEPTH = 50;

const loggedEmbedErrors = new Set<string>();

/** Embeds the query once, then asks the backend for the nearest chunks. */
type VectorSearch = (ticker: string, vector: number[], k: number, section?: FilingSection) => Promise<{ chunkId: string; score: number }[]>;

/** A FilingIndex over a vector backend: embeds the query, then dense or hybrid (dense + BM25 by RRF) search, falling back to keyword-only when embedding fails. */
function makeIndex(config: Config, backend: FilingIndex["backend"], nearest: VectorSearch, dir?: string, mode: SearchMode = config.filings.searchMode): FilingIndex {
  const chunkCache = new Map<string, Map<string, Chunk>>();
  const bm25Cache = new Map<string, Bm25Index>();
  /** A ticker's chunks by id, read once and cached. */
  const chunksOf = (t: string) => {
    let m = chunkCache.get(t);
    if (!m) chunkCache.set(t, (m = new Map(readChunks(t, dir).map((c) => [c.chunkId, c]))));
    return m;
  };
  /** A ticker's BM25 index, built once and cached. */
  const bm25Of = (t: string) => {
    let i = bm25Cache.get(t);
    if (!i) bm25Cache.set(t, (i = new Bm25Index([...chunksOf(t).values()].map((c) => ({ id: c.chunkId, text: c.text })))));
    return i;
  };
  /** The index for one config, so per-request keys share the caches. */
  const build = (config: Config): FilingIndex => ({
    backend,
    mode,
    withConfig: build,
    /** Top k chunks for a ticker and query, optionally within one section. */
    async search(ticker, query, opts = {}) {
      const chunks = chunksOf(ticker);
      if (!chunks.size) return [];
      const k = opts.k ?? DEFAULT_K;
      const inSection = opts.section ? (id: string) => chunks.get(id)?.section === opts.section : undefined;
      /** BM25 ranking of this ticker's chunks for the query. */
      const keywordRanking = () => bm25Of(ticker).search(query, inSection);

      // Only the embedding call may fail over to keyword search: it is the one step that needs the
      // API. A missing or stale local vector file is a setup error and still throws.
      let vector: number[] | null = null;
      let degraded: string | undefined;
      try {
        vector = (await embedQuery(config, query)).vector;
      } catch (err) {
        const reason = err instanceof Error ? err.message.slice(0, 160) : String(err);
        degraded = `keyword-only: the query could not be embedded (${reason})`;
        // Once per distinct reason, so a host's logs say why without 20 lines per request.
        if (!loggedEmbedErrors.has(reason)) {
          loggedEmbedErrors.add(reason);
          console.warn(`10-K search fell back to keyword ranking: query embedding failed (${config.embedding.provider}/${config.embedding.model}, key ${config.embedding.apiKey ? "set" : "missing"}): ${reason}`);
        }
      }

      let ranked: { chunkId: string; score: number }[];
      if (vector === null) {
        ranked = keywordRanking().slice(0, k).map((d) => ({ chunkId: d.id, score: d.score }));
      } else if (mode === "hybrid") {
        const dense = await nearest(ticker, vector, HYBRID_DEPTH, opts.section);
        const keyword = keywordRanking().slice(0, HYBRID_DEPTH);
        ranked = reciprocalRankFusion([dense.map((d) => d.chunkId), keyword.map((d) => d.id)])
          .slice(0, k)
          .map((r) => ({ chunkId: r.id, score: r.score }));
      } else {
        ranked = await nearest(ticker, vector, k, opts.section);
      }
      return ranked.flatMap(({ chunkId, score }) => {
        const c = chunks.get(chunkId);
        return c ? [{ chunkId, ticker: c.ticker, section: c.section, filingDate: c.filingDate, score: Math.round(score * 10000) / 10000, text: c.text, ...(degraded ? { degraded } : {}) }] : [];
      });
    },
  });
  return build(config);
}

/** Exact cosine search over the local vector files. */
export function localFilingIndex(config: Config, dir?: string, mode?: SearchMode): FilingIndex {
  const dims = readManifest(dir)?.embedding?.dimensions;
  const cache = new Map<string, { chunks: Chunk[]; vectors: Float32Array[] }>();
  /** A ticker's chunks and vectors, read once; throws when vectors are missing or stale. */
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
    mode,
  );
}

/** Search against the Pinecone index, one namespace per ticker. */
export function pineconeFilingIndex(config: Config, dir?: string, mode?: SearchMode): FilingIndex {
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
    mode,
  );
}

/** The filing index for the configured vector store (local or Pinecone). */
export function createFilingIndex(config: Config, backend = config.filings.vectorStore, mode: SearchMode = config.filings.searchMode): FilingIndex {
  return backend === "pinecone" ? pineconeFilingIndex(config, undefined, mode) : localFilingIndex(config, undefined, mode);
}

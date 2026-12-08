/**
 * What the evaluator checks outputs against: the fundamentals snapshot, the
 * universe, the news snapshot and the 10-K chunk index. All of it comes from
 * frozen files, so scoring a run twice gives the same numbers.
 */
import type { FundamentalsRow, NewsItem } from "../data/sources.ts";
import type { FilingSection } from "../schemas/index.ts";

/** Lookup of 10-K chunks by id. Increment 3 backs this with the real index. */
export interface ChunkIndex {
  /** Number of chunks indexed; 0 means no index has been built yet. */
  readonly size: number;
  getChunk(chunkId: string): { ticker: string; section: FilingSection } | undefined;
}

/** Before ingestion there are no chunks, so every filing citation is invalid. */
export const EMPTY_CHUNK_INDEX: ChunkIndex = { size: 0, getChunk: () => undefined };

/** Chunk id → ticker and section, for checking citations. */
export function chunkIndexFrom(chunks: { chunkId: string; ticker: string; section: FilingSection }[]): ChunkIndex {
  const byId = new Map(chunks.map((c) => [c.chunkId, { ticker: c.ticker, section: c.section }]));
  return { size: byId.size, getChunk: (id) => byId.get(id) };
}

export interface References {
  fundamentalsAsOf: string;
  newsAsOf: string;
  /** Tickers in the frozen universe. */
  universe: Set<string>;
  fundamentals: (ticker: string) => FundamentalsRow | undefined;
  news: (newsId: string) => NewsItem | undefined;
  chunks: ChunkIndex;
}

/** Lookups the evaluator checks outputs against, built from frozen snapshot data. */
export function buildReferences(opts: {
  fundamentalsAsOf: string;
  rows: FundamentalsRow[];
  universe: string[];
  newsAsOf: string;
  newsItems: NewsItem[];
  chunks?: ChunkIndex;
}): References {
  const rows = new Map(opts.rows.map((r) => [r.ticker, r]));
  const news = new Map(opts.newsItems.map((n) => [n.newsId, n]));
  return {
    fundamentalsAsOf: opts.fundamentalsAsOf,
    newsAsOf: opts.newsAsOf,
    universe: new Set(opts.universe),
    fundamentals: (t) => rows.get(t),
    news: (id) => news.get(id),
    chunks: opts.chunks ?? EMPTY_CHUNK_INDEX,
  };
}

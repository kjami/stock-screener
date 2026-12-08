/**
 * On-disk layout of the 10-K corpus under data/filings/:
 *
 *   raw/<TICKER>.htm        downloaded 10-K (gitignored, re-fetchable)
 *   chunks/<TICKER>.jsonl   one Chunk per line (committed: citations are checked against these ids)
 *   vectors/<TICKER>.f32    L2-normalised float32 embeddings, same order as the chunk file (gitignored)
 *   manifest.json           which filing each ticker came from, extraction notes, embedding model (committed)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { FilingSection } from "../schemas/index.ts";
import type { Chunk } from "./chunk.ts";

export const FILINGS_DIR = "data/filings";

/** File locations under the filings directory: raw downloads, chunks, vectors and the manifest. */
export const paths = (dir = FILINGS_DIR) => ({
  raw: (t: string) => join(dir, "raw", `${t}.htm`),
  rawEx13: (t: string) => join(dir, "raw", `${t}.ex13.htm`),
  chunks: (t: string) => join(dir, "chunks", `${t}.jsonl`),
  vectors: (t: string) => join(dir, "vectors", `${t}.f32`),
  manifest: join(dir, "manifest.json"),
  dirs: [join(dir, "raw"), join(dir, "chunks"), join(dir, "vectors")],
});

export const SectionNote = z.object({
  chars: z.number().int(),
  chunks: z.number().int(),
  method: z.enum(["item-heading", "title-heading", "exhibit-13"]).nullable(),
  problem: z.string().nullable(),
});

export const ManifestEntry = z.object({
  ticker: z.string(),
  cik: z.string(),
  accession: z.string(),
  filingDate: z.string(),
  reportDate: z.string(),
  url: z.string(),
  /** Set when a section was taken from the annual report exhibit instead of the 10-K body. */
  exhibit13Url: z.string().nullable().optional(),
  sections: z.record(FilingSection, SectionNote),
});
export type ManifestEntry = z.infer<typeof ManifestEntry>;

export const Manifest = z.object({
  /** 10-Ks are the latest filed on or before this date (the fundamentals snapshot date). */
  asOf: z.string(),
  chunker: z.object({ targetTokens: z.number(), maxTokens: z.number() }),
  embedding: z.object({ model: z.string(), dimensions: z.number() }).nullable(),
  filings: z.array(ManifestEntry),
  /** Tickers with no usable 10-K at all, with the reason. */
  failed: z.array(z.object({ ticker: z.string(), reason: z.string() })),
});
export type Manifest = z.infer<typeof Manifest>;

/** Creates the filings directories. */
export function ensureDirs(dir = FILINGS_DIR) {
  for (const d of paths(dir).dirs) mkdirSync(d, { recursive: true });
}

/** The ingest manifest, or undefined before the first ingest. */
export function readManifest(dir = FILINGS_DIR): Manifest | undefined {
  const p = paths(dir).manifest;
  return existsSync(p) ? Manifest.parse(JSON.parse(readFileSync(p, "utf8"))) : undefined;
}

/** Writes the ingest manifest. */
export function writeManifest(m: Manifest, dir = FILINGS_DIR) {
  writeFileSync(paths(dir).manifest, JSON.stringify(m, null, 2) + "\n");
}

/** Writes a ticker's chunks as JSONL. */
export function writeChunks(ticker: string, chunks: Chunk[], dir = FILINGS_DIR) {
  writeFileSync(paths(dir).chunks(ticker), chunks.map((c) => JSON.stringify(c)).join("\n") + (chunks.length ? "\n" : ""));
}

/** A ticker's chunks; empty when it has none. */
export function readChunks(ticker: string, dir = FILINGS_DIR): Chunk[] {
  const p = paths(dir).chunks(ticker);
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Chunk);
}

/** Tickers that have a chunk file, sorted. */
export function chunkTickers(dir = FILINGS_DIR): string[] {
  const d = join(dir, "chunks");
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)).sort() : [];
}

/** Every ticker's chunks. */
export function readAllChunks(dir = FILINGS_DIR): Chunk[] {
  return chunkTickers(dir).flatMap((t) => readChunks(t, dir));
}

/** Writes a ticker's vectors as one flat float32 file. */
export function writeVectors(ticker: string, vectors: number[][], dir = FILINGS_DIR) {
  const dim = vectors[0]?.length ?? 0;
  const buf = new Float32Array(vectors.length * dim);
  vectors.forEach((v, i) => buf.set(v, i * dim));
  writeFileSync(paths(dir).vectors(ticker), Buffer.from(buf.buffer));
}

/** A ticker's vectors from its float32 file, or undefined when missing. */
export function readVectors(ticker: string, dim: number, dir = FILINGS_DIR): Float32Array[] | undefined {
  const p = paths(dir).vectors(ticker);
  if (!existsSync(p)) return undefined;
  const b = readFileSync(p);
  const all = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  const out: Float32Array[] = [];
  for (let i = 0; i < all.length; i += dim) out.push(all.subarray(i, i + dim));
  return out;
}

/** In place: scales a vector to unit length so cosine similarity is a dot product. */
export function l2normalise(v: number[]): number[] {
  const n = Math.hypot(...v);
  return n ? v.map((x) => x / n) : v;
}

/**
 * Embeds chunk text with the configured embedding model and writes
 * L2-normalised vectors per ticker (data/filings/vectors/<TICKER>.f32).
 */
import { embed, embedMany } from "ai";
import { costUsd, type Config } from "../config.ts";
import { getEmbeddingModel } from "../providers.ts";
import { l2normalise, readChunks, writeVectors } from "./store.ts";

/** OpenAI accepts up to 2048 inputs per call; smaller batches keep each request well under its token cap. */
const BATCH = 96;

export interface EmbedResult {
  model: string;
  dimensions: number;
  chunks: number;
  tokens: number;
  costUsd: number | null;
}

/** Embeds texts in batches; returns L2-normalised vectors and the tokens used. */
export async function embedTexts(config: Config, values: string[]): Promise<{ vectors: number[][]; tokens: number }> {
  const model = getEmbeddingModel(config);
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < values.length; i += BATCH) {
    const res = await embedMany({ model, values: values.slice(i, i + BATCH), dimensions: config.embedding.dimensions, maxParallelCalls: 2 });
    vectors.push(...res.embeddings.map(l2normalise));
    tokens += res.usage.tokens;
  }
  return { vectors, tokens };
}

/** Embeds one search query; returns an L2-normalised vector and the tokens used. */
export async function embedQuery(config: Config, text: string): Promise<{ vector: number[]; tokens: number }> {
  const res = await embed({ model: getEmbeddingModel(config), value: text, dimensions: config.embedding.dimensions });
  return { vector: l2normalise(res.embedding), tokens: res.usage.tokens };
}

/** Embeds every chunk of the given tickers and writes their vector files. */
export async function embedChunks(config: Config, tickers: string[], log: (s: string) => void = (s) => process.stdout.write(s)): Promise<EmbedResult> {
  let chunks = 0, tokens = 0, dimensions = 0;
  for (const t of tickers) {
    const cs = readChunks(t);
    if (!cs.length) continue;
    const res = await embedTexts(config, cs.map((c) => c.text));
    writeVectors(t, res.vectors);
    chunks += cs.length;
    tokens += res.tokens;
    dimensions = res.vectors[0]!.length;
    log(`${t} `);
  }
  log("\n");
  return { model: config.embedding.model, dimensions, chunks, tokens, costUsd: costUsd(config.embedding.model, tokens, 0) };
}

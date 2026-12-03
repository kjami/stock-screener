/**
 * A language model that never calls an API. Used by tests and by
 * API_PROVIDER=mock, so the harness can run end to end without a key.
 *
 * By default it answers with MOCK_OUTPUT, a schema-valid Output that is
 * clearly marked as mock data. Tests can pass their own response.
 */
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import type { Output } from "../schemas/index.ts";

export const MOCK_OUTPUT: Output = {
  recommendations: [
    {
      ticker: "KO",
      keyMetrics: { beta: null, dividendYieldPct: null, revenueGrowthPct: null, freeCashFlowUsd: null, sector: null },
      rationale: "MOCK OUTPUT: canned response from the mock provider, not a real recommendation.",
      citations: [{ chunkId: "MOCK-CHUNK", ticker: "KO", section: "1A" }],
      mainRisk: "MOCK OUTPUT",
      fitEffect: { sectorConcentration: "MOCK OUTPUT", overlap: "MOCK OUTPUT", gapEffect: "MOCK OUTPUT" },
      newsSentiment: { label: "unavailable", reason: "MOCK OUTPUT", citations: [] },
    },
  ],
  profileGap: { detected: false, explanation: "MOCK OUTPUT" },
};

export interface MockModelOptions {
  modelId?: string;
  /** Object to return as the model's JSON text. Defaults to MOCK_OUTPUT. */
  response?: unknown;
  /** Raw text to return instead of `response` (e.g. to test invalid JSON). */
  rawText?: string;
  inputTokens?: number;
  outputTokens?: number;
}

export function createMockModel(opts: MockModelOptions = {}): MockLanguageModelV4 {
  const text = opts.rawText ?? JSON.stringify(opts.response ?? MOCK_OUTPUT);
  const inputTokens = opts.inputTokens ?? 100;
  const outputTokens = opts.outputTokens ?? 200;
  return new MockLanguageModelV4({
    provider: "mock",
    modelId: opts.modelId ?? "mock-generator",
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
      },
      warnings: [],
    }),
  });
}

// ---------------------------------------------------------------- embeddings

export const MOCK_EMBEDDING_DIMS = 64;

/**
 * Deterministic bag-of-words vector: each lower-cased word is hashed into one
 * of MOCK_EMBEDDING_DIMS buckets. Texts sharing words get similar vectors, so
 * search tests behave sensibly without an API.
 */
export function mockEmbed(text: string, dims = MOCK_EMBEDDING_DIMS): number[] {
  const v = new Array<number>(dims).fill(0);
  for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
    v[(h >>> 0) % dims]! += 1;
  }
  return v;
}

export function createMockEmbeddingModel(opts: { modelId?: string; dims?: number } = {}): MockEmbeddingModelV4 {
  return new MockEmbeddingModelV4({
    provider: "mock",
    modelId: opts.modelId ?? "mock-embedding",
    maxEmbeddingsPerCall: 100,
    doEmbed: async ({ values }) => ({
      embeddings: values.map((t) => mockEmbed(t, opts.dims)),
      usage: { tokens: values.reduce((n, t) => n + Math.ceil(t.length / 4), 0) },
      warnings: [],
    }),
  });
}

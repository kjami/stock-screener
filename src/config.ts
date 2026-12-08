/**
 * Runtime configuration, read from the environment (.env) and validated with Zod.
 *
 * `loadConfig(env)` is pure: tests pass their own env object, and nothing here
 * reads `.env` from disk. Entry points call `loadConfigFromProcess()`, which
 * loads `.env` first.
 */
import { z } from "zod";

// ---------------------------------------------------------------- providers and roles

export const PROVIDERS = ["openai", "anthropic", "google", "openai-compatible", "mock"] as const;
export const ProviderName = z.enum(PROVIDERS);
export type ProviderName = z.infer<typeof ProviderName>;

/** Providers that can serve embeddings for the 10-K index. */
export const EMBEDDING_PROVIDERS = ["openai", "google", "openai-compatible", "mock"] as const satisfies readonly ProviderName[];

/** Which model a call uses. The judge must be stronger than every generator. */
export const ROLES = ["generator", "orchestrator", "subagent", "judge"] as const;
export type Role = (typeof ROLES)[number];

/**
 * Default model per provider and role; each can be overridden with MODEL_<ROLE>.
 * openai-compatible has no defaults: its models depend on the endpoint.
 */
export const DEFAULT_MODELS: Record<Exclude<ProviderName, "openai-compatible">, Record<Role, string>> = {
  openai: { generator: "gpt-5.4", orchestrator: "gpt-5.4", subagent: "gpt-5.4-mini", judge: "gpt-5.5" },
  anthropic: { generator: "claude-sonnet-5-5", orchestrator: "claude-sonnet-5-5", subagent: "claude-haiku-5-5", judge: "claude-opus-5-5" },
  google: { generator: "gemini-3.5-flash", orchestrator: "gemini-pro-latest", subagent: "gemini-3.5-flash-lite", judge: "gemini-pro-latest" },
  mock: { generator: "mock-generator", orchestrator: "mock-orchestrator", subagent: "mock-subagent", judge: "mock-judge" },
};

export const DEFAULT_EMBEDDING_MODELS: Record<(typeof EMBEDDING_PROVIDERS)[number], string | undefined> = {
  openai: "text-embedding-3-small",
  google: "gemini-embedding-001",
  "openai-compatible": undefined,
  mock: "mock-embedding",
};

/**
 * USD per 1M tokens, standard tier, uncached input. A model missing here
 * reports its cost as unknown (null), never as $0, so cost comparisons can't
 * be silently wrong.
 *
 * OpenAI: https://developers.openai.com/api/docs/pricing, read 2026-12-02
 * (gpt-5.5 and gpt-5.4 at the <272K-context rate).
 */
export const PRICES_PER_MTOK: Record<string, { input: number; output: number }> = {
  "gpt-5.5": { input: 5, output: 30 },
  "gpt-5.4": { input: 2.5, output: 15 },
  "gpt-5.4-mini": { input: 0.75, output: 4.5 },
  "gpt-5.4-nano": { input: 0.2, output: 1.25 },
  "gpt-5-mini": { input: 0.25, output: 2 },
  "gpt-5-nano": { input: 0.05, output: 0.4 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "mock-generator": { input: 0, output: 0 },
  "mock-orchestrator": { input: 0, output: 0 },
  "mock-subagent": { input: 0, output: 0 },
  "mock-judge": { input: 0, output: 0 },
};

/** Cost in USD, or null when the model has no price entry. */
export function costUsd(modelId: string, inputTokens: number, outputTokens: number): number | null {
  const p = PRICES_PER_MTOK[modelId];
  if (!p) return null;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

// ---------------------------------------------------------------- data modes

export const DataMode = z.enum(["snapshot", "live"]);

/** Reasoning effort for reasoning models (OpenAI gpt-5 family). Unset = the provider's default. */
export const ReasoningEffort = z.enum(["none", "minimal", "low", "medium", "high"]);
export type ReasoningEffort = z.infer<typeof ReasoningEffort>;
export type DataMode = z.infer<typeof DataMode>;

// ---------------------------------------------------------------- env schema

/** Empty strings in .env mean "not set". */
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
/** Trims and lower-cases a string env value; other values pass through. */
const lower = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : v);
const opt = <T extends z.ZodType>(s: T) => z.preprocess(blank, s.optional());
const optLower = <T extends z.ZodType>(s: T) => z.preprocess((v) => lower(blank(v)), s.optional());

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD");

const EnvSchema = z.object({
  API_PROVIDER: z.preprocess((v) => lower(blank(v)), ProviderName),
  API_KEY: opt(z.string()),
  API_BASE_URL: opt(z.url()),
  MODEL_GENERATOR: opt(z.string()),
  MODEL_ORCHESTRATOR: opt(z.string()),
  MODEL_SUBAGENT: opt(z.string()),
  MODEL_JUDGE: opt(z.string()),

  REASONING_EFFORT: optLower(ReasoningEffort),

  EMBEDDING_PROVIDER: optLower(ProviderName),
  EMBEDDING_API_KEY: opt(z.string()),
  EMBEDDING_MODEL: opt(z.string()),

  DATA_MODE: z.preprocess((v) => lower(blank(v)) ?? "snapshot", DataMode),
  FUNDAMENTALS_MODE: optLower(DataMode),
  NEWS_MODE: optLower(DataMode),
  SNAPSHOT_DATE: opt(IsoDate),
  FUNDAMENTALS_API_KEY: opt(z.string()),
  NEWS_API_KEY: opt(z.string()),

  EMBEDDING_DIMENSIONS: opt(z.coerce.number().int().positive()),

  VECTOR_STORE: z.preprocess((v) => lower(blank(v)) ?? "local", z.enum(["local", "pinecone"])),
  // Hybrid is the default since run 2026-12-03T04-39-19Z-retrieval-255c86: Recall@5 0.90 vs 0.767 dense.
  SEARCH_MODE: z.preprocess((v) => lower(blank(v)) ?? "hybrid", z.enum(["dense", "hybrid"])),
  PINECONE_API_KEY: opt(z.string()),
  PINECONE_INDEX: z.preprocess((v) => blank(v) ?? "stock-screener-10k", z.string().regex(/^[a-z0-9-]{1,45}$/, "lower-case letters, digits and dashes")),
  SEC_USER_AGENT: opt(z.string()),

  LANGFUSE_PUBLIC_KEY: opt(z.string()),
  LANGFUSE_SECRET_KEY: opt(z.string()),
  LANGFUSE_BASE_URL: opt(z.url()),
  /** Set to "false" to switch tracing off while keeping the keys. */
  LANGFUSE_ENABLED: z.preprocess((v) => lower(blank(v)) ?? "true", z.enum(["true", "false"])),

  MAX_STEPS: z.preprocess((v) => blank(v) ?? "15", z.coerce.number().int().positive()),
  MAX_TOKENS_PER_CASE: z.preprocess((v) => blank(v) ?? "200000", z.coerce.number().int().positive()),
});

// ---------------------------------------------------------------- resolved config

export interface Config {
  provider: ProviderName;
  apiKey: string | undefined;
  baseUrl: string | undefined;
  models: Record<Role, string>;
  reasoningEffort: ReasoningEffort | undefined;
  /** `dimensions` undefined = the model's native size (1536 for text-embedding-3-small). */
  embedding: { provider: ProviderName; apiKey: string | undefined; baseUrl: string | undefined; model: string; dimensions: number | undefined };
  filings: {
    /** Where searchFilings looks: exact search over local vectors, or a Pinecone index. */
    vectorStore: "local" | "pinecone";
    /** dense = embeddings only; hybrid = embeddings + BM25 keywords, merged by Reciprocal Rank Fusion. */
    searchMode: "dense" | "hybrid";
    pinecone: { apiKey: string; index: string } | undefined;
    secUserAgent: string | undefined;
  };
  data: {
    fundamentalsMode: DataMode;
    newsMode: DataMode;
    snapshotDate: string | undefined;
    fundamentalsApiKey: string | undefined;
    newsApiKey: string | undefined;
  };
  caps: { maxSteps: number; maxTokensPerCase: number };
  /** Langfuse tracing; undefined when switched off, keys are missing, or the provider is mock. */
  langfuse: { publicKey: string; secretKey: string; baseUrl: string } | undefined;
}

export class ConfigError extends Error {
  /** A configuration error whose message lists every invalid setting. */
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface LoadOptions {
  /**
   * The web app takes a key per request (typed in the UI), so it may start without one in the
   * environment: API_PROVIDER then defaults to openai and missing API keys are not an error.
   * `hasApiKey` says whether the result can call a model on its own.
   */
  keyOptional?: boolean;
}

/** Validates an env object into a Config; pure, so tests pass their own env. Throws ConfigError listing every problem. */
export function loadConfig(env: Record<string, string | undefined>, opts: LoadOptions = {}): Config {
  if (opts.keyOptional && !blank(env.API_PROVIDER)) env = { ...env, API_PROVIDER: "openai" };
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".") || "(env)"}: ${i.message}`);
    throw new ConfigError(`Invalid configuration in .env:\n${lines.join("\n")}\nSee .env.example.`);
  }
  const e = parsed.data;
  const problems: string[] = [];

  if (e.API_PROVIDER !== "mock" && !e.API_KEY && !opts.keyOptional) problems.push(`API_KEY is required when API_PROVIDER=${e.API_PROVIDER}`);
  if (e.API_PROVIDER === "openai-compatible" && !e.API_BASE_URL) problems.push("API_BASE_URL is required when API_PROVIDER=openai-compatible");

  const overrides: Partial<Record<Role, string>> = {
    generator: e.MODEL_GENERATOR,
    orchestrator: e.MODEL_ORCHESTRATOR,
    subagent: e.MODEL_SUBAGENT,
    judge: e.MODEL_JUDGE,
  };
  const defaults = e.API_PROVIDER === "openai-compatible" ? undefined : DEFAULT_MODELS[e.API_PROVIDER];
  const models = {} as Record<Role, string>;
  for (const role of ROLES) {
    // Mock always uses its own model ids, so a mock run can never be priced as a real model.
    const id = e.API_PROVIDER === "mock" ? defaults?.[role] : (overrides[role] ?? defaults?.[role]);
    if (!id) problems.push(`MODEL_${role.toUpperCase()} is required when API_PROVIDER=openai-compatible`);
    models[role] = id ?? "";
  }

  // Embeddings default to the main provider; Anthropic has none, so it must be set explicitly.
  const embProvider = e.EMBEDDING_PROVIDER ?? e.API_PROVIDER;
  const embIsMain = !e.EMBEDDING_PROVIDER || e.EMBEDDING_PROVIDER === e.API_PROVIDER;
  const embKey = e.EMBEDDING_API_KEY ?? (embIsMain ? e.API_KEY : undefined);
  let embModel = e.EMBEDDING_MODEL;
  if (!(EMBEDDING_PROVIDERS as readonly string[]).includes(embProvider)) {
    problems.push(`${embProvider} has no embedding model; set EMBEDDING_PROVIDER (e.g. openai) and EMBEDDING_API_KEY`);
  } else {
    embModel ??= DEFAULT_EMBEDDING_MODELS[embProvider as (typeof EMBEDDING_PROVIDERS)[number]];
    if (!embModel) problems.push(`EMBEDDING_MODEL is required when the embedding provider is ${embProvider}`);
    if (embProvider !== "mock" && !embKey && !opts.keyOptional) problems.push("EMBEDDING_API_KEY is required (or use the main provider's key)");
  }

  if (e.VECTOR_STORE === "pinecone" && !e.PINECONE_API_KEY) problems.push("VECTOR_STORE=pinecone needs PINECONE_API_KEY");

  const lfKeys = [e.LANGFUSE_PUBLIC_KEY, e.LANGFUSE_SECRET_KEY, e.LANGFUSE_BASE_URL];
  if (e.LANGFUSE_ENABLED === "true" && lfKeys.some(Boolean) && !lfKeys.every(Boolean)) {
    problems.push("Langfuse needs all of LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY and LANGFUSE_BASE_URL (or LANGFUSE_ENABLED=false)");
  }
  // Mock runs are never traced: they are tests, not system behaviour.
  const langfuse =
    e.LANGFUSE_ENABLED === "true" && e.API_PROVIDER !== "mock" && e.LANGFUSE_PUBLIC_KEY && e.LANGFUSE_SECRET_KEY && e.LANGFUSE_BASE_URL
      ? { publicKey: e.LANGFUSE_PUBLIC_KEY, secretKey: e.LANGFUSE_SECRET_KEY, baseUrl: e.LANGFUSE_BASE_URL }
      : undefined;

  if (problems.length) {
    throw new ConfigError(`Invalid configuration in .env:\n${problems.map((p) => `  ${p}`).join("\n")}\nSee .env.example.`);
  }

  return {
    provider: e.API_PROVIDER,
    apiKey: e.API_KEY,
    baseUrl: e.API_BASE_URL,
    models,
    reasoningEffort: e.REASONING_EFFORT,
    embedding: { provider: embProvider, apiKey: embKey, baseUrl: embIsMain ? e.API_BASE_URL : undefined, model: embModel ?? "", dimensions: e.EMBEDDING_DIMENSIONS },
    filings: {
      vectorStore: e.VECTOR_STORE,
      searchMode: e.SEARCH_MODE,
      pinecone: e.PINECONE_API_KEY ? { apiKey: e.PINECONE_API_KEY, index: e.PINECONE_INDEX } : undefined,
      secUserAgent: e.SEC_USER_AGENT,
    },
    data: {
      fundamentalsMode: e.FUNDAMENTALS_MODE ?? e.DATA_MODE,
      newsMode: e.NEWS_MODE ?? e.DATA_MODE,
      snapshotDate: e.SNAPSHOT_DATE,
      fundamentalsApiKey: e.FUNDAMENTALS_API_KEY,
      newsApiKey: e.NEWS_API_KEY,
    },
    caps: { maxSteps: e.MAX_STEPS, maxTokensPerCase: e.MAX_TOKENS_PER_CASE },
    langfuse,
  };
}

/** Providers a user can pick in the web app (openai-compatible also needs a base URL and model ids). */
export const USER_KEY_PROVIDERS = ["openai", "anthropic", "google"] as const satisfies readonly ProviderName[];
export type UserKeyProvider = (typeof USER_KEY_PROVIDERS)[number];

/** True when the config can call a model: a key is set, or the provider is mock. */
export function hasApiKey(config: Config): boolean {
  return config.provider === "mock" || Boolean(config.apiKey);
}

/**
 * The config for one web-app request made with the user's own key. Models come from .env when the
 * user picked the .env provider, otherwise from that provider's defaults. The 10-K vectors were built
 * with one embedding model, so the embedding provider and model never change: the user's key is used
 * for query embeddings only when it is for that provider; otherwise the .env embedding key is used,
 * and with neither, filing search falls back to keyword ranking.
 */
export function withUserKey(config: Config, user: { provider: UserKeyProvider; apiKey: string }): Config {
  const same = user.provider === config.provider;
  const embKey = user.provider === config.embedding.provider ? user.apiKey : config.embedding.apiKey;
  return {
    ...config,
    provider: user.provider,
    apiKey: user.apiKey,
    baseUrl: same ? config.baseUrl : undefined,
    models: same ? config.models : { ...DEFAULT_MODELS[user.provider] },
    embedding: { ...config.embedding, apiKey: embKey },
  };
}

/** Evals always read the snapshot, whatever .env says. */
export function forEval(config: Config): Config {
  return { ...config, data: { ...config.data, fundamentalsMode: "snapshot", newsMode: "snapshot" } };
}

/** Loads .env (if present) into process.env, then validates. For entry points only. */
export async function loadConfigFromProcess(opts: LoadOptions = {}): Promise<Config> {
  const { config } = await import("dotenv");
  config({ quiet: true });
  return loadConfig(process.env, opts);
}

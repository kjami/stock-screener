/**
 * Turns config into AI SDK model instances. Nothing else in the codebase
 * imports a provider package: switching provider is a .env change only.
 *
 * Embedding models (10-K index) come from the embedding settings, which
 * default to the main provider.
 */
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { EmbeddingModel, LanguageModel } from "ai";
import type { Config, Role } from "./config.ts";
import { createMockEmbeddingModel, createMockModel } from "./testing/mock-model.ts";

/** The AI SDK model for a role (generator, orchestrator, sub-agent, judge) on the configured provider. */
export function getLanguageModel(config: Config, role: Role): LanguageModel {
  const modelId = config.models[role];
  const apiKey = config.apiKey;
  switch (config.provider) {
    case "openai":
      return createOpenAI({ apiKey, baseURL: config.baseUrl })(modelId);
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "google":
      return createGoogle({ apiKey })(modelId);
    case "openai-compatible":
      // loadConfig guarantees baseUrl is set for this provider.
      return createOpenAICompatible({ name: "openai-compatible", baseURL: config.baseUrl!, apiKey })(modelId);
    case "mock":
      return createMockModel({ modelId });
  }
}

/** The AI SDK embedding model for the configured embedding provider. */
export function getEmbeddingModel(config: Config): EmbeddingModel {
  const { provider, apiKey, baseUrl, model } = config.embedding;
  switch (provider) {
    case "openai":
      return createOpenAI({ apiKey, baseURL: baseUrl }).embedding(model);
    case "google":
      return createGoogle({ apiKey }).embedding(model);
    case "openai-compatible":
      return createOpenAICompatible({ name: "openai-compatible", baseURL: baseUrl!, apiKey }).embeddingModel(model);
    case "mock":
      return createMockEmbeddingModel({ modelId: model });
    case "anthropic":
      throw new Error("Anthropic has no embedding model; set EMBEDDING_PROVIDER");
  }
}

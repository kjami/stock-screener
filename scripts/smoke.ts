/**
 * Smoke test: one structured call through the configured provider, validated
 * against the Output schema and written to runs/<runId>/steps.jsonl.
 *
 *   pnpm smoke                      # uses API_PROVIDER from .env
 *   API_PROVIDER=mock pnpm smoke    # no key, no network
 */
import { loadConfigFromProcess } from "../src/config.ts";
import { callStructured } from "../src/llm.ts";
import { createRunLogger } from "../src/log.ts";
import { initTracing } from "../src/observability.ts";
import { getLanguageModel } from "../src/providers.ts";
import { Output } from "../src/schemas/index.ts";

const config = await loadConfigFromProcess();
const model = getLanguageModel(config, "generator");
const logger = createRunLogger({ system: "smoke" });
const tracer = initTracing(config);

console.log(`provider=${config.provider} model=${config.models.generator} run=${logger.runId}`);

const { result: res } = await tracer.traceCase(
  { name: "smoke/smoke-1", sessionId: logger.runId, tags: ["smoke"], metadata: { runId: logger.runId }, input: "connectivity test" },
  () => callStructured({
  model,
  schema: Output,
  logger,
  caseId: "smoke-1",
  actor: "generator",
  system: "You are a test fixture. Reply only with JSON matching the schema.",
  prompt:
    "Return exactly one recommendation for ticker KO with all keyMetrics null, one citation " +
    "{chunkId: 'SMOKE', ticker: 'KO', section: '1A'}, newsSentiment null, short placeholder strings " +
    "elsewhere, and profileGap.detected false. This is a connectivity test, not advice.",
  }),
);

Output.parse(res.output);
console.log(`ok: schema-valid output, ${res.tokens.input} in / ${res.tokens.output} out tokens, ${res.ms} ms, cost ${res.costUsd ?? "unknown (no price entry)"}`);
console.log(`log: ${logger.path}`);
console.log(`tracing: ${tracer.enabled ? `langfuse (${config.langfuse!.baseUrl})` : "off"}`);
await tracer.shutdown();

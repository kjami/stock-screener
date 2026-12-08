/**
 * One bounded tool-using agent loop, shared by S2 and every S3 agent.
 *
 *   - the model calls tools until it answers; the answer must match `schema`
 *   - at most `maxSteps` model steps
 *   - tools are switched off on the last allowed step, or once the case's token
 *     budget is mostly spent (TOKEN_SOFT_CAP), so the agent must answer
 *   - hard stop when the case's token budget is used up
 *   - every model step is logged (tokens, cost, tool calls) under `actor`;
 *     tool calls are logged by the tool layer
 *
 * The token budget is per CASE (MAX_TOKENS_PER_CASE), counted across every
 * agent in it via the run logger, so S3's orchestrator and sub-agents share it.
 */
import { generateText, isStepCount, Output as AiOutput, type LanguageModel, type StopCondition, type ToolSet } from "ai";
import type { z } from "zod";
import { costUsd, type Config } from "../config.ts";
import { reasoningOptions } from "../llm.ts";
import type { RunLogger } from "../log.ts";

/** Share of the token budget after which tools are switched off and the agent must answer. */
export const TOKEN_SOFT_CAP = 0.8;

export interface AgentRun<S extends z.ZodType> {
  model: LanguageModel;
  modelId: string;
  system: string;
  prompt: string;
  tools: ToolSet;
  schema: S;
  maxSteps: number;
  config: Config;
  logger: RunLogger;
  caseId: string;
  /** Who is acting, for logs and traces (e.g. "agent", "orchestrator", "screener"). */
  actor: string;
}

/** The bounded tool loop shared by S2 and S3: runs the model with tools until it answers, reaches its step limit or spends the case's token budget, logging each step. */
export async function runAgent<S extends z.ZodType>(a: AgentRun<S>): Promise<z.infer<S>> {
  const budget = a.config.caps.maxTokensPerCase;
  /** Tokens this case has used so far. */
  const used = () => {
    const t = a.logger.totals(a.caseId).tokens;
    return t.input + t.output;
  };
  /** Stops the loop once the case's token budget is spent. */
  const overBudget: StopCondition<any, any> = () => used() >= budget;

  let last = performance.now();
  const result = await generateText({
    model: a.model,
    system: a.system,
    prompt: a.prompt,
    tools: a.tools,
    output: AiOutput.object({ schema: a.schema }),
    stopWhen: [isStepCount(a.maxSteps), overBudget],
    prepareStep: ({ stepNumber }) => (stepNumber >= a.maxSteps - 1 || used() >= TOKEN_SOFT_CAP * budget ? { toolChoice: "none" as const } : undefined),
    providerOptions: reasoningOptions(a.config.reasoningEffort),
    telemetry: { functionId: a.actor },
    onStepFinish: (step) => {
      const now = performance.now();
      const tokens = { input: step.usage.inputTokens ?? 0, output: step.usage.outputTokens ?? 0 };
      a.logger.log({
        caseId: a.caseId,
        kind: "llm",
        name: a.modelId,
        actor: a.actor,
        input: { step: step.stepNumber },
        output: {
          finishReason: step.finishReason,
          toolCalls: step.toolCalls.map((c) => ({ tool: c.toolName, input: c.input })),
          text: step.text ? step.text.slice(0, 4000) : null,
        },
        tokens,
        costUsd: costUsd(a.modelId, tokens.input, tokens.output),
        ms: Math.round(now - last),
      });
      last = now;
    },
  });

  if (result.output === undefined) {
    throw new Error(`${a.actor} stopped after ${result.steps.length} steps (${used()} case tokens) without a final answer`);
  }
  return a.schema.parse(result.output);
}

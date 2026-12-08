/**
 * S0: closed-book LLM. One call, no tools, no data. The floor every other
 * system has to beat.
 *
 * It has no filing index and no news, so it is told to say so rather than
 * invent IDs: citations use chunkId "unavailable" (scored as invalid, which is
 * the point of the floor) and news sentiment is "unavailable".
 */
import { callStructured } from "../llm.ts";
import { getLanguageModel } from "../providers.ts";
import { Output } from "../schemas/index.ts";
import { caseText, TASK } from "./prompt.ts";
import type { System } from "./types.ts";

export const S0_NO_DATA = `You have no tools and no data access: answer from your own knowledge.
- Key metrics: give values only if you are reasonably confident; otherwise null.
- Citations: you cannot see any 10-K text, so give one citation per pick with chunkId "unavailable" and the section
  (1A or 7) you would expect to support the point.
- News sentiment: you cannot read news, so set label "unavailable" with an empty citations list.`;

export const S0_SYSTEM = `${TASK}\n\n${S0_NO_DATA}`;

export const s0: System = {
  id: "s0",
  label: "S0 closed-book",
  /** One structured call from the case text alone: no tools, no data. */
  async run(input, ctx) {
    const res = await callStructured({
      model: getLanguageModel(ctx.config, "generator"),
      schema: Output,
      system: S0_SYSTEM,
      prompt: caseText(input),
      logger: ctx.logger,
      caseId: ctx.caseId,
      actor: "generator",
      reasoningEffort: ctx.config.reasoningEffort,
    });
    // Re-parse: the SDK validates against the JSON schema, Zod adds the cross-field checks.
    return Output.parse(res.output);
  },
};

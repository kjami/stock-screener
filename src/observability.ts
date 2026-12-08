/**
 * Langfuse tracing (OpenTelemetry). Optional: with no keys, or with
 * API_PROVIDER=mock, every function here is a no-op, so tests and offline
 * runs need no network.
 *
 * What gets traced:
 *   - one trace per eval case run, named "<system>/<caseId>", grouped into a
 *     Langfuse session per run id and tagged with system, profile and model
 *   - every AI SDK call inside it (via the AI SDK v7 telemetry integration):
 *     prompt, output, tokens, latency, and cost from Langfuse's model prices
 *   - the code metrics for that case, attached to the trace as scores
 *
 * The local JSONL step log stays the source of truth for the evaluation;
 * Langfuse is for looking at runs, not for computing results.
 */
import { LangfuseClient } from "@langfuse/client";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { propagateAttributes, startActiveObservation } from "@langfuse/tracing";
import { LangfuseVercelAiSdkIntegration } from "@langfuse/vercel-ai-sdk";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { registerTelemetry } from "ai";
import type { Config } from "./config.ts";

export interface TraceScore {
  name: string;
  value: number;
  comment?: string;
}

export interface CaseTrace {
  /** "<system>/<caseId>", e.g. "s0/con-07". */
  name: string;
  /** Groups a whole eval run in Langfuse: the run id. */
  sessionId: string;
  tags: string[];
  metadata: Record<string, string>;
  input: unknown;
}

export interface Tracer {
  readonly enabled: boolean;
  /** Runs `fn` inside one trace and records what it returns as the trace output. Never throws on tracing errors. */
  traceCase<T>(trace: CaseTrace, fn: () => Promise<T>): Promise<{ result: T; traceId: string | undefined }>;
  /** Attaches scores to a trace (queued, sent in batches). */
  score(traceId: string | undefined, scores: TraceScore[]): void;
  /** Sends everything still buffered. Call before the process exits. */
  shutdown(): Promise<void>;
}

export const NOOP_TRACER: Tracer = {
  enabled: false,
  /** No tracing: just runs fn. */
  async traceCase(_trace, fn) {
    return { result: await fn(), traceId: undefined };
  },
  score() {},
  async shutdown() {},
};

let active: Tracer | undefined;

/**
 * Runs `fn` as a Langfuse "tool" span under the current trace, when tracing
 * is on; otherwise just runs it. For tools that code calls directly (S1).
 */
export async function traceTool<T>(name: string, input: unknown, fn: () => Promise<T>): Promise<T> {
  if (!active?.enabled) return fn();
  return startActiveObservation(
    name,
    async (span) => {
      span.update({ input });
      const output = await fn();
      span.update({ output });
      return output;
    },
    { asType: "tool" },
  );
}

/** Sets up tracing once per process; later calls return the same tracer. */
export function initTracing(config: Config): Tracer {
  if (active) return active;
  const lf = config.langfuse;
  if (!lf) return (active = NOOP_TRACER);

  const processor = new LangfuseSpanProcessor({ publicKey: lf.publicKey, secretKey: lf.secretKey, baseUrl: lf.baseUrl });
  const provider = new NodeTracerProvider({ spanProcessors: [processor] });
  provider.register();
  registerTelemetry(new LangfuseVercelAiSdkIntegration());
  const client = new LangfuseClient({ publicKey: lf.publicKey, secretKey: lf.secretKey, baseUrl: lf.baseUrl });

  active = {
    enabled: true,
    /** Runs fn inside a Langfuse trace with the case's session, tags and metadata, recording its input and output. */
    async traceCase(trace, fn) {
      return propagateAttributes(
        { sessionId: trace.sessionId, tags: trace.tags, metadata: trace.metadata, traceName: trace.name },
        () =>
          startActiveObservation(trace.name, async (span) => {
            span.update({ input: trace.input });
            const result = await fn();
            span.update({ output: result });
            return { result, traceId: span.traceId };
          }),
      );
    },
    /** Attaches code metrics to a trace as Langfuse scores. */
    score(traceId, scores) {
      if (!traceId) return;
      for (const s of scores) client.score.create({ traceId, name: s.name, value: s.value, ...(s.comment ? { comment: s.comment } : {}) });
    },
    /** Flushes queued scores and spans, then shuts the clients down. */
    async shutdown() {
      // Scores are queued in batches of 10; flush explicitly so a last partial batch is not lost.
      const results = await Promise.allSettled([
        client.score.flush().then(() => client.shutdown()),
        provider.forceFlush().then(() => provider.shutdown()),
      ]);
      for (const r of results) if (r.status === "rejected") console.warn(`langfuse: flush failed: ${String(r.reason)}`);
    },
  };
  return active;
}

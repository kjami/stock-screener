/**
 * JSONL step logger. Every LLM call and tool call becomes one line in
 * runs/<runId>/steps.jsonl. These traces drive the cost numbers, the
 * failure analysis, and the replay of live runs.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export type SystemId = "s0" | "s1" | "s2" | "s3" | "judge" | "smoke" | "retrieval" | "sentiment" | "app" | "guardrails";

export interface StepRecord {
  runId: string;
  system: SystemId;
  caseId: string;
  step: number;
  kind: "llm" | "tool";
  /** Model id for LLM calls, tool name for tool calls. */
  name: string;
  /** Role or sub-agent that made the call, e.g. "generator", "screener". */
  actor?: string;
  input: unknown;
  output: unknown;
  error?: string;
  tokens?: { input: number; output: number };
  costUsd?: number | null;
  ms: number;
  ts: string;
}

/** Running totals for one case, kept in memory so the eval runner needs no re-read of the log. */
export interface CaseTotals {
  llmCalls: number;
  toolCalls: number;
  errors: number;
  tokens: { input: number; output: number };
  /** Null when any call's model has no price entry. */
  costUsd: number | null;
}

export type StepInput = Omit<StepRecord, "runId" | "system" | "ts" | "step"> & { step?: number };

export interface RunLogger {
  readonly runId: string;
  readonly system: SystemId;
  readonly path: string;
  /** Appends one step. `step` auto-increments per case when omitted. */
  log(entry: StepInput): StepRecord;
  /** Totals of everything logged for a case so far. */
  totals(caseId: string): CaseTotals;
}

/** Zeroed totals for a new case. */
const emptyTotals = (): CaseTotals => ({ llmCalls: 0, toolCalls: 0, errors: 0, tokens: { input: 0, output: 0 }, costUsd: 0 });

/** Sortable, readable run id: 2026-11-25T21-52-03Z-s0-1a2b3c */
export function newRunId(system: SystemId, now = new Date()): string {
  const stamp = now.toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "-");
  return `${stamp}-${system}-${randomUUID().slice(0, 6)}`;
}

/** A logger that appends steps to runs/<runId>/steps.jsonl and keeps per-case totals in memory. */
export function createRunLogger(opts: { system: SystemId; runId?: string; runsDir?: string }): RunLogger {
  const runId = opts.runId ?? newRunId(opts.system);
  const dir = join(opts.runsDir ?? "runs", runId);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "steps.jsonl");
  const nextStep = new Map<string, number>();
  const totals = new Map<string, CaseTotals>();

  return {
    runId,
    system: opts.system,
    path,
    /** Appends one step with the next step number for its case and adds it to the totals. */
    log(entry) {
      const step = entry.step ?? nextStep.get(entry.caseId) ?? 0;
      nextStep.set(entry.caseId, step + 1);
      const record: StepRecord = { runId, system: opts.system, ...entry, step, ts: new Date().toISOString() };
      appendFileSync(path, JSON.stringify(record) + "\n");

      const t = totals.get(entry.caseId) ?? emptyTotals();
      if (entry.kind === "llm") t.llmCalls++;
      else t.toolCalls++;
      if (entry.error) t.errors++;
      if (entry.tokens) {
        t.tokens.input += entry.tokens.input;
        t.tokens.output += entry.tokens.output;
      }
      if (entry.kind === "llm" && !entry.error) {
        t.costUsd = t.costUsd === null || entry.costUsd == null ? null : t.costUsd + entry.costUsd;
      }
      totals.set(entry.caseId, t);
      return record;
    },
    /** A copy of the case's totals so far. */
    totals(caseId) {
      const t = totals.get(caseId) ?? emptyTotals();
      return { ...t, tokens: { ...t.tokens } };
    },
  };
}

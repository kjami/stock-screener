/**
 * The contract every system (S0–S3) implements, so the eval runner can run
 * any of them on the same cases.
 */
import type { Config } from "../config.ts";
import type { DataSources } from "../data/index.ts";
import type { FilingIndex } from "../filings/search.ts";
import type { RunLogger, SystemId } from "../log.ts";
import type { InvestorInput, Output } from "../schemas/index.ts";

export interface RunContext {
  caseId: string;
  logger: RunLogger;
  config: Config;
  data: DataSources;
  /** 10-K search; systems that need it create one from config when absent. */
  filings?: FilingIndex;
}

export interface System {
  id: Exclude<SystemId, "judge" | "smoke" | "retrieval" | "sentiment" | "app">;
  /** One line for reports, e.g. "S0 closed-book (gpt-5.4-mini)". */
  label: string;
  /**
   * Produces a schema-valid Output or throws. The runner turns a throw into a
   * failed case (logged), never a crash of the whole run.
   */
  run(input: InvestorInput, ctx: RunContext): Promise<Output>;
}

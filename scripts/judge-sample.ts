/**
 * Draws the blind calibration sample for the LLM judge (docs/decision-rule.md):
 * 15 outputs, 5 each from S1, S2, S3, from their full 30-case runs.
 *
 *   data/judge/calibration-set.json   what the author scores: blind ids J01–J15 + the evidence view
 *   data/judge/calibration-key.json   which system / run / case each blind id is (don't open before scoring)
 *
 * The 15 cases are fixed below and were chosen to cover each profile 5 times,
 * 6 mismatched portfolios (the test set's 40%), a different case per output,
 * and S2's empty agg-07 answer. The order is shuffled deterministically.
 *
 *   pnpm judge:sample            # refuses to overwrite an existing sample
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { evidenceView, RUBRIC, RUBRIC_VERSION } from "../src/eval/judge.ts";
import { loadEvalData, readRunResults } from "../src/eval/load.ts";

const SET = "data/judge/calibration-set.json";
const KEY = "data/judge/calibration-key.json";
if (existsSync(SET)) {
  console.error(`${SET} already exists; refusing to redraw (it may already be scored).`);
  process.exit(1);
}

/** The full 30-case run of each system the sample is drawn from. */
export const SOURCE_RUNS = {
  s1: "runs/2026-12-03T04-56-43Z-s1-ad9fa5",
  s2: "runs/2026-12-03T05-12-11Z-s2-71856f",
  s3: "runs/2026-12-03T05-25-07Z-s3-3de8f2",
} as const;

const PICKS: Record<keyof typeof SOURCE_RUNS, string[]> = {
  s1: ["con-02", "con-09", "bal-05", "bal-10", "agg-04"],
  s2: ["con-04", "con-10", "bal-03", "agg-07", "agg-02"],
  s3: ["con-06", "bal-01", "bal-07", "agg-05", "agg-09"],
};

const { byId, refs, chunkText } = loadEvalData();
const drawn = (Object.keys(PICKS) as (keyof typeof SOURCE_RUNS)[]).flatMap((system) => {
  const results = new Map(readRunResults(SOURCE_RUNS[system]).map((r) => [r.caseId, r]));
  return PICKS[system].map((caseId) => {
    const r = results.get(caseId);
    if (!r) throw new Error(`${system}: ${caseId} not in ${SOURCE_RUNS[system]}`);
    return { system, runId: SOURCE_RUNS[system].replace("runs/", ""), caseId, view: evidenceView(byId.get(caseId)!, r.output, refs, chunkText) };
  });
});

// Deterministic shuffle: order by a hash of system + case.
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
drawn.sort((a, b) => hash(`${a.system}/${a.caseId}`).localeCompare(hash(`${b.system}/${b.caseId}`)));

mkdirSync("data/judge", { recursive: true });
const items = drawn.map((d, i) => ({ itemId: `J${String(i + 1).padStart(2, "0")}`, ...d }));
writeFileSync(
  SET,
  JSON.stringify({ rubricVersion: RUBRIC_VERSION, rubric: RUBRIC, items: items.map(({ itemId, view }) => ({ itemId, view })) }, null, 2) + "\n",
);
writeFileSync(KEY, JSON.stringify(Object.fromEntries(items.map(({ itemId, system, runId, caseId }) => [itemId, { system, runId, caseId }])), null, 2) + "\n");
console.log(`wrote ${SET} (${items.length} blind items) and ${KEY}`);

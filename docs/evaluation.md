# Evaluation

S0–S3 run on one frozen 30-case test set and are scored by code metrics, an LLM judge and a cost budget. Under the [decision rule](decision-rule.md), **S1 won**: its judge score (4.42) is within 0.3 of the best (S3, 4.50) at about a fifth of S3's cost ($0.024 vs $0.134 a case).

## Test set

[data/testset/cases.json](../data/testset/cases.json): 30 investors, 10 per profile (conservative, balanced, aggressive). In each profile 4 are **mismatched**: the holdings' weighted beta sits outside the profile's band, and a good answer flags the gap and picks stocks that move beta back. 10 cases form the **variance** subset, run 3 times to measure pick stability. The set names the snapshot it was frozen against.

Other labelled sets: [retrieval-labels.json](../data/testset/retrieval-labels.json) (30 questions with their relevant 10-K chunks) and [headline-labels.json](../data/testset/headline-labels.json) (30 headlines with hand-labelled sentiment).

## Running

| Command | Does | Cost |
| --- | --- | --- |
| `pnpm eval --system s1` | all 30 cases; writes `runs/<runId>/` | S1 $0.73, S2 $1.29, S3 $4.02 |
| `pnpm eval --system s1 --cases con-01,bal-07` | selected cases | per case |
| `pnpm eval --system s1 --subset variance --repeat 3` | the variance subset, 3 times | |
| `API_PROVIDER=mock pnpm eval --system s1` | wiring check, no model | free |
| `pnpm rescore runs/<runId> --reason "…"` | re-scores saved outputs with the current metric code | free |
| `pnpm eval:retrieval --store both --mode both` | Recall@5 for local vs Pinecone and dense vs hybrid | embeddings only |
| `pnpm eval:sentiment` | sentiment accuracy on the labelled headlines | small |
| `pnpm judge runs/<runId>` | LLM-judge scores for a run | ~$0.05 a case ($1.40–1.80 a run) |
| `pnpm eval:gate runs/<runId>` | release gate: exit 1 below thresholds | free |
| `pnpm guardrails:report` | what the guardrails would change in saved runs | free |

Evals always read the snapshot. Each case runs with up to `--concurrency 4`; a case that throws is recorded as failed, not a crash.

## What a run writes

```
runs/2026-12-03T04-56-43Z-s1-ad9fa5/
  steps.jsonl     every model and tool call (local only)
  results.jsonl   each case's output and scores (local only)
  summary.json    metrics, cost, latency (committed)
  summary.md      the same as tables, one row per case (committed)
  judge.json/.md  judge scores, after pnpm judge (committed)
```

The runs the write-up and the app's Results tab report are listed in `RESULT_RUNS` in [scripts/app-results.ts](../scripts/app-results.ts).

## Code metrics

Computed in [src/eval/metrics.ts](../src/eval/metrics.ts) against the frozen references ([references.ts](../src/eval/references.ts)). Targets are from the design doc.

| Metric | Means | Target |
| --- | --- | --- |
| Profile-rule pass | picks that pass the stated profile's rule (also reported on mismatched cases alone) | ≥ 90% |
| Invalid-ticker rate | picks not in the snapshot | 0% |
| Citation validity (10-K) | cited chunk exists, belongs to the pick, right section | 100% |
| News citation validity | cited headline exists and belongs to the pick | 100% |
| Numeric-claim accuracy | stated metrics within tolerance of the snapshot | ≥ 95% |
| Portfolio-fit pass | no held pick, no pick into a sector above 40%, no sector pushed above 40% | ≥ 90% |
| Gap-flag rate | mismatched cases where the gap is flagged | ≥ 90% |
| False gap flags | matched cases wrongly flagged | ≤ 10% |
| Gap reduction | mismatched cases whose picks move beta toward the band | ≥ 80% |

Tolerances for numbers: beta ±0.05, dividend yield ±0.15 points, revenue growth ±1 point, free cash flow ±5%.

When a metric's code changes, re-score every saved run with `pnpm rescore` so all runs are compared by the same code, and note why with `--reason`.

## LLM judge

[src/eval/judge.ts](../src/eval/judge.ts): `gpt-5.5` (stronger than every generator), temperature 0, scores each output 1–5 on **faithfulness** (rationale and risk agree with the cited text), **fit** (picks suit the profile and portfolio) and **risk** (the main risk is real and specific). It sees the same evidence view the author used to hand-score, never which system answered. Calibration: the judge was within 1 point of the author's blind scores on 95.6% of 45 pairs (pass mark 80%). The full procedure is in [decision-rule.md](decision-rule.md).

Hand-scoring tools: `pnpm judge:sample` draws the calibration set, `pnpm judge:score` serves a scoring page, `pnpm judge:calibrate` compares.

## Results

| System | Judge (mean of 3) | Cost per case | Pick stability (Jaccard) |
| --- | --- | --- | --- |
| S0 closed-book | 2.60 | $0.009 | – |
| S1 workflow | 4.42 | $0.024 | 0.67 |
| S2 single agent | 4.38 | $0.043 | 0.36 |
| S3 multi-agent | 4.50 | $0.134 | 0.38 |

S1–S3 all pass the code-metric floors; S0 fails rule pass (72–74% over its two runs) and invents citations. Per-run detail is in each run's `summary.md`; failures and pivots are in [failure-log.md](failure-log.md).

## The eval gate

CI runs S1 with the real model on 6 cases (2 per profile, about $0.15) on every merge to `main`, then `pnpm eval:gate` ([scripts/eval-gate.ts](../scripts/eval-gate.ts)) fails the deploy on: any failed case, profile-rule pass, citation validity or numeric accuracy below 95%, any invalid ticker, portfolio fit below 90%, or more than $0.05 a case. Thresholds sit just under S1's 30-case results, so one unlucky pick doesn't block a deploy but a regression does. The gate scores the **raw** model output, without the output guardrails, so it still sees a model getting worse.

# Decision rule and judge settings

Fixed on 2026-12-03, after the S0–S3 runs and **before any LLM-judge score existed**. The code metrics were already known when this was written; the judge scores were not. Nothing here changes once judging starts.

## LLM judge (design doc §3, "Qualitative")

- **Model:** `gpt-5.5` (MODEL_JUDGE), stronger than every generator (gpt-5.4-mini) and than the S3 orchestrator (gpt-5.4).
- **Settings:** temperature 0, reasoning effort `none`. gpt-5-family models accept a temperature only at effort `none`.
- **Unit:** one system output (one case), scored 1–5 on three dimensions, each with a one-line reason:
  - **faithfulness:** rationale and main risk agree with the 10-K passages and headlines the output cites;
  - **fit:** picks and reasoning suit the stated profile and this portfolio, including the profile gap;
  - **risk:** the main risk is real, specific and honestly stated.
- **What the judge sees:**
  - the investor input;
  - exposure and gap numbers computed in code;
  - each pick's snapshot metrics;
  - the full text of every cited chunk and headline;
  - the output itself.

  It never sees which system produced the output.
- **Rubric:** the anchors in `src/eval/judge.ts` (`RUBRIC`), fixed before hand-scoring.

## Calibration (design doc: "trusted only if within 1 point of me on at least 80%")

- **Sample:** 15 outputs, 5 each from S1, S2 and S3. Drawn deterministically across profiles and matched/mismatched portfolios, and including S2's empty agg-07 answer.
- **Blind:** the author scores the 15 without system names, before seeing any judge score, in the same view the judge gets.
- **Pass rule:** the judge's score is within 1 point of the author's on **≥ 80% of the 45 (output, dimension) pairs**. Exact agreement and per-dimension agreement are reported too.
- **If it fails:** the rubric wording is revised once, re-tested on the same 15, and logged as a pivot. If it still fails, the write-up relies on the author's 15 hand scores and the code metrics, and says so.

## Decision rule (design doc: "best rule pass rate, citation validity and judge score within the cost budget; ties go to the cheaper system")

1. **Cost budget:** ≤ $0.15 per case (mean, from the full 30-case run). A system over budget is out.
2. **Hard floors:** profile-rule pass ≥ 90% and 10-K citation validity = 100% (design-doc targets). A system below either floor is out.
3. **Rank** the remaining systems by mean judge score (average of the three dimensions over 30 cases).
4. **Tie:** systems whose mean judge score is within **0.3** of the best are tied; among tied systems the cheapest per case wins.
5. **Variance** (10 cases × 3 repeats) is reported alongside and is named in the write-up, but it does not override steps 1–4.

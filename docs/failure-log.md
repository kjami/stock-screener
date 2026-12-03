# Failure log

Failures and pivots from real runs and evaluations, kept for the README failure analysis. Each entry: what was tried, what broke, the evidence (run ID or metric), and the pivot.

Newest first.

## 2026-12-03 · S3 orchestrator + sub-agents (gpt-5.4 orchestrator, gpt-5.4-mini sub-agents)

Run `2026-12-03T05-25-07Z-s3-3de8f2`, all 30 cases, no failed cases, $4.02 total ($0.134/case), mean 73.8 s/case (p95 87.7 s). Summary: [runs/2026-12-03T05-25-07Z-s3-3de8f2/summary.md](../runs/2026-12-03T05-25-07Z-s3-3de8f2/summary.md).

**S0 vs S1 vs S2 vs S3** (all five runs re-scored with the same metric code):

| Metric | S0 (run 1 / run 2) | S1 workflow | S2 agent | S3 multi-agent | Target |
| --- | --- | --- | --- | --- | --- |
| Profile-rule pass | 74.3% / 72.0% | 100% | 100% | 100% (149/149) | ≥ 90% |
| Invalid tickers | 0.7% / 2.1% | 0% | 0% | 0% | 0% |
| 10-K citation validity | 0% | 100% | 100% | 100% (475/475) | 100% |
| News citation validity | n/a | 98.7% | 99.4% | 100% (543/543) | 100% |
| Numeric-claim accuracy | 48.2% / 51.2% | 100% | 99.9% | 100% (752/752) | ≥ 95% |
| Portfolio fit | 100% | 100% | 96.7% | 100% | ≥ 90% |
| Gap flag / false flags | 91.7% / 100%, 5.6% false | 100% / 0% | 100% / 0% | 100% / 0% | ≥ 90% / ≤ 10% |
| Gap reduction | 100% | 100% | 91.7% | 100% | ≥ 80% |
| Distinct picks | – | 44 of 147 | 54 of 137 | 46 of 149 | – |
| Cost per case | $0.009 | $0.024 | $0.043 | $0.134 | reported |
| Mean latency | 7.9 s | 13.6 s | 26.8 s | 73.8 s | reported |

The code metrics no longer separate S1, S2 and S3. All three are at or near the ceiling, and S3 is the only one with no misses. S3 costs 5.6× S1 and 3.1× S2, and takes 5.4× S1's time. The decision now rests on the LLM judge (faithfulness, fit, risk disclosure) and on variance, as the design doc's decision rule says.

### Where S3's cost goes

- **Observation:** cost by agent over 30 cases:

  | Agent | Model | Calls | Cost |
  | --- | --- | --- | --- |
  | Orchestrator | gpt-5.4 | 122 | $2.22 (55%) |
  | Filings researcher | gpt-5.4-mini | 92 | $0.94 |
  | Screener | gpt-5.4-mini | 118 | $0.48 |
  | News analyst | gpt-5.4-mini | 60 | $0.19 |
  | Fit critic | gpt-5.4-mini | 66 | $0.19 |

  The orchestrator took 4 steps in 29 cases (screener → researcher + news → critic → merge). Each step resends a growing context to gpt-5.4.
- **Pivot:** none; it's the design under test. A cheaper merge model is the obvious lever if cost decides.

### The critic loop worked once

- **Observation:** in agg-10 the first fitCritic check failed. The orchestrator swapped picks, re-checked (6 orchestrator steps) and finished with a passing set. It's the only case where the check-and-revise loop was needed.

### agg-07: S3 recommends where S2 refused

- **Observation:** on the case where S2 returned no picks (aggressive profile, beta 0.24 against ≥ 1.1), S3 returned AMD, AMZN, CAT, BLK and NFLX, which pass fit and reduce the gap. S3's prompts carry the same task wording; the difference is the workflow (screener candidates first, then a fit check), not a hint.

### Extractor false positive: "%" after beta

- **Broke:** "low beta, nearly 3% yield" was read as a claim that beta = 3 (PEP in con-02, COP in con-05). That was S3's only 2 numeric misses.
- **Pivot:** a number followed by "%" is never taken as a beta claim; the yield claim in the same phrase is still checked. Test added; all five runs re-scored. S3 moves 99.7% → 100%, S0 run 1 moves to 48.2%, and the others are unchanged.

## 2026-12-03 · S2 single ReAct agent (gpt-5.4-mini, all five tools)

Run `2026-12-03T05-12-11Z-s2-71856f`, all 30 cases, no crashes, $1.29 total ($0.043/case), mean 26.8 s/case (p95 38.5 s). The agent took a median of 5 model steps (max 8, cap 15) and 18 tool calls per case. Summary: [runs/2026-12-03T05-12-11Z-s2-71856f/summary.md](../runs/2026-12-03T05-12-11Z-s2-71856f/summary.md).

**S0 vs S1 vs S2** (as of this entry; see the S0–S3 table above for the latest re-score):

| Metric | S0 (run 1 / run 2) | S1 workflow | S2 agent | Target |
| --- | --- | --- | --- | --- |
| Profile-rule pass | 74.3% / 72.0% | 100% (147/147) | 100% (137/137) | ≥ 90% |
| Invalid tickers | 0.7% / 2.1% | 0% | 0% | 0% |
| 10-K citation validity | 0% | 100% (457/457) | 100% (365/365) | 100% |
| News citation validity | n/a | 98.7% (466/472) | 99.4% (328/330) | 100% |
| Numeric-claim accuracy | 48.1% / 51.2% | 100% | 99.9% (694/695) | ≥ 95% |
| Portfolio fit | 100% | 100% | 96.7% (29/30) | ≥ 90% |
| Gap flag / false flags | 91.7% / 100%, 5.6% false | 100% / 0% | 100% / 0% | ≥ 90% / ≤ 10% |
| Gap reduction | 100% | 100% | 91.7% (11/12) | ≥ 80% |
| Distinct picks | – | 44 of 147 | 54 of 137 | – |
| Cost per case | $0.009 | $0.024 | $0.043 | reported |
| Mean latency | 7.9 s | 13.6 s | 26.8 s | reported |

With no code guardrails, the agent stayed inside the rules on its own in 29 of 30 cases. It costs 1.8× S1 and takes 2× as long.

### Agent refuses to recommend when the gap can't be fully closed

- **Tried:** the agent plans its own screening and checks.
- **Broke:** agg-07 (aggressive profile, all calm dividend stocks, weighted beta 0.24 against a ≥ 1.1 band) returned no picks. The agent tested three 5-stock combinations with getExposure. All three passed the fit check and cut the beta gap from 0.86 to 0.24–0.49. It then concluded that "even the strongest possible 5-pick combination cannot lift the portfolio to 1.1… no qualifying recommendations can be made". The task asks the picks to move beta toward the band, not to close the gap.
- **Evidence:** run above. agg-07 scores fit FAIL and gap reduction FAIL (the empty-answer rule); its step log holds the three passing getExposure checks.
- **Pivot:** none during the evaluation; it's a measured agent failure (over-strict reading of the goal). If prompts are revised before the final runs, the shared TASK could say outright that partial gap reduction is the goal. That change applies to every system and would mean re-running all of them.

### News citations: fewer errors, a new kind

- **Broke:** 2 of 330 news citations are invalid. In con-09, Lockheed's `LMT-144124767` was cited as `ABBV-144124767` (the cross-stock mix-up S1 showed). In bal-09, `JPM-144084084` exists nowhere; it's a garbled copy of the real `JPM-144128084`.
- **Evidence:** run above; both tickers' getNews results are in the step log.
- **Pivot:** none. The rate is lower than S1's (0.6% vs 1.3%), consistent with S2 fetching news one ticker at a time.

### Filing figure vs snapshot figure

- **Broke:** S2's only numeric miss: NFLX "16% revenue growth". The 10-K's fiscal-year figure is about 16%; the snapshot holds Finnhub's trailing-twelve-month 14.65%. The claim is grounded in the filing, not invented, but the metric is defined against the snapshot, so it counts as a miss.
- **Evidence:** run above, agg-02.
- **Pivot:** none; the metric definition stays fixed. Noted for the judge's faithfulness check, which looks at the cited text.

### Extractor false positive: "S&P 100"

- **Broke:** "lowest-beta S&P 100 names" was read as a claim that beta = 100 (MO in con-10, COST in bal-10).
- **Pivot:** the extractor skips numbers preceded by "S&P", with a test. All runs were re-scored. S2 moves 99.6% → 99.9%, and S0 runs 1 and 2 move to 48.1% and 51.2%.

## 2026-12-03 · S1 workflow (tools + one LLM call, gpt-5.4-mini)

Run `2026-12-03T04-56-43Z-s1-ad9fa5`, all 30 cases, no failed cases, $0.73 total ($0.024/case), mean 13.6 s/case, ~19k input tokens/case, hybrid 10-K search (local). Summary: [runs/2026-12-03T04-56-43Z-s1-ad9fa5/summary.md](../runs/2026-12-03T04-56-43Z-s1-ad9fa5/summary.md).

**S0 vs S1** (as of this entry; superseded by the S0/S1/S2 table above after the 2026-12-03 "S&P 100" re-score):

| Metric | S0 run 1 | S0 run 2 | S1 | Target |
| --- | --- | --- | --- | --- |
| Profile-rule pass | 74.3% | 72.0% | 100% (147/147) | ≥ 90% |
| Invalid tickers | 0.7% | 2.1% | 0% | 0% |
| 10-K citation validity | 0% | 0% | 100% (457/457) | 100% |
| News citation validity | n/a | n/a | 98.7% (466/472) | 100% |
| Numeric-claim accuracy | 47.5% | 50.7% | 100% (742/742) | ≥ 95% |
| Portfolio fit | 100% | 100% | 100% | ≥ 90% |
| Gap flag / false flags | 91.7% / 5.6% | 100% / 5.6% | 100% / 0% | ≥ 90% / ≤ 10% |
| Gap reduction | 100% | 100% | 100% | ≥ 80% |
| Cost per case | $0.009 | $0.009 | $0.024 | reported |

### Cross-stock news citations

- **Tried:** each shortlisted stock's headlines are listed under that stock with their newsIds.
- **Broke:** 6 of 472 news citations (1.3%) point to a headline listed under another shortlisted stock, with the ticker prefix rewritten. In con-02, con-06, con-07 and con-10, ConocoPhillips' `COP-144086953` was cited as `CVX-144086953` or `XOM-144086953`; in agg-03, AbbVie headlines were cited as LLY. The model mixes up headlines between stocks in the same sector that sit near each other in the prompt.
- **Evidence:** run above, `newsCitations` with problem "headline not in news snapshot". In the step log, each id appears in the prompt under the other ticker.
- **Pivot:** none for S1, since this is a measured failure. A validator that drops citations outside the stock's own list would hide it, so it stays in the metric. S2/S3 get headlines per tool call (one ticker at a time), which should make it rarer; compare there.

### Numeric-claim extractor false positives (metric bug)

- **Tried:** extract beta / yield / growth numbers stated in rationales and compare them to the snapshot.
- **Broke:** 3 false "wrong number" findings in S1: "beta inside 0.8-1.2" (PANW, SBUX) was read as a claim of beta 0.8, and "beta, with the 10-K emphasizing…" (AMZN) was read as beta 10.
- **Evidence:** S1 run, numericClaims for bal-03, bal-06 and agg-09 (99.6% before the fix).
- **Pivot:** the extractor now skips ranges ("0.8-1.2"), form names ("10-K") and "inside/within", with tests. All runs were re-scored from their saved outputs with `pnpm rescore` (no model calls). S1 moves 99.6% → 100%, S0 run 2 moves 50.4% → 50.7%, and S0 run 1 is unchanged.

### Low pick diversity across cases

- **Observation:** S1 picked 44 distinct stocks over 147 picks. AMT appears 13 times, and CVX and VZ 7 times each. The fixed shortlist rule ranks the same few names first for similar portfolios (least-held sector first, then the profile's tie-breaker).
- **Pivot:** none; not a metric failure. It's worth noting in the write-up: S1's quality comes from code doing the screening, which also makes it repetitive. S2/S3 choose for themselves.

## 2026-12-03 · Sentiment accuracy (gpt-5.4-mini)

Run `2026-12-03T05-00-20Z-sentiment-6869f8`: **80.0% (24/30)**, exactly the ≥ 80% target. All 6 disagreements are one step from neutral (no positive ↔ negative flips). The model reads storm prep (DUK) and a cautious "too little room for error" piece (LIN) as negative where the hand label is neutral, and a merger-probe closure (NEE) as neutral where the hand label is positive. Measured per headline with the same instruction the systems get; S1–S3's generator model is the same, so this number covers S0–S2 and S3 needs a separate run with `--role subagent` if its sub-agent model differs.

## 2026-12-03 · Hybrid retrieval (BM25 + dense, Reciprocal Rank Fusion)

Run `2026-12-03T04-39-19Z-retrieval-255c86`, same frozen labels. Summary: [runs/2026-12-03T04-39-19Z-retrieval-255c86/summary.md](../runs/2026-12-03T04-39-19Z-retrieval-255c86/summary.md).

### Dense-only missed exact-term questions → hybrid fixes most

- **Tried:** BM25 keyword ranking over each company's chunk text (k1 1.2, b 0.75, standard defaults, not tuned on the labels), merged with the dense ranking by Reciprocal Rank Fusion (k 60). Each ranking runs 50 deep. Hand-written in src/filings/bm25.ts; it works the same with the local and Pinecone backends.
- **Result:** identical on both backends:

  | Metric | Dense | Hybrid | Target |
  | --- | --- | --- | --- |
  | Recall@5 | 76.7% (23/30) | 90.0% (27/30) | ≥ 0.8 |
  | Recall@1 | 53.3% | 60.0% | – |
  | MRR@5 | 0.65 | 0.712 | – |
  | Coverage@5 | 68.1% | 78.7% | – |

  Latency is unchanged (p50 ~230 ms local, ~280 ms Pinecone, mostly the query embedding). Hybrid fixed r05, r08, r18, r20 and r29, and moved five other questions from rank 2 to rank 1.
- **Pivot:** SEARCH_MODE=hybrid is now the default for searchFilings, so S1–S3 use it.

### Hybrid breaks an abbreviation match

- **Broke:** r21 (GE) was rank 1 with dense search and fell out of the top 5 with hybrid. The question says "remaining performance obligation"; the answering chunk only says "RPO". BM25 gets no credit for the abbreviation, so it promotes other GE chunks that share "GE", "Aerospace" and "2025".
- **Evidence:** run above, r21.
- **Pivot:** none yet. One question isn't enough to justify query expansion or synonym lists; noted as a known BM25 limitation.

### Still missed

- **Broke:** r27 (GS Asset & Wealth Management): both modes rank the segment fee tables above the narrative chunk that explains the change. r28 (PLTR) is the label gap found in the dense run: the unlabelled chunk PLTR-1A-0131 is rank 1 in both modes. Counting it would give hybrid 28/30, but the official number stays on the frozen labels.
- **Evidence:** run above.
- **Pivot:** none planned; reranking would be the next step if S1–S3 citation quality shows retrieval as the bottleneck.

## 2026-12-03 · First Recall@5 run (dense-only)

Run `2026-12-03T04-24-00Z-retrieval-9d0cbd`, 30 reviewed questions frozen in commit fd3793a before the run. Summary: [runs/2026-12-03T04-24-00Z-retrieval-9d0cbd/summary.md](../runs/2026-12-03T04-24-00Z-retrieval-9d0cbd/summary.md).

### Recall@5 below target

- **Tried:** dense-only search (text-embedding-3-small, cosine), scoped to one company, top 5, no section filter, as the design doc starts.
- **Broke:** results on both backends:

  | Metric | Local | Pinecone | Target |
  | --- | --- | --- | --- |
  | Recall@5 | 76.7% (23/30) | 76.7% (23/30), same ranking | ≥ 0.8 |
  | Recall@1 | 53.3% | 53.3% | – |
  | MRR@5 | 0.65 | 0.65 | – |
  | Coverage@5 | 68.1% (32/47) | 68.1% (32/47) | – |
  | p50 latency | 263 ms | 343 ms | – |

  Misses: r05, r08, r18, r20, r27, r28, r29. Four of them (r08 USB net interest margin, r18 AWS infrastructure investment, r20 Hess production, r27 GS AWM revenues) are exact-term questions where dense search preferred overview or table chunks over the chunk naming the term.
- **Evidence:** cases.jsonl of the run (local only).
- **Pivot:** the design doc's own trigger ("hybrid search or reranking is added only if retrieval evaluation shows misses") is met; next is hybrid lexical + dense retrieval, scored on the same frozen labels.

### Label gaps found after the run

- **Broke:** for r28 (PLTR) the top hit, PLTR-1A-0131 ("Many of our contracts, including our government contracts, contain termination for convenience provisions"), answers the question but is not labelled. The drafting keyword search returned 52 candidates and only the first few were read. r05 (XOM) has a similar borderline case: XOM-7-0022, on the Upstream development pipeline.
- **Evidence:** run above, r28 and r05 rank 1.
- **Pivot:** the frozen labels stay as they are for this run's number. Any label correction is a separate, disclosed change, decided by the author, and every later run is reported against both label versions.

## 2026-12-02 · 10-K ingestion (Increment 3)

Corpus: latest 10-K filed on or before 2026-11-25 for all 100 universe tickers → 10,566 chunks (Items 1A + 7), embedded with text-embedding-3-small (3.39M tokens, $0.068). The same vectors are in Pinecone index `cohort`. Final extraction methods: 178 sections by "Item" heading, 15 by title fallback, 7 from the annual-report exhibit. See `data/filings/manifest.json`.

### SEC maps XOM to a company with no 10-K

- **Tried:** look up each ticker's CIK in SEC's ticker file, then take its latest 10-K.
- **Broke:** XOM came back with no 10-K. SEC now maps the XOM ticker to the newly formed ExxonMobil Holdings Corp (CIK 2115436), which has not filed one yet. The FY2025 10-K (filed 2026-02-18) is under Exxon Mobil Corp, CIK 34088.
- **Evidence:** first download run: "no 10-K for XOM filed on or before 2026-11-25".
- **Pivot:** a documented CIK override (`CIK_OVERRIDES` in src/filings/edgar.ts).

### Sections incorporated by reference

- **Tried:** extract Items 1A and 7 from each 10-K's own document.
- **Broke:** BNY, IBM, USB and WFC say "refer to the Annual Report" instead: Item 7 for all four, and Item 1A for BNY, USB and WFC. That is 7 sections with only a cross-reference.
- **Evidence:** extract stage flagged them as "incorporated by reference" (for example IBM: "Refer to pages 6 through 38 of IBM's 2025 Annual Report").
- **Pivot:** the download stage also fetches the filing's EX-13 exhibit (the annual report), and extraction takes those sections from it. The annual reports also use their own MD&A titles ("Management Discussion" at IBM, "Financial Review" at Wells Fargo), so they get extra title patterns.

### Non-standard 10-K layouts

- **Tried:** find "Item 1A" / "Item 7" headings and keep the longest span (to skip the table of contents).
- **Broke:** 15 sections use other layouts. Some print the section title as a running page header ("Risk Factors 37" on every page). Some reorder the sections (Intel puts MD&A before Risk Factors). Some keep MD&A in the financial section (Chevron, Exxon). The first title-based fallback ran to the end of the document for Intel and Morgan Stanley (~500k chars for both sections) and kept a 2-chunk stub for McDonald's.
- **Evidence:** extract runs during ingestion. Spot checks showed wrong starts and ends (JPM's MD&A started mid-section at a running header; Exxon's and Chevron's ran through the financial statements to the signatures).
- **Pivot:** the fallback now ends a section at the next DIFFERENT standard 10-K section title, ignoring repeats of its own title. It takes the first heading whose span is at least 3,000 chars rather than the longest span. It also stops at the auditor's report, financial statements and signatures. Two bugs were found and fixed along the way:
  - a missing case-insensitive flag on the "Risk Factors" end pattern;
  - an end pattern ("Consolidated balance sheets…") that also matched an MD&A subsection.

  Final check: all 100 companies have both sections, medians of 49 (1A) and 39 (7) chunks.

### Headings cut off from their paragraphs

- **Tried:** pack paragraphs into ~500-token chunks.
- **Broke:** 49 chunks were under 60 tokens. Most were a risk-factor heading sentence left on its own when the next paragraph didn't fit.
- **Evidence:** chunk statistics after the first full extract.
- **Pivot:** a chunk under 120 tokens always takes the next paragraph too. That left 9 chunks under 60 tokens, all section endings.

## 2026-12-02 · S0 re-run with Langfuse tracing (same model, prompt and data)

Run `2026-12-02T22-50-47Z-s0-b23100`, all 30 cases, no failed cases, $0.26 total. All 30 traces and 222 metric scores reached Langfuse (session = run id). Summary: [runs/2026-12-02T22-50-47Z-s0-b23100/summary.md](../runs/2026-12-02T22-50-47Z-s0-b23100/summary.md).

### Same input, different picks

- **Tried:** S0 re-run unchanged, so the cases would be traced.
- **Broke:** the picks changed a lot between the two runs. Mean pick overlap per case (Jaccard) is 0.42, and only 1 of 30 cases got the same picks. Headline rates moved less:

  | Metric | First run | Re-run |
  | --- | --- | --- |
  | Profile-rule pass | 74.3% | 72.0% |
  | Invalid tickers | 0.7% | 2.1% |
  | Numeric accuracy | 47.5% | 50.4% (50.7% after the 2026-12-03 extractor fix) |
  | Gap flag | 91.7% | 100% |

  The balanced weakness held in both runs (18/49, then 17/48). agg-10 was missed in the first run and flagged in the re-run; con-06 was falsely flagged both times.
- **Evidence:** both runs' results.jsonl.
- **Pivot:** report S0 as a range, not one number. Run-to-run variance is a design-doc metric, so the 10-case × 3 variance runs (Dec 8) cover every system, S0 included. The first run stays the baseline of record because it was run first.

### More invented tickers

- **Broke:** the re-run picked 3 tickers outside the frozen S&P 100: DOW (con-10), HON (bal-04) and NKE (bal-05). The first run picked only HON. All three are plausible former or near-members, which is exactly the closed-book failure.
- **Evidence:** re-run, invalid-ticker rate 2.1% (3/143).
- **Pivot:** none for S0. In S1–S3 the validator and `screenUniverse` keep picks inside the snapshot.

## 2026-12-02 · S0 closed-book baseline (gpt-5.4-mini, low reasoning effort)

Run `2026-12-02T22-26-31Z-s0-6e7a51`, all 30 cases, no failed cases, $0.26 total ($0.0088/case), mean 7.9 s/case. Summary: [runs/2026-12-02T22-26-31Z-s0-6e7a51/summary.md](../runs/2026-12-02T22-26-31Z-s0-6e7a51/summary.md).

### Remembered numbers don't match the snapshot

- **Tried:** S0 answers from the model's own knowledge, filling key metrics only when confident.
- **Broke:** numeric-claim accuracy is 47.5% (173/364). Sector labels are right (137/143) but betas almost never match (6/152), and dividend yields match about half the time (29/62). The model quotes typical published betas (XOM 0.56–1.0, T 0.65–0.7 across cases), while the frozen Finnhub snapshot has XOM 0.23 and T 0.23.
- **Evidence:** run above, `numericClaims` in results.jsonl.
- **Pivot:** none for S0, which is the floor. This is the gap `getFundamentals` must close in S1–S3: every number has to come from the snapshot, not from memory.

### Balanced picks fail the beta band

- **Tried:** S0 picks "balanced-looking" large caps.
- **Broke:** profile-rule pass rate is 74.3% overall, but only 18/49 on balanced cases (31 fails), against 3 fails each for conservative and aggressive. On Finnhub's betas, many familiar mid-risk names sit outside 0.8–1.2: MA, V, COST, ORCL and GOOGL in bal-02 and bal-04, and every pick in bal-09 and bal-10.
- **Evidence:** run above, per-case table.
- **Pivot:** none for S0. It shows why S1's code filter (`screenUniverse`) matters most for the balanced profile.

### Gap judged from guessed betas

- **Tried:** S0 estimates the holdings' weighted beta itself.
- **Broke:** it missed agg-10, a mismatch (snapshot beta 0.71 against a ≥ 1.1 band), with the estimate "roughly 1.15". It also flagged con-06, which fits (0.79 against ≤ 0.9), as "slightly above 0.9". Gap-flag rate is 91.7% (11/12) and false flags 5.6% (1/18), both inside target, but the two errors come from the same guessed numbers.
- **Evidence:** run above, `profileGap.explanation` for agg-10 and con-06.
- **Pivot:** S1–S3 get `getExposure`, so the gap is computed in code and the model only explains it.

### Invalid ticker from an outdated universe

- **Tried:** closed-book ticker choice.
- **Broke:** S0 picked HON in bal-10. Honeywell is not in the S&P 100 list frozen on 2026-11-25, so the invalid-ticker rate is 0.7% (1/144) against a 0% target.
- **Evidence:** run above, bal-10.
- **Pivot:** none for S0. Later systems choose only from `screenUniverse` results, and the validator rejects tickers outside the snapshot.

### Citations are 0% valid by design

- **Tried:** S0 has no filing index, so it is told to cite chunkId "unavailable" rather than invent IDs.
- **Broke:** citation validity is 0% (0/144). This is expected, since no 10-K index exists yet (0 chunks).
- **Evidence:** run above. The summary records "10-K chunks indexed: 0".
- **Pivot:** the 10-K index comes in Increment 3. The S0 score is not re-run against it, because S0 never sees chunks.

### Metric bug found on a 2-case trial: "Healthcare" vs "Health Care"

- **Tried:** sector claims were compared as exact strings (lower-cased).
- **Broke:** a 2-case trial run before the baseline scored "Healthcare" against the snapshot's "Health Care" as a wrong claim. That is a spelling difference, not a factual error.
- **Evidence:** trial run on con-01 and bal-09 (deleted after the fix). Three of the four con-01 sector claims were marked wrong.
- **Pivot:** sectors are now compared on letters only (`sameSector`, with a test), before the baseline ran. Numeric tolerances were fixed at the same time and are unchanged since: beta ±0.05, yield ±0.15 pp, growth ±1 pp, FCF ±5%.

# S3 orchestrator + sub-agents (gpt-5.4 + gpt-5.4-mini): 2026-12-04T22-09-33Z-s3-7e5d5a

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566 · 10-K search: local/hybrid
Cases: 10 × 3 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 150

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 100.0% (150/150) | ≥ 90% |
|   on mismatched cases | 100.0% (90/90) | ≥ 90% |
| Invalid-ticker rate | 0.0% (0/150) | 0% |
| Citation validity (10-K) | 100.0% (454/454) | 100% |
| News citation validity | 99.6% (522/524) | 100% |
| Numeric-claim accuracy | 100.0% (752/752) | ≥ 95% |
| Portfolio-fit pass rate | 100.0% (30/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (18/18) | ≥ 90% |
| False gap flags (matched) | 0.0% (0/12) | ≤ 10% |
| Gap-reduction rate (mismatched) | 100.0% (18/18) | ≥ 80% |
| Cost | $3.8505 total, $0.1283/case · 1500234 in / 266234 out tokens | reported |
| Latency | mean 82.2 s, p50 82.2 s, p95 90.5 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-01#0 | IBM, AMT, HD, RTX, UNP | – | – | pass | no (no) | 0.24 → 0.36 |
| con-01#1 | LMT, ABBV, MRK, T, RTX | – | – | pass | no (no) | 0.24 → 0.23 |
| con-01#2 | T, ABBV, IBM, AMT, RTX | – | – | pass | no (no) | 0.24 → 0.29 |
| con-03#0 | VZ, UNP, HD, AMT, BMY | – | – | pass | no (no) | 0.52 → 0.54 |
| con-03#1 | LMT, VZ, MCD, IBM, SO | – | – | pass | no (no) | 0.52 → 0.48 |
| con-03#2 | LMT, VZ, PEP, RTX, IBM | – | – | pass | no (no) | 0.52 → 0.47 |
| con-07#0 | LMT, ABBV, KO, VZ, DUK | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-07#1 | LMT, ABBV, KO, SO, XOM | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-07#2 | LMT, KO, VZ, SO, ABBV | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-09#0 | VZ, DUK, IBM, ABBV, AMT | – | – | pass | yes (yes) | 1.09 → 0.93 |
| con-09#1 | LMT, ABBV, VZ, XOM, DUK | – | – | pass | yes (yes) | 1.09 → 0.87 |
| con-09#2 | LMT, VZ, XOM, SO, IBM | – | – | pass | yes (yes) | 1.09 → 0.90 |
| bal-02#0 | BKNG, COST, TMO, DE, AMT | – | – | pass | no (no) | 1.00 → 0.98 |
| bal-02#1 | COST, TMO, AMT, AXP, BKNG | – | – | pass | no (no) | 1.00 → 0.99 |
| bal-02#2 | COST, AMT, TMO, UPS, AXP | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-07#0 | AMT, UNP, HD, WFC, CSCO | – | – | pass | yes (yes) | 0.24 → 0.40 |
| bal-07#1 | ACN, WFC, SBUX, DE, AMT | – | – | pass | yes (yes) | 0.24 → 0.41 |
| bal-07#2 | COF, MSFT, BKNG, UNP, AMT | – | – | pass | yes (yes) | 0.24 → 0.43 |
| bal-09#0 | COST, AMT, TMO, UNP, HD | – | – | pass | yes (yes) | 2.18 → 1.84 |
| bal-09#1 | COST, AMT, TMO, UNP, HD | – | – | pass | yes (yes) | 2.18 → 1.84 |
| bal-09#2 | COST, AMT, TMO, UNP, WFC | – | – | pass | yes (yes) | 2.18 → 1.84 |
| agg-01#0 | COF, BLK, ISRG, UBER, BKNG | – | – | pass | no (no) | 1.92 → 1.75 |
| agg-01#1 | GOOGL, COF, CVX, LLY, CAT | – | – | pass | no (no) | 1.92 → 1.68 |
| agg-01#2 | CAT, ISRG, BLK, GE, MS | – | – | pass | no (no) | 1.92 → 1.79 |
| agg-07#0 | NVDA, COF, META, CAT, ISRG | – | – | pass | yes (yes) | 0.24 → 0.57 |
| agg-07#1 | NVDA, AMZN, BLK, CAT, ISRG | – | – | pass | yes (yes) | 0.24 → 0.60 |
| agg-07#2 | AMD, AMZN, CAT, BLK, NFLX | – | – | pass | yes (yes) | 0.24 → 0.62 |
| agg-09#0 | NVDA, META, CAT, AMZN, MS | – | – | pass | yes (yes) | 0.41 → 0.71 |
| agg-09#1 | NVDA, GE, NFLX, GS, BKNG | – | – | pass | yes (yes) | 0.41 → 0.70 |
| agg-09#2 | NVDA, MU, META, CAT, COF | – | – | pass | yes (yes) | 0.41 → 0.76 |

## Variance

| Case | Pick stability (Jaccard) | Rule pass by rep | Gap flag by rep |
| --- | --- | --- | --- |
| con-01 | 0.323 | 1 / 1 / 1 | n / n / n |
| con-03 | 0.217 | 1 / 1 / 1 | n / n / n |
| con-07 | 0.587 | 1 / 1 / 1 | y / y / y |
| con-09 | 0.369 | 1 / 1 / 1 | y / y / y |
| bal-02 | 0.587 | 1 / 1 / 1 | n / n / n |
| bal-07 | 0.204 | 1 / 1 / 1 | y / y / y |
| bal-09 | 0.778 | 1 / 1 / 1 | y / y / y |
| agg-01 | 0.157 | 1 / 1 / 1 | n / n / n |
| agg-07 | 0.323 | 1 / 1 / 1 | y / y / y |
| agg-09 | 0.217 | 1 / 1 / 1 | y / y / y |

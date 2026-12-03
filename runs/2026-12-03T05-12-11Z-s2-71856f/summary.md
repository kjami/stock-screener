# S2 ReAct agent (gpt-5.4-mini): 2026-12-03T05-12-11Z-s2-71856f

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566 · 10-K search: local/hybrid
Cases: 30 × 1 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 137

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 100.0% (137/137) | ≥ 90% |
|   on mismatched cases | 100.0% (55/55) | ≥ 90% |
| Invalid-ticker rate | 0.0% (0/137) | 0% |
| Citation validity (10-K) | 100.0% (365/365) | 100% |
| News citation validity | 99.4% (328/330) | 100% |
| Numeric-claim accuracy | 99.9% (692/693) | ≥ 95% |
| Portfolio-fit pass rate | 96.7% (29/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (12/12) | ≥ 90% |
| False gap flags (matched) | 0.0% (0/18) | ≤ 10% |
| Gap-reduction rate (mismatched) | 91.7% (11/12) | ≥ 80% |
| Cost | $1.2912 total, $0.0430/case · 1123347 in / 99718 out tokens | reported |
| Latency | mean 26.8 s, p50 24.6 s, p95 38.5 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-01 | ABBV, LMT, T | – | – | pass | no (no) | 0.24 → 0.23 |
| con-03 | VZ, PFE, DUK, UPS | – | – | pass | no (no) | 0.52 → 0.50 |
| con-02 | VZ, PEP, DUK, RTX, XOM | – | – | pass | no (no) | 0.20 → 0.22 |
| con-04 | T, PFE, BMY, AMGN, UPS | – | – | pass | no (no) | 0.23 → 0.27 |
| con-06 | VZ, T, PFE, JNJ | – | – | pass | no (no) | 0.79 → 0.68 |
| con-05 | IBM, UPS, AMT, HD, MDLZ | – | – | pass | no (no) | 0.31 → 0.41 |
| con-08 | LMT, ABBV, KO, PEP, XOM | – | – | pass | yes (yes) | 1.21 → 0.96 |
| con-07 | LMT, ABBV, BMY, MRK, KO | – | – | pass | yes (yes) | 1.48 → 1.15 |
| bal-01 | CSCO, AXP, UNP, TMO, COST | – | – | pass | no (no) | 0.99 → 0.97 |
| con-10 | MO, VZ, T, ABBV, PFE | – | – | pass | yes (yes) | 1.31 → 1.05 |
| bal-02 | WFC, COST, TMO, UPS, DE | – | – | pass | no (no) | 1.00 → 0.97 |
| con-09 | LMT, ABBV, PEP, T, VZ | – | – | pass | yes (yes) | 1.09 → 0.87 |
| bal-03 | TMO, CSCO, HD | – | – | pass | no (no) | 0.93 → 0.92 |
| bal-05 | COST, TMO, UNP, CSCO, AXP | – | – | pass | no (no) | 0.94 → 0.93 |
| bal-06 | COST, UNP, HD, ACN | – | – | pass | no (no) | 1.02 → 1.00 |
| bal-04 | PANW, COF, BKNG, DE, AMT | – | – | pass | no (no) | 0.93 → 0.95 |
| bal-07 | COF, AXP, JPM, AAPL, MSFT | – | – | pass | yes (yes) | 0.24 → 0.45 |
| bal-08 | COF, AXP, AAPL, MSFT, BKNG | – | – | pass | yes (yes) | 0.22 → 0.44 |
| bal-09 | JPM, HD, TMO, UNP, COST | – | – | pass | yes (yes) | 2.18 → 1.85 |
| bal-10 | COST, AMT, TMO, UNP, HD | – | – | pass | yes (yes) | 1.45 → 1.30 |
| agg-01 | GOOGL, COF, BLK, ISRG | – | – | pass | no (no) | 1.92 → 1.79 |
| agg-02 | TSLA, CAT, NFLX, AMZN, BLK | – | – | pass | no (no) | 2.16 → 2.01 |
| agg-03 | NVDA, AVGO, AMD, ORCL, COF | – | – | pass | no (no) | 1.41 → 1.53 |
| agg-04 | BLK, ISRG, BA, DIS, GM | – | – | pass | no (no) | 1.65 → 1.58 |
| agg-06 | NVDA, META, GOOGL, ORCL, ISRG | – | – | pass | no (no) | 1.40 → 1.46 |
| agg-07 | (none) | – | – | FAIL | yes (yes) | 0.24 → – |
| agg-05 | GE, AMZN, NFLX, META, BKNG | – | – | pass | no (no) | 1.26 → 1.30 |
| agg-08 | SNDK, AMD, CAT, NFLX, AMZN | – | – | pass | yes (yes) | 0.84 → 1.19 |
| agg-10 | AMD, MU, INTC, LRCX, ORCL | – | – | pass | yes (yes) | 0.71 → 1.11 |
| agg-09 | SNDK, MU, NVDA, AMD, INTC | – | – | pass | yes (yes) | 0.41 → 0.99 |

Re-scored 2026-12-03T05:36:02.662Z: numeric-claim extractor: a number followed by % is never a beta claim

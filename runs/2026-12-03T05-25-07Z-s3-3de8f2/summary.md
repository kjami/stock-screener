# S3 orchestrator + sub-agents (gpt-5.4 + gpt-5.4-mini): 2026-12-03T05-25-07Z-s3-3de8f2

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566 · 10-K search: local/hybrid
Cases: 30 × 1 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 149

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 100.0% (149/149) | ≥ 90% |
|   on mismatched cases | 100.0% (60/60) | ≥ 90% |
| Invalid-ticker rate | 0.0% (0/149) | 0% |
| Citation validity (10-K) | 100.0% (475/475) | 100% |
| News citation validity | 100.0% (543/543) | 100% |
| Numeric-claim accuracy | 100.0% (750/750) | ≥ 95% |
| Portfolio-fit pass rate | 100.0% (30/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (12/12) | ≥ 90% |
| False gap flags (matched) | 0.0% (0/18) | ≤ 10% |
| Gap-reduction rate (mismatched) | 100.0% (12/12) | ≥ 80% |
| Cost | $4.0171 total, $0.1339/case · 1648811 in / 272083 out tokens | reported |
| Latency | mean 73.8 s, p50 72.0 s, p95 87.7 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-03 | VZ, RTX, UNP, LOW, AMT | – | – | pass | no (no) | 0.52 → 0.54 |
| con-04 | LMT, ABBV, T, XOM, DUK | – | – | pass | no (no) | 0.23 → 0.22 |
| con-02 | VZ, XOM, SO, PEP, IBM | – | – | pass | no (no) | 0.20 → 0.24 |
| con-01 | T, PFE, ABBV, IBM, AMT | – | – | pass | no (no) | 0.24 → 0.29 |
| con-05 | ABBV, RTX, IBM, PFE, COP | – | – | pass | no (no) | 0.31 → 0.32 |
| con-06 | ABBV, XOM, DUK, VZ, AMT | – | – | pass | no (no) | 0.79 → 0.68 |
| con-08 | LMT, ABBV, KO, VZ, COP | – | – | pass | yes (yes) | 1.21 → 0.96 |
| con-07 | ABBV, DUK, KO, PM, UNP | – | – | pass | yes (yes) | 1.48 → 1.20 |
| con-09 | LMT, VZ, XOM, AMGN, IBM | – | – | pass | yes (yes) | 1.09 → 0.91 |
| bal-01 | COST, AMT, TMO, AXP, UNP | – | – | pass | no (no) | 0.99 → 0.96 |
| con-10 | ABBV, DUK, KO, IBM, XOM | – | – | pass | yes (yes) | 1.31 → 1.07 |
| bal-02 | COST, AMT, TMO, UPS, SBUX | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-03 | AMT, TMO, HD, UPS, CSCO | – | – | pass | no (no) | 0.93 → 0.92 |
| bal-04 | AMT, BKNG, DE, INTU, USB | – | – | pass | no (no) | 0.93 → 0.94 |
| bal-05 | MSFT, TMO, AMT, AXP, UNP | – | – | pass | no (no) | 0.94 → 0.94 |
| bal-06 | AMT, UNP, HD, WFC, AXP | – | – | pass | no (no) | 1.02 → 1.00 |
| bal-07 | COF, MSFT, BKNG, AXP, UNP | – | – | pass | yes (yes) | 0.24 → 0.44 |
| bal-09 | COST, AMT, TMO, UNP, WFC | – | – | pass | yes (yes) | 2.18 → 1.84 |
| bal-08 | COF, BKNG, AXP, MSFT, AAPL | – | – | pass | yes (yes) | 0.22 → 0.44 |
| bal-10 | COST, AMT, TMO, HD, CSCO | – | – | pass | yes (yes) | 1.45 → 1.30 |
| agg-01 | COF, ISRG, CAT, BKNG | – | – | pass | no (no) | 1.92 → 1.80 |
| agg-03 | AMD, BLK, BKNG, COST, ABBV | – | – | pass | no (no) | 1.41 → 1.36 |
| agg-02 | META, ISRG, CAT, COF, AMZN | – | – | pass | no (no) | 2.16 → 1.97 |
| agg-04 | ISRG, BA, GEV, BKNG, BLK | – | – | pass | no (no) | 1.65 → 1.56 |
| agg-05 | META, ISRG, BKNG, LLY, NFLX | – | – | pass | no (no) | 1.26 → 1.24 |
| agg-06 | META, ISRG, BKNG, NVDA, AVGO | – | – | pass | no (no) | 1.40 → 1.44 |
| agg-07 | AMD, AMZN, CAT, BLK, NFLX | – | – | pass | yes (yes) | 0.24 → 0.62 |
| agg-08 | NVDA, META, CAT, AMZN, COF | – | – | pass | yes (yes) | 0.84 → 1.03 |
| agg-09 | AMD, AMZN, NFLX, CAT, AVGO | – | – | pass | yes (yes) | 0.41 → 0.75 |
| agg-10 | MU, AMD, META, CAT, AVGO | – | – | pass | yes (yes) | 0.71 → 1.01 |

Re-scored 2026-12-03T05:36:02.677Z: numeric-claim extractor: a number followed by % is never a beta claim

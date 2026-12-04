# S2 ReAct agent (gpt-5.4-mini): 2026-12-04T22-09-33Z-s2-a8e8af

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566 · 10-K search: local/hybrid
Cases: 10 × 3 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 135

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 100.0% (135/135) | ≥ 90% |
|   on mismatched cases | 100.0% (83/83) | ≥ 90% |
| Invalid-ticker rate | 0.0% (0/135) | 0% |
| Citation validity (10-K) | 100.0% (316/316) | 100% |
| News citation validity | 99.7% (291/292) | 100% |
| Numeric-claim accuracy | 99.7% (675/677) | ≥ 95% |
| Portfolio-fit pass rate | 96.7% (29/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (18/18) | ≥ 90% |
| False gap flags (matched) | 0.0% (0/12) | ≤ 10% |
| Gap-reduction rate (mismatched) | 94.4% (17/18) | ≥ 80% |
| Cost | $1.1248 total, $0.0375/case · 937770 in / 93654 out tokens | reported |
| Latency | mean 26.2 s, p50 24.0 s, p95 36.5 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-01#0 | PFE, BMY, MRK, AMGN, NEE | – | – | pass | no (no) | 0.24 → 0.26 |
| con-01#1 | ABBV, MRK, T, COP, LMT | – | – | pass | no (no) | 0.24 → 0.22 |
| con-01#2 | AMGN, NEE, IBM, LMT, PFE | – | – | pass | no (no) | 0.24 → 0.29 |
| con-03#0 | ABBV, LMT, VZ, CVX | – | – | pass | no (no) | 0.52 → 0.47 |
| con-03#1 | VZ, T, MO, PFE | – | – | pass | no (no) | 0.52 → 0.48 |
| con-03#2 | VZ, T, UPS, AMT | – | – | pass | no (no) | 0.52 → 0.53 |
| con-07#0 | LMT, ABBV, KO, VZ, XOM | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-07#1 | LMT, ABBV, BMY, MRK, KO | – | – | pass | yes (yes) | 1.48 → 1.15 |
| con-07#2 | MO, VZ, PM, PFE, BMY | – | – | pass | yes (yes) | 1.48 → 1.19 |
| con-09#0 | LMT, ABBV, BMY, MRK, VZ | – | – | pass | yes (yes) | 1.09 → 0.86 |
| con-09#1 | BMY, PFE, VZ, T, PM | – | – | pass | yes (yes) | 1.09 → 0.88 |
| con-09#2 | VZ, T, MO, PM, PFE | – | – | pass | yes (yes) | 1.09 → 0.90 |
| bal-02#0 | COF, COST, TMO, DE, AMT | – | – | pass | no (no) | 1.00 → 0.98 |
| bal-02#1 | COST, UPS, AXP, TMO | – | – | pass | no (no) | 1.00 → 0.98 |
| bal-02#2 | COST, AMT, TMO, UPS | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-07#0 | C, COF, BKNG, AXP, MSFT | – | – | pass | yes (yes) | 0.24 → 0.46 |
| bal-07#1 | C, COF, BKNG, AXP, JPM | – | – | pass | yes (yes) | 0.24 → 0.46 |
| bal-07#2 | MSFT, JPM, HD, BKNG, UNP | – | – | pass | yes (yes) | 0.24 → 0.43 |
| bal-09#0 | COST, AMT, TMO | – | – | pass | yes (yes) | 2.18 → 1.97 |
| bal-09#1 | COST, TMO, UNP, JPM, AMT | – | – | pass | yes (yes) | 2.18 → 1.85 |
| bal-09#2 | JPM, UNP, UPS, COST, TMO | – | – | pass | yes (yes) | 2.18 → 1.85 |
| agg-01#0 | CAT, GOOGL, BKNG, MS | – | – | pass | no (no) | 1.92 → 1.80 |
| agg-01#1 | GOOGL, BLK, ISRG, CAT, CVX | – | – | pass | no (no) | 1.92 → 1.75 |
| agg-01#2 | GOOGL, BKNG, DIS | – | – | pass | no (no) | 1.92 → 1.81 |
| agg-07#0 | SNDK, AMD, MU, INTC, NVDA | – | – | pass | yes (yes) | 0.24 → 0.86 |
| agg-07#1 | SNDK, AMD, MU, INTC, NVDA | – | – | pass | yes (yes) | 0.24 → 0.86 |
| agg-07#2 | AMD, NVDA, SNDK, MU, PLTR | – | – | pass | yes (yes) | 0.24 → 0.83 |
| agg-09#0 | (none) | – | – | FAIL | yes (yes) | 0.41 → – |
| agg-09#1 | SNDK, AMD, MU, NVDA, ORCL | – | – | pass | yes (yes) | 0.41 → 0.96 |
| agg-09#2 | SNDK, AMD, MU, INTC, NVDA | – | – | pass | yes (yes) | 0.41 → 0.99 |

## Variance

| Case | Pick stability (Jaccard) | Rule pass by rep | Gap flag by rep |
| --- | --- | --- | --- |
| con-01 | 0.217 | 1 / 1 / 1 | n / n / n |
| con-03 | 0.206 | 1 / 1 / 1 | n / n / n |
| con-07 | 0.217 | 1 / 1 / 1 | y / y / y |
| con-09 | 0.343 | 1 / 1 / 1 | y / y / y |
| bal-02 | 0.462 | 1 / 1 / 1 | n / n / n |
| bal-07 | 0.389 | 1 / 1 / 1 | y / y / y |
| bal-09 | 0.533 | 1 / 1 / 1 | y / y / y |
| agg-01 | 0.276 | 1 / 1 / 1 | n / n / n |
| agg-07 | 0.778 | 1 / 1 / 1 | y / y / y |
| agg-09 | 0.222 | – / 1 / 1 | y / y / y |

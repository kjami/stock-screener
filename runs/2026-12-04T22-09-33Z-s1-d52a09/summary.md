# S1 workflow (gpt-5.4-mini): 2026-12-04T22-09-33Z-s1-d52a09

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566 · 10-K search: local/hybrid
Cases: 10 × 3 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 149

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 100.0% (149/149) | ≥ 90% |
|   on mismatched cases | 100.0% (89/89) | ≥ 90% |
| Invalid-ticker rate | 0.0% (0/149) | 0% |
| Citation validity (10-K) | 100.0% (448/448) | 100% |
| News citation validity | 99.6% (441/443) | 100% |
| Numeric-claim accuracy | 100.0% (747/747) | ≥ 95% |
| Portfolio-fit pass rate | 100.0% (30/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (18/18) | ≥ 90% |
| False gap flags (matched) | 0.0% (0/12) | ≤ 10% |
| Gap-reduction rate (mismatched) | 100.0% (18/18) | ≥ 80% |
| Cost | $0.7321 total, $0.0244/case · 569517 in / 67760 out tokens | reported |
| Latency | mean 14.4 s, p50 14.4 s, p95 16.3 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-01#0 | IBM, UPS, AMT, RTX, PFE | – | – | pass | no (no) | 0.24 → 0.33 |
| con-01#1 | IBM, UPS, AMT, RTX, PFE | – | – | pass | no (no) | 0.24 → 0.33 |
| con-01#2 | IBM, UPS, AMT, RTX, PFE | – | – | pass | no (no) | 0.24 → 0.33 |
| con-03#0 | VZ, UPS, AMT, RTX, HD | – | – | pass | no (no) | 0.52 → 0.55 |
| con-03#1 | VZ, UPS, AMT, RTX, HD | – | – | pass | no (no) | 0.52 → 0.55 |
| con-03#2 | VZ, UPS, AMT, RTX, DUK | – | – | pass | no (no) | 0.52 → 0.52 |
| con-07#0 | LMT, ABBV, KO, VZ, XOM | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-07#1 | LMT, KO, VZ, ABBV, XOM | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-07#2 | LMT, KO, VZ, XOM, DUK | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-09#0 | LMT, ABBV, VZ, XOM, PEP | – | – | pass | yes (yes) | 1.09 → 0.87 |
| con-09#1 | LMT, ABBV, VZ, XOM, PEP | – | – | pass | yes (yes) | 1.09 → 0.87 |
| con-09#2 | LMT, ABBV, VZ, XOM, PEP | – | – | pass | yes (yes) | 1.09 → 0.87 |
| bal-02#0 | TMO, AMT, COST, USB, DE | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-02#1 | TMO, AMT, COST, USB, MMM | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-02#2 | TMO, AMT, COST, USB, DE | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-07#0 | C, BKNG, MSFT, DE, TMO | – | – | pass | yes (yes) | 0.24 → 0.43 |
| bal-07#1 | C, COF, BKNG, MSFT, MMM | – | – | pass | yes (yes) | 0.24 → 0.45 |
| bal-07#2 | C, COF, BKNG, MSFT, AAPL | – | – | pass | yes (yes) | 0.24 → 0.46 |
| bal-09#0 | COST, AMT, TMO, UNP, USB | – | – | pass | yes (yes) | 2.18 → 1.85 |
| bal-09#1 | COST, TMO, UNP, UPS, WFC | – | – | pass | yes (yes) | 2.18 → 1.85 |
| bal-09#2 | COST, TMO, UNP, WFC, UPS | – | – | pass | yes (yes) | 2.18 → 1.85 |
| agg-01#0 | COF, CVX, ISRG, CAT, GOOGL | – | – | pass | no (no) | 1.92 → 1.73 |
| agg-01#1 | COF, GOOGL, GE, XOM, COST | – | – | pass | no (no) | 1.92 → 1.68 |
| agg-01#2 | COF, BLK, CAT, ISRG, XOM | – | – | pass | no (no) | 1.92 → 1.73 |
| agg-07#0 | SNDK, CAT, ISRG, BLK, AMZN | – | – | pass | yes (yes) | 0.24 → 0.66 |
| agg-07#1 | SNDK, AMD, CAT, NFLX, ISRG | – | – | pass | yes (yes) | 0.24 → 0.73 |
| agg-07#2 | SNDK, AMD, CAT, GE, AMZN | – | – | pass | yes (yes) | 0.24 → 0.72 |
| agg-09#0 | SNDK, AMD, CAT, NFLX, AMZN | – | – | pass | yes (yes) | 0.41 → 0.86 |
| agg-09#1 | SNDK, AMD, CAT, GE | – | – | pass | yes (yes) | 0.41 → 0.79 |
| agg-09#2 | SNDK, CAT, NFLX, BLK, AMZN | – | – | pass | yes (yes) | 0.41 → 0.80 |

## Variance

| Case | Pick stability (Jaccard) | Rule pass by rep | Gap flag by rep |
| --- | --- | --- | --- |
| con-01 | 1 | 1 / 1 / 1 | n / n / n |
| con-03 | 0.778 | 1 / 1 / 1 | n / n / n |
| con-07 | 0.778 | 1 / 1 / 1 | y / y / y |
| con-09 | 1 | 1 / 1 / 1 | y / y / y |
| bal-02 | 0.778 | 1 / 1 / 1 | n / n / n |
| bal-07 | 0.508 | 1 / 1 / 1 | y / y / y |
| bal-09 | 0.619 | 1 / 1 / 1 | y / y / y |
| agg-01 | 0.31 | 1 / 1 / 1 | n / n / n |
| agg-07 | 0.429 | 1 / 1 / 1 | y / y / y |
| agg-09 | 0.484 | 1 / 1 / 1 | y / y / y |

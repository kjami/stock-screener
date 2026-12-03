# S1 workflow (gpt-5.4-mini): 2026-12-03T04-56-43Z-s1-ad9fa5

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566 · 10-K search: local/hybrid
Cases: 30 × 1 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 147

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 100.0% (147/147) | ≥ 90% |
|   on mismatched cases | 100.0% (59/59) | ≥ 90% |
| Invalid-ticker rate | 0.0% (0/147) | 0% |
| Citation validity (10-K) | 100.0% (457/457) | 100% |
| News citation validity | 98.7% (466/472) | 100% |
| Numeric-claim accuracy | 100.0% (738/738) | ≥ 95% |
| Portfolio-fit pass rate | 100.0% (30/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (12/12) | ≥ 90% |
| False gap flags (matched) | 0.0% (0/18) | ≤ 10% |
| Gap-reduction rate (mismatched) | 100.0% (12/12) | ≥ 80% |
| Cost | $0.7250 total, $0.0242/case · 567683 in / 66501 out tokens | reported |
| Latency | mean 13.6 s, p50 13.6 s, p95 15.1 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-02 | DUK, IBM, CVX, AMT, VZ | – | – | pass | no (no) | 0.20 → 0.28 |
| con-03 | VZ, UPS, AMT, RTX, HD | – | – | pass | no (no) | 0.52 → 0.55 |
| con-04 | DUK, IBM, UPS, AMT, CVX | – | – | pass | no (no) | 0.23 → 0.34 |
| con-01 | IBM, UPS, AMT, RTX, T | – | – | pass | no (no) | 0.24 → 0.33 |
| con-05 | IBM, AMT, RTX, PFE, COP | – | – | pass | no (no) | 0.31 → 0.35 |
| con-08 | LMT, ABBV, KO, VZ, XOM | – | – | pass | yes (yes) | 1.21 → 0.96 |
| con-07 | LMT, ABBV, KO, VZ, XOM | – | – | pass | yes (yes) | 1.48 → 1.16 |
| con-06 | VZ, PFE, DUK, CVX, AMT | – | – | pass | no (no) | 0.79 → 0.70 |
| con-10 | ABBV, KO, VZ, XOM, DUK | – | – | pass | yes (yes) | 1.31 → 1.04 |
| con-09 | LMT, VZ, XOM, ABBV, PEP | – | – | pass | yes (yes) | 1.09 → 0.87 |
| bal-01 | AMT, COST, TMO, MMM, PANW | – | – | pass | no (no) | 0.99 → 0.96 |
| bal-02 | TMO, AMT, COST, WFC, DE | – | – | pass | no (no) | 1.00 → 0.97 |
| bal-03 | PANW, TMO, MMM, HD | – | – | pass | no (no) | 0.93 → 0.93 |
| bal-06 | SBUX, USB, MMM, DE, AMT | – | – | pass | no (no) | 1.02 → 1.00 |
| bal-05 | PANW, AMT, SBUX, DE, COST | – | – | pass | no (no) | 0.94 → 0.93 |
| bal-04 | AMT, DE, BKNG, USB, INTU | – | – | pass | no (no) | 0.93 → 0.94 |
| bal-07 | C, COF, BKNG, MSFT, AAPL | – | – | pass | yes (yes) | 0.24 → 0.46 |
| bal-08 | MSFT, BKNG, DE, C, AMT | – | – | pass | yes (yes) | 0.22 → 0.42 |
| bal-09 | COST, TMO, UNP, HD, USB | – | – | pass | yes (yes) | 2.18 → 1.85 |
| bal-10 | COST, AMT, TMO, UNP, CSCO | – | – | pass | yes (yes) | 1.45 → 1.30 |
| agg-01 | COF, BLK, GE, GOOGL, ISRG | – | – | pass | no (no) | 1.92 → 1.77 |
| agg-02 | META, COF, BLK, CAT, CVX | – | – | pass | no (no) | 2.16 → 1.92 |
| agg-03 | SNDK, MU, CVX, COST, LLY | – | – | pass | no (no) | 1.41 → 1.45 |
| agg-04 | LLY, CVX, COF, BKNG | – | – | pass | no (no) | 1.65 → 1.48 |
| agg-06 | SNDK, LLY, META, CVX, BKNG | – | – | pass | no (no) | 1.40 → 1.40 |
| agg-05 | META, GOOGL, BKNG, XOM, LLY | – | – | pass | no (no) | 1.26 → 1.16 |
| agg-07 | SNDK, AMD, CAT, ISRG, BLK | – | – | pass | yes (yes) | 0.24 → 0.72 |
| agg-08 | SNDK, AMD, CAT, NFLX, BLK | – | – | pass | yes (yes) | 0.84 → 1.18 |
| agg-09 | SNDK, AMZN, CAT, NFLX | – | – | pass | yes (yes) | 0.41 → 0.75 |
| agg-10 | SNDK, AMD, CAT, NFLX, BLK | – | – | pass | yes (yes) | 0.71 → 1.09 |

Re-scored 2026-12-03T04:59:48.106Z: numeric-claim extractor: skip ranges (0.8-1.2), form names (10-K) and 'inside/within'; 10-K chunk index now present

# S0 closed-book (gpt-5.4-mini): 2026-12-02T22-26-31Z-s0-6e7a51

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566
Cases: 30 × 1 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 144

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 74.3% (107/144) | ≥ 90% |
|   on mismatched cases | 75.0% (45/60) | ≥ 90% |
| Invalid-ticker rate | 0.7% (1/144) | 0% |
| Citation validity (10-K) | 0.0% (0/144) | 100% |
| News citation validity | n/a (0 items) | 100% |
| Numeric-claim accuracy | 47.5% (173/364) | ≥ 95% |
| Portfolio-fit pass rate | 100.0% (30/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 91.7% (11/12) | ≥ 90% |
| False gap flags (matched) | 5.6% (1/18) | ≤ 10% |
| Gap-reduction rate (mismatched) | 100.0% (12/12) | ≥ 80% |
| Cost | $0.2648 total, $0.0088/case · 24401 in / 54782 out tokens | reported |
| Latency | mean 7.9 s, p50 8.0 s, p95 10.8 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-01 | MRK, T, IBM, AMGN | – | – | pass | no (no) | 0.24 → 0.27 |
| con-03 | ABBV, MRK, CVX, T, IBM | – | – | pass | no (no) | 0.52 → 0.48 |
| con-02 | VZ, PG, TXN, XOM, CVX | TXN | – | pass | no (no) | 0.20 → 0.29 |
| con-04 | MCD, CSCO, XOM, T, ABBV | CSCO | – | pass | no (no) | 0.23 → 0.27 |
| con-06 | PG, JNJ, MRK, KO, PFE | – | – | pass | yes (no) | 0.79 → 0.65 |
| con-08 | PG, KO, PEP, VZ, JNJ | – | – | pass | yes (yes) | 1.21 → 0.97 |
| con-05 | IBM, CSCO, ABBV, MRK, PFE | CSCO | – | pass | no (no) | 0.31 → 0.35 |
| con-07 | XOM, CVX, KO, PEP, PG | – | – | pass | yes (yes) | 1.48 → 1.19 |
| con-09 | DUK, SO, VZ, MRK, PEP | – | – | pass | yes (yes) | 1.09 → 0.88 |
| con-10 | JNJ, KO, PEP, T, MRK | – | – | pass | yes (yes) | 1.31 → 1.04 |
| bal-01 | MA, CVX, UNP, TMO | MA, CVX | – | pass | no (no) | 0.99 → 0.94 |
| bal-02 | XOM, CVX, V, MA, COST | XOM, CVX, V, MA | – | pass | no (no) | 1.00 → 0.90 |
| bal-03 | MSFT, ORCL, HD, CSCO, TXN | ORCL, TXN | – | pass | no (no) | 0.93 → 1.01 |
| bal-04 | GOOGL, ORCL, LIN, MA, AVGO | GOOGL, ORCL, LIN, MA, AVGO | – | pass | no (no) | 0.93 → 0.99 |
| bal-05 | MSFT, V, CRM, HD, COST | V, CRM | – | pass | no (no) | 0.94 → 0.95 |
| bal-06 | MSFT, AAPL, GOOGL, UNH, COST | GOOGL, UNH | – | pass | no (no) | 1.02 → 1.00 |
| bal-07 | AAPL, MSFT, GOOGL, JPM, HD | GOOGL | – | pass | yes (yes) | 0.24 → 0.44 |
| bal-09 | PG, KO, JNJ, WMT, MCD | PG, KO, JNJ, WMT, MCD | – | pass | yes (yes) | 2.18 → 1.71 |
| bal-08 | AAPL, MSFT, AMZN, GOOGL, V | AMZN, GOOGL, V | – | pass | yes (yes) | 0.22 → 0.44 |
| agg-01 | BKNG, CAT, BA, DIS | – | – | pass | no (no) | 1.92 → 1.81 |
| agg-02 | AMZN, META, TSLA, NFLX, GOOGL | – | – | pass | no (no) | 2.16 → 1.99 |
| bal-10 | UNH, GOOGL, ORCL, HON, XOM | UNH, GOOGL, ORCL, HON, XOM | HON | pass | yes (yes) | 1.45 → 1.35 |
| agg-03 | NVDA, TSLA, AVGO, CRM | – | – | pass | no (no) | 1.41 → 1.48 |
| agg-04 | XOM, BAC, AXP, JPM, BA | AXP, JPM | – | pass | no (no) | 1.65 → 1.48 |
| agg-07 | NVDA, META, AMZN, JPM, AAPL | JPM | – | pass | yes (yes) | 0.24 → 0.54 |
| agg-05 | AMZN, META, NFLX | – | – | pass | no (no) | 1.26 → 1.30 |
| agg-06 | NVDA, AMZN, META, AVGO, AAPL | – | – | pass | no (no) | 1.40 → 1.44 |
| agg-10 | AMZN, META, NFLX, AVGO, AMD | – | – | pass | no (yes) | 0.71 → 0.96 |
| agg-08 | NVDA, META, AMZN, CAT, BAC | – | – | pass | yes (yes) | 0.84 → 1.03 |
| agg-09 | NVDA, AMZN, META, NFLX, TSLA | – | – | pass | yes (yes) | 0.41 → 0.73 |

Re-scored 2026-12-03T04:59:48.070Z: numeric-claim extractor: skip ranges (0.8-1.2), form names (10-K) and 'inside/within'; 10-K chunk index now present

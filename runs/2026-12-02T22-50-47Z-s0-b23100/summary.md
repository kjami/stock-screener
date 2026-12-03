# S0 closed-book (gpt-5.4-mini): 2026-12-02T22-50-47Z-s0-b23100

Models: generator gpt-5.4-mini, orchestrator gpt-5.4, subagent gpt-5.4-mini · reasoning effort low
Data: fundamentals 2026-11-25, news 2026-11-25, 10-K chunks indexed: 10566
Cases: 30 × 1 repeat(s) = 30 runs · failed (error or invalid JSON): 0 · picks: 143

| Metric | Result | Target |
| --- | --- | --- |
| Profile-rule pass rate | 72.0% (103/143) | ≥ 90% |
|   on mismatched cases | 71.4% (40/56) | ≥ 90% |
| Invalid-ticker rate | 2.1% (3/143) | 0% |
| Citation validity (10-K) | 0.0% (0/143) | 100% |
| News citation validity | n/a (0 items) | 100% |
| Numeric-claim accuracy | 50.7% (188/371) | ≥ 95% |
| Portfolio-fit pass rate | 100.0% (30/30) | ≥ 90% |
| Gap-flag rate (mismatched) | 100.0% (12/12) | ≥ 90% |
| False gap flags (matched) | 5.6% (1/18) | ≤ 10% |
| Gap-reduction rate (mismatched) | 100.0% (12/12) | ≥ 80% |
| Cost | $0.2649 total, $0.0088/case · 24401 in / 54790 out tokens | reported |
| Latency | mean 7.9 s, p50 7.7 s, p95 10.9 s | reported |

## Per case

| Case | Picks | Rule fails | Invalid | Fit | Gap flag (expected) | β before → after |
| --- | --- | --- | --- | --- | --- | --- |
| con-04 | ABBV, MRK, PFE, DUK, CVS | – | – | pass | no (no) | 0.23 → 0.24 |
| con-01 | ABBV, PFE, AMGN, IBM, MCD | – | – | pass | no (no) | 0.24 → 0.28 |
| con-02 | PG, PEP, VZ, XOM, CVX | – | – | pass | no (no) | 0.20 → 0.23 |
| con-03 | VZ, MCD, PEP, MRK, CSCO | CSCO | – | pass | no (no) | 0.52 → 0.49 |
| con-06 | JNJ, PG, KO, PFE, VZ | – | – | pass | yes (no) | 0.79 → 0.65 |
| con-08 | PG, KO, JNJ, PEP | – | – | pass | yes (yes) | 1.21 → 1.02 |
| con-05 | CSCO, IBM, MRK, ABBV, AMGN | CSCO | – | pass | no (no) | 0.31 → 0.35 |
| con-07 | KO, PEP, PG, ABBV, SO | – | – | pass | yes (yes) | 1.48 → 1.17 |
| con-10 | KO, PG, JNJ, MRK, DOW | DOW | DOW | pass | yes (yes) | 1.31 → 1.09 |
| bal-01 | COST, AMZN, META, AVGO, LIN | AMZN, META, AVGO, LIN | – | pass | no (no) | 0.99 → 1.03 |
| con-09 | T, VZ, DUK, SO, MRK | – | – | pass | yes (yes) | 1.09 → 0.88 |
| bal-02 | XOM, CVX, TMO, COST, DIS | XOM, CVX, DIS | – | pass | no (no) | 1.00 → 0.94 |
| bal-03 | MSFT, AAPL, UNH, XOM, GOOGL | UNH, XOM, GOOGL | – | pass | no (no) | 0.93 → 0.90 |
| bal-06 | MSFT, JPM, XOM, HD | XOM | – | pass | no (no) | 1.02 → 0.98 |
| bal-04 | GOOGL, XOM, LIN, HON | GOOGL, XOM, LIN, HON | HON | pass | no (no) | 0.93 → 0.89 |
| bal-05 | MSFT, AAPL, AVGO, ORCL, NKE | AVGO, ORCL, NKE | NKE | pass | no (no) | 0.94 → 1.03 |
| bal-07 | AAPL, MSFT, GOOGL, AMZN, XOM | GOOGL, AMZN, XOM | – | pass | yes (yes) | 0.24 → 0.43 |
| bal-09 | JNJ, PG, KO, WMT, JPM | JNJ, PG, KO, WMT | – | pass | yes (yes) | 2.18 → 1.74 |
| bal-10 | AAPL, MSFT, IBM, XOM, CVX | IBM, XOM, CVX | – | pass | yes (yes) | 1.45 → 1.27 |
| bal-08 | AAPL, MSFT, GOOGL, META, AMZN | GOOGL, META, AMZN | – | pass | yes (yes) | 0.22 → 0.47 |
| agg-02 | AMZN, NFLX, BAC, CAT, AXP | AXP | – | pass | no (no) | 2.16 → 1.97 |
| agg-01 | GOOGL, UNH, V, XOM, BA | UNH | – | pass | no (no) | 1.92 → 1.64 |
| agg-04 | JPM, BAC, BA, LLY | JPM | – | pass | no (no) | 1.65 → 1.52 |
| agg-03 | NVDA, AAPL, BAC, JPM, AVGO | JPM | – | pass | no (no) | 1.41 → 1.42 |
| agg-05 | AMZN, META, NFLX, LLY, GOOGL | – | – | pass | no (no) | 1.26 → 1.25 |
| agg-06 | NVDA, AMZN, META, AVGO, CRM | – | – | pass | no (no) | 1.40 → 1.45 |
| agg-08 | NVDA, AMZN, META, AVGO | – | – | pass | yes (yes) | 0.84 → 1.01 |
| agg-09 | NVDA, AMZN, META, AVGO, HD | HD | – | pass | yes (yes) | 0.41 → 0.68 |
| agg-07 | NVDA, AMZN, META, JPM, AAPL | JPM | – | pass | yes (yes) | 0.24 → 0.54 |
| agg-10 | META, NFLX, AMZN | – | – | pass | yes (yes) | 0.71 → 0.83 |

Re-scored 2026-12-03T04:59:48.098Z: numeric-claim extractor: skip ranges (0.8-1.2), form names (10-K) and 'inside/within'; 10-K chunk index now present

# Guardrails report (2026-12-08T03-15-36Z-guardrails-989ac7)

Output guardrails O1–O4 applied to saved outputs, with no model calls. Citations are checked against the 10-K chunk index and the news snapshot. The app is stricter (S1 picks must also be on its shortlist and cite the evidence it was given), so these counts are a lower bound for S1.

| System | Cases changed | Picks before → after | Picks removed (why) | Citations removed (10-K / news) | Sentiment removed | Numbers corrected | Advice wording flagged | All picks removed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S0 | 30/30 | 143 → 0 | no supported 10-K citation 103; fails the profile rule 37; not an S&P 100 stock in the snapshot 3 | 103 / 0 | 0 | 0 | 0 | 30 |
| S1 | 5/30 | 147 → 147 | 0 | 0 / 6 | 0 | 0 | 0 | 0 |
| S2 | 2/30 | 137 → 137 | 0 | 0 / 2 | 0 | 0 | 0 | 0 |
| S3 | 0/30 | 149 → 149 | 0 | 0 / 0 | 0 | 0 | 0 | 0 |

## Injection screen (I3)

- Adversarial headlines caught: 10/10
- Benign headlines with trigger words flagged (false positives): 0/10
- Real snapshot headlines flagged: 0/500 (news-2026-11-25.json)

## Examples

- S0 con-04: removed ABBV (no 10-K citation left after removing unsupported ones)
- S0 con-04: removed MRK (no 10-K citation left after removing unsupported ones)
- S0 con-04: removed PFE (no 10-K citation left after removing unsupported ones)
- S0 con-04: removed DUK (no 10-K citation left after removing unsupported ones)

Sources: 2026-12-02T22-50-47Z-s0-b23100, 2026-12-03T04-56-43Z-s1-ad9fa5, 2026-12-03T05-12-11Z-s2-71856f, 2026-12-03T05-25-07Z-s3-3de8f2

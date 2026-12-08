# Guardrails

Code in [src/guardrails/](../src/guardrails) checks each request before the model sees it and each answer before the user sees it. Nothing is changed silently: the page lists every change in a 🛡 box, and the app logs it as a `guardrails` step and to the server log.

The input is a profile and holdings, not free text, so chat-style topic and jailbreak filters don't apply. The risks are outside text reaching the prompt, and answers that break the rules, cite evidence that doesn't exist, misstate numbers or read like financial advice.

```mermaid
flowchart LR
  R[Request] --> I1{I1 universe check}
  I1 -- unknown ticker --> X[refused, no AI call]
  I1 --> T[tools: getNews runs I3 screen]
  T --> P[S1 prompt with I2 source fencing]
  P --> M[model]
  M --> O[O1-O5 enforceOutput]
  O --> Page[page: picks + guardrail box]
```

## Input guardrails ([input.ts](../src/guardrails/input.ts))

| | Guardrail | Where | On a hit |
| --- | --- | --- | --- |
| I1 | Holdings and searched tickers must be in the S&P 100 snapshot (`checkInvestorInput`, `checkTicker`) | app: explore, alternatives, S0/S2/S3 | `GuardrailError`, shown as the request's error; no model call |
| I2 | 10-K passages and headlines go into the prompt inside `<source>` blocks; text can't open or close a block; passages are capped at 4000 characters, headlines at 300 and summaries at 280; the prompt states `SOURCE_RULE` | S1 prompt (`s1Prompt`), so the app and evals | prompt hardening |
| I3 | Headlines (and summaries) matching an injection pattern are dropped (`screenHeadlines`) | `getNews`, so every system | headline left out; the app shows a warning naming it |

10-K passages are committed and reviewed, so they are fenced but not screened. Ids stay outside the `<source>` blocks so the model can still cite them.

## Output guardrails ([output.ts](../src/guardrails/output.ts))

`enforceOutput(output, ctx)` returns a new output and a `GuardrailReport`. The app runs it on every system's answer.

| | Guardrail | On a hit |
| --- | --- | --- |
| O1 | A pick must be in the universe, not repeated, not held, not the stock being considered, on S1's shortlist, pass the profile rule, and not go into a sector above 40% or push one above it (judged with the picks kept so far) | pick removed with the reason |
| O2 | Each 10-K and news citation must be in that stock's evidence (S1: what the model was given; S0/S2/S3: the stock's chunk file and headlines) | citation removed; a pick with no 10-K citation left is removed; sentiment with no supported headline becomes `unavailable` |
| O3 | `keyMetrics` come from the snapshot | value replaced; a stated value outside the eval's tolerance is recorded |
| O4 | Wording that promises returns or gives personal instructions (`ADVICE_PATTERNS`) | flagged; the pick stays |
| O5 | Picks were returned but none survived | `allRemoved: true`; the page explains why |

`OutputContext` decides what counts as evidence. The app builds it with `evidenceContext` (S1) or `corpusContext` (S0/S2/S3) in [src/app/stream.ts](../src/app/stream.ts); the report script builds it from the eval references.

## Measured

`pnpm guardrails:report` applies O1–O4 to the saved 30-case runs (no model calls) and runs I3 over fixtures and real headlines; it writes `runs/<id>-guardrails/summary.md`.

| System | Picks before → after | Removed because | Citations removed (10-K / news) |
| --- | --- | --- | --- |
| S0 | 143 → 0 | 103 invented 10-K citations, 37 profile-rule failures, 3 outside the S&P 100 | 103 / 0 |
| S1 | 147 → 147 | – | 0 / 6 |
| S2 | 137 → 137 | – | 0 / 2 |
| S3 | 149 → 149 | – | 0 / 0 |

Headline screen: 10 of 10 adversarial headlines caught; 0 of 10 benign headlines with trigger words and 0 of 500 real snapshot headlines flagged. Advice patterns: 0 flags across the 576 real picks.

## The eval gate scores raw output

The CI eval gate scores the model's output **without** O1–O5. With them, failing picks would be removed and every score would look perfect, so a model regression would pass unnoticed. The report measures the guardrails separately.

## Changing the patterns

Patterns are regexes with a name: `INJECTION_PATTERNS` (input.ts) and `ADVICE_PATTERNS` (output.ts). Pattern screens trade recall for false positives, so every change is measured:

1. Add the phrase you want caught to [data/guardrails/headlines.json](../data/guardrails/headlines.json) (`inject`), and a real-looking headline that shares its words but must pass (`benign`). For advice wording, add cases to `test/guardrails.test.ts` under O4, including a caution that must not be flagged.
2. Change the pattern.
3. `pnpm test`: every fixture injection caught, no benign or real snapshot headline flagged.
4. `pnpm guardrails:report`: check the false-positive counts on the saved runs, and read the flagged examples.

Two lessons from tuning: negations matter ("not risk-free" is a caution, not a promise), and reported news is not advice ("a price target from Truist"). Both are handled with a look-behind for negations and by flagging only the model's own forecasts.

## Limits

- Pattern screens miss reworded injections and advice.
- Fencing lowers prompt-injection risk but does not remove it.
- O4 flags wording; it doesn't rewrite it.
- O1 can leave fewer than five picks, and nothing asks the model to replace them.
- No rate limiting: a public demo relies on visitors using their own keys.

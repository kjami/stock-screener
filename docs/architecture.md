# Architecture

The screener takes an investor's risk profile and holdings and recommends up to five S&P 100 stocks that fit, each with cited 10-K passages, fundamentals and recent news sentiment. Four systems answer the same question in different ways so they can be compared on one test set; S1 won the evaluation and powers the demo.

## The four systems

All four implement one interface ([src/systems/types.ts](../src/systems/types.ts)): `run(input, ctx) → Output`, where `Output` is the Zod schema in [src/schemas/index.ts](../src/schemas/index.ts). Every system gets the same task text ([src/systems/prompt.ts](../src/systems/prompt.ts)).

| System | How it works | Model calls per case | File |
| --- | --- | --- | --- |
| S0 closed-book | One structured call from the case text alone: no data, no tools. The baseline. | 1 | [s0.ts](../src/systems/s0.ts) |
| S1 workflow | Code screens the universe, builds a 10-stock shortlist and fetches each stock's 10-K passages and headlines; one call picks and explains. | 1 | [s1.ts](../src/systems/s1.ts) |
| S2 single agent | One ReAct agent with all five tools, until it returns an `Output`. | up to `MAX_STEPS` (15) | [s2.ts](../src/systems/s2.ts) |
| S3 multi-agent | An orchestrator whose only tools are four sub-agents (Screener, Filings Researcher, News Sentiment Analyst, Portfolio-fit Critic); it merges their results. | orchestrator ≤ 10 steps, each sub-agent ≤ 8 | [s3.ts](../src/systems/s3.ts) |

S2 and S3 share one bounded tool loop, [agent.ts](../src/systems/agent.ts): it stops at the step limit or when the case's token budget (`MAX_TOKENS_PER_CASE`) is spent.

## S1, step by step

```mermaid
flowchart LR
  I[Investor input] --> E[getExposure<br/>weighted beta, sectors, gap]
  E --> S[screenUniverse<br/>profile rule, not held]
  S --> L[shortlist in code<br/>40% sector cap, 2 per sector, 10 stocks]
  L --> F[searchFilings × 2 per stock<br/>Item 1A risks, Item 7 drivers]
  L --> N[getNews per stock<br/>top 5 headlines, screened]
  F --> P[one LLM call<br/>pick ≤ 5 from the shortlist, cite ids]
  N --> P
  P --> O[Output JSON]
```

The shortlist rule and the two retrieval queries are fixed in code and were not tuned on the test cases. The prompt puts passages and headlines in `<source>` blocks (guardrail I2), and the model may cite only the chunk and news ids it was given.

## The five tools

All in [src/tools/index.ts](../src/tools/index.ts). Each is a plain function (used directly by S1) and an AI SDK tool (used by S2 and S3). Every call is logged as a step; bad input comes back as `{ error }` the model can read, never a throw.

| Tool | Returns |
| --- | --- |
| `screenUniverse(filters)` | S&P 100 stocks filtered by profile rule, sectors and tickers, with their metrics |
| `getFundamentals(ticker)` | one stock's snapshot row: beta, dividend yield, revenue growth, free cash flow, sector |
| `searchFilings(ticker, query, section?)` | top 10-K passages (Item 1A or 7) with chunk ids |
| `getNews(ticker)` | top 5 recent headlines with news ids, after the injection screen |
| `getExposure(holdings, picks?, profile?)` | sector weights, weighted metrics, beta gap, and the portfolio-fit check with picks added |

Numbers the model reports (exposure, beta gap, fit) are computed in code ([src/rules/](../src/rules)), never estimated by the model.

## Modules

```mermaid
flowchart TB
  subgraph entry[Entry points: scripts/]
    app[app-server.ts<br/>test UI + API]
    eval[eval.ts, judge.ts, rescore.ts]
    ingest[ingest.ts, snapshot.ts]
  end
  subgraph core[src/]
    systems[systems/<br/>S0–S3]
    tools[tools/<br/>5 tools]
    guard[guardrails/<br/>input + output checks]
    rules[rules/<br/>profile rules, exposure maths]
    filings[filings/<br/>EDGAR, extract, chunk, embed, search]
    data[data/<br/>universe, fundamentals, news]
    evalm[eval/<br/>test set, metrics, judge, runner]
    llm[llm.ts, providers.ts, config.ts<br/>log.ts, observability.ts]
  end
  app --> systems & guard
  eval --> systems & evalm
  ingest --> filings & data
  systems --> tools & llm
  tools --> rules & filings & data & guard
  evalm --> rules
```

| Folder | Holds |
| --- | --- |
| [src/schemas/](../src/schemas) | Zod contracts: `InvestorInput`, `Output`, citations. Cross-checks that need data live in the metrics and guardrails, not here. |
| [src/systems/](../src/systems) | S0–S3, the shared task prompt and the agent loop |
| [src/tools/](../src/tools) | the five tools |
| [src/rules/](../src/rules) | profile rules, beta bands, exposure and portfolio-fit maths: pure functions |
| [src/data/](../src/data) | the S&P 100 universe, fundamentals and news sources (snapshot or live Finnhub) |
| [src/filings/](../src/filings) | 10-K download, section extraction, chunking, embeddings, local and Pinecone search, BM25 |
| [src/guardrails/](../src/guardrails) | input checks (I1–I3) and output enforcement (O1–O5); see [guardrails.md](guardrails.md) |
| [src/eval/](../src/eval) | test set, code metrics, LLM judge, eval runner, retrieval eval |
| [src/app/](../src/app) | the app's streamed actions (explore, alternatives, other systems) |
| [src/config.ts](../src/config.ts) | env → validated `Config`, model defaults, price table |
| [src/providers.ts](../src/providers.ts) | the only file that imports provider SDKs (OpenAI, Anthropic, Google, OpenAI-compatible, mock) |
| [src/llm.ts](../src/llm.ts), [src/log.ts](../src/log.ts) | one logged structured call; the JSONL step log under `runs/` |
| [src/observability.ts](../src/observability.ts) | Langfuse tracing, a no-op without keys |
| [src/testing/](../src/testing) | mock language and embedding models |

## The app

[scripts/app-server.ts](../scripts/app-server.ts) is a plain Node HTTP server with one page ([scripts/app/index.html](../scripts/app/index.html)).

| Route | Does |
| --- | --- |
| `GET /` | the page |
| `GET /api/meta` | snapshot date, rules, bands, test-set investors, symbols, available providers |
| `GET /api/results` | the Results tab, built from committed run summaries |
| `GET /api/health` | `{ ok, commit, startedAt, startedAtET }` for deploy checks and keep-alive pings |
| `POST /api/explore` | S1 picks (or S0/S2/S3 with `system`), streamed as NDJSON |
| `POST /api/alternatives` | a verdict on one stock plus S1 alternatives, streamed |

A request's AI key comes from the page (`x-llm-provider`, `x-llm-key` headers; never stored or logged), else the server's `API_KEY`; with neither, AI routes return 401.

```mermaid
sequenceDiagram
  participant Page
  participant Server as app-server.ts
  participant Stream as src/app/stream.ts
  participant Model
  Page->>Server: POST /api/explore {input}
  Server->>Stream: explore(input, deps with the request's key)
  Stream->>Stream: I1 universe check, then prepareS1 (tools, I3 screen)
  Stream-->>Page: context event (exposure, shortlist, evidence)
  Stream->>Model: one streamed call (S1 prompt, I2 fencing)
  Model-->>Stream: partial JSON
  Stream-->>Page: partial events
  Stream->>Stream: O1–O5 enforceOutput
  Stream-->>Page: done event (guarded output, checks, guardrail report, usage)
```

## Logs and traces

Every model and tool call is one line in `runs/<runId>/steps.jsonl` (`src/log.ts`), with tokens, cost and latency. Run ids sort by time: `2026-12-03T04-56-43Z-s1-ad9fa5`. Per-case files stay local; `summary.json`, `summary.md`, `judge.json` and `judge.md` are committed. With Langfuse keys set, each case is also a trace with its code metrics as scores.

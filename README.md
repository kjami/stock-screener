# Profile-Aware Multi-Agent Stock Screener

Given an investor's risk profile and current holdings, recommend up to five S&P 100 stocks that fit the profile, each grounded in cited 10-K text, fundamentals and recent news sentiment. Four systems (S0 closed-book, S1 workflow, S2 single ReAct agent, S3 orchestrator + sub-agents) are compared on the same frozen data and 30-case test set.

Design doc: *Profile-Aware Stock Screener*.

> Educational project, not financial advice.

## Setup

Requires Node 26 (`.nvmrc`) and pnpm.

```bash
nvm use
pnpm install
cp .env.example .env   # then set API_PROVIDER and API_KEY
```

## Commands

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (always use the mock model; no key or network needed) |
| `pnpm typecheck` | TypeScript check |
| `pnpm smoke` | One structured call through the configured provider, logged to `runs/` |
| `API_PROVIDER=mock pnpm smoke` | Same, with no key |
| `pnpm eval --system s1` | Run a system (`s0`, `s1`, `s2`, `s3`) on all 30 test cases and score it; writes `runs/<runId>/` |
| `pnpm rescore runs/<runId> --reason "…"` | Re-score saved outputs with the current metric code (no model calls) |
| `pnpm eval:sentiment` | Sentiment accuracy on the 30 hand-labelled headlines |
| `pnpm eval --system s0 --cases con-01,bal-07` | Run selected cases only |
| `pnpm eval --system s0 --subset variance --repeat 3` | Run the 10-case variance subset 3 times |
| `pnpm ingest` | Build the 10-K corpus: download from EDGAR → extract Items 1A + 7 → chunk → embed → upsert to Pinecone (`--stage download\|extract\|embed\|upsert`, `--tickers JNJ,JPM`) |
| `pnpm filings JNJ "talc litigation" --store both` | Try `searchFilings` on one company, local and Pinecone side by side |
| `pnpm eval:retrieval --store both --mode both` | Recall@5 on the 30 hand-labelled retrieval questions, for each backend and search mode |
| `pnpm app` | Test UI at http://localhost:4320: pick a test-set investor (or add a mock one) and a solution (S0–S3), Explore for picks and the profile gap, or search a symbol for AI alternatives (S1); streamed, with code checks on every pick and a glossary tab |
| `API_PROVIDER=mock pnpm app` | Same UI with canned picks (no key, no cost) |
| `DATA_MODE=live pnpm app` | Same UI on live Finnhub fundamentals and headlines (fetched once a day, ~4 min the first time; 10-K passages stay as ingested) |
| `HOST=0.0.0.0 PORT=8080 pnpm app` | For a deployment. The AI key comes from the **AI key** button in the page (OpenAI, Anthropic or Google; kept in the browser tab, sent per request, never stored or logged), else `API_KEY` from `.env` or the host's env vars. With neither, the page and data load but every AI request is refused (401) |

## Configuration

All settings are in `.env`; see [.env.example](.env.example).

- **Reasoning effort:** `REASONING_EFFORT` (`none`…`high`) for gpt-5-family models; temperature only applies at `none`.
- **Model provider:** `API_PROVIDER` is `openai`, `anthropic`, `google`, `openai-compatible` (needs `API_BASE_URL`) or `mock`. Each role (generator, orchestrator, sub-agent, judge) has a default model that `MODEL_<ROLE>` overrides.
- **Observability:** set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and `LANGFUSE_BASE_URL` to trace runs in [Langfuse](https://langfuse.com). Each eval case becomes one trace named `<system>/<caseId>`, and each eval run becomes one Langfuse session named after its run id. Every model call is nested under its trace with tokens, latency and cost, and the case's code metrics are attached as scores (`profile_rule_pass`, `portfolio_fit`, `gap_flag_correct`, …). `LANGFUSE_ENABLED=false` turns tracing off; mock runs and tests are never traced. The local `runs/` files remain the source of truth for results.
- **10-K index:** `VECTOR_STORE=local` (default) does exact cosine search over `data/filings/vectors/`; `VECTOR_STORE=pinecone` queries the Pinecone index named by `PINECONE_INDEX`, which `pnpm ingest` creates (serverless, cosine, one namespace per ticker). Both backends return the same hits. `SEARCH_MODE=hybrid` (default) adds BM25 keyword ranking over the company's chunk text and merges it with the dense ranking by Reciprocal Rank Fusion; `SEARCH_MODE=dense` is embeddings only. Hybrid lifted Recall@5 from 0.767 to 0.90 on the frozen labels (run `2026-12-03T04-39-19Z-retrieval-255c86`). Chunk text and the filings manifest are committed. The vectors (~60 MB) are not: `pnpm ingest --stage embed` rebuilds them for about $0.07.
- **Data mode:** `DATA_MODE` is `snapshot` (dated JSON under `data/snapshot/`) or `live`. Evals always use the snapshot.

## Layout

```
src/
  config.ts        env → validated config, model defaults, price table
  providers.ts     config → AI SDK model (the only file that imports provider packages)
  llm.ts           one structured LLM call, logged
  log.ts           JSONL step logger → runs/<runId>/steps.jsonl
  observability.ts Langfuse tracing (OpenTelemetry), no-op without keys
  schemas/         Zod contracts: InvestorInput, Output, citations
  data/            universe, Finnhub client, fundamentals + news sources (snapshot | live)
  rules/           profile rules, exposure and portfolio-fit maths
  filings/         EDGAR client, 10-K section extraction, chunking, embeddings, local + Pinecone search
  eval/            test set, references, code metrics, eval runner
  tools/           the five tools: plain functions (S1) + AI SDK tools (S2, S3)
  systems/         S0–S3 behind one System interface; shared prompt; agent.ts = the bounded tool loop
                   used by S2 and by S3's orchestrator and four sub-agents
  testing/         mock model
scripts/           smoke, eval, snapshot and test-set tools
docs/failure-log.md  run and eval failures and pivots
test/
```

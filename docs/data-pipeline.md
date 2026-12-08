# Data pipeline

All data is frozen in committed files, so an eval scored twice gives the same numbers. Live mode exists for the app only.

```mermaid
flowchart LR
  W[Wikipedia S&P 100 page] -->|pnpm freeze:universe| U[data/universe/sp100.json<br/>100 members, GICS sectors]
  U -->|pnpm snapshot| FH[Finnhub]
  FH --> FS[data/snapshot/fundamentals-DATE.json<br/>99 rows]
  FH --> NS[data/snapshot/news-DATE.json<br/>top 5 headlines per stock]
  U -->|pnpm ingest| ED[SEC EDGAR<br/>latest 10-K]
  ED --> R[data/filings/raw<br/>gitignored]
  R --> C[data/filings/chunks/*.jsonl<br/>Items 1A + 7, committed]
  C --> V[data/filings/vectors/*.f32<br/>gitignored]
  V --> P[(Pinecone<br/>one namespace per ticker)]
```

## Universe

[scripts/freeze-universe.ts](../scripts/freeze-universe.ts) reads Wikipedia's "S&P 100" page and records its revision id, so the list is traceable. GOOG is excluded (GOOGL is kept). It ran once; the file is not regenerated.

## Fundamentals and news

[scripts/snapshot.ts](../scripts/snapshot.ts) takes today's snapshot from Finnhub (about 300 calls, ~6 minutes on the free plan's 60-a-minute limit). It needs `FUNDAMENTALS_API_KEY` (or `NEWS_API_KEY`).

- **Fundamentals** ([src/data/fundamentals.ts](../src/data/fundamentals.ts)): beta, dividend yield, revenue growth, free cash flow and sector per stock. A stock missing a field is dropped with a reason (BNY in the 2026-11-25 snapshot). Overrides are recorded, not silent: BAC, C, JPM, USB and WFC use 3-year revenue growth because their TTM figure was a revenue-definition artifact (> 50%).
- **News** ([src/data/news.ts](../src/data/news.ts)): 30 days of company news, filtered to items that name the company, those naming it in the headline first, deduplicated; the top 5 per stock are kept. News ids are `<ticker>-<finnhub id>`.

The test set pins the snapshot date (`fundamentalsSnapshot` in [data/testset/cases.json](../data/testset/cases.json)); evals always read the snapshot whatever `DATA_MODE` says.

**Live mode** (`DATA_MODE=live`, app only): fundamentals are fetched once a day into `data/cache/fundamentals/` (the first start of the day takes ~4 minutes); headlines are fetched per stock once a day into `data/cache/news/`. 10-K passages stay as ingested.

## 10-K passages

[scripts/ingest.ts](../scripts/ingest.ts) runs four stages; each reads the previous stage's output from disk, so one can be re-run alone (`--stage`, `--tickers JNJ,JPM`).

| Stage | Does | Code |
| --- | --- | --- |
| download | latest 10-K per ticker from EDGAR (and Exhibit 13 when the 10-K points to it); cached | [edgar.ts](../src/filings/edgar.ts) |
| extract | HTML → text → Item 1A (risk factors) and Item 7 (MD&A), by Item heading, else by section title; → chunks of ~500 tokens (max 700), id `TICKER-SECTION-NNNN` | [extract.ts](../src/filings/extract.ts), [chunk.ts](../src/filings/chunk.ts) |
| embed | chunks → L2-normalised `text-embedding-3-small` vectors (1536 dims), ~$0.07 for all 100 | [embed.ts](../src/filings/embed.ts) |
| upsert | vectors → Pinecone (index created if missing, cosine, one namespace per ticker) | [pinecone.ts](../src/filings/pinecone.ts) |

Committed: chunk text and [manifest.json](../data/filings/manifest.json) (filings, chunker and embedding settings). Not committed: raw downloads and vectors.

## Search

[src/filings/search.ts](../src/filings/search.ts) builds one `FilingIndex` over either backend:

- `VECTOR_STORE=local`: exact cosine search over `data/filings/vectors/` (needs `pnpm ingest --stage embed` first).
- `VECTOR_STORE=pinecone`: queries the index named by `PINECONE_INDEX`. The deployed app uses this.

`SEARCH_MODE=hybrid` (default) merges dense and BM25 keyword rankings by Reciprocal Rank Fusion; it lifted Recall@5 from 0.767 to 0.90 on the labelled questions. If embedding the query fails (no key, quota), search falls back to keyword ranking and says so in its result, which the page shows as a warning with the reason. The query must be embedded with the model that built the vectors, so `EMBEDDING_PROVIDER`/`EMBEDDING_MODEL` never follow a visitor's key.

## Refreshing data

Refreshing changes every number the evals report. To do it deliberately:

1. `pnpm snapshot` (new dated files; old ones stay).
2. Update `fundamentalsSnapshot` in the test set, then run `pnpm testset:verify` (every ticker known, every mismatch label still matches the computed beta) and `pnpm test` (its solvability test checks every case still has 5 picks that pass the profile rule and the portfolio-fit rule).
3. Re-run the evals; record the change in [failure-log.md](failure-log.md) if anything breaks.

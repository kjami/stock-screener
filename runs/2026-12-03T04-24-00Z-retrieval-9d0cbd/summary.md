# Retrieval eval: 2026-12-03T04-24-00Z-retrieval-9d0cbd

Embedding: text-embedding-3-small (1536 dims) · corpus as of 2026-11-25 · 30 questions, searched within each company's 10-K, no section filter.

| Backend | Recall@5 (target ≥ 0.8) | Recall@1 | MRR@5 | Coverage@5 | p50 / p95 latency | Misses |
| --- | --- | --- | --- | --- | --- | --- |
| local | 76.7% (23/30) | 53.3% (16/30) | 0.65 | 68.1% (32/47) | 263 / 764 ms | r05, r08, r18, r20, r27, r28, r29 |
| pinecone | 76.7% (23/30) | 53.3% (16/30) | 0.65 | 68.1% (32/47) | 343 / 738 ms | r05, r08, r18, r20, r27, r28, r29 |

Latency includes embedding the question.

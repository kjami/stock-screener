# Retrieval eval: 2026-12-03T04-39-19Z-retrieval-255c86

Embedding: text-embedding-3-small (1536 dims) · corpus as of 2026-11-25 · 30 questions, searched within each company's 10-K, no section filter.

| Backend | Mode | Recall@5 (target ≥ 0.8) | Recall@1 | MRR@5 | Coverage@5 | p50 / p95 latency | Misses |
| --- | --- | --- | --- | --- | --- | --- | --- |
| local | dense | 76.7% (23/30) | 53.3% (16/30) | 0.65 | 68.1% (32/47) | 225 / 620 ms | r05, r08, r18, r20, r27, r28, r29 |
| local | hybrid | 90.0% (27/30) | 60.0% (18/30) | 0.712 | 78.7% (37/47) | 227 / 282 ms | r21, r27, r28 |
| pinecone | dense | 76.7% (23/30) | 53.3% (16/30) | 0.65 | 68.1% (32/47) | 284 / 431 ms | r05, r08, r18, r20, r27, r28, r29 |
| pinecone | hybrid | 90.0% (27/30) | 60.0% (18/30) | 0.712 | 78.7% (37/47) | 276 / 355 ms | r21, r27, r28 |

Latency includes embedding the question. Hybrid = dense + BM25 (k1 1.2, b 0.75) merged by Reciprocal Rank Fusion (k 60), each ranking 50 deep.

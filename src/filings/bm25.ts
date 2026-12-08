/**
 * BM25 keyword ranking (Robertson et al., Okapi) and Reciprocal Rank Fusion
 * (Cormack, Clarke & Büttcher, SIGIR 2009), hand-written so every constant
 * that shapes the results is visible here.
 *
 *   BM25(d, q) = Σ_t IDF(t) · f(t,d)·(k1+1) / (f(t,d) + k1·(1 − b + b·|d|/avgdl))
 *   IDF(t)     = ln(1 + (N − n_t + 0.5) / (n_t + 0.5))
 *   RRF(d)     = Σ_lists 1 / (k + rank(d))
 *
 * Defaults are the standard ones (k1 = 1.2, b = 0.75, RRF k = 60) and are
 * deliberately NOT tuned on the 30 retrieval questions, which would fit the
 * test set.
 */

export const BM25_K1 = 1.2;
export const BM25_B = 0.75;
export const RRF_K = 60;

/** Common English words that carry no ranking signal. Kept short on purpose. */
const STOPWORDS = new Set(
  (
    "a an and are as at be been but by can could did do does for from had has have how i if in into is it its may might of on or our " +
    "so such than that the their them then there these they this those to under up was we were what when where which while who why " +
    "will with would you your"
  ).split(" "),
);

/** Lower-case words and numbers; keeps "&" joined words as two tokens, drops stopwords and 1-letter tokens. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+(?:['’][a-z]+)?/g) ?? [])
    .map((t) => t.replace(/['’]s$/, ""))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export interface Bm25Doc {
  id: string;
  text: string;
}

export class Bm25Index {
  private readonly docs: { id: string; tf: Map<string, number>; len: number }[];
  private readonly df = new Map<string, number>();
  private readonly avgdl: number;

  /** Indexes the documents' term frequencies and document frequencies. */
  constructor(docs: Bm25Doc[], private readonly k1 = BM25_K1, private readonly b = BM25_B) {
    this.docs = docs.map((d) => {
      const tf = new Map<string, number>();
      const tokens = tokenize(d.text);
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      return { id: d.id, tf, len: tokens.length };
    });
    this.avgdl = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
  }

  /** BM25 inverse document frequency of a term. */
  idf(term: string): number {
    const n = this.df.get(term) ?? 0;
    const N = this.docs.length;
    return Math.log(1 + (N - n + 0.5) / (n + 0.5));
  }

  /** Every document with a positive score, best first. `filter` limits which ids are ranked. */
  search(query: string, filter?: (id: string) => boolean): { id: string; score: number }[] {
    const terms = [...new Set(tokenize(query))];
    const out: { id: string; score: number }[] = [];
    for (const d of this.docs) {
      if (filter && !filter(d.id)) continue;
      let score = 0;
      for (const t of terms) {
        const f = d.tf.get(t);
        if (!f) continue;
        score += (this.idf(t) * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgdl));
      }
      if (score > 0) out.push({ id: d.id, score });
    }
    return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  }
}

/**
 * Reciprocal Rank Fusion of several ranked id lists (best first). Uses ranks
 * only, so lists scored on different scales (cosine, BM25) need no
 * normalisation. Ties break by id for determinism.
 */
export function reciprocalRankFusion(lists: string[][], k = RRF_K): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists) list.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
  return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

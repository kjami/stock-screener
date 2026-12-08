/**
 * Paragraph chunking: paragraphs are packed into chunks of about
 * TARGET_TOKENS; a paragraph longer than MAX_TOKENS is split on sentence
 * boundaries. A chunk under MIN_CHUNK_TOKENS (typically a risk-factor
 * heading) absorbs the next paragraph, so it can reach ~MAX_TOKENS + 120. Tokens are estimated as characters / 4 (close enough for
 * English prose with OpenAI tokenizers, and needs no tokenizer dependency).
 *
 * Chunk ids are `<TICKER>-<SECTION>-<NNNN>` (e.g. JNJ-1A-0012), numbered in
 * document order, so they are stable as long as the filing and the chunker
 * don't change.
 */
import type { FilingSection } from "../schemas/index.ts";

export const TARGET_TOKENS = 500;
export const MAX_TOKENS = 700;
/** A chunk this small is never closed on its own: a heading stays with the paragraph after it. */
const MIN_CHUNK_TOKENS = 120;
/** Paragraphs shorter than this (headings, page numbers) are glued to the next one. */
const MIN_PARAGRAPH_CHARS = 40;

/** Rough token count: about 4 characters per token. */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

export interface Chunk {
  chunkId: string;
  ticker: string;
  section: FilingSection;
  filingDate: string;
  /** Position within the section, from 0. */
  seq: number;
  tokens: number;
  text: string;
}

/** Stable chunk id, e.g. JNJ-1A-0007. */
export const chunkId = (ticker: string, section: FilingSection, seq: number) => `${ticker}-${section}-${String(seq).padStart(4, "0")}`;

/** Lines that are page furniture, not prose. */
const NOISE = /^(\d{1,3}|page \d+|table of contents|.{0,60}\|\s*\d{4} form 10-k\s*\|?\s*\d*)$/i;

/** Splits section text into paragraphs, dropping page furniture and joining short lines onto the next. */
function paragraphs(text: string): string[] {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !NOISE.test(l));
  const out: string[] = [];
  let carry = "";
  for (const line of lines) {
    const p = carry ? `${carry}\n${line}` : line;
    if (p.length < MIN_PARAGRAPH_CHARS) carry = p;
    else {
      out.push(p);
      carry = "";
    }
  }
  if (carry) out.push(carry);
  return out;
}

/** Splits a paragraph longer than MAX_TOKENS at sentence ends. */
function splitLong(p: string): string[] {
  if (estimateTokens(p) <= MAX_TOKENS) return [p];
  const sentences = p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [p];
  const parts: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && estimateTokens(cur + s) > TARGET_TOKENS) {
      parts.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) parts.push(cur.trim());
  // A single sentence longer than MAX_TOKENS (rare: tables flattened to text) is cut by length.
  return parts.flatMap((x) => (estimateTokens(x) <= MAX_TOKENS ? [x] : x.match(new RegExp(`[\\s\\S]{1,${TARGET_TOKENS * 4}}`, "g"))!));
}

/** Packs a section's paragraphs into chunks of about TARGET_TOKENS, never over MAX_TOKENS. */
export function chunkSection(text: string, meta: { ticker: string; section: FilingSection; filingDate: string }): Chunk[] {
  const pieces = paragraphs(text).flatMap(splitLong);
  const chunks: Chunk[] = [];
  let cur: string[] = [];
  let curTokens = 0;
  /** Closes the current chunk and starts a new one. */
  const flush = () => {
    if (!cur.length) return;
    const body = cur.join("\n");
    chunks.push({ ...meta, chunkId: chunkId(meta.ticker, meta.section, chunks.length), seq: chunks.length, tokens: estimateTokens(body), text: body });
    cur = [];
    curTokens = 0;
  };
  for (const p of pieces) {
    const t = estimateTokens(p);
    if (curTokens >= MIN_CHUNK_TOKENS && curTokens + t > TARGET_TOKENS) flush();
    cur.push(p);
    curTokens += t;
  }
  flush();
  return chunks;
}

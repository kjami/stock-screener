/**
 * Builds the 10-K corpus. Stages run in order; each reads the previous one's
 * output from disk, so a stage can be re-run on its own.
 *
 *   pnpm ingest                       # all stages
 *   pnpm ingest --stage download      # latest 10-K per ticker → data/filings/raw (cached)
 *   pnpm ingest --stage extract       # Items 1A + 7 → chunks/*.jsonl + manifest.json
 *   pnpm ingest --stage embed         # chunks → vectors/*.f32 (L2-normalised)
 *   pnpm ingest --stage upsert        # vectors → Pinecone (needs PINECONE_API_KEY)
 *   pnpm ingest --tickers JNJ,JPM     # limit to some tickers
 *
 * 10-Ks are the latest filed on or before the fundamentals snapshot date.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadConfigFromProcess } from "../src/config.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { chunkSection, MAX_TOKENS, TARGET_TOKENS, type Chunk } from "../src/filings/chunk.ts";
import { EdgarClient, type FilingRef } from "../src/filings/edgar.ts";
import { embedChunks } from "../src/filings/embed.ts";
import { extractFromExhibit13, extractSection, htmlToText } from "../src/filings/extract.ts";
import { upsertToPinecone } from "../src/filings/pinecone.ts";
import { ensureDirs, paths, readChunks, readManifest, writeChunks, writeManifest, type Manifest, type ManifestEntry } from "../src/filings/store.ts";
import { FilingSection } from "../src/schemas/index.ts";

const STAGES = ["download", "extract", "embed", "upsert"] as const;
const { values } = parseArgs({ options: { stage: { type: "string" }, tickers: { type: "string" } } });
const stages = values.stage ? [values.stage] : [...STAGES];
for (const s of stages) if (!(STAGES as readonly string[]).includes(s)) throw new Error(`--stage must be one of ${STAGES.join(", ")}`);

const config = await loadConfigFromProcess();
const asOf = loadTestSet().fundamentalsSnapshot;
const universe = loadUniverse().members.map((m) => m.ticker);
const tickers = values.tickers ? values.tickers.split(",").map((t) => t.trim()) : universe;
const P = paths();
ensureDirs();

const refsPath = "data/filings/raw/refs.json";
/** Saved EDGAR filing references by ticker, so downloads can resume. */
const loadRefs = (): Record<string, FilingRef> => (existsSync(refsPath) ? JSON.parse(readFileSync(refsPath, "utf8")) : {});

if (stages.includes("download")) {
  const edgar = new EdgarClient({ userAgent: config.filings.secUserAgent });
  const refs = loadRefs();
  let fetched = 0;
  for (const t of tickers) {
    try {
      const ref = refs[t] ?? (await edgar.latest10K(t, asOf));
      refs[t] = ref;
      if (!existsSync(P.raw(t))) {
        writeFileSync(P.raw(t), await edgar.download(ref.url));
        fetched++;
      }
      if (ref.exhibit13Url === undefined) ref.exhibit13Url = await edgar.exhibit13(ref);
      if (ref.exhibit13Url && !existsSync(P.rawEx13(t))) writeFileSync(P.rawEx13(t), await edgar.download(ref.exhibit13Url));
      process.stdout.write(`${t} `);
    } catch (err) {
      console.log(`\n  ${t}: ${(err as Error).message}`);
    }
  }
  writeFileSync(refsPath, JSON.stringify(refs, null, 2));
  console.log(`\ndownload: ${fetched} new, ${Object.keys(refs).length} refs (as of ${asOf})`);
}

if (stages.includes("extract")) {
  const refs = loadRefs();
  const prev = readManifest();
  const keep = (prev?.filings ?? []).filter((f) => !tickers.includes(f.ticker));
  const failed: Manifest["failed"] = (prev?.failed ?? []).filter((f) => !tickers.includes(f.ticker));
  const entries: ManifestEntry[] = [];
  for (const t of tickers) {
    const ref = refs[t];
    if (!ref || !existsSync(P.raw(t))) {
      failed.push({ ticker: t, reason: "not downloaded" });
      continue;
    }
    const text = htmlToText(readFileSync(P.raw(t), "utf8"));
    const chunks: Chunk[] = [];
    const sections = {} as ManifestEntry["sections"];
    let ex13Text: string | undefined;
    let usedEx13 = false;
    for (const section of FilingSection.options) {
      let r = extractSection(text, section);
      // Incorporated by reference: take the section from the annual report exhibit instead.
      if (!r.text && r.problem?.startsWith("incorporated by reference") && existsSync(P.rawEx13(t))) {
        ex13Text ??= htmlToText(readFileSync(P.rawEx13(t), "utf8"));
        const fromEx = extractFromExhibit13(ex13Text, section);
        r = fromEx.text ? fromEx : { ...r, problem: `${r.problem}; ${fromEx.problem}` };
        usedEx13 ||= !!fromEx.text;
      }
      const cs = r.text ? chunkSection(r.text, { ticker: t, section, filingDate: ref.filingDate }) : [];
      chunks.push(...cs);
      sections[section] = { chars: r.text?.length ?? 0, chunks: cs.length, method: r.method, problem: r.problem };
    }
    writeChunks(t, chunks);
    entries.push({ ticker: t, cik: ref.cik, accession: ref.accession, filingDate: ref.filingDate, reportDate: ref.reportDate, url: ref.url, exhibit13Url: usedEx13 ? ref.exhibit13Url : null, sections });
    const note = FilingSection.options.map((s) => `${s}:${sections[s].chunks}${sections[s].problem ? "!" : ""}`).join(" ");
    console.log(`${t.padEnd(6)} ${ref.filingDate}  ${note}${FilingSection.options.map((s) => (sections[s].problem ? `  [${s}] ${sections[s].problem.slice(0, 100)}` : "")).join("")}`);
  }
  const filings = [...keep, ...entries].sort((a, b) => a.ticker.localeCompare(b.ticker));
  writeManifest({
    asOf,
    chunker: { targetTokens: TARGET_TOKENS, maxTokens: MAX_TOKENS },
    // Re-extracting invalidates old vectors for those tickers; the embed stage sets this again.
    embedding: stages.includes("embed") ? (prev?.embedding ?? null) : null,
    filings,
    failed: failed.sort((a, b) => a.ticker.localeCompare(b.ticker)),
  });
  const total = filings.reduce((n, f) => n + f.sections["1A"].chunks + f.sections["7"].chunks, 0);
  const gaps = filings.flatMap((f) => FilingSection.options.filter((s) => f.sections[s].problem).map((s) => `${f.ticker}/${s}`));
  console.log(`\nextract: ${filings.length} filings, ${total} chunks; gaps (${gaps.length}): ${gaps.join(", ") || "none"}`);
}

if (stages.includes("embed")) {
  const m = readManifest();
  if (!m) throw new Error("run --stage extract first");
  const res = await embedChunks(config, tickers.filter((t) => readChunks(t).length));
  writeManifest({ ...m, embedding: { model: res.model, dimensions: res.dimensions } });
  console.log(`embed: ${res.chunks} chunks, ${res.tokens} tokens, cost ${res.costUsd === null ? "unknown" : `$${res.costUsd.toFixed(4)}`}, model ${res.model} (${res.dimensions} dims)`);
}

if (stages.includes("upsert")) {
  const m = readManifest();
  if (!m?.embedding) throw new Error("run --stage embed first");
  const res = await upsertToPinecone(config, m.embedding, tickers.filter((t) => readChunks(t).length));
  console.log(`upsert: ${res.vectors} vectors into Pinecone index "${res.index}" (${res.namespaces} namespaces)`);
}

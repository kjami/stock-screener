/**
 * Local hand-scoring page for the judge calibration set.
 *
 *   pnpm judge:score        # then open http://localhost:4317
 *
 * Two pages:
 *   /          hand scoring: each blind item (data/judge/calibration-set.json); scores save to
 *              data/judge/human-scores.json on every click. Never reads the key.
 *   /data      company data: every universe symbol with the frozen data the systems used
 *              (fundamentals snapshot, profile-rule checks, headlines, 10-K sections and chunks).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { z } from "zod";
import { fundamentalsPath, readFundamentalsSnapshot } from "../src/data/fundamentals.ts";
import { newsPath, readNewsSnapshot, snapshotNewsSource } from "../src/data/news.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { loadTestSet } from "../src/eval/testset.ts";
import { readChunks, readManifest } from "../src/filings/store.ts";
import { checkProfile } from "../src/rules/profile.ts";
import { Profile } from "../src/schemas/index.ts";

const PORT = Number(process.env.PORT ?? 4317);
const SET = "data/judge/calibration-set.json";
const SCORES = "data/judge/human-scores.json";
const PAGE = "scripts/scoring/index.html";
const DATA_PAGE = "scripts/scoring/data.html";

// ---------------------------------------------------------------- company data (frozen snapshot the systems used)

const asOf = loadTestSet().fundamentalsSnapshot;
const fundamentals = readFundamentalsSnapshot(fundamentalsPath(asOf));
const rows = new Map(fundamentals.rows.map((r) => [r.ticker, r]));
const news = readNewsSnapshot(newsPath(asOf));
const manifest = readManifest();
const filings = new Map((manifest?.filings ?? []).map((f) => [f.ticker, f]));
const universe = loadUniverse();

/** The same news source the systems read (getNews), so the page shows exactly their headlines. */
const newsSource = snapshotNewsSource({ date: asOf });

const symbols = universe.members
  .map((m) => ({ ticker: m.ticker, name: m.name, sector: m.sector, inSnapshot: rows.has(m.ticker) }))
  .sort((a, b) => a.ticker.localeCompare(b.ticker));

/** Everything the scoring UI shows for a ticker: its universe entry, fundamentals row, why it was dropped and any overrides. */
async function symbolDetail(ticker: string) {
  const member = universe.members.find((m) => m.ticker === ticker);
  if (!member) return null;
  const row = rows.get(ticker) ?? null;
  const dropped = fundamentals.dropped.find((d) => d.ticker === ticker)?.reason ?? null;
  const overrides = fundamentals.overrides.filter((o) => o.ticker === ticker);
  const filing = filings.get(ticker) ?? null;
  return {
    ticker,
    name: member.name,
    sector: member.sector,
    snapshot: { asOf: fundamentals.asOf, provider: fundamentals.provider, fieldMap: fundamentals.fieldMap, row, dropped, overrides },
    rules: row ? Object.fromEntries(Profile.options.map((p) => [p, checkProfile(row, p)])) : null,
    news: { asOf: news.asOf, window: news.window, items: await newsSource.getTopNews(ticker) },
    filing: filing && {
      form: "10-K",
      filingDate: filing.filingDate,
      reportDate: filing.reportDate,
      url: filing.url,
      exhibit13Url: filing.exhibit13Url ?? null,
      sections: filing.sections,
    },
    chunks: readChunks(ticker).map((c) => ({ chunkId: c.chunkId, section: c.section, tokens: c.tokens, text: c.text })),
  };
}

const Entry = z.object({ score: z.number().int().min(1).max(5).nullable(), note: z.string().max(2000) });
const Body = z.object({ scores: z.record(z.string().regex(/^J\d{2}$/), z.object({ faithfulness: Entry, fit: Entry, risk: Entry })) });

const send = (res: import("node:http").ServerResponse, code: number, body: string, type = "application/json") => {
  res.writeHead(code, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
  res.end(body);
};

createServer((req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) return send(res, 200, readFileSync(PAGE, "utf8"), "text/html");
    if (req.method === "GET" && (req.url === "/data" || req.url === "/data.html")) return send(res, 200, readFileSync(DATA_PAGE, "utf8"), "text/html");
    if (req.method === "GET" && req.url === "/api/symbols") return send(res, 200, JSON.stringify({ asOf, symbols }));
    const sym = req.method === "GET" && req.url?.match(/^\/api\/symbol\/([A-Za-z.]{1,8})$/);
    if (sym) {
      symbolDetail(decodeURIComponent(sym[1]!).toUpperCase()).then(
        (detail) => (detail ? send(res, 200, JSON.stringify(detail)) : send(res, 404, JSON.stringify({ error: "unknown symbol" }))),
        (err) => send(res, 500, JSON.stringify({ error: String(err) })),
      );
      return;
    }
    if (req.method === "GET" && req.url === "/api/items") return send(res, 200, readFileSync(SET, "utf8"));
    if (req.method === "GET" && req.url === "/api/scores") return send(res, 200, existsSync(SCORES) ? readFileSync(SCORES, "utf8") : JSON.stringify({ scores: {} }));
    if (req.method === "POST" && req.url === "/api/scores") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const parsed = Body.safeParse(JSON.parse(raw || "{}"));
        if (!parsed.success) return send(res, 400, JSON.stringify({ error: parsed.error.issues[0]?.message }));
        writeFileSync(SCORES, JSON.stringify({ savedAt: new Date().toISOString(), scores: parsed.data.scores }, null, 2) + "\n");
        send(res, 200, JSON.stringify({ ok: true }));
      });
      return;
    }
    send(res, 404, JSON.stringify({ error: "not found" }));
  } catch (err) {
    send(res, 500, JSON.stringify({ error: String(err) }));
  }
}).listen(PORT, "127.0.0.1", () => console.log(`scoring page: http://localhost:${PORT}  ·  company data: http://localhost:${PORT}/data`));

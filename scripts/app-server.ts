/**
 * Local test UI for the screener, built on S1 (the system the decision rule picked).
 *
 *   pnpm app        # then open http://localhost:4320
 *
 * Pick one of the 30 test-set investors or add a mock one, then:
 *   Explore           S1's picks, profile gap and shortlist, streamed as the model writes
 *   search a symbol   its snapshot data and profile check, plus AI alternatives that fit the investor
 *
 * AI calls use the key typed in the page (sent per request in x-llm-provider / x-llm-key headers,
 * never stored or logged by the server), else API_KEY from .env or the deployment's env vars.
 * With neither, the page and data still load but every AI request is refused (401).
 * HOST=0.0.0.0 listens on all interfaces (for a deployment); the default is localhost only.
 *
 * Data is the frozen snapshot the evaluation used (DATA_MODE=live reads Finnhub instead; 10-K passages stay as ingested). Each AI action costs about $0.02–0.03
 * and is logged under runs/<runId>-app (and traced in Langfuse when configured).
 */
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { buildResults } from "./app-results.ts";
import { alternatives, explore, OTHER_SYSTEMS, runSystem, type AppDeps, type AppEvent } from "../src/app/stream.ts";
import { hasApiKey, loadConfigFromProcess, USER_KEY_PROVIDERS, DEFAULT_MODELS, withUserKey, type Config, type UserKeyProvider } from "../src/config.ts";
import { FinnhubClient } from "../src/data/finnhub.ts";
import { fetchFundamentalsSnapshot, fundamentalsPath, liveFundamentalsSource, snapshotFundamentalsSource, writeFundamentalsSnapshot } from "../src/data/fundamentals.ts";
import type { DataSources } from "../src/data/index.ts";
import { liveNewsSource, snapshotNewsSource } from "../src/data/news.ts";
import type { Universe } from "../src/data/universe.ts";
import { loadUniverse } from "../src/data/universe.ts";
import { existsSync } from "node:fs";
import { loadTestSet } from "../src/eval/testset.ts";
import { createFilingIndex } from "../src/filings/search.ts";
import { createRunLogger } from "../src/log.ts";
import { initTracing } from "../src/observability.ts";
import { computeExposure, MAX_SECTOR_WEIGHT, PICK_WEIGHT } from "../src/rules/exposure.ts";
import { BETA_BAND, betaGap, checkProfile, RULES } from "../src/rules/profile.ts";
import { Profile } from "../src/schemas/index.ts";

const PORT = Number(process.env.PORT ?? 4320);
const HOST = process.env.HOST ?? "127.0.0.1";
const PAGE = "scripts/app/index.html";
/** Live fundamentals are fetched once per day and cached here (gitignored), never into data/snapshot. */
const LIVE_FUNDAMENTALS_DIR = "data/cache/fundamentals";

/** Data sources for the app: the frozen snapshot, or live Finnhub data with fundamentals fetched once a day into data/cache. */
async function createAppData(config: Config, universe: Universe): Promise<DataSources> {
  const { fundamentalsMode, newsMode, snapshotDate } = config.data;
  const key = config.data.fundamentalsApiKey ?? config.data.newsApiKey;
  if ((fundamentalsMode === "live" || newsMode === "live") && !key) throw new Error("live data needs FUNDAMENTALS_API_KEY / NEWS_API_KEY in .env");
  const client = key ? new FinnhubClient({ apiKey: key }) : undefined;
  const members = universe.members;
  const today = new Date().toLocaleDateString("en-CA");
  if (fundamentalsMode === "live" && !existsSync(fundamentalsPath(today, LIVE_FUNDAMENTALS_DIR))) {
    // Finnhub allows 60 calls a minute and each stock needs 2, so the first start of the day takes ~4 minutes.
    console.log(`fetching live fundamentals for ${members.length} stocks from Finnhub (cached for today)…`);
    const snap = await fetchFundamentalsSnapshot(client!, members, today, (done, total, t) => {
      if (done % 10 === 0 || done === total) console.log(`  ${done}/${total} ${t}`);
    });
    writeFundamentalsSnapshot(snap, LIVE_FUNDAMENTALS_DIR);
  }
  return {
    universe,
    fundamentals: fundamentalsMode === "live" ? liveFundamentalsSource({ client: client!, members, dir: LIVE_FUNDAMENTALS_DIR }) : snapshotFundamentalsSource({ date: snapshotDate }),
    news: newsMode === "live" ? liveNewsSource({ client: client!, members, onError: (t, err) => console.warn(`news for ${t} failed: ${String(err)}`) }) : snapshotNewsSource({ date: snapshotDate }),
  };
}

const set = loadTestSet();
const base = await loadConfigFromProcess({ keyOptional: true });
// Snapshot (default) is the evaluation's frozen data; DATA_MODE=live (or FUNDAMENTALS_MODE / NEWS_MODE) reads Finnhub.
const config = { ...base, data: { ...base.data, snapshotDate: set.fundamentalsSnapshot } };
const universe = loadUniverse();
const data = await createAppData(config, universe);
const asOf = await data.fundamentals.asOf();
const filings = createFilingIndex(config);
const logger = createRunLogger({ system: "app" });
const tracer = initTracing(config);
const deps: AppDeps = { config, data, filings, logger };

const rows = new Map((await data.fundamentals.getAll()).map((r) => [r.ticker, r]));
/** Fundamentals row for a ticker. */
const lookup = (t: string) => rows.get(t);
/** The profile's beta band as JSON (null for an open end). */
const band = (p: Profile) => ({ min: Number.isFinite(BETA_BAND[p].min) ? BETA_BAND[p].min : null, max: Number.isFinite(BETA_BAND[p].max) ? BETA_BAND[p].max : null });

const cases = set.cases.map((c) => {
  const e = computeExposure(c.input.holdings, lookup);
  return { id: c.id, input: c.input, weightedBeta: e.weightedBeta, mismatch: betaGap(e.weightedBeta, c.input.profile) > 0 };
});
const symbols = universe.members
  .filter((m) => rows.has(m.ticker))
  .map((m) => {
    const r = rows.get(m.ticker)!;
    return { ticker: m.ticker, name: m.name, sector: r.sector, beta: r.beta, dividendYieldPct: r.dividendYieldPct, revenueGrowthPct: r.revenueGrowthPct, freeCashFlowUsd: r.freeCashFlowUsd, rules: Object.fromEntries(Profile.options.map((p) => [p, checkProfile(r, p)])) };
  })
  .sort((a, b) => a.ticker.localeCompare(b.ticker));

/** Sends a complete, uncached response. */
const send = (res: ServerResponse, code: number, body: string, type = "application/json") => {
  res.writeHead(code, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
  res.end(body);
};

/** Reads a JSON request body (at most 100 KB). */
const readBody = (req: IncomingMessage) =>
  new Promise<unknown>((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 100_000) reject(new Error("body too large"));
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
  });

let seq = 0;

/**
 * For the deploy job and keep-alive pings: cheap, no model call. `commit` is the deployed git sha
 * (Render sets RENDER_GIT_COMMIT; GIT_COMMIT is for other hosts), `startedAt` (UTC, ISO) changes on every
 * restart and is what the deploy job compares; `startedAtET` is the same moment in US Eastern time, for people.
 */
const started = new Date();
const health = {
  ok: true,
  commit: process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT ?? null,
  startedAt: started.toISOString(),
  startedAtET: started.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "long" }),
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A request header's first value, trimmed; undefined when absent or empty. */
const header = (req: IncomingMessage, name: string) => {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};

/** The request's own key and provider when it sent one, else the server's; throws 401 when there is none. */
function requestDeps(req: IncomingMessage): AppDeps {
  const key = header(req, "x-llm-key");
  if (key) {
    const provider = (header(req, "x-llm-provider") ?? "openai").toLowerCase();
    if (!(USER_KEY_PROVIDERS as readonly string[]).includes(provider)) throw new HttpError(400, `unsupported provider "${provider}"; use one of ${USER_KEY_PROVIDERS.join(", ")}`);
    const cfg = withUserKey(config, { provider: provider as UserKeyProvider, apiKey: key });
    return { ...deps, config: cfg, filings: deps.filings.withConfig?.(cfg) ?? deps.filings };
  }
  if (!hasApiKey(config)) throw new HttpError(401, "No API key: enter your key in the AI key box at the top of the page (the server has none configured).");
  return deps;
}

/** Streams events as NDJSON, one line each, so the page can render partial picks. */
async function stream(req: IncomingMessage, res: ServerResponse, kind: "explore" | "alternatives") {
  const rdeps = requestDeps(req);
  const keySource = rdeps === deps ? "server" : "user";
  const body = (await readBody(req)) as { input?: unknown; ticker?: string; label?: string; system?: string };
  const other = kind === "explore" && body.system && body.system !== "s1" ? (body.system as keyof typeof OTHER_SYSTEMS) : null;
  if (other && !(other in OTHER_SYSTEMS)) throw new Error(`unknown system ${body.system}`);
  const caseId = `${kind}-${++seq}`;
  res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
  let closed = false;
  res.on("close", () => (closed = true));
  /** Writes one event as an NDJSON line, unless the client has gone. */
  const write = (e: AppEvent) => !closed && res.write(JSON.stringify(e) + "\n");
  try {
    await tracer.traceCase({ name: `app/${kind}`, sessionId: logger.runId, tags: ["app", kind, other ?? "s1"], metadata: { caseId, label: body.label ?? "", system: other ?? "s1", provider: rdeps.config.provider, model: rdeps.config.models.generator, keySource }, input: body }, async () => {
      const events = other ? runSystem(other, body.input, rdeps, caseId) : kind === "explore" ? explore(body.input, rdeps, caseId) : alternatives(body.input, String(body.ticker ?? ""), rdeps, caseId);
      let final: unknown = null;
      for await (const e of events) {
        if (closed) break;
        if (e.type === "done") final = e.output;
        write(e);
      }
      return final;
    });
  } catch (err) {
    const message = err instanceof Error && err.name === "ZodError" ? `invalid input: ${err.message}` : err instanceof Error ? err.message : String(err);
    write({ type: "error", message });
  }
  res.end();
}

createServer((req, res) => {
  const url = req.url ?? "/";
  if (req.method === "GET" && (url === "/" || url === "/index.html")) return send(res, 200, readFileSync(PAGE, "utf8"), "text/html");
  if (req.method === "GET" && url === "/api/meta")
    return send(res, 200, JSON.stringify({ asOf, snapshotDate: set.fundamentalsSnapshot, dataMode: { fundamentals: config.data.fundamentalsMode, news: config.data.newsMode }, rules: RULES, maxSectorWeight: MAX_SECTOR_WEIGHT, pickWeight: PICK_WEIGHT, model: config.models.generator, ai: { serverKey: hasApiKey(config), serverProvider: config.provider, providers: USER_KEY_PROVIDERS, models: Object.fromEntries(USER_KEY_PROVIDERS.map((p) => [p, p === config.provider ? config.models.generator : DEFAULT_MODELS[p].generator])) }, bands: Object.fromEntries(Profile.options.map((p) => [p, band(p)])), cases, symbols }));
  if (req.method === "GET" && url === "/api/results") return send(res, 200, JSON.stringify(buildResults()));
  if ((req.method === "GET" || req.method === "HEAD") && url === "/api/health") return send(res, 200, JSON.stringify(health));
  if (req.method === "POST" && (url === "/api/explore" || url === "/api/alternatives")) {
    stream(req, res, url === "/api/explore" ? "explore" : "alternatives").catch((err) =>
      res.headersSent ? res.end() : send(res, err instanceof HttpError ? err.status : 400, JSON.stringify({ error: err instanceof Error ? err.message : String(err) })),
    );
    return;
  }
  send(res, 404, JSON.stringify({ error: "not found" }));
}).listen(PORT, HOST, () => {
  console.log(`screener test UI: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}  (model ${config.models.generator}, fundamentals ${config.data.fundamentalsMode} ${asOf}, news ${config.data.newsMode}, log ${logger.runId})`);
  if (!hasApiKey(config)) console.warn("no API_KEY set: AI requests are refused unless the page sends its own key");
});

// Ctrl-C locally; SIGTERM is how Docker and Render stop the container.
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, async () => {
    await tracer.shutdown();
    process.exit(0);
  });

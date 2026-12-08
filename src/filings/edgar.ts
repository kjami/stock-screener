/**
 * SEC EDGAR client: finds each company's latest 10-K filed on or before an
 * as-of date and downloads its primary HTML document.
 *
 * SEC asks automated clients to stay under 10 requests/second and to send a
 * descriptive User-Agent. The default is a generic project name; set
 * SEC_USER_AGENT in .env to change it.
 */

export const DEFAULT_SEC_USER_AGENT = "stock-screener-capstone research-bot";

export interface FilingRef {
  ticker: string;
  cik: string;
  /** e.g. 0000200406-26-000016 */
  accession: string;
  form: "10-K";
  filingDate: string;
  /** Fiscal period end the 10-K covers. */
  reportDate: string;
  primaryDocument: string;
  url: string;
  /** Annual report exhibit, when the 10-K incorporates sections from it by reference. */
  exhibit13Url?: string | null;
}

export interface EdgarClientOptions {
  userAgent?: string;
  /** Gap between requests; 150 ms ≈ 6.7/s, under SEC's 10/s. */
  minIntervalMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Tickers whose SEC ticker map points at an entity without the 10-K of
 * record. XOM: in 2026 SEC began mapping XOM to the new ExxonMobil Holdings
 * Corp (CIK 2115436), which has filed no 10-K yet; the FY2025 10-K
 * (filed 2026-02-18) is under Exxon Mobil Corp, CIK 34088.
 */
export const CIK_OVERRIDES: Record<string, { cik: string; reason: string }> = {
  XOM: { cik: "0000034088", reason: "SEC maps XOM to ExxonMobil Holdings Corp (no 10-K yet); 10-K of record is Exxon Mobil Corp" },
};

/** SEC lists share classes with a dash: BRK.B → BRK-B. */
export const secTicker = (ticker: string) => ticker.replace(".", "-");

export class EdgarClient {
  private readonly ua: string;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;
  private queue: Promise<unknown> = Promise.resolve();
  private lastCall = 0;
  private ciks: Map<string, string> | undefined;

  /** Client with SEC-friendly defaults: a User-Agent, 150 ms between calls, 3 retries. */
  constructor(opts: EdgarClientOptions = {}) {
    this.ua = opts.userAgent ?? DEFAULT_SEC_USER_AGENT;
    this.minIntervalMs = opts.minIntervalMs ?? 150;
    this.maxRetries = opts.maxRetries ?? 3;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** Serialised, throttled GET with retry on 429/5xx. */
  private get(url: string): Promise<Response> {
    /** One request, waiting for the rate limit and retrying 429/5xx with exponential backoff. */
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const wait = this.lastCall + this.minIntervalMs - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        this.lastCall = Date.now();
        const res = await this.fetchImpl(url, { headers: { "User-Agent": this.ua, "Accept-Encoding": "gzip, deflate" } });
        if (res.ok) return res;
        if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
          continue;
        }
        throw new Error(`EDGAR ${res.status} for ${url}`);
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** The company's 10-digit SEC CIK, from SEC's ticker list (cached) or a manual override. */
  async cikFor(ticker: string): Promise<string> {
    const override = CIK_OVERRIDES[ticker];
    if (override) return override.cik;
    if (!this.ciks) {
      const data = (await (await this.get("https://www.sec.gov/files/company_tickers.json")).json()) as Record<string, { cik_str: number; ticker: string }>;
      this.ciks = new Map(Object.values(data).map((e) => [e.ticker.toUpperCase(), String(e.cik_str).padStart(10, "0")]));
    }
    const cik = this.ciks.get(secTicker(ticker));
    if (!cik) throw new Error(`no SEC CIK for ${ticker}`);
    return cik;
  }

  /** Latest original 10-K (not 10-K/A) filed on or before `asOf`. */
  async latest10K(ticker: string, asOf: string): Promise<FilingRef> {
    const cik = await this.cikFor(ticker);
    const sub = (await (await this.get(`https://data.sec.gov/submissions/CIK${cik}.json`)).json()) as {
      filings: { recent: { form: string[]; accessionNumber: string[]; filingDate: string[]; reportDate: string[]; primaryDocument: string[] } };
    };
    const r = sub.filings.recent;
    let best = -1;
    for (let i = 0; i < r.form.length; i++) {
      if (r.form[i] !== "10-K" || r.filingDate[i]! > asOf) continue;
      if (best < 0 || r.filingDate[i]! > r.filingDate[best]!) best = i;
    }
    if (best < 0) throw new Error(`no 10-K for ${ticker} filed on or before ${asOf}`);
    const accession = r.accessionNumber[best]!;
    const primaryDocument = r.primaryDocument[best]!;
    return {
      ticker,
      cik,
      accession,
      form: "10-K",
      filingDate: r.filingDate[best]!,
      reportDate: r.reportDate[best]!,
      primaryDocument,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll("-", "")}/${primaryDocument}`,
    };
  }

  /**
   * URL of the filing's EX-13 (annual report to shareholders), or null.
   * Some banks and IBM put MD&A and risk factors there instead of the 10-K body.
   */
  async exhibit13(ref: FilingRef): Promise<string | null> {
    const base = `https://www.sec.gov/Archives/edgar/data/${Number(ref.cik)}/${ref.accession.replaceAll("-", "")}`;
    const html = await this.download(`${base}/${ref.accession}-index.htm`);
    for (const row of html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, "").trim());
      if (!/^EX-13(\.\d+)?$/i.test(cells[3] ?? "")) continue;
      const href = row.match(/href="([^"]+)"/)?.[1];
      if (href && /\.html?$/i.test(href)) return `https://www.sec.gov${href.replace(/^\/ix\?doc=/, "")}`;
    }
    return null;
  }

  /** Downloads a document as text. */
  async download(url: string): Promise<string> {
    return (await this.get(url)).text();
  }
}

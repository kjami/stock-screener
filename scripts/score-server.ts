/**
 * Local hand-scoring page for the judge calibration set.
 *
 *   pnpm judge:score        # then open http://localhost:4317
 *
 * Shows each blind item (data/judge/calibration-set.json) and saves scores
 * to data/judge/human-scores.json on every click. Never reads the key.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { z } from "zod";

const PORT = Number(process.env.PORT ?? 4317);
const SET = "data/judge/calibration-set.json";
const SCORES = "data/judge/human-scores.json";
const PAGE = "scripts/scoring/index.html";

const Entry = z.object({ score: z.number().int().min(1).max(5).nullable(), note: z.string().max(2000) });
const Body = z.object({ scores: z.record(z.string().regex(/^J\d{2}$/), z.object({ faithfulness: Entry, fit: Entry, risk: Entry })) });

const send = (res: import("node:http").ServerResponse, code: number, body: string, type = "application/json") => {
  res.writeHead(code, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
  res.end(body);
};

createServer((req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) return send(res, 200, readFileSync(PAGE, "utf8"), "text/html");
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
}).listen(PORT, "127.0.0.1", () => console.log(`scoring page: http://localhost:${PORT}`));

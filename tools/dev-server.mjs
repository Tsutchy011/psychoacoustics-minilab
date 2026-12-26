#!/usr/bin/env node
// Local test server for psychoacoustics-minilab.
// It serves the site and runs the real Worker (server/src/index.js) on a local SQLite file,
// so every page, including class results, works without a Cloudflare account.
// Needs only Node 18+ and Python 3 (for SQLite). Nothing to install.
//
//   node tools/dev-server.mjs [port] [--fake-ai]   → http://127.0.0.1:8790/  (this computer only)
//
// Test controls, for seeing how the pages cope with a bad connection:
//   /__dev/fail?n=3       the next 3 API requests answer 503
//   /__dev/delay?ms=3000  every API reply waits 3 seconds (ms=0 turns it off)
//   /__dev/reset          deletes every class, result and list of a teacher code in the local database
//   /__dev/status         shows the current settings

import http from "node:http";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openD1, ensureWebCrypto } from "./d1-local/d1.mjs";
import worker from "../server/src/index.js";

ensureWebCrypto();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "127.0.0.1";
const PORT = Number(process.argv.slice(2).find(a => /^\d+$/.test(a)) || process.env.PORT || 8790);
const DB_DIR = path.join(ROOT, "tools", ".dev");
const MAX_API_BODY = 4_000_000;  // the Worker has its own limits (2 KB to 3 MB); this only protects the dev server

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".ico": "image/x-icon", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
  ".ogg": "audio/ogg", ".flac": "audio/flac", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8",
  ".woff2": "font/woff2", ".woff": "font/woff", ".pdf": "application/pdf", ".webmanifest": "application/manifest+json",
  ".xml": "application/xml; charset=utf-8", ".csv": "text/csv; charset=utf-8",
};
const HIDDEN_TOP = new Set(["server", "tools", "node_modules"]);   // never served as pages
const DROP_HEADERS = new Set(["host", "connection", "keep-alive", "transfer-encoding", "content-length", "upgrade", "expect", "proxy-connection"]);

await mkdir(DB_DIR, { recursive: true });
const DB = await openD1(path.join(DB_DIR, "minilab.sqlite"));
await DB.exec(await readFile(path.join(ROOT, "server", "schema.sql"), "utf8"));
const env = { DB, ALLOW_LOCALHOST: "1", ALLOWED_ORIGINS: "" };
// New handouts a minute (the Worker's default is 60): the browser tests make many (playwright.config.mjs).
if (/^\d+$/.test(process.env.CREATE_PER_MIN || "")) env.BOX_PER_MIN = env.CREATE_PER_MIN = process.env.CREATE_PER_MIN;
// --fake-ai (or FAKE_AI=1): a stand-in for Workers AI, so the survey's AI buttons can be tried offline.
if (process.argv.includes("--fake-ai") || process.env.FAKE_AI === "1") env.AI = fakeAi();

function fakeAi() {
  return {
    async run(model, input) {
      await new Promise(r => setTimeout(r, 600));
      const user = String(input.messages.at(-1).content);
      const lines = user.split("\n").filter(l => /^\d+\. /.test(l)).map(l => l.replace(/^\d+\. /, ""));
      const ja = /[\u3040-\u30ff\u4e00-\u9fff]/.test(input.messages[0].content);
      if (input.response_format && input.response_format.json_schema.properties.stimuli) return { response: { stimuli: fakeStimuli(user, ja) } };
      if (input.response_format) {
        const half = Math.ceil(lines.length / 2);
        const nums = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i + 1);
        return { response: { groups: [
          { name: ja ? "（試験用）前半の回答" : "(test) first half", items: nums(0, half) },
          { name: ja ? "（試験用）後半の回答" : "(test) second half", items: nums(half, lines.length) },
        ] } };
      }
      const head = ja ? `・（試験用の要約）${lines.length}件の回答がありました。` : `- (test summary) ${lines.length} answers.`;
      const first = lines[0] ? (ja ? `・最初の回答：「${lines[0].slice(0, 30)}」` : `- First answer: "${lines[0].slice(0, 30)}"`) : "";
      return { response: [head, first].filter(Boolean).join("\n") };
    },
  };
}
/** Notes put into their places: what stands after 「1番」 (or "1") in them goes to the question with that number in its name. */
function fakeStimuli(user, ja) {
  const memo = user.split(ja ? "■ 教員のメモ" : "## The teacher's notes")[1].split(ja ? "■ きまり" : "## Rules")[0];
  return [...user.matchAll(/^(Q\d+)[：:] ?([^［[\n]*)/gm)].flatMap(([, q, title]) => {
    const n = (title.match(/\d+/g) || []).pop(), m = n && memo.match(new RegExp(`(?:^|\\D)${n}${ja ? "番" : ""}[\\s：:.]*([^、,\\n（(]+)`));
    return m ? [{ q, row: "", from: `${n}${ja ? "番" : ""} ${m[1].trim()}`, stimulus: m[1].trim() + (ja ? "（試験用）" : " (test)"), answer: m[1].trim() }] : [];
  });
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
await worker.scheduled({ scheduledTime: Date.now(), cron: "dev" }, env, ctx);   // tidy expired classes on start
setInterval(() => worker.scheduled({ scheduledTime: Date.now(), cron: "dev" }, env, ctx).catch(() => {}), 3_600_000).unref();

let failNext = 0;
let delayMs = 0;
const intParam = (v, lo, hi, dflt) => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

function sendText(res, status, text, extra = {}) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra });
  res.end(text);
}
function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > limit) { resolve(null); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function serveApi(req, res, url) {
  if (failNext > 0) {
    failNext--;
    return sendJson(res, 503, { ok: false, error: "dev_fail" });
  }
  if (delayMs) await new Promise(r => setTimeout(r, delayMs));
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const body = hasBody ? await readRaw(req, MAX_API_BODY) : undefined;
  if (body === null) return sendJson(res, 413, { ok: false, error: "too_large" });
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || DROP_HEADERS.has(k)) continue;
    for (const one of Array.isArray(v) ? v : [v]) headers.append(k, one);
  }
  const request = new Request(`http://${HOST}:${PORT}${req.url}`, { method: req.method, headers, body });
  const response = await worker.fetch(request, env, ctx);
  const out = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(out);
  console.log(`${req.method} ${url.pathname} → ${response.status}`);   // never the body
}

async function serveDev(res, url) {
  if (url.pathname === "/__dev/fail") failNext = intParam(url.searchParams.get("n"), 0, 1000, 1);
  else if (url.pathname === "/__dev/delay") delayMs = intParam(url.searchParams.get("ms"), 0, 60_000, 0);
  else if (url.pathname === "/__dev/reset") await DB.exec("DELETE FROM submissions; DELETE FROM surveys; DELETE FROM sessions; DELETE FROM box_parts; DELETE FROM boxes;");
  else if (url.pathname !== "/__dev/status") return sendText(res, 404, "Not found");
  const sessions = await DB.prepare("SELECT COUNT(*) AS c FROM sessions").first("c");
  const results = await DB.prepare("SELECT COUNT(*) AS c FROM submissions").first("c");
  const boxes = await DB.prepare("SELECT COUNT(*) AS c FROM boxes").first("c");
  sendJson(res, 200, { ok: true, failNext, delayMs, sessions, results, boxes });
}

async function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return sendText(res, 400, "Bad request"); }
  if (rel.includes("\0") || rel.includes("\\")) return sendText(res, 400, "Bad request");
  const parts = rel.split("/").filter(Boolean);
  if (parts.some(p => p === ".." || p.startsWith(".")) || (parts.length && HIDDEN_TOP.has(parts[0]))) {
    return sendText(res, 404, "Not found");
  }
  let file = path.join(ROOT, ...parts);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return sendText(res, 404, "Not found");
  let st = await stat(file).catch(() => null);
  if (st?.isDirectory()) {
    // Folders need the trailing slash so that relative links inside the page work.
    if (!url.pathname.endsWith("/")) return sendText(res, 301, "", { Location: url.pathname + "/" + url.search });
    file = path.join(file, "index.html");
    st = await stat(file).catch(() => null);
  }
  if (!st?.isFile()) return sendText(res, 404, "Not found");
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
    "Content-Length": st.size,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (url.pathname === "/v1" || url.pathname.startsWith("/v1/")) return await serveApi(req, res, url);
    if (url.pathname.startsWith("/__dev/")) return await serveDev(res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "Method not allowed", { Allow: "GET, HEAD" });
    return await serveStatic(req, res, url);
  } catch (e) {
    console.error("dev server error:", e?.message || e);
    if (!res.headersSent) sendText(res, 500, "Internal error");
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MiniLab (local): http://${HOST}:${PORT}/`);
  console.log("Class results are kept in tools/.dev/minilab.sqlite. Stop with Ctrl+C.");
});

async function stop() {
  server.close();
  await DB.close().catch(() => {});
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

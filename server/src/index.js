// psychoacoustics-minilab server: a Cloudflare Worker with a D1 (SQLite) database.
//
// It only passes anonymous result strings from students' phones to the teacher's page:
//   teacher  POST /v1/sessions                  → creates a class handout (sid + teacher key)
//   student  GET  /v1/sessions/{sid}            → what to show (experiment, language, form link)
//   student  POST /v1/sessions/{sid}/submit     → one result string per device (resend = replace)
//   teacher  POST /v1/sessions/{sid}/results    → results changed since a time (polled every few seconds)
//   teacher  POST /v1/sessions/{sid}/update | exclude | delete
// POST bodies are JSON sent as text/plain (a "simple" CORS request: no preflight).
// Nothing here logs bodies, keys, values or IP addresses. Uses Web APIs only.

import { COLLECT_IDS, isResult } from "../../js/formats.js";

export const VERSION = "0.1.0";

const MAX_BODY = 2048;                                  // bytes
const SID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"; // 31 characters, no 0/1/i/l/o
const SID_LEN = 7;                                      // 31^7 ≈ 2.75e10
const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,40}$/;
const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const GFORM_RE = /^[A-Za-z0-9_-]{10,120}$/;
const ENTRY_RE = /^\d{4,12}$/;
const DAY_MS = 86_400_000;
const RESEND_GAP_MS = 6_000;                            // a changed value at most every 6 s per device
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;
const MAX_EXCLUDE = 500;
const SQL_CHUNK = 50;                                   // D1 allows 100 bound values per statement

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code) => { throw new HttpError(status, code); };
const BAD = () => fail(400, "bad_request");
const ok = (extra = {}, status = 200) => ({ status, body: { ok: true, ...extra } });

const limitOf = (env, name, dflt) => {
  const v = Number(env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};

// ---------------------------------------------------------------- entry points

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...cors, "Cache-Control": "no-store" } });
    }
    try {
      const { status, body } = await route(request, env);
      return reply(body, status, cors);
    } catch (e) {
      if (e instanceof HttpError) return reply({ ok: false, error: e.code }, e.status, cors);
      // Unexpected failure (for example the database is unreachable). Say nothing about the request.
      return reply({ ok: false, error: "internal" }, 500, cors);
    }
  },

  // Daily (see [triggers] in wrangler.toml): delete expired sessions and their results.
  async scheduled(event, env) {
    await cleanup(env, Date.now());
  },
};

export async function cleanup(env, now) {
  const [subs, sess] = await env.DB.batch([
    env.DB.prepare("DELETE FROM submissions WHERE sid IN (SELECT sid FROM sessions WHERE expires_at <= ?)").bind(now),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
  ]);
  return { submissions: subs.meta.changes, sessions: sess.meta.changes };
}

function reply(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...cors,
    },
  });
}

// ---------------------------------------------------------------- CORS

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = String(env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim().replace(/\/+$/, "")).filter(Boolean);
  if (list.includes(origin)) return origin;
  if (env.ALLOW_LOCALHOST === "1" && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(origin)) return origin;
  return null;
}

function corsHeaders(request, env) {
  const h = { Vary: "Origin" };
  const origin = allowedOrigin(request.headers.get("Origin"), env);
  if (origin) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

// ---------------------------------------------------------------- routing

const ACTIONS = { submit, results, update, exclude, delete: remove };

async function route(request, env) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  if (path === "/v1/health" && method === "GET") return ok({ version: VERSION });
  if (path === "/v1/sessions" && method === "POST") return create(request, env);
  const m = path.match(/^\/v1\/sessions\/([^/]+)(?:\/([a-z]+))?$/);
  if (m) {
    const [, raw, action] = m;
    const sid = raw.toLowerCase();                       // codes are typed by hand: any case is fine
    if (!action && method === "GET") return show(sid, env);
    if (action && method === "POST" && Object.hasOwn(ACTIONS, action)) {
      const body = await readBody(request);
      return ACTIONS[action](sid, body, env);
    }
  }
  fail(404, "not_found");
}

async function readBody(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY) fail(413, "too_large");
  let text = "";
  if (request.body) {
    // Content-Length may be missing (chunked) or wrong, so count the bytes as they arrive.
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        try { await reader.cancel(); } catch { /* ignore */ }
        fail(413, "too_large");
      }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.byteLength; }
    text = new TextDecoder().decode(all);
  }
  let data;
  try { data = JSON.parse(text); } catch { BAD(); }
  if (!data || typeof data !== "object" || Array.isArray(data)) BAD();
  return data;
}

// ---------------------------------------------------------------- helpers

function randomSid() {
  const limit = 256 - (256 % SID_ALPHABET.length);   // 248: keeps every character equally likely
  let out = "";
  while (out.length < SID_LEN) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && out.length < SID_LEN) out += SID_ALPHABET[b % SID_ALPHABET.length];
    }
  }
  return out;
}

function randomKey() {
  let s = "";
  for (const b of crypto.getRandomValues(new Uint8Array(16))) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");   // 22 characters
}

async function sha256hex(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Compares two strings without stopping at the first difference.
function sameText(a, b) {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) | 0) ^ (b.charCodeAt(i) | 0);
  return diff === 0;
}

// Plain one-line text: control characters become spaces, runs of spaces shrink to one,
// at most `max` characters (counted as code points, so no half emoji).
function cleanText(v, max) {
  if (typeof v !== "string") return "";
  const one = v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/ {2,}/g, " ").trim();
  return [...one].slice(0, max).join("").trim();
}

function cleanLink(v) {
  const none = { mode: "none" };
  if (!v || typeof v !== "object" || Array.isArray(v)) return none;
  if (v.mode === "gform") {
    const form = typeof v.form === "string" ? v.form.trim() : "";
    const entry = typeof v.entry === "string" || typeof v.entry === "number" ? String(v.entry).trim() : "";
    return GFORM_RE.test(form) && ENTRY_RE.test(entry) ? { mode: "gform", form, entry } : none;
  }
  if (v.mode === "page") {
    const raw = typeof v.url === "string" ? v.url.trim() : "";
    if (!/^https:\/\//i.test(raw) || raw.length > 500) return none;
    let u;
    try { u = new URL(raw); } catch { return none; }
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password || u.href.length > 500) return none;
    const out = { mode: "page", url: u.href };
    const label = cleanText(v.label, 40);
    if (label) out.label = label;
    return out;
  }
  return none;
}

export function cleanConfig(v) {
  const c = v && typeof v === "object" && !Array.isArray(v) ? v : {};
  return { title: cleanText(c.title, 80), lang: c.lang === "en" ? "en" : "ja", link: cleanLink(c.link) };
}

function readConfig(text) {
  try { return cleanConfig(JSON.parse(text)); } catch { return cleanConfig({}); }
}

function parseDays(v) {
  if (v === undefined || v === null) return null;
  if (!Number.isInteger(v) || v < 1 || v > MAX_DAYS) BAD();
  return v;
}

const view = s => ({ exp: s.exp, config: readConfig(s.config), open: !!s.open, expires_at: s.expires_at });

async function loadSession(env, sid, now) {
  if (!SID_RE.test(sid)) fail(404, "not_found");
  const s = await env.DB
    .prepare("SELECT sid, admin_hash, exp, config, open, devices, created_at, expires_at FROM sessions WHERE sid = ?")
    .bind(sid).first();
  if (!s || s.expires_at <= now) fail(404, "not_found");
  return s;
}

async function loadOwned(env, sid, body, now) {
  const s = await loadSession(env, sid, now);
  if (typeof body.key !== "string" || !KEY_RE.test(body.key)) fail(403, "bad_key");
  if (!sameText(await sha256hex(body.key), s.admin_hash)) fail(403, "bad_key");
  return s;
}

// ---------------------------------------------------------------- handlers

async function create(request, env) {
  const body = await readBody(request);
  const now = Date.now();
  if (typeof body.exp !== "string" || !COLLECT_IDS.includes(body.exp)) BAD();
  const days = parseDays(body.days) ?? DEFAULT_DAYS;
  const config = cleanConfig(body.config);

  // How fast new sessions may be made.
  if (env.CREATE_LIMITER && typeof env.CREATE_LIMITER.limit === "function") {
    // Cloudflare's rate limiting binding counts per address; the address is not stored anywhere.
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const { success } = await env.CREATE_LIMITER.limit({ key: "create:" + ip });
    if (!success) fail(429, "too_fast");
  } else {
    // Without the binding: an overall limit per minute.
    const recent = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions WHERE created_at > ?").bind(now - 60_000).first("c");
    if (recent >= limitOf(env, "CREATE_PER_MIN", 60)) fail(429, "too_fast");
  }

  // How many live sessions may exist. The rowid span is a cheap upper bound of the row count
  // (each single MIN/MAX subquery reads one row), so the counting query, which reads rows,
  // only runs when the table is large.
  const maxSessions = limitOf(env, "MAX_SESSIONS", 20_000);
  const span = await env.DB
    .prepare("SELECT COALESCE((SELECT MAX(rowid) FROM sessions) - (SELECT MIN(rowid) FROM sessions) + 1, 0) AS c")
    .first("c");
  if (span >= maxSessions) {
    const live = await env.DB
      .prepare("SELECT COUNT(*) AS c FROM (SELECT 1 FROM sessions WHERE expires_at > ? LIMIT ?)")
      .bind(now, maxSessions).first("c");
    if (live >= maxSessions) fail(507, "full");
  }

  const key = randomKey();
  const hash = await sha256hex(key);
  const expires = now + days * DAY_MS;
  for (let tries = 0; tries < 8; tries++) {
    const sid = randomSid();
    const r = await env.DB
      .prepare("INSERT INTO sessions (sid, admin_hash, exp, config, open, devices, created_at, expires_at)"
        + " VALUES (?, ?, ?, ?, 1, 0, ?, ?) ON CONFLICT(sid) DO NOTHING")
      .bind(sid, hash, body.exp, JSON.stringify(config), now, expires).run();
    if (r.meta.changes === 1) return ok({ sid, key, exp: body.exp, config, open: true, expires_at: expires }, 201);
  }
  throw new Error("no free session id");   // 8 collisions in a row: practically impossible
}

async function show(sid, env) {
  const s = await loadSession(env, sid, Date.now());
  return ok({ sid: s.sid, ...view(s) });
}

async function submit(sid, body, env) {
  const now = Date.now();
  const { device, value } = body;
  if (typeof device !== "string" || !DEVICE_RE.test(device) || typeof value !== "string") BAD();
  const s = await loadSession(env, sid, now);

  const row = await env.DB.prepare("SELECT value, n, updated_at FROM submissions WHERE sid = ? AND device = ?")
    .bind(sid, device).first();
  // The same value again (e.g. the first reply was lost): already stored, nothing to do.
  if (row && row.value === value) return ok({ n: row.n, same: true });
  if (!s.open) fail(409, "closed");
  if (!isResult(s.exp, value)) BAD();

  if (row) {
    if (now - row.updated_at < RESEND_GAP_MS) fail(429, "too_fast");
    await env.DB.prepare("UPDATE submissions SET value = ?, n = n + 1, updated_at = ? WHERE sid = ? AND device = ?")
      .bind(value, now, sid, device).run();
    return ok({ n: row.n + 1 });
  }

  if (s.devices >= limitOf(env, "MAX_DEVICES", 500)) fail(507, "full");
  const ins = await env.DB
    .prepare("INSERT INTO submissions (sid, device, value, omit, n, updated_at) VALUES (?, ?, ?, 0, 1, ?)"
      + " ON CONFLICT(sid, device) DO NOTHING")
    .bind(sid, device, value, now).run();
  if (ins.meta.changes === 1) {
    await env.DB.prepare("UPDATE sessions SET devices = devices + 1 WHERE sid = ?").bind(sid).run();
    return ok({ n: 1 });
  }
  // Another request from the same device got in first.
  const again = await env.DB.prepare("SELECT value, n FROM submissions WHERE sid = ? AND device = ?")
    .bind(sid, device).first();
  if (again && again.value === value) return ok({ n: again.n, same: true });
  fail(429, "too_fast");
}

async function results(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  let since = 0;
  if (body.since !== undefined && body.since !== null) {
    if (typeof body.since !== "number" || !Number.isFinite(body.since) || body.since < 0) BAD();
    since = Math.floor(body.since);
  }
  const r = await env.DB
    .prepare("SELECT device, value, omit, n, updated_at FROM submissions WHERE sid = ? AND updated_at > ? ORDER BY updated_at")
    .bind(sid, since).all();
  const items = r.results.map(x => ({ device: x.device, value: x.value, omit: !!x.omit, n: x.n, updated_at: x.updated_at }));
  return ok({ now, ...view(s), devices: s.devices, items });
}

async function update(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  let config = readConfig(s.config);
  let open = !!s.open;
  let expires = s.expires_at;
  if (body.config !== undefined) config = cleanConfig(body.config);
  if (body.open !== undefined) {
    if (typeof body.open !== "boolean") BAD();
    open = body.open;
  }
  const days = parseDays(body.days);
  if (days !== null) expires = now + days * DAY_MS;
  await env.DB.prepare("UPDATE sessions SET config = ?, open = ?, expires_at = ? WHERE sid = ?")
    .bind(JSON.stringify(config), open ? 1 : 0, expires, sid).run();
  return ok({ config, open, expires_at: expires });
}

async function exclude(sid, body, env) {
  const now = Date.now();
  await loadOwned(env, sid, body, now);
  const list = body.devices;
  if (!Array.isArray(list) || !list.length || list.length > MAX_EXCLUDE) BAD();
  if (!list.every(d => typeof d === "string" && DEVICE_RE.test(d)) || typeof body.omit !== "boolean") BAD();
  const ids = [...new Set(list)];
  const stmts = [];
  for (let i = 0; i < ids.length; i += SQL_CHUNK) {
    const part = ids.slice(i, i + SQL_CHUNK);
    stmts.push(env.DB
      .prepare(`UPDATE submissions SET omit = ?, updated_at = ? WHERE sid = ? AND device IN (${part.map(() => "?").join(", ")})`)
      .bind(body.omit ? 1 : 0, now, sid, ...part));
  }
  const res = await env.DB.batch(stmts);
  return ok({ changed: res.reduce((a, r) => a + (r.meta.changes || 0), 0) });
}

async function remove(sid, body, env) {
  const now = Date.now();
  await loadOwned(env, sid, body, now);
  if (body.what !== "results" && body.what !== "session") BAD();
  const stmts = [env.DB.prepare("DELETE FROM submissions WHERE sid = ?").bind(sid)];
  stmts.push(body.what === "session"
    ? env.DB.prepare("DELETE FROM sessions WHERE sid = ?").bind(sid)
    : env.DB.prepare("UPDATE sessions SET devices = 0 WHERE sid = ?").bind(sid));
  const [subs] = await env.DB.batch(stmts);
  return ok({ deleted: subs.meta.changes });   // number of results deleted
}

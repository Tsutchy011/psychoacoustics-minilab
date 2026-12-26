// psychoacoustics-minilab server: a Cloudflare Worker with a D1 (SQLite) database.
//
// It only passes anonymous result strings from students' phones to the teacher's page:
//   teacher  POST /v1/sessions                  → creates a class handout (sid + teacher key)
//   student  GET  /v1/sessions/{sid}            → what to show (experiment, language, form link; a survey's questions)
//   student  POST /v1/sessions/{sid}/submit     → one result string per device (resend = replace; the answers of a
//                                                 survey also while they are given: js/survey/form.js receive)
//   teacher  POST /v1/sessions/{sid}/results    → results changed since a time (polled every few seconds)
//   teacher  POST /v1/sessions/{sid}/update | exclude | delete
//   teacher  POST /v1/sessions/{sid}/rekey      → another key for the teacher; the old one stops working
// Surveys (exp = "survey", js/survey/form.js):
//   teacher  POST /v1/sessions/{sid}/publish    → the class results students may see (made on the teacher's page)
//   student  GET  /v1/sessions/{sid}/view       → those results, if newer than ?since=, and what the teacher opened
//                                                 (sections of the survey that students wait for, as well)
//   teacher  POST /v1/sessions/{sid}/summarize  → an AI summary of free-text answers (Workers AI, optional)
//   teacher  POST /v1/sessions/{sid}/stimuli    → what was played in each question, from the teacher's notes (the same AI;
//                                                 js/survey/stimulus.js)
//   teacher  POST /v1/sessions/{sid}/form       → the questions with corrected wording (the same questions, choices
//                                                 and settings: js/survey/form.js shapeChange)
// 授業パック (exp = "pack", js/lesson-pack.js): the codes of several surveys and experiments behind one student
// link, the places where students wait for the teacher, and the settings of the class's reaction paper. It takes no
// results (each step keeps its own); creating or changing one checks that its steps exist. The teacher lets students
// go on with POST /v1/sessions/{sid}/update { wait: { before, open } }.
// 教員コード: POST /v1/box/create | read | write | delete, a teacher's list for several devices, encrypted (server/src/box.js).
// POST bodies are JSON sent as text/plain (a "simple" CORS request: no preflight).
// Nothing here logs bodies, keys, values or IP addresses. Uses Web APIs only.

import { COLLECT_IDS, isResult } from "../../js/formats.js";
import {
  SURVEY, FormError, cleanForm, studentForm, receive, answerKey, LIMITS, itemById, shapeChange,
} from "../../js/survey/form.js";
import { PUB_MAX } from "../../js/survey/aggregate.js";
import { MEMO_MAX, REPLY, aiMessages, cleanMemo, readReply } from "../../js/survey/stimulus.js";
import { PACK, PackError, cleanPack, packConfig, setWait } from "../../js/lesson-pack.js";
import { BAD, DAY_MS, HttpError, KEY_RE, fail, limitOf, ok, readBody, sameText, sha256hex } from "./http.js";
import { box, cleanBoxes } from "./box.js";
import { VERSION } from "./version.js";

const BODY_LIMIT = {                                    // bytes (UTF-8: Japanese takes 3 bytes a character); the others: readBody
  create: 80_000,                                       // a survey's questions (≤ 64,000 bytes as JSON) and settings
  form: 160_000,                                        // the same questions with their wording corrected, and as they were
  submit: LIMITS.submitBytes,                           // a survey's answers (≤ 8,000 characters)
  publish: 160_000,                                     // class results for students (≤ 48,000 characters)
  summarize: 64_000,                                    // free-text answers for the AI summary (≤ 12,000 characters)
  stimuli: 4 * MEMO_MAX,                                // a teacher's notes on what was played (≤ 4,000 characters)
};
const PACK_BODY = 16_000;                               // an update that carries a pack: step names, lines of waiting pages
const SID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"; // 31 characters, no 0/1/i/l/o
const SID_LEN = 7;                                      // 31^7 ≈ 2.75e10
const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,40}$/;
const GFORM_RE = /^[A-Za-z0-9_-]{10,120}$/;
const ENTRY_RE = /^\d{4,12}$/;
const RESEND_GAP_MS = 6_000;                            // a changed value at most every 6 s per device (not answers being given)
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;
const MAX_EXCLUDE = 500;
const SQL_CHUNK = 50;                                   // D1 allows 100 bound values per statement
const PUBLISH_GAP_MS = 2_000;                           // the teacher's page sends student results at most this often

// AI summaries, and notes put into their places (Workers AI). Without an [ai] binding in wrangler.toml the buttons answer "no_ai".
// Tried in this order (checked on the free plan, 2026-12-11: good Japanese summaries and JSON groups,
// about 10 Neurons for 6 short answers with the first one). A model the account cannot use is skipped.
const AI_MODELS = [
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
  "@cf/openai/gpt-oss-20b",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-3.1-8b-instruct-fast",
];
const AI_TEXTS = 300;                                   // answers per request
const AI_TEXT_CHARS = 500;                              // characters per answer
const AI_TOTAL_CHARS = 12_000;                          // characters per request
const AI_PER_SURVEY = 20;                               // requests per survey per day (UTC)
const AI_PER_DAY = 100;                                 // requests per day for the whole server (about the free 10,000 Neurons)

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
      if (e instanceof HttpError) return reply({ ok: false, error: e.code, ...(e.extra || {}) }, e.status, cors);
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
  const weekAgo = new Date(now - 7 * DAY_MS).toISOString().slice(0, 10);
  const [subs, surv, sess] = await env.DB.batch([
    env.DB.prepare("DELETE FROM submissions WHERE sid IN (SELECT sid FROM sessions WHERE expires_at <= ?)").bind(now),
    env.DB.prepare("DELETE FROM surveys WHERE sid IN (SELECT sid FROM sessions WHERE expires_at <= ?) OR sid NOT IN (SELECT sid FROM sessions)").bind(now),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM ai_uses WHERE day < ?").bind(weekAgo),
  ]);
  const out = { submissions: subs.meta.changes, surveys: surv.meta.changes, sessions: sess.meta.changes, boxes: 0 };
  // (apart from the rest: students' answers go on time also where schema.sql was not run again after an update)
  try { out.boxes = await cleanBoxes(env, now); } catch { /* no such tables */ }
  return out;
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

const ACTIONS = { submit, results, update, exclude, delete: remove, rekey, publish, summarize, stimuli, form: fixWording };

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  if (path === "/v1/health" && method === "GET") return ok({ version: VERSION });
  if (path === "/v1/sessions" && method === "POST") return create(request, env);
  if (path.startsWith("/v1/box/") && method === "POST") return box(path.slice(8), request, env);
  const m = path.match(/^\/v1\/sessions\/([^/]+)(?:\/([a-z]+))?$/);
  if (m) {
    const [, raw, action] = m;
    const sid = raw.toLowerCase();                       // codes are typed by hand: any case is fine
    if (!action && method === "GET") return show(sid, env);
    if (action === "view" && method === "GET") return pubView(sid, url.searchParams.get("since"), env);
    if (action && method === "POST" && Object.hasOwn(ACTIONS, action)) {
      const body = await readBody(request, BODY_LIMIT[action], action === "update" ? PACK_BODY : 0);
      return ACTIONS[action](sid, body, env);
    }
  }
  fail(404, "not_found");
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

// A pack keeps its steps and reaction-paper settings in its config (nothing there is secret: students get it all).
function readPack(text) {
  try { return packConfig(JSON.parse(text)); } catch { return packConfig({}); }
}
const configOf = s => (s.exp === PACK ? readPack(s.config) : readConfig(s.config));

/** A pack's steps as sent (cleanPack) → with each step's experiment, once every code is known and still open. */
async function packSteps(env, steps, now) {
  const r = await env.DB
    .prepare(`SELECT sid, exp, expires_at FROM sessions WHERE sid IN (${steps.map(() => "?").join(", ")})`)
    .bind(...steps.map(x => x.sid)).all();
  const found = new Map(r.results.map(x => [x.sid, x]));
  return steps.map((x, i) => {
    const row = found.get(x.sid);
    if (!row || row.expires_at <= now) fail(400, "bad_pack", { why: "step_missing", at: i });
    if (row.exp === PACK) fail(400, "bad_pack", { why: "step_pack", at: i });
    return { sid: x.sid, exp: row.exp, title: x.title };
  });
}

function readPackBody(v) {
  try { return cleanPack(v); } catch (e) {
    if (e instanceof PackError) fail(400, "bad_pack", { why: e.code, at: e.at });
    throw e;
  }
}

function parseDays(v) {
  if (v === undefined || v === null) return null;
  if (!Number.isInteger(v) || v < 1 || v > MAX_DAYS) BAD();
  return v;
}

const view = s => ({ exp: s.exp, config: configOf(s), open: !!s.open, expires_at: s.expires_at });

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
  const body = await readBody(request, BODY_LIMIT.create);
  const now = Date.now();
  const isSurvey = body.exp === SURVEY, isPack = body.exp === PACK;
  if (typeof body.exp !== "string" || !(COLLECT_IDS.includes(body.exp) || isSurvey || isPack)) BAD();
  const days = parseDays(body.days) ?? DEFAULT_DAYS;
  let config = cleanConfig(body.config);
  let form = null;
  if (isSurvey) {
    try { form = cleanForm(body.form); } catch (e) {
      if (e instanceof FormError) fail(400, "bad_form", { why: e.code, at: e.at });
      throw e;
    }
  }
  const pack = isPack ? readPackBody(body.pack) : null;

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

  // A pack: its steps must exist (read after the limits above, so that floods cost no lookups).
  if (pack) config = packConfig({ title: config.title, lang: config.lang, ...pack, steps: await packSteps(env, pack.steps, now) });

  const key = randomKey();
  const hash = await sha256hex(key);
  const expires = now + days * DAY_MS;
  for (let tries = 0; tries < 8; tries++) {
    const sid = randomSid();
    if (isSurvey) {
      // Both rows or neither. A taken code makes the batch fail; then try another code.
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO sessions (sid, admin_hash, exp, config, open, devices, created_at, expires_at)"
            + " VALUES (?, ?, ?, ?, 1, 0, ?, ?)").bind(sid, hash, SURVEY, JSON.stringify(config), now, expires),
          env.DB.prepare("INSERT INTO surveys (sid, form, pub, pub_at, opened) VALUES (?, ?, '', 0, '{}')")
            .bind(sid, JSON.stringify(form)),
        ]);
      } catch (e) {
        if (/UNIQUE|constraint/i.test(String(e && e.message))) continue;
        throw e;
      }
      return ok({ sid, key, exp: SURVEY, config, open: true, expires_at: expires, form }, 201);
    }
    const r = await env.DB
      .prepare("INSERT INTO sessions (sid, admin_hash, exp, config, open, devices, created_at, expires_at)"
        + " VALUES (?, ?, ?, ?, 1, 0, ?, ?) ON CONFLICT(sid) DO NOTHING")
      .bind(sid, hash, body.exp, JSON.stringify(config), now, expires).run();
    if (r.meta.changes === 1) return ok({ sid, key, exp: body.exp, config, open: true, expires_at: expires }, 201);
  }
  throw new Error("no free session id");   // 8 collisions in a row: practically impossible
}

async function loadSurvey(env, sid) {
  const row = await env.DB.prepare("SELECT form, pub_at, opened FROM surveys WHERE sid = ?").bind(sid).first();
  if (!row) fail(404, "not_found");
  let form;
  try { form = JSON.parse(row.form); } catch { fail(500, "internal"); }
  return { form, text: row.form, pub_at: row.pub_at, opened: readOpened(row.opened) };
}
/** What the teacher opened: { <question or section id>: 1, keys: 1 }. */
function readOpened(text) {
  try { return JSON.parse(text || "{}"); } catch { return {}; }
}

async function show(sid, env) {
  const s = await loadSession(env, sid, Date.now());
  if (s.exp !== SURVEY) return ok({ sid: s.sid, ...view(s) });
  const sv = await loadSurvey(env, sid);
  return ok({ sid: s.sid, ...view(s), form: studentForm(sv.form), pub_at: sv.pub_at, opened: sv.opened });
}

async function submit(sid, body, env, again = 0) {
  const now = Date.now();
  const { device, value } = body;
  if (typeof device !== "string" || !DEVICE_RE.test(device) || typeof value !== "string") BAD();
  const s = await loadSession(env, sid, now);
  const survey = s.exp === SURVEY ? await loadSurvey(env, sid) : null;
  const row = await env.DB.prepare("SELECT value, n, updated_at FROM submissions WHERE sid = ? AND device = ?")
    .bind(sid, device).first();
  // The same value again (e.g. the first reply was lost): already stored, nothing to do.
  const d = survey ? receive(survey.form, value, row, !!s.open)
    : row && row.value === value ? { same: true }
    : !s.open ? { error: "closed", status: 409 }
    : isResult(s.exp, value) ? { store: true, gap: true } : { error: "bad_request", status: 400 };
  if (d.error) fail(d.status, d.error, d.errors ? { errors: d.errors } : undefined);
  const extra = d.key ? { key: answerKey(survey.form) } : {};
  if (d.same) return ok({ n: row.n, same: true, ...(d.no ? { no: d.no } : {}), ...extra });

  // Two requests of one phone can be in here at the same time: the one that comes second looks again.
  const lookAgain = () => (again < 3 ? submit(sid, body, env, again + 1) : fail(429, "too_fast"));
  if (row) {
    if (d.gap && now - row.updated_at < RESEND_GAP_MS) fail(429, "too_fast");
    const r = await env.DB.prepare("UPDATE submissions SET value = ?, n = n + 1, updated_at = ? WHERE sid = ? AND device = ? AND value = ?")
      .bind(value, now, sid, device, row.value).run();
    return r.meta.changes === 1 ? ok({ n: row.n + 1, ...extra }) : lookAgain();
  }
  if (s.devices >= limitOf(env, "MAX_DEVICES", 500)) fail(507, "full");
  const ins = await env.DB
    .prepare("INSERT INTO submissions (sid, device, value, omit, n, updated_at) VALUES (?, ?, ?, 0, 1, ?)"
      + " ON CONFLICT(sid, device) DO NOTHING")
    .bind(sid, device, value, now).run();
  if (ins.meta.changes !== 1) return lookAgain();
  await env.DB.prepare("UPDATE sessions SET devices = devices + 1 WHERE sid = ?").bind(sid).run();
  return ok({ n: 1, ...extra });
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
  const out = { now, ...view(s), devices: s.devices, items };
  if (s.exp === SURVEY) {
    const sv = await loadSurvey(env, sid);
    Object.assign(out, { opened: sv.opened, pub_at: sv.pub_at });
    if (since === 0 || body.form === true) out.form = sv.form;
  }
  return ok(out);
}

async function update(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  let config = configOf(s);
  let open = !!s.open;
  let expires = s.expires_at;
  if (body.config !== undefined) {
    const c = cleanConfig(body.config);
    config = s.exp === PACK ? { ...config, title: c.title, lang: c.lang } : c;
  }
  if (body.pack !== undefined) {
    if (s.exp !== PACK) BAD();
    const pack = readPackBody(body.pack);
    config = packConfig({ title: config.title, lang: config.lang, ...pack, steps: await packSteps(env, pack.steps, now) });
  }
  if (body.wait !== undefined) {
    // One wait opened or closed: nothing else is checked, so that a class goes on even when another step has ended.
    const w = body.wait;
    if (s.exp !== PACK || !w || typeof w !== "object" || typeof w.before !== "string" || typeof w.open !== "boolean") BAD();
    config = setWait(config, w.before, w.open);
    if (!config) fail(400, "bad_pack", { why: "no_wait" });
  }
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
  if (body.what === "session") {
    stmts.push(env.DB.prepare("DELETE FROM surveys WHERE sid = ?").bind(sid));
    stmts.push(env.DB.prepare("DELETE FROM sessions WHERE sid = ?").bind(sid));
  } else {
    stmts.push(env.DB.prepare("UPDATE sessions SET devices = 0 WHERE sid = ?").bind(sid));
    stmts.push(env.DB.prepare("UPDATE surveys SET pub = '', pub_at = ? WHERE sid = ?").bind(now, sid));
  }
  const [subs] = await env.DB.batch(stmts);
  return ok({ deleted: subs.meta.changes });   // number of results deleted
}

/** Another key for the teacher (the page makes it and has it stored before it asks, so that a lost reply loses nothing). */
async function rekey(sid, body, env) {
  const s = await loadSession(env, sid, Date.now());
  if (![body.key, body.next].every(k => typeof k === "string" && KEY_RE.test(k))) BAD();
  const [was, next] = [await sha256hex(body.key), await sha256hex(body.next)];
  if (sameText(next, s.admin_hash)) return ok();                                     // done already: asked again after a lost reply
  if (!sameText(was, s.admin_hash)) fail(403, "bad_key");
  const r = await env.DB.prepare("UPDATE sessions SET admin_hash = ? WHERE sid = ? AND admin_hash = ?").bind(next, sid, was).run();
  if (r.meta.changes !== 1) fail(403, "bad_key");                                    // another device was faster
  return ok();
}

// ---------------------------------------------------------------- surveys: wording corrected after handing out

/** The same questions with corrected wording (typos and the like). Anything else that changed is refused, so that the
 *  answers already sent keep their meaning. Students' pages get the new words the next time they load the survey.
 *  was: the questions that were corrected, as the page knew them. When another device of the teacher has corrected them since
 *  then, nothing is stored, and the reply has them as they are now: the page puts both together (survey/edit.js). */
async function fixWording(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  if (s.exp !== SURVEY) BAD();
  const sv = await loadSurvey(env, sid);
  let form;
  try { form = cleanForm(body.form); } catch (e) {
    if (e instanceof FormError) fail(400, "bad_form", { why: e.code, at: e.at });
    throw e;
  }
  // The stored form, cleaned the way the new one is (a form kept by an older version may lack newer defaults).
  const clean = f => { try { return cleanForm(f); } catch { return f; } }, old = clean(sv.form);
  if (body.was !== undefined && JSON.stringify(clean(body.was)) !== JSON.stringify(old)) fail(409, "changed", { now, form: sv.form });
  const at = shapeChange(old, form);
  if (at) fail(400, "bad_form", { why: "shape", at });
  const r = await env.DB.prepare("UPDATE surveys SET form = ? WHERE sid = ? AND form = ?").bind(JSON.stringify(form), sid, sv.text).run();
  if (r.meta.changes !== 1) fail(409, "changed", { now, form: (await loadSurvey(env, sid)).form });       // another device was faster
  return ok({ now, form });
}

// ---------------------------------------------------------------- surveys: what students see

async function publish(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  if (s.exp !== SURVEY) BAD();
  const sv = await loadSurvey(env, sid);
  let pub = null;
  if (body.pub !== undefined) {
    if (body.pub !== null && (typeof body.pub !== "object" || Array.isArray(body.pub))) BAD();
    pub = body.pub === null ? "" : JSON.stringify(body.pub);
    if (pub.length > PUB_MAX) fail(413, "too_large");
    if (now - sv.pub_at < PUBLISH_GAP_MS) fail(429, "too_fast");
  }
  let opened = sv.opened;
  if (body.opened !== undefined) {
    if (!body.opened || typeof body.opened !== "object" || Array.isArray(body.opened)) BAD();
    opened = {};
    for (const [k, v] of Object.entries(body.opened)) {
      if (!v) continue;
      if (k === "keys" || itemById(sv.form, k)) opened[k] = 1;
    }
  }
  const at = pub === null ? sv.pub_at : now;
  if (pub === null) {
    await env.DB.prepare("UPDATE surveys SET opened = ? WHERE sid = ?").bind(JSON.stringify(opened), sid).run();
  } else {
    await env.DB.prepare("UPDATE surveys SET pub = ?, pub_at = ?, opened = ? WHERE sid = ?")
      .bind(pub, at, JSON.stringify(opened), sid).run();
  }
  return ok({ pub_at: at, opened });
}

async function pubView(sid, sinceRaw, env) {
  const now = Date.now();
  if (!SID_RE.test(sid)) fail(404, "not_found");
  const since = /^\d{1,15}$/.test(sinceRaw || "") ? Number(sinceRaw) : 0;
  // One row; the results themselves only when they are newer than what the page has.
  const row = await env.DB
    .prepare("SELECT s.open AS open, s.expires_at AS expires_at, v.pub_at AS pub_at, v.opened AS opened,"
      + " CASE WHEN v.pub_at > ? THEN v.pub ELSE NULL END AS pub"
      + " FROM sessions s JOIN surveys v ON v.sid = s.sid WHERE s.sid = ?")
    .bind(since, sid).first();
  if (!row || row.expires_at <= now) fail(404, "not_found");
  const opened = readOpened(row.opened);
  if (row.pub == null) return ok({ same: true, pub_at: row.pub_at, open: !!row.open, opened });
  let pub = null;
  if (row.pub) { try { pub = JSON.parse(row.pub); } catch { pub = null; } }
  return ok({ pub_at: row.pub_at, open: !!row.open, opened, pub });
}

// ---------------------------------------------------------------- surveys: AI summary, what was played (optional)

const today = now => new Date(now).toISOString().slice(0, 10);

function aiPrompt(task, lang, title, texts) {
  const ja = lang !== "en";
  const system = ja
    ? "あなたは、授業で学生が書いた匿名の回答を教員が読むのを手伝います。回答に書かれていることだけを使い、内容を付け加えないでください。人名や、個人が分かる内容は書かないでください。日本語で答えてください。"
    : "You help a teacher read anonymous answers that students wrote in class. Use only what the answers say; do not add content. Never write names or anything that could identify a student. Answer in English.";
  const list = texts.map((x, i) => `${i + 1}. ${x}`).join("\n");
  const head = (ja ? "質問：" : "Question: ") + (title || (ja ? "（題なし）" : "(untitled)"))
    + "\n" + (ja ? `回答（${texts.length}件）：` : `Answers (${texts.length}):`) + "\n" + list + "\n\n";
  const ask = task === "groups"
    ? (ja
      ? "内容が似ている回答をまとめて、3〜7個のグループに分けてください。各グループに20字以内の短い名前を付け、そのグループに入る回答の番号を挙げてください。どの回答も、ちょうど1つのグループに入れてください。分けにくいものは「その他」に入れてください。次の形の JSON だけを返してください：{\"groups\":[{\"name\":\"…\",\"items\":[1,2]}]}"
      : "Group answers with similar content into 3 to 7 groups. Give each group a short name (under 30 characters) and the numbers of its answers. Put every answer in exactly one group; put unclear ones in a group named \"Other\". Reply with JSON only, in this form: {\"groups\":[{\"name\":\"…\",\"items\":[1,2]}]}")
    : (ja
      ? "主な内容を、3〜5個の短い箇条書きにまとめてください。各行は「・」で始め、それぞれおよそ何件の回答に当てはまるかも書いてください。"
      : "Summarize the main points in 3 to 5 short bullet points. Start each line with \"- \" and say roughly how many answers make each point.");
  return [{ role: "system", content: system }, { role: "user", content: head + ask }];
}

const GROUPS_SCHEMA = {
  type: "json_schema",
  json_schema: {
    type: "object",
    properties: {
      groups: {
        type: "array",
        items: { type: "object", properties: { name: { type: "string" }, items: { type: "array", items: { type: "integer" } } }, required: ["name", "items"] },
      },
    },
    required: ["groups"],
  },
};

function aiText(res) {
  const r = res && (res.response !== undefined ? res.response : res.result && res.result.response);
  if (r && typeof r === "object") return r;
  return String(r == null ? "" : r).replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/** The JSON of a reply that may have text around it; null: there is none. */
function aiJson(out) {
  if (typeof out !== "string") return out || null;
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

function readGroups(out, count) {
  const obj = aiJson(out);
  if (!obj || !Array.isArray(obj.groups)) return null;
  const used = new Set();
  const groups = [];
  for (const g of obj.groups.slice(0, 12)) {
    if (!g || typeof g !== "object") continue;
    const name = cleanText(String(g.name || ""), 60);
    const items = [];
    for (const x of Array.isArray(g.items) ? g.items : []) {
      const i = Number(x) - 1;
      if (Number.isInteger(i) && i >= 0 && i < count && !used.has(i)) { used.add(i); items.push(i); }
    }
    if (name && items.length) groups.push({ name, items });
  }
  if (!groups.length) return null;
  const rest = [];
  for (let i = 0; i < count; i++) if (!used.has(i)) rest.push(i);
  if (rest.length) groups.push({ name: "", items: rest });   // the page names this "not grouped"
  return groups;
}

async function runAi(env, messages, opts) {
  const models = [...new Set([env.AI_MODEL, ...AI_MODELS].filter(Boolean))];
  let last = null;
  for (const model of models) {
    // gpt-oss always reasons first; keep that short so the answer fits and costs little.
    const extra = model.includes("gpt-oss") ? { reasoning: { effort: "low" } } : {};
    try {
      return { model, res: await env.AI.run(model, { messages, ...opts, ...extra }) };
    } catch (e) {
      last = e;
      const msg = String((e && e.message) || e);
      // Used up the free daily allowance: no other model will help.
      if (/4006|daily free allocation|neurons/i.test(msg)) fail(429, "ai_quota");
      // A model this account cannot use (5018, 5035), that was retired (5028) or does not exist: try the next one.
      if (/5018|5028|5035|5007|not allowed|deprecated|not.?found|no such model|requires.*paid|unknown model/i.test(msg)) continue;
      // Anything else: once more without the JSON format (some models refuse it), then the next model.
      if (opts.response_format) {
        try { return { model, res: await env.AI.run(model, { messages, max_tokens: opts.max_tokens, temperature: opts.temperature, ...extra }) }; }
        catch (e2) { last = e2; }
      }
    }
  }
  void last;
  fail(502, "ai_failed");
}

/** Count a request to the AI, which stops at the limits, and → how many are left for this survey today. It is counted first,
 *  so that two quick clicks cannot both slip under the limits. */
async function countAi(env, sid, now) {
  const day = today(now), most = limitOf(env, "AI_PER_SURVEY", AI_PER_SURVEY);
  const n = await env.DB
    .prepare("INSERT INTO ai_uses (day, sid, n) VALUES (?, ?, 1) ON CONFLICT(day, sid) DO UPDATE SET n = n + 1 RETURNING n")
    .bind(day, sid).first("n");
  if (n > most) fail(429, "ai_limit", { per: "survey" });
  const all = await env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS t FROM ai_uses WHERE day = ?").bind(day).first("t");
  if (all > limitOf(env, "AI_PER_DAY", AI_PER_DAY)) fail(429, "ai_limit", { per: "day" });
  return Math.max(0, most - n);
}

async function summarize(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  if (s.exp !== SURVEY) BAD();
  if (!env.AI || typeof env.AI.run !== "function") fail(501, "no_ai");
  const task = body.task === "groups" ? "groups" : body.task === "summary" ? "summary" : BAD();
  const sv = await loadSurvey(env, sid);
  const q = typeof body.qid === "string" ? itemById(sv.form, body.qid) : null;
  if (!q || !(q.type === "short" || q.type === "paragraph" || q.other)) BAD();
  if (!Array.isArray(body.texts) || !body.texts.length) BAD();
  const texts = [];
  let total = 0;
  for (const x of body.texts.slice(0, AI_TEXTS)) {
    const t = cleanText(typeof x === "string" ? x : "", AI_TEXT_CHARS);
    if (!t) continue;
    if (total + t.length > AI_TOTAL_CHARS) break;
    total += t.length;
    texts.push(t);
  }
  if (!texts.length) BAD();

  const left = await countAi(env, sid, now);
  const lang = body.lang === "en" ? "en" : "ja";
  const messages = aiPrompt(task, lang, q.title, texts);
  const opts = task === "groups"
    ? { max_tokens: 1500, temperature: 0.2, response_format: GROUPS_SCHEMA }
    : { max_tokens: 700, temperature: 0.3 };
  const { model, res } = await runAi(env, messages, opts);
  const out = aiText(res);
  if (task === "summary") {
    const text = typeof out === "string" ? out.slice(0, 2000) : "";
    if (!text) fail(502, "ai_failed");
    return ok({ task, summary: text, model, count: texts.length, left });
  }
  const groups = readGroups(out, texts.length);
  if (!groups) fail(502, "ai_failed");
  return ok({ task, groups, model, count: texts.length, left });
}

/** What was played in each question, from the teacher's notes: proposals, which the teacher checks on the results page. The model
 *  gets the notes and the questions, never an answer of a student; neither the notes nor the reply is kept. */
async function stimuli(sid, body, env) {
  const now = Date.now();
  const s = await loadOwned(env, sid, body, now);
  if (s.exp !== SURVEY) BAD();
  if (!env.AI || typeof env.AI.run !== "function") fail(501, "no_ai");
  const memo = cleanMemo(body.memo);
  if (!memo) BAD();
  const { form } = await loadSurvey(env, sid);
  const left = await countAi(env, sid, now);
  const { model, res } = await runAi(env, aiMessages(form, memo, body.lang === "en" ? "en" : "ja"), { max_tokens: 4000, temperature: 0.1, response_format: REPLY });
  const read = readReply(form, aiJson(aiText(res)), { memo, strict: true });
  if (!read) fail(502, "ai_failed");
  return ok({ items: read.items, unknown: read.unknown, model, left });
}

// A pretend results server that lives in this browser's storage, for trying the pages
// without Cloudflare. It follows the same rules as server/src/index.js (same answers and
// error codes), but nothing leaves the browser, so other phones cannot send to it.

import { COLLECT_IDS, isResult } from "./formats.js";
import { store, sleep } from "./util.js";

const KEY = "pc.demo.db";
const ALPHA = "23456789abcdefghjkmnpqrstuvwxyz";
const DAY = 86400000;

class DemoError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}
const fail = (code, status) => { throw new DemoError(code, status); };

function load() {
  const db = store.get(KEY, null);
  return db && db.s ? db : { s: {} };
}
const save = db => store.set(KEY, db);

function sanitize(c = {}) {
  const out = { title: "", lang: "ja", link: { mode: "none" } };
  if (typeof c.title === "string") out.title = c.title.trim().slice(0, 80);
  if (c.lang === "en" || c.lang === "ja") out.lang = c.lang;
  const l = c.link || {};
  if (l.mode === "gform" && /^[A-Za-z0-9_-]{10,120}$/.test(l.form || "") && /^\d{4,12}$/.test(l.entry || "")) {
    out.link = { mode: "gform", form: l.form, entry: l.entry };
  } else if (l.mode === "page" && typeof l.url === "string" && /^https:\/\//.test(l.url) && l.url.length <= 500) {
    try { new URL(l.url); out.link = { mode: "page", url: l.url, label: String(l.label || "").slice(0, 40) }; } catch { /* drop */ }
  }
  return out;
}

const days = d => Math.min(90, Math.max(1, Math.round(Number(d) || 30)));
const pub = s => ({ ok: true, sid: s.sid, exp: s.exp, config: s.config, open: s.open, expires_at: s.expires_at });

export async function handle(method, path, body = {}) {
  await sleep(150 + Math.random() * 250);
  const db = load();
  const now = Date.now();
  for (const [sid, s] of Object.entries(db.s)) if (s.expires_at < now) delete db.s[sid];

  try {
    if (method === "POST" && path === "/v1/sessions") {
      if (!COLLECT_IDS.includes(body.exp)) fail("bad_request", 400);
      let sid;
      do { sid = Array.from(crypto.getRandomValues(new Uint8Array(7)), b => ALPHA[b % 31]).join(""); } while (db.s[sid]);
      const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const s = { sid, key, exp: body.exp, config: sanitize(body.config), open: true, created_at: now, expires_at: now + days(body.days) * DAY, subs: {} };
      db.s[sid] = s;
      save(db);
      return { ...pub(s), key };
    }
    const m = path.match(/^\/v1\/sessions\/([A-Za-z0-9]+)(?:\/(\w+))?$/);
    if (!m) fail("not_found", 404);
    const s = db.s[m[1].toLowerCase()];
    if (!s) fail("not_found", 404);
    const action = m[2] || "";
    if (method === "GET" && !action) return pub(s);
    if (method !== "POST") fail("not_found", 404);

    if (action === "submit") {
      if (!/^[A-Za-z0-9_-]{8,40}$/.test(body.device || "") || !isResult(s.exp, body.value)) fail("bad_request", 400);
      if (!s.open) fail("closed", 409);
      const row = s.subs[body.device];
      if (row) {
        if (row.value === body.value) return { ok: true, n: row.n, same: true };
        if (now - row.updated_at < 6000) fail("too_fast", 429);
        Object.assign(row, { value: body.value, n: row.n + 1, updated_at: now });
      } else {
        if (Object.keys(s.subs).length >= 500) fail("full", 507);
        s.subs[body.device] = { value: body.value, omit: false, n: 1, updated_at: now };
      }
      save(db);
      return { ok: true, n: s.subs[body.device].n };
    }
    if (body.key !== s.key) fail("bad_key", 403);
    if (action === "results") {
      const since = Number(body.since) || 0;
      const items = Object.entries(s.subs).filter(([, r]) => r.updated_at > since)
        .map(([device, r]) => ({ device, value: r.value, omit: !!r.omit, n: r.n, updated_at: r.updated_at }));
      return { ...pub(s), now, devices: Object.keys(s.subs).length, items };
    }
    if (action === "update") {
      if (body.config) s.config = sanitize(body.config);
      if (typeof body.open === "boolean") s.open = body.open;
      if (body.days != null) s.expires_at = now + days(body.days) * DAY;
      save(db);
      return { ok: true, config: s.config, open: s.open, expires_at: s.expires_at };
    }
    if (action === "exclude") {
      let changed = 0;
      for (const d of (body.devices || []).slice(0, 500)) {
        const r = s.subs[d];
        if (r) { r.omit = !!body.omit; r.updated_at = now; changed++; }
      }
      save(db);
      return { ok: true, changed };
    }
    if (action === "delete") {
      const n = Object.keys(s.subs).length;
      if (body.what === "session") delete db.s[s.sid];
      else s.subs = {};
      save(db);
      return { ok: true, deleted: n };
    }
    fail("not_found", 404);
  } catch (e) {
    if (e instanceof DemoError) {
      const { ApiError } = await import("./api.js");
      throw new ApiError(e.code, e.status);
    }
    throw e;
  }
}

// A pretend results server that lives in this browser's storage, for trying the pages
// without Cloudflare. It follows the same rules as server/src/index.js (same answers and
// error codes), but nothing leaves the browser, so other phones cannot send to it.

import { COLLECT_IDS, isResult } from "./formats.js";
import { store, sleep } from "./util.js";
import { SURVEY, FormError, cleanForm, studentForm, checkAnswers, checkPart, partOf, parseValue, answerKey, itemById, LIMITS, shapeChange } from "./survey/form.js";
import { PUB_MAX } from "./survey/aggregate.js";
import { PACK, PackError, cleanPack, packConfig, setWait } from "./lesson-pack.js";

const KEY = "pc.demo.db";
const ALPHA = "23456789abcdefghjkmnpqrstuvwxyz";
const DAY = 86400000;

class DemoError extends Error {
  constructor(code, status, extra = null) { super(code); this.code = code; this.status = status; this.extra = extra; }
}
const fail = (code, status, extra = null) => { throw new DemoError(code, status, extra); };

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
const isSurvey = s => s.exp === SURVEY;

/** A pack's steps and reaction paper as sent → its config (as the server: every step must exist). */
function packOf(db, body, config) {
  let p;
  try { p = cleanPack(body.pack); } catch (e) {
    if (e instanceof PackError) fail("bad_pack", 400, { why: e.code, at: e.at });
    throw e;
  }
  const steps = p.steps.map((x, i) => {
    const row = db.s[x.sid];
    if (!row) fail("bad_pack", 400, { why: "step_missing", at: i });
    if (row.exp === PACK) fail("bad_pack", 400, { why: "step_pack", at: i });
    return { sid: x.sid, exp: row.exp, title: x.title };
  });
  return packConfig({ title: config.title, lang: config.lang, ...p, steps });
}

export async function handle(method, path, body = {}) {
  await sleep(150 + Math.random() * 250);
  const db = load();
  const now = Date.now();
  for (const [sid, s] of Object.entries(db.s)) if (s.expires_at < now) delete db.s[sid];

  try {
    if (method === "POST" && path === "/v1/sessions") {
      const survey = body.exp === SURVEY;
      if (!COLLECT_IDS.includes(body.exp) && !survey && body.exp !== PACK) fail("bad_request", 400);
      const config = body.exp === PACK ? packOf(db, body, sanitize(body.config)) : sanitize(body.config);
      let form = null;
      if (survey) {
        try { form = cleanForm(body.form); } catch (e) {
          if (e instanceof FormError) fail("bad_form", 400, { why: e.code, at: e.at });
          throw e;
        }
      }
      let sid;
      do { sid = Array.from(crypto.getRandomValues(new Uint8Array(7)), b => ALPHA[b % 31]).join(""); } while (db.s[sid]);
      const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const s = { sid, key, exp: body.exp, config, open: true, created_at: now, expires_at: now + days(body.days) * DAY, subs: {} };
      if (survey) Object.assign(s, { form, pub: "", pub_at: 0, opened: {} });
      db.s[sid] = s;
      save(db);
      return survey ? { ...pub(s), key, form } : { ...pub(s), key };
    }
    const [bare, query = ""] = path.split("?");
    const m = bare.match(/^\/v1\/sessions\/([A-Za-z0-9]+)(?:\/(\w+))?$/);
    if (!m) fail("not_found", 404);
    const s = db.s[m[1].toLowerCase()];
    if (!s) fail("not_found", 404);
    const action = m[2] || "";
    if (method === "GET" && !action) return isSurvey(s) ? { ...pub(s), form: studentForm(s.form), pub_at: s.pub_at, opened: s.opened } : pub(s);
    if (method === "GET" && action === "view") {
      if (!isSurvey(s)) fail("not_found", 404);
      const since = Number(new URLSearchParams(query).get("since")) || 0;
      if (s.pub_at <= since) return { ok: true, same: true, pub_at: s.pub_at, open: s.open, opened: s.opened };
      return { ok: true, pub_at: s.pub_at, open: s.open, opened: s.opened, pub: s.pub ? JSON.parse(s.pub) : null };
    }
    if (method !== "POST") fail("not_found", 404);

    if (action === "submit") {
      const part = isSurvey(s) ? partOf(parseValue(body.value)) : "";
      const once = isSurvey(s) && s.form.quiz && s.form.quiz.on && s.form.quiz.show === "submit";
      const extra = once && !part ? { key: answerKey(s.form) } : {};
      if (!/^[A-Za-z0-9_-]{8,40}$/.test(body.device || "") || typeof body.value !== "string") fail("bad_request", 400);
      const row = s.subs[body.device], wasPart = !!(isSurvey(s) && row && partOf(parseValue(row.value)));
      if (row && row.value === body.value) return { ok: true, n: row.n, same: true, ...extra };
      if (!s.open) fail("closed", 409);
      if (isSurvey(s)) {
        const answers = body.value.length <= LIMITS.answerChars ? parseValue(body.value) : null;
        if (!answers) fail("bad_request", 400);
        const c = part ? checkPart(s.form, answers, part) : checkAnswers(s.form, answers);
        if (!c) fail("bad_request", 400);
        if (!c.ok) fail("bad_answers", 400, { errors: c.errors });
        if (c.value !== body.value) fail("bad_answers", 400, { errors: { form: "not_canonical" } });
        if (row && part && !wasPart) return { ok: true, n: row.n, same: true };
        if (row && once && !wasPart) fail("locked", 409);
      } else if (!isResult(s.exp, body.value)) fail("bad_request", 400);
      if (row) {
        if (now - row.updated_at < 6000 && !(wasPart && !part)) fail("too_fast", 429);
        Object.assign(row, { value: body.value, n: row.n + 1, updated_at: now });
      } else {
        if (Object.keys(s.subs).length >= 500) fail("full", 507);
        s.subs[body.device] = { value: body.value, omit: false, n: 1, updated_at: now };
      }
      save(db);
      return { ok: true, n: s.subs[body.device].n, ...extra };
    }
    if (body.key !== s.key) fail("bad_key", 403);
    if (action === "results") {
      const since = Number(body.since) || 0;
      const items = Object.entries(s.subs).filter(([, r]) => r.updated_at > since)
        .map(([device, r]) => ({ device, value: r.value, omit: !!r.omit, n: r.n, updated_at: r.updated_at }));
      const out = { ...pub(s), now, devices: Object.keys(s.subs).length, items };
      if (isSurvey(s)) {
        Object.assign(out, { opened: s.opened, pub_at: s.pub_at });
        if (!since || body.form === true) out.form = s.form;
      }
      return out;
    }
    if (action === "publish") {
      if (!isSurvey(s)) fail("bad_request", 400);
      if (body.pub !== undefined) {
        const text = body.pub === null ? "" : JSON.stringify(body.pub);
        if (text.length > PUB_MAX) fail("too_large", 413);
        if (now - s.pub_at < 2000) fail("too_fast", 429);
        s.pub = text;
        s.pub_at = now;
      }
      if (body.opened && typeof body.opened === "object") {
        s.opened = {};
        for (const [k, v] of Object.entries(body.opened)) if (v && (k === "keys" || itemById(s.form, k))) s.opened[k] = 1;
      }
      save(db);
      return { ok: true, pub_at: s.pub_at, opened: s.opened };
    }
    if (action === "form") {
      if (!isSurvey(s)) fail("bad_request", 400);
      let form;
      try { form = cleanForm(body.form); } catch (e) {
        if (e instanceof FormError) fail("bad_form", 400, { why: e.code, at: e.at });
        throw e;
      }
      const at = shapeChange(s.form, form);
      if (at) fail("bad_form", 400, { why: "shape", at });
      s.form = form;
      save(db);
      return { ok: true, form };
    }
    if (action === "summarize") {
      if (!isSurvey(s)) fail("bad_request", 400);
      const texts = (Array.isArray(body.texts) ? body.texts : []).filter(x => typeof x === "string" && x.trim()).slice(0, 300);
      if (!texts.length) fail("bad_request", 400);
      const ja = body.lang !== "en";
      await sleep(500);
      if (body.task === "groups") {
        const half = Math.ceil(texts.length / 2);
        return { ok: true, task: "groups", model: "demo", count: texts.length, left: 19, groups: [
          { name: ja ? "（試用版）前半の回答" : "(trial) first half", items: texts.slice(0, half).map((_, i) => i) },
          { name: ja ? "（試用版）後半の回答" : "(trial) second half", items: texts.slice(half).map((_, i) => half + i) },
        ].filter(g => g.items.length) };
      }
      return { ok: true, task: "summary", model: "demo", count: texts.length, left: 19,
        summary: ja ? `・（試用版の要約）${texts.length}件の回答がありました。` : `- (trial summary) ${texts.length} answers.` };
    }
    if (action === "update") {
      if (body.config) {
        const c = sanitize(body.config);
        s.config = s.exp === PACK ? { ...s.config, title: c.title, lang: c.lang } : c;
      }
      if (body.pack !== undefined) {
        if (s.exp !== PACK) fail("bad_request", 400);
        s.config = packOf(db, body, s.config);
      }
      if (body.wait !== undefined) {
        const w = body.wait;
        if (s.exp !== PACK || !w || typeof w.before !== "string" || typeof w.open !== "boolean") fail("bad_request", 400);
        const next = setWait(s.config, w.before, w.open);
        if (!next) fail("bad_pack", 400, { why: "no_wait" });
        s.config = next;
      }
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
      else {
        s.subs = {};
        if (isSurvey(s)) { s.pub = ""; s.pub_at = now; }
      }
      save(db);
      return { ok: true, deleted: n };
    }
    fail("not_found", 404);
  } catch (e) {
    if (e instanceof DemoError) {
      const { ApiError } = await import("./api.js");
      const err = new ApiError(e.code, e.status);
      if (e.extra) Object.assign(err, e.extra);
      throw err;
    }
    throw e;
  }
}

// Talking to the results server (server/src/index.js). With API_BASE = "demo",
// a pretend server inside this browser answers instead (js/demo-server.js).

import { API_BASE, SITE_ROOT } from "../config.js";

export const DEMO = API_BASE === "demo";
// The top page. Inside the trial viewer, folders do not open their index.html by themselves.
export const HOME = DEMO ? new URL("index.html", SITE_ROOT).href : SITE_ROOT;
/** Point "back to the list" links at HOME (needed only in the trial viewer). */
export function fixHomeLinks(root = document) {
  if (!DEMO) return;
  for (const a of root.querySelectorAll('a[href^="./"], a[href^="../"]')) {
    const m = a.getAttribute("href").match(/^(?:\.\/|(?:\.\.\/)+)(#.*)?$/);          // the top page, or a tab of it
    if (m) a.href = HOME + (m[1] || "");
  }
}
export const CONFIGURED = DEMO || !/YOUR-/.test(API_BASE);

// Trial version only: show script errors on the page, so problems inside embedded viewers can be reported.
if (DEMO) {
  const show = msg => {
    let b = document.getElementById("demoErr");
    if (!b) {
      b = document.createElement("p");
      b.id = "demoErr";
      b.className = "banner";
      b.setAttribute("role", "alert");
      b.style.cssText = "border-color: var(--err); background: var(--err-soft); font-family: var(--font-mono); font-size: 12px;";
      (document.querySelector(".wrap") || document.body).prepend(b);
    }
    b.textContent = (b.textContent ? b.textContent + " / " : "trial error: ") + msg;
  };
  addEventListener("error", e => show(String(e.message || e.type) + (e.filename ? ` (${e.filename.split("/").slice(-2).join("/")}:${e.lineno})` : "")));
  addEventListener("unhandledrejection", e => show(String((e.reason && (e.reason.message || e.reason)) || "rejected")));
}
// Class codes: 7 characters from 31 (no 0, 1, i, l or o, which are easy to misread).
export const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;

/** A class code as typed or pasted: any case, full-width characters, spaces or hyphens, or the whole student link. */
export function normalizeCode(v) {
  let s = String(v == null ? "" : v).normalize("NFKC").trim();
  const m = s.match(/[?#&][sp]=([^&#\s]+)/);   // a student link (?s=), or a lesson pack's (lesson.html?p=)
  if (m) s = m[1];
  return s.toLowerCase().replace(/[^0-9a-z]/g, "");
}

export class ApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

let demo = null;
async function request(method, path, body, { timeout = 10000, keepalive = false } = {}) {
  if (DEMO) {
    demo = demo || (await import("./demo-server.js"));
    return demo.handle(method, path, body);
  }
  if (!CONFIGURED) throw new ApiError("no_server");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(API_BASE + path, {
      method,
      // text/plain keeps this a "simple" request: no CORS preflight, works with keepalive
      headers: body ? { "Content-Type": "text/plain;charset=UTF-8" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal, keepalive, cache: "no-store", credentials: "omit",
    });
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || !data || data.ok === false) {
      const err = new ApiError((data && data.error) || (res.status >= 500 ? "server" : "bad_request"), res.status);
      if (data) for (const k of ["why", "at", "errors", "per"]) if (data[k] !== undefined) err[k] = data[k];
      throw err;
    }
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(e && e.name === "AbortError" ? "timeout" : "network");
  } finally {
    clearTimeout(timer);
  }
}

/** Worth trying again later (no connection, slow, busy). */
export const retryable = e => ["network", "timeout", "server", "too_fast"].includes(e.code) || e.status >= 500;

/** Results "since" a time that no result can have: the settings, the count and whether it is open, no answers. */
export const NO_ITEMS = 9e15;

export const api = {
  create: (exp, config, days, form) => request("POST", "/v1/sessions", form ? { exp, config, days, form } : { exp, config, days }, form ? { timeout: 20000 } : undefined),
  // 授業パック (js/lesson-pack.js): pack = { steps: [{ sid, title }], riape }
  createPack: (config, pack, days) => request("POST", "/v1/sessions", { exp: "pack", config, pack, days }),
  get: sid => request("GET", `/v1/sessions/${sid}`),
  // surveys (js/survey/): class results for students, and the optional AI summary
  view: (sid, since = 0) => request("GET", `/v1/sessions/${sid}/view?since=${Math.max(0, Math.floor(since) || 0)}`),
  publish: (sid, key, patch) => request("POST", `/v1/sessions/${sid}/publish`, { key, ...patch }),
  summarize: (sid, key, qid, task, texts, lang) => request("POST", `/v1/sessions/${sid}/summarize`, { key, qid, task, texts, lang }, { timeout: 60000 }),
  submit: (sid, device, value, opt) => request("POST", `/v1/sessions/${sid}/submit`, { device, value }, opt),
  // form: a survey's questions too (otherwise only with since 0)
  results: (sid, key, since = 0, form = false) => request("POST", `/v1/sessions/${sid}/results`, form ? { key, since, form } : { key, since }),
  update: (sid, key, patch) => request("POST", `/v1/sessions/${sid}/update`, { key, ...patch }),
  // a survey handed out: the same questions with corrected wording (js/survey/form.js shapeChange)
  fixForm: (sid, key, form) => request("POST", `/v1/sessions/${sid}/form`, { key, form }, { timeout: 20000 }),
  exclude: (sid, key, devices, omit) => request("POST", `/v1/sessions/${sid}/exclude`, { key, devices, omit }),
  remove: (sid, key, what) => request("POST", `/v1/sessions/${sid}/delete`, { key, what }),
};

// ---- the teacher's list of class codes (this browser only) ----
import { store } from "./util.js";
const LIST = "pc.sessions";
export const SESSIONS_MAX = 200;            // the newest ones; every live handout of a year of teaching has room
// Pages before 2026-12-26 kept 40 and cut off the rest when they write, keys and all, and a page may still be open from
// then. So the list is stored twice, and what is missing from the first comes back from the second.
const TWICE = "pc.workspace.sessions";
const writeList = list => { store.set(LIST, list); store.set(TWICE, list); };

export function mySessions() {
  const now = Date.now();
  const ok = s => s && SID_RE.test(s.sid) && s.key && s.expires_at > now;
  const all = store.get(LIST, []);
  let live = Array.isArray(all) ? all.filter(ok) : [];
  const here = new Set(live.map(s => s.sid)), all2 = live.length ? store.get(TWICE, []) : [];      // (an empty list is meant so)
  const lost = Array.isArray(all2) ? all2.filter(s => ok(s) && !here.has(s.sid)) : [];
  if (lost.length) live = [...live, ...lost].sort((a, b) => b.created_at - a.created_at);
  if (lost.length || live.length !== (all || []).length) writeList(live);
  return live;
}
export function rememberSession(s) {
  const list = mySessions().filter(x => x.sid !== s.sid);
  list.unshift({ sid: s.sid, key: s.key, exp: s.exp, title: s.title || "", created_at: s.created_at || Date.now(), expires_at: s.expires_at, n: s.n || 0,
    ...(s.pack ? { pack: s.pack } : {}) });   // pack: the 授業パック this handout is a step of
  writeList(list.slice(0, SESSIONS_MAX));
}
export function updateSession(sid, patch) {
  const list = mySessions();
  const i = list.findIndex(x => x.sid === sid);
  if (i >= 0) { list[i] = { ...list[i], ...patch }; writeList(list); }
}
export function forgetSession(sid) {
  writeList(mySessions().filter(x => x.sid !== sid));
}
export const findSession = sid => mySessions().find(x => x.sid === sid) || null;

// 教員コード on the pages: the sync (js/sync.js) with the storage, the server and the words of this page, run when it is due
// (js/sync-runner.js), and how it stands, in words. js/teacher-page.js loads it where a teacher code is in use; teacher.html
// (js/teacher.js) always does. What the page it is on hears from it:
//   "pc:flush"    what is stored is read in a moment: write down now what is still being typed
//   "pc:synced"   detail { keys, moved, twice }: these keys of the storage have changed, as other devices had something new
//                 (js/sync.js after). A sync in another tab of this browser is heard of in the same way.

import ja from "../locales/teacher.ja.js";
import en from "../locales/teacher.en.js";
import { add, fmtDate, fmtTime, plain, t } from "./i18n.js";
import { $$, el, put, store } from "./util.js";
import { api } from "./api.js";
import { cleanName, NAME_MAX } from "../survey/saved.js";
import { OVER_KEY, isShared, isTeacherKey, onTeacherChange, sharedNote, teacherStorage } from "./device.js";
import { teacherSync } from "./sync.js";
import { PASSES, delayFor, syncRunner } from "./sync-runner.js";

add("ja", ja, "tc.");
add("en", en, "tc.");
export const w = (key, vars) => t("tc." + key, vars);

/** Ended on another device: { why: "deleted" | "renewed", at }, until the teacher has seen it. */
export const GONE_KEY = "pc.teacher.gone";
/** The code was made here, and the teacher has not said yet that it is written down somewhere. */
export const UNNOTED_KEY = "pc.teacher.unnoted";

// ---------------------------------------------------------------- names for a second version

/** What this device is called on the others. */
function deviceName() {
  if (isShared()) return plain(w("device.shared"));
  const ua = navigator.userAgent || "", touch = navigator.maxTouchPoints > 1;
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return "iPad";
  for (const [re, name] of [[/Android/, "Android"], [/CrOS/, "Chromebook"], [/Windows/, "Windows"], [/Macintosh/, "Mac"]]) if (re.test(ua)) return name;
  return plain(w("device.other"));
}
const VERSION = /(?:（[^（）]{1,20}の版）| \(from [^()]{1,20}\))$/;
/** 「第3回 質問」 → 「第3回 質問（iPhoneの版）」, within the length of a name. */
function version(title, device) {
  const bare = [...cleanName(title).replace(VERSION, "")], more = [...plain(w("version", { title: "", device }))].length;
  return plain(w("version", { title: bare.slice(0, NAME_MAX - more).join("").trimEnd(), device }));
}

// ---------------------------------------------------------------- the sync of this page

const KEEP_MAX = 60_000;                // a request that may outlive its page takes 64 KB at most
const LOCK_MS = 5000;                   // another tab of this browser syncs: so long is waited for it (js/sync.js is safe without)
let leaving = false, mute = 0;
const sizeOf = body => Object.values(body.parts || {}).reduce((n, s) => n + s.length, 0);
const flush = () => dispatchEvent(new Event("pc:flush"));
/** What fn writes is no change that has to be sent: it comes from the server, or was heard of before. */
function quiet(fn) { mute++; try { return fn(); } finally { mute--; } }

export const sync = teacherSync({
  storage: teacherStorage,
  server: { box: (action, body) => api.box(action, body, { keepalive: leaving && sizeOf(body) < KEEP_MAX }), rekey: api.rekey },
  words: () => { const device = deviceName(); return { device, version: title => version(title, device) }; },
  before() { flush(); quiet(store.retry); runner.reading(); },
  after(detail) { heardOf(detail); tellTabs(detail); },
  quiet,
});

/** What a sync has changed in the stores: the page takes it in at once, before it writes there itself. */
function heardOf(detail) { dispatchEvent(new CustomEvent("pc:synced", { detail })); }
/** The same in the other tabs. (Written after the stores, so that they are up to date there when this arrives. Nothing of it stays) */
const NEWS_KEY = "pc.teacher.news";
function tellTabs(detail) {
  if (isShared()) return;                                                       // (the teacher's things are in this tab only)
  try { const s = teacherStorage(); s.setItem(NEWS_KEY, JSON.stringify({ ...detail, at: Date.now() })); s.removeItem(NEWS_KEY); } catch { /* no room: they find out before they write */ }
}
function fromTab(text) { try { heardOf(JSON.parse(text)); } catch { /* not ours */ } }

async function alone(fn) {
  if (!navigator.locks || leaving || isShared()) return fn();
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), LOCK_MS);
  let ran = false;
  try {
    return await navigator.locks.request("pc.teacher.sync", { signal: stop.signal }, () => { clearTimeout(timer); ran = true; return fn(); });
  } catch (e) {
    if (ran) throw e;
    return fn();
  } finally { clearTimeout(timer); }
}

let how = { on: false, at: 0, sent: true, busy: false, error: "", why: "" }, since = 0, told = false;       // since: when it began to be busy
const ears = new Set();
const runner = syncRunner({
  sync, alone, hidden: () => document.hidden, full: () => store.holds(key => isTeacherKey(key) && !key.startsWith("pc.teacher.")),
  delay: key => (isShared() ? Math.min(delayFor(key), 5000) / 2.5 : delayFor(key)),           // the tab may be closed any moment
  tell(s) {
    const busy = s.busy || !s.sent;
    if (!busy) since = 0; else since ||= Date.now();
    if (s.on) told = false;
    else if (s.error === "gone" && !told) { told = true; if (!isShared()) store.set(GONE_KEY, { why: s.why, at: Date.now() }); }
    how = s;
    for (const fn of [...ears]) fn(how);
    drawSigns();
  },
});
/** How it stands (js/sync-runner.js tell). */
export const state = () => runner.state();
/** fn(state) whenever that changes. → stop listening */
export function onState(fn) { ears.add(fn); return () => ears.delete(fn); }
/** Now, with what is just being typed here and everything that is new on the other devices. → true: all is the same */
export function syncNow() { flush(); return runner.now(); }
/** Something with the code (sync.issue …), while nothing else runs. */
export const act = fn => runner.act(() => fn(sync));
/** What is not sent yet goes at once. → true: everything has been sent */
export function sendNow() { flush(); return runner.leave(); }

/** 共用のPC: its band with ［終了］ (once more when the connection is back, should it not come) */
const sharedPc = () => import("./shared-pc.js").then(m => m.watch(), () => addEventListener("online", sharedPc, { once: true }));

let started = false;
/** From now on this page keeps itself the same as the other devices. */
export function start() {
  if (started) return;
  started = true;
  onTeacherChange(key => { if (!mute && !key.startsWith("pc.teacher.")) runner.changed(key); });
  const away = () => { leaving = true; sendNow(); }, here = () => { leaving = false; runner.back(); };
  document.addEventListener("visibilitychange", () => (document.hidden ? away() : here()));
  addEventListener("pagehide", away);
  addEventListener("pageshow", e => { if (e.persisted) here(); });
  document.documentElement.addEventListener("mouseleave", sendNow);              // on the way to close the tab, perhaps
  addEventListener("online", () => runner.online());
  addEventListener("offline", drawSigns);
  addEventListener("storage", e => {
    if (e.key === NEWS_KEY) { if (e.newValue && !isShared()) fromTab(e.newValue); } else if (!e.key || e.key.startsWith("pc.teacher.")) runner.refresh();
  });
  if (isShared() || sharedNote(OVER_KEY)) sharedPc();
  runner.open();
}

// ---------------------------------------------------------------- how it stands, in words

const today = ms => new Date(ms).toDateString() === new Date().toDateString();
const timeOf = ms => (today(ms) ? "" : fmtDate(ms, { month: "numeric", day: "numeric" }) + " ") + fmtTime(ms);
const SLOW = 1000;                      // busy for less than that: nothing is said

/** { kind: a class of .chip, text }, or null where no teacher code is in use. */
export function sayState(s = how) {
  if (!s.on) return null;
  if (s.error) return PASSES.has(s.error) ? { kind: "warn", text: w(!s.sent ? "unsent" : navigator.onLine === false ? "offline" : "noServer") } : { kind: "err", text: w("bad") };
  if (!s.at || (since && Date.now() - since > SLOW)) return { kind: "mute", text: w("busy") };
  return { kind: "ok", text: w("ok", { at: timeOf(s.at) }) };
}

let again = 0;
/** All the signs on the page (syncSign) are brought up to date. */
function drawSigns() {
  const s = sayState();
  for (const n of $$("[data-sync]")) fill(n, s);
  clearTimeout(again);
  if (since && Date.now() - since <= SLOW) again = setTimeout(drawSigns, SLOW + 20);
}
function fill(node, s = sayState()) {
  node.hidden = !s;
  if (!s) return;
  node.className = `chip ${s.kind} sync-sign`;
  node.dataset.sync = s.kind;
  put(node, s.kind === "ok" ? tick() : null, el("span", {}, s.text));
}
function tick() {
  const box = document.createElement("template");
  box.innerHTML = '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5l3.6 3.6 7.4-8.2"/></svg>';
  return box.content.firstChild;
}
/** A small sign that keeps itself up to date: ✓ 同期済み 22:40. */
export function syncSign() {
  const node = el("span", { "data-sync": "", "data-testid": "sync-sign" });
  fill(node);
  return node;
}
addEventListener("langchange", drawSigns);

// ---------------------------------------------------------------- not in the middle of something

let last = 0;
for (const name of ["pointerdown", "pointermove", "pointerup", "keydown", "wheel", "scroll", "input"]) addEventListener(name, e => { if (name !== "pointermove" || e.buttons) last = Date.now(); }, { capture: true, passive: true });
/** Runs fn as soon as nobody is in the middle of something: no menu and no dialog is open, nothing is pressed or scrolled.
 *  (The last fn counts: what is new is shown once.) */
let calm = 0;
export function whenCalm(fn) {
  clearTimeout(calm);
  const look = () => { if (document.querySelector(".menu.open, dialog[open]") || Date.now() - last < 500) calm = setTimeout(look, 250); else fn(); };
  look();
}

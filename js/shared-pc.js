// 共用のPC (a PC in a classroom, js/device.js): on each page of the teacher a band with ［終了］, and the ends of it.
//   ［終了］                       what is not sent yet is sent first. Then nothing of the teacher is left in this tab, nor in
//                                a copy of it (also one that was closed before, and is brought back), and the top page says so
//   not used for two hours       the same by itself; also for a tab that was closed and is brought back
//   ended on another device      the same (the code was made anew, or the list was deleted from the server)
//   the browser's Back           a page of before shows nothing any more
// The teacher's things are in this tab only. A page of the teacher in another tab says where they are (elsewhere).
// The tabs of the PC talk on the BroadcastChannel "pc.teacher.shared":
//   "who" → "here"               is a teacher code in use in another tab?
//   { end, why }                 this visit (js/device.js VISIT_KEY) has ended, in all the copies of its tab
//   { ask } → { preview, form }  the preview of the survey editor, which stores nothing here (survey/edit.js, survey/answer.js)
// js/sync-page.js and js/teacher-page.js load this where it is needed. Words: locales/teacher.*.js "shared.…".

import { HOME } from "./api.js";
import { plain, t } from "./i18n.js";
import { $, el, put } from "./util.js";
import { OVER_KEY, VISIT_KEY, changedHands, closeShared, isShared, sharedIsOver, sharedNote, teacherStorage, usedShared } from "./device.js";
import { leaveThis } from "./teacher-page.js";
import { onState, sendNow, state, w } from "./sync-page.js";
import { readAll } from "./place.js";
import { findSession } from "./sessions.js";
import { onlyHere } from "./sync-store.js";
import { rowsOf } from "./workspace.js";
import { sheet } from "./ui.js";

const LOOK_MS = 60_000, USED_MS = 20_000, WAIT_MS = 10_000, OTHERS_MS = 5000, ANSWER_MS = 2000;
const line = typeof BroadcastChannel === "function" ? new BroadcastChannel("pc.teacher.shared") : null;
const visit = sharedNote(VISIT_KEY);
const root = document.documentElement;

// ---------------------------------------------------------------- the band

const band = $("#sharedBand") || el("div", { class: "banner shared", id: "sharedBand" });          // (js/teacher-page.js)
let draw = () => {};
/** At the top of the page, under its header. */
function show(testid, fill) {
  draw = fill;
  band.dataset.testid = testid;
  draw();
  if (!band.isConnected) $("header").after(band);
}
addEventListener("langchange", () => draw());

/** A page of the teacher in another tab of this PC: here is nothing. (Asked again on coming back: that tab may be closed) */
export function elsewhere() {
  if (isShared() || band.isConnected || !line) return;
  let timer = 0;
  line.onmessage = ({ data }) => { if (data === "here") clearTimeout(timer); else if (data && data.end) band.remove(); };
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (document.hidden || !band.isConnected) return;
    timer = setTimeout(() => band.remove(), ANSWER_MS);
    line.postMessage("who");
  });
  show("shared-elsewhere", () => put(band, el("p", {}, w("shared.elsewhere"))));
}

/** It has just ended: the top page says so, once. (alone: there is nothing else on the page) */
function said(why, alone = false) {
  try { sessionStorage.removeItem(OVER_KEY); } catch { /* then it is said once more */ }
  band.classList.add("over");
  band.setAttribute("role", "status");
  show("shared-over", () => put(band, el("p", {}, w("shared." + why)), alone ? null : el("span", { class: "row" },
    why === "over" || why === "renewed" ? el("a", { class: "btn", href: "teacher.html#have", "data-testid": "shared-enter" }, w("shared.enter")) : null,
    el("button", { class: "btn", type: "button", "data-testid": "shared-close", onclick: () => band.remove() }, w("close")))));
}

// ---------------------------------------------------------------- the end

let over = false, busy = false, asking = false, last = false;            // last: it has ended in another tab, this one sends the rest
/** Nothing stays here. The page goes at once: it still has the teacher's things in its memory, and on the screen.
 *  first: this is where it ended, so the other tabs hear of it. */
function finish(why, first = true) {
  if (over) return;
  over = true;
  root.classList.add("put-away");
  if (isShared()) closeShared(why);
  if (first && line) line.postMessage({ end: visit, why });
  if (navigator.onLine !== false) { location.replace(HOME); return; }
  // No connection: the top page would not come, so this one becomes empty
  document.body.replaceChildren(el("main", { class: "wrap", style: "padding-top: 1.5rem" }, band));
  document.title = plain(t("site.full"));
  history.replaceState(null, "", HOME);
  said(why, true);
  root.classList.remove("put-away");
}

/** Has everything been sent, with what is just being typed here? (A server that does not answer is not waited for longer) */
const allSent = (ms = WAIT_MS) => Promise.race([sendNow().then(() => !state().on || state().sent), new Promise(done => setTimeout(done, ms, false))]);
/** Corrections of something that is handed out, not applied yet. They are on this PC only: in the survey editor
 *  (js/workspace.js), or on the page of a pack, which asks before it is closed (js/pack-admin.js). */
const waiting = () => rowsOf(readAll()).some(r => r.pending);
function unapplied() {
  asking = true;
  const e = new Event("beforeunload", { cancelable: true });
  dispatchEvent(e);
  asking = false;
  return e.defaultPrevented || waiting();
}
/** → what was pressed: "drop", the name of the first button, or "" (the sheet was closed) */
const ask = (title, text, { first = "", drop = "shared.drop" } = {}) => new Promise(done => {
  let how = "";
  const s = sheet({ title: w(title), lead: text, testid: "shared-lost", acts: [
    { label: w("cancel"), kind: "quiet", testid: "shared-stay" },
    { label: w(drop), kind: "danger", testid: "shared-drop", run: () => { how = "drop"; } },
    ...(first ? [{ label: w("shared." + first), kind: "primary", testid: "shared-" + first, run: () => { how = first; } }] : [])] });
  s.node.addEventListener("close", () => done(how), { once: true });
});
/** What was done on results pages here stays here, so it goes now (js/sync-store.js onlyHere). → go on? */
async function leaveWork() {
  const work = onlyHere(teacherStorage());
  if (!work.length) return true;
  const name = ({ sid }) => { const s = findSession(sid); return w("shared.name", { name: (s && s.title) || sid }); };
  const what = ["sorted", "summary", "picks", "names"].filter(x => work.some(y => y.what.includes(x)));
  const there = new URLSearchParams(location.hash.slice(1)).get("open"), first = work.some(x => x.sid === there) ? "back" : "results";
  const how = await ask("shared.work", w("shared.workText", { names: work.map(name).join(w("shared.join")), what: what.map(x => w("shared.work." + x)).join(w("shared.join")) }), { first, drop: "shared.dropWork" });
  if (how === first) location.href = new URL("share.html#open=" + (first === "back" ? there : work[0].sid), HOME).href;
  return how === "drop";
}

/** ［終了］ */
async function end() {
  if (busy || over) return;
  busy = true;
  drawBand();
  sendNow();                                              // (first of all, what is just being typed is written down)
  let go = !unapplied() || (await ask("shared.unsaved", w("shared.unsavedText"))) === "drop";
  go = go && (await leaveWork());
  while (go && !(await allSent())) {
    const how = await ask("shared.lost", w(state().error === "storage" ? "shared.fullText" : "shared.lostText"), { first: "again" });
    if (how === "again") continue;
    go = how === "drop";
    break;
  }
  busy = false;
  if (go) finish("ended"); else drawBand();
}
/** It has ended in a copy of this tab. (One that nobody has used for two hours: this one may be in use) */
async function endToo(why) {
  if (why === "over") return;
  last = true;
  if (why === "ended") await allSent(OTHERS_MS);
  finish(why, false);
}

function drawBand() {
  if (!band.childNodes.length) put(band, el("p"), el("button", { class: "btn", type: "button", "data-testid": "shared-end", onclick: end }));
  const [text, button] = band.childNodes;
  put(text, w("shared.band"));
  put(button, w(busy ? "shared.ending" : "shared.end"));
  button.setAttribute("aria-disabled", String(busy));
}

// ---------------------------------------------------------------- while it is in use

/** On a shared PC: the band, and what ends it. Where it has just ended: the top page says why. */
export function watch() {
  if (!isShared()) {
    const why = sharedNote(OVER_KEY);
    if (!why) return;
    if (new URL(HOME).pathname === location.pathname.replace(/index\.html$/, "")) said(why);
    else location.replace(HOME);
    return;
  }
  show("shared-band", drawBand);

  const look = () => {
    if (over || last) return;
    if (changedHands()) { over = true; root.classList.add("put-away"); leaveThis(); }
    else if (sharedIsOver()) finish(sharedNote(OVER_KEY));
  };
  let seen = Date.now();
  const used = () => { if (Date.now() - seen < USED_MS) return; seen = Date.now(); look(); if (!over) usedShared(); };
  for (const name of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(name, used, { capture: true, passive: true });
  setInterval(look, LOOK_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) look(); });
  // The browser may keep this page for its Back button: it is empty until it is clear that it still belongs here
  addEventListener("pagehide", () => root.classList.add("put-away"));
  addEventListener("pageshow", () => { look(); if (!over) root.classList.remove("put-away"); });

  // The code was made anew on another device, or the list was deleted there
  const gone = s => { if (!s.on && s.error === "gone") finish(s.why === "renewed" ? "renewed" : "deleted"); };
  onState(gone);
  gone(state());

  if (line) line.onmessage = ({ data }) => {
    if (data === "who") line.postMessage("here");
    else if (data && data.end && data.end === visit) endToo(data.why);
  };

  // The tab is closed while something would be lost: the browser asks. (Not on the way to another page of this site)
  let inside = 0;
  const within = () => { inside = Date.now(); };
  if (window.navigation) navigation.addEventListener("navigate", e => { if (!e.destination.sameDocument && new URL(e.destination.url).origin === location.origin) within(); });
  addEventListener("click", e => { const a = e.target.closest && e.target.closest("a[href]"); if (a && a.origin === location.origin && !a.target) within(); }, true);
  addEventListener("beforeunload", e => {
    if (asking) return;
    if (over) { e.stopImmediatePropagation(); return; }
    sendNow();
    if (Date.now() - inside > 1000 && (!state().sent || waiting())) e.preventDefault();
  }, { capture: true });
}

// Each of the teacher's pages has this. Where a teacher code is in use, or was until a moment ago (ended on another device, or
// on a shared PC), the rest follows: js/sync-page.js. Students' phones load nothing more.

import { DEMO, HOME, findSession } from "./api.js";
import { OVER_KEY, changedHands, isShared, sharedIsOver, sharedNote } from "./device.js";
import { t } from "./i18n.js";
import { $, el, store } from "./util.js";

let page = null;
const wanted = () => !DEMO && (isShared() || !!sharedNote(OVER_KEY) || ["pc.teacher.code", "pc.teacher.gone"].some(key => store.get(key)));
/** js/sync-page.js at work on this page, as a promise (of null, where it could not be loaded); null where nobody needs it. */
export function syncing() {
  if (!page && wanted()) page = import("./sync-page.js").then(m => { m.start(); return m; }, () => { page = null; return null; });
  return page;
}

/** What this browser has is brought up to date, where a teacher code is in use: for something that is not here, but may be on
 *  another device. */
export async function upToDate() { const m = await syncing(); if (m) await m.syncNow(); }
/** The server does not take the key of a handout any more: another device of the teacher has made it anew (with the teacher
 *  code). → the key as it is now, or the one that was about to come (js/sessions.js next); "": not known here. The handout is
 *  still there then, and stays in the list: with the new teacher code it opens again (t("share.renewed") says so). */
export async function keyNow(sid, key) {
  const now = () => { const s = findSession(sid); return s && s.key !== key && s.next !== key ? s.key : ""; };
  if (!now()) await upToDate();
  const s = findSession(sid);
  return now() || (s && s.key === key && s.next) || "";
}
/** The way to go on after that. */
export const toCode = () => el("a", { href: "teacher.html", "data-testid": "key-renewed" }, t("share.renewed.go"));
/** A request with the key of a handout, ask(key); once more when there is a newer key. */
export async function withKey(sid, ask) {
  const { key } = findSession(sid) || {};
  try { return await ask(key); } catch (e) {
    const next = e.code === "bad_key" && (await keyNow(sid, key));
    if (!next) throw e;
    return ask(next);
  }
}

/** What "pc:synced" says has another id now (js/sync-merge.js: "a:<id>" …). → the id of this one */
export const idNow = (moved, kind, id) => (moved[`${kind}:${id}`] || `${kind}:${id}`).slice(2);
/** The same of a place, { subject, topic } or null. */
export const placeWith = (moved, place) => place && { ...place, subject: idNow(moved, "j", place.subject || ""), topic: idNow(moved, "w", place.topic || "") };

/** What this page has in its memory is not of the one who uses the tab now (js/device.js changedHands). */
export const leaveThis = () => (isShared() ? location.reload() : location.replace(HOME));

/** The teacher's things on a shared PC are in one tab. A page in another tab of that PC says so, instead of an empty list. */
function lookAround() {
  if (DEMO || isShared() || typeof BroadcastChannel !== "function") return;
  const line = new BroadcastChannel("pc.teacher.shared");                // (js/shared-pc.js answers)
  line.onmessage = e => { if (e.data === "here") { line.close(); import("./shared-pc.js").then(m => m.elsewhere(), () => {}); } };
  line.postMessage("who");
  setTimeout(() => line.close(), 3000);
}

// (The place of its band is kept from the beginning, so that nothing moves when it comes)
if (isShared()) $("header").after(el("div", { class: "banner shared", id: "sharedBand" }));
syncing();
lookAround();
// The browser's Back. The code may have come on teacher.html before it; or this tab was, or is now, on a shared PC
addEventListener("pageshow", e => { if (e.persisted) { if (changedHands() || sharedIsOver()) leaveThis(); else syncing(); } });
addEventListener("storage", e => { if (e.key === "pc.teacher.code") syncing(); });
addEventListener("online", () => syncing());             // (the connection broke while this page was loading)

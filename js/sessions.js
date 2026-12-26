// The teacher's list of handouts, with their management keys (js/device.js says where it is stored):
//   pc.sessions = [{ sid, key, kv?, next?, exp, title, created_at, expires_at, n, pack?, closed? }]        the newest first
//     key   whoever has it sees the answers and can delete them. kv: how often it was renewed, absent = never. next: the key
//           that the server is about to get, or has got already, instead of this one (the teacher code was made anew: js/sync.js)
//     n     how many have answered, when that was last asked        closed   1: not open for answers any more
//     pack  the 授業パック that this handout is a step of
// Pages before 2026-12-26 kept 40 and cut off the rest when they write, keys and all, and a page may still be open from
// then. So the list is stored twice, and what is missing from the first comes back from the second.
//   pc.workspace.ended = [class code]     taken off the list on purpose, or deleted on the server. One that is missing without
//                        this was lost here, and comes back from the teacher's other devices (js/sync-store.js)
// No DOM code. box: { get, set } (js/util.js store; js/sync-store.js reads and writes other storages with it).

import { store } from "./util.js";

// Class codes: 7 characters from 31 (no 0, 1, i, l or o, which are easy to misread).
export const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
export const LIST_KEY = "pc.sessions", TWICE_KEY = "pc.workspace.sessions", ENDED_KEY = "pc.workspace.ended";
export const SESSIONS_MAX = 500;            // the newest ones; the live handouts of several browsers have room (js/sync.js)
const ENDED_MAX = 200;

/** → false: the browser takes no more. The list is in the memory of this page then (js/util.js store), keys and all. */
export function writeSessions(list, box = store) {
  const put = (key, v) => box.set(key, v) !== false;
  if (put(LIST_KEY, list) && put(TWICE_KEY, list)) return true;
  put(TWICE_KEY, []);                       // no room for both: the keys of what is handed out come first
  return put(LIST_KEY, list);
}
/** Has the browser refused the list as it is on this page, so that one of these handouts (as in the list) is not in the one it has? */
export function unstored(rows) {
  if (!store.holds(key => key === LIST_KEY)) return false;
  const has = store.stored(LIST_KEY, []);
  return !Array.isArray(has) || rows.some(s => !has.some(x => x && x.sid === s.sid && x.key === s.key));
}

/** What is handed out now: those whose period is over are gone. */
export function mySessions(box = store, now = Date.now()) {
  const ok = s => s && SID_RE.test(s.sid) && s.key && s.expires_at > now;
  const all = box.get(LIST_KEY, []);
  let live = Array.isArray(all) ? all.filter(ok) : [];
  const here = new Set(live.map(s => s.sid)), all2 = live.length ? box.get(TWICE_KEY, []) : [];      // (an empty list is meant so)
  const lost = Array.isArray(all2) ? all2.filter(s => ok(s) && !here.has(s.sid)) : [];
  if (lost.length) live = [...live, ...lost].sort((a, b) => b.created_at - a.created_at);
  if (lost.length || live.length !== (all || []).length) writeSessions(live, box);
  return live;
}
/** → false: the browser did not take it: its key is on this page only (writeSessions). */
export function rememberSession(s) {
  const all = mySessions(), was = all.find(x => x.sid === s.sid), list = all.filter(x => x !== was);
  // Another key than the one known here, and the server took it: it was renewed elsewhere
  const kv = was ? (was.kv || 0) + (was.key === s.key ? 0 : 1) : 0;
  list.unshift({ sid: s.sid, key: s.key, ...(kv ? { kv } : {}), ...(was && was.next && was.key === s.key ? { next: was.next } : {}), exp: s.exp, title: s.title || "", created_at: s.created_at || Date.now(), expires_at: s.expires_at, n: s.n || 0,
    ...(s.pack ? { pack: s.pack } : {}) });
  const stored = writeSessions(list.slice(0, SESSIONS_MAX)), ended = endedSessions();
  if (ended.includes(s.sid)) store.set(ENDED_KEY, ended.filter(x => x !== s.sid));
  return stored;
}
export function updateSession(sid, patch) {
  const list = mySessions();
  const i = list.findIndex(x => x.sid === sid);
  if (i >= 0) { list[i] = { ...list[i], ...patch }; writeSessions(list); }
}
export function forgetSession(sid) {
  store.set(ENDED_KEY, [sid, ...endedSessions().filter(x => x !== sid)].slice(0, ENDED_MAX));
  writeSessions(mySessions().filter(x => x.sid !== sid));
}
export const endedSessions = (box = store) => { const a = box.get(ENDED_KEY, []); return Array.isArray(a) ? a.filter(x => typeof x === "string") : []; };
export const findSession = sid => mySessions().find(x => x.sid === sid) || null;

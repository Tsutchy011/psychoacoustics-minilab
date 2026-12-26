// Where this tab keeps the teacher's things: the list of handouts with their keys, saved surveys, the teacher code (js/sync.js).
//   as a rule       localStorage: this browser, until something is deleted
//   on a shared PC  sessionStorage: this tab only (共用のPC, js/shared-pc.js), gone when the tab is closed, when the teacher
//                   presses ［終了］, or SHARED_MS after the last use (browsers bring a closed tab back with its sessionStorage).
//                   What the PC itself holds of somebody else is neither shown nor touched meanwhile, nor afterwards by a
//                   page that is still there.
// Everything that reads or writes the teacher's things asks teacherStorage(), so that nothing of them stays on a shared PC,
// and so that what changes in this tab is heard of (onTeacherChange). What belongs to somebody who answers (codes joined,
// answers being written) and the language and colours are not the teacher's: they stay in localStorage.
// No DOM code (the tests run it in Node).

/** The keys of the teacher's things. */
const TEACHER = /^pc\.(?:sessions|kept|workspace(?:\.(?:sessions|surveys|ended))?|survey\.(?:library|saved|sets|draft|panel\..+)|report\..+|teacher\..+)$/;
export const isTeacherKey = key => TEACHER.test(key);

// In sessionStorage: this tab is on a shared PC, and when it was last used | the same number in all tabs of this visit (a tab
// can be duplicated) | why it ended ("ended", "over", "renewed", "deleted"), until the top page has said so
export const SHARED_KEY = "pc.teacher.shared", VISIT_KEY = "pc.teacher.visit", OVER_KEY = "pc.teacher.over";
export const SHARED_MS = 2 * 3600_000;
// In localStorage: the numbers of the visits that have ended here, each with the time. A copy of the tab may have been closed
// before the end; brought back afterwards, it still has everything. After SHARED_MS it is over by itself, and the note goes
export const ENDED_KEY = "pc.shared.ended";
const VIEW_KEY = "pc.workspace.view";                   // (what is open in the list, js/workspace-view.js: it goes as well)

const own = name => { try { return globalThis[name] || null; } catch { return null; } };       // (a browser may refuse even to be asked)
const read = (s, key) => { try { return s ? s.getItem(key) : null; } catch { return null; } };

/** Is this tab on a shared PC? */
export const isShared = () => read(own("sessionStorage"), SHARED_KEY) != null;
const number = () => read(own("sessionStorage"), VISIT_KEY) || "?";
const visit = () => (isShared() ? number() : "");
/** [number, time] of each visit that has ended in the last two hours. */
function ended(now) {
  try { return JSON.parse(read(own("localStorage"), ENDED_KEY) || "[]").filter(([id, at]) => typeof id === "string" && now - at <= SHARED_MS); } catch { return []; }
}
function noteEnded(list) {
  const s = own("localStorage");
  try { if (list.length) s.setItem(ENDED_KEY, JSON.stringify(list.slice(-20))); else s.removeItem(ENDED_KEY); } catch { /* no room: the copies of the tab hear of it, if they are open */ }
}
let began = "";                                         // the visit that this page belongs to ("": it is not on a shared PC)
/** The tab is not what it was when this page was opened (the browser's Back: after ［終了］, or when somebody else has begun).
 *  What the page has in its memory is another teacher's: it must be left, and until then it reads and writes nothing. */
export const changedHands = () => visit() !== began;

// ---------------------------------------------------------------- the storage, with ears

const ears = new Set(), heard = new WeakMap();
/** fn(key) after each change of the teacher's things that this tab makes. → stop listening */
export function onTeacherChange(fn) { ears.add(fn); return () => ears.delete(fn); }
const tell = key => { for (const fn of ears) fn(key); };

/** All keys of a storage. */
export const keysOf = s => Array.from({ length: s.length || 0 }, (_, i) => s.key(i)).filter(k => k != null);

function withEars(s) {
  let w = heard.get(s);
  if (!w) {
    w = {
      getItem: key => s.getItem(key),
      // (Told as well when the browser refuses: the page goes on with it, js/util.js store)
      setItem(key, value) { if (s.getItem(key) !== String(value)) try { s.setItem(key, value); } finally { tell(key); } },
      removeItem(key) { if (s.getItem(key) != null) { s.removeItem(key); tell(key); } },
      key: i => s.key(i),
      get length() { return s.length; },
    };
    heard.set(s, w);
  }
  return w;
}

/** The storage for the teacher's things in this tab; null where the browser refuses, and on a page that must be left. */
export function teacherStorage() {
  const s = changedHands() ? null : own(began ? "sessionStorage" : "localStorage");
  return s && withEars(s);
}
/** The storage that a key belongs in. */
export const storageFor = key => (isTeacherKey(key) ? teacherStorage() : own("localStorage"));

// ---------------------------------------------------------------- a shared PC

const note = (key, value) => { try { sessionStorage.setItem(key, String(value)); return true; } catch { return false; } };
function clear() {
  const s = own("sessionStorage");
  if (s) for (const key of keysOf(s)) if (isTeacherKey(key) || key === VIEW_KEY) s.removeItem(key);
}

/** From now on this tab is on a shared PC. false: the browser refuses. */
export function startShared(now = Date.now()) {
  clear();
  if (!note(VISIT_KEY, Math.random().toString(36).slice(2)) || !note(SHARED_KEY, now)) { clear(); return false; }
  began = visit();
  return true;
}
/** It did not come to anything (the code was not right): the page goes on as before. */
export function endShared() { clear(); began = ""; }
/** It is in use (noted once a minute at most). */
export function usedShared(now = Date.now()) {
  if (isShared() && now - Number(read(own("sessionStorage"), SHARED_KEY)) > 60_000) note(SHARED_KEY, now);
}
/** The end: nothing of the teacher is left in this tab. The page has to be left at once (changedHands). why: OVER_KEY */
export function closeShared(why, now = Date.now()) {
  // (Not used for two hours is the end of this tab alone: a copy of it may be in use)
  if (why !== "over" && isShared() && number() !== "?") noteEnded([...ended(now).filter(([id]) => id !== number()), [number(), now]]);
  clear();
  note(OVER_KEY, why);
}
/** Not used for a while: that is the end as well. Or the visit has ended in another tab: one that is open hears of it by itself
 *  (js/shared-pc.js) and may still have something to send; one that is opened now has nothing any more. → true when it was over */
export function sharedIsOver(now = Date.now()) {
  if (!isShared()) return false;
  const why = ended(now).some(([id]) => id === number()) ? "ended" : now - Number(read(own("sessionStorage"), SHARED_KEY)) > SHARED_MS ? "over" : "";
  if (why) closeShared(why, now);
  return !!why;
}
/** One of the notes above; "": there is none. */
export const sharedNote = key => read(own("sessionStorage"), key) || "";

// Before any other code reads what is stored. A tab that was closed may be brought back after hours, or after the end; and a
// page may have been left while the code was still being looked up: then there is nothing yet
sharedIsOver();
if (read(own("localStorage"), ENDED_KEY) != null && !ended(Date.now()).length) noteEnded([]);
if (isShared() && read(own("sessionStorage"), "pc.teacher.code") == null) clear();
began = visit();

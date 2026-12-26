// Where this tab keeps the teacher's things: the list of handouts with their keys, saved surveys, the teacher code (js/sync.js).
//   as a rule       localStorage: this browser, until something is deleted
//   on a shared PC  sessionStorage: this tab only (共用のPC, js/teacher.js), gone when the tab is closed, when the teacher
//                   presses ［終了］, or SHARED_MS after the last use (browsers bring a closed tab back with its sessionStorage).
//                   What the PC itself holds of somebody else is neither shown nor touched meanwhile.
// Everything that reads or writes the teacher's things asks teacherStorage(), so that nothing of them stays on a shared PC,
// and so that what changes in this tab is heard of (onTeacherChange). What belongs to somebody who answers (codes joined,
// answers being written) and the language and colours are not the teacher's: they stay in localStorage.
// No DOM code (the tests run it in Node).

/** The keys of the teacher's things. */
const TEACHER = /^pc\.(?:sessions|kept|workspace(?:\.(?:sessions|surveys|ended))?|survey\.(?:library|saved|sets|draft|panel\..+)|report\..+|teacher\..+)$/;
export const isTeacherKey = key => TEACHER.test(key);

export const SHARED_KEY = "pc.teacher.shared";          // in sessionStorage: this tab is on a shared PC; when it was last used
export const SHARED_MS = 2 * 3600_000;

const own = name => { try { return globalThis[name] || null; } catch { return null; } };       // (a browser may refuse even to be asked)
const read = (s, key) => { try { return s ? s.getItem(key) : null; } catch { return null; } };

/** Is this tab on a shared PC? */
export const isShared = () => read(own("sessionStorage"), SHARED_KEY) != null;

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
      setItem(key, value) { if (s.getItem(key) !== String(value)) { s.setItem(key, value); tell(key); } },
      removeItem(key) { if (s.getItem(key) != null) { s.removeItem(key); tell(key); } },
      key: i => s.key(i),
      get length() { return s.length; },
    };
    heard.set(s, w);
  }
  return w;
}

/** The storage for the teacher's things in this tab; null where the browser refuses. */
export function teacherStorage() {
  const s = own(isShared() ? "sessionStorage" : "localStorage");
  return s && withEars(s);
}
/** The storage that a key belongs in. */
export const storageFor = key => (isTeacherKey(key) ? teacherStorage() : own("localStorage"));

// ---------------------------------------------------------------- a shared PC

/** From now on this tab is on a shared PC. false: the browser refuses. */
export function startShared(now = Date.now()) {
  try { sessionStorage.setItem(SHARED_KEY, String(now)); return true; } catch { return false; }
}
/** It is in use (noted once a minute at most). */
export function usedShared(now = Date.now()) {
  if (isShared() && now - Number(read(own("sessionStorage"), SHARED_KEY)) > 60_000) startShared(now);
}
/** Nothing of the teacher is left in this tab. */
export function endShared() {
  const s = own("sessionStorage");
  if (s) for (const key of keysOf(s)) if (isTeacherKey(key)) s.removeItem(key);
}
/** Not used for a while: over. → true when it was over */
export function sharedIsOver(now = Date.now()) {
  if (!isShared() || now - Number(read(own("sessionStorage"), SHARED_KEY)) <= SHARED_MS) return false;
  endShared();
  return true;
}
/** Was it over when this page was opened? (Then the page says so.) Asked before any other code reads what is stored. */
export const wasOver = sharedIsOver();

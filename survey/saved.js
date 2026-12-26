// Surveys saved in this browser (開く・取り込む → このブラウザに保存), by subject (科目): each subject holds up to
// PER_SUBJECT surveys, and every new subject has room for PER_SUBJECT more (up to SUBJECTS_MAX subjects).
// Stored under pc.survey.library as { v: 2, current, subjects: [subject], surveys: [entry] }:
//   subject  { id, name, created_at }                  in the order shown
//   entry    { id, subject, title, saved_at, form }     newest first; form: the shape of js/survey/form.js (as kept)
//   current  the subject chosen last: new copies go there
// Pages before 2026-12-13 kept one list of up to 20 under pc.survey.saved: [{ id, title, saved_at, form }].
// readLibrary takes it into a subject (named by the caller, 「科目 1」) and the caller removes the old list once the
// library is stored. A page still open from before may write the old list again: it is taken in again the next
// time, without the entries already taken.
// Pages before 2026-12-26 kept FIRST surveys per subject and would cut off the rest when they write, and a page may still
// be open from then: the surveys of a subject after the first FIRST are stored under pc.workspace.surveys, which those
// pages do not know.
// The lists of several browsers may be joined (教員コード, js/sync.js). So PER_SUBJECT and SUBJECTS_MAX limit what is added, and
// what is stored already is read whole.
// No DOM code (the tests run it in Node). The changing functions change the library in place; writeLibrary
// returns false when this browser refuses (storage full or blocked), and the caller then reads the library
// again, so that nothing half-done stays.

import { newId } from "../js/survey/form.js";
import { teacherStorage } from "../js/device.js";

export const LIB_KEY = "pc.survey.library";
export const OLD_KEY = "pc.survey.saved";
export const LIB_V = 2;
export const MORE_KEY = "pc.workspace.surveys";
export const PER_SUBJECT = 100;
const FIRST = 20;
export const UNFILED = "none";        // the subject for surveys without one, made when it is needed (js/workspace.js)
export const SUBJECTS_MAX = 30;
const SUBJECTS_READ = 300;
export const NAME_MAX = 80;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const isForm = f => isObj(f) && Array.isArray(f.items);
const ID_RE = /^[a-z0-9]{1,12}$/;
const time = v => (Number(v) > 0 ? Number(v) : Date.now());

/** A name on one line, at most NAME_MAX characters ("" stays "" unless a fallback is given). */
export const cleanName = (s, fallback = "") =>
  [...String(s == null ? "" : s).replace(/\s+/g, " ").trim()].slice(0, NAME_MAX).join("").trim() || fallback;

/** Storage that forgets on reload, for a browser that blocks localStorage (the page still works then). */
export function memoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    key: i => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

export const emptyLibrary = () => ({ v: LIB_V, current: "", subjects: [], surveys: [] });

export const countIn = (lib, sid) => lib.surveys.reduce((n, e) => n + (e.subject === sid ? 1 : 0), 0);
export const surveysIn = (lib, sid) => lib.surveys.filter(e => e.subject === sid);
export const findSubject = (lib, sid) => (sid ? lib.subjects.find(s => s.id === sid) || null : null);
export const findSurvey = (lib, id) => (id ? lib.surveys.find(e => e.id === id) || null : null);
/** A subject by its name (as typed: spaces and width do not matter), or null. */
export const subjectNamed = (lib, name) => {
  const key = cleanName(name).normalize("NFKC").toLowerCase();
  return key ? lib.subjects.find(s => s.name.normalize("NFKC").toLowerCase() === key) || null : null;
};

/** A name that no other subject has yet: "name", "name (2)" … */
export function freeName(subjects, name, except = "") {
  const used = new Set(subjects.filter(s => s.id !== except).map(s => s.name));
  if (!used.has(name)) return name;
  for (let i = 2; ; i++) {
    const n = cleanName(`${name} (${i})`);
    if (!used.has(n)) return n;
  }
}

function parse(storage, key) {
  try { return JSON.parse(storage.getItem(key) || "null"); } catch { return null; }
}

/**
 * The library in this browser, with the old list taken in: { lib, migrated } (migrated: the old entries taken
 * in now; the caller writes the library and then removes the old list). firstName: the name of the subject they
 * go to (「科目 1」); a subject of that name with room is used again.
 */
export function readLibrary(storage = teacherStorage(), { firstName = "科目 1" } = {}) {
  const kept = parse(storage, LIB_KEY), rest = parse(storage, MORE_KEY), more = isObj(rest) && Array.isArray(rest.surveys) ? rest.surveys : [];
  const raw = isObj(kept) || !more.length ? kept : { subjects: [], surveys: [] };
  const lib = emptyLibrary();
  const sids = new Set(), eids = new Set();
  if (isObj(raw)) {
    for (const x of Array.isArray(raw.subjects) ? raw.subjects : []) {
      if (lib.subjects.length >= SUBJECTS_READ) break;
      if (!isObj(x)) continue;
      const id = typeof x.id === "string" && ID_RE.test(x.id) && !sids.has(x.id) ? x.id : newId(sids, 6);
      sids.add(id);
      lib.subjects.push({ id, name: freeName(lib.subjects, cleanName(x.name, firstName)), created_at: time(x.created_at) });
    }
    const counts = new Map(), listed = Array.isArray(raw.surveys) ? raw.surveys : [], there = new Set(listed.map(x => isObj(x) && x.id));
    // (A subject that an older page removed took only the surveys along that it knew.)
    const others = more.filter(x => isObj(x) && isForm(x.form) && !there.has(x.id)).map(x => (sids.has(x.subject) ? x : { ...x, subject: UNFILED }));
    if (others.some(x => x.subject === UNFILED)) { unfiled(lib); sids.add(UNFILED); }
    for (const [i, x] of [...listed, ...others].entries()) {
      if (!isObj(x) || !isForm(x.form) || typeof x.subject !== "string" || !sids.has(x.subject)) continue;
      const n = counts.get(x.subject) || 0;
      if (n >= PER_SUBJECT && x.subject !== UNFILED && i < listed.length) continue;       // (more than writeLibrary puts there)
      const id = typeof x.id === "string" && ID_RE.test(x.id) && !eids.has(x.id) ? x.id : newId(eids, 6);
      eids.add(id);
      counts.set(x.subject, n + 1);
      lib.surveys.push({ id, subject: x.subject, title: cleanName(x.title), saved_at: time(x.saved_at), form: x.form });
    }
    if (typeof raw.current === "string" && sids.has(raw.current)) lib.current = raw.current;
  }

  // the list of the pages before subjects
  const old = parse(storage, OLD_KEY);
  const olds = (Array.isArray(old) ? old : []).filter(e => isObj(e) && isForm(e.form) && !(typeof e.id === "string" && eids.has(e.id)));
  let migrated = 0, sub = subjectNamed(lib, firstName);
  for (const e of olds) {
    if (!sub || countIn(lib, sub.id) >= PER_SUBJECT) {
      if (lib.subjects.length >= SUBJECTS_MAX) break;
      sub = { id: newId(sids, 6), name: freeName(lib.subjects, cleanName(firstName, "1")), created_at: Date.now() };
      sids.add(sub.id);
      lib.subjects.push(sub);
    }
    const id = typeof e.id === "string" && ID_RE.test(e.id) && !eids.has(e.id) ? e.id : newId(eids, 6);
    eids.add(id);
    lib.surveys.push({ id, subject: sub.id, title: cleanName(e.title), saved_at: time(e.saved_at), form: e.form });
    migrated++;
  }
  if (!lib.current && lib.subjects.length) lib.current = (migrated && sub ? sub : lib.subjects[0]).id;
  return { lib, migrated };
}

/** Store the library; false when this browser refuses (storage full, or blocked). */
export function writeLibrary(lib, storage = teacherStorage()) {
  const counts = new Map(), first = [], more = [];
  for (const e of lib.surveys) {
    const n = (counts.get(e.subject) || 0) + 1;
    counts.set(e.subject, n);
    (n > FIRST ? more : first).push(e);
  }
  let had = null;
  const back = () => { try { if (had == null) storage.removeItem(MORE_KEY); else storage.setItem(MORE_KEY, had); } catch { /* as it was */ } };
  try {
    had = storage.getItem(MORE_KEY);
    if (more.length) storage.setItem(MORE_KEY, JSON.stringify({ v: 1, surveys: more }));
  } catch {
    return false;
  }
  try {
    storage.setItem(LIB_KEY, JSON.stringify({ v: LIB_V, current: lib.current, subjects: lib.subjects, surveys: first }));
  } catch {
    if (more.length) back();
    return false;
  }
  if (!more.length && had != null) try { storage.removeItem(MORE_KEY); } catch { /* read again next time: nothing is there twice */ }
  return true;
}

/** Remove the list of the pages before subjects (once the library holds it). */
export function removeOld(storage = teacherStorage()) {
  try { storage.removeItem(OLD_KEY); } catch { /* blocked: nothing to remove */ }
}

// ---------------------------------------------------------------- changes (in place)

/** A new subject, which becomes the current one. { ok, subject } or { ok: false, code: "empty" | "subjects_full" },
 *  or { ok: false, code: "exists", subject } when a subject has that name already (width and case aside). */
export function addSubject(lib, name) {
  const n = cleanName(name);
  if (!n) return { ok: false, code: "empty" };
  const same = subjectNamed(lib, n);
  if (same) return { ok: false, code: "exists", subject: same };
  if (lib.subjects.length >= SUBJECTS_MAX) return { ok: false, code: "subjects_full", max: SUBJECTS_MAX };
  const subject = { id: newId(new Set(lib.subjects.map(s => s.id)), 6), name: freeName(lib.subjects, n), created_at: Date.now() };
  lib.subjects.push(subject);
  lib.current = subject.id;
  return { ok: true, subject };
}

/** The current subject, or a new one named `name` when there is none yet. */
export function currentSubject(lib, name) {
  const s = findSubject(lib, lib.current) || lib.subjects[0] || null;
  if (s) return { ok: true, subject: s };
  return addSubject(lib, name);
}

export function renameSubject(lib, sid, name) {
  const s = findSubject(lib, sid), n = cleanName(name);
  if (!s) return { ok: false, code: "none" };
  if (!n) return { ok: false, code: "empty" };
  s.name = freeName(lib.subjects, n, s.id);
  return { ok: true, subject: s };
}

/** Remove a subject and the surveys in it; returns how many surveys went with it (-1: no such subject). */
export function removeSubject(lib, sid) {
  const i = lib.subjects.findIndex(s => s.id === sid);
  if (i < 0) return -1;
  lib.subjects.splice(i, 1);
  const before = lib.surveys.length;
  lib.surveys = lib.surveys.filter(e => e.subject !== sid);
  if (lib.current === sid) lib.current = lib.subjects.length ? lib.subjects[Math.min(i, lib.subjects.length - 1)].id : "";
  return before - lib.surveys.length;
}

/** The subject for surveys without one, made when there is none yet. (Its name is read on older pages only.) */
export function unfiled(lib) {
  let s = findSubject(lib, UNFILED);
  if (!s) lib.subjects.push(s = { id: UNFILED, name: freeName(lib.subjects, "未分類"), created_at: Date.now() });
  return s;
}

/** Remove a subject and keep its surveys, now without a subject; returns how many (-1: no such subject). */
export function dropSubject(lib, sid) {
  if (sid === UNFILED || !findSubject(lib, sid)) return -1;
  const mine = surveysIn(lib, sid);
  if (mine.length) { unfiled(lib); for (const e of mine) e.subject = UNFILED; }
  removeSubject(lib, sid);
  return mine.length;
}

/**
 * Save a survey: over the entry `id` when it exists (it keeps its subject and name), else as a new entry in
 * `subject` (first in the list; as: the id it gets, when no other has it).
 * { ok, entry, over } or { ok: false, code: "no_subject" | "subject_full", max, subject }.
 */
export function putSurvey(lib, { id = "", as = "", subject = "", title = "", form, now = Date.now() } = {}) {
  const e = findSurvey(lib, id);
  if (e) {
    e.form = form;
    e.saved_at = now;
    return { ok: true, entry: e, over: true };
  }
  const sub = findSubject(lib, subject);
  if (!sub) return { ok: false, code: "no_subject" };
  if (countIn(lib, sub.id) >= PER_SUBJECT) return { ok: false, code: "subject_full", max: PER_SUBJECT, subject: sub };
  const entry = { id: ID_RE.test(as) && !findSurvey(lib, as) ? as : newId(new Set(lib.surveys.map(x => x.id)), 6), subject: sub.id, title: cleanName(title), saved_at: now, form };
  lib.surveys.unshift(entry);
  lib.current = sub.id;
  return { ok: true, entry, over: false };
}

/** Move a survey to another subject. { ok } or { ok: false, code: "none" | "subject_full", max, subject }. */
export function moveSurvey(lib, id, sid) {
  const e = findSurvey(lib, id), sub = findSubject(lib, sid);
  if (!e || !sub) return { ok: false, code: "none" };
  if (e.subject === sub.id) return { ok: true, entry: e, subject: sub };
  if (countIn(lib, sub.id) >= PER_SUBJECT && sub.id !== UNFILED) return { ok: false, code: "subject_full", max: PER_SUBJECT, subject: sub };
  e.subject = sub.id;
  return { ok: true, entry: e, subject: sub };
}

export function renameSurvey(lib, id, title) {
  const e = findSurvey(lib, id), n = cleanName(title);
  if (!e || !n) return false;
  e.title = n;
  return true;
}

export function removeSurvey(lib, id) {
  const before = lib.surveys.length;
  lib.surveys = lib.surveys.filter(e => e.id !== id);
  return lib.surveys.length < before;
}

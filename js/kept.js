// Copies of what this browser handed out (控え), to hand it out again another year: a survey's questions, a mini
// experiment's settings, a 授業パック with the questions of its steps. The server deletes a handout when its period is
// over (90 days at most); these copies stay in this browser, and in a file the teacher saves. They hold no teacher
// key and no answer of a student.
// Stored under pc.kept as { v: 1, items: [entry] }, newest first:
//   { sid, exp, title, lang, days, at, link?, form?, seen?, an?, figs?, pack? }
//   title   the class title, "" when none           at      when it was handed out
//   link    an experiment's hand-in page            form    a survey's questions, a quiz's answers included
//   seen    when students had these words, by the server's clock, for a survey whose words were corrected after it was handed
//           out: of the copies on two devices, the later words count (js/sync-merge.js)
//   an      the settings of 条件別の集計 made for a survey's results (js/survey/analysis.js), without the sentences the
//           teacher wrote about those answers; [] when they were deleted, absent when there never were any
//   figs    the same for its figures (統計の図, js/survey/figure.js)
//   pack    { steps: [{ sid, exp, title, form?, seen?, an?, figs? }], waits?, riape } (js/lesson-pack.js); its steps have no entry of
//           their own; a survey step without `form`: its questions could not be read in this browser
// No DOM code (the tests run it in Node). Where storage is full or blocked nothing is kept, and nothing else fails.

import { SURVEY, cleanForm } from "./survey/form.js";
import { PACK, PACK_LIMITS, packConfig, line } from "./lesson-pack.js";
import { teacherStorage as local } from "./device.js";

export const KEPT_KEY = "pc.kept";
export const KEPT_FORMAT = "psychoacoustics-minilab/kept";    // the file's "format", as in survey/keepfile.js
export const KEPT_MAX = 600;                 // entries; the oldest go first
export const KEPT_CHARS = 1_200_000;         // characters of JSON (browsers allow about 2.5 to 5 million in all)
const FILE_ITEMS = 1000;                     // entries read from one file
// 条件別の集計 and figures of one survey, and characters of their JSON. (A results page adds 20 and 30 at most, js/survey; those
// of several browsers may be joined, js/sync-merge.js, so more are read. What is joined has to keep to this as well)
export const AN_READ = 60, FIGS_READ = 90;
const SETTINGS_CHARS = 120_000;

const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const newest = (a, b) => b.at - a.at;

function cleanLink(v) {
  if (!isObj(v)) return null;
  if (v.mode === "gform" && /^[A-Za-z0-9_-]{10,120}$/.test(v.form) && /^\d{4,12}$/.test(v.entry)) return { mode: "gform", form: v.form, entry: String(v.entry) };
  if (v.mode === "page" && typeof v.url === "string" && /^https:\/\/\S+$/i.test(v.url) && v.url.length <= PACK_LIMITS.url) return { mode: "page", url: v.url };
  return null;
}

/** Settings of a results page; what they say is checked where they are used (js/survey/analysis.js, js/survey/figure.js). */
function cleanSettings(v, max) {
  if (!Array.isArray(v)) return undefined;
  const out = [];
  let size = 0;
  for (const { note, ...d } of v.filter(isObj).slice(0, max)) if ((size += JSON.stringify(d).length) <= SETTINGS_CHARS) out.push(d);
  return out;
}
export const cleanAn = v => cleanSettings(v, AN_READ), cleanFigs = v => cleanSettings(v, FIGS_READ);

/** One entry, checked, or null when nothing can be handed out from it. strict (from a file): the questions are checked in
 *  full as well (in this browser they were when they were handed out, and they are again before the next time). */
function cleanEntry(x, strict = false) {
  if (!isObj(x) || !SID_RE.test(x.sid) || typeof x.exp !== "string" || !/^[a-z_]{1,40}$/.test(x.exp)) return null;
  const formOf = f => {
    if (!isObj(f) || !Array.isArray(f.items)) return null;
    if (!strict) return f;
    try { return cleanForm(f); } catch { return null; }
  };
  const settings = v => {
    const seen = Math.floor(Number(v.seen)), an = cleanAn(v.an), figs = cleanFigs(v.figs);
    return { ...(seen > 0 ? { seen } : {}), ...(an ? { an } : {}), ...(figs ? { figs } : {}) };
  };
  const days = Math.round(Number(x.days));
  const e = { sid: x.sid, exp: x.exp, title: line(x.title, PACK_LIMITS.title), lang: x.lang === "en" ? "en" : "ja",
    days: days >= 1 && days <= 90 ? days : 30, at: Number(x.at) > 0 ? Math.floor(Number(x.at)) : Date.now() };
  if (x.exp === PACK) {
    const c = packConfig(x.pack), raw = isObj(x.pack) && Array.isArray(x.pack.steps) ? x.pack.steps : [];
    if (!c.steps.length) return null;
    const steps = c.steps.map(s => {
      const r = raw.find(y => isObj(y) && y.sid === s.sid) || {}, f = s.exp === SURVEY ? formOf(r.form) : null;
      return f ? { ...s, form: f, ...settings(r) } : s;
    });
    e.pack = { steps, ...(c.waits ? { waits: c.waits.map(w => ({ ...w, open: false })) } : {}), riape: c.riape };
  } else if (x.exp === SURVEY) {
    e.form = formOf(x.form);
    if (!e.form) return null;
    Object.assign(e, settings(x));
  } else {
    const link = cleanLink(x.link);
    if (link) e.link = link;
  }
  return e;
}

/** The copies in this browser, newest first. */
export function readKept(storage = local()) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(KEPT_KEY) || "null"); } catch { raw = null; }
  return (isObj(raw) && Array.isArray(raw.items) ? raw.items : []).map(x => cleanEntry(x)).filter(Boolean).sort(newest);
}

/** Those there is room for, newest first. */
export function fitKept(items) {
  const out = [];
  let size = 0;
  for (const x of [...items].sort(newest).slice(0, KEPT_MAX)) {
    const n = JSON.stringify(x).length;
    if (out.length && size + n > KEPT_CHARS) break;
    out.push(x);
    size += n + 1;
  }
  return out;
}
export function writeKept(items, storage = local()) {
  try { storage.setItem(KEPT_KEY, JSON.stringify({ v: 1, items: fitKept(items) })); return true; } catch { return false; }
}

const stepsOf = e => (e.pack ? e.pack.steps : []);
/** Where a survey's questions are: its entry, or the pack's step (null: not kept). */
const surveyIn = (items, sid) => {
  for (const e of items) for (const x of [e, ...stepsOf(e)]) if (x.sid === sid && x.form) return x;
  return null;
};
/** What is known of a survey from before, where it is not given again: its questions, the settings of its results page. */
const before = (items, x) => {
  const was = surveyIn(items, x.sid) || {}, same = !!was.form && (!x.form || JSON.stringify(x.form) === JSON.stringify(was.form));
  return { form: x.form || was.form, seen: same ? was.seen : x.seen, an: x.an || was.an, figs: x.figs || was.figs };
};

export const findKept = (sid, storage = local()) => readKept(storage).find(e => e.sid === sid) || null;
/** The questions of a survey, from its own copy or from the pack it is a step of (null: not kept). */
export const keptForm = (sid, storage = local()) => (surveyIn(readKept(storage), sid) || {}).form || null;
const surveysWith = (key, storage) => readKept(storage).flatMap(e => [e, ...stepsOf(e)].filter(x => x.form && x[key]).map(x => ({ sid: x.sid, at: e.at, form: x.form, [key]: x[key] })));
/** The surveys whose 条件別の集計 are kept: [{ sid, at, form, an }], the latest handout first. */
export const keptAn = (storage = local()) => surveysWith("an", storage);
/** The surveys whose figures are kept: [{ sid, at, form, figs }], the latest handout first. */
export const keptFigs = (storage = local()) => surveysWith("figs", storage);

/**
 * Keep a copy of a handout, or bring its copy up to date. What is not given (the questions of a pack's step whose key
 * this browser does not have, the settings of its results page) stays as it was kept. seen (of a survey, or of a step): when
 * the server had these questions. → true when the copy is there.
 */
export function keepHandout(x, storage = local()) {
  const items = readKept(storage), old = items.find(e => e.sid === x.sid);
  if (x.exp !== PACK && items.some(e => stepsOf(e).some(s => s.sid === x.sid))) return x.form ? fixKept(x.sid, x.form, storage, x.seen) : true;
  const e = cleanEntry({
    ...x, at: old ? old.at : x.at, days: old ? old.days : x.days,          // as when it was handed out
    ...(x.exp === SURVEY ? before(items, x) : {}),
    ...(x.exp === PACK && isObj(x.pack) ? { pack: { ...x.pack, steps: (x.pack.steps || []).map(s => (s.exp === SURVEY ? { ...s, ...before(items, s) } : s)) } } : {}),
  });
  if (!e) return false;
  if (old && JSON.stringify(old) === JSON.stringify(e)) return true;
  const own = new Set([e.sid, ...stepsOf(e).map(s => s.sid)]);
  return writeKept([e, ...items.filter(i => !own.has(i.sid))], storage);
}

/** A survey's corrected questions (文言を直す), in its own copy or its pack's. seen: when the server had them. → false when
 *  there is no copy to correct. */
export function fixKept(sid, form, storage = local(), seen = 0) {
  const items = readKept(storage), text = JSON.stringify(form);
  let hit = false, other = false;
  for (const e of items) for (const x of [e, ...stepsOf(e)]) if (x.sid === sid && x.exp === SURVEY) {
    hit = true;
    if (JSON.stringify(x.form) === text) continue;
    other = true;
    x.form = form;
    if (seen > 0) x.seen = seen; else delete x.seen;
  }
  return hit && (!other || writeKept(items, storage));
}

function keepSettings(key, sid, next, storage) {
  const items = readKept(storage), x = surveyIn(items, sid);
  if (!x || !next) return false;
  if (JSON.stringify(x[key]) === JSON.stringify(next)) return true;
  x[key] = next;
  return writeKept(items, storage);
}
/** The settings of 条件別の集計, as they are now on the results page of a survey. → false when it has no copy. */
export const keepAn = (sid, an, storage = local()) => keepSettings("an", sid, cleanAn(an), storage);
/** The same for its figures. */
export const keepFigs = (sid, figs, storage = local()) => keepSettings("figs", sid, cleanFigs(figs), storage);

export function forgetKept(sid, storage = local()) {
  return writeKept(readKept(storage).filter(e => e.sid !== sid), storage);
}

// ---------------------------------------------------------------- one file with all copies

export const keptFile = (items, now = Date.now()) => JSON.stringify({ schemaVersion: 1, format: KEPT_FORMAT, saved_at: new Date(now).toISOString(), items }, null, 1);

/** The text of such a file → { items, skipped } (skipped: how many cannot be used), or null: it is another file. */
export function readKeptFile(text) {
  let d = null;
  try { d = JSON.parse(String(text).replace(/^\ufeff/, "")); } catch { return null; }
  if (!isObj(d) || d.format !== KEPT_FORMAT || !Array.isArray(d.items)) return null;
  const items = d.items.slice(0, FILE_ITEMS).map(x => cleanEntry(x, true)).filter(Boolean);
  return { items, skipped: d.items.length - items.length };
}

/** Add the copies of a file that this browser does not have yet → how many came in, or -1 when there is no room. */
export function addKept(list, storage = local()) {
  const items = readKept(storage), have = new Set(items.flatMap(e => [e.sid, ...stepsOf(e).map(s => s.sid)]));
  const fresh = list.filter((e, i) => !have.has(e.sid) && list.findIndex(x => x.sid === e.sid) === i);
  if (!fresh.length) return 0;
  if (!writeKept([...items, ...fresh], storage)) return -1;
  const now = new Set(readKept(storage).map(e => e.sid));
  return fresh.filter(e => now.has(e.sid)).length;
}

// Template sets (テンプレートセット): named groups of survey templates kept in this browser, for example one set
// per course with a template per lecture (「音響音声学のリアペセット」).
// Stored under pc.survey.sets as { v: 1, sets: [set] }:
//   set       { id, name, created_at, updated_at, templates: [template] }
//   template  { id, name, form, prov?, added_at }     form: the shape of js/survey/form.js (as the editor keeps it)
// Sets travel between computers as files (survey/keepfile.js: buildSetFile, readSurveyFile) and come from
// Google Forms CSV files and AI answers too (survey/edit-sets.js). The built-in set (survey/presets.js) is not
// stored. Writing returns false when this browser refuses (storage full or blocked): nothing is lost then,
// the page says so.

import { newId } from "../js/survey/form.js";
import { teacherStorage } from "../js/device.js";

export const SETS_KEY = "pc.survey.sets";
export const SETS_V = 1;
export const SETS_MAX = 30;
export const TEMPLATES_MAX = 40;
const SETS_READ = 200, TEMPLATES_READ = 400;            // the sets of several browsers may be joined (js/sync.js): read whole
export const NAME_MAX = 80;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const ID_RE = /^[a-z0-9]{1,12}$/;

/** A name on one line, at most NAME_MAX characters ("" stays "" unless a fallback is given). */
export const cleanName = (s, fallback = "") =>
  [...String(s == null ? "" : s).replace(/\s+/g, " ").trim()].slice(0, NAME_MAX).join("").trim() || fallback;

const isForm = f => isObj(f) && Array.isArray(f.items);
const time = v => (Number(v) > 0 ? Number(v) : Date.now());

function fixTemplate(x, taken) {
  if (!isObj(x) || !isForm(x.form)) return null;
  const id = typeof x.id === "string" && ID_RE.test(x.id) && !taken.has(x.id) ? x.id : newId(taken, 6);
  taken.add(id);
  const out = { id, name: cleanName(x.name) || cleanName(x.form.title), form: x.form, added_at: time(x.added_at) };
  if (Array.isArray(x.prov) && x.prov.length) out.prov = x.prov.filter(s => typeof s === "string");
  return out;
}

function fixSet(x, taken) {
  if (!isObj(x) || !Array.isArray(x.templates)) return null;
  const id = typeof x.id === "string" && ID_RE.test(x.id) && !taken.has(x.id) ? x.id : newId(taken, 6);
  taken.add(id);
  const ids = new Set();
  const templates = x.templates.map(t => fixTemplate(t, ids)).filter(Boolean).slice(0, TEMPLATES_READ);
  return { id, name: cleanName(x.name), created_at: time(x.created_at), updated_at: time(x.updated_at || x.created_at), templates };
}

/** The sets in this browser (newest change first is up to the caller; stored order is kept). */
export function readSets(storage = teacherStorage()) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(SETS_KEY) || "null"); } catch { raw = null; }
  const list = isObj(raw) && Array.isArray(raw.sets) ? raw.sets : Array.isArray(raw) ? raw : [];
  const taken = new Set();
  return list.map(s => fixSet(s, taken)).filter(Boolean).slice(0, SETS_READ);
}

/** Store the sets; false when this browser refuses (storage full, or blocked). */
export function writeSets(sets, storage = teacherStorage()) {
  try {
    storage.setItem(SETS_KEY, JSON.stringify({ v: SETS_V, sets }));
    return true;
  } catch {
    return false;
  }
}

/** A new set (not stored yet): templates are [{ name, form, prov? }]. */
export function makeSet(name, templates, taken = new Set()) {
  const now = Date.now();
  const ids = new Set();
  return {
    id: newId(taken, 6), name: cleanName(name), created_at: now, updated_at: now,
    templates: (templates || []).map(t => fixTemplate({ ...t, added_at: now }, ids)).filter(Boolean).slice(0, TEMPLATES_MAX),
  };
}

/** Add templates to a set in place; returns how many fitted (TEMPLATES_MAX in a set). */
export function addTemplates(set, templates) {
  const ids = new Set(set.templates.map(t => t.id));
  let n = 0;
  for (const t of templates || []) {
    if (set.templates.length >= TEMPLATES_MAX) break;
    const fixed = fixTemplate({ ...t, id: "", added_at: Date.now() }, ids);
    if (fixed) { set.templates.push(fixed); n++; }
  }
  if (n) set.updated_at = Date.now();
  return n;
}

/** The set as it travels in files and from AI answers: { name, templates: [{ name, form }] }. */
export const portableSet = set => ({
  name: set.name,
  templates: set.templates.map(t => (t.prov && t.prov.length ? { name: t.name, form: t.form, prov: t.prov } : { name: t.name, form: t.form })),
});

/** A name that is not used by another set yet: "name", "name (2)" … */
export function freeName(sets, name) {
  const used = new Set(sets.map(s => s.name));
  if (!used.has(name)) return name;
  for (let i = 2; ; i++) {
    const n = cleanName(`${name} (${i})`);
    if (!used.has(n)) return n;
  }
}

// The teacher's workspace (授業・マイ教材): one list of everything this browser has for teaching, by subject (科目) and
// class week (第○回). What is listed lives where it always did, and is only read and put together here:
//   pc.survey.library   subjects, and the surveys saved in them (survey/saved.js)
//   pc.sessions         what is handed out now, with the teacher's keys (js/api.js)
//   pc.kept             copies of what was handed out (js/kept.js)
//   pc.survey.draft     the survey in the editor (survey/edit.js)
// One key is added, for what those do not know:
//   pc.workspace = { v: 1, topics, place, link, plans, order }
//     topics   [{ id, subject, name, at, auto? }]     the class weeks of all subjects, the first week first; auto: it made
//                                                     itself with the first material (placeAt), and goes by that one's title
//     place    { "<key>": { subject, topic, at, own? } }   where a material was put, and when; own: a saved survey made as
//                                                     a copy (a row of its own, though it is the same as a handout)
//     link     { "s:<code>": "f:<id>" }               the saved survey that a handout was made from
//     plans    [{ id, kind, exp, title, set, at, dev? }]    a mini experiment or 授業パック that is not handed out yet. dev: a
//                                                     second version of one, from this device (js/sync-merge.js)
//     order    "new" | "old"                          the week on top: the latest, or the first
// A key: "f:<id of a saved survey>", "s:<class code>", "p:<id of a plan>", "d:" (the survey that is only in the editor).
// Reading changes nothing. A material without a place is 未分類 (not sorted yet), so nothing is ever missing from the list.
// No DOM code (the tests run it in Node: server/test/workspace.test.mjs).

import { SURVEY, LIMITS, cleanForm, cleanLine, newId, questions, shapeChange } from "./survey/form.js";
import { PACK, END } from "./lesson-pack.js";
import { KEPT_KEY, findKept, forgetKept } from "./kept.js";
import { LIB_KEY, MORE_KEY, UNFILED, addSubject, cleanName, dropSubject, findSurvey, moveSurvey, putSurvey, readLibrary, removeSurvey, unfiled, writeLibrary } from "../survey/saved.js";
import { onlyHere } from "../survey/resume.js";
import { teacherStorage as local } from "./device.js";

export const WS_KEY = "pc.workspace", DRAFT_KEY = "pc.survey.draft";
export const TOPICS_MAX = 300, PLANS_MAX = 100;
const PLACES_MAX = 3000;                                // the oldest places go first
const ID_RE = /^[a-z0-9]{1,12}$/, KEY_RE = /^[fsp]:[a-z0-9]{1,12}$/;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const isForm = f => isObj(f) && Array.isArray(f.items);
const str = v => (typeof v === "string" ? v : "");

// ---------------------------------------------------------------- the store

/** The workspace of this browser, checked; empty when there is none. */
export function readWs(storage = local()) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(WS_KEY) || "null"); } catch { raw = null; }
  const w = isObj(raw) ? raw : {}, ids = new Set(), topics = [], place = {}, link = {}, plans = [];
  for (const x of Array.isArray(w.topics) ? w.topics : []) {
    if (!isObj(x) || !ID_RE.test(x.id) || ids.has(x.id) || !ID_RE.test(x.subject)) continue;
    ids.add(x.id);
    topics.push({ id: x.id, subject: x.subject, name: cleanName(x.name, "—"), at: Number(x.at) || 0, ...(x.auto ? { auto: 1 } : {}) });
  }
  for (const [k, x] of Object.entries(isObj(w.place) ? w.place : {})) {
    if (KEY_RE.test(k) && isObj(x)) place[k] = { subject: str(x.subject), topic: str(x.topic), at: Number(x.at) || 0, ...(x.own ? { own: 1 } : {}) };
  }
  for (const [k, x] of Object.entries(isObj(w.link) ? w.link : {})) if (KEY_RE.test(k) && KEY_RE.test(x)) link[k] = x;
  for (const x of Array.isArray(w.plans) ? w.plans : []) {
    if (!isObj(x) || !ID_RE.test(x.id) || plans.some(p => p.id === x.id) || !(x.kind === "exp" || x.kind === PACK) || !str(x.exp)) continue;
    plans.push({ id: x.id, kind: x.kind, exp: x.exp, title: cleanName(x.title), set: isObj(x.set) ? x.set : {}, at: Number(x.at) || 0, ...(str(x.dev) ? { dev: cleanName(x.dev) } : {}) });
  }
  return { v: 1, topics, place, link, plans, order: w.order === "old" ? "old" : "new" };
}

/** Store it; false when this browser refuses (storage full or blocked). */
export function writeWs(ws, storage = local()) {
  const keys = Object.keys(ws.place);
  if (keys.length > PLACES_MAX) for (const k of keys.sort((a, b) => ws.place[a].at - ws.place[b].at).slice(0, keys.length - PLACES_MAX)) delete ws.place[k];
  try { storage.setItem(WS_KEY, JSON.stringify(ws)); return true; } catch { return false; }
}

const STORES = [WS_KEY, LIB_KEY, MORE_KEY, KEPT_KEY, DRAFT_KEY];

/**
 * Read the workspace and the saved surveys, change them (fn({ ws, lib })), and store both in one go, so that nothing that
 * another tab wrote meanwhile is lost. fn may say no: { ok: false, … } or false; then nothing is stored.
 * → { ok: true, value, undo } (undo() puts everything back as it was; false when something else has changed since),
 *   or { ok: false, … } with fn's answer, or code "storage" when this browser refuses.
 */
export function change(fn, storage = local()) {
  const read = () => STORES.map(k => { try { return storage.getItem(k); } catch { return null; } });
  const was = read(), ws = readWs(storage), { lib } = readLibrary(storage), libWas = JSON.stringify(lib);
  const value = fn({ ws, lib });
  if (value === false || (isObj(value) && value.ok === false)) return { ok: false, ...(isObj(value) ? value : {}) };
  const now = [];
  const back = () => {
    if (read().some((s, i) => s !== now[i])) return false;
    // What gets smaller first: there was room for all of it before
    const size = i => (was[i] || "").length - (now[i] || "").length;
    try {
      for (const i of STORES.map((_, i) => i).sort((a, b) => size(a) - size(b))) if (was[i] == null) storage.removeItem(STORES[i]); else if (was[i] !== now[i]) storage.setItem(STORES[i], was[i]);
      return true;
    } catch { return false; }
  };
  const done = (JSON.stringify(lib) === libWas || writeLibrary(lib, storage)) && writeWs(ws, storage);
  now.push(...read());
  if (!done) { back(); return { ok: false, code: "storage" }; }
  return { ok: true, value, undo: back };
}

// ---------------------------------------------------------------- class weeks

/** The number in 「第12回」 or "Week 12" (0: none). */
export function weekNo(name) {
  const m = str(name).normalize("NFKC").match(/第\s*(\d{1,3})\s*[回週講]|\b(?:week|class|lesson|lecture|session)\s*#?\s*(\d{1,3})\b/i);
  return m ? Number(m[1] || m[2]) : 0;
}

export const topicsOf = (ws, subject) => ws.topics.filter(t => t.subject === subject);
export const findTopic = (ws, id) => ws.topics.find(t => t.id === id) || null;
export const nextNo = (ws, subject) => Math.max(0, ...topicsOf(ws, subject).map(t => weekNo(t.name))) + 1;

/** A new week: before the first week of its subject with a later number, else after the others. → the week, or null. */
export function addTopic(ws, subject, name, now = Date.now()) {
  const n = cleanName(name);
  if (!n || ws.topics.length >= TOPICS_MAX) return null;
  const t = { id: newId(new Set(ws.topics.map(x => x.id)), 6), subject, name: n, at: now };
  const no = weekNo(n), i = no ? ws.topics.findIndex(x => x.subject === subject && weekNo(x.name) > no) : -1;
  if (i < 0) ws.topics.push(t); else ws.topics.splice(i, 0, t);
  return t;
}

/** 第1回 to 第n回 at once, without those that are there already. nameOf(number) → name. → how many were added. */
export function fillTopics(ws, subject, n, nameOf, now = Date.now()) {
  const has = new Set(topicsOf(ws, subject).map(t => weekNo(t.name)));
  let added = 0;
  for (let i = 1; i <= n; i++) if (!has.has(i) && addTopic(ws, subject, nameOf(i), now)) added++;
  return added;
}

export function renameTopic(ws, id, name) {
  const t = findTopic(ws, id), n = cleanName(name);
  if (!t || !n) return false;
  t.name = n;
  delete t.auto;
  return true;
}

/** One place earlier (-1) or later (1) among the weeks of its subject. */
export function moveTopic(ws, id, d) {
  const mine = topicsOf(ws, (findTopic(ws, id) || {}).subject), i = mine.findIndex(t => t.id === id), other = mine[i + d];
  if (i < 0 || !other) return false;
  const a = ws.topics.indexOf(mine[i]), b = ws.topics.indexOf(other);
  [ws.topics[a], ws.topics[b]] = [ws.topics[b], ws.topics[a]];
  return true;
}

/** The week goes; its materials stay, 未分類 in its subject. */
export function removeTopic(ws, id) {
  const n = ws.topics.length;
  ws.topics = ws.topics.filter(t => t.id !== id);
  return ws.topics.length < n;
}

/** The subject goes, and its weeks; its materials stay, without a subject. */
export function removeSubjectOf({ ws, lib }, id) {
  if (dropSubject(lib, id) < 0) return false;
  ws.topics = ws.topics.filter(t => t.subject !== id);
  return true;
}

// ---------------------------------------------------------------- one row per material

const sent = new Map();                                 // "<id> <saved_at>" → the survey as it is handed out
/** The survey as it would be handed out, as one string; "" while it has a problem. (Saved ones are checked once.) */
function asSent(form, memo = "") {
  if (memo && sent.has(memo)) return sent.get(memo);
  let s = "";
  try { s = JSON.stringify(cleanForm(form)); } catch { s = ""; }
  if (memo) { if (sent.size > 2000) sent.clear(); sent.set(memo, s); }
  return s;
}
const count = f => { try { return questions(f).length; } catch { return 0; } };
const kindOf = f => (isObj(f) && isObj(f.quiz) && f.quiz.on === true ? "quiz" : "survey");
const named = f => cleanLine(str(f && f.title), LIMITS.title);

/** What a handout is made of, as one string, to know it again (its class code and its dates aside); "" when not known. */
function contentOf(e) {
  if (e.form) return JSON.stringify(e.form);
  if (!e.pack) return ["exp", e.exp, e.title, e.lang, JSON.stringify(e.link || null)].join("|");
  const steps = e.pack.steps;
  if (steps.some(s => s.exp === SURVEY && !s.form)) return "";
  const waits = (e.pack.waits || []).map(w => [w.before === END ? END : steps.findIndex(s => s.sid === w.before), w.note]);
  return JSON.stringify([PACK, e.title, e.lang, steps.map(s => [s.exp, s.title, s.form || null]), waits, e.pack.riape]);
}

/** What a saved survey is called once it holds `form`: its name follows the title, unless it was given one of its own. */
export function nameWith(e, form, own) {
  const now = cleanName(named(form)), was = cleanName(named(e.form));
  return now && (!e.title || !was || e.title === was || (own && now !== was)) ? now : e.title;
}
/** Does `form` differ from what is handed out in its words only? Then it can go to the students under the same QR code. */
export function onlyWords(out, form) {
  if (!isForm(out) || !isForm(form)) return false;
  let a = out, b = form;
  try { a = cleanForm(out); } catch { /* as it is */ }
  try { b = cleanForm(form); } catch { /* being written: as it is */ }
  return !shapeChange(a, b) && JSON.stringify(a) !== JSON.stringify(b);
}

/**
 * Everything there is, one row per material:
 *   { key, keys, kind: "survey" | "quiz" | "exp" | "pack", exp, state: "live" | "draft" | "past", title, cls, subject,
 *     topic, at, order, sid, fid, plan, slot, since, pack, questions, steps: [{ exp, title, sid? }], expires_at, closed }
 *   key, keys   its first key, and all of them: a saved survey, the handout made from it and older handouts of the same
 *               questions are one material
 *   title       "" when it has none (then the page names it)      cls   the class title, when it says something else
 *   subject, topic   where it is ("" for none)      at   last changed, or handed out      order   when it was put there
 *   sid         the class code of its (latest) handout      fid   the saved survey      plan   the plan
 *   slot        it is the survey in the editor      since   "saved" | "handed": changed since then
 *   pack        a survey that is a step of a pack: the pack's key ("s:…", or "p:…" for a draft). It is in the state of its
 *               pack: handed out with it, its answers are at hand (sid: the step's own class code; no: which step, from 1)
 *   closed      handed out, and no longer open for answers
 *   dev         a draft that was changed on two devices: this is the version of that one (its name)
 * sessions: mySessions(); kept: readKept(); lib: readLibrary().lib; draft: pc.survey.draft. None of them is changed.
 */
export function rowsOf({ ws, lib, sessions = [], kept = [], draft = null }) {
  const subjects = new Set(lib.subjects.map(s => s.id).filter(id => id !== UNFILED));
  const only = subjects.size === 1 ? [...subjects][0] : "";          // with one subject, everything belongs to it
  const topics = new Map(ws.topics.filter(t => subjects.has(t.subject)).map(t => [t.id, t]));
  const spotOf = (key, own = "") => {
    const p = ws.place[key], t = p && topics.get(p.topic);
    const subject = own ? (own === UNFILED ? only : own) : t ? t.subject : p && subjects.has(p.subject) ? p.subject : only;
    return { subject, topic: t && t.subject === subject ? t.id : "", at: (p && p.at) || 0, loose: !own && !p };
  };
  const rows = [], same = new Map();                    // same: content → the rows made of it
  const fits = (a, b) => a.loose || b.loose || (a.subject === b.subject && (a.topic === b.topic || !a.topic || !b.topic));
  const put = (row, spot, content = "") => {
    Object.assign(row, { keys: [row.key], subject: spot.subject, topic: spot.topic, loose: spot.loose, order: spot.at });
    rows.push({ cls: "", sid: "", fid: "", plan: "", slot: false, since: "", pack: "", no: 0, pending: false, questions: 0, steps: [], expires_at: 0, closed: false, ...row });
    if (content) same.set(content, [...(same.get(content) || []), rows[rows.length - 1]]);
  };
  const saved = new Set(lib.surveys.map(e => "f:" + e.id));
  /** Was this handout made from this saved survey? Known for new ones (link); else the same questions say so, but not for a
   *  survey that was made as a copy. */
  const made = (s, f) => { const l = ws.link[s]; return l && saved.has(l) ? l === f : !(ws.place[f] && ws.place[f].own); };
  const related = (row, key) => (key.startsWith("f:") ? row.keys.every(k => !k.startsWith("s:") || made(k, key)) : !row.fid || made(key, "f:" + row.fid));
  /** The row of the same content, when it is not somewhere else: it gets one more key. Else null. */
  const join = (content, spot, key, live = false) => {
    const row = content ? (same.get(content) || []).find(r => fits(r, spot) && related(r, key) && (!live || (r.state === "live" && !r.pack))) : null;
    if (!row) return null;
    row.keys.push(key);
    if (row.loose || (!row.topic && spot.topic)) Object.assign(row, { subject: spot.subject || row.subject, topic: spot.topic, loose: spot.loose, order: spot.at || row.order });
    return row;
  };

  const copies = new Map(kept.map(e => [e.sid, e])), inPack = new Map(), stepForm = new Map(), titles = new Set();
  const live = new Map(sessions.map(s => [s.sid, s]));
  for (const e of kept) {
    if (e.form) titles.add(named(e.form));
    for (const s of e.pack ? e.pack.steps : []) {
      if (!s.form) continue;
      titles.add(named(s.form));
      stepForm.set(s.sid, s.form);
      // The pack that these questions are a step of: one that is out now, and of several the latest
      const c = JSON.stringify(s.form), was = inPack.get(c), now = { sid: s.sid, pack: e.sid, no: e.pack.steps.indexOf(s) + 1, at: e.at, out: live.has(e.sid) && live.has(s.sid) };
      if (!was || now.out > was.out || (now.out === was.out && now.at > was.at)) inPack.set(c, now);
    }
  }
  const asStep = x => {
    const s = x.out ? live.get(x.sid) : null;
    return { pack: "s:" + x.pack, no: x.no || 0, ...(s ? { state: "live", sid: s.sid, at: s.created_at, expires_at: s.expires_at, closed: !!s.closed } : { state: "past", at: x.at }) };
  };
  const stepsOf = e => (e && e.pack ? e.pack.steps.map(s => ({ exp: s.exp, title: s.title || named(s.form), sid: s.sid })) : []);

  // 1. handed out now: a row each, as each has its own class code and answers
  const packs = new Set(sessions.filter(s => s.exp === PACK).map(s => s.sid));
  for (const s of sessions) {
    if (s.pack && packs.has(s.pack)) continue;          // a step: it is opened from its pack
    const copy = copies.get(s.sid), form = s.exp === SURVEY ? (copy && copy.form) || stepForm.get(s.sid) || null : null;
    const title = form ? named(form) : s.exp === SURVEY || s.exp === PACK ? s.title : "", cls = copy ? copy.title : s.exp === SURVEY ? "" : s.title;
    put({ key: "s:" + s.sid, kind: s.exp === PACK ? PACK : s.exp === SURVEY ? kindOf(form) : "exp", exp: s.exp, state: "live", title, cls: cls === title ? "" : cls,
      sid: s.sid, at: s.created_at, questions: form ? count(form) : 0, steps: stepsOf(copy), expires_at: s.expires_at, closed: !!s.closed }, spotOf("s:" + s.sid), copy ? contentOf(copy) : form ? JSON.stringify(form) : "");
  }

  // Corrected words of a survey that is handed out, in the editor and not applied yet: its row says so, there is no second one
  const slot = isObj(draft) && isForm(draft.form) ? draft : null, handed = new Set(Object.values(ws.link));
  const out = slot && isObj(slot.out) && !slot.out.copy && live.get(slot.out.sid), own = out ? rows.find(r => r.sid === out.sid && r.kind !== PACK) : null;
  // (What students have, as far as the editor knew when it was corrected: another device may have corrected it since then)
  const fixing = !!out && onlyWords(isForm(slot.out.form) ? slot.out.form : (copies.get(out.sid) || {}).form || stepForm.get(out.sid), slot.form);
  if (fixing && own) own.pending = true;
  const fixStep = fixing && !own ? { ...asStep({ sid: out.sid, pack: out.pack, out: true }), pending: true } : null;      // the words of a step

  // 2. saved surveys; the one in the editor as it is there. (By their dates, not as they are stored: the same everywhere)
  for (const e of [...lib.surveys].sort((a, b) => b.saved_at - a.saved_at || (a.id < b.id ? -1 : 1))) {
    if (!isForm(e.form)) continue;
    const here = !!slot && slot.savedId === e.id, changed = here && !fixing && JSON.stringify(slot.form) !== slot.base, form = changed ? slot.form : e.form;
    const key = "f:" + e.id, spot = spotOf(key, e.subject), content = titles.has(named(form)) ? asSent(form, changed ? "" : `${e.id} ${e.saved_at}`) : "";
    const row = join(content, spot, key, true);
    if (row) { row.fid ||= e.id; row.slot ||= here; continue; }
    const step = content && inPack.get(content), plan = step ? null : planWith(ws, e.id);
    put({ key, kind: kindOf(form), exp: SURVEY, state: "draft", title: nameWith(e, form, (ws.place[key] || {}).own) || named(form), fid: e.id, slot: here, pack: plan ? "p:" + plan.id : "",
      since: handed.has(key) && !step ? "handed" : "", at: changed ? Number(slot.at) || e.saved_at : e.saved_at, questions: count(form), ...((here && fixStep) || (step && asStep(step)) || {}) }, spot, content);
  }

  // 3. handed out before: one row with the saved survey of the same questions, or its own
  for (const e of kept) {
    if (live.has(e.sid)) continue;
    const key = "s:" + e.sid, spot = spotOf(key), content = contentOf(e), row = join(content, spot, key);
    if (row) {
      if (row.state === "draft") Object.assign(row, { state: "past", at: e.at, since: "" });
      else if (row.pack && row.state === "past") row.at = Math.max(row.at, e.at);
      row.sid ||= e.sid;
      continue;
    }
    const title = e.form ? named(e.form) : e.pack ? e.title : "";
    put({ key, kind: e.pack ? PACK : e.form ? kindOf(e.form) : "exp", exp: e.exp, state: "past", title, cls: e.title === title ? "" : e.title,
      sid: e.sid, at: e.at, questions: e.form ? count(e.form) : 0, steps: stepsOf(e) }, spot, content);
  }

  // 4. the survey that is only in the editor
  if (slot && (!fixing || fixStep) && !lib.surveys.some(e => e.id === slot.savedId) && onlyHere(slot, { lib, kept })) {
    const p = isObj(slot.place) ? slot.place : {}, t = topics.get(p.topic);
    put({ key: "d:", kind: kindOf(slot.form), exp: SURVEY, state: "draft", title: named(slot.form), slot: true, since: !fixStep && isObj(slot.out) && slot.out.mark && !slot.out.copy ? "handed" : "",
      at: Number(slot.at) || 0, questions: count(slot.form), ...(fixStep || {}) }, { subject: t ? t.subject : subjects.has(p.subject) ? p.subject : only, topic: t ? t.id : "", at: Number(p.at) || 0, loose: false });
  }

  // 5. chosen, not handed out yet. (By their dates, not as they are stored: a second version has the date of the first)
  for (const p of [...ws.plans].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    put({ key: "p:" + p.id, kind: p.kind, exp: p.exp, state: "draft", title: p.kind === PACK ? p.title : "", cls: p.kind === PACK ? "" : p.title, plan: p.id, at: p.at, ...(p.dev ? { dev: p.dev } : {}),
      steps: stepsIn(p).map(s => ({ exp: str(s.exp), title: str(s.title) || named(formNow({ lib, draft: slot }, s.fid) || s.form) })) }, spotOf("p:" + p.id));
  }
  for (const r of rows) { r.order ||= r.at; delete r.loose; }
  return rows;
}

/** The weeks and materials to show, subject by subject: [{ subject: { id, name } | null, topics: [{ topic | null, rows }] }].
 *  topic null: 未分類 in that subject; subject null: no subject. rows: some of rowsOf(). In a week the materials stand in
 *  the order they were put there; 未分類 has the latest first. */
export function arrange({ ws, lib, rows }) {
  // (Of the same time: the steps of one pack, in their order)
  const byOrder = (a, b) => a.order - b.order || a.at - b.at || a.no - b.no, latest = (a, b) => b.at - a.at || a.no - b.no;
  const group = (subject, list) => {
    const weeks = subject ? topicsOf(ws, subject.id).map(topic => ({ topic, rows: list.filter(r => r.topic === topic.id).sort(byOrder) })) : [];
    if (ws.order !== "old") weeks.reverse();
    const rest = list.filter(r => !r.topic).sort(latest);
    return { subject, topics: rest.length ? [...weeks, { topic: null, rows: rest }] : weeks };
  };
  const out = lib.subjects.filter(s => s.id !== UNFILED).map(s => group(s, rows.filter(r => r.subject === s.id)));
  const none = group(null, rows.filter(r => !r.subject));
  return none.topics.length ? [...out, none] : out;
}

/** The materials that all of the typed words are found in. textOf(row) → the words the page shows for it. */
export function search(rows, typed, textOf) {
  const fold = s => String(s).normalize("NFKC").toLowerCase(), words = fold(typed).split(/\s+/).filter(Boolean);
  return words.length ? rows.filter(r => { const s = fold([textOf(r), r.sid, r.title, r.cls].join(" ")); return words.every(w => s.includes(w)); }) : rows;
}

/** Under which of the states a material is found: "live" (open for answers), "draft" or "past" (closed, or only a copy). */
export const bucketOf = r => (r.state === "live" && r.closed ? "past" : r.state);

/** Where a material is edited, handed out and looked at (addresses from the site's top folder; "" where there is no such
 *  page): one handed out by its class code, a saved survey, a plan, or a copy to start from again. */
export function linksOf(r) {
  const survey = r.kind === "survey" || r.kind === "quiz", open = `share.html#open=${r.sid}`;
  if (r.state === "live") return {
    edit: survey ? `survey/edit.html#live=${r.sid}` : r.kind === PACK ? `share.html#exp=${PACK}&edit=${r.sid}` : "",
    share: `${r.pack ? `share.html#open=${r.pack.slice(2)}` : open}&view=qr`, results: open,             // students have the pack's link
  };
  if (survey) {
    const it = r.slot ? "" : r.fid ? `saved=${r.fid}` : `from=${r.sid}`;
    return { edit: "survey/edit.html" + (it ? "#" + it : ""), share: "survey/edit.html#" + [it, "tab=distribute"].filter(Boolean).join("&"), results: "" };
  }
  const start = `share.html#exp=${r.exp}` + (r.plan ? `&plan=${r.plan}` : `&again=${r.sid}`);
  return r.kind === PACK ? { edit: start, share: `${start}&view=qr`, results: "" } : { edit: "", share: start, results: "" };
}

/** Is there anything of a teacher in this browser? (Else the top page opens with the catalogue.) */
export const hasAny = d => !!(d.ws.topics.length || d.lib.subjects.length || rowsOf(d).length);

// ---------------------------------------------------------------- where a material is

/** Put a material into a subject and a week ("" for none). Changes both in place. → { ok } or { ok: false, code, … }. */
export function placeRow({ ws, lib }, row, { subject = "", topic = "" }, now = Date.now(), storage = local()) {
  for (const key of row.keys) {
    if (key === "d:") {
      try { storage.setItem(DRAFT_KEY, JSON.stringify({ ...JSON.parse(storage.getItem(DRAFT_KEY)), place: { subject, topic, at: now } })); } catch { return { ok: false, code: "storage" }; }
    }
    if (key.startsWith("f:") && findSurvey(lib, key.slice(2))) {
      if (!subject) unfiled(lib);
      const r = moveSurvey(lib, key.slice(2), subject || UNFILED);
      if (!r.ok) return r;
    }
    if (KEY_RE.test(key)) ws.place[key] = { subject, topic, at: now, ...(ws.place[key] && ws.place[key].own ? { own: 1 } : {}) };
  }
  return { ok: true };
}

/** The 未分類 materials whose title names a week: [{ row, no, subject, topic }]. topic null: that week is to be made.
 *  One without a subject goes where that number is, when it is in one subject only. (subject "": there is no subject yet) */
export function guesses({ ws, lib, rows }) {
  const list = rows.map(row => ({ row, no: row.topic ? 0 : weekNo(row.title) || weekNo(row.cls) })).filter(x => x.no);
  const weeks = ws.topics.map(topic => ({ no: weekNo(topic.name), subject: topic.subject, topic }));
  for (const { row, no } of list) if (row.subject && !weeks.some(w => w.no === no && w.subject === row.subject)) weeks.push({ no, subject: row.subject, topic: null });
  const none = !lib.subjects.some(s => s.id !== UNFILED);
  return list.flatMap(({ row, no }) => {
    const found = weeks.filter(w => w.no === no && (!row.subject || w.subject === row.subject));
    return found.length === 1 ? [{ row, ...found[0] }] : !found.length && none ? [{ row, no, subject: "", topic: null }] : [];
  });
}

/** Sort them into their weeks, the weeks made where needed. words: { subject, week: number → name }. → how many. */
export function sortIn(d, list, words, now = Date.now()) {
  let n = 0;
  for (const g of [...list].sort((a, b) => a.row.at - b.row.at)) {
    const subject = g.subject || firstSubject(d.lib, words.subject);
    const topic = d.ws.topics.find(t => (g.topic ? t.id === g.topic.id : t.subject === subject && weekNo(t.name) === g.no)) || addTopic(d.ws, subject, words.week(g.no), now);
    if (subject && topic && placeRow(d, g.row, { subject, topic: topic.id }, now + n).ok) n++;
  }
  return n;
}

/** The subject to put something in when nobody has said which: the one chosen last, or a first one with this name. */
export function firstSubject(lib, name) {
  const s = lib.subjects.find(x => x.id === lib.current && x.id !== UNFILED) || lib.subjects.find(x => x.id !== UNFILED);
  if (s) return s.id;
  const r = addSubject(lib, name);
  return r.ok ? r.subject.id : "";
}

/**
 * A place as somebody chose it, made where it is new: { subject, topic }, or { subject | newSubject, week } for a new week
 * (a name; "" for the new subject: words.subject). → { ok, subject, topic } or { ok: false, code, … }.
 */
export function settle({ ws, lib }, to, words, now = Date.now()) {
  let subject = str(to.subject);
  if (to.newSubject != null) {
    const r = addSubject(lib, cleanName(to.newSubject, words.subject));
    if (!r.ok && r.code !== "exists") return r;
    subject = r.subject.id;
  }
  if (to.week == null) return { ok: true, subject, topic: str(to.topic) };
  const topic = addTopic(ws, subject, cleanName(to.week, words.week(nextNo(ws, subject))), now);
  return topic ? { ok: true, subject, topic: topic.id } : { ok: false, code: "topics_full", max: TOPICS_MAX };
}

/**
 * Where something new goes, from an address (…&at=<this>): a week's id, "s-<a subject's id>", or "first": the first week,
 * with its subject, both made when there is none. → { subject, topic }, or null when it names nothing that is here.
 * make: false: only what is there already. title: of the new thing; a week that is made is the one it names (第13回).
 */
export function placeAt({ ws, lib }, at, words, make = true, title = "") {
  const t = findTopic(ws, at), s = str(at).startsWith("s-") ? lib.subjects.find(x => x.id === at.slice(2) && x.id !== UNFILED) : null;
  if (t) return { subject: t.subject, topic: t.id };
  if (s) return { subject: s.id, topic: "" };
  if (at !== "first") return null;
  if (!make && !lib.subjects.some(x => x.id !== UNFILED)) return null;
  const subject = firstSubject(lib, words.subject);
  let first = topicsOf(ws, subject)[0];
  if (!first && make) {
    first = addTopic(ws, subject, words.week(weekNo(title) || 1));
    if (first) first.auto = 1;
  }
  return { subject, topic: first ? first.id : "" };
}

/**
 * The week that made itself for the first material goes by the number in that one's title while the title is written, so
 * that 「第13回 ふりかえり」 is not found in 第1回. Not once something else is in the week, or somebody has named it.
 * key: the material's own, when it has one. → true when the name of the week has changed.
 */
export function followTitle(ws, id, title, words, key = "") {
  const t = findTopic(ws, id), no = weekNo(title) || 1;
  if (!t || !t.auto || weekNo(t.name) === no || topicsOf(ws, t.subject).some(x => weekNo(x.name) === no)) return false;
  if (Object.entries(ws.place).some(([k, x]) => x.topic === id && k !== key)) return false;
  t.name = cleanName(words.week(no));
  return true;
}

// ---------------------------------------------------------------- chosen, not handed out yet

export const findPlan = (ws, id) => ws.plans.find(p => p.id === id) || null;

const stepsIn = p => (Array.isArray(p.set.steps) ? p.set.steps : []).filter(isObj);
/** The pack, not handed out yet, that a saved survey is a step of (of several, the one changed last), or null. */
export const planWith = (ws, fid) => (fid ? ws.plans.filter(p => p.kind === PACK && stepsIn(p).some(s => s.fid === fid)) : []).sort((a, b) => b.at - a.at)[0] || null;

/** Keep a plan (without id: a new one), and its place when one is given. → the plan, or null when there are too many. */
export function putPlan(ws, { id = "", kind, exp, title = "", set = {}, place = null }, now = Date.now()) {
  let p = findPlan(ws, id);
  if (!p) {
    if (ws.plans.length >= PLANS_MAX) return null;
    p = { id: newId(new Set(ws.plans.map(x => x.id)), 6), kind, exp };
    ws.plans.push(p);
  }
  Object.assign(p, { title: cleanName(title), set, at: now });
  if (place) ws.place["p:" + p.id] = { subject: str(place.subject), topic: str(place.topic), at: now };
  return p;
}

export function removePlan(ws, id) {
  const n = ws.plans.length;
  ws.plans = ws.plans.filter(p => p.id !== id);
  delete ws.place["p:" + id];
  return ws.plans.length < n;
}

/** A pack that was handed out → the settings of a new one: every step a new handout, the waiting pages closed. */
export function packSet(e) {
  const waitAt = before => { const w = (e.pack.waits || []).find(x => x.before === before); return w ? { note: w.note, open: false } : null; };
  return { lang: e.lang, days: e.days, endWait: waitAt(END), riape: e.pack.riape,
    steps: e.pack.steps.map(s => ({ src: s.exp === SURVEY ? "survey" : "exp", exp: s.exp, title: s.title, wait: waitAt(s.sid), ...(s.form ? { form: s.form } : {}) })) };
}

/**
 * Something was handed out: it stands where it was made. from: the key it was made from ("f:…", "p:…", or "s:…" for a
 * copy handed out again), or place: { subject, topic }. A plan has done its work and goes.
 */
export function handedOut({ ws, lib }, sid, { from = "", place = null } = {}, now = Date.now()) {
  const p = place || ws.place[from], e = from.startsWith("f:") ? findSurvey(lib, from.slice(2)) : null;
  const subject = str(p && p.subject) || (e && e.subject !== UNFILED ? e.subject : "");
  if (p || e) ws.place["s:" + sid] = { subject, topic: str(p && p.topic), at: (p && p.at) || now };
  if (e) ws.link["s:" + sid] = from;
  if (from.startsWith("p:")) removePlan(ws, from.slice(2));
}

// ---------------------------------------------------------------- the saved surveys

/** Keep a survey among the saved ones: in its entry (id), or as a new one at its place ({ subject, topic, at? }); as: the
 *  id for a new one; copy: it was made as a copy of something handed out. → putSurvey's answer (survey/saved.js). */
export function keepSurvey(d, { id = "", as = "", form, place = null, copy = false }, now = Date.now()) {
  const had = findSurvey(d.lib, id);
  if (had) {
    had.title = nameWith(had, form, (d.ws.place["f:" + id] || {}).own);
    return putSurvey(d.lib, { id, form, now });
  }
  const p = isObj(place) ? place : {}, t = findTopic(d.ws, str(p.topic)), own = t ? t.subject : str(p.subject);
  const subject = d.lib.subjects.some(s => s.id === own && s.id !== UNFILED) ? own : "";
  if (!subject) unfiled(d.lib);
  const r = putSurvey(d.lib, { as, subject: subject || UNFILED, title: named(form), form, now });
  if (r.ok) d.ws.place["f:" + r.entry.id] = { subject, topic: t && subject ? t.id : "", at: Number(p.at) || now, ...(copy ? { own: 1 } : {}) };
  return r;
}

/** The survey that is only in the editor gets an entry among the saved ones too, so that a pack can take it in, and other
 *  devices (js/sync.js), and follow its changes. draft: pc.survey.draft. → the id of its entry ("": it could not be kept).
 *  The id comes from when the survey was begun: an editor in another tab that did not know of the entry yet, and wrote the
 *  draft without it, does not make a second one. */
export function fileSlot(d, draft, storage = local(), now = Date.now()) {
  if (!isObj(draft) || !isForm(draft.form)) return "";
  if (findSurvey(d.lib, draft.savedId)) return draft.savedId;
  const as = Number(draft.created) > 0 ? "d" + Math.floor(Number(draft.created)).toString(36) : "", had = findSurvey(d.lib, as);
  const r = had && JSON.stringify(had.form) === JSON.stringify(draft.form) ? { ok: true, entry: had } : keepSurvey(d, { as, form: draft.form, place: draft.place, copy: isObj(draft.out) && !!draft.out.copy }, now);
  if (!r.ok) return "";
  try { storage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, savedId: r.entry.id, base: JSON.stringify(draft.form) })); } catch { return ""; }
  return r.entry.id;
}

/** A saved survey as it is now: with the changes made to it in the editor, when it is the one there. null: it is gone. */
export function formNow({ lib, draft }, fid) {
  const e = findSurvey(lib, fid);
  return e && isObj(draft) && isForm(draft.form) && draft.savedId === fid ? draft.form : e ? e.form : null;
}

// ---------------------------------------------------------------- copying and deleting a material

/** A copy of a material as a draft, next to it. title: its name. draft: pc.survey.draft (for the survey in the editor).
 *  → { ok, key } or { ok: false, code } ("none": its questions are not in this browser). */
export function copyRow(d, row, title, { storage = local(), draft = null } = {}, now = Date.now()) {
  const e = row.sid ? findKept(row.sid, storage) : null, place = { subject: row.subject, topic: row.topic };
  if (row.kind === "survey" || row.kind === "quiz") {
    const own = findSurvey(d.lib, row.fid), form = row.slot && isObj(draft) && isForm(draft.form) ? draft.form : own ? own.form : e && e.form;
    if (!form) return { ok: false, code: "none" };
    if (!row.subject) unfiled(d.lib);
    const r = putSurvey(d.lib, { subject: row.subject || UNFILED, title, form: JSON.parse(JSON.stringify(form)), now });
    if (!r.ok) return r;
    d.ws.place["f:" + r.entry.id] = { ...place, at: now, own: 1 };
    return { ok: true, key: "f:" + r.entry.id };
  }
  const p = findPlan(d.ws, row.plan), set = p ? p.set : e && e.pack ? packSet(e) : e ? { title: e.title, lang: e.lang, days: e.days, link: e.link || null } : null;
  if (!set) return { ok: false, code: "none" };
  // (An experiment is called by its own name; the title of its plan is the class title that students see)
  const made = putPlan(d.ws, { kind: row.kind, exp: row.exp, title: row.kind === PACK ? title : str(set.title), set: JSON.parse(JSON.stringify(set)), place }, now);
  return made ? { ok: true, key: "p:" + made.id } : { ok: false, code: "full" };
}

/** A material goes: its saved survey, its copies, its plan. (What is handed out now is deleted on its own page; a pack that
 *  is out has the questions of its steps, so a saved survey can go meanwhile.) */
export function removeRow({ ws, lib }, row, storage = local()) {
  if (row.state === "live" && !row.pack) return false;
  for (const key of row.keys) {
    const id = key.slice(2);
    if (key.startsWith("f:")) removeSurvey(lib, id);
    if (key.startsWith("s:")) forgetKept(id, storage);
    if (key.startsWith("p:")) removePlan(ws, id);
    delete ws.place[key];
    delete ws.link[key];
  }
  if (row.slot) try { storage.removeItem(DRAFT_KEY); } catch { /* blocked */ }
  return true;
}

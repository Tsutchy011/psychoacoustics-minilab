// From the stores of a browser to the items that js/sync-merge.js joins, and back (教員コード, js/sync.js).
//   prepare   before the first time, and before every sync: every store is there, the survey that is only in the editor is
//             among the saved ones
//   collect   the stores → { items, lost }
//   settle    the joined items → the stores, all of them or none
// The stores are read and written by the code they belong to (js/sessions.js, js/kept.js, js/workspace.js, survey/saved.js,
// survey/sets.js), so their rules hold here as well.
// What is not shared: answers of students and what holds them (the answers and words picked for students, which answer is
// in which category by hand, summaries by the AI, names given to students' words in a figure), the language and the colours,
// what this person did as a student.
// `storage` has getItem, setItem, removeItem, key, length. No DOM and no network code (tests: server/test/sync-store.test.mjs).

import { isTeacherKey, keysOf } from "./device.js";
import { LIST_KEY, endedSessions, mySessions, writeSessions } from "./sessions.js";
import { KEPT_KEY, readKept, writeKept } from "./kept.js";
import { LIB_KEY, MORE_KEY, OLD_KEY, UNFILED, findSubject, memoryStorage, readLibrary, removeOld, unfiled, writeLibrary } from "../survey/saved.js";
import { SETS_KEY, readSets, writeSets } from "../survey/sets.js";
import { DRAFT_KEY, WS_KEY, change, fileSlot, nameWith, readWs, rowsOf, topicsOf, writeWs } from "./workspace.js";
import { figForKeeping } from "./survey/figure.js";
import { markOf } from "../survey/resume.js";
import { sorted } from "./join.js";
import { contentOf, endOf, hashOf, tidy } from "./sync-merge.js";

export const PANEL_KEY = "pc.survey.panel.", NOTE_KEY = "pc.report.";
const DEF_RE = /^[a-z0-9]{1,8}$/;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const isForm = f => isObj(f) && Array.isArray(f.items);
const read = (storage, key) => { try { return JSON.parse(storage.getItem(key) || "null"); } catch { return null; } };
const boxOf = storage => ({ get: (key, d) => read(storage, key) ?? d, set: (key, v) => { try { storage.setItem(key, JSON.stringify(v)); } catch { /* as it was */ } } });
const idOf = key => key.slice(2);
/** The stores that are synced. (Not what js/sync.js keeps for itself.) */
const isOurs = key => isTeacherKey(key) && !key.startsWith("pc.teacher.");

/** What is stored now: a Map of the synced keys. */
export const stored = storage => new Map(keysOf(storage).filter(isOurs).map(k => [k, storage.getItem(k)]));
/** The keys that differ between two of them. */
export const changedKeys = (was, is) => [...new Set([...was.keys(), ...is.keys()])].filter(k => was.get(k) !== is.get(k));

// ---------------------------------------------------------------- before

/**
 * Every store is there from the first time on, so that a store that is missing later is a lost one (and not one that the
 * teacher has emptied). Ids and dates that reading would make up anew each time are written down.
 * base: as for collect(); null: this browser takes part for the first time. → false when the browser refuses
 */
export function prepare(storage, { base = null, now = Date.now() } = {}) {
  const { lib, migrated } = readLibrary(storage), fresh = memoryStorage();
  writeLibrary(lib, fresh);
  writeSets(readSets(storage), fresh);
  writeKept(readKept(storage), fresh);
  writeWs(readWs(storage), fresh);
  fresh.setItem(LIST_KEY, "[]");
  try {
    for (const key of [LIB_KEY, MORE_KEY, SETS_KEY, KEPT_KEY, WS_KEY, LIST_KEY]) {
      const was = storage.getItem(key), is = fresh.getItem(key), steady = key !== WS_KEY && key !== LIST_KEY;
      if (is != null && (was == null ? !base || migrated : steady && was !== is)) storage.setItem(key, is);
    }
    if (migrated) removeOld(storage);
  } catch { return false; }

  // The survey that is only in the editor. (Not corrected words of a survey that is handed out: they wait to be applied.)
  const draft = read(storage, DRAFT_KEY);
  if (!isObj(draft) || !isForm(draft.form)) return true;
  if (base && read(storage, LIB_KEY) == null && Object.keys(base.items).some(k => k[0] === "s" || k[0] === "j")) return true;       // (a lost library comes back first)
  const row = rowsOf({ ws: readWs(storage), lib: readLibrary(storage).lib, sessions: mySessions(boxOf(storage), now), kept: readKept(storage), draft }).find(r => r.key === "d:");
  if (!row || row.pending) return true;
  return change(d => fileSlot(d, draft, storage, Number(draft.at) || now) || false, storage).code !== "storage";      // (no room in its subject: it waits)
}

// ---------------------------------------------------------------- the stores → items

/** The questions of what was handed out, as far as this browser has them: Map class code → form. */
const formsOf = kept => new Map(kept.flatMap(e => [e, ...(e.pack ? e.pack.steps : [])]).filter(x => x.form).map(x => [x.sid, x.form]));

const LISTS = ["hide", "order", "mark"];
/** A figure without the words that students wrote. form: the questions; without them, nothing that could be such a word. */
function shareable(form, def) {
  const d = { names: {}, hide: [], order: [], mark: [], where: [], ...def }, ok = k => !k.includes("=");
  const bare = form ? figForKeeping(form, d) : { ...d, names: Object.fromEntries(Object.entries(d.names).filter(([k]) => ok(k))), ...Object.fromEntries(LISTS.map(k => [k, d[k].filter(ok)])), where: [] };
  return { ...bare, note: d.note || "" };
}
/** `next`, a figure from elsewhere, with the words of students that `was`, the one here, has. */
function withWords(next, was, form) {
  const had = { names: {}, hide: [], order: [], mark: [], where: [], ...was }, bare = shareable(form, had), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const out = { ...next, names: { ...next.names, ...Object.fromEntries(Object.entries(had.names).filter(([k]) => !(k in bare.names))) } };
  for (const k of LISTS) out[k] = same(next[k], bare[k]) ? had[k] : [...next[k], ...had[k].filter(x => !bare[k].includes(x))];
  out.where = [...next.where, ...had.where.filter(w => !bare.where.some(x => same(x, w)))];
  return out;
}

/**
 * What was done on results pages here and is not shared (see above): [{ sid, what }], what: "sorted" (answers put into
 * categories by hand or by AI), "picks", "summary", "names" (given to students' words in a figure). Answers picked and a
 * summary that students see do not count: the other devices take them over from there (js/survey/panel.js).
 */
export function onlyHere(storage) {
  const forms = formsOf(readKept(storage)), size = v => (isObj(v) ? Object.keys(v).length : Array.isArray(v) ? v.length : String(v || "").trim().length);
  return keysOf(storage).filter(k => k.startsWith(PANEL_KEY)).map(k => {
    const sid = k.slice(PANEL_KEY.length), state = read(storage, k), form = forms.get(sid);
    const qs = isObj(state) && isObj(state.q) ? Object.values(state.q).filter(isObj) : [], unseen = name => qs.some(q => size(q[name]) && !(isObj(q.show) && q.show[name]));
    const figs = form && isObj(state) && Array.isArray(state.figs) ? state.figs.filter(isObj) : [];
    const has = { sorted: qs.some(q => size(q.cats) && size(q.man)), picks: unseen("picks"), summary: unseen("summary"), names: figs.some(d => size(d.names) > size(shareable(form, d).names)) };
    return { sid, what: Object.keys(has).filter(x => has[x]) };
  }).filter(x => x.what.length);
}

/** The settings of a results page: what the teacher made there, without anything of the students. → items */
function resultItems(sid, state, form, had) {
  const items = {}, y = {};
  for (const [qid, q] of Object.entries(state.q)) {
    const cats = (isObj(q) && Array.isArray(q.cats) ? q.cats : []).filter(c => isObj(c) && typeof c.id === "string");
    if (cats.length) items[`c:${sid}/${qid}`] = cats.map(c => ({ id: c.id, name: String(c.name || ""), kw: String(c.kw || "") }));
  }
  for (const [kind, name] of [["e", "an"], ["f", "figs"]]) {
    if (!Array.isArray(state[name])) continue;
    y[name] = [];
    for (const def of state[name]) {
      if (!isObj(def) || !DEF_RE.test(def.id) || y[name].includes(def.id)) continue;
      const { id, ...v } = def, key = `${kind}:${sid}/${id}`;
      // A figure that came from another device has no such words: it goes back as it is
      items[key] = kind === "e" || (!form && had[key] === hashOf(key, v)) ? v : shareable(form, v);
      y[name].push(id);
    }
  }
  if (state.whole) y.whole = 1;
  if (Object.keys(y).length) items["y:" + sid] = y;
  return items;
}

/**
 * Everything here as items. base: baseOf() of the last sync (js/sync-merge.js), to know what is missing.
 * → { items, lost }: lost: see merge(). The items are as they are stored: what refers to something that is not there any more
 *   is still among them (tidy() in js/sync-merge.js takes it away, when it is clear that it does not come back)
 */
export function collect(storage, { base = null, now = Date.now() } = {}) {
  const items = {}, lost = new Set(), had = base ? base.items : {}, kinds = new Set(Object.keys(had).map(k => k[0]));
  for (const [key, of] of [[LIST_KEY, "h"], [LIB_KEY, "js"], [WS_KEY, "woplav"], [SETS_KEY, "tu"], [KEPT_KEY, "k"]]) {
    if (read(storage, key) == null) for (const c of of) if (kinds.has(c)) lost.add(c);
  }
  const sessions = mySessions(boxOf(storage), now), ws = readWs(storage), { lib } = readLibrary(storage), kept = readKept(storage), draft = read(storage, DRAFT_KEY);
  const ended = new Set(endedSessions(boxOf(storage)));

  for (const s of sessions) {
    items["h:" + s.sid] = { key: s.key, ...(s.kv ? { kv: s.kv } : {}), ...(s.next ? { next: s.next } : {}), exp: s.exp, title: s.title || "", created_at: s.created_at || 0, expires_at: s.expires_at, n: s.n || 0, ...(s.pack ? { pack: s.pack } : {}), ...(s.closed ? { closed: 1 } : {}) };
  }
  for (const s of lib.subjects) {
    if (s.id === UNFILED) continue;
    items["j:" + s.id] = { name: s.name, created_at: s.created_at };
    items["o:" + s.id] = topicsOf(ws, s.id).map(w => w.id);
  }
  for (const { id, ...w } of ws.topics) items["w:" + id] = w;
  for (const { id, ...p } of ws.plans) items["a:" + id] = p;
  for (const [k, p] of Object.entries(ws.place)) if (k[0] !== "f") items["p:" + k] = p;            // (of the saved surveys: below)
  for (const [k, f] of Object.entries(ws.link)) items["l:" + k] = f;
  items["v:order"] = ws.order;

  // Saved surveys, the one in the editor as it is there
  const slot = isObj(draft) && isForm(draft.form) ? draft : null;
  const fixing = !!slot && rowsOf({ ws, lib, sessions, kept, draft }).some(r => r.pending);
  for (const e of lib.surveys) {
    const at = ws.place["f:" + e.id] || {}, changed = !!slot && slot.savedId === e.id && !fixing && JSON.stringify(slot.form) !== slot.base;
    items["s:" + e.id] = changed ? { title: nameWith(e, slot.form, at.own), saved_at: Number(slot.at) || e.saved_at, form: slot.form } : { title: e.title, saved_at: e.saved_at, form: e.form };
    items["p:f:" + e.id] = { subject: e.subject === UNFILED ? "" : e.subject, topic: at.topic || "", at: at.at || 0, ...(at.own ? { own: 1 } : {}) };
  }
  for (const s of readSets(storage)) {
    items["t:" + s.id] = { name: s.name, created_at: s.created_at, updated_at: s.updated_at, order: s.templates.map(x => x.id) };
    for (const { id, ...x } of s.templates) items[`u:${s.id}/${id}`] = x;
  }
  for (const e of kept) items["k:" + e.sid] = e;

  // A handout that is neither over nor taken off the list was lost here. (Or the clock was wrong for a while: what is stored
  // about it may be older than what the base says, so it does not count as changed here. Of two versions, both stay)
  const forms = formsOf(kept), sids = new Set(sessions.map(s => s.sid));
  for (const [k, hash] of Object.entries(had)) if (k[0] === "h" && !(k in items) && endOf(hash) > now && !ended.has(idOf(k))) {
    for (const x of [k, idOf(k), "n:" + idOf(k)]) lost.add(x);
    sids.add(idOf(k));
  }
  // The results pages of what is handed out now. (And of what the server may know, though it is not in the list here, nor was
  // it after the last sync: what was written about it here is not lost)
  for (const key of keysOf(storage)) for (const of of [PANEL_KEY, NOTE_KEY]) if (key.startsWith(of) && !("h:" + key.slice(of.length) in had)) sids.add(key.slice(of.length));
  for (const sid of sids) {
    const state = read(storage, PANEL_KEY + sid), note = read(storage, NOTE_KEY + sid);
    if (isObj(state) && isObj(state.q)) Object.assign(items, resultItems(sid, state, forms.get(sid), had));
    else if (Object.keys(had).some(k => "cefy".includes(k[0]) && idOf(k).split("/")[0] === sid)) lost.add(sid);
    if (isObj(note)) items["n:" + sid] = { note: String(note.note || "") };
    else if ("n:" + sid in had) lost.add("n:" + sid);
  }
  // A store that was lost and has begun anew: nobody deletes everything between two syncs, and makes something new as well
  for (const [main, all] of [["js", "js"], ["wa", "woplav"], ["t", "tu"], ["k", "k"]]) {
    const mine = k => main.includes(k[0]), here = Object.keys(items).filter(mine);
    if (here.length && !here.some(k => k in had) && Object.keys(had).filter(mine).length > 2) for (const c of all) lost.add(c);
  }
  return { items, lost };
}

// ---------------------------------------------------------------- items → the stores

/** Known ones in the order they have here, new ones where their date puts them (the newest first). */
function inOrder(known, all, dateOf) {
  const out = known.filter((x, i) => all.includes(x) && known.indexOf(x) === i);
  for (const x of all.filter(y => !out.includes(y)).sort((a, b) => dateOf(b) - dateOf(a) || (a < b ? -1 : 1))) {
    const i = out.findIndex(y => dateOf(y) < dateOf(x));
    if (i < 0) out.push(x); else out.splice(i, 0, x);
  }
  return out;
}

/**
 * The stores of this browser become what `items` say: all of it, or nothing is changed. moved: from merge().
 * → { ok: true, keys: those of the storage that changed }, or { ok: false, code }:
 *   "storage"  this browser refuses (full, or blocked)      "busy"  another tab has written meanwhile: once more
 *   "differs"  the stores do not hold these items as they are (keys: which): a mistake in this code, so nothing is done
 */
export function settle(storage, { items: all, moved = {} }, { base = null, now = Date.now() } = {}) {
  // By the clock here, which may be wrong, a handout can be over already: this browser does not list it
  const items = { ...all };
  for (const k of Object.keys(items)) if (k[0] === "h" && items[k].expires_at <= now) delete items[k];
  tidy(items);
  const was = stored(storage), sc = memoryStorage();
  for (const [k, s] of was) sc.setItem(k, s);
  const have = collect(sc, { base, now }).items;
  const to = key => moved[key] || key, hash = new Map();
  const h = (X, key) => { const id = (X === items ? "+" : "-") + key; if (!hash.has(id)) hash.set(id, key in X ? contentOf(hashOf(key, X[key])) : ""); return hash.get(id); };
  /** Is there anything to change in items of these kinds? */
  const differ = test => Object.keys({ ...have, ...items }).some(k => test(k) && JSON.stringify(have[k]) !== JSON.stringify(items[k]) && JSON.stringify(sorted(have[k])) !== JSON.stringify(sorted(items[k])));
  const of = kinds => k => kinds.includes(k[0]);
  const ids = kind => Object.keys(items).filter(k => k[0] === kind).map(idOf);
  const moves = Object.keys(moved).length > 0;

  if (moves || differ(of("h"))) writeSessions(ids("h").map(sid => ({ sid, ...items["h:" + sid] })).sort((a, b) => b.created_at - a.created_at || (a.sid < b.sid ? -1 : 1)), boxOf(sc));
  const { lib } = readLibrary(sc), bySubject = (a, b) => items["j:" + a].created_at - items["j:" + b].created_at || (a < b ? -1 : 1);
  const subjects = ids("j").sort(bySubject), stands = lib.subjects.map(s => s.id).filter(id => id !== UNFILED).join() === subjects.join();
  if (moves || !stands || differ(k => k[0] === "s" || k[0] === "j" || k.startsWith("p:f:"))) {
    const old = new Map(lib.surveys.map(e => [idOf(to("s:" + e.id)), e]));
    const known = lib.surveys.map(e => idOf(to("s:" + e.id)));
    lib.subjects = subjects.map(id => ({ id, ...items["j:" + id] }));
    lib.surveys = inOrder(known, ids("s"), id => items["s:" + id].saved_at).map(id => {
      const e = old.get(id), v = items["s:" + id], subject = items["p:f:" + id].subject || UNFILED, was = e && have["s:" + e.id];
      // One that is as it was stays as it is stored: the editor may have changes to it that are not saved yet
      const same = e && h(items, "s:" + id) === h(have, "s:" + e.id), saved_at = same && was.saved_at !== e.saved_at ? e.saved_at : v.saved_at;
      return same ? { ...e, id, subject, saved_at } : { id, subject, title: v.title, saved_at, form: v.form };
    });
    if (lib.surveys.some(e => e.subject === UNFILED)) unfiled(lib);
    lib.current = idOf(to("j:" + lib.current));
    if (!findSubject(lib, lib.current)) lib.current = lib.subjects.length ? lib.subjects[0].id : "";
    writeLibrary(lib, sc);
  }
  if (moves || differ(of("woplav"))) {
    const ws = readWs(sc);
    ws.topics = subjects.flatMap(j => (items["o:" + j] || []).map(id => ({ id, ...items["w:" + id] })));
    ws.place = Object.fromEntries(ids("p").map(k => [k, items["p:" + k]]).filter(([k, p]) => k[0] !== "f" || p.topic || p.at || p.own));
    ws.link = Object.fromEntries(ids("l").map(k => [k, items["l:" + k]]));
    ws.plans = inOrder(ws.plans.map(p => idOf(to("a:" + p.id))), ids("a"), () => 0).map(id => ({ id, ...items["a:" + id] }));
    ws.order = items["v:order"];
    writeWs(ws, sc);
  }
  if (moves || differ(of("tu"))) {
    const known = readSets(sc).map(s => idOf(to("t:" + s.id)));
    writeSets(inOrder(known, ids("t"), id => items["t:" + id].created_at).map(id => {
      const { order, ...s } = items["t:" + id];
      return { id, ...s, templates: order.map(x => ({ id: x, ...items[`u:${id}/${x}`] })) };
    }), sc);
  }
  if (differ(of("k"))) writeKept(ids("k").map(sid => items["k:" + sid]), sc);
  settleResults(sc, items, have, { moved, differ, ids });
  settleSlot(sc, items, have, to);

  // Read again, it has to be just this
  const after = tidy(collect(sc, { base, now }).items), wrong = Object.keys({ ...after, ...items }).filter(k => !(k in after) || !(k in items) || contentOf(hashOf(k, after[k])) !== h(items, k));
  if (wrong.length) return { ok: false, code: "differs", keys: wrong };

  const is = new Map(keysOf(sc).map(k => [k, sc.getItem(k)])), keys = changedKeys(was, is);
  if (keysOf(storage).filter(isOurs).length !== was.size || [...was].some(([k, s]) => storage.getItem(k) !== s)) return { ok: false, code: "busy" };
  return write(storage, was, is, keys) ? { ok: true, keys } : { ok: false, code: "storage" };
}

/** All the keys, or none: what gets smaller first, and everything back when there is no room. */
function write(storage, was, is, keys) {
  const put = (from, k) => (from.has(k) ? storage.setItem(k, from.get(k)) : storage.removeItem(k));
  const grows = (a, b, k) => (b.get(k) || "").length - (a.get(k) || "").length, done = [];
  try {
    for (const k of [...keys].sort((x, y) => grows(was, is, x) - grows(was, is, y))) { done.push(k); put(is, k); }
    return true;
  } catch {
    for (const k of done.sort((x, y) => grows(is, was, x) - grows(is, was, y))) try { put(was, k); } catch { /* there was room for it before */ }
    return false;
  }
}

/** The settings of the results pages: only what is shared changes in them; of what is not handed out any more, nothing stays. */
function settleResults(sc, items, have, { moved, differ, ids }) {
  const live = new Set(ids("h")), forms = formsOf(ids("k").map(sid => items["k:" + sid]));
  for (const k of Object.keys(have)) if (k[0] === "h" && !live.has(idOf(k))) { sc.removeItem(PANEL_KEY + idOf(k)); sc.removeItem(NOTE_KEY + idOf(k)); }
  for (const sid of live) {
    // Back in the list, after it was over here for a while: what is stored of it is from before
    const back = !("h:" + sid in have), n = items["n:" + sid];
    if (back || JSON.stringify(n) !== JSON.stringify(have["n:" + sid])) if (n) sc.setItem(NOTE_KEY + sid, JSON.stringify(n)); else sc.removeItem(NOTE_KEY + sid);
    const mine = k => "cefy".includes(k[0]) && idOf(k).split("/")[0] === sid;
    if (!differ(mine) && !Object.keys(moved).some(mine) && !(back && sc.getItem(PANEL_KEY + sid) != null)) continue;

    const old = read(sc, PANEL_KEY + sid), state = isObj(old) && isObj(old.q) ? old : { v: 1, q: {} }, y = items["y:" + sid] || {};
    const asked = new Set([...Object.keys(state.q), ...Object.keys(items).filter(k => k.startsWith(`c:${sid}/`)).map(k => k.split("/")[1])]);
    for (const qid of asked) {
      const key = `c:${sid}/${qid}`, q = isObj(state.q[qid]) ? state.q[qid] : null, cats = items[key] || [];
      if (!q && !cats.length) continue;
      state.q[qid] = { ...q, cats };
      // An answer put into a category by hand stays in it, under the id it has now
      if (q && isObj(q.man)) state.q[qid].man = Object.fromEntries(Object.entries(q.man).map(([dev, m]) => [dev, Array.isArray(m) && moved[`${key}#${m[0]}`] ? [moved[`${key}#${m[0]}`], ...m.slice(1)] : m]));
    }
    for (const [kind, name] of [["e", "an"], ["f", "figs"]]) {
      if (!y[name]) { delete state[name]; continue; }
      const here = new Map((Array.isArray(state[name]) ? state[name] : []).filter(isObj).map(d => [(moved[`${kind}:${sid}/${d.id}`] || `/${d.id}`).split("/")[1], d]));
      state[name] = y[name].map(id => {
        const next = { id, ...items[`${kind}:${sid}/${id}`] }, was = here.get(id);
        return kind === "f" && was ? { ...withWords(next, was, forms.get(sid)), id } : next;
      });
    }
    if (y.whole) state.whole = 1; else delete state.whole;
    sc.setItem(PANEL_KEY + sid, JSON.stringify(state));
  }
}

/** The survey in the editor follows its saved one: changed elsewhere, under another id now, or gone. */
function settleSlot(sc, items, have, to) {
  const slot = read(sc, DRAFT_KEY);
  if (!isObj(slot) || !isForm(slot.form)) return;
  const key = "s:" + slot.savedId, next = { ...slot }, same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  const forms = formsOf(Object.keys(items).filter(k => k[0] === "k").map(k => items[k])), out = isObj(slot.out) && !slot.out.copy && "h:" + slot.out.sid in items ? slot.out : null;
  if (isObj(slot.place)) next.place = { ...slot.place, subject: idOf(to("j:" + (slot.place.subject || ""))), topic: idOf(to("w:" + (slot.place.topic || ""))) };
  if (slot.savedId && !(key in have) && key in items) {
    // Its entry was lost here, and has come back: what was typed since then is another survey now, so that nothing of it goes
    const now = items[key], typed = JSON.stringify(slot.form) !== slot.base && !same(now.form, slot.form);
    Object.assign(next, typed ? { savedId: "", base: "" } : { form: now.form, base: JSON.stringify(now.form), at: now.saved_at });
  } else if (slot.savedId && key in have) {
    const now = items[to(key)], fixing = !same(have[key].form, slot.form);                // its own words are being corrected, for a survey that is out
    if (!now && !fixing) { sc.removeItem(DRAFT_KEY); return; }
    next.savedId = now ? idOf(to(key)) : "";
    if (!now) next.base = "";
    else if (!same(now.form, have[key].form)) {
      if (!fixing) Object.assign(next, { form: now.form, base: JSON.stringify(now.form), prov: [], at: now.saved_at });
      // It is handed out, and its words were corrected there: that is what students have now. (What is being corrected here and is
      // not applied yet stays as it is: the editor puts both together, survey/edit.js studentsHave)
      if (!fixing && out && forms.has(out.sid)) next.out = { ...out, mark: markOf(forms.get(out.sid)), form: forms.get(out.sid) };
    }
    else if (!fixing && next.savedId !== slot.savedId) {
      const e = readLibrary(sc).lib.surveys.find(x => x.id === next.savedId);
      if (e && same(e.form, slot.form)) next.base = JSON.stringify(slot.form);
    }
  }
  // Handed out on another device meanwhile, just as it is here: what is in the editor is out now
  const mark = !out && next.savedId && markOf(next.form);
  if (mark) {
    const made = k => k.startsWith("l:s:") && !(k in have) && items[k] === "f:" + next.savedId;
    const sid = Object.keys(items).filter(made).map(k => k.slice(4)).find(x => "h:" + x in items && forms.has(x) && markOf(forms.get(x)) === mark);
    if (sid) next.out = { sid, at: items["h:" + sid].created_at, mark, copy: false, form: forms.get(sid) };
  }
  // (As it is in the editor, it has the date of the editor)
  const e = items["s:" + next.savedId];
  if (e && same(e.form, next.form) && JSON.stringify(next.form) !== next.base && !((Number(next.at) || 0) >= e.saved_at)) next.at = e.saved_at;
  if (JSON.stringify(next) !== JSON.stringify(slot)) sc.setItem(DRAFT_KEY, JSON.stringify(next));
}

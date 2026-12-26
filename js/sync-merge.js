// Joining what the devices of one teacher have (教員コード, js/sync.js). Three lists go in: what is here now, what the server
// has, and what both had in common after the last sync (the base). One list comes out, for both.
//
// Everything a teacher has is a flat list of items, so that two devices that changed different things never get in each
// other's way. js/sync-store.js makes the items from the stores of a browser, and the stores from the items. In four parts:
//   lists    h:<class code>  handed out, with its key       j:<id>  a subject      w:<id>  a week     o:<subject>  its weeks in order
//            p:<row>  where a material is      l:<row>  what it was made from      (rows as in js/workspace.js: f:… s:… p:…)
//            a:<id>  chosen, not handed out yet      v:order  which week is on top
//            for what is handed out now: c:<code>/<question>  categories   e:<code>/<id>  条件別の集計   f:<code>/<id>  a figure
//            y:<code>  the order of these two, and which answers are counted      n:<code>  what the teacher wrote about it
//   surveys  s:<id>
//   sets     t:<id>  a set of templates      u:<set>/<id>  a template
//   kept     k:<class code>  the copy of a handout
// The base holds a hash of each item, so it stays small. What becomes of an item:
//   changed on one side only                        that side
//   changed on both                                 a survey, a template, a plan, an analysis or a figure stays in both versions (the
//                                                   one from here under a new id); of anything else, the two are put together
//   deleted on one side, untouched on the other     deleted
//   deleted on one side, changed on the other       stays: a deletion counts for the version it was made on
//   put back after its deletion had gone round      stays
//   the same thing made on both sides               one: a subject or a set by its name, a week by its name or number, a survey or
//                                                   a plan by its content
// A deletion is what was there after the last sync and is missing now. So that a device without a base (linked again after a
// while) does not bring back what was deleted, the server's list also has marks: { <key>: [version, day, what it became part of] }.
// Pure: no storage, no network, no DOM (tests: server/test/sync-merge.test.mjs and sync.test.mjs).

import { newId } from "./survey/form.js";
import { sorted, weave } from "./join.js";
import { cleanAn, cleanFigs, fitKept } from "./kept.js";
import { weekNo } from "./workspace.js";
import { markOf } from "../survey/resume.js";

const PARTS = { lists: "hjwovplacefyn", surveys: "s", sets: "tu", kept: "k" };
export const PART_NAMES = Object.keys(PARTS);
const PART = Object.fromEntries(Object.entries(PARTS).flatMap(([part, kinds]) => [...kinds].map(c => [c, part])));
export const partOf = key => PART[key[0]];

const TWICE = "suaef";                       // changed on both sides: both versions stay
const MARKED = "hjwastukef";                 // a deletion leaves a mark
const MARKS_MAX = 2000, MARKS_DAYS = 400, DAY = 86_400_000;
const NOTE_MAX = 3000;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const idOf = key => key.slice(2);
const ofKind = (items, kind) => Object.keys(items).filter(k => k[0] === kind);

// ---------------------------------------------------------------- the version of an item

/** When it was saved: no change of the content by itself. The later date counts, on all devices. */
const DATE = { s: "saved_at", t: "updated_at", u: "added_at", a: "at", w: "at" };

/** 64 bits that stand for a value (cyrb53). Nobody gains anything by making two alike, so this is enough. */
function digest(v) {
  const s = JSON.stringify(sorted(v)) || "";
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
}

/** The hash of an item: "<content>", with its date "<content>~<date>". Of a handout: its key, the rest, and until when it is
 *  open, as "a.b.c" (how many have answered is no change: every device asks for that itself). */
export function hashOf(key, value) {
  if (key[0] === "h") {
    const { key: k, n, expires_at: end, ...rest } = value;
    return [digest(k), digest(rest), Number(end).toString(36)].join(".");
  }
  const date = DATE[key[0]];
  return date ? digest({ ...value, [date]: 0 }) + "~" + Number(value[date] || 0).toString(36) : digest(value);
}
export const contentOf = hash => hash.split("~")[0];
const dateOf = hash => parseInt(hash.split("~")[1], 36) || 0;
/** What a deletion is compared by: the content, but of a handout only its key. (A deleted handout is deleted, whatever its
 *  title is here; it stays only when it has got a new key meanwhile.) */
const versionOf = hash => hash.split(/[.~]/)[0];
/** Until when a handout is open, by its hash. */
export const endOf = hash => parseInt(hash.split(".")[2], 36);

/** { items, gone } as a base: the hashes only. */
export const baseOf = ({ items, gone }) => ({ items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, hashOf(k, v)])), gone });

/** The base once these parts have come: of the others, what it said before. */
export function baseWith(base, parts) {
  const out = { items: {}, gone: {} };
  for (const what of ["items", "gone"]) for (const [k, v] of Object.entries(base[what])) if (!(partOf(k) in parts)) out[what][k] = v;
  for (const p of Object.values(parts)) { const b = baseOf(p); Object.assign(out.items, b.items); Object.assign(out.gone, b.gone); }
  return out;
}

/** The parts that differ from the base, to be sent: { <part>: { items, gone } }. */
export function news({ items, gone }, base) {
  const now = baseOf({ items, gone }), parts = new Set();
  for (const k of Object.keys(now.items)) if (now.items[k] !== base.items[k]) parts.add(partOf(k));
  for (const k of Object.keys(base.items)) if (!(k in now.items)) parts.add(partOf(k));
  for (const k of Object.keys(gone)) if (!base.gone[k]) parts.add(partOf(k));
  return pick({ items, gone }, parts);
}
/** These parts of a list. */
export function pick({ items, gone }, names) {
  const out = Object.fromEntries([...names].map(p => [p, { items: {}, gone: {} }]));
  for (const [k, v] of Object.entries(items)) if (out[partOf(k)]) out[partOf(k)].items[k] = v;
  for (const [k, v] of Object.entries(gone)) if (out[partOf(k)]) out[partOf(k)].gone[k] = v;
  return out;
}

// ---------------------------------------------------------------- names

const plain = s => String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const NUMBER = /第\s*\d{1,3}\s*[回週講]|\b(?:week|class|lesson|lecture|session)\s*#?\s*\d{1,3}\b/i;
/** A week that only has its number. */
const bare = name => !plain(String(name || "").normalize("NFKC").replace(NUMBER, "")).replace(/[^\p{L}\p{N}]/gu, "");
const sameWeek = (a, b) => weekNo(a) > 0 && weekNo(a) === weekNo(b) && (bare(a) || bare(b));

// ---------------------------------------------------------------- what belongs to what

/** An item that says something about others, without which it is nothing: one of these has to be there. */
function ownersOf(key) {
  const x = idOf(key);
  switch (key[0]) {
    case "p": case "l": return x[0] === "f" ? ["s:" + idOf(x)] : x[0] === "p" ? ["a:" + idOf(x)] : ["h:" + idOf(x), "k:" + idOf(x)];
    case "o": return ["j:" + x];
    case "c": case "e": case "f": case "y": case "n": return ["h:" + x.split("/")[0]];
    default: return [];
  }
}

/** Nothing that belongs to something missing, every place one that is there, every order complete. Changes `items` in place.
 *  (js/sync-store.js puts what it reads through this as well: a list that is in order stays as it is.) */
export function tidy(items) {
  for (const k of ofKind(items, "w")) if (!("j:" + items[k].subject in items)) delete items[k];
  for (const k of Object.keys(items)) { const own = ownersOf(k); if (own.length && !own.some(o => o in items)) delete items[k]; }
  for (const k of ofKind(items, "l")) if (!("s:" + idOf(items[k]) in items)) delete items[k];
  for (const k of ofKind(items, "s")) if (!("p:f:" + idOf(k) in items)) items["p:f:" + idOf(k)] = { subject: "", topic: "", at: 0 };

  // Places, as js/workspace.js rowsOf reads them: a saved survey is in its subject, anything else where its week is
  const subjects = ofKind(items, "j"), only = subjects.length === 1 ? idOf(subjects[0]) : "";
  for (const k of ofKind(items, "p")) {
    const v = items[k], week = items["w:" + v.topic], own = "j:" + v.subject in items ? v.subject : "";
    const subject = k[2] === "f" ? own || (week && week.subject === only ? only : "") : week ? week.subject : own;
    const topic = week && week.subject === subject ? v.topic : "";
    if (subject !== v.subject || topic !== v.topic) items[k] = { ...v, subject, topic };
  }

  const complete = (order, there, late) => {
    const out = (order || []).filter((x, i, all) => there.includes(x) && all.indexOf(x) === i);
    for (const x of there.filter(y => !out.includes(y)).sort(late)) out.push(x);
    return out;
  };
  const set = (k, v) => { if (JSON.stringify(items[k]) !== JSON.stringify(v)) items[k] = v; };
  // Weeks: one that the order does not know stands before the first one with a later number
  const weeks = new Map();
  for (const k of ofKind(items, "w")) weeks.set(items[k].subject, [...(weeks.get(items[k].subject) || []), idOf(k)]);
  for (const j of subjects.map(idOf)) {
    const mine = weeks.get(j) || [], nameOf = x => items["w:" + x].name, order = complete(items["o:" + j], mine.filter(x => (items["o:" + j] || []).includes(x)));
    for (const x of mine.filter(y => !order.includes(y)).sort((a, b) => weekNo(nameOf(a)) - weekNo(nameOf(b)) || (a < b ? -1 : 1))) {
      const no = weekNo(nameOf(x)), i = no ? order.findIndex(y => weekNo(nameOf(y)) > no) : -1;
      if (i < 0) order.push(x); else order.splice(i, 0, x);
    }
    if (order.length) set("o:" + j, order); else delete items["o:" + j];
  }
  // Templates, analyses and figures: at the end
  const inside = kind => { const m = new Map(); for (const k of ofKind(items, kind)) { const [a, b] = idOf(k).split("/"); m.set(a, [...(m.get(a) || []), b]); } return m; };
  const templates = inside("u"), an = inside("e"), figs = inside("f");
  for (const k of ofKind(items, "t")) {
    const there = templates.get(idOf(k)) || [], added = x => items[`u:${idOf(k)}/${x}`].added_at;
    set(k, { ...items[k], order: complete(items[k].order, there, (a, b) => added(a) - added(b) || (a < b ? -1 : 1)) });
  }
  for (const sid of new Set([...an.keys(), ...figs.keys(), ...ofKind(items, "y").map(idOf)])) {
    const y = items["y:" + sid] || {}, both = (list, there) => (list || there ? complete(list, there || []) : undefined);
    const now = { an: both(y.an, an.get(sid)), figs: both(y.figs, figs.get(sid)), whole: y.whole ? 1 : undefined };
    if (now.an || now.figs || now.whole) set("y:" + sid, JSON.parse(JSON.stringify(now))); else delete items["y:" + sid];
  }
  return items;
}

// ---------------------------------------------------------------- two versions in one

const union = (a, b) => [...a, ...b.filter(x => !a.some(y => y.id === x.id))];
const later = (a, b) => ((a.seen || 0) > (b.seen || 0) ? a : b);
/** Two copies of the same handout: what either of them knows, as far as a copy has room for it (or no browser could store
 *  it as it is, and nothing would be the same any more). Of its words, the ones that students had later. */
function keptOf(r, l) {
  const one = (a, b) => {
    const { form, seen } = !b.form ? a : !a.form ? b : later(a, b);
    return JSON.parse(JSON.stringify({ ...a, ...b, form, seen, ...(a.an && b.an ? { an: cleanAn(union(b.an, a.an)) } : {}), ...(a.figs && b.figs ? { figs: cleanFigs(union(b.figs, a.figs)) } : {}) }));
  };
  const e = one(r, l);
  if (r.pack && l.pack) e.pack = { ...l.pack, steps: l.pack.steps.map(s => one(r.pack.steps.find(x => x.sid === s.sid) || {}, s)) };
  return e;
}
/** The same for students: only a blank, say, is different. */
const alike = (a, b) => !!markOf(a.form) && markOf(a.form) === markOf(b.form);
/** One version is enough of a saved survey that was changed on both sides: they are alike, or both are what students had, as
 *  the words of a handout were corrected on both devices, one after the other. l and r: the lists. → that version, or null */
function oneOf(k, l, r) {
  if (plain(l[k].title) === plain(r[k].title) && alike(l[k], r[k])) return r[k];
  const words = X => new Map(ofKind(X, "k").flatMap(x => [X[x], ...(X[x].pack ? X[x].pack.steps : [])]).filter(x => x.form).map(x => [x.sid, x]));
  const there = words(r);
  for (const [sid, a] of words(l)) {
    const b = there.get(sid);
    if (b && JSON.stringify(a.form) !== JSON.stringify(b.form) && alike(a, l[k]) && alike(b, r[k])) return later(b, a) === a ? l[k] : r[k];
  }
  return null;
}
const nameOf = (r, l) => (plain(l.name) === plain(r.name) ? r.name : l.name);

/** An item changed on both sides, put together. known: both had it in common once. */
function together(k, r, l, { known, moved }) {
  switch (k[0]) {
    case "h": {
      const by = (l.kv || 0) > (r.kv || 0) ? l : r;                         // the key renewed last, or about to be
      const { kv, next, ...rest } = { ...r, ...l, key: by.key, n: Math.max(l.n || 0, r.n || 0), expires_at: Math.max(l.expires_at, r.expires_at) };
      return { ...rest, ...(by.kv ? { kv: by.kv } : {}), ...(by.next ? { next: by.next } : {}) };
    }
    case "j": return { name: nameOf(r, l), created_at: Math.min(l.created_at, r.created_at) };
    case "w": return { subject: l.subject, name: weekNo(l.name) === weekNo(r.name) && bare(l.name) ? r.name : nameOf(r, l), at: Math.min(l.at, r.at), ...(l.auto && r.auto ? { auto: 1 } : {}) };
    case "o": return weave(r, l);
    case "p": return { ...(l.at > r.at ? l : r), ...(l.own || r.own ? { own: 1 } : {}) };
    case "t": return { name: nameOf(r, l), created_at: Math.min(l.created_at, r.created_at), updated_at: Math.max(l.updated_at, r.updated_at), order: weave(r.order, l.order) };
    case "k": return keptOf(r, l);
    case "y": return { ...r, ...l, ...(r.an && l.an ? { an: weave(r.an, l.an) } : {}), ...(r.figs && l.figs ? { figs: weave(r.figs, l.figs) } : {}) };
    case "n": return { note: (l.note.includes(r.note) ? l.note : r.note.includes(l.note) ? r.note : r.note + "\n" + l.note).slice(0, NOTE_MAX) };
    case "c": {
      // Categories: all of them; two that only have the same id by chance are two
      const out = [...r];
      for (const c of l) {
        const i = out.findIndex(x => x.id === c.id);
        if (i < 0) out.push(c);
        else if (known || plain(out[i].name) === plain(c.name)) out[i] = { ...out[i], name: c.name || out[i].name, kw: c.kw || out[i].kw };
        else { const id = newId(new Set([...out, ...l].map(x => x.id)), 6); out.push({ ...c, id }); moved[`${k}#${c.id}`] = id; }
      }
      return out;
    }
    default: return known ? l : r;                                          // v: a device that is new here does not say how it was; l
  }
}

// ---------------------------------------------------------------- the join

/**
 * base    baseOf() of the last list that this device and the server had in common; null: there is none
 * mine    the items here (js/sync-store.js collect)
 * theirs  the parts that the server has changed since: { <part>: { items, gone } } (without a base: all of them)
 * lost    what this browser has lost, or does not know: kinds ("s"), or a handout's own ("abc2345": its c, e, f and y; "n:abc2345")
 * named   the title of a second version       device   what this device is called, for a second version of a plan
 * now     the time on the server       clock   the time here
 * over    what was open until then is over: the time that the server has just said, or 0 when it was not asked. (A clock that is
 *         wrong must not end what is handed out, for all devices.)
 * → { items, gone, moved, twice, again }
 *   moved  { <key here>: <its key now> }, and { "c:<code>/<question>#<category>": <its id now> }
 *   twice  the keys of the second versions      again  true: not enough came to decide; ask for everything
 */
export function merge({ base, mine, theirs, lost = new Set(), named = s => s, device = "", now = Date.now(), clock = now, over = now }) {
  const had = base || { items: {}, gone: {} }, day = Math.floor(now / DAY);
  const came = k => partOf(k) in theirs;
  const R = {}, marks = {};
  for (const p of Object.values(theirs)) { Object.assign(R, p.items); Object.assign(marks, p.gone); }
  for (const [k, m] of Object.entries(had.gone)) if (!came(k)) marks[k] = m;
  const isLost = k => lost.has(k[0]) || lost.has(k) || ("cefy".includes(k[0]) && lost.has(idOf(k).split("/")[0]));
  const was = k => (isLost(k) || !(k in had.items) ? undefined : contentOf(had.items[k]));
  const memo = new WeakMap();
  const hash = (k, v) => { if (typeof v !== "object") return hashOf(k, v); if (!memo.has(v)) memo.set(v, contentOf(hashOf(k, v))); return memo.get(v); };

  // ---- the same thing under two ids: the one from here takes the id it has there

  const to = new Map();
  /** What became part of another one there, which it had the name of. */
  const went = k => { for (let i = 0; i < 9 && !(k in R) && marks[k] && marks[k][2]; i++) k = `${k[0]}:${marks[k][2]}`; return k; };
  const idNow = (kind, id) => (id ? idOf(to.get(`${kind}:${id}`) || went(`${kind}:${id}`)) : "");
  const rowNow = row => (row[0] === "f" ? "f:" + idNow("s", idOf(row)) : row[0] === "p" ? "p:" + idNow("a", idOf(row)) : row);
  const planNow = v => (Array.isArray(v.set && v.set.steps) ? { ...v, set: { ...v.set, steps: v.set.steps.map(s => (s && s.fid ? { ...s, fid: idNow("s", s.fid) } : s)) } } : v);
  const isNew = k => was(k) === undefined;
  function pair(kind, from, ...tests) {
    const pool = ofKind(R, kind).filter(r => !(r in mine) && isNew(r));
    for (const same of tests) for (const k of pool.length ? ofKind(mine, kind) : []) {
      if (k in R || to.has(k) || went(k) !== k || !from(k)) continue;
      const i = pool.findIndex(r => same(k, r));
      if (i >= 0) to.set(k, pool.splice(i, 1)[0]);
    }
  }
  const subjectAt = (X, id) => (X["p:f:" + id] || {}).subject || "", fits = (a, b) => !a || !b || a === b;
  const inOne = (l, r) => idNow("j", mine[l].subject) === R[r].subject;
  pair("j", () => true, (l, r) => plain(mine[l].name) === plain(R[r].name));
  pair("w", () => true, (l, r) => inOne(l, r) && plain(mine[l].name) === plain(R[r].name), (l, r) => inOne(l, r) && sameWeek(mine[l].name, R[r].name));
  pair("s", isNew, (l, r) => hash(l, mine[l]) === hash(r, R[r]) && fits(idNow("j", subjectAt(mine, idOf(l))), subjectAt(R, idOf(r))));
  pair("a", isNew, (l, r) => contentOf(hashOf(l, planNow(mine[l]))) === hash(r, R[r]));
  pair("t", isNew, (l, r) => !!plain(mine[l].name) && plain(mine[l].name) === plain(R[r].name));
  for (const [a, b] of [...to].filter(([k]) => k[0] === "t")) {
    const there = Object.keys(R).filter(k => k.startsWith(`u:${idOf(b)}/`)), taken = new Set(there.map(k => k.split("/")[1]));
    for (const k of Object.keys(mine).filter(x => x.startsWith(`u:${idOf(a)}/`))) {
      const x = k.split("/")[1], same = there.find(r => hash(r, R[r]) === hash(k, mine[k])), id = same ? same.split("/")[1] : taken.has(x) ? newId(taken, 6) : x;
      taken.add(id);
      to.set(k, `u:${idOf(b)}/${id}`);
    }
  }

  function renamed(k, v) {
    const x = idOf(k);
    switch (k[0]) {
      case "j": case "s": return [`${k[0]}:${idNow(k[0], x)}`, v];
      case "w": return ["w:" + idNow("w", x), { ...v, subject: idNow("j", v.subject) }];
      case "o": return ["o:" + idNow("j", x), v.map(id => idNow("w", id))];
      case "p": return ["p:" + rowNow(x), { ...v, subject: idNow("j", v.subject), topic: idNow("w", v.topic) }];
      case "l": return ["l:" + rowNow(x), rowNow(v)];
      case "a": return ["a:" + idNow("a", x), planNow(v)];
      case "t": return ["t:" + idNow("t", x), { ...v, order: v.order.map(id => (to.get(`u:${x}/${id}`) || `/${id}`).split("/")[1]) }];
      default: return [to.get(k) || k, v];
    }
  }
  const moved = {};
  let L = mine;
  if (to.size || Object.values(marks).some(m => m[2])) {
    L = {};
    for (const [k, v] of Object.entries(mine)) {
      const [nk, nv] = renamed(k, v);
      if (nk !== k) moved[k] = nk;
      L[nk] = nk in L ? together(nk, L[nk], nv, { known: true, moved }) : JSON.stringify(nv) === JSON.stringify(v) ? v : nv;
    }
  }

  // ---- item by item

  const out = {}, gone = { ...marks }, second = [];
  let again = false;
  /** Does this side say nothing about it, as what it belongs to is not there? */
  const silent = (k, there) => { const own = ownersOf(k); return own.length > 0 && !own.some(there); };
  const here = k => k in L, onServer = k => (came(k) ? k in R : k in had.items);
  const deleted = (k, h) => { if (MARKED.includes(k[0])) gone[k] = [versionOf(h), day]; };
  /** The version that counts, with the later date of the two when they are the same (of a handout: the higher number). */
  const latest = (k, a, b, same) => { const f = k[0] === "h" ? "n" : same && DATE[k[0]]; return f && (b[f] || 0) > (a[f] || 0) ? { ...a, [f]: b[f] } : a; };

  function decide(k) {
    const l = L[k], r = R[k], b = was(k);
    if (l !== undefined && r !== undefined) {
      const hl = hash(k, l), hr = hash(k, r);
      if (hl === hr || hl === b) out[k] = latest(k, r, l, hl === hr);
      else if (hr === b) out[k] = latest(k, l, r, false);
      else if (TWICE.includes(k[0])) {
        const one = k[0] === "s" && oneOf(k, L, R);
        out[k] = one ? latest(k, one, one === l ? r : l, true) : r;
        if (!one) second.push([k, l]);
      }
      else out[k] = together(k, r, l, { known: b !== undefined, moved });
    } else if (l !== undefined) {
      const hl = hash(k, l);
      if (!came(k) && hl === b) { out[k] = latest(k, l, { [DATE[k[0]]]: dateOf(had.items[k]) }, true); return; }
      // (A handout that was over, as far as they knew, is not there any more, without a mark. Here it was given more time)
      const ranOut = k[0] === "h" && b !== undefined && !marks[k] && endOf(b) <= over && endOf(hl) > over;
      const theyDeleted = came(k) && !ranOut && !silent(k, onServer) && (b !== undefined ? versionOf(hl) === versionOf(b) : !!marks[k] && !had.gone[k] && marks[k][0] === versionOf(hl));
      if (!theyDeleted) out[k] = l;
    } else if (r !== undefined) {
      const weDeleted = b !== undefined && !silent(k, here) && !(k[0] === "h" && endOf(b) <= clock) && versionOf(hash(k, r)) === versionOf(b);
      if (weDeleted) deleted(k, b); else out[k] = r;
    } else if (!came(k) && k in had.items) {
      // Nothing came about it, and it is missing here
      const h = had.items[k];                                  // (its hash, date and all)
      if (isLost(k) || (k[0] === "h" && endOf(h) <= clock && endOf(h) > over)) again = true;
      else if (!silent(k, here) && !(k[0] === "h" && endOf(h) <= over)) deleted(k, h);
    }
  }

  const all = new Set([...Object.keys(L), ...Object.keys(R), ...Object.keys(had.items)]);
  for (const k of all) if (k[0] === "j") decide(k);
  // Where there is one subject only, everything without a place is in it (js/workspace.js). It says so before others come
  if ("lists" in theirs && ofKind(out, "j").length > 1) for (const X of [L, R]) {
    const js = ofKind(X, "j"), one = js.length === 1 && js[0] in out ? idOf(js[0]) : "";
    if (!one) continue;
    if (X === L && L === mine) L = { ...mine };
    const Y = X === R ? R : L, rows = Object.keys(Y).flatMap(k => (k[0] === "s" ? ["f:" + idOf(k)] : k[0] === "a" ? ["p:" + idOf(k)] : (k[0] === "h" && !("h:" + Y[k].pack in Y)) || k[0] === "k" ? ["s:" + idOf(k)] : []));
    for (const row of rows) {
      const p = Y["p:" + row];
      if (!p || (!p.subject && !p.topic)) { Y["p:" + row] = { subject: one, topic: "", at: p ? p.at : 0, ...(p && p.own ? { own: 1 } : {}) }; all.add("p:" + row); }
    }
  }
  for (const k of all) if (k[0] !== "j") decide(k);

  // ---- second versions, next to the first ones

  const twice = [], dates = new Set(ofKind(out, "s").map(k => out[k].saved_at));
  /** Of the same date as another one (when only its title was changed): below that one, in a list with the latest on top. */
  const free = at => { while (dates.has(at)) at--; dates.add(at); return at; };
  for (const [k, l] of second) {
    const cut = k.indexOf("/"), head = cut < 0 ? k.slice(0, 2) : k.slice(0, cut + 1), was1 = k.slice(head.length);
    const id = newId(new Set([...all, ...Object.keys(out)].filter(x => x.startsWith(head)).map(x => x.slice(head.length))), 6), nk = head + id;
    out[nk] = k[0] === "s" ? { ...l, title: named(l.title || (l.form && l.form.title) || ""), saved_at: free(l.saved_at) } : k[0] === "u" ? { ...l, name: named(l.name) } : k[0] === "a" ? { ...l, dev: device } : l;
    twice.push(nk);
    moved[k] = nk;
    if (k[0] === "s" || k[0] === "a") {
      const row = k[0] === "s" ? "f:" : "p:", p = L[`p:${row}${was1}`];
      if (p) out[`p:${row}${id}`] = { ...p, ...(k[0] === "s" ? { own: 1 } : {}) };
      // What was handed out here meanwhile was made from this version
      for (const x of ofKind(L, "l")) if (L[x] === row + was1 && isNew(x) && out[x] === L[x]) out[x] = row + id;
    }
    const after = list => (list.includes(was1) ? list.flatMap(x => (x === was1 ? [x, id] : [x])) : [...list, id]);
    const at = k[0] === "u" ? "t:" + head.slice(2, -1) : "y:" + head.slice(2, -1), name = { u: "order", e: "an", f: "figs" }[k[0]];
    if (name && out[at]) out[at] = { ...out[at], [name]: after((out[at][name] || []).filter(x => x !== id)) };
  }

  // ---- the whole list in order

  for (const k of ofKind(out, "h")) if (out[k].expires_at <= over) delete out[k];                // (no mark: it is over everywhere)
  for (const k of ofKind(out, "u")) { const t = "t:" + idOf(k).split("/")[0]; if (!(t in out)) { if (L[t] || R[t]) out[t] = L[t] || R[t]; else delete out[k]; } }
  const beside = (a, b) => [L, R].some(X => X[a] && X[b] && plain(X[a].name) === plain(X[b].name));
  if ("lists" in theirs) unite(out, gone, moved, { day, beside });
  const fit = new Set(fitKept(ofKind(out, "k").map(k => out[k])).map(e => e.sid));
  for (const k of ofKind(out, "k")) if (!fit.has(out[k].sid)) delete out[k];
  // Something came back, and nobody has said where it was
  for (const k of Object.keys(had.items)) if (!came(k) && !(k in out) && !(k in L) && ownersOf(k).some(o => o in out) && silent(k, here)) again = true;
  tidy(out);

  for (const k of Object.keys(gone)) if (k in out || day - gone[k][1] > MARKS_DAYS) delete gone[k];
  const extra = Object.keys(gone).sort((a, b) => gone[b][1] - gone[a][1]).slice(MARKS_MAX);
  for (const k of extra) delete gone[k];
  return { items: out, gone, moved, twice, again };
}

/** Subjects of the same name are one: the older one, with the weeks and materials of both. (Not two that stand side by side on
 *  one of the sides: somebody has seen them like that, and left them.) */
function unite(out, gone, moved, { day, beside }) {
  const first = new Map();
  const older = (a, b) => out[a].created_at - out[b].created_at || (a < b ? -1 : 1);
  for (const k of ofKind(out, "j").sort(older)) {
    const n = plain(out[k].name), into = first.get(n);
    if (!into || beside(k, into)) { if (!into) first.set(n, k); continue; }
    const a = idOf(k), b = idOf(into), weeks = new Map(), go = (x, y) => { gone[x] = [versionOf(hashOf(x, out[x])), day, idOf(y)]; moved[x] = y; delete out[x]; };
    const there = ofKind(out, "w").filter(w => out[w].subject === b);
    for (const w of ofKind(out, "w").filter(x => out[x].subject === a)) {
      const same = there.find(x => plain(out[x].name) === plain(out[w].name)) || there.find(x => sameWeek(out[x].name, out[w].name));
      if (!same) { out[w] = { ...out[w], subject: b }; continue; }
      if (bare(out[same].name) && !bare(out[w].name)) out[same] = { ...out[same], name: out[w].name };
      weeks.set(idOf(w), idOf(same));
      go(w, same);
    }
    const order = (out["o:" + a] || []).map(w => weeks.get(w) || w);
    out["o:" + b] = weave(out["o:" + b] || [], order);
    delete out["o:" + a];
    for (const p of ofKind(out, "p")) {
      const v = out[p];
      if (v.subject === a || weeks.has(v.topic)) out[p] = { ...v, subject: v.subject === a ? b : v.subject, topic: weeks.get(v.topic) || v.topic };
    }
    go(k, into);
  }
}

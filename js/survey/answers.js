// The answers to a survey as the teacher's pages count them, and what the results page of a survey keeps in this browser that
// its figures depend on. The results page (js/survey/panel.js) and the pictures of a 授業パック (js/pack-pictures.js) read both
// from here, so that a figure is the same on both.
//   PANEL_KEY + code             where that page keeps what the teacher has chosen: { v: 1, q: { question: choices }, figs, sheet … }
//   stateOf(raw)                 → that state, or a new one
//   choicesOf(raw)               the choices for one question, with everything in its place (changes raw itself)
//   inOrder(items)               → the answers that count, of a results reply, as they are numbered in the CSV
//   rowsOf(items)                → [{ answers, dev, at, no }], the newest first
//   textsOf(q, rows, other)      → [{ dev, at, text }]: what was written (other: the texts of その他 of a choice)
//   sortInto(list, choices)      → [{ j, manual, auto }]: the category of each text (its place in choices.cats; −1: none)
//   catsOf(list, choices, at)    → these categories as js/survey/figure.js takes them, or null
//   resultsOf(form, items, state, { sid, kept, keptAn, lang, words }) → { rows, ctx, defs }: what the figures of a survey are
//                                made from
// No DOM code (the tests run it in Node).

import { FIGS_READ } from "../kept.js";
import { isOther, isWhole, otherText, parseValue, questions } from "./form.js";
import { isTextual } from "./aggregate.js";
import { ctxOf, earlierFigs, readFigs } from "./figure.js";
import { earlierDefs } from "./analysis.js";
import { rightsOf } from "./rights.js";
import { categorize } from "./text-tools.js";

export const PANEL_KEY = "pc.survey.panel.";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/** A short fingerprint of a text (FNV-1a), to notice when a student has changed an answer. */
export function fingerprint(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

// ---------------------------------------------------------------- what the results page keeps

export const stateOf = s => (isObj(s) && s.v === 1 && isObj(s.q) ? s : { v: 1, q: {} });

export function choicesOf(s) {
  const texts = list => list.filter(x => typeof x === "string"), odd = list => !Array.isArray(list) || list.some(x => typeof x !== "string");
  if (!Array.isArray(s.cats)) s.cats = [];
  if (s.cats.some(c => !isObj(c) || typeof c.id !== "string")) s.cats = s.cats.filter(c => isObj(c) && typeof c.id === "string");
  for (const c of s.cats) {
    if (typeof c.name !== "string") c.name = "";
    if (typeof c.kw !== "string") c.kw = "";
  }
  if (!isObj(s.man)) s.man = {};
  if (odd(s.picks)) s.picks = Array.isArray(s.picks) ? texts(s.picks) : [];
  if (typeof s.summary !== "string") s.summary = "";
  if (!isObj(s.show)) s.show = {};
  if (odd(s.hide)) s.hide = Array.isArray(s.hide) ? texts(s.hide) : [];
  return s;
}

// ---------------------------------------------------------------- the answers

export const inOrder = items => [...items].filter(i => !i.omit).sort((a, b) => a.updated_at - b.updated_at);

export function rowsOf(items) {
  const rows = [];
  inOrder(items).forEach((i, k) => {
    const answers = parseValue(i.value);
    if (answers) rows.push({ answers, dev: i.device, at: i.updated_at, no: k + 1 });
  });
  return rows.sort((a, b) => b.at - a.at);
}

export function textsOf(q, rows, other = false) {
  const out = [];
  for (const r of rows) {
    const v = r.answers[q.id];
    if (v == null) continue;
    let text = null;
    if (!other) text = typeof v === "string" || typeof v === "number" ? String(v) : null;
    else if (typeof v === "string") text = isOther(v) ? otherText(v) : null;
    else if (Array.isArray(v)) { const x = v.find(isOther); text = x ? otherText(x) : null; }
    if (text != null && text.trim()) out.push({ dev: r.dev, at: r.at, text });
  }
  return out;
}

export function sortInto(list, { cats, man }) {
  const auto = categorize(list.map(a => a.text), cats);
  return list.map((a, i) => {
    const m = man[a.dev];
    // a hand-made choice counts while the student's answer is still the same text
    if (Array.isArray(m) && m[1] === fingerprint(a.text)) {
      const j = m[0] === "" ? -1 : cats.findIndex(c => c.id === m[0]);
      if (m[0] === "" || j >= 0) return { j, manual: true, auto: auto[i] };
    }
    return { j: auto[i], manual: false, auto: auto[i] };
  });
}

export function catsOf(list, { cats, man }, at = null) {
  if (!cats.length) return null;
  const of = new Map((at || sortInto(list, { cats, man })).map((c, i) => [list[i].dev, c.j]));
  return { list: cats.map(c => ({ id: c.id, name: c.name.trim() })), of: row => (of.get(row.dev) >= 0 ? cats[of.get(row.dev)].id : null), at: dev => of.get(dev) };
}

// ---------------------------------------------------------------- everything that a figure is made from

/** Without the results page: its answers, its figures (or those of an earlier handout of the same questions, as on that
 *  page), its categories and hidden words, the right answers that it knows (js/survey/rights.js).
 *  kept, keptAn: keptFigs() and keptAn() of js/kept.js; words: sourceWords(t) of js/survey/figure-text.js. */
export function resultsOf(form, items, state, { sid = "", kept = [], keptAn = [], lang = "ja", words = {} } = {}) {
  const all = rowsOf(items), rows = state.whole ? all.filter(r => isWhole(r.answers)) : all, memo = new Map(), byId = new Map(questions(form).map(q => [q.id, q]));
  const choices = id => { if (!memo.has(id)) memo.set(id, choicesOf(isObj(state.q[id]) ? state.q[id] : {})); return memo.get(id); };
  const cats = id => (byId.has(id) && isTextual(byId.get(id)) ? catsOf(textsOf(byId.get(id), rows), choices(id)) : null);
  const last = Array.isArray(state.figs) ? null : earlierFigs(form, sid, kept);
  const defs = readFigs(form, last ? last.figs : state.figs, { words }, FIGS_READ);
  const known = rightsOf(form, { figs: defs, an: Array.isArray(state.an) ? state.an : (earlierDefs(form, sid, keptAn) || { defs: [] }).defs });
  return { rows, ctx: ctxOf(form, rows, { lang, words, cats, hide: id => choices(id).hide, right: id => known.get(id) || [] }), defs };
}

// Which answers were the right ones, for the teacher's results page: 統計の図 (js/survey/figure.js), 条件別に集計
// (js/survey/analysis.js) and 設問ごと (js/survey/panel.js). In class a survey often has only 1番, 2番 …, and what was right
// is written somewhere else. It is looked up in all of these places, so that a teacher gives it once:
//   a quiz         its key
//   統計の図         what is marked as right in a figure: `right`, and in `mark` "e1=o7", or "q1.r0=c0" for a row of a grid;
//                  "q1.r0=-" (NONE): the teacher has said that this row has no right answer
//   条件別に集計      the right answer of a trial; "": none
//   words          of a grid, where they say of every row which of its choices it was: 「大・上がる」 is 上がった. The names that
//                  the rows have in the results, or the texts of what was played
// No DOM code (the tests run it in Node). Nothing here is for students: they never get a right answer from it.

import { questions, normAnswer } from "./form.js";

/** In `mark`, in the place of an answer: this row has no right one. */
export const NONE = "-";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clean = s => String(s == null ? "" : s).replace(/[\u200b\u2060\ufeff]/g, "").normalize("NFKC").trim();
/** For comparing: width and case of letters, kana and spaces do not matter. */
const norm = s => normAnswer(clean(s)).replace(/\s+/g, "");

// ---------------------------------------------------------------- what words say

const NOT = /(?:ない|なかった|なく|ません|ませんでした|ず|なし)$/;
/** One verb or adjective: 上がった, 高い. */
const WORD = /^(\p{sc=Han}+)(\p{sc=Hiragana}+)$/u;
/** What all forms of it begin with, 上が; "" for other words, also for a noun with a particle (鳥のさえずり). */
const startOf = l => { const m = l.match(WORD); return m && !/^[のをにはへとでもや]/.test(m[2]) ? m[1] + m[2][0] : ""; };
const partsOf = s => clean(s).split(/[\s・,、。/()「」『』[\]:;|→]+/u).map(norm).filter(Boolean);
const lettersOf = s => clean(s).toLowerCase().match(/[a-z]{2,}/g) || [];

/**
 * Do these words say this choice? 「大・上がる」, 「半音上がる」 and 「上がった」 say 上がった; 「下がる」 and 「上がらない」 do not.
 * Another form of the same verb or adjective counts, by its kanji and the kana after it.
 */
export function says(text, label) {
  const l = norm(label), parts = partsOf(text), all = norm(text), start = startOf(l), not = NOT.test(l);
  if (!l || !all) return false;
  if (all === l || parts.includes(l)) return true;
  if (!start) return false;
  if (parts.some(p => { const m = p.match(WORD); return m && m[1] === l.match(WORD)[1] && NOT.test(p) === not; })) return true;
  // Within a longer word or a sentence: with the first kana (上が)
  const at = all.indexOf(start), rest = at < 0 ? "" : all.slice(at + start.length).match(/^\p{sc=Hiragana}*/u)[0];
  return at >= 0 && NOT.test(start + rest) === not;
}

/** Do they say this choice, and nothing else? 「上がる音」 and 「上」 of 上がった, "up" of Went up; 「2半音上がる」 says more. */
export function onlySays(text, label) {
  const l = norm(label), s = norm(text).replace(/(.)(?:音|もの|方|ほう)$/, "$1"), start = startOf(l), words = lettersOf(label);
  return !!s && (l.startsWith(s) || (/^[a-z\s]+$/i.test(clean(text)) && lettersOf(text).every(x => words.includes(x))) || (!!start && s.startsWith(start) && /^\p{sc=Hiragana}*$/u.test(s.slice(start.length)) && says(s, label)));
}

const UP = /^上|^高[いくま]|\bup\b|\bris|\bhigher\b/i, DOWN = /^下|^低[いくま]|\bdown\b|\bfall|\blower\b/i;
/** Notes with ↑ and ↓ in the words of the choices (lists: those of each question), if one of them says up and one down: 「1番 ↑」 → 「1番 上がった」. */
export function withoutArrows(text, lists) {
  if (!/[↑↓↗↘]/.test(text)) return text;
  const pairs = lists.map(opts => [UP, DOWN].map(re => opts.filter(o => re.test(clean(o.label))))).filter(p => p.every(l => l.length === 1) && p[0][0] !== p[1][0]).map(p => p.map(([o]) => clean(o.label)));
  return new Set(pairs.map(p => p.join("\n"))).size === 1 ? text.replace(/[↑↗]/g, ` ${pairs[0][0]} `).replace(/[↓↘]/g, ` ${pairs[0][1]} `) : text;
}

/** The one of these choices that the words say, or "": also, in words of Latin letters, where only one of them tells it from
 *  the others ("large, up" of Went up and Went down). Of 上がった and 少し上がった, 「上がる」 may be either: "". */
export function choiceSaid(text, opts) {
  const hit = opts.filter(o => says(text, o.label)), exact = hit.filter(o => partsOf(text).includes(norm(o.label)));
  if (exact.length === 1 && hit.every(o => o === exact[0] || says(exact[0].label, o.label))) return exact[0].id;         // 少し上がった says 上がった, too
  if (new Set(opts.map(o => startOf(norm(o.label))).filter(s => s && norm(text).includes(s))).size > 1) return "";       // 上がりも下がりもしない
  if (hit.length) return hit.length > 1 || opts.some(o => o !== hit[0] && says(o.label, hit[0].label)) ? "" : hit[0].id;
  if (/[^\p{sc=Latin}\p{sc=Common}]/u.test(clean(text))) return "";
  const lists = opts.map(o => lettersOf(o.label)), have = lettersOf(text), own1 = w => lists.filter(l => l.includes(w)).length === 1;
  const by = opts.filter((_, i) => lists[i].some(w => own1(w) && have.includes(w)));
  return by.length === 1 ? by[0].id : "";
}

// ---------------------------------------------------------------- the places

const isGrid = q => q.type === "grid" || q.type === "checkgrid";
const optionsOf = q => (isGrid(q) ? q.cols : ["radio", "dropdown", "checkbox"].includes(q.type) ? q.options : null);

/** What a quiz has as the right answers: Map id → [option id, …]. */
function keysOf(form) {
  const out = new Map();
  if (!form.quiz || !form.quiz.on) return out;
  for (const q of questions(form)) {
    const a = q.key ? q.key.answer : null;
    if (a == null || !optionsOf(q)) continue;
    if (!isGrid(q)) out.set(q.id, [].concat(a));
    else if (isObj(a)) for (const r of q.rows) if (a[r.id] != null) out.set(`${q.id}.${r.id}`, [].concat(a[r.id]));
  }
  return out;
}

/** What a figure says: Map id → [option id, …], [] for a row that has none. */
function markedIn(form, def) {
  const out = new Map(), by = new Map();
  if (!def.right) return out;
  for (const k of def.mark) { const i = k.indexOf("="); if (i > 0) by.set(k.slice(0, i), [...(by.get(k.slice(0, i)) || []), k.slice(i + 1)]); }
  const put = (id, list) => out.set(id, list.filter(o => o !== NONE));
  for (const id of def.of) {
    const [qid, row] = id.split("."), q = questions(form).find(x => x.id === qid);
    if (!q || !isGrid(q)) { if (by.has(id)) put(id, by.get(id)); continue; }
    const rows = q.rows.map(r => `${qid}.${r.id}`).filter(x => !row || x === id), shown = rows.filter(x => !def.hide.includes(x));
    for (const x of rows) if (by.has(x)) put(x, by.get(x));
    // A figure of one row has its answers under the name of the question
    if (def.of.length === 1 && shown.length === 1 && !by.has(shown[0]) && by.has(qid)) put(shown[0], by.get(qid));
  }
  return out;
}

/** What the words say of the rows of a grid, or null: they have to say it of every row, and not the same of all. */
function wordsOf(q, figs) {
  const played = r => { const id = `${q.id}.${r.id}`, d = figs.find(x => isObj(x.stimulus) && own(x.stimulus, id)); return d ? d.stimulus[id] : r.stimulus || ""; };
  const names = new Map((q.resRows || []).map(r => [r.id, r.label])), one = s => (q.type === "checkgrid" ? q.cols.filter(c => says(s, c.label)).map(c => c.id) : [choiceSaid(s, q.cols)].filter(Boolean));
  for (const textOf of [r => names.get(r.id) || "", played]) {
    const found = q.rows.length > 1 && q.rows.every(textOf) ? q.rows.map(r => one(textOf(r))) : [[]];
    if (found.every(l => l.length) && new Set(found.map(l => l.join())).size > 1) return new Map(q.rows.map((r, i) => [r.id, found[i]]));
  }
  return null;
}

/**
 * The right answers that are known of a survey: Map of a question's id, or of a row's of a grid ("q1.r0"), → the ids of its
 * choices; [] where the teacher has said that there is none. figs: the figures of its results page; an: its 条件別に集計.
 */
export function rightsOf(form, { figs = [], an = [] } = {}) {
  const out = new Map(), keys = keysOf(form), marks = new Map(), trials = new Map();
  for (const d of figs) for (const [id, list] of markedIn(form, d)) if (!marks.has(id)) marks.set(id, list);
  for (const d of an) for (const [id, o] of Object.entries(isObj(d) && isObj(d.right) ? d.right : {})) if (!trials.has(id)) trials.set(id, o ? [o] : []);
  for (const q of questions(form)) {
    const opts = optionsOf(q);
    if (!opts) continue;
    const here = l => l.filter(o => opts.some(x => x.id === o));
    let said = null;
    for (const [id, row] of isGrid(q) ? q.rows.map(r => [`${q.id}.${r.id}`, r.id]) : [[q.id, ""]]) {
      const list = keys.get(id) || marks.get(id) || trials.get(id);
      if (list) { if (here(list).length || !list.length) out.set(id, here(list)); continue; }
      if (row && !said) said = wordsOf(q, figs) || new Map();
      if (row && said.has(row)) out.set(id, said.get(row));
    }
  }
  return out;
}

/** The right answers as a figure takes them: a function of an id → [option id, …], [] where none is known. What it says itself
 *  comes before what is known elsewhere on the page (known: a function like this one; without it, the figure and the survey). */
export function rightsFor(form, def, known = null) {
  const keys = keysOf(form), marks = markedIn(form, def);
  let all = null;
  return id => keys.get(id) || marks.get(id) || (known ? known(id) : (all || (all = rightsOf(form, { figs: [def] }))).get(id)) || [];
}

/** The right answers of a grid in the shape of a quiz's key (js/survey/form.js), or null where none is known. */
export function keyFrom(q, known) {
  if (!isGrid(q)) return null;
  const list = q.rows.map(r => [r.id, known(`${q.id}.${r.id}`) || []]).filter(([, l]) => l.length);
  return list.length ? { answer: Object.fromEntries(list.map(([r, l]) => [r, q.type === "grid" && l.length === 1 ? l[0] : l])) } : null;
}

// 条件別の集計 (the teacher's results page): an experiment done as a survey has its trials in the rows of a grid, or in
// several questions. The teacher gives each trial its right answer and its conditions (how far apart the two tones
// were, up or down …), and the answers are averaged per condition: first within each respondent, then over the
// respondents (mean and SD). The card that shows it is js/survey/analysis-card.js, the chart js/survey/analysis-chart.js.
//
// A definition (kept in the teacher's browser, and with the copy of the survey for another year, js/kept.js):
//   { id, title, of, conds, right, value, answer, x, by, err, chart, dots, chance, note }
//   of      the questions whose answers are the trials: [question id]. Every row of a grid is a trial ("q1.r0"); any
//           other question is one trial ("q3")
//   conds   [{ name, levels: [name], at: { <trial>: index of its level } }]; a trial without a level is left out
//   right   { <trial>: the right answer } as given here ("" = none); other trials take the quiz's right answer
//   value   "right" the share of right answers | "answer" the share of an answer | "number" the mean of numbers
//   answer  for "answer": "<question id>.<option id>", or "" for every answer (one colour each)
//   x, by   the axis and the colours: "c0" … a condition, "trial" each trial, "q:<id>" the respondents grouped by their
//           answer to that question; by "" = one colour
//   err     the bars around a mean: "sd" | "se" | "ci" | "none"      chart  "bar" | "line" | "table" (shaded cells)
//   dots    each respondent's own value as a dot                     chance the chance level as a line
//   note    the result in the teacher's own words, "" = the sentences made from the numbers (js/survey/analysis-text.js).
//           It speaks of these answers: a copy, or another year, starts without it
// No DOM code (the tests run it in Node).

import { questions, isOther, isRight, normAnswer, cleanLine, cleanBlock } from "./form.js";
import { toNumber, isNumeric } from "./aggregate.js";
import { tCrit } from "../stats.js";
import { choiceSaid, withoutArrows } from "./rights.js";
import { draftFrom } from "./stimulus.js";

export const AN_FORMAT = "psychoacoustics-minilab/analysis";
export const AN_LIMITS = { defs: 20, conds: 4, levels: 12, name: 60, title: 100, right: 200, note: 1500 };
export const AN_VALUES = ["right", "answer", "number"];
export const AN_ERRS = ["sd", "se", "ci", "none"];
export const AN_CHARTS = ["bar", "line", "table"];

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = s => String(s == null ? "" : s).replace(/[\u200b\u2060\ufeff]/g, "");
/** For comparing names: width, case, spaces and the marks for line breaks do not matter. */
const same = s => normAnswer(plain(s)).replace(/\s+/g, "");

// ---------------------------------------------------------------- the trials

/** What an answer to this question can give: "choice" (one of several), "number", "text" (a short answer that a quiz
 *  marks, or that is given right answers here), or "" (cannot be averaged). */
export function trialKind(q) {
  if (q.type === "grid" || q.type === "radio" || q.type === "dropdown") return "choice";
  if (q.type === "scale" || q.type === "rating" || isNumeric(q)) return "number";
  return q.type === "short" ? "text" : "";
}

const optionsOf = q => {
  if (q.type === "grid") return q.cols.map(c => ({ id: c.id, label: c.label }));
  if (q.options) return q.options.map(o => ({ id: o.id, label: o.label }));
  if (q.type === "scale" || q.type === "rating") {
    const lo = q.type === "scale" ? q.lo : 1;
    return Array.from({ length: q.hi - lo + 1 }, (_, i) => ({ id: String(lo + i), label: String(lo + i) }));
  }
  return [];
};

/** The questions that can be trials, with their number on the page: [{ q, no, kind, n: trials }]. */
export const candidates = form => questions(form).map((q, i) => ({ q, no: i + 1, kind: trialKind(q), n: q.type === "grid" ? q.rows.length : 1 })).filter(c => c.kind);

/**
 * The trials of these questions, in the order students met them: [{ id, qid, row, no, kind, label, title, result, opts }].
 * label: a row's name, or "Q3"; title: the question; result: the row's name in the results, where it has another one.
 */
export function trialsOf(form, of) {
  const want = new Set(of), list = candidates(form).filter(c => want.has(c.q.id));
  const several = list.length > 1;
  return list.flatMap(({ q, no, kind }) => {
    const opts = optionsOf(q);
    if (q.type !== "grid") return [{ id: q.id, qid: q.id, row: null, no, kind, label: `Q${no}`, title: q.title, result: "", opts, q }];
    const names = new Map((q.resRows || []).map(r => [r.id, r.label]));
    return q.rows.map((r, i) => {
      const label = r.label || String(i + 1), result = names.get(r.id) || "";
      return { id: `${q.id}.${r.id}`, qid: q.id, row: r.id, no, kind, label: several ? `Q${no} ${label}` : label, title: q.title, result: result === r.label ? "" : result, opts, q };
    });
  });
}

/** A respondent's answer to a trial: an option's id, a number, a text; null when there is none. */
export function answerAt(trial, answers) {
  const v = answers[trial.qid];
  if (v == null) return null;
  if (trial.row != null) return isObj(v) && v[trial.row] != null ? v[trial.row] : null;
  if (trial.q.type === "scale" || trial.q.type === "rating") return Number(v);
  if (trial.kind === "number") return toNumber(v);
  return typeof v === "string" ? v : null;
}

/** The answers one can choose from in these trials; the same words in several questions are one answer:
 *  [{ id, label, refs: Set of "<question>.<option>" }]. */
export function vocabulary(trials) {
  const out = [], byName = new Map(), seen = new Set();
  for (const tr of trials) {
    if (seen.has(tr.qid)) continue;
    seen.add(tr.qid);
    for (const o of tr.opts) {
      const ref = `${tr.qid}.${o.id}`, name = same(o.label) || ref;
      let v = byName.get(name);
      if (!v) { byName.set(name, (v = { id: ref, label: plain(o.label) || "—", refs: new Set() })); out.push(v); }
      v.refs.add(ref);
    }
  }
  return out;
}

/** The right answer of a trial: as given in the definition, else the quiz's; "" when there is none. For a text trial it
 *  is the accepted answers with " / " between them. */
export function rightOf(def, tr) {
  if (own(def.right, tr.id)) return def.right[tr.id];
  const a = tr.q.key && tr.q.key.answer;
  if (a == null) return "";
  if (tr.row != null) return isObj(a) && typeof a[tr.row] === "string" ? a[tr.row] : "";
  if (tr.kind === "text") return Array.isArray(a) ? a.join(" / ") : "";
  return tr.kind === "choice" && typeof a === "string" ? a : "";
}
/** A definition to count with: the trials that have no right answer in it take the one that is known elsewhere on the page
 *  (known: a trial's id → [option id, …], js/survey/rights.js). Nothing of this is kept with it. */
export function withKnown(form, def, known) {
  const more = {};
  for (const tr of trialsOf(form, def.of)) if (tr.kind === "choice" && !own(def.right, tr.id) && !rightOf(def, tr)) { const l = known(tr.id) || []; if (l.length === 1) more[tr.id] = l[0]; }
  return Object.keys(more).length ? { ...def, right: { ...more, ...def.right } } : def;
}
/** … in words: the option's label, or the accepted answers. */
export const answerName = (tr, right) => (tr.kind === "choice" ? (tr.opts.find(o => o.id === right) || { label: "" }).label : right);
const accepted = s => s.split(/\s*[/／]\s*/).filter(Boolean);
const marks = (tr, right, a) => (tr.kind === "text" ? isRight({ type: "short" }, a, { answer: accepted(right) }) : a === right);

/** The questions that can put the respondents into groups (one answer each, not a trial here): [{ q, no }]. */
export const groupings = (form, of) => candidates(form).filter(c => !of.includes(c.q.id) && ["radio", "dropdown", "scale", "rating"].includes(c.q.type));

// ---------------------------------------------------------------- definitions

/** Which values these trials can give, the most likely one first. */
export function valuesFor(trials) {
  const kinds = new Set(trials.map(tr => tr.kind));
  const out = [];
  if (kinds.has("choice") || kinds.has("text")) out.push("right");
  if (kinds.has("choice") || trials.some(tr => tr.opts.length)) out.push("answer");
  if (kinds.has("number")) out.push("number");
  return kinds.has("number") && !kinds.has("choice") && !kinds.has("text") ? ["number", "answer"].filter(v => out.includes(v)) : out;
}

/** The other questions that ask the same thing as this one (same type, options and names of a scale's ends): the trials
 *  of one experiment, when each trial is a question of its own. */
export function alike(form, q) {
  if (q.type === "grid") return [q.id];
  const key = x => JSON.stringify([x.type, optionsOf(x).map(o => same(o.label)), isNumeric(x), same(x.loLabel), same(x.hiLabel)]);
  const list = questions(form).filter(x => trialKind(x) && key(x) === key(q)).map(x => x.id);
  return trialKind(q) === "text" ? list.filter(id => id === q.id || (questions(form).find(x => x.id === id).key || {}).answer != null) : list;
}

const splitLabel = s => plain(s).split(/[\s・／/×✕、,，|｜_＿]+/).map(x => x.trim()).filter(Boolean);
/** Conditions that the names of the trials already spell out (「大・上がる」「大・下がる」…, or 大1 大2 小1 小2): every
 *  part that repeats is one. Nothing is guessed from names such as 1番, 2番. */
export function conditionsIn(trials) {
  const names = trials.map(tr => plain(tr.result || (tr.row != null ? tr.q.rows.find(r => r.id === tr.row).label : tr.title)));
  if (trials.length < 4) return [];
  const make = words => {
    const levels = [...new Set(words)];
    if (levels.length < 2 || levels.length > Math.min(AN_LIMITS.levels, trials.length / 2)) return null;
    return { name: "", levels, at: Object.fromEntries(trials.map((tr, i) => [tr.id, levels.indexOf(words[i])])) };
  };
  const parts = names.map(splitLabel), n = parts[0].length;
  if (n > 1 && n <= 3 && parts.every(p => p.length === n)) {
    const out = parts[0].map((_, k) => make(parts.map(p => p[k]))).filter(Boolean);
    if (out.length) return out;
  }
  const stems = names.map(s => s.normalize("NFKC").replace(/[\s(（]*\d+[)）]*$/, "").trim());
  const c = stems.every(Boolean) && stems.every(s => s.length <= 20) ? make(stems) : null;
  return c && c.levels.every((_, k) => Object.values(c.at).filter(v => v === k).length >= 2) ? [c] : [];
}

export const newAnId = taken => { for (let i = 1; ; i++) if (!taken.has("a" + i)) return "a" + i; };

/** A new definition for this question (and those like it); from: an earlier one on the same trials, whose conditions and
 *  right answers it starts with. said: what was played, by the id of a trial; its words may spell out the conditions. */
export function newDef(form, qid, { id = "a1", from = null, said = null } = {}) {
  const q = questions(form).find(x => x.id === qid);
  if (from) {
    const c = JSON.parse(JSON.stringify(from));
    return cleanDef(form, { ...c, id, title: "", note: "" });
  }
  const of = alike(form, q), trials = trialsOf(form, of), value = valuesFor(trials)[0];
  const named = conditionsIn(trials), conds = named.length || !said || !trials.every(tr => said(tr.id)) ? named : conditionsIn(trials.map(tr => ({ ...tr, result: said(tr.id) })));
  const single = trials.length < 2, group = single ? groupings(form, of)[0] : null;
  return cleanDef(form, {
    id, title: "", of, conds, right: {}, value: single && value === "right" ? "answer" : value, answer: "",
    x: conds.length ? "c0" : group ? "q:" + group.q.id : "trial", by: conds.length > 1 ? "c1" : "", err: "sd", chart: "bar", dots: true, chance: true,
  });
}

/** A definition as this survey can use it, or null: none of its questions is here. */
export function cleanDef(form, raw) {
  if (!isObj(raw) || !Array.isArray(raw.of)) return null;
  const have = candidates(form).map(c => c.q.id), of = have.filter(id => raw.of.includes(id));
  if (!of.length) return null;
  const trials = trialsOf(form, of), byId = new Map(trials.map(tr => [tr.id, tr]));
  const conds = (Array.isArray(raw.conds) ? raw.conds : []).filter(isObj).slice(0, AN_LIMITS.conds).map(c => {
    const levels = (Array.isArray(c.levels) ? c.levels : []).map(x => cleanLine(plain(x), AN_LIMITS.name)).filter(Boolean).slice(0, AN_LIMITS.levels);
    const at = {};
    if (isObj(c.at)) for (const [k, v] of Object.entries(c.at)) if (byId.has(k) && Number.isInteger(v) && v >= 0 && v < levels.length) at[k] = v;
    return { name: cleanLine(plain(c.name), AN_LIMITS.name), levels, at };
  });
  const right = {};
  if (isObj(raw.right)) {
    for (const [k, v] of Object.entries(raw.right)) {
      const tr = byId.get(k);
      if (!tr || typeof v !== "string" || tr.kind === "number") continue;
      if (tr.kind === "text") right[k] = cleanLine(v, AN_LIMITS.right);
      else if (v === "" || tr.opts.some(o => o.id === v)) right[k] = v;
    }
  }
  const values = valuesFor(trials), value = values.includes(raw.value) ? raw.value : values[0];
  const dims = new Set([...conds.map((_, i) => "c" + i), "trial", ...groupings(form, of).map(g => "q:" + g.q.id)]);
  const x = dims.has(raw.x) ? raw.x : conds.length ? "c0" : "trial";
  const words = vocabulary(trials), ans = words.find(v => v.refs.has(raw.answer));
  return {
    id: typeof raw.id === "string" && /^[a-z0-9]{1,8}$/.test(raw.id) ? raw.id : "a1",
    title: cleanLine(plain(raw.title), AN_LIMITS.title), of, conds, right, value, answer: ans ? raw.answer : "",
    x, by: dims.has(raw.by) && raw.by !== x ? raw.by : "",
    err: AN_ERRS.includes(raw.err) ? raw.err : "sd", chart: AN_CHARTS.includes(raw.chart) ? raw.chart : "bar",
    dots: raw.dots !== false, chance: raw.chance !== false, note: cleanBlock(plain(raw.note), AN_LIMITS.note),
  };
}

/** What students read in these questions and could answer: two surveys that give the same here asked the same thing. */
export const asked = (form, ids) => JSON.stringify(ids.map(id => {
  const q = questions(form).find(x => x.id === id);
  return q ? [q.type, same(q.title), (q.rows || []).map(r => [r.id, same(r.label)]), optionsOf(q).map(o => [o.id, same(o.label)])] : null;
}));

/**
 * The definitions a results page starts with, from the copies of what was handed out (js/kept.js):
 * list is [{ sid, at, form, an }], the latest handout first. Those kept for this handout itself, else those of the
 * latest one that asked the same questions in the same words; none when they were deleted there.
 * → { defs, at } (at: when that one was handed out, 0 for this handout itself) or null
 */
export function earlierDefs(form, sid, list) {
  const mine = list.find(x => x.sid === sid);
  if (mine) return { defs: mine.an.map(d => cleanDef(form, d)).filter(Boolean), at: 0 };
  const all = candidates(form).map(c => c.q.id);
  for (const x of list) {
    if (!x.an.length) {
      if (asked(x.form, all) === asked(form, all)) return null;
      continue;
    }
    const defs = x.an.map(d => cleanDef(x.form, d)).filter(d => {
      const ids = d ? [...d.of, ...[d.x, d.by].filter(k => k.startsWith("q:")).map(k => k.slice(2))] : [];
      return d && asked(x.form, ids) === asked(form, ids);
    }).map(d => cleanDef(form, d)).filter(Boolean);
    if (defs.length) return { defs, at: x.at };
  }
  return null;
}

/** New level names typed for a condition. A name that is still there keeps its trials; when as many names as before are
 *  given, the ones that changed are new names for the levels in the same places. */
export function relevel(cond, names) {
  const levels = [];
  for (const s of names.map(x => cleanLine(plain(x), AN_LIMITS.name)).filter(Boolean)) if (!levels.some(l => same(l) === same(s))) levels.push(s);
  levels.splice(AN_LIMITS.levels);
  const find = s => levels.findIndex(l => same(l) === same(s));
  const free = levels.map((_, i) => i).filter(i => !cond.levels.some(l => same(l) === same(levels[i])));
  const moved = cond.levels.map((l, i) => {
    const k = find(l);
    if (k >= 0) return k;
    return levels.length === cond.levels.length && free.includes(i) ? i : -1;
  });
  const at = {};
  for (const [k, v] of Object.entries(cond.at)) if (moved[v] >= 0) at[k] = moved[v];
  return { name: cond.name, levels, at };
}

export const splitLevels = text => {
  const s = plain(text).trim();
  return (/[、,，;；\t\n]/.test(s) ? s.split(/[、,，;；\t\n]+/) : s.split(/[\s／/]+/)).map(x => x.trim()).filter(Boolean);
};

// ---------------------------------------------------------------- counting

function describe(vals) {
  const n = vals.length;
  if (!n) return { n, mean: null, sd: null, se: null, ci: null };
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { n, mean, sd: null, se: null, ci: null };
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)), se = sd / Math.sqrt(n);
  return { n, mean, sd, se, ci: tCrit(n - 1) * se };
}

/** One axis of the result: its levels, and which level a trial (or a respondent) belongs to (−1: none). */
function dimension(form, def, key, trials) {
  if (key === "trial") return { key, kind: "trial", name: "", levels: trials.map(tr => ({ id: tr.id, label: tr.label })), of: tr => trials.indexOf(tr) };
  if (/^c\d$/.test(key)) {
    const k = Number(key[1]), c = def.conds[k];
    return { key, kind: "cond", name: c.name, no: k + 1, levels: c.levels.map((label, i) => ({ id: String(i), label })), of: tr => (own(c.at, tr.id) ? c.at[tr.id] : -1) };
  }
  const g = groupings(form, def.of).find(x => "q:" + x.q.id === key), opts = optionsOf(g.q);
  const levels = opts.map(o => ({ id: o.id, label: plain(o.label) || "—" }));
  if (g.q.other) levels.push({ id: "~", label: "", other: true });
  const at = answers => {
    const v = answers[g.q.id];
    if (v == null) return -1;
    return isOther(v) ? levels.findIndex(l => l.other) : levels.findIndex(l => l.id === String(v));
  };
  return { key, kind: "group", name: plain(g.q.title), no: g.no, levels, at };
}

/**
 * Average the answers. rows: [{ answers, no? }], one per respondent (no: the number in the CSV).
 * → { value, share (percent), xs, series, cells: [x][series] → { n, mean, sd, se, ci, k (trials), vals: [{ no, v }] },
 *     x, by (the dimensions), people, once (one trial each: no SD of a share), left: { cond, right } (trials left out),
 *     chance (percent, or null), range ([lo, hi] of a scale, or null), trials }
 */
export function analyse(form, def, rows) {
  const trials = trialsOf(form, def.of), words = vocabulary(trials), share = def.value !== "number";
  const X = dimension(form, def, def.x, trials);
  const all = def.value === "answer" && !def.answer;
  const wanted = def.answer ? words.find(w => w.refs.has(def.answer)) : null;
  const second = all || !def.by ? null : dimension(form, def, def.by, trials);
  const By = second && second.levels.length ? second : null;   // a condition whose levels are not named yet: no colours
  const others = all && trials.some(tr => tr.q.other);
  const series = all ? [...words.map(w => ({ id: w.id, label: w.label })), ...(others ? [{ id: "~", label: "", other: true }] : [])]
    : By ? By.levels : [{ id: "", label: "" }];

  const left = { cond: [], right: [] }, used = [];
  for (const tr of trials) {
    if (def.value === "number" ? tr.kind !== "number" : def.value === "answer" ? !tr.opts.length : tr.kind === "number") continue;
    if (def.value === "right" && !rightOf(def, tr)) { left.right.push(tr); continue; }
    const xi = X.of ? X.of(tr) : null, si = By && By.of ? By.of(tr) : null;
    if (xi === -1 || si === -1) { left.cond.push(tr); continue; }
    used.push({ tr, xi, si, right: def.value === "right" ? rightOf(def, tr) : "" });
  }

  const cells = X.levels.map((_, i) => series.map((__, j) => ({
    vals: [], k: used.filter(u => (u.xi == null || u.xi === i) && (all || !By || u.si == null || u.si === j)).length,
  })));
  let people = 0;
  rows.forEach((row, r) => {
    const a = row && row.answers;
    if (!isObj(a)) return;
    const px = X.at ? X.at(a) : null, ps = By && By.at ? By.at(a) : null;
    if (px === -1 || ps === -1) return;
    const sums = new Map();                                  // "x,series" → [sum, trials answered]
    const put = (i, j, v) => { const key = `${i},${j}`, s = sums.get(key) || [0, 0]; s[0] += v; s[1]++; sums.set(key, s); };
    for (const { tr, xi, si, right } of used) {
      const v = answerAt(tr, a);
      if (v == null || (typeof v === "number" && !Number.isFinite(v))) continue;
      const i = xi == null ? px : xi, j = By ? (si == null ? ps : si) : 0;
      if (def.value === "number") put(i, j, v);
      else if (def.value === "right") put(i, j, marks(tr, right, v) ? 100 : 0);
      else {
        const ref = `${tr.qid}.${v}`;
        if (all) series.forEach((s, k) => put(i, k, (s.other ? isOther(v) : words[k].refs.has(ref)) ? 100 : 0));
        else put(i, j, wanted.refs.has(ref) ? 100 : 0);
      }
    }
    if (sums.size) people++;
    for (const [key, [sum, n]] of sums) { const [i, j] = key.split(",").map(Number); cells[i][j].vals.push({ no: row.no || r + 1, v: sum / n }); }
  });
  let once = false;
  for (const line of cells) for (const c of line) {
    Object.assign(c, describe(c.vals.map(x => x.v)));
    // One trial: everybody's own share is 0 or 100, so its SD says no more than the mean does.
    if (share && c.k === 1) { c.sd = c.se = c.ci = null; once = true; }
  }

  const sizes = new Set(used.map(u => u.tr.opts.length)), size = sizes.size === 1 ? [...sizes][0] : 0;
  const scales = used.map(u => u.tr.q).every(q => q.type === "scale" || q.type === "rating") && used.length ? used.map(u => u.tr.q) : [];
  const lows = new Set(scales.map(q => (q.type === "scale" ? q.lo : 1))), highs = new Set(scales.map(q => q.hi));
  return {
    value: def.value, share, all, answer: wanted ? wanted.label : "", xs: X.levels, series, cells, x: X, by: By, people, once, left, trials,
    used: used.length,
    chance: def.value === "right" && size > 1 ? 100 / size : null,
    range: def.value === "number" && lows.size === 1 && highs.size === 1 ? [[...lows][0], [...highs][0]] : null,
  };
}

/** The half length of a mean's error bar in a cell, or null. */
export const errorOf = (cell, err) => (err === "none" ? null : cell[err]);

// ---------------------------------------------------------------- まとめて入力: conditions and right answers as text

const RIGHT_NAME = /^(?:正答|正解|答え|こたえ|right(?: ?answers?)?|correct(?: ?answers?)?|answers?|key)$/i;
const TRIAL_NAME = /^(?:問題|番号|試行|刺激|no\.?|trials?|items?|#)$/i;

/** Cut a line into n items: at tabs, commas, semicolons, spaces, slashes, or character by character (大中大小…); null
 *  when no way gives n. */
export function cut(text, n) {
  const s = plain(text).trim();
  for (const re of [/\t/, /\s*[、,，]\s*/, /\s*[;；]\s*/, /[\s\u3000]+/, /\s*[・／/|｜]\s*/]) {
    const p = s.split(re).map(x => x.trim());
    while (p.length > n && p[p.length - 1] === "") p.pop();
    if (p.length === n) return p;
  }
  const chars = [...s.replace(/[\s\u3000]+/g, "")];
  return n > 1 && chars.length === n ? chars : null;
}
const howMany = text => { const s = plain(text).trim(); return s ? s.split(/[、,，\t]/.test(s) ? /[、,，\t]/ : /[\s\u3000]+/).length : 0; };

/** The number each trial goes by: the number in its name (1番, Q3 …) when all have one and no two are the same, else its
 *  place. → Map from number to trial. */
export function numbersOf(trials) {
  const name = tr => (tr.row != null ? tr.q.rows.find(r => r.id === tr.row).label : tr.title);
  const nums = trials.map(tr => { const m = plain(name(tr)).normalize("NFKC").match(/^\D{0,3}(\d+)/); return m ? Number(m[1]) : null; });
  const ok = nums.every(x => x != null) && new Set(nums).size === nums.length;
  return new Map(trials.map((tr, i) => [ok ? nums[i] : i + 1, tr]));
}

/** "1, 3, 9-11番" → [1, 3, 9, 10, 11], or null when it is not a list of numbers. */
function numberList(text) {
  const s = plain(text).normalize("NFKC").replace(/[番問目]/g, "").trim();
  if (!s || !/^\d+(?:\s*[-~〜–―]\s*\d+)?(?:[\s、,・]+\d+(?:\s*[-~〜–―]\s*\d+)?)*[\s、,]*$/.test(s)) return null;
  const out = [];
  for (const m of s.matchAll(/(\d+)(?:\s*[-~〜–―]\s*(\d+))?/g)) {
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (b < a || b - a > 200) return null;
    for (let i = a; i <= b; i++) out.push(i);
  }
  return out;
}

/** An answer written as text → the option's id: its words, the start of its words when only one begins so, or its place
 *  (1, 2 …). null: no such option; "": left empty. */
export function optionFrom(text, opts) {
  const s = same(text);
  if (!s || /^[-–—―×?？]$/.test(s)) return "";
  const hit = opts.find(o => same(o.label) === s);
  if (hit) return hit.id;
  const starts = opts.filter(o => same(o.label).startsWith(s));
  if (starts.length === 1) return starts[0].id;
  const n = /^\d+$/.test(s) ? Number(s) : 0;
  return n >= 1 && n <= opts.length ? opts[n - 1].id : null;
}

const levelled = (name, words, trials) => {
  const levels = [];
  const at = {};
  words.forEach((w, i) => {
    const s = cleanLine(plain(w), AN_LIMITS.name);
    if (!s || /^[-–—―]$/.test(s)) return;                     // no level: the trial is left out
    let k = levels.findIndex(l => same(l) === same(s));
    if (k < 0) k = levels.push(s) - 1;
    at[trials[i].id] = k;
  });
  return { name: cleanLine(plain(name), AN_LIMITS.name), levels, at };
};

/**
 * Read conditions and right answers from text. It understands
 *   音程のずれ：大 中 大 小 …            one line per condition, in the order of the trials (also 大中大小…)
 *   正答：上 上 下 …                    the right answers, by their words, the start of them, or their place
 *   音程のずれ / 大：1, 3, 9-11 / 中：…   a name, then one line per level with the numbers of its trials
 *                                      (also in one line: 音程のずれ：大=1,3 中=2,5)
 *   a table copied from a spreadsheet   one row per trial (or one column per trial), with the names in the first row
 * → { conds, right (or null), problems: [{ code, … }] }: codes "count" { name, want, got }, "answer" { word, trial },
 *   "number" { n }, "empty", "levels" { name }.
 */
export function readText(text, trials) {
  const n = trials.length, conds = [], problems = [];
  let right = null;
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n").map(s => plain(s).replace(/\s+$/, "")).filter(s => s.trim() !== "");
  const push = c => {
    if (c.levels.length > AN_LIMITS.levels) problems.push({ code: "levels", name: c.name });
    else if (c.levels.length) conds.push(c);
  };
  const setRight = (i, word) => {
    const tr = trials[i];
    if (tr.kind === "text") { right[tr.id] = cleanLine(plain(word), AN_LIMITS.right); return; }
    const o = optionFrom(word, tr.opts);
    if (o == null) problems.push({ code: "answer", word: plain(word).trim(), trial: tr.label });
    else right[tr.id] = o;
  };
  const take = (name, words) => {
    if (RIGHT_NAME.test(name.trim())) { right = right || {}; words.forEach((w, i) => setRight(i, w)); } else push(levelled(name, words, trials));
  };
  // Every entry is one of the answers, but none is a level's usual name: right answers without a heading.
  const looksRight = words => trials.every((tr, i) => tr.kind === "choice" && tr.opts.some(o => same(o.label) === same(words[i])));
  const table = grid => {
    const width = Math.max(...grid.map(r => r.length));
    for (const r of grid) while (r.length < width) r.push("");
    let head = null, body = grid;
    if (grid.length === n + 1) [head, body] = [grid[0], grid.slice(1)];
    else if (grid.length !== n) return false;
    for (let c = 0; c < width; c++) {
      const words = body.map(r => r[c].trim()), name = head ? head[c].trim() : "";
      if (words.every(w => !w)) continue;
      const labels = words.every((w, i) => same(w) === same(trials[i].label) || (trials[i].row != null && same(w) === same(trials[i].q.rows.find(r => r.id === trials[i].row).label)));
      const counted = width > 1 && words.every((w, i) => same(w) === String(i + 1));
      if (TRIAL_NAME.test(name) || (n > 1 && (labels || counted))) continue;
      take(!name && looksRight(words) ? "正答" : name, words);
    }
    return true;
  };

  if (!lines.length) return { conds, right, problems: [{ code: "empty" }] };
  if (lines.some(l => l.includes("\t"))) {
    const grid = lines.map(l => l.split("\t"));
    if (table(grid)) return { conds, right, problems };
    const w = Math.max(...grid.map(r => r.length));
    // One column per trial: the same table lying down, with the names on the left
    if (w === n + 1 || w === n) {
      const flat = grid.map(r => { const x = [...r]; while (x.length < w) x.push(""); return x; });
      const skip = r => TRIAL_NAME.test(r[0].trim()) || r.slice(w - n).every((x, i) => same(x) === same(trials[i].label) || same(x) === String(i + 1));
      for (const r of flat) if (!skip(r)) take(w === n ? "" : r[0], r.slice(w - n));
      return { conds, right, problems };
    }
    problems.push({ code: "count", name: "", want: n, got: grid.length });
    return { conds, right, problems };
  }

  // One word per line, as many lines as trials (or one more, the name): a copied column
  const pairs = lines.map(l => l.match(/^\s*([^：:=＝]{1,60}?)\s*[：:=＝]\s*(.*)$/));
  if (n > 1 && pairs.every(p => !p) && (lines.length === n || lines.length === n + 1) && !lines.some(l => cut(l, n))) {
    table(lines.map(l => [l]));
    return { conds, right, problems };
  }

  const byNo = numbersOf(trials);
  let open = null;                                           // levels being collected: { name, levels, at }
  const close = () => { if (open && open.levels.length) push({ name: cleanLine(plain(open.name), AN_LIMITS.name), levels: open.levels, at: open.at }); open = null; };
  const addLevel = (level, nums) => {
    if (!open) open = { name: "", levels: [], at: {} };
    if (RIGHT_NAME.test(open.name)) {
      right = right || {};
      for (const k of nums) { const tr = byNo.get(k); if (tr) setRight(trials.indexOf(tr), level); else problems.push({ code: "number", n: k }); }
      return;
    }
    const s = cleanLine(plain(level), AN_LIMITS.name);
    let i = open.levels.findIndex(l => same(l) === same(s));
    if (i < 0) i = open.levels.push(s) - 1;
    for (const k of nums) { const tr = byNo.get(k); if (tr) open.at[tr.id] = i; else problems.push({ code: "number", n: k }); }
  };
  lines.forEach((line, i) => {
    const p = pairs[i];
    if (!p) {
      const words = n > 1 ? cut(line, n) : null;
      if (words) { close(); take(looksRight(words) ? "正答" : "", words); return; }
      if (howMany(line) >= Math.max(3, n / 2) && !numberList(line)) { close(); problems.push({ code: "count", name: "", want: n, got: howMany(line) }); return; }
      close();
      open = { name: line.trim().replace(/^[■●・\-*#\s]+/, ""), levels: [], at: {} };
      return;
    }
    const name = p[1].trim().replace(/^[■●・\-*#\s]+/, ""), rest = p[2].trim();
    if (!rest) { close(); open = { name, levels: [], at: {} }; return; }
    // 音程のずれ：大=1,3,9 中=2,5,7
    const inner = [...rest.matchAll(/([^\s、,，=＝:：][^=＝:：]*?)\s*[=＝:：]\s*((?:\d+(?:\s*[-~〜–―]\s*\d+)?[番問目]*[\s、,，・]*)+)/g)];
    if (inner.length && inner.map(m => m[0]).join("").replace(/\s/g, "") === rest.replace(/\s/g, "")) {
      close();
      open = { name, levels: [], at: {} };
      for (const m of inner) addLevel(m[1].trim(), numberList(m[2]) || []);
      close();
      return;
    }
    const words = n > 1 ? cut(rest, n) : [rest], nums = numberList(rest);
    // 大：1, 3, 9, 11 — numbers of trials, unless they are as many as the trials and repeat (the levels themselves)
    if (nums && (!words || (new Set(nums).size === nums.length && nums.every(k => byNo.has(k)) && nums.length < n))) { addLevel(name, nums); return; }
    close();
    if (words) take(name, words);
    else problems.push({ code: "count", name, want: n, got: howMany(rest) });
  });
  close();
  if (!conds.length && !right && !problems.length) problems.push({ code: "empty" });
  return { conds, right, problems };
}

/** 「正答：上 上 下 …」, 「正解　上上下…」, 「1番から順に、上、上、下 …」: [, name, the list] */
const LISTS = [/^[\s■●・*#\-]*([^：:=＝]{1,60}?)\s*[：:=＝]\s*(.+)$/, /^\s*(正答|正解|答え|こたえ|answers?)\s+(.+)$/i, /^.{0,20}?(順)番?(?:に|は|で)?[、,\s]\s*(.+?)(?:の順)?(?:です|でした)?。?$/];
/** Columns copied from a spreadsheet, one line for each trial (or one more, the names), as lists in one line: 「正解：上がった⇥下がった⇥…」. */
function columnsIn(lines, sizes) {
  const out = [], blocks = lines.reduce((all, l) => { if (!l.trim()) all.push([]); else all[all.length - 1].push(l.trim().split(/\t|\u3000+| {2,}/).map(s => s.trim())); return all; }, [[]]);
  for (const rows of blocks) {
    const width = rows.length ? rows[0].length : 0, head = sizes.includes(rows.length) ? null : sizes.includes(rows.length - 1) ? rows[0] : undefined;
    if (head === undefined || rows.some(r => r.length !== width)) continue;
    for (let c = 0; c < width; c++) out.push(`${head && head[c] ? head[c] + "：" : ""}${rows.slice(head ? 1 : 0).map(r => r[c]).join("\t")}`);
  }
  return out;
}

/**
 * Lists in a teacher's notes that have a word for each row of a grid, or for each of several questions with the same choices,
 * in their order: 「正答：上 上 下 …」 (or 上上下…, also without its name) the right answers, 「音程のずれ：大 中 大 …」 what was
 * played. Only where it is clear which question they belong to: by their number (Q2 正答：…), or because it is the only one
 * with as many. only: they are all about this question. → proposals as draftFrom() of js/survey/stimulus.js makes them:
 * [{ id: "q1.r0", stimulus, answer: [option id], fresh: [] }]
 */
export function listsIn(form, text, only = "") {
  const seen = new Set(), sets = [];
  for (const { q, no, kind } of candidates(form)) {
    if (kind !== "choice" || seen.has(q.id) || (only && q.id !== only)) continue;
    const of = only ? [q.id] : alike(form, q), trials = trialsOf(form, of);
    of.forEach(id => seen.add(id));
    if (trials.length > 2) sets.push({ no, trials });
  }
  const found = new Map(), at = id => { if (!found.has(id)) found.set(id, { id, said: [], answer: [] }); return found.get(id); };
  const choice = (word, tr) => { const o = /^\s*\d+\s*$/.test(word) ? null : optionFrom(word, tr.opts); return o || choiceSaid(word, tr.opts) || (o === "" ? "" : null); };
  const numbered = (word, tr) => { const o = choice(word, tr); return o == null ? optionFrom(word, tr.opts) : o; };
  const lines = withoutArrows(String(text || ""), sets.flatMap(s => s.trials.map(tr => tr.opts))).split(/\r?\n/).map(l => plain(l).trim());
  for (const line of [...lines, ...columnsIn(lines, sets.map(s => s.trials.length))]) {
    const m = LISTS.map(re => line.match(re)).find(Boolean), q = m && m[1].match(/^[QＱ問]\s*(\d+)\s*の?\s*(.*)$/i), name = (q ? q[2] : m ? m[1] : "").trim(), rest = m ? m[2] : line;
    if (/[①-⑳]|\d\s*番|[QＱ問]\s*\d/i.test(name)) continue;                             // 「1〜4番：…」: draftFrom() reads these
    const right = !m || !name || name === "順" || RIGHT_NAME.test(name.replace(/^.*の/, "")), here = sets.filter(s => !q || s.no === Number(q[1]));
    if (!right && here.some(({ trials }) => choice(name, trials[0]))) continue;        // 「上がった：12、7、1 …」: how many said so
    const long = rest.trim().split(/[\s、,，;；・／/|｜]+/), apart = long.length > 1 && long.some(x => [...x].length > 1);
    const fits = here.flatMap(({ trials }) => {
      const words = cut(rest, trials.length);
      if (!words || (apart && words.every(x => [...x].length < 2))) return [];           // 「なし あり なし あり」 is four words, not eight
      // 「上がった：1番・2番／下がった：3番」, 「大：1、2、3」: the numbers of the rows, and not a word for each. draftFrom() reads these
      if (words.some(x => /\d\s*番|[:：=＝]/.test(x)) || (!right && new Set(words).size === words.length && words.every(x => /^\d+$/.test(x) && Number(x) <= trials.length))) return [];
      if (right) { const found1 = words.map((x, i) => (m ? numbered : choice)(x, trials[i])); return found1.every(o => o != null) && found1.some(Boolean) ? [{ trials, answers: found1 }] : []; }
      // The levels of a condition come again; a list for one grid, with a word for each of its rows, may name a sound for each
      const levels = new Set(words.map(same)).size;
      return levels > 1 && (levels <= trials.length / 2 || (only && long.length === trials.length)) && words.every(x => x && [...x].length <= 12) ? [{ trials, words }] : [];
    });
    if (fits.length !== 1) continue;
    const { trials, answers, words } = fits[0];
    trials.forEach((tr, i) => { const x = at(tr.id); if (!words) { if (answers[i] && !x.answer.length) x.answer = [answers[i]]; } else if (!/^[-–—―]$/.test(words[i])) x.said.push(cleanLine(words[i], AN_LIMITS.name)); });
  }
  return [...found.values()].map(x => ({ id: x.id, stimulus: x.said.join("・"), answer: x.answer, fresh: [] })).filter(x => x.stimulus || x.answer.length);
}

/** All that a teacher's notes say by themselves, without an AI: by the numbers in them (draftFrom), and by lists in the order of the rows. */
export function notesSay(form, memo, only = "") {
  const items = new Map(draftFrom(form, memo, only).map(i => [i.id, i]));
  for (const i of listsIn(form, memo, only)) {
    const had = items.get(i.id);
    items.set(i.id, had ? { ...had, stimulus: had.stimulus || i.stimulus, answer: had.answer.length ? had.answer : i.answer } : i);
  }
  return [...items.values()];
}
/** Put what readText found into a definition: a condition of the same name takes the new levels, one without a name an
 *  empty place, the others come after. → { def, conds, rights (how many came in), full (some had no room) } */
export function mergeText(form, def, got) {
  const next = JSON.parse(JSON.stringify(def)), empty = c => !Object.keys(c.at).length;
  let conds = 0, full = false;
  if (next.conds.every(empty) && got.conds.length) next.conds = next.conds.filter(c => c.name);
  for (const c of got.conds) {
    let i = next.conds.findIndex(o => c.name && same(o.name) === same(c.name));
    if (i < 0) i = next.conds.findIndex(o => empty(o) && (!c.name || !o.name));
    if (i >= 0) {
      const o = next.conds[i], keep = o.levels.length && c.levels.every(l => o.levels.some(x => same(x) === same(l)));
      // The order of the levels stays as it was arranged before, when the new words are the same levels.
      next.conds[i] = keep ? { name: o.name || c.name, levels: o.levels, at: Object.fromEntries(Object.entries(c.at).map(([k, v]) => [k, o.levels.findIndex(x => same(x) === same(c.levels[v]))])) }
        : { ...c, name: c.name || o.name };
    } else if (next.conds.length < AN_LIMITS.conds) next.conds.push(c);
    else { full = true; continue; }
    conds++;
  }
  if (got.right) Object.assign(next.right, got.right);
  if (conds && next.x === "trial") { next.x = "c0"; if (!next.by && next.conds.length > 1) next.by = "c1"; }
  return { def: cleanDef(form, next), conds, rights: got.right ? Object.values(got.right).filter(Boolean).length : 0, full };
}

// ---------------------------------------------------------------- the same as JSON (another computer, AI chats)

/** A definition in the format that people and AI chats write: words instead of ids, lists in the order of the trials. */
export function toJson(form, def) {
  const trials = trialsOf(form, def.of), words = vocabulary(trials);
  const dim = k => (k === "" ? "" : k === "trial" ? "trial" : k[0] === "q" ? k.slice(2) : def.conds[Number(k[1])].name || k);
  const ans = words.find(w => w.refs.has(def.answer));
  const right = trials.map(tr => answerName(tr, rightOf(def, tr)));
  return {
    format: AN_FORMAT, title: def.title, questions: def.of,
    conditions: def.conds.map((c, i) => ({ name: c.name || "c" + i, levels: c.levels, trials: trials.map(tr => (own(c.at, tr.id) ? c.levels[c.at[tr.id]] : "")) })),
    right, value: def.value, answer: ans ? ans.label : "", x: dim(def.x), color: dim(def.by), error: def.err, chart: def.chart, dots: def.dots, chance: def.chance,
  };
}

const oneOf = (list, v, fallback) => { const s = same(v); return list.includes(s) ? s : fallback; };

/**
 * Read such JSON: one definition, a list of them, or { analyses: […] }; a reply of an AI chat may have other text
 * around it. base: the definition it is for (its questions, when the JSON names none).
 * → { defs, problems } or null: there is no JSON in the text.
 */
export function readJson(form, text, base) {
  let data = null;
  const s = plain(text).trim(), fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const from = s.search(/[{[]/), to = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
  for (const part of [fence && fence[1], s, from >= 0 && to > from ? s.slice(from, to + 1) : ""]) {
    if (!part) continue;
    try { data = JSON.parse(part); break; } catch { /* the next way */ }
  }
  if (data == null || typeof data !== "object") return null;
  const list = (Array.isArray(data) ? data : Array.isArray(data.analyses) ? data.analyses : [data]).filter(isObj).slice(0, AN_LIMITS.defs);
  const defs = [], problems = [];
  for (const d of list) {
    const have = candidates(form).map(c => c.q.id);
    const named = (Array.isArray(d.questions) ? d.questions : []).filter(id => have.includes(id));
    const of = named.length ? named : base.of, trials = trialsOf(form, of), byNo = numbersOf(trials), n = trials.length;
    const conds = [];
    for (const c of (Array.isArray(d.conditions) ? d.conditions : []).filter(isObj)) {
      const name = String(c.name || ""), given = (Array.isArray(c.levels) ? c.levels : []).map(String);
      let got;
      if (Array.isArray(c.trials)) {
        if (c.trials.length !== n) { problems.push({ code: "count", name, want: n, got: c.trials.length }); continue; }
        got = levelled(name, c.trials.map(v => (v == null ? "" : String(v))), trials);
      } else if (isObj(c.trials)) {                          // { "大": [1, 3, 9, 11], … }
        got = { name, levels: Object.keys(c.trials), at: {} };
        Object.values(c.trials).forEach((nums, k) => { for (const x of Array.isArray(nums) ? nums : []) { const tr = byNo.get(Number(x)); if (tr) got.at[tr.id] = k; else problems.push({ code: "number", n: x }); } });
      } else continue;
      conds.push(given.length && got.levels.every(l => given.some(g => same(g) === same(l))) ? relevel(got, given) : got);
    }
    const right = {};
    if (Array.isArray(d.right) && d.right.some(v => v != null && v !== "")) {
      if (d.right.length !== n) problems.push({ code: "count", name: "right", want: n, got: d.right.length });
      else d.right.forEach((v, i) => {
        const tr = trials[i];
        if (tr.kind === "text") { right[tr.id] = String(v == null ? "" : v); return; }
        const o = optionFrom(v == null ? "" : String(v), tr.opts);
        if (o == null) problems.push({ code: "answer", word: String(v), trial: tr.label }); else right[tr.id] = o;
      });
    }
    const dim = v => {
      const w = same(v);
      if (!w || w === "none") return "";
      if (["trial", "trials", "問題", "問題ごと"].includes(w)) return "trial";
      const i = conds.findIndex(c => same(c.name) === w);
      if (i >= 0) return "c" + i;
      if (/^c\d$/.test(w)) return w;
      return "q:" + String(v).replace(/^q:/, "");
    };
    const ans = vocabulary(trials).find(o => same(o.label) === same(d.answer));
    const def = cleanDef(form, {
      id: base.id, title: typeof d.title === "string" ? d.title : "", of, conds, right: { ...(of === base.of ? base.right : {}), ...right },
      value: oneOf(AN_VALUES, d.value, "right"), answer: ans ? ans.id : "", x: dim(d.x), by: dim(d.color == null ? d.by : d.color),
      err: oneOf(AN_ERRS, d.error, "sd"), chart: oneOf(AN_CHARTS, d.chart, "bar"), dots: d.dots !== false, chance: d.chance !== false,
    });
    if (def) defs.push(def);
  }
  if (!defs.length) problems.push({ code: "empty" });
  return { defs, problems };
}


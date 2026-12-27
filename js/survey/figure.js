// 統計の図 (the teacher's results page): a figure made of the answers to one or more questions. The teacher chooses the
// questions; what they have in common decides which kinds of figure fit, the usual one first, and everything else can be
// changed: groups to compare, whose answers count, names, order, how values are shown. This module knows the questions
// as variables and works out the numbers; js/survey/figure-chart.js draws them, figure-text.js puts them into words,
// figure-card.js is the page.
//
// A figure (kept in the teacher's browser, and with the copy of the survey for another year, js/kept.js):
//   { id, of, by, cut, kind, where, unit, sort, top, stat, err, shape, dots, join, bins, fit, share, line, test, score,
//     names, hide, order, mark, right, title, xName, yName, stimulus, note, flip, size, ratio, color, parts }
//   of      what is drawn: question ids, "q6.r1" (one row of a grid), "q10#" (written answers by the teacher's
//           categories; "q10" itself: their frequent words), "$score", "$right" (a quiz: points, share of right answers)
//   by      the variable that makes groups, "" = none: as in `of`, or "q5=o1" (chose this option of a checkbox question)
//   cut     groups by a number: "" one per value | "half" | "third" (about as many people in each)
//   kind    KINDS, "" = the first that fits
//   where   whose answers count: [{ v: variable, in: [option ids] } | { v, lo, hi }], all of them together
//   unit    "p" shares | "n" people                 sort   "" | "form" | "desc" | "asc"      top  the first n answers, 0 = all
//   stat    the line in a histogram: "mean" | "med" | "none"          err   "sd" | "se" | "ci" | "none"
//   shape   a mean as a "dot" | "bar"               dots   everybody's own value: "" (while few) | "on" | "off"
//   rare    the words of a cloud that only one person wrote: "" (where a few words are asked for) | "on" | "off"
//   join    lines between the means                 bins   the width of a histogram's classes, 0 = found by itself
//   fit     the line through a scatter plot         share  the 95 % interval of a share
//   line    a line at this value, or null           test   the difference with its interval and the usual test, in words
//   score   answers in words as numbers: "" (found by itself) | "up" 1, 2, 3 … | "down" | "off"
//   names   { key: name }, hide [key], order [key], mark [key] (stands out): the keys are "q1=o0" (an answer) and
//           "q6.r1" (a row or question). Two answers with the same name are counted as one.
//   right   the answers in `mark` are the right ones, and the result says how many chose them (a quiz knows its own). There
//           "q6.r1=c0" is the right answer of a row; it is not picked out, but makes the kind "rate" (js/survey/rights.js)
//   stimulus  what was played, { "q1" or "q6.r1": text }, where the teacher wrote it here; else the text that the question
//           or the row has in the questionnaire (js/survey/form.js). "": nothing here, though the questionnaire has a text
//   note    the result in the teacher's own words; a copy, or another year, starts without it
//   flip    "" | "h" | "v" (which way the values go)      size  "m" | "l" | "xl"      ratio  "" | "16:9" | "4:3" | "1:1"
//   color   "" | "1" … "6" (one colour) | "mono"          parts  what stands in the picture: { title, stimulus, note, values }
//           (stimulus: what was played, under the figure; note: how to read it, in the figure)
// No DOM code (the tests run it in Node).

import { questions, namedPages, isOther, isRight, scoreOf, isWhole, cleanLine, cleanBlock, cleanStimulus, normAnswer } from "./form.js";
import { toNumber, isNumeric, isTextual } from "./aggregate.js";
import { among, counting, keywords, wordsOf } from "./text-tools.js";
import { asked } from "./analysis.js";
import { describe, shareOf, twoGroups, samePeople, manyGroups, independence, together, quantile } from "./figure-stats.js";
import { NONE, rightsFor, rightsOf } from "./rights.js";

export const FIG_LIMITS = { figs: 30, title: 120, name: 60, axis: 80, note: 1500, where: 4, of: 30, keys: 200, top: 40 };
export const KINDS = ["bar", "column", "donut", "stack", "likert", "heat", "hist", "dots", "box", "violin", "mean", "pair", "scatter", "corr", "cloud", "rate"];
export const SERIES = 6;                 // colours that stay apart
const WORDS_TOP = 15, CLOUD_TOP = 30, WORDS_MAX = 40;    // words in a figure of written answers at first (in a cloud), and at most
const MINUTES = 1440;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clean = s => String(s == null ? "" : s).replace(/[\u200b\u2060\ufeff]/g, "").trim();
const same = s => normAnswer(clean(s)).replace(/\s+/g, "");
const sum = list => list.reduce((a, b) => a + b, 0);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// ---------------------------------------------------------------- answers in words that have an order

const STRONG = /とても|非常に|大変|たいへん|かなり|強く|まったく|全く|全然|ぜんぜん|よく|strongly|very|completely|totally/i;
const WEAK = /やや|少し|すこし|まあ|どちらかとい|あまり|somewhat|slightly|fairly|a little|partly|tend to/i;
const MIDDLE = /どちらとも|どちらでも|ふつう|普通|中立|なんとも|ちょうど|適切|neutral|neither|undecided|average|just right|about right/i;
const NO = /ない|なかった|ません|不満|反対|disagree|dissatisf|unsatisf|\bnot\b|\bno\b/i;
const YES = /思う|思った|思います|あてはま|当てはま|満足|賛成|同意|できた|できる|はい|\bagree|satisf|\byes\b|applies/i;
/** Agreement and satisfaction: from −2 to 2; null: a word of another kind. */
const tone = s => { const k = STRONG.test(s) ? 2 : WEAK.test(s) ? 1 : 1.5; return MIDDLE.test(s) ? 0 : NO.test(s) ? -k : YES.test(s) ? k : null; };
const firstOf = list => s => { const i = list.findIndex(re => re.test(s)); return i < 0 ? null : list.length - i; };
const often = firstOf([/いつも|毎回|必ず|毎日|always/i, /しばしば|たいてい|よく|頻繁|\boften|usually|frequently/i, /ときどき|時々|sometimes|occasionally/i, /たまに|まれに|めったに|ほとんど|rarely|seldom|hardly|almost never/i, /まったく|全く|ない|なし|never|not at all/i]);
const degree = firstOf([/extremely|completely/i, /\bvery\b|quite|a lot/i, /somewhat|moderately/i, /slightly|a little/i, /not at all|\bnone\b/i]);
const quality = firstOf([/excellent/i, /very good/i, /\bgood\b/i, /\bfair\b|average|okay/i, /very poor|very bad/i, /\bpoor\b|\bbad\b/i].slice(0, 4).concat([/^(?!.*very).*\b(?:poor|bad)\b/i, /very poor|very bad/i]));

/**
 * Do these answers, written in words, stand in an order from less to more? → null, or { pts: their numbers, two: they
 * go from no to yes, with a middle or without }. 1, 2, 3 … from the one that says least.
 */
export function scaleOf(labels) {
  const list = labels.map(clean), n = list.length;
  if (n < 3 || list.some(s => !s)) return null;
  const up = v => v.every((x, i) => !i || x > v[i - 1]), down = v => v.every((x, i) => !i || x < v[i - 1]);
  const count = back => range(n, i => (back ? n - i : i + 1));
  if (list.every(s => /^[−-]?\d+(?:\.\d+)?$/.test(s.normalize("NFKC")))) {
    const v = list.map(s => Number(s.normalize("NFKC").replace("−", "-")));
    if (up(v) || down(v)) return { pts: v, two: false };
  }
  for (const [f, two] of [[tone, true], [often, false], [degree, false], [quality, false]]) {
    const v = list.map(f);
    if (v.every(x => x != null) && (up(v) || down(v))) return { pts: count(down(v)), two: two && v.some(x => x < 0) && v.some(x => x > 0) };
  }
  // 1時間未満, 1〜2時間, 3時間以上; or a middle between two sides (易しい, ちょうどよい, 難しい)
  const nums = list.map(s => { const m = s.normalize("NFKC").match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; });
  const unit = list.every(s => /[年回分秒歳人日週月]|時間|以上|未満|以下|〜|~|–|hour|min|time|year|more|less|under|over/i.test(s));
  if (unit && nums.filter(x => x != null).length >= n - 1) {
    const v = nums.map((x, i) => (x == null ? (i ? Infinity : -1) : x));
    if (v.every((x, i) => !i || x >= v[i - 1])) return { pts: count(false), two: false };
    if (v.every((x, i) => !i || x <= v[i - 1])) return { pts: count(true), two: false };
  }
  if (n % 2 && list.every((s, i) => MIDDLE.test(s) === (i === (n - 1) / 2))) return { pts: count(false), two: true };
  return null;
}

// ---------------------------------------------------------------- the questions as variables

/**
 * A variable: what one respondent has one answer to.
 *   { id, key (the question), no, title, row, type, opts: [{ id, label, other }], pts, two, ends, unit, range, hard, at(row) }
 *   type  "cat" one of several | "ord" one of several that stand in an order (pts: their numbers) | "multi" any of several
 *         | "num" a number | "yes" yes or no
 *   at    → the index of the option, a list of them ("multi"), a number, true or false; null: no answer
 *   hard  numbers by nature (scales, numbers, rows of a grid): with another one it makes a scatter plot, not groups
 *   unit  "clock" minutes after midnight | "time" minutes | ""
 */
const optionList = (list, other, words) => [...list.map(o => ({ id: o.id, label: clean(o.label) || "—" })), ...(other ? [{ id: "~", label: words.other || "~", other: true }] : [])];
const indexIn = opts => { const at = new Map(opts.map((o, i) => [o.id, i])); return v => (isOther(v) ? (at.has("~") ? at.get("~") : -1) : at.has(String(v)) ? at.get(String(v)) : -1); };
const orNull = i => (i < 0 ? null : i);

function choice(base, opts, score, read) {
  const found = scaleOf(opts.filter(o => !o.other).map(o => o.label)), n = opts.filter(o => !o.other).length;
  const pts = score === "off" ? null : score === "up" ? range(n, i => i + 1) : score === "down" ? range(n, i => n - i) : found && found.pts;
  const find = indexIn(opts);
  return { ...base, type: pts ? "ord" : "cat", opts, pts, two: !!(pts && found && found.two), worded: true, at: r => { const v = read(r.answers); return v == null ? null : orNull(find(v)); } };
}
const numbers = (base, lo, hi, ends, read) => {
  const opts = range(hi - lo + 1, i => ({ id: String(lo + i), label: String(lo + i) }));
  return { ...base, type: "ord", opts, pts: opts.map(o => Number(o.id)), two: false, ends: ends.map(clean), hard: true, at: r => { const v = Number(read(r.answers)); return r.answers[base.key] == null || !(v >= lo && v <= hi) ? null : v - lo; } };
};

/** "23:30" → minutes after midnight, "1:02:30" → minutes */
const minutes = s => { const p = String(s).split(":").map(Number); return p.some(x => !Number.isFinite(x)) ? null : p[0] * 60 + (p[1] || 0) + (p[2] || 0) / 60; };

/**
 * What a figure can be made of, in the order of the questionnaire:
 *   [{ id, no, type (of the question), title, what: "" | "words" | "cats" | "score" | "right", vars, rows (of a grid) }]
 * ctx: { rows (all responses that count), lang, words: { other, yes, no, right, wrong, score }, cats(question id) → { list:
 * [{ id, name }], of(row) → id | null } | null, hide(question id) → words to leave out }. figureOf() also takes
 * sources(score), for a page that draws many figures of the same answers: the sources, worked out once; and right(id) → the
 * right answers that are known on the page (rightsOf() in js/survey/rights.js), else what the figure and the survey say.
 */
export function sourcesOf(form, ctx = {}, score = "") {
  const words = ctx.words || {}, rows = ctx.rows || [], out = [], quiz = !!(form.quiz && form.quiz.on);
  questions(form).forEach((q, i) => {
    const base = { id: q.id, key: q.id, no: i + 1, title: clean(q.title), row: "" }, src = { id: q.id, no: i + 1, type: q.type, title: base.title, what: "", rows: null };
    const add = (vars, x = {}) => out.push({ ...src, ...x, vars });
    if (q.type === "radio" || q.type === "dropdown") add([choice(base, optionList(q.options, q.other, words), score, a => a[q.id])]);
    else if (q.type === "checkbox") {
      const opts = optionList(q.options, q.other, words), find = indexIn(opts);
      add([{ ...base, type: "multi", opts, at: r => (Array.isArray(r.answers[q.id]) ? r.answers[q.id].map(find).filter(k => k >= 0) : null) }]);
    } else if (q.type === "scale") add([numbers(base, q.lo, q.hi, [q.loLabel, q.hiLabel], a => a[q.id])]);
    else if (q.type === "rating") add([numbers(base, 1, q.hi, ["", ""], a => a[q.id])]);
    else if (q.type === "grid" || q.type === "checkgrid") {
      const opts = optionList(q.cols, false, words), find = indexIn(opts), label = new Map((q.resRows || []).filter(r => clean(r.label)).map(r => [r.id, clean(r.label)]));
      const order = q.resRows ? q.resRows.map(r => q.rows.find(x => x.id === r.id)).filter(Boolean) : q.rows;
      const vars = order.map(r => {
        const own1 = { ...base, id: `${q.id}.${r.id}`, row: label.get(r.id) || clean(r.label) || "—", asked: clean(r.label), grid: true, hard: true };
        return q.type === "grid" ? choice(own1, opts, score, a => (isObj(a[q.id]) ? a[q.id][r.id] : null))
          : { ...own1, hard: false, type: "multi", opts, at: x => { const v = isObj(x.answers[q.id]) ? x.answers[q.id][r.id] : null; return Array.isArray(v) ? v.map(find).filter(k => k >= 0) : null; } };
      });
      add(vars, { rows: vars.map(v => ({ id: v.id, label: v.row })) });
    } else if (isNumeric(q)) {
      const v = q.valid || {}, both = Number.isFinite(v.min) && Number.isFinite(v.max);
      add([{ ...base, type: "num", unit: "", range: both ? [v.min, v.max] : null, hard: true, at: r => (r.answers[q.id] == null ? null : toNumber(r.answers[q.id])) }]);
    } else if (q.type === "time") add([{ ...base, type: "num", unit: q.duration ? "time" : "clock", range: null, hard: true, at: r => (r.answers[q.id] == null ? null : minutes(r.answers[q.id])) }]);
    else if (q.type === "date") {
      // The days that were answered; many of them: the months
      const day = v => String(v).split("T")[0], month = v => day(v).split("-").slice(0, -1).join("-"), all = rows.map(r => r.answers[q.id]).filter(Boolean);
      const cut = new Set(all.map(day)).size > 12 ? month : day, opts = [...new Set(all.map(cut))].sort().slice(0, 40).map(d => ({ id: d, label: d.replace(/-0?/g, "/").replace(/^0/, "") + (cut === month && !q.year ? "/–" : "") }));
      add([{ ...base, type: "cat", opts, pts: null, at: r => (r.answers[q.id] == null ? null : orNull(opts.findIndex(o => o.id === cut(r.answers[q.id])))) }]);
    } else if (isTextual(q)) {
      // The words that two people or more wrote. full: also those of one person, which a cloud can show (rareIn)
      const text = r => (r.answers[q.id] == null ? null : String(r.answers[q.id])), brief = q.type === "short", how = counting(brief), lang = ctx.lang || "ja", out = ctx.hide ? ctx.hide(q.id) : [], off = among(out);
      const used = keywords(rows.map(text).filter(Boolean), lang, { top: WORDS_MAX + out.length, ...how }).filter(x => !off(x)), said = new Map(), keysIn = s => { if (!said.has(s)) said.set(s, wordsOf(s, lang, how)); return said.get(s); };
      const some = list => {
        const at = new Map(list.map((x, k) => [x.k || x.w.toLowerCase(), k]));
        return { ...base, type: "multi", opts: list.map(x => ({ id: x.w.toLowerCase(), label: x.w })), text: true, brief, at: r => { const s = text(r); return s == null ? null : keysIn(s).map(k => at.get(k)).filter(k => k != null); } };
      };
      add([{ ...some(used.filter(x => x.n > 1).slice(0, WORDS_MAX)), full: some(used.slice(0, WORDS_MAX)) }], { what: "words" });
      const c = ctx.cats && ctx.cats(q.id);
      if (c && c.list.length) {
        const list = [...c.list.map(x => ({ id: x.id, label: clean(x.name) || words.unnamed || "—" })), { id: "~", label: words.other || "~", other: true }];
        add([{ ...base, id: q.id + "#", type: "cat", opts: list, pts: null, at: r => { if (text(r) == null) return null; const id = c.of(r); return id == null ? list.length - 1 : orNull(list.findIndex(o => o.id === id)); } }], { id: q.id + "#", what: "cats" });
      }
    }
  });
  const keyed = questions(form).map((q, i) => ({ q, no: i + 1 })).filter(x => x.q.key && x.q.key.answer != null);
  if (quiz && keyed.length) {
    const top = sum(keyed.map(({ q }) => (q.key.points == null ? 1 : q.key.points))), yes = [{ id: "1", label: words.right || "1" }, { id: "0", label: words.wrong || "0" }];
    out.push({ id: "$right", no: 0, type: "", title: words.rightRate || "", what: "right", rows: keyed.map(({ q, no }) => ({ id: "$right." + q.id, label: `Q${no}` })),
      vars: keyed.map(({ q, no }) => ({ id: "$right." + q.id, key: "$right", no, title: clean(q.title), row: `Q${no} ${clean(q.title)}`.trim(), grid: true, type: "yes", opts: yes, at: r => (r.answers[q.id] == null ? (isWhole(r.answers) ? false : null) : isRight(q, r.answers[q.id])) })) });
    out.push({ id: "$score", no: 0, type: "", title: words.score || "", what: "score", rows: null,
      vars: [{ id: "$score", key: "$score", no: 0, title: words.score || "", row: "", type: "num", unit: "", range: [0, top], hard: true, at: r => { const s = isWhole(r.answers) ? scoreOf(form, r.answers) : null; return s ? s.got : null; } }] });
  }
  return out;
}

/** What figureOf() and the others take as ctx, for a page that draws many figures of the same answers: the sources are worked
 *  out once. more: lang, words, cats, hide, right. */
export function ctxOf(form, rows, more = {}) {
  const memo = new Map(), ctx = { rows, ...more };
  ctx.sources = (score = "") => { if (!memo.has(score)) memo.set(score, sourcesOf(form, ctx, score)); return memo.get(score); };
  return ctx;
}

const isNum = v => v.type === "num" || (v.type === "ord" && !!v.pts);
/** Do two variables have the same answers to choose from, or the same scale? */
export function alike(a, b) {
  if (a.type !== b.type) return false;
  if (a.type === "yes") return true;
  if (a.type === "num") return a.unit === b.unit && JSON.stringify(a.range) === JSON.stringify(b.range);
  return a.opts.length === b.opts.length && a.opts.every((o, i) => same(o.label) === same(b.opts[i].label) && !!o.other === !!b.opts[i].other);
}
const inOneSet = vs => vs.every(v => alike(v, vs[0]));
/** Can this source make groups? One variable with answers to choose from, or a number to cut. */
const groupable = src => src.vars.length === 1 && !src.vars[0].text;

/** The variable with this id: a source's, a row's, or "q5=o1", whether an option was chosen. */
function variable(sources, id, words = {}) {
  for (const s of sources) {
    if (s.id === id && s.vars.length === 1) return s.vars[0];
    const v = s.vars.find(x => x.id === id);
    if (v) return v;
  }
  const [q, o] = String(id).split("="), v = o == null ? null : variable(sources, q, words), k = v && v.type === "multi" ? v.opts.findIndex(x => x.id === o) : -1;
  if (k < 0) return null;
  return { ...v, id, type: "yes", row: v.opts[k].label, chosen: true, opts: [{ id: "1", label: words.yes || "1" }, { id: "0", label: words.no || "0" }], at: r => { const a = v.at(r); return a == null ? null : a.includes(k); } };
}
const drawn = (sources, of) => of.flatMap(id => { const s = sources.find(x => x.id === id); if (s) return s.vars; const v = variable(sources, id); return v ? [v] : []; });

/** What can make the groups of a figure: [{ id, no, title, row, type, vars … }], options of checkbox questions too. */
export function groupings(sources, of, words = {}) {
  const taken = new Set(drawn(sources, of).map(v => v.id));
  return sources.filter(s => s.what !== "words" && s.id !== "$right").flatMap(s => s.vars.flatMap(v => {
    if (taken.has(v.id)) return [];
    if (v.type !== "multi") return [{ id: v.id, no: s.no, title: s.title, row: v.row, src: s.id, what: s.what, v }];
    if (v.grid) return [];
    return [{ id: v.id, no: s.no, title: s.title, row: "", src: s.id, what: "", v }, ...v.opts.map(o => ({ id: `${v.id}=${o.id}`, no: s.no, title: s.title, row: o.label, src: s.id, what: "option", v: variable(sources, `${v.id}=${o.id}`, words) }))];
  }));
}

/**
 * What a figure becomes when the teacher takes in another question, or lets one go: { of, by }. Questions of one kind
 * stand side by side; two numbers are set against each other; an answer to choose from makes the groups for the rest.
 */
export function pick(sources, { of, by }, id, on) {
  const src = x => sources.find(s => s.id === x) || sources.find(s => s.vars.some(v => v.id === x));
  if (!on) {
    if (by === id || by.startsWith(id + "=") || by.startsWith(id + ".")) return { of, by: "" };
    const left = of.filter(x => x !== id && !x.startsWith(id + "."));
    return left.length || !by || by.includes("=") ? { of: left, by: left.length ? by : "" } : { of: [by], by: "" };
  }
  const have = of.filter(x => !x.startsWith(id + ".") && !(id.startsWith(x + ".") && !x.includes("."))), now = drawn(sources, have), add = drawn(sources, [id]);
  const next = [...have, id], all = [...now, ...add], other = by === id || by.startsWith(id + "=") ? "" : by;
  if (!add.length) return { of, by };
  if (!now.length) return { of: [id], by: other };
  if (inOneSet(all)) return { of: next, by: other };
  if (all.every(v => isNum(v) && v.hard)) return { of: next, by: other };
  const alone = have.length === 1 && groupable(src(have[0])) ? have[0] : "";
  if (add.every(v => isNum(v) && v.hard) && !now.every(v => isNum(v) && v.hard)) return { of: [id], by: other || alone };
  if (groupable(src(id)) && now.every(v => isNum(v) || v.type === "multi" || v.type === "yes" || v.text) && !(add[0].type === "multi" && now.every(v => v.type === "cat" || v.type === "ord") && !now.every(v => v.hard))) return { of: have, by: id };
  if (other && groupable(src(id)) && add[0].type !== "multi") return { of: have, by: id };
  return { of: [id], by: alone && alone !== id ? alone : other };
}

// ---------------------------------------------------------------- the kinds that fit

/** The kinds of figure for these variables, the usual one first. grouped: there is a group to compare (levels: how many).
 *  Where right answers are known, there is one more: "rate" (figureOf). */
export function kindsFor(vars, grouped = false, levels = 2) {
  if (!vars.length) return [];
  const v = vars[0], m = vars.length, one = m === 1, n = v.opts ? v.opts.filter(o => !o.other).length : 0, colours = n <= SERIES || v.type === "ord", side = levels <= SERIES;
  const some = (...list) => list.filter(Boolean);
  if (!inOneSet(vars)) return !vars.every(isNum) ? [] : m === 2 ? some("scatter", "box", "mean", "pair") : ["corr"];
  if (v.type === "yes") return grouped ? some(side && "bar", side && "column", "heat") : ["bar", "column"];
  if (v.type === "multi") {
    if (!one) return some("heat", m <= SERIES && !grouped && "bar");
    return grouped ? some(side && "bar", side && "column", "heat") : some(v.text && "cloud", "bar", "column");
  }
  if (v.type === "cat") {
    if (one) return grouped ? some(colours && "stack", side && "bar", side && "column", "heat") : some("bar", "column", n <= SERIES && "donut", colours && "stack");
    return grouped ? some(colours && "stack", "heat") : some(colours && "stack", "heat", m <= SERIES && "bar");
  }
  if (v.type === "ord") {
    if (one) return grouped ? some("stack", "box", "mean", "violin", "likert", side && "bar", side && "column", "dots", "heat")
      : some(v.worded ? "bar" : "column", v.worded ? "column" : "bar", n <= SERIES && "donut", "stack", "likert", "dots", "box", "mean");
    const apart = !v.grid && m === 2, main = v.two ? ["likert", "stack"] : ["stack", "likert"];
    if (grouped) return some("mean", ...main, "box", apart && "pair", m === 2 && "scatter", "heat", m > 2 && "corr");
    return some(apart && "pair", ...main, "mean", "box", !apart && m <= 8 && "pair", m === 2 && "scatter", "heat", m > 2 && "corr");
  }
  if (one) return grouped ? ["box", "violin", "mean", "hist", "dots"] : ["hist", "dots", "box", "violin", "mean"];
  return some(m === 2 && "pair", "box", "violin", "mean", m === 2 && "scatter", m > 2 && "pair", m > 2 && "corr");
}
export const FAMILY = { bar: "count", column: "count", donut: "count", stack: "count", likert: "count", heat: "count", cloud: "count", rate: "count", hist: "dist", dots: "dist", box: "dist", violin: "dist", mean: "dist", pair: "pair", scatter: "xy", corr: "corr" };

/** How many words a figure of written answers has, where the teacher has not said. */
export const wordsAtFirst = kind => (kind === "cloud" ? CLOUD_TOP : WORDS_TOP);
/** Whether a cloud has the words that only one person wrote, too: as chosen, or where the question asks for a few words (何の音？). */
export const rareIn = (def, v) => (def.rare ? def.rare === "on" : !!v.brief);

/** Whether each person is drawn as a dot beside a box or a mean: as chosen, or where they do not get in each other's way. */
export function showsDots(R, def) {
  const own = R.cells.flat().filter(c => c.n);
  return def.dots === "on" || (def.dots === "" && !R.several && own.reduce((a, c) => a + c.n, 0) / (own.length || 1) <= 45);
}

// ---------------------------------------------------------------- definitions

export const newFigId = taken => { for (let i = 1; ; i++) if (!taken.has("g" + i)) return "g" + i; };
const VALUES = {
  cut: ["", "half", "third"], kind: ["", ...KINDS], unit: ["p", "n"], sort: ["", "form", "desc", "asc"], stat: ["mean", "med", "none"], err: ["sd", "se", "ci", "none"],
  shape: ["dot", "bar"], dots: ["", "on", "off"], rare: ["", "on", "off"], score: ["", "up", "down", "off"], flip: ["", "h", "v"], size: ["m", "l", "xl"], ratio: ["", "16:9", "4:3", "1:1"], color: ["", "1", "2", "3", "4", "5", "6", "mono"],
};
const FLAGS = { join: false, fit: true, share: false, test: false };
const KEY = /^\$?[a-z0-9]{1,8}(?:\.[a-z0-9]{1,8})?#?(?:=.{1,60})?$/u;
const keys = v => [...new Set((Array.isArray(v) ? v : []).filter(k => typeof k === "string" && KEY.test(k)))].slice(0, FIG_LIMITS.keys);
const finite = v => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A figure as this survey can draw it, or null: none of its questions is here. */
export function cleanFig(form, raw, ctx = {}) {
  if (!isObj(raw) || !Array.isArray(raw.of)) return null;
  const sources = sourcesOf(form, { words: ctx.words }), here = id => typeof id === "string" && (sources.some(s => s.id === id) || !!variable(sources, id) || (/^[a-z0-9]{1,8}#$/.test(id) && sources.some(s => s.id === id.slice(0, -1) && s.what === "words")));
  const of = [...new Set(raw.of)].filter(id => here(id) && !id.includes("=")).slice(0, FIG_LIMITS.of);
  if (raw.of.length && !of.length) return null;
  const out = { id: typeof raw.id === "string" && /^[a-z0-9]{1,8}$/.test(raw.id) ? raw.id : "g1", of, by: here(raw.by) && !of.includes(raw.by) ? raw.by : "" };
  for (const [k, list] of Object.entries(VALUES)) out[k] = list.includes(raw[k]) ? raw[k] : list[0];
  for (const [k, on] of Object.entries(FLAGS)) out[k] = typeof raw[k] === "boolean" ? raw[k] : on;
  out.top = Math.max(0, Math.min(FIG_LIMITS.top, Math.round(finite(raw.top) || 0)));
  out.bins = Math.max(0, finite(raw.bins) || 0);
  out.line = finite(raw.line);
  out.where = (Array.isArray(raw.where) ? raw.where : []).filter(w => isObj(w) && here(w.v)).slice(0, FIG_LIMITS.where).map(w => (Array.isArray(w.in) ? { v: w.v, in: w.in.filter(x => typeof x === "string").slice(0, 60) } : { v: w.v, lo: finite(w.lo), hi: finite(w.hi) }));
  out.names = {};
  if (isObj(raw.names)) for (const k of keys(Object.keys(raw.names))) { const s = typeof raw.names[k] === "string" ? cleanLine(clean(raw.names[k]), FIG_LIMITS.name) : ""; if (s) out.names[k] = s; }
  for (const k of ["hide", "order", "mark"]) out[k] = keys(raw[k]);
  for (const [k, max] of [["title", FIG_LIMITS.title], ["xName", FIG_LIMITS.axis], ["yName", FIG_LIMITS.axis]]) out[k] = cleanLine(clean(raw[k]), max);
  out.note = cleanBlock(clean(raw.note), FIG_LIMITS.note);
  out.right = raw.right === true;
  out.stimulus = {};
  if (isObj(raw.stimulus)) {
    const said = playedIn(form);
    for (const [id, s] of Object.entries(raw.stimulus)) {
      const text = typeof s === "string" ? cleanStimulus(clean(s)) : null;
      if (text != null && said.has(id) && (text || said.get(id))) out.stimulus[id] = text;
    }
  }
  const p = isObj(raw.parts) ? raw.parts : {};
  out.parts = { title: p.title !== false, stimulus: p.stimulus !== false, note: p.note !== false, values: p.values !== false };
  return out;
}

/** The figures of a page as they are stored, checked: without those whose questions are gone, each with an id of its own. */
export function readFigs(form, list, ctx = {}, most = Infinity) {
  const defs = [];
  for (const d of Array.isArray(list) ? list : []) {
    const c = cleanFig(form, d, ctx);
    if (!c || defs.length >= most) continue;
    if (defs.some(x => x.id === c.id)) c.id = newFigId(new Set(defs.map(x => x.id)));
    defs.push(c);
  }
  return defs;
}

// ---- what was played

/** Everything that can have a note of what was played: Map of a question's id, or "q6.r1" for a row of a grid, → the text
 *  that it has in the questionnaire, or "". */
export const playedIn = form => new Map(questions(form).flatMap(q => [[q.id, q.stimulus || ""], ...(q.rows || []).map(r => [`${q.id}.${r.id}`, r.stimulus || ""])]));
/** What was played, as a figure says it: [{ id, v (the row it belongs to; null: the question), text }], in the order of the
 *  figure (vars: R.vars). With `all`, also what has no text yet. */
export function playedOf(form, def, vars, { all = false } = {}) {
  const said = playedIn(form), out = [], seen = new Set();
  const add = (id, v) => { const text = own(def.stimulus, id) ? def.stimulus[id] : said.get(id) || ""; if (text || all) out.push({ id, v, text }); };
  for (const v of vars) {
    if (!said.has(v.key)) continue;                         // the points of a quiz
    if (!seen.has(v.key)) add(v.key, null);
    seen.add(v.key);
    if (v.grid && said.has(v.id)) add(v.id, v);
  }
  return out;
}

/** What is known now of every question and row: Map of its id → { text, right }. text: what was played, as the first figure with
 *  words of its own says it, else the questionnaire; right: the answers that the teacher has marked as the right ones in the
 *  figure of this question, and of a row those that are known, from wherever (known: as in ctx.right). A quiz has its own. */
export function notesNow(form, defs, known = null) {
  const all = known ? null : rightsOf(form, { figs: defs }), quiz = !!(form.quiz && form.quiz.on), keyed = new Set(questions(form).filter(q => quiz && q.key && q.key.answer != null).map(q => q.id));
  const out = new Map([...playedIn(form)].map(([id, text]) => [id, { text, right: id.includes(".") && !keyed.has(id.split(".")[0]) ? (known ? known(id) : all.get(id)) || [] : [] }]));
  for (const d of [...defs].reverse()) {
    for (const [id, text] of Object.entries(d.stimulus)) if (out.has(id)) out.get(id).text = text;
    const [id] = d.of;
    if (d.right && d.of.length === 1 && out.has(id) && !rightOf(form, id).length) out.get(id).right = d.mark.filter(k => k.startsWith(id + "=")).map(k => k.slice(id.length + 1));
  }
  return out;
}
/** Is this question, or this row of a grid, drawn in the figure? */
export const drawnIn = (def, id) => def.of.some(o => o === id || o.split(/[.#]/)[0] === id || id.startsWith(o + "."));
/** A figure with notes for its questions, list: [{ id, stimulus, answer: [option id, …] }] (either may be left out): what was
 *  played, and the right answer, [] for none: of a question in the figure of it alone, of a row wherever it is drawn. Where
 *  nothing changes, the figure itself. */
export function withNotes(form, def, list, ctx = {}) {
  const said = playedIn(form), stimulus = { ...def.stimulus };
  let { mark, right } = def;
  for (const { id, stimulus: text, answer } of list) {
    if (!drawnIn(def, id)) continue;
    if (text != null) { if (text === said.get(id)) delete stimulus[id]; else stimulus[id] = text; }
    if (answer && id.includes(".")) { mark = [...mark.filter(k => !k.startsWith(id + "=")), ...(answer.length ? answer : [NONE]).map(o => `${id}=${o}`)]; right = true; continue; }
    if (!answer || def.of.length !== 1 || def.of[0] !== id || rightOf(form, id).length) continue;
    const others = mark.filter(k => !k.startsWith(id + "="));
    if (answer.length) { mark = [...others, ...answer.map(o => `${id}=${o}`)]; right = true; } else if (right) { mark = others; right = false; }
  }
  const next = cleanFig(form, { ...def, stimulus, mark, right }, ctx), is = d => JSON.stringify([Object.entries(d.stimulus).sort(), d.mark, d.right]);
  return is(next) === is(def) ? def : next;
}

/** The figures of the last handout that asked the same: without what the teacher wrote about those answers, and without
 *  names given to words that students wrote. */
export const figForKeeping = (form, def) => {
  const text = new Set(questions(form).filter(isTextual).map(q => q.id)), ok = k => !text.has(k.split(/[=.#]/)[0]) || !k.includes("=");
  return { ...def, note: "", names: Object.fromEntries(Object.entries(def.names).filter(([k]) => ok(k))), hide: def.hide.filter(ok), order: def.order.filter(ok), mark: def.mark.filter(ok), where: def.where.filter(w => !text.has(w.v.split(/[=.#]/)[0])) };
};
/** The questions a figure uses. */
export const usedBy = def => [...new Set([...def.of, def.by, ...def.where.map(w => w.v)].filter(Boolean).map(id => id.split(/[=.#]/)[0]))];

// ---------------------------------------------------------------- the numbers

/** The answers as a figure shows them: with the teacher's names, those of one name put together, without the hidden ones,
 *  in the teacher's order. → { list: [{ id, key, label, other, c, pt, all }], to: [option index → place, −1 hidden] } */
function shownOptions(v, def) {
  const list = [], to = v.opts.map(() => -1), byName = new Map();
  v.opts.forEach((o, i) => {
    const key = `${v.key}${v.id.endsWith("#") ? "#" : ""}=${o.id}`;
    if (def.hide.includes(key)) return;
    const label = def.names[key] || o.label, name = same(label) || key;
    let x = byName.get(name);
    if (!x) { x = { id: o.id, key, label, other: !!o.other, c: i, pt: v.pts && !o.other ? v.pts[i] : null, all: [] }; byName.set(name, x); list.push(x); }
    x.all.push(i);
  });
  const place = k => { const i = def.order.indexOf(k); return i < 0 ? 1e6 : i; };
  list.sort((a, b) => place(a.key) - place(b.key) || a.c - b.c);
  list.forEach((x, k) => x.all.forEach(i => { to[i] = k; }));
  return { list, to };
}
const shownVars = (vars, def) => {
  const place = v => { const i = def.order.indexOf(v.id); return i < 0 ? 1e6 : i; };
  return vars.map((v, i) => ({ v, i })).filter(x => !def.hide.includes(x.v.id)).sort((a, b) => place(a.v) - place(b.v) || a.i - b.i).map(x => x.v);
};

/** Times of day in one stretch: the day is cut where nobody's answer is, so that 23:30 stands before 0:30. */
function dayCut(values) {
  const v = [...new Set(values)].sort((a, b) => a - b);
  if (v.length < 2) return 0;
  let cut = v[0], gap = v[0] + MINUTES - v[v.length - 1];
  for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] > gap) { gap = v[i] - v[i - 1]; cut = v[i]; }
  return cut;
}
/** The numbers of these variables: (variable, row) → number or null. Times of day that share an axis share their cut. */
function reader(vars, people, def, together1) {
  const cuts = new Map(), raw = (v, r) => { const x = v.at(r); return x == null ? null : v.type === "num" ? x : def.hide.includes(`${v.key}=${(v.opts[x] || {}).id}`) || v.opts[x].other ? null : v.pts[x]; };
  const clocks = vars.filter(v => v.unit === "clock"), all = v => people.map(r => raw(v, r)).filter(x => x != null);
  const one = together1 && clocks.length ? dayCut(clocks.flatMap(all)) : null;
  for (const v of clocks) cuts.set(v.id, one == null ? dayCut(all(v)) : one);
  return (v, r) => { const x = raw(v, r); return x == null || !cuts.has(v.id) ? x : x < cuts.get(v.id) ? x + MINUTES : x; };
}

/** Where to cut a group of numbers in `parts`, so that about as many people stand in each: the first value of each part
 *  but the first. */
export function cutsFor(values, parts) {
  const v = [...values].sort((a, b) => a - b), kinds = [...new Set(v)], out = [];
  if (kinds.length <= parts) return kinds.slice(1);
  for (let p = 1; p < parts; p++) {
    const want = (v.length * p) / parts, best = kinds.slice(1).filter(x => !out.length || x > out[out.length - 1]).map(x => ({ x, off: Math.abs(v.filter(y => y < x).length - want) })).sort((a, b) => a.off - b.off || a.x - b.x)[0];
    if (best) out.push(best.x);
  }
  return out;
}

/** The groups: { v, levels: [{ id, key, label, c, lo?, hi? }], of(row) → [places], over (one person in several) } */
function groupsOf(v, def, people) {
  if (v.type === "yes") {
    const { list } = shownOptions({ ...v, key: v.id }, def);
    return { v, levels: list, of: r => { const a = v.at(r); if (a == null) return null; const k = list.findIndex(l => l.all.includes(a ? 0 : 1)); return k < 0 ? null : [k]; }, over: false };
  }
  const cut = v.type === "num" ? def.cut || "half" : isNum(v) && v.opts.length > 3 ? def.cut : "";
  if (cut) {
    const read = reader([v], people, def, false), all = people.map(r => read(v, r)).filter(x => x != null), cuts = cutsFor(all, cut === "half" ? 2 : 3);
    if (cuts.length) {
      const sorted = [...all].sort((a, b) => a - b), inPart = (x, i) => (i === 0 || x >= cuts[i - 1]) && (i === cuts.length || x < cuts[i]);
      const levels = range(cuts.length + 1, i => { const own1 = sorted.filter(x => inPart(x, i)); return { id: `part${i}`, key: `${v.id}=part${i}`, c: i, lo: own1[0], hi: own1[own1.length - 1], from: i > 0, to: i < cuts.length }; }).filter(l => !def.hide.includes(l.key));
      return { v, levels: levels.map(l => ({ ...l, label: def.names[l.key] || "" })), of: r => { const x = read(v, r); if (x == null) return null; const k = levels.findIndex(l => inPart(x, l.c)); return k < 0 ? null : [k]; }, over: false, cut };
    }
  }
  const { list, to } = shownOptions(v.type === "num" ? { ...v, opts: [] } : v, def);
  return { v, levels: list, over: v.type === "multi", of: r => { const a = v.at(r); if (a == null) return null; const ks = [...new Set([].concat(a).map(i => to[i]))].filter(k => k >= 0); return ks.length ? ks : null; } };
}

/** Whose answers count. */
function fits(sources, where, words) {
  const tests = where.map(w => {
    const v = variable(sources, w.v, words);
    if (!v) return () => true;
    if (w.in) {
      if (!w.in.length || v.type === "num") return () => true;
      return r => { const a = v.at(r); return a != null && (v.type === "yes" ? w.in.includes(a ? "1" : "0") : [].concat(a).some(i => w.in.includes(v.opts[i].id))); };
    }
    if (w.lo == null && w.hi == null) return () => true;
    return r => { const a = v.at(r), x = a == null ? null : v.type === "num" ? a : v.pts ? v.pts[a] : null; return x != null && (w.lo == null || x >= w.lo) && (w.hi == null || x <= w.hi); };
  });
  return r => tests.every(f => f(r));
}

/** These questions, or rows of a grid, with the right answer in the place of the answers: was it chosen? Without those that have
 *  none. Of several ticks, just the right ones; and who chose an answer that other figures hide (わからない) was not right.
 *  answer: [{ key, label }]; played: what was played there */
function rated(form, def, vars, known, words) {
  const opts = [{ id: "1", label: words.right || "1" }, { id: "0", label: words.wrong || "0" }], said = playedIn(form);
  return vars.flatMap(v => {
    const right = !v.opts || v.text || v.type === "yes" ? [] : known(v.id).map(o => v.opts.findIndex(x => x.id === o)).filter(k => k >= 0);
    if (!right.length) return [];
    const is = a => (v.type === "multi" ? a.length === right.length && a.every(k => right.includes(k)) : right.includes(a));
    return [{ ...v, type: "yes", opts, pts: null, two: false, answer: right.map(k => ({ key: `${v.key}=${v.opts[k].id}`, label: v.opts[k].label })), played: own(def.stimulus, v.id) ? def.stimulus[v.id] : said.get(v.id) || "", at: r => { const a = v.at(r); return a == null ? null : is(a); } }];
  });
}

const ALL = { id: "", key: "", label: "", c: 0 };
/** Does the order of the answers mean something to this kind of figure? Then only the rows are put in order by value. */
const byValue = (list, value, sort) => (sort === "desc" || sort === "asc" ? list.map((x, i) => ({ x, i, v: value(x, i) })).sort((a, b) => (sort === "desc" ? b.v - a.v : a.v - b.v) || a.i - b.i).map(e => e.x) : list);

/**
 * Work a figure out. → { kind, kinds, vars, group (or null), people (rows in the figure), asked (rows that count), …}, or
 * the same with kind "" when nothing fits or is chosen yet. By family:
 *   count  cats: [{ id, key, label, other, c, pt }], bands: [{ key, label, c, v, g, n, cells: [{ k, n, p, lo, hi }] }], test
 *          kind "rate", the share of right answers to each of several questions or rows: vars are yes or no (rated()), all are
 *          the variables themselves, left: those without a right answer, which are not in the figure
 *   dist   xs, series, cells[x][series]: { …describe(), vals: [{ no, v }] }, unit, axis, test
 *   pair   xs, series, cells, folk: [{ no, s, v: [numbers] }], moves: { up, same, down } (of two), test
 *   xy     x, y (variables), series, pts: [{ no, s, x, y }], fits: [per series], test
 *   corr   xs, r[i][j]
 */
export function figureOf(form, def, rows, ctx = {}) {
  const sources = ctx.sources ? ctx.sources(def.score) : sourcesOf(form, { ...ctx, rows }, def.score), words = ctx.words || {};
  const all = drawn(sources, def.of), vars = shownVars(all, def), gv = def.by ? variable(sources, def.by, words) : null;
  const who = rows.filter(fits(sources, def.where, words)), group = gv ? groupsOf(gv, def, who) : null;
  const grouped = !!group && group.levels.length > 0, usual = kindsFor(vars, grouped, grouped ? group.levels.length : 1);
  // Several rows or questions with known right answers: how many were right. Of a grid, where these were given for its rows, first
  const known = rightsFor(form, def, ctx.right), marked = vars.length > 1 && !(grouped && group.levels.length > SERIES) ? rated(form, def, vars, known, words) : [];
  const kinds = marked.length < 2 ? usual : vars.every(v => v.grid) ? ["rate", ...usual] : [...usual, "rate"];
  const kind = kinds.includes(def.kind) ? def.kind : kinds[0] || "", R = { kind, kinds, vars, all, group: grouped ? group : null, sources, asked: who.length, of: rows.length, people: 0, test: null };
  if (!kind) return R;
  if (kind === "rate") Object.assign(R, { vars: marked, left: vars.filter(v => !marked.some(x => x.id === v.id)) });
  if (kind === "cloud" && rareIn(def, vars[0])) { const full = list => list.map(v => v.full || v); Object.assign(R, { vars: full(vars), all: full(all), rare: true }); }
  return { count: counts, dist: spreads, pair: changes, xy: pairs, corr: matrix }[FAMILY[kind]](R, def, who, form, known);
}

const levelsOf = R => (R.group ? R.group.levels : [ALL]);
const placesOf = (R, r) => (R.group ? R.group.of(r) : [0]);
const nameOf = (v, def) => def.names[v.id] || v.row || v.title;

function counts(R, def, who, form, known) {
  const v = R.vars[0], yes = v.type === "yes", multi = v.type === "multi", levels = levelsOf(R), people = new Set();
  const { list, to } = yes ? { list: R.vars.map((x, i) => ({ id: x.id, key: x.id, label: nameOf(x, def), other: false, c: i, pt: null })), to: null } : shownOptions(v, def);
  const bands = (yes ? [null] : R.vars).flatMap((x, i) => levels.map((g, j) => ({ key: [x && x.id, g.key].filter(Boolean).join("|"), label: x ? nameOf(x, def) : "", g: j, c: R.group ? g.c : i, v: i, level: g, x, n: 0, cells: list.map(() => ({ k: 0, n: 0 })) })));
  for (const r of who) {
    const at = placesOf(R, r);
    if (!at) continue;
    for (const b of bands) {
      if (!at.includes(b.g)) continue;
      if (yes) {
        let any = false;
        R.vars.forEach((x, k) => { const a = x.at(r); if (a == null) return; any = true; b.cells[k].n++; if (a) b.cells[k].k++; });
        if (any) { b.n++; people.add(r); }
        continue;
      }
      const a = b.x.at(r);
      if (a == null) continue;
      const ks = [...new Set([].concat(a).map(i => to[i]))].filter(k => k >= 0);
      if (!multi && !ks.length) continue;                    // only a hidden answer: not in the shares either
      b.n++; people.add(r);
      for (const k of ks) b.cells[k].k++;
    }
  }
  for (const b of bands) for (const c of b.cells) { if (!yes) c.n = b.n; Object.assign(c, shareOf(c.k, c.n)); }
  R.people = people.size;
  const test = R.vars.length === 1 && R.group && !R.group.over && !multi && !yes ? independence(bands.map(b => b.cells.map(c => c.k))) : null;
  // What is put in order: the answers in bars and rings, the rows in bands; Other stays at the end
  const perRow = ["stack", "likert", "heat"].includes(R.kind), auto = multi && !perRow ? "desc" : "form", sort = def.sort || auto;
  const value = c => (c.p == null ? -1 : def.unit === "n" ? c.k : c.p);
  let order = list.map((_, k) => k), rowsIn = bands;
  if (!perRow) order = [...byValue(order.filter(k => !list[k].other), k => Math.max(...bands.map(b => value(b.cells[k]))) + 1e-6 * sum(bands.map(b => value(b.cells[k]))), sort), ...order.filter(k => list[k].other)];
  else if (R.vars.length > 1 && !yes) {
    const pts = list.map((c, i) => (c.pt == null ? i : c.pt)), score = i => { const own1 = bands.filter(b => b.v === i), n = sum(own1.map(b => b.n)); return n ? sum(own1.map(b => sum(b.cells.map((c, k) => c.k * pts[k])))) / n : -1; };
    rowsIn = byValue(R.vars.map((_, i) => i), score, sort).flatMap(i => bands.filter(b => b.v === i));
  } else if (R.group && !yes) rowsIn = bands;
  const top = R.kind === "rate" ? 0 : def.top || (v.text ? wordsAtFirst(R.kind) : 0);
  if (top && !perRow) order = order.slice(0, top);
  if (R.vars.length === 1) R.right = rightIn(form, def, v, known);
  // Answers, but nothing to show of them: no word that two people wrote, or every option hidden
  if (!order.length) return { ...R, people: 0, answered: people.size, cats: [], bands: [], multi, yes, middle: null };
  return { ...R, cats: order.map(k => list[k]), bands: rowsIn.map(b => ({ ...b, cells: order.map(k => b.cells[k]) })), multi, yes, test, middle: middleOf(list, order, v) };
}
/** Where the two sides of an ordered set of answers meet: { from, to } counted in places; one middle answer or none. */
function middleOf(list, order, v) {
  if (v.type !== "ord") return null;
  const pts = order.map(k => list[k].pt).filter(p => p != null).sort((a, b) => a - b), all = [...v.pts].sort((a, b) => a - b), mid = (all[0] + all[all.length - 1]) / 2;
  return pts.length ? mid : null;
}

function spreads(R, def, who) {
  const several = R.vars.length > 1, levels = levelsOf(R), read = reader(R.vars, who, def, true), people = new Set();
  const xs = several ? R.vars.map((v, i) => ({ id: v.id, key: v.id, label: nameOf(v, def), c: i, v })) : R.group ? levels : [{ ...ALL, label: "" }], series = several ? levels : [ALL];
  const vals = xs.map(() => series.map(() => []));
  for (const r of who) {
    const at = placesOf(R, r);
    if (!at) continue;
    R.vars.forEach((v, i) => {
      const x = read(v, r);
      if (x == null) return;
      people.add(r);
      for (const g of at) (several ? vals[i][g] : vals[R.group ? g : 0][0]).push({ no: r.no || 0, v: x });
    });
  }
  let cells = vals.map(l => l.map(list => ({ ...describe(list.map(x => x.v)), vals: list }))), order = xs.map((_, i) => i);
  const by = def.sort || "form", main = c => (c.mean == null ? -Infinity : c.mean);
  order = byValue(order, i => Math.max(...cells[i].map(main)), by);
  const test = several ? (R.vars.length === 2 && !R.group ? { kind: "same", ...samePeople(...both(R.vars, who, read)) } : null)
    : R.group && !R.group.over ? (levels.length === 2 ? { kind: "two", ...twoGroups(cells[0][0].vals.map(x => x.v), cells[1][0].vals.map(x => x.v)) } : { kind: "many", ...manyGroups(cells.map(l => l[0].vals.map(x => x.v))) }) : null;
  cells = order.map(i => cells[i]);
  return { ...R, xs: order.map(i => xs[i]), series, cells, people: people.size, several, test: test && test.p != null ? test : null, axis: axisFor(R.vars, cells.flat().flatMap(c => c.vals.map(x => x.v))) };
}
const both = (vars, who, read) => { const got = who.map(r => vars.map(v => read(v, r))).filter(l => l.every(x => x != null)); return vars.map((_, i) => got.map(l => l[i])); };

/** What the axis of these numbers is: { unit, whole (only whole numbers), scale ([lo, hi] of a question's scale), ends } */
function axisFor(vars, values) {
  const v = vars[0], scale = v.type === "ord" && vars.every(x => alike(x, v)) ? [Math.min(...v.pts), Math.max(...v.pts)] : null;
  const ends = scale && (v.ends && v.ends.some(Boolean) && vars.every(x => (x.ends || []).join() === v.ends.join()) ? v.ends : v.worded ? [Math.min, Math.max].map(f => v.opts[v.pts.indexOf(f(...v.pts))].label) : null);
  return { unit: v.unit || "", whole: values.every(Number.isInteger), scale, ends, range: v.type === "num" ? v.range : null };
}

function changes(R, def, who) {
  const levels = levelsOf(R), read = reader(R.vars, who, def, true), folk = [];
  for (const r of who) {
    const at = placesOf(R, r), v = R.vars.map(x => read(x, r));
    if (at && v.every(x => x != null)) for (const s of at) folk.push({ no: r.no || 0, s, v });
  }
  const xs = R.vars.map((v, i) => ({ id: v.id, key: v.id, label: nameOf(v, def), c: i, v })), cells = xs.map((_, i) => levels.map((__, s) => ({ ...describe(folk.filter(p => p.s === s).map(p => p.v[i])), vals: folk.filter(p => p.s === s).map(p => ({ no: p.no, v: p.v[i] })) })));
  const last = xs.length - 1, step = p => p.v[last] - p.v[0], test = levels.length === 1 && xs.length === 2 ? samePeople(folk.map(p => p.v[0]), folk.map(p => p.v[1])) : null;
  return { ...R, xs, series: levels, cells, folk, people: new Set(folk.map(p => p.no)).size || folk.length, moves: { up: folk.filter(p => step(p) > 0).length, same: folk.filter(p => step(p) === 0).length, down: folk.filter(p => step(p) < 0).length },
    test: test && { kind: "same", ...test }, axis: axisFor(R.vars, folk.flatMap(p => p.v)) };
}

function pairs(R, def, who) {
  const levels = levelsOf(R), read = reader(R.vars, who, def, false), pts = [], [x, y] = R.vars;
  for (const r of who) {
    const at = placesOf(R, r), a = read(x, r), b = read(y, r);
    if (at && a != null && b != null) for (const s of at) pts.push({ no: r.no || 0, s, x: a, y: b });
  }
  const fitOf = list => together(list.map(p => p.x), list.map(p => p.y)), first = [...new Map(pts.map(p => [p.no || p, p])).values()];
  return { ...R, x: { label: nameOf(x, def), v: x, axis: axisFor([x], pts.map(p => p.x)) }, y: { label: nameOf(y, def), v: y, axis: axisFor([y], pts.map(p => p.y)) },
    series: levels, pts, people: first.length, fits: levels.map((_, s) => fitOf(pts.filter(p => p.s === s))), test: withKind("r", fitOf(first)) };
}
const withKind = (kind, t) => (t ? { kind, ...t } : null);

function matrix(R, def, who) {
  const read = reader(R.vars, who, def, false), xs = R.vars.map((v, i) => ({ id: v.id, key: v.id, label: nameOf(v, def), c: i, v })), at = who.map(r => R.vars.map(v => read(v, r)));
  const r = xs.map((_, i) => xs.map((__, j) => { const got = at.filter(l => l[i] != null && l[j] != null); return i === j ? null : together(got.map(l => l[i]), got.map(l => l[j])); }));
  return { ...R, group: null, xs, r, people: at.filter(l => l.filter(x => x != null).length > 1).length };
}

// ---------------------------------------------------------------- the items of a figure

/**
 * What the teacher can give another name, hide, put in order and make to stand out, in the order it has now:
 * [{ what: "vars" | "answers" | "groups", items: [{ keys, label | v (a variable) | level }] }]. keys: those of
 * names, hide, order and mark; an answer has one for each question that stands side by side with the others.
 */
export function itemsOf(form, def, rows, ctx = {}) {
  const R = figureOf(form, { ...def, names: {}, hide: [], mark: [], top: 0 }, rows, ctx), out = [], vs = R.all, v = vs[0];
  const place = ks => { const i = def.order.findIndex(k => ks.includes(k)); return i < 0 ? 1e6 : i; };
  const add = (what, items) => { if (items.length > 1) out.push({ what, items: items.map((x, i) => ({ x, i })).sort((a, b) => place(a.x.keys) - place(b.x.keys) || a.i - b.i).map(e => e.x) }); };
  if (!v) return out;
  add("vars", vs.length > 1 ? vs.map(x => ({ keys: [x.id], v: x })) : []);
  if (v.opts && v.type !== "yes" && inOneSet(vs)) add("answers", v.opts.map((o, i) => ({ keys: [...new Set(vs.map(x => `${x.key}${x.id.endsWith("#") ? "#" : ""}=${x.opts[i].id}`))], label: o.label })));
  if (R.group) add("groups", R.group.levels.map(l => ({ keys: [l.key], level: l })));
  return out;
}
/** The new `order` when the item at place `at` goes one up (-1) or down (1). */
export function moved(def, items, at, by) {
  const list = items.map(x => x.keys), to = at + by;
  if (!list[at] || !list[to]) return def.order;
  [list[at], list[to]] = [list[to], list[at]];
  const own1 = new Set(list.flat());
  return [...def.order.filter(k => !own1.has(k)), ...list.flat()];
}
/** The groups and the answers change places: { of, by }, or null where only one of them can be drawn. */
export function swapped(sources, def) {
  const s = def.of.length === 1 && def.by && !def.by.includes("=") ? sources.find(x => x.id === def.of[0]) : null, b = s && variable(sources, def.by);
  return s && groupable(s) && b && !b.text ? { of: [def.by], by: def.of[0] } : null;
}

// ---------------------------------------------------------------- figures to start with

const BEFORE = /前|まえ|はじめ|最初|before|\bpre\b|first/i, AFTER = /後|あと|おわり|最後|after|\bpost\b|last/i;
const bigrams = s => { const t = same(s); return new Set(range(Math.max(0, t.length - 1), i => t.slice(i, i + 2))); };
const near = (a, b) => { const x = bigrams(a), y = bigrams(b), both1 = [...x].filter(k => y.has(k)).length; return both1 / Math.max(1, x.size + y.size - both1); };

/**
 * Figures that suit this survey: [{ of, by, kind, mark? }], at most `most`. They follow from its questions alone, never
 * from how the answers turned out (the ones with the largest difference would not be a fair choice). One of each kind
 * comes first, so that the teacher sees what there is. In a quiz: the points and the share of right answers first, and
 * the right answer picked out in the figure of a question.
 */
export function suggestions(form, ctx = {}, most = 10) {
  const list = ctx.sources ? ctx.sources("") : sourcesOf(form, ctx), out = [], add = (of, by, kind, mark = []) => out.push({ of, by, kind, ...(mark.length ? { mark } : {}) });
  const first = s => s.vars[0], few = s => first(s).opts.filter(o => !o.other).length, usual = s => kindsFor(s.vars)[0];
  const single = list.filter(s => s.vars.length === 1 && !s.what), scales = single.filter(s => first(s).type === "ord" && first(s).hard), nums = single.filter(s => first(s).type === "num");
  const choices = single.filter(s => !first(s).hard && first(s).type !== "multi" && !rightOf(form, s.id).length), who = choices.find(s => few(s) > 1 && few(s) < 6), grids = list.filter(s => s.type === "grid");
  if (list.some(s => s.what === "score")) {
    add(["$score"], "", "hist");
    add(["$right"], "", "bar");
    if (who) add(["$score"], who.id, "box");
    if (scales[0] || nums[0]) add([(scales[0] || nums[0]).id, "$score"], "", "scatter");
  }
  // The same question before and after
  const paired = new Set();
  for (const [i, a] of scales.entries()) for (const b of scales.slice(i + 1)) {
    if (paired.has(a.id) || paired.has(b.id) || !alike(first(a), first(b)) || near(a.title, b.title) <= 0.45 || !BEFORE.test(a.title) || !AFTER.test(b.title)) continue;
    add([a.id, b.id], "", "pair");
    paired.add(a.id).add(b.id);
  }
  const known = ctx.right || (m => id => m.get(id))(rightsOf(form)), rate = s => s.vars.filter(v => (known(v.id) || []).length).length > 1;
  for (const s of grids) { if (rate(s)) add([s.id], "", "rate"); add([s.id], "", usual(s)); }
  // Scales that go together, side by side
  const sets = new Map();
  for (const s of scales) { const k = scales.findIndex(x => alike(first(x), first(s))); sets.set(k, [...(sets.get(k) || []), s.id]); }
  for (const ids of sets.values()) if (ids.length > 2) add(ids, "", "mean");
  // By who they are: the first question with a few answers makes the groups
  if (who) {
    const last = [...scales, ...(scales.length ? [] : nums)].pop(), other = choices.find(s => s !== who && few(s) <= SERIES);
    if (last) add([last.id], who.id, first(last).type === "ord" && first(last).pts.length < 6 ? "mean" : "box");
    if (other) add([other.id], who.id, "stack");
  }
  for (const s of list) if (s.what === "cats") add([s.id], "", "bar");
  for (const s of single) if (rightOf(form, s.id).length) add([s.id], "", "bar", rightOf(form, s.id));
    else if (first(s).type !== "num" && !paired.has(s.id)) add([s.id], "", !first(s).hard && first(s).type !== "multi" && few(s) < 4 ? "donut" : usual(s));
  for (const s of list) if (s.what === "words") add([s.id], "", "cloud");
  for (const s of nums) add([s.id], "", "hist");
  if (nums.length > 1) add([nums[0].id, nums[1].id], "", "scatter");
  for (const s of list) if (s.type === "checkgrid") { if (rate(s)) add([s.id], "", "rate"); add([s.id], "", "heat"); }
  // A short survey: the same answers in other ways
  if (out.length < 4 && out[0]) { const s = list.find(x => x.id === out[0].of[0]); if (s) for (const k of kindsFor(s.vars).slice(0, 5)) add([s.id], "", k); }
  const seen = new Set(), times = new Map();
  return out.filter(x => { const k = JSON.stringify(x); return seen.has(k) ? false : seen.add(k); })
    .map((x, i) => { const n = times.get(x.kind) || 0; times.set(x.kind, n + 1); return { x, i, n }; })
    .sort((a, b) => a.n - b.n || a.i - b.i).map(e => e.x).slice(0, most);
}

/** Does a question get a figure without the teacher's asking? Not one that students answer in their own words: these get
 *  into a picture only where the teacher has made a figure of them. */
export const drawsItself = (form, id) => questions(form).some(q => q.id === id && !isTextual(q));
/** The figure that a question without one starts with. Where another question with the same choices has a figure (of its own
 *  answers alone), it is one in the same style; else the usual kind. In a quiz the right answer is picked out. Of answers in
 *  words: the categories that the teacher has sorted them into; else their frequent words. */
export function firstFig(form, id, defs, ctx = {}) {
  const sorted = ctx.cats ? ctx.cats(id) : null;
  if (sorted && sorted.list.length) return cleanFig(form, { of: [id + "#"] }, ctx);
  const def = cleanFig(form, { of: [id], mark: rightOf(form, id) }, ctx), set = seriesOf(form).find(s => s.ids.includes(id));
  const like = set && defs.find(d => d.of.length === 1 && d.of[0] !== id && set.ids.includes(d.of[0]) && !d.by && !d.where.length);
  return like ? withStyle(form, def, styleOf(like, figureOf(form, like, ctx.rows || [], ctx).kind), ctx).def : def;
}

/** The keys of the right answers to a question of a quiz; [] where none can be pointed out among the answers. */
export function rightOf(form, id) {
  const q = form.quiz && form.quiz.on ? questions(form).find(x => x.id === id) : null, a = q && q.key && ["radio", "dropdown", "checkbox"].includes(q.type) ? q.key.answer : null;
  return a == null ? [] : [].concat(a).map(o => `${id}=${o}`);
}
/** The grid that a figure shows, and nothing else (a variable of it), where the teacher can say which answer to each row is the
 *  right one; null for other figures, and in a quiz, which has them. */
export function gridIn(form, R) {
  const v = R.all[0], q = v && v.grid && !v.key.startsWith("$") && R.all.every(x => x.key === v.key) ? questions(form).find(x => x.id === v.key) : null;
  return q && !(form.quiz && form.quiz.on && q.key && q.key.answer != null) ? v : null;
}
/** The same for a figure of one question: what the quiz says, else the answers that the teacher has marked as the right ones; for
 *  one of one row, what is known of it. */
function rightIn(form, def, v, known) {
  if (v.grid && !v.key.startsWith("$")) return known(v.id).map(o => `${v.key}=${o}`);
  const quiz = rightOf(form, v.id);
  return quiz.length || !def.right ? quiz : def.mark.filter(k => k.startsWith(v.key + "="));
}

// ---------------------------------------------------------------- questions with the same choices, figures in one style

/** What questions have in common that are answered in the same way: their type and their choices, in whichever order and
 *  width of letters, or the range of their scale. "" for the other types: written answers, and grids, which are one figure. */
function choicesOf(q) {
  if (["radio", "dropdown", "checkbox"].includes(q.type)) return JSON.stringify([q.type, !!q.other, ...q.options.map(o => same(o.label)).sort()]);
  return q.type === "scale" || q.type === "rating" ? JSON.stringify([q.type, q.type === "scale" ? q.lo : 1, q.hi]) : "";
}
/**
 * The questions that go together because they are answered in the same way (環境音クイズ: 1番 to 8番): two or more of one
 * section, whatever stands between them. by "head": they are also parted where a heading (a text item) stands.
 * → [{ ids, nos, type, section: { id, title }, head }], in the order of the questionnaire
 */
export function seriesOf(form, { by = "section" } = {}) {
  const nos = new Map(questions(form).map((q, i) => [q.id, i + 1])), out = [];
  for (const sec of namedPages(form)) {
    const sets = new Map();
    let part = 0, head = "";
    for (const it of sec.items) {
      if (it.type === "text" && clean(it.title)) { part++; head = clean(it.title); continue; }
      const how = nos.has(it.id) ? choicesOf(it) : "";
      if (!how) continue;
      const k = (by === "head" ? part + "|" : "") + how;
      if (!sets.has(k)) sets.set(k, { ids: [], nos: [], type: it.type, section: { id: sec.id, title: clean(sec.title) }, head: by === "head" ? head : "" });
      sets.get(k).ids.push(it.id);
      sets.get(k).nos.push(nos.get(it.id));
    }
    out.push(...[...sets.values()].filter(s => s.ids.length > 1));
  }
  return out;
}

/** What makes the style of a figure, for others to take over; and what only means the same where the answers are the same. */
const STYLE = ["unit", "sort", "top", "rare", "stat", "err", "shape", "dots", "join", "fit", "share", "test", "flip", "size", "ratio", "color"];
const STYLE_ALIKE = ["bins", "line", "score", "xName", "yName"];
/** The style of a figure. shown: the kind it is drawn as now, where the teacher has not chosen one (R.kind). */
export const styleOf = (def, shown = "") => ({
  of: def.of, kind: def.kind, shown: def.kind || shown, ...Object.fromEntries([...STYLE, ...STYLE_ALIKE].map(k => [k, def[k]])),
  parts: { ...def.parts }, names: def.names, hide: def.hide, order: def.order,
});
/**
 * The look of a figure in the pictures to hand out, where it is not that of the figure itself (js/survey/section-report.js, looks):
 * its kind and what belongs to its style. Only what was chosen is in it; everything else goes on following the figure.
 */
export const LOOK = ["kind", "unit", "sort", "top", "rare", "stat", "err", "shape", "dots", "join", "fit", "share", "flip", "color", "values"];
export function cleanLook(raw) {
  const r = isObj(raw) ? raw : {}, ok = (k, v) => (VALUES[k] ? VALUES[k].includes(v) : k === "top" ? finite(v) != null : typeof v === "boolean");
  return Object.fromEntries(LOOK.filter(k => ok(k, r[k])).map(k => [k, r[k]]));
}
/** The same setting of a figure: the numbers in it are one of its parts. */
export const lookOf = (def, k) => (k === "values" ? def.parts.values : def[k]);
/** A figure with this look. */
export function withLook(form, def, look, ctx = {}) {
  const { values = def.parts.values, ...more } = cleanLook(look);
  return cleanFig(form, { ...def, ...more, parts: { ...def.parts, values } }, ctx) || def;
}
/** What is left of a look without what the figure has anyway. shown: the kind that it is drawn as by itself. */
export function lookBeside(def, look, shown = "") {
  const has = (k, v) => v === lookOf(def, k) || (k === "kind" && v === shown) || (k === "rare" && v === "off" && !def.rare);
  return Object.fromEntries(Object.entries(cleanLook(look)).filter(([k, v]) => !has(k, v)));
}
/** Do these figures show the same answers to choose from? → [the variable of one, those of the other], or null */
function sameAnswers(form, sources, a, b) {
  const x = drawn(sources, a)[0], ys = drawn(sources, b), how = v => { const q = v.grid || v.text ? null : questions(form).find(z => z.id === v.key); return q ? choicesOf(q) : ""; };
  const one = (v, y) => alike(v, y) && (v.type !== "num" || !!v.range || !!v.unit);       // (numbers of no known kind: ms and Hz?)
  return x && ys.length && ys.every(y => one(x, y) || (how(x) && how(x) === how(y))) ? [x, ys] : null;
}
/**
 * A figure in the style of another one. It keeps its questions, groups, whose answers count, title, what was played, the
 * result in the teacher's words and what is picked out. items: the names, the order and the hidden ones of the answers come
 * along too, where both have the same answers to choose from.
 * → { def, kept }: kept, the kind cannot be drawn from these questions, so that the figure stays with its own
 */
export function withStyle(form, def, style, ctx = {}, { items = false } = {}) {
  const sources = ctx.sources ? ctx.sources("") : sourcesOf(form, ctx), pair = sameAnswers(form, sources, style.of, def.of), next = { ...def, parts: { ...style.parts } };
  for (const k of [...STYLE, ...(pair ? STYLE_ALIKE : [])]) next[k] = style[k];
  if (items && pair) {
    const [x, ys] = pair, key = (v, o) => `${v.key}${v.id.endsWith("#") ? "#" : ""}=${o.id}`, like = o => x.opts.find(z => same(z.label) === same(o.label) && !!z.other === !!o.other);
    const from = new Map((x.opts ? ys : []).flatMap(y => y.opts.map(o => [key(y, o), like(o)]).filter(e => e[1]).map(([k, o]) => [k, key(x, o)])));      // each of its answers → the same one there
    const others = l => l.filter(k => !from.has(k)), taken = l => l.flatMap(k => [...from].filter(e => e[1] === k).map(e => e[0]));
    next.names = Object.fromEntries([...Object.entries(def.names).filter(([k]) => !from.has(k)), ...[...from].filter(e => style.names[e[1]]).map(([k, k0]) => [k, style.names[k0]])]);
    next.hide = [...others(def.hide), ...taken(style.hide)];
    next.order = [...others(def.order), ...taken(style.order)];
  }
  const want = pair ? style.kind : style.shown, fits1 = !want || figureOf(form, cleanFig(form, { ...next, kind: want }, ctx), ctx.rows || [], ctx).kinds.includes(want);
  return { def: cleanFig(form, { ...next, kind: fits1 ? want : def.kind }, ctx), kept: !fits1 };
}

/**
 * The figures a results page starts with, from the copies of what was handed out (js/kept.js), as earlierDefs() in
 * analysis.js: list is [{ sid, at, form, figs }], the latest handout first. → { figs, at } (at: when that one was handed
 * out, 0 for this handout itself) or null
 */
export function earlierFigs(form, sid, list, ctx = {}) {
  const mine = list.find(x => x.sid === sid), all = questions(form).map(q => q.id);
  if (mine) return { figs: mine.figs.map(d => cleanFig(form, d, ctx)).filter(Boolean), at: 0 };
  for (const x of list) {
    if (!x.figs.length) { if (asked(x.form, all) === asked(form, all)) return null; continue; }      // deleted there on purpose
    const was = playedIn(x.form), now = playedIn(form), newer = id => now.get(id) && now.get(id) !== was.get(id);       // written anew in the questionnaire since then
    const figs = x.figs.map(d => cleanFig(x.form, d, ctx)).filter(d => d && d.of.length && asked(x.form, usedBy(d)) === asked(form, usedBy(d)))
      .map(d => cleanFig(form, { ...d, stimulus: Object.fromEntries(Object.entries(d.stimulus).filter(([id]) => !newer(id))) }, ctx)).filter(Boolean);
    if (figs.length) return { figs, at: x.at };
  }
  return null;
}

/** Classes for a histogram: round widths, from the lower edge up to (not including) the upper one. */
export function classesOf(values, { unit = "", whole = false, width = 0, most = 0 } = {}) {
  const lo = Math.min(...values), hi = Math.max(...values), n = values.length;
  const steps = unit === "clock" || unit === "time" ? [5, 10, 15, 30, 60, 120, 180, 240, 360] : null;
  const want = most || Math.max(5, Math.min(14, Math.ceil(Math.log2(n || 1) + 2)));
  let w = width > 0 ? width : 0;
  if (!w) {
    const raw = (hi - lo) / want || 1;
    if (steps) w = steps.find(s => s >= raw) || 720;
    else { const p = 10 ** Math.floor(Math.log10(raw)); w = [1, 2, 5, 10].map(k => k * p).find(k => k >= raw * 0.999); if (whole && w < 1) w = 1; }
  }
  while ((hi - lo) / w > 60) w *= 2;
  const start = Math.floor(lo / w + 1e-9) * w, k = Math.floor((hi - start) / w + 1e-9) + 1;
  return { w, edges: range(k + 1, i => +(start + i * w).toFixed(10)) };
}
export { quantile };

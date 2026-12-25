// The words around 条件別の集計 (js/survey/analysis.js): its title, the texts on the chart, the result in sentences, how to
// read the chart, the table, the CSV, and the picture to share (js/report.js). All of it is made from the numbers of
// analyse(), in the language of the page: t is t() of js/i18n.js with the words of js/survey/i18n/panel.*.js
// ("svp.an.…"). The sentences say what the numbers are; what they mean is left to the teacher, who can rewrite them.
// No DOM code (the tests run it in Node).

import { LIGHT } from "../charts.js";
import { reportSvg } from "../report.js";
import { plain } from "../wrap-ja.js";
import { analyse, answerName, rightOf } from "./analysis.js";
import { anSvg, digitsOf, fixed, formOf, showsDots } from "./analysis-chart.js";

const MANY = 6;                          // levels named one by one in the sentences; of more, only the highest and the lowest

/** t() without the marks for line breaks */
const say = (t, key, vars) => plain(t("svp.an." + key, vars));

/** Each trial has its own place on the axis, and the colours show the condition it belongs to. */
const nested = r => r.x.kind === "trial" && !!r.by && r.by.kind === "cond";

// ---------------------------------------------------------------- names

/** The name of a condition; without one, 条件1, 条件2 … */
export const condName = (name, no, t) => name || say(t, "condN", { n: no });
/** What an axis is called: a condition, 問題, or the question that groups the respondents. */
export function dimName(d, t) {
  if (d.kind === "trial") return say(t, "trial");
  return d.kind === "cond" ? condName(d.name, d.no, t) : `Q${d.no} ${d.name}`.trim();
}
const shortName = (d, t) => (d.kind === "group" ? say(t, "answerTo", { q: "Q" + d.no }) : d.kind === "trial" ? say(t, "trialIn") : dimName(d, t));
export const levelName = (l, t) => (l.other ? plain(t("sv.res.other")) : plain(l.label));
/** 正答率, 「上がった」の割合, 回答の割合, 回答の平均 */
export const valueName = (r, t) => (r.value === "right" ? say(t, "v.right") : r.value === "number" ? say(t, "v.number") : r.all ? say(t, "v.all") : say(t, "v.answer", { a: r.answer }));

export function titleOf(r, def, t) {
  if (def.title) return def.title;
  const by = r.by && !nested(r) ? r.by : null, x = shortName(r.x, t);
  // Not 「Q2 の回答別の回答の平均」
  const v = r.value === "number" && [r.x, by].some(d => d && d.kind === "group") ? say(t, "v.mean") : valueName(r, t);
  return by ? say(t, "title2", { v, x, by: shortName(by, t) }) : say(t, "title1", { v, x });
}

/** Q1, Q3〜Q12 … : the numbers of these questions, neighbours as a range. */
export function questionList(nos, t) {
  const runs = [];
  for (const n of [...nos].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? "Q" + a : b === a + 1 ? `Q${a}${say(t, "and")}Q${b}` : `Q${a}${say(t, "to")}Q${b}`)).join(say(t, "and"));
}

// ---------------------------------------------------------------- the chart

/** A value with what belongs to it: 95.8%（SD 9.7、12人） */
function withMore(r, c, t, { sd = true, n = false } = {}) {
  const d = digitsOf(r), v = fixed(c.mean, d) + (r.share ? "%" : "");
  const more = [sd && c.sd != null ? say(t, "sd", { sd: fixed(c.sd, d) }) : "", n ? say(t, "people", { n: c.n }) : ""].filter(Boolean);
  return more.length ? say(t, "with", { v, more: more.join(say(t, "comma")) }) : v;
}

/** The texts of the chart (js/survey/analysis-chart.js). */
export function chartWords(r, def, t, rows = null) {
  const v = valueName(r, t);
  return {
    x: dimName(r.x, t), y: r.share ? say(t, "percent", { v }) : v, legend: r.all || !r.by ? "" : dimName(r.by, t), other: plain(t("sv.res.other")),
    chance: r.chance == null ? "" : say(t, "chanceTag", { v: fixed(r.chance, r.chance % 1 ? 1 : 0) }),
    none: whyNone(r, def, t, rows),
    tip: (x, s, c) => say(t, "tip", { where: s ? x + say(t, "and") + s : x, v: withMore(r, c, t, { n: true }) }),
  };
}

/** Why a chart has nothing to show, and what to do; "" when it has. */
export function whyNone(r, def, t, rows = null) {
  if (r.people && r.used) return "";
  if (r.value === "right" && r.left.right.length && !r.used && !r.left.cond.length) return say(t, "none.right");
  if (!r.used && r.left.cond.length) return say(t, "none.cond");
  return say(t, rows && rows.length ? "none.some" : "none.people");
}

// ---------------------------------------------------------------- the result in sentences

/** A name in quotation marks; a number in it stays on one line with its unit (「70 dB」). */
const quote = (name, t) => say(t, "quote", { a: unbroken(name) });
const unbroken = s => s.replace(/(\d) (?=[A-Za-zµμ°Ω%])/g, "$1\u00a0");

/** One place on an axis with its value: 音程のずれが「大」のとき 95.8%, then only 「中」のとき 87.5% */
function item(d, level, v, first, t) {
  const a = unbroken(levelName(level, t));
  if (d.kind === "trial") return say(t, "item.trial", { a, v });
  if (d.kind === "group") return say(t, first ? "item.group" : "item.groupMore", { q: "Q" + d.no, a, v });
  return say(t, first && d.name ? "item.cond" : "item.more", { name: d.name, a, v });
}
/** … as the start of a sentence: 向きが「上」の条件では */
function where(d, level, t) {
  const a = unbroken(levelName(level, t));
  if (d.kind === "group") return say(t, "where.group", { q: "Q" + d.no, a });
  return say(t, d.kind === "cond" && d.name ? "where.cond" : "where.more", { name: d.name, a });
}

const names = (list, t) => { const some = list.slice(0, MANY).join(say(t, "and")); return list.length > MANY ? say(t, "andMore", { list: some, n: list.length - MANY }) : some; };

/** The result as paragraphs: the means (with their SD), then the highest and the lowest. */
export function resultText(r, def, t) {
  if (!r.people || !r.used) return [];
  const d = digitsOf(r), shown = v => fixed(v, d), unit = r.share ? "%" : "", comma = say(t, "comma");
  if (r.all) return mostText(r, t, shown, comma);

  const by = r.by && !nested(r) ? r.by : null;
  const points = r.cells.flatMap((line, i) => line.map((c, j) => ({ i, j, c }))).filter(p => p.c.mean != null);
  const once = r.share && points.every(p => p.c.k === 1), what = valueName(r, t), w = r.share && !once ? say(t, "txt.mean", { what }) : what;
  const values = points.map(p => p.c.mean), hi = Math.max(...values), lo = Math.min(...values);
  if (points.length > 1 && shown(hi) === shown(lo)) return [say(t, "txt.equal", { w, v: shown(hi) + unit })];

  const out = [], few = r.xs.length <= MANY && (!by || r.series.length <= 4);
  const list = row => row.map((p, k) => item(r.x, r.xs[p.i], withMore(r, p.c, t, { sd: !by || points.length <= 4, n: r.x.kind === "group" }), !k, t)).join(comma);
  if (few && !by) out.push(say(t, "txt.list", { w, list: list(points) }));
  if (few && by) r.series.forEach((s, j) => {
    const row = points.filter(p => p.j === j);
    if (row.length) out.push(say(t, "txt.listBy", { where: where(by, s, t), w, list: list(row) }));
  });
  if (points.length > 1) {
    const name = p => { const x = levelName(r.xs[p.i], t); return by ? quote(x + say(t, "and") + levelName(r.series[p.j], t), t) : r.x.kind === "trial" ? x : quote(x, t); };
    const at = v => names(points.filter(p => shown(p.c.mean) === shown(v)).map(name), t);
    // The difference is that of the numbers as they are written here, so that a reader who subtracts them gets the same
    const diff = shown(Number(shown(hi)) - Number(shown(lo)));
    const vars = { w, hi: at(hi), lo: at(lo), v1: shown(hi) + unit, v2: shown(lo) + unit, d: r.share ? say(t, "points", { v: diff }) : diff };
    out.push(say(t, few ? (by ? "txt.endsV" : "txt.ends") : "txt.endsOf", vars));
  }
  return out.map(tidy);
}
/** The Japanese words keep a space after a value (「72.9% でした」), and no line begins with でした; after a bracket or
 *  「ポイント」, and before 「, none is wanted. */
const tidy = s => s.replace(/([）」]|ポイント|区間) (?=でした|です|を)/g, "$1").replace(/(とき|人で) (?=「)/g, "$1").replace(/ (?=でした|です)/g, "\u00a0");

/** For the shares of all answers: the most common answer per level, or where each answer was most common. */
function mostText(r, t, shown, comma) {
  const and = say(t, "and");
  if (r.xs.length <= MANY) {
    const best = r.xs.map((x, i) => {
      const got = r.cells[i].map((c, j) => ({ j, v: c.mean })).filter(p => p.v != null);
      if (!got.length) return null;
      const top = Math.max(...got.map(p => p.v)), who = got.filter(p => shown(p.v) === shown(top)).map(p => quote(levelName(r.series[p.j], t), t));
      return { x, v: say(t, "with", { v: who.join(and), more: shown(top) + "%" }) };
    }).filter(Boolean);
    return [say(t, "txt.most", { list: best.map((b, k) => item(r.x, b.x, b.v, !k, t)).join(comma) })].map(tidy);
  }
  return r.series.slice(0, 4).map((s, j) => {
    const got = r.xs.map((x, i) => ({ x, v: r.cells[i][j].mean })).filter(p => p.v != null), top = Math.max(...got.map(p => p.v));
    if (!got.length || !top) return "";
    const at = got.filter(p => shown(p.v) === shown(top)).map(p => (r.x.kind === "trial" ? levelName(p.x, t) : quote(levelName(p.x, t), t)));
    return say(t, "txt.top", { w: say(t, "v.answer", { a: levelName(s, t) }), hi: names(at, t), v1: shown(top) + "%" });
  }).filter(Boolean).map(tidy);
}

/** The text shown with the chart: the teacher's own, else the one made from the numbers. */
export const textOf = (r, def, t) => (def.note ? def.note.split("\n").filter(s => s.trim()) : resultText(r, def, t));

// ---------------------------------------------------------------- how to read it

const spread = (list, t) => { const lo = Math.min(...list), hi = Math.max(...list); return lo === hi ? String(lo) : lo + say(t, "to") + hi; };

/** What the bars, lines and dots are, and how the numbers were made: sentences. */
export function howText(r, def, t) {
  if (!r.people || !r.used) return [];
  const form = formOf(r, def), cells = r.cells.flat().filter(c => c.n), what = valueName(r, t), n = r.people;
  const ks = cells.map(c => c.k), once = r.share && ks.every(k => k === 1), some = r.share && !once && ks.some(k => k === 1);
  const out = [], bars = form !== "stack" && form !== "matrix" && def.err !== "none" && cells.some(c => c[def.err] != null);
  if (form === "stack") out.push(say(t, "how.stack"));
  else if (form === "matrix") out.push(say(t, "how.matrix", { what }));
  else {
    const parts = [say(t, form === "line" ? "how.line" : "how.bar", { what: once ? what : say(t, "statIn") }), bars ? say(t, "how." + def.err) : "",
      showsDots(r, def) ? say(t, "how.dots") : "", def.chance && r.chance != null ? say(t, "how.chance", { v: fixed(r.chance, r.chance % 1 ? 1 : 0) }) : ""];
    out.push(say(t, "how.is", { list: parts.filter(Boolean).join(say(t, "comma")) }));
  }
  const shown = bars ? say(t, "how.shown", { err: say(t, "bars." + def.err) }) : say(t, "statIn");
  if (once) out.push(say(t, r.x.kind === "trial" ? "how.trial" : "how.once", { n }), say(t, "how.noSd"));
  else out.push(say(t, r.share ? "how.calc" : ks.every(k => k === 1) ? "how.numbers" : "how.number", { what, shown, n, k: spread(ks, t) }));
  if (some && bars) out.push(say(t, "how.some"));
  return out.map(tidy);
}

/** Trials that are not in the result, and why: sentences. */
export function leftText(r, t) {
  const say1 = (key, list) => (list.length ? say(t, key, { list: names(list.map(tr => tr.label), t) }) : "");
  return r.used ? [say1("left.cond", r.left.cond), say1("left.right", r.left.right)].filter(Boolean) : [];
}

// ---------------------------------------------------------------- the table and the CSV

const levelAt = (c, tr) => (c.at[tr.id] == null ? "—" : c.levels[c.at[tr.id]]);

/** { head: [text], rows: [[text | { text, note }]] }: one row per place on the axis. */
export function tableOf(r, def, t) {
  const d = digitsOf(r), unit = r.share ? "%" : "", v = x => (x == null ? "—" : fixed(x, d) + unit), h = key => say(t, "tbl." + key);
  const cols = [{ head: dimName(r.x, t), of: i => levelName(r.xs[i], t) }];
  const line = i => r.cells[i], one = i => line(i).find(c => c.n) || line(i)[0];
  if (r.x.kind === "trial") {
    def.conds.forEach((c, k) => { if (Object.keys(c.at).length) cols.push({ head: condName(c.name, k + 1, t), of: i => levelAt(c, r.trials[i]) }); });
    if (r.value === "right") cols.push({ head: h("right"), of: i => { const a = rightOf(def, r.trials[i]); return a ? plain(answerName(r.trials[i], a)) : "—"; } });
  }
  const several = r.all || (r.by && !nested(r)), numbers = key => i => { const list = line(i).map(c => c[key]); return new Set(list).size === 1 ? String(list[0]) : list.join(say(t, "and")); };
  if (several) {
    r.series.forEach((s, j) => cols.push({ head: levelName(s, t), of: i => { const c = line(i)[j]; return { text: v(c.mean), note: !r.all && c.sd != null ? say(t, "sd", { sd: fixed(c.sd, d) }) : "" }; } }));
    cols.push({ head: h("n"), of: numbers("n") }, { head: h("k"), of: numbers("k") });
  } else {
    const cells = r.xs.map((_, i) => one(i)), once = r.share && cells.every(c => c.k === 1 || !c.n), more = def.err === "se" || def.err === "ci" ? def.err : "";
    cols.push({ head: once ? valueName(r, t) : say(t, "stat"), of: i => v(one(i).mean) });
    if (!once) cols.push({ head: h("sd"), of: i => (one(i).sd == null ? "—" : fixed(one(i).sd, d)) });
    if (!once && more) cols.push({ head: h(more), of: i => { const c = one(i); return c[more] == null ? "—" : more === "se" ? fixed(c.se, d) : `${fixed(c.mean - c.ci, d)}–${fixed(c.mean + c.ci, d)}${unit}`; } });
    cols.push({ head: h("n"), of: i => String(one(i).n) }, { head: h("k"), of: i => String(one(i).k) });
  }
  return { head: cols.map(c => c.head), rows: r.xs.map((_, i) => cols.map(c => c.of(i))) };
}

const round = v => (v == null ? "" : Number(v.toFixed(4)));

/** Lines for a CSV: what it is, the sentences, the means, then one line per respondent (their number as in the CSV of all
 *  answers) with their own value in each condition. */
export function csvLines(r, def, t, { title, about = [], text = [] }) {
  const h = key => say(t, "tbl." + key), several = r.series.length > 1, both = (x, s) => (several ? x + say(t, "and") + s : x);
  const places = r.xs.flatMap((x, i) => r.series.map((s, j) => ({ i, j, x: levelName(x, t), s: levelName(s, t), c: r.cells[i][j] }))).filter(p => p.c.k);
  const lines = [[title], ...about.map(a => [].concat(a)), ...text.map(p => [p.replace(/\u00a0/g, " ")]), []];
  const by = r.all ? say(t, "v.all") : r.by ? dimName(r.by, t) : "";
  const value = r.share ? say(t, "percent", { v: valueName(r, t) }) : valueName(r, t);
  lines.push([dimName(r.x, t), ...(several ? [by] : []), value, h("sd"), h("se"), h("ciHalf"), h("n"), h("k")]);
  for (const p of places) lines.push([p.x, ...(several ? [p.s] : []), round(p.c.mean), round(p.c.sd), round(p.c.se), round(p.c.ci), p.c.n, p.c.k]);
  const own = new Map();
  places.forEach((p, k) => p.c.vals.forEach(({ no, v }) => { if (!own.has(no)) own.set(no, places.map(() => "")); own.get(no)[k] = round(v); }));
  lines.push([], [plain(t("csv.each"))], [plain(t("csv.no")), ...places.map(p => both(p.x, p.s))]);
  for (const no of [...own.keys()].sort((a, b) => a - b)) lines.push([no, ...own.get(no)]);
  return lines;
}

// ---------------------------------------------------------------- the picture

/** 結果のまとめ of an analysis: title, chart, table, the sentences and how to read it, as one SVG string. */
export function analysisReport(form, def, rows, t, { eyebrow = "", sub = [] } = {}) {
  const r = analyse(form, def, rows);
  return reportSvg({
    eyebrow, title: titleOf(r, def, t), sub,
    charts: [{ svg: anSvg(r, def, { width: 760, pal: LIGHT, words: chartWords(r, def, t, rows) }) }],
    table: tableOf(r, def, t), summary: textOf(r, def, t),
    notes: [howText(r, def, t).join(plain(t("share.sp"))), ...leftText(r, t)],
    heads: { summary: plain(t("rep.text")), notes: plain(t("rep.how")) }, foot: plain(t("rep.foot")),
  });
}

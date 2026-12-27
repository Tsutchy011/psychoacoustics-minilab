// The words around a figure of 統計の図 (js/survey/figure.js): its title, the names on it, how to read it, the result in
// sentences, the table, the CSV and the picture to share. All of it is made from the numbers of figureOf(), in the
// language of the page: t is t() of js/i18n.js with the words of js/survey/i18n/figure.*.js ("svf.…"). The sentences say
// what the numbers are; what they mean is left to the teacher, who can rewrite them.
// No DOM code (the tests run it in Node).

import { LIGHT } from "../charts.js";
import { reportSvg } from "../report.js";
import { plain } from "../wrap-ja.js";
import { FAMILY, showsDots, playedOf } from "./figure.js";
import { figSvg } from "./figure-chart.js";
import { says } from "./rights.js";
import { fixed } from "./analysis-chart.js";

const MANY = 6;                          // groups named one by one in the sentences
const say = (t, key, vars) => plain(t("svf." + key, vars));
const sum = list => list.reduce((a, b) => a + b, 0);

/** The words that the variables themselves need (sourcesOf(), figureOf()). */
export const sourceWords = t => ({ other: plain(t("sv.res.other")), yes: say(t, "chosen"), no: say(t, "notChosen"), right: say(t, "right"), wrong: say(t, "wrong"), score: say(t, "score"), rightRate: say(t, "rightRate"), unnamed: say(t, "unnamed") });

// ---------------------------------------------------------------- names and numbers

const two = n => String(n).padStart(2, "0");
/** A value as it is read: 23:30, 1:05, 48.2 */
export function valueText(v, unit = "", digits = null) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (unit === "clock") { const m = ((Math.round(v) % 1440) + 1440) % 1440; return `${Math.floor(m / 60)}:${two(m % 60)}`; }
  if (unit === "time") { const m = Math.round(Math.abs(v)); return `${v < 0 ? "−" : ""}${Math.floor(m / 60)}:${two(m % 60)}`; }
  return digits == null ? fixed(+v.toFixed(6), (String(+v.toFixed(6)).split(".")[1] || "").length) : fixed(v, digits);
}
/** Decimals for the means of these values. */
function digitsOf(axis, values) {
  if (!axis || axis.unit) return null;
  const top = Math.max(0, ...values.map(Math.abs));
  return axis.scale && top < 20 ? 2 : top >= 1000 ? 0 : top >= 10 ? 1 : 2;
}
const share = p => (p == null ? "—" : `${fixed(p, 0)}%`);
/** p without its first zero, as in papers. */
const pText = p => (p < 0.001 ? "p < .001" : `p = ${p.toFixed(3).replace(/^0/, "").replace(/^1\.000$/, "1.000")}`);
const bare = (v, d = 2) => fixed(v, d).replace(/^(−?)0\./, "$1.");

/** What a question, or a row of a grid, is called. */
export const varName = (v, def, t) => plain((def && def.names && def.names[v.id]) || v.row || v.title || "") || say(t, "q", { n: v.no });
/** Which question it is: Q3, or a row of it. */
export const varTag = (v, t) => (v.key.startsWith("$") ? varTagOwn(v) : say(t, "q", { n: v.no }));
const varTagOwn = v => (v.no ? "Q" + v.no : "");
/** What the rows or questions are called in a figure of right answers ("rate"), Map id → { name, brief, full, right, … }.
 *  name: with the row's own name where the results give several the same one: 大・上がる（1番）; full: also with what was played, if
 *  that is a few words, and with the right answer, unless one of the two has said it: 1番（大・上がる）, 1番（上がった）. */
const BRIEF = 14;                        // of full width
export function rateNames(R, def, t) {
  const out = new Map(), flat = s => s.replace(/\s/g, ""), own = R.vars.map(v => varName(v, def, t));
  const beside = (name, list) => (list.some(Boolean) ? say(t, "with", { v: name, more: list.filter(Boolean).join(say(t, "dot")) }) : name);
  R.vars.forEach((v, i) => {
    const text = plain(v.played || "").trim(), short = text && !text.includes("\n") && [...text].reduce((n, c) => n + (/[ -~]/.test(c) ? 0.5 : 1), 0) <= BRIEF;
    const row = v.asked && v.asked !== own[i] && own.some((s, k) => k !== i && s === own[i]) ? plain(v.asked) : "", played = short && !flat(own[i]).includes(flat(text)) ? text : "";
    const words = v.answer.map(a => plain(def.names[a.key] || a.label) || "—"), told = v.answer.every((a, k) => [a.label, words[k]].some(l => says(own[i], l) || (short && says(text, l)))), right = words.join(say(t, "dot"));
    out.set(v.id, { name: beside(own[i], [row]), brief: beside(own[i], [row, played]), full: beside(own[i], [row, played, told ? "" : right]), right, played, told, said: !!short });
  });
  return out;
}
/** What a group is called; one that was cut from numbers has its ends as its name. */
export function levelText(l, group, t) {
  if (l.label || !group || l.lo == null) return plain(l.label || "") || "—";
  const u = group.v.unit, a = valueText(l.from ? l.lo : null, u), b = valueText(l.to ? l.hi : null, u);
  return !l.from ? say(t, "cut.low", { v: b }) : !l.to ? say(t, "cut.high", { v: a }) : l.lo === l.hi ? a : say(t, "cut.mid", { a, b });
}
/** 「楽器を習った経験はありますか。」の回答別 */
export function groupText(group, def, t) {
  const v = group.v, name = varName({ ...v, row: v.chosen ? "" : v.row }, def, t);
  return v.chosen ? say(t, "by.option", { q: name, a: v.row }) : v.id === "$score" ? say(t, "by.score") : say(t, "by", { q: name });
}

const allSame = (vars, f) => vars.every(v => f(v) === f(vars[0]));
export function titleOf(R, def, t) {
  if (def.title) return def.title;
  const vs = R.vars.length ? R.vars : R.all;
  if (!vs.length) return say(t, "title.empty");
  if (vs.length === 1) return vs[0].row && vs[0].grid && !def.names[vs[0].id] && vs[0].title && !vs[0].key.startsWith("$") ? say(t, "title.row", { q: vs[0].title, row: vs[0].row }) : varName(vs[0], def, t);
  if (vs[0].key === "$right") return say(t, "title.right");
  if (R.kind === "rate") return allSame(vs, v => v.key) && vs[0].title ? say(t, "title.rate", { q: plain(vs[0].title) }) : say(t, "title.right");
  if (allSame(vs, v => v.key) && vs[0].title) return plain(vs[0].title);
  if (R.kind === "scatter") return say(t, "title.xy", { a: varName(vs[0], def, t), b: varName(vs[1], def, t) });
  if (R.kind === "corr") return say(t, "title.corr");
  if (R.kind === "pair") return say(t, "title.pair");
  return say(t, R.kind === "mean" ? "title.means" : FAMILY[R.kind] === "dist" ? "title.spreads" : "title.some");
}

/** Whose answers are in the figure, where not everybody's are: sentences without an end. */
export function whereText(R, def, t) {
  return def.where.flatMap(w => {
    const [id, opt] = w.v.split("="), v = R.sources.flatMap(s => s.vars).find(x => x.id === id);
    if (!v) return [];
    const q = varName(v, def, t);
    if (w.in) {
      if (!w.in.length) return [];
      if (opt != null) { const o = v.opts.find(x => x.id === opt); return o ? [say(t, w.in.includes("1") ? "where.chose" : "where.not", { q, a: plain(o.label) })] : []; }
      const names = w.in.map(i => v.opts.find(o => o.id === i)).filter(Boolean).map(o => say(t, "quote", { a: plain(o.label) }));
      return names.length ? [say(t, "where.is", { q, a: names.join(say(t, "or")) })] : [];
    }
    if (w.lo == null && w.hi == null) return [];
    const a = valueText(w.lo, v.unit), b = valueText(w.hi, v.unit);
    return [say(t, "where.num", { q, a: w.hi == null ? say(t, "cut.high", { v: a }) : w.lo == null ? say(t, "cut.low", { v: b }) : say(t, "cut.mid", { a, b }) })];
  });
}

/** What was played, line by line: 「水を注ぐ音」; where the figure has several questions or rows, with what each belongs to. */
export function playedText(form, R, def, t) {
  const several = new Set(R.vars.map(v => v.key)).size > 1, rates = R.kind === "rate" ? rateNames(R, def, t) : new Map();
  return playedOf(form, def, R.vars).filter(x => !(rates.has(x.id) && rates.get(x.id).said)).map(x => {
    const v = x.v || R.vars.find(y => y.key === x.id), name = x.v ? varName(v, def, t) : several ? (v.grid ? plain(v.title || "") || say(t, "q", { n: v.no }) : varName(v, def, t)) : "";
    return name ? say(t, "played", { a: name, s: plain(x.text) }) : plain(x.text);
  });
}

/** The key of an answer in names, hide, order and mark. */
const keyOf = (v, o) => `${v.key}${v.id.endsWith("#") ? "#" : ""}=${o.id}`;
/** Answers that the teacher left out: whoever gave one of them is not counted (of several ticks, only the tick is missing). */
function withoutText(R, def, t) {
  const names = [...new Set(R.vars.filter(v => v.opts && !["multi", "yes"].includes(v.type) && !v.text).flatMap(v => v.opts.filter(o => def.hide.includes(keyOf(v, o))).map(o => plain(o.label))))];
  return names.length ? [say(t, "without", { a: names.map(a => say(t, "quote", { a })).join(say(t, "and")) })] : [];
}

/** 1：まったく 〜 7：とてもよく */
const endsText = (axis, t) => (axis && axis.scale ? (axis.ends && axis.ends.some(Boolean) ? axis.ends.every(Boolean) ? say(t, "ends", { a: axis.scale[0], x: plain(axis.ends[0]), b: axis.scale[1], y: plain(axis.ends[1]) }) : say(t, "endsOne", { a: axis.ends[0] ? axis.scale[0] : axis.scale[1], x: plain(axis.ends.find(Boolean)) }) : say(t, "endsNone", { a: axis.scale[0], b: axis.scale[1] })) : "");
const axisText = (v, axis, def, t, alone) => (axis.scale ? endsText(axis, t) : alone ? varName(v, def, t) : "");

// ---------------------------------------------------------------- the figure's own words (js/survey/figure-chart.js)

/** What has to be said about a figure besides its title: by whose answers it is divided, whose answers are in it, what was
 *  left out; people: and how many they are. */
export const aboutText = (R, def, t, { people = true } = {}) => [R.group ? groupText(R.group, def, t) : "", ...whereText(R, def, t).map(s => say(t, "where", { s })), ...withoutText(R, def, t), people && R.kind ? say(t, "respondents", { n: R.people }) : ""].filter(Boolean).join(say(t, "gap"));

export function figWords(R, def, t) {
  const fam = FAMILY[R.kind], group = R.group, v0 = R.vars[0], values = R.cells ? R.cells.flat().flatMap(c => c.vals.map(x => x.v)) : [];
  const unit = R.axis ? R.axis.unit : "", d = digitsOf(R.axis, values), level = l => levelText(l, group, t), num = v => valueText(v, unit), mean = v => valueText(v, unit, d);
  const place = x => (x.v ? varName(x.v, def, t) : group ? level(x) : ""), n = k => say(t, "n", { n: k }), quote = a => say(t, "quote", { a });
  const rates = R.kind === "rate" ? rateNames(R, def, t) : null, cat = c => (rates ? rates.get(c.id).full : plain(c.label) || "—"), band = b => (R.vars.length > 1 && b.x ? varName(b.x, def, t) : group ? level(b.level) : "");
  const bandFull = b => [R.vars.length > 1 && b.x ? varName(b.x, def, t) : "", group ? level(b.level) : ""].filter(Boolean).join(say(t, "sep"));
  const two1 = (v, l) => (l ? `${v}\n${l}` : v), xy = fam === "xy";
  const scaleOnly = v0 && v0.type === "ord" && !v0.worded && R.vars.length === 1, ends = scaleOnly && v0.ends ? endsText({ scale: [v0.pts[0], v0.pts[v0.pts.length - 1]], ends: v0.ends }, t) : "";
  const byName = group ? varName(group.v.chosen ? { ...group.v, row: "" } : group.v, def, t) : "";
  const words = {
    title: titleOf(R, def, t),
    sub: [aboutText(R, def, t)].filter(Boolean),
    note: howText(R, def, t).join(say(t, "sp")), none: noneText(R, def, t),
    legend: group && !def.parts.title && (["box", "violin", "mean"].includes(R.kind) ? R.several : ["bar", "column", "rate", "scatter"].includes(R.kind)) ? byName : "",
    cat, level, band, bandFull, place, n, num, mean, unit: say(t, "unit"), noAnswer: say(t, "noAnswer"),
    value: say(t, def.unit === "n" ? (rates ? "axis.rightN" : "axis.n") : rates || (R.yes && v0.key === "$right") ? "axis.right" : "axis.p"), people: say(t, def.unit === "p" && group ? "axis.p" : "axis.n"),
    across: fam === "count" ? ends : group && !R.several && !def.parts.title ? byName : "", meanHead: say(t, "tbl.mean"),
    of: R.axis ? axisText(v0, R.axis, def, t, R.vars.length === 1) : "",
    tick: v => (def.unit === "n" ? String(v) : `${v}%`), pct: v => `${v}%`, share: v => (def.unit === "n" ? n(Math.round(v)) : share(v)),
    stat: (k, v) => say(t, k === "med" ? "stat.med" : "stat.mean", { v: mean(v) }),
    move: (k, m) => say(t, "move." + k, { n: m }),
    r: r => `r = ${fixed(r, 2)}`, r2: r => fixed(r, 2), withR: (a, r) => say(t, "with", { v: a, more: `r = ${fixed(r, 2)}` }), tag: x => (x.v.row && !x.v.key.startsWith("$") ? String(x.c + 1) : varTag(x.v, t)),
    tipShare: (c, b, x) => (x.n ? two1(say(t, "with", { v: `${fixed(x.p, 1)}%`, more: say(t, "ofN", { k: x.k, n: x.n }) }), [bandFull(b), cat(c)].filter(Boolean).join(say(t, "sep"))) : ""),
    tipClass: (a, b, k, all, x) => two1(say(t, "with", { v: n(k), more: share(all ? (100 * k) / all : null) }), [group ? level(x) : "", b == null ? num(a) : say(t, "class", { a: num(a), b: num(b) })].filter(Boolean).join(say(t, "sep"))),
    tipPoint: (v, x) => two1(num(v.v), [group && x && !x.v ? level(x) : "", v.no ? say(t, "person", { n: v.no }) : ""].filter(Boolean).join(say(t, "sep"))),
    tipGroup: (x, s, c) => two1(say(t, "with", { v: say(t, "stat.mean", { v: mean(c.mean) }), more: [c.sd != null ? say(t, "sd", { v: sdText(c.sd, unit, d) }) : "", say(t, "stat.med", { v: num(c.med) }), n(c.n)].filter(Boolean).join(say(t, "comma")) }), [place(x), group && x.v ? level(s) : ""].filter(Boolean).join(say(t, "sep"))),
    tipPath: (p, k) => two1(n(k), p.v.map(num).join(" → ")),
  };
  if (xy) {
    const [X, Y] = [R.x, R.y], f = a => v => valueText(v, a.axis.unit);
    Object.assign(words, {
      numX: f(X), numY: f(Y), xOf: axisLong(X, def, t), yOf: [axisLong(Y, def, t), varName(Y.v, def, t)],
      tipSpot: (p, k) => two1(`${f(X)(p.x)}, ${f(Y)(p.y)}`, [group ? level(R.series[p.s]) : "", k > 1 ? n(k) : ""].filter(Boolean).join(say(t, "sep"))),
    });
  }
  if (fam === "corr") words.tipPair = (a, b, f) => two1(say(t, "with", { v: `r = ${fixed(f.r, 2)}`, more: say(t, "ci", { a: fixed(f.lo, 2), b: fixed(f.hi, 2) }) + say(t, "comma") + n(f.n) }), `${place(a)} × ${place(b)}`);
  return words;
}
const axisLong = (a, def, t) => { const e = a.axis.scale ? endsText(a.axis, t) : "", name = varName(a.v, def, t); return e ? say(t, "with", { v: name, more: e }) : name; };
/** An SD in the unit of its values: of times, it is a length of time. */
const sdText = (v, unit, d) => (unit ? valueText(v, "time") : fixed(v, d));

/** Why there is nothing to draw, and what to do. */
export function noneText(R, def, t) {
  if (!def.of.length) return say(t, "none.of");
  if (!R.vars.length) return say(t, "none.hidden");
  if (!R.kind) return say(t, "none.kind");
  if (!R.of) return say(t, "none.people");
  if (R.answered && R.vars[0].text) return say(t, R.rare ? "none.noWord" : "none.words");
  if (R.vars.every(v => v.opts && v.opts.length && v.type !== "yes" && v.opts.every(o => def.hide.includes(keyOf(v, o))))) return say(t, "none.hidden");
  return say(t, def.where.length && !R.asked ? "none.where" : "none.answers");
}

// ---------------------------------------------------------------- how to read it

/** How to read the figure, and how the numbers were made: sentences. */
export function howText(R, def, t) {
  if (!R.kind || !R.people) return [];
  const out = [], h = (key, vars) => out.push(say(t, "how." + key, vars)), fam = FAMILY[R.kind], v = R.vars[0], group = R.group;
  if (fam === "count") {
    if (R.kind === "likert" && def.parts.values) h("likert");
    if (R.kind === "cloud") h("cloud");
    if (R.kind === "heat") h("heat");
    if (R.right && R.right.length && R.right.length === def.mark.length && R.right.every(k => def.mark.includes(k)) && R.kind !== "heat") h("right");
    if (v.type === "multi" && R.kind !== "cloud") h(v.text ? "words" : "multi");
    if (v.full && v.full.opts.length > v.opts.length) h("two");
    if (R.kind === "rate") {
      const all = [...rateNames(R, def, t).values()], list = [all.some(x => x.played) && "inPlayed", all.some(x => !x.told) && "inRight"].filter(Boolean);
      if (list.length) h("rate", { list: list.map(k => say(t, "how." + k)).join(say(t, "and")) });
      if (R.left.length) h("rateLeft", { list: names(R.left.map(x => say(t, "quote", { a: varName(x, def, t) })), t) });
    }
    if (def.unit !== "n" && def.share && ["bar", "column", "rate"].includes(R.kind)) h("share");
  } else if (fam === "dist") {
    const each = R.cells.flat().filter(c => c.n), dots = showsDots(R, def);
    if (R.kind === "dots") h("dots");
    if (R.kind === "box") h(def.stat === "none" ? "box" : "boxMean", {});
    if (R.kind === "violin") h("violin");
    if (R.kind === "mean") h(def.err === "none" || !each.some(c => c.sd != null) ? "mean" + (def.shape === "bar" ? "Bar" : "") : "err" + (def.shape === "bar" ? "Bar" : ""), { err: say(t, "err." + def.err) });
    if (dots && ["box", "violin", "mean"].includes(R.kind)) h("points");
    if (R.axis.scale && R.vars.some(x => x.worded) && ["box", "violin", "mean"].includes(R.kind)) h("score", { list: scoreList(v, t) });
  } else if (R.kind === "pair") h(def.stat === "none" ? "pair" : def.stat === "med" ? "pairMed" : "pairMean");
  else if (R.kind === "scatter") h(def.fit ? "scatterFit" : "scatter");
  else if (R.kind === "corr") h(def.color === "mono" ? "corrMono" : "corr");
  if (group && group.cut) h("cut", { q: varName(group.v, def, t) });
  if (group && group.over) h("over");
  if (def.test && R.test) h("test");
  if (!def.parts.title) h("n", { n: R.people });
  return out;
}
/** 1＝まったくそう思わない、…、5＝とてもそう思う */
const scoreList = (v, t) => { const list = v.opts.map((o, i) => ({ o, p: v.pts[i] })).filter(x => !x.o.other).sort((a, b) => a.p - b.p), item = x => say(t, "scoreItem", { v: x.p, a: plain(x.o.label) }); return list.length > 3 ? [item(list[0]), item(list[list.length - 1])].join(say(t, "scoreTo")) : list.map(item).join(say(t, "comma")); };

// ---------------------------------------------------------------- the result in sentences

const names = (list, t) => { const some = list.slice(0, 3).join(say(t, "and")); return list.length > 3 ? say(t, "andMore", { list: some, n: list.length - 3 }) : some; };
/** The best places of a list: { v, who: [items] } for the highest and the lowest value as they are written. */
function ends(items, value, shown) {
  const got = items.map(x => ({ x, v: value(x) })).filter(p => p.v != null);
  if (!got.length) return null;
  const at = f => { const v = f(...got.map(p => p.v)); return { v, who: got.filter(p => shown(p.v) === shown(v)).map(p => p.x) }; };
  return { hi: at(Math.max), lo: at(Math.min), flat: shown(Math.max(...got.map(p => p.v))) === shown(Math.min(...got.map(p => p.v))), n: got.length };
}
/** Numbers stay with what follows them; no space beside a bracket. */
const tidy = s => s.replace(/ (?=でした|です)/g, "\u00a0").replace(/([）」]|区間|ポイント)[ \u00a0](?=でした|です)/g, "$1").replace(/([ぁ-ゟ]) (?=「)/g, "$1");

export function resultText(R, def, t) {
  if (!R.kind || !R.people) return [];
  const w = figWords(R, def, t), fam = FAMILY[R.kind], s = (key, vars) => say(t, "txt." + key, vars), q = a => say(t, "quote", { a }), comma = say(t, "comma");
  const out = { count: countText, dist: distText, pair: pairText, xy: xyText, corr: corrText }[fam]({ R, def, t, w, s, q, comma });
  if (def.test && R.test) out.push(testText(R, def, t, w));
  return out.filter(Boolean).map(tidy);
}
/** With whom: 「ある」と答えた人 */
const folkText = (l, R, t) => { const a = levelText(l, R.group, t), v = R.group.v; return v.chosen ? say(t, l.all.includes(0) ? "folk.chose" : "folk.not", { a: plain(v.row) }) : R.group.cut || v.type === "num" ? say(t, "folk.cut", { a }) : say(t, "folk", { a }); };

function countText({ R, def, t, w, s, q, comma }) {
  const out = [], v = R.vars[0], cats = R.cats, pc = c => share(c.p), item = (c, x) => say(t, "with", { v: q(w.cat(c)), more: say(t, "nShare", { n: x.k, p: pc(x) }) });
  const single = R.bands.length === 1, b = R.bands[0], shown = x => fixed(x, 0);
  const pts = v.type === "ord" ? cats.map(c => c.pt) : null, meanOf = band => { const n = sum(band.cells.map((c, k) => (pts[k] == null ? 0 : c.k))); return n ? sum(band.cells.map((c, k) => (pts[k] == null ? 0 : c.k * pts[k]))) / n : null; };
  const side = (band, f) => (band.n ? (100 * sum(band.cells.map((c, k) => (pts[k] != null && f(pts[k]) ? c.k : 0)))) / band.n : null);
  if (R.kind === "rate") {
    const whole = band => { const n = sum(band.cells.map(c => c.n)); return n ? (100 * sum(band.cells.map(c => c.k))) / n : null; }, all = rateNames(R, def, t), name = p => q(all.get(p.c.id).name);
    if (!single) return R.bands.length > MANY ? [] : [s("rateBy", { list: R.bands.filter(x => x.n).map(x => say(t, "folkIs", { a: folkText(x.level, R, t), v: share(whole(x)) })).join(comma) })];
    const e = ends(cats.map((c, k) => ({ c, x: b.cells[k] })), p => p.x.p, shown);
    out.push(s("rate", { v: share(whole(b)) }));
    if (e && e.n > 1) out.push(e.flat ? s("rateSame") : s("rateEnds", { hi: names(e.hi.who.map(name), t), v1: share(e.hi.v), lo: names(e.lo.who.map(name), t), v2: share(e.lo.v) }));
    return out;
  }
  if (R.yes) {
    const list = cats.map((c, k) => ({ c, x: b.cells[k] })), e = ends(list, p => p.x.p, shown), name = p => (v.key === "$right" ? varTag(R.vars.find(x => x.id === p.c.id), t) : q(w.cat(p.c)));
    if (R.bands.length === 1 && e && e.n > 1 && !e.flat) out.push(s(v.key === "$right" ? "rightEnds" : "yesEnds", { hi: names(e.hi.who.map(name), t), v1: share(e.hi.v), lo: names(e.lo.who.map(name), t), v2: share(e.lo.v) }));
    else if (R.bands.length === 1 && list[0]) out.push(s("yesOne", { what: v.key === "$right" ? say(t, "rightRate") : q(w.cat(list[0].c)), v: share(list[0].x.p), n: list[0].x.n }));
    return out;
  }
  if (single) {
    const list = cats.map((c, k) => ({ c, x: b.cells[k] })).filter(p => !p.c.other), order = [...list].sort((a, z) => z.x.k - a.x.k), top = order.filter(p => p.x.k === order[0].x.k), next = order.filter(p => p.x.k && p.x.k === (order[top.length] || { x: { k: -1 } }).x.k);
    if (pts && meanOf(b) != null && !v.worded) out.push(s("mean", { v: valueText(meanOf(b), "", 2), n: b.n }));
    if (!order.length || !order[0].x.k) return out;
    const flat = top.length === list.length && list.length > 1, second = !flat && next.length < 4 && v.type !== "ord" ? next : [];
    if (flat) out.push(s(v.text ? "sameWord" : "same", { p: pc(top[0].x) }));
    else out.push(s(v.text ? "topWord" : v.type === "multi" ? "topMulti" : "top", { n: b.n, list: names(top.map(p => item(p.c, p.x)), t) }) + (second.length ? s("next", { list: names(second.map(p => item(p.c, p.x)), t) }) : ""));
    // The right answer of a quiz, with how many chose it unless the sentence before has just said so
    const right = list.filter(p => R.right && R.right.includes(p.c.key)), told = [...top, ...second];
    if (right.length) out.push(s("right", { list: names(right.map(p => (told.includes(p) ? q(w.cat(p.c)) : item(p.c, p.x))), t) }));
    if (v.two && R.middle != null) out.push(s("sides", { hi: share(side(b, p => p > R.middle)), lo: share(side(b, p => p < R.middle)), a: q(poleOf(v, 1)), b: q(poleOf(v, -1)) }));
    return out;
  }
  if (R.vars.length > 1 && !R.group) {
    if (pts) {
      const e = ends(R.bands, x => meanOf(x), x => fixed(x, 2));
      if (e && !e.flat) out.push(s("meanEnds", { hi: names(e.hi.who.map(x => q(w.band(x))), t), v1: fixed(e.hi.v, 2), lo: names(e.lo.who.map(x => q(w.band(x))), t), v2: fixed(e.lo.v, 2) }));
      const p = v.two ? ends(R.bands, x => side(x, y => y > R.middle), shown) : null;
      if (p && !p.flat) out.push(s("sideEnds", { a: q(poleOf(v, 1)), hi: names(p.hi.who.map(x => q(w.band(x))), t), v1: share(p.hi.v), lo: names(p.lo.who.map(x => q(w.band(x))), t), v2: share(p.lo.v) }));
    } else if (R.bands.length <= MANY) out.push(s("most", { list: R.bands.filter(x => x.n).map(x => say(t, "colon", { a: w.band(x), v: mostIn(x, cats, w, q, t) })).join(comma) }));
    return out;
  }
  // Groups next to each other
  if (R.vars.length === 1 && R.bands.length <= MANY) {
    const got = R.bands.filter(x => x.n);
    if (pts && !v.worded) out.push(s("meanBy", { list: got.map(x => say(t, "folkIs", { a: folkText(x.level, R, t), v: say(t, "with", { v: fixed(meanOf(x), 2), more: w.n(x.n) }) })).join(comma) }));
    else out.push(s("mostBy", { list: got.map(x => say(t, "folkIs", { a: folkText(x.level, R, t), v: mostIn(x, cats, w, q, t) })).join(comma) }));
    if (got.length === 2) {
      const gaps = cats.map((c, k) => ({ c, d: got[0].cells[k].p - got[1].cells[k].p })), e = ends(gaps, p => Math.abs(p.d), shown);
      if (e && Math.round(e.hi.v) > 0) out.push(s("gap", { a: names(e.hi.who.map(p => q(w.cat(p.c))), t), d: say(t, "points", { v: fixed(e.hi.v, 0) }) }));
    }
  } else if (R.vars.length > 1 && pts) {
    const gaps = R.vars.map((_, i) => { const own = R.bands.filter(x => x.v === i && x.n).map(x => ({ x, m: meanOf(x) })).filter(x => x.m != null); return own.length > 1 ? { x: own[0].x, d: Math.max(...own.map(o => o.m)) - Math.min(...own.map(o => o.m)) } : null; }).filter(Boolean), e = ends(gaps, p => p.d, x => fixed(x, 2));
    if (e && e.hi.v > 0.005) out.push(s("gapMean", { a: names(e.hi.who.map(p => q(w.band(p.x))), t), d: fixed(e.hi.v, 2) }));
  }
  return out;
}
const mostIn = (b, cats, w, q, t) => { const top = Math.max(...b.cells.map(c => c.k)), who = cats.filter((_, k) => b.cells[k].k === top); return top ? say(t, "with", { v: names(who.map(c => q(w.cat(c))), t), more: share((100 * top) / b.n) }) : "—"; };
/** そう思う, そう思わない: what the answers of one side have in common, the milder of them. */
function poleOf(v, way) {
  const pts = v.opts.map((o, i) => ({ o, p: v.pts[i] })).filter(x => !x.o.other), all = pts.map(x => x.p), mid = (Math.min(...all) + Math.max(...all)) / 2;
  const own = pts.filter(x => (way > 0 ? x.p > mid : x.p < mid)).sort((a, b) => Math.abs(a.p - mid) - Math.abs(b.p - mid));
  return plain(own[0] ? own[0].o.label : "");
}

function distText({ R, def, t, w, s, q, comma }) {
  const out = [], unit = R.axis.unit, all = R.cells.flat().flatMap(c => c.vals.map(x => x.v)), d = digitsOf(R.axis, all), more = c => say(t, "with", { v: w.mean(c.mean), more: [c.sd != null ? say(t, "sd", { v: sdText(c.sd, unit, d) }) : "", w.n(c.n)].filter(Boolean).join(comma) });
  if (!R.several && !R.group) { const c = R.cells[0][0]; return [s("dist", { m: more(c), med: w.num(c.med), lo: w.num(c.min), hi: w.num(c.max) })]; }
  const gapText = (a, b) => (unit ? valueText(Math.abs(a - b), "time") : fixed(Math.abs(Number(a.toFixed(d)) - Number(b.toFixed(d))), d));
  if (!R.several) {
    const got = R.xs.map((x, i) => ({ x, c: R.cells[i][0] })).filter(p => p.c.n);
    if (got.length <= MANY) out.push(s("meanBy", { list: got.map(p => say(t, "folkIs", { a: folkText(p.x, R, t), v: more(p.c) })).join(comma) }));
    if (got.length === 2) { if (!def.test || !R.test) out.push(s("diff", { d: gapText(got[0].c.mean, got[1].c.mean) })); }        // else the sentence about the test says it
    else { const e = ends(got, p => p.c.mean, w.mean); if (e && !e.flat) out.push(s("meanEnds", { hi: names(e.hi.who.map(p => q(w.level(p.x))), t), v1: w.mean(e.hi.v), lo: names(e.lo.who.map(p => q(w.level(p.x))), t), v2: w.mean(e.lo.v) })); }
    return out;
  }
  const rows = R.xs.map((x, i) => ({ x, l: R.cells[i] }));
  if (!R.group) {
    const got = rows.filter(p => p.l[0].n), e = ends(got, p => p.l[0].mean, w.mean);
    if (got.length <= 3) out.push(s("meanOf", { list: got.map(p => say(t, "colon", { a: q(w.place(p.x)), v: more(p.l[0]) })).join(comma) }));
    else if (e && !e.flat) out.push(s("meanEnds", { hi: names(e.hi.who.map(p => q(w.place(p.x))), t), v1: w.mean(e.hi.v), lo: names(e.lo.who.map(p => q(w.place(p.x))), t), v2: w.mean(e.lo.v) }));
    return out;
  }
  const gaps = rows.map(p => ({ ...p, got: p.l.map(c => c.mean).filter(m => m != null) })).filter(p => p.got.length > 1).map(p => ({ ...p, d: Math.max(...p.got) - Math.min(...p.got) })), e = ends(gaps, p => p.d, x => fixed(x, d == null ? 0 : d));
  if (e && e.hi.v > 0) out.push(s("gapMean", { a: names(e.hi.who.map(p => q(w.place(p.x))), t), d: unit ? valueText(e.hi.v, "time") : fixed(e.hi.v, d) }));
  return out;
}

function pairText({ R, def, t, w, s, comma }) {
  const last = R.xs.length - 1, d = digitsOf(R.axis, R.folk.flatMap(p => p.v)), unit = R.axis.unit, change = (a, b) => { const x = unit || (def.test && R.test) ? b - a : Number(b.toFixed(d)) - Number(a.toFixed(d)); return { v: unit ? valueText(Math.abs(x), "time") : fixed(Math.abs(x), d), way: Math.abs(x) < 1e-9 ? "same" : x > 0 ? "up" : "down" }; };
  const out = R.series.map((l, j) => {
    const a = R.cells[0][j], b = R.cells[last][j];
    if (!a.n) return "";
    const c = change(a.mean, b.mean), vars = { a: w.mean(a.mean), b: w.mean(b.mean), d: c.v, n: a.n };
    return R.group ? s("pairBy." + c.way, { ...vars, who: folkText(l, R, t) }) : s("pair." + c.way, vars);
  });
  const all = R.folk.length;
  if (all) out.push(s("moves", { up: R.moves.up, same: R.moves.same, down: R.moves.down, n: all }));
  return out;
}

function xyText({ R, t, w, s, comma }) {
  const one = f => (f ? say(t, "with", { v: `r = ${fixed(f.r, 2)}`, more: [f.n > 3 ? say(t, "ci", { a: fixed(f.lo, 2), b: fixed(f.hi, 2) }) : "", w.n(f.n)].filter(Boolean).join(comma) }) : "—");
  if (!R.group) return [R.fits[0] ? s("r", { v: one(R.fits[0]) }) : ""];
  return [s("rBy", { list: R.series.map((l, i) => ({ l, f: R.fits[i] })).filter(p => p.f).map(p => say(t, "folkIs", { a: folkText(p.l, R, t), v: one(p.f) })).join(comma) })];
}

function corrText({ R, w, s, q, t }) {
  const list = R.xs.flatMap((a, i) => R.xs.slice(0, i).map((b, j) => ({ a: b, b: a, f: R.r[i][j] }))).filter(p => p.f), at = f => { const got = list.filter(p => f(p.f.r)); return got.length ? got.reduce((x, y) => (Math.abs(y.f.r) > Math.abs(x.f.r) ? y : x)) : null; };
  const pos = at(r => r > 0), neg = at(r => r < 0), name = p => ({ a: q(w.place(p.a)), b: q(w.place(p.b)), r: `r = ${fixed(p.f.r, 2)}` });
  return [pos ? s("corrPos", name(pos)) : "", neg && Math.abs(neg.f.r) >= 0.1 ? s("corrNeg", name(neg)) : ""];
}

/** The difference and its test, as in a paper. */
export function testText(R, def, t, w = figWords(R, def, t)) {
  const T = R.test, s = (key, vars) => say(t, "test." + key, vars), p = pText(T.p), one = (v, d = 2) => fixed(v, d);
  const values = R.cells ? R.cells.flat().flatMap(c => c.vals.map(x => x.v)) : [], unit = R.axis ? R.axis.unit : "", d = digitsOf(R.axis, values), val = v => (unit ? valueText(v, "time") : fixed(v, d));
  if (T.chi != null) return T.exact ? s("fisher", { p, v: one(T.v) }) : s("chi", { chi: one(T.chi), df: T.df, p, v: one(T.v) }) + (T.few > T.cells * 0.2 ? s("few") : "");
  if (T.kind === "two") return s("two", { a: w.level(R.xs[0]), b: w.level(R.xs[1]), d: val(T.diff), lo: val(T.lo), hi: val(T.hi), t: one(T.t), df: one(T.df, 1), p, es: one(T.d) });
  if (T.kind === "same") return s("same", { d: val(T.diff), lo: val(T.lo), hi: val(T.hi), t: one(T.t), df: T.df, p, es: one(T.d) });
  if (T.kind === "many") return s("many", { f: one(T.f), df1: T.df1, df2: one(T.df2, 1), p, es: bare(T.eta) });
  return s("r", { t: Number.isFinite(T.t) ? one(T.t) : "∞", df: T.df, p, rho: one(T.rho) });
}

export const textOf = (R, def, t) => (def.note ? def.note.split("\n").filter(x => x.trim()) : resultText(R, def, t));

/** The result in a few words, under a small figure among others: how many were right, where that is known. */
export function shortText(R, def, t) {
  const b = R.bands && R.bands.length === 1 ? R.bands[0] : null, v = R.vars[0];
  if (def.note || !b || !b.n || !v || v.type === "multi" || !R.right || !R.right.length) return textOf(R, def, t);
  return [say(t, "rightOf", { n: b.n, k: sum(R.cats.map((c, i) => (R.right.includes(c.key) ? b.cells[i].k : 0))) })];
}

// ---------------------------------------------------------------- the table and the CSV

/** { head: [text], rows: [[text | { text, note }]] } */
export function tableOf(R, def, t) {
  if (!R.kind || !R.people) return { head: [], rows: [] };
  const w = figWords(R, def, t), h = key => say(t, "tbl." + key), fam = FAMILY[R.kind], cell = x => (x.n ? { text: `${fixed(x.p, 1)}%`, note: String(x.k) } : "—");
  if (R.kind === "rate") {
    const some = R.bands.length > 1, all = rateNames(R, def, t), rows = R.cats.map(c => all.get(c.id)), of = x => `${x.k}/${x.n}`;
    return { head: [h("item"), h("right"), ...(some ? R.bands.map(w.bandFull) : [h("rate"), ...(def.share ? [h("ci")] : []), h("nRight")])],
      rows: rows.map((x, k) => [x.brief, x.right, ...(some ? R.bands.map(b => { const c = b.cells[k]; return c.n ? { text: `${fixed(c.p, 1)}%`, note: of(c) } : "—"; })
        : [b => (b.n ? `${fixed(b.p, 1)}%` : "—"), ...(def.share ? [b => (b.n ? `${fixed(b.lo, 1)}–${fixed(b.hi, 1)}%` : "—")] : []), of].map(f => f(R.bands[0].cells[k])))]) };
  }
  if (fam === "count") {
    if (R.bands.length === 1) return { head: [h("answer"), h("p"), ...(def.share ? [h("ci")] : []), h("n")], rows: R.cats.map((c, k) => { const x = R.bands[0].cells[k]; return [w.cat(c), x.n ? `${fixed(x.p, 1)}%` : "—", ...(def.share ? [x.n ? `${fixed(x.lo, 1)}–${fixed(x.hi, 1)}%` : "—"] : []), String(x.k)]; }) };
    if (R.cats.length <= 8) return { head: [h("item"), ...R.cats.map(w.cat), h("n")], rows: R.bands.map(b => [w.bandFull(b), ...b.cells.map(cell), String(b.n)]) };
    return { head: [h("answer"), ...R.bands.map(w.bandFull)], rows: R.cats.map((c, k) => [w.cat(c), ...R.bands.map(b => cell(b.cells[k]))]) };
  }
  if (fam === "dist" || fam === "pair") {
    const unit = R.axis.unit, values = R.cells.flat().flatMap(c => c.vals.map(x => x.v)), d = digitsOf(R.axis, values), more = def.err === "se" || def.err === "ci" ? def.err : "";
    const line = (name, c) => [name, w.mean(c.mean), c.sd == null ? "—" : sdText(c.sd, unit, d), ...(more ? [c[more] == null ? "—" : more === "se" ? sdText(c.se, unit, d) : `${w.mean(c.mean - c.ci)}–${w.mean(c.mean + c.ci)}`] : []), w.num(c.med), c.n ? `${w.num(c.q1)}–${w.num(c.q3)}` : "—", c.n ? `${w.num(c.min)}–${w.num(c.max)}` : "—", String(c.n)];
    const rows = R.xs.flatMap((x, i) => R.series.map((s, j) => line([w.place(x), R.group && x.v ? w.level(s) : ""].filter(Boolean).join(say(t, "sep")) || titleOf(R, { ...def, title: "" }, t), R.cells[i][j])));
    return { head: [R.group && !R.several && fam === "dist" ? h("group") : h("item"), h("mean"), h("sd"), ...(more ? [h(more === "se" ? "se" : "ciMean")] : []), h("med"), h("iqr"), h("range"), h("n")], rows };
  }
  if (fam === "xy") return { head: [R.group ? h("group") : h("item"), "r", h("ci"), h("slope"), h("cut"), h("rho"), h("n")], rows: R.series.map((l, i) => { const f = R.fits[i]; return [R.group ? w.level(l) : say(t, "all"), ...(f ? [fixed(f.r, 2), `${fixed(f.lo, 2)}–${fixed(f.hi, 2)}`, valueText(f.b, "", 2), valueText(f.a, "", 2), fixed(f.rho, 2), String(f.n)] : ["—", "—", "—", "—", "—", "—"])]; }) };
  return { head: [h("item"), ...R.xs.map(x => w.tag(x))], rows: R.xs.map((x, i) => [`${w.tag(x)} ${w.place(x)}`, ...R.xs.map((_, j) => (i === j ? "" : R.r[i][j] ? fixed(R.r[i][j].r, 2) : "—"))]) };
}

const round = v => (v == null || !Number.isFinite(v) ? "" : Number(v.toFixed(4)));
/** Lines for a CSV: what it is, the sentences, the numbers, and for figures of values one line per respondent (their number
 *  as in the CSV of all answers). */
export function csvLines(R, def, t, { title, about = [], text = [] }) {
  const w = figWords(R, def, t), h = key => say(t, "tbl." + key), fam = FAMILY[R.kind];
  const units = [...new Set([R.axis, R.x && R.x.axis, R.y && R.y.axis].map(a => a && a.unit).filter(Boolean))];        // times are numbers here: of what?
  const lines = [[title], ...about.map(a => [].concat(a)), ...text.map(p => [p.replace(/\u00a0/g, " ")]), ...units.map(u => [say(t, "csv." + u)]), []];
  if (!R.kind || !R.people) return lines;
  if (R.kind === "rate") {
    lines.push([h("item"), h("right"), ...(R.group ? [h("group")] : []), h("nRight"), h("total"), `${h("rate")} (%)`, `${h("ciLo")} (%)`, `${h("ciHi")} (%)`]);
    const all = rateNames(R, def, t);
    for (const b of R.bands) b.cells.forEach((c, k) => { const x = all.get(R.cats[k].id); lines.push([x.brief, x.right, ...(R.group ? [w.level(b.level)] : []), c.k, c.n, round(c.p), round(c.lo), round(c.hi)]); });
    return lines;
  }
  if (fam === "count") {
    lines.push([h("item"), h("answer"), h("n"), h("total"), `${h("p")} (%)`, `${h("ciLo")} (%)`, `${h("ciHi")} (%)`]);
    for (const b of R.bands) b.cells.forEach((c, k) => lines.push([w.bandFull(b) || titleOf(R, { ...def, title: "" }, t), w.cat(R.cats[k]), c.k, c.n, round(c.p), round(c.lo), round(c.hi)]));
    return lines;
  }
  if (fam === "corr") { const tb = tableOf(R, def, t); return [...lines, tb.head, ...tb.rows.map((r, i) => [r[0], ...R.xs.map((_, j) => (i === j ? 1 : R.r[i][j] ? round(R.r[i][j].r) : ""))])]; }
  if (fam === "xy") {
    const tb = tableOf(R, def, t);
    lines.push([tb.head[0], "r", h("ciLo"), h("ciHi"), h("slope"), h("cut"), h("rho"), h("n")], ...R.series.map((l, i) => { const f = R.fits[i]; return [R.group ? w.level(l) : say(t, "all"), ...(f ? [f.r, f.lo, f.hi, f.b, f.a, f.rho].map(round) : ["", "", "", "", "", ""]), f ? f.n : 0]; }));
    lines.push([], [plain(t("csv.no")), ...(R.group ? [h("group")] : []), varName(R.x.v, def, t), varName(R.y.v, def, t)]);
    for (const p of [...R.pts].sort((a, b) => a.no - b.no)) lines.push([p.no || "", ...(R.group ? [w.level(R.series[p.s])] : []), round(p.x), round(p.y)]);
    return lines;
  }
  lines.push([h("item"), ...(R.group && R.xs[0].v ? [h("group")] : []), h("mean"), h("sd"), h("se"), h("ciHalf"), h("med"), h("q1"), h("q3"), h("min"), h("max"), h("n")]);
  R.xs.forEach((x, i) => R.series.forEach((s, j) => { const c = R.cells[i][j]; lines.push([w.place(x) || titleOf(R, { ...def, title: "" }, t), ...(R.group && x.v ? [w.level(s)] : []), ...[c.mean, c.sd, c.se, c.ci, c.med, c.q1, c.q3, c.min, c.max].map(round), c.n]); }));
  const own = new Map(), key = (no, g) => `${no}|${g}`;
  R.xs.forEach((x, i) => R.series.forEach((s, j) => R.cells[i][j].vals.forEach(({ no, v }) => { const g = R.group ? w.level(x.v ? s : x) : "", k = key(no, g); if (!own.has(k)) own.set(k, { no, g, v: R.xs.map(() => "") }); own.get(k).v[x.v ? i : 0] = round(v); })));
  lines.push([], [plain(t("csv.no")), ...(R.group ? [h("group")] : []), ...(R.xs[0].v ? R.xs.map(w.place) : [titleOf(R, { ...def, title: "" }, t)])]);
  for (const o of [...own.values()].sort((a, b) => a.no - b.no)) lines.push([o.no || "", ...(R.group ? [o.g] : []), ...(R.xs[0].v ? o.v : [o.v[0]])]);
  return lines;
}

// ---------------------------------------------------------------- the picture with everything

/** A figure with what was played, its table, the result in words and how to read it, as one SVG string. */
export function figReport(R, def, t, { eyebrow = "", sub = [], width = 760, form = null } = {}) {
  const w = figWords(R, def, t);
  return reportSvg({
    eyebrow, title: w.title, sub: [...sub, ...w.sub],
    charts: [{ svg: figSvg(R, { ...def, parts: { ...def.parts, title: false, note: false } }, { width, pal: LIGHT, words: w }), played: form && def.parts.stimulus ? playedText(form, R, def, t) : [] }],
    table: tableOf(R, def, t), summary: textOf(R, def, t), notes: [howText(R, { ...def, parts: { ...def.parts, title: true } }, t).join(say(t, "sp"))],
    heads: { summary: plain(t("rep.text")), notes: plain(t("rep.how")) }, foot: plain(t("rep.foot")),
  });
}

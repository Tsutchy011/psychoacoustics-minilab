// One picture for each section of a survey, to hand out after class: all of its questions as small figures, with what was
// played and the result in a few words under each of them, in one or two columns (js/report.js, reportSvg with cols).
// A question that has figures on the page of 統計の図 stands here as the teacher has made them; the others get the usual figure
// without one being made for them on that page (those with the same choices in the style of the one that is there). Answers in
// words are only shown where the teacher has made a figure of them, or has chosen the question for the sheet: what students
// wrote is not handed out by itself.
//   sheetsOf(form, defs, ctx, { split, take, offer, looks }) → [{ id, title, section, head, heads, figs: [{ key, def, own, R, no, made, written, head }], more }]
//     one sheet for each section with something to show; split: one for each heading (a text item with a title) in it;
//     heads: those of its section that it can be split by, [] where it cannot
//     key: "f:g1", a figure of the page; "q:e1", the usual one of a question; made: it is one of the page; written: of answers
//     in words; take: the keys of those that the teacher has chosen; offer: more has the others, and there is a sheet, too,
//     for a section (or a heading) that has nothing else; own: the figure of the page (or the usual one); def: as it is drawn
//     here, with the look that the teacher has chosen for this picture (looks: by key)
//   sheetSvg(form, sheet, t, { ctx, options, eyebrow, day, made, keyed }) → "<svg …>"
//     options: cleanSheet(); day: when it was answered; made: a line that says that the numbers are made up; keyed: the place of
//     each figure can be pressed (data-key), for the dialog
// No DOM code (the tests run it in Node).

import { LIGHT } from "../charts.js";
import { chartRoom, reportSvg } from "../report.js";
import { widthOf } from "../svg-text.js";
import { plain } from "../wrap-ja.js";
import { namedPages, questions } from "./form.js";
import { FAMILY, cleanLook, drawsItself, figureOf, firstFig, seriesOf, withLook } from "./figure.js";
import { figSvg, roomFor } from "./figure-chart.js";
import { aboutText, figWords, howText, playedText, shortText, tableOf } from "./figure-text.js";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const say = (t, key, vars) => plain(t("svf." + key, vars));

/** What a sheet can hold besides the figures. */
export const SHEET_PARTS = ["title", "stimulus", "text", "table"];
/**
 * The choices of the dialog. cols: 0 (by the number of figures) | 1 | 2; split: one picture per heading; every: also the
 * choices that nobody made; parts; skip: the keys of figures that are left out; take: of written questions that are in it;
 * looks: { key: the kind and style of a figure in these pictures, where it is not the one of the page }.
 */
const KEY = /^[fq]:[\w$#.~-]{1,40}$/;
export function cleanSheet(raw) {
  const r = isObj(raw) ? raw : {}, p = isObj(r.parts) ? r.parts : {}, keys = (l, form) => (Array.isArray(l) ? [...new Set(l.filter(k => typeof k === "string" && form.test(k)))].slice(0, 200) : []);
  return {
    cols: [1, 2].includes(r.cols) ? r.cols : 0, split: r.split === true, every: r.every === true,
    parts: { title: p.title !== false, stimulus: p.stimulus !== false, text: p.text !== false, table: p.table === true },
    skip: keys(r.skip, KEY), take: keys(r.take, /^q:[\w-]{1,40}$/),
    looks: Object.fromEntries(keys(isObj(r.looks) ? Object.keys(r.looks) : [], KEY).map(k => [k, cleanLook(r.looks[k])]).filter(([, l]) => Object.keys(l).length)),
  };
}

/** The choices without those for one figure: a new one has the number that another had. */
export function withoutFig(raw, key) {
  const o = cleanSheet(raw), looks = { ...o.looks };
  delete looks[key];
  return { ...o, looks, skip: o.skip.filter(k => k !== key) };
}

/** The question that a figure's variable belongs to: "q6" of "q6.r1", "q9" of "q9#". */
const questionOf = id => id.replace(/[.#].*$/, "");

export function sheetsOf(form, defs, ctx, { split = false, take = [], offer = false, looks = {} } = {}) {
  const secs = namedPages(form), secOf = new Map(secs.flatMap((s, i) => s.items.map(it => [it.id, i]))), nos = new Map(questions(form).map((q, i) => [q.id, i + 1]));
  // Where a figure of the page belongs: with the last of its questions (before and after: where both have been asked); the
  // points of a quiz come at the end
  const own = secs.map(() => []);
  for (const d of defs) {
    const qs = d.of.map(questionOf).filter(id => secOf.has(id));
    if (d.of.length) own[qs.length ? Math.max(...qs.map(id => secOf.get(id))) : secs.length - 1].push({ d, qs });
  }
  const work = def => figureOf(form, def, ctx.rows, ctx), out = [];
  secs.forEach((sec, i) => {
    const covered = new Set(own[i].flatMap(o => o.qs)), parts = [{ head: "", id: "", figs: [], more: [] }], part = () => parts[parts.length - 1], placed = new Set();
    // A word that only one person wrote is on a sheet where the teacher has said so, not by itself
    const fig = (key, its, no, made, written = false) => {
      const look = looks[key] || {}, shown = looks[key] ? withLook(form, its, look, ctx) : its;
      let def = shown.rare ? shown : { ...shown, rare: "off" }, R = work(def);
      if (look.kind && R.kind !== look.kind) { def = { ...def, kind: its.kind }; R = work(def); }           // it cannot be drawn so (any more)
      return { key, own: its, def, R, no, made, written };
    };
    const add = f => part().figs.push({ ...f, head: part().figs.length ? "" : part().head });
    for (const it of sec.items) {
      if (it.type === "text" && plain(it.title || "").trim()) parts.push({ head: plain(it.title).trim(), id: it.id, figs: [], more: [] });
      for (const o of own[i]) if (!placed.has(o) && o.qs.includes(it.id)) { placed.add(o); add(fig("f:" + o.d.id, o.d, nos.get(it.id), true)); }
      if (!nos.has(it.id) || covered.has(it.id)) continue;
      const key = "q:" + it.id, written = !drawsItself(form, it.id), usual = () => fig(key, firstFig(form, it.id, defs, ctx), nos.get(it.id), false, written);
      if (!written || take.includes(key)) add(usual()); else if (offer) part().more.push(usual());
    }
    for (const o of own[i]) if (!placed.has(o)) add(fig("f:" + o.d.id, o.d, 0, true));
    const section = { id: sec.id, title: plain(sec.title || "").trim() }, full = parts.filter(p => p.figs.length), heads = full.length > 1 ? full.map(p => p.head) : [];
    const sheet = (id, head, list) => out.push({ id, section, head, heads, figs: list.flatMap(p => (head ? p.figs.map(f => ({ ...f, head: "" })) : p.figs)), ...(offer ? { more: list.flatMap(p => p.more) } : {}) });
    const some = offer ? parts.filter(p => p.figs.length || p.more.length) : full;
    if (split && heads.length) for (const p of some) sheet(`${sec.id}/${p.id}`, p.head, [p]);
    else if (some.length) sheet(String(sec.id || ""), "", some);
  });
  return out.map(s => ({ ...s, title: [s.section.title || plain(form.title || "").trim(), s.head].filter(Boolean).join("\u3000") }));
}

/** The figures of a sheet that are drawn: those that the teacher has not left out, and that have answers. */
export const figsIn = (sheet, options) => sheet.figs.filter(f => !options.skip.includes(f.key) && f.R.kind && f.R.people > 0);
export const colsOf = (sheet, options) => options.cols || (figsIn(sheet, options).length > 3 ? 2 : 1);

/** Choices that nobody made, but for the right ones and for answers that stand in an order (a scale is shown as a whole). */
function unmade(R, def) {
  if (FAMILY[R.kind] !== "count" || R.yes || !R.vars.every(v => ["cat", "multi"].includes(v.type) && !v.text)) return [];
  return R.cats.filter((c, i) => c.key.includes("=") && !def.mark.includes(c.key) && !(R.right || []).includes(c.key) && R.bands.every(b => !b.cells[i].k)).map(c => c.key);
}
/** The keys that one name on a figure stands for: every question of a figure has its own (js/survey/figure.js, hide). */
const keysOf = (R, key) => { const o = key.slice(key.indexOf("=") + 1); return [...new Set(R.vars.map(v => `${v.key}=${o}`))]; };

/** One figure with what the sheet needs of it. */
function piece(form, f, t, { ctx, options, cols }) {
  const gone = options.every ? [] : unmade(f.R, f.def).flatMap(k => keysOf(f.R, k)), def = gone.length ? { ...f.def, hide: [...f.def.hide, ...gone] } : f.def;
  const R = gone.length ? figureOf(form, def, ctx.rows, ctx) : f.R, words = figWords(R, def, t);
  // (bars that stand may get a little smaller, so that questions of one kind stay side by side)
  const several = !!R.group || R.vars.length > 1, room = chartRoom(cols) * (R.kind === "column" ? 1.2 : 1) + 24, wide = cols > 1 && !["scatter"].includes(R.kind) && !(R.kind === "pair" && !R.group) && (several || roomFor(R, def, words) > room);
  return { f, def, R, words, wide, gone: gone.length > 0 };
}
/** Bars of questions with the same choices: the same ends, so that equal shares are equally long. */
function alikeBars(form, list) {
  const bars = list.filter(x => ["bar", "column"].includes(x.R.kind) && !x.wide && x.R.bands.length === 1 && x.def.of.length === 1), out = new Map();
  for (const set of seriesOf(form)) for (const kind of ["bar", "column"]) for (const unit of ["p", "n"]) {
    const some = bars.filter(x => x.R.kind === kind && (x.def.unit === "n") === (unit === "n") && set.ids.includes(x.def.of[0]));
    if (some.length < 2) continue;
    const value = (x, c) => (unit === "n" ? c.k : Math.max(c.p || 0, x.def.share ? c.hi || 0 : 0)), all = some.flatMap(x => x.R.bands[0].cells.map(c => ({ x, c }))), at13 = s => widthOf(s, 13);
    const same = { top: Math.max(...all.map(({ x, c }) => value(x, c))), names: Math.max(...some.flatMap(x => x.R.cats.map(c => at13(x.words.cat(c))))), values: Math.max(...all.map(({ x, c }) => at13(x.words.share(unit === "n" ? c.k : c.p)))) };
    for (const x of some) out.set(x, same);
  }
  return out;
}

export function sheetSvg(form, sheet, t, { ctx, options, eyebrow = "", day = "", made = "", keyed = false, pal = LIGHT }) {
  const cols = colsOf(sheet, options), list = figsIn(sheet, options).map(f => piece(form, f, t, { ctx, options, cols })), same = alikeBars(form, list), on = options.parts;
  // A heading stays with the first figure under it that is there
  let head = "";
  const heads = new Map();
  for (const f of sheet.figs) { if (f.head) head = f.head; if (head && list.some(x => x.f === f)) { heads.set(f, head); head = ""; } }
  const charts = list.map(x => ({
    key: keyed ? x.f.key : "", head: heads.get(x.f) || "", title: on.title ? x.words.title : "", sub: [aboutText(x.R, { ...x.def, hide: x.f.def.hide }, t, { people: false })].filter(Boolean), wide: x.wide,
    svg: figSvg(x.R, { ...x.def, ratio: "", parts: { ...x.def.parts, title: false, note: false, stimulus: false } }, { width: chartRoom(cols, x.wide || cols === 1), pal: { ...pal, chartBg: "#FFFFFF" }, words: { ...x.words, value: "" }, same: same.get(x) || {} }),
    played: on.stimulus && x.def.parts.stimulus ? playedText(form, x.R, x.def, t) : [],
    text: on.text ? shortText(x.R, x.def, t) : [],
    table: on.table ? tableOf(x.R, x.def, t) : null,
  }));
  // How to read them: every sentence once; that the coloured one is right, where bars show it, in the words of bars
  const right = say(t, "how.right"), how = [...new Set(list.flatMap(x => howText(x.R, { ...x.def, parts: { ...x.def.parts, title: true } }, t)))];
  const bars = list.filter(x => howText(x.R, x.def, t).includes(right)).every(x => ["bar", "column"].includes(x.R.kind));
  const notes = [...how.map(s => (s === right && bars ? say(t, "sheet.right") : s)), list.some(x => x.gone) ? say(t, "sheet.none") : ""].filter(Boolean).join(say(t, "sp"));
  const qs = new Set(sheet.figs.flatMap(f => f.def.of.map(questionOf))), people = ctx.rows.filter(r => [...qs].some(id => r.answers[id] != null)).length || ctx.rows.length;
  return reportSvg({
    cols, eyebrow, title: sheet.title, sub: [[day, say(t, "respondents", { n: people })].filter(Boolean).join(say(t, "gap")), made].filter(Boolean),
    charts, notes: [notes], foot: say(t, "sheet.foot"),
  }, { pal });
}

/** How many pixels a picture gets for each unit: 1920 across for two columns, 1080 for one (a phone); a very long one less,
 *  so that every browser can draw it. */
export function sheetScale(svg) {
  const [w, h] = (svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) || [0, 500, 500]).slice(1).map(Number);
  return Math.max(1, Math.min((w > 600 ? 1920 : 1080) / w, 16000 / h, Math.sqrt(16e6 / (w * h))));
}

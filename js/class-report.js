// The class results of a mini experiment around its chart (js/share.js): the table of values, how to read the chart, the
// result in sentences, and 結果のまとめ, one picture with all of them to share with the class (js/report.js draws it).
//   classTable(st, spec, t)     → { head: [text], rows: [[cell]] }     cell: a text, or { text, note } (note: small, after it)
//   chartNotes(spec, n, t)      → [sentence]
//   classWords(st, spec, t)     → [sentence]                           what the experiment's spec.js says about its results
//   classReport(recs, spec, t, { eyebrow, title, sub, summary, more }) → "<svg …>"
//   classPicture(recs, spec, t, { exp, lang, cls, times, unread, day, summary }) → { svg, name }: the same for a handout, with
//                                                                      what stands over it, and the name of its file
//   readClass(items, spec)      → { recs, times, unread }              the results of a handout, as the server gave them
// No DOM code (the tests run it in Node).

import { fmt, summarize } from "./stats.js";
import { chartSvg, matrixOf, matrixSvg, LIGHT } from "./charts.js";
import { daysText, fileName, reportSvg } from "./report.js";
import { plain } from "./wrap-ja.js";

const num = v => fmt(v).replace(/^-/, "−");

/** The table of values: one row per condition; for a grid of conditions, how many people gave each answer. */
export function classTable(st, spec, t) {
  const ch = spec.chart;
  if (st.grid) {
    const share = (v, n) => (n ? t("tbl.share", { n: v, p: Math.round(v / n * 100) }) : "—");
    return { head: [t("tbl.cond"), t("tbl.n"), ...ch.answers.map(a => t(a.label))], rows: st.grid.map(r => [r.label, String(r.n), ...r.c.map(v => share(v, r.n))]) };
  }
  const multi = ch.series.length > 1, hasMiss = !!ch.missLabel, hasRef = ch.type === "cat" && ch.cats.some(c => c.ref);
  const head = [t("tbl.cond"), t("tbl.n"), t("tbl.value"), t("tbl.ci"), t("tbl.range")];
  if (hasRef) head.push(t("tbl.ref"));
  if (hasMiss) head.push(t(ch.missLabel));
  const rows = ch.series.flatMap(sr => st[sr.id].map(r => {
    const u = sr.unit != null ? sr.unit : (ch.unit || "");
    const name = (sr.single ? t(sr.label) : (multi && sr.label ? t(sr.label) + " · " : "") + r.label).replace(/\n/g, t("share.sp"));
    const span = (a, b) => (a == null ? "—" : t("tbl.span", { a: num(a), b: num(b) }) + u);
    const row = [name, String(r.n), { text: r.v == null ? "—" : num(r.v) + u, note: t("stat." + (sr.stat || ch.stat)) }, span(r.ciLo, r.ciHi), span(r.min, r.max)];
    if (hasRef) row.push(r.ref ? r.ref + u : "—");
    if (hasMiss) row.push(t("tbl.people", { n: r.miss }));
    return row;
  }));
  return { head, rows };
}

/** How to read the chart, in sentences. */
export function chartNotes(spec, n, t) {
  const ch = spec.chart;
  if (ch.type === "grid") return [t("share.noteGrid"), t("share.noteN", { n })];
  const stat = t("stat." + ch.stat);
  return [
    t(ch.type === "cat" ? "share.noteCat" : "share.noteXy", { stat }),
    t("share.noteCi", { stat, how: t("ci." + ch.stat), dir: t(ch.swap ? "share.dirH" : "share.dirV") }),
    ch.stat === "median" ? t("share.noteMedian") : "",
    t("share.noteN", { n }),
  ].filter(Boolean);
}

/** The result in sentences; nothing when the experiment has none, or too few results. */
export const classWords = (st, spec, t) => [spec.summary ? spec.summary(st, t) : ""].filter(Boolean);

/** The table of the picture: without the conditions nobody took part in; a kind of value that is the same in every row
 *  goes into the head (中央値 instead of 代表値). */
function pictureTable(st, spec, t) {
  const all = classTable(st, spec, t), { head } = all;
  if (st.grid) return all;
  const some = spec.chart.series.flatMap(sr => st[sr.id].map(r => r.n > 0 || r.miss > 0)), rows = all.rows.filter((_, i) => some[i]);
  const kinds = new Set(rows.map(r => r[2].note));
  const kind = String([...kinds][0] || ""), name = kind.charAt(0).toUpperCase() + kind.slice(1);
  return kinds.size > 1 ? { head, rows } : { head: head.map((h, i) => (i === 2 ? name : h)), rows: rows.map(r => r.map((c, i) => (i === 2 ? c.text : c))) };
}

/**
 * The picture. eyebrow: the class; title: the experiment; sub: the day and the number of people; summary: the sentences
 * (the teacher may have rewritten them); more: further notes (results that could not be used).
 */
export function classReport(recs, spec, t, { eyebrow = "", title = "", sub = [], summary = null, more = [] } = {}) {
  const st = summarize(recs, spec, t), charts = [{ svg: chartSvg(recs, st, spec, { width: 760, t, pal: LIGHT }) }];
  if (spec.chart.matrix) {
    const mat = matrixOf(recs, spec);
    if (Object.values(mat).some(d => d.n)) charts.push({ title: plain(t("share.matrix")), svg: matrixSvg(mat, spec, { width: 760, t, pal: LIGHT }) });
  }
  return reportSvg({
    eyebrow, title, sub, charts, table: pictureTable(st, spec, t), summary: summary || classWords(st, spec, t),
    notes: [chartNotes(spec, recs.length, t).join(plain(t("share.sp"))), ...more],
    heads: { summary: plain(t("rep.text")), notes: plain(t("rep.how")) }, foot: plain(t("rep.foot")),
  });
}

/** The results that count (not taken out by the teacher): read, when they were sent, and how many cannot be read (sent before
 *  the experiment changed its measurement). */
export function readClass(items, spec) {
  const used = [...items].filter(i => !i.omit), recs = used.map(i => spec.parse(i.value)).filter(Boolean);
  return { recs, times: used.map(i => i.updated_at), unread: used.length - recs.length };
}

/** 結果のまとめ of an experiment. cls: the title of the class; times: when the results came; day: 20261225, for the file. */
export function classPicture(recs, spec, t, { exp, lang, cls = "", times = [], unread = 0, day = "", summary = null }) {
  const title = t(`exp.${exp}.title`), people = t("rep.people", { n: recs.length });
  return {
    svg: classReport(recs, spec, t, {
      eyebrow: cls || t("share.results"), title, sub: [[daysText(times, lang), people].join(lang === "ja" ? "　" : " · ")],
      summary, more: unread ? [t("share.unread", { n: unread })] : [],
    }),
    name: fileName([cls, title, t("rep.file"), day], "png"),
  };
}

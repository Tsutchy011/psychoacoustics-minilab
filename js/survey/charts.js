// Class results of one survey question, drawn as HTML (bars and tables; labels wrap on phones).
// Used on the teacher's results page and on the student page (for the results students may see).
//   resultNode(q, r, opts) → an element
//     q: the question (js/survey/form.js); r: its result (js/survey/aggregate.js, or a student view item)
//     opts.t: the page's t(); opts.key: the quiz key (marks the right answer), of a grid also right answers that the teacher
//     has given on the results page (js/survey/rights.js); opts.mine: this student's answer; opts.teacher: also list "Other"
//     texts, and of a grid with a key how many were right (teacher's page only)
// Styles: css/survey.css (.sv-*).

import { el } from "../util.js";
import { isOther, otherText, resultRows } from "./form.js";
import { isNumeric, isTextual } from "./aggregate.js";

export const fmtNum = v => (v == null || !Number.isFinite(v) ? "—" : Number.isInteger(v) ? String(v) : (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)));
const pct = (k, n) => (n ? Math.round((100 * k) / n) : 0);

/** One horizontal bar: label, bar, "n · p%". */
function bar(t, { label, k, n, right = false, mine = false, tone = "" }) {
  const p = pct(k, n);
  return el("div", { class: "sv-bar" + (right ? " right" : "") + (mine ? " mine" : "") + (tone ? " " + tone : "") },
    el("span", { class: "sv-bar-label ugc" },
      label,
      right ? el("span", { class: "sv-tag ok", text: t("sv.res.right") }) : null,
      mine ? el("span", { class: "sv-tag mine", text: t("sv.res.mine") }) : null),
    el("span", { class: "sv-bar-track", "aria-hidden": "true" }, k ? el("span", { class: "sv-bar-fill", style: `width:${p}%` }) : null),
    el("span", { class: "sv-bar-val num", text: `${t("sv.res.people", { n: k })} · ${t("sv.res.share", { p })}` }));
}

function bars(t, rows, n) {
  return el("div", { class: "sv-bars", role: "list" }, rows.map(r => { const b = bar(t, { ...r, n }); b.setAttribute("role", "listitem"); return b; }));
}

/**
 * Bars that are drawn again with newer answers go on from the length they had: `next` takes the place of what is in
 * `box`. The numbers beside them change at once. (The movement itself: .sv-bar-fill in css/feel.css.)
 */
export function growOn(box, next) {
  const name = b => b.querySelector(".sv-bar-label").textContent, was = new Map([...box.querySelectorAll(".sv-bar")].map(b => [name(b), fillOf(b)]));
  if (!was.size) return;                                   // drawn for the first time: as it is
  for (const b of next.querySelectorAll(".sv-bar")) {
    const fill = b.querySelector(".sv-bar-fill"), from = was.get(name(b));
    if (!fill || !was.has(name(b)) || from === fill.style.width) continue;
    growing.push([fill, fill.style.width]);
    fill.style.width = from;
  }
  if (growing.length && !frame) frame = requestAnimationFrame(() => {
    const all = growing.splice(0);
    frame = 0;
    if (all[0]) all[0][0].getBoundingClientRect();         // laid out once as they were, all of them together
    for (const [fill, to] of all) fill.style.width = to;
  });
}
const growing = [];
let frame = 0;
const fillOf = b => { const f = b.querySelector(".sv-bar-fill"); return f ? f.style.width : "0%"; };

function statsLine(t, r) {
  const parts = [];
  if (r.mean != null) parts.push(t("sv.res.mean", { v: fmtNum(r.mean) }));
  if (r.median != null) parts.push(t("sv.res.median", { v: fmtNum(r.median) }));
  if (r.sd != null && r.n > 1) parts.push(t("sv.res.sd", { v: fmtNum(r.sd) }));
  if (r.min != null && r.max != null) parts.push(t("sv.res.range", { lo: fmtNum(r.min), hi: fmtNum(r.max) }));
  return parts.length ? el("p", { class: "sv-stats", text: parts.join(" ・ ") }) : null;
}

const asSet = v => new Set(Array.isArray(v) ? v : v == null ? [] : [v]);

function choiceNode(q, r, { t, key, mine, teacher }) {
  const right = key && key.answer != null ? asSet(key.answer) : new Set();
  const my = asSet(mine);
  const rows = q.options.map(o => ({ label: o.label || "—", k: r.counts ? r.counts[o.id] || 0 : 0, right: right.has(o.id), mine: my.has(o.id) }));
  if (q.other || r.otherN) {
    const myOther = [...my].some(isOther);
    rows.push({ label: t("sv.res.other"), k: r.otherN || 0, mine: myOther, tone: "other" });
  }
  // Checkboxes: the share of people who chose each option (they may choose several).
  const node = el("div", { class: "sv-result" }, bars(t, rows, r.n));
  if (teacher && r.other && r.other.length) {
    node.append(el("details", { class: "sv-others" },
      el("summary", { text: t("sv.res.otherN", { n: r.other.length }) }),
      el("ul", { class: "sv-texts" }, r.other.map(x => el("li", { class: "ugc", text: x })))));
  }
  return node;
}

function scaleNode(q, r, { t, mine }) {
  const keys = Object.keys(r.counts || {}).map(Number).sort((a, b) => a - b);
  const label = v => {
    if (q.type === "rating") return `${v}`;
    if (v === q.lo && q.loLabel) return `${v}　${q.loLabel}`;
    if (v === q.hi && q.hiLabel) return `${v}　${q.hiLabel}`;
    return String(v);
  };
  const rows = keys.map(v => ({ label: label(v), k: r.counts[v] || 0, mine: mine === v }));
  return el("div", { class: "sv-result" + (q.type === "rating" ? " rating " + (q.icon || "star") : "") }, bars(t, rows, r.n), statsLine(t, r));
}

function gridNode(q, r, { t, key, mine, teacher }) {
  // The share of right answers of each row, and of all together. Of several ticks the counts do not tell it.
  const rated = teacher && q.type === "grid" && key && key.answer && q.rows.some(x => key.answer[x.id] != null), all = { k: 0, n: 0 };
  const share = (k, n) => el("td", { class: "sv-grid-rate" }, el("b", { class: "num", text: n ? `${pct(k, n)}%` : "—" }));
  const head = el("tr", {}, el("th", { scope: "col", class: "sr-only-text", text: t("sv.res.gridRow") }), q.cols.map(c => el("th", { scope: "col", class: "ugc", text: c.label || "—" })), rated ? el("th", { scope: "col", class: "sv-grid-rate", text: t("sv.res.rate") }) : null);
  const body = resultRows(q).map(row => {
    const counts = (r.counts && r.counts[row.id]) || {};
    const n = (r.rowsN && r.rowsN[row.id]) || 0;
    const right = key && key.answer && key.answer[row.id] != null ? asSet(key.answer[row.id]) : new Set();
    const my = mine && mine[row.id] != null ? asSet(mine[row.id]) : new Set(), hits = [...right].reduce((a, id) => a + (counts[id] || 0), 0);
    if (right.size) { all.k += hits; all.n += n; }
    return el("tr", {},
      el("th", { scope: "row", class: "ugc" }, row.label || "—", row.row ? el("span", { class: "sv-rowsub", text: `（${row.row}）` }) : null),
      q.cols.map(c => {
        const k = counts[c.id] || 0, p = pct(k, n);
        return el("td", { class: (right.has(c.id) ? "right " : "") + (my.has(c.id) ? "mine" : ""), style: `--p:${n ? k / n : 0}` },
          el("span", { class: "num", text: String(k) }), el("span", { class: "sv-pct", text: ` ${p}%` }));
      }),
      rated ? (right.size ? share(hits, n) : el("td", { class: "sv-grid-rate", text: "—" })) : null);
  });
  // Rows that are just called 1番, 2番 … leave the room to the numbers: on a phone the whole table is in sight
  const brief = resultRows(q).every(x => [...`${x.label || ""}${x.row || ""}`].length < 7);
  return el("div", { class: "sv-result" },
    el("div", { class: "tablewrap" }, el("table", { class: "sv-grid" + (brief ? " brief" : "") }, el("thead", {}, head), el("tbody", {}, body),
      rated ? el("tfoot", {}, el("tr", {}, el("th", { scope: "row", colspan: String(q.cols.length + 1), text: t("sv.res.rateAll") }), share(all.k, all.n))) : null)));
}

function histogram(values, maxBins = 8) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return [];
  const lo = v[0], hi = v[v.length - 1];
  const distinct = [...new Set(v)];
  if (distinct.length <= maxBins) return distinct.map(x => ({ label: fmtNum(x), k: v.filter(y => y === x).length }));
  // round bin widths: 1, 2, 5 × 10^k
  const raw = (hi - lo) / maxBins;
  const p10 = 10 ** Math.floor(Math.log10(raw));
  const w = [1, 2, 5, 10].map(m => m * p10).find(x => x >= raw) || raw;
  const start = Math.floor(lo / w) * w;
  const bins = [];
  for (let a = start; a <= hi; a += w) bins.push({ a, b: a + w, k: 0 });
  for (const x of v) {
    const i = Math.min(bins.length - 1, Math.floor((x - start) / w));
    bins[i].k++;
  }
  return bins.map(b => ({ label: `${fmtNum(b.a)}–${fmtNum(b.b)}`, k: b.k }));
}

function numberNode(q, r, { t }) {
  return el("div", { class: "sv-result" }, bars(t, histogram(r.values || []), r.n), statsLine(t, r));
}

function countsNode(q, r, { t, mine }) {
  const entries = Object.entries(r.counts || {});
  const top = entries.length > 12 ? [...entries].sort((a, b) => b[1] - a[1]).slice(0, 12).sort(([a], [b]) => (a < b ? -1 : 1)) : entries;
  const node = el("div", { class: "sv-result" }, bars(t, top.map(([v, k]) => ({ label: v.replace("T", " "), k, mine: mine === v })), r.n));
  if (entries.length > top.length) node.append(el("p", { class: "hint", text: t("sv.res.more", { n: entries.length - top.length }) }));
  return node;
}

/** Free text: only what the teacher chose (groups, frequent words, picked answers, a summary). */
function textNode(q, r, { t }) {
  const node = el("div", { class: "sv-result sv-text" });
  if (r.summary) node.append(el("h4", { class: "sv-sub", text: t("sv.res.summary") }), el("p", { class: "sv-summary ugc", text: r.summary }));
  if (r.cats && r.cats.length) {
    const n = r.cats.reduce((a, c) => a + c.n, 0) || r.n;
    node.append(el("h4", { class: "sv-sub", text: t("sv.res.cats") }), bars(t, r.cats.map(c => ({ label: c.name || "—", k: c.n })), n));
  }
  if (r.words && r.words.length) {
    const most = Math.max(...r.words.map(w => w.n));                 // the more people wrote a word, the larger it is
    node.append(el("h4", { class: "sv-sub", text: t("sv.res.words") }),
      el("p", { class: "sv-words" }, r.words.map(w => el("span", { class: "sv-word ugc", style: `--s:${(w.n / most).toFixed(2)}` }, w.w, el("b", { class: "num", text: String(w.n) })))));
  }
  if (r.picks && r.picks.length) {
    node.append(el("h4", { class: "sv-sub", text: t("sv.res.picks") }),
      el("ul", { class: "sv-texts" }, r.picks.map(x => el("li", { class: "ugc", text: x }))));
  }
  if (!node.childNodes.length) node.append(el("p", { class: "hint", text: t("sv.res.textOnly") }));
  return node;
}

/** The class results of one question. */
export function resultNode(q, r, opts = {}) {
  const o = { t: opts.t, key: opts.key || null, mine: opts.mine, teacher: !!opts.teacher };
  if (!r || !r.n) return el("div", { class: "sv-result empty" }, el("p", { class: "muted", text: o.t("sv.res.none") }));
  let node;
  if (q.type === "radio" || q.type === "dropdown" || q.type === "checkbox") node = choiceNode(q, r, o);
  else if (q.type === "scale" || q.type === "rating") node = scaleNode(q, r, o);
  else if (q.type === "grid" || q.type === "checkgrid") node = gridNode(q, r, o);
  else if (isNumeric(q)) node = numberNode(q, r, o);
  else if (isTextual(q)) node = textNode(q, r, o);
  else node = countsNode(q, r, o);
  node.prepend(el("p", { class: "sv-n hint", text: o.t("sv.res.respondents", { n: r.n }) }));
  return node;
}

/** The way an answer reads in a list or a CSV cell (choices by their labels). */
export function answerText(q, a, t) {
  if (a == null) return "";
  const label = id => (q.options || []).find(o => o.id === id)?.label || id;
  const col = id => (q.cols || []).find(c => c.id === id)?.label || id;
  switch (q.type) {
    case "radio":
    case "dropdown":
      return isOther(a) ? `${t("sv.res.other")}: ${otherText(a)}` : label(a);
    case "checkbox":
      return (Array.isArray(a) ? a : []).map(x => (isOther(x) ? `${t("sv.res.other")}: ${otherText(x)}` : label(x))).join(" / ");
    case "grid":
      return q.rows.filter(r => a[r.id] != null).map(r => `${r.label}: ${col(a[r.id])}`).join(" / ");
    case "checkgrid":
      return q.rows.filter(r => a[r.id] != null).map(r => `${r.label}: ${a[r.id].map(col).join("・")}`).join(" / ");
    case "date":
      return String(a).replace("T", " ");
    default:
      return String(a);
  }
}

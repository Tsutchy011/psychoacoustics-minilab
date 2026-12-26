// 統計の図, a tab of the teacher's results page (js/survey/panel.js): the teacher turns the answers into figures. Each one
// is a card with the picture, the result in sentences (which can be rewritten), the numbers, and the ways to use it
// elsewhere: as a picture, with its explanation, as a drawing, a CSV, through the clipboard, or large on a projector.
// The settings stand in the order in which one thinks of them: the questions; the kind, chosen from small pictures of
// these very answers; the groups to compare. Folded below: whose answers count, how numbers are shown, names and order,
// headings and colours. A change shows at once, and so do new answers. Before there are any, the figures are drawn from
// made-up answers and say so, so that they can be prepared before class. Nothing leaves this browser.
//   createFigures({ form, state, save, rows, anyone, ui, about, saveCsv, earlier, cats, hide, sample, open, counted })
//     → { node, button(id), count(), show(on), update(), destroy() }
//     state.figs: the definitions (js/survey/figure.js), kept by the panel; state.figFrom: the day of the handout they
//     come from, until the teacher has read the line that says so. ui: a Map with what is open, which lives as long as
//     the panel. rows(): [{ answers, dev, at, no }], the answers that count; anyone(): is there any answer at all?
//     about(): { title, survey, day } for the files; saveCsv(lines, name); earlier(): { figs, at } to start with, or null
//     cats(question), hide(question): the teacher's categories and hidden words of written answers; sample(): one
//     made-up set of answers, as stored; open(): bring this tab to the front; counted(): the number of figures changed;
//     others: a node that stands between the figures and おすすめの図 (the cards of 条件別の集計); offers(): the buttons
//     that make one of those
// Styles: .sv-fig-* in css/survey-panel.css.

import { t, lang, plain } from "../i18n.js";
import { el, put, toast, saveBlob } from "../util.js";
import { DEMO } from "../api.js";
import { breakJa } from "../wrap-ja.js";
import { palette, LIGHT, svgToPng } from "../charts.js";
import { daysText, fileName, reportSvg } from "../report.js";
import { resultWords } from "../result-words.js";
import { growFrom, icon, menuButton, OUT_MS } from "../ui.js";
import { FIGS_READ } from "../kept.js";
import { parseValue } from "./form.js";
import { addPageWords } from "./words.js";
import {
  FIG_LIMITS, FAMILY, SERIES, sourcesOf, groupings, pick, figureOf, cleanFig, newFigId, itemsOf, moved, swapped, rightOf, suggestions,
} from "./figure.js";
import { figSvg } from "./figure-chart.js";
import {
  sourceWords, valueText, varName, levelText, groupText, titleOf, figWords, resultText, textOf, tableOf, csvLines, figReport,
} from "./figure-text.js";
import ja from "./i18n/figure.ja.js";
import en from "./i18n/figure.en.js";

addPageWords("svf.", ja, en);

const w = (key, vars) => t("svf." + key, vars);
/** The same for places that draw no line breaks themselves: labels, placeholders, options, files, pictures. */
const p = (key, vars) => plain(w(key, vars));
const WIDTH = { min: 480, max: 860, phone: 640, report: 760, png: 1920 };        // of the sheet; of a saved picture in px
const SAMPLE = 24;                       // made-up respondents
const TOPS = [3, 5, 8, 10, 15, 20, 30, 40];
const COLORS = ["", "1", "2", "3", "4", "5", "6", "mono"];
/** What each kind of figure lets one choose, and in which order. */
const USES = {
  bar: ["unit", "sort", "top", "line", "values", "share"], column: ["unit", "sort", "top", "line", "values", "share"],
  donut: ["unit", "sort", "values"], stack: ["unit", "sort", "values"], likert: ["sort", "values"], heat: ["unit", "sort", "values"], cloud: ["top"],
  hist: ["unit", "stat", "bins", "line"], dots: ["sort", "stat", "line"], box: ["sort", "flip", "stat", "dots", "line"], violin: ["sort", "flip", "dots", "line"],
  mean: ["shape", "err", "sort", "flip", "dots", "line", "join", "values"], pair: ["stat", "line", "values"], scatter: ["fit"], corr: [],
};
const AXES = { bar: ["xName"], stack: ["xName"], heat: ["xName"], donut: [], cloud: [], corr: [] };        // the others: both

const copyOf = x => JSON.parse(JSON.stringify(x));
const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const without = (list, some) => list.filter(k => !some.includes(k));
const same = (a, b) => a.length === b.length && a.every(k => b.includes(k));
/** A number as it is typed: 48.2, ４８, −1, or 23:30 where the answers are times. Nothing, or something else: null. */
function toNum(s, unit) {
  const x = String(s).normalize("NFKC").replace(/[−ー–]/g, "-").trim(), m = unit ? x.match(/^(-?\d{1,3}):(\d{2})$/) : null;
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return x === "" || !Number.isFinite(Number(x)) ? null : Number(x) * (unit === "clock" ? 60 : 1);
}

// ---------------------------------------------------------------- parts of the page

const typing = a => !!a && a.matches('textarea, input:not([type="checkbox"], [type="radio"])');
/**
 * Fill a part of the settings anew. The focus stays on the same control (data-fk), and a list stays where it was scrolled
 * to (data-top). A field that is being typed in is left alone; so is an open menu while only the answers have changed.
 */
function fill(node, build, live = false) {
  const a = document.activeElement, inside = !!a && node.contains(a);
  if (inside && (typing(a) || (live && a.matches("select")))) return;
  const fk = inside ? a.dataset.fk : "", tops = [...node.querySelectorAll("[data-top]")].map(n => [n.dataset.top, n.scrollTop]);
  put(node, build());
  for (const [k, y] of tops) { const n = node.querySelector(`[data-top="${k}"]`); if (n) n.scrollTop = y; }
  let b = fk ? node.querySelector(`[data-fk="${CSS.escape(fk)}"]`) : null;
  if (b && b.disabled) b = b.parentNode.querySelector("button:not(:disabled)");
  if (b) b.focus({ preventScroll: true });
}

const field = (label, ...kids) => el("div", { class: "field sv-an-field" }, el("span", {}, label), ...kids);
/** One of a few: buttons side by side. */
const seg = (key, options, value, onPick, label) => el("div", { class: "seg sv-an-seg", role: "group", "aria-label": label, "data-testid": "fig-" + key },
  options.map(o => el("button", { type: "button", "aria-pressed": String(o.id === value), "data-value": o.id, "data-fk": `${key}:${o.id}`, onclick: () => { if (o.id !== value) onPick(o.id); } }, o.label)));
/** One of many: a menu. */
const menu = (key, options, value, onPick, label) => {
  const node = el("select", { "aria-label": label, "data-fk": key, "data-testid": "fig-" + key, onchange: () => onPick(node.value) }, options.map(o => el("option", { value: o.id, selected: o.id === value }, plain(o.label))));
  return node;
};
const flag = (key, on, onPick, label) => el("label", { class: "choice" }, el("input", { type: "checkbox", checked: on, "data-fk": key, "data-testid": "fig-" + key, onchange: e => onPick(e.target.checked) }), el("span", {}, label));
const number = (key, value, unit, onSet, label, ph = "") => {
  const node = el("input", { type: "text", inputmode: unit ? "text" : "decimal", class: "sv-fig-num", autocomplete: "off", "aria-label": label, placeholder: ph, "data-fk": key, "data-testid": "fig-" + key, oninput: () => onSet(toNum(node.value, unit)) });
  node.value = value == null ? "" : valueText(value, unit);
  return node;
};

// ---- what a mark says: under the pointer, or when it is tapped

let bubble = null;
const hush = () => { if (bubble) { bubble.remove(); bubble = null; } };
function tips(node) {
  const say = e => {
    const mark = e.target.closest && e.target.closest("[data-tip]");
    if (!mark) { hush(); return; }
    const [a, b] = mark.getAttribute("data-tip").split("\n"), home = node.closest("dialog") || document.body;
    if (!bubble || bubble.parentNode !== home) { hush(); bubble = el("div", { class: "sv-fig-tip", "aria-hidden": "true" }); home.append(bubble); }
    put(bubble, el("b", { text: a }), b ? el("span", { text: breakJa(b) }) : null);
    const r = bubble.getBoundingClientRect(), wide = document.documentElement.clientWidth;
    bubble.style.left = `${between(e.clientX - r.width / 2, 8, Math.max(8, wide - r.width - 8))}px`;
    bubble.style.top = `${e.clientY - r.height - 16 < 8 ? e.clientY + 22 : e.clientY - r.height - 16}px`;
  };
  node.addEventListener("pointermove", e => { if (e.pointerType !== "touch") say(e); });
  node.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") hush(); });
  node.addEventListener("click", say);
  return node;
}
if (typeof document !== "undefined") {
  addEventListener("scroll", hush, { passive: true, capture: true });
  document.addEventListener("pointerdown", e => { if (bubble && !(e.target.closest && e.target.closest("[data-tip]"))) hush(); }, true);
}

// ----------------------------------------------------------------

export function createFigures({
  form, state, save, rows, anyone = () => rows().length > 0, ui, about, saveCsv, earlier = () => null, cats = () => null, hide = () => [], sample = () => null,
  open = () => {}, counted = () => {}, others = null, offers = () => [],
}) {
  if (!Array.isArray(state.figs)) {
    const last = earlier();
    if (last && last.figs.length) {
      state.figs = last.figs;
      if (last.at) state.figFrom = last.at;
      save();
    }
  }
  const clean = raw => cleanFig(form, raw, { words: sourceWords(t) });
  const defs = [];
  for (const d of Array.isArray(state.figs) ? state.figs : []) {
    const c = clean(d);
    if (!c || defs.length >= FIGS_READ) continue;           // (more than can be added here: other devices have some as well)
    if (defs.some(x => x.id === c.id)) c.id = newFigId(new Set(defs.map(x => x.id)));
    defs.push(c);
  }
  const cards = new Map(), buttons = new Map();
  let gone = null;                                          // the figure deleted last: { def, i, title }
  let D = null;                                             // the answers that are drawn: { rows, ctx, made }
  let on = false, stale = true, held = false, large = null;

  const tab = ui.get("~tab") || { ideas: null, made: null };             // ideas: open or not, once the teacher has chosen
  ui.set("~tab", tab);
  const uiOf = id => { if (!ui.has(id)) ui.set(id, { open: false, tableOpen: false, edit: false, folds: {} }); return ui.get(id); };
  const keep = () => { state.figs = defs; save(); counted(); for (const id of buttons.keys()) nameButton(id); };

  // ---------------------------------------------------------------- the answers

  /** Made-up answers, the same as long as the page is open. */
  function madeUp() {
    if (!tab.made) tab.made = Array.from({ length: SAMPLE }, () => parseValue(sample() || "")).filter(Boolean).map((answers, i) => ({ answers, dev: "~" + i, at: 0, no: i + 1 }));
    return tab.made;
  }
  function read() {
    const real = anyone(), list = real ? rows() : madeUp(), memo = new Map();
    const ctx = { rows: list, lang: lang(), words: sourceWords(t), ...(real ? { cats, hide } : {}) };
    ctx.sources = (score = "") => { if (!memo.has(score)) memo.set(score, sourcesOf(form, ctx, score)); return memo.get(score); };
    D = { rows: list, ctx, made: !real && list.length > 0 };
  }
  const work = def => figureOf(form, def, D.rows, D.ctx);
  const wordsFor = (R, def) => { const x = figWords(R, def, t); if (D.made) x.made = p("c.madeMark"); return x; };
  const thumb = (R, def, width) => { const s = el("span", { class: "sv-fig-thumb", "aria-hidden": "true" }); s.innerHTML = figSvg(R, def, { width, small: true, pal: palette(), words: figWords(R, def, t) }).replace(/ role="img"/, ""); return s; };

  const qName = no => (no ? p("q", { n: no }) : "");
  const titled = s => plain(s.title) || p("c.of.untitled");
  /** A question, a row or an option as one line of a menu. */
  const lineOf = g => (g.what === "option" ? p("c.by.opt", { q: qName(g.no), row: plain(g.row) }) : g.row && !g.id.startsWith("$") ? p("c.by.row", { q: qName(g.no), title: titled(g), row: plain(g.row) })
    : !g.no ? titled(g) : p("c.by.q", { q: qName(g.no), title: titled(g) }) + (g.what === "cats" ? p("with", { v: "", more: p("c.of.cats") }) : ""));

  // ---------------------------------------------------------------- the button under a question

  /** The figure that is about this question alone. */
  const own = id => defs.find(d => d.of.length === 1 && (d.of[0] === id || d.of[0] === id + "#"));
  function nameButton(id) {
    const { node, q } = buttons.get(id), d = own(id), n = d ? defs.indexOf(d) + 1 : 0;
    put(node, d ? w("c.see", { n }) : w("c.make"));
    node.setAttribute("aria-label", d ? p("c.seeOf", { q, n }) : p("c.makeOf", { q }));
  }
  function button(id, q) {
    const node = el("button", { type: "button", class: "btn pill sv-fig-make", "data-testid": "fig-make-" + id, onclick: () => {
      const d = own(id);
      if (d) { open(); if (!cards.has(d.id)) drawList(); cards.get(d.id).show(); return; }
      const sorted = cats(id);
      make({ of: [sorted && sorted.list.length ? id + "#" : id] });
    } });
    buttons.set(id, { node, q });
    nameButton(id);
    return node;
  }

  // ---------------------------------------------------------------- the tab

  const newBtn = el("button", { type: "button", class: "btn primary", "data-testid": "fig-new", onclick: () => make({ of: [] }) }, w("c.new"));
  const allBtn = el("button", { type: "button", class: "btn", "data-testid": "fig-all", onclick: () => saveAll() }, w("c.all"));
  const lead = el("p", { class: "sv-fig-lead" }, w("c.lead"));
  const madeNote = el("p", { class: "sv-fig-made", role: "status", "data-testid": "fig-made" }, w("c.made"));
  const list = el("div", { class: "sv-figs" });
  const ideaList = el("div", { class: "sv-fig-ideas" }), trials = offers();
  const ideas = el("details", { class: "more sv-fig-ideabox", "data-testid": "fig-ideas" }, el("summary", { onclick: () => { tab.ideas = !ideas.open; } }, w("c.ideas")), el("div", { class: "stack" }, el("p", { class: "hint" }, w("c.ideas.note")), ideaList,
    trials.length ? el("div", { class: "stack tight" }, el("p", { class: "hint" }, w("c.ideas.trials")), el("div", { class: "row" }, trials)) : null));
  ideas.addEventListener("toggle", () => { if (ideas.open && on) drawIdeas(); });
  const node = el("div", { class: "sv-figtab", "data-testid": "figures" }, el("div", { class: "sv-fig-top" }, lead, el("div", { class: "row" }, newBtn, allBtn)), madeNote, list, others, ideas);
  // A control must not be replaced between press and release: new answers wait until then
  node.addEventListener("pointerdown", () => { held = true; });
  const letGo = () => { if (held) setTimeout(() => { held = false; if (stale && on) refresh(); }, 80); };
  addEventListener("pointerup", letGo, true);
  addEventListener("pointercancel", letGo, true);
  // Pictures are drawn anew for another width, after the observer is done: a new picture changes the height at once
  const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(l => requestAnimationFrame(() => {
    for (const e of l) for (const c of cards.values()) if (c.pic === e.target) c.resized();
  })) : null;

  /** What stands out in a figure at first: in a quiz, the right answer to its question. */
  const lit0 = of => (of.length === 1 ? rightOf(form, of[0]) : []);
  function make(raw) {
    if (defs.length >= FIG_LIMITS.figs) { toast(w("c.max", { max: FIG_LIMITS.figs })); return; }
    add(clean({ mark: lit0(raw.of), ...raw, id: freshId() }), defs.length, { settings: true });
  }
  const freshId = () => newFigId(new Set([...defs.map(d => d.id), ...(gone ? [gone.def.id] : [])]));
  function add(def, i, { settings = false } = {}) {
    if (settings) for (const c of cards.values()) c.fold();         // one figure at a time is being worked on
    ui.delete(def.id);
    uiOf(def.id).open = settings;
    if (gone && gone.def === def) gone = null;
    defs.splice(i, 0, def);
    keep();
    open();
    drawList();
    cards.get(def.id).show();
  }
  function remove(def) {
    const i = defs.indexOf(def), c = cards.get(def.id);
    if (i < 0) return;
    gone = { def, i, title: c ? c.title() : "" };
    defs.splice(i, 1);
    if (c) { if (sizes) sizes.unobserve(c.pic); cards.delete(def.id); }
    keep();
    drawList();
    const undo = list.querySelector('[data-testid="fig-undelete"]');
    if (undo) undo.focus();
  }
  function shift(def, by) {
    const i = defs.indexOf(def), to = i + by;
    if (i < 0 || to < 0 || to >= defs.length) return;
    defs.splice(to, 0, defs.splice(i, 1)[0]);
    keep();
    drawList();
    cards.get(def.id).show("nearest");
  }

  /** The cards in their order, and the lines between them. */
  function drawList() {
    const kids = defs.map(d => (cards.get(d.id) || card(d)).node);
    for (const c of cards.values()) c.number();
    if (gone) {
      const { def, i, title } = gone;
      kids.splice(Math.min(i, kids.length), 0, el("p", { class: "sv-an-gone sv-fig-gone", role: "status" }, el("span", {}, w("c.deleted", { title })),
        el("button", { type: "button", class: "btn pill", "data-testid": "fig-undelete", onclick: () => add(def, Math.min(i, defs.length)) }, w("c.undo"))));
    }
    if (state.figFrom && defs.length) {
      kids.unshift(el("p", { class: "sv-an-gone sv-fig-gone", role: "status", "data-testid": "fig-kept" }, el("span", { text: breakJa(p("c.kept", { date: daysText([state.figFrom], lang()) })) }),
        el("button", { type: "button", class: "btn pill", "data-testid": "fig-kept-ok", onclick: () => { delete state.figFrom; save(); drawList(); } }, w("c.keptOk"))));
    }
    put(list, kids);
    list.hidden = !kids.length;
    drawTop();
    drawIdeas();
  }
  function drawTop() {
    lead.hidden = defs.length > 0;
    madeNote.hidden = !D.made;
    allBtn.hidden = D.made || defs.length < 2;
  }

  // ---- figures to start with

  const mark = (of, by, kind) => JSON.stringify([of, by, kind]);
  function drawIdeas() {
    const have = new Set(defs.map(d => mark(d.of, d.by, work(d).kind)));
    const some = suggestions(form, D.ctx).filter(x => !have.has(mark(x.of, x.by, x.kind)));
    ideas.hidden = !some.length && !trials.length;
    ideas.open = tab.ideas == null ? !defs.length : tab.ideas;
    if (!ideas.open) return;
    fill(ideaList, () => some.map(x => {
      const def = clean({ id: "g0", ...x }), R = work(def), title = titleOf(R, def, t), kind = w("kind." + x.kind);
      return el("button", { type: "button", class: "sv-fig-idea", "data-fk": mark(x.of, x.by, x.kind), "data-testid": "fig-idea", "data-kind": x.kind, "aria-label": p("c.idea", { title, kind: plain(kind) }), onclick: () => make(x) },
        thumb(R, def, 200), el("span", { class: "sv-fig-ideat" }, el("b", { class: "ugc", text: breakJa(title) }), R.group ? el("small", { class: "ugc", text: breakJa(groupText(R.group, def, t)) }) : null, el("small", {}, kind)));
    }));
  }

  // ---------------------------------------------------------------- saving

  const saved = () => toast(DEMO ? t("demo.saveNote") : t("share.saved"));
  const bare = svg => svg.replace(/ data-tip="[^"]*"/g, "");
  const sheetOf = svg => (svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) || [0, WIDTH.report, 400]).slice(1).map(Number);
  /** Enough pixels for a slide; a very long picture gets fewer, so that every browser can draw it. */
  const scaleOf = svg => { const [x, y] = sheetOf(svg); return Math.max(1, Math.min(Math.max(2, WIDTH.png / x), 16000 / y, Math.sqrt(48e6 / (x * y)))); };
  async function savePicture(svg, name) {
    try { saveBlob(await svgToPng(svg, scaleOf(svg)), name); saved(); } catch { toast(t("err.other", { code: "png" })); }
  }
  /** The first lines of a picture with explanation: the class and the survey; the day. */
  function origin() {
    const a = about();
    return { eyebrow: [...new Set([a.title, a.survey].filter(Boolean))].join(p("gap")), sub: [daysText(D.rows.map(x => x.at), lang())].filter(Boolean) };
  }
  function saveAll() {
    const a = about(), from = origin(), some = defs.map((def, i) => ({ def, i, R: work(def) })).filter(x => x.R.kind && x.R.people);
    if (!some.length) return;
    const svg = reportSvg({ eyebrow: a.survey && a.title ? a.title : "", title: a.survey || a.title || p("tab"), sub: from.sub, foot: plain(t("rep.foot")),
      charts: some.map(({ def, i, R }) => ({ title: p("c.no", { n: i + 1 }), svg: figSvg(R, def, { width: WIDTH.report, pal: LIGHT, words: wordsFor(R, def) }), text: textOf(R, def, t) })) });
    savePicture(bare(svg), fileName([a.title, p("c.allFile"), a.day], "png"));
  }

  // ---------------------------------------------------------------- one card

  function card(def) {
    const id = def.id, u = uiOf(id);
    let R = null, W = null, width = 0;

    const no = el("span", { class: "sv-fig-no" }), name = el("span", { class: "ugc sv-fig-name" });
    const head = el("h3", { class: "sv-fig-h", id: "figT-" + id, tabindex: "-1" }, no, name);
    const gear = el("button", { type: "button", class: "btn", "data-testid": "fig-open-" + id, "aria-controls": "figS-" + id, onclick: () => settings(!u.open) });
    const big = el("button", { type: "button", class: "btn", "data-testid": "fig-big-" + id, onclick: () => showLarge(def) }, w("c.big"));
    const more = menuButton({ class: "icon-btn", "data-testid": "fig-more-" + id }, [icon("more")], () => {
      const i = defs.indexOf(def);
      return [
        { label: w("c.dup"), run: duplicate, testid: "fig-dup" },
        i > 0 ? { label: w("c.up"), run: () => shift(def, -1), testid: "fig-up" } : null,
        i < defs.length - 1 ? { label: w("c.down"), run: () => shift(def, 1), testid: "fig-down" } : null,
        def.of.length ? { label: w("c.reset"), run: reset, testid: "fig-reset" } : null,
        { line: true }, { label: w("c.del"), danger: true, run: () => remove(def), testid: "fig-del" },
      ];
    });
    const pic = tips(el("div", { class: "sv-fig-pic", role: "img", "data-testid": "fig-chart-" + id }));
    const words = resultWords({ name: "fig-text-" + id, level: 4, max: FIG_LIMITS.note, ui: u, auto: () => resultText(R, def, t), get: () => def.note, set: s => { def.note = clean({ ...def, note: s }).note; keep(); } });
    const table = el("div", { class: "tablewrap" });
    const tableBox = el("details", { class: "more", "data-testid": "fig-table-" + id }, el("summary", {}, w("c.table")), table);
    tableBox.open = u.tableOpen;
    tableBox.addEventListener("toggle", () => { u.tableOpen = tableBox.open; });
    const saveBtn = menuButton({ class: "btn", "data-testid": "fig-save-" + id }, [w("c.save"), icon("chev", "dn")], () => [
      { label: w("c.save.png"), note: w("c.save.pngNote"), run: savePng, testid: "fig-png" },
      { label: w("c.save.report"), note: w("c.save.reportNote"), run: saveReport, testid: "fig-report" },
      { label: w("c.save.svg"), note: w("c.save.svgNote"), run: saveSvg, testid: "fig-svg" },
      { label: w("c.save.csv"), note: w("c.save.csvNote"), run: saveTable, testid: "fig-csv" },
    ]);
    const copyBtn = typeof ClipboardItem === "function" && navigator.clipboard && navigator.clipboard.write ? el("button", { type: "button", class: "btn", "data-testid": "fig-copy-" + id, onclick: copyPicture }, w("c.copy")) : null;
    const saves = el("div", { class: "row sv-fig-save" }, copyBtn, saveBtn);
    const about1 = el("div", { class: "sv-fig-about" }, words.node, tableBox);
    const set = el("div", { class: "sv-fig-set", id: "figS-" + id });
    const out = el("div", { class: "sv-fig-out" }, pic, saves, about1);
    const node1 = el("section", { class: "card sv-fig", "data-testid": "fig-card-" + id, "aria-labelledby": "figT-" + id },
      el("div", { class: "sv-fig-head" }, head, el("div", { class: "row" }, gear, big, more)), el("div", { class: "sv-fig-cols" }, set, out));

    // ---- changes

    /** Take over some new values; the definition stays the same object (state.figs holds it). */
    function change(next) {
      Object.assign(def, clean({ ...def, ...next }));
      keep();
      drawOut();
      drawSettings();
      drawIdeas();
    }
    /** The same for a text that is being typed: the settings stay as they are. */
    function type(next) {
      Object.assign(def, clean({ ...def, ...next }));
      keep();
      drawOut();
    }
    function reset() {
      const was = copyOf(def);
      change({ ...clean({ id, of: def.of, by: def.by, mark: lit0(def.of) }), note: def.note });
      toast(w("c.resetDone"), 0, { label: w("c.undo"), testid: "fig-unreset", run: () => change(was) });
    }
    function duplicate() {
      if (defs.length >= FIG_LIMITS.figs) { toast(w("c.max", { max: FIG_LIMITS.figs })); return; }
      add(clean({ ...copyOf(def), id: freshId() }), defs.indexOf(def) + 1, { settings: true });
    }
    function settings(show) {
      u.open = show;
      draw();
      if (!show) c.show("nearest");
    }

    // ---- the picture, the result

    function drawOut() {
      R = work(def);
      W = wordsFor(R, def);
      const has = !!R.kind && R.people > 0, real = has && !D.made;
      put(name, breakJa(W.title));
      number1();
      node1.classList.toggle("untitled", !def.parts.title || !has);        // the picture has no title: the heading shows it
      drawPic();
      saves.hidden = about1.hidden = !real;
      big.disabled = !has;
      if (!real) return;
      words.draw();
      const tb = tableOf(R, def, t);
      put(table, el("table", { class: "tbl" },
        el("thead", {}, el("tr", {}, tb.head.map(h => el("th", { class: "ugc", text: breakJa(h) })))),
        el("tbody", {}, tb.rows.map(row => el("tr", {}, row.map(x => (typeof x === "object" ? el("td", {}, x.text, x.note ? el("span", { class: "stat", text: `(${x.note})` }) : null) : el("td", { class: "ugc", text: breakJa(x) }))))))));
      tableBox.hidden = !tb.rows.length;
    }
    function drawPic() {
      width = pic.clientWidth || width || WIDTH.phone;
      pic.innerHTML = figSvg(R, def, { width: Math.min(width, WIDTH.max), pal: palette(), words: W });
      pic.classList.toggle("stay", u.open && sheetOf(pic.innerHTML)[1] < innerHeight * 0.55);          // on narrow screens it stays in sight above the settings
      pic.setAttribute("aria-label", [W.title, ...W.sub, W.made || "", ...(D.made || !R.people ? [R.people ? "" : W.none] : textOf(R, def, t))].filter(Boolean).join(" "));
    }
    function number1() {
      const n = defs.indexOf(def) + 1;
      put(no, w("c.no", { n }));
      more.setAttribute("aria-label", p("c.more", { n }));
    }

    // ---- saving

    const file = (what, ext) => fileName([about().title, titleOf(R, def, t), what, about().day], ext);
    /** The picture as it stands on the page, on white. */
    const picture = () => bare(figSvg(R, def, { width: innerWidth < WIDTH.phone ? WIDTH.phone : between(width, WIDTH.min, WIDTH.max), pal: LIGHT, words: W }));
    function savePng() { return savePicture(picture(), file(p("c.file.fig"), "png")); }
    function saveReport() { return savePicture(bare(figReport(R, def, t, origin())), file(p("c.file.report"), "png")); }
    function saveSvg() { saveBlob(new Blob([picture()], { type: "image/svg+xml" }), file(p("c.file.fig"), "svg")); saved(); }
    function saveTable() {
      const a = about();
      saveCsv(csvLines(R, def, t, { title: titleOf(R, def, t), text: textOf(R, def, t),
        about: [[plain(t("svp.csv.survey")), a.survey], ...(a.title ? [[plain(t("svp.csv.title")), a.title]] : []), [p("c.day"), daysText(D.rows.map(x => x.at), lang())], ...W.sub.map(s => [s]), [plain(t("csv.n")), R.people]] }), file(p("c.file.table"), "csv"));
      saved();
    }
    async function copyPicture() {
      const svg = picture();
      // Safari takes the picture only as a promise that was made during the press
      try { await navigator.clipboard.write([new ClipboardItem({ "image/png": svgToPng(svg, scaleOf(svg)) })]); toast(w("c.copied")); } catch { toast(w("c.copyNo")); }
    }

    // ---- the settings: one part after the other, each filled by its own function

    let parts = null;
    function part(key, build, { step = 0, fold = false, shown = () => true, sum = null } = {}) {
      const box = el("div", { class: "sv-fig-in" }), hid = `figH-${id}-${key}`, note = sum ? el("span", { class: "summary-note" }) : null;
      let node2 = null;
      if (fold) {
        node2 = el("details", { class: "more sv-fig-part", "data-testid": `fig-part-${key}` }, el("summary", {}, el("span", {}, w("c." + key)), note), box);
        node2.open = !!u.folds[key];
        node2.addEventListener("toggle", () => { if (u.folds[key] === node2.open) return; u.folds[key] = node2.open; if (node2.open) fill(box, build); });
      } else node2 = el("section", { class: "sv-fig-part", "aria-labelledby": hid }, el("h4", { id: hid }, step ? el("span", { class: "sv-fig-step", "aria-hidden": "true", text: String(step) }) : null, el("span", {}, w("c." + key))), box);
      return { node: node2, draw(live) { node2.hidden = !shown(); if (note) put(note, sum()); if (!node2.hidden && (!fold || node2.open)) fill(box, build, live); } };
    }
    function drawSettings(live = false) {
      if (!u.open) { set.hidden = true; return; }
      set.hidden = false;
      if (!parts) {
        parts = [
          part("of", questionPart, { step: 1 }), part("kind", kindPart, { step: 2 }), part("by", groupPart, { step: 3, shown: () => def.of.length > 0 }),
          part("where", wherePart, { fold: true, shown: () => def.of.length > 0, sum: () => (def.where.length ? w("c.where.sum", { n: R.of, k: R.asked }) : "") }),
          part("how", howPart, { fold: true, shown: () => howPart().length > 0 }),
          part("items", itemsPart, { fold: true, shown: () => !!R.kind && itemSets().length > 0 }),
          part("look", lookPart, { fold: true, shown: () => !!R.kind }),
        ];
        put(set, parts.map(x => x.node), el("div", { class: "row" }, el("button", { type: "button", class: "btn", "data-testid": "fig-close-" + id, onclick: () => { settings(false); gear.focus({ preventScroll: true }); } }, w("c.close"))));
      }
      for (const x of parts) x.draw(live);
    }

    /** The first question of the figure comes into sight in its list. */
    function seek() {
      const list1 = set.querySelector(".sv-fig-qs"), hit = list1 && [...list1.querySelectorAll(".sv-fig-q.on")].find(x => !x.querySelector(".sv-fig-by"));
      if (hit) list1.scrollTop += hit.getBoundingClientRect().top - list1.getBoundingClientRect().top - Math.max(8, (list1.clientHeight - hit.offsetHeight) / 3);
    }

    // 1  Which questions

    function questionPart() {
      const all = s => def.of.includes(s.id), some = s => all(s) || s.vars.some(v => def.of.includes(v.id));
      const groups = s => !!def.by && (def.by === s.id || def.by.startsWith(s.id + "=") || def.by.startsWith(s.id + "."));
      const box = (key, state1, label) => {
        const input = el("input", { type: "checkbox", checked: state1 !== "off", "data-fk": "q:" + key, "data-testid": "fig-q-" + key, onchange: e => tick(key, e.target.checked) });
        input.indeterminate = state1 === "some";
        return el("label", { class: "choice sv-fig-q" + (state1 !== "off" ? " on" : "") }, input, label);
      };
      const kids = D.ctx.sources(def.score).flatMap(s => {
        const by = groups(s), row = box(s.id, by || all(s) ? "on" : some(s) ? "some" : "off", el("span", {},
          s.no ? el("span", { class: "sv-qno", text: qName(s.no) }) : null, el("span", { class: "ugc", text: breakJa(titled(s)) }),
          s.what === "words" || s.what === "cats" ? el("span", { class: "tag" }, w("c.of." + s.what)) : null,
          by ? el("span", { class: "tag sv-fig-by" }, w("c.of.group")) : null));
        if (s.vars.length < 2 || by || !some(s)) return [row];
        return [row, el("div", { class: "sv-fig-rows", role: "group", "aria-label": titled(s) }, s.vars.map(v => box(v.id, all(s) || def.of.includes(v.id) ? "on" : "off", el("span", { class: "ugc", text: breakJa(plain(v.row)) }))))];
      });
      return [el("p", { class: "hint" }, w("c.of.note")), el("div", { class: "sv-fig-qs", "data-top": "qs", role: "group", "aria-label": p("c.of") }, kids)];
    }
    function tick(key, yes) {
      const sources = D.ctx.sources(def.score), grid = sources.find(s => s.vars.length > 1 && s.vars.some(v => v.id === key));
      const next = grid && !yes && def.of.includes(grid.id) ? { of: def.of.flatMap(x => (x === grid.id ? grid.vars.map(v => v.id).filter(v => v !== key) : [x])), by: def.by } : pick(sources, def, key, yes);
      // Every row of a table question: the question itself
      for (const s of sources) if (s.vars.length > 1 && s.vars.every(v => next.of.includes(v.id))) next.of = next.of.flatMap(x => (x === s.vars[0].id ? [s.id] : s.vars.some(v => v.id === x) ? [] : [x]));
      change({ ...next, ...(same(def.mark, lit0(def.of)) ? { mark: lit0(next.of) } : {}) });
    }

    // 2  Which kind

    function kindPart() {
      if (!R.kinds.length) return [el("p", { class: "hint" }, def.of.length ? w("none.kind") : w("c.kind.note"))];
      return [el("div", { class: "sv-fig-kinds", role: "group", "aria-label": p("c.kind"), "data-testid": "fig-kinds" }, R.kinds.map((k, i) => {
        const d = { ...def, kind: k }, now = k === R.kind;
        return el("button", { type: "button", "aria-pressed": String(now), "data-fk": "k:" + k, "data-testid": "fig-kind-" + k, onclick: () => { if (!now || def.kind !== k) change({ kind: k }); } },
          thumb(now ? R : work(d), d, 104), el("span", {}, w("kind." + k)), i === 0 && R.kinds.length > 1 ? el("small", {}, w("c.kind.best")) : null);
      }))];
    }

    // 3  Which groups

    function groupPart() {
      const sources = D.ctx.sources(def.score), some = groupings(sources, def.of, D.ctx.words), g = some.find(x => x.id === def.by), v = g && g.v;
      if (!some.length) return [el("p", { class: "hint" }, w("c.by.no"))];
      const number2 = v && v.type === "num", scale = v && v.type === "ord" && v.pts && v.opts.length > 3, other = swapped(sources, def);
      return [
        el("div", { class: "row sv-fig-byrow" }, menu("by", [{ id: "", label: p("c.by.none") }, ...some.map(x => ({ id: x.id, label: lineOf(x) }))], def.by, x => change({ by: x, cut: "" }), p("c.by")),
          other ? el("button", { type: "button", class: "btn pill", "data-fk": "swap", "data-testid": "fig-swap", onclick: () => change({ ...other, cut: "" }) }, w("c.swap")) : null),
        number2 || scale ? field(w("c.cut"), seg("cut", [...(scale ? [{ id: "", label: w("c.cut.each") }] : []), { id: "half", label: w("c.cut.half") }, { id: "third", label: w("c.cut.third") }], number2 ? def.cut || "half" : def.cut, x => change({ cut: x }), p("c.cut"))) : null,
      ];
    }

    // Whose answers count

    function wherePart() {
      const some = groupings(D.ctx.sources(def.score), [], D.ctx.words).filter(x => x.what !== "option");
      const fresh = x => (some.find(g => g.id === x).v.type === "num" ? { v: x, lo: null, hi: null } : { v: x, in: [] });
      const put1 = (i, x) => change({ where: def.where.flatMap((c1, k) => (k === i ? (x ? [x] : []) : [c1])) });
      const lines = def.where.map((c1, i) => {
        const g = some.find(x => x.id === c1.v), v = g && g.v, n = i + 1;
        const drop = el("button", { type: "button", class: "btn quiet sv-an-x", "aria-label": p("c.where.del", { n }), "data-fk": "drop:" + i, "data-testid": `fig-where-del-${i}`, onclick: () => put1(i, null) }, "×");
        const edge = key => number(`where-${key}-${i}`, c1[key], v.unit, x => type({ where: def.where.map((y, k) => (k === i ? { ...y, [key]: x } : y)) }), p("c.where." + key, { n }));
        const chosen = v && v.type !== "num" ? v.opts.map(o => el("button", { type: "button", "aria-pressed": String(c1.in.includes(o.id)), "data-fk": `w${i}:${o.id}`, onclick: () => put1(i, { ...c1, in: c1.in.includes(o.id) ? without(c1.in, [o.id]) : [...c1.in, o.id] }) }, breakJa(plain(o.label)))) : null;
        return el("div", { class: "sv-fig-cond" },
          el("div", { class: "row sv-fig-byrow" }, menu(`where-${i}`, some.map(x => ({ id: x.id, label: lineOf(x) })), c1.v, x => put1(i, fresh(x)), p("c.where.q", { n })), drop),
          chosen ? el("div", { class: "sv-fig-chips", role: "group", "aria-label": p("c.where.in", { n }), "data-testid": `fig-where-in-${i}` }, chosen)
            : v ? el("div", { class: "row sv-fig-range" }, edge("lo"), el("span", {}, w("c.where.from")), edge("hi"), el("span", {}, w("c.where.to"))) : null);
      });
      return [el("p", { class: "hint" }, w("c.where.note")), ...lines,
        el("div", { class: "row between" },
          def.where.length < FIG_LIMITS.where && some.length ? el("button", { type: "button", class: "btn pill", "data-fk": "where-add", "data-testid": "fig-where-add", onclick: () => {
            const free = some.find(x => !def.where.some(y => y.v === x.id) && !def.of.includes(x.src) && x.id !== def.by) || some[0];
            change({ where: [...def.where, fresh(free.id)] });
          } }, w("c.where.add")) : null,
          def.where.length ? el("p", { class: "hint", role: "status", "data-testid": "fig-where-count" }, w("c.where.count", { n: R.of, k: R.asked })) : null)];
    }

    // How the numbers are shown: what this kind of figure can show in more than one way

    function howPart() {
      const uses = USES[R.kind] || [], fam = FAMILY[R.kind], unit = R.axis ? R.axis.unit : "", bands = R.xs ? R.xs.length : 0;
      const one = (key, ids, now = def[key] || ids[0], word = x => x || "auto") => field(w("c." + key), seg(key, ids.map(x => ({ id: x, label: w(`c.${key}.${word(x)}`) })), now, x => change({ [key]: x }), p("c." + key)));
      const yes = key => flag(key, def[key], x => change({ [key]: x }), w("c." + key));
      const draw1 = {
        unit: () => (R.kind !== "hist" || R.group ? one("unit", ["p", "n"], def.unit) : null),
        sort: () => {
          const rows1 = ["stack", "likert", "heat"].includes(R.kind), auto = R.multi && !rows1 ? "desc" : "form", number2 = fam !== "count" || rows1;
          if (fam === "count" ? (rows1 ? R.vars.length < 2 : (R.cats || []).length < 3) : bands < 2) return null;
          return one("sort", ["form", "desc", "asc"], def.sort || auto, x => (x === "form" ? (def.order.length ? "own" : "form") : number2 ? (x === "desc" ? "high" : "low") : x));
        },
        top: () => {
          const v = R.vars[0], n = v.opts ? v.opts.length : 0, first = v.text ? Math.min(15, n) : 0;
          if (n < 6 || R.yes) return null;
          return field(w("c.top"), menu("top", [...(v.text ? [] : [{ id: "0", label: p("c.top.all") }]), ...[...new Set([...TOPS, first, def.top])].filter(x => x > 0 && (x < n || x === def.top || x === first)).sort((a, b) => a - b).map(x => ({ id: String(x), label: p("c.top.n", { n: x }) }))], String(def.top || first), x => change({ top: Number(x) }), p("c.top")));
        },
        shape: () => one("shape", ["dot", "bar"]),
        err: () => one("err", ["sd", "se", "ci", "none"]),
        stat: () => one("stat", R.kind === "box" ? ["mean", "none"] : ["mean", "med", "none"], R.kind === "box" && def.stat === "med" ? "mean" : def.stat),
        dots: () => (R.several && R.kind !== "mean" && R.group ? null : one("dots", ["", "on", "off"], def.dots)),
        flip: () => one("flip", ["", "h", "v"], def.flip),
        bins: () => (R.axis && !R.axis.scale ? field(w("c.bins"), number("bins", def.bins || null, unit, x => type({ bins: x || 0 }), p("c.bins"), p("c.bins.auto"))) : null),
        line: () => field(w("c.line"), number("line", def.line, fam === "count" ? "" : unit, x => type({ line: x }), p("c.line"), p("c.line.none"))),
        values: () => flag("values", def.parts.values, x => change({ parts: { ...def.parts, values: x } }), w("c.values")),
        share: () => (def.unit === "p" ? yes("share") : null), join: () => (bands > 1 ? yes("join") : null), fit: () => yes("fit"),
      };
      const picks = uses.map(k => [k, draw1[k]()]).filter(x => x[1]), isFlag = k => ["values", "share", "join", "fit"].includes(k);
      const worded = R.all.some(v => v.worded && v.opts.filter(o => !o.other).length > 2);
      const flags = [...picks.filter(x => isFlag(x[0])).map(x => x[1]), R.test ? yes("test") : null].filter(Boolean);
      return [...picks.filter(x => !isFlag(x[0])).map(x => x[1]), flags.length ? el("div", { class: "stack tight" }, flags) : null,
        worded ? field(w("c.score"), seg("score", ["", "up", "down", "off"].map(x => ({ id: x, label: w("c.score." + (x || "auto")) })), def.score, x => change({ score: x }), p("c.score")), el("p", { class: "hint" }, w("c.score.note"))) : null].filter(Boolean);
    }

    // Names, order, what is shown and what stands out

    /** Can one item of these have the colour alone? Only where the colours are theirs. */
    const itemSets = () => itemsOf(form, def, D.rows, D.ctx).filter(s => s.what !== "answers" || FAMILY[R.kind] === "count" || s.items.some(x => def.hide.includes(x.keys[0])));        // elsewhere the answers are numbers
    const lights = what => (what === "answers" ? ["donut", "stack", "likert"].includes(R.kind) || (["bar", "column"].includes(R.kind) && !R.group && R.vars.length < 2)
      : what === "groups" ? !!R.group && ["bar", "column", "hist", "dots", "box", "violin", "mean", "scatter"].includes(R.kind) && R.group.levels.length <= SERIES * 2 : !R.group && ["bar", "column", "dots", "box", "violin", "mean"].includes(R.kind));
    function itemsPart() {
      const sets = itemSets(), any = Object.keys(def.names).length + def.order.length + def.hide.length > 0 || !same(def.mark, lit0(def.of));
      const row = (what, items, x, i, star) => {
        const ks = x.keys, k0 = ks[0], a = plain(x.v ? varName(x.v, null, t) : x.level ? levelText(x.level, R.group, t) : x.label), lit = def.mark.includes(k0);
        const step = (by, key, sign) => el("button", { type: "button", class: "sv-fig-mv", disabled: !items[i + by], "aria-label": p("c.items." + key, { a }), title: p("c.items." + key, { a }), "data-fk": `${key}:${k0}`, onclick: () => change({ order: moved(def, items, i, by), sort: "form" }) }, sign);
        const input = el("input", { type: "text", class: "ugc", maxlength: String(FIG_LIMITS.name), "aria-label": p("c.items.name", { a }), placeholder: a, "data-fk": "n:" + k0, "data-testid": "fig-name", oninput: () => { const names = { ...def.names }; for (const k of ks) { if (input.value.trim()) names[k] = input.value; else delete names[k]; } type({ names }); } });
        input.value = def.names[k0] || "";
        return el("li", { class: def.hide.includes(k0) ? "off" : null },
          el("input", { type: "checkbox", checked: !def.hide.includes(k0), "aria-label": p("c.items.show", { a }), title: p("c.items.show", { a }), "data-fk": "s:" + k0, "data-testid": "fig-show", onchange: e => change({ hide: e.target.checked ? without(def.hide, ks) : [...def.hide, ...ks] }) }),
          input,
          star ? el("button", { type: "button", class: "sv-fig-star", "aria-pressed": String(lit), "aria-label": p("c.items.mark", { a }), title: p("c.items.mark", { a }), "data-fk": "m:" + k0, "data-testid": "fig-mark", onclick: () => change({ mark: lit ? without(def.mark, ks) : [...def.mark, ...ks] }) }, "★") : null,
          el("span", { class: "sv-fig-mvs" }, step(-1, "up", "↑"), step(1, "down", "↓")));
      };
      const stars = sets.some(s => lights(s.what));
      return [el("p", { class: "hint" }, [sets.some(s => s.what !== "vars") ? w("c.items.note") : "", stars ? w("c.items.markNote") : ""].filter(Boolean).join(plain(t("svf.sp")))),
        ...sets.map(({ what, items }) => el("div", { class: "sv-fig-items" }, sets.length > 1 ? el("h5", {}, w("c.items." + what)) : null, el("ol", { "data-top": what, "data-testid": "fig-items-" + what }, items.map((x, i) => row(what, items, x, i, lights(what)))))),
        any ? el("div", { class: "row" }, el("button", { type: "button", class: "btn pill", "data-fk": "items-reset", "data-testid": "fig-items-reset", onclick: () => change({ names: {}, order: [], hide: [], mark: lit0(def.of) }) }, w("c.items.reset"))) : null];
    }

    // Headings, colours, sizes

    function lookPart() {
      const line1 = (key, max, ph) => {
        const input = el("input", { type: "text", class: "ugc", maxlength: String(max), "aria-label": p("c." + key), placeholder: ph, "data-fk": key, "data-testid": "fig-" + key, oninput: () => type({ [key]: input.value }) });
        input.value = def[key];
        return field(w("c." + key), input);
      };
      const cs = palette().cats, swatch = x => el("button", { type: "button", class: "sv-fig-color", "aria-pressed": String(def.color === x), "aria-label": p("c.color." + (x || "auto")), title: p("c.color." + (x || "auto")), "data-value": x, "data-fk": "color:" + x, onclick: () => change({ color: x }) },
        el("span", { style: x === "" ? `background:conic-gradient(${[0, 1, 2, 3].map(i => `${cs[i]} ${i * 90}deg ${i * 90 + 90}deg`).join(",")})` : x === "mono" ? "background:var(--muted)" : `background:${cs[Number(x) - 1]}` }));
      const part1 = key => flag("part-" + key, def.parts[key], x => change({ parts: { ...def.parts, [key]: x } }), w("c.parts." + key));
      return [
        line1("title", FIG_LIMITS.title, titleOf(R, { ...def, title: "" }, t)),
        ...(AXES[R.kind] || ["xName", "yName"]).map(k => line1(k, FIG_LIMITS.axis, p("c.axis.auto"))),
        field(w("c.color"), el("div", { class: "sv-fig-colors", role: "group", "aria-label": p("c.color"), "data-testid": "fig-color" }, COLORS.filter(x => R.kind !== "corr" || !Number(x)).map(swatch))),
        field(w("c.size"), seg("size", ["m", "l", "xl"].map(x => ({ id: x, label: w("c.size." + x) })), def.size, x => change({ size: x }), p("c.size"))),
        field(w("c.ratio"), seg("ratio", ["", "16:9", "4:3", "1:1"].map(x => ({ id: x, label: x || w("c.ratio.auto") })), def.ratio, x => change({ ratio: x }), p("c.ratio"))),
        field(w("c.parts"), el("div", { class: "stack tight" }, part1("title"), part1("note"))),
      ];
    }

    function draw() {
      node1.classList.toggle("open", u.open);
      put(gear, w(u.open ? "c.close" : "c.open"));
      gear.setAttribute("aria-expanded", String(u.open));
      set.hidden = !u.open;
      drawOut();
      drawSettings();
    }

    const c = {
      node: node1, pic, title: () => titleOf(R, def, t), number: number1,
      update() { drawOut(); drawSettings(true); },
      fold() { if (u.open) { u.open = false; draw(); } },
      repaint() { drawPic(); drawSettings(true); },
      resized() { if (pic.clientWidth && Math.abs(pic.clientWidth - width) > 3) drawPic(); },
      show(block = "start") { head.focus({ preventScroll: true }); node1.scrollIntoView({ block, behavior: "auto" }); seek(); },
    };
    cards.set(id, c);
    draw();
    if (sizes) sizes.observe(pic);
    return c;
  }

  // ---------------------------------------------------------------- 大きく表示: one figure on the whole window, for the projector

  function showLarge(first) {
    let i = Math.max(0, defs.indexOf(first));
    const stage = tips(el("div", { class: "sv-fig-stage", role: "img", "data-testid": "fig-stage" })), at = el("span", { class: "sv-fig-at", "aria-live": "polite" });
    const go = by => { i = between(i + by, 0, defs.length - 1); draw(); };
    const to = (by, key, sign) => el("button", { type: "button", class: "btn", "aria-label": p("c.big." + key), title: p("c.big." + key), "data-testid": "fig-big-" + key, onclick: () => go(by) }, sign);
    const prev = to(-1, "prev", "←"), next = to(1, "next", "→");
    const full = el("button", { type: "button", class: "btn", "data-testid": "fig-big-full", onclick: () => (document.fullscreenElement ? document.exitFullscreen() : node2.requestFullscreen()).catch(() => {}) }, w("c.big.full"));
    const node2 = el("dialog", { class: "sv-fig-large", tabindex: "-1", "aria-label": p("c.big"), "data-testid": "fig-large" }, stage,
      el("div", { class: "sv-fig-bigbar" }, el("div", { class: "row" }, prev, at, next), el("div", { class: "row" }, full, el("button", { type: "button", class: "btn", "data-testid": "fig-big-close", onclick: () => node2.close() }, w("c.big.close")))));
    full.hidden = typeof node2.requestFullscreen !== "function";
    function draw() {
      const def = defs[i], R = work(def), W = wordsFor(R, def), wide = Math.max(280, stage.clientWidth), zoom = between(wide / 780, 1, 2.6);
      stage.innerHTML = figSvg(R, def, { width: wide / zoom, aspect: Math.max(0.3, stage.clientHeight / wide), pal: palette(), words: W });
      stage.setAttribute("aria-label", [W.title, ...W.sub, W.made || "", ...(D.made ? [] : textOf(R, def, t))].filter(Boolean).join(" "));
      put(at, w("c.big.at", { n: i + 1, all: defs.length }));
      prev.disabled = i === 0;
      next.disabled = i === defs.length - 1;
      prev.hidden = next.hidden = at.hidden = defs.length < 2;
      const a = document.activeElement;
      if (!a || !node2.contains(a) || a.disabled) node2.focus({ preventScroll: true });      // a disabled button would swallow the arrow keys
      hush();
    }
    const onKey = e => { const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -1, PageDown: 1 }[e.key]; if (by && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(by); } };
    const onSize = () => requestAnimationFrame(() => { if (node2.open) draw(); });
    node2.addEventListener("keydown", onKey);
    node2.addEventListener("close", () => {
      removeEventListener("resize", onSize);
      large = null;
      hush();
      setTimeout(() => node2.remove(), OUT_MS);
      const c = defs[i] && cards.get(defs[i].id), b = c && c.node.querySelector(`[data-testid="fig-big-${defs[i].id}"]`);
      if (c) c.node.scrollIntoView({ block: "nearest" });
      growFrom(node2, c && c.node.querySelector(".sv-fig-pic"));                  // back into the card of the figure shown last
      if (b) b.focus({ preventScroll: true });
    });
    addEventListener("resize", onSize);
    document.body.append(node2);
    growFrom(node2, cards.has(first.id) && cards.get(first.id).node.querySelector(".sv-fig-pic"));
    node2.showModal();
    node2.focus({ preventScroll: true });
    large = { draw, close: () => node2.close() };
    draw();
  }

  // ----------------------------------------------------------------

  /** Everything again with the answers of now. */
  function refresh() {
    if (held) return;                                       // drawn when the press is over
    stale = false;
    read();
    const had = [...cards.values()];
    if (had.length !== defs.length || !list.childNodes.length) drawList(); else { drawTop(); drawIdeas(); }
    for (const c of had) c.update();                        // a new card is drawn from these answers already
    if (large) large.draw();
  }
  const onTheme = () => { if (!on) { stale = true; return; } for (const c of cards.values()) c.repaint(); drawIdeas(); if (large) large.draw(); };
  addEventListener("themechange", onTheme);
  read();
  return {
    node, button,
    count: () => defs.length,
    /** The tab is open, or not: nothing is drawn while it is closed. */
    show(yes) { on = yes; if (on && stale) refresh(); },
    /** The answers, the categories or the hidden words changed. */
    update() { stale = true; if (on) refresh(); },
    destroy() {
      removeEventListener("themechange", onTheme);
      removeEventListener("pointerup", letGo, true);
      removeEventListener("pointercancel", letGo, true);
      if (sizes) sizes.disconnect();
      if (large) large.close();
      hush();
    },
  };
}

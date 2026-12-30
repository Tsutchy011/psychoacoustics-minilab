// 統計の図, a tab of the teacher's results page (js/survey/panel.js): the teacher turns the answers into figures. Each one
// is a card with the picture, the result in sentences (which can be rewritten), the numbers, and the ways to use it
// elsewhere: as a picture, with its explanation, as a drawing, a CSV, through the clipboard, or large on a projector.
// The settings stand in the order in which one thinks of them: the questions; the kind, chosen from small pictures of
// these very answers; the groups to compare. Folded below: whose answers count, how numbers are shown, names and order,
// headings and colours. A change shows at once, and so do new answers. Before there are any, the figures are drawn from
// made-up answers and say so, so that they can be prepared before class. Nothing leaves this browser.
// Above the figures stand the ways to deal with many at once: 結果を画像にして配る, one picture for each section of the survey
// (js/survey/section-card.js), and for questions with the same choices a line that makes all of their figures, or gives
// them one style (js/survey/style-card.js). Under each figure: what was played, as the teacher writes it for the class, or
// as it is taken from the notes of the class for all questions at once, with the right answers (js/survey/stimulus-card.js).
//   createFigures({ form, state, save, rows, anyone, ui, about, saveCsv, earlier, cats, hide, sample, open, counted, righted })
//     → { node, button(id), count(), show(on), update(), destroy(), notes(), drawn(id), tellAll(list, { make, stay }), right(id),
//         tell(question id), others() }
//     state.figs: the definitions (js/survey/figure.js), kept by the panel; state.figFrom: the day of the handout they
//     come from, until the teacher has read the line that says so. ui: a Map with what is open, which lives as long as
//     the panel. rows(): [{ answers, dev, at, no }], the answers that count; anyone(): is there any answer at all?
//     about(): { title, survey, day } for the files; saveCsv(lines, name); earlier(): { figs, at } to start with, or null
//     cats(question), hide(question): the teacher's categories and hidden words of written answers; sample(): one
//     made-up set of answers, as stored; open(): bring this tab to the front; counted(): the number of figures changed;
//     righted(): other right answers are known than before (right(id): those of a question or a row, js/survey/rights.js);
//     others: a node that stands between the figures and おすすめの図 (the cards of 条件別の集計); offers(): the buttons
//     that make one of those. state.sheet: the choices of the pictures to hand out. ai: what js/survey/stimulus-card.js needs
// Styles: .sv-fig-* in css/survey-panel.css.

import { t, lang, plain } from "../i18n.js";
import { el, put, toast, saveBlob } from "../util.js";
import { DEMO } from "../api.js";
import { breakJa } from "../wrap-ja.js";
import { palette, LIGHT, svgToPng } from "../charts.js";
import { noteMark } from "../svg-text.js";
import { daysText, fileName, reportSvg } from "../report.js";
import { resultWords } from "../result-words.js";
import { growFrom, icon, menuButton, OUT_MS } from "../ui.js";
import { FIGS_READ } from "../kept.js";
import { LIMITS, parseValue, questions } from "./form.js";
import {
  FIG_LIMITS, FAMILY, SERIES, ctxOf, gridIn, groupings, pick, figureOf, cleanFig, drawnIn, firstFig, newFigId, itemsOf, moved, notesNow, playedIn, playedOf, readFigs, swapped, rightOf, seriesOf, styleOf, suggestions,
  withNotes, withStyle,
} from "./figure.js";
import { figSvg, footHeight } from "./figure-chart.js";
import {
  sourceWords, varName, levelText, groupText, titleOf, figWords, resultText, textOf, tableOf, csvLines, figReport, playedText, rateNames,
} from "./figure-text.js";
import { cleanSheet, withoutFig } from "./section-report.js";
import { openSheets } from "./section-card.js";
import { alikeOf, figsOf, openStyle } from "./style-card.js";
import { openPlayed } from "./stimulus-card.js";
import { rightsOf, NONE } from "./rights.js";
import { w, p, copyOf, between, without, same, fill, field, seg, menu, flag, number, thumb, styleParts } from "./figure-set.js";

const WIDTH = { min: 480, max: 860, phone: 640, report: 760, png: 1920 };        // of the sheet; of a saved picture in px
const SAMPLE = 24;                       // made-up respondents
// ---- what a mark says: under the pointer, or when it is tapped

let bubble = null;
const hush = () => { if (bubble) { bubble.remove(); bubble = null; } };
export function tips(node) {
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
  open = () => {}, counted = () => {}, righted = () => {}, others = null, offers = () => [], ai = null,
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
  const defs = readFigs(form, state.figs, { words: sourceWords(t) }, FIGS_READ);           // (more than can be added here: other devices have some as well)
  const cards = new Map(), buttons = new Map();
  let gone = null;                                          // the figure deleted last: { def, i, title }
  let D = null;                                             // the answers that are drawn: { rows, ctx, made }
  let on = false, stale = true, held = false, large = null;
  let undrawn = false;                                      // figures came or went while the tab was closed

  const tab = ui.get("~tab") || { ideas: null, made: null };             // ideas: open or not, once the teacher has chosen
  ui.set("~tab", tab);
  const uiOf = id => { if (!ui.has(id)) ui.set(id, { open: false, tableOpen: false, edit: false, folds: {} }); return ui.get(id); };
  const keep = () => { state.figs = defs; save(); counted(); for (const id of buttons.keys()) nameButton(id); knowAgain(); };

  // ---------------------------------------------------------------- the right answers that this page knows

  // From a quiz, the figures and 条件別に集計 (js/survey/rights.js); worked out again when one of these has changed
  let known = null, knew = null;
  const rights = () => known || (known = rightsOf(form, { figs: defs, an: Array.isArray(state.an) ? state.an : [] }));
  const right = id => rights().get(id) || [];
  function knowAgain() {
    known = null;
    const now = JSON.stringify([...rights()]);
    if (now === knew) return false;
    knew = now;
    righted();
    return true;
  }
  /** The right answers of rows, "q1.r0=c0", are no matter of looks: they stay when the looks start anew. */
  const isFact = k => /^[^=]+\.[^=]+=/.test(k), facts = def => def.mark.filter(isFact);
  /** Those that the teacher has given for the rows of these questions, for a new figure: it keeps them, whatever becomes of the
   *  others. (Those of a quiz, and of the names in the results, are in the survey itself.) */
  const always = rightsOf(form);
  const factsOf = of => [...rights()].filter(([id, l]) => id.includes(".") && of.some(x => x.split(/[.#]/)[0] === id.split(".")[0]) && (always.get(id) || []).join() !== l.join())
    .flatMap(([id, l]) => (l.length ? l : [NONE]).map(o => `${id}=${o}`));

  // ---------------------------------------------------------------- the answers

  /** Made-up answers, the same as long as the page is open. */
  function madeUp() {
    if (!tab.made) tab.made = Array.from({ length: SAMPLE }, () => parseValue(sample() || "")).filter(Boolean).map((answers, i) => ({ answers, dev: "~" + i, at: 0, no: i + 1 }));
    return tab.made;
  }
  function read() {
    const real = anyone(), list = real ? rows() : madeUp();
    known = null;
    D = { rows: list, ctx: ctxOf(form, list, { lang: lang(), words: sourceWords(t), right, ...(real ? { cats, hide } : {}) }), made: !real && list.length > 0 };
  }
  /** The figure that this question starts with. The answers may have come while this tab was out of sight. */
  const firstOf = id => { if (stale) read(); return firstFig(form, id, defs, D.ctx); };
  const work = def => figureOf(form, def, D.rows, D.ctx);
  const wordsFor = (R, def) => { const x = figWords(R, def, t); if (D.made) x.made = p("c.madeMark"); return x; };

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
      make(firstOf(id));
    } });
    buttons.set(id, { node, q });
    nameButton(id);
    return node;
  }

  // ---------------------------------------------------------------- the tab

  // 結果を画像にして配る: what most teachers come for stands first, and works without a single figure of their own
  /** One dialog at a time. closed: what comes when it has closed. */
  function dialog(opens, closed = () => {}) {
    const was = tab.dlg, now = opens(() => { if (tab.dlg === now) tab.dlg = null; closed(); });
    tab.dlg = now;
    if (was) was.close();
  }
  const sheets = (at = {}) => dialog(shut => openSheets(src, { ...at, closed: shut }));
  const parted = form.items.some(it => it.type === "section");
  const give = el("section", { class: "card sv-fig-give", "aria-labelledby": "figGive", "data-testid": "fig-give" },
    el("h3", { class: "h-sm", id: "figGive" }, w("c.give")), el("p", { class: "hint" }, w(parted ? "c.give.lead" : "c.give.leadOne")),
    el("div", { class: "row" }, el("button", { type: "button", class: "btn primary", "data-testid": "fig-sheets", onclick: () => sheets() }, w(parted ? "c.give.sheets" : "c.give.sheet")),
      ai ? el("button", { type: "button", class: "btn", "data-testid": "fig-tell", onclick: () => tell() }, w("c.tell")) : null));
  give.hidden = !questions(form).length;
  /** 音の説明と正解: of all questions, or of this one, a grid. stay: what comes of it is seen where the button was; applied():
   *  called right before it is there; closed(): when the dialog has closed. */
  function tell(about1 = "", { stay = false, applied = () => {}, closed = () => {} } = {}) {
    const all = tab.tells || (tab.tells = {});
    dialog(shut => openPlayed(src, { kept: all[about1] || (all[about1] = {}), only: about1, stay, applied, closed: shut }), closed);
  }
  /** 正解を入れる, or 正解を直す, for the grid that a figure shows; null for other figures, and in a quiz, which has them. sheet: the
   *  button is in the dialog of the pictures, which opens again there after it. */
  function rightButton(R, attrs, sheet = null) {
    const v = gridIn(form, R);
    if (!v) return null;
    const some = R.all.some(x => right(x.id).length), q = qName(v.no);
    const press = () => {
      if (!sheet) { tell(v.key); return; }
      const next = tab.next = { ...sheet };
      tell(v.key, { stay: true, closed: () => { tab.next = null; if (src.owner.isConnected) src.sheets(next); } });
    };
    return el("button", { type: "button", "aria-label": p(some ? "c.right.editOf" : "c.right.addOf", { q }), ...attrs, onclick: press }, w(some ? "c.right.edit" : "c.right.add"));
  }
  const bars = el("div", { class: "sv-fig-bars", "data-testid": "fig-bars" });
  const newBtn = el("button", { type: "button", class: "btn", "data-testid": "fig-new", onclick: () => make({ of: [] }) }, w("c.new"));
  const allBtn = el("button", { type: "button", class: "btn", "data-testid": "fig-all", onclick: () => saveAll() }, w("c.all"));
  const lead = el("p", { class: "sv-fig-lead" }, w("c.lead"));
  const madeNote = el("p", { class: "sv-fig-made", role: "status", "data-testid": "fig-made" }, w("c.made"));
  const list = el("div", { class: "sv-figs" });
  const ideaList = el("div", { class: "sv-fig-ideas" }), trials = offers();
  const ideas = el("details", { class: "more sv-fig-ideabox", "data-testid": "fig-ideas" }, el("summary", { onclick: () => { tab.ideas = !ideas.open; } }, w("c.ideas")), el("div", { class: "stack" }, el("p", { class: "hint" }, w("c.ideas.note")), ideaList,
    trials.length ? el("div", { class: "stack tight" }, el("p", { class: "hint" }, w("c.ideas.trials")), el("div", { class: "row" }, trials)) : null));
  ideas.addEventListener("toggle", () => { if (ideas.open && on) drawIdeas(); });
  const node = el("div", { class: "sv-figtab", "data-testid": "figures" }, give, el("div", { class: "sv-fig-top" }, lead, el("div", { class: "row" }, newBtn, allBtn)), madeNote, bars, list, others, ideas);
  // A control must not be replaced between press and release: new answers wait until then, and the end of the press before
  // does not end this one
  let freeing = 0;
  const hold = () => { clearTimeout(freeing); held = true; };
  node.addEventListener("pointerdown", hold);
  const letGo = () => { if (!held) return; clearTimeout(freeing); freeing = setTimeout(() => { held = false; if (stale && on) refresh(); }, 80); };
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
    add(clean({ ...withFacts(lit0(raw.of), raw.of), stimulus: heard(raw.of), ...raw, id: freshId() }), defs.length, { settings: true });
  }
  const withFacts = (mark, of) => { const l = factsOf(of); return l.length ? { mark: [...mark, ...l], right: true } : { mark }; };
  /** What was played in these questions, as the teacher has written it under another figure. */
  const heard = of => Object.assign({}, ...defs.map(d => Object.fromEntries(Object.entries(d.stimulus).filter(([k]) => of.some(x => x.split(/[.#]/)[0] === k.split(".")[0])))));
  /** Where the figure of a question belongs among the others: beside those of the questions with the same choices, else beside
   *  that of the question before it, or after it. */
  function placeOf(id) {
    const like = alike.find(s => s.ids.includes(id));
    for (const ids of [like ? like.ids : [], questions(form).map(q => q.id)]) {
      const i = ids.indexOf(id), before = ids.slice(0, Math.max(0, i)).map(own).filter(Boolean).pop(), after = ids.slice(i + 1).map(own).find(Boolean);
      if (before || after) return before ? defs.indexOf(before) + 1 : defs.indexOf(after);
    }
    return defs.length;
  }
  /** A figure for each of these questions, as many as there is room for; `more` may add something to each. */
  function makeEach(ids, more = d => d) {
    return ids.slice(0, Math.max(0, FIG_LIMITS.figs - defs.length)).map(id => {
      const first1 = firstOf(id), def = more(clean({ ...first1, ...withFacts(first1.mark.filter(k => !isFact(k)), [id]), stimulus: heard([id]), id: freshId() }));
      ui.delete(def.id);
      defs.splice(placeOf(id), 0, def);
      return def;
    });
  }
  /** Bring new figures into sight, one after the other as they stand. */
  function showNew(made) {
    for (const c of cards.values()) c.fold();
    open();
    drawList();
    cards.get(defs.find(d => made.includes(d)).id).show();
  }
  /** What has been done, with the way back: at the foot of the page, or in the dialog that comes next, which would be over it. */
  function say(text, testid, run) {
    const said = text.filter(Boolean).join(plain(t("svf.sp"))), act = { label: w("c.undo"), testid, run };
    if (tab.next) tab.next.said = { text: said, act }; else toast(said, 0, act);
  }
  const noRoom = left => (left ? w("c.madeLeft", { n: left, max: FIG_LIMITS.figs }) : "");
  /** The figures of several questions, one for each that has none yet, all in the same style. */
  function makeAll(ids) {
    const none = ids.filter(id => !own(id)), made = makeEach(none);
    if (!made.length) { toast(w("c.max", { max: FIG_LIMITS.figs })); return; }
    keep();
    showNew(made);
    say([w("c.madeN", { n: made.length }), noRoom(none.length - made.length)], "fig-unmake", () => takeOut(made));
  }
  /**
   * What was played, and the right answers, for many questions at once, list: [{ id ("e1" | "g1.r0"), stimulus, answer: [option
   * id, …] }] (either may be left out): into the figures that show them and, with `make`, into a new one for each question that
   * is in none. The first right answers of a grid turn the figure of it alone into that of how many were right, whatever it was.
   * stay: this tab is not brought to the front. → { told: questions that got something, made: new figures, left: questions
   * without room for one }
   */
  function tellAll(list, { make: some = true, stay = false } = {}) {
    const was = [], qOf = x => x.id.split(".")[0], has = id => defs.some(d => drawnIn(d, id)), told = new Set();
    const none = !some ? [] : [...new Set(list.filter(x => (x.stimulus || (x.answer && x.answer.length)) && !has(x.id)).map(qOf))];
    const fresh = [...new Set(list.filter(x => x.id.includes(".") && x.answer && x.answer.length).map(qOf))].filter(q => ![...rights()].some(([id, l]) => l.length && id.startsWith(q + ".")));
    for (const d of defs) {
      const next = withNotes(form, d, list, D.ctx);
      if (next === d) continue;
      was.push(copyOf(d));
      Object.assign(d, next);
      for (const x of list) if (drawnIn(d, x.id)) told.add(qOf(x));
    }
    for (const q of fresh) {
      const mine = defs.filter(d => d.of.length === 1 && d.of[0] === q && !d.by && was.some(x => x.id === d.id));
      if (mine.length && !mine.some(d => !d.kind)) mine[0].kind = "";
    }
    const made = makeEach(none, def => withNotes(form, def, list, D.ctx)), left = none.length - made.length;
    for (const d of made) told.add(d.of[0].split(/[.#]/)[0]);
    if (!told.size) { if (left) toast(w("c.max", { max: FIG_LIMITS.figs })); return { told: 0, made: 0, left }; }
    redrawn();
    if (stay) listAgain(); else if (made.length) showNew(made); else open();
    const n = told.size, one = n === 1 && list.some(x => x.id.includes(".") && x.answer && x.answer.length), texts = list.some(x => x.stimulus);
    say([one ? w("c.tell.doneOf", { q: qName(questions(form).findIndex(q => told.has(q.id)) + 1) }) : w(texts ? "c.tell.done" : "c.tell.doneRight", { n }), made.length ? w("c.tell.made", { n: made.length }) : "", noRoom(left)], "fig-untell", () => {
      for (const x of was) { const d = defs.find(y => y.id === x.id); if (d) Object.assign(d, clean(x)); }
      if (made.length) takeOut(made);
      redrawn();
    });
    return { told: told.size, made: made.length, left };
  }
  function takeOut(some) {
    for (const def of some) {
      const c = cards.get(def.id), i = defs.indexOf(def);
      if (i >= 0) defs.splice(i, 1);
      if (c) { if (sizes) sizes.unobserve(c.pic); cards.delete(def.id); }
    }
    keep();
    listAgain();
  }
  /** The list as it is now, or when the tab is opened. */
  const listAgain = () => { if (on) drawList(); else stale = undrawn = true; };
  /** These figures in the style of `like`, a definition. What was there comes back at a press. */
  function restyle(ids, like, { items = false, said = "c.style.done" } = {}) {
    const style = styleOf(like, work(like).kind), was = [], stay = [];
    for (const d of defs) {
      if (!ids.includes(d.id)) continue;
      const next = withStyle(form, d, style, D.ctx, { items });
      was.push(copyOf(d));
      Object.assign(d, next.def);
      if (next.kept) stay.push(defs.indexOf(d) + 1);
    }
    if (!was.length) return;
    redrawn();
    toast([w(said, { n: was.length }), stay.length ? w("c.style.stay", { figs: figList(stay) }) : ""].filter(Boolean).join(plain(t("svf.sp"))), 0, { label: w("c.undo"), testid: "fig-unstyle", run: () => {
      for (const x of was) { const d = defs.find(y => y.id === x.id); if (d) Object.assign(d, clean(x)); }
      redrawn();
    } });
  }
  const redrawn = () => { keep(); if (!on) { stale = true; return; } for (const c of cards.values()) c.update(); drawTop(); drawIdeas(); };
  /** A number for a new figure. What was chosen for the pictures about an earlier one with this number does not go for it. */
  function freshId() {
    const id = newFigId(new Set([...defs.map(d => d.id), ...(gone ? [gone.def.id] : [])]));
    if (state.sheet) state.sheet = withoutFig(state.sheet, "f:" + id);
    return id;
  }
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
    undrawn = false;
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
    drawBars();
  }

  // ---- questions with the same choices (環境音クイズ: 1番 to 8番): one press for all of them

  /** 図1〜図4・図7: the numbers of figures, those in a row as from … to. */
  function figList(nos) {
    const runs = [];
    for (const n of [...nos].sort((a, b) => a - b)) { const r = runs[runs.length - 1]; if (r && r[1] === n - 1) r[1] = n; else runs.push([n, n]); }
    return runs.map(([a, b]) => (a === b ? p("c.no", { n: a }) : p(b === a + 1 ? "c.no.two" : "c.no.to", { a: p("c.no", { n: a }), b: p("c.no", { n: b }) }))).join(p("dot"));
  }
  const alike = seriesOf(form), byHead = seriesOf(form, { by: "head" }), short = s => { const x = [...plain(s || "").trim()]; return x.length > 16 ? x.slice(0, 15).join("") + "…" : x.join(""); };
  const askedAs = new Map(form.items.map(it => [it.id, it.title || ""]));
  function bar(set) {
    const none = set.ids.filter(id => !own(id)), figs = figsOf(defs, set.ids);
    const name = i => [qName(set.nos[i]), short(askedAs.get(set.ids[i]))].filter(Boolean).join(" "), from = p("c.alike.from", { a: name(0), b: name(set.ids.length - 1) });
    const heads = none.length ? byHead.filter(h => h.head && h.ids.every(id => set.ids.includes(id))).map(h => ({ h, ids: h.ids.filter(id => none.includes(id)) })).filter(x => x.ids.length) : [];
    const text = !none.length ? w("c.alike.figs", { figs: figList(figs.map(d => defs.indexOf(d) + 1)) }) : figs.length ? w("c.alike.left", { all: set.ids.length, n: none.length }) : w("c.alike", { n: set.ids.length });
    return el("div", { class: "hint-band sv-fig-bar", "data-testid": "fig-bar" },
      el("div", {}, el("b", {}, text), none.length ? el("span", { class: "ugc", text: breakJa(set.section.title ? p("c.alike.in", { sec: plain(set.section.title), qs: from }) : from) }) : null),
      el("div", { class: "row" },
        none.length ? el("button", { type: "button", class: "btn pill", "data-fk": "make:" + set.ids[0], "data-testid": "fig-bar-make", onclick: () => makeAll(none) }, w(figs.length ? "c.alike.makeLeft" : "c.alike.make", { n: none.length })) : null,
        heads.length > 1 ? menuButton({ class: "btn pill", "data-testid": "fig-bar-heads" }, [w("c.alike.heads"), icon("chev", "dn")], () => heads.map(x => ({ label: w("c.alike.head", { head: x.h.head, n: x.ids.length }), run: () => makeAll(x.ids), testid: "fig-bar-head" }))) : null,
        figs.length > 1 ? el("button", { type: "button", class: "btn pill", "data-fk": "style:" + set.ids[0], "data-testid": "fig-bar-style", onclick: () => style1(figs[0], figs.map(d => d.id)) }, w("c.alike.style", { n: figs.length })) : null));
  }
  const style1 = (base, ids) => dialog(shut => openStyle(src, { base, ids, closed: shut }));
  function drawBars() {
    const some = alike.filter(s => s.ids.some(id => !own(id)) || figsOf(defs, s.ids).length > 1), few = some.length > 3 && !tab.bars ? some.slice(0, 2) : some;
    fill(bars, () => [...few.map(bar), few.length < some.length ? el("div", { class: "row" }, el("button", { type: "button", class: "btn quiet", "data-testid": "fig-bars-more", onclick: () => { tab.bars = true; drawBars(); } }, w("c.alike.more", { n: some.length - few.length }))) : null].filter(Boolean));
    bars.hidden = !some.length;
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
  /** What was played, as it stands under a figure in a picture. */
  const heardIn = (R, def) => (def.parts.stimulus ? playedText(form, R, def, t) : []);
  /** The first lines of a picture with explanation: the class and the survey; the day. */
  function origin() {
    const a = about();
    return { eyebrow: [...new Set([a.title, a.survey].filter(Boolean))].join(p("gap")), sub: [daysText(D.rows.map(x => x.at), lang())].filter(Boolean) };
  }
  function saveAll() {
    const a = about(), from = origin(), some = defs.map((def, i) => ({ def, i, R: work(def) })).filter(x => x.R.kind && x.R.people);
    if (!some.length) return;
    const svg = reportSvg({ eyebrow: a.survey && a.title ? a.title : "", title: a.survey || a.title || p("tab"), sub: from.sub, foot: plain(t("rep.foot")),
      charts: some.map(({ def, i, R }) => ({ title: p("c.no", { n: i + 1 }), svg: figSvg(R, def, { width: WIDTH.report, pal: LIGHT, words: wordsFor(R, def) }), played: heardIn(R, def), text: textOf(R, def, t) })) });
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
    const played = el("div", { class: "sv-fig-played", "data-testid": "fig-played-" + id });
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
    const out = el("div", { class: "sv-fig-out" }, pic, played, saves, about1);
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
      // What was played and what was right is no matter of looks
      change({ ...clean({ id, of: def.of, by: def.by, mark: [...lit0(def.of), ...facts(def)], right: facts(def).length > 0, stimulus: def.stimulus }), note: def.note });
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
      drawPlayed();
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
    // ---- どんな音だったか, under the picture: as it is read, and as it is written

    const said = playedIn(form);
    /** What the teacher writes; as long as it is what the questionnaire says, nothing of its own. */
    function hear(key, text) {
      const next = { ...def.stimulus, [key]: text };
      if (text.trim() === said.get(key)) delete next[key];
      def.stimulus = clean({ ...def, stimulus: next }).stimulus;
      keep();
    }
    function drawPlayed() {
      // Of right answers, the names of the bars say what was played already, where it is short
      const inName = R.kind === "rate" ? rateNames(R, def, t) : new Map(), shown = R.kind === "rate" ? R.all.filter(v => !def.hide.includes(v.id)) : R.vars;
      const all = playedOf(form, def, shown, { all: true }), any = all.some(x => x.text), some = all.filter(x => x.text && !(inName.get(x.id) || {}).said), rowOf = x => (x.v ? plain(x.v.row || "") : "");
      played.hidden = !all.length || !def.parts.stimulus;
      if (played.hidden) { u.hear = false; put(played); return; }
      const which = all.map(x => x.id).join();
      if (u.hear) { if (played.dataset.of !== which || !played.querySelector("textarea")) { played.dataset.of = which; writePlayed(all, rowOf); } return; }
      const write = label => el("button", { type: "button", class: "btn quiet", "data-testid": "fig-played-edit", onclick: () => { u.hear = true; drawPlayed(); played.querySelector("textarea").focus(); } }, label);
      const mark = el("span", { class: "sv-fig-noteic", "aria-hidden": "true" });
      mark.innerHTML = `<svg viewBox="0 0 12 16">${noteMark(0, 0, 14.8, "currentColor")}</svg>`;
      const tellBtn = D.made ? null : rightButton(R, { class: "btn quiet", "data-testid": "fig-played-right" });
      put(played, some.length ? [mark, el("div", { class: "sv-fig-heard ugc" }, some.map(x => el("p", {}, rowOf(x) ? [el("b", { text: breakJa(rowOf(x)) }), " "] : null, el("span", { text: breakJa(x.text) })))), write(w("c.played.edit"))] : write([mark, w(any ? "c.played.editAll" : "c.played.add")]), tellBtn);
    }
    function writePlayed(all, rowOf) {
      const done = () => { u.hear = false; drawPlayed(); const b = played.querySelector("button"); if (b) b.focus({ preventScroll: true }); };
      const one = all.length === 1, back = all.some(x => said.get(x.id) && x.id in def.stimulus);
      put(played, el("div", { class: "field sv-fig-hear" }, el("span", {}, w("c.played")), el("p", { class: "hint" }, w("c.played.note")),
        all.map((x, i) => {
          const area = el("textarea", { class: "ugc", rows: one ? "2" : "1", maxlength: String(LIMITS.stimulus), placeholder: i ? "" : p("c.played.ph"), "aria-label": rowOf(x) || p("c.played"), "data-testid": "fig-played-area", oninput: () => hear(x.id, area.value) });
          area.value = x.text;
          return one ? area : el("label", { class: "sv-fig-hearrow" }, el("span", { class: "ugc", text: breakJa(rowOf(x) || p("c.played.all")) }), area);
        }),
        el("div", { class: "row" }, el("button", { type: "button", class: "btn", "data-testid": "fig-played-done", onclick: done }, t("rep.done")),
          back ? el("button", { type: "button", class: "btn quiet", "data-testid": "fig-played-back", onclick: () => { for (const x of all) hear(x.id, said.get(x.id) || ""); done(); } }, w("c.played.back")) : null)));
    }
    function number1() {
      const n = defs.indexOf(def) + 1;
      put(no, w("c.no", { n }));
      more.setAttribute("aria-label", p("c.more", { n }));
    }

    // ---- saving

    const file = (what, ext) => fileName([about().title, titleOf(R, def, t), what, about().day], ext);
    /** The picture as it stands on the page, on white. */
    const picture = () => bare(figSvg(R, def, { width: innerWidth < WIDTH.phone ? WIDTH.phone : between(width, WIDTH.min, WIDTH.max), pal: LIGHT, words: { ...W, played: heardIn(R, def) } }));
    function savePng() { return savePicture(picture(), file(p("c.file.fig"), "png")); }
    function saveReport() { return savePicture(bare(figReport(R, def, t, { ...origin(), form })), file(p("c.file.report"), "png")); }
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

    const style = styleParts({ now: () => ({ def, R }), work, change, type });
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
          part("of", questionPart, { step: 1 }), part("kind", () => [...style.kind(), rateHint()], { step: 2 }), part("by", groupPart, { step: 3, shown: () => def.of.length > 0 }),
          part("where", wherePart, { fold: true, shown: () => def.of.length > 0, sum: () => (def.where.length ? w("c.where.sum", { n: R.of, k: R.asked }) : "") }),
          part("how", () => style.how(), { fold: true, shown: () => style.how().length > 0 }),
          part("items", itemsPart, { fold: true, shown: () => !!R.kind && itemSets().length > 0 }),
          part("look", () => [...style.names(), ...style.color(), ...style.shape()], { fold: true, shown: () => !!R.kind }),
        ];
        put(set, parts.map(x => x.node), others1, el("div", { class: "row" }, el("button", { type: "button", class: "btn", "data-testid": "fig-close-" + id, onclick: () => { settings(false); gear.focus({ preventScroll: true }); } }, w("c.close"))));
      }
      for (const x of parts) x.draw(live);
      drawOthers();
    }
    /** Of a grid without right answers: with them there is one more kind, how many were right. */
    function rateHint() {
      const b = R.kind && !R.kinds.includes("rate") && !D.made ? rightButton(R, { class: "btn pill", "data-fk": "right-add", "data-testid": "fig-right-add" }) : null;
      return b && !R.all.some(v => right(v.id).length) && R.vars.length > 1 ? el("p", { class: "hint sv-fig-ratehint" }, el("span", {}, w("c.right.hint")), " ", b) : null;
    }
    /** At the end of the settings: the same style for other figures. */
    const others1 = el("div", { class: "hint-band sv-fig-bar", "data-testid": "fig-others-" + id });
    function drawOthers() {
      const set1 = alikeOf(form, def), like = set1 ? figsOf(defs, set1.ids).filter(d => d !== def).map(d => d.id) : [];
      others1.hidden = defs.length < 2 || !R.kind;
      if (others1.hidden) return;
      fill(others1, () => [el("div", {}, el("b", {}, w("c.style.use")), el("span", {}, w("c.style.keep"))), el("div", { class: "row" },
        like.length ? el("button", { type: "button", class: "btn primary", "data-fk": "alike", "data-testid": "fig-style-alike", onclick: () => restyle(like, def, { said: "c.style.used" }) }, w("c.style.useAlike", { n: like.length })) : null,
        el("button", { type: "button", class: "btn", "data-fk": "pick", "data-testid": "fig-style-pick", onclick: () => style1(def, [id, ...like]) }, w("c.style.pick")))]);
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
      const style1 = def.mark.filter(k => !isFact(k)), mark = same(style1, lit0(def.of)) ? lit0(next.of) : style1, more = factsOf(next.of);
      change({ ...next, mark: [...mark, ...more], ...(more.length ? { right: true } : {}) });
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

    // Names, order, what is shown and what stands out

    /** Can one item of these have the colour alone? Only where the colours are theirs. */
    const itemSets = () => itemsOf(form, def, D.rows, D.ctx).filter(s => s.what !== "answers" || (FAMILY[R.kind] === "count" && R.kind !== "rate") || s.items.some(x => def.hide.includes(x.keys[0])));        // elsewhere the answers are numbers
    const lights = what => (what === "answers" ? ["donut", "stack", "likert"].includes(R.kind) || (["bar", "column"].includes(R.kind) && !R.group && R.vars.length < 2)
      : what === "groups" ? !!R.group && ["bar", "column", "hist", "dots", "box", "violin", "mean", "scatter"].includes(R.kind) && R.group.levels.length <= SERIES * 2 : !R.group && ["bar", "column", "rate", "dots", "box", "violin", "mean"].includes(R.kind));
    function itemsPart() {
      const sets = itemSets(), any = Object.keys(def.names).length + def.order.length + def.hide.length > 0 || !same(def.mark.filter(k => !isFact(k)), lit0(def.of));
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
      const stars = sets.some(s => lights(s.what)), v = R.vars[0];
      // One question without an answer key: is what is picked out here the right answer?
      const tellRight = stars && R.vars.length === 1 && def.mark.some(k => k.startsWith(v.key + "=")) && !rightOf(form, v.id).length;
      return [el("p", { class: "hint" }, [sets.some(s => s.what !== "vars") ? w("c.items.note") : "", stars ? w("c.items.markNote") : ""].filter(Boolean).join(plain(t("svf.sp")))),
        tellRight ? flag("right", def.right, x => change({ right: x }), w("c.right")) : null,
        ...sets.map(({ what, items }) => el("div", { class: "sv-fig-items" }, sets.length > 1 ? el("h5", {}, w("c.items." + what)) : null, el("ol", { "data-top": what, "data-testid": "fig-items-" + what }, items.map((x, i) => row(what, items, x, i, lights(what)))))),
        any ? el("div", { class: "row" }, el("button", { type: "button", class: "btn pill", "data-fk": "items-reset", "data-testid": "fig-items-reset", onclick: () => change({ names: {}, order: [], hide: [], mark: [...lit0(def.of), ...facts(def)] }) }, w("c.items.reset"))) : null];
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
  // The class looks at it: which answer is right, and what was played, are told at a press, for one figure after the other

  function showLarge(first) {
    let i = Math.max(0, defs.indexOf(first)), told = false;
    const stage = tips(el("div", { class: "sv-fig-stage", role: "img", "data-testid": "fig-stage" })), at = el("span", { class: "sv-fig-at", "aria-live": "polite" });
    const go = by => { const was = i; i = between(i + by, 0, defs.length - 1); if (i !== was) told = false; draw(); };
    const tell = el("button", { type: "button", class: "btn", "data-testid": "fig-big-tell", onclick: () => { told = !told; draw(); } });
    const to = (by, key, sign) => el("button", { type: "button", class: "btn", "aria-label": p("c.big." + key), title: p("c.big." + key), "data-testid": "fig-big-" + key, onclick: () => go(by) }, sign);
    const prev = to(-1, "prev", "←"), next = to(1, "next", "→");
    const full = el("button", { type: "button", class: "btn", "data-testid": "fig-big-full", onclick: () => (document.fullscreenElement ? document.exitFullscreen() : node2.requestFullscreen()).catch(() => {}) }, w("c.big.full"));
    const node2 = el("dialog", { class: "sv-fig-large", tabindex: "-1", "aria-label": p("c.big"), "data-testid": "fig-large" }, stage,
      el("div", { class: "sv-fig-bigbar" }, el("div", { class: "row" }, prev, at, next), el("div", { class: "row" }, tell, full, el("button", { type: "button", class: "btn", "data-testid": "fig-big-close", onclick: () => node2.close() }, w("c.big.close")))));
    full.hidden = typeof node2.requestFullscreen !== "function";
    function draw() {
      // How many were right tells it, too: before the press, the answers themselves
      const own1 = defs[i], R1 = work(own1), rate = R1.kind === "rate", right = rate || (R1.right || []).some(k => own1.mark.includes(k)), played = heardIn(R1, own1), quiet = !told && (right || played.length > 0);
      const def = !quiet || !right ? own1 : rate ? { ...own1, kind: R1.kinds.find(k => k !== "rate") } : { ...own1, mark: without(own1.mark, R1.right), right: false }, R = def === own1 ? R1 : { ...work(def), right: [] };
      const both = played.length > 0 || (rate && [...rateNames(R1, own1, t).values()].some(x => x.played));
      const W = { ...wordsFor(R, def), played: quiet ? [] : played }, wide = Math.max(280, stage.clientWidth), width = wide / between(wide / 780, 1, 2.6);
      // The lines that a press adds have their place from the start: the bars stay where they are
      stage.innerHTML = figSvg(R, def, { width, aspect: Math.max(0.3, stage.clientHeight / wide), pal: palette(), words: W, foot: footHeight(R1, own1, { width, words: { ...wordsFor(R1, own1), played } }) });
      stage.setAttribute("aria-label", [W.title, ...W.sub, W.made || "", ...W.played, ...(D.made || quiet ? [] : textOf(R, def, t))].filter(Boolean).join(" "));
      tell.hidden = !right && !played.length;
      put(tell, w(told ? "c.big.hide" : right ? (both ? "c.big.tellBoth" : "c.big.tellRight") : "c.big.tellPlayed"));
      put(at, w("c.big.at", { n: i + 1, all: defs.length }));
      prev.disabled = i === 0;
      next.disabled = i === defs.length - 1;
      prev.hidden = next.hidden = at.hidden = defs.length < 2;
      const a = document.activeElement;
      if (!a || !node2.contains(a) || a.disabled) node2.focus({ preventScroll: true });      // a disabled button would swallow the arrow keys
      hush();
    }
    const onKey = e => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -1, PageDown: 1 }[e.key], show = { ArrowDown: true, ArrowUp: false }[e.key];
      if (by) { e.preventDefault(); go(by); } else if (show != null && !tell.hidden) { e.preventDefault(); told = show; draw(); }
    };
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
    if (undrawn || had.length !== defs.length || !list.childNodes.length) drawList(); else { drawTop(); drawIdeas(); }
    for (const c of had) c.update();                        // a new card is drawn from these answers already
    if (large) large.draw();
    if (tab.dlg) tab.dlg.update();
  }
  const onTheme = () => { if (!on) { stale = true; return; } for (const c of cards.values()) c.repaint(); drawIdeas(); if (large) large.draw(); if (tab.dlg) tab.dlg.update(); };
  addEventListener("themechange", onTheme);
  read();
  knew = JSON.stringify([...rights()]);
  // What the dialogs know of this page. It lives as long as the panel does, so that an open dialog goes on with the figures
  // of now when they are built anew (something came from another tab or another device)
  const src = tab.src || (tab.src = {});
  Object.assign(src, { owner: node, form, data: () => D, defs: () => defs, about, get: () => state.sheet, set: x => { state.sheet = cleanSheet(x); save(); }, work, words: wordsFor, clean, restyle, hold, tellAll, right, rightButton, sheets, ai });
  if (tab.dlg) setTimeout(() => { if (src.owner === node && tab.dlg) tab.dlg.update(); }, 0);
  return {
    node, button,
    count: () => defs.length,
    /** The tab is open, or not: nothing is drawn while it is closed. */
    show(yes) { on = yes; if (on && stale) refresh(); },
    /** What was played and the right answers as they are now, and new ones for them (js/survey/results-agent.js). */
    notes: () => notesNow(form, defs, right), drawn: id => defs.some(d => drawnIn(d, id)), tellAll, right, tell,
    /** 条件別に集計 below has changed: its right answers count for the figures, too. What the teacher looks at stays in its place. */
    others() {
      if (!knowAgain()) return;
      if (!on) { stale = true; return; }
      const at = others ? others.getBoundingClientRect().top : 0;
      refresh();
      const by = others ? others.getBoundingClientRect().top - at : 0;
      if (Math.abs(by) > 1) scrollBy({ top: by, behavior: "instant" });
    },
    /** The answers, the categories or the hidden words changed. */
    update() { stale = true; if (on) refresh(); },
    destroy() {
      removeEventListener("themechange", onTheme);
      removeEventListener("pointerup", letGo, true);
      removeEventListener("pointercancel", letGo, true);
      if (sizes) sizes.disconnect();
      if (large) large.close();
      hush();
      setTimeout(() => { if (src.owner === node && tab.dlg) tab.dlg.close(); }, 0);          // no other took its place
    },
  };
}

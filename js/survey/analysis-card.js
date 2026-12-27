// The cards of 条件別の集計 on the teacher's results page (js/survey/panel.js): a button under a question makes one, and it
// stands with the figures (統計の図), in the order of the questions. A card shows the chart, how to read it, the result in sentences (the teacher can
// rewrite them), the numbers, and saves them as a picture to share, the chart alone, or a CSV. Its settings are a
// table with one row per trial: the right answer, and the level of each condition. The levels can also be written or
// pasted all at once (まとめて入力: text, a table from a spreadsheet, the reply of an AI chat), and the request for such a
// chat can be copied (AIに頼む). Nothing leaves this browser.
//   createAnalyses({ form, state, save, rows, ui, about, saveCsv, earlier, open, known, said }) → { button(q), slot(qid), update(), again(), destroy() }
//     state.an: the definitions (js/survey/analysis.js), kept by the panel; ui: a Map with what is open or typed, which
//     lives as long as the panel (the cards are made anew when the language changes); rows(): [{ answers, at, no }];
//     about(): { title, survey, day }, the class, the survey and today for the files; saveCsv(lines, name);
//     earlier(): { defs, at } to start with when this browser has none for this handout yet, or null. state.anFrom is
//     then the day of the handout they come from, until the teacher has read the line that says so; open(): bring the
//     cards to the front; known(id), said(id): the right answers and what was played, as the other cards of the page have
//     them (js/survey/rights.js, 音の説明)
// Styles: .sv-an-* in css/survey-panel.css.

import { t, lang, plain } from "../i18n.js";
import { el, put, copyable, copyText, toast, saveBlob } from "../util.js";
import { DEMO } from "../api.js";
import { breakJa } from "../wrap-ja.js";
import { palette, LIGHT, svgToPng } from "../charts.js";
import { daysText, fileName } from "../report.js";
import { resultWords } from "../result-words.js";
import { questions, cleanLine } from "./form.js";
import {
  AN_LIMITS, AN_ERRS, AN_CHARTS, trialKind, candidates, trialsOf, vocabulary, groupings, alike, valuesFor, rightOf, newAnId, newDef, cleanDef,
  relevel, splitLevels, analyse, readText, mergeText, readJson, withKnown,
} from "./analysis.js";
import { anSvg, formOf } from "./analysis-chart.js";
import {
  titleOf, chartWords, resultText, textOf, howText, leftText, tableOf, csvLines, analysisReport, questionList, condName, levelName,
} from "./analysis-text.js";
import { aiRequest } from "./analysis-ai.js";
import { AN_READ } from "../kept.js";

const w = (key, vars) => t("svp.an." + key, vars);
/** The same for places that draw no line breaks themselves: labels, placeholders, options, files. */
const p = (key, vars) => plain(w(key, vars));
const copyOf = x => JSON.parse(JSON.stringify(x));
const lastOf = def => def.of[def.of.length - 1];
const PLUS = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 4.5v11M4.5 10h11"/></svg>';
const icon = html => { const s = el("span", { class: "sv-an-i" }); s.innerHTML = html; return s; };
/** Buttons side by side show all levels at once; long or many ones go into a menu. */
const asButtons = labels => labels.length <= 6 && labels.reduce((a, s) => a + [...s].length + 2, 0) <= 22;

export function createAnalyses({ form, state, save, rows, ui, about, saveCsv, earlier = () => null, open: front = () => {}, known = () => [], said = () => "" }) {
  if (!Array.isArray(state.an)) {
    const last = earlier();
    if (last && last.defs.length) {
      state.an = last.defs;
      if (last.at) state.anFrom = last.at;
      save();
    }
  }
  const defs = [];
  for (const d of Array.isArray(state.an) ? state.an : []) {
    const c = cleanDef(form, d);
    if (!c || defs.length >= AN_READ) continue;             // (more than can be added here: other devices have some as well)
    if (defs.some(x => x.id === c.id)) c.id = newAnId(new Set(defs.map(x => x.id)));
    defs.push(c);
  }
  const slots = new Map(), cards = new Map();
  const first = defs.length ? lastOf(defs[0]) : "";         // where the line about an earlier handout stands
  let gone = null;                                          // the definition deleted last: { def, i, at }
  // Charts are drawn anew for another width, after the observer is done: a new chart changes the height at once
  const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(list => requestAnimationFrame(() => {
    for (const e of list) for (const c of cards.values()) if (c.box === e.target) c.resized();
  })) : null;

  const uiOf = id => { if (!ui.has(id)) ui.set(id, { open: false, paste: "", wish: "", pasteOpen: false, aiOpen: false, scopeOpen: false, tableOpen: false, edit: false, msg: null, before: null, touched: false }); return ui.get(id); };
  const keep = () => { state.an = defs; save(); };
  const numberOf = new Map(questions(form).map((q, i) => [q.id, i + 1]));
  const qsOf = ids => questionList(ids.map(id => numberOf.get(id)), t);

  // ---------------------------------------------------------------- the button under a question

  /** For questions that can be trials: the rows of a table, or several questions of one kind (the first of them has it). */
  function button(q, test = "an-make-") {
    if (!trialKind(q)) return null;
    const same = alike(form, q);
    const label = q.type === "grid" ? (q.rows.length > 1 ? (test === "an-make-" ? w("make") : w("makeOf", { qs: qsOf([q.id]) })) : "") : same.length > 1 && same[0] === q.id ? w("makeOf", { qs: qsOf(same) }) : "";
    if (!label) return null;
    return el("button", { type: "button", class: "btn pill sv-an-make", "data-testid": test + q.id, "aria-label": p("makeAria", { n: numberOf.get(q.id), label }), onclick: () => make(q) }, label);
  }

  function make(q) {
    if (defs.length >= AN_LIMITS.defs) { toast(w("max", { max: AN_LIMITS.defs })); return; }
    const of = alike(form, q), from = [...defs].reverse().find(d => d.of.join() === of.join()) || null;
    add(newDef(form, q.id, { id: newAnId(new Set(defs.map(d => d.id))), from, said }), defs.length);
  }

  /** Several trials start with one condition to fill in. */
  const withCond = def => { if (!def.conds.length && trialsOf(form, def.of).length > 1) def.conds.push({ name: "", levels: [], at: {} }); return def; };

  function add(def, i, { open = true } = {}) {
    const was = gone && gone.at;
    ui.delete(def.id);
    uiOf(def.id).open = open;
    defs.splice(i, 0, open ? withCond(def) : def);
    gone = null;
    keep();
    if (was && was !== lastOf(def)) drawSlot(was);
    front();
    drawSlot(lastOf(def));
    const c = cards.get(def.id);
    if (c) c.show();
  }

  // ---------------------------------------------------------------- where the cards are

  function slot(qid) {
    const node = el("div", { class: "sv-an-slot" });
    slots.set(qid, node);
    drawSlot(qid);
    return node;
  }

  function drawSlot(qid) {
    const node = slots.get(qid);
    if (!node) return;
    const kids = defs.filter(d => lastOf(d) === qid).map(d => (cards.get(d.id) || card(d)).node);
    if (state.anFrom && qid === first && kids.length) {
      kids.unshift(el("p", { class: "sv-an-gone", role: "status", "data-testid": "an-kept" }, el("span", { text: breakJa(p("kept", { date: daysText([state.anFrom], lang()) })) }),
        el("button", { type: "button", class: "btn pill", "data-testid": "an-kept-ok", onclick: () => { delete state.anFrom; save(); drawSlot(qid); } }, w("keptOk"))));
    }
    if (gone && gone.at === qid) {
      const { def, i, title } = gone;
      kids.push(el("p", { class: "sv-an-gone", role: "status" }, el("span", { text: w("deleted", { title }) }),
        el("button", { type: "button", class: "btn pill", "data-testid": "an-undelete", onclick: () => add(def, Math.min(i, defs.length), { open: false }) }, w("undo"))));
    }
    node.replaceChildren(...kids);
    node.hidden = !kids.length;
  }

  function remove(def) {
    const i = defs.indexOf(def), c = cards.get(def.id), was = gone && gone.at;
    if (i < 0) return;
    gone = { def, i, at: lastOf(def), title: c ? c.title() : "" };
    defs.splice(i, 1);
    if (c) { if (sizes) sizes.unobserve(c.box); cards.delete(def.id); }
    keep();
    if (was && was !== gone.at) drawSlot(was);
    drawSlot(gone.at);
    const undo = slots.get(gone.at) && slots.get(gone.at).querySelector(".sv-an-gone button");
    if (undo) undo.focus();
  }

  // ---------------------------------------------------------------- one card

  function card(def) {
    const id = def.id, u = uiOf(id);
    let r = null, trials = trialsOf(form, def.of), width = 0;
    const full = () => withKnown(form, def, known);
    const title = () => titleOf(r, def, t);

    const head = el("h3", { class: "sv-q-title ugc", id: "anT-" + id, tabindex: "-1" });
    const which = el("span", { class: "ugc" });
    const gear = el("button", { type: "button", class: "btn", "data-testid": "an-open-" + id, "aria-controls": "anS-" + id, onclick: () => { u.open = !u.open; if (!u.open) u.msg = u.before = null; draw(); } });
    const set = el("div", { class: "sv-an-set", id: "anS-" + id });
    const box = el("div", { class: "sv-an-chart", role: "img", "data-testid": "an-chart-" + id });
    const notes = el("div", { class: "sv-an-notes" });
    const words = resultWords({ name: "an-text-" + id, level: 4, max: AN_LIMITS.note, ui: u, auto: () => resultText(r, def, t), get: () => def.note,
      set: s => { def.note = cleanDef(form, { ...def, note: s }).note; keep(); } });
    const table = el("div", { class: "tablewrap" });
    const tableBox = el("details", { class: "more", "data-testid": "an-table-" + id }, el("summary", { text: w("table") }), table);
    tableBox.open = u.tableOpen;
    tableBox.addEventListener("toggle", () => { u.tableOpen = tableBox.open; });
    const saving = (key, test, fn, cls = "btn") => el("button", { type: "button", class: cls, "data-testid": `${test}-${id}`, onclick: fn }, key);
    const saves = [saving(w("report"), "an-report", saveReport), saving(t("share.savePng"), "an-png", saveChart), saving(t("share.saveCsv"), "an-csv", saveTable)];
    const save3 = el("div", { class: "sv-an-save" }, el("div", { class: "row" }, saves), el("p", { class: "hint", text: w("reportNote") }));
    const acts = el("div", { class: "row sv-an-acts" },
      el("button", { type: "button", class: "btn quiet", "data-testid": "an-copy-" + id, onclick: () => duplicate() }, w("copy")),
      el("button", { type: "button", class: "btn quiet", "data-testid": "an-del-" + id, onclick: () => remove(def) }, w("del")));
    const out = el("div", { class: "sv-an-out" }, box, notes, words.node, tableBox, save3, acts);
    const node = el("section", { class: "card sv-q sv-an", "data-testid": "an-card-" + id, "aria-labelledby": "anT-" + id },
      el("div", { class: "sv-q-head" },
        el("div", { class: "stack tight sv-q-names" },
          el("p", { class: "sv-q-meta" }, el("span", { class: "sv-an-tag", text: w("tag") }), which), head),
        gear),
      el("div", { class: "sv-an-cols" }, set, out));

    function duplicate() {
      if (defs.length >= AN_LIMITS.defs) { toast(w("max", { max: AN_LIMITS.defs })); return; }
      add(newDef(form, def.of[0], { id: newAnId(new Set(defs.map(d => d.id))), from: def }), defs.indexOf(def) + 1);
    }

    /** Take over some new values; the definition stays the same object (state.an holds it). */
    function change(next, all = false) {
      Object.assign(def, cleanDef(form, { ...def, ...next }));
      keep();
      if (all) drawSettings();
      drawOut();
    }

    // ---- the result

    function drawOut() {
      r = analyse(form, full(), rows());
      const has = r.people > 0 && r.used > 0, name = title();
      put(head, breakJa(name));
      put(which, def.of.length === 1 && trials.length < 2 ? w("ofOne", { qs: qsOf(def.of) }) : w("of", { qs: qsOf(def.of), n: trials.length }));
      drawChart();
      const how = howText(r, def, t), left = leftText(r, t);
      put(notes, how.length ? el("p", { class: "hint", text: breakJa(how.join(plain(t("share.sp")))) }) : null, left.map(s => el("p", { class: "hint", text: breakJa(s) })));
      words.draw();
      const tb = tableOf(r, full(), t);
      put(table, el("table", { class: "tbl" },
        el("thead", {}, el("tr", {}, tb.head.map(h => el("th", { class: "ugc", text: breakJa(h) })))),
        el("tbody", {}, tb.rows.map(row => el("tr", {}, row.map(c => (typeof c === "object" ? el("td", {}, c.text, c.note ? el("span", { class: "stat", text: `(${c.note})` }) : null) : el("td", { class: "ugc", text: c }))))))));
      tableBox.hidden = save3.hidden = !has;
      syncChart();
    }

    function drawChart() {
      width = box.clientWidth || width || 640;
      box.innerHTML = anSvg(r, def, { width: Math.min(width, 860), pal: palette(), words: chartWords(r, def, t, rows()) });
      box.setAttribute("aria-label", [title(), ...resultText(r, def, t)].join(" "));
    }

    // ---- saving

    const file = (what, ext) => fileName([about().title, titleOf(r, def, t), what, about().day], ext);
    const saved = () => toast(DEMO ? t("demo.saveNote") : t("share.saved"));
    async function savePicture(svg, name) {
      try { saveBlob(await svgToPng(svg), name); saved(); } catch { toast(t("err.other", { code: "png" })); }
    }
    /** The first lines of the picture: the class, the survey; the day, how many people; the question. */
    function lead() {
      const a = about(), gap = lang() === "ja" ? "　" : " · ", q = def.of.length === 1 ? questions(form).find(x => x.id === def.of[0]) : null;
      return { eyebrow: [...new Set([a.title, a.survey].filter(Boolean))].join(gap),
        sub: [[daysText(rows().map(x => x.at), lang()), p("respondents", { n: r.people })].filter(Boolean).join(gap), q ? `Q${numberOf.get(q.id)} ${q.title}`.trim() : ""] };
    }
    function saveReport() { return savePicture(analysisReport(form, full(), rows(), t, lead()), file(p("file.report"), "png")); }
    function saveChart() { return savePicture(anSvg(r, def, { width: 760, pal: LIGHT, words: chartWords(r, def, t, rows()), caption: howText(r, def, t)[0] || "" }), file(p("file.chart"), "png")); }
    function saveTable() {
      const a = about(), used = rows();
      saveCsv(csvLines(r, full(), t, { title: titleOf(r, def, t), text: textOf(r, def, t),
        about: [[plain(t("svp.csv.survey")), a.survey], ...(a.title ? [[plain(t("svp.csv.title")), a.title]] : []), [p("day"), daysText(used.map(x => x.at), lang())], [plain(t("csv.n")), r.people]] }), file(p("file.table"), "csv"));
      saved();
    }

    // ---- the settings

    const filled = c => Object.keys(c.at).length > 0;
    const focusOn = sel => { const f = set.querySelector(sel); if (f) f.focus({ preventScroll: true }); };
    let cells = null, choices = null;                       // parts that change while the teacher types in others
    const seg = (options, value, onPick, { label, test = "", clear = false }) => {
      const node = el("div", { class: "seg sv-an-seg", role: "group", "data-testid": test || null }), buttons = [];
      const press = () => { for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.value === value)); };
      // Other names, or more of them, go into the same buttons: one that is just being pressed must not be taken away
      // (a Japanese word that is still being converted in a field ends, and changes the names, with the press itself).
      node.fit = (list, now, name) => {
        value = now;
        node.setAttribute("aria-label", name);
        list.forEach((o, i) => {
          if (!buttons[i]) {
            const b = el("button", { type: "button", onclick: () => { value = clear && b.dataset.value === value ? "" : b.dataset.value; press(); onPick(value); } });
            buttons.push(b);
            node.append(b);
          }
          buttons[i].dataset.value = o.id;
          if (buttons[i].textContent !== breakJa(o.label)) put(buttons[i], breakJa(o.label));      // Safari: the text under the pointer, too
        });
        for (const b of buttons.splice(list.length)) b.remove();
        press();
      };
      node.fit(options, value, label);
      return node;
    };
    const menu = (options, value, onPick, { label, test = "" }) => {
      const node = el("select", { "aria-label": label, "data-testid": test || null, onchange: () => onPick(node.value) }, options.map(o => el("option", { value: o.id, selected: o.id === value }, plain(o.label))));
      return node;
    };
    const field = (label, ...kids) => el("div", { class: "field sv-an-field" }, el("span", { text: label }), ...kids);
    /** One of these answers or levels; pressing the chosen one again takes it back. */
    const pick = (options, value, onPick, label, test) => (asButtons(options.map(o => o.label)) ? seg(options, value, onPick, { label, test, clear: true })
      : menu([{ id: "", label: p("empty") }, ...options], value, onPick, { label, test }));

    function draw() {
      node.classList.toggle("open", u.open);
      gear.textContent = w(u.open ? "close" : "open");
      gear.setAttribute("aria-expanded", String(u.open));
      drawSettings();
      drawOut();
    }

    function drawSettings() {
      trials = trialsOf(form, def.of);
      cells = choices = null;
      if (!u.open) { set.hidden = true; set.replaceChildren(); return; }
      set.hidden = false;
      put(set, scope(), values(), trials.length > 1 ? conditions() : null, chartSettings(), heading());
    }

    /** Which questions are the trials: those like the first, or any others that can be averaged. */
    function scope() {
      const list = candidates(form);
      if (list.length < 2) return null;
      const boxes = list.map(c => el("label", { class: "choice" },
        el("input", { type: "checkbox", value: c.q.id, checked: def.of.includes(c.q.id), onchange: e => {
          const of = boxes.map(b => b.firstChild).filter(b => b.checked).map(b => b.value);
          if (!of.length) { e.target.checked = true; return; }
          const before = lastOf(def), kinds = valuesFor(trialsOf(form, of));
          Object.assign(def, withCond(cleanDef(form, { ...def, of, value: kinds.includes(def.value) ? def.value : kinds[0] })));
          change({}, true);
          if (lastOf(def) !== before) { drawSlot(before); drawSlot(lastOf(def)); }
          focusOn(`.sv-an-scope input[value="${CSS.escape(e.target.value)}"]`);
        } }),
        el("span", { class: "ugc", text: breakJa(p("scope.q", { n: c.no, title: c.q.title || plain(t("svp.untitled")) })) })));
      const d = el("details", { class: "more sv-an-scope", "data-testid": "an-scope-" + id }, el("summary", { text: w("scope", { qs: qsOf(def.of) }) }), el("div", { class: "stack tight" }, boxes));
      d.open = u.scopeOpen;
      d.addEventListener("toggle", () => { u.scopeOpen = d.open; });
      return d;
    }

    function values() {
      const kinds = valuesFor(trials), words = vocabulary(trials);
      const which = def.value === "answer" ? menu([{ id: "", label: p("which.all") }, ...words], def.answer ? (words.find(v => v.refs.has(def.answer)) || { id: "" }).id : "", v => { change({ answer: v }, true); focusOn('[data-testid="an-which"]'); }, { label: p("which"), test: "an-which" }) : null;
      if (kinds.length < 2 && !which) return null;
      return field(w("what"),
        kinds.length > 1 ? seg(kinds.map(k => ({ id: k, label: w("what." + k) })), def.value, v => { change({ value: v }, true); focusOn('[data-testid="an-value"] [aria-pressed="true"]'); }, { label: p("what"), test: "an-value" }) : null,
        which);
    }

    // The table: a row per trial, with its right answer and its level of each condition
    function conditions() {
      const right = def.value === "right";
      const toggle = (key, open, test) => el("button", { type: "button", class: "btn pill", "aria-expanded": String(u[open]), "data-testid": test, onclick: () => { u[open] = !u[open]; drawSettings(); focusOn(`[data-testid="${test}"]`); } }, w(key));
      const grid = el("table", { class: "sv-an-grid", "data-testid": "an-grid" });
      const more = def.conds.length < AN_LIMITS.conds ? el("button", { type: "button", class: "btn pill", "data-testid": "an-cond-add", onclick: () => {
        def.conds.push({ name: "", levels: [], at: {} });
        keep(); drawSettings(); drawOut();
        focusOn(`[data-testid="an-cond-name-${def.conds.length - 1}"]`);
      } }, icon(PLUS), w("cond.add")) : null;
      drawGrid(grid, right);
      return el("section", { class: "sv-an-part", "aria-label": p(right ? "conds" : "condsOnly") },
        el("div", { class: "row between" }, el("h4", { text: w(right ? "conds" : "condsOnly") }), el("div", { class: "row" }, toggle("paste", "pasteOpen", "an-paste-open"), toggle("ai", "aiOpen", "an-ai-open"))),
        u.aiOpen ? aiBox() : null,
        u.pasteOpen ? pasteBox() : message(),
        el("p", { class: "hint", text: w("conds.note") }),
        el("div", { class: "sv-an-gridwrap" }, grid),
        more ? el("div", { class: "row" }, more) : null);
    }

    function drawGrid(grid, right) {
      const heads = def.conds.map((c, k) => condHead(k));
      const levels = trials.map(() => def.conds.map(() => el("td")));
      const body = trials.map((tr, i) => el("tr", {},
        el("th", { scope: "row", class: "ugc" + ([...tr.label].length > 12 || (tr.row == null && tr.title) || tr.result ? " sv-an-long" : "") }, el("span", { class: [...tr.label].length <= 12 ? "sv-an-short" : null, text: breakJa(tr.label) }), tr.row == null && tr.title ? el("span", { class: "sv-an-sub", text: breakJa(tr.title) }) : null, tr.result ? el("span", { class: "sv-an-sub", text: breakJa(tr.result) }) : null),
        right ? el("td", {}, rightCell(tr)) : null,
        ...levels[i]));
      put(grid, el("thead", { class: heads.length ? null : "sv-an-bare" }, el("tr", {}, el("th", { scope: "col", class: "sv-an-h", text: w("trial") }), right ? el("th", { scope: "col", class: "sv-an-h", text: w("right") }) : null, ...heads)), el("tbody", {}, body));
      cells = k => trials.forEach((tr, i) => {
        const c = def.conds[k], options = c.levels.map((label, j) => ({ id: String(j), label })), now = c.at[tr.id] == null ? "" : String(c.at[tr.id]);
        const cell = levels[i][k], had = cell.firstChild, label = p("cell", { trial: tr.label, name: condName(c.name, k + 1, t) });
        if (had && had.fit && options.length && asButtons(c.levels)) had.fit(options, now, label);
        else put(cell, options.length ? pick(options, now, v => setLevel(k, tr, v), label, `an-level-${k}-${i}`) : el("span", { class: "hint", text: "—" }));
      });
      def.conds.forEach((_, k) => cells(k));
    }

    function setLevel(k, tr, v) {
      const c = def.conds[k], first = !filled(c);
      if (v === "") delete c.at[tr.id]; else c.at[tr.id] = Number(v);
      if (first && v !== "") place(k);
      keep(); drawOut();
    }
    /** A condition that has just got its first trials goes on the axis, or the second one into the colours, unless the
     *  teacher has already chosen what is where. */
    function place(k) {
      if (u.touched) return;
      if (def.x === "trial") def.x = "c" + k;
      else if (!def.by && def.x !== "c" + k) def.by = "c" + k;
      if (choices) choices();
    }

    function rightCell(tr) {
      const now = rightOf(full(), tr), label = p("cell", { trial: tr.label, name: p("right") }), i = trials.indexOf(tr);
      const setRight = v => { def.right[tr.id] = v; keep(); drawOut(); };
      if (tr.kind === "text") {
        const input = el("input", { type: "text", class: "ugc", "aria-label": label, placeholder: p("textPh"), "data-testid": `an-right-${i}`, maxlength: String(AN_LIMITS.right) });
        input.value = now;
        input.addEventListener("input", () => setRight(cleanLine(input.value, AN_LIMITS.right)));
        return input;
      }
      return tr.kind === "choice" ? pick(tr.opts, now, setRight, label, `an-right-${i}`) : el("span", { class: "hint", text: "—" });
    }

    function condHead(k) {
      const c = def.conds[k];
      let base = null, typing = false;
      const name = el("input", { type: "text", class: "ugc", "aria-label": p("cond.name", { n: k + 1 }), placeholder: p("cond.namePh"), maxlength: String(AN_LIMITS.name), "data-testid": `an-cond-name-${k}` });
      const levels = el("input", { type: "text", class: "ugc", "aria-label": p("cond.levels", { n: k + 1 }), placeholder: p("cond.levelsPh"), "data-testid": `an-cond-levels-${k}` });
      name.value = c.name;
      levels.value = c.levels.join(lang() === "ja" ? "、" : ", ");
      const setName = () => { def.conds[k].name = cleanLine(name.value, AN_LIMITS.name); keep(); cells(k); if (choices) choices(); drawOut(); };
      // While the field is being typed in, each change starts from the levels as they were when it was entered (base): the
      // trials keep the level that will have the name typed letter by letter. Afterwards from what is there now.
      const setLevels = () => {
        const now = def.conds[k], next = { ...relevel(base || now, splitLevels(levels.value)), name: now.name }, as = c => JSON.stringify([c.levels, c.at]);
        if (as(next) === as(now)) return;                   // the field is only left
        def.conds[k] = next;
        keep(); cells(k); if (choices) choices(); drawOut();
      };
      name.addEventListener("input", setName);
      levels.addEventListener("focus", () => { base = copyOf(def.conds[k]); });
      levels.addEventListener("compositionstart", () => { typing = true; });
      levels.addEventListener("compositionend", () => { typing = false; setTimeout(setLevels, 0); });
      levels.addEventListener("input", e => { if (!typing && !e.isComposing) setLevels(); });
      levels.addEventListener("change", () => { setLevels(); if (base) base = copyOf(def.conds[k]); });
      levels.addEventListener("blur", () => { base = null; });
      return el("th", { scope: "col" }, el("div", { class: "sv-an-cond" },
        el("div", { class: "row between" }, el("span", { text: condName("", k + 1, t) }),
          el("button", { type: "button", class: "btn quiet sv-an-x", "aria-label": p("cond.del", { n: k + 1 }), title: p("cond.del", { n: k + 1 }), "data-testid": `an-cond-del-${k}`, onclick: () => dropCond(k) }, "×")),
        name, levels));
    }

    function dropCond(k) {
      const move = key => (/^c\d$/.test(key) ? (Number(key[1]) === k ? "" : Number(key[1]) > k ? "c" + (Number(key[1]) - 1) : key) : key);
      u.before = snapshot();
      const conds = def.conds.filter((_, i) => i !== k), x = move(def.x), by = move(def.by);
      change({ conds, x: x || by || (conds.some(filled) ? "c" + conds.findIndex(filled) : "trial"), by: x ? by : "" }, true);
      focusOn('[data-testid="an-cond-add"]');
    }

    // ---- まとめて入力 and AIに頼む

    const snapshot = () => ({ mine: copyOf(def), added: [] });
    /** What the last paste did, with a way back. */
    function message() {
      if (!u.msg) return null;
      return el("div", { class: "sv-an-msg" + (u.msg.bad ? " bad" : ""), role: "status", "data-testid": "an-msg" },
        u.msg.lines.map(s => el("p", { text: breakJa(s) })),
        u.before ? el("button", { type: "button", class: "btn pill", "data-testid": "an-undo", onclick: back }, w("undo")) : null);
    }
    function back() {
      const b = u.before;
      u.before = u.msg = null;
      for (const x of b.added) { const d = defs.find(y => y.id === x); if (d) { defs.splice(defs.indexOf(d), 1); cards.delete(x); } }
      Object.assign(def, b.mine);
      keep();
      draw();
      if (b.added.length) for (const qid of slots.keys()) drawSlot(qid);
    }

    function pasteBox() {
      const area = el("textarea", { class: "sv-an-area", rows: "5", placeholder: p("paste.ph"), "aria-label": p("paste"), "data-testid": "an-paste", oninput: () => { u.paste = area.value; } });
      area.value = u.paste;
      return el("div", { class: "sv-an-in" },
        el("p", { class: "hint", text: w("paste.note") }), area,
        el("div", { class: "row" }, el("button", { type: "button", class: "btn primary", "data-testid": "an-apply", onclick: apply }, w("paste.apply"))),
        message());
    }

    const problem = x => (x.code === "count" ? p(x.name ? "bad.count" : "bad.countNo", { name: x.name === "right" ? p("right") : x.name, want: x.want, got: x.got })
      : x.code === "answer" ? p("bad.answer", x) : x.code === "number" ? p("bad.number", x) : x.code === "levels" ? p("bad.levels", { name: x.name, max: AN_LIMITS.levels })
        : x.code === "full" ? p("bad.full", { max: AN_LIMITS.conds }) : p("bad.empty"));

    function apply() {
      const before = snapshot(), json = readJson(form, u.paste, def);
      const done = [], problems = [];
      if (json) {
        problems.push(...json.problems);
        if (json.defs.length) {
          const [first, ...others] = json.defs, was = lastOf(def);
          Object.assign(def, first, { id, note: "" });
          let at = defs.indexOf(def) + 1;
          for (const d of others) {
            if (defs.length >= AN_LIMITS.defs) break;
            const x = { ...d, id: newAnId(new Set([...defs.map(y => y.id), ...ui.keys()])), note: "" };
            defs.splice(at++, 0, x);
            before.added.push(x.id);
          }
          if (json.defs.length > 1) done.push(p("paste.defs", { n: 1 + before.added.length }));
          if (was !== lastOf(def) || before.added.length) setTimeout(() => { for (const qid of slots.keys()) drawSlot(qid); }, 0);
          done.push(...counted(def.conds.filter(filled).length, Object.values(def.right).filter(Boolean).length));
          u.touched = true;
        }
      } else {
        const got = readText(u.paste, trials), m = mergeText(form, def, got);
        problems.push(...got.problems, ...(m.full ? [{ code: "full" }] : []));
        if (m.conds || m.rights) {
          const had = def.conds.map(filled);
          Object.assign(def, m.def);
          def.conds.forEach((c, k) => { if (filled(c) && !had[k]) place(k); });
          if (m.rights && valuesFor(trials).includes("right")) def.value = "right";
          done.push(...counted(m.conds, m.rights));
        }
      }
      const list = problems.slice(0, 4).map(problem);
      if (problems.length > 4) list.push(p("bad.more", { n: problems.length - 4 }));
      // All of it came in: the field has done its work, and the table below shows what it says
      const clean = done.length > 0 && !problems.length;
      if (clean) u.pasteOpen = u.aiOpen = false;
      u.msg = { bad: problems.length > 0, lines: [...(done.length ? [p("paste.done", { list: done.join(p("comma")) })] : []), ...list] };
      u.before = done.length ? before : null;
      if (done.length) keep();
      draw();
      if (clean) focusOn('[data-testid="an-paste-open"]');
      const said = set.querySelector('[data-testid="an-msg"]');
      if (said) said.scrollIntoView({ block: "nearest" });
    }
    const counted = (conds, rights) => [conds ? p("paste.conds", { n: conds }) : "", rights ? p("paste.rights", { n: rights }) : ""].filter(Boolean);

    function aiBox() {
      const wish = el("textarea", { class: "sv-an-area", rows: "3", placeholder: p("ai.wishPh"), "aria-label": p("ai.wish"), "data-testid": "an-wish", oninput: () => { u.wish = wish.value; request.value = text(); } });
      wish.value = u.wish;
      const text = () => aiRequest(form, full(), u.wish, lang());
      const request = el("textarea", { class: "sv-an-area mono", rows: "10", readonly: true, "aria-label": p("ai.show"), "data-testid": "an-request" });
      request.value = text();
      const shown = el("details", { class: "more" }, el("summary", { text: w("ai.show") }), request);
      const says = el("p", { class: "hint", role: "status" });
      return el("div", { class: "sv-an-in" },
        el("p", { class: "hint", text: w("ai.note") }),
        field(w("ai.wish"), wish),
        el("div", { class: "row" }, el("button", { type: "button", class: "btn primary", "data-testid": "an-copy-request", onclick: async () => {
          const ok = await copyText(text());
          if (!ok) { says.textContent = w("ai.byHand"); shown.open = true; request.focus(); request.select(); return; }
          if (!u.pasteOpen) { u.pasteOpen = true; drawSettings(); }
          const line = set.querySelector(".sv-an-in [role=status]"), area = set.querySelector('[data-testid="an-paste"]');
          if (line) line.textContent = w("ai.copied");
          if (area) area.focus();
        } }, w("ai.copy"))),
        says, shown);
    }

    // ---- the chart's settings

    let parts = null;
    function chartSettings() {
      const pickers = el("div", { class: "sv-an-pickers" });
      choices = () => {
        const dims = def.conds.map((c, k) => ({ id: "c" + k, label: condName(c.name, k + 1, t), on: c.levels.length > 0 })).filter(d => d.on || d.id === def.x || d.id === def.by);
        const groups = groupings(form, def.of).map(g => ({ id: "q:" + g.q.id, label: `Q${g.no} ${g.q.title}`.trim() }));
        const byTrial = trials.length > 1 ? [{ id: "trial", label: p("trial") }] : [];
        const swap = (key, v) => { u.touched = true; const other = key === "x" ? "by" : "x"; change(v && def[other] === v ? { [key]: v, [other]: def[key] === "trial" && other === "by" ? "" : def[key] } : { [key]: v }); choices(); const s = pickers.querySelector(`[data-testid="an-${key}"]`); if (s) s.focus(); };
        put(pickers, field(w("x"), menu([...dims, ...byTrial, ...groups], def.x, v => swap("x", v), { label: p("x"), test: "an-x" })),
          def.value === "answer" && !def.answer ? null : field(w("by"), menu([{ id: "", label: p("by.none") }, ...[...dims, ...groups].filter(d => d.id !== def.x)], def.by, v => swap("by", v), { label: p("by"), test: "an-by" })));
      };
      const flag = (key, label) => el("label", { class: "choice" }, el("input", { type: "checkbox", checked: def[key], "data-testid": "an-" + key, onchange: e => change({ [key]: e.target.checked }) }), el("span", { text: label }));
      parts = {
        err: field(w("bars"), seg(AN_ERRS.map(k => ({ id: k, label: w("bars." + k) })), def.err, v => change({ err: v }), { label: p("bars"), test: "an-err" })),
        dots: flag("dots", w("dots")), chance: flag("chance", w("chance")),
      };
      choices();
      return el("section", { class: "sv-an-part", "aria-label": p("chart") }, el("h4", { text: w("chart") }), pickers,
        field(w("form"), seg(AN_CHARTS.map(k => ({ id: k, label: w("form." + k) })), def.chart, v => change({ chart: v }), { label: p("form"), test: "an-form" })),
        parts.err, el("div", { class: "stack tight" }, parts.dots, parts.chance));
    }
    /** Only what this chart can show is offered. */
    function syncChart() {
      if (!u.open || !parts) return;
      const kind = formOf(r, def), plot = kind === "bar" || kind === "line", cells = r.cells.flat().filter(c => c.k);
      parts.err.hidden = !plot || (r.share && cells.every(c => c.k === 1));
      parts.dots.hidden = !plot || (r.share && cells.every(c => c.k === 1));
      parts.chance.hidden = !plot || r.chance == null;
    }

    function heading() {
      const input = el("input", { type: "text", class: "ugc", "aria-label": p("title"), maxlength: String(AN_LIMITS.title), "data-testid": "an-title", oninput: () => { def.title = cleanLine(input.value, AN_LIMITS.title); keep(); drawOut(); } });
      input.value = def.title;
      input.placeholder = plain(titleOf(analyse(form, { ...def, title: "" }, []), { ...def, title: "" }, t));
      input.addEventListener("focus", () => { input.placeholder = plain(titleOf(r, { ...def, title: "" }, t)); });
      return field(w("title"), input);
    }

    const c = {
      node, box, title: () => titleOf(r, def, t), update: drawOut, repaint: drawChart,
      resized() { if (box.clientWidth && Math.abs(box.clientWidth - width) > 3) drawChart(); },
      again: draw,
      show() { head.focus({ preventScroll: true }); node.scrollIntoView({ block: "start", behavior: "auto" }); },
    };
    cards.set(id, c);
    draw();
    if (sizes) sizes.observe(box);
    return c;
  }

  const onTheme = () => { for (const c of cards.values()) c.repaint(); };
  addEventListener("themechange", onTheme);
  return {
    button, slot,
    /** The answers changed: count again (the settings and a text being rewritten are left alone). */
    update() { for (const c of cards.values()) c.update(); },
    /** Other right answers are known on this page than before: the tables of the settings show them, too. */
    again() { for (const c of cards.values()) c.again(); },
    destroy() { removeEventListener("themechange", onTheme); if (sizes) sizes.disconnect(); },
  };
}

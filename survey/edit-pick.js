// セットから選んでアンケートを作る: checkboxes on a set's templates, how to put two or more together (a page each, or
// one page), the total against the limits, and the button that makes the survey (survey/combine.js). Used by the
// AI dialog (survey/edit-ai.js: a set from a link or an AI answer) and the template sets dialog (survey/edit-sets.js:
// the sets of this browser, this site's templates, a set from a file). The dialogs keep the choice and draw again
// when it changes (onChange).

import { el } from "../js/util.js";
import { t, plain } from "../js/i18n.js";
import { TYPES } from "../js/survey/form.js";
import { combineTemplates, templateTitle } from "./combine.js";

const p = (k, v) => plain(t(k, v));
const kb = bytes => (Math.ceil(bytes / 100) / 10).toFixed(1);
const questionsIn = f => (f && Array.isArray(f.items) ? f.items.filter(it => it && TYPES.includes(it.type)).length : 0);

/** The choice in one set: { sel: Set of indexes, mode: "section" | "single" }. all: every template chosen;
 *  select: these indexes (those that exist); mode: as asked (section unless single). */
export function newPick(n, { all = false, select = null, mode = "section" } = {}) {
  const ok = i => Number.isInteger(i) && i >= 0 && i < n;
  const sel = new Set(Array.isArray(select) && select.some(ok) ? select.filter(ok) : all ? [...Array(n).keys()] : []);
  return { sel, mode: mode === "single" ? "single" : "section" };
}

/** What the choice makes now: { n, idx, form, notes, stats } (form null when nothing is chosen). */
export function pickResult(pick, templates, name = "") {
  const idx = [...pick.sel].filter(i => templates[i]).sort((a, b) => a - b);
  if (!idx.length) return { n: 0, idx, form: null, notes: [], stats: null };
  return { n: idx.length, idx, ...combineTemplates(idx.map(i => templates[i]), { mode: pick.mode, name }) };
}

/** A template's line: its checkbox with its name and size, then `actions` (これだけ開く and the like). */
export function pickRow(pick, tpl, k, { onChange, actions = [], testid = "" } = {}) {
  const name = templateTitle(tpl) || p("sve.untitled");
  const box = el("input", { type: "checkbox", checked: pick.sel.has(k), "data-testid": `pick-${k + 1}` });
  box.addEventListener("change", () => {
    if (box.checked) pick.sel.add(k); else pick.sel.delete(k);
    onChange(`[data-testid=pick-${k + 1}]`);
  });
  return el("li", { class: "sve-tpl sve-pickrow", "data-testid": testid || null },
    el("label", { class: "choice sve-pickname" }, box,
      el("span", { class: "sve-tplname ugc" }, tpl.name || name),
      el("span", { class: "hint num" }, t("sve.sets.tplMeta", { n: questionsIn(tpl.form) }))),
    actions.length ? el("span", { class: "row sve-tplacts" }, actions) : null);
}

/** The これだけ開く button of a line. */
export const openOneButton = (tpl, onOpen) => {
  const name = tpl.name || templateTitle(tpl) || p("sve.untitled");
  return el("button", { type: "button", class: "btn sve-tplopen", "aria-label": p("sve.pick.openOneOf", { name }), "data-testid": "tpl-open", onclick: () => onOpen(tpl) }, t("sve.pick.openOne"));
};

/** すべて選択 / 選択を解除 (for two templates or more). */
export function pickAll(pick, n, onChange) {
  if (n < 2) return null;
  return el("div", { class: "row sve-pickall" },
    el("button", { type: "button", class: "btn quiet", "data-testid": "pick-all", disabled: pick.sel.size === n, onclick: () => { for (let i = 0; i < n; i++) pick.sel.add(i); onChange("[data-testid=pick-none]"); } }, t("sve.pick.all")),
    el("button", { type: "button", class: "btn quiet", "data-testid": "pick-none", disabled: !pick.sel.size, onclick: () => { pick.sel.clear(); onChange("[data-testid=pick-all]"); } }, t("sve.pick.none")));
}

/** How to put them together (two or more chosen), the total against the limits, and what to know first.
 *  group: a name for the radio buttons, different for each set in the dialog. */
export function pickSummary(pick, res, onChange, group = "pick") {
  if (!res.n) return el("p", { class: "hint", "data-testid": "pick-total" }, t("sve.pick.nothing"));
  const mode = res.n >= 2 ? el("fieldset", { class: "plain sve-pickmode", "data-testid": "pick-mode" },
    el("legend", { class: "sve-sub2" }, t("sve.pick.mode")),
    ["section", "single"].map(m => {
      const r = el("input", { type: "radio", name: group + "-mode", value: m, checked: pick.mode === m, "data-testid": "pick-mode-" + m });
      r.addEventListener("change", () => { if (r.checked) { pick.mode = m; onChange(`[data-testid=pick-mode-${m}]`); } });
      return el("label", { class: "choice" }, r, el("span", {}, t("sve.pick.mode." + m)));
    })) : null;
  const s = res.stats;
  const total = el("p", { class: "sve-bsum num" + (s.fits ? "" : " over"), "aria-live": "polite", "data-testid": "pick-total" },
    t("sve.pick.total", { q: s.questions, items: s.items, max: s.maxItems, pages: s.pages, kb: kb(s.bytes), maxKb: Math.round(s.maxBytes / 1000) }));
  const over = s.fits ? null : el("p", { class: "sve-err", role: "alert", "data-testid": "pick-over" },
    t(s.over[0] === "items" ? "sve.pick.overItems" : "sve.pick.overBytes", { max: s.maxItems, maxKb: Math.round(s.maxBytes / 1000) }));
  const notes = res.notes.length ? el("ul", { class: "sve-notes", "data-testid": "pick-notes" },
    res.notes.map(n => el("li", {}, t("sve.pick.note." + n.code, { name: n.name || "" })))) : null;
  return el("div", { class: "sve-picksum" }, mode, total, over, notes);
}

/** The button that makes the survey: このアンケートを開く for one, 選んだ N件でアンケートを作る for more. */
export function pickButton(res, onMake, { primary = true } = {}) {
  return el("button", {
    type: "button", class: primary ? "btn primary" : "btn", "data-testid": "pick-make",
    disabled: !res.n || !(res.stats && res.stats.fits), onclick: () => onMake(res),
  }, res.n === 1 ? t("sve.pick.openOne1") : t("sve.pick.make", { n: res.n || 0 }));
}

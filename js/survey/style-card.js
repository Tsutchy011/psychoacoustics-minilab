// スタイルをまとめて設定: one style for several figures at once (the page of 統計の図, js/survey/figure-card.js). The dialog starts
// from one of them, which shows what every change does, and lists the figures that are to be alike: those of the questions
// with the same choices, all, or any others. What a figure says stays its own: its questions and groups, its heading, what was
// played, the right answer that is picked out (js/survey/figure.js, withStyle).
//   openStyle(src, { base, ids, closed }) → { update(), close() }
//     src: { form, defs(), work(def), words(R, def), clean(raw), restyle(ids, def, { items }), hold() } of the page;
//     base: the figure it starts from; ids: those that are ticked at first
// Styles: .sv-style-* in css/survey-panel.css.

import { t } from "../i18n.js";
import { el, put } from "../util.js";
import { breakJa } from "../wrap-ja.js";
import { palette } from "../charts.js";
import { sheet } from "../ui.js";
import { seriesOf } from "./figure.js";
import { figSvg } from "./figure-chart.js";
import { titleOf } from "./figure-text.js";
import { w, p, copyOf, field, fill, flag, styleParts, without } from "./figure-set.js";

/** What is asked first; the rest stands folded below it. */
const FIRST = ["unit", "sort", "shape", "err", "stat"];
/** The sample is drawn as wide as this and made to fit, so that it looks as it does in its card. */
const WIDTH = 640;

/** The questions with the same choices as that of a figure of one question; null, if there are no others. */
export const alikeOf = (form, def) => (def.of.length === 1 && seriesOf(form).find(s => s.ids.includes(def.of[0]))) || null;
/** The figures of these questions, each of one question alone. */
export const figsOf = (defs, ids) => defs.filter(d => d.of.length === 1 && ids.includes(d.of[0]));

export function openStyle(src, { base, ids, closed = () => {} }) {
  const { form } = src;
  let draft = copyOf(base), R = src.work(draft), picks = [...ids], items = false, open = false;
  const parts = styleParts({ now: () => ({ def: draft, R }), work: src.work, change: next => { take(next); draw(); }, type: next => { take(next); picture(); } });
  function take(next) { draft = src.clean({ ...draft, ...next }); R = src.work(draft); }

  const set = el("div", { class: "sv-style-set" }), sample = el("div", { class: "sv-style-pic", role: "img", "data-testid": "style-sample" });
  const name = el("span", {}), list = el("div", { class: "field sv-style-figs" });
  const go = el("button", { type: "submit", class: "btn primary", "data-testid": "style-apply" });
  const some = () => src.defs().filter(d => d.of.length && src.work(d).kind);

  function picture() {
    const words = src.words(R, draft);
    sample.innerHTML = figSvg(R, draft, { width: WIDTH, pal: palette(), words });
    sample.setAttribute("aria-label", words.title);
    const n = src.defs().findIndex(d => d.id === base.id) + 1;
    put(name, n ? w("c.style.sample", { n, title: words.title }) : w("c.style.sampleOnly", { title: words.title }));
  }
  function draw(live = false) {
    picture();
    fill(set, () => {
      const rest = el("details", { class: "more", "data-testid": "style-more" }, el("summary", {}, w("c.style.more")), el("div", { class: "sv-fig-in" }, parts.how(k => !FIRST.includes(k)), parts.shape()));
      rest.open = open;
      rest.addEventListener("toggle", () => { open = rest.open; });
      return [field(w("c.kind"), ...parts.kind()), ...parts.how(k => FIRST.includes(k)), ...parts.color(),
        Object.keys(draft.names).length + draft.order.length + draft.hide.length ? flag("style-items", items, x => { items = x; }, w("c.style.items")) : null, rest].filter(Boolean);
    }, live);
    fill(list, chosen, live);
    put(go, w("c.style.apply", { n: picks.length }));
    go.disabled = !picks.length;
  }
  function chosen() {
    const figs = some(), all = src.defs(), pick = to => { picks = to; draw(); };
    picks = picks.filter(id => figs.some(d => d.id === id));
    const alike = alikeOf(form, base), inSet = s => figsOf(figs, s.ids).map(d => d.id);
    const heads = alike ? seriesOf(form, { by: "head" }).filter(s => s.head && s.ids.every(id => alike.ids.includes(id))) : [];
    const sets = [...(alike ? [{ key: "alike", ids: inSet(alike), label: n => w("c.style.alike", { n }) }] : []),
      ...(heads.length > 1 ? heads.map((s, i) => ({ key: "head-" + i, ids: inSet(s), label: n => w("c.style.head", { head: s.head, n }) })) : []),
      { key: "all", ids: figs.map(d => d.id), label: () => w("c.style.all") }, { key: "none", ids: [], label: () => w("c.style.none") }];
    return [el("span", {}, w("c.style.figs", { n: picks.length })),
      el("div", { class: "sv-style-list", role: "group", "aria-label": p("c.style.figs", { n: picks.length }), "data-top": "figs" }, figs.map(d => {
        const on = picks.includes(d.id);
        return el("label", { class: "sv-sheet-row" + (on ? " on" : "") },
          el("input", { type: "checkbox", checked: on, "data-fk": "f:" + d.id, "data-testid": "style-fig-" + d.id, onchange: () => pick(on ? without(picks, [d.id]) : [...picks, d.id]) }),
          el("span", {}, el("b", {}, w("c.no", { n: all.indexOf(d) + 1 })), el("span", { class: "ugc", text: breakJa(titleOf(src.work(d), d, t)) })));
      })),
      el("div", { class: "row" }, sets.filter(s => s.key === "none" || s.ids.length > 1).map(s => el("button", { type: "button", class: "btn pill", "data-fk": "set:" + s.key, "data-testid": "style-set-" + s.key, onclick: () => pick(s.ids) }, s.label(s.ids.length))))];
  }

  draw();
  const dlg = sheet({
    title: w("c.style.head0"), lead: w("c.style.lead"), testid: "style-dialog", cls: "wide sv-style", submit: () => { if (!picks.length) return; src.restyle(picks, draft, { items }); dlg.close(); },
    fields: [set, el("div", { class: "sv-style-side" }, el("div", { class: "field" }, name, sample), list),
      el("div", { class: "row between sv-style-acts" }, el("button", { type: "button", class: "btn", "data-testid": "style-cancel", onclick: () => dlg.close() }, w("c.style.cancel")), go)],
  });
  dlg.node.addEventListener("pointerdown", () => src.hold());
  dlg.node.addEventListener("close", closed);
  return { update: () => { R = src.work(draft); draw(true); }, close: dlg.close };
}

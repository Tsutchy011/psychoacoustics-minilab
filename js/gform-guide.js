// How to make a Google Form's pre-filled link, in small drawings that mark where to press and what to type (the 授業パック
// maker's reaction paper: js/pack-admin.js). Two ways: every result in one field, or the experiments and the surveys in
// fields of their own; the words typed there (x / 実験 / アンケート) are what js/lesson-pack.js guessWhat reads.
// The drawings are plain elements in the page's colours, not screenshots: they follow the language, the dark theme and
// the width of the page. They say nothing that the captions do not (aria-hidden). Names of Google's buttons as in its
// help, 2026-12: フォームに事前入力する / Pre-fill form, リンクを取得 / Get link (support.google.com/docs/answer/2839588).

import { t, plain } from "./i18n.js";
import { el } from "./util.js";

/** The words to type into the form's fields, by use (js/lesson-pack.js ENTRY_WHAT). */
export const typedFor = what => plain(t({ all: "pack.guide.fig.x", exp: "pack.guide.fig.exp", survey: "pack.guide.fig.survey" }[what] || "pack.guide.fig.x"));

const fig = (...kids) => el("div", { class: "gf-fig", "aria-hidden": "true" }, el("div", { class: "gf-win" }, kids));
const line = width => el("span", { class: "gf-line", style: `width: ${width}%` });

/** 1. The form editor: ⋮ at the top right, and the item in its menu. */
const figMenu = () => fig(
  el("div", { class: "gf-bar" },
    el("span", { class: "gf-name", text: t("pack.guide.fig.form") }),
    el("span", { class: "gf-dot" }), el("span", { class: "gf-dot" }),
    el("span", { class: "gf-mark gf-dots", text: "⋮" })),
  el("div", { class: "gf-body" },
    el("div", { class: "gf-menu" }, line(60), el("span", { class: "gf-mark gf-item", text: t("pack.guide.fig.menu") }), line(45))));

/** 2. The form with empty fields: what to type, and where. */
function figFields(split) {
  const q = (name, typed) => el("div", { class: "gf-q" },
    el("span", { class: "gf-qname", text: name }),
    typed ? el("span", { class: "gf-mark gf-a", text: typed }) : el("span", { class: "gf-a empty", text: t("pack.guide.fig.empty") }));
  return fig(el("div", { class: "gf-body" },
    q(t("pack.guide.fig.id"), ""),
    split ? [q(t("pack.what.exp"), typedFor("exp")), q(t("pack.what.survey"), typedFor("survey"))] : q(t("pack.guide.fig.all"), typedFor("all"))));
}

/** 3. The button under the form, and the link that it gives. */
const figLink = () => fig(
  el("div", { class: "gf-body" },
    line(80), line(55),
    el("span", { class: "gf-mark gf-get", text: t("pack.guide.fig.get") }),
    el("span", { class: "gf-down", text: "↓" }),
    el("span", { class: "gf-link" }, el("span", { class: "gf-url", text: "https://docs.google.com/forms/…" }), el("span", { class: "gf-mark gf-copy", text: t("pack.guide.fig.copy") }))));

/**
 * The guide. state: { split, open } is read, and changed as the teacher uses it (so that drawing the page again keeps
 * it): split: the drawings for separate fields; open: whether the steps are shown.
 */
export function prefillGuide(state) {
  const steps = el("ol", { class: "gf-steps", "data-testid": "gform-steps" });
  const prep = el("p", {});
  const step = (n, text, figure) => el("li", { class: figure ? null : "wide" },
    el("p", { class: "gf-cap" }, el("span", { class: "gf-no num", "aria-hidden": "true", text: String(n) }), el("span", { text })), figure);
  const way = split => el("button", { type: "button", "data-testid": split ? "gform-guide-split" : "gform-guide-one", onclick: () => { state.split = split; draw(); } },
    t(split ? "pack.guide.split" : "pack.guide.one"));
  const ways = [way(false), way(true)];
  function draw() {
    const split = !!state.split;
    ways.forEach((b, i) => b.setAttribute("aria-pressed", String(!!i === split)));
    prep.textContent = t(split ? "pack.guide.prepSplit" : "pack.guide.prepOne");
    steps.replaceChildren(
      step(1, t("pack.guide.s1"), figMenu()),
      step(2, t(split ? "pack.guide.s2split" : "pack.guide.s2one"), figFields(split)),
      step(3, t("pack.guide.s3"), figLink()),
      step(4, t("pack.guide.s4"), null));
  }
  draw();
  const box = el("details", { class: "more gf-guide", open: state.open, "data-testid": "gform-guide" },
    el("summary", { text: t("pack.guide.title") }),
    el("div", { class: "stack" },
      el("div", { class: "seg gf-ways", role: "group", "aria-label": plain(t("pack.guide.way")) }, ways),
      prep, steps));
  box.addEventListener("toggle", () => { state.open = box.open; });
  return box;
}

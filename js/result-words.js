// 結果の説明 on a teacher's results page: what the numbers say, in sentences. The teacher can copy them, or write them anew
// (説明文を直す); what was written stays as it is when more answers arrive, until 自動の文に戻す. Used for the mini experiments
// (js/share.js) and for 条件別の集計 of a survey (js/survey/analysis-card.js); the pictures to share hold the same text.
//   resultWords({ name, level, max, auto, get, set, ui }) → { node, draw() }
//     name: the first part of the test ids; level: of the heading (h3, h4); max: characters; auto(): the automatic
//     sentences; get(), set(text): what the teacher wrote ("" = nothing); ui: { edit }, kept by the page
// Styles: .result-words in css/pages.css.

import { t, plain } from "./i18n.js";
import { el, put, copyable, copyText, selectText, store, toast } from "./util.js";

/** What the teacher wrote for a handout (kept in this browser), or "". */
export const noteKey = sid => "pc.report." + sid;
export const noteOf = sid => { const kept = store.get(noteKey(sid), null); return kept && typeof kept.note === "string" ? kept.note : ""; };

/** The sentences to show: one per line of what the teacher wrote, or else the automatic ones. */
export const sentencesOf = (note, auto) => (note ? note.split("\n").map(s => s.trim()).filter(Boolean) : auto);

export function resultWords({ name, level = 3, max = 1500, auto, get, set, ui }) {
  const node = el("div", { class: "result-words", "data-testid": name });
  const head = (id = null) => el("h" + level, { class: "sv-sub", id, text: t("rep.text") });
  const button = (key, test, onclick, cls = "btn quiet") => el("button", { type: "button", class: cls, "data-testid": `${name}-${test}`, onclick }, t(key));

  async function copy(texts) {
    if (await copyText(texts.join("\n"))) { toast(t("share.copied")); return; }
    selectText(node.querySelector(".result-words-text"));
    toast(t("share.copyHand"));
  }

  function read() {
    const own = get(), list = sentencesOf(own, auto());
    node.hidden = !list.length;
    put(node, head(),
      el("div", { class: "result-words-text" }, list.map(s => copyable(el("p", { class: "ugc" }), s))),
      el("div", { class: "row" },
        button("rep.copy", "copy", () => copy(list)),
        button("rep.edit", "edit", () => { ui.edit = true; draw(); node.querySelector("textarea").focus(); }),
        own ? button("rep.auto", "auto", () => { set(""); draw(); focus(); }) : null),
      own ? el("p", { class: "hint", text: t("rep.kept") }) : null);
  }

  function write() {
    const area = el("textarea", { rows: "6", maxlength: String(max), "data-testid": name + "-area", "aria-labelledby": name + "-head" });
    area.value = plain(sentencesOf(get(), auto()).join("\n"));                              // no line-break marks in what is edited
    area.addEventListener("input", () => { const v = area.value.trim(); set(v === plain(auto().join("\n")) ? "" : v); });
    const done = () => { ui.edit = false; draw(); focus(); };
    node.hidden = false;
    put(node, head(name + "-head"), area, el("p", { class: "hint", text: t("rep.kept") }),
      el("div", { class: "row" }, button("rep.done", "done", done, "btn"), button("rep.auto", "auto", () => { set(""); done(); })));
  }

  const focus = () => { const b = node.querySelector(`[data-testid="${name}-edit"]`); if (b) b.focus(); };
  /** Draw it with the numbers of now; a text that is being written is left alone. */
  function draw() {
    if (!ui.edit) read();
    else if (!node.querySelector("textarea")) write();
  }
  return { node, draw };
}

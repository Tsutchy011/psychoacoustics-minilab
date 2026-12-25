// 過去のアンケートから質問を取り込む (survey/edit.html: 開く・取り込む ▾, and the foot of ＋ 質問を追加): first the surveys
// made before in this browser (survey/past.js: handed out, saved, the templates of its sets), or those in a file saved
// on another computer; then the questions of the one chosen, to be ticked and added after the selected item. Ticking a
// section ticks what is under it.

import { el } from "../js/util.js";
import { t, plain, fmtDate } from "../js/i18n.js";
import { LIMITS, TYPES } from "../js/survey/form.js";
import { readKept, readKeptFile } from "../js/kept.js";
import { readSets } from "./sets.js";
import { readSurveyFile } from "./keepfile.js";
import { pastSources, findIn, pagesOf, takeItems } from "./past.js";
import { frame, openDialog, closeDialog, wireDialog, dialogSay } from "./dialogs.js";

const p = (k, v) => plain(t(k, v));
const isQ = it => TYPES.includes(it.type);
const FIRST = 6;                 // surveys shown at first in each group
const SEARCH_FROM = 6;           // surveys from which on there is a search box
const FILE_BYTES = 8_000_000;

export function initPast(ctx) {
  const dlg = document.getElementById("dlgPast");
  const T = {
    query: "",         // the words in the search box
    all: new Set(),    // groups shown in full
    file: null,        // { name, sources }: the surveys of a file chosen here
    src: null,         // the survey whose questions show (null: the list)
    form: null,        // … its form, as the editor reads it
    hits: [],          // … the questions that fit the search
    sel: new Set(),    // the ids that are ticked
  };
  const reset = () => Object.assign(T, { query: "", all: new Set(), file: null, src: null, form: null, hits: [], sel: new Set() });
  wireDialog(dlg, reset);
  const isOpen = () => dlg.open || dlg.hasAttribute("open");
  const day = at => plain(fmtDate(at, { year: "numeric", month: "short", day: "numeric" }));
  const nameOf = src => src.name || p("sve.untitled");

  // ---------------------------------------------------------------- the list of surveys

  const sources = () => pastSources({ kept: readKept(), lib: ctx.library(), sets: readSets() });

  function sourceRow(src, hit, k) {
    const about = [src.where, src.at ? p(src.group === "handed" ? "sve.past.handedAt" : "sve.past.savedAt", { date: day(src.at) }) : "", p("sve.past.count", { n: src.questions })];
    const first = hit.items.length ? src.form.items.find(it => it.id === hit.items[0]) : null;
    return el("li", {}, el("button", { type: "button", class: "sve-mi sve-past", "data-testid": `past-${k}`, "data-key": src.key, onclick: () => choose(src, hit.items) },
      el("b", { class: "ugc" }, nameOf(src)),
      el("span", { class: "hint num" }, about.filter(Boolean).join(" · ")),
      first ? el("span", { class: "hint sve-pasthit" }, el("span", { class: "ugc" }, t("sve.past.hit", { title: first.title || p("sve.untitledQ") })), hit.items.length > 1 ? el("span", {}, t("sve.past.hitMore", { n: hit.items.length - 1 })) : null) : null));
  }

  /** The line of a survey in the list (the first line, when it is not there). */
  const rowOf = key => [...dlg.querySelectorAll(".sve-past")].find(b => b.dataset.key === key) || dlg.querySelector(".sve-past");

  /** The groups, as far as they fit what is typed in the search box. */
  function groupList() {
    const own = sources(), out = [];
    let k = 0, any = false;
    const lists = T.file ? [["file", T.file.sources]] : [];
    for (const g of ["handed", "saved", "sets"]) lists.push([g, own.filter(s => s.group === g)]);
    for (const [g, list] of lists) {
      const hits = list.map(src => [src, findIn(src, T.query)]).filter(([, h]) => h.ok);
      if (!hits.length) continue;
      any = true;
      const shown = T.all.has(g) || T.query.trim() ? hits : hits.slice(0, FIRST);
      const more = hits.length - shown.length;
      out.push(el("section", { class: "sve-pastgroup", "data-testid": "past-group-" + g },
        el("h3", { class: "sve-dlg-h3" }, g === "file" ? t("sve.past.g.file", { name: T.file.name }) : t("sve.past.g." + g)),
        el("ul", { class: "sve-pasts" }, shown.map(([src, h]) => sourceRow(src, h, ++k))),
        more ? el("button", { type: "button", class: "btn quiet", "data-testid": "past-more-" + g, onclick: () => { T.all.add(g); const at = shown.length; draw(() => dlg.querySelectorAll(`[data-testid=past-group-${g}] .sve-past`)[at]); } }, t("sve.past.more", { n: more })) : null));
    }
    if (!any) out.push(el("p", { class: "muted", "data-testid": "past-none" }, T.query.trim() ? t("sve.past.noHit", { q: T.query.trim() }) : t("sve.past.none")));
    return out;
  }

  function drawList(focus) {
    const list = el("div", { class: "sve-pastlist", "aria-live": "polite", "data-testid": "past-list" }, groupList());
    const total = sources().length + (T.file ? T.file.sources.length : 0);
    let search = null;
    if (total >= SEARCH_FROM || T.query) {
      // Only the list is drawn again while typing: the box stays, so that kana being converted is not cut off.
      search = el("input", { type: "search", class: "sve-pastsearch", value: T.query, placeholder: p("sve.past.search"), "aria-label": p("sve.past.search"), autocomplete: "off", "data-testid": "past-search" });
      search.addEventListener("input", () => { T.query = search.value; list.replaceChildren(...groupList()); });
    }
    const input = el("input", { type: "file", accept: ".html,.htm,.json,text/html,application/json", hidden: true, "data-testid": "past-file-input" });
    input.addEventListener("change", () => { const f = input.files && input.files[0]; input.value = ""; if (f) fromFile(f); });
    frame(dlg, {
      title: t("sve.past.title"), closeLabel: p("sve.dlg.close"),
      body: [
        el("p", { class: "hint" }, t("sve.past.intro")), search, list,
        el("div", { class: "sve-pastfile" },
          el("button", { type: "button", class: "btn", "data-testid": "past-file", onclick: () => input.click() }, t("sve.past.file")),
          el("p", { class: "hint" }, t("sve.past.fileNote")), input),
      ],
      foot: [el("button", { type: "button", class: "btn", onclick: () => closeDialog(dlg) }, t("sve.dlg.close"))],
    });
    const to = typeof focus === "function" ? focus() : focus && dlg.querySelector(focus);
    if (to) to.focus();
  }

  /** The surveys in a file: a printable copy of one, a template set, or all copies of what was handed out. */
  async function fromFile(f) {
    const no = k => dialogSay(dlg, t(k), { error: true });
    if (f.size > FILE_BYTES) { no("sve.file.big"); return; }
    let text = "";
    try { text = await f.text(); } catch { no("sve.file.read"); return; }
    const kept = readKeptFile(text);
    let list = [];
    if (kept) list = pastSources({ kept: kept.items });
    else {
      try {
        const got = readSurveyFile(text);
        list = got.kind === "set"
          ? pastSources({ sets: [{ id: "file", name: got.set.name, updated_at: 0, templates: got.set.templates.map((x, i) => ({ ...x, id: String(i) })) }] })
          : pastSources({ kept: [{ sid: "file", title: "", at: 0, form: ctx.normalize(got.form).form }] });
      } catch { /* said below */ }
    }
    if (!isOpen()) return;
    if (!list.length) { no("sve.past.fileBad"); return; }
    T.file = { name: f.name, sources: list.map(s => ({ ...s, key: "file/" + s.key })) };
    T.query = "";
    if (list.length === 1) choose(T.file.sources[0]);
    else draw("[data-testid=past-group-file] .sve-past");
  }

  // ---------------------------------------------------------------- the questions of one survey

  function choose(src, hits = []) {
    Object.assign(T, { src, form: ctx.normalize(src.form).form, hits, sel: new Set() });
    draw();
  }

  /** What there is to choose from in a question, in a few words: "1つ / 2つ / わからない". */
  function gist(it) {
    const some = list => { const a = (list || []).map(o => o.label.trim()).filter(Boolean); return a.slice(0, 6).join(" / ") + (a.length > 6 ? " …" : ""); };
    if (it.options) return some(it.options);
    if (it.rows) return [some(it.rows), some(it.cols)].filter(Boolean).join(" × ");
    if (it.type === "scale") return `${it.lo}–${it.hi}`;
    return "";
  }

  function drawItems() {
    const { form, sel } = T, boxes = new Map(), under = new Map();
    for (const page of pagesOf(form)) if (page.length && form.items.find(it => it.id === page[0]).type === "section") under.set(page[0], page);
    const add = el("button", { type: "button", class: "btn primary", "data-testid": "past-add", onclick: addChosen });
    const left = ctx.itemsLeft();
    const paint = () => {
      for (const [id, b] of boxes) b.checked = sel.has(id);
      add.textContent = sel.size ? t("sve.past.add", { n: sel.size }) : t("sve.past.addNone");
      add.disabled = !sel.size || sel.size > left;
      dialogSay(dlg, sel.size > left ? t("sve.past.over", { max: LIMITS.items, left }) : "", { error: true });
      all.disabled = sel.size === form.items.length;
      none.disabled = !sel.size;
    };
    const setAll = on => { for (const it of form.items) if (on) sel.add(it.id); else sel.delete(it.id); paint(); };
    const all = el("button", { type: "button", class: "btn quiet", "data-testid": "past-all", onclick: () => { setAll(true); none.focus(); } }, t("sve.pick.all"));
    const none = el("button", { type: "button", class: "btn quiet", "data-testid": "past-clear", onclick: () => { setAll(false); all.focus(); } }, t("sve.pick.none"));
    let q = 0, s = 1;
    const rows = form.items.map((it, i) => {
      const sec = it.type === "section";
      const no = isQ(it) ? t("sve.qNo", { n: ++q }) : sec ? p("sve.secName", { n: ++s }) : t("sv.type." + it.type);
      const box = el("input", { type: "checkbox", "data-testid": `past-item-${i + 1}` });
      box.addEventListener("change", () => {
        // A section with all that is under it: untick single questions afterwards.
        for (const id of under.get(it.id) || [it.id]) if (box.checked) sel.add(id); else sel.delete(id);
        paint();
      });
      boxes.set(it.id, box);
      const title = it.title.trim(), more = isQ(it) ? [p("sv.type." + it.type), gist(it)].filter(Boolean).join(" · ") : "";
      return el("li", { class: "sve-pastq" + (sec ? " sec" : "") + (T.hits.includes(it.id) ? " hit" : "") },
        el("label", { class: "choice" }, box,
          el("span", {},
            el("span", { class: "sve-pastq-t" }, el("b", { class: "num" }, no), " ", el("span", { class: "ugc" }, title || (isQ(it) ? t("sve.untitledQ") : ""))),
            more ? el("span", { class: "sve-pastq-g" }, el("span", { class: "hint ugc" }, more),
              form.quiz.on && it.key && it.key.answer !== undefined ? el("span", { class: "sv-tag ok" }, t("sve.past.key")) : null) : null)));
    });
    const after = ctx.afterName();
    frame(dlg, {
      title: t("sve.past.title"), closeLabel: p("sve.dlg.close"),
      body: [
        el("button", { type: "button", class: "btn quiet sve-pastback", "data-testid": "past-back", onclick: () => { const { key } = T.src; T.src = null; draw(() => rowOf(key)); } }, t("sve.past.back")),
        el("div", { class: "sve-pasthead" }, el("h3", { class: "sve-dlg-h3 ugc", tabindex: "-1", "data-autofocus": "" }, nameOf(T.src)), form.items.length > 1 ? el("div", { class: "row sve-pickall" }, all, none) : null),
        el("ol", { class: "sve-pastqs", "data-testid": "past-items" }, rows),
      ],
      foot: [
        el("button", { type: "button", class: "btn", onclick: () => closeDialog(dlg) }, t("sve.dlg.close")), add,
      ],
    });
    if (after) dlg.querySelector(".sve-dlg-foot").prepend(el("p", { class: "hint sve-pastwhere" }, t("sve.add.after", { what: after })));
    paint();
    dlg.querySelector(".sve-dlg-h3").focus();
    const hit = dlg.querySelector(".sve-pastq.hit");
    if (hit) hit.scrollIntoView({ block: "center" });
  }

  function addChosen() {
    const { items, graded } = takeItems(T.form, T.sel), title = nameOf(T.src);
    closeDialog(dlg, { restore: false });
    ctx.appendItems(items, { after: true, quiz: graded && ctx.isBlankDraft(), msg: t("sve.past.done", { title, n: items.length }) });
  }

  // ----------------------------------------------------------------

  function draw(focus = null) {
    if (T.src) drawItems(); else drawList(focus);
  }

  function open({ from = null } = {}) {
    if (isOpen()) return;
    openDialog(dlg, { from });                         // first, so that drawing knows it is open
    draw();
    openDialog(dlg, { focus: ".sve-past, [data-testid=past-file]" });
    // Handed out in this browser before copies were kept: their questions are fetched now (js/kept-list.js).
    ctx.keepMissing().then(n => {
      const list = dlg.querySelector("[data-testid=past-list]");
      if (!n || !list) return;
      const on = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      list.replaceChildren(...groupList());
      if (on) rowOf(on).focus();
    }).catch(() => { /* offline: the list shows what there is */ });
  }

  /** A file dropped on the page while this dialog is open → true: it is read here, and does not replace the draft. */
  function drop(f) {
    if (!isOpen()) return false;
    if (f) fromFile(f);
    return true;
  }

  return { open, drop, render: () => { if (isOpen()) draw(); } };
}

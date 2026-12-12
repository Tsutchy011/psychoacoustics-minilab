// AI・テキストから一括取り込み (survey/edit.html: 開く・取り込む): surveys written by an AI chat or agent (or by hand).
// 1. Copy the prompt (survey/ai-prompt.js) for one survey or a template set, and give it to the AI with what the
//    survey is about (agents can read survey/ai-guide.md, linked here).
// 2. Paste the answer: survey/lenient.js finds the JSON in it (fences and prose around it are fine) and turns it
//    into a form or a set. A problem is shown in one sentence, with a report to paste back to the AI; a result
//    is shown before anything changes: questions are added to the draft (or replace it), a set is saved.
// lenient.js and ai-prompt.js load when this dialog opens.

import { el, copyText } from "../js/util.js";
import { t, plain, lang } from "../js/i18n.js";
import { TYPES } from "../js/survey/form.js";
import { frame, openDialog, closeDialog, wireDialog } from "./dialogs.js";
import { questionsIn, noteText } from "./edit-sets.js";

const p = (k, v) => plain(t(k, v));
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const LIST_MAX = 12;                 // items listed in the preview of a survey

export function initAi(ctx, sets) {
  const dlg = document.getElementById("dlgAi");
  const A = {
    kind: "form",       // what the prompt asks for: "form" | "set"
    text: "",           // the pasted answer
    result: null,       // { kind: "form", form, notes } | { kind: "set", set, notes }
    error: null,        // the ImportError (or other Error) of the last reading
    showPrompt: false,
    saving: false,
    save: { target: "", name: "", tname: "" },
    msg: null,
    focus: null,
    mods: null,         // { lenient, prompt }
  };
  wireDialog(dlg, () => Object.assign(A, { saving: false, msg: null }));

  async function load() {
    if (A.mods) return A.mods;
    const [lenient, prompt] = await Promise.all([
      import("./lenient.js"),
      import("./ai-prompt.js").catch(() => null),
    ]);
    A.mods = { lenient, prompt };
    return A.mods;
  }

  const promptText = () => (A.mods && A.mods.prompt ? A.mods.prompt.aiPrompt(lang(), { kind: A.kind }) : "");

  // Copying starts within the click (no waiting before it): some browsers allow the clipboard only then.
  function copyPrompt() {
    if (!A.mods) {
      load().then(() => { A.msg = { text: t("sve.ai.ready") }; render(); }, () => { A.msg = { text: t("sve.ai.noModule"), error: true }; render(); });
      return;
    }
    const text = promptText();
    if (!text) { A.msg = { text: t("sve.ai.noModule"), error: true }; render(); return; }
    copyText(text).then(ok => {
      A.msg = ok ? { text: t(A.kind === "set" ? "sve.ai.copiedSet" : "sve.ai.copied") } : { text: t("sve.ai.copyFail"), error: true };
      if (!ok) A.showPrompt = true;
      A.focus = "[data-testid=ai-copy-prompt]";
      render();
    });
  }

  async function read() {
    A.result = A.error = null;
    A.saving = false;
    A.savedSet = "";
    let mods;
    try { mods = await load(); } catch { A.msg = { text: t("sve.ai.noModule"), error: true }; render(); return; }
    const text = A.text.trim();
    if (!text) { A.msg = { text: t("sve.ai.empty"), error: true }; A.focus = "[data-testid=ai-paste]"; render(); return; }
    try {
      let value = mods.lenient.extractJson(text);
      if (typeof value === "string") value = JSON.parse(value);
      A.result = mods.lenient.normalizeImport(value, { lang: lang() });
      A.msg = null;
      A.focus = "[data-testid=ai-preview] h3";
    } catch (e) {
      A.error = e;
      A.msg = null;
      A.focus = "[data-testid=ai-copy-report]";
    }
    render();
  }

  const errorLine = e => {
    const L = A.mods && A.mods.lenient;
    try { if (L && typeof L.errorMessage === "function") return L.errorMessage(e, lang()); } catch { /* below */ }
    return t("sve.ai.unknownError", { msg: String(e && e.message || e) });
  };
  const errorReport = e => {
    const L = A.mods && A.mods.lenient;
    try { if (L && typeof L.errorReport === "function") return L.errorReport(e, lang()); } catch { /* below */ }
    return errorLine(e);
  };

  function copyReport() {
    copyText(errorReport(A.error)).then(ok => {
      A.msg = ok ? { text: t("sve.ai.reportCopied") } : { text: t("sve.ai.copyFail"), error: true };
      A.focus = "[data-testid=ai-copy-report]";
      render();
    });
  }

  // ---- what to do with a result

  function addToDraft() {
    const f = A.result.form;
    closeDialog(dlg, { restore: false });
    ctx.appendItems(f.items, { quiz: !!(f.quiz && f.quiz.on), title: f.title, msg: t("sve.ai.added", { n: questionsIn(f) }) });
  }
  function replaceDraft() {
    const f = A.result.form;
    closeDialog(dlg, { restore: false });
    ctx.startForm(f, [], t("sve.ai.replaced"));
  }
  function saveSet() {
    const s = A.result.set;
    const r = sets.addSet(s.name, s.templates);
    A.msg = { text: r.msg, error: !r.ok };
    A.focus = r.ok ? "[data-testid=ai-open-sets]" : null;
    if (r.ok) A.savedSet = r.id;
    render();
  }
  function openTemplate(tpl) {
    closeDialog(dlg, { restore: false });
    ctx.startForm(tpl.form, tpl.prov || [], t("sve.sets.opened", { name: tpl.name || p("sve.untitled") }));
  }

  // ---- drawing

  function itemLine(it, n) {
    const what = TYPES.includes(it.type) ? t("sve.qNo", { n }) : t("sv.type." + it.type);
    return el("li", {}, el("span", { class: "sve-ai-k" }, what, " · ", t("sv.type." + it.type)), " ",
      el("span", { class: "ugc" }, String(it.title || "").trim() || t(TYPES.includes(it.type) ? "sve.untitledQ" : "sve.untitledBlock")));
  }

  function preview() {
    const r = A.result;
    const notes = (Array.isArray(r.notes) ? r.notes : []).map(noteText).filter(Boolean);
    const noteBox = notes.length ? el("div", { class: "sve-notesbox" }, el("p", { class: "sve-sub2" }, t("sve.ai.notes")), el("ul", { class: "sve-notes" }, notes.map(n => el("li", {}, n)))) : null;
    if (r.kind === "set") {
      const s = r.set;
      return el("section", { class: "sve-aiprev", "aria-labelledby": "aiPrevH", "data-testid": "ai-preview" },
        el("h3", { id: "aiPrevH", class: "sve-dlg-h3", tabindex: "-1" }, t("sve.ai.setHead", { name: s.name || p("sve.sets.untitled"), n: s.templates.length })),
        el("ol", { class: "sve-tpls" }, s.templates.map((tpl, k) => el("li", { class: "sve-tpl", "data-testid": `ai-tpl-${k + 1}` },
          el("span", { class: "sve-tplname ugc" }, tpl.name || t("sve.untitled")),
          el("span", { class: "hint num" }, t("sve.sets.tplMeta", { n: questionsIn(tpl.form) })),
          el("span", { class: "row sve-tplacts" }, el("button", { type: "button", class: "btn", "aria-label": p("sve.sets.openTplOf", { name: tpl.name || p("sve.untitled") }), onclick: () => openTemplate(tpl) }, t("sve.sets.openTpl")))))),
        noteBox);
    }
    const f = r.form, items = Array.isArray(f.items) ? f.items : [];
    let q = 0;
    const list = items.slice(0, LIST_MAX).map(it => itemLine(it, TYPES.includes(it.type) ? ++q : 0));
    const secs = items.filter(it => it.type === "section").length;
    return el("section", { class: "sve-aiprev", "aria-labelledby": "aiPrevH", "data-testid": "ai-preview" },
      el("h3", { id: "aiPrevH", class: "sve-dlg-h3", tabindex: "-1" }, t("sve.ai.formHead", { title: String(f.title || "").trim() || p("sve.untitled") })),
      el("p", { class: "hint num" }, t("sve.ai.formMeta", { q: questionsIn(f), items: items.length, pages: secs + 1 }),
        f.quiz && f.quiz.on ? el("span", { class: "sv-tag ok" }, t("sve.ai.quiz")) : null),
      el("ol", { class: "sve-ai-items" }, list),
      items.length > LIST_MAX ? el("p", { class: "hint" }, t("sve.ai.more", { n: items.length - LIST_MAX })) : null,
      el("p", { class: "hint" }, t("sve.ai.room", { n: ctx.itemsLeft() })),
      noteBox);
  }

  function errorBox() {
    return el("div", { class: "sve-err sve-aierr", role: "alert", "data-testid": "ai-error" },
      el("span", {}, errorLine(A.error)),
      el("button", { type: "button", class: "btn", "data-testid": "ai-copy-report", onclick: copyReport }, t("sve.ai.copyReport")),
      el("details", { class: "sve-report" }, el("summary", {}, t("sve.ai.showReport")), el("pre", { class: "sve-pre", "data-testid": "ai-report" }, errorReport(A.error))));
  }

  function render() {
    if (!dlg.open && !dlg.hasAttribute("open")) return;
    const kinds = el("fieldset", { class: "plain sve-aikind" },
      el("legend", { class: "sve-sub2" }, t("sve.ai.kind")),
      ["form", "set"].map(k => {
        const r = el("input", { type: "radio", name: "aiKind", value: k, checked: A.kind === k, "data-testid": "ai-kind-" + k });
        r.addEventListener("change", () => { if (r.checked) { A.kind = k; A.focus = `[data-testid=ai-kind-${k}]`; render(); } });
        return el("label", { class: "choice" }, r, el("span", {}, t("sve.ai.kind." + k)));
      }));
    const paste = el("textarea", { class: "sve-aipaste", rows: 8, spellcheck: "false", "aria-labelledby": "aiPasteH", placeholder: p("sve.ai.pastePh"), "data-testid": "ai-paste" });
    paste.value = A.text;
    paste.addEventListener("input", () => { A.text = paste.value; });
    const ptext = A.showPrompt ? promptText() : "";
    const r = A.result;
    const body = [
      el("section", { class: "sve-bsec", "aria-labelledby": "aiStep1H" },
        el("h3", { id: "aiStep1H", class: "sve-dlg-h3" }, t("sve.ai.step1")),
        el("p", { class: "hint" }, t("sve.ai.step1Note")),
        kinds,
        el("div", { class: "row" },
          // filled while it is the next step; once an answer is read, the footer's action is the main one
          el("button", { type: "button", class: r ? "btn" : "btn primary", "data-testid": "ai-copy-prompt", onclick: copyPrompt }, t("sve.ai.copyPrompt")),
          el("button", { type: "button", class: "btn quiet", "aria-expanded": String(A.showPrompt), "data-testid": "ai-show-prompt", onclick: async () => {
            A.showPrompt = !A.showPrompt;
            if (A.showPrompt) { try { await load(); } catch { /* shown empty */ } }
            A.focus = "[data-testid=ai-show-prompt]";
            render();
          } }, t(A.showPrompt ? "sve.ai.hidePrompt" : "sve.ai.showPrompt")),
          // The guide's address on this site (lenient.js GUIDE_URL); the copy next to this page until that has loaded.
          el("a", { class: "btn quiet", href: (A.mods && A.mods.lenient.GUIDE_URL) || "ai-guide.md", target: "_blank", rel: "noopener", "data-testid": "ai-guide" }, t("sve.ai.guide"))),
        A.showPrompt ? el("pre", { class: "sve-pre", tabindex: "0", "data-testid": "ai-prompt" }, ptext || t("sve.ai.noModule")) : null,
        el("p", { class: "hint", "data-testid": "ai-agent-note" }, t("sve.ai.agentNote"))),
      el("section", { class: "sve-bsec", "aria-labelledby": "aiPasteH" },
        el("h3", { id: "aiPasteH", class: "sve-dlg-h3" }, t("sve.ai.step2")),
        el("p", { class: "hint" }, t("sve.ai.step2Note")),
        paste,
        el("div", { class: "row" },
          el("button", { type: "button", class: "btn", "data-testid": "ai-read", onclick: read }, t("sve.ai.read")),
          A.text ? el("button", { type: "button", class: "btn quiet", onclick: () => { A.text = ""; A.result = A.error = null; A.focus = "[data-testid=ai-paste]"; render(); } }, t("sve.ai.clear")) : null)),
      A.error ? errorBox() : null,
      r ? preview() : null,
      A.saving && r && r.kind === "form" ? sets.saveBox({
        state: A.save, single: true,
        templates: () => [{ name: String(r.form.title || "").trim() || p("sve.untitled"), form: JSON.parse(JSON.stringify(r.form)) }],
        onDone: res => { A.msg = { text: res.msg, error: !res.ok }; if (res.ok) A.saving = false; A.focus = res.ok ? "[data-testid=ai-save-set]" : null; render(); },
        onCancel: () => { A.saving = false; A.focus = "[data-testid=ai-save-set]"; render(); },
      }) : null,
    ];
    const foot = [];
    if (r && r.kind === "form") {
      foot.push(
        el("button", { type: "button", class: "btn", "data-testid": "ai-save-set", "aria-expanded": String(A.saving), onclick: () => {
          A.saving = !A.saving;
          if (A.saving) { A.save.tname = String(r.form.title || "").trim() || p("sve.untitled"); A.save.name = A.save.name || p("sve.sets.defaultSetName"); A.focus = "[data-testid=saveset-target]"; }
          render();
        } }, t("sve.ai.saveSet")),
        el("button", { type: "button", class: "btn", "data-testid": "ai-replace", onclick: replaceDraft }, t("sve.ai.replace")),
        el("button", { type: "button", class: "btn primary", "data-testid": "ai-add", disabled: !ctx.itemsLeft(), onclick: addToDraft }, t("sve.ai.add")));
    } else if (r && r.kind === "set") {
      foot.push(
        A.savedSet ? el("button", { type: "button", class: "btn", "data-testid": "ai-open-sets", onclick: () => { closeDialog(dlg, { restore: false }); sets.open(); } }, t("sve.ai.openSets")) : null,
        el("button", { type: "button", class: "btn primary", "data-testid": "ai-save-set", onclick: saveSet }, t("sve.ai.saveWholeSet")));
    } else foot.push(el("button", { type: "button", class: "btn", onclick: () => closeDialog(dlg) }, t("sve.dlg.close")));
    frame(dlg, { title: t("sve.ai.title"), closeLabel: p("sve.dlg.close"), body, foot: foot.filter(Boolean), msg: A.msg });
    const f = A.focus;
    A.focus = null;
    if (f) { const n = dlg.querySelector(f); if (n) n.focus(); }
  }

  /** Open the dialog. text: a survey that came another way (a link with #import=…, survey/agent.js): it is
   *  pasted and read at once, with `note` said above the result. */
  function open({ from = null, text = null, note = "" } = {}) {
    const was = dlg.open || dlg.hasAttribute("open");
    if (!was) { openDialog(dlg, { from }); A.msg = null; A.savedSet = ""; }
    if (typeof text === "string") Object.assign(A, { text, result: null, error: null, saving: false });
    render();
    if (!was) openDialog(dlg, { focus: "[data-testid=ai-copy-prompt]" });
    // Ready by the time the prompt is copied; the guide's link gets its address then.
    if (!A.mods) load().then(() => { if (dlg.open) { const a = dlg.querySelector("[data-testid=ai-guide]"); if (a) a.href = A.mods.lenient.GUIDE_URL || a.href; } }, () => {});
    if (typeof text === "string") {
      read().then(() => {
        if (note && A.result) { A.msg = { text: note }; A.focus = "[data-testid=ai-preview] h3"; render(); }
      });
    }
  }

  return { open, render };
}

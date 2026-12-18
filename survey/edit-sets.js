// テンプレートセット (survey/edit.html: 開く・取り込む → テンプレートセット): the sets kept in this browser
// (survey/sets.js) and this site's ready-made templates (survey/presets.js). A template opens as the draft, or
// templates ticked in one set become one survey (survey/edit-pick.js, survey/combine.js); a set is renamed, deleted,
// written to a file (survey/keepfile.js) or read from one. A set that comes from a file or an AI answer waits at the
// top of the dialog, all its templates ticked, until it is added or made into a survey (or one template opened).
// The other dialogs save into sets with saveBox() (a small form: a new set or one that exists).

import { el } from "../js/util.js";
import { t, plain, lang, fmtDate } from "../js/i18n.js";
import { TYPES } from "../js/survey/form.js";
import { PRESETS, presetForm } from "./presets.js";
import { SETS_MAX, TEMPLATES_MAX, NAME_MAX, readSets, writeSets, makeSet, addTemplates, portableSet, freeName, cleanName } from "./sets.js";
import { frame, openDialog, closeDialog, wireDialog } from "./dialogs.js";
import { newPick, pickResult, pickRow, openOneButton, pickAll, pickSummary, pickButton } from "./edit-pick.js";

const p = (k, v) => plain(t(k, v));
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const clone = o => JSON.parse(JSON.stringify(o));
/** The number of questions in a form (sections and blocks not counted). */
export const questionsIn = form => (isObj(form) && Array.isArray(form.items) ? form.items.filter(it => isObj(it) && TYPES.includes(it.type)).length : 0);

export function initSets(ctx) {
  const dlg = document.getElementById("dlgSets");
  const T = {
    pending: null,     // { set: { name, templates }, from: "file" | "ai", notes, pick } waiting to be added
    pick: null,        // { setId, pick }: templates ticked in one set of the list (survey/edit-pick.js)
    renaming: "",      // the set whose name is being edited
    deleting: "",      // the set waiting for "delete?"
    tplDel: "",        // "<set id>/<template id>" waiting for "delete?"
    naming: false,     // the name of a new set (made from the draft) is being typed
    newName: "",
    msg: null,         // { text, error } in the dialog's message line
    focus: null,       // what gets the focus after drawing (a selector)
  };
  wireDialog(dlg, () => Object.assign(T, { pending: null, pick: null, renaming: "", deleting: "", tplDel: "", naming: false, msg: null }));

  const draftName = () => cleanName(ctx.draft().title) || p("sve.untitled");
  const draftTemplate = () => ({ name: draftName(), form: clone(ctx.draft()), prov: ctx.draftProv() });
  const builtin = () => ({
    id: "builtin", builtin: true, name: p("sve.sets.builtin"),
    templates: PRESETS.map(id => ({ id, name: p(`sve.preset.${id}.name`), ...presetForm(id, lang()) })),
  });
  const say = (text, error = false) => { T.msg = text ? { text, error } : null; };

  // ---- changes to the stored sets (each returns { ok, msg })

  /** A new set with these templates; its name made unique. */
  function addSet(name, templates) {
    const list = readSets();
    if (list.length >= SETS_MAX) return { ok: false, msg: t("sve.sets.full", { max: SETS_MAX }) };
    const set = makeSet(freeName(list, cleanName(name) || p("sve.sets.untitled")), templates, new Set(list.map(s => s.id)));
    if (!set.templates.length) return { ok: false, msg: t("sve.sets.emptyNew") };
    list.unshift(set);
    if (!writeSets(list)) return { ok: false, msg: t("sve.sets.quota") };
    const left = (templates || []).length - set.templates.length;
    return { ok: true, id: set.id, msg: left > 0 ? t("sve.sets.addedSome", { name: set.name, n: set.templates.length, left }) : t("sve.sets.added", { name: set.name, n: set.templates.length }) };
  }

  /** Templates added to a set that exists. */
  function addToSet(id, templates) {
    const list = readSets(), set = list.find(s => s.id === id);
    if (!set) return { ok: false, msg: t("sve.sets.gone") };
    const n = addTemplates(set, templates);
    if (!n) return { ok: false, msg: t("sve.sets.tplFull", { max: TEMPLATES_MAX }) };
    if (!writeSets(list)) return { ok: false, msg: t("sve.sets.quota") };
    const left = (templates || []).length - n;
    return { ok: true, id, msg: left > 0 ? t("sve.sets.tplAddedSome", { name: set.name, n, left }) : t("sve.sets.tplAdded", { name: set.name, n }) };
  }

  function change(fn) {
    const list = readSets();
    const r = fn(list);
    if (r === false) return false;
    if (!writeSets(list)) { say(t("sve.sets.quota"), true); return false; }
    return true;
  }

  // ---- actions

  function openTemplate(tpl) {
    closeDialog(dlg, { restore: false });
    ctx.startForm(tpl.form, tpl.prov || [], t("sve.sets.opened", { name: tpl.name || p("sve.untitled") }));
  }

  /** The ticked templates as one survey in place of the draft (one ticked: that template, as it is). */
  function makeSurvey(set, res) {
    if (res.n === 1) { openTemplate(set.templates[res.idx[0]]); return; }
    closeDialog(dlg, { restore: false });
    ctx.startForm(res.form, [], t("sve.pick.made", { title: res.form.title || p("sve.untitled"), n: res.n }));
  }

  function exportSet(set) {
    ctx.saveSetFile(portableSet(set));
    say(t("sve.sets.exported", { name: set.name }));
    render();
  }

  function addPending() {
    const r = addSet(T.pending.set.name, T.pending.set.templates);
    say(r.msg, !r.ok);
    if (r.ok) { T.pending = null; T.focus = `[data-set="${r.id}"] .sve-setname`; }
    render();
  }

  function createFromDraft() {
    const r = addSet(T.newName, [draftTemplate()]);
    say(r.msg, !r.ok);
    if (r.ok) { T.naming = false; T.focus = `[data-set="${r.id}"] .sve-setname`; }
    render();
  }

  function addDraft(set) {
    const r = addToSet(set.id, [draftTemplate()]);
    say(r.msg, !r.ok);
    T.focus = `[data-set="${set.id}"] .sve-adddraft`;
    render();
  }

  function rename(set, value) {
    const name = cleanName(value);
    if (name && name !== set.name) change(list => { const s = list.find(x => x.id === set.id); if (!s) return false; s.name = name; s.updated_at = Date.now(); });
    T.renaming = "";
    T.focus = `[data-set="${set.id}"] .sve-set-ren`;
    render();
  }

  function remove(set) {
    if (change(list => { const i = list.findIndex(x => x.id === set.id); if (i < 0) return false; list.splice(i, 1); })) say(t("sve.sets.deleted", { name: set.name }));
    T.deleting = "";
    T.focus = "[data-testid=sets-new]";
    render();
  }

  function removeTemplate(set, tpl) {
    if (change(list => {
      const s = list.find(x => x.id === set.id);
      if (!s) return false;
      s.templates = s.templates.filter(x => x.id !== tpl.id);
      s.updated_at = Date.now();
    })) say(t("sve.sets.tplDeleted", { name: tpl.name }));
    T.tplDel = "";
    T.focus = `[data-set="${set.id}"] .sve-setname`;
    render();
  }

  // ---- drawing

  /** The choice in this set (a new, empty one when another set has the ticks); ticking makes it the dialog's. */
  const choiceOf = set => (T.pick && T.pick.setId === set.id ? T.pick.pick : newPick(set.templates.length));
  const adopt = (set, choice) => focus => {
    T.pick = choice.sel.size ? { setId: set.id, pick: choice } : null;
    T.focus = `[data-set="${set.id}"] ${focus}`;
    render();
  };

  function templateRow(set, tpl, k, choice) {
    const name = tpl.name || p("sve.untitled");
    const key = set.id + "/" + tpl.id;
    if (T.tplDel === key) {
      return el("li", { class: "sve-tpl", "data-testid": `tpl-${k + 1}` },
        el("span", { class: "sve-tplname ugc" }, name),
        el("span", { class: "hint num" }, t("sve.sets.tplMeta", { n: questionsIn(tpl.form) })),
        el("span", { class: "sve-confirm" },
          el("span", {}, t("sve.sets.askTplDelete", { name })),
          el("button", { type: "button", class: "btn danger solid", onclick: () => removeTemplate(set, tpl) }, t("sve.saved.delete")),
          el("button", { type: "button", class: "btn sve-tplcancel", onclick: () => { T.tplDel = ""; T.focus = `[data-set="${set.id}"] [data-testid=tpl-${k + 1}] .sve-tpldel`; render(); } }, t("share.cancel"))));
    }
    return pickRow(choice, tpl, k, {
      onChange: adopt(set, choice), testid: `tpl-${k + 1}`,
      actions: [
        openOneButton(tpl, openTemplate),
        set.builtin ? null : el("button", {
          type: "button", class: "btn danger sve-tpldel", "aria-label": p("sve.sets.tplDeleteOf", { name }), "data-testid": "tpl-delete",
          onclick: () => { T.tplDel = key; T.focus = `[data-set="${set.id}"] [data-testid=tpl-${k + 1}] .sve-tplcancel`; render(); },
        }, t("sve.saved.delete")),
      ].filter(Boolean),
    });
  }

  function setRow(set, k) {
    const li = el("li", { class: "sve-set" + (set.builtin ? " builtin" : ""), "data-set": set.id, "data-testid": set.builtin ? "set-builtin" : `set-${k + 1}` });
    const meta = set.builtin ? t("sve.sets.builtinMeta", { n: set.templates.length })
      : t("sve.sets.meta", { n: set.templates.length, date: fmtDate(set.updated_at) });
    const head = el("div", { class: "sve-sethead" },
      el("span", { class: "sve-setname ugc", tabindex: "-1" }, set.name || t("sve.sets.untitled")),
      el("span", { class: "hint num" }, meta));
    if (T.renaming === set.id) {
      const inp = el("input", { type: "text", value: set.name, maxlength: NAME_MAX, "aria-label": p("sve.sets.renameLabel"), "data-testid": "set-rename-input" });
      inp.addEventListener("keydown", e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") { e.preventDefault(); rename(set, inp.value); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); T.renaming = ""; T.focus = `[data-set="${set.id}"] .sve-set-ren`; render(); }
      });
      head.append(el("span", { class: "sve-rename" }, inp,
        el("button", { type: "button", class: "btn primary", onclick: () => rename(set, inp.value) }, t("sve.saved.renameOk")),
        el("button", { type: "button", class: "btn", onclick: () => { T.renaming = ""; T.focus = `[data-set="${set.id}"] .sve-set-ren`; render(); } }, t("share.cancel"))));
      T.focus = T.focus || `[data-set="${set.id}"] [data-testid=set-rename-input]`;
    } else if (T.deleting === set.id) {
      head.append(el("span", { class: "sve-confirm" },
        el("span", {}, t("sve.sets.askDelete", { name: set.name, n: set.templates.length })),
        el("button", { type: "button", class: "btn danger solid", "data-testid": "set-delete-ok", onclick: () => remove(set) }, t("sve.saved.delete")),
        el("button", { type: "button", class: "btn sve-setcancel", onclick: () => { T.deleting = ""; T.focus = `[data-set="${set.id}"] .sve-set-del`; render(); } }, t("share.cancel"))));
    } else {
      const name = set.name || p("sve.sets.untitled");
      head.append(el("span", { class: "row sve-setacts" },
        set.builtin ? null : el("button", { type: "button", class: "btn sve-set-ren", "aria-label": p("sve.sets.renameOf", { name }), "data-testid": "set-rename", onclick: () => { T.renaming = set.id; T.deleting = ""; render(); } }, t("sve.saved.rename")),
        el("button", { type: "button", class: "btn sve-set-exp", "aria-label": p("sve.sets.exportOf", { name }), "data-testid": "set-export", onclick: () => exportSet(set) }, t("sve.sets.export")),
        set.builtin ? null : el("button", {
          type: "button", class: "btn danger sve-set-del", "aria-label": p("sve.sets.deleteOf", { name }), "data-testid": "set-delete",
          onclick: () => { T.deleting = set.id; T.renaming = ""; T.focus = `[data-set="${set.id}"] .sve-setcancel`; render(); },
        }, t("sve.saved.delete"))));
    }
    li.append(head);
    const choice = choiceOf(set);
    if (set.templates.length) {
      const all = pickAll(choice, set.templates.length, adopt(set, choice));
      if (all) li.append(all);
      li.append(el("ol", { class: "sve-tpls", "aria-label": p("sve.sets.tplsOf", { name: set.name || p("sve.sets.untitled") }) }, set.templates.map((tpl, i) => templateRow(set, tpl, i, choice))));
      // Ticked templates: how to put them together, the total, and the button.
      if (choice.sel.size) {
        const res = pickResult(choice, set.templates, set.name);
        li.append(el("div", { class: "sve-pickbar", "data-testid": "set-pick" },
          pickSummary(choice, res, adopt(set, choice), "set-" + set.id),
          el("div", { class: "row" }, pickButton(res, out => makeSurvey(set, out)))));
      }
    } else li.append(el("p", { class: "hint" }, t("sve.sets.noTpl")));
    if (!set.builtin) {
      li.append(el("div", { class: "row" }, el("button", {
        type: "button", class: "btn quiet sve-adddraft", "data-testid": "set-add-draft", disabled: set.templates.length >= TEMPLATES_MAX,
        "aria-label": p("sve.sets.addDraftOf", { name: set.name || p("sve.sets.untitled") }), onclick: () => addDraft(set),
      }, t("sve.sets.addDraft"))));
    }
    return li;
  }

  /** A set from a file or an AI answer: what is in it; make a survey of it, add it, or open one template. */
  function pendingBox() {
    const ps = T.pending.set;
    const name = cleanName(ps.name) || p("sve.sets.untitled");
    const notes = Array.isArray(T.pending.notes) ? T.pending.notes.map(noteText).filter(Boolean) : [];
    if (!T.pending.pick) T.pending.pick = newPick(ps.templates.length, { all: true });
    const choice = T.pending.pick;
    const changed = focus => { T.focus = `[data-testid=set-pending] ${focus}`; render(); };
    const res = pickResult(choice, ps.templates, ps.name);
    return el("section", { class: "sve-pending", "aria-labelledby": "setPendingH", "data-testid": "set-pending" },
      el("h3", { id: "setPendingH", class: "sve-dlg-h3" }, t(T.pending.from === "ai" ? "sve.sets.pendingAi" : "sve.sets.pendingFile", { name, n: ps.templates.length })),
      pickAll(choice, ps.templates.length, changed),
      el("ol", { class: "sve-tpls" }, ps.templates.map((tpl, k) => pickRow(choice, tpl, k, {
        onChange: changed, testid: `pending-tpl-${k + 1}`, actions: [openOneButton(tpl, openTemplate)],
      }))),
      pickSummary(choice, res, changed, "pending"),
      notes.length ? el("ul", { class: "sve-notes" }, notes.map(n => el("li", {}, n))) : null,
      el("div", { class: "row" },
        pickButton(res, out => makeSurvey(ps, out)),
        el("button", { type: "button", class: "btn", "data-testid": "set-pending-add", onclick: addPending }, t("sve.sets.addPending")),
        el("button", { type: "button", class: "btn", onclick: () => { T.pending = null; say(""); render(); } }, t("sve.sets.dropPending"))));
  }

  function render() {
    if (!dlg.open && !dlg.hasAttribute("open")) return;
    const list = readSets();
    const input = el("input", { type: "file", accept: ".html,.htm,.json,text/html,application/json", hidden: true, "data-testid": "sets-file-input" });
    input.addEventListener("change", () => {
      const f = input.files && input.files[0];
      input.value = "";
      if (f) ctx.openFile(f);
    });
    const naming = T.naming ? (() => {
      const inp = el("input", { type: "text", value: T.newName || draftName(), maxlength: NAME_MAX, "aria-label": p("sve.sets.newName"), "data-testid": "sets-new-name" });
      inp.addEventListener("input", () => { T.newName = inp.value; });
      inp.addEventListener("keydown", e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") { e.preventDefault(); T.newName = inp.value; createFromDraft(); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); T.naming = false; T.focus = "[data-testid=sets-new]"; render(); }
      });
      T.focus = T.focus || "[data-testid=sets-new-name]";
      return el("div", { class: "sve-newset", role: "group", "aria-label": p("sve.sets.newFromDraft") },
        el("label", { class: "field" }, el("span", {}, t("sve.sets.newName")), inp),
        el("p", { class: "hint" }, t("sve.sets.newNote", { name: draftName() })),
        el("div", { class: "row" },
          el("button", { type: "button", class: "btn primary", "data-testid": "sets-new-ok", onclick: () => { T.newName = inp.value; createFromDraft(); } }, t("sve.sets.create")),
          el("button", { type: "button", class: "btn", onclick: () => { T.naming = false; T.focus = "[data-testid=sets-new]"; render(); } }, t("share.cancel"))));
    })() : null;
    const body = [
      el("p", { class: "hint" }, t("sve.sets.intro")),
      T.pending ? pendingBox() : null,
      el("div", { class: "row sve-setsbar" },
        el("button", { type: "button", class: "btn", "data-testid": "sets-new", "aria-expanded": String(T.naming), disabled: list.length >= SETS_MAX, onclick: () => { T.naming = true; T.newName = draftName(); render(); } }, t("sve.sets.newFromDraft")),
        el("button", { type: "button", class: "btn", "data-testid": "sets-import", onclick: () => input.click() }, t("sve.sets.import")),
        input),
      naming,
      el("h3", { class: "sve-dlg-h3" }, t("sve.sets.mine", { n: list.length, max: SETS_MAX })),
      list.length ? el("ul", { class: "sve-sets", "data-testid": "sets-list" }, list.map(setRow)) : el("p", { class: "hint" }, t("sve.sets.none")),
      el("h3", { class: "sve-dlg-h3" }, t("sve.sets.builtinHead")),
      el("ul", { class: "sve-sets" }, setRow(builtin(), 0)),
    ];
    frame(dlg, {
      title: t("sve.sets.title"), closeLabel: p("sve.dlg.close"), body, msg: T.msg,
      foot: [el("button", { type: "button", class: "btn", onclick: () => closeDialog(dlg) }, t("sve.dlg.close"))],
    });
    const f = T.focus;
    T.focus = null;
    if (f) { const n = dlg.querySelector(f); if (n) n.focus(); }
  }

  /** Open the dialog; pending: a set from a file or an AI answer, shown at the top to be added. */
  function open({ pending = null, from = null } = {}) {
    if (pending) { T.pending = pending; T.renaming = T.deleting = T.tplDel = ""; say(""); }
    const wasOpen = dlg.open || dlg.hasAttribute("open");
    if (!wasOpen) openDialog(dlg, { from });   // first, so that drawing knows it is open
    render();
    if (!wasOpen || pending) openDialog(dlg, { focus: pending ? "[data-testid=set-pending] [data-testid=pick-make]" : null });
  }

  /**
   * A small form that saves templates into a set (used by the other dialogs). state: an object of the caller that
   * keeps what was chosen across drawings ({ target, name, tname }); templates(): [{ name, form, prov? }];
   * single: one template (its name can be typed); onDone(result) gets { ok, msg }.
   */
  function saveBox({ state, templates, single = false, onDone, onCancel }) {
    const list = readSets();
    if (state.target && !list.some(s => s.id === state.target)) state.target = "";
    const sel = el("select", { "aria-label": p("sve.sets.target"), "data-testid": "saveset-target" },
      el("option", { value: "", selected: !state.target }, p("sve.sets.newSet")),
      list.map(s => el("option", { value: s.id, selected: state.target === s.id }, s.name || p("sve.sets.untitled"))));
    const name = el("input", { type: "text", value: state.name || "", maxlength: NAME_MAX, "data-testid": "saveset-name" });
    const nameField = el("label", { class: "field" }, el("span", {}, t("sve.sets.newName")), name);
    nameField.hidden = !!state.target;
    sel.addEventListener("change", () => { state.target = sel.value; nameField.hidden = !!sel.value; });
    name.addEventListener("input", () => { state.name = name.value; });
    let tname = null;
    if (single) {
      tname = el("input", { type: "text", value: state.tname || "", maxlength: NAME_MAX, "data-testid": "saveset-tname" });
      tname.addEventListener("input", () => { state.tname = tname.value; });
    }
    const ok = () => {
      const tpls = templates();
      if (single && tpls[0]) tpls[0].name = cleanName(state.tname) || tpls[0].name;
      const r = state.target ? addToSet(state.target, tpls) : addSet(state.name, tpls);
      onDone(r);
    };
    return el("div", { class: "sve-saveset", role: "group", "aria-label": p("sve.sets.saveTo"), "data-testid": "saveset" },
      el("label", { class: "field" }, el("span", {}, t("sve.sets.target")), sel),
      nameField,
      single ? el("label", { class: "field" }, el("span", {}, t("sve.sets.tplName")), tname) : null,
      el("div", { class: "row" },
        el("button", { type: "button", class: "btn primary", "data-testid": "saveset-ok", onclick: ok }, t("sve.sets.saveOk")),
        el("button", { type: "button", class: "btn", "data-testid": "saveset-cancel", onclick: onCancel }, t("share.cancel"))));
  }

  return { open, render, saveBox, addSet, addToSet };
}

/** A note from survey/lenient.js (text, or an object with a message or a code) as words. */
export function noteText(n) {
  if (typeof n === "string") return n;
  if (isObj(n) && typeof n.message === "string" && n.message) return n.message;
  if (isObj(n) && typeof n.text === "string") return n.text;
  if (isObj(n) && typeof n.code === "string") return n.code;
  return "";
}

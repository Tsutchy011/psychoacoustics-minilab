// キーボード操作 (survey/edit.html): the keys of survey/keys.js at work, and how people learn of them, as on the
// thesis check pages:
//   - the list (a dialog): ? outside text boxes, ⌘/Ctrl + / anywhere, the keyboard button in the header, and the
//     line under the questions' heading;
//   - the keys on menu items and panel buttons (small key caps), and in the tooltips of the buttons that have one;
//   - aria-keyshortcuts on those buttons, for screen readers.
// - the keys that fit where the work is, as the thesis check pages show them beside the chosen sentence: a short
//   line in the head of the card with the focus (next / previous item and adding after it while writing its text;
//   moving, copying and deleting it on its buttons), a line by the options while one is typed (Enter, Backspace,
//   pasting several lines), key caps on Undo, 配布する and プレビュー, and a line at the foot of the add menus.
// The key caps, the keyboard button and those lines show only where there is a mouse or a trackpad (CSS: hover and
// a fine pointer); the keys themselves work wherever there is a keyboard (an iPad with one too).
// The page (survey/edit.js) does the actions: initKeys(host) with host = { blocked, typing, run(action) → whether
// it was done, hint(text), endHint() }.

import { el } from "../js/util.js";
import { t, plain } from "../js/i18n.js";
import { frame, openDialog, closeDialog, wireDialog } from "./dialogs.js";
import { KEYS, CHORD, CHORD_MS, isMac, keyNames, keyText, ariaKeys, actionFor } from "./keys.js";

const p = (k, v) => plain(t(k, v));
export const MAC = isMac();

/** Small key caps, for menus, panels and the list (hidden from screen readers: aria-keyshortcuts says it). */
export function caps(names, cls = "sve-kchips") {
  return el("span", { class: cls, "aria-hidden": "true" }, names.map(n => el("kbd", { class: "sve-k" }, n)));
}
/** The key caps of an action ("add:section": ⌘ I then B). */
export function chips(action) {
  const [name, what] = action.split(":");
  if (name === "add" && what) {
    const letter = Object.keys(CHORD).find(k => CHORD[k] === what);
    return el("span", { class: "sve-kchips", "aria-hidden": "true" },
      keyNames(KEYS.chord, MAC).map(n => el("kbd", { class: "sve-k" }, n)), el("span", { class: "sve-kthen" }, "→"), el("kbd", { class: "sve-k" }, letter));
  }
  return caps(keyNames(KEYS[name], MAC));
}
/** The keys of an action in one line: "⌘+Shift+K", or "⌘+I → B" for a chord. */
export function keysLine(action) {
  const [name, what] = action.split(":");
  if (name === "add" && what) return `${keyText(KEYS.chord, MAC)} → ${Object.keys(CHORD).find(k => CHORD[k] === what)}`;
  return keyText(KEYS[name], MAC);
}
/** One hint for the line by the work: key caps, then words. keys: an action ("copy"), two actions with the same
 *  modifiers ("moveUp|moveDown": ⌘ Shift K / J), or key names (["Enter"], ["mod", "V"]). */
export function hintItem(keys, words) {
  // Short lines by the work: on a Mac, Shift and Option as in its menus (⇧ ⌥), so that more of them fit.
  const cap = k => el("kbd", { class: "sve-k" }, MAC ? ({ Shift: "⇧", Option: "⌥" }[k] || k) : k);
  const box = el("span", { class: "sve-kc" });
  if (Array.isArray(keys)) box.append(...keyNames(keys, MAC).map(cap));
  else if (keys.includes("|")) {
    const [a, b] = keys.split("|"), last = keyNames(KEYS[b], MAC);
    box.append(...keyNames(KEYS[a], MAC).map(cap), el("span", { class: "sve-kthen" }, "/"), cap(last[last.length - 1]));
  } else box.append(...keyNames(KEYS[keys], MAC).map(cap));
  box.append(el("span", { class: "sve-kc-t" }, words));
  return box;
}
/** The line at the foot of the add menus: ↑↓ to choose, Enter to add, Esc to close. */
export const menuKeys = () => el("p", { class: "sve-menu-keys", "aria-hidden": "true" },
  hintItem(["↑", "↓"], t("sve.keys.ctx.menuMove")), hintItem(["Enter"], t("sve.keys.ctx.menuAdd")), hintItem(["Esc"], t("sve.keys.ctx.menuClose")));

/** A tooltip with the keys: "Q2を上へ移動（⌘+Shift+K）". */
export const withKeys = (label, action) => p("sve.keys.tip", { label, keys: keysLine(action) });
/** Tooltip and aria-keyshortcuts on a control (chords get only the tooltip: aria-keyshortcuts has no sequences). */
export function markKeys(node, label, action) {
  if (!node) return;
  node.title = withKeys(label, action);
  if (KEYS[action]) node.setAttribute("aria-keyshortcuts", ariaKeys(KEYS[action], MAC));
}

// The list: groups of [action or key names, words]. Key names that are words (クリック …) come from the words.
const GROUPS = [
  ["all", [["help", "help"], ["save", "save"], ["saveFile", "saveFile"], ["open", "open"], ["undo", "undo"], ["redo", "redo"], [["Esc"], "esc"]]],
  ["screen", [["settings", "settings"], ["distribute", "distribute"], ["preview", "preview"]]],
  ["items", [["next", "next"], ["prev", "prev"], ["add", "add"], ["moveUp", "moveUp"], ["moveDown", "moveDown"], ["copy", "copy"], ["remove", "remove"]]],
  ["chord", [["add:", "chordQ"], ["add:text", "chordText"], ["add:image", "chordImage"], ["add:video", "chordVideo"], ["add:section", "chordSection"]]],
  ["options", [[["Enter"], "optEnter"], [["Backspace"], "optBack"], [["@paste"], "optPaste"]]],
  ["menus", [[["↑", "↓"], "menuArrows"], [["←", "→"], "tabArrows"], [["Tab"], "tabNext"], [["Shift", "Tab"], "tabPrev"]]],
];

function keysCell(keys) {
  const dt = el("dt");
  if (Array.isArray(keys)) {
    for (const k of keys) dt.append(k.startsWith("@") ? el("span", { class: "sve-kword" }, t("sve.keys.k." + k.slice(1))) : el("kbd", { class: "sve-k" }, k));
  } else if (keys === "help") {
    dt.append(el("kbd", { class: "sve-k" }, "?"), el("span", { class: "sve-kor" }, t("sve.keys.or")), caps(keyNames(KEYS.help, MAC), "sve-kgroup"));
  } else if (keys === "add:") {
    dt.append(caps(keyNames(KEYS.chord, MAC), "sve-kgroup"), el("span", { class: "sve-kthen" }, "→"), el("kbd", { class: "sve-k" }, "I"));
  } else if (keys.startsWith("add:")) {
    dt.append(caps(keyNames(KEYS.chord, MAC), "sve-kgroup"), el("span", { class: "sve-kthen" }, "→"), el("kbd", { class: "sve-k" }, Object.keys(CHORD).find(k => CHORD[k] === keys.slice(4))));
  } else dt.append(caps(keyNames(KEYS[keys], MAC), "sve-kgroup"));
  return dt;
}

export function initKeys(host) {
  const dlg = document.getElementById("dlgKeys");
  // Opened with ? while nothing had the focus: closing leaves it so (no jump to the toolbar).
  let fromNothing = false;
  wireDialog(dlg, () => { if (fromNothing) dlg._from = null; });
  let chordAt = 0;
  const mod = keyNames(["mod"], MAC)[0], alt = keyNames(["alt"], MAC)[0];
  const vars = { mod, alt, undo: keyText(KEYS.undo, MAC), next: keyText(KEYS.next, MAC), prev: keyText(KEYS.prev, MAC) };

  function draw() {
    const body = [el("p", { class: "hint sve-keys-intro" }, t("sve.keys.intro", vars))];
    for (const [g, rows] of GROUPS) {
      body.push(el("h3", { class: "sve-kgrp" }, t("sve.keys.g." + g, vars)));
      const dl = el("dl", { class: "sve-keys", "data-testid": "keys-" + g });
      for (const [keys, words] of rows) dl.append(keysCell(keys), el("dd", {}, t("sve.keys.r." + words, vars)));
      body.push(dl);
    }
    frame(dlg, {
      title: t("sve.keys.title"), closeLabel: p("sve.dlg.close"), body,
      foot: [el("button", { type: "button", class: "btn", "data-testid": "keys-close", onclick: () => closeDialog(dlg) }, t("sve.dlg.close"))],
    });
  }
  function open(from = null) {
    if (dlg.open) return;
    fromNothing = !from || from === document.body;
    draw();
    openDialog(dlg, { from, focus: "[data-testid=keys-close]" });
  }

  function endChord() {
    if (!chordAt) return;
    chordAt = 0;
    host.endHint();
  }

  // Before the boxes' own keys (capture): ⌘/Ctrl + Enter in an option box hands out instead of adding an option.
  document.addEventListener("keydown", e => {
    const inList = dlg.open && dlg.contains(e.target);
    const a = actionFor(e, { mac: MAC, typing: host.typing(e.target), chordAt, now: Date.now() });
    if (inList) {                                    // in the list: its own keys (? and ⌘/Ctrl + / close it)
      if (a === "help") { e.preventDefault(); closeDialog(dlg); }
      return;
    }
    if (chordAt && a !== "wait") endChord();
    if (!a || a === "wait" || host.blocked(e.target)) return;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (a === "help") { done(); open(document.activeElement); return; }
    if (a === "chord") {
      done();
      chordAt = Date.now();
      host.hint(t("sve.keys.chordHint", vars));
      setTimeout(() => { if (chordAt && Date.now() - chordAt >= CHORD_MS) endChord(); }, CHORD_MS + 50);
      return;
    }
    // Holding a key down repeats only moving about, moving items, undo and redo; not adding, copying, deleting or saving.
    if (e.repeat && !["next", "prev", "moveUp", "moveDown", "undo", "redo"].includes(a)) { done(); return; }
    if (host.run(a) !== false) done();
  }, true);

  for (const id of ["keysBtn", "keysHint"]) {
    const b = document.getElementById(id);
    if (b) b.addEventListener("click", () => open(b));
  }

  // ---- the keys that fit where the work is: one line in the head of the card with the focus, one by its options.
  // Both sit in rows that are there anyway and never wrap (CSS), so nothing on the page moves when they change.
  const headSlot = el("p", { class: "sve-keyctx", "aria-hidden": "true", "data-testid": "key-hint" });
  const listSlot = el("p", { class: "sve-keyctx sve-keyctx-list", "aria-hidden": "true", "data-testid": "key-hint-list" });
  const fine = () => typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches;
  const TEXTY = "textarea, input[type=text], input:not([type])";

  /** Where the focus is: { card, kind: "list" (an option, row or column box) | "text" (a text box) | "item", list } */
  function contextOf(n) {
    const card = n && n.closest ? n.closest(".sve-item") : null;
    if (!card || (n.closest && n.closest("dialog"))) return null;
    const listEl = n.closest("[data-list]");
    if (listEl && n.matches(TEXTY)) return { card, kind: "list", list: listEl.dataset.list, listEl };
    return { card, kind: n.matches(TEXTY) ? "text" : "item", node: n };
  }
  /** Whole hints only: the last ones go when the line is too narrow (the first one is cut short if it must be). */
  const fit = slot => { while (slot.children.length > 1 && slot.scrollWidth > slot.clientWidth + 1) slot.lastElementChild.remove(); };
  function showHints(ctx) {
    headSlot.remove();
    listSlot.remove();
    if (!ctx || !fine() || !ctx.card.isConnected) return;
    const head = ctx.card.querySelector(":scope > .sve-head"), acts = head && head.querySelector(":scope > .sve-acts");
    const toHead = items => { if (head && acts) { headSlot.replaceChildren(...items); head.insertBefore(headSlot, acts); fit(headSlot); } };
    if (ctx.kind === "list") {
      const what = t("sve.keys.ctx.what." + ctx.list);
      const items = [hintItem(["Enter"], t("sve.keys.ctx.listEnter", { what })), hintItem(["Backspace"], t("sve.keys.ctx.listBack")),
        hintItem(["mod", "V"], t("sve.keys.ctx.listPaste"))];
      // Options have a row of buttons under them with room to the right; rows and columns of a grid share the width,
      // so theirs go to the head of the card.
      const tools = ctx.listEl.nextElementSibling;
      if (tools && tools.classList.contains("sve-opt-tools")) { listSlot.replaceChildren(...items); tools.append(listSlot); fit(listSlot); }
      else toHead(items);
      return;
    }
    if (ctx.kind === "text") {
      toHead([hintItem("next|prev", t("sve.keys.ctx.nextPrev")), hintItem("add", t("sve.keys.ctx.addAfter")), hintItem("help", t("sve.keys.ctx.help"))]);
      return;
    }
    // On a button of the card, its own key comes first (the ones that do not fit at the end are left out).
    const items = [["move", hintItem("moveUp|moveDown", t("sve.keys.ctx.move"))], ["copy", hintItem("copy", t("sve.keys.ctx.copy"))],
      ["remove", hintItem("remove", t("sve.keys.ctx.remove"))], ["help", hintItem("help", t("sve.keys.ctx.help"))]];
    const own = ctx.node && ctx.node.closest ? ctx.node.closest(".mv-up, .mv-down, .dup, .del") : null;
    const first = !own ? "" : own.classList.contains("dup") ? "copy" : own.classList.contains("del") ? "remove" : "move";
    toHead(items.sort((a, b) => (b[0] === first) - (a[0] === first)).map(x => x[1]));
  }
  document.addEventListener("focusin", e => showHints(contextOf(e.target)));
  // Leaving the cards (the toolbar, a dialog, nothing): no line. A focus that moves on inside them comes as focusin.
  document.addEventListener("focusout", () => setTimeout(() => {
    const a = document.activeElement;
    if (!a || a === document.body || !contextOf(a)) showHints(null);
  }, 0));
  let rz = 0;
  addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => showHints(contextOf(document.activeElement)), 150); });
  const renderAll = () => { if (dlg.open) draw(); showHints(contextOf(document.activeElement)); };

  return { open, render: renderAll };
}

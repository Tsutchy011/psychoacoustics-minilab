// キーボード操作 (survey/edit.html): the keys of survey/keys.js at work, and how people learn of them, as on the
// thesis check pages:
//   - the list (a dialog): ? outside text boxes, ⌘/Ctrl + / anywhere, the keyboard button in the header, and the
//     line under the questions' heading;
//   - the keys on menu items and panel buttons (small key caps), and in the tooltips of the buttons that have one;
//   - aria-keyshortcuts on those buttons, for screen readers.
// The key caps, the keyboard button and that line show only where there is a mouse or a trackpad (CSS: hover and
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
  ["all", [["help", "help"], ["save", "save"], ["saveFile", "saveFile"], ["open", "open"], ["undo", "undo"], [["Esc"], "esc"]]],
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
  const render = () => { if (dlg.open) draw(); };   // after a change of language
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
    // Holding a key down repeats only moving about and moving items, not adding, copying, deleting or saving.
    if (e.repeat && !["next", "prev", "moveUp", "moveDown"].includes(a)) { done(); return; }
    if (host.run(a) !== false) done();
  }, true);

  for (const id of ["keysBtn", "keysHint"]) {
    const b = document.getElementById(id);
    if (b) b.addEventListener("click", () => open(b));
  }

  return { open, render };
}

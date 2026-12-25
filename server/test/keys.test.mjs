// Tests for the keyboard shortcuts of the survey editor (survey/keys.js): which key does what, on a Mac and
// elsewhere, while typing or not, and the ⌘/Ctrl + I chords. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { actionFor, keyOf, keyNames, keyText, ariaKeys, isMac, KEYS, CHORD_MS } from "../../survey/keys.js";

// A keydown as the browser gives it. key: what the key types; code: its place (KeyA … for letters).
const press = (key, mods = {}, extra = {}) => {
  const code = extra.code || (/^[a-z]$/i.test(key) ? "Key" + key.toUpperCase() : key === "/" || key === "?" ? "Slash" : key);
  return { key, code, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, isComposing: false, keyCode: 0, ...mods, ...extra };
};
const mac = (e, ctx = {}) => actionFor(e, { mac: true, ...ctx });
const win = (e, ctx = {}) => actionFor(e, { mac: false, ...ctx });

test("the Google Forms keys, with ⌘ on a Mac and Ctrl elsewhere", () => {
  const cases = [
    ["/", {}, "help"], ["s", {}, "save"], ["S", { shiftKey: true }, "saveFile"], ["o", {}, "open"], ["e", {}, "settings"],
    ["Enter", {}, "distribute"], ["Enter", { shiftKey: true }, "add"], ["P", { shiftKey: true }, "preview"],
    ["j", {}, "next"], ["k", {}, "prev"], ["K", { shiftKey: true }, "moveUp"], ["J", { shiftKey: true }, "moveDown"],
    ["D", { shiftKey: true }, "copy"], ["i", {}, "chord"], ["z", {}, "undo"], ["Z", { shiftKey: true }, "redo"],
  ];
  for (const [key, mods, want] of cases) {
    assert.equal(mac(press(key, { metaKey: true, ...mods })), want, `⌘ ${key} on a Mac`);
    assert.equal(win(press(key, { ctrlKey: true, ...mods })), want, `Ctrl ${key} elsewhere`);
    // the other platform's modifier does nothing (Ctrl on a Mac, the Windows key elsewhere)
    assert.equal(mac(press(key, { ctrlKey: true, ...mods })), "", `Ctrl ${key} on a Mac`);
    assert.equal(win(press(key, { metaKey: true, ...mods })), "", `Windows key ${key}`);
  }
  // they work while typing too, as in Google Forms
  assert.equal(mac(press("j", { metaKey: true }), { typing: true }), "next");
  assert.equal(win(press("Enter", { ctrlKey: true, shiftKey: true }), { typing: true }), "add");
  assert.equal(mac(press("z", { metaKey: true }), { typing: true }), "undo");
  // Ctrl + Y redoes where Windows programs have it; ⌘ + Y is the browser's
  assert.equal(win(press("y", { ctrlKey: true })), "redo");
  assert.equal(mac(press("y", { metaKey: true })), "");
  // other letters are left to the browser and the page
  for (const key of ["a", "c", "v", "x", "f", "p"]) assert.equal(mac(press(key, { metaKey: true })), "", key);
});

test("delete: Option + Shift + D on a Mac (the key types Î there), Alt + Shift + D elsewhere", () => {
  assert.equal(mac(press("Î", { altKey: true, shiftKey: true }, { code: "KeyD" })), "remove");
  assert.equal(win(press("D", { altKey: true, shiftKey: true })), "remove");
  assert.equal(mac(press("Î", { altKey: true, shiftKey: true }, { code: "KeyD" }), { typing: true }), "remove");
  assert.equal(mac(press("D", { altKey: true, shiftKey: true, metaKey: true })), "", "with ⌘ too: not this key");
  assert.equal(win(press("d", { altKey: true })), "", "without Shift");
});

test("? opens the list outside text boxes only; nothing happens while the IME converts", () => {
  assert.equal(mac(press("?", { shiftKey: true })), "help");
  assert.equal(win(press("?", { shiftKey: true })), "help");
  assert.equal(mac(press("?", { shiftKey: true }), { typing: true }), "", "typed into the box");
  assert.equal(mac(press("/", { shiftKey: true }, { code: "" })), "help", "Shift with the slash key");
  assert.equal(mac(press("/", { shiftKey: true }, { code: "" }), { typing: true }), "");
  assert.equal(mac(press("/")), "", "/ alone");
  assert.equal(mac(press("j", { metaKey: true, isComposing: true })), "");
  assert.equal(win(press("Process", { ctrlKey: true, keyCode: 229 })), "");
  assert.equal(mac(press("Shift", { shiftKey: true })), "", "a modifier alone");
});

test("⌘/Ctrl + I, then I / H / P / V / B adds a question / title / image / video / section", () => {
  const t0 = 1_000_000;
  const at = (key, mods = {}, typing = false, dt = 500) => mac(press(key, mods), { chordAt: t0, now: t0 + dt, typing });
  assert.equal(at("i", { metaKey: true }), "add");
  assert.equal(at("h", { metaKey: true }), "add:text");
  assert.equal(at("p", { metaKey: true }), "add:image");
  assert.equal(at("v", { metaKey: true }), "add:video");
  assert.equal(at("b", { metaKey: true }), "add:section");
  assert.equal(at("Meta", { metaKey: true }), "wait", "⌘ pressed again while waiting");
  // the second key without ⌘: only outside text boxes (in a box it is typed as usual)
  assert.equal(at("h", {}, false), "add:text");
  assert.equal(at("h", {}, true), "");
  // another shortcut meanwhile is that shortcut
  assert.equal(at("s", { metaKey: true }), "save");
  // too late: ⌘/Ctrl + H is not this page's
  assert.equal(at("h", { metaKey: true }, false, CHORD_MS + 1), "");
  assert.equal(win(press("b", { ctrlKey: true }), { chordAt: t0, now: t0 + 100 }), "add:section");
});

test("key names for the list, tooltips and aria-keyshortcuts", () => {
  assert.deepEqual(keyNames(KEYS.moveUp, true), ["⌘", "Shift", "K"]);
  assert.deepEqual(keyNames(KEYS.moveUp, false), ["Ctrl", "Shift", "K"]);
  assert.equal(keyText(KEYS.remove, true), "Option+Shift+D");
  assert.equal(keyText(KEYS.remove, false), "Alt+Shift+D");
  assert.equal(ariaKeys(KEYS.add, true), "Meta+Shift+Enter");
  assert.equal(ariaKeys(KEYS.help, false), "Control+/");
  assert.equal(keyOf(press("Î", { altKey: true }, { code: "KeyD" })), "D");
  assert.equal(keyOf(press("/")), "/");
  assert.equal(keyOf(press("?", { shiftKey: true })), "?");
});

test("a Mac, or an iPad that reports itself as one, uses ⌘", () => {
  assert.equal(isMac({ platform: "MacIntel" }), true);
  assert.equal(isMac({ platform: "iPad" }), true);
  assert.equal(isMac({ userAgentData: { platform: "macOS" } }), true);
  assert.equal(isMac({ platform: "Win32" }), false);
  assert.equal(isMac({ userAgentData: { platform: "Windows" }, platform: "Win32" }), false);
  assert.equal(isMac(null), false);
});

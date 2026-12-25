// Keyboard shortcuts of the survey editor (survey/edit.html). Where Google Forms has a key for the same thing, it
// is the same key (Google Docs Editors Help, "Keyboard shortcuts for Google Forms"):
//   ⌘/Ctrl + /                the list of keys
//   ⌘/Ctrl + J / K            the next / previous item
//   ⌘/Ctrl + Shift + Enter    add a question (after the selected item, of the same type)
//   ⌘/Ctrl + Shift + K / J    move the item up / down
//   ⌘/Ctrl + Shift + D        copy the item;  Option/Alt + Shift + D  delete it
//   ⌘/Ctrl + E                the Settings tab;  ⌘/Ctrl + Enter  hand out;  ⌘/Ctrl + Shift + P  preview
//   ⌘/Ctrl + I, then I / H / P / V / B (⌘/Ctrl held)   add a question / title and description / image / video /
//                             section
//   ⌘/Ctrl + Z                undo;  ⌘/Ctrl + Shift + Z  redo (off the Mac also Ctrl + Y)
// Added here: ⌘/Ctrl + S (save in this browser), ⌘/Ctrl + Shift + S (save to a file), ⌘/Ctrl + O (open a file),
// and ? outside text boxes for the list, as on the thesis check pages.
// "mod" is ⌘ on a Mac (and on an iPad with a keyboard), Ctrl elsewhere; "alt" is Option on a Mac.
// No DOM here: actionFor() turns a keydown into the name of an action; survey/edit-keys.js does the rest.
// Tests: server/test/keys.test.mjs

/** After ⌘/Ctrl + I, the second key counts within this time (as long as the hint about it shows). */
export const CHORD_MS = 4500;

/** The keys of each action, for the list, the tooltips and aria-keyshortcuts: "mod", "shift", "alt", then the key. */
export const KEYS = {
  help: ["mod", "/"],
  save: ["mod", "S"],
  saveFile: ["mod", "shift", "S"],
  open: ["mod", "O"],
  undo: ["mod", "Z"],
  redo: ["mod", "shift", "Z"],
  settings: ["mod", "E"],
  distribute: ["mod", "Enter"],
  preview: ["mod", "shift", "P"],
  next: ["mod", "J"],
  prev: ["mod", "K"],
  add: ["mod", "shift", "Enter"],
  moveUp: ["mod", "shift", "K"],
  moveDown: ["mod", "shift", "J"],
  copy: ["mod", "shift", "D"],
  remove: ["alt", "shift", "D"],
  chord: ["mod", "I"],
};

/** ⌘/Ctrl + I, then one of these keys: what is added ("" = a question of the selected item's type). */
export const CHORD = { I: "", H: "text", P: "image", V: "video", B: "section" };

/** Is this a Mac (or an iPad, which reports itself as one)? Then "mod" is ⌘. */
export function isMac(nav = typeof navigator === "undefined" ? null : navigator) {
  if (!nav) return false;
  const p = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || nav.userAgent || "";
  return /Mac|iPhone|iPad|iPod/i.test(p);
}

const NAMES = { mod: ["⌘", "Ctrl"], shift: ["Shift", "Shift"], alt: ["Option", "Alt"] };
const ARIA = { mod: ["Meta", "Control"], shift: ["Shift", "Shift"], alt: ["Alt", "Alt"] };

/** The names on the key caps: ["⌘", "Shift", "K"] on a Mac, ["Ctrl", "Shift", "K"] elsewhere. */
export const keyNames = (keys, mac) => keys.map(k => (NAMES[k] ? NAMES[k][mac ? 0 : 1] : k));
/** One line, for tooltips: "⌘+Shift+K" / "Ctrl+Shift+K". */
export const keyText = (keys, mac) => keyNames(keys, mac).join("+");
/** For aria-keyshortcuts: "Meta+Shift+K" / "Control+Shift+K". */
export const ariaKeys = (keys, mac) => keys.map(k => (ARIA[k] ? ARIA[k][mac ? 0 : 1] : k)).join("+");

const MODIFIERS = new Set(["Shift", "Control", "Meta", "Alt", "AltGraph", "OS", "Hyper", "Super", "CapsLock", "Fn"]);

/** The key pressed, as written in KEYS: a capital letter for a letter key, "/" for the slash key, else e.key
 *  ("Enter", "?" …). Option on a Mac turns e.key into another character (Option + Shift + D gives "Î"), so a
 *  letter that is not a plain one is read from the key's place (e.code) instead. */
export function keyOf(e) {
  const k = typeof e.key === "string" ? e.key : "";
  if (/^[a-z]$/i.test(k)) return k.toUpperCase();
  const m = /^Key([A-Z])$/.exec(e.code || "");
  if (m) return m[1];
  if (k === "/" || (e.code === "Slash" && !e.shiftKey && k !== "?")) return "/";
  return k;
}

const WITH_MOD = {
  "/": "help", "shift+/": "help", S: "save", "shift+S": "saveFile", O: "open", E: "settings", Enter: "distribute", "shift+P": "preview",
  J: "next", K: "prev", "shift+Enter": "add", "shift+K": "moveUp", "shift+J": "moveDown", "shift+D": "copy", I: "chord",
  Z: "undo", "shift+Z": "redo",
};

/**
 * A keydown → the name of its action, or "" (nothing: the browser and the page go on as usual).
 *   mac      ⌘ is the modifier (else Ctrl)
 *   typing   the focus is in a text box: ? is typed there, and a chord's second key needs ⌘/Ctrl held
 *   chordAt  when ⌘/Ctrl + I was pressed (0: not waiting for a second key); now: the time of this key
 * Names: the keys of KEYS, "add:text" | "add:image" | "add:video" | "add:section" (and "add") after a chord, and
 * "wait" for a modifier pressed alone while a chord waits.
 */
export function actionFor(e, { mac = false, typing = false, chordAt = 0, now = Date.now() } = {}) {
  if (!e || e.isComposing || e.keyCode === 229) return "";       // the IME is converting: its keys are its own
  if (MODIFIERS.has(e.key)) return chordAt ? "wait" : "";
  const mod = mac ? !!e.metaKey && !e.ctrlKey : !!e.ctrlKey && !e.metaKey;
  const other = mac ? !!e.ctrlKey : !!e.metaKey;                  // Ctrl on a Mac, the Windows key elsewhere
  const shift = !!e.shiftKey, alt = !!e.altKey, k = keyOf(e);
  if (chordAt && now - chordAt < CHORD_MS && !shift && !alt && !other && (mod || !typing) && Object.hasOwn(CHORD, k)) {
    return CHORD[k] ? "add:" + CHORD[k] : "add";
  }
  if (other) return "";
  const combo = (shift ? "shift+" : "") + k;
  if (mod && !alt && !mac && combo === "Y") return "redo";       // as Windows programs have it (⌘ + Y is the browser's)
  if (mod && !alt) return Object.hasOwn(WITH_MOD, combo) ? WITH_MOD[combo] : "";
  if (alt && shift && !mod && k === "D") return "remove";
  // ? outside text boxes: the key that types it, or Shift with the slash key (as the thesis check pages read it;
  // keyboards where / needs Shift, such as German ones, then open the list with / too)
  if (!mod && !alt && !typing && (k === "?" || (shift && k === "/"))) return "help";
  return "";
}

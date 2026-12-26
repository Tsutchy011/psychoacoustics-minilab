// Parts that the teacher's pages share (授業・マイ教材, the catalogue, the bar above a material): icons, menus that
// grow out of their button, and sheets (small dialogs). Plain DOM; the words come from the caller. Styles:
// css/workspace.css; how they move: css/feel.css.

import { el } from "./util.js";
import { plain } from "./wrap-ja.js";

// ---------------------------------------------------------------- icons

const DRAWN = {
  pack: '<path d="M10 3l7 3.6-7 3.6-7-3.6z"/><path d="M3 10.2l7 3.6 7-3.6"/><path d="M3 13.8l7 3.6 7-3.6"/>',
  survey: '<rect x="3.5" y="2.8" width="13" height="14.4" rx="2"/><path d="M7 7h.01M7 10h.01M7 13h.01M9.6 7h4M9.6 10h4M9.6 13h4"/>',
  exp: '<path d="M2 10h2.2l1.6-5 2.6 11 2.6-13 2.4 10 1.5-3H18"/>',
  chev: '<path d="M7.5 5l5 5-5 5"/>',
  more: '<path d="M4.5 10h.01M10 10h.01M15.5 10h.01"/>',
  find: '<circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4.5 4.5"/>',
};
/** One of the icons above, as an svg (decoration: the words stand beside it, or in the button's label). */
export function icon(name, cls = "") {
  const box = document.createElement("template");
  box.innerHTML = `<svg class="ic ic-${name}${cls ? " " + cls : ""}" viewBox="0 0 20 20" aria-hidden="true">${DRAWN[name]}</svg>`;
  return box.content.firstChild;
}

// ---------------------------------------------------------------- menus

let shown = null;                         // the open menu: { btn, node }
const GAP = 6, EDGE = 8;                  // px from the button and from the window's edge
export const OUT_MS = 260;                // the way out of what closes (css/feel.css); then it leaves the page
/** What fills the window grows out of the thing that was pressed (--from in css/feel.css), and goes back there. */
export function growFrom(node, from) {
  const b = from && from.getBoundingClientRect();
  if (b && b.width) node.style.setProperty("--from", `${Math.round(b.left + b.width / 2)}px ${Math.round(b.top + b.height / 2)}px`);
  else node.style.removeProperty("--from");
}

// Safari takes a <dialog> away the moment it closes: there the closed one is shown again while it goes (.out in
// css/feel.css). It is closed for good all the same: the page behind takes presses and has the focus back.
if (window.CSS && !CSS.supports("overlay", "auto")) new MutationObserver(list => {
  for (const { target: d } of list) {
    if (d.nodeName !== "DIALOG") continue;
    d.classList.toggle("out", !d.open);
    if (!d.open) setTimeout(() => { if (!d.open) d.classList.remove("out"); }, OUT_MS);
  }
}).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open"] });

/** Close the open menu. focus: give the focus back to its button. */
export function closeMenu(focus = false) {
  if (!shown) return;
  const { btn, node } = shown;
  shown = null;
  btn.setAttribute("aria-expanded", "false");
  node.classList.remove("open");
  node.inert = true;
  setTimeout(() => node.remove(), OUT_MS);
  if (focus && btn.isConnected) btn.focus({ preventScroll: true });
}

/** Under the button when there is room, else over it, on the side where it fits. It scrolls with the page, and grows
 *  from the corner that touches the button. */
function put(node, btn) {
  const b = btn.getBoundingClientRect(), w = node.offsetWidth, h = node.offsetHeight, wide = document.documentElement.clientWidth;
  const right = b.right - w >= EDGE && (b.left + b.right) / 2 > wide / 2 || b.left + w > wide - EDGE;
  const x = Math.max(EDGE, Math.min(right ? b.right - w : b.left, wide - EDGE - w));
  const under = b.bottom + GAP + h <= innerHeight - EDGE || b.top - GAP - h < EDGE;
  node.style.left = `${x + scrollX}px`;
  node.style.top = `${(under ? b.bottom + GAP : b.top - GAP - h) + scrollY}px`;
  node.style.transformOrigin = `${right ? "right" : "left"} ${under ? "top" : "bottom"}`;
}

const rowsOf = node => [...node.querySelectorAll('[role^="menuitem"]')];

function openMenu(btn, items, byKey) {
  closeMenu();
  const list = items.filter(Boolean), rich = list.some(i => i.note);
  const node = el("div", { class: "menu" + (rich ? "" : " small"), role: "menu", tabindex: "-1", "aria-label": btn.getAttribute("aria-label") || plain(btn.textContent) },
    list.map(i => {
      if (i.line) return el("div", { class: "menu-line", role: "separator" });
      const kids = [i.icon ? icon(i.icon) : null, el("span", { class: "menu-t" }, i.label), i.note ? el("small", {}, i.note) : null];
      const attrs = { class: "menu-i" + (i.danger ? " danger" : "") + (i.quiet ? " quiet" : ""), role: i.on == null ? "menuitem" : "menuitemradio", "aria-checked": i.on == null ? null : String(!!i.on), tabindex: "-1", "data-testid": i.testid };
      const press = () => { closeMenu(!i.href); if (i.run) i.run(); };
      return i.href ? el("a", { ...attrs, href: i.href, onclick: press }, kids) : el("button", { ...attrs, type: "button", onclick: press }, kids);
    }));
  node.addEventListener("keydown", e => {
    const rows = rowsOf(node), at = rows.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? rows.length - 1 : at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to != null) { e.preventDefault(); rows[(to + rows.length) % rows.length].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    else if (e.key === "Tab") closeMenu(true);          // … and on to what follows the button
    else if (e.key === " " && document.activeElement.matches("a")) { e.preventDefault(); document.activeElement.click(); }
  });
  document.body.append(node);
  put(node, btn);
  node.getBoundingClientRect();                          // laid out small, so that it can grow
  node.classList.add("open");
  btn.setAttribute("aria-expanded", "true");
  shown = { btn, node };
  (byKey ? rowsOf(node)[0] || node : node).focus({ preventScroll: true });
}

/**
 * A button with a menu. items(): [{ label, note, icon, href | run, on, danger, quiet, testid } | { line: true } | null],
 * asked for each time it opens. (on: one of several choices, and whether it is the one that is on)
 */
export function menuButton(attrs, kids, items) {
  const btn = el("button", { type: "button", "aria-haspopup": "menu", "aria-expanded": "false", ...attrs }, kids);
  btn.addEventListener("click", e => (shown && shown.btn === btn ? closeMenu(true) : openMenu(btn, items(), e.detail === 0)));
  btn.addEventListener("keydown", e => { if (e.key === "ArrowDown" && !(shown && shown.btn === btn)) { e.preventDefault(); openMenu(btn, items(), true); } });
  return btn;
}

document.addEventListener("pointerdown", e => { if (shown && !shown.node.contains(e.target) && !shown.btn.contains(e.target)) closeMenu(); }, true);
addEventListener("resize", () => closeMenu());
addEventListener("hashchange", () => closeMenu());
addEventListener("pagehide", () => closeMenu());

// ---------------------------------------------------------------- sheets

let sheets = 0, touched = false;           // touched: the last thing done was a press, not a key
addEventListener("pointerdown", () => { touched = true; }, true);
addEventListener("keydown", () => { touched = false; }, true);
/**
 * A small dialog. fields: nodes between the heading and the buttons. acts: [{ label, kind: "primary" | "quiet" | "",
 * testid, run }]; run() may return false to keep it open. Enter presses the primary button; Esc and a press beside the
 * sheet close it. A larger one (cls) can have buttons of its own among the fields, in place of acts: then submit() is what
 * Enter does. → { node, close }
 */
export function sheet({ title, lead = "", fields = [], acts = [], testid = "", cls = "", submit = null }) {
  const id = "sheet" + ++sheets, main = acts.find(a => a.kind === "primary");
  const press = async a => { if (!a.run || (await a.run()) !== false) close(); };
  const quiet = acts.filter(a => a.kind === "quiet"), others = acts.filter(a => a.kind !== "quiet");
  const button = a => el("button", { class: "btn" + (a.kind ? " " + a.kind : ""), type: a === main ? "submit" : "button", "data-testid": a.testid, onclick: a === main ? null : () => press(a) }, a.label);
  const form = el("form", { class: "stack", novalidate: true },
    el("h2", { class: "h-sm", id }, title), lead ? el("p", { class: "hint" }, lead) : null, fields,
    acts.length ? el("div", { class: "row end sheet-acts" }, quiet.map(button), el("span", { class: "row end" }, others.map(button))) : null);
  const node = el("dialog", { class: "dlg sheet" + (cls ? " " + cls : ""), "aria-labelledby": id, "data-testid": testid, tabindex: "-1" }, form);
  const close = () => { if (typeof node.close === "function") node.close(); else node.remove(); };
  form.addEventListener("submit", e => { e.preventDefault(); if (submit) submit(); else if (main) press(main); });
  node.addEventListener("click", e => { if (e.target === node) close(); });
  node.addEventListener("close", () => setTimeout(() => node.remove(), OUT_MS));
  document.body.append(node);
  if (typeof node.showModal === "function") node.showModal(); else node.setAttribute("open", "");
  const text = node.querySelector('input[type="text"]:not([hidden])');
  if (text && document.activeElement === text) text.setSelectionRange(text.value.length, text.value.length);
  else if (touched) node.focus();                        // a list to choose from needs no caret: no ring around it yet
  return { node, close };
}

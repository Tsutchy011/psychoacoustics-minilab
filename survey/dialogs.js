// Dialogs of the survey editor (survey/edit.html): <dialog> elements opened with showModal, so the page behind
// is inert, the focus stays inside and Esc closes them. Each dialog is drawn again from its state whenever it
// changes (survey/edit-*.js), with a header (title and ×), a body that scrolls, a line for short messages and a
// footer with the actions. Closing empties it and gives the focus back to the button that opened it, unless an
// action moves it elsewhere (closeDialog(dlg, { restore: false })).

import { el } from "../js/util.js";
import { OUT_MS } from "../js/ui.js";

const X = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M6 6l8 8M14 6l-8 8"/></svg>';
const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]";

/** Draw a dialog: title (the dialog is labelled by it), the close button, body, message line and footer. */
export function frame(dlg, { title, closeLabel, body = [], foot = [], msg = null }) {
  const x = el("button", { type: "button", class: "sve-icon sve-dlg-x", "aria-label": closeLabel, title: closeLabel, "data-testid": "modal-close", onclick: () => closeDialog(dlg) });
  x.innerHTML = X;
  const kids = [
    el("header", { class: "sve-dlg-head" }, el("h2", { id: dlg.getAttribute("aria-labelledby"), class: "sve-dlg-h" }, title), x),
    el("div", { class: "sve-dlg-body" }, body),
  ];
  const line = el("p", { class: "sve-dlg-msg" + (msg && msg.error ? " err" : ""), role: msg && msg.error ? "alert" : "status", "data-testid": "modal-message" }, msg ? msg.text : "");
  line.hidden = !msg;
  kids.push(el("footer", { class: "sve-dlg-foot" }, line, el("div", { class: "sve-dlg-acts" }, foot)));
  dlg.replaceChildren(...kids);
}

// Where the focus goes back when the button that opened a dialog is gone or hidden (set by the page).
let fallback = () => null;
export const setFocusFallback = fn => { fallback = fn; };
const usable = n => !!n && n.isConnected && typeof n.focus === "function" && n !== document.body && !(n.closest && n.closest("[hidden]"));

/** Open (or keep open) and put the focus on `focus`, on the element marked data-autofocus, or on the first control.
 *  from: the button that opened it (Safari does not focus a button that is clicked, so it is passed, not read). */
export function openDialog(dlg, { focus = null, from = null } = {}) {
  if (!dlg.open) {
    dlg.inert = false;
    dlg._from = from || document.activeElement;
    if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.setAttribute("open", "");
    document.documentElement.classList.add("sve-modal-open");
  }
  focusIn(dlg, focus);
}

export function focusIn(dlg, focus = null) {
  const n = (typeof focus === "string" ? dlg.querySelector(focus) : focus)
    || dlg.querySelector("[data-autofocus]") || dlg.querySelector(".sve-dlg-body " + FOCUSABLE.split(", ").join(", .sve-dlg-body "))
    || dlg.querySelector(FOCUSABLE);
  if (n && typeof n.focus === "function") n.focus();
}

/** Close; restore: false leaves the focus to the caller (an action that opened something on the page). */
export function closeDialog(dlg, { restore = true } = {}) {
  if (!restore) dlg._from = null;
  else if (dlg._from === undefined) dlg._from = fallback();
  if (!dlg.open) return;
  if (typeof dlg.close === "function") dlg.close();
  else { dlg.removeAttribute("open"); dlg.dispatchEvent(new Event("close")); }
}

/** Once per dialog: what happens when it closes, and a click on the backdrop closes it (as Esc does). */
export function wireDialog(dlg, onClose = null) {
  dlg.addEventListener("close", () => {
    if (!document.querySelector("dialog[open]")) document.documentElement.classList.remove("sve-modal-open");
    if (onClose) onClose();
    // A closed dialog keeps nothing: no stale controls (or test ids) for people or agents to find. It goes with what
    // was in it, which nobody can reach any more.
    if (!dlg.open) dlg.inert = true;
    setTimeout(() => { if (!dlg.open) dlg.replaceChildren(); }, OUT_MS);
    const from = dlg._from;
    dlg._from = null;
    if (from === null) return;                                 // an action took the focus elsewhere
    const to = usable(from) && !(from.closest && from.closest("dialog:not([open])")) ? from : fallback();
    if (usable(to)) to.focus();
  });
  // Only a press and release both on the backdrop: selecting text in a box and letting go outside does not close.
  let down = false;
  dlg.addEventListener("pointerdown", e => { down = e.target === dlg; });
  dlg.addEventListener("click", e => {
    if (down && e.target === dlg) closeDialog(dlg);
    down = false;
  });
}

/** A short message in the dialog's own line (messages of the page sit behind the dialog). */
export function dialogSay(dlg, text, { error = false } = {}) {
  const line = dlg.querySelector(".sve-dlg-msg");
  if (!line) return;
  line.className = "sve-dlg-msg" + (error ? " err" : "");
  line.setAttribute("role", error ? "alert" : "status");
  line.textContent = "";
  line.hidden = !text;
  // A new text node (not the same text set again), so that screen readers announce a repeated message too.
  if (text) setTimeout(() => { line.textContent = text; }, 30);
}

// Small helpers shared by every page.

import { breakJa } from "./wrap-ja.js";
import { storageFor } from "./device.js";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Build an element. Text goes in as text, never as HTML. */
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}

/** Fill a node with these parts, leaving out the empty ones (replaceChildren alone writes null as the word "null"). */
export function put(node, ...kids) {
  node.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
  return node;
}

/** A text to read on the page and to copy from it, into a node: Japanese lines break between phrases only, and what
 *  someone selects and copies by hand comes without the marks for that (copyText below leaves them out as well). */
export function copyable(node, text) {
  node.textContent = breakJa(text);
  node.oncopy = e => {
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/plain", toPaste(getSelection()));
    e.preventDefault();
  };
  return node;
}

/** Text for the clipboard: without the marks for line breaks (js/wrap-ja.js), and with ordinary spaces. */
const toPaste = s => String(s).replace(/[\u200b\u2060]/g, "").replace(/\u00a0/g, " ");

/** Read a parameter from ?query, then from #hash (key=value pairs). */
export function param(name) {
  const q = new URLSearchParams(location.search);
  if (q.has(name)) return q.get(name);
  const h = location.hash.replace(/^#/, "");
  if (h.includes("=")) {
    const p = new URLSearchParams(h);
    if (p.has(name)) return p.get(name);
  }
  return null;
}

/** Values in the browser's storage (js/device.js says in which), without throwing (private windows, blocked storage). */
const mem = new Map();
export const store = {
  get(key, fallback = null) {
    if (mem.has(key)) return mem.get(key);                 // the browser did not take the last one
    try {
      const s = storageFor(key).getItem(key);
      return s == null ? fallback : JSON.parse(s);
    } catch {
      return fallback;
    }
  },
  /** false: the browser did not take it (full, or blocked); it is kept until the page is closed. */
  set(key, value) {
    try { storageFor(key).setItem(key, JSON.stringify(value)); mem.delete(key); return true; } catch { mem.set(key, value); return false; }
  },
  del(key) {
    try { storageFor(key).removeItem(key); } catch { /* ignore */ }
    mem.delete(key);
  },
};

/** Random URL-safe id (base64url of n random bytes). */
export function randomId(bytes = 12) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Copy text inside a click handler. Returns true when it worked.
 *  Embedded pages may block the clipboard API, so an old-style copy is tried as well. */
export async function copyText(text) {
  text = toPaste(text);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* try the old way */ }
  try {
    const ta = el("textarea", { readonly: true, "aria-hidden": "true", style: "position:fixed; top:0; left:-9999px; opacity:0;" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return !!ok;
  } catch {
    return false;
  }
}

/** Select the text of an element so the user can copy it by hand. */
export function selectText(node) {
  const r = document.createRange();
  r.selectNodeContents(node);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

let toastTimer = 0;
/** A short message at the bottom of the screen. act: { label, run, testid }, a button beside it (元に戻す); the message
 *  then waits as long as the pointer or the focus is on it. */
export function toast(msg, ms = 0, act = null) {
  let t = $(".toast");
  if (!t) {
    t = el("div", { class: "toast", role: "status", "aria-live": "polite" });
    document.body.append(t);
  }
  const hide = () => { t.hidden = true; };
  const wait = () => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (act && t.matches(":hover, :focus-within") ? wait() : hide()), ms || (act ? 8000 : 2600));
  };
  t.classList.toggle("has-act", !!act);
  if (act) put(t, el("span", {}, msg), el("button", { class: "toast-act", type: "button", "data-testid": act.testid, onclick: () => { hide(); act.run(); } }, act.label));
  else t.textContent = msg;
  t.hidden = false;
  wait();
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Save a Blob as a file (works on normal sites; some embedded viewers block it). */
export function saveBlob(blob, name) {
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const pad2 = n => String(n).padStart(2, "0");

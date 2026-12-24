// Languages: Japanese and English.
// Order of choice: ?lang= → a language chosen earlier (localStorage) → the browser's language.
// HTML holds only data-i18n="key" (text), data-i18n-html="key" (b, i, sub, sup, br only)
// and data-i18n-attr="placeholder:key; aria-label:key".

import ja from "../locales/ja.js";
import en from "../locales/en.js";
import { $$, store, param } from "./util.js";
import { breakJa, plain, startGlue } from "./wrap-ja.js";

export { plain };

export const LANGS = ["ja", "en"];
const KEY = "pc.lang";
const dicts = { ja: { ...ja }, en: { ...en } };

function initial() {
  const q = param("lang");
  if (LANGS.includes(q)) return q;
  const s = store.get(KEY);
  if (LANGS.includes(s)) return s;
  return (navigator.language || "").toLowerCase().startsWith("ja") ? "ja" : "en";
}

let cur = initial();
document.documentElement.lang = cur;
// Safari and iPhone browsers: keep bracketed words and punctuation on one line (js/wrap-ja.js).
try { startGlue(); } catch { /* no layout here (tests): nothing to glue */ }

export const lang = () => cur;
/** True when the person picked a language on this site (not just the browser default). */
export const chosen = () => LANGS.includes(param("lang")) || LANGS.includes(store.get(KEY));

/** Add words (for one experiment, under a prefix such as "magnitude."). */
export function add(l, dict, prefix = "") {
  for (const [k, v] of Object.entries(dict)) dicts[l][prefix + k] = v;
}

const warned = new Set();
/** Look up a key and fill {name} slots. Missing keys fall back to Japanese, then to the key. */
export function t(key, vars) {
  return tIn(cur, key, vars);
}

/** The same as t(), in a given language (for text made for students, such as the notice for Moodle). */
export function tIn(l, key, vars) {
  if (!key) return "";
  if (!LANGS.includes(l)) l = cur;
  let s = dicts[l][key], ja = l === "ja";
  if (s == null) {
    s = dicts.ja[key];
    ja = true;
    if (!warned.has(key) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      warned.add(key);
      console.warn(`[i18n] missing ${l}: ${key}`);
    }
  }
  if (s == null) return key;
  if (typeof s === "function") s = s(vars || {});
  else if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
  // Japanese: line breaks only between phrases (js/wrap-ja.js; CSS word-break: keep-all)
  return ja ? breakJa(s) : s;
}

/** A t() that looks under a prefix first (for one experiment's words). */
export const scoped = prefix => (key, vars) => {
  const k = prefix + key;
  return dicts[cur][k] != null || dicts.ja[k] != null ? t(k, vars) : t(key, vars);
};

const ALLOWED = /^<\/?(b|i|sub|sup|br)\s*\/?>$/i;
/** Our own strings may carry a few inline tags; everything else is escaped. */
export function richText(s) {
  return String(s)
    .split(/(<[^>]+>)/g)
    .map(part => (ALLOWED.test(part) ? part : part.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")))
    .join("");
}

export function apply(root = document) {
  for (const e of $$("[data-i18n]", root)) e.textContent = t(e.dataset.i18n);
  for (const e of $$("[data-i18n-html]", root)) e.innerHTML = richText(t(e.dataset.i18nHtml));
  for (const e of $$("[data-i18n-attr]", root)) {
    for (const pair of e.dataset.i18nAttr.split(";")) {
      const [attr, key] = pair.split(":").map(s => s && s.trim());
      if (attr && key) e.setAttribute(attr, plain(t(key)));
    }
  }
  for (const b of $$("[data-lang-btn]", root)) b.setAttribute("aria-pressed", String(b.dataset.langBtn === cur));
}

/** Switch language without reloading. Pages redraw on the "langchange" event. */
export function setLang(l, { remember = true } = {}) {
  if (!LANGS.includes(l)) return;
  cur = l;
  document.documentElement.lang = l;
  if (remember) store.set(KEY, l);
  apply();
  dispatchEvent(new CustomEvent("langchange", { detail: l }));
}

/** Wire every [data-lang-btn] button on the page. */
export function initLangButtons(root = document) {
  for (const b of $$("[data-lang-btn]", root)) b.addEventListener("click", () => setLang(b.dataset.langBtn));
  apply(root);
  // iPhones show a pressed look (:active in css/base.css) only on pages that listen for touches.
  if (root === document) document.addEventListener("touchstart", () => {}, { passive: true });
}

export function fmtDate(ms, opts = { month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat(cur === "ja" ? "ja-JP" : "en-GB", opts).format(new Date(ms));
}
export function fmtTime(ms) {
  return new Intl.DateTimeFormat(cur === "ja" ? "ja-JP" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
}

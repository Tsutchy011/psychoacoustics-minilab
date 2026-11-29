// Light or dark. Light is the default on every device, because it reads best on classroom projectors and in
// bright rooms. A button in the header of the top, share and privacy pages switches to dark; the choice is kept
// in this browser. Every page applies a kept choice before it is drawn, with a one-line script in its <head>:
//   <script>try{if(localStorage.getItem("pc.theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}</script>
// Pages that draw charts listen for "themechange" to draw them again in the new colours.

import { t, plain } from "./i18n.js";

const KEY = "pc.theme";
const root = document.documentElement;

export const theme = () => (root.dataset.theme === "dark" ? "dark" : "light");

export function setTheme(v) {
  const next = v === "dark" ? "dark" : "light";
  if (next === "dark") root.dataset.theme = "dark";
  else delete root.dataset.theme;
  try { localStorage.setItem(KEY, next); } catch { /* private browsing: this page only */ }
  dispatchEvent(new CustomEvent("themechange", { detail: next }));
}

const MOON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15.6 12.4A6.6 6.6 0 0 1 7.6 4.4a6.6 6.6 0 1 0 8 8z"/></svg>';
const SUN = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.5"/>'
  + '<path d="M10 1.9v2M10 16.1v2M1.9 10h2M16.1 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4"/></svg>';

/** The header button: a moon while light (press for dark), a sun while dark (press for light). */
export function initThemeButton(btn) {
  if (!btn) return;
  const paint = () => {
    const dark = theme() === "dark";
    btn.innerHTML = dark ? SUN : MOON;
    const label = plain(t("theme.dark"));
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.setAttribute("aria-pressed", String(dark));
  };
  btn.addEventListener("click", () => { setTheme(theme() === "dark" ? "light" : "dark"); paint(); });
  addEventListener("langchange", paint);
  paint();
}

// Text in SVG pictures that are drawn without a page to measure on (js/charts.js, js/report.js,
// js/survey/analysis-chart.js): about how wide it is, and where its lines may break (Japanese between phrases only, as
// on the pages: js/wrap-ja.js).
// No DOM code.

import { breakJa, plain, ZW } from "./wrap-ja.js";

export const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const charWidth = c => (c.charCodeAt(0) < 0x7f || c === "\u00a0" ? 0.58 : 1);
/** About how wide a text is (px): a Japanese character is as wide as the font size; Latin ones are counted a little wide. */
export const widthOf = (s, size) => [...plain(String(s))].reduce((a, c) => a + charWidth(c), 0) * size;

/** The pieces of a text that stay whole: a line ends between phrases or at a space, but not between a number and its unit
 *  or what it stands for (7：とてもよく). */
const pieces = s => breakJa(plain(String(s))).replace(/\u2060/g, "").replace(/ /g, " " + ZW).split(ZW).filter(Boolean).reduce((out, p) => {
  const last = out[out.length - 1];
  if (last && ((/\d $/.test(last) && !/^\d/.test(p)) || /^\d+：$/.test(last))) out[out.length - 1] += p;
  else out.push(p);
  return out;
}, []);
export const longest = (s, size) => Math.max(0, ...pieces(s).map(p => widthOf(p.trim(), size)));

/** A text in lines of at most `max` px; what has no room ends in "…". */
export function linesOf(s, max, size, most = 3) {
  const cutTo = x => {
    if (widthOf(x, size) <= max) return x;
    const cs = [...x];
    while (cs.length > 1 && widthOf(cs.join("") + "…", size) > max) cs.pop();
    return cs.join("").trimEnd() + "…";
  };
  const out = [];
  for (const p of pieces(s)) {
    const last = out[out.length - 1];
    if (last != null && widthOf((last + p).trim(), size) <= max) out[out.length - 1] = last + p;
    else out.push(p);
  }
  if (out.length > most) out.splice(most - 1, out.length, out.slice(most - 1).join(""));
  return out.map(x => cutTo(x.trim()));
}

/** One line of text as an SVG element. */
export const text = (x, y, s, { size = 12, fill, anchor = "middle", bold = false, extra = "" }) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}"${bold ? ' font-weight="700"' : ""}${extra}>${esc(plain(String(s)))}</text>`;

// Text in SVG pictures that are drawn without a page to measure on (js/charts.js, js/report.js,
// js/survey/analysis-chart.js, js/survey/figure-chart.js): about how wide it is, and where its lines may break (Japanese
// between phrases only, as on the pages: js/wrap-ja.js; within a phrase, between its words, where a line is too narrow).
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

// ---- A phrase that is wider than a line: between its words, where that reads best
const segmenter = typeof Intl === "object" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
const LEANS = /^(?:[ぁ-ゟ]|ます|まし|ませ|ましょ|です|でし|たい|ない|なかっ|れる|られ|せる|させ|から|まで|より|ので|のに|けど|だけ|ほど|など)$/;      // particles and endings, which lean on the word before them
const HELPS = /^(?:い|いる|いた|くださ|ください|おき|しまっ|しまう)$/;                                  // after て: 理解して｜いましたか
const EASY = /^(?:やす|にく|づら)[いかくさ]/, EASY_AT = /(?=(?:やす|にく|づら)[いかくさ])/;              // 分かり｜やすい, 取り｜にくい
const SHUT = /^[\s\p{Pe}\p{Pf}\p{Po}っゃゅょぁぃぅぇぉッャュョァィゥェォー％]/u, OPENS = /[\p{Ps}\p{Pi}]$/u;
/** How badly a line would break between these two words (Infinity: never). */
const cost = (a, b) => (SHUT.test(b) || OPENS.test(a) ? Infinity : EASY.test(b) || (/[てで]$/.test(a) && HELPS.test(b)) ? 1 : LEANS.test(b) ? 8 : /^[ぁ-ゟ]+$/.test(b) ? 2 : 0);
/** The phrase in as few lines of at most `max` px as it takes: the best places, then lines of about the same width. */
function finer(p, max, size) {
  const ws = segmenter ? p.split(EASY_AT).flatMap(x => (EASY.test(x) ? [x] : [...segmenter.segment(x)].map(y => y.segment))) : [p], n = ws.length;
  const best = [{ lines: 0, cost: 0, cuts: [] }];                      // the best way to set the first i words
  for (let i = 1; i <= n; i++) {
    for (let j = i - 1; j >= 0; j--) {
      const w = widthOf(ws.slice(j, i).join("").trim(), size), from = best[j];
      if (w > max && j < i - 1) break;
      const c = j ? cost(ws[j - 1], ws[j]) : 0;
      if (!from || c === Infinity) continue;
      const x = { lines: from.lines + 1, cost: from.cost + c + ((max - w) / max) ** 2 + (w > max ? 100 : 0), cuts: [...from.cuts, j] };
      if (!best[i] || x.cost + 3 * x.lines < best[i].cost + 3 * best[i].lines) best[i] = x;
    }
  }
  return best[n] ? best[n].cuts.map((c, k, all) => ws.slice(c, all[k + 1] ?? n).join("")) : [p];
}

/** A text in lines of at most `max` px; what has no room ends in "…". */
export function linesOf(s, max, size, most = 3) {
  const cutTo = x => {
    if (widthOf(x, size) <= max) return x;
    const cs = [...x];
    while (cs.length > 1 && widthOf(cs.join("") + "…", size) > max) cs.pop();
    return cs.join("").trimEnd() + "…";
  };
  const out = [];
  for (const p of pieces(s).flatMap(x => (widthOf(x.trim(), size) > max ? finer(x, max, size) : [x]))) {
    const last = out[out.length - 1];
    if (last != null && widthOf((last + p).trim(), size) <= max) out[out.length - 1] = last + p;
    else out.push(p);
  }
  if (out.length > most) out.splice(most - 1, out.length, out.slice(most - 1).join(""));
  return out.map(x => cutTo(x.trim()));
}

/** A small ♪ of this height, drawn as a shape (not every font has one): before what was played. */
export const noteMark = (x, y, size, fill) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(size / 14.8).toFixed(3)})" fill="${fill}"><ellipse cx="3.6" cy="12.2" rx="3.4" ry="2.6" transform="rotate(-18 3.6 12.2)"/><path d="M6.1 1h1.5v11.2H6.1z"/><path d="M7.6 1c.3 2.6 4.2 3.2 3.4 7-.5-2-2-2.7-3.4-2.9z"/></g>`;

/** One line of text as an SVG element. */
export const text = (x, y, s, { size = 12, fill, anchor = "middle", bold = false, extra = "" }) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}"${bold ? ' font-weight="700"' : ""}${extra}>${esc(plain(String(s)))}</text>`;

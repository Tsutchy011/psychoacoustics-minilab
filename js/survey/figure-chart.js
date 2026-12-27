// 統計の図 as SVG strings: the numbers come from figureOf() (js/survey/figure.js), the texts from figWords()
// (js/survey/figure-text.js). A sheet holds the title, whose answers they are, the legend, the plot with the names of
// its axes, and how to read it. The page, the picture to save and the small pictures to choose from are drawn by the
// same functions.
//   figSvg(result, def, { width, pal, words, small, aspect, same, foot }) → "<svg …>"
//     small: only the marks, without a word (js/survey/figure-card.js uses it to choose a figure from)
//     aspect: height / width to fill, instead of the teacher's own ratio (大きく表示)
//     same: { top, names, values }, for bars that stand next to other figures with the same answers: the highest value of all
//     of them, and the width of the longest name and value, so that equal bars are equally long (js/survey/section-report.js)
//     foot: at least this much room under the plot, so that nothing moves when more is written there later
//     words.made: a line that says that the numbers are made up, which every such figure carries
//     words.played: what was played, [line], under the figure with a small ♪ (in pictures to save: the page has it as text)
//   footHeight(result, def, { width, words, … }) → the room that the lines under the plot take
//   cloudSvg(words, { width, pal, tip }) → a word cloud alone
// A mark that says more under the pointer has it in data-tip.
// No DOM code.

import { FONT, esc, LIGHT } from "../charts.js";
import { plain } from "../wrap-ja.js";
import { widthOf, longest, linesOf, text, noteMark } from "../svg-text.js";
import { SERIES, classesOf, showsDots } from "./figure.js";
import { shapeOf } from "./figure-stats.js";
import { nice, ticksOf, spread, mostAlike } from "./analysis-chart.js";

const F = { title: 17, sub: 12.5, axis: 13, value: 13, tick: 12, small: 11, played: 14 };
const PAD = 12;
/** How large the words are, against the sheet: for a page, for slides, for the back row of a large room. */
export const SCALE = { m: 1, l: 1.3, xl: 1.65 };
const SHAPE = { "16:9": 9 / 16, "4:3": 3 / 4, "1:1": 1 };
const CLOCK = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720];

const sum = list => list.reduce((a, b) => a + b, 0);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const n1 = v => (Math.round(v * 10) / 10).toString();

// ---------------------------------------------------------------- colours

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), bent = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const luminance = hex => { const [r, g, b] = rgb(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Hue (in radians) and chroma of a colour (OKLab). */
function hueOf(hex) {
  const [r, g, b] = rgb(hex).map(linear), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const p = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, q = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [Math.atan2(q, p), Math.hypot(p, q)];
}
/** The colour of this lightness and hue, with at most this chroma, as far as a screen can show it. */
function colour(L, C, h) {
  for (let c = C; ; c *= 0.95) {
    const a = c * Math.cos(h), b = c * Math.sin(h), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c < 0.002 || v.every(x => x > -0.001 && x < 1.001)) return "#" + v.map(x => Math.round(255 * bent(Math.max(0, Math.min(1, x)))).toString(16).padStart(2, "0")).join("");
  }
}
const isDark = pal => luminance(pal.chartBg) < 0.2;
/** n steps of one hue from faint to strong (answers that stand in an order). */
function ramp(hue, n, pal, [from, to] = isDark(pal) ? [0.46, 0.86] : [0.76, 0.37]) {
  const [h, C] = hueOf(hue);
  return range(n, i => { const t = n > 1 ? i / (n - 1) : 0.55; return colour(from + (to - from) * t, C * (C < 0.03 ? 1 : 0.72 + 0.28 * Math.sin(Math.PI * Math.min(1, 0.15 + t))), h); });
}
const grey = pal => (isDark(pal) ? "#9AA5B5" : "#5A6474");
const INK = "#10151D", PAPER = "#FFFFFF";
/** The colour of words on a fill. */
const over = fill => (contrast(fill, INK) > contrast(fill, PAPER) * 1.15 ? INK : PAPER);

/** The colours of a figure: they follow the answer or the group, not its place. */
function coloursOf(R, def, pal) {
  const mono = def.color === "mono", own = def.color && !mono, main = mono ? grey(pal) : pal.cats[own ? Number(def.color) - 1 : 0];
  const calm = isDark(pal) ? "#46536A" : "#C3CCD8";
  // What the teacher picked out keeps its colour, the rest turns grey: among the answers, the groups, the questions
  const among = list => { const on = def.mark.filter(k => list.includes(k)); return key => !on.length || on.includes(key); };
  const lit = among((R.cats || []).map(c => c.key)), litGroup = among(R.group ? R.group.levels.map(l => l.key) : []), litPlace = among([...R.all.map(v => v.id), ...(R.xs || []).map(x => x.key)]);
  const series = (c, n, ordered) => (mono || own || ordered || n > SERIES ? ramp(main, Math.max(n, 2), pal)[Math.min(c, Math.max(n, 2) - 1)] : pal.cats[c % SERIES]);
  const gv = R.group ? R.group.v : null, levels = R.group ? Math.max(...R.group.levels.map(l => l.c)) + 1 : 1;
  return {
    main, calm, lit, litPlace, mono,
    /** One of the answers, where all of them stand in one bar or ring. */
    answers(cats) {
      const v = R.vars[0], all = v.opts.filter(o => !o.other).length;
      if (v.type !== "ord" || !v.pts) return cats.map(c => (!lit(c.key) ? calm : c.other ? pal.dot : series(c.c, all, false)));
      const pts = [...new Set(v.pts)].sort((a, b) => a - b), at = c => pts.indexOf(c.pt), mid = (pts.length - 1) / 2;
      const two = !mono && !own && (R.kind === "likert" || v.two), steps = two ? sides(pts.length, pal) : ramp(main, pts.length, pal);
      return cats.map(c => (!lit(c.key) ? calm : c.other || c.pt == null ? pal.dot : steps[at(c)] || steps[Math.round(mid)]));
    },
    group: l => (!R.group ? main : !litGroup(l.key) ? calm : l.other ? pal.dot : series(l.c, levels, gv.type === "ord" || !!R.group.cut)),
    variable: (key, i) => (!litPlace(key) ? calm : series(i, R.all.length, false)),
  };
}
/** From one side to the other through grey: orange for less, blue for more. */
function sides(n, pal) {
  const dark = isDark(pal), half = Math.floor(n / 2), [strong, weak] = dark ? [0.76, 0.5] : [0.5, 0.765], arm = hue => ramp(hue, half, pal, half > 1 ? [weak, strong] : [dark ? 0.66 : 0.62, dark ? 0.66 : 0.62]);
  const mid = n % 2 ? [dark ? "#4B586C" : "#C6CFDB"] : [];
  return [...arm(pal.cats[1]).reverse(), ...mid, ...arm(pal.cats[0])];
}

// ---------------------------------------------------------------- the sheet

const line = (x1, y1, x2, y2, stroke, w = 1, more = "") => `<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}" stroke="${stroke}" stroke-width="${w}"${more}/>`;
const rect = (x, y, w, h, fill, more = "") => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(0, w))}" height="${n1(Math.max(0, h))}" fill="${fill}"${more}/>`;
const dot = (x, y, r, fill, more = "") => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r.toFixed(2)}" fill="${fill}"${more}/>`;
const tipped = (g, tip, html) => (g.small || !tip ? html : `<g data-tip="${esc(plain(tip))}">${html}</g>`);
const HIT = ' fill-opacity="0"';
/** A bar from its baseline: its far end is rounded. */
function bar(x, y, w, h, way, fill, more = "") {
  const r = Math.min(4, (way === "h" ? h : w) / 2, way === "h" ? w : h);
  if (!(w > 0.2 && h > 0.2)) return "";
  const p = way === "h" ? `M${n1(x)} ${n1(y)}h${n1(w - r)}q${n1(r)} 0 ${n1(r)} ${n1(r)}v${n1(h - 2 * r)}q0 ${n1(r)} ${n1(-r)} ${n1(r)}h${n1(r - w)}z`
    : `M${n1(x)} ${n1(y + h)}v${n1(r - h)}q0 ${n1(-r)} ${n1(r)} ${n1(-r)}h${n1(w - 2 * r)}q${n1(r)} 0 ${n1(r)} ${n1(r)}v${n1(h - r)}z`;
  return `<path d="${p}" fill="${fill}"${more}/>`;
}
const ring = (pal, w = 2) => ` stroke="${pal.chartBg}" stroke-width="${w}"`;

/** How wide a figure has to be (px, with letters of its own size) for its names to be read. */
export const roomFor = (R, def, words) => (R.kind && R.people ? Math.ceil(needed({ R, def, words })) * (SCALE[def.size] || 1) : 0);

/** What a sheet is drawn from: its width in its own units, its colours. */
function sheetFor(R, def, { width = 720, pal = LIGHT, words = {}, small = false, same = {} }) {
  const k = small ? 1 : SCALE[def.size] || 1, has = !!R.kind && R.people > 0;
  const g = { R, def, pal, words, small, same, k, has, c: coloursOf(R, def, pal), W: Math.max(small ? 60 : 280, Math.round(width / k)) };
  if (!small && has) g.W = Math.max(g.W, Math.min(1200, Math.ceil(needed(g))));
  return g;
}
export const footHeight = (R, def, opts = {}) => footOf(sheetFor(R, def, opts)).h;
export function figSvg(R, def, { aspect: fill = 0, foot: least = 0, ...opts } = {}) {
  const g = sheetFor(R, def, opts), { k, has, pal, small } = g;
  const head = headOf(g), foot = footOf(g), aspect = fill || SHAPE[def.ratio], under = Math.max(foot.h, least);
  const want = small ? Math.round(g.W * 0.56) : aspect ? Math.max(120, g.W * aspect - head.h - under) : 0;
  const plot = has ? DRAW[R.kind](g, want) : nothing(g, want), h = Math.max(plot.h, want), H = Math.ceil(head.h + h + under);
  return `<svg viewBox="0 0 ${g.W} ${H}" width="${Math.round(g.W * k)}" height="${Math.round(H * k)}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" role="img">`
    + `${small ? "" : rect(0, 0, g.W, H, pal.chartBg)}${head.html}<g transform="translate(0 ${n1(head.h + (h - plot.h) / 2)})">${plot.html}</g>${foot.html(H)}</svg>`;
}

function headOf(g) {
  if (g.small) return { h: 0, html: "" };
  const { W, pal, words, def } = g, out = [];
  let y = 8;
  if (def.parts.title && words.title) {
    y += 4;
    for (const l of linesOf(words.title, W - 2 * PAD, F.title, 4)) { y += 23; out.push(text(PAD, y - 5, l, { size: F.title, fill: pal.ink, anchor: "start", bold: true })); }
    for (const s of words.sub || []) for (const l of linesOf(s, W - 2 * PAD, F.sub, 3)) { y += 18; out.push(text(PAD, y - 4, l, { size: F.sub, fill: pal.muted, anchor: "start" })); }
    y += 6;
  }
  if (words.made) { y += 18; out.push(text(PAD, y - 4, words.made, { size: F.sub, fill: pal.accent, anchor: "start", bold: true })); y += 5; }
  const items = LEGEND[g.R.kind] && g.R.people ? LEGEND[g.R.kind](g).filter(Boolean) : [];
  if (items.length > 1) {
    let x = PAD;
    y += 4;
    const place = (w, html) => { if (x + w > W - PAD + 8 && x > PAD) { x = PAD; y += 21; } out.push(html(x, y + 14)); x += w; };
    if (words.legend) for (const l of linesOf(words.legend, W - 2 * PAD, F.tick, 2)) { y += 16; out.push(text(PAD, y - 2, l, { fill: pal.muted, anchor: "start" })); }
    for (const it of items) {
      const [label] = linesOf(it.label, W - 2 * PAD - 26, F.axis, 1);
      place(23 + widthOf(label, F.axis) + 16, (px, py) => (it.mark ? it.mark(px, py) : rect(px, py - 11, 13, 13, it.color, ' rx="2.5"')) + text(px + 19, py, label, { size: F.axis, fill: pal.ink, anchor: "start" }));
    }
    y += 26;
  }
  return { h: y + 2, html: out.join("") };
}

function footOf(g) {
  if (g.small) return { h: 0, html: () => "" };
  const { W, pal, words, def } = g, notes = def.parts.note && words.note ? linesOf(words.note, W - 2 * PAD, F.tick, 5) : [];
  const played = (def.parts.stimulus && words.played ? words.played : []).flatMap(p => String(p).split("\n").flatMap(l => linesOf(l, W - 2 * PAD - 20, F.played, 99)).filter(Boolean).map((l, i) => ({ l, first: !i })));
  const h1 = notes.length ? 8 + notes.length * 17 + 6 : 8, h2 = played.length ? 8 + played.length * 21 : 0;
  return { h: h1 + h2, html: H => played.map(({ l, first }, i) => { const y = H - h1 - h2 + 8 + i * 21; return (first ? noteMark(PAD + 3, y + 2, F.played, pal.accent) : "") + text(PAD + 20, y + F.played, l, { size: F.played, fill: pal.ink, anchor: "start" }); }).join("")
    + notes.map((l, i) => text(PAD, H - 10 - (notes.length - 1 - i) * 17, l, { fill: pal.muted, anchor: "start" })).join("") };
}

function nothing(g, want) {
  const { W, pal, words, small } = g, h = want || 180;
  if (small) return { h, html: rect(10, 10, W - 20, h - 20, pal.grid, ' fill-opacity=".5" rx="6"') };
  const ls = linesOf(words.none || "", W - 60, F.axis, 4);
  return { h, html: rect(PAD, 4, W - 2 * PAD, h - 8, pal.grid, ' fill-opacity=".45" rx="8"') + ls.map((l, i) => text(W / 2, h / 2 + 5 + (i - (ls.length - 1) / 2) * 20, l, { size: F.axis, fill: pal.muted })).join("") };
}

// ---------------------------------------------------------------- axes

/** The ends and marks of an axis for these values: { lo, hi, ticks }. */
function axisOf(axis, values, { px = 400, gap = 46, zero = false } = {}) {
  const most = Math.max(2, Math.floor(px / gap));
  let lo = Math.min(...values), hi = Math.max(...values);
  if (axis.scale) {
    const [a, b] = axis.scale, step = b - a <= Math.max(most, 6) ? 1 : nice(b - a, Math.min(most, 10));
    return { lo: Math.min(a, lo), hi: Math.max(b, hi), ticks: ticksOf(a, b, Math.max(1, step)) };
  }
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (hi - lo < 1e-9) { if (!zero || !lo) lo -= zero ? 0 : 1; hi += 1; }
  const span = hi - lo, step = axis.unit ? CLOCK.find(s => span / s <= Math.min(most, 9)) || 1440 : Math.max(axis.whole ? 1 : 0, nice(span, Math.min(most, 7)));
  lo = Math.floor(lo / step + 1e-9) * step; hi = Math.ceil(hi / step - 1e-9) * step;
  return { lo, hi, ticks: ticksOf(lo, hi, step) };
}
/** Whole numbers of people from 0. */
function countAxis(top, px, gap = 34) { const step = Math.max(1, nice(Math.max(1, top), Math.max(2, Math.floor(px / gap)))), hi = Math.max(1, Math.ceil(top / step - 1e-9)) * step; return { lo: 0, hi, ticks: ticksOf(0, hi, step) }; }
/** Percent from 0, at most to 100. */
function shareAxis(top, px, gap = 44) { const step = [5, 10, 20, 25, 50].find(s => top / s <= Math.min(6, Math.max(2, px / gap))) || 50, hi = Math.min(100, Math.max(1, Math.ceil(top / step - 1e-9)) * step); return { lo: 0, hi, ticks: ticksOf(0, hi, step) }; }

/** The name of the vertical axis, along it: { w, html(y, h) }, w: what a second line takes. `long`: about how long it can be;
 *  of several names, the first that fits. */
const sideName = (g, s, long) => {
  const room = Math.max(long, 110), all = [].concat(s || []), name = all.find(x => linesOf(x, room, F.axis, 9).length < 3) || all[all.length - 1], ls = g.small || !name ? [] : linesOf(name, room, F.axis, 2);
  return { w: ls.length > 1 ? 16 : 0, html: (y, h) => ls.map((l, i) => `<text transform="translate(${16 + i * 16} ${n1(y + h / 2)}) rotate(-90)" font-size="${F.axis}" text-anchor="middle" fill="${g.pal.ink}">${esc(plain(l))}</text>`).join("") };
};
/** The name of the horizontal axis: { h, html(y) }. */
const baseName = (g, s, x0, x1) => { const ls = g.small || !s ? [] : linesOf(s, Math.max(x1 - x0, g.W * 0.7), F.axis, 2), mid = Math.max(ls.length ? widthOf(ls.reduce((a, b) => (widthOf(a, 1) > widthOf(b, 1) ? a : b)), F.axis) / 2 + 6 : 0, (x0 + x1) / 2); return { h: ls.length * 17 + (ls.length ? 5 : 0), html: y => ls.map((l, i) => text(Math.min(mid, g.W - 6 - widthOf(l, F.axis) / 2), y + 16 + i * 17, l, { size: F.axis, fill: g.pal.ink })).join("") }; };
/** Which name belongs to the horizontal and which to the vertical axis. */
const axisNames = (g, x, y) => ({ x: g.def.xName || x || "", y: g.def.yName || y || "" });
/** The line at a value the teacher wants to compare with. */
function guide(g, V, way, a0, a1, say = g.words.num) {
  const { def, pal, small } = g;
  if (def.line == null || small) return "";
  const p = V(def.line);
  if (p < V.lo - 1 || p > V.hi + 1) return "";
  const label = say(def.line), dash = ' stroke-dasharray="6 4"', halo = ` paint-order="stroke" stroke="${pal.chartBg}" stroke-width="4"`;
  return way === "h" ? line(p, a0, p, a1, pal.muted, 1.5, dash) + text(p, a0 - 4, label, { size: F.tick, fill: pal.muted, extra: halo }) : line(a0, p, a1, p, pal.muted, 1.5, dash) + text(a1, p - 5, label, { size: F.tick, fill: pal.muted, anchor: "end", extra: halo });
}
/** A scale from values to pixels, which knows its ends. */
const scale = (lo, hi, p0, p1) => Object.assign(v => p0 + ((v - lo) / (hi - lo || 1)) * (p1 - p0), { lo: Math.min(p0, p1), hi: Math.max(p0, p1) });

/** Words that stand across the lines of an axis keep them away. */
const clear = pal => ` paint-order="stroke" stroke="${pal.chartBg}" stroke-width="4" stroke-linejoin="round"`;
/** On a narrow sheet, long names stand above their bars instead of beside them. */
const above = (g, names) => !g.small && g.W < 460 && Math.max(g.same.names || 0, ...names.map(s => widthOf(s, F.axis))) > g.W * 0.3;
/** The answers that are drawn (their places): all of them; in a small picture with too many, those that most people gave. */
function drawn(g, most) {
  const { cats, bands } = g.R, all = cats.map((_, i) => i), k = i => Math.max(...bands.map(b => b.cells[i].k));
  return !g.small || all.length <= most ? all : [...all].sort((a, b) => k(b) - k(a) || a - b).slice(0, most).sort((a, b) => a - b);
}

/** Right answers as columns: where the teacher wants them so. */
const upright = g => g.R.kind === "rate" && g.def.flip === "v";
/** The highest value that an axis of shares has to reach: of right answers always 100 %. */
const whole = g => (g.R.kind === "rate" && g.def.unit !== "n" ? 100 : 0);

/** How wide a figure has to be for its names to be read. */
function needed(g) {
  const { R, def, words } = g, across = (names, more = 0) => 74 + names.length * Math.min(120, Math.max(30 + more, ...names.map(s => longest(s, F.tick) + 10)));
  if (R.kind === "column" || upright(g)) return across(R.cats.map(c => words.cat(c)), Math.max(0, R.bands.length * 13 - 16));
  if (["box", "violin", "mean"].includes(R.kind) && def.flip === "v") return across(R.xs.map(x => words.place(x)), Math.max(0, R.series.length * 24 - 16));
  if (R.kind === "pair") return 70 + R.series.length * R.xs.length * 62;
  if (R.kind === "heat") return 130 + R.cats.length * 40;
  if (R.kind === "corr") return 130 + R.xs.length * 40;
  return 0;
}

// ---------------------------------------------------------------- how many people gave each answer

const cellValue = (def, c) => (def.unit === "n" ? c.k : c.p == null ? 0 : c.p);
/** The colours of the bars side by side: groups, questions, or one colour. */
function barColour(g, b, cat) {
  const { R, c } = g;
  if (R.bands.length === 1) return c.lit(cat.key) ? (cat.other && !c.mono ? g.pal.dot : c.main) : c.calm;
  return R.group ? c.group(b.level) : c.variable(b.x.id, b.v);
}
/** An answer that is not among those picked out, where the colours stand for groups or questions. */
const faint = (g, cat) => (g.R.bands.length > 1 && !g.c.lit(cat.key) ? ' fill-opacity=".3"' : "");
const bandLegend = g => (g.R.bands.length > 1 ? g.R.bands.map(b => ({ label: g.words.band(b), color: barColour(g, b, { key: "" }) })) : []);

function bars(g, want) {
  const { R, def, W, pal, small, words, same } = g, T = small ? () => "" : text, at = drawn(g, 6), cats = at.map(i => R.cats[i]), nb = R.bands.length, n = cats.length;
  const shares = def.unit !== "n", whisk = shares && def.share && !small, show = def.parts.values && !small;
  const cells = R.bands.map(b => at.map(i => b.cells[i])), flat = cells.flat(), beside = Math.min(W * 0.42, 320);
  const up = above(g, small ? [] : cats.map(c => words.cat(c))), names = cats.map(c => (small ? [] : linesOf(words.cat(c), up ? W - 2 * PAD - 8 : beside, F.axis, up ? 2 : 3))), lw = small ? 0 : Math.max(20, Math.min(beside, same.names || 0), ...names.flat().map(l => widthOf(l, F.axis)));
  const label = c => (c.n ? words.share(cellValue(def, c)) : ""), vw = show ? Math.max(same.values || 0, ...flat.map(c => widthOf(label(c), F.value))) + 18 : 12;
  const x0 = small ? 10 : up ? PAD + 2 : PAD + lw + 10, x1 = W - (small ? 10 : vw + 4), top = Math.max(1e-9, same.top || 0, whole(g), def.line || 0, ...flat.map(c => (whisk && c.hi != null ? c.hi : cellValue(def, c))));
  const ax = shares ? shareAxis(top, x1 - x0) : countAxis(top, x1 - x0, 44), X = scale(0, small ? top : ax.hi, x0, x1);
  const axis = axisNames(g, words.value), base = baseName(g, axis.x, x0, x1), over1 = def.line != null && !small ? 16 : 4, under = small ? 6 : 22 + base.h;
  const most = Math.max(1, ...names.map(l => l.length)), lead = up ? most * 17 + 1 : 0;
  let t = nb === 1 ? 22 : [0, 0, 16, 14, 12, 11, 10][nb] || 9, pitch = Math.max(up ? 0 : most * 17 + 9, lead + nb * (t + 2) - 2 + 13);
  if (small) { pitch = (want - 14) / n; t = Math.min(20, (pitch * 0.68 - (nb - 1) * 1.5) / nb); }
  else if (want) { const p = Math.max(pitch, Math.min((want - over1 - under) / n, pitch * 2.4)); t = Math.min(nb === 1 ? 34 : 26, t * Math.sqrt(p / pitch)); pitch = p; }
  const gap = small ? 1.5 : 2, y0 = small ? 8 : over1, y1 = y0 + pitch * n, out = [], tags = [];
  if (!small) for (const v of ax.ticks) out.push(line(X(v), y0, X(v), y1, v ? pal.grid : pal.dot), T(X(v), y1 + 16, words.tick(v), { fill: pal.muted }));
  cats.forEach((c, i) => {
    const mid = y0 + (i + 0.5) * pitch + lead / 2, group = nb * (t + gap) - gap;
    names[i].forEach((l, k) => out.push(up ? T(x0 + 5, mid - group / 2 - 6 - (names[i].length - 1 - k) * 17, l, { size: F.axis, fill: pal.ink, anchor: "start", extra: clear(pal) }) : T(x0 - 10, mid + 5 + (k - (names[i].length - 1) / 2) * 17, l, { size: F.axis, fill: pal.ink, anchor: "end" })));
    R.bands.forEach((b, j) => {
      const cell = cells[j][i], y = mid - group / 2 + j * (t + gap), v = cellValue(def, cell), w = X(v) - x0, end = whisk && cell.hi != null ? Math.max(X(v), X(cell.hi)) : X(v);
      let s = bar(x0, y, w, t, "h", barColour(g, b, c), faint(g, c));
      if (whisk && cell.hi != null) s += line(X(cell.lo), y + t / 2, X(cell.hi), y + t / 2, pal.ink, 1.5) + [cell.lo, cell.hi].map(e => line(X(e), y + t / 2 - 4, X(e), y + t / 2 + 4, pal.ink, 1.5)).join("");
      if (show) tags.push(T(end + 6, y + t / 2 + 4.5, label(cell), { size: nb > 3 ? F.tick : F.value, fill: pal.ink, anchor: "start", bold: true, extra: ` paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3" pointer-events="none"` }));
      out.push(tipped(g, words.tipShare && words.tipShare(c, b, cell), rect(x0, nb === 1 ? mid - (pitch - lead) / 2 : y - gap / 2, W - x0, nb === 1 ? pitch - lead : t + gap, pal.chartBg, HIT) + s));
    });
  });
  if (!small) out.push(guide(g, X, "h", y0, y1, words.tick), ...tags, base.html(y1 + 19));
  return { h: small ? want : y1 + under, html: out.join("") };
}

function columns(g, want) {
  const { R, def, W, pal, small, words, same } = g, T = small ? () => "" : text, at = drawn(g, 11), cats = at.map(i => R.cats[i]), nb = R.bands.length, n = cats.length;
  const shares = def.unit !== "n", whisk = shares && def.share && !small, cells = R.bands.map(b => at.map(i => b.cells[i])), flat = cells.flat();
  const top = Math.max(1e-9, same.top || 0, whole(g), def.line || 0, ...flat.map(c => (whisk && c.hi != null ? c.hi : cellValue(def, c)))), axis = axisNames(g, words.across, words.value), side = sideName(g, axis.y, want ? want - 60 : 200);
  const ml = small ? 10 : 56 + side.w, x1 = W - (small ? 10 : PAD), slot = (x1 - ml) / n, names = cats.map(c => (small ? [] : linesOf(words.cat(c), Math.max(18, slot - 6), F.tick, 4)));
  const base = baseName(g, axis.x, ml, x1), under = small ? 6 : 8 + Math.max(1, ...names.map(l => l.length)) * 15 + 4 + base.h;
  const ph = want ? Math.max(small ? 20 : 90, want - under - (small ? 8 : 4)) : Math.max(180, Math.min(300, W * 0.4)), head = small ? 0 : def.parts.values ? 22 : 8, y0 = small ? 8 : 4, y1 = y0 + ph;
  const ax = shares ? shareAxis(top, ph, 38) : countAxis(top, ph, 38), Y = scale(0, small ? top : ax.hi, y1, y0 + head);
  const gap = small ? 1.5 : 2, wide = Math.min(slot * (nb > 1 ? 0.82 : 0.62), nb > 1 ? nb * 34 : 46), t = (wide - (nb - 1) * gap) / nb, out = [];
  if (!small) for (const v of ax.ticks) out.push(line(ml, Y(v), x1, Y(v), v ? pal.grid : pal.dot), T(ml - 7, Y(v) + 4, words.tick(v), { fill: pal.muted, anchor: "end" }));
  const label = c => (c.n ? words.share(cellValue(def, c)) : ""), bare = c => label(c).replace(/%$/, ""), room = nb > 1 ? t + gap : slot, most = f => Math.max(...flat.map(c => widthOf(f(c), F.value)));
  const say = !def.parts.values || small ? null : most(label) + 3 <= room ? label : most(bare) + 3 <= room ? bare : null;
  cats.forEach((c, i) => {
    const mid = ml + (i + 0.5) * slot;
    names[i].forEach((l, k) => out.push(T(mid, y1 + 17 + k * 15, l, { fill: pal.ink })));
    R.bands.forEach((b, j) => {
      const cell = cells[j][i], x = mid - wide / 2 + j * (t + gap), v = cellValue(def, cell), y = Y(v), cx = x + t / 2, up = whisk && cell.hi != null ? Math.min(y, Y(cell.hi)) : y;
      let s = bar(x, y, t, y1 - y, "v", barColour(g, b, c), faint(g, c));
      if (whisk && cell.hi != null) s += line(cx, Y(cell.lo), cx, Y(cell.hi), pal.ink, 1.5) + [cell.lo, cell.hi].map(e => line(cx - 4, Y(e), cx + 4, Y(e), pal.ink, 1.5)).join("");
      if (say) s += T(cx, up - 6, say(cell), { size: F.value, fill: pal.ink, bold: true });
      out.push(tipped(g, words.tipShare && words.tipShare(c, b, cell), rect(nb === 1 ? mid - slot / 2 : x - gap / 2, y0, nb === 1 ? slot : t + gap, ph, pal.chartBg, HIT) + s));
    });
  });
  if (!small) out.push(guide(g, Y, "v", ml, x1, words.tick), side.html(y0 + head, ph - head), base.html(y1 + 8 + Math.max(1, ...names.map(l => l.length)) * 15));
  return { h: small ? want : y1 + under, html: out.join("") };
}

function donut(g, want) {
  const { R, def, W, pal, small, words, c } = g, b = R.bands[0], T = small ? () => "" : text, fills = c.answers(R.cats), narrow = !small && W < 420;
  const list = R.cats.map((cat, i) => ({ cat, cell: b.cells[i], fill: fills[i] })), r = small ? want / 2 - 8 : Math.min(want && !narrow ? want / 2 - 8 : 1e9, narrow ? 92 : 112), inner = r * 0.6;
  const names = small ? [] : list.map(x => linesOf(words.cat(x.cat), narrow ? W - 130 : W - 2 * r - 170, F.axis, 2)), rows = names.map(l => Math.max(27, l.length * 17 + 9)), side = sum(rows);
  const h = small ? want : narrow ? 2 * r + 24 + side : Math.max(2 * r + 12, side + 8), cx = small || narrow ? W / 2 : PAD + r + Math.max(8, (W - 620) * 0.18), cy = small ? h / 2 : narrow ? r + 6 : h / 2, out = [];
  const total = sum(list.map(x => x.cell.p || 0)) || 1, p = (a, q) => `${(cx + q * Math.sin(a)).toFixed(2)} ${(cy - q * Math.cos(a)).toFixed(2)}`;
  let a = 0;
  for (const x of list) {
    const share = (x.cell.p || 0) / total, from = a, to = a + share * 2 * Math.PI;
    a = to;
    if (!share) continue;
    // Two pixels of the ground between the parts, the same at the inner edge
    const cut = q => (share > 0.999 ? 0 : 1.1 / q), arc = (q, s, e, way) => `A${q.toFixed(2)} ${q.toFixed(2)} 0 ${Math.abs(e - s) > Math.PI ? 1 : 0} ${way} ${p(e, q)}`;
    const [o1, o2, i1, i2] = [from + cut(r), to - cut(r) - (share > 0.999 ? 1e-4 : 0), from + cut(inner), to - cut(inner) - (share > 0.999 ? 1e-4 : 0)];
    let s = `<path d="M${p(o1, r)}${arc(r, o1, o2, 1)}L${p(Math.max(i1, i2), inner)}${i2 > i1 ? arc(inner, i2, i1, 0) : ""}Z" fill="${x.fill}"/>`;
    const mid = (from + to) / 2, tag = words.share ? words.share(cellValue(def, x.cell)) : "", q = (r + inner) / 2;
    if (!small && def.parts.values && share * 2 * Math.PI * q > widthOf(tag, F.value) + 10) s += T(cx + q * Math.sin(mid), cy - q * Math.cos(mid) + 5, tag, { size: F.value, fill: over(x.fill), bold: true });
    out.push(tipped(g, words.tipShare && words.tipShare(x.cat, b, x.cell), s));
  }
  if (!small) {
    out.push(T(cx, cy + 3, String(b.n), { size: 26, fill: pal.ink, bold: true }), T(cx, cy + 21, words.unit, { fill: pal.muted }));
    const lx = narrow ? PAD + 8 : cx + r + 34;
    let y = narrow ? 2 * r + 24 : (h - side) / 2;
    list.forEach((x, i) => {
      const mid = y + rows[i] / 2, wide = Math.max(...names.flat().map(l => widthOf(l, F.axis)));
      out.push(rect(lx, mid - 7, 13, 13, x.fill, ' rx="2.5"'), names[i].map((l, k) => T(lx + 21, mid + 4.5 + (k - (names[i].length - 1) / 2) * 17, l, { size: F.axis, fill: pal.ink, anchor: "start" })).join(""),
        T(Math.min(W - PAD, lx + 21 + wide + 62), mid + 4.5, words.share(cellValue(def, x.cell)), { size: F.value, fill: pal.ink, anchor: "end", bold: true }));
      y += rows[i];
    });
  }
  return { h, html: out.join("") };
}

/** 帯グラフ: one band of 100 % per question or group; and the same around the middle answer. */
function stacked(g, want) {
  const { R, def, W, pal, small, words, c } = g, T = small ? () => "" : text, likert = R.kind === "likert", counts = def.unit === "n" && !likert;
  let cats = R.cats.map((cat, i) => ({ cat, i }));
  if (likert) cats = cats.filter(x => x.cat.pt != null).sort((a, b) => a.cat.pt - b.cat.pt || a.i - b.i);
  const fills = c.answers(R.cats), side = x => (!likert ? 1 : x.cat.pt < R.middle - 1e-9 ? -1 : x.cat.pt > R.middle + 1e-9 ? 1 : 0), val = cell => (counts ? cell.k : cell.p || 0);
  const both = R.vars.length > 1 && !!R.group, bands = small ? R.bands.slice(0, 5) : R.bands, alike = new Set(bands.map(b => b.n)).size === 1;
  const up = !both && above(g, small ? [] : bands.map(b => words.band(b))), hasN = !small && !alike && bands.length > 1;
  const names = bands.map(b => (small || up ? [] : linesOf(both ? words.level(b.level) : words.band(b), Math.min(W * (both ? 0.26 : 0.36), 300), F.axis, 3)));
  const lw = Math.max(0, ...names.flat().map(l => widthOf(l, F.axis)), hasN && !up ? 34 : 0), x0 = small ? 10 : lw ? PAD + lw + 10 : PAD;
  const sums = bands.map(b => [-1, 0, 1].map(s => sum(cats.filter(x => side(x) === s).map(x => val(b.cells[x.i]))))), ends = likert && def.parts.values && !small ? 42 : 0, x1 = W - (small ? 10 : PAD + 10);
  const left = likert ? Math.max(...sums.map(s => s[0] + s[1] / 2)) : 0, right = likert ? Math.max(...sums.map(s => s[2] + s[1] / 2)) : counts ? Math.max(...sums.map(s => s[2])) : 100;
  const step = likert ? [10, 20, 25, 50].find(s => (left + right) / s <= Math.max(3, (x1 - x0) / 62)) : 0, ax = likert ? { ticks: ticksOf(-Math.floor(left / step) * step, Math.floor(right / step) * step, step) } : counts ? countAxis(right, x1 - x0, 50) : { ticks: ticksOf(0, 100, x1 - x0 < 300 ? 25 : 20), hi: 100 };
  const X = likert ? scale(-left, right || 1, x0 + ends, x1 - ends) : scale(0, ax.hi, x0, x1), head = up ? bands.map(b => linesOf(words.band(b), W - 2 * PAD, F.axis, 2)) : both && !small ? bands.map((b, i) => (!i || bands[i - 1].v !== b.v ? linesOf(b.label, W - 2 * PAD, F.axis, 2) : [])) : bands.map(() => []);
  const axis = axisNames(g, words.value), base = baseName(g, axis.x, x0, x1), under = small ? 6 : 22 + base.h, n = bands.length, tall = names.map(l => l.length * 17 + (hasN && !up ? 14 : 0));
  let t = n === 1 ? 40 : n > 9 ? 20 : n > 5 ? 24 : 28, gaps = bands.map((b, i) => (small ? 0 : i && both && bands[i - 1].v === b.v ? 5 : i ? (up ? 6 : 13) : 2) + head[i].length * 18 + (head[i].length && i ? 4 : 0)), pitch = tall.map(h => Math.max(h, t));
  if (small) { const p = (want - 14) / n; t = Math.min(26, p * 0.72); pitch = bands.map(() => p); }
  else if (want) { const free = want - under - sum(gaps) - sum(pitch), add = Math.max(0, Math.min(free / n, t * 0.9)); t = Math.min(t + add * 0.55, n === 1 ? 90 : 46); pitch = pitch.map(p => p + add * 0.55); gaps = gaps.map((v, i) => v + (i ? add * 0.45 : 0)); }
  const y1 = small ? want - 6 : sum(gaps) + sum(pitch) + 6, out = [], over1 = [];
  if (!small) for (const v of ax.ticks) out.push(line(X(v), 0, X(v), y1, !v && likert ? pal.dot : pal.grid), T(X(v), y1 + 16, words.tick(Math.abs(v)), { fill: pal.muted }));
  let y = small ? 7 : 0;
  bands.forEach((b, i) => {
    head[i].forEach((l, k) => over1.push(T(PAD, y + gaps[i] - (head[i].length - 1 - k) * 18 - 6, l, { size: F.axis, fill: pal.ink, anchor: "start", bold: !up, extra: clear(pal) })));
    if (up && hasN) over1.push(T(PAD + widthOf(head[i][head[i].length - 1], F.axis) + 8, y + gaps[i] - 6, words.n(b.n), { size: F.small, fill: pal.muted, anchor: "start", extra: clear(pal) }));
    y += gaps[i];
    const mid = y + pitch[i] / 2, extra = hasN ? 14 : 0;
    names[i].forEach((l, k) => out.push(T(x0 - 10, mid + 5 - extra / 2 + (k - (names[i].length - 1) / 2) * 17, l, { size: F.axis, fill: pal.ink, anchor: "end" })));
    if (hasN && !up) out.push(T(x0 - 10, mid + 3 + names[i].length * 8.5 + 3, words.n(b.n), { size: F.small, fill: pal.muted, anchor: "end" }));
    let at = likert ? -(sums[i][0] + sums[i][1] / 2) : 0;
    if (!b.n) { if (!small) out.push(T(x0 + 6, mid + 4.5, words.noAnswer, { fill: pal.muted, anchor: "start" })); y += pitch[i]; return; }
    for (const x of cats) {
      const cell = b.cells[x.i], v = val(cell);
      if (!v) continue;
      const a = X(at), w = X(at + v) - a, last = Math.max(1, w - 2);
      at += v;
      let s = rect(a, mid - t / 2, last, t, fills[x.i], ` rx="${n1(Math.min(3, last / 2))}"`);
      const tag = words.share ? words.share(v) : "", size = [F.value, F.small].find(z => widthOf(tag, z) + (z === F.value ? 10 : 7) <= last);
      if (!small && def.parts.values && tag && size && t >= 16) s += T(a + last / 2, mid + size * 0.36, tag, { size, fill: over(fills[x.i]), bold: true });
      out.push(tipped(g, words.tipShare && words.tipShare(x.cat, b, cell), s));
    }
    if (ends) out.push(T(X(-(sums[i][0] + sums[i][1] / 2)) - 8, mid + 4.7, words.share(sums[i][0]), { size: F.value, fill: pal.ink, anchor: "end", bold: true }), T(X(sums[i][2] + sums[i][1] / 2) + 6, mid + 4.7, words.share(sums[i][2]), { size: F.value, fill: pal.ink, anchor: "start", bold: true }));
    y += pitch[i];
  });
  if (likert && !small) out.push(line(X(0), 0, X(0), y1, pal.ink, 1, ' stroke-opacity=".45"'));
  out.push(...over1);
  if (!small) out.push(base.html(y1 + 19));
  return { h: small ? want : y1 + under, html: out.join("") };
}
const answerLegend = g => { const fills = g.c.answers(g.R.cats); let list = g.R.cats.map((c, i) => ({ c, label: g.words.cat(c), color: fills[i] })); if (g.R.kind === "likert") list = list.filter(x => x.c.pt != null).sort((a, b) => a.c.pt - b.c.pt); return list; };

/** A table whose cells are darker where more people are. */
function heat(g, want) {
  const { R, def, W, pal, small, words, c } = g, T = small ? () => "" : text, bands = small ? R.bands.slice(0, 7) : R.bands, some = drawn(g, 9), cats = some.map(i => R.cats[i]), n = cats.length;
  const names = bands.map(b => (small ? [] : linesOf(words.bandFull(b), Math.min(W * 0.36, 280), F.axis, 3))), lw = small ? 0 : Math.max(24, ...names.flat().map(l => widthOf(l, F.axis))), x0 = small ? 10 : PAD + lw + 12, x1 = W - (small ? 10 : PAD), cw = Math.min(small ? 1e9 : 150, (x1 - x0) / n);
  // The answers over their columns; where one of them has no room, all of them stand upright
  const level = cats.map(x => (small ? [] : linesOf(words.cat(x), cw - 8, F.tick, 4))), turned = level.some(ls => ls.some(l => l.endsWith("…"))), heads = turned ? cats.map(x => linesOf(words.cat(x), 150, F.tick, Math.max(1, Math.floor((cw - 4) / 15)))) : level;
  const top = small ? 8 : (turned ? Math.max(...heads.flat().map(l => widthOf(l, F.tick))) + 4 : Math.max(1, ...heads.map(h => h.length)) * 15) + 12, axis = axisNames(g, "", "");
  const base = baseName(g, axis.x, x0, x0 + n * cw), hMin = Math.max(34, ...names.map(l => l.length * 17 + 8)), ch = small ? (want - 16) / bands.length : want ? Math.max(hMin, Math.min(64, (want - top - base.h - 6) / bands.length)) : hMin;
  const val = x => cellValue(def, x), most = Math.max(1e-9, ...bands.flatMap(b => some.map(i => val(b.cells[i])))), dark = isDark(pal), [h, C] = hueOf(c.main), out = [];
  const shade = p => (dark ? colour(0.27 + 0.5 * p, C * (0.25 + 0.75 * p), h) : colour(0.965 - 0.46 * p, C * (0.12 + 0.88 * p), h));
  heads.forEach((ls, j) => ls.forEach((l, k) => {
    const x = x0 + (j + 0.5) * cw + (turned ? 4 + (k - (ls.length - 1) / 2) * 15 : 0), y = top - 9 - (turned ? 0 : (ls.length - 1 - k) * 15);
    out.push(T(x, y, l, turned ? { fill: pal.ink, anchor: "start", extra: ` transform="rotate(-90 ${n1(x)} ${n1(y)})"` } : { fill: pal.ink }));
  }));
  bands.forEach((b, i) => {
    const y = top + i * ch;
    names[i].forEach((l, k) => out.push(T(x0 - 10, y + ch / 2 + 5 + (k - (names[i].length - 1) / 2) * 17, l, { size: F.axis, fill: pal.ink, anchor: "end" })));
    cats.forEach((x, j) => {
      const cell = b.cells[some[j]], p = val(cell) / most, fill = c.lit(x.key) ? shade(p) : shade(0), wide = words.share ? words.share(val(cell)) : "";
      out.push(tipped(g, words.tipShare && words.tipShare(x, b, cell), rect(x0 + j * cw + 1, y + 1, cw - 2, ch - 2, fill, ' rx="3"') + (small || !def.parts.values ? "" : T(x0 + (j + 0.5) * cw, y + ch / 2 + 5, cell.n ? (widthOf(wide, F.axis) + 6 <= cw ? wide : wide.replace(/%$/, "")) : "—", { size: F.axis, fill: cell.n ? over(fill) : pal.muted, bold: p > 0.6 }))));
    });
  });
  if (!small) out.push(base.html(top + bands.length * ch + 2));
  return { h: small ? want : top + bands.length * ch + 6 + base.h, html: out.join("") };
}

/** The words of written answers, larger where more people used them, from the middle outwards. */
function cloud(g, want) {
  const { R, W, pal, small, words, c } = g, b = R.bands[0], list = R.cats.map((cat, i) => ({ cat, k: b.cells[i].k, cell: b.cells[i] })).filter(x => x.k).sort((a, q) => q.k - a.k).slice(0, small ? 16 : 60);
  const h0 = want || Math.max(210, Math.min(380, W * 0.5)), top = list[0].k, low = list[list.length - 1].k, dark = isDark(pal), tones = ramp(c.main, 4, pal, dark ? [0.66, 0.9] : [0.6, 0.36]);
  for (let big = Math.min(W * (small ? 0.16 : 0.105), h0 / 3.2); ; big *= 0.92) {
    const least = Math.max(small ? 5 : 11.5, big * 0.2), placed = [];
    const ok = list.every(x => {
      const share = top > low ? (Math.sqrt(x.k) - Math.sqrt(low)) / (Math.sqrt(top) - Math.sqrt(low)) : 0.6, size = least + (big - least) * share, w = widthOf(words.cat ? words.cat(x.cat) : x.cat.label, size) * 1.03 + (small ? 3 : 9), h = size * 1.24 + (small ? 1 : 3);
      for (let k = 0; k < 2600; k++) {
        const a = k * 0.31, q = 0.42 * a * (small ? 0.5 : 1), cx = W / 2 + q * Math.cos(a) * 1.55, cy = h0 / 2 + q * Math.sin(a) * 0.82;
        if (cx - w / 2 < 4 || cx + w / 2 > W - 4 || cy - h / 2 < 2 || cy + h / 2 > h0 - 2) continue;
        if (placed.every(p => Math.abs(p.cx - cx) > (p.w + w) / 2 || Math.abs(p.cy - cy) > (p.h + h) / 2)) { placed.push({ ...x, cx, cy, w, h, size, share }); return true; }
      }
      return false;
    });
    if (!ok && big > (small ? 6 : 15)) continue;
    const y0 = Math.min(...placed.map(p => p.cy - p.h / 2)), y1 = Math.max(...placed.map(p => p.cy + p.h / 2)), up = want ? 0 : y0 - 8, h = want || y1 - y0 + 16;
    const word = p => tipped(g, words.tipShare && words.tipShare(p.cat, b, p.cell), text(p.cx, p.cy - up + p.size * 0.36, words.cat ? words.cat(p.cat) : p.cat.label, { size: +p.size.toFixed(1), fill: c.lit(p.cat.key) ? tones[Math.min(3, Math.floor(p.share * 3.99))] : pal.dot, bold: true }));
    return { h, html: placed.map(p => (g.keyed ? `<g data-word="${esc(p.cat.id)}">${word(p)}</g>` : word(p))).join("") };
  }
}

// ---------------------------------------------------------------- how numbers are spread

/** Rows below each other, one per group, on one axis: histograms and dot plots. */
function panels(g, want) {
  const { R, def, W, pal, small, words, c } = g, T = small ? () => "" : text, hist = R.kind === "hist", rows = small ? R.xs.slice(0, 3) : R.xs, n = rows.length, cells = rows.map((_, i) => R.cells[i][0]), all = cells.flatMap(x => x.vals.map(v => v.v));
  const axis = axisNames(g, words.of, hist ? words.people : ""), side = sideName(g, axis.y, want ? want - 60 : n * 150), ml = small ? 10 : hist || axis.y ? 56 + side.w : 22, x1 = W - (small ? 10 : 22), named = n > 1 && !small, base = baseName(g, axis.x, ml, x1), under = small ? 6 : 24 + base.h;
  const shares = hist && def.unit === "p" && n > 1, tag = named ? 21 : 0, note = !small && def.stat !== "none" ? 17 : 0;
  const ax = R.axis.scale ? { ticks: axisOf(R.axis, all, { px: x1 - ml }).ticks } : null, k = hist && !R.axis.scale ? classesOf(all, { unit: R.axis.unit, whole: R.axis.whole, width: def.bins }) : null;
  // Whole numbers one by one stand in the middle of their bar
  const single = k && k.w === 1 && R.axis.whole && !R.axis.unit, edges = R.axis.scale ? range(R.axis.scale[1] - R.axis.scale[0] + 2, i => R.axis.scale[0] - 0.5 + i) : k ? k.edges.map(e => (single ? e - 0.5 : e)) : null;
  const free = edges ? { lo: edges[0], hi: edges[edges.length - 1] } : axisOf(R.axis, all, { px: x1 - ml }), X = scale(R.axis.scale ? R.axis.scale[0] - 0.5 : free.lo, R.axis.scale ? R.axis.scale[1] + 0.5 : free.hi, ml, x1);
  const every = Math.max(1, Math.ceil(edges ? (Math.max(...edges.map(e => widthOf(small ? "" : words.num(e), F.tick))) + 10) / (X(edges[1]) - X(edges[0])) : 1));
  const ticks = ax ? ax.ticks : single ? edges.slice(0, -1).map(e => e + 0.5).filter((_, i) => i % every === 0) : k ? k.edges.filter((_, i) => i % every === 0) : free.ticks, out = [];
  let ph = small ? (want - 12) / n - 3 : n === 1 ? Math.max(150, Math.min(250, W * 0.34)) : hist ? 104 : 84;
  if (want && !small) ph = Math.max(60, (want - under - 6) / n - tag - note - 10);
  const pitch = ph + (small ? 3 : tag + note + 10);
  const bins = edges ? cells.map(x => range(edges.length - 1, i => x.vals.filter(v => v.v >= edges[i] - 1e-9 && (v.v < edges[i + 1] - 1e-9 || (i === edges.length - 2 && v.v <= edges[i + 1]))).length)) : null;
  const y1 = small ? want - 6 : n * pitch + 2;
  const hOf = (i, v) => (shares ? (100 * v) / (cells[i].n || 1) : v), top = hist ? Math.max(1, ...bins.flatMap((l, i) => l.map(v => hOf(i, v)))) : 0, yx = hist ? (shares ? shareAxis(top, ph, 40) : countAxis(top, ph, 40)) : null;
  // The dots: as large as the tallest pile allows
  let r = small ? 4 : 7.5, piles = null;
  if (!hist) for (;; r *= 0.94) {
    piles = cells.map(x => { const m = new Map(); for (const v of [...x.vals].sort((a, b) => a.v - b.v)) { const key = R.axis.scale ? v.v : Math.round((X(v.v) - ml) / (2 * r + 1)); if (!m.has(key)) m.set(key, []); m.get(key).push(v); } return [...m.entries()].map(([key, l]) => ({ x: R.axis.scale ? X(key) : ml + key * (2 * r + 1), l })); });
    if (r < 1.6 || Math.max(1, ...piles.flat().map(p => p.l.length)) * (2 * r + 0.8) <= ph - 4) break;
  }
  rows.forEach((x, i) => {
    const yb = small ? 6 + (i + 1) * pitch - 3 : i * pitch + tag + note + ph + 4, Y = hist ? scale(0, small ? top : yx.hi, yb, yb - ph) : null, fill = R.group ? c.group(x) : c.main, d = cells[i];
    if (named) out.push(T(ml, i * pitch + 15, words.place(x), { size: F.axis, fill: pal.ink, anchor: "start", bold: true }), T(ml + widthOf(words.place(x), F.axis) + 8, i * pitch + 15, words.n(d.n), { fill: pal.muted, anchor: "start" }));
    if (!small) for (const v of ticks) out.push(line(X(v), yb - ph, X(v), yb, pal.grid));
    if (hist) {
      if (!small) for (const v of yx.ticks) out.push(line(ml, Y(v), x1, Y(v), v ? pal.grid : pal.dot), T(ml - 7, Y(v) + 4, shares ? words.pct(v) : String(v), { fill: pal.muted, anchor: "end" }));
      bins[i].forEach((v, j) => { const a = X(edges[j]), w = X(edges[j + 1]) - a, y = Y(hOf(i, v)); out.push(tipped(g, words.tipClass && words.tipClass(single || R.axis.scale ? edges[j] + 0.5 : edges[j], single || R.axis.scale ? null : edges[j + 1], v, d.n, x), rect(a, yb - ph, w, ph, pal.chartBg, HIT) + (v ? rect(a + 1, y, w - 2, yb - y, fill, ` rx="${n1(Math.min(2.5, w / 3))}"`) : ""))); });
    } else {
      out.push(line(ml, yb, x1, yb, pal.dot));
      for (const p of piles[i]) p.l.forEach((v, j) => out.push(tipped(g, words.tipPoint && words.tipPoint(v, x), dot(p.x, yb - r - 1.5 - j * (2 * r + 0.8), r, fill, ` fill-opacity="${small ? 0.8 : 0.85}"`))));
    }
    const m = def.stat === "med" ? d.med : d.mean;
    if (!small && def.stat !== "none" && m != null) {
      const mx = X(m), s = words.stat(def.stat, m), w = widthOf(s, F.tick) / 2 + 2;
      const own = def.line != null && Math.abs(X(def.line) - mx) < w + 14 ? (X(def.line) >= mx ? -1 : 1) : 0;   // away from the line to compare with
      out.push(line(mx, yb - ph - 5, mx, yb, pal.ink, 1.5, ' stroke-dasharray="6 4"'), T(Math.max(ml + w - (hist ? 0 : 10), Math.min(x1 - w + 10, mx + own * (w - 5))), yb - ph - 9, s, { size: F.tick, fill: pal.ink, bold: true }));
    }
  });
  if (!small) { for (const v of ticks) out.push(T(X(v), y1 + 18, words.num(v), { fill: pal.muted })); out.push(guide(g, X, "h", 4, y1), side.html(0, y1), base.html(y1 + 21)); }
  return { h: small ? want : y1 + under, html: out.join("") };
}

/** Boxes, shapes and means, one per place on the axis and series, upright or lying. */
function glyphs(g, want) {
  const { R, def, W, pal, small, words, c } = g, T = small ? () => "" : text, xs = small ? R.xs.slice(0, 6) : R.xs, nx = xs.length, ns = R.series.length, kind = R.kind, cells = xs.map((_, i) => R.cells[i]), flat = cells.flat().filter(x => x.n);
  const err = kind === "mean" ? def.err : "none", errOf = d => (err === "none" ? null : d[err]);
  const dots = showsDots(R, def), asBar = kind === "mean" && def.shape === "bar";
  const names = x => (small ? "" : words.place(x)), fit = most => xs.every(x => linesOf(names(x), (W - 76) / nx - 8, F.tick, 9).length <= most && longest(names(x), F.tick) <= (W - 76) / nx - 4);
  const h = !small && (def.flip ? def.flip === "h" : !((W - 76) / nx >= ns * 26 + 12 && fit(3))), at = (a, v) => (h ? [v, a] : [a, v]);
  const seg = (a1, v1, a2, v2, stroke, w = 1, more = "") => { const [p, q] = at(a1, v1), [s, t] = at(a2, v2); return line(p, q, s, t, stroke, w, more); };
  const block = (a, v1, v2, wide, fill, more = "") => (h ? rect(Math.min(v1, v2), a - wide / 2, Math.abs(v2 - v1), wide, fill, more) : rect(a - wide / 2, Math.min(v1, v2), wide, Math.abs(v2 - v1), fill, more));
  const reach = flat.flatMap(d => [...(dots || kind !== "mean" ? [d.min, d.max] : []), d.mean - (errOf(d) || 0), d.mean + (errOf(d) || 0)]), axis = axisNames(g, h ? words.of : words.across, h ? words.across : words.of);
  const up = h && above(g, xs.map(names)), rowNames = h ? xs.map(x => linesOf(names(x), up ? W - 2 * PAD - 60 : Math.min(W * 0.38, 300), F.axis, up ? 2 : 3)) : null, lead = up ? Math.max(1, ...rowNames.map(l => l.length)) * 17 + 2 : 0, counted = !small && R.group && !R.several, tick = v => words.num(v);
  // Across the values: where the axis begins and ends
  const side = sideName(g, axis.y, h ? 0 : want ? want - 50 : Math.max(210, Math.min(320, W * 0.44)));
  const lw = h ? Math.max(24, ...rowNames.flat().map(l => widthOf(l, F.axis)), counted ? 30 : 0) : 0, x0 = small ? 10 : (up ? PAD + (axis.y ? 18 : 0) : h ? PAD + lw + 12 + (axis.y ? 18 : 0) : 58) + side.w, x1 = W - (small ? 10 : h ? 20 : PAD), show = kind === "mean" && def.parts.values && !small;
  const under0 = small ? 6 : h ? 24 : 0, slotH = !h ? 0 : up ? lead + ns * (dots ? 34 : 26) + 10 : Math.max(ns * (dots ? 34 : 26) + 12, 44, ...rowNames.map(l => l.length * 17 + (counted ? 15 : 0) + 10)), base = baseName(g, axis.x, x0, x1);
  const colNames = h ? null : xs.map(x => linesOf(names(x), (x1 - x0) / nx - 6, F.tick, 4)), underV = small ? 6 : 8 + Math.max(1, ...(colNames || [[]]).map(l => l.length)) * 15 + (counted ? 15 : 0) + 4;
  const ph = h ? (want ? Math.max(slotH * nx, Math.min(want - under0 - base.h - 24, slotH * nx * 2)) : slotH * nx) : want ? Math.max(small ? 20 : 110, want - underV - base.h - 4) : Math.max(210, Math.min(320, W * 0.44));
  const ax = axisOf(R.axis, [...reach, ...(def.line != null && !small ? [def.line] : [])], { px: h ? x1 - x0 - 30 : ph, gap: h ? 50 : 34, zero: asBar && !R.axis.scale }), zeroAt = asBar ? (R.axis.scale ? R.axis.scale[0] : Math.max(ax.lo, Math.min(ax.hi, 0))) : null, pad = small ? 5 : asBar ? 0 : 12;
  // Lying: the means stand in a column of their own, under its name
  const column = show && h ? Math.max(...flat.map(d => widthOf(words.mean(d.mean), F.value)), widthOf(words.meanHead || "", F.tick)) + 14 : 0, y0 = column ? 20 : 0;
  const A = scale(0, nx, h ? y0 : x0, h ? y0 + ph : x1), slot = (h ? ph : x1 - x0) / nx, room = Math.min((slot - lead) * (ns > 1 ? 0.84 : up ? 0.9 : 0.7), ns * (h ? 60 : 110)) / ns, out = [];
  // Where there is room, the people stand on the left and their mean on the right of them, with its number beside it
  const apart = kind === "mean" && dots && !asBar && !small && room >= (h ? 34 : 64), body = apart ? 0.46 : 0.9, off = apart ? [-room * 0.24, room * (h ? 0.24 : 0.12)] : [0, 0];
  const beside = apart && !h && show && off[1] + 11 + Math.max(...flat.map(d => widthOf(words.mean(d.mean), F.value))) <= room / 2 + (ns > 1 ? 4 : (slot - room) / 2);
  const V = h ? scale(ax.lo, ax.hi, x0 + pad, x1 - pad - column) : scale(ax.lo, ax.hi, (small ? want - 6 : ph) - pad, (small ? 6 : 4) + pad + (show && !beside ? 20 : 4));
  if (!small) for (const v of ax.ticks) out.push(h ? line(V(v), y0, V(v), y0 + ph, pal.grid) + T(V(v), y0 + ph + 17, tick(v), { fill: pal.muted }) : line(x0, V(v), x1, V(v), pal.grid) + T(x0 - 7, V(v) + 4, tick(v), { fill: pal.muted, anchor: "end" }));
  if (column) out.push(T(x1, 13, words.meanHead, { fill: pal.muted, anchor: "end" }));
  out.push(up ? "" : h ? line(x0, y0, x0, y0 + ph, pal.line) : small ? "" : line(x0, asBar ? V(zeroAt) : ph, x1, asBar ? V(zeroAt) : ph, asBar ? pal.dot : pal.line));
  const place = (i, j) => A(i + 0.5) + lead / 2 + (j - (ns - 1) / 2) * room, colourOf = (i, j) => (R.several ? (R.group ? c.group(R.series[j]) : c.litPlace(xs[i].key) ? c.main : c.calm) : R.group ? c.group(xs[i]) : c.main);
  const rDot = Math.max(1.6, Math.min(small ? 2.2 : 4, ((room * body) / mostAlike(flat)) * 0.62)), wash = ' fill-opacity=".16"', cap = Math.min(8, room * 0.18);
  const cloudOf = (d, a, col, o) => spread(d.vals, V, rDot, room * (body + 0.02)).map(p => { const [x, y] = at(a + p.x, p.y); return tipped(g, words.tipPoint && words.tipPoint(p.v, null), dot(x, y, rDot, col, ` fill-opacity="${o}"`)); }).join("");
  if (def.join && kind === "mean" && !small) R.series.forEach((s, j) => { const got = xs.map((_, i) => ({ i, d: cells[i][j] })).filter(p => p.d.mean != null); if (got.length > 1) out.push(`<polyline fill="none" stroke="${R.several && R.group ? c.group(s) : c.main}" stroke-width="2" stroke-linejoin="round" points="${got.map(p => at(place(p.i, j) + off[1], V(p.d.mean)).map(n1).join(",")).join(" ")}"/>`); });
  xs.forEach((x, i) => {
    R.series.forEach((s, j) => {
      const d = cells[i][j], a = place(i, j), col = colourOf(i, j);
      if (!d.n) return;
      const e = errOf(d), wide = Math.min(room * 0.62, small ? 26 : 54), far = [V(d.mean + (e || 0)), ...(dots ? [V(d.max)] : [])];
      let html = "";
      if (kind === "violin") {
        const shape = shapeOf(d.vals.map(v => v.v), 48, [d.min, d.max]), half = room * 0.46;
        if (shape.length) html += `<path d="M${[...shape.map(p => at(a - p.d * half, V(p.v))), ...[...shape].reverse().map(p => at(a + p.d * half, V(p.v)))].map(p => p.map(n1).join(" ")).join("L")}Z" fill="${col}"${wash} stroke="${col}" stroke-width="${small ? 1 : 1.5}" stroke-linejoin="round"/>`;
        if (dots) html += cloudOf(d, a, col, 0.5);
        html += seg(a, V(d.q1), a, V(d.q3), pal.ink, small ? 3 : 6, ' stroke-linecap="round"') + dot(...at(a, V(d.med)), small ? 2 : 4, pal.chartBg, ` stroke="${pal.ink}" stroke-width="${small ? 1 : 2}"`);
      } else if (kind === "box") {
        html += seg(a, V(d.lo), a, V(d.q1), col, 1.75) + seg(a, V(d.q3), a, V(d.hi), col, 1.75) + seg(a - cap, V(d.lo), a + cap, V(d.lo), col, 1.75) + seg(a - cap, V(d.hi), a + cap, V(d.hi), col, 1.75);
        html += block(a, V(d.q1), V(d.q3), wide, pal.chartBg) + block(a, V(d.q1), V(d.q3), wide, col, `${wash} stroke="${col}" stroke-width="1.75" rx="3"`);
        if (dots) html += cloudOf(d, a, col, 0.5);
        else html += d.out.map(v => dot(...at(a, V(v)), small ? 1.6 : 3, pal.chartBg, ` stroke="${col}" stroke-width="1.5"`)).join("");
        html += seg(a - wide / 2 + 1, V(d.med), a + wide / 2 - 1, V(d.med), pal.ink, small ? 2 : 3);
        if (!small && def.stat !== "none") { const [mx, my] = at(a, V(d.mean)); html += `<path d="M${n1(mx)} ${n1(my - 6)}l6 6l-6 6l-6 -6z" fill="${pal.chartBg}" stroke="${pal.ink}" stroke-width="1.75"/>`; }
      } else {
        if (asBar) html += block(a, V(zeroAt), V(d.mean), Math.min(room * 0.86, small ? 26 : 52), col, dots ? ' fill-opacity=".28"' : "");
        if (dots) html += cloudOf(d, a + off[0], col, asBar || apart ? 0.55 : 0.32);
        if (asBar && dots) html += seg(a - Math.min(room * 0.43, 26), V(d.mean), a + Math.min(room * 0.43, 26), V(d.mean), col, 3);
        const m = a + off[1];
        if (e != null) { const ink = asBar || (dots && !apart) ? pal.ink : col; html += seg(m, V(d.mean - e), m, V(d.mean + e), ink, 2) + seg(m - cap, V(d.mean - e), m + cap, V(d.mean - e), ink, 2) + seg(m - cap, V(d.mean + e), m + cap, V(d.mean + e), ink, 2); }
        if (!asBar) html += dot(...at(m, V(d.mean)), small ? 3.6 : 6.5, col, ring(pal));
        if (show) {
          const tag = words.mean(d.mean), wideTag = widthOf(tag, F.value), more = { size: F.value, fill: pal.ink, bold: true, extra: ` paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3.5"` };
          if (h) html += T(x1, m + 4.7, tag, { ...more, anchor: "end" });
          else if (beside) html += T(m + 11, V(d.mean) + 4.7, tag, { ...more, anchor: "start" });
          else if (wideTag <= room + 6) html += T(apart ? m : a, Math.min(...(apart ? far.slice(0, 1) : far)) - 9, tag, more);
        }
      }
      const zone = h ? rect(x0, a - room / 2, x1 - x0, room, pal.chartBg, HIT) : rect(a - room / 2, 0, room, ph, pal.chartBg, HIT);
      out.push(tipped(g, words.tipGroup && words.tipGroup(x, R.series[j], d), zone + html));
    });
    if (small) return;
    if (up) { const ls = rowNames[i], y = place(i, 0) - room / 2 - 3; ls.forEach((l, k) => out.push(T(x0, y - (ls.length - 1 - k) * 17, l, { size: F.axis, fill: pal.ink, anchor: "start", extra: clear(pal) }))); if (counted) out.push(T(x0 + widthOf(ls[ls.length - 1], F.axis) + 8, y, words.n(cells[i][0].n), { size: F.small, fill: pal.muted, anchor: "start", extra: clear(pal) })); }
    else if (h) { const ls = rowNames[i], mid = A(i + 0.5), up = counted ? 7 : 0; ls.forEach((l, k) => out.push(T(x0 - 12, mid + 5 - up + (k - (ls.length - 1) / 2) * 17, l, { size: F.axis, fill: pal.ink, anchor: "end" }))); if (counted) out.push(T(x0 - 12, mid + 5 - up + ((ls.length - 1) / 2) * 17 + 15, words.n(cells[i][0].n), { size: F.small, fill: pal.muted, anchor: "end" })); }
    else { colNames[i].forEach((l, k) => out.push(T(A(i + 0.5), ph + 18 + k * 15, l, { fill: pal.ink }))); if (counted) out.push(T(A(i + 0.5), ph + 18 + colNames[i].length * 15, words.n(cells[i][0].n), { size: F.small, fill: pal.muted })); }
  });
  if (!small) out.push(guide(g, V, h ? "h" : "v", h ? y0 : x0, h ? y0 + ph : x1), side.html(y0, ph), base.html(h ? y0 + ph + 20 : ph + underV - 4));
  return { h: small ? want : y0 + ph + (h ? under0 : underV) + base.h + (h ? 4 : 0), html: out.join("") };
}
const seriesLegend = g => (g.R.several && g.R.group ? g.R.series.map(l => ({ label: `${g.words.level(l)}`, color: g.c.group(l) })) : []);

// ---------------------------------------------------------------- two numbers of each person

/** The same people at each time: thin lines for them, a heavy one for the mean. */
function slopes(g, want) {
  const { R, def, W, pal, small, words, c } = g, T = small ? () => "" : text, np = R.series.length, nx = R.xs.length, cells = R.cells, vals = R.folk.flatMap(p => p.v), names = i => linesOf(words.place(R.xs[i]), slot - 6, F.tick, 4);
  const axis = axisNames(g, "", words.of), side = sideName(g, axis.y, want ? want - 80 : Math.max(220, Math.min(330, W * 0.46)));
  const ml = small ? 10 : 58 + side.w, x1 = W - (small ? 10 : PAD), gap = np > 1 ? 22 : 0, pw = (x1 - ml - gap * (np - 1)) / np, slot = nx === 2 ? pw * 0.5 : pw / nx, base = baseName(g, axis.x, ml, x1);
  const labels = small ? [] : R.xs.map((_, i) => names(i)), tag = np > 1 && !small ? 24 : 0, under = small ? 6 : 8 + Math.max(...labels.map(l => l.length)) * 15 + 4 + base.h, ph = want ? Math.max(small ? 20 : 120, want - under - tag) : Math.max(220, Math.min(330, W * 0.46));
  const ax = axisOf(R.axis, [...vals, ...(def.line != null ? [def.line] : [])], { px: ph, gap: 34 }), Y = scale(ax.lo, ax.hi, tag + ph - (small ? 8 : 12), tag + (small ? 8 : 14)), out = [], last = nx - 1;
  const way = p => Math.sign(p.v[last] - p.v[0]), tone = s => (c.mono ? [pal.dot, pal.muted, pal.ink][s + 1] : s > 0 ? pal.cats[0] : s < 0 ? pal.cats[1] : pal.dot);
  if (!small) for (const v of ax.ticks) out.push(line(ml, Y(v), x1, Y(v), pal.grid), T(ml - 7, Y(v) + 4, words.num(v), { fill: pal.muted, anchor: "end" }));
  R.series.forEach((s, j) => {
    const left = ml + j * (pw + gap), X = i => left + (nx === 2 ? pw * (i ? 0.77 : 0.23) : (i + 0.5) * slot), own = R.folk.filter(p => p.s === j), same = new Map();
    for (const p of own) { const k = p.v.join("|"); if (!same.has(k)) same.set(k, { ...p, n: 0 }); same.get(k).n++; }
    const paths = [...same.values()].sort((a, b) => a.n - b.n), heavy = Math.min(1.7, 9 / Math.max(1, ...paths.map(p => p.n)));
    if (tag) out.push(T(left + pw / 2, 14, `${words.level(s)}`, { size: F.axis, fill: pal.ink, bold: true }));
    for (let i = 0; i < nx; i++) if (!small) out.push(line(X(i), tag + 6, X(i), tag + ph, pal.line));
    for (const p of paths) out.push(tipped(g, words.tipPath && words.tipPath(p, p.n), `<polyline fill="none" stroke="${tone(way(p))}" stroke-opacity="${small ? 0.4 : 0.45}" stroke-width="${n1((small ? 0.8 : 1.3) + (p.n - 1) * heavy)}" stroke-linejoin="round" stroke-linecap="round" points="${p.v.map((v, i) => `${n1(X(i))},${n1(Y(v))}`).join(" ")}"/>`));
    if (def.stat !== "none" || small) {
      const means = cells.map(l => l[j].mean).map((m, i) => (def.stat === "med" ? cells[i][j].med : m));
      if (means.every(m => m != null)) {
        out.push(`<polyline fill="none" stroke="${pal.chartBg}" stroke-width="${small ? 4 : 7}" points="${means.map((m, i) => `${n1(X(i))},${n1(Y(m))}`).join(" ")}"/><polyline fill="none" stroke="${pal.ink}" stroke-width="${small ? 2 : 3}" stroke-linejoin="round" points="${means.map((m, i) => `${n1(X(i))},${n1(Y(m))}`).join(" ")}"/>`);
        means.forEach((m, i) => {
          // The number stands beside the first and the last dot; in between, and where there is no room, over it
          const room = i === last ? left + pw + (j === np - 1 ? PAD - 2 : gap / 2) - X(i) : i ? 0 : X(i) - left + (j ? gap / 2 : 0), away = small || widthOf(words.mean(m), 15) * 1.05 + 12 > room ? 0 : i === last ? 12 : -12;
          out.push(tipped(g, words.tipGroup && words.tipGroup(R.xs[i], s, cells[i][j]), dot(X(i), Y(m), small ? 3 : 6, pal.ink, ring(pal)) + (small || !def.parts.values ? "" : T(X(i) + away, Y(m) + (away ? 5 : -12), words.mean(m), { size: 15, fill: pal.ink, anchor: away > 0 ? "start" : away ? "end" : "middle", bold: true, extra: ` paint-order="stroke" stroke="${pal.chartBg}" stroke-width="4"` }))));
        });
      }
    }
    labels.forEach((ls, i) => ls.forEach((l, k) => out.push(T(X(i), tag + ph + 18 + k * 15, l, { fill: pal.ink }))));
  });
  if (!small) out.push(guide(g, Y, "v", ml, x1), side.html(tag, ph), base.html(tag + ph + under - base.h - 4));
  return { h: small ? want : tag + ph + under, html: out.join("") };
}
function moveLegend(g) {
  const { R, pal, c, words } = g, tone = c.mono ? [pal.ink, pal.muted, pal.dot] : [pal.cats[0], pal.dot, pal.cats[1]];
  return [["up", 0], ["same", 1], ["down", 2]].map(([k, i]) => ({ label: words.move(k, R.moves[k]), mark: (x, y) => line(x - 1, y - 4.5, x + 14, y - 4.5, tone[i], 3, ' stroke-opacity=".7" stroke-linecap="round"') }));
}

const SHAPES = [
  (x, y, r) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}"`,
  (x, y, r) => `<path d="M${n1(x - r)} ${n1(y + r * 0.85)}h${n1(2 * r)}l${n1(-r)} ${n1(-1.9 * r)}z"`,
  (x, y, r) => `<rect x="${n1(x - r * 0.88)}" y="${n1(y - r * 0.88)}" width="${n1(r * 1.76)}" height="${n1(r * 1.76)}" rx="1"`,
  (x, y, r) => `<path d="M${n1(x)} ${n1(y - r * 1.25)}l${n1(r * 1.25)} ${n1(r * 1.25)}l${n1(-r * 1.25)} ${n1(r * 1.25)}l${n1(-r * 1.25)} ${n1(-r * 1.25)}z"`,
];
function scatter(g, want) {
  const { R, def, W, pal, small, words, c } = g, T = small ? () => "" : text, axis = axisNames(g, words.xOf, words.yOf), side = sideName(g, axis.y, want ? want - 60 : Math.max(230, Math.min(400, W * 0.56))), ml = small ? 10 : 58 + side.w, x1 = W - (small ? 10 : 20), base = baseName(g, axis.x, ml, x1), under = small ? 6 : 24 + base.h, top = !small && def.fit && !R.group && R.fits[0] ? 22 : 0;
  const ph = want ? Math.max(small ? 20 : 140, want - under - top) : Math.max(230, Math.min(400, W * 0.56)), px = R.pts.map(p => p.x), py = R.pts.map(p => p.y);
  const ax = axisOf(R.x.axis, px, { px: x1 - ml, gap: 56 }), ay = axisOf(R.y.axis, py, { px: ph, gap: 36 }), pad = small ? 7 : 14, X = scale(ax.lo, ax.hi, ml + pad, x1 - pad), Y = scale(ay.lo, ay.hi, (small ? want - 6 : ph) - pad, (small ? 6 : 4) + pad), out = [];
  if (!small) { for (const v of ax.ticks) out.push(line(X(v), 4, X(v), ph, pal.grid), T(X(v), ph + 17, words.numX(v), { fill: pal.muted })); for (const v of ay.ticks) out.push(line(ml, Y(v), x1, Y(v), pal.grid), T(ml - 7, Y(v) + 4, words.numY(v), { fill: pal.muted, anchor: "end" })); out.push(line(ml, ph, x1, ph, pal.line), line(ml, 4, ml, ph, pal.line)); }
  const at = new Map();
  for (const p of R.pts) { const k = `${p.x}|${p.y}|${p.s}`; if (!at.has(k)) at.set(k, { ...p, n: 0 }); at.get(k).n++; }
  const spots = [...at.values()].sort((a, b) => b.n - a.n), most = Math.max(...spots.map(p => p.n)), r0 = small ? 2.6 : 5, grow = most > 1 ? Math.min(1, (small ? 5 : 13) / (r0 * Math.sqrt(most))) : 1, col = s => (R.group ? c.group(R.series[s]) : c.main), form = s => SHAPES[R.group ? R.series[s].c % SHAPES.length : 0];
  if (def.fit) R.fits.forEach((f, s) => {
    if (!f) return;
    const own = R.pts.filter(p => p.s === s).map(p => p.x);
    let a = Math.min(...own), b = Math.max(...own);
    const y = v => f.a + f.b * v, clip = v => (f.b ? Math.max(Math.min(v, Math.max((ay.lo - f.a) / f.b, (ay.hi - f.a) / f.b)), Math.min((ay.lo - f.a) / f.b, (ay.hi - f.a) / f.b)) : v);
    a = clip(a); b = clip(b);
    if (b > a) out.push(line(X(a), Y(y(a)), X(b), Y(y(b)), R.group ? col(s) : pal.ink, small ? 1.25 : 2, ' stroke-opacity=".85"'));
  });
  for (const p of spots) { const r = Math.max(small ? 1.8 : 3.6, r0 * Math.sqrt(p.n) * grow); out.push(tipped(g, words.tipSpot && words.tipSpot(p, p.n), dot(X(p.x), Y(p.y), Math.max(r, small ? 0 : 11), pal.chartBg, HIT) + form(p.s)(X(p.x), Y(p.y), r) + ` fill="${col(p.s)}" fill-opacity=".72"${ring(pal, small ? 0.6 : 1.5)}/>`)); }
  if (!small) out.push(side.html(0, ph), base.html(ph + 20));
  const r = top ? T(x1, 15, words.r(R.fits[0].r), { size: 15, fill: pal.ink, anchor: "end", bold: true }) : "";
  return { h: small ? want : top + ph + under, html: top ? `${r}<g transform="translate(0 ${top})">${out.join("")}</g>` : out.join("") };
}
const pointLegend = g => (g.R.group ? g.R.series.map((l, s) => ({ label: g.def.fit && g.R.fits[s] ? g.words.withR(g.words.level(l), g.R.fits[s].r) : g.words.level(l), mark: (x, y) => SHAPES[l.c % SHAPES.length](x + 6, y - 4.5, 5.5) + ` fill="${g.c.group(l)}"/>` })) : []);

/** Which numbers go together: r of each pair, below the diagonal; the diagonal names the columns. */
function matrix(g, want) {
  const { R, W, pal, small, words, c } = g, T = small ? () => "" : text, n = Math.min(small ? 7 : 30, R.xs.length), names = small ? [] : R.xs.map(x => linesOf(words.place(x), Math.min(W * 0.4, 320), F.axis, 2)), lw = small ? 0 : Math.max(24, ...names.flat().map(l => widthOf(l, F.axis)));
  const x0 = small ? (W - want + 12) / 2 : PAD + lw + 12, cw = small ? (want - 12) / n : Math.min(66, (W - PAD - x0) / n), least = small ? 0 : Math.max(32, ...names.map(l => l.length * 17 + 6)), ch = small ? cw : want ? Math.max(least, Math.min(cw, (want - 8) / n)) : Math.max(least, Math.min(cw, 46)), out = [], y0 = small ? 6 : 2;
  const [hp, cp] = hueOf(c.mono ? grey(pal) : pal.cats[0]), [hn, cn] = hueOf(c.mono ? grey(pal) : pal.cats[1]), dark = isDark(pal), shade = r => { const p = Math.min(1, Math.abs(r)); return dark ? colour(0.3 + 0.44 * p, (r < 0 ? cn : cp) * p, r < 0 ? hn : hp) : colour(0.955 - 0.42 * p, (r < 0 ? cn : cp) * p, r < 0 ? hn : hp); };
  for (let i = 0; i < n; i++) {
    const y = y0 + i * ch;
    if (!small) names[i].forEach((l, k) => out.push(T(x0 - 12, y + ch / 2 + 5 + (k - (names[i].length - 1) / 2) * 17, l, { size: F.axis, fill: pal.ink, anchor: "end" })));
    for (let j = 0; j <= i; j++) {
      const f = R.r[i][j], x = x0 + j * cw;
      if (i === j) { out.push(rect(x + 1, y + 1, cw - 2, ch - 2, pal.grid, ' rx="3"') + T(x + cw / 2, y + ch / 2 + 4.5, words.tag ? words.tag(R.xs[i]) : "", { size: F.tick, fill: pal.muted, bold: true })); continue; }
      const fill = f ? shade(f.r) : pal.chartBg, full = f && words.r2 ? words.r2(f.r) : "—", s = widthOf(full, cw < 44 ? F.small : F.axis) + 3 > cw ? full.replace(/0(?=\.)/, "") : full;      // .67 where 0.67 has no room
      out.push(tipped(g, f && words.tipPair && words.tipPair(R.xs[j], R.xs[i], f), rect(x + 1, y + 1, cw - 2, ch - 2, fill, ' rx="3"') + T(x + cw / 2, y + ch / 2 + 4.7, s, { size: cw < 44 ? F.small : F.axis, fill: f ? over(fill) : pal.muted, bold: !!f && Math.abs(f.r) >= 0.4 })));
    }
  }
  return { h: small ? want : y0 + n * ch + 6, html: out.join("") };
}

const DRAW = { bar: bars, column: columns, donut, stack: stacked, likert: stacked, heat, cloud, rate: (g, want) => (upright(g) ? columns : bars)(g, want), hist: panels, dots: panels, box: glyphs, violin: glyphs, mean: glyphs, pair: slopes, scatter, corr: matrix };
const LEGEND = { bar: bandLegend, column: bandLegend, rate: bandLegend, stack: answerLegend, likert: answerLegend, box: seriesLegend, violin: seriesLegend, mean: seriesLegend, pair: moveLegend, scatter: pointLegend };

/** The words of one question as a cloud alone, from their numbers: [{ w, k, n }] of keywords(). For the card of the question
 *  (js/survey/panel.js): each word carries its key in data-word. tip(word): what it says under the pointer. */
export function cloudSvg(list, { width = 720, pal = LIGHT, tip = null } = {}) {
  if (!list.length) return "";
  const R = { kind: "cloud", vars: [], all: [], cats: list.map((x, i) => ({ id: x.k || x.w.toLowerCase(), key: "", label: x.w, c: i })), bands: [{ cells: list.map(x => ({ k: x.n })) }] };
  const def = { mark: [], color: "" }, W = Math.max(280, Math.round(width)), plot = cloud({ R, def, pal, W, small: false, keyed: true, words: tip ? { tipShare: c => tip(list[c.c]) } : {}, c: coloursOf(R, def, pal) }, 0), H = Math.ceil(plot.h);
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" aria-hidden="true">${plot.html}</svg>`;
}

// The chart of 条件別の集計 (js/survey/analysis.js) as an SVG string, like the class charts of the experiments
// (js/charts.js): means as bars or lines with their SD (or SE, 95 % CI) and one dot per respondent, the shares of all
// answers stacked to 100 %, or a table of shaded cells. The same function draws the page (colours of the theme) and the
// saved image (LIGHT).
//   anSvg(result, def, { width, pal, words, caption }) → "<svg …>"
//     result: analyse(); words: the texts on the axes and in the tips, already in the page's language (chartWords in
//     js/survey/analysis-card.js); caption: what the bars and dots are, under the chart
// No DOM code.

import { FONT, esc, LIGHT } from "../charts.js";
import { plain } from "../wrap-ja.js";
import { widthOf, longest, linesOf, text } from "../svg-text.js";
import { errorOf } from "./analysis.js";

export const SERIES_MAX = 6;             // colours that stay apart; more series are shown as a table

/** Does the chart show the respondents' own values (dots)? */
export const showsDots = (r, def) => def.dots && ["bar", "line"].includes(formOf(r, def)) && r.cells.flat().some(c => c.n && !(r.share && c.k === 1));
/** How a result is drawn: "bar" | "line" | "stack" (all answers, 100 %) | "matrix" (shaded cells). */
export function formOf(r, def) {
  if (def.chart === "table" || r.series.filter(s => !s.other).length > SERIES_MAX) return "matrix";
  if (def.chart === "line") return "line";
  return r.all ? "stack" : "bar";
}

const F = { tick: 12, axis: 13, value: 13, small: 11 };

/** A round step that cuts a span into at most this many parts. */
export const nice = (span, most) => {
  const raw = span / most, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(k => k * p).find(k => k >= raw * 0.999);
};
export const ticksOf = (lo, hi, step) => { const out = []; for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-6; i++) out.push(+(i * step).toFixed(10)); return out; };

/** Decimals for the means of a result: shares have one; numbers as many as their size asks for. */
export function digitsOf(r) {
  if (r.share) return 1;
  const top = Math.max(0, ...r.cells.flat().map(c => (c.mean == null ? 0 : Math.abs(c.mean))));
  return top >= 100 ? 0 : top >= 10 ? 1 : 2;
}
export const fixed = (v, d) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(d).replace(/^-/, "−"));

/** The dots of one cell: side by side where the values are (nearly) the same, within `room`. → [{ x: from the middle, y, v }] */
export function spread(vals, yOf, r, room) {
  const rows = new Map();
  for (const v of [...vals].sort((a, b) => a.v - b.v || a.no - b.no)) {
    const y = yOf(v.v), k = Math.round(y / (2 * r));
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push({ y, v });
  }
  return [...rows.values()].flatMap(row => {
    const step = row.length > 1 ? Math.min(2 * r + 1, (room - 2 * r) / (row.length - 1)) : 0;
    return row.map((d, i) => ({ ...d, x: (i - (row.length - 1) / 2) * step }));
  });
}
/** The most values that are (nearly) the same in one cell. */
export const mostAlike = cells => Math.max(1, ...cells.map(c => { const m = new Map(); for (const { v } of c.vals) { const k = v.toFixed(2); m.set(k, (m.get(k) || 0) + 1); } return Math.max(0, ...m.values()); }));

export function anSvg(r, def, { width = 700, pal = LIGHT, words, caption = "" } = {}) {
  const form = formOf(r, def), err = form === "stack" || form === "matrix" ? "none" : def.err;
  const color = (s, j) => (s.other ? pal.dot : pal.cats[r.series.length === 1 ? 0 : j % SERIES_MAX]);
  const name = s => (s.other ? words.other : s.label);
  if (form === "matrix") return matrixSvg(r, { width, pal, words, caption, name });

  const nx = r.xs.length, ns = r.series.length, several = ns > 1;
  // A trial belongs to one level of a condition: one bar per trial, coloured by its level
  const nested = r.x.kind === "trial" && r.by && r.by.kind === "cond";
  const d = digitsOf(r), chance = form !== "stack" && def.chance && r.people ? r.chance : null;
  const ml = 58, mr = chance != null ? 56 : 14;
  const slotMin = Math.min(112, Math.max(form === "bar" && several && !nested ? ns * 13 + 14 : 26, ...r.xs.map(x => longest(name(x), F.tick) + 8)));
  const W = Math.round(Math.max(300, width, ml + mr + slotMin * nx)), pw = W - ml - mr, slot = pw / nx;

  // The legend, on top: the condition's name, then the levels with their colours
  const legend = [];
  let top = 10;
  if (several) {
    let lx = ml, ly = 0;
    const put = (html, w) => { if (lx + w > W - 6 && lx > ml) { lx = ml; ly++; } legend.push(html(lx, top + 12 + ly * 20)); lx += w; };
    if (words.legend) { const [s] = linesOf(words.legend, pw * 0.5, F.tick, 1); put((x, y) => text(x, y, s, { fill: pal.muted, anchor: "start" }), widthOf(s, F.tick) + 14); }
    r.series.forEach((s, j) => {
      const [label] = linesOf(name(s), Math.max(90, pw * 0.6), F.axis, 1), c = color(s, j);
      const mark = form === "line"
        ? (x, y) => `<line x1="${x}" x2="${x + 20}" y1="${y - 4}" y2="${y - 4}" stroke="${c}" stroke-width="2.5"/><circle cx="${x + 10}" cy="${y - 4}" r="4.5" fill="${c}"/>`
        : (x, y) => `<rect x="${x + 4}" y="${y - 11}" width="13" height="13" rx="2.5" fill="${c}"/>`;
      put((x, y) => mark(x, y) + text(x + 25, y, label, { size: F.axis, fill: pal.ink, anchor: "start" }), 25 + widthOf(label, F.axis) + 16);
    });
    top += 12 + (ly + 1) * 20;
  }

  // Under the plot: the levels, the name of the axis, what the bars and dots are
  const ticksX = r.xs.map(x => linesOf(name(x), Math.max(20, slot - 6), F.tick));
  const under = Math.max(1, ...ticksX.map(l => l.length)) * 15, axisX = linesOf(words.x, pw, F.axis, 2), notes = caption ? linesOf(caption, W - 16, F.tick, 4) : [];
  const ph = Math.max(190, Math.min(300, Math.round(W * 0.42)));
  const H = Math.ceil(top + ph + 8 + under + 8 + axisX.length * 17 + (notes.length ? 8 + notes.length * 17 : 0) + 6);

  // The value axis. A share goes from 0 to 100; an SD may reach beyond, and is drawn where it is.
  const cells = r.cells.flat(), has = cells.filter(c => c.mean != null);
  const reach = has.flatMap(c => { const e = errorOf(c, err) || 0; return [c.mean - e, c.mean + e]; });
  // Dots only where a respondent's value is a mean of its own: with one trial it is 0 or 100 for everybody
  const dotted = c => def.dots && form !== "stack" && !(r.share && c.k === 1), dots = has.some(dotted);
  const seen = has.filter(dotted).flatMap(c => c.vals.map(v => v.v));
  let lo, hi, ticks, base;
  if (r.share) { lo = Math.min(0, ...reach); hi = Math.max(100, ...reach); ticks = ticksOf(0, 100, 20); base = 0; }
  else if (r.range) {
    [lo, hi] = r.range; base = lo;
    ticks = ticksOf(lo, hi, hi - lo <= 10 ? 1 : nice(hi - lo, 6));
    lo = Math.min(lo, ...reach); hi = Math.max(hi, ...reach);
  } else {
    const all = [...reach, ...seen];
    lo = all.length ? Math.min(...all) : 0; hi = all.length ? Math.max(...all) : 1;
    if (form === "bar") { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    if (hi - lo < 1e-9) { lo = form === "bar" ? lo : lo - 1; hi += 1; }
    const step = nice(hi - lo, 6);
    if (form !== "bar" || lo < 0) lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    ticks = ticksOf(lo, hi, step);
    base = lo <= 0 && hi >= 0 ? 0 : lo;
  }
  const pitch = nested || form === "line" || !several ? slot : (Math.min(slot * 0.8, ns * 78) + 3) / ns;
  const longText = Math.max(0, ...has.map(c => widthOf(fixed(c.mean, d) + (r.share ? "%" : ""), F.value)));
  const shortText = Math.max(0, ...has.map(c => widthOf(fixed(c.mean, d), F.value)));
  const roundText = Math.max(0, ...has.map(c => widthOf(fixed(c.mean, 0), F.value)));
  const label = form === "line" && several ? "" : longText + 5 <= pitch ? "long" : shortText + 4 <= pitch ? "short" : r.share && roundText + 4 <= pitch ? "round" : "";
  const valueText = v => (label === "long" ? fixed(v, d) + (r.share ? "%" : "") : fixed(v, label === "round" ? 0 : d));
  const head = form === "stack" ? 4 : label ? 24 : 10, foot = lo < base - 1e-9 ? 6 : 0;
  const Y = v => top + head + (1 - (v - lo) / (hi - lo)) * (ph - head - foot);
  const mid = i => ml + (i + 0.5) * slot, bottom = top + ph;

  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" role="img">`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="${pal.chartBg}"/>` + legend.join("");
  for (const v of ticks) {
    const y = Y(v);
    s += `<line x1="${ml}" x2="${ml + pw}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${pal.grid}"/>` + text(ml - 7, y + 4, fixed(v, Number.isInteger(+v.toFixed(6)) ? 0 : v.toString().split(".")[1].length), { fill: pal.muted, anchor: "end" });
  }

  // How wide the bars and how large the dots are: the same in the whole chart
  const group = form === "stack" ? Math.min(slot * 0.66, 110) : nested || !several ? Math.min(slot * 0.56, 84) : Math.min(slot * 0.8, ns * 78);
  const bw = several && !nested && form === "bar" ? Math.max(4, (group - (ns - 1) * 3) / ns) : group;
  // Lines side by side only where their error bars or dots would lie on each other
  const apart = form !== "line" || !several ? 0 : dots ? Math.min(26, (slot * 0.7) / ns) : has.some(c => errorOf(c, err) != null) ? Math.min(9, slot * 0.1) : 0;
  const room = form === "line" ? (several ? apart * 0.85 : Math.min(slot / 2.6, 80)) : !several || nested ? Math.min(slot * 0.86, 170) : bw;
  const rDot = Math.max(1.9, Math.min(form === "line" ? 3 : 4, (room / mostAlike(cells.filter(dotted))) * 0.6));
  const at = (i, j) => (form === "line" ? mid(i) + (j - (ns - 1) / 2) * apart
    : nested || !several ? mid(i) : mid(i) - group / 2 + j * (bw + 3) + bw / 2);
  const tip = (i, j) => { const c = r.cells[i][j]; return words.tip(name(r.xs[i]), several ? name(r.series[j]) : "", c, fixed(c.mean, d), c.sd == null ? "" : fixed(c.sd, d)); };
  const whisker = (x, c, stroke, w = 1.75) => {
    const e = errorOf(c, err);
    if (e == null || c.mean == null) return "";
    const y1 = Y(c.mean - e), y2 = Y(c.mean + e), cap = Math.min(7, Math.max(3, bw * 0.16));
    const L = (a, b, p, q) => `<line x1="${a.toFixed(1)}" x2="${b.toFixed(1)}" y1="${p.toFixed(1)}" y2="${q.toFixed(1)}" stroke="${stroke}" stroke-width="${w}"/>`;
    return L(x, x, y1, y2) + L(x - cap, x + cap, y1, y1) + L(x - cap, x + cap, y2, y2);
  };
  const points = (x, c, fill, opacity) => spread(c.vals, Y, rDot, room).map(p => `<circle cx="${(x + p.x).toFixed(1)}" cy="${p.y.toFixed(1)}" r="${rDot.toFixed(2)}" fill="${fill}" fill-opacity="${opacity}"/>`).join("");
  const valueAt = (x, c) => {
    if (!label || c.mean == null) return "";
    const over = Math.min(Y(c.mean + (errorOf(c, err) || 0)), dotted(c) && c.vals.length ? Math.min(...c.vals.map(v => Y(v.v))) - rDot : Infinity);
    return text(x, over - 7, valueText(c.mean), { size: F.value, fill: pal.ink, bold: true, extra: ` paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3"` });
  };

  if (form === "stack") {
    r.xs.forEach((x, i) => {
      let up = 0;
      r.series.forEach((sr, j) => {
        const c = r.cells[i][j];
        if (!c.mean) return;
        const y1 = Y(up), y2 = Y(up + c.mean), h = Math.max(1, y1 - y2 - (up + c.mean < 99.99 ? 2 : 0));
        up += c.mean;
        s += `<g><title>${esc(plain(tip(i, j)))}</title><rect x="${(mid(i) - bw / 2).toFixed(1)}" y="${(y1 - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${color(sr, j)}"/>`;
        const num = Math.round(c.mean) + (bw >= 40 ? "%" : "");
        if (h >= 19 && widthOf(num, F.axis) + 6 <= bw) s += text(mid(i), y1 - h / 2 + 5, num, { size: F.axis, fill: pal.chartBg, bold: true });
        s += "</g>";
      });
    });
  } else {
    if (form === "bar") {
      r.xs.forEach((x, i) => r.series.forEach((sr, j) => {
        const c = r.cells[i][j];
        if (c.mean == null) return;
        const cx = at(i, j), y = Y(c.mean), y0 = Y(base), col = color(sr, j);
        const topY = Math.min(y, y0), h = Math.abs(y0 - y);
        // With the respondents' dots on it the bar steps back: a light fill, and its mean as a line
        s += `<g><title>${esc(plain(tip(i, j)))}</title><rect x="${(cx - bw / 2).toFixed(1)}" y="${topY.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, h).toFixed(1)}" fill="${col}"${dotted(c) ? ' fill-opacity=".26"' : ""}/>`;
        if (dotted(c)) s += `<line x1="${(cx - bw / 2).toFixed(1)}" x2="${(cx + bw / 2).toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${col}" stroke-width="3"/>` + points(cx, c, col, 0.5);
        s += whisker(cx, c, pal.ink) + valueAt(cx, c) + "</g>";
      }));
    } else {
      r.series.forEach((sr, j) => {
        const col = color(sr, j), got = r.cells.map((line, i) => ({ i, c: line[j] })).filter(p => p.c.mean != null);
        for (const p of got) if (dotted(p.c)) s += points(at(p.i, j), p.c, col, 0.3);
        if (got.length > 1) s += `<polyline fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" points="${got.map(p => `${at(p.i, j).toFixed(1)},${Y(p.c.mean).toFixed(1)}`).join(" ")}"/>`;
        for (const p of got) {
          const x = at(p.i, j);
          s += `<g><title>${esc(plain(tip(p.i, j)))}</title>${whisker(x, p.c, several ? col : pal.ink)}<circle cx="${x.toFixed(1)}" cy="${Y(p.c.mean).toFixed(1)}" r="5.5" fill="${col}" stroke="${pal.chartBg}" stroke-width="2"/><circle cx="${x.toFixed(1)}" cy="${Y(p.c.mean).toFixed(1)}" r="13" fill="transparent"/>${valueAt(x, p.c)}</g>`;
        }
      });
    }
    if (chance != null) {
      const y = Y(chance), tag = words.chance.split("\n");
      s += `<line x1="${ml}" x2="${ml + pw}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${pal.muted}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
      tag.forEach((l, k) => { s += text(ml + pw + 5, y + 4 + (k - (tag.length - 1) / 2) * 13, l, { size: F.small, fill: pal.muted, anchor: "start" }); });
    }
  }

  s += `<line x1="${ml}" x2="${ml}" y1="${top}" y2="${bottom}" stroke="${pal.line}"/><line x1="${ml}" x2="${ml + pw}" y1="${Y(base).toFixed(1)}" y2="${Y(base).toFixed(1)}" stroke="${pal.dot}"/>`;
  ticksX.forEach((ls, i) => ls.forEach((l, k) => { s += text(mid(i), bottom + 18 + k * 15, l, { fill: pal.ink }); }));
  if (!has.length && words.none) linesOf(words.none, pw - 20, F.axis).forEach((l, k) => { s += text(ml + pw / 2, top + ph / 2 + k * 19, l, { size: F.axis, fill: pal.muted }); });
  axisX.forEach((l, k) => { s += text(ml + pw / 2, bottom + 8 + under + 16 + k * 17, l, { size: F.axis, fill: pal.ink }); });
  const [yName] = linesOf(words.y, ph + 10, F.axis, 1);
  s += `<text transform="translate(15 ${(top + ph / 2).toFixed(1)}) rotate(-90)" font-size="${F.axis}" text-anchor="middle" fill="${pal.ink}">${esc(yName)}</text>`;
  notes.forEach((l, k) => { s += text(W / 2, H - 8 - (notes.length - 1 - k) * 17, l, { fill: pal.muted }); });
  return s + "</svg>";
}

/** Means as numbers in cells, shaded by their size: many answers or levels, such as a table of confusions. */
function matrixSvg(r, { width, pal, words, caption, name }) {
  const ns = r.series.length, d = digitsOf(r), several = ns > 1;
  const rowW = Math.min(150, Math.max(48, ...r.xs.map(x => widthOf(name(x), F.axis) + 12))), yName = 24;
  const colMin = Math.min(96, Math.max(44, ...r.series.map(s => longest(name(s), F.tick) + 8)));
  const W = Math.round(Math.max(300, width, yName + rowW + colMin * ns + 8)), cw = Math.min(110, (W - yName - rowW - 8) / ns), ch = 34, ml = yName + rowW;
  const heads = r.series.map(s => (several ? linesOf(name(s), cw - 6, F.tick) : []));
  const headH = several ? Math.max(1, ...heads.map(h => h.length)) * 15 + 6 : 0, title = several && words.legend ? linesOf(words.legend, cw * ns, F.axis, 1) : [];
  const top = 10 + title.length * 20 + headH, notes = caption ? linesOf(caption, W - 16, F.tick, 4) : [];
  const H = Math.ceil(top + r.xs.length * ch + 10 + (several ? 0 : 20) + (notes.length ? 6 + notes.length * 17 : 0) + 6);
  const means = r.cells.flat().map(c => c.mean).filter(v => v != null);
  const [lo, hi] = r.share ? [0, 100] : r.range || [Math.min(...means, 0), Math.max(...means, 1)];
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" role="img"><rect x="0" y="0" width="${W}" height="${H}" fill="${pal.chartBg}"/>`;
  title.forEach(l => { s += text(ml + cw * ns / 2, 24, l, { size: F.axis, fill: pal.ink }); });
  heads.forEach((ls, j) => ls.forEach((l, k) => { s += text(ml + (j + 0.5) * cw, top - 8 - (ls.length - 1 - k) * 15, l, { fill: pal.ink }); }));
  r.xs.forEach((x, i) => {
    const y = top + i * ch, [label] = linesOf(name(x), rowW - 8, F.axis, 1);
    s += text(ml - 8, y + ch / 2 + 5, label, { size: F.axis, fill: pal.ink, anchor: "end" });
    r.series.forEach((sr, j) => {
      const c = r.cells[i][j], p = c.mean == null || hi === lo ? 0 : Math.max(0, Math.min(1, (c.mean - lo) / (hi - lo)));
      const box = `x="${(ml + j * cw + 1.5).toFixed(1)}" y="${y + 1.5}" width="${(cw - 3).toFixed(1)}" height="${ch - 3}" rx="3"`;
      s += `<g><title>${esc(plain(words.tip(name(x), several ? name(sr) : "", c, fixed(c.mean, d), c.sd == null ? "" : fixed(c.sd, d))))}</title><rect ${box} fill="${pal.grid}" fill-opacity=".45"/>`
        + `<rect ${box} fill="${pal.cats[0]}" fill-opacity="${(p * 0.62).toFixed(3)}"/>${text(ml + (j + 0.5) * cw, y + ch / 2 + 5, fixed(c.mean, d), { size: F.axis, fill: c.mean == null ? pal.muted : pal.ink, bold: p >= 0.5 })}</g>`;
    });
  });
  const [side] = linesOf(words.x, Math.max(60, r.xs.length * ch), F.axis, 1);
  s += `<text transform="translate(15 ${(top + r.xs.length * ch / 2).toFixed(1)}) rotate(-90)" font-size="${F.axis}" text-anchor="middle" fill="${pal.ink}">${esc(side)}</text>`;
  if (!several) s += text(ml + cw * ns / 2, top + r.xs.length * ch + 18, words.y, { size: F.axis, fill: pal.ink });
  notes.forEach((l, k) => { s += text(W / 2, H - 8 - (notes.length - 1 - k) * 17, l, { fill: pal.muted }); });
  return s + "</svg>";
}

// Class charts as SVG strings. Ported from the class version (exp_class.html, 2026-11-27):
// xy (conditions on a number axis), cat (conditions as items), and the presented × answered matrix.
// grid (2026-12-24): two conditions as rows and columns; each cell shows how many people gave each answer.
// Colours come from a palette: on screen it is read from the CSS tokens; saved images use LIGHT.

import { erbN, signed, fmt, conds, catLabel } from "./stats.js";
import { esc, widthOf, linesOf } from "./svg-text.js";
export { esc };

export const FONT = "Hiragino Sans, Hiragino Kaku Gothic ProN, Yu Gothic UI, Meiryo, Noto Sans JP, system-ui, sans-serif";

export const LIGHT = {
  chartBg: "#FBFCFE", line: "#CBD5E1", grid: "#E4E9F0", ink: "#1F2937", muted: "#5A6474",
  accent: "#E04B0B", accentSoft: "#F8D5C4", blue: "#0070C0", dot: "#94A3B8", gray: "#6B7280",
  // Series told apart by colour only (--cat-1 … in css/tokens.css), always taken in this order: neighbours stay apart
  // for people with colour vision deficiencies as well (checked for both themes, 2026-12-25)
  cats: ["#0070C0", "#E04B0B", "#0E9F8E", "#8A4FBF", "#B07A00", "#C2307A"],
};

/** The palette of the current theme, read from the CSS tokens. */
export function palette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fb) => (cs.getPropertyValue(name).trim() || fb);
  return {
    chartBg: v("--chart-bg", LIGHT.chartBg), line: v("--line", LIGHT.line), grid: v("--grid", LIGHT.grid),
    ink: v("--ink", LIGHT.ink), muted: v("--muted", LIGHT.muted), accent: v("--accent", LIGHT.accent),
    accentSoft: v("--accent-soft", LIGHT.accentSoft), blue: v("--blue", LIGHT.blue), dot: v("--dot", LIGHT.dot),
    gray: v("--muted", LIGHT.gray), cats: LIGHT.cats.map((c, i) => v(`--cat-${i + 1}`, c)),
  };
}

const niceLog = (lo, hi) => {
  const out = [];
  for (let p = Math.floor(Math.log10(lo)); p <= Math.ceil(Math.log10(hi)); p++) {
    for (const k of [1, 2, 5]) { const v = k * Math.pow(10, p); if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); }
  }
  return out;
};

/** A part of a bar, w × h, with rounded corners where the bar ends (l, r: the radius on the left and on the right). */
function barPart(x, y, w, h, l, r) {
  const turn = (q, dx, dy) => (q ? `a${q} ${q} 0 0 1 ${dx} ${dy}` : ""), n = v => +v.toFixed(2);
  return `M${n(x + l)} ${n(y)}H${n(x + w - r)}${turn(n(r), n(r), n(r))}V${n(y + h - r)}${turn(n(r), -n(r), n(r))}`
    + `H${n(x + l)}${turn(n(l), -n(l), -n(l))}V${n(y + l)}${turn(n(l), n(l), -n(l))}z`;
}

/**
 * The grid chart. Each cell is one condition: a tile in the colour of the most common answer, deeper the more people
 * gave it, with that answer and its share. The bar in it is all the people by their answers, from left to right in the
 * order of chart.answers. A tie has no colour. Narrow tiles go without the name of the answer (the legend has it) and
 * without the % sign (the note under the chart has it).
 * All numbers are in the table below it.
 */
function gridSvg(st, spec, { width, t, pal }) {
  const ch = spec.chart, W = Math.max(300, Math.min(760, Math.round(width))), nar = W < 460;
  const m = { l: nar ? 46 : 62, r: nar ? 4 : 12, t: 44, b: 74 }, gap = nar ? 4 : 6, fT = nar ? 13 : 14, fA = 13;
  const nx = ch.xs.length, w = (W - m.l - m.r) / nx, h = nar ? 68 : 88, ph = h * ch.ys.length, H = m.t + ph + m.b;
  const col = a => pal[a.color], names = ch.answers.map(a => t(a.label)), round = nar ? 8 : 10;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" role="img">`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="${pal.chartBg}"/>`;
  // The legend stands above: it is what the colours are read by
  let lx = m.l + gap / 2;
  ch.answers.forEach((a, i) => {
    s += `<rect x="${lx.toFixed(1)}" y="13" width="13" height="13" rx="3.5" fill="${col(a)}"/><text x="${(lx + 19).toFixed(1)}" y="24.5" font-size="${fA}" fill="${pal.ink}">${esc(names[i])}</text>`;
    lx += 19 + widthOf(names[i], fA) + 20;
  });
  st.grid.forEach((r, k) => {
    const x = m.l + (k % nx) * w + gap / 2, y = m.t + Math.floor(k / nx) * h + gap / 2, bw = w - gap, bh = h - gap, cx = (x + bw / 2).toFixed(1);
    const p = r.c.map(v => (r.n ? Math.round(v / r.n * 100) : 0)), max = Math.max(...r.c), top = r.c.indexOf(max);
    const one = r.n > 0 && r.c.lastIndexOf(max) === top, tile = fill => `<rect x="${x.toFixed(1)}" y="${y}" width="${bw.toFixed(1)}" height="${bh}" rx="${round}" ${fill}/>`;
    s += `<g><title>${esc(r.label)}: ${ch.answers.map((a, i) => `${esc(names[i])} ${r.c[i]} (${p[i]}%)`).join(", ")}</title>`;
    s += one ? tile(`fill="${col(ch.answers[top])}" fill-opacity="${(0.12 + 0.34 * Math.max(0, (max / r.n - 1 / 3) * 1.5)).toFixed(2)}"`) : tile(`fill="${pal.grid}" fill-opacity="0.55"`);
    if (!r.n) { s += `<text x="${cx}" y="${y + bh / 2 + 5}" font-size="14" text-anchor="middle" fill="${pal.muted}">—</text></g>`; return; }
    if (!nar) s += `<text x="${cx}" y="${y + 21}" font-size="12" text-anchor="middle" fill="${pal.ink}">${esc(one ? names[top] : t("chart.tie"))}</text>`;
    s += `<text x="${cx}" y="${y + (nar ? 33 : 47)}" font-size="${nar ? 17 : 24}" font-weight="700" text-anchor="middle" fill="${pal.ink}">${p[top]}${nar ? "" : `<tspan font-size="14" dx="1">%</tspan>`}</text>`;
    const parts = r.c.map((v, i) => [v, i]).filter(([v]) => v), pad = nar ? 6 : 12, bar = nar ? 6 : 8, free = bw - 2 * pad - 2 * (parts.length - 1);
    let bx = x + pad;
    parts.forEach(([v, i], j) => {                          // 2 px between the colours; the ends are rounded, a very short one less
      const len = free * v / r.n, end = on => (on ? Math.min(3, len) : 0);
      s += `<path d="${barPart(bx, y + bh - (nar ? 15 : 19), len, bar, end(j === 0), end(j === parts.length - 1))}" fill="${col(ch.answers[i])}"/>`;
      bx += len + 2;
    });
    s += "</g>";
  });
  const yb = m.t + ph, mid = m.l + nx * w / 2;
  ch.ys.forEach((v, i) => { s += `<text x="${m.l - 7}" y="${(m.t + (i + 0.5) * h + fT * 0.36).toFixed(1)}" font-size="${fT}" font-weight="700" text-anchor="end" fill="${pal.ink}">${v}</text>`; });
  ch.xs.forEach((v, i) => { s += `<text x="${(m.l + (i + 0.5) * w).toFixed(1)}" y="${yb + fT + 6}" font-size="${fT}" font-weight="700" text-anchor="middle" fill="${pal.ink}">${v}</text>`; });
  // Under the numbers: what lies at each end of the axis; then its name
  s += `<text x="${m.l + gap / 2}" y="${yb + 39}" font-size="12" fill="${pal.muted}">${esc(t(ch.xEnds[0]))}</text>`
    + `<text x="${W - m.r - gap / 2}" y="${yb + 39}" font-size="12" text-anchor="end" fill="${pal.muted}">${esc(t(ch.xEnds[1]))}</text>`
    + `<text x="${mid}" y="${yb + 60}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t(ch.xLabel))}</text>`
    + `<text transform="translate(${fA + (nar ? 3 : 8)} ${m.t + ph / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t(ch.yLabel))}</text>`;
  return s + "</svg>";
}

/** The class chart. `recs` are parsed results, `st` comes from summarize(). */
export function chartSvg(recs, st, spec, { width = 700, t, pal = LIGHT } = {}) {
  const ch = spec.chart;
  if (ch.type === "grid") return gridSvg(st, spec, { width, t, pal });
  const W = Math.max(300, Math.min(760, Math.round(width))), nar = W < 460;
  const m = { l: nar ? 50 : 64, r: nar ? 14 : 22, t: nar ? 18 : 22, b: nar ? 74 : 78 };
  const fT = 12, fA = 13, fN = 11;
  const plotS = ch.series.filter(s => s.plot !== false);
  const col = c => pal[c] || c;

  // The legend, between the plot and the name of the axis: in as many rows as it needs
  const line = (c, w, dash = "") => (x, y) => `<line x1="${x}" x2="${x + 20}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
  const ends = ch.swap ? (x, y) => [0, 20].map(d => `<line x1="${x + d}" x2="${x + d}" y1="${y - 5}" y2="${y + 5}" stroke="${pal.ink}" stroke-width="2"/>`).join("")
    : (x, y) => `<line x1="${x + 6}" x2="${x + 6}" y1="${y - 7}" y2="${y + 7}" stroke="${pal.ink}" stroke-width="2"/>` + [-7, 7].map(d => `<line x1="${x + 1}" x2="${x + 11}" y1="${y + d}" y2="${y + d}" stroke="${pal.ink}" stroke-width="2"/>`).join("");
  const items = [
    ...(plotS.length > 1 ? plotS.map(sr => ({ label: t(sr.label), mark: line(col(sr.color), 3), gap: 26 })) : []),
    ch.ref && { label: t(ch.ref.label), mark: line(pal.dot, 2, "6 5"), gap: 26 },
    ch.swap ? { label: t("chart.ci"), mark: (x, y) => line(pal.ink, 2)(x, y) + ends(x, y), gap: 26 } : { label: t("chart.ci"), mark: ends, gap: 18 },
    ch.refLabel && { label: t(ch.refLabel), mark: line(pal.blue, 2, "5 4"), gap: 26 },
  ].filter(Boolean);
  let row = 0, lx = m.l;
  for (const q of items) {
    const w = q.gap + widthOf(q.label, fN);
    if (lx > m.l && lx + w > W - 4) { row++; lx = m.l; }
    Object.assign(q, { row, x: lx });
    lx += w + (nar ? 16 : 26);
  }
  m.b += row * 17;
  const H = (nar ? 340 : 420) + row * 17;

  // Value range (the measured value; on the horizontal axis when swap is set)
  let vals = [];
  recs.forEach(r => plotS.forEach(s => { if (r[s.id]) Object.values(r[s.id]).forEach(v => { if (isFinite(v)) vals.push(v); }); }));
  if (ch.type === "cat") ch.cats.forEach(c => { if (c.ref) vals.push(c.ref); });
  if (ch.fixed) vals.push(...Object.values(ch.fixed));
  if (ch.ref) ch.xs.forEach(x => vals.push(ch.ref.f(x)));
  const log = ch.yScale === "log";
  if (log) vals = vals.filter(v => v > 0);
  if (!vals.length) vals = log ? [1, 10] : [0, 10];
  const niceStep = span => [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(k => span / k <= 8) || 2000;
  let lo, hi, step;
  if (ch.yRange) { [lo, hi] = ch.yRange; step = niceStep(hi - lo); }
  else if (log) {
    lo = Math.pow(10, Math.floor(Math.log10(Math.min(...vals)) * 2) / 2);
    hi = Math.pow(10, Math.ceil(Math.log10(Math.max(...vals)) * 2) / 2);
  } else {
    lo = ch.zero === false ? Math.min(...vals) : Math.min(0, ...vals);
    hi = ch.zero === false ? Math.max(...vals) : Math.max(10, ...vals);
    const span = (hi - lo) || 10;
    step = niceStep(span * 1.1);
    lo = Math.floor((lo - span * 0.05) / step) * step;
    hi = Math.ceil((hi + span * 0.05) / step) * step;
  }
  if (nar && !ch.swap && !log && hi >= 1000) m.l += 10;   // room for four figures beside the name of the axis
  const vT = log ? (v => Math.log(v)) : (v => v);
  let cPos;
  if (ch.type === "cat") { const n = ch.cats.length; cPos = x => (ch.cats.findIndex(c => c.id === x) + 0.5) / n; }
  else {
    const tf = ch.xScale === "log" ? Math.log : ch.xScale === "erb" ? erbN : (v => v);
    const [a, b] = ch.xScale === "erb" ? ch.xRange : ch.xRange.map(tf);
    cPos = x => (tf(x) - a) / (b - a);
  }
  const vPos = v => (vT(v) - vT(lo)) / (vT(hi) - vT(lo));
  const clampV = v => Math.min(hi, Math.max(lo, v));
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const P = (c, v) => (ch.swap ? [m.l + vPos(v) * pw, m.t + (1 - cPos(c)) * ph] : [m.l + cPos(c) * pw, m.t + (1 - vPos(v)) * ph]);

  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" role="img">`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="${pal.chartBg}"/>`;
  s += `<rect x="${m.l}" y="${m.t}" width="${pw}" height="${ph}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  const vTicks = log ? niceLog(lo, hi) : (() => { const o = []; for (let v = lo; v <= hi + 1e-9; v += step) o.push(+v.toFixed(6)); return o; })();
  for (const v of vTicks) {
    const lab = log ? (v >= 1 ? String(v) : String(+v.toPrecision(1))) : (lo < 0 ? signed(v) : String(v));
    if (ch.swap) {
      const [x] = P(ch.xs[0], v);
      s += `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ph}" stroke="${pal.grid}"/>`;
      s += `<text x="${x}" y="${m.t + ph + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${lab}</text>`;
    } else {
      const [, y] = P(conds(ch)[0], v);
      s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${y}" y2="${y}" stroke="${!log && v === 0 ? pal.dot : pal.grid}"/>`;
      s += `<text x="${m.l - 8}" y="${y + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${lab}</text>`;
    }
  }
  const cTicks = ch.type === "cat" ? ch.cats.map(c => ({ id: c.id, label: catLabel(c, t) }))
    : (ch.xTicks || ch.xs).map(x => ({ id: x, label: ch.xTick ? ch.xTick(x) : x }));
  // Names of conditions side by side: a little smaller where there is no room for them
  const fC = ch.type === "cat" && !ch.swap ? Math.max(9.5, Math.min(fT, ...cTicks.flatMap(c => String(c.label).split("\n")).map(l => (pw / cTicks.length - 2) / (widthOf(l, 1) * 1.12)))) : fT;
  for (const c of cTicks) {
    if (ch.swap) {
      const [, y] = P(c.id, lo);
      s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${y}" y2="${y}" stroke="${pal.grid}"/>`;
      s += `<text x="${m.l - 8}" y="${y + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${esc(c.label)}</text>`;
    } else {
      const [x] = P(c.id, lo);
      if (ch.type !== "cat") s += `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ph}" stroke="${pal.grid}"/>`;
      String(c.label).split("\n").forEach((ln, k) => {
        s += `<text x="${x}" y="${m.t + ph + fT + 6 + k * (fT + 3)}" font-size="${+fC.toFixed(1)}" text-anchor="middle" fill="${pal.muted}">${esc(ln)}</text>`;
      });
    }
  }
  if (ch.mark) {
    const [x] = P(ch.mark.x, lo);
    s += `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ph}" stroke="${pal.accent}" stroke-dasharray="4 4" opacity=".55"/>`;
    s += `<text x="${x + 6}" y="${m.t + fN + 4}" font-size="${fN}" fill="${pal.accent}">${esc(t(ch.mark.label))}</text>`;
  }
  if (ch.hline) {
    const [, y] = P(conds(ch)[0], ch.hline.v);
    s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${y}" y2="${y}" stroke="${pal.dot}" stroke-dasharray="4 4"/>`;
    s += `<text x="${m.l + pw - 6}" y="${y - 6}" font-size="${fN}" text-anchor="end" fill="${pal.muted}">${esc(t(ch.hline.label))}</text>`;
  }
  if (ch.ref) {
    const pts = [];
    for (let x = ch.xRange[0]; x <= ch.xRange[1] + 1e-9; x += (ch.xRange[1] - ch.xRange[0]) / 40) {
      const v = ch.ref.f(x);
      if (v >= lo && v <= hi) pts.push(P(x, v));
    }
    s += `<polyline fill="none" stroke="${pal.dot}" stroke-width="2" stroke-dasharray="6 5" points="${pts.map(p => p.join(",")).join(" ")}"/>`;
  }

  if (ch.type === "cat") {
    const bw = pw / ch.cats.length;
    for (const sr of plotS) for (const r of st[sr.id]) {
      const [cx] = P(r.x, lo);
      if (ch.bars && r.v != null) {
        const [, y] = P(r.x, r.v), [, y0] = P(r.x, lo);
        s += `<rect x="${cx - bw * 0.28}" y="${y}" width="${bw * 0.56}" height="${Math.max(0, y0 - y)}" fill="${pal.accentSoft}"/>`;
      }
      if (r.ref) {
        const [, y] = P(r.x, r.ref);
        s += `<line x1="${cx - bw * 0.34}" x2="${cx + bw * 0.34}" y1="${y}" y2="${y}" stroke="${pal.blue}" stroke-width="2" stroke-dasharray="5 4"/>`;
      }
      // One dot per person, spread sideways by order (not random, so redraws do not move them)
      recs.forEach((rec, k) => {
        const v = rec[sr.id] && rec[sr.id][r.x];
        if (v == null || !isFinite(v) || (log && !(v > 0))) return;
        const jit = ((k * 0.6180339887) % 1 - 0.5) * bw * 0.44;
        const [, y] = P(r.x, clampV(v));
        s += `<circle cx="${cx + jit}" cy="${y}" r="4" fill="${col(sr.color)}" fill-opacity=".3"/>`;
      });
      if (r.ciLo != null) {
        const [, y1] = P(r.x, clampV(r.ciLo)), [, y2] = P(r.x, clampV(r.ciHi)), cap = bw * 0.07;
        s += `<line x1="${cx}" x2="${cx}" y1="${y1}" y2="${y2}" stroke="${pal.ink}" stroke-width="2"/>`
          + `<line x1="${cx - cap}" x2="${cx + cap}" y1="${y1}" y2="${y1}" stroke="${pal.ink}" stroke-width="2"/>`
          + `<line x1="${cx - cap}" x2="${cx + cap}" y1="${y2}" y2="${y2}" stroke="${pal.ink}" stroke-width="2"/>`;
      }
      if (r.v != null) {
        const [, y] = P(r.x, r.v);
        s += `<line x1="${cx - bw * 0.3}" x2="${cx + bw * 0.3}" y1="${y}" y2="${y}" stroke="${pal.ink}" stroke-width="3"/>`;
        const says = fmt(r.v) + (ch.unit === "%" ? "%" : ""), x = Math.min(cx + bw * 0.32, W - 4 - widthOf(says, fN + 1) * 1.15);
        s += `<text x="${x}" y="${y + fN * 0.35}" font-size="${fN + 1}" fill="${pal.ink}" font-weight="700" paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3">${says}</text>`;
      }
    }
  } else {
    plotS.forEach((sr, si) => {
      const c = col(sr.color);
      for (const rec of recs) {
        const o = Object.assign({}, ch.fixed || {}, rec[sr.id] || {});
        const pts = Object.keys(o).map(Number).filter(x => isFinite(o[x]) && (!log || o[x] > 0)).sort((a, b) => a - b)
          .map(x => P(x, clampV(o[x])));
        if (pts.length > 1) s += `<polyline fill="none" stroke="${c}" stroke-opacity=".18" stroke-width="1.5" points="${pts.map(p => p.join(",")).join(" ")}"/>`;
        for (const p of pts) s += `<circle cx="${p[0]}" cy="${p[1]}" r="2.5" fill="${c}" fill-opacity=".3"/>`;
      }
      const off = plotS.length > 1 ? (si - (plotS.length - 1) / 2) * 7 : 0;
      for (const r of st[sr.id]) {
        if (r.ciLo == null) continue;
        const a = P(r.x, clampV(r.ciLo)), b = P(r.x, clampV(r.ciHi));
        if (ch.swap) {
          const y = a[1] + off;
          s += `<line x1="${a[0]}" x2="${b[0]}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="2"/>`
            + `<line x1="${a[0]}" x2="${a[0]}" y1="${y - 5}" y2="${y + 5}" stroke="${c}" stroke-width="2"/>`
            + `<line x1="${b[0]}" x2="${b[0]}" y1="${y - 5}" y2="${y + 5}" stroke="${c}" stroke-width="2"/>`;
        } else {
          const x = a[0] + off;
          s += `<line x1="${x}" x2="${x}" y1="${a[1]}" y2="${b[1]}" stroke="${c}" stroke-width="2"/>`
            + `<line x1="${x - 5}" x2="${x + 5}" y1="${a[1]}" y2="${a[1]}" stroke="${c}" stroke-width="2"/>`
            + `<line x1="${x - 5}" x2="${x + 5}" y1="${b[1]}" y2="${b[1]}" stroke="${c}" stroke-width="2"/>`;
        }
      }
      const g = st[sr.id].filter(r => r.v != null).map(r => ({ x: r.x, v: r.v }));
      if (ch.fixed) Object.keys(ch.fixed).forEach(x => g.push({ x: +x, v: ch.fixed[x], fixed: true }));
      g.sort((a, b) => a.x - b.x);
      if (g.length > 1) s += `<polyline fill="none" stroke="${c}" stroke-width="3" points="${g.map(r => P(r.x, r.v).join(",")).join(" ")}"/>`;
      for (const r of g) {
        const [x, y] = P(r.x, r.v);
        s += `<circle cx="${x}" cy="${y}" r="${r.fixed ? 4.5 : 6}" fill="${r.fixed ? c : pal.chartBg}" stroke="${c}" stroke-width="2.5"/>`;
        if (!r.fixed && plotS.length === 1) {
          s += `<text x="${x + 9}" y="${y + 4}" font-size="${fN + 1}" fill="${pal.ink}" font-weight="700" paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3">${log ? fmt(r.v) : signed(Math.round(r.v))}</text>`;
        }
      }
    });
  }
  for (const q of items) {
    const y = H - 34 - (row - q.row) * 17;
    s += q.mark(q.x, y) + `<text x="${q.x + q.gap}" y="${y + 4}" font-size="${fN}" fill="${pal.ink}">${esc(q.label)}</text>`;
  }
  s += `<text x="${m.l + pw / 2}" y="${H - 8}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t(ch.swap ? ch.yLabel : ch.xLabel || ""))}</text>`;
  s += `<text transform="translate(${fA + 2} ${m.t + ph / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t(ch.swap ? ch.xLabel : ch.yLabel))}</text>`;
  return s + "</svg>";
}

// ---- presented direction × answered direction (sound localization) ----

export function matrixOf(recs, spec) {
  const mx = spec.chart.matrix, k = mx.dirs.length, out = {};
  for (const c of spec.chart.cats) {
    const m = Array.from({ length: k }, () => Array(k).fill(0));
    let n = 0;
    for (const r of recs) {
      const a = r._ans && r._ans[c.id];
      if (!a || a.length !== k * mx.rep) continue;
      n++;
      for (let i = 0; i < a.length; i++) m[Math.floor(i / mx.rep)][+a[i] - 1]++;
    }
    out[c.id] = { label: c.label, n, m };
  }
  return out;
}

/** Bubble chart: rows = presented (bottom to top), columns = answered. Circle area = number of answers. */
export function matrixSvg(mat, spec, { width = 700, t, pal = LIGHT } = {}) {
  const mx = spec.chart.matrix, k = mx.dirs.length, cats = spec.chart.cats;
  const W = Math.max(300, Math.min(760, Math.round(width)));
  const cols = W >= 560 ? cats.length : 1, rowsN = Math.ceil(cats.length / cols);
  const yT = 22, gap = cols > 1 ? 12 : 0, LA = 46, RP = 6;
  const G = Math.min((W - yT - LA - RP - gap * (cols - 1)) / cols, 320), cell = G / k;
  const left = yT + LA + (W - yT - LA - RP - gap * (cols - 1) - G * cols) / 2;
  const fs = cell < 40 ? 10 : 11, TT = 26, XL = 2 * fs + 12, RG = 14;
  // The legend and the note under it take a second line on a phone
  const note = linesOf(t("chart.matrixNote"), W - yT - 8, 11);
  let lx = yT + 4, ln = 0;
  const legend = [[pal.accent, "chart.correct"], [pal.blue, "chart.frontBack"], [pal.gray, "chart.otherAnswer"]].map(([c, key]) => {
    const label = t(key), w = 16 + widthOf(label, 11);
    if (ln === 0 && lx + w > W - 2) { ln = 1; lx = yT + 4; }
    const q = { c, label, x: lx, y: 17 * ln };
    lx += w + 16;
    return q;
  });
  const PH = TT + G + XL, gy = rowsN * PH + (rowsN - 1) * RG, H = gy + 55 + 17 * ln + 15 * note.length;
  const FB = mx.fb || [];
  const color = (a, b) => (a === b ? pal.accent : FB.includes(a) && FB.includes(b) ? pal.blue : pal.gray);
  const dirs = mx.dirs.map(d => t(d));
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}" role="img">`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="${pal.chartBg}"/>`;
  cats.forEach((c, ci) => {
    const d = mat[c.id], col = ci % cols, row = Math.floor(ci / cols);
    const x0 = left + col * (G + gap), y0 = row * (PH + RG) + TT;
    s += `<text x="${x0 + G / 2}" y="${y0 - 9}" font-size="12.5" text-anchor="middle" fill="${pal.ink}" font-weight="700">${esc(catLabel(c, t))}<tspan font-weight="400" fill="${pal.muted}">${esc(t("chart.people", { n: d.n }))}</tspan></text>`;
    s += `<rect x="${x0}" y="${y0}" width="${G}" height="${G}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
    for (let i = 1; i < k; i++) {
      s += `<line x1="${x0 + i * cell}" x2="${x0 + i * cell}" y1="${y0}" y2="${y0 + G}" stroke="${pal.grid}"/>`
        + `<line x1="${x0}" x2="${x0 + G}" y1="${y0 + i * cell}" y2="${y0 + i * cell}" stroke="${pal.grid}"/>`;
    }
    s += `<line x1="${x0}" y1="${y0 + G}" x2="${x0 + G}" y2="${y0}" stroke="${pal.dot}" stroke-dasharray="4 4"/>`;
    dirs.forEach((lab, i) => {
      if (col === 0) s += `<text x="${x0 - 5}" y="${y0 + G - (i + 0.5) * cell + fs * 0.36}" font-size="${fs}" text-anchor="end" fill="${pal.muted}">${esc(lab)}</text>`;
      const [t1, t2] = String(lab).split(" "), xx = x0 + (i + 0.5) * cell;
      s += `<text x="${xx}" y="${y0 + G + fs + 5}" font-size="${fs}" text-anchor="middle" fill="${pal.muted}">${esc(t1)}</text>`;
      if (t2) s += `<text x="${xx}" y="${y0 + G + 2 * fs + 8}" font-size="${fs}" text-anchor="middle" fill="${pal.muted}">${esc(t2)}</text>`;
    });
    d.m.forEach((rv, tIdx) => {
      const tot = rv.reduce((a, b) => a + b, 0);
      rv.forEach((v, a) => {
        if (!v) return;
        const r = cell * 0.46 * Math.sqrt(v / tot), cx = x0 + (a + 0.5) * cell, cy = y0 + G - (tIdx + 0.5) * cell;
        s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${Math.max(r, 1.5).toFixed(2)}" fill="${color(tIdx, a)}" fill-opacity=".85"><title>${esc(t("chart.matrixTip", { from: dirs[tIdx], to: dirs[a], n: v, p: Math.round(v / tot * 100) }))}</title></circle>`;
        const f = Math.min(11, r * 0.9);
        if (r >= 9) s += `<text x="${cx.toFixed(1)}" y="${(cy + f * 0.36).toFixed(1)}" font-size="${f.toFixed(1)}" text-anchor="middle" fill="#FFFFFF" font-weight="700">${v}</text>`;
      });
    });
    if (!d.n) s += `<text x="${x0 + G / 2}" y="${y0 + G / 2 + 4}" font-size="12" text-anchor="middle" fill="${pal.muted}">${esc(t("chart.noData"))}</text>`;
  });
  s += `<text x="${yT + (W - yT) / 2}" y="${gy + 16}" font-size="13" text-anchor="middle" fill="${pal.ink}">${esc(t("chart.answered"))}</text>`;
  s += `<text transform="translate(14 ${gy / 2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${pal.ink}">${esc(t("chart.presented"))}</text>`;
  const ly = gy + 40;
  for (const q of legend) s += `<circle cx="${q.x + 6}" cy="${ly + q.y - 4}" r="6" fill="${q.c}" fill-opacity=".85"/><text x="${q.x + 16}" y="${ly + q.y}" font-size="11" fill="${pal.ink}">${esc(q.label)}</text>`;
  note.forEach((l, i) => { s += `<text x="${yT + 4}" y="${ly + 20 + 17 * ln + 15 * i}" font-size="11" fill="${pal.muted}">${esc(l)}</text>`; });
  return s + "</svg>";
}

/** Draw an SVG string onto a white canvas and return a PNG Blob. */
export function svgToPng(svg, scale = 2) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const w = vb ? +vb[1] : 760, h = vb ? +vb[2] : 420;
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const g = c.getContext("2d");
      g.fillStyle = "#FFFFFF";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => (b ? resolve(b) : reject(new Error("png"))), "image/png");
    };
    img.onerror = reject;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

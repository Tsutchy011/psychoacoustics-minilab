// Class summaries: typical values with 95% confidence intervals.
// Same formulas as the class version (exp_class.html, 2026-11-27):
//   mean   → t distribution
//   geo    → t distribution on the logarithms (geometric mean)
//   median → order statistics from Binomial(n, 1/2), no shape assumed (needs 6 or more people)

export const erbN = f => 21.4 * Math.log10(4.37 * f / 1000 + 1);
export const signed = v => (v > 0 ? "+" + v : v < 0 ? "−" + Math.abs(v) : "0");
export const fmt = v => (v == null ? "—"
  : Math.abs(v) >= 100 ? String(Math.round(v))
  : Math.abs(v) >= 10 ? String(Math.round(v * 10) / 10)
  : String(+v.toPrecision(2)));

const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
  2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
export function tCrit(df) {
  if (df <= 30) return T975[df - 1];
  const z = 1.959964;           // 31 and over: Cornish–Fisher expansion (meets the table at 30)
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
}

export function statCI(vs, how) {
  const n = vs.length;
  if (!n) return { v: null, lo: null, hi: null };
  if (how === "median") {
    const srt = vs.slice().sort((a, b) => a - b), k = n >> 1;
    const v = n % 2 ? srt[k] : (srt[k - 1] + srt[k]) / 2;
    let cum = 0, p = Math.pow(0.5, n), j = 0;   // largest j with P(B ≤ j−1) ≤ 0.025
    for (let i = 0; i < n; i++) { cum += p; if (cum > 0.025) break; j = i + 1; p = p * (n - i) / (i + 1); }
    return j >= 1 ? { v, lo: srt[j - 1], hi: srt[n - j] } : { v, lo: null, hi: null };
  }
  const xs = how === "geo" ? vs.map(Math.log) : vs;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const back = how === "geo" ? Math.exp : (x => x);
  if (n < 2) return { v: back(m), lo: null, hi: null };
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
  const h = tCrit(n - 1) * sd / Math.sqrt(n);
  return { v: back(m), lo: back(m - h), hi: back(m + h) };
}

export const conds = ch => (ch.type === "cat" ? ch.cats.map(c => c.id) : ch.xs);
/** A category's label: literal `text` (e.g. "1000/1200") or a dictionary key in `label`. */
export const catLabel = (c, t) => (c.text != null ? c.text : t(c.label));

/**
 * A grid of two conditions (chart.type "grid"), top row first, each row from left to right: { y, x, label, n, c },
 * where c counts the people per answer, in the order of chart.answers. A record holds { grid: { y: { x: answer } } }.
 */
export const gridCells = (recs, ch, t) => ch.ys.flatMap(y => ch.xs.map(x => {
  const got = recs.map(r => r.grid[y] && r.grid[y][x]);
  const c = ch.answers.map(a => got.filter(v => v === a.id).length);
  return { y, x, label: ch.condName(y, x, t), n: c.reduce((a, b) => a + b, 0), c };
}));

/** Per series and condition: { x, label, n, v, ciLo, ciHi, min, max, miss }. A grid has its cells in `grid`. */
export function summarize(recs, spec, t) {
  const ch = spec.chart, out = {};
  if (ch.type === "grid") return { grid: gridCells(recs, ch, t) };
  for (const s of ch.series) {
    const cs = s.single ? ["all"] : conds(ch);
    out[s.id] = cs.map(x => {
      const vs = recs.map(r => r[s.id] && r[s.id][x])
        .filter(v => v != null && isFinite(v) && (ch.yScale !== "log" || s.plot === false || v > 0));
      const cat = ch.type === "cat" ? ch.cats.find(c => c.id === x) : null;
      const c = statCI(vs, s.stat || ch.stat);
      return {
        x,
        label: cat ? catLabel(cat, t) : ch.condName ? ch.condName(x, t) : String(x),
        ref: cat && cat.ref,
        n: vs.length, v: c.v, ciLo: c.lo, ciHi: c.hi,
        min: vs.length ? Math.min(...vs) : null,
        max: vs.length ? Math.max(...vs) : null,
        miss: recs.filter(r => r._miss && r._miss[x]).length,
      };
    });
  }
  return out;
}

/**
 * The rows with the largest value (sign −1: the smallest), for sentences such as "largest at …": several when they are
 * equal, none when that says nothing (all of them are equal, or more than three).
 */
export function topRows(rows, value = r => r.v, sign = 1) {
  const best = Math.max(...rows.map(r => sign * value(r))), same = rows.filter(r => sign * value(r) > best - 1e-9);
  return same.length < rows.length && same.length <= 3 ? same : [];
}

// ---- reading pasted tables (no server) ----

/** Tab-separated (pasted from a spreadsheet) or comma-separated (CSV), with quotes. */
export function parseTable(text) {
  const d = text.includes("\t") ? "\t" : ",";
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return { rows: rows.filter(r => r.some(v => v.trim() !== "")), d };
}

const ID_HEADERS = ["学籍番号", "端末ID", "Student ID", "student id", "ID", "Email Address", "メールアドレス"];
const HEAD_HINTS = [...ID_HEADERS, "タイムスタンプ", "Timestamp"];

/**
 * Find result strings in a pasted table: a cell, or a line inside a cell. Rows with the same student ID keep only
 * the last one.
 * Returns { recs, values, bad, skipped, other, dup, hasId, idName }.
 */
export function collectTable(text, spec, re) {
  const { rows, d } = parseTable(text.replace(/[\u200b-\u200d\u2060\ufeff]/g, ""));
  const hdr = rows.find(r => r.some(c => HEAD_HINTS.includes(c.trim())));
  const col = name => (hdr ? hdr.findIndex(c => c.trim() === name) : -1);
  const idName = ID_HEADERS.find(h => col(h) >= 0) || "";
  const idCol = idName ? col(idName) : -1;
  const expCol = col("実験") >= 0 ? col("実験") : col("Experiment");
  const names = [spec.id, ...(spec.legacy || [])];
  const byId = new Map(), anon = [];
  let bad = 0, skipped = 0, other = 0;
  for (const r of rows) {
    if (r === hdr) continue;
    const ex = expCol >= 0 ? (r[expCol] || "").trim() : "";
    if (ex && !names.includes(ex)) { other++; continue; }
    // The whole row, each cell, and each line of a cell (a lesson pack's reaction paper puts every result on a
    // line of its own, under the step's name: js/lesson-pack.js).
    const cands = [r.join(d === "," ? "," : "\t")].concat(r, r.flatMap(c => (/[\r\n]/.test(c) ? c.split(/\r?\n|\r/) : [])));
    const cell = cands.find(c => re.test(c));
    if (!cell) { if (r.some(c => /未実施|N\/A/.test(c))) skipped++; else bad++; continue; }
    const rec = spec.parse(cell.trim());
    if (!rec) { bad++; continue; }
    const sid = idCol >= 0 ? (r[idCol] || "").trim() : "";
    const hit = { rec, value: cell.trim() };
    if (sid) byId.set(sid, hit); else anon.push(hit);
  }
  const n = rows.filter(r => r !== hdr).length;
  const hits = [...byId.values(), ...anon];
  const recs = hits.map(h => h.rec), values = hits.map(h => h.value);
  const dup = idCol >= 0 ? n - bad - skipped - other - recs.length : 0;
  return { recs, values, bad, skipped, other, dup, hasId: idCol >= 0, idName };
}

/** "f:v, f:v, …" → { f: v } (only f in `allowed`, when given). */
export function pairs(cell, allowed) {
  const o = {};
  for (const tok of cell.split(",")) {
    const m = tok.trim().match(/^(\d+):(-?\d+(?:\.\d+)?)$/);
    if (m && (!allowed || allowed.includes(+m[1]))) o[+m[1]] = +m[2];
  }
  return Object.keys(o).length ? o : null;
}

/** Least-squares slope of y on x. */
export function slope(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return sxx ? xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx : NaN;
}

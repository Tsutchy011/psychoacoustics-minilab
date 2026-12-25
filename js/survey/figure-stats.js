// The numbers behind the figures of a survey's results (js/survey/figure.js): means and quartiles, the usual comparisons
// with their confidence intervals and tests, correlations, and the shape of a distribution. The results agree with SciPy
// (server/test/figure-stats.test.mjs holds values worked out with it). A test is null when the answers do not allow it:
// too few of them, or no spread at all.
// No DOM code.

const sum = list => list.reduce((a, b) => a + b, 0);
const mean = list => sum(list) / list.length;
/** The sum of squares around the mean. */
const squares = (list, m = mean(list)) => sum(list.map(v => (v - m) ** 2));

// ---------------------------------------------------------------- distributions

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lgamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  const y = x - 1, t = y + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(LANCZOS.reduce((a, c, i) => a + c / (y + i + 1), 0.99999999999980993));
}

/** The regularised incomplete beta function I_x(a, b), by its continued fraction (Lentz). */
function betaI(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(1 - x, b, a);
  const tiny = 1e-300, keep = v => (Math.abs(v) < tiny ? tiny : v);
  let c = 1, d = 1 / keep(1 - ((a + b) * x) / (a + 1)), h = d;
  for (let m = 1; m <= 400; m++) {
    const step = k => { d = 1 / keep(1 + k * d); c = keep(1 + k / c); h *= d * c; return d * c; };
    step((m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)));
    if (Math.abs(step((-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))) - 1) < 1e-14) break;
  }
  return (h * Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x))) / a;
}

/** The upper regularised incomplete gamma function Q(a, x). */
function gammaQ(a, x) {
  if (x <= 0) return 1;
  const front = Math.exp(a * Math.log(x) - x - lgamma(a));
  if (x < a + 1) {
    let term = 1 / a, total = term;
    for (let k = 1; k < 1000 && Math.abs(term) > Math.abs(total) * 1e-15; k++) { term *= x / (a + k); total += term; }
    return 1 - front * total;
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = 1 / (an * d + b); c = b + an / c; h *= d * c;
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return front * h;
}

/** Two-sided p of a t value; p of an F value; p of a χ² value. */
export const pOfT = (t, df) => betaI(df / (df + t * t), df / 2, 0.5);
export const pOfF = (f, d1, d2) => (f <= 0 ? 1 : betaI(d2 / (d2 + d1 * f), d2 / 2, d1 / 2));
export const pOfChi = (x, df) => gammaQ(df / 2, x / 2);

/** The t value that 95 % lie within, for any degrees of freedom (fractions, too). */
export function t95(df) {
  let lo = 0, hi = 1000;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (pOfT(m, df) > 0.05) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------- one group

/** A quartile (or another quantile) of sorted numbers, between two of them where it falls there: as Excel's
 *  QUARTILE.INC and R do. */
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p, i = Math.floor(at);
  return i + 1 < sorted.length ? sorted[i] + (at - i) * (sorted[i + 1] - sorted[i]) : sorted[i];
}

/**
 * What a group of numbers says: { n, mean, sd, se, ci (half the 95 % interval of the mean), med, q1, q3, min, max,
 * lo, hi (the whiskers: the last values within 1.5 times the box), out (the values beyond them) }.
 * One number has no SD, none has nothing.
 */
export function describe(vals) {
  const v = [...vals].sort((a, b) => a - b), n = v.length;
  if (!n) return { n, mean: null, sd: null, se: null, ci: null, med: null, q1: null, q3: null, min: null, max: null, lo: null, hi: null, out: [] };
  const m = mean(v), sd = n > 1 ? Math.sqrt(squares(v, m) / (n - 1)) : null, se = sd == null ? null : sd / Math.sqrt(n);
  const q1 = quantile(v, 0.25), med = quantile(v, 0.5), q3 = quantile(v, 0.75), far = 1.5 * (q3 - q1) + 1e-9;
  const near = v.filter(x => x >= q1 - far && x <= q3 + far);
  return { n, mean: m, sd, se, ci: se == null ? null : t95(n - 1) * se, med, q1, q3, min: v[0], max: v[n - 1], lo: near[0], hi: near[near.length - 1], out: v.filter(x => x < q1 - far || x > q3 + far) };
}

/** A share k of n with its 95 % interval (Wilson), in percent: { p, lo, hi }. */
export function shareOf(k, n) {
  if (!n) return { p: null, lo: null, hi: null };
  const z = 1.959964, p = k / n, a = p + (z * z) / (2 * n), b = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)), c = 1 + (z * z) / n;
  return { p: 100 * p, lo: (100 * (a - b)) / c, hi: (100 * (a + b)) / c };
}

/** The outline of a distribution (Gaussian kernels, Silverman's width): [{ v, d }] at `steps` places, d from 0 to 1. */
export function shapeOf(vals, steps = 48, within = null) {
  const s = describe(vals);
  if (s.n < 3 || !s.sd) return [];
  const iqr = (s.q3 - s.q1) / 1.34, w = 0.9 * Math.min(s.sd, iqr > 0 ? iqr : s.sd) * s.n ** -0.2;
  const lo = Math.max(s.min - 2.5 * w, within ? within[0] : -Infinity), hi = Math.min(s.max + 2.5 * w, within ? within[1] : Infinity);
  const at = Array.from({ length: steps + 1 }, (_, i) => lo + ((hi - lo) * i) / steps);
  const d = at.map(x => sum(vals.map(v => Math.exp(-0.5 * ((x - v) / w) ** 2)))), top = Math.max(...d);
  return at.map((v, i) => ({ v, d: d[i] / top }));
}

// ---------------------------------------------------------------- comparisons

/** Two groups of different people (Welch): the difference b − a of the means with its 95 % interval, t, df, p, and
 *  Cohen's d (with the pooled SD). */
export function twoGroups(a, b) {
  const na = a.length, nb = b.length;
  if (na < 2 || nb < 2) return null;
  const ma = mean(a), mb = mean(b), va = squares(a, ma) / (na - 1), vb = squares(b, mb) / (nb - 1), ea = va / na, eb = vb / nb, se = Math.sqrt(ea + eb);
  if (!(se > 0)) return null;
  const df = (ea + eb) ** 2 / (ea ** 2 / (na - 1) + eb ** 2 / (nb - 1)), diff = mb - ma, half = t95(df) * se, t = diff / se;
  return { diff, lo: diff - half, hi: diff + half, t, df, p: pOfT(t, df), d: diff / Math.sqrt(((na - 1) * va + (nb - 1) * vb) / (na + nb - 2)) };
}

/** The same people twice: the mean change b − a with its 95 % interval, t, df, p, and dz (the change in its own SDs). */
export function samePeople(a, b) {
  const ds = a.map((v, i) => b[i] - v), n = ds.length;
  if (n < 2) return null;
  const s = describe(ds);
  if (!(s.sd > 0)) return null;
  const t = s.mean / s.se;
  return { diff: s.mean, lo: s.mean - s.ci, hi: s.mean + s.ci, t, df: n - 1, p: pOfT(t, n - 1), d: s.mean / s.sd };
}

/** Three groups or more of different people (Welch's analysis of variance): F, its two degrees of freedom, p, and η². */
export function manyGroups(groups) {
  const list = groups.filter(g => g.length > 1);
  if (list.length < 3) return null;
  const k = list.length, ms = list.map(g => mean(g)), vs = list.map((g, i) => squares(g, ms[i]) / (g.length - 1));
  if (vs.some(v => !(v > 0))) return null;
  const w = list.map((g, i) => g.length / vs[i]), W = sum(w), m = sum(w.map((x, i) => x * ms[i])) / W;
  const off = sum(list.map((g, i) => (1 - w[i] / W) ** 2 / (g.length - 1)));
  const f = sum(w.map((x, i) => x * (ms[i] - m) ** 2)) / (k - 1) / (1 + (2 * (k - 2) * off) / (k * k - 1)), df2 = (k * k - 1) / (3 * off);
  const all = list.flat(), total = squares(all), grand = mean(all);
  return { f, df1: k - 1, df2, p: pOfF(f, k - 1, df2), eta: sum(list.map((g, i) => g.length * (ms[i] - grand) ** 2)) / total, k };
}

const logs = [0];
const logFact = n => { for (let i = logs.length; i <= n; i++) logs.push(logs[i - 1] + Math.log(i)); return logs[n]; };
/** Fisher's exact test of a 2 × 2 table, two-sided. */
export function fisher([[a, b], [c, d]]) {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = r1 + r2;
  const at = x => Math.exp(logFact(r1) + logFact(r2) + logFact(c1) + logFact(n - c1) - logFact(n) - logFact(x) - logFact(r1 - x) - logFact(c1 - x) - logFact(r2 - c1 + x));
  const own = at(a) * (1 + 1e-7);
  let p = 0;
  for (let x = Math.max(0, c1 - r2); x <= Math.min(r1, c1); x++) { const q = at(x); if (q <= own) p += q; }
  return Math.min(1, p);
}

/**
 * Do the shares of the answers differ between the groups? A table of counts, one row per group: χ², df, p, Cramér's V,
 * and few: how many cells have an expected count under 5 (many of them: the p of χ² is only rough). A 2 × 2 table with
 * such cells gets the p of Fisher's exact test instead (exact: true). Rows and columns without any answer do not count.
 */
export function independence(table) {
  const rows = table.filter(r => sum(r) > 0), cols = rows.length ? rows[0].map((_, j) => sum(rows.map(r => r[j]))) : [];
  const keep = cols.map((c, j) => (c ? j : -1)).filter(j => j >= 0), t = rows.map(r => keep.map(j => r[j]));
  if (t.length < 2 || keep.length < 2) return null;
  const rs = t.map(sum), cs = keep.map(j => cols[j]), n = sum(rs);
  let chi = 0, few = 0;
  t.forEach((r, i) => r.forEach((k, j) => { const e = (rs[i] * cs[j]) / n; chi += (k - e) ** 2 / e; if (e < 5) few++; }));
  const df = (t.length - 1) * (keep.length - 1), exact = t.length === 2 && keep.length === 2 && few > 0;
  return { chi, df, p: exact ? fisher(t) : pOfChi(chi, df), v: Math.sqrt(chi / (n * Math.min(t.length - 1, keep.length - 1))), few, cells: t.length * keep.length, exact, n };
}

/** The ranks of these numbers; equal ones share the middle of their places. */
function ranks(list) {
  const order = list.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v), out = [];
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].v === order[i].v) j++;
    for (let k = i; k <= j; k++) out[order[k].i] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** Two numbers of each person: r with its 95 % interval, t, df, p, Spearman's ρ, and the line y = a + b x. */
export function together(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const pearson = (u, v) => { const mu = mean(u), mv = mean(v), d = Math.sqrt(squares(u, mu) * squares(v, mv)); return d > 0 ? sum(u.map((x, i) => (x - mu) * (v[i] - mv))) / d : null; };
  const r = pearson(xs, ys);
  if (r == null) return null;
  const mx = mean(xs), b = sum(xs.map((x, i) => (x - mx) * (ys[i] - mean(ys)))) / squares(xs, mx), one = Math.abs(r) > 1 - 1e-12;
  const z = Math.atanh(Math.max(-1 + 1e-15, Math.min(1 - 1e-15, r))), h = 1.959964 / Math.sqrt(n - 3), t = one ? Infinity * Math.sign(r) : r * Math.sqrt((n - 2) / (1 - r * r));
  return { n, r, lo: one ? r : n > 3 ? Math.tanh(z - h) : -1, hi: one ? r : n > 3 ? Math.tanh(z + h) : 1, t, df: n - 2, p: one ? 0 : pOfT(t, n - 2), rho: pearson(ranks(xs), ranks(ys)), a: mean(ys) - b * mx, b };
}

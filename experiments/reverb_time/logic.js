// Reverberation time from a recorded hand clap: everything except the microphone and the screen,
// so that it can be tested in Node. This is the "RT core" of the class version (exp_reverb_time.html, 2026-11)
// with the same steps and numbers:
//   1. Band filters: 4th-order Butterworth high-pass and low-pass (two RBJ biquads each); octave bands
//      250 Hz – 4 kHz, and "overall" = the range of those five bands (about 177 – 5657 Hz).
//   2. The clap is the largest sample; the part used ends before the next loud sound, or at the end.
//   3. Energy in 10 ms blocks; the point where the decay meets the background noise is found with a
//      simplified Lundeby et al. (1995) iteration.
//   4. Schroeder backward integration up to that point, with the noise subtracted and the energy after it
//      added back (as if the decay went on at the same rate).
//   5. Straight-line fits on the decay curve: T20 from −5 to −25 dB (used when the decay starts 30 dB or more
//      above the noise), else T10 from −5 to −15 dB (25 dB or more) as an estimate; also EDT and T30.
//   6. Checks: clipping around the clap, and how straight the decay curve is (r² < 0.98).

export const BANDS = [250, 500, 1000, 2000, 4000];          // octave band centres (Hz)
export const WIDE = [250 / Math.SQRT2, 4000 * Math.SQRT2];  // "overall": the five bands together (about 177–5657 Hz)

const db = p => 10 * Math.log10(p > 1e-30 ? p : 1e-30);

// Second-order IIR filter (RBJ cookbook; bilinear transform with frequency pre-warping)
function biquad(type, f0, q, fs) {
  const w = 2 * Math.PI * f0 / fs, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
  let b0, b1, b2;
  if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  const a0 = 1 + al;
  return [b0 / a0, b1 / a0, b2 / a0, -2 * c / a0, (1 - al) / a0];
}
function run(x, k) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i], yi = k[0] * xi + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi; y[i] = yi;
  }
  return y;
}
const BW4 = [0.5411961, 1.3065630];   // Q of the two second-order sections of a 4th-order Butterworth filter
export function band(x, lo, hi, fs) {
  let y = x;
  for (const q of BW4) y = run(y, biquad("hp", lo, q, fs));
  if (hi) for (const q of BW4) y = run(y, biquad("lp", hi, q, fs));
  return y;
}
// Least-squares straight line through points i1…i2; fx and fy give x and y of point i
function linfit(i1, i2, fx, fy) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (let i = i1; i <= i2; i++) { const x = fx(i), y = fy(i); n++; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; }
  const vx = sxx - sx * sx / n, vy = syy - sy * sy / n, cxy = sxy - sx * sy / n;
  const a = cxy / vx;
  return { a, b: (sy - a * sx) / n, r2: vy > 0 ? cxy * cxy / (vx * vy) : 1 };
}

/** The clap (the largest sample) and the end of the part to use (before the next loud sound, or the end). */
export function findClap(y, fs) {
  const n = y.length;
  let ip = 0, pk = 0;
  for (let i = 0; i < n; i++) { const v = y[i] * y[i]; if (v > pk) { pk = v; ip = i; } }
  const B = Math.max(1, Math.round(0.005 * fs)), Lpk = db(pk);
  let iEnd = n, runMin = Infinity;
  for (let k = ip + Math.round(0.05 * fs); k + B <= n; k += B) {
    let s = 0;
    for (let j = k; j < k + B; j++) s += y[j] * y[j];
    const L = db(s / B);
    if (L < runMin) runMin = L;
    else if (L > runMin + 20 && L > Lpk - 40) { iEnd = Math.max(ip + Math.round(0.2 * fs), k - B); break; }
  }
  return { ip, iEnd, peak: Math.sqrt(pk) };
}

/** The decay curve and reverberation time of one band. */
export function decay(y, fs, ipHint, iEnd) {
  const B = Math.max(1, Math.round(0.01 * fs));      // energy in 10 ms blocks
  let ip = ipHint, pk = 0;
  // The peak in this band (looked for a little later too, because of the filter delay)
  for (let i = Math.max(0, ipHint - Math.round(0.002 * fs)); i < Math.min(iEnd, ipHint + Math.round(0.012 * fs)); i++) {
    const v = y[i] * y[i]; if (v > pk) { pk = v; ip = i; }
  }
  const start = ip, n = Math.floor((iEnd - start) / B);
  if (n < 40) return { ok: false, why: "short" };   // less than 0.4 s cannot be used
  const e = new Float64Array(n), L = new Float64Array(n), Ls = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let s = 0;
    const i0 = start + k * B;
    for (let i = i0; i < i0 + B; i++) s += y[i] * y[i];
    e[k] = s / B; L[k] = db(e[k]);
  }
  for (let k = 0; k < n; k++) {      // a slightly smoothed curve (±20 ms) for choosing the range
    let s2 = 0, c = 0;
    for (let q = Math.max(0, k - 2); q <= Math.min(n - 1, k + 2); q++) { s2 += e[q]; c++; }
    Ls[k] = db(s2 / c);
  }
  let Lpk = Ls[0], Lmax = L[0];
  for (let k = 1; k < Math.min(n, 5); k++) if (Ls[k] > Lpk) Lpk = Ls[k];
  for (let k = 1; k < n; k++) if (L[k] > Lmax) Lmax = L[k];
  const minTail = Math.max(10, Math.floor(0.1 * n));
  // Noise level: mean of the blocks from k0 on (leaving out the loudest tenth, which may be other sounds)
  function noiseFrom(k0) {
    k0 = Math.min(Math.max(0, k0), n - minTail);
    const v = Array.prototype.slice.call(e, k0).sort((a, b) => a - b);
    const m = Math.max(1, Math.floor(v.length * 0.9));
    let t = 0;
    for (let j = 0; j < m; j++) t += v[j];
    return t / m;
  }
  // Simplified Lundeby et al. (1995): find again and again where the decay line meets the noise level
  let noise = noiseFrom(n - minTail), fit = null, kc = n;
  for (let it = 0; it < 6; it++) {
    const Ln0 = db(noise);
    let k1 = -1, k2 = -1;
    for (let k = 0; k < n; k++) {
      if (k1 < 0 && Ls[k] <= Lpk - 3) k1 = k;
      if (k1 >= 0 && Ls[k] <= Ln0 + 10) { k2 = k; break; }
    }
    if (k1 < 0 || k2 < 0 || k2 - k1 < 4) break;
    const f = linfit(k1, k2, j => j + 0.5, j => L[j]);
    if (!(f.a < 0)) break;
    fit = f;
    const kcNew = (Ln0 - f.b) / f.a, same = Math.abs(kcNew - kc) < 1;
    kc = kcNew;
    noise = noiseFrom(Math.round(kc + 10 / -f.a));   // from 10 dB below the crossing on
    if (same) break;
  }
  if (!fit) return { ok: false, why: "range", env: { B, fs, L, Lmax } };
  const Ln = db(noise);
  kc = (Ln - fit.b) / fit.a;
  const kcUse = Math.min(Math.max(kc, 1), n);
  const Nc = start + Math.round(kcUse * B);
  const slope = fit.a * fs / B;                                   // dB per second
  const tau = 10 / (-slope * Math.LN10);                          // the energy left after the crossing, if the decay went on at this rate
  const C = Math.pow(10, (fit.a * kcUse + fit.b) / 10) * fs * tau;
  // Up to the crossing, integrate backwards with the noise taken off (so that it does not lift the lower part of the curve)
  const len = Nc - start, S = new Float64Array(len);
  let acc = C;
  for (let i = len - 1; i >= 0; i--) { const u = y[start + i]; acc += u * u - noise; S[i] = acc > C * 1e-3 ? acc : C * 1e-3; }
  const D = Math.max(1, Math.round(0.001 * fs)), m = Math.floor(len / D);
  const ct = new Float64Array(m), cdb = new Float64Array(m);
  for (let j = 0; j < m; j++) { ct[j] = j * D / fs; cdb[j] = db(S[j * D] / S[0]); }
  function evalRange(top, bot) {
    let j1 = -1, j2 = -1;
    for (let jj = 0; jj < m; jj++) {
      if (j1 < 0 && cdb[jj] <= top) j1 = jj;
      if (cdb[jj] <= bot) { j2 = jj; break; }
    }
    if (j1 < 0 || j2 < 0 || j2 - j1 < 5) return null;
    const g = linfit(j1, j2, q2 => ct[q2], q2 => cdb[q2]);
    if (!(g.a < 0)) return null;
    return { T: -60 / g.a, a: g.a, b: g.b, r2: g.r2, top, bot, t1: ct[j1], t2: ct[j2] };
  }
  // Decay start minus noise (dB). ISO 3382 asks for 35 dB for T20 and 45 dB for T30. Because the noise is
  // subtracted and the part after the crossing is added back, T20 is used from 30 dB here (within ±5% for
  // synthetic sounds and measured impulse responses at 30–35 dB; T10 came out about 20% short in real rooms).
  const range = fit.b - Ln;
  const r = {
    ok: true, range, tc: kcUse * B / fs, noiseRel: Ln - Lmax,
    edt: evalRange(0, -10), t10: range >= 25 ? evalRange(-5, -15) : null,
    t20: range >= 30 ? evalRange(-5, -25) : null, t30: range >= 45 ? evalRange(-5, -35) : null,
    curve: { t: ct, db: cdb }, env: { B, fs, L, Lmax },
  };
  r.best = r.t20 || r.t10;
  r.kind = r.t20 ? "T20" : (r.t10 ? "T10" : null);
  if (!r.best) { r.ok = false; r.why = "range"; }
  return r;
}

/**
 * The whole analysis of one recording x (samples, −1…1) at fs Hz.
 * { ok, why: "short" | "range", T, kind: "T20" | "T10", warn: ["clip", "noisy", "curve"], wide, bands, clap }
 */
export function analyze(x, fs) {
  const res = { ok: false, warn: [], fs };
  if (!x || x.length < fs * 0.6) { res.why = "short"; return res; }
  const wide = band(x, WIDE[0], WIDE[1] < fs * 0.45 ? WIDE[1] : 0, fs);
  const cl = findClap(wide, fs);
  res.clap = cl;
  // Clipping: samples near full scale in a row around the clap
  let hot = 0, run2 = 0, maxRun = 0;
  for (let i = Math.max(0, cl.ip - Math.round(0.02 * fs)); i < Math.min(x.length, cl.ip + Math.round(0.03 * fs)); i++) {
    if (Math.abs(x[i]) >= 0.985) { hot++; run2++; if (run2 > maxRun) maxRun = run2; } else run2 = 0;
  }
  if (maxRun >= 3 || hot >= 8) res.warn.push("clip");
  res.wide = decay(wide, fs, cl.ip, cl.iEnd);
  res.bands = BANDS.map(fc => {
    const lo = fc / Math.SQRT2, hi = fc * Math.SQRT2;
    if (hi >= fs * 0.45) return { fc, ok: false, why: "fs" };
    const r = decay(band(x, lo, hi, fs), fs, cl.ip, cl.iEnd);
    r.fc = fc;
    return r;
  });
  res.ok = res.wide.ok;
  if (!res.ok) { res.why = res.wide.why; return res; }
  res.T = res.wide.best.T;
  res.kind = res.wide.kind;
  if (res.kind === "T10") res.warn.push("noisy");
  if (res.wide.best.r2 < 0.98) res.warn.push("curve");
  return res;
}

// ---- recording: waiting for the clap ----

export const POST = 3.0;      // s recorded after the clap
export const SETTLE = 0.6;    // s after the start before listening for the clap (so that the press itself is not taken)
export const MAXWAIT = 15;    // s; stop if no clap comes by then

/**
 * Follows the recording chunk by chunk. push(chunk) returns { peak, ready, ev, left }:
 * ready = now listening for the clap; ev = "" | "trig" (clap found) | "left" (seconds left in `left`)
 * | "done" (recorded long enough) | "none" (no clap within MAXWAIT).
 */
export function clapWatcher(fs) {
  const w = { chunks: [], n: 0, trig: 0, ready: false, hist: [] };
  return {
    fs,
    push(c) {
      w.chunks.push(c);
      w.n += c.length;
      let pk = 0, ss = 0;
      for (let i = 0; i < c.length; i++) { const v = c[i]; ss += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
      const t = w.n / fs, out = { peak: pk, ready: false, ev: "", left: 0 };
      if (!w.trig) {
        if (t < SETTLE) return out;
        if (!w.ready) { w.ready = true; out.ready = true; }
        // Room noise: the 30% point of the recent chunk levels (talking nearby pulls it up less)
        w.hist.push(Math.sqrt(ss / c.length));
        if (w.hist.length > 25) w.hist.shift();
        const nz = w.hist.slice().sort((a, b) => a - b)[Math.floor(w.hist.length * 0.3)] || 1e-6;
        if (pk > 0.003 && pk > nz * 25) { w.trig = t; out.ev = "trig"; }   // 28 dB or more above the noise
        else if (t > MAXWAIT) out.ev = "none";
        return out;
      }
      const left = POST - (t - w.trig);
      if (left <= 0) out.ev = "done";
      else { out.ev = "left"; out.left = left; }
      return out;
    },
    /** Everything recorded so far, in one array. */
    samples() {
      const x = new Float32Array(w.n);
      let o = 0;
      for (const c of w.chunks) { x.set(c, o); o += c.length; }
      return x;
    },
  };
}

/** Input level bar (%): 0 dB = the loudest sample that can be recorded, −70 dB = empty. */
export function meterPct(peak) {
  const d = peak > 0 ? 20 * Math.log10(peak) : -100;
  return Math.max(0, Math.min(100, (d + 70) / 70 * 100));
}

/** A loaded file: the mean of its channels. */
export function mixDown(chs) {
  const n = chs.length ? chs[0].length : 0, x = new Float32Array(n);
  for (const d of chs) for (let i = 0; i < n; i++) x[i] += d[i] / chs.length;
  return x;
}

// ---- saved results ----

/** What is kept of one measurement (numbers only). */
export function toRecord(res, src, at) {
  const bands = {};
  for (const b of res.bands) bands[b.fc] = b.ok ? +b.best.T.toFixed(3) : null;
  return { at, T: +res.T.toFixed(3), kind: res.kind, src, range: Math.round(res.wide.range), bands, warn: res.warn };
}

/** Saved list, keeping only entries with a usable reverberation time. */
export function cleanList(raw) {
  return Array.isArray(raw) ? raw.filter(it => it && typeof it === "object" && typeof it.T === "number" && isFinite(it.T)) : [];
}

/**
 * The mean, from the T20 measurements only (T10 estimates are less reliable); when there is no T20,
 * the mean of the estimates. Needs 2 or more measurements. { mean, n, note: "" | "excl" | "rough" } or null.
 */
export function meanOf(list) {
  const good = list.filter(it => it.kind === "T20"), use = good.length ? good : list;
  if (!(list.length >= 2 && use.length)) return null;
  const mean = use.reduce((a, it) => a + it.T, 0) / use.length;
  return { mean, n: use.length, note: good.length && good.length < list.length ? "excl" : good.length ? "" : "rough" };
}

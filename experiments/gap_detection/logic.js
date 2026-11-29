// Gap detection: the procedure and the noise without the page (no DOM, no audio), so that both can be tested in Node.
// The numbers are those of the class version (exp_gap_detection.html, 2026-11, record format v2):
//   Two 400 ms noise bursts, A and B (10 ms raised-cosine edges, 350 ms apart); one has a gap in the middle.
//   The gap length is the time between the half-amplitude points, with 1 ms raised-cosine ramps
//   (a gap shorter than 1 ms has ramps shortened to its own length).
//   Conditions: broadband noise, start 20 ms; a band of noise 375–625 Hz (half as wide as its centre, as in
//   Shailer & Moore 1983), start 60 ms (temporal resolution is poorer there), 3 dB lower.
//   Level −24 dB re full scale, roved ±3 dB (uniform) per burst.
//   2-down 1-up on the gap: steps ×2 until the 2nd reversal, then ×√2; gap within 0.5–200 ms.
//   Stop after 8 reversals or 80 trials. Threshold: geometric mean of reversals 3–8
//   (with 2 reversals or fewer: of the last 6 trials). Correct/wrong is shown up to the 2nd reversal only.

export const CONDS = [
  { id: "wide", start: 20, band: null, db: 0 },
  { id: "nb500", start: 60, band: [375, 625], db: -3 },
];
// Band condition only: a background noise with the band and about 1 ERB on each side removed.
// At the edges of a gap, energy splatters outside the band (mainly near 250 Hz and 800–1000 Hz); listening there
// would reveal the gap without listening inside the band. A short gap is itself broadband, so longer ramps hardly
// reduce the splatter (1 ms and 2 ms made no difference). Per hertz the background is 5 dB below the band
// (overall +2.9 dB re the band). Estimated with gammatone filters, it exceeds the splatter 1.2 ERB or more away from
// the band and reaches the inside of the band 25 dB or more down, so it does not fill the gap itself.
export const BG = { bands: [[60, 310], [720, 2000]], perHzDb: -5, lead: 0.3, tail: 0.2, ramp: 0.05 };
export const BURST = 0.4, ISI = 0.35, EDGE = 0.01, GRAMP = 0.001;   // burst 400 ms, gap ramps 1 ms
export const BASE_DB = -24, ROVE = 3, POOL_N = 1 << 18;             // pre-rendered noise pool (about 5.5 s)
export const REV_STOP = 8, REV_USE = 6, MAX_TRIALS = 80, MIN_GAP = 0.5, MAX_GAP = 200;
export const FB_REV = 2;                   // correct/wrong is shown up to the 2nd reversal (not near the threshold)
export const BG_DUR = BG.lead + 2 * BURST + ISI + BG.tail;          // background: from before A to after B (s)

/** A gap length as the class version prints it (also in the result string). */
export const fmt = v => (v >= 10 ? v.toFixed(1) : v.toFixed(2));
export const condOf = id => CONDS.find(c => c.id === id) || null;

// ---- noise ----
// A band of noise is made in the frequency domain: random values only in the band, then an inverse FFT.
// Nothing at all lies outside the band (a browser biquad left −15 dB at 2–4 kHz, which could be heard at normal
// levels and gave the gap away). The result is periodic, so a cut that wraps around the end has no seam.
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, ang = 2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const p = i + k, q = p + h;
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
export const gauss = (rnd = Math.random) => {
  let u = 0;
  while (u === 0) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
};
export function bandNoise(n, fs, bands, rnd = Math.random) {
  const re = new Float64Array(n), im = new Float64Array(n), df = fs / n;
  bands.forEach(([lo, hi]) => {
    for (let k = Math.ceil(lo / df); k <= Math.floor(hi / df) && k < n / 2; k++) {
      const a = gauss(rnd), b = gauss(rnd);
      re[k] = a; im[k] = b; re[n - k] = a; im[n - k] = -b;   // conjugate-symmetric, so the signal is real
    }
  });
  fft(re, im);
  return Float32Array.from(re);
}
export const rmsOf = x => { let v = 0; for (let i = 0; i < x.length; i++) v += x[i] * x[i]; return Math.sqrt(v / x.length) || 1; };
export const scaleTo = (x, r) => { const k = r / rmsOf(x); for (let i = 0; i < x.length; i++) x[i] *= k; return x; };
export const bwOf = bands => bands.reduce((v, [lo, hi]) => v + hi - lo, 0);

/** The noise pool of a condition: uniform white noise, or the band; rms 1/√2 (the same as a full-scale-1 sine). */
export function condPool(c, fs, rnd = Math.random) {
  let x;
  if (c.band) x = bandNoise(POOL_N, fs, [c.band], rnd);
  else { x = new Float32Array(POOL_N); for (let i = 0; i < POOL_N; i++) x[i] = rnd() * 2 - 1; }
  return scaleTo(x, Math.SQRT1_2);
}
/** The background pool: per hertz BG.perHzDb below the band of condition `c`. */
export function backPool(c, fs, rnd = Math.random) {
  const r = Math.SQRT1_2 * Math.sqrt(Math.pow(10, BG.perHzDb / 10) * bwOf(BG.bands) / bwOf([c.band]));
  return scaleTo(bandNoise(POOL_N, fs, BG.bands, rnd), r);
}

/**
 * One burst into `d` (length round(BURST·fs)): cut from `src` at `off0`, 10 ms edges,
 * and with gapMs > 0 a gap in the middle (gapMs between the half-amplitude points, 1 ms ramps).
 */
export function fillBurst(d, src, off0, fs, gapMs) {
  const n = d.length;
  for (let i = 0; i < n; i++) d[i] = src[(off0 + i) % src.length];
  const ne = Math.round(EDGE * fs);
  for (let i = 0; i < ne; i++) {
    const w = 0.5 - 0.5 * Math.cos(Math.PI * i / ne);
    d[i] *= w; d[n - 1 - i] *= w;
  }
  if (gapMs > 0) {
    const R = Math.min(GRAMP * 1000, gapMs) / 1000 * fs;       // ramp length (samples)
    const Z = Math.max(0, gapMs / 1000 * fs - R);              // length set to exactly 0
    const c0 = n / 2, a0 = Z / 2, a1 = Z / 2 + R;
    for (let i = Math.max(0, Math.floor(c0 - a1)); i <= Math.min(n - 1, Math.ceil(c0 + a1)); i++) {
      const a = Math.abs(i - c0);
      if (a <= a0) d[i] = 0;
      else if (a < a1) d[i] *= 0.5 - 0.5 * Math.cos(Math.PI * (a - a0) / R);
    }
  }
  return d;
}
/** The background for one trial into `d` (length round(BG_DUR·fs)): cut from `src` at `off0`, 50 ms edges. */
export function fillBackdrop(d, src, off0, fs) {
  const n = d.length;
  for (let i = 0; i < n; i++) d[i] = src[(off0 + i) % src.length];
  const ne = Math.round(BG.ramp * fs);
  for (let i = 0; i < ne; i++) {
    const w = 0.5 - 0.5 * Math.cos(Math.PI * i / ne);
    d[i] *= w; d[n - 1 - i] *= w;
  }
  return d;
}

/**
 * One trial: which burst has the gap, where each burst (and the background) is cut from its pool,
 * and the roved levels (dB re full scale). Random numbers are drawn in the class version's order.
 */
export function trialPlan(c, rnd = Math.random) {
  const target = rnd() < 0.5 ? "A" : "B";
  const offA = Math.floor(rnd() * POOL_N);
  const offB = Math.floor(rnd() * POOL_N);
  const rove = () => BASE_DB + c.db + (rnd() * 2 - 1) * ROVE;
  const dbA = rove();
  const dbB = rove();
  const offBg = c.band ? Math.floor(rnd() * POOL_N) : 0;   // the background is not roved
  return { target, offA, offB, dbA, dbB, offBg };
}

// ---- staircase ----
export function newRun(c) {
  return { id: c.id, gap: c.start, streak: 0, dir: 0, trials: [], reversals: [], done: false, threshold: null };
}

/**
 * Score one answer and move the track (changes `run`).
 * Returns { feedback: show correct/wrong for this answer, over: the run has ended }.
 */
export function step(run, ok) {
  const tr = { gap: run.gap, ok, rev: false };
  run.trials.push(tr);
  let move = 0;
  if (ok) { run.streak += 1; if (run.streak >= 2) { run.streak = 0; move = -1; } }
  else { run.streak = 0; move = 1; }
  if (move) {
    if (run.dir !== 0 && move !== run.dir) { tr.rev = true; run.reversals.push(run.gap); }
    const k = run.reversals.length < 2 ? 2 : Math.SQRT2;
    run.dir = move;
    run.gap = move < 0 ? Math.max(MIN_GAP, run.gap / k) : Math.min(MAX_GAP, run.gap * k);
  }
  return {
    feedback: run.reversals.length <= FB_REV,
    over: run.reversals.length >= REV_STOP || run.trials.length >= MAX_TRIALS,
  };
}

/** Geometric mean of reversals 3–8, or of the last 6 trials when there were 2 reversals or fewer. */
export function threshold(run) {
  const use = run.reversals.length > 2 ? run.reversals.slice(2).slice(-REV_USE) : run.trials.slice(-6).map(t => t.gap);
  return Math.exp(use.reduce((s, v) => s + Math.log(v), 0) / use.length);
}

export function finishRun(run) {
  run.threshold = threshold(run);
  run.done = true;
  return run;
}

/** Finished runs, in the order of CONDS. */
export const doneRuns = st => CONDS.map(c => st.runs[c.id]).filter(r => r && r.done);

/** The result string ("wide: 2.85ms, nb500: 11.2ms"), or null before the first condition is done. */
export function resultString(st) {
  const d = doneRuns(st);
  return d.length ? d.map(r => `${r.id}: ${fmt(r.threshold)}ms`).join(", ") : null;
}

const num = v => typeof v === "number" && isFinite(v) && v > 0;

/** Saved results as read from storage: { runs: { wide: run, nb500: run } }, keeping only finished runs that make sense. */
export function readSaved(raw) {
  const st = { runs: {} };
  const runs = raw && typeof raw === "object" ? raw.runs : null;
  if (!runs || typeof runs !== "object") return st;
  for (const c of CONDS) {
    const r = runs[c.id];
    if (r && typeof r === "object" && r.done === true && r.id === c.id && num(r.threshold)
      && Array.isArray(r.trials) && r.trials.length && r.trials.every(q => q && num(q.gap))
      && Array.isArray(r.reversals)) st.runs[c.id] = r;
  }
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

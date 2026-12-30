// TMTF (temporal modulation transfer function): the sounds, the procedure and the result without the page (no DOM, no
// audio), so that they can be tested in Node. The numbers are those of the class version (exp_tmtf.html, 2026-12-31):
//   Broadband Gaussian noise times 1 + m·sin(2πft + φ), divided by √(1 + m²/2): modulation adds power, and without this
//   the modulated noise would be the stronger one.
//   Three intervals of 750 ms (whole periods at every rate; 20 ms raised-cosine edges), 300 ms apart; one of them is
//   modulated, with a random starting phase. Level −24 dB re full scale.
//   The depth m is counted in steps k from 100%: one step is 2 dB, three steps halve the depth.
//   18 trials at each rate, from 100%. Every right answer halves the depth, until a wrong one at 25% or less (or a second
//   wrong one); from there on 2-down 1-up in steps of 4 dB. Right or wrong is shown up to the 2nd reversal only.
//   Threshold: the depth with 70.7% right answers on a psychometric function (Weibull) fitted to all 18 answers: the
//   mean of the likelihood over depths from −44 to +6 dB. A track this short has too few reversals to average.

export const RATES = [4, 16, 64, 256];                      // modulation rate (Hz)
export const SEC = 0.75, ISI = 0.3, LEAD = 0.3, EDGE = 0.02; // interval, pause between two, before the first, ramps (s)
export const LEVEL = -24, POOL_N = 1 << 18;                  // dB re full scale; noise made in advance (about 5.5 s)
export const N_ALT = 3, N = 18, K_MIN = -18, FB_REV = 2;     // intervals, trials, the shallowest depth (1.6%)

export const mOf = k => Math.pow(2, k / 3);                  // depth: 0 → 1, −3 → 0.5, −6 → 0.25 …
export const dbOf = k => 20 * Math.log10(mOf(k));            // 20 log m
export const depthOf = db => 100 * Math.pow(10, db / 20);    // dB → percent
/** A depth in percent, as it is printed: 100, 50, 13, 3, 1.6 */
export const percent = db => { const p = depthOf(db); return p >= 2.95 ? String(Math.round(p)) : p.toFixed(1); };

/** The rows of the map to listen to, shallow on top: 3, 6, 13, 25, 50 and 100%. */
export const MAP = [-15, -12, -9, -6, -3, 0];

// ---- the noise ----
/** Gaussian noise, rms 1. */
export function noisePool(rnd = Math.random, n = POOL_N) {
  const x = new Float32Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    let u = 0;
    while (u === 0) u = rnd();
    x[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    v += x[i] * x[i];
  }
  v = Math.sqrt(v / n);
  for (let i = 0; i < n; i++) x[i] /= v;
  return x;
}
export const samplesOf = (parts, fs) => parts * Math.round(SEC * fs);
/** Raised-cosine ramps of `ne` samples at both ends of `n`. */
const edges = (i, n, ne) => (i < ne ? 0.5 - 0.5 * Math.cos(Math.PI * i / ne) : i >= n - ne ? 0.5 - 0.5 * Math.cos(Math.PI * (n - 1 - i) / ne) : 1);

/**
 * Noise into `d` (samplesOf(depths.length, fs) long), cut from `pool` at `off`: one part of 750 ms for each depth in
 * `depths`, joined without a gap. Where parts are joined, the depth fades in and out over 20 ms: a sudden change could be
 * heard by itself.
 */
export function fillNoise(d, pool, off, fs, f, depths, phase = 0) {
  const n = Math.round(SEC * fs), ne = Math.round(EDGE * fs), total = n * depths.length;
  depths.forEach((m, j) => {
    for (let i = 0; i < n; i++) {
      const mm = depths.length > 1 ? m * edges(i, n, ne) : m;
      d[j * n + i] = pool[(off + j * n + i) % pool.length] * (1 + mm * Math.sin(2 * Math.PI * f * i / fs + phase)) / Math.sqrt(1 + mm * mm / 2);
    }
  });
  for (let i = 0; i < ne; i++) {
    const w = edges(i, total, ne);
    d[i] *= w;
    d[total - 1 - i] *= w;
  }
  return d;
}

/** One trial: which interval is modulated, and for each one where it is cut from the pool and its starting phase. */
export function trialPlan(rnd = Math.random) {
  const target = Math.floor(rnd() * N_ALT);
  return { target, parts: Array.from({ length: N_ALT }, () => ({ off: Math.floor(rnd() * POOL_N), phase: 2 * Math.PI * rnd() })) };
}
/** When the intervals of a trial begin (s after the press), and when the answer is awaited. */
export const startsOf = Array.from({ length: N_ALT }, (_, i) => LEAD + i * (SEC + ISI));
export const ASK_AT = startsOf[N_ALT - 1] + SEC + 0.05;

// ---- the procedure ----
/** trials: [k, 1 right | 0 wrong] */
export const newRun = f => ({ f, k: 0, trials: [], fast: true, miss: 0, streak: 0, dir: 0, reversals: 0 });

/** Score one answer and set the next depth (changes `run`). → { feedback: show right or wrong, over: that was the last one } */
export function step(run, ok) {
  const feedback = run.reversals < FB_REV;
  run.trials.push([run.k, ok ? 1 : 0]);
  let move = 0;
  if (run.fast) {
    if (ok) move = -3;
    else {
      move = 3;
      run.miss++;
      // One slip while the modulation is still deep is taken for getting used to the task
      if (run.k <= -6 || run.miss > 1) run.fast = false;
    }
  } else if (ok) {
    if (++run.streak === 2) { run.streak = 0; move = -2; }
  } else { run.streak = 0; move = 2; }
  if (move) {
    const dir = Math.sign(move);
    if (run.dir && dir !== run.dir) run.reversals++;
    run.dir = dir;
  }
  run.k = Math.max(K_MIN, Math.min(0, run.k + move));
  return { feedback, over: run.trials.length >= N };
}

// The psychometric function: a third by guessing, 4% slips, 70.7% right at the threshold.
const GUESS = 1 / N_ALT, LAPSE = 0.04, SLOPE = 2.6, AT_THRESHOLD = 0.907;
export const chanceRight = (db, thr) => GUESS + (1 - GUESS - LAPSE) * (1 - Math.exp(-AT_THRESHOLD * Math.pow(10, SLOPE * (db - thr) / 20)));

/** The threshold (dB) behind these answers. */
export function estimate(trials) {
  const grid = [];
  for (let v = -44; v <= 6; v += 0.5) {
    grid.push([v, trials.reduce((s, [k, ok]) => { const p = chanceRight(dbOf(k), v); return s + Math.log(ok ? p : 1 - p); }, 0)]);
  }
  const top = Math.max(...grid.map(g => g[1]));
  let sum = 0, at = 0;
  for (const [v, l] of grid) { const w = Math.exp(l - top); sum += w; at += w * v; }
  return at / sum;
}

// ---- the results: { res: { 4: trials, … } }, finished rates only ----
export const OVER = -1, UNDER = -35.5;                       // beyond these the task cannot tell the threshold
export const HIGHEST = 0, LOWEST = -36;                      // what is sent then
/** "over": not even 100% was surely heard; "under": the shallowest was; "" otherwise. */
export const beyond = db => (db > OVER ? "over" : db < UNDER ? "under" : "");

export const remaining = st => RATES.filter(f => !st.res[f]);
/** Thresholds of the finished rates: { 4: −24.9, … } */
export const thresholds = st => Object.fromEntries(RATES.filter(f => st.res[f]).map(f => [f, estimate(st.res[f])]));

/** Thresholds as they are sent: "4Hz:-25.1dB, 16Hz:-24.8dB, …". */
export const resultText = th => RATES.filter(f => f in th)
  .map(f => `${f}Hz:${({ over: HIGHEST, under: LOWEST })[beyond(th[f])] ?? th[f].toFixed(1)}dB`).join(", ");
/** The result string of the finished rates, or null before the first one. */
export const resultString = st => resultText(thresholds(st)) || null;
/** A result string → { 4: −25.1, … } (the known rates), or null. */
export function readResult(s) {
  const o = {};
  for (const [, f, v] of String(s).matchAll(/(\d+)Hz:(-?\d+(?:\.\d+)?)dB/g)) if (RATES.includes(+f)) o[+f] = +v;
  return Object.keys(o).length ? o : null;
}

/** Saved results as read from storage: only whole rows of answers that this page can give. */
export function readSaved(raw) {
  const st = { res: {} }, res = raw && typeof raw === "object" ? raw.res : null;
  if (res && typeof res === "object") {
    for (const f of RATES) {
      const v = res[f];
      if (Array.isArray(v) && v.length === N && v.every(a => Array.isArray(a) && Number.isInteger(a[0]) && a[0] <= 0 && a[0] >= K_MIN && (a[1] === 0 || a[1] === 1))) st.res[f] = v;
    }
  }
  return st;
}

/** The usual course in the literature (dB), schematic: flat at about 5% for slow modulation, bending near 50 Hz, then 3 dB
 *  per octave (Viemeister 1979; Bacon & Viemeister 1985). Shown only after all rates are measured. */
export const typical = f => -25.5 + 5 * Math.log10(1 + Math.pow(f / 25, 2));

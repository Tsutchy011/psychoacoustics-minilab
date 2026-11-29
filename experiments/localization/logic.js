// Sound localization: everything except sound output and the screen, so that it can be tested in Node.
// The procedure and the numbers are those of the class version (exp_localization.html, 2026-11-17: six directions);
// this version keeps only its broadband condition ("wide"; the class version also had low- and high-pass conditions).
//   Directions: left 90°, left 45°, front, right 45°, right 90°, back (+ = right). This order is also the order of
//   the answer buttons 1–6 and of the 18 answer digits in the result (spec.js).
//   Sounds: white Gaussian noise, 1.5 s, 10 ms raised-cosine ramps, 4 tokens, each normalized to peak 1, convolved
//   with each direction's head-related impulse responses (HRIRs). One common scale for all 24 sounds, so that the
//   largest peak is 0.71 (about −3 dBFS); scaling each sound by itself would remove the level difference between the ears.
//   Every sound is played at LEVEL plus a trim, so that the overall power (both ears together) is the same for every
//   direction and token: that of the front (mean of the 4 tokens). Both ears get the same trim, so the time and
//   level differences between the ears stay as they are.
//   18 trials: each direction 3 times with 3 of the 4 tokens (never one token twice for a direction), never the same
//   direction twice in a row.
// Different from the class version: the HRIRs are those of SADIE II, subject D1 (Neumann KU100 dummy head;
// © University of York, Apache License 2.0; see assets/hrir/README.md), and the page makes every sound from them,
// trims included, instead of loading prepared sound files.
//
// Cues of these sounds (below 1.5 kHz: time difference, + = left ear later; above 2 kHz: level difference,
// + = right ear louder): front 0 µs / +1.2 dB; left 45° −490 µs / −14.9 dB, right 45° +521 µs / +16.9 dB;
// left 90° −792 µs / −20.6 dB, right 90° +792 µs / +22.1 dB; back −21 µs / −0.5 dB. Front and back differ only in spectrum.
// Without trims the power would differ by up to 7.5 dB (the back is about 6 dB quieter than the front). With LEVEL
// and the trims the loudest sample is about −12 dBFS (trial sounds) and −11 dBFS (reference loops), so lowerTrims()
// changes nothing; it stays as a safeguard.
//
// Reference panel (見本): drag a dot around the head and the sound follows it, as in the class version.
// A 1 s periodic noise (its own seed) is filtered with the HRIRs of 24 directions (every 15°) by circular
// convolution, so each loop repeats without a seam. Mixing two neighbouring loops would blur the time difference
// between the ears, so it is taken out of each loop (the later ear is moved forward by itd samples, the
// low-frequency ITD stored with the HRIRs) and put back while playing, with a delay on that ear interpolated
// linearly between the two neighbours. At a 15° point the sound is exactly the HRIR convolution.

import { AZ, CONDS } from "./spec.js";

export const COND = CONDS[0];                               // "wide": the name of the result in the result string
export const FS = 48000;                                    // Hz: the rate of the HRIRs; all sounds are made at this rate
export const DIR_IDS = ["L90", "L45", "F", "R45", "R90", "B"];
export const DIRS = AZ.map((deg, i) => ({ id: DIR_IDS[i], deg }));

export const DUR = 1.5, RAMP = 0.01;                        // s: each noise token and its raised-cosine ramps
export const TOKENS = [1, 2, 3, 4];
export const SEED = 20260916;                               // fixed, so that every student hears the same 4 tokens
export const PEAK = 0.71;                                   // the largest peak of all sounds (about −3 dBFS)
export const LEVEL = -8;                                    // dB, every sound
export const PEAK_LIMIT = -1;                               // dBFS: the loudest sample allowed after LEVEL and trim
export const N_REP = 3;                                     // trials per direction (3 of the 4 tokens)
export const N_TRIALS = AZ.length * N_REP;                  // 18
export const ITI = 900;                                     // ms from an answer to the next sound
export const ANSWER_AFTER = 120;                            // ms after the sound ends until the answer buttons work
export const REVIEW_GAP = 2000, REVIEW_NEXT = 1000;         // ms: answer check, your answer → true direction → next
export const TEST = { deg: 0, tok: 1 };                     // the volume-setting sound: front, token 1

export const REF_STEP = 15;                                 // degrees between the reference loops
export const REF_AZ = Array.from({ length: 360 / REF_STEP }, (_, i) => -165 + REF_STEP * i);   // −165 … 180
export const REF_LEN = 1.0;                                 // s: one period of the reference noise
export const REF_SEED = 20261117;                           // the reference noise has its own fixed seed
export const REF_SPIN = 30;                                 // degrees per second when it goes round by itself (12 s)

export const gain = db => Math.pow(10, db / 20);
export const meanOf = a => a.reduce((s, v) => s + v, 0) / a.length;

// ---- noise ----

/** Small seeded random number generator (mulberry32): uniform in [0, 1). */
export function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal values from uniform ones (Box–Muller, both values of each pair). */
export function normals(rnd) {
  let spare = null;
  return () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    const u = 1 - rnd(), v = rnd();                       // u in (0, 1]: log(u) is finite
    const r = Math.sqrt(-2 * Math.log(u)), a = 2 * Math.PI * v;
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };
}

/** The 4 noise tokens: 1.5 s of white Gaussian noise, 10 ms raised-cosine ramps, each normalized to peak 1. */
export function makeTokens(count = TOKENS.length, fs = FS, seed = SEED) {
  const g = normals(mulberry32(seed));
  const n = Math.round(DUR * fs), nr = Math.round(RAMP * fs);
  const out = [];
  for (let k = 0; k < count; k++) {
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = g();
    for (let i = 0; i < nr; i++) {
      const w = 0.5 - 0.5 * Math.cos(Math.PI * i / nr);
      x[i] *= w;
      x[n - 1 - i] *= w;
    }
    let m = 0;
    for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(x[i]));
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i] / m;
    out.push(y);
  }
  return out;
}

/** The reference noise: one period (1 s) of white Gaussian noise, played as a loop. */
export function refNoise(fs = FS, seed = REF_SEED) {
  const g = normals(mulberry32(seed)), n = Math.round(REF_LEN * fs), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = g();
  return y;
}

// ---- levels and trims ----

export const peakOf = x => { let p = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; } return p; };

/** Overall power (dB, both ears together: Σ(L² + R²) / frames) and peak (dBFS) of frames [from, to). */
export function levelOf(chs, from = 0, to = chs[0].length) {
  let s = 0, p = 0;
  for (const x of chs) {
    for (let i = from; i < to; i++) {
      const v = x[i];
      s += v * v;
      const a = v < 0 ? -v : v;
      if (a > p) p = a;
    }
  }
  return { power: 10 * Math.log10(s / (to - from)), peak: 20 * Math.log10(p) };
}

/** The level everything is matched to: the mean power (dB) of the 4 front tokens. power[deg][token − 1] (dB). */
export const trimTarget = power => meanOf(power["0"]);

/** Trims (dB) of the trial sounds: power[deg][token − 1] (dB) → target − power. */
export function trimTable(power, target = trimTarget(power)) {
  const out = {};
  for (const d of AZ) out[d] = power[d].map(p => target - p);
  return out;
}

/** Trims (dB) of the reference loops: power[deg] (dB) → target − power, with the target of the trial sounds. */
export function refTrimTable(power, target) {
  const out = {};
  for (const d of REF_AZ) out[d] = target - power[d];
  return out;
}

function eachLeaf(a, b, f) {
  if (typeof a === "number") { f(a, b); return; }
  for (const k of Object.keys(a)) eachLeaf(a[k], b[k], f);
}
const mapLeaves = (a, f) => (typeof a === "number" ? f(a) : Array.isArray(a) ? a.map(v => mapLeaves(v, f))
  : Object.fromEntries(Object.entries(a).map(([k, v]) => [k, mapLeaves(v, f)])));

/** The loudest sample (dBFS) of all sounds as played: peak (dBFS) + LEVEL + trim. */
export function worstPeak(peak, trim, level = LEVEL) {
  let w = -Infinity;
  eachLeaf(peak, trim, (p, t) => { w = Math.max(w, p + level + t); });
  return w;
}

/** Every trim lowered by `db` (dB). */
export const shiftTrims = (trim, db) => (db ? mapLeaves(trim, v => v - db) : trim);

/** All trims down by the same amount (dB), so that the loudest sample stays at `limit`; every level difference stays. */
export function lowerTrims(trim, worst, limit = PEAK_LIMIT) {
  const shift = Math.max(0, worst - limit);
  return { trim: shiftTrims(trim, shift), shift };
}

// ---- trial order ----

export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The class version shuffled up to 50 times, which still left about 1 run in 500 with a direction twice in a row.
export const MAX_SHUFFLES = 500;
export const hasRepeat = list => list.some((q, i) => i > 0 && q.deg === list[i - 1].deg);

/** The 18 trials: [{ deg, tok }], each direction 3 times with 3 different tokens. */
export function trialOrder(rnd = Math.random) {
  const list = [];
  for (const d of DIRS) {
    for (const tok of shuffle(TOKENS.slice(), rnd).slice(0, N_REP)) list.push({ deg: d.deg, tok });
  }
  for (let k = 0; k < MAX_SHUFFLES; k++) {
    shuffle(list, rnd);
    if (!hasRepeat(list)) break;
  }
  return list;
}

export const newRun = (rnd = Math.random) => ({ list: trialOrder(rnd), i: 0, trials: [] });

/** Record the answer (degrees) to the current trial. Returns true when the run is over. */
export function answerTrial(run, ans) {
  const q = run.list[run.i];
  run.trials.push({ truth: q.deg, ans, ok: q.deg === ans, tok: q.tok });
  run.i++;
  return run.i >= run.list.length;
}

// ---- scoring ----

/** Left–right angle: front and back both count as 0°. */
export const latOf = deg => (deg === 180 ? 0 : deg);
/** Front heard as back, or back heard as front. */
export const isFB = t => (t.truth === 0 && t.ans === 180) || (t.truth === 180 && t.ans === 0);
/** Angle between two directions on the circle. */
export const arc = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
export const latErr = t => Math.abs(latOf(t.truth) - latOf(t.ans));

/** Hit rate (%), mean left–right error (degrees), front–back confusions (% of the front and back trials). */
export function stats(trials) {
  const n = trials.length;
  const ok = trials.filter(t => t.ok).length;
  const lat = n ? trials.reduce((s, t) => s + latErr(t), 0) / n : 0;
  const fbTrials = trials.filter(t => t.truth === 0 || t.truth === 180);
  const fbN = fbTrials.filter(isFB).length, fbT = fbTrials.length;
  return { n, ok, hit: n ? Math.round(ok / n * 100) : 0, lat: Math.round(lat), fb: fbT ? Math.round(fbN / fbT * 100) : 0, fbN, fbT };
}

/**
 * The 18 answer digits for the class chart (presented × answered): for the presented directions in the order of
 * DIRS, the answers as button numbers (1–6), 3 per direction, sorted within each group (only the counts are used).
 * "" unless every direction has exactly 3 answers.
 */
export function ansCode(trials) {
  const g = DIRS.map(d => trials.filter(t => t.truth === d.deg).map(t => AZ.indexOf(t.ans) + 1).sort((a, b) => a - b));
  return g.every(x => x.length === N_REP && x.every(k => k >= 1)) ? g.map(x => x.join("")).join("") : "";
}

/** The result string ("wide:72/13/17/112233…": hit % / left–right error / front–back %), or null before the run is done. */
export function resultString(trials) {
  if (!trials || !trials.length) return null;
  const s = stats(trials), a = ansCode(trials);
  return `${COND}:${s.hit}/${s.lat}/${s.fb}` + (a ? "/" + a : "");
}

const cleanTrial = q => (q && typeof q === "object" && AZ.includes(q.truth) && AZ.includes(q.ans) && TOKENS.includes(q.tok)
  ? { truth: q.truth, ans: q.ans, ok: q.truth === q.ans, tok: q.tok } : null);

/**
 * Saved results as read from storage: { trials (the 18 answers of the finished run, or null), refOpen }.
 * Anything else is dropped, including the three-condition records of earlier test versions of this page.
 */
export function readSaved(raw) {
  const st = { trials: null, refOpen: true };
  if (!raw || typeof raw !== "object") return st;
  if (raw.refOpen === false) st.refOpen = false;
  if (Array.isArray(raw.trials)) {
    const trials = raw.trials.map(cleanTrial);
    if (trials.length === N_TRIALS && trials.every(Boolean) && DIRS.every(d => trials.filter(q => q.truth === d.deg).length === N_REP)) {
      st.trials = trials;
    }
  }
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

// ---- reference panel ----

/** Direction in (−180, 180]. */
export const wrapAz = a => { const x = ((((a + 180) % 360) + 360) % 360) - 180; return x === -180 ? 180 : x; };
/** The key of reference loop k (k = 0 is the front, counting clockwise; any integer). */
export const refKey = k => { const n = REF_AZ.length, a = (((k % n) + n) % n) * REF_STEP; return String(a > 180 ? a - 360 : a); };

/**
 * What to play for the dot at `az` degrees: the weights of the two neighbouring loops (amplitudes, summing to 1)
 * and the time difference to put back (s, + = left ear later), linear between the neighbours' values `itdSec`.
 */
export function refMix(az, itdSec) {
  const p = ((((az % 360) + 360) % 360) / REF_STEP) % REF_AZ.length;
  const k0 = Math.floor(p), w1 = p - k0, a = refKey(k0), b = refKey(k0 + 1);
  const w = {};
  w[a] = 1 - w1;
  w[b] = (w[b] || 0) + w1;
  return { w, itd: (1 - w1) * itdSec[a] + w1 * itdSec[b] };
}

/** The direction (degrees, 0 = front = up, + = right) of a point (x right, y down) seen from the centre. */
export const angleOf = (x, y) => Math.atan2(x, -y) * 180 / Math.PI;

/** One channel of a loop moved forward by d samples, circularly (the loop repeats): out[j] = x[(j + d) mod n]. */
export function advance(x, d) {
  const n = x.length, k = ((d % n) + n) % n, out = new Float32Array(n);
  out.set(x.subarray(k), 0);
  out.set(x.subarray(0, k), n - k);
  return out;
}

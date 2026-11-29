// Masking pattern: everything without sound output or screen, so that it can be checked in Node.
// Numbers, rules and sample formulas are those of the class version (exp_masking_pattern.html, 2026-11).

import { FREQS } from "./spec.js";

// Signal frequencies (Hz): ±2 and ±4 ERB around 1 kHz on the basilar membrane. Equal steps in Hz
// (500 and 1500, say) would put the upper tone closer to the masker (−4.9 vs +3.2 ERB) and make the
// high-frequency side look wider whatever the ear does.
export { FREQS };
export const FC = 1000, BW = 100, NOISE_T = 2, MASK_DB = -24;   // masker: 1 kHz band of noise, 100 Hz wide, 2 s loop, −24 dB re full scale
export const ON = 0.30, OFF = 0.30, RAMP = 0.02;                // pulsed signal: 300 ms on / 300 ms off, 20 ms raised-cosine ramps
export const N_PULSE = 10, STEP_DB = 5, REPEATS = 2;            // 10 pulses 5 dB apart; each frequency twice in each condition
export const START = { masked: -12, quiet: -30 };               // level of the first pulse (dB re full scale)
// Highest first level of a series (dB re full scale). The class version had no ceiling, so answering
// "none heard" again and again (or only the first pulse) could start a series above full scale (clipped).
export const TOP = -6;
export const MODES = ["masked", "quiet"];                       // with masker, without masker

export const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
export const gain = db => Math.pow(10, db / 20);
/** The 10 levels of one series (dB): s0, s0 − 5, …, s0 − 45. */
export const levels = s0 => Array.from({ length: N_PULSE }, (_, i) => s0 - i * STEP_DB);

// ---- answers ----
// st.masked[f] / st.quiet[f] = [threshold 1, threshold 2] (dB); st.start["masked:570"] = first level of the next series;
// st.mode = the condition being measured (kept, so that coming back does not switch to the other condition).

export const emptyState = () => ({ masked: {}, quiet: {}, start: {}, mode: "masked" });

/** Saved answers (from localStorage) → a clean state. Anything unexpected is left out. */
export function readState(raw) {
  const st = emptyState();
  if (!raw || typeof raw !== "object") return st;
  for (const k of MODES) {
    const src = raw[k] && typeof raw[k] === "object" ? raw[k] : {};
    for (const f of FREQS) {
      const v = Array.isArray(src[f]) ? src[f].filter(Number.isFinite).slice(-REPEATS) : [];
      if (v.length) st[k][f] = v;
    }
    const start = raw.start && typeof raw.start === "object" ? raw.start : {};
    for (const f of FREQS) if (Number.isFinite(start[k + ":" + f])) st.start[k + ":" + f] = start[k + ":" + f];
  }
  if (MODES.includes(raw.mode)) st.mode = raw.mode;
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

/** First level of the next series for this condition and frequency. */
export const startOf = (st, mode, f) => Math.min(TOP, st.start[mode + ":" + f] != null ? st.start[mode + ":" + f] : START[mode]);

/**
 * One answer: n of the 10 pulses were heard in a series that began at s0 (dB). Changes st.
 * 0 or all 10 are not recorded: the next series starts 20 dB higher or lower instead.
 * Otherwise the threshold is the level of the last pulse heard, and the next series starts 20 dB above it.
 * Every next start is at most TOP; "top" means none were heard although the series already began at TOP.
 * Returns { kind: "none" | "top" | "all" } or { kind: "run", th, got } (got = runs recorded for this frequency).
 */
export function answer(st, mode, f, s0, n) {
  const k = mode + ":" + f;
  if (n === 0) { st.start[k] = Math.min(s0 + 20, TOP); return { kind: s0 < TOP ? "none" : "top" }; }
  if (n === N_PULSE) { st.start[k] = s0 - 20; return { kind: "all" }; }
  const th = s0 - (n - 1) * STEP_DB;            // the level of the last pulse heard
  st[mode][f] = (st[mode][f] || []).concat(th).slice(-REPEATS);
  st.start[k] = Math.min(th + 4 * STEP_DB, TOP); // the next series starts a little above it (at most TOP)
  return { kind: "run", th, got: st[mode][f].length };
}

export const isDone = (st, mode, f) => (st[mode][f] || []).length >= REPEATS;
export const doneCount = (st, mode) => FREQS.filter(f => isDone(st, mode, f)).length;
/** Mean threshold (dB re full scale) once both runs are in, else null. */
export const val = (st, mode, f) => (isDone(st, mode, f) ? mean(st[mode][f]) : null);
/** A level relative to the masker level (as the page shows thresholds). */
export const rel = v => v - MASK_DB;
/** Amount of masking = threshold with masker − threshold without masker (only when both are in). */
export function amount(st, f) {
  const a = val(st, "masked", f), b = val(st, "quiet", f);
  return a != null && b != null ? a - b : null;
}

/** The result string, e.g. "570:4, 760:16, 1000:30, 1300:20, 1660:9" (FORMATS.masking_pattern); null until all 5 are in. */
export function resultString(st) {
  if (!FREQS.every(f => amount(st, f) != null)) return null;
  return FREQS.map(f => `${f}:${Math.round(amount(st, f))}`).join(", ");
}

// ---- sounds (sample values only; main.js puts them into audio buffers) ----

/** One signal pulse into d (length round(ON · fs)): a sine of f Hz with RAMP-long raised-cosine ramps. */
export function fillPulse(d, f, fs) {
  const n = d.length, nr = Math.round(RAMP * fs);
  for (let i = 0; i < n; i++) {
    let w = 1;
    if (i < nr) w = 0.5 - 0.5 * Math.cos(Math.PI * i / nr);
    else if (i > n - nr) w = 0.5 - 0.5 * Math.cos(Math.PI * (n - i) / nr);
    d[i] = w * Math.sin(2 * Math.PI * f * i / fs);
  }
  return d;
}

/**
 * The masker into d (zero-filled, length round(NOISE_T · fs)): sinusoids 1/NOISE_T Hz apart with random phases
 * from FC − BW/2 to FC + BW/2, scaled to an RMS of 1/√2 (that of a full-scale sine).
 * Strictly band-limited, and it loops without a seam.
 */
export function fillNoise(d, fs, rand = Math.random) {
  const n = d.length, df = 1 / NOISE_T, k0 = Math.ceil((FC - BW / 2) / df), k1 = Math.floor((FC + BW / 2) / df);
  for (let k = k0; k <= k1; k++) {
    const w = 2 * Math.PI * k * df / fs, ph = rand() * 2 * Math.PI;
    for (let i = 0; i < n; i++) d[i] += Math.sin(w * i + ph);
  }
  let s = 0;
  for (let i = 0; i < n; i++) s += d[i] * d[i];
  const sc = (1 / Math.SQRT2) / Math.sqrt(s / n);
  for (let i = 0; i < n; i++) d[i] *= sc;
  return d;
}

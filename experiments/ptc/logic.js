// Psychophysical tuning curve: everything without sound output or screen, so that it can be checked in Node.
// Numbers, rules and sample formulas are those of the class version (exp_ptc.html, 2026-11).

import { FREQS } from "./spec.js";

// Masker centre frequencies (Hz): 1 kHz ± 100, 200 and 400 Hz. Auditory filter shapes are usually described
// by the distance from the centre in Hz (Δf / fc; Patterson 1976; Glasberg & Moore 1990), and so is their symmetry.
export const FCS = FREQS;
export const PROBE_F = 1000, ON = 0.30, OFF = 0.30, RAMP = 0.02;   // probe: 1 kHz, 300 ms on / 300 ms off, 20 ms ramps
export const BW = 50, NOISE_T = 2;                                 // masker: 50 Hz wide, 2 s seamless loop
export const N_STEP = 10, STEP_DB = 5, REPEATS = 2, SL = 10;
export const PROBE_START = -30;     // first level of the series without masker (dB re full scale)
export const MASK_DB = -20;         // masker level, the same all through a series
export const PROBE_TOP = -6;        // highest first level of a series with masker
export const TEST_DB = -30, TEST_N = 6;   // step 1: six probe pulses at −30 dB

export const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
export const gain = db => Math.pow(10, db / 20);
/** The 10 levels of one series (dB): s0, s0 − 5, …, s0 − 45. */
export const levels = s0 => Array.from({ length: N_STEP }, (_, i) => s0 - i * STEP_DB);

// ---- answers ----
// st.th = [threshold 1, threshold 2] without masker; st.probe = that mean (rounded) + 10 dB;
// st.masker[fc] = [threshold 1, threshold 2] with the masker at fc; st.start[fc] = first level of the next series.

export const emptyState = () => ({ th: [], probe: null, masker: {}, start: {} });

/** Saved answers (from localStorage) → a clean state. Anything unexpected is left out. */
export function readState(raw) {
  const st = emptyState();
  if (!raw || typeof raw !== "object") return st;
  if (Array.isArray(raw.th)) st.th = raw.th.filter(Number.isFinite).slice(-REPEATS);
  // The probe level exists only once both runs without masker are in (as the page sets it).
  if (Number.isFinite(raw.probe) && st.th.length >= REPEATS) st.probe = raw.probe;
  const masker = raw.masker && typeof raw.masker === "object" ? raw.masker : {};
  const start = raw.start && typeof raw.start === "object" ? raw.start : {};
  for (const fc of FCS) {
    const v = Array.isArray(masker[fc]) ? masker[fc].filter(Number.isFinite).slice(-REPEATS) : [];
    if (v.length) st.masker[fc] = v;
    if (Number.isFinite(start[fc])) st.start[fc] = start[fc];
  }
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

/**
 * One answer without masker (step 2): n of the 10 pulses from PROBE_START down were heard. Changes st.
 * 0 or all 10 are not recorded (the student changes the volume and tries again).
 * Returns { kind: "none" | "all" | "run" } or, once both runs are in, { kind: "done", th, probe }.
 */
export function answerQuiet(st, n) {
  if (n === 0) return { kind: "none" };
  if (n === N_STEP) return { kind: "all" };
  st.th = st.th.concat(PROBE_START - (n - 1) * STEP_DB).slice(-REPEATS);
  if (st.th.length < REPEATS) return { kind: "run" };
  st.probe = Math.round(mean(st.th)) + SL;
  return { kind: "done", th: Math.round(mean(st.th)), probe: st.probe };
}

/** First probe level of a series with masker: well above the threshold without masker, at most PROBE_TOP. */
export const maskStart = st => Math.min(PROBE_TOP, st.probe + (N_STEP - 1) * STEP_DB);
export const startOf = (st, fc) => Math.min(PROBE_TOP, st.start[fc] != null ? st.start[fc] : maskStart(st));

/**
 * One answer with the masker at fc (step 3): n of the 10 probe pulses were heard in a series that began at s0. Changes st.
 * None heard: the next series starts 20 dB higher (at most PROBE_TOP). All heard: 20 dB lower.
 * Otherwise the threshold is the level of the last pulse heard, and the next series starts 20 dB above it,
 * also at most PROBE_TOP (the class version did not cap this one, so a series could start above full scale).
 * "top" means none were heard although the series already began at PROBE_TOP.
 * Returns { kind: "none" | "top" | "all" } or { kind: "run", th, got }.
 */
export function answerMasked(st, fc, s0, n) {
  if (n === 0) { st.start[fc] = Math.min(s0 + 20, PROBE_TOP); return { kind: s0 < PROBE_TOP ? "none" : "top" }; }
  if (n === N_STEP) { st.start[fc] = s0 - 20; return { kind: "all" }; }
  const th = s0 - (n - 1) * STEP_DB;            // the probe level of the last pulse heard
  st.masker[fc] = (st.masker[fc] || []).concat(th).slice(-REPEATS);
  st.start[fc] = Math.min(th + 4 * STEP_DB, PROBE_TOP);   // the next series starts a little above it (at most PROBE_TOP)
  return { kind: "run", th, got: st.masker[fc].length };
}

/** Threshold without masker (mean of the runs; 0 before any). */
export const quietTh = st => (st.th.length ? mean(st.th) : 0);
/** Threshold elevation = masked threshold − threshold without masker, for each masker frequency with both runs in. */
export const rows = st => FCS.filter(f => (st.masker[f] || []).length >= REPEATS)
  .map(f => ({ f, rel: mean(st.masker[f]) - quietTh(st), runs: st.masker[f] }));

/** The result string, e.g. "600:5, 800:12, …, 1400:4" (FORMATS.ptc); null until all 7 are in. */
export function resultString(st) {
  const d = rows(st);
  return d.length === FCS.length ? d.map(p => `${p.f}:${Math.round(p.rel)}`).join(", ") : null;
}

// ---- sounds (sample values only; main.js puts them into audio buffers) ----

/** One probe pulse into d (length round(ON · fs)): a sine of f Hz with RAMP-long raised-cosine ramps. */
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
 * A masker into d (zero-filled, length round(NOISE_T · fs)): sinusoids 1/NOISE_T Hz apart with random phases
 * from fc − BW/2 to fc + BW/2, scaled to an RMS of 1/√2 (that of a full-scale sine).
 * Strictly band-limited, and it loops without a seam.
 */
export function fillNoise(d, fc, fs, rand = Math.random) {
  const n = d.length, df = 1 / NOISE_T, k0 = Math.ceil((fc - BW / 2) / df), k1 = Math.floor((fc + BW / 2) / df);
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

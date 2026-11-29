// Combination tone (2f₁−f₂): the rules of the student page, without the page or the sound,
// so that they can be checked in Node. All values are those of the class version
// (exp_combination_tone.html, 2026-11).

import { PAIRS as LIST } from "./spec.js";

// Combination tones are easiest to hear with a ratio f₂/f₁ near 1.2; the last pair (1.4) shows how the ratio matters.
export const PAIRS = LIST.map(([f1, f2]) => ({ id: f1 + "/" + f2, f1, f2 }));
export const TEST = PAIRS[1];                        // 1200 + 1440 Hz, the easiest to hear, for setting the volume
export const PAIR_DB = -24, PROBE_DB = -38;          // dB re full scale; the combination tone is faint, so the probe is soft too
export const ON = 0.9, OFF = 0.25, RAMP = 0.02;      // two tones and probe take turns: 900 ms on, 250 ms off, 20 ms ramps
export const PERIOD = 2 * (ON + OFF);                // one loop: two tones, gap, probe, gap (2.3 s)
export const RANGE = { min: 500, max: 1600, step: 5 };   // probe frequency (Hz)
export const STEPS = [-50, -5, 5, 50];               // the step buttons (Hz)

export const cdt = p => 2 * p.f1 - p.f2;             // 2f₁ − f₂
export const clampHz = v => Math.max(RANGE.min, Math.min(RANGE.max, v));
export const nudge = (v, step) => clampHz(v + step);

// ---- answers: { hz: { "f1/f2": matched Hz, or 0 for "not heard" } } ----
export const answered = (st, p) => Object.prototype.hasOwnProperty.call(st.hz, p.id);
/** Start of the probe: the recorded pitch if there is one; otherwise somewhere at random
 *  between 700 and 1400 Hz (in 5 Hz steps), so that the start gives no cue. */
export function startHz(st, p, rand = Math.random) {
  const v = st.hz[p.id];
  return clampHz(answered(st, p) && v ? v : 700 + Math.round(rand() * 140) * 5);
}
export const remaining = st => PAIRS.filter(p => !answered(st, p));
export const isReady = st => remaining(st).length === 0;
export const heard = st => PAIRS.filter(p => answered(st, p) && st.hz[p.id]);
/** The result string (null until all four pairs are answered), e.g. "1000/1200:800, 1200/1440:-, …". */
export function resultString(st) {
  if (!isReady(st)) return null;
  return PAIRS.map(p => `${p.f1}/${p.f2}:${st.hz[p.id] ? st.hz[p.id] : "-"}`).join(", ");
}
/** Saved answers, keeping only what this page could have recorded. */
export function readSaved(s) {
  const hz = {};
  const src = s && typeof s === "object" && s.hz && typeof s.hz === "object" ? s.hz : {};
  for (const p of PAIRS) {
    if (!Object.prototype.hasOwnProperty.call(src, p.id)) continue;
    const v = src[p.id];
    if (v === 0 || (Number.isFinite(v) && v >= RANGE.min && v <= RANGE.max)) hz[p.id] = v;
  }
  return { hz };
}

// ---- chart and lamps ----
/** Range of both axes of the own chart: 600–1500 Hz, widened in 100 Hz steps if a match lies outside. */
export function plotRange(st) {
  const vs = heard(st).map(p => st.hz[p.id]);
  return [Math.min(600, ...vs.map(v => Math.floor(v / 100) * 100)), Math.max(1500, ...vs.map(v => Math.ceil(v / 100) * 100))];
}
/** Position in the loop (s) `dt` seconds after it started. */
export const phaseAt = dt => ((dt % PERIOD) + PERIOD) % PERIOD;
/** Which lamp is lit `dt` seconds after the loop started. */
export function lampsAt(dt) {
  const ph = phaseAt(dt);
  return { pair: ph < ON, probe: ph >= ON + OFF && ph < 2 * ON + OFF };
}

// ---- sound ----
/** One loop of two slots (2 × 1150 ms). The sum of sines at `freqs` (divided by their number, so it cannot clip)
 *  fills slot 1 (the two tones) or slot 2 (the probe): 900 ms with 20 ms raised-cosine ramps; the rest is silence. */
export function toneSamples(fs, freqs, slot) {
  const half = Math.round((ON + OFF) * fs), d = new Float32Array(2 * half);
  const nOn = Math.round(ON * fs), nr = Math.round(RAMP * fs), o = slot === 2 ? half : 0;
  for (let i = 0; i < nOn; i++) {
    let w = 1;
    if (i < nr) w = 0.5 - 0.5 * Math.cos(Math.PI * i / nr);
    else if (i > nOn - nr) w = 0.5 - 0.5 * Math.cos(Math.PI * (nOn - i) / nr);
    let v = 0;
    for (const f of freqs) v += Math.sin(2 * Math.PI * f * i / fs);
    d[o + i] = w * v / freqs.length;
  }
  return d;
}

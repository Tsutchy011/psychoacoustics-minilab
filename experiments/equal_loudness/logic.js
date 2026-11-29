// Equal-loudness contour: the rules of the student page, without the page or the sound,
// so that they can be checked in Node. All values are those of the class version
// (exp_equal_loudness.html, 2026-11).

import { FREQS } from "./spec.js";

export { FREQS };                                    // 125, 250, 500, 2000, 4000, 8000 Hz
export const MAIN = [125, 500, 4000];                // required; the other three are optional
export const REF_F = 1000, REF_DB = -30;             // the standard: 1 kHz at −30 dB re full scale
export const ON = 0.5, OFF = 0.25, RAMP = 0.02;      // standard and comparison take turns: 500 ms on, 250 ms off, 20 ms ramps
export const PERIOD = 2 * (ON + OFF);                // one loop: standard, gap, comparison, gap (1.5 s)
export const RANGE = { min: -80, max: -3, step: 1 }; // level of the comparison (dB re full scale)
export const STEPS = [-5, -1, 1, 5];                 // the step buttons (dB)
export const START = 15;                             // each matching starts 15 dB above or below the standard, in turn

export const hz = f => (f >= 1000 ? f / 1000 + " kHz" : f + " Hz");
export const clampLevel = v => Math.max(RANGE.min, Math.min(RANGE.max, v));
/** Start level of a matching. The first one starts above, then below, and so on (both sides of the
 *  method of limits). A recorded value is never the start: it would itself be a cue. */
export const startLevel = above => clampLevel(REF_DB + (above ? START : -START));
export const nudge = (level, step) => clampLevel(level + step);
/** What is recorded: the comparison level re the standard (dB, a whole number). */
export const relOf = level => Math.round(level) - REF_DB;
const REL_LO = RANGE.min - REF_DB, REL_HI = RANGE.max - REF_DB;   // −50 … +27 dB

// ---- ISO 226:2003 (20 Hz – 12.5 kHz), for the grey reference line ----
const ISO_F  = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500];
const ISO_AF = [0.532, 0.506, 0.480, 0.455, 0.432, 0.409, 0.387, 0.367, 0.349, 0.330, 0.315, 0.301, 0.288, 0.276, 0.267, 0.259, 0.253, 0.250, 0.246, 0.244, 0.243, 0.243, 0.243, 0.242, 0.242, 0.245, 0.254, 0.271, 0.301];
const ISO_LU = [-31.6, -27.2, -23.0, -19.1, -15.9, -13.0, -10.3, -8.1, -6.2, -4.5, -3.1, -2.0, -1.1, -0.4, 0.0, 0.3, 0.5, 0.0, -2.7, -4.1, -1.0, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1];
const ISO_TF = [78.5, 68.7, 59.5, 51.1, 44.0, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3.0, 2.2, 2.4, 3.5, 1.7, -1.3, -4.2, -6.0, -5.4, -1.5, 6.0, 12.6, 13.9, 12.3];
/** Sound pressure level (dB) of the `phon` contour at ISO_F[i]. */
export function isoSpl(i, phon) {
  const af = ISO_AF[i], lu = ISO_LU[i], tf = ISO_TF[i];
  const A = 4.47e-3 * (Math.pow(10, 0.025 * phon) - 1.15) + Math.pow(0.4 * Math.pow(10, (tf + lu) / 10 - 9), af);
  return 10 / af * Math.log10(A) - lu + 94;
}
/** The 60-phon contour re 60 dB (about 0 dB at 1 kHz). */
export const ISO_REL = ISO_F.map((f, i) => ({ f, rel: isoSpl(i, 60) - 60 }));
export const ISO_PLOT = ISO_REL.filter(p => p.f >= 100 && p.f <= 10000);
export const isoAt = f => { const p = ISO_REL.find(q => q.f === f); return p ? p.rel : null; };

// ---- answers: { rel: { [Hz]: dB re the standard } } ----
/** Saved answers, keeping only what this page could have recorded. */
export function readSaved(s) {
  const rel = {};
  const src = s && typeof s === "object" && s.rel && typeof s.rel === "object" ? s.rel : {};
  for (const f of FREQS) {
    const v = src[f];
    if (Number.isInteger(v) && v >= REL_LO && v <= REL_HI) rel[f] = v;
  }
  return { rel };
}
export const rows = st => FREQS.filter(f => st.rel[f] != null).map(f => ({ f, rel: st.rel[f] }));
export const missingMain = st => MAIN.filter(f => st.rel[f] == null);
export const isReady = st => missingMain(st).length === 0;
/** The result string (null until the three required frequencies are in), e.g. "125:12, 500:2, 4000:-6".
 *  Optional frequencies are included when recorded, always in frequency order. */
export function resultString(st) {
  if (!isReady(st)) return null;
  return rows(st).map(p => `${p.f}:${p.rel}`).join(", ");
}

// ---- chart and lamps ----
/** Vertical range of the own chart: at least −20 … +30 dB, 5 dB of room, whole tens. */
export function yRange(data, iso = ISO_PLOT) {
  let lo = -20, hi = 30;
  for (const p of data.concat(iso)) { lo = Math.min(lo, p.rel - 5); hi = Math.max(hi, p.rel + 5); }
  return [Math.floor(lo / 10) * 10, Math.ceil(hi / 10) * 10];
}
/** Which lamp is lit `dt` seconds after the loop started. */
export function lampsAt(dt) {
  const ph = ((dt % PERIOD) + PERIOD) % PERIOD;
  return { ref: ph < ON, cmp: ph >= ON + OFF && ph < 2 * ON + OFF };
}

// ---- sound ----
/** One loop of two slots (2 × 750 ms). The tone of frequency f fills slot 1 (standard) or slot 2
 *  (comparison): 500 ms with 20 ms raised-cosine ramps, starting at sine phase 0; the rest is silence. */
export function pulseSamples(fs, f, slot) {
  const half = Math.round((ON + OFF) * fs), d = new Float32Array(2 * half);
  const nOn = Math.round(ON * fs), nr = Math.round(RAMP * fs), o = slot === 2 ? half : 0;
  for (let i = 0; i < nOn; i++) {
    let w = 1;
    if (i < nr) w = 0.5 - 0.5 * Math.cos(Math.PI * i / nr);
    else if (i > nOn - nr) w = 0.5 - 0.5 * Math.cos(Math.PI * (nOn - i) / nr);
    d[o + i] = w * Math.sin(2 * Math.PI * f * i / fs);
  }
  return d;
}

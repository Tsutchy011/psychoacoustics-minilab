// Stream segregation: everything except sound output and the screen, so that it can be tested in Node.
// The numbers are those of the class version (exp_streaming.html, 2026-11).
//
// Sound: sine tones in a gallop, low–high–low–pause, repeated. The low tone is 500 Hz; the high tone is
// 2, 4, 8 or 12 semitones above. Each tone fills 80% of its slot, with 8 ms linear ramps, at −26 dB re full scale.
// For each frequency difference two series of 6 tempo steps are played (the slot gets shorter, logarithmically):
//   split  ① segregation series, 250 → 60 ms per tone: one connected sequence → two streams
//   fuse   ② fusion series,       60 → 20 ms per tone: two streams → one again
// The student answers for how many steps the first impression lasted (0–6); the boundary is the slot length
// of that step (0 → the first step's slot length).

export const F_LOW = 500;                 // Hz
export const SEMIS = [2, 4, 8, 12];       // frequency differences (semitones)
export const LEVEL = -26;                 // dB re full scale, each tone
export const RAMP = 0.008;                // s, linear on and off ramps
export const TONE = 0.8;                  // tone length as a part of its slot
export const TEST_MS = 120;               // test sound: slot length (ms)
export const TEST_SEMI = 4;               // test sound: frequency difference (semitones)
export const N_STEP = 6;                  // tempo steps per series
export const STEP_SEC = 2.4;              // s, about how long each step lasts (fast steps get more repeats)
export const LEAD = 0.3;                  // s, from pressing play to the first tone
export const GAP = 0.3;                   // s, silence between steps
export const SERIES = [
  { id: "split", t0: 250, t1: 60 },       // ms per tone, first and last step
  { id: "fuse", t0: 60, t1: 20 },
];

export const gain = db => Math.pow(10, db / 20);
/** Tones per second (pauses count as slots, as on the class page). */
export const rateOf = ms => 1000 / ms;
export const highOf = semi => F_LOW * Math.pow(2, semi / 12);
/** Slot length (ms) of step i (0–5) of a series. */
export const tAt = (sr, i) => sr.t0 * Math.pow(sr.t1 / sr.t0, i / (N_STEP - 1));
/** Number of low–high–low–pause cycles in a step whose slot is d seconds: about STEP_SEC, at least 3. */
export const cyclesAt = d => Math.max(3, Math.round(STEP_SEC / (4 * d)));
/** The boundary (ms per tone) when the first impression lasted n steps (0–6). */
export const boundaryOf = (sr, n) => (n >= 1 ? tAt(sr, n - 1) : sr.t0);
/** Slot k of the gallop: its frequency, or null for the pause. */
export const slotFreq = (k, semi) => (k % 4 === 3 ? null : k % 4 === 1 ? highOf(semi) : F_LOW);

/**
 * Everything one series plays, starting at audio time `now` (s): the tones { t, f, dur },
 * the start of each step { i, at, ms }, and the end (after the last pause).
 */
export function seriesPlan(sr, semi, now) {
  const tones = [], steps = [], fHi = highOf(semi);
  let t = now + LEAD;
  for (let i = 0; i < N_STEP; i++) {
    const d = tAt(sr, i) / 1000, at = t;
    // Each step lasts about the same time; with a fixed number of repeats the fast steps would be over at once.
    const cycles = cyclesAt(d);
    for (let c = 0; c < cycles; c++) {
      for (let k = 0; k < 4; k++) {
        if (k !== 3) tones.push({ t, f: k === 1 ? fHi : F_LOW, dur: d * TONE });
        t += d;
      }
    }
    steps.push({ i, at, ms: tAt(sr, i) });
    t += GAP;
  }
  return { tones, steps, end: t };
}

// ---- saved answers: { "split:2": ms, "fuse:2": ms, … } ----

export const bkey = (sid, sm) => sid + ":" + sm;

/** Only the known boundaries with sensible values (anything else in storage is dropped). */
export function cleanBounds(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const sm of SEMIS) {
    for (const sr of SERIES) {
      const v = raw[bkey(sr.id, sm)];
      if (typeof v === "number" && isFinite(v) && v > 0) out[bkey(sr.id, sm)] = v;
    }
  }
  return out;
}

/** The result string, e.g. "split2:188, fuse2:48, split4:141" (ms per tone, rounded); "" when nothing is recorded. */
export function resultString(bound) {
  const parts = [];
  for (const sm of SEMIS) {
    for (const sr of SERIES) {
      const v = bound[bkey(sr.id, sm)];
      if (v != null) parts.push(`${sr.id}${sm}:${Math.round(v)}`);
    }
  }
  return parts.join(", ");
}

/** Frequency differences that still lack one of the two boundaries. */
export const remaining = bound => SEMIS.filter(sm => SERIES.some(sr => bound[bkey(sr.id, sm)] == null));

/** The recorded points of one series: [{ sm, ms }]. */
export const rowsOf = (bound, sid) => SEMIS.filter(sm => bound[bkey(sid, sm)] != null).map(sm => ({ sm, ms: bound[bkey(sid, sm)] }));

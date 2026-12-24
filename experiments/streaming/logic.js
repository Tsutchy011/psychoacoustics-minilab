// Stream segregation: everything except sound output and the screen, so that it can be tested in Node
// (server/test/streaming.test.mjs).
//
// Sound: sine tones in a gallop, low–high–low–pause, repeated. The low tone is 500 Hz; the high tone is
// 2, 4, 8 or 12 semitones above. Each tone fills 80% of its slot, with 8 ms linear ramps, at −26 dB re full scale.
//
// Tempo: one ladder of 8 steps for both series, from step 1 (slow, 250 ms per tone) to step 8 (fast, 50 ms).
// The shortest tone lasts 40 ms, so its pitch stays clear. (Until 2026-12-24 the fast series went on to 20 ms per
// tone: a 16 ms tone is nothing but its ramps, and hardly has a pitch.)
//
// Two series (method of limits), each in its own panel of the page:
//   split  segregation, steps 1 → 8, faster and faster:  one connected sequence → two streams
//   fuse   fusion,      steps 8 → 1, slower and slower:  two streams → one connected sequence
// The student answers up to which step the first percept lasted. The boundary is the geometric mean of that step
// and the next one, so that a change at the same place gives the same value in both directions.

export const F_LOW = 500;                 // Hz
export const SEMIS = [2, 4, 8, 12];       // frequency differences (semitones)
export const LEVEL = -26;                 // dB re full scale, each tone
export const RAMP = 0.008;                // s, linear on and off ramps
export const TONE = 0.8;                  // tone length as a part of its slot
export const TEST_MS = 120;               // test sound: slot length (ms)
export const TEST_SEMI = 4;               // test sound: frequency difference (semitones)
export const STEP_SEC = 2.4;              // s, about how long each step lasts (fast steps get more repeats)
export const LEAD = 0.3;                  // s, from pressing play to the first tone
export const GAP = 0.3;                   // s, silence between steps
export const LADDER = [250, 200, 160, 125, 100, 80, 63, 50];   // ms per tone (slot length) of steps 1–8
export const N_STEP = LADDER.length;
export const SERIES = [
  { id: "split", from: 1, to: 8 },        // steps in the order played
  { id: "fuse", from: 8, to: 1 },
];

export const gain = db => Math.pow(10, db / 20);
/** Tones per second (pauses count as slots, as on the class page). */
export const rateOf = ms => 1000 / ms;
export const highOf = semi => F_LOW * Math.pow(2, semi / 12);
/** 1 for a series that gets faster, −1 for one that gets slower. */
export const dirOf = sr => Math.sign(sr.to - sr.from);
/** The steps of a series, in the order played. */
export const stepsOf = sr => Array.from({ length: Math.abs(sr.to - sr.from) + 1 }, (_, i) => sr.from + dirOf(sr) * i);
/** Slot length (ms) of step k. One step beyond either end (0 and 9) goes on in the same ratio. */
export function msAt(k) {
  if (k < 1) return LADDER[0] * LADDER[0] / LADDER[1];
  if (k > N_STEP) return LADDER[N_STEP - 1] * LADDER[N_STEP - 1] / LADDER[N_STEP - 2];
  return LADDER[k - 1];
}
/** Number of low–high–low–pause cycles in a step whose slot is d seconds: about STEP_SEC, at least 3. */
export const cyclesAt = d => Math.max(3, Math.round(STEP_SEC / (4 * d)));
/** Slot k of the gallop: its frequency, or null for the pause. */
export const slotFreq = (k, semi) => (k % 4 === 3 ? null : k % 4 === 1 ? highOf(semi) : F_LOW);

// ---- answers: the last step with the first percept ----

/** The answer "the first step already sounded different": one step before the first (0 for split, 9 for fuse). */
export const noneOf = sr => sr.from - dirOf(sr);
/** The boundary (ms per tone) when the first percept lasted up to step `last`. */
export const boundaryOf = (sr, last) => Math.sqrt(msAt(last) * msAt(last + dirOf(sr)));
/** Where the boundary lies when the series did not reach it: 1 = faster, −1 = slower than the steps played (0: reached). */
export const beyond = (sr, last) => (last === sr.to ? dirOf(sr) : last === noneOf(sr) ? -dirOf(sr) : 0);

/**
 * Everything one series plays, starting at audio time `now` (s): the tones { t, f, dur },
 * the start of each step { k, at, ms }, and the end (after the last pause).
 */
export function seriesPlan(sr, semi, now) {
  const tones = [], steps = [];
  let t = now + LEAD;
  for (const k of stepsOf(sr)) {
    const ms = msAt(k), d = ms / 1000;
    steps.push({ k, at: t, ms });
    // Each step lasts about the same time; with a fixed number of repeats the fast steps would be over at once.
    for (let i = 0; i < cyclesAt(d) * 4; i++) {
      const f = slotFreq(i, semi);
      if (f != null) tones.push({ t, f, dur: d * TONE });
      t += d;
    }
    t += GAP;
  }
  return { tones, steps, end: t };
}

// ---- saved answers: { "split:2": step, "fuse:2": step, … } ----

export const akey = (sid, sm) => sid + ":" + sm;

/** Only answers the page can give (anything else in storage is dropped). */
export function cleanAnswers(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const sm of SEMIS) {
    for (const sr of SERIES) {
      const v = raw[akey(sr.id, sm)];
      if (v === noneOf(sr) || stepsOf(sr).includes(v)) out[akey(sr.id, sm)] = v;
    }
  }
  return out;
}

/** The result string, e.g. "split2:45, fuse2:56, split4:71" (ms per tone, rounded); "" when nothing is recorded. */
export function resultString(ans) {
  const parts = [];
  for (const sm of SEMIS) {
    for (const sr of SERIES) {
      const v = ans[akey(sr.id, sm)];
      if (v != null) parts.push(`${sr.id}${sm}:${Math.round(boundaryOf(sr, v))}`);
    }
  }
  return parts.join(", ");
}

/** Frequency differences a series still lacks. */
export const remaining = (ans, sr) => SEMIS.filter(sm => ans[akey(sr.id, sm)] == null);

/** The recorded points of one series: [{ sm, ms, out }]. */
export const rowsOf = (ans, sr) => SEMIS.filter(sm => ans[akey(sr.id, sm)] != null)
  .map(sm => ({ sm, ms: boundaryOf(sr, ans[akey(sr.id, sm)]), out: beyond(sr, ans[akey(sr.id, sm)]) }));

// Stream segregation: everything except sound output and the screen, so that it can be tested in Node
// (server/test/streaming.test.mjs).
//
// Sound: sine tones in a gallop, low–high–low–pause, repeated. The low tone is 500 Hz; the high tone is
// 2, 4, 8 or 12 semitones above. Each tone fills 80% of its slot, with 8 ms linear ramps, at −26 dB re full scale.
//
// Tempo: five steps, from step 1 (slow, 160 ms per tone) to step 5 (fast, 63 ms). Each step plays for about 5 s,
// because the tones take a few seconds to split into two streams, and is then judged on its own, with one of three
// answers: one sequence, two streams, or either (as you choose to listen). Together the 4 × 5 answers give the
// regions of the textbook figure (van Noorden, 1975): one below the fission boundary, two above the temporal
// coherence boundary, and either in between.
// (Until 2026-12-24 the page asked up to which step the first percept had lasted, in a series that got faster and
// one that got slower.)

export const F_LOW = 500;                 // Hz
export const SEMIS = [2, 4, 8, 12];       // frequency differences (semitones)
export const LEVEL = -26;                 // dB re full scale, each tone
export const RAMP = 0.008;                // s, linear on and off ramps
export const TONE = 0.8;                  // tone length as a part of its slot
export const TEST_MS = 120;               // test sound: slot length (ms)
export const TEST_SEMI = 4;               // test sound: frequency difference (semitones)
export const STEP_SEC = 5;                // s, about how long each step lasts (fast steps get more repeats)
export const LEAD = 0.3;                  // s, from starting a step to its first tone
export const NEXT_MS = 600;               // ms, from an answer to the next step
export const STEPS = [160, 125, 100, 80, 63];   // ms per tone (slot length) of steps 1–5
export const N_STEP = STEPS.length;
/** The three answers, in the order of the buttons; the id is the digit in the result string. */
export const ANSWERS = [{ id: "1", name: "one" }, { id: "3", name: "either" }, { id: "2", name: "two" }];

export const gain = db => Math.pow(10, db / 20);
/** Tones per second (pauses count as slots, as on the class page). */
export const rateOf = ms => 1000 / ms;
export const highOf = semi => F_LOW * Math.pow(2, semi / 12);
/** Number of low–high–low–pause cycles in a step whose slot is d seconds: about STEP_SEC. */
export const cyclesAt = d => Math.round(STEP_SEC / (4 * d));
/** Slot k of the gallop: its frequency, or null for the pause. */
export const slotFreq = (k, semi) => (k % 4 === 3 ? null : k % 4 === 1 ? highOf(semi) : F_LOW);

/** What step k (1–5) plays, starting at audio time `now` (s): the tones { t, f, dur } and the end (after the last pause). */
export function stepPlan(k, semi, now) {
  const d = STEPS[k - 1] / 1000, tones = [];
  let t = now + LEAD;
  for (let i = 0; i < cyclesAt(d) * 4; i++) {
    const f = slotFreq(i, semi);
    if (f != null) tones.push({ t, f, dur: d * TONE });
    t += d;
  }
  return { tones, end: t };
}

// ---- answers: { 2: "11111", 4: "11332", … }, five digits from the slow step to the fast one ----
// Only finished rows are kept: a frequency difference that was stopped halfway starts again at step 1.

const ROW = /^[123]{5}$/;
/** Only answers the page can give (anything else in storage is dropped). */
export function cleanAnswers(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const sm of SEMIS) if (typeof raw[sm] === "string" && ROW.test(raw[sm])) out[sm] = raw[sm];
  return out;
}
/** Frequency differences still to be judged. */
export const remaining = ans => SEMIS.filter(sm => !ans[sm]);
/** The answer ("1", "2", "3") at a frequency difference and a tempo (ms per tone); "" when there is none. */
export const answerAt = (ans, sm, ms) => (ans[sm] ? ans[sm][STEPS.indexOf(ms)] || "" : "");

/**
 * The result string, e.g. "split2:11111, split4:11332" (1 = one, 2 = two, 3 = either); "" when nothing is recorded.
 * It keeps the shape of the earlier one ("split2:45, fuse2:56", boundaries in ms), so that form checks and servers
 * that know only that shape take it too; five digits tell the two apart.
 */
export const resultString = ans => SEMIS.filter(sm => ans[sm]).map(sm => `split${sm}:${ans[sm]}`).join(", ");

/** The answers in a result string, or null when it has none (also for the earlier kind of result). */
export function readResult(s) {
  const raw = {};
  for (const m of String(s).matchAll(/split(\d+):(\d+)/g)) raw[m[1]] = m[2];
  const ans = cleanAnswers(raw);
  return Object.keys(ans).length ? ans : null;
}

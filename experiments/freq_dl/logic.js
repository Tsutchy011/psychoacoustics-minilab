// Frequency difference limen: the procedure without the page (no DOM, no audio), so that it can be tested in Node.
// The numbers are those of the class version (exp_freq_dl.html, 2026-11):
//   Two pairs of tones, A and B. Each tone 300 ms with 20 ms linear ramps; 300 ms between the two tones of a pair
//   (with 120 ms the two tones fuse into one wavering sound, and the task becomes beat detection), 600 ms between
//   the pairs. In one pair the second tone is Δf higher or lower (at random); the other pair has two equal tones.
//   Level −26 dB re full scale, roved ±3 dB (uniform) for every tone, so loudness is no cue.
//   2-down 1-up on Δf: steps ×2 until the 2nd reversal, then ×√2; Δf stays within 0.1 Hz … 30% of f.
//   Stop after 8 reversals or 80 trials. Threshold: geometric mean of reversals 3–8
//   (with 2 reversals or fewer: of the last 6 trials). Correct/wrong is shown up to the 2nd reversal only.

export const CONDS = [{ f: 1000, start: 20 }, { f: 4000, start: 80 }];   // start at a 2% difference
export const DUR = 0.3, GAP = 0.30, ISI = 0.6, RAMP = 0.02, BASE_DB = -26, ROVE = 3;
export const REV_STOP = 8, REV_USE = 6, MAX_TRIALS = 80;
export const FB_REV = 2;                   // correct/wrong is shown up to the 2nd reversal (not near the threshold)
export const SET = 2 * DUR + GAP;          // one pair, first onset to last offset (s)

/** Δf as the class version prints it (also in the result string). */
export const fmt = v => (v >= 10 ? v.toFixed(1) : v.toFixed(2));
export const condOf = f => CONDS.find(c => c.f === f) || null;

export function newRun(c) {
  return { f: c.f, df: c.start, streak: 0, dir: 0, trials: [], reversals: [], done: false, threshold: null };
}

/**
 * One trial: which pair has the difference, and the two tones of each pair (frequency, level in dB re full scale).
 * Random numbers are drawn in the class version's order: pair, direction, then the four levels.
 */
export function trialPlan(run, rnd = Math.random) {
  const target = rnd() < 0.5 ? "A" : "B";        // the pair with the difference
  const up = rnd() < 0.5 ? 1 : -1;               // its second tone is higher or lower
  const rove = () => BASE_DB + (rnd() * 2 - 1) * ROVE;
  const pair = withDiff => {
    const db1 = rove();
    const db2 = rove();
    return { f1: run.f, db1, f2: withDiff ? run.f + up * run.df : run.f, db2 };
  };
  const a = pair(target === "A");
  const b = pair(target === "B");
  return { target, up, pairs: [a, b] };
}

/**
 * Score one answer and move the track (changes `run`).
 * Returns { feedback: show correct/wrong for this answer, over: the run has ended }.
 */
export function step(run, ok) {
  const tr = { df: run.df, ok, rev: false };
  run.trials.push(tr);
  let move = 0;
  if (ok) { run.streak += 1; if (run.streak >= 2) { run.streak = 0; move = -1; } }
  else { run.streak = 0; move = 1; }
  if (move) {
    if (run.dir !== 0 && move !== run.dir) { tr.rev = true; run.reversals.push(run.df); }
    const k = run.reversals.length < 2 ? 2 : Math.SQRT2;
    run.dir = move;
    run.df = move < 0 ? Math.max(0.1, run.df / k) : Math.min(run.f * 0.3, run.df * k);
  }
  return {
    feedback: run.reversals.length <= FB_REV,
    over: run.reversals.length >= REV_STOP || run.trials.length >= MAX_TRIALS,
  };
}

/** Geometric mean of reversals 3–8, or of the last 6 trials when there were 2 reversals or fewer. */
export function threshold(run) {
  const use = run.reversals.length > 2 ? run.reversals.slice(2).slice(-REV_USE) : run.trials.slice(-6).map(t => t.df);
  return Math.exp(use.reduce((s, v) => s + Math.log(v), 0) / use.length);
}

export function finishRun(run) {
  run.threshold = threshold(run);
  run.done = true;
  return run;
}

/** Finished runs, in the order of CONDS. */
export const doneRuns = st => CONDS.map(c => st.runs[c.f]).filter(r => r && r.done);
export const percent = r => (r.threshold / r.f * 100).toFixed(2);

/** The result string ("1000Hz: df=3.20Hz (0.32%), 4000Hz: …"), or null before the first condition is done. */
export function resultString(st) {
  const d = doneRuns(st);
  return d.length ? d.map(r => `${r.f}Hz: df=${fmt(r.threshold)}Hz (${percent(r)}%)`).join(", ") : null;
}

const num = v => typeof v === "number" && isFinite(v) && v > 0;

/** Saved results as read from storage: { runs: { 1000: run, 4000: run } }, keeping only finished runs that make sense. */
export function readSaved(raw) {
  const st = { runs: {} };
  const runs = raw && typeof raw === "object" ? raw.runs : null;
  if (!runs || typeof runs !== "object") return st;
  for (const c of CONDS) {
    const r = runs[c.f];
    if (r && typeof r === "object" && r.done === true && r.f === c.f && num(r.threshold)
      && Array.isArray(r.trials) && r.trials.length && r.trials.every(q => q && num(q.df))
      && Array.isArray(r.reversals)) st.runs[c.f] = r;
  }
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

// Tests for the TMTF experiment (experiments/tmtf/logic.js and spec.js): the depth and the strength of its sounds, the
// staircase, the threshold behind 18 answers, the result string, the class chart (shallow on top), and the words the page
// uses.   Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RATES, MAP, SEC, ISI, LEAD, N, N_ALT, K_MIN, FB_REV, OVER, UNDER, HIGHEST, LOWEST, startsOf, ASK_AT,
  mOf, dbOf, percent, typical, noisePool, samplesOf, fillNoise, trialPlan,
  newRun, step, chanceRight, estimate, beyond, remaining, thresholds, resultText, resultString, readResult, readSaved,
} from "../../experiments/tmtf/logic.js";
import spec from "../../experiments/tmtf/spec.js";
import ja from "../../experiments/tmtf/i18n/ja.js";
import en from "../../experiments/tmtf/i18n/en.js";
import { resultRegex } from "../../js/formats.js";
import { summarize } from "../../js/stats.js";
import { chartSvg, LIGHT } from "../../js/charts.js";

const FS = 48000;
const whole = new RegExp("^(?:" + resultRegex("tmtf").source.replace(/^\^|\$$/g, "") + ")$");
const wordsOf = dict => (key, vars) => (dict[key.replace("tmtf.", "")] ?? (key === "share.sp" ? " " : key)).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
/** Random numbers that are the same in every run (mulberry32). */
const random = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const sd = v => { const m = mean(v); return Math.sqrt(mean(v.map(x => (x - m) ** 2))); };
const level = x => 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length);
const pool = noisePool(random(3));
/** The amplitude alone: "noise" that is 1 all the time. */
const envelope = (f, depths, phase) => fillNoise(new Float64Array(samplesOf(depths.length, FS)), [1], 0, FS, f, depths, phase);

test("each sound has the depth it says, and none is louder than another", () => {
  assert.ok(Math.abs(level(pool)) < 1e-4, "the noise has rms 1");
  for (const f of RATES) {
    assert.equal(f * SEC % 1, 0, `${f} Hz: whole periods in ${SEC} s`);
    for (const k of [...MAP, K_MIN]) {
      const m = mOf(k), steady = envelope(f, [m], 1).slice(0.05 * FS, 0.7 * FS), top = Math.max(...steady), low = Math.min(...steady);
      assert.ok(Math.abs((top - low) / (top + low) - m) < 0.002, `${f} Hz, ${percent(dbOf(k))}%`);
      // Modulated or not: the same strength (a long piece of the same noise, without its ramps)
      const piece = mm => fillNoise(new Float32Array(samplesOf(1, FS)), pool, 9000, FS, f, [mm], 1);
      assert.ok(Math.abs(level(piece(m)) - level(piece(0))) < 0.35, `${f} Hz, ${percent(dbOf(k))}%: ${(level(piece(m)) - level(piece(0))).toFixed(2)} dB`);
    }
  }
});

test("nothing clicks: the sounds fade in and out, and in the map the parts are joined where neither is modulated", () => {
  const x = envelope(4, [0, 1, 0, 1], 0), n = samplesOf(1, FS);
  assert.equal(x.length, 4 * n);
  assert.ok(Math.abs(x[0]) < 1e-9 && Math.abs(x.at(-1)) < 1e-9);
  let jump = 0;
  for (let i = 1; i < x.length; i++) jump = Math.max(jump, Math.abs(x[i] - x[i - 1]));
  assert.ok(jump < 0.003, `the largest step from sample to sample: ${jump}`);
  for (let j = 1; j < 4; j++) assert.ok(Math.abs(x[j * n] - 1) < 0.001, "a joint");
  // The parts without modulation stay flat; those with it go down to nothing and up to twice the mean
  const part = j => x.slice(j * n + 0.05 * FS, (j + 1) * n - 0.05 * FS);
  assert.ok(Math.max(...part(2)) - Math.min(...part(2)) < 1e-9);
  assert.ok(Math.min(...part(1)) < 0.001);
});

test("a trial: one of three intervals, 0.3 s apart, each with noise and a starting phase of its own", () => {
  assert.deepEqual(startsOf.map(t => +t.toFixed(2)), [0.3, 1.35, 2.4]);
  assert.equal(startsOf[0], LEAD);
  assert.ok(startsOf[1] - startsOf[0] - SEC - ISI < 1e-9);
  assert.ok(ASK_AT >= startsOf.at(-1) + SEC);
  const rnd = random(11), plans = Array.from({ length: 600 }, () => trialPlan(rnd));
  for (let i = 0; i < N_ALT; i++) assert.ok(Math.abs(plans.filter(p => p.target === i).length - 200) < 50, `interval ${i + 1}`);
  assert.ok(plans.every(p => p.parts.length === N_ALT && new Set(p.parts.map(q => q.off)).size === N_ALT));
});

test("the staircase: half the depth after each right answer, then two right ones down and one wrong one up", () => {
  const go = marks => { const run = newRun(16), at = [run.k]; for (const m of marks) { step(run, m === "o"); at.push(run.k); } return { run, at }; };
  assert.deepEqual(go("oooo").at, [0, -3, -6, -9, -12]);
  assert.deepEqual(go("ooox" + "oo" + "x" + "oooo").at, [0, -3, -6, -9, -6, -6, -8, -6, -6, -8, -8, -10]);
  // One slip while the modulation is still deep does not end the fast part; a second one does
  assert.deepEqual(go("oxoo").at, [0, -3, 0, -3, -6]);
  assert.deepEqual(go("oxoxoo").at, [0, -3, 0, -3, 0, 0, -2]);
  // Neither deeper than 100% nor shallower than the last step
  assert.deepEqual(go("xxxx").at, [0, 0, 0, 0, 0]);
  assert.equal(Math.min(...go("o".repeat(N)).at), K_MIN);
  // Right or wrong is shown up to the second reversal; the 18th answer is the last
  const run = newRun(4), shown = [], over = [];
  for (const m of "ooox" + "oo" + "x" + "oooooooooo" + "o") { const r = step(run, m === "o"); shown.push(r.feedback); over.push(r.over); }
  assert.equal(run.trials.length, N);
  assert.equal(shown.lastIndexOf(true), 5, "the 6th answer makes the second reversal");
  assert.deepEqual(shown.slice(6), Array(N - 6).fill(false));
  assert.equal(FB_REV, 2);
  assert.deepEqual([over.indexOf(true), over.filter(Boolean).length], [N - 1, 1]);
  assert.deepEqual(run.trials[0], [0, 1]);
});

test("the threshold behind 18 answers: right for listeners of every kind, undecided for who only guesses", () => {
  const rnd = random(5);
  const listener = thr => { const run = newRun(4); while (run.trials.length < N) step(run, rnd() < chanceRight(dbOf(run.k), thr)); return estimate(run.trials); };
  for (const thr of [-30, -25, -20, -10]) {
    const v = Array.from({ length: 400 }, () => listener(thr));
    assert.ok(Math.abs(mean(v) - thr) < 0.8, `${thr} dB: ${mean(v).toFixed(1)}`);
    assert.ok(sd(v) < 3.6, `${thr} dB: SD ${sd(v).toFixed(1)}`);
  }
  assert.ok(Math.abs(chanceRight(-20, -20) - 0.707) < 0.001, "70.7% right at the threshold");
  assert.ok(chanceRight(-60, -20) < 0.34 && chanceRight(0, -20) > 0.95);
  const guessed = Array.from({ length: 400 }, () => listener(60));
  assert.ok(guessed.filter(v => beyond(v) === "over").length > 370);
  assert.equal(beyond(estimate(Array.from({ length: N }, (_, i) => [Math.max(K_MIN, -3 * i), 1]))), "under", "everything right");
  assert.deepEqual([OVER - 0.1, UNDER + 0.1].map(beyond), ["", ""]);
});

test("the result string: 20 log m per rate, whole or in part; results beyond the task are sent as its ends", () => {
  const full = "4Hz:-25.1dB, 16Hz:-24.8dB, 64Hz:-20.2dB, 256Hz:-10.4dB";
  assert.equal(resultText({ 256: -10.41, 4: -25.1, 64: -20.2, 16: -24.8 }), full);
  assert.equal(resultText({ 4: -40.2, 256: 0.4 }), `4Hz:${LOWEST}dB, 256Hz:${HIGHEST}dB`);
  for (const s of [full, "64Hz:-20.2dB", "4Hz:-36dB, 256Hz:0dB"]) {
    assert.match(s, whole);
    assert.equal(resultText(readResult(s)), s);
    assert.deepEqual(spec.parse(s).main, readResult(s));
  }
  // (a depth over 100% does not exist)
  for (const s of ["", "4Hz:3dB", "4Hz:-25.1", "4:-25.1dB", "4Hz:-25.1dB 16Hz:-24.8dB", full + ", 512Hz:-3dB"]) assert.doesNotMatch(s, whole, s);
  assert.equal(spec.parse("8Hz:-20dB"), null, "only the rates of the experiment");
  assert.equal(resultString({ res: {} }), null);
});

test("saved results: only whole rows of answers that the page can give", () => {
  const row = Array.from({ length: N }, (_, i) => [-(i % 7), i % 3 ? 1 : 0]), good = { 4: row, 64: row };
  assert.deepEqual(readSaved({ res: { ...good, 16: row.slice(1), 256: row.map(a => [a[0], 2]), 8: row } }), { res: good });
  assert.deepEqual(readSaved({ res: { ...good, 16: row.map(() => [3, 1]), 256: row.map(() => [K_MIN - 1, 1]) } }), { res: good });
  for (const bad of [null, 3, "x", undefined, [], {}, { res: null }, { res: "4" }, { res: { 4: "x", 16: [null] } }]) assert.deepEqual(readSaved(bad), { res: {} });
  assert.deepEqual(remaining({ res: good }), [16, 256]);
  assert.deepEqual(Object.keys(thresholds({ res: good })), ["4", "64"]);
  assert.match(resultString({ res: good }), whole);
});

test("the class chart lies like the student's own: shallow on top, a line every 6 dB, from slow to fast", () => {
  const recs = ["4Hz:-26dB, 16Hz:-25dB, 64Hz:-20dB, 256Hz:-12dB", "4Hz:-24dB, 16Hz:-23dB, 64Hz:-19dB, 256Hz:0dB", "4Hz:-25dB"].map(s => spec.parse(s));
  for (const [dict, width] of [[ja, 300], [en, 375], [ja, 760]]) {
    const t = wordsOf(dict), st = summarize(recs, spec, t), svg = chartSvg(recs, st, spec, { width, t });
    assert.deepEqual(st.main.map(r => [r.x, r.n, r.v]), [[4, 3, -25], [16, 2, -24], [64, 2, -19.5], [256, 2, -6]]);
    assert.doesNotMatch(svg, /NaN|undefined|null/);
    assert.ok(svg.includes(dict["chart.x"]) && svg.includes(dict["chart.ref"]));
    const at = label => { const m = svg.match(new RegExp(`<text[^>]* y="([\\d.]+)"[^>]*>${label}</text>`)); assert.ok(m, label); return +m[1]; };
    const ticks = ["−36", "−30", "−24", "−18", "−12", "−6", "0"].map(at);
    for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i] > ticks[i - 1] + 20, "deeper is lower");
    // The thick line of the class goes down from slow to fast modulation
    const line = svg.match(new RegExp(`<polyline [^>]*stroke="${LIGHT.accent}" stroke-width="3" points="([^"]+)"`));
    assert.ok(line, "the line of the class");
    const ys = line[1].split(" ").map(p => +p.split(",")[1]);
    assert.ok(ys.length === 4 && ys.every((v, i) => !i || v > ys[i - 1]), ys.join(" "));
  }
});

test("what the class numbers say: the depths in percent, and how much more the fast modulation needs", () => {
  const say = (dict, ...answers) => { const t = wordsOf(dict); return spec.summary(summarize(answers.map(s => spec.parse(s)), spec, t), t).replace(/\u00a0/g, " "); };
  assert.equal(say(ja, "4Hz:-26dB, 16Hz:-24dB, 64Hz:-20dB, 256Hz:-12dB"),
    "変調検知閾（変調深度）の中央値は、4 Hz で約5%（−26 dB）、16 Hz で約6%（−24 dB）、64 Hz で約10%（−20 dB）、256 Hz で約25%（−12 dB）でした。 256 Hz の変調の検知には、4 Hz の約5倍の変調深度が必要でした。");
  assert.equal(say(en, "4Hz:-26dB, 256Hz:-12dB"),
    "Median modulation detection threshold (depth): about 5% at 4 Hz (−26 dB), about 25% at 256 Hz (−12 dB). At 256 Hz the modulation had to be about 5 times as deep as at 4 Hz.");
  // No clear difference, or only one of the two: no comparison
  assert.doesNotMatch(say(en, "4Hz:-20dB, 256Hz:-18dB"), /times as deep/);
  assert.doesNotMatch(say(en, "4Hz:-20dB"), /times as deep/);
});

test("sample data: made-up students answer in the page's format, and the class line falls as in the literature", () => {
  const rnd = random(9), r = { normal: (m, s) => m + s * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) };
  const made = Array.from({ length: 300 }, () => spec.sample(r));
  for (const s of made) assert.match(s, whole);
  const { main } = summarize(made.map(s => spec.parse(s)), spec, wordsOf(en));
  main.forEach(q => assert.ok(Math.abs(q.v - typical(q.x)) < 1, `${q.x} Hz: ${q.v}`));
  // About 5% for slow modulation, nearly flat up to 16 Hz, then clearly lower
  assert.equal(percent(typical(4)), "5");
  assert.ok(typical(16) - typical(4) < 1 && typical(64) - typical(16) > 3 && typical(256) - typical(64) > 5);
});

test("words: every key the page uses is in the list, and no key is left over", () => {
  const src = ["main.js", "index.html", "spec.js"].map(f => readFileSync(new URL("../../experiments/tmtf/" + f, import.meta.url), "utf8")).join("\n");
  const used = new Set([...src.matchAll(/["':]tmtf\.([A-Za-z0-9.]+)/g)].map(m => m[1]));
  assert.deepEqual([...used].filter(k => !(k in ja)), [], "keys without words");
  assert.deepEqual(Object.keys(ja).filter(k => !used.has(k)), [], "words without use");
});

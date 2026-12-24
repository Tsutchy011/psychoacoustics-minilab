// Tests for the stream segregation experiment (experiments/streaming/logic.js and spec.js): the ladder of tempo
// steps, the two series (faster and faster, slower and slower), the boundary behind an answer, the result string,
// and the words the page uses.   Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  F_LOW, SEMIS, LADDER, N_STEP, SERIES, RAMP, TONE, GAP, STEP_SEC, dirOf, stepsOf, noneOf, msAt, boundaryOf, beyond,
  highOf, seriesPlan, akey, cleanAnswers, resultString, remaining, rowsOf,
} from "../../experiments/streaming/logic.js";
import spec from "../../experiments/streaming/spec.js";
import ja from "../../experiments/streaming/i18n/ja.js";
import { resultRegex } from "../../js/formats.js";

const [split, fuse] = SERIES;
const answers = sr => [noneOf(sr), ...stepsOf(sr)];

test("the ladder goes from slow to fast in even ratios, and even the shortest tone keeps its pitch", () => {
  assert.equal(N_STEP, 8);
  for (let k = 2; k <= N_STEP; k++) {
    const ratio = msAt(k) / msAt(k - 1);
    assert.ok(ratio > 0.77 && ratio < 0.82, `step ${k}: ${ratio.toFixed(3)}`);
  }
  const shortest = Math.min(...LADDER) / 1000 * TONE;
  assert.ok(shortest >= 0.04 - 1e-9, `the shortest tone lasts ${shortest * 1000} ms`);
  assert.ok(shortest - 2 * RAMP >= 0.02, "with a steady part between its ramps");
  // A tone's spectrum must stay narrower than the smallest frequency difference (2 semitones above 500 Hz)
  assert.ok(0.9 / (shortest - RAMP) < highOf(2) - F_LOW, "2 semitones stay two different tones");
});

test("the segregation series gets faster and the fusion series slower, on the same ladder", () => {
  assert.deepEqual([split.id, fuse.id], ["split", "fuse"]);
  assert.equal(dirOf(split), 1);
  assert.equal(dirOf(fuse), -1);
  assert.equal(split.from, 1, "segregation starts at the slowest step");
  assert.equal(fuse.from, N_STEP, "fusion starts at the fastest step");
  for (const sr of SERIES) {
    const steps = stepsOf(sr);
    assert.equal(steps.at(-1), sr.to);
    for (let i = 1; i < steps.length; i++) assert.equal(steps[i] - steps[i - 1], dirOf(sr));
  }
});

test("seriesPlan: low–high–low–pause in every step, in the order of the series, without overlaps", () => {
  for (const sr of SERIES) {
    const plan = seriesPlan(sr, 8, 10);
    assert.deepEqual(plan.steps.map(s => s.k), stepsOf(sr));
    plan.steps.forEach((s, i) => {
      const end = i + 1 < plan.steps.length ? plan.steps[i + 1].at : plan.end;
      const own = plan.tones.filter(q => q.t >= s.at - 1e-9 && q.t < end - 1e-9), d = s.ms / 1000;
      assert.equal(s.ms, LADDER[s.k - 1]);
      assert.ok(end - s.at - GAP >= STEP_SEC - 0.1 && end - s.at - GAP <= STEP_SEC + 0.7, `step ${s.k} lasts ${(end - s.at).toFixed(2)} s`);
      own.forEach((q, j) => {
        assert.ok(Math.abs(q.t - (s.at + (Math.floor(j / 3) * 4 + j % 3) * d)) < 1e-9, "on its slot");
        assert.equal(q.f, j % 3 === 1 ? highOf(8) : F_LOW);
        assert.ok(Math.abs(q.dur - TONE * d) < 1e-12);
      });
      assert.equal(own.length % 3, 0);
    });
  }
});

test("the boundary lies between the last step with the first percept and the next one, the same from both sides", () => {
  // A change between steps k and k + 1: "one" up to k when getting faster, "two" up to k + 1 when getting slower
  for (let k = 1; k < N_STEP; k++) {
    if (!stepsOf(split).includes(k) || !stepsOf(fuse).includes(k + 1)) continue;
    assert.equal(boundaryOf(split, k), boundaryOf(fuse, k + 1));
    assert.ok(boundaryOf(split, k) < msAt(k) && boundaryOf(split, k) > msAt(k + 1));
  }
  for (const sr of SERIES) {
    const ms = answers(sr).map(v => boundaryOf(sr, v));
    assert.equal(new Set(ms.map(Math.round)).size, ms.length, "every answer gives a value of its own");
    for (let i = 1; i < ms.length; i++) assert.equal(Math.sign(ms[i - 1] - ms[i]), dirOf(sr));
  }
});

test("a boundary outside the steps played is marked with its side", () => {
  assert.equal(beyond(split, split.to), 1, "one sequence to the end: the boundary is faster");
  assert.equal(beyond(split, noneOf(split)), -1, "two streams from the first step: slower");
  assert.equal(beyond(fuse, fuse.to), -1, "two streams to the end: slower");
  assert.equal(beyond(fuse, noneOf(fuse)), 1, "one sequence from the first step: faster");
  for (const sr of SERIES) for (const v of stepsOf(sr).slice(0, -1)) assert.equal(beyond(sr, v), 0);
});

test("saved answers: only those the page can give; what is still missing; the points for the chart", () => {
  const good = { "split:2": split.to, "fuse:2": noneOf(fuse), "split:8": 4, "fuse:12": fuse.to };
  assert.deepEqual(cleanAnswers({ ...good, "split:3": 4, "split:4": 4.5, "fuse:4": 10, "fuse:8": "5", "split:12": null }), good);
  for (const bad of [null, 3, "x", undefined, { bound: { "split:2": 60 } }]) assert.deepEqual(cleanAnswers(bad), {});
  assert.deepEqual(remaining(good, split), [4, 12]);
  assert.deepEqual(remaining(good, fuse), [4, 8]);
  assert.deepEqual(rowsOf(good, split).map(r => [r.sm, r.out]), [[2, 1], [8, 0]]);
});

test("the result string has the class format and comes back as tones per second", () => {
  assert.equal(resultString({}), "");
  const ans = { "split:2": split.to, "fuse:2": noneOf(fuse), "split:4": 4, "fuse:4": 5, "split:12": noneOf(split), "fuse:12": 4 };
  const s = resultString(ans);
  assert.match(s, new RegExp("^" + resultRegex("streaming").source.replace(/^\^|\$$/g, "") + "$"));
  assert.match(s, /split4:112, fuse4:112/);
  const o = spec.parse(s);
  assert.deepEqual(Object.keys(o.split), ["2", "4", "12"]);
  assert.equal(Math.round(o.split[4] * 10) / 10, 8.9);
  // Every value the page can send lies inside the class chart
  const [lo, hi] = spec.chart.yRange;
  for (const sr of SERIES) for (const v of answers(sr)) {
    const r = 1000 / Math.round(boundaryOf(sr, v));
    assert.ok(r > lo && r < hi, `${sr.id} ${v}: ${r}`);
  }
  assert.equal(spec.parse("magnitude 1:2"), null);
});

test("sample data: made-up students answer in the page's format; larger differences split at slower tempos", () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const r = { normal: (m, sd) => m + sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) };
  const sum = {};
  for (let i = 0; i < 300; i++) {
    const s = spec.sample(r), o = spec.parse(s);
    assert.match(s, new RegExp("^(?:" + resultRegex("streaming").source.replace(/^\^|\$$/g, "") + ")$"));
    for (const id of ["split", "fuse"]) for (const sm of SEMIS) sum[akey(id, sm)] = (sum[akey(id, sm)] || 0) + Math.log(o[id][sm]);
  }
  for (const id of ["split", "fuse"]) {
    for (let i = 1; i < SEMIS.length; i++) assert.ok(sum[akey(id, SEMIS[i])] < sum[akey(id, SEMIS[i - 1])], `${id}: ${SEMIS[i]} semitones`);
  }
  for (const sm of [4, 8, 12]) assert.ok(sum[akey("fuse", sm)] < sum[akey("split", sm)], "each percept lasts a little longer");
});

test("words: every key the page uses is in the list, and no key is left over", () => {
  const src = ["main.js", "index.html", "spec.js"].map(f => readFileSync(new URL("../../experiments/streaming/" + f, import.meta.url), "utf8")).join("\n");
  const used = new Set([...src.matchAll(/["':]streaming\.([A-Za-z0-9.]+)/g)].map(m => m[1]));
  assert.deepEqual([...used].filter(k => !(k in ja)), [], "keys without words");
  assert.deepEqual(Object.keys(ja).filter(k => !used.has(k)), [], "words without use");
});

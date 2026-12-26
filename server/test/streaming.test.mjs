// Tests for the stream segregation experiment (experiments/streaming/logic.js and spec.js): the five tempo steps, the
// sound of a step, the answers and the result string, the class chart (a grid of conditions), and the words the page
// uses.   Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  F_LOW, SEMIS, STEPS, N_STEP, ANSWERS, RAMP, TONE, STEP_SEC, LEAD,
  highOf, stepPlan, cleanAnswers, remaining, answerAt, resultString, readResult,
} from "../../experiments/streaming/logic.js";
import spec from "../../experiments/streaming/spec.js";
import ja from "../../experiments/streaming/i18n/ja.js";
import en from "../../experiments/streaming/i18n/en.js";
import { resultRegex } from "../../js/formats.js";
import { summarize } from "../../js/stats.js";
import { chartSvg, LIGHT, DEEPEST } from "../../js/charts.js";

const whole = new RegExp("^(?:" + resultRegex("streaming").source.replace(/^\^|\$$/g, "") + ")$");
const wordsOf = dict => (key, vars) => (dict[key.replace("streaming.", "")] ?? key).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
const BEFORE = "split2:45, fuse2:56, split4:112, fuse4:63";      // a result of the earlier measurement (boundaries in ms)

test("the steps go from slow to fast in even ratios, and even the shortest tone keeps its pitch", () => {
  assert.equal(N_STEP, 5);
  for (let i = 1; i < N_STEP; i++) {
    const ratio = STEPS[i] / STEPS[i - 1];
    assert.ok(ratio > 0.77 && ratio < 0.82, `step ${i + 1}: ${ratio.toFixed(3)}`);
  }
  const shortest = Math.min(...STEPS) / 1000 * TONE;
  assert.ok(shortest >= 0.05 - 1e-9, `the shortest tone lasts ${shortest * 1000} ms`);
  assert.ok(shortest - 2 * RAMP >= 0.03, "with a steady part between its ramps");
  // A tone's spectrum must stay narrower than the smallest frequency difference (2 semitones above 500 Hz)
  assert.ok(0.9 / (shortest - RAMP) < highOf(2) - F_LOW, "2 semitones stay two different tones");
});

test("a step repeats low–high–low–pause for about 5 s, long enough for the streams to form", () => {
  for (const sm of SEMIS) {
    STEPS.forEach((ms, i) => {
      const { tones, end } = stepPlan(i + 1, sm, 10), d = ms / 1000;
      assert.equal(tones[0].t, 10 + LEAD);
      assert.ok(Math.abs(end - tones[0].t - STEP_SEC) <= 0.3, `step ${i + 1} lasts ${(end - tones[0].t).toFixed(2)} s`);
      assert.equal(tones.length % 3, 0);
      tones.forEach((q, j) => {
        assert.ok(Math.abs(q.t - (10 + LEAD + (Math.floor(j / 3) * 4 + j % 3) * d)) < 1e-9, "on its slot");
        assert.equal(q.f, j % 3 === 1 ? highOf(sm) : F_LOW);
        assert.ok(Math.abs(q.dur - TONE * d) < 1e-12);
      });
      assert.ok(end >= tones.at(-1).t + 2 * d - 1e-9, "the last pause belongs to the step");
    });
  }
});

test("saved answers: only whole rows the page can give; what is still missing; the answer at a tempo", () => {
  const good = { 2: "11111", 8: "13322" };
  assert.deepEqual(cleanAnswers({ ...good, 3: "11111", 4: "1133", 12: 22222 }), good);
  assert.deepEqual(cleanAnswers({ ...good, 4: "11345", 12: "222222" }), good);
  for (const bad of [null, 3, "x", undefined, { last: { "split:2": 6 } }, { "split:2": 60 }]) assert.deepEqual(cleanAnswers(bad), {});
  assert.deepEqual(remaining(good), [4, 12]);
  assert.deepEqual(STEPS.map(ms => answerAt(good, 8, ms)), ["1", "3", "3", "2", "2"]);
  assert.equal(answerAt(good, 4, 100), "");
  assert.equal(answerAt(good, 8, 101), "");
});

test("the result string keeps the known format and comes back; results of the earlier measurement stay apart", () => {
  assert.equal(new Set(ANSWERS.map(a => a.id)).size, 3);
  assert.deepEqual(ANSWERS.map(a => a.name), ["one", "either", "two"]);
  assert.equal(resultString({}), "");
  const ans = { 2: "11111", 4: "11331", 8: "13322", 12: "32222" };
  assert.equal(resultString(ans), "split2:11111, split4:11331, split8:13322, split12:32222");
  for (const part of [ans, { 8: "13322" }, { 2: "11111", 12: "32222" }]) {
    assert.match(resultString(part), whole);
    assert.deepEqual(readResult(resultString(part)), part);
  }
  assert.match(BEFORE, whole, "servers and form checks take both");
  for (const s of [BEFORE, "split2:112", "split2:11145", "split2:111111", "magnitude 1:2", ""]) {
    assert.equal(readResult(s), null, s);
    assert.equal(spec.parse(s), null, s);
  }
});

test("the class chart: a grid laid out as in textbooks, counting the people per answer", () => {
  const ch = spec.chart, t = wordsOf(ja);
  assert.deepEqual(ch.xs, [63, 80, 100, 125, 160], "faster to the left");
  assert.deepEqual(ch.ys, [12, 8, 4, 2], "larger differences on top");
  const recs = ["split2:11111, split8:13322", "split2:11113, split8:33222", "split8:11222"].map(s => spec.parse(s));
  const st = summarize(recs, spec, t), cell = (y, x) => st.grid.find(r => r.y === y && r.x === x);
  assert.equal(st.grid.length, 20);
  assert.deepEqual(st.grid.slice(0, 5).map(r => [r.y, r.x]), [[12, 63], [12, 80], [12, 100], [12, 125], [12, 160]]);
  // counts in the order of the answers: one, either, two
  assert.deepEqual([cell(8, 160).n, cell(8, 160).c], [3, [2, 1, 0]]);
  assert.deepEqual([cell(8, 63).n, cell(8, 63).c], [3, [0, 0, 3]]);
  assert.deepEqual([cell(2, 63).n, cell(2, 63).c], [2, [1, 1, 0]]);
  assert.deepEqual([cell(4, 63).n, cell(4, 63).c], [0, [0, 0, 0]]);
  assert.equal(cell(8, 100).label, "8 半音・100 ms");
  for (const [dict, width] of [[ja, 300], [en, 375], [ja, 760], [en, 2000]]) {
    const svg = chartSvg(recs, summarize(recs, spec, wordsOf(dict)), spec, { width, t: wordsOf(dict) });
    assert.doesNotMatch(svg, /NaN|undefined|null/);
    assert.equal(svg.match(/<title>/g).length, 20);
    assert.ok(svg.includes(dict["chart.x"]) && svg.includes(dict["chart.y"]) && svg.includes(dict["ans.either"]));
    const height = +svg.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)[1];
    assert.ok(height > 300 && height < 500, `${width}: ${height}`);
    for (const c of ["blue", "dot", "accent"]) assert.ok(svg.includes(`fill="${LIGHT[c]}"`), c);

    // A cell: a tile with the most common answer in words, and nothing else; its share is only in the depth of the colour
    const cells = svg.match(/<g>.*?<\/g>/g), at = (y, x) => cells[st.grid.indexOf(cell(y, x))], narrow = width < 460;
    const depth = c => +(c.match(/fill="(#\w+)" fill-opacity="([\d.]+)"/) || [])[2], tile = c => (c.match(/fill="(#\w+)" fill-opacity/) || [])[1];
    const words = c => [...c.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(q => q[1]), name = id => wordsOf(dict)("ans." + id);
    assert.equal(cells.length, 20);
    assert.doesNotMatch(svg, /%|<path/, "no shares, no bars");
    assert.ok(svg.includes(">" + wordsOf(dict)("chart.depth") + "<"), "what the depth means is in the chart: it is saved without the note");
    assert.deepEqual([tile(at(8, 160)), words(at(8, 160))], [LIGHT.blue, [name("one")]]);
    assert.deepEqual([tile(at(8, 63)), words(at(8, 63))], [LIGHT.accent, [name("two")]]);
    assert.deepEqual([tile(at(8, 125)), words(at(8, 125)).join("")], [LIGHT.dot, name("either")]);
    assert.equal(words(at(8, 125)).length, narrow && dict === ja ? 2 : 1, `${width}: どちらにも in two lines where the tile is narrow`);
    // Two of three people: the same depth for every answer; all three: the full depth
    assert.equal(depth(at(8, 160)), depth(at(8, 125)));
    assert.ok(depth(at(8, 63)) > depth(at(8, 160)) + 0.2, "all of one mind: a clearly deeper colour");
    assert.equal(depth(at(8, 63)), DEEPEST.light);
    // On a dark page the full colour is the brighter one: the chart says so
    const night = chartSvg(recs, summarize(recs, spec, wordsOf(dict)), spec, { width, t: wordsOf(dict), pal: { ...LIGHT, dark: true } });
    assert.ok(night.includes(">" + wordsOf(dict)("chart.depthDark") + "<") && !night.includes(">" + wordsOf(dict)("chart.depth") + "<"));
    assert.equal(depth(night.match(/<g>.*?<\/g>/g)[st.grid.indexOf(cell(8, 63))]), DEEPEST.dark);
    // How many people are behind it: when the pointer rests on the tile
    assert.ok(at(8, 160).includes(`${name("one")} 2, ${name("either")} 1, ${name("two")} 0</title>`));
    // As many "one" as "either": no colour of an answer. Nobody: a dash
    assert.deepEqual([tile(at(2, 63)), words(at(2, 63))], [LIGHT.grid, [wordsOf(dict)("chart.tie")]]);
    assert.deepEqual([tile(at(4, 63)), words(at(4, 63))], [LIGHT.grid, ["—"]]);
  }
});

test("sample data: made-up students answer in the page's format; two streams with larger differences and faster tempos", () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const r = { normal: (m, sd) => m + sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) };
  const made = Array.from({ length: 300 }, () => spec.sample(r));
  for (const s of made) assert.match(s, whole);
  const { grid } = summarize(made.map(s => spec.parse(s)), spec, wordsOf(en));
  const two = (y, x) => grid.find(c => c.y === y && c.x === x).c[2], one = (y, x) => grid.find(c => c.y === y && c.x === x).c[0];
  assert.ok(grid.every(c => c.n === 300));
  for (const x of STEPS) for (let i = 1; i < SEMIS.length; i++) {
    assert.ok(two(SEMIS[i], x) >= two(SEMIS[i - 1], x), `${SEMIS[i]} semitones, ${x} ms`);
    assert.ok(one(SEMIS[i], x) <= one(SEMIS[i - 1], x), `${SEMIS[i]} semitones, ${x} ms`);
  }
  assert.ok(two(8, 63) > two(8, 160) + 100, "the tempo matters");
  assert.ok(two(12, 63) > 280 && one(2, 160) > 200, "the corners are clear");
});

test("words: every key the page uses is in the list, and no key is left over", () => {
  const src = ["main.js", "index.html", "spec.js"].map(f => readFileSync(new URL("../../experiments/streaming/" + f, import.meta.url), "utf8")).join("\n");
  const used = new Set([...src.matchAll(/["':]streaming\.([A-Za-z0-9.]+)/g)].map(m => m[1]));
  assert.deepEqual([...used].filter(k => !(k in ja)), [], "keys without words");
  assert.deepEqual(Object.keys(ja).filter(k => !used.has(k)), [], "words without use");
});

// Tests of 条件別の集計 (js/survey/analysis.js): the trials of a survey, their conditions and right answers, the means and
// SDs over the respondents, conditions written as text or pasted from a spreadsheet, and the JSON of AI chats.
//   node --test server/test/
import test from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import {
  AN_FORMAT, trialsOf, vocabulary, candidates, groupings, alike, conditionsIn, newDef, cleanDef, earlierDefs, relevel, splitLevels,
  analyse, errorOf, readText, mergeText, optionFrom, numbersOf, cut, toJson, readJson, rightOf, valuesFor,
} from "../../js/survey/analysis.js";

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const near = (a, b, eps = 0.005) => assert.ok(Math.abs(a - b) < eps, `${a} is about ${b}`);

// A pitch experiment in one grid: 12 trials, 上がった or 下がった
const PITCH = cleanForm({
  title: "音の高さ", quiz: { on: false },
  items: [
    { id: "q1", type: "grid", title: "2つめの純音の高さはどう聞こえましたか？", vis: "teacher",
      rows: Array.from({ length: 12 }, (_, i) => ({ id: "r" + (i + 1), label: `${i + 1}番` })), cols: [{ id: "up", label: "上がった" }, { id: "dn", label: "下がった" }] },
    { id: "q2", type: "radio", title: "楽器の経験", vis: "teacher", options: opt("ある", "ない") },
    { id: "q3", type: "paragraph", title: "感想", vis: "teacher" },
  ],
});
const SIZE = "大 中 大 小 中 小 中 小 大 中 大 小", WAY = "上 上 下 上 上 下 下 上 下 下 上 下";
const UP = [12, 7, 1, 7, 12, 1, 0, 7, 1, 1, 12, 2];        // how many of 12 people answered 上がった, per trial
/** 12 made-up people whose answers add up to UP: in each trial the people who say 上がった start at another place. */
const PEOPLE = Array.from({ length: 12 }, (_, p) => ({
  no: p + 1,
  answers: { q1: Object.fromEntries(UP.map((k, i) => ["r" + (i + 1), (p + 12 - (i * 5) % 12) % 12 < k ? "up" : "dn"])), q2: p < 5 ? "o0" : "o1" },
}));
const pitchDef = (text, over = {}) => {
  const def = newDef(PITCH, "q1");
  const m = mergeText(PITCH, def, readText(text, trialsOf(PITCH, def.of)));
  return cleanDef(PITCH, { ...m.def, ...over });
};

test("trials: the rows of a grid, or one question each; the same answers in several questions are one answer", () => {
  const trials = trialsOf(PITCH, ["q1"]);
  assert.equal(trials.length, 12);
  assert.deepEqual([trials[0].id, trials[0].label, trials[11].label], ["q1.r1", "1番", "12番"]);
  assert.deepEqual(vocabulary(trials).map(v => v.label), ["上がった", "下がった"]);
  assert.deepEqual(candidates(PITCH).map(c => [c.q.id, c.no, c.kind, c.n]), [["q1", 1, "choice", 12], ["q2", 2, "choice", 1]]);
  assert.deepEqual(groupings(PITCH, ["q1"]).map(g => g.q.id), ["q2"]);

  const sep = cleanForm({ title: "", quiz: { on: false }, items: [
    { id: "a", type: "radio", title: "1番の音", vis: "teacher", options: opt("ば", "だ") },
    { id: "b", type: "radio", title: "2番の音", vis: "teacher", options: [{ id: "x", label: "だ" }, { id: "y", label: "ば" }] },
    { id: "c", type: "radio", title: "経験", vis: "teacher", options: opt("ある", "ない") },
    { id: "d", type: "radio", title: "3番の音", vis: "teacher", options: opt("ば", "だ") },
  ] });
  const tr = trialsOf(sep, ["a", "b"]);
  assert.deepEqual(tr.map(x => [x.id, x.label]), [["a", "Q1"], ["b", "Q2"]]);
  const words = vocabulary(tr);
  assert.deepEqual(words.map(w => [w.label, [...w.refs]]), [["ば", ["a.o0", "b.y"]], ["だ", ["a.o1", "b.x"]]]);
  assert.deepEqual(alike(sep, sep.items[0]), ["a", "d"], "the questions with the same options in the same order come along");
});

test("the mean and SD of the share right, by the size of the step (the numbers of a class of 12)", () => {
  const def = pitchDef(`音程のずれ：${SIZE}\n正答：${WAY}`);
  assert.deepEqual([def.value, def.x, def.by, def.err], ["right", "c0", "", "sd"]);
  assert.deepEqual(def.conds[0].levels, ["大", "中", "小"]);
  const r = analyse(PITCH, def, PEOPLE);
  assert.deepEqual(r.xs.map(x => x.label), ["大", "中", "小"]);
  assert.equal(r.people, 12);
  const [big, mid, small] = r.cells.map(c => c[0]);
  near(big.mean, 95.83); near(mid.mean, 87.5); near(small.mean, 72.92);
  assert.deepEqual([big.k, mid.k, small.k, big.n], [4, 4, 4, 12]);
  assert.equal(r.chance, 50);
  // The SD over the respondents, each with their own share of the four trials
  for (const [lv, trials] of [[0, [1, 3, 9, 11]], [1, [2, 5, 7, 10]], [2, [4, 6, 8, 12]]]) {
    const own = PEOPLE.map(p => trials.filter(i => p.answers.q1["r" + i] === (WAY.split(" ")[i - 1] === "上" ? "up" : "dn")).length / 4 * 100);
    const m = own.reduce((a, b) => a + b) / 12, sd = Math.sqrt(own.reduce((a, b) => a + (b - m) ** 2, 0) / 11);
    near(r.cells[lv][0].mean, m); near(r.cells[lv][0].sd, sd); near(r.cells[lv][0].se, sd / Math.sqrt(12)); near(r.cells[lv][0].ci, 2.201 * sd / Math.sqrt(12));
    assert.deepEqual(r.cells[lv][0].vals.map(v => v.v), own);
  }
  assert.equal(errorOf(big, "none"), null);
  assert.equal(errorOf(small, "sd"), small.sd);
});

test("two conditions: one on the axis, one as colours; respondents in groups; each trial by itself", () => {
  const def = pitchDef(`音程のずれ：${SIZE}\n方向：${WAY}\n正答：${WAY}`);
  assert.equal(def.by, "c1", "a second condition becomes the colours");
  const r = analyse(PITCH, def, PEOPLE);
  assert.deepEqual(r.series.map(s => s.label), ["上", "下"]);
  near(r.cells[0][0].mean, 100); near(r.cells[0][1].mean, 91.67);
  near(r.cells[2][0].mean, 58.33); near(r.cells[2][1].mean, 87.5);
  assert.equal(r.cells[2][0].k, 2);

  const g = analyse(PITCH, cleanDef(PITCH, { ...def, by: "q:q2" }), PEOPLE);
  assert.deepEqual(g.series.map(s => s.label), ["ある", "ない"]);
  assert.deepEqual([g.cells[0][0].n, g.cells[0][1].n], [5, 7]);
  near((g.cells[1][0].mean * 5 + g.cells[1][1].mean * 7) / 12, 87.5);

  const t = analyse(PITCH, cleanDef(PITCH, { ...def, x: "trial", by: "" }), PEOPLE);
  assert.equal(t.xs.length, 12);
  near(t.cells[1][0].mean, 58.33);
  assert.equal(t.cells[1][0].sd, null, "one trial: everybody has 0 or 100 %, so no SD");
  assert.equal(t.once, true);
});

test("the share of one answer, or of every answer; people without an answer are left out", () => {
  const def = pitchDef(`音程のずれ：${SIZE}`, { value: "answer", answer: "q1.up" });
  const r = analyse(PITCH, def, PEOPLE);
  assert.equal(r.answer, "上がった");
  near(r.cells[0][0].mean, (12 + 1 + 1 + 12) / 48 * 100);
  const all = analyse(PITCH, { ...def, answer: "", by: "c0" }, PEOPLE);
  assert.deepEqual(all.series.map(s => s.label), ["上がった", "下がった"]);
  for (const line of all.cells) near(line[0].mean + line[1].mean, 100);

  const some = [{ answers: { q1: { r1: "up", r3: "up" } } }, { answers: { q2: "o1" } }, { answers: { q1: { r2: "up" } } }];
  const s = analyse(PITCH, pitchDef(`音程のずれ：${SIZE}\n正答：${WAY}`), some);
  assert.equal(s.people, 2);
  assert.deepEqual(s.cells.map(c => [c[0].n, c[0].mean]), [[1, 50], [1, 100], [0, null]]);
  assert.equal(s.cells[0][0].sd, null, "one respondent: no SD");
});

test("trials without a level or a right answer are left out, and counted", () => {
  const def = pitchDef("音程のずれ：大 中 大 小 中 小 中 小 大 中 - -\n正答：上 上 下 上 上 下 下 上 下 - - -");
  const r = analyse(PITCH, def, PEOPLE);
  assert.deepEqual(r.left.right.map(x => x.label), ["10番", "11番", "12番"]);
  assert.deepEqual(r.left.cond.map(x => x.label), []);
  assert.equal(r.used, 9);
  assert.deepEqual(analyse(PITCH, { ...def, value: "answer" }, PEOPLE).left.cond.map(x => x.label), ["11番", "12番"]);
});

test("scales and numbers: means in their own unit, with the range of the scale", () => {
  const form = cleanForm({ title: "", quiz: { on: false }, items: [
    { id: "s1", type: "scale", title: "音1", lo: 1, hi: 7, vis: "teacher" }, { id: "s2", type: "scale", title: "音2", lo: 1, hi: 7, vis: "teacher" },
    { id: "s3", type: "scale", title: "音3", lo: 1, hi: 7, vis: "teacher" }, { id: "s4", type: "scale", title: "音4", lo: 1, hi: 7, vis: "teacher" },
    { id: "n1", type: "short", title: "ms", valid: { kind: "number" }, vis: "teacher" },
  ] });
  const def0 = newDef(form, "s1");
  assert.deepEqual([def0.of, def0.value], [["s1", "s2", "s3", "s4"], "number"]);
  const def = mergeText(form, def0, readText("音圧：60 60 80 80", trialsOf(form, def0.of))).def;
  const r = analyse(form, def, [{ answers: { s1: 2, s2: 3, s3: 6, s4: 7 } }, { answers: { s1: 1, s2: 2, s3: 4, s4: 5 } }]);
  assert.deepEqual(r.cells.map(c => c[0].mean), [2, 5.5]);
  near(r.cells[0][0].sd, Math.SQRT1_2); near(r.cells[1][0].sd, Math.SQRT2);
  assert.deepEqual([r.range, r.chance, r.share], [[1, 7], null, false]);
  const n = analyse(form, cleanDef(form, { of: ["n1"], value: "number", x: "trial" }), [{ answers: { n1: "１，２００" } }, { answers: { n1: "800" } }]);
  assert.equal(n.cells[0][0].mean, 1000);
  assert.equal(n.range, null);
});

test("quizzes: the right answers of the quiz are taken, and can be changed for one aggregation", () => {
  const form = cleanForm({ title: "", quiz: { on: true, show: "teacher" }, items: [
    { id: "g", type: "grid", title: "", vis: "teacher", rows: [{ id: "a", label: "1" }, { id: "b", label: "2" }], cols: [{ id: "x", label: "あ" }, { id: "y", label: "い" }], key: { points: 1, answer: { a: "x", b: "y" } } },
    { id: "w1", type: "short", title: "語1", vis: "teacher", key: { points: 1, answer: ["りんご", "林檎"] } },
    { id: "w2", type: "short", title: "語2", vis: "teacher", key: { points: 1, answer: ["みかん"] } },
    { id: "w3", type: "short", title: "感想", vis: "teacher" },
  ] });
  const [ta, tb] = trialsOf(form, ["g"]);
  assert.equal(rightOf({ right: {} }, ta), "x");
  assert.equal(rightOf({ right: { "g.b": "x" } }, tb), "x");
  assert.equal(rightOf({ right: { "g.b": "" } }, tb), "");
  // Words typed by the students, marked as the quiz marks them (リンゴ = りんご)
  const def = newDef(form, "w1");
  assert.deepEqual(def.of, ["w1", "w2"], "short answers without a right answer stay out");
  assert.deepEqual(valuesFor(trialsOf(form, def.of)), ["right"]);
  const r = analyse(form, cleanDef(form, { ...def, x: "trial" }), [{ answers: { w1: "リンゴ", w2: "みかん" } }, { answers: { w1: "なし", w2: "ミカン" } }]);
  assert.deepEqual(r.cells.map(c => c[0].mean), [50, 100]);
  assert.equal(r.chance, null);
});

test("まとめて入力: a line per condition, run together, by numbers, and the right answers by their words or places", () => {
  const trials = trialsOf(PITCH, ["q1"]);
  const want = readText(`音程のずれ：${SIZE}`, trials).conds[0];
  for (const text of ["音程のずれ：大中大小中小中小大中大小", "音程のずれ: 大、中、大、小、中、小、中、小、大、中、大、小", "音程のずれ＝大/中/大/小/中/小/中/小/大/中/大/小",
    "音程のずれ\n大：1, 3, 9, 11\n中：2 5 7 10\n小：4、6、8、12番", "音程のずれ：大=1,3,9,11 中=2,5,7,10 小=4,6,8,12", "音程のずれ：\n大：1番、3番、9番、11番\n中：2番、5番、7番、10番\n小：4番、6番、8番、12番"]) {
    const got = readText(text, trials);
    assert.deepEqual(got.problems, [], text);
    assert.equal(got.conds.length, 1, text);
    assert.deepEqual([got.conds[0].name, got.conds[0].levels, got.conds[0].at], [want.name, want.levels, want.at], text);
  }
  const ranges = readText("前半と後半\n前半：1-6\n後半：7〜12", trials).conds[0];
  assert.deepEqual([ranges.name, ranges.levels, ranges.at["q1.r6"], ranges.at["q1.r7"]], ["前半と後半", ["前半", "後半"], 0, 1]);
  const right = readText(`正答：${WAY}`, trials).right;
  assert.deepEqual([right["q1.r1"], right["q1.r3"], Object.keys(right).length], ["up", "dn", 12]);
  assert.deepEqual(readText("正解：1 1 2 1 1 2 2 1 2 2 1 2", trials).right, right);
  assert.deepEqual(readText("正答\n上がった：1,2,4,5,8,11\n下がった：3,6,7,9,10,12", trials).right, right);
  assert.deepEqual(readText("上がった 上がった 下がった 上がった 上がった 下がった 下がった 上がった 下がった 下がった 上がった 下がった", trials).right, right, "a list of the answers themselves needs no heading");
  // Levels that are numbers: 12 of them are the levels, fewer different ones are places
  const nums = readText("SN比：-5 0 5 10 -5 0 5 10 -5 0 5 10", trials).conds[0];
  assert.deepEqual(nums.levels, ["-5", "0", "5", "10"]);
});

test("まとめて入力: a table copied from a spreadsheet, upright, lying down, or one column", () => {
  const trials = trialsOf(PITCH, ["q1"]);
  const size = SIZE.split(" "), way = WAY.split(" "), full = way.map(w => (w === "上" ? "上がった" : "下がった"));
  const upright = ["問題\t正答\t音程のずれ\t方向", ...size.map((s, i) => `${i + 1}番\t${full[i]}\t${s}\t${way[i]}`)].join("\r\n");
  const a = readText(upright, trials);
  assert.deepEqual(a.problems, []);
  assert.deepEqual(a.conds.map(c => [c.name, c.levels]), [["音程のずれ", ["大", "中", "小"]], ["方向", ["上", "下"]]]);
  assert.equal(a.right["q1.r12"], "dn");
  const lying = [["問題", ...size.map((_, i) => i + 1)], ["正答", ...full], ["音程のずれ", ...size]].map(r => r.join("\t")).join("\n");
  const b = readText(lying, trials);
  assert.deepEqual([b.problems, b.conds.length, b.conds[0].at], [[], 1, a.conds[0].at]);
  assert.deepEqual(b.right, a.right);
  const column = readText(["音程のずれ", ...size].join("\n"), trials);
  assert.deepEqual([column.conds[0].name, column.conds[0].at], ["音程のずれ", a.conds[0].at]);
  assert.equal(readText(size.join("\n"), trials).conds[0].name, "");
  const nohead = readText(size.map((s, i) => `${i + 1}\t${full[i]}\t${s}`).join("\n"), trials);
  assert.deepEqual([nohead.conds.length, Object.keys(nohead.right).length], [1, 12], "numbers left out, answers known as answers");
});

test("まとめて入力: what does not fit is said, not guessed", () => {
  const trials = trialsOf(PITCH, ["q1"]);
  assert.deepEqual(readText("音程のずれ：大 中 大 小 中 小 中 小 大 中 大", trials).problems, [{ code: "count", name: "音程のずれ", want: 12, got: 11 }]);
  assert.deepEqual(readText("正答：上 上 横 上 上 下 下 上 下 下 上 下", trials).problems, [{ code: "answer", word: "横", trial: "3番" }]);
  assert.deepEqual(readText("大：1, 3, 13", trials).problems, [{ code: "number", n: 13 }]);
  assert.deepEqual(readText("  \n", trials).problems, [{ code: "empty" }]);
  assert.deepEqual(readText("a\tb\nc\td", trials).problems, [{ code: "count", name: "", want: 12, got: 2 }]);
  assert.equal(cut("大 中", 3), null);
  assert.equal(optionFrom("上", trials[0].opts), "up");
  assert.equal(optionFrom("っ", trials[0].opts), null);
  assert.equal(optionFrom("", trials[0].opts), "");
});

test("the numbers in the names of the trials are used when every trial has its own", () => {
  const form = cleanForm({ title: "", quiz: { on: false }, items: [{ id: "g", type: "grid", title: "", vis: "teacher",
    rows: ["13番", "14番", "15番"].map((label, i) => ({ id: "r" + i, label })), cols: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }] }] });
  const trials = trialsOf(form, ["g"]);
  assert.deepEqual([...numbersOf(trials).keys()], [13, 14, 15]);
  assert.deepEqual(readText("種類\n甲：13, 15\n乙：14", trials).conds[0].at, { "g.r0": 0, "g.r2": 0, "g.r1": 1 });
});

test("text into a definition: the same name is replaced, new ones are added, the order of the levels stays", () => {
  const trials = trialsOf(PITCH, ["q1"]);
  let def = pitchDef(`音程のずれ：${SIZE}`);
  def.conds[0] = relevel(def.conds[0], ["小", "中", "大"]);
  assert.equal(def.conds[0].levels[def.conds[0].at["q1.r1"]], "大", "another order of the names keeps the trials");
  const m = mergeText(PITCH, def, readText("音程のずれ：大 中 大 小 中 小 中 小 大 中 大 大", trials));
  assert.deepEqual([m.def.conds.length, m.def.conds[0].levels, m.def.conds[0].at["q1.r12"]], [1, ["小", "中", "大"], 2]);
  const more = mergeText(PITCH, def, readText(`方向：${WAY}\nイ：${SIZE}\nウ：${SIZE}\nエ：${SIZE}`, trials));
  assert.deepEqual([more.def.conds.length, more.full, more.conds], [4, true, 3]);
  assert.equal(def.conds.length, 1, "the definition given is not changed");
});

test("levels typed again: a changed name keeps its trials, a missing one lets them go", () => {
  const c = { name: "", levels: ["大", "中", "小"], at: { a: 0, b: 1, c: 2 } };
  assert.deepEqual(relevel(c, ["2半音", "中", "小"]).at, { a: 0, b: 1, c: 2 });
  assert.deepEqual(relevel(c, ["大", "小"]).at, { a: 0, c: 1 });
  assert.deepEqual(relevel(c, ["大", "中", "小", "なし"]).at, { a: 0, b: 1, c: 2 });
  assert.deepEqual(relevel(c, ["大", "大", "小"]).levels, ["大", "小"], "the same name once");
  assert.deepEqual(splitLevels("大、中、 小"), ["大", "中", "小"]);
  assert.deepEqual(splitLevels("500 Hz, 1 kHz"), ["500 Hz", "1 kHz"]);
  assert.deepEqual(splitLevels("大 中 小"), ["大", "中", "小"]);
});

test("conditions that the names of the rows spell out are filled in; plain numbers are not", () => {
  const labels = ["大・上がる", "大・下がる", "大・下がる", "大・上がる", "小・上がる", "小・下がる"];
  const rows = labels.map((_, i) => ({ id: "r" + i, label: `${i + 1}番` }));
  const form = cleanForm({ title: "", quiz: { on: false }, items: [{ id: "g", type: "grid", title: "", vis: "teacher", rows,
    cols: [{ id: "x", label: "上がった" }, { id: "y", label: "下がった" }], resRows: labels.map((label, i) => ({ id: "r" + i, label })) }] });
  const def = newDef(form, "g");
  assert.deepEqual(def.conds.map(c => c.levels), [["大", "小"], ["上がる", "下がる"]]);
  assert.deepEqual([def.x, def.by], ["c0", "c1"]);
  assert.deepEqual(conditionsIn(trialsOf(PITCH, ["q1"])), []);
  const stems = cleanForm({ title: "", quiz: { on: false }, items: [{ id: "g", type: "grid", title: "", vis: "teacher",
    rows: ["大1", "大2", "小1", "小2"].map((label, i) => ({ id: "r" + i, label })), cols: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }] }] });
  assert.deepEqual(conditionsIn(trialsOf(stems, ["g"])).map(c => c.levels), [["大", "小"]]);
});

test("a definition from elsewhere is checked: unknown questions, trials, levels and answers go", () => {
  assert.equal(cleanDef(PITCH, { of: ["zz"] }), null);
  assert.equal(cleanDef(PITCH, null), null);
  const d = cleanDef(PITCH, { id: "<b>", of: ["q1", "zz"], conds: [{ name: "a\u200bb", levels: ["1", "", "2"], at: { "q1.r1": 0, "q1.r99": 1, "q1.r2": 5 } }], right: { "q1.r1": "up", "q1.r2": "nope", zz: "up" }, value: "??", x: "c7", by: "q:q1", err: "x", chart: 3 });
  assert.deepEqual(d, { id: "a1", title: "", of: ["q1"], conds: [{ name: "ab", levels: ["1", "2"], at: { "q1.r1": 0 } }], right: { "q1.r1": "up" }, value: "right", answer: "", x: "c0", by: "", err: "sd", chart: "bar", dots: true, chance: true, note: "" });
  assert.equal(cleanDef(PITCH, { of: ["q1"], note: "1行目\r\n2行目\u200b" }).note, "1行目\n2行目");
  assert.equal([...cleanDef(PITCH, { of: ["q1"], note: "あ".repeat(5000) }).note].length, 1500);
  // A copy starts without what the teacher wrote about the first one
  assert.equal(newDef(PITCH, "q1", { id: "a2", from: pitchDef(`音程のずれ：${SIZE}`, { note: "大きいほど正答率が高い。" }) }).note, "");
});

test("handed out again: the settings of the last time come along when the questions are the same, and only then", () => {
  const def = pitchDef(`音程のずれ：${SIZE}\n正答：${WAY}`, { by: "q:q2" }), { note, ...kept } = def;
  const list = [{ sid: "newer22", at: 300, form: cleanForm({ title: "別のアンケート", quiz: { on: false }, items: PITCH.items.slice(1) }), an: [{ of: ["q2"], x: "trial" }] }, { sid: "older22", at: 200, form: PITCH, an: [kept] }];
  const got = earlierDefs(PITCH, "thisone", list);
  assert.deepEqual(got, { defs: [{ of: ["q2"], x: "trial" }].map(d => cleanDef(PITCH, d)), at: 300 }, "the latest handout with one of these questions");
  assert.deepEqual(earlierDefs(PITCH, "thisone", list.slice(1)), { defs: [def], at: 200 });
  assert.deepEqual(earlierDefs(PITCH, "older22", list.slice(1)), { defs: [def], at: 0 }, "this handout itself: nothing to check");
  assert.equal(earlierDefs(PITCH, "thisone", []), null);

  // Other words, rows, choices or groups: not the same experiment
  const other = change => cleanForm({ ...PITCH, items: PITCH.items.map(it => change(JSON.parse(JSON.stringify(it)))) });
  const at = (id, fn) => other(it => (it.id === id ? fn(it) : it));
  for (const form of [
    at("q1", it => ({ ...it, title: "2つめの純音の長さはどう聞こえましたか？" })),
    at("q1", it => ({ ...it, rows: it.rows.slice(0, 6) })),
    at("q1", it => ({ ...it, rows: [it.rows[1], it.rows[0], ...it.rows.slice(2)] })),
    at("q1", it => ({ ...it, cols: [{ id: "up", label: "長い" }, { id: "dn", label: "短い" }] })),
    at("q2", it => ({ ...it, title: "左右どちらの耳で聞きましたか" })),
  ]) assert.equal(earlierDefs(form, "thisone", list.slice(1)), null);
  // … but a question added elsewhere, another title or a space do no harm
  const more = cleanForm({ ...PITCH, title: "音の高さ（2027）", items: [{ id: "q9", type: "radio", title: "クラス", vis: "teacher", options: opt("A", "B") }, ...PITCH.items] });
  assert.equal(earlierDefs(more, "thisone", list.slice(1)).defs.length, 1);
  assert.equal(earlierDefs(at("q1", it => ({ ...it, title: " 2つめの純音の高さは どう聞こえましたか?" })), "thisone", list.slice(1)).defs.length, 1);

  // Deleted on purpose the last time: they do not come back from the time before
  assert.equal(earlierDefs(PITCH, "thisone", [{ sid: "last222", at: 400, form: PITCH, an: [] }, list[1]]), null);
  assert.deepEqual(earlierDefs(PITCH, "last222", [{ sid: "last222", at: 400, form: PITCH, an: [] }, list[1]]), { defs: [], at: 0 });
  // Broken copies (from a file changed by hand) do no harm
  assert.equal(earlierDefs(PITCH, "thisone", [{ sid: "odd2222", at: 1, form: PITCH, an: [{ of: "q1" }, { x: 3 }, {}] }]), null);
});

test("JSON: what goes out comes back the same, and the reply of an AI chat may have words around it", () => {
  const def = pitchDef(`音程のずれ：${SIZE}\n方向：${WAY}\n正答：${WAY}`, { title: "ずれと方向", chart: "line", err: "ci" });
  const json = toJson(PITCH, def);
  assert.equal(json.format, AN_FORMAT);
  assert.deepEqual([json.x, json.color, json.right[0], json.conditions[0].trials[3]], ["音程のずれ", "方向", "上がった", "小"]);
  const back = readJson(PITCH, "はい、こちらです。\n```json\n" + JSON.stringify(json, null, 2) + "\n```\nほかにもご相談ください。", newDef(PITCH, "q1"));
  assert.deepEqual(back.problems, []);
  assert.deepEqual(back.defs, [def]);
  // Trials named by their numbers, a group of respondents as the colours, two charts at once
  const two = readJson(PITCH, JSON.stringify([
    { conditions: [{ name: "音程のずれ", levels: ["小", "大"], trials: { 大: [1, 3, 9, 11], 小: [4, 6, 8, 12] } }], right: json.right, value: "right", x: "音程のずれ", color: "q2", error: "SE" },
    { value: "answer", answer: "上がった", x: "trial" },
  ]), newDef(PITCH, "q1"));
  assert.equal(two.defs.length, 2);
  assert.deepEqual([two.defs[0].conds[0].levels, two.defs[0].conds[0].at["q1.r1"], two.defs[0].by, two.defs[0].err], [["小", "大"], 1, "q:q2", "se"]);
  assert.deepEqual([two.defs[1].value, two.defs[1].answer, two.defs[1].x], ["answer", "q1.up", "trial"]);
  assert.equal(readJson(PITCH, "音程のずれ：大 中", newDef(PITCH, "q1")), null);
  assert.deepEqual(readJson(PITCH, '{"conditions":[{"name":"甲","trials":["a"]}]}', newDef(PITCH, "q1")).problems, [{ code: "count", name: "甲", want: 12, got: 1 }]);
});

// Tests of how the notes of a teacher are read without an AI (notesSay of js/survey/analysis.js): which answer was right in each
// row of a grid, in the many ways in which people write it. A row may stay open; it must never get the wrong answer, as nobody
// would look for one. The class is that of the fixture: twelve trials of two pure tones, up or down.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import { notesSay } from "../../js/survey/analysis.js";
import { MEMO_MAX, draftFrom } from "../../js/survey/stimulus.js";
import { withoutArrows } from "../../js/survey/rights.js";
import { FORM, RIGHT, STEP, WAY } from "./fixtures/pitch-class.mjs";
import * as SOUND from "./fixtures/sound-class.mjs";

/** The answers of the rows, 1番 to 12番: "+" the right one, "-" none, "!" a wrong one. */
const marks = (memo, only, form = FORM) => { const got = new Map(notesSay(form, memo, only).map(i => [i.id, i.answer])); return RIGHT.map((o, i) => { const a = got.get("g1.r" + (i + 1)) || []; return !a.length ? "-" : a.join() === o ? "+" : "!"; }).join(""); };
const ALL = "+".repeat(12), NONE = "-".repeat(12), UPS = "++-++--+--+-";
/** In the dialog of the one grid, and in the one for all questions. */
const both = (memo, want, form) => { for (const only of ["g1", ""]) assert.equal(marks(memo, only, form), want, `${only || "all"}: ${memo}`); };
const told = memo => notesSay(FORM, memo, "g1").map(i => i.stimulus);
const no = side => WAY.flatMap((x, i) => (x === side ? [i + 1] : [])), up = no("上"), down = no("下"), ban = l => l.map(n => n + "番"), said = x => (x === "上" ? "上がった" : "下がった");
const each = (f, join = "\n") => WAY.map((x, i) => f(i + 1, x, STEP[i])).join(join);

test("the numbers of the rows after the answer: 「上がったのは1番・2番 …」, 「上がった：1、2、4」", () => {
  for (const memo of [
    `上がったのは${ban(up).join("・")}。ほかは下がる音でした。`, `上がったのは${ban(up).join("・")}。\nほかは下がる音でした。`, `上がったのは${up.join("、")}番。ほかは下がった。`,
    `上がった：${up.join("、")}\n下がった：${down.join("、")}`, `上がった：${ban(up).join("、")}\n下がった：${ban(down).join("、")}`, `上がった＝${up.join(",")}　下がった＝${down.join(",")}`,
    `正答：上がった＝${up.join(",")}　下がった＝${down.join(",")}`, `上がった音：${ban(up).join("・")}／下がった音：${ban(down).join("・")}`, `上がった（${up.join("、")}）　下がった（${down.join("、")}）`,
    `上がる音は${ban(up).join("、")}です。下がる音は${ban(down).join("、")}です。`, `ほかは下がる音で、上がったのは${ban(up).join("・")}`, `上がった→1〜2番、4〜5番、8番、11番　下がった→その他`,
    `上：${up.join("、")}\n下：${down.join("、")}`, `上 ${up.join(" ")}\n下 ${down.join(" ")}`, `上がる：${ban(up).join("")}　下がる：残り`, `上がった：１、２、４、５、８、１１　下がった：それ以外`,
  ]) both(memo, ALL);
});

test("the numbers before the answer, one by one or several together", () => {
  for (const memo of [
    `${up.join("・")}番：上がった\n${down.join("・")}番：下がった`, `${ban(up).join("・")}は上がった、${ban(down).join("・")}は下がった`, `${ban(up).join("、")}が上がった。それ以外は下がった。`,
    "1番、2番は上がる。3番は下がる。4番、5番は上がる。6番、7番は下がる。8番は上がる。9番、10番は下がる。11番は上がる。12番は下がる。", "1〜2番は上がる、3番は下がる、4〜5番は上がる、6〜7番は下がる、8番は上がる、9〜10番は下がる、11番は上がる、12番は下がる",
    "正答 1～2 上、3 下、4～5 上、6～7 下、8 上、9～10 下、11 上、12 下", "1・2：上、3：下、4・5：上、6・7：下、8：上、9・10：下、11：上、12：下", `正解は、${each((n, x) => `${n}番が${x}`, "、")}`,
    each((n, x) => `${n}番 ${said(x)}`), each((n, x) => `${n}\t${said(x)}`), each((n, x) => n + x, " "), each((n, x) => `${n}.${x}`, " "), each((n, x) => `(${n}) ${x}`, " "), each((n, x) => `${n}:${x}`, ", "), each((n, x) => `${n}→${x}`, "  "), each((n, x) => "①②③④⑤⑥⑦⑧⑨⑩⑪⑫"[n - 1] + x, " "),
    each((n, x, step) => `${n}番　${step}　${x}`), each((n, x, step) => `${n}. ${step}（${x}）`), each((n, x, step) => `${n}番：${step}・${x}がる`), `番号\t音程のずれ\t正解\n${each((n, x, step) => [n, step, said(x)].join("\t"))}`,
  ]) both(memo, ALL);
});

test("a word for each row, in their order: in a line, or as a column that was copied from a spreadsheet", () => {
  const list = WAY.map(said);
  for (const memo of [
    `正答：${WAY.join(" ")}`, `正解　${WAY.join("")}`, WAY.join(""), `第12回の正解：${list.join("、")}`, `1〜12番の正解：${WAY.join(" ")}`, `1番から順に、${WAY.join("、")}`, `順番は ${WAY.join("・")} です。`,
    list.join("\n"), WAY.join("\r\n"), `正解\n${list.join("\n")}`, list.join("\t"), `音程のずれ\t正解\n${each((n, x, step) => step + "\t" + said(x))}`,
  ]) both(memo, ALL);
  assert.deepEqual(told(`音程のずれ\t正解\n${each((n, x, step) => step + "\t" + said(x))}`), STEP, "the other columns say what was played");
});

test("arrows, where one answer says up and another one down", () => {
  const arrow = x => (x === "上" ? "↑" : "↓");
  for (const memo of [WAY.map(arrow).join(" "), `正答：${WAY.map(arrow).join("")}`, each((n, x) => `${n}番 ${arrow(x)}`), each((n, x) => n + arrow(x), " "), `↑：${up.join("、")}　↓：${down.join("、")}`]) both(memo, ALL);
  const opts = labels => labels.map((label, i) => ({ id: "c" + i, label }));
  assert.equal(withoutArrows("1番 ↑", [opts(["Went up", "Went down"]), opts(["Yes", "No"])]).replace(/\s+/g, " ").trim(), "1番 Went up");
  for (const labels of [["Yes", "No"], ["上がった", "少し上がった", "下がった"].map(s => s.replace("少し上", "上に")), ["右", "左"]]) assert.equal(withoutArrows("1番 ↑", [opts(labels)]), "1番 ↑", "not clear which one: " + labels);
  assert.equal(withoutArrows("↑ ↓", [opts(["上がった", "下がった"]), opts(["高くなった", "低くなった"])]), "↑ ↓", "two questions with different words");
});

test("notes in English", () => {
  const cols = [{ id: "up", label: "Went up" }, { id: "dn", label: "Went down" }], form = cleanForm({ title: "", items: [{ id: "g1", type: "grid", title: "How did the second tone sound?", rows: WAY.map((_, i) => ({ id: "r" + (i + 1), label: `Trial ${i + 1}` })), cols }] });
  const word = x => (x === "上" ? "up" : "down"), and = l => l.join(", ").replace(/, (\d+)$/, " and $1");
  for (const memo of [
    `The tone went up in ${and(up)}, and down in the others.`, `Up: ${up.join(", ")}, down in the others`, `Up in ${and(up)}, down in the others.`, `Up: ${up.join(", ")}\nDown: ${down.join(", ")}`, `Went up in trials ${and(up)}. The others: down.`, `Correct answers: ${each((n, x) => `${n} ${word(x)}`, ", ")}`, `Answers: ${WAY.map(word).join(" ")}`,
    `Trials ${and(up)} went up, the others went down.`, "1-2 up, 3 down, 4-5 up, 6-7 down, 8 up, 9-10 down, 11 up, 12 down",
    each((n, x) => `Trial ${n}: ${word(x)}`), each((n, x) => `${n}. ${word(x)}`), WAY.map(x => "Went " + word(x)).join("\n"),
  ]) { both(memo, ALL, form); assert.ok(notesSay(form, memo, "g1").every(i => !i.stimulus || i.stimulus === "The tone went up"), "the right answers alone say nothing on what was played: " + memo); }
  for (const memo of ["Most people said up in trials 3 and 6", "Trial 4 was hard", "Up: 12, 7, 1, 7", "12 went up, 0 went down", "7 of 12 said it went up", "Sounds 1 and 2 went up, 3 went down"]) both(memo, NONE, form);
});

test("what the notes leave open stays open, and what they say twice in different ways, too", () => {
  both(`上がったのは${up.join("・")}`, UPS);
  both(`上がった：${up.join("、")}\nほかは省略`, UPS);
  both(`上がった：${[...up, 12].join("、")}\n下がった：${down.join("、")}`, ALL.slice(0, 11) + "-");
  both("1番 上がった、2番 上がった", "++" + NONE.slice(2));
  both(`上がった：${up.join("、")}\n\nほかは下がった`, UPS);                 // an empty line: something else begins
});

test("numbers that are no rows, and words about the class, are not taken for right answers", () => {
  for (const memo of [
    "上がった：12、7、1、7、12、1、0、7、1、1、12、2", "上がった 12 7 1 7 12 1 3 7 1 1 12 2", "上がった：12 7 1 7 12 1 3 7 1 1 12 2\n下がった：1 5 11 5 1 11 12 5 11 11 1 10", "7 上がった、5 下がった", "上がった：7、下がった：5", "上がった 12人　下がった 3人",
    "1番 12 0\n2番 7 5\n3番 1 11", "1番 上がった 12、下がった 0", "上がったと答えた人：1番 12人、2番 7人、3番 1人", "1番で上がったと答えたのは12人", "上がったと答えた人が多かったのは1番、5番、11番", "3番と7番は間違いが多かった。", "上がったと間違えやすい：3、6、7",
    "上がった・下がったを12回答える", "1. 音程のずれは3段階\n2. 上がった・下がったを答える\n3. 正答率を出す", "音程のずれは大・中・小の3種類、上がる・下がるの2通り", "大：2半音、中：1半音、小：1/4半音", "1、2、4 半音", "5 dB 上がった、3 dB 下がった、2 dB 上がった", "3番以外は上がった", "",
  ]) both(memo, NONE);
});

test("the levels of a condition may be written in the same ways, beside the right answers or without them", () => {
  const size = s => STEP.flatMap((x, i) => (x === s ? [i + 1] : []));
  for (const memo of [
    `大：${size("大").join("、")}　中：${size("中").join("、")}　小：${size("小").join("、")}\n上：${up.join("、")}　下：残り`, `音程のずれ 大：${size("大")}　中：${size("中")}　小：${size("小")}\n正答：${WAY.join(" ")}`,
    `大は${size("大").join("、")}番、中は${size("中").join("、")}番、残りは小。上がったのは${up.join("、")}番、ほかは下がった。`, `音程のずれ：${STEP.join(" ")}\n${ban(up).join("・")}は上がった。ほかは下がった。`,
  ]) { both(memo, ALL); assert.deepEqual(told(memo), STEP, memo); }
  both(`大：${size("大").join("、")}　中：${size("中").join("、")}　小：${size("小").join("、")}`, NONE);
  assert.deepEqual(told(`大：${size("大").join("、")}\n中：${size("中").join("、")}\n小：${size("小").join("、")}`), STEP);
});

test("of the questions of a page: words before their numbers, and 「ほかは…」 for those under the same number", () => {
  const draft = memo => Object.fromEntries(draftFrom(SOUND.COMBINED, memo).map(i => [i.id, [i.stimulus, ...i.answer].join()]));
  const base = draft("まず聴いてみる\n1番と3番は純音、2番と4番は雑音");
  assert.deepEqual(Object.values(base), ["純音", "雑音", "純音", "雑音"]);
  for (const memo of ["まず聴いてみる\n純音は1番と3番、雑音は2番と4番。", "まず聴いてみる\n純音：1、3　雑音：2、4", "まず聴いてみる\n1番と3番は純音。ほかは雑音。"]) assert.deepEqual(draft(memo), base, memo);
  const as = "録音のまま", noise = "雑音駆動音声", want = Object.fromEntries([4, 5, 6, 7, 8, 9, 10, 11].map(n => ["e" + (n - 3), n < 8 ? as : noise]));
  for (const memo of [`Q4・5・6・7は${as}、Q8〜11は${noise}`, `${as}：Q4、5、6、7　${noise}：Q8、9、10、11`, `Q4〜7：${as}\nQ8、Q9、Q10、Q11：${noise}`]) assert.deepEqual(draft(memo), want, memo);
  assert.deepEqual(draft("教会の鐘：5番、足音：6番、ニワトリ：7番、時計：8番"), draft("5番 教会の鐘、6番 足音、7番 ニワトリ、8番 時計"));
});

test("a very long line does not keep the page waiting", () => {
  const long = s => s.repeat(Math.ceil(MEMO_MAX / s.length)).slice(0, MEMO_MAX), t = Date.now();
  for (const s of ["1、", "1-1-", "1番", "上がった：1、2 ", "ほかは", "1.上 2.下 ", " ", "（", "0.1、", "the others and ", "上 "]) notesSay(FORM, long(s), "g1");
  assert.ok(Date.now() - t < 10000);
});

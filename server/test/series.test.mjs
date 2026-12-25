// Tests for numbers that go on by themselves in the survey editor (survey/series.js). The lists of examples are the
// rules: what goes on, and what is left alone because it is not clear enough. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextLabel, copiedTitle } from "../../survey/series.js";

const next = (...labels) => { const r = nextLabel(labels); return r && (r.open ? r.text + "|" : r.text); };   // "|": the text goes on here

test("two labels alike but for a number one higher or lower", () => {
  const list = [
    [["1番", "2番"], "3番"],
    [["9番", "10番"], "11番"],
    [["１番", "２番"], "３番"],
    [["01", "02"], "03"],
    [["09", "10"], "11"],
    [["第1回", "第2回"], "第3回"],
    [["第11回 1番", "第11回 2番"], "第11回 3番"],
    [["1番の音のほうが高い", "2番の音のほうが高い"], "3番の音のほうが高い"],
    [["① 1番", "② 2番"], "③ 3番"],
    [["1番と2番", "2番と3番"], "3番と4番"],
    [["音A", "音B"], "音C"],
    [["Aのほうが大きい", "Bのほうが大きい"], "Cのほうが大きい"],
    [["ア", "イ"], "ウ"],
    [["（ア）", "（イ）"], "（ウ）"],
    [["Ⅰ型", "Ⅱ型"], "Ⅲ型"],
    [["一番", "二番"], "三番"],
    [["月曜日", "火曜日"], "水曜日"],
    [["20代", "30代"], "40代"],
    [["2025年", "2026年"], "2027年"],
    [["Sound 1", "Sound 2"], "Sound 3"],
    [["3番", "2番"], "1番"],
    [["わからない", "1つ", "2つ"], "3つ"],
    [["10番", "1番", "2番"], "3番"],
  ];
  for (const [labels, want] of list) assert.equal(next(...labels), want, labels.join(" / "));
});

test("other steps, and measured quantities, need three", () => {
  const list = [
    [["10", "20"], null], [["10", "20", "30"], "40"],
    [["1 kHz", "2 kHz"], null], [["1 kHz", "2 kHz", "3 kHz"], "4 kHz"], [["1 kHz", "2 kHz", "4 kHz"], "8 kHz"],
    [["250 Hz", "500 Hz"], null], [["250 Hz", "500 Hz", "1000 Hz"], "2000 Hz"],
    [["1000 Hz", "500 Hz", "250 Hz"], "125 Hz"], [["500 Hz", "250 Hz", "125 Hz"], null],
    [["-5 dB", "-10 dB", "-15 dB"], "-20 dB"], [["15 dB", "10 dB", "5 dB"], "0 dB"], [["10 dB", "5 dB", "0 dB"], null],
    [["0°", "45°", "90°"], "135°"], [["225°", "270°", "315°"], null],
    [["10〜19歳", "20〜29歳"], null], [["10〜19歳", "20〜29歳", "30〜39歳"], "40〜49歳"],
    [["25%", "50%", "75%"], "100%"], [["50%", "75%", "100%"], null],
    [["1,000", "2,000", "3,000"], "4,000"],
    [["1回", "3回", "4回"], "5回"], [["1回", "2回", "5回"], null],
  ];
  for (const [labels, want] of list) assert.equal(next(...labels), want, labels.join(" / "));
});

test("it stops where the numbers end", () => {
  const list = [["11月", "12月"], ["30日", "31日"], ["23時", "24時"], ["5年生", "6年生"], ["2番", "1番"], ["Y", "Z"], ["土", "日"], ["九", "十"], ["0.8", "0.9"], ["Ⅺ", "Ⅻ"]];
  for (const labels of list) assert.equal(next(...labels), null, labels.join(" / "));
  assert.equal(next("⑲", "⑳"), "㉑");
  assert.equal(next("11日目", "12日目"), "13日目");
});

test("numbers in front of different texts: only the number goes on", () => {
  const list = [
    [["① 高い", "② 低い"], "③ |"],
    [["①高い", "②低い"], "③|"],
    [["1. 高い", "2. 低い"], "3. |"],
    [["(1) 高い", "(2) 低い"], "(3) |"],
    [["ア　高い", "イ　低い"], "ウ　|"],
    [["問1：高さ", "問2：大きさ"], "問3：|"],
    [["① 1番", "② 5番"], "③ |"],
    [["5 とてもそう思う", "4 そう思う"], "3 |"],
    [["① 高い"], "② |"],
    [["1. 高い"], "2. |"],
    [["A 高い"], "B |"],
    [["② 高い"], null],
    [["① 1番"], "① 2番"],
    [["1.5倍速い"], null],
    [["A louder sound"], null],
  ];
  for (const [labels, want] of list) assert.equal(next(...labels), want, labels.join(" / "));
});

test("one label is enough only when it is clearly the first", () => {
  for (const [label, want] of [["1番", "2番"], ["1", "2"], ["1つ", "2つ"], ["1回目", "2回目"], ["1人", "2人"], ["①", "②"], ["A", "B"], ["(a)", "(b)"], ["ア", "イ"], ["音1", "音2"], ["音A", "音B"],
    ["A案", "B案"], ["Sound 1", "Sound 2"], ["1番の音のほうが高い", "2番の音のほうが高い"], ["Aのほうが高い", "Bのほうが高い"], ["第1問", "第2問"], ["１番", "２番"]]) assert.equal(next(label), want, label);
  for (const label of ["2番", "1つも聞こえない", "1番好き", "1 kHz", "1.5", "1/2", "1～3回", "10", "2026", "はい", "アイス", "高い", "", "a tone", "I", "月", "一番", "1 time", "CD", "左", "90°"]) assert.equal(next(label), null, label);
  assert.equal(next("高い", "低い"), null);
  assert.equal(next("1番", "わからない"), null);
  assert.equal(nextLabel(["1番"], { alone: false }), null);
  assert.equal(nextLabel([]), null);
});

test("the title of a copy: the next one of several things, and nothing else changes", () => {
  const copy = (...titles) => copiedTitle(titles);
  for (const [title, want] of [
    ["1番", "2番"], ["3番", "4番"], ["1番の音は、いくつの流れに聞こえましたか", "2番の音は、いくつの流れに聞こえましたか"],
    ["1番の音（1000 Hz）は聞こえましたか", "2番の音（1000 Hz）は聞こえましたか"],
    ["① 1番", "① 2番"], ["② 5番", "② 6番"], ["1. 1番を聴いたとき、何と聞こえましたか", "2. 1番を聴いたとき、何と聞こえましたか"], ["①（そのままの音）", "②（そのままの音）"], ["問3 周波数はいくつですか", "問4 周波数はいくつですか"], ["音2はどちらから聞こえましたか", "音3はどちらから聞こえましたか"],
    ["How loud was sound 1?", "How loud was sound 2?"], ["第1部", "第2部"], ["Aの音の印象", "Bの音の印象"],
  ]) assert.equal(copy(title), want, title);
  for (const title of ["第11回の授業でわかったこと", "まず聴いてみる（第11回）", "2026年", "12月", "1日に何時間、音楽を聴きますか", "正しいものを1つ選んでください", "1番好きな音", "1から5で評価してください", "1番と2番の音を比べてください",
    "1000 Hz の音は聞こえましたか", "感想", "", "2026年度の目標", "平均聴力レベル（4分法）"]) assert.equal(copy(title), null, title);
  assert.equal(copy("第1回", "第2回"), "第3回");                             // two in a row make it clear
  assert.equal(copy("音の高さ", "2番の音"), "3番の音");
});

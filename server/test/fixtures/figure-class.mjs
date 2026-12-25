// A small made-up class for the tests of the figures (figure.test.mjs, figure-text.test.mjs): one survey with every kind
// of question, and ten people whose answers can be counted by hand.
import { cleanForm } from "../../../js/survey/form.js";

export const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const COLS = ["まったくそう思わない", "そう思わない", "どちらともいえない", "そう思う", "とてもそう思う"].map((label, i) => ({ id: "c" + (i + 1), label }));

export const FORM = cleanForm({
  title: "第13回 ふりかえり", quiz: { on: false },
  items: [
    { id: "q1", type: "radio", title: "楽器を習った経験はありますか。", vis: "teacher", options: opt("ある", "ない") },
    { id: "q2", type: "radio", title: "最も聞き取りにくかった条件はどれですか。", vis: "teacher", options: opt("定常雑音", "変調雑音", "残響"), other: true },
    { id: "q3", type: "scale", title: "授業の前の理解度", vis: "teacher", lo: 1, hi: 5, loLabel: "まったく", hiLabel: "とても" },
    { id: "q4", type: "scale", title: "授業の後の理解度", vis: "teacher", lo: 1, hi: 5, loLabel: "まったく", hiLabel: "とても" },
    { id: "q5", type: "checkbox", title: "役立ったもの", vis: "teacher", options: opt("スライド", "デモ", "実験") },
    { id: "q6", type: "grid", title: "授業について", vis: "teacher", rows: [{ id: "r1", label: "説明は分かりやすかった" }, { id: "r2", label: "速さは適切だった" }], cols: COLS },
    { id: "q7", type: "short", title: "イヤホンを使う時間（時間）", vis: "teacher", valid: { kind: "number", min: 0, max: 24 } },
    { id: "q8", type: "time", title: "ふだん寝る時刻", vis: "teacher" },
    { id: "q9", type: "paragraph", title: "感想", vis: "teacher" },
  ],
});

//  楽器 | 条件 | 前 | 後 | 役立ったもの | 授業について | 時間 | 寝る時刻 | 感想          ("": no answer)
const LINES = [
  ["o0", "o0", 2, 4, "0 1", "4 3", "1", "23:00", "残響が面白い"],
  ["o0", "o0", 3, 4, "1", "5 4", "2", "23:30", "残響の実験"],
  ["o0", "o2", 3, 5, "1 2", "4 2", "3", "00:30", "デモが面白い"],
  ["o0", "o2", 4, 4, "0", "5 3", "4", "01:00", ""],
  ["o1", "o2", 1, 3, "1", "2 3", "0.5", "23:00", ""],
  ["o1", "o2", 2, 3, "1 2", "4 4", "1.5", "23:30", ""],
  ["o1", "o1", 2, 2, "2", "3 1", "2.5", "00:00", ""],
  ["o1", "~同じくらい", 3, 2, "0 1 2", "4 3", "6", "02:00", ""],
  ["o1", "o2", 2, 4, "", "5 4", "", "", ""],
  ["", "o0", 5, 5, "1", "1 5", "3.5", "22:30", ""],
];
export const ROWS = LINES.map(([q1, q2, q3, q4, q5, q6, q7, q8, q9], i) => {
  const [r1, r2] = q6.split(" ").map(c => "c" + c), all = { q1, q2, q3, q4, q5: q5 && q5.split(" ").map(k => "o" + k), q6: { r1, r2 }, q7, q8, q9 };
  return { no: i + 1, dev: "d" + i, at: Date.UTC(2027, 0, 8, 4, i), answers: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== "")) };
});

/** A quiz of three questions, and four people: 3, 2, 1 and 0 points. The last one is still answering. */
export const QUIZ = cleanForm({
  title: "小テスト", quiz: { on: true, show: "none" },
  items: [
    { id: "k1", type: "radio", title: "基本周波数が決めるものは", key: { points: 1, answer: "o0" }, options: opt("高さ", "大きさ") },
    { id: "k2", type: "radio", title: "音圧が決めるものは", key: { points: 1, answer: "o1" }, options: opt("高さ", "大きさ") },
    { id: "k3", type: "radio", title: "スペクトルが決めるものは", key: { points: 1, answer: "o0" }, options: opt("音色", "大きさ") },
  ],
});
export const QUIZ_ROWS = [["o0", "o1", "o0"], ["o0", "o1", "o1"], ["o0", "o0", "o1"], ["o1", "o0", "o1"]]
  .map(([k1, k2, k3], i) => ({ no: i + 1, dev: "d" + i, at: Date.UTC(2027, 0, 8, 4, i), answers: { k1, k2, k3 } }));

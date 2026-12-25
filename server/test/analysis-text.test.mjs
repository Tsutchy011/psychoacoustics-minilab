// Tests of the words around 条件別の集計 (js/survey/analysis-text.js, analysis-chart.js, analysis-ai.js): the result in
// sentences, how to read the chart, the table, the CSV and the picture, in Japanese and English; the request for an AI
// chat, and the description of its format in survey/ai-guide.md.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanForm } from "../../js/survey/form.js";
import { AN_LIMITS, AN_VALUES, AN_ERRS, AN_CHARTS, trialsOf, newDef, cleanDef, analyse, readText, mergeText, toJson, readJson } from "../../js/survey/analysis.js";
import { titleOf, resultText, howText, leftText, tableOf, csvLines, chartWords, whyNone, analysisReport, questionList, textOf } from "../../js/survey/analysis-text.js";
import { anSvg } from "../../js/survey/analysis-chart.js";
import { aiRequest } from "../../js/survey/analysis-ai.js";
import { wordsOf, ODD } from "./words.mjs";

const T = { ja: await wordsOf("ja"), en: await wordsOf("en") };
const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));

// A pitch experiment in one grid (12 trials) and 12 made-up people
const PITCH = cleanForm({
  title: "音の高さ", quiz: { on: false },
  items: [
    { id: "q1", type: "grid", title: "2つめの純音の高さはどう聞こえましたか？", vis: "teacher",
      rows: Array.from({ length: 12 }, (_, i) => ({ id: "r" + (i + 1), label: `${i + 1}番` })), cols: [{ id: "up", label: "上がった" }, { id: "dn", label: "下がった" }] },
    { id: "q2", type: "radio", title: "楽器の経験", vis: "teacher", options: opt("ある", "ない") },
  ],
});
const SIZE = "大 中 大 小 中 小 中 小 大 中 大 小", WAY = "上 上 下 上 上 下 下 上 下 下 上 下";
const UP = [12, 7, 1, 7, 12, 1, 0, 7, 1, 1, 12, 2];
const PEOPLE = Array.from({ length: 12 }, (_, p) => ({
  no: p + 1, at: 0,
  answers: { q1: Object.fromEntries(UP.map((k, i) => ["r" + (i + 1), (p + 12 - (i * 5) % 12) % 12 < k ? "up" : "dn"])), q2: p < 5 ? "o0" : "o1" },
}));
// Four tones judged on a scale, twice each
const SCALE = cleanForm({ title: "大きさ", quiz: { on: false }, items: Array.from({ length: 8 }, (_, i) => ({ id: "s" + i, type: "scale", title: `${i + 1}番`, vis: "teacher", lo: 1, hi: 7, loLabel: "小さい", hiLabel: "大きい" })) });
const RATES = Array.from({ length: 9 }, (_, p) => ({ no: p + 1, at: 0, answers: Object.fromEntries(SCALE.items.map((q, i) => [q.id, Math.min(7, 1 + (i % 4) * 2 + ((p + i) % 2))])) }));
const make = (form, qid, text, over = {}) => { const d = newDef(form, qid), m = mergeText(form, d, readText(text, trialsOf(form, d.of))); return cleanDef(form, { ...m.def, ...over }); };
const asRead = s => s.replace(/\u00a0/g, " ");      // a space that keeps a number with its unit, as an ordinary one
const said = (form, def, rows, lang) => resultText(analyse(form, def, rows), def, T[lang]).map(asRead);

test("the result in sentences: the means with their SDs, the highest and the lowest, and the difference as it is written", () => {
  const def = make(PITCH, "q1", `音程のずれ：${SIZE}\n正答：${WAY}`);
  assert.deepEqual(said(PITCH, def, PEOPLE, "ja"), [
    "正答率の平均は、音程のずれが「大」のとき 95.8%（SD 9.7）、「中」のとき 87.5%（SD 13.1）、「小」のとき 72.9%（SD 19.8）でした。",
    "最も高いのは「大」、最も低いのは「小」で、差は 22.9 ポイントです。",
  ]);
  assert.deepEqual(said(PITCH, def, PEOPLE, "en"), [
    "Proportion correct, mean: 95.8% (SD 9.7) for 音程のずれ “大”, 87.5% (SD 13.1) for “中”, 72.9% (SD 19.8) for “小”.",
    "Highest for “大”, lowest for “小”: a difference of 22.9 points.",
  ]);
  const r = analyse(PITCH, def, PEOPLE);
  assert.equal(titleOf(r, def, T.ja), "音程のずれ別の正答率");
  assert.equal(titleOf(r, { ...def, title: "自分の見出し" }, T.ja), "自分の見出し");
  assert.deepEqual(howText(r, def, T.ja), [
    "棒の高さは平均、縦線は ±SD（回答者間の標準偏差）、点は一人ひとりの値、破線はチャンスレベル（当て推量で正答する確率：50%）です。",
    "正答率は回答者ごとに条件別に求め、その平均と SD を示しています（回答者 12人、各4問）。",
  ]);
  // Groups of respondents: 96.4 − 67.9 is written as 28.5
  const group = { ...def, by: "q:q2" }, last = said(PITCH, group, PEOPLE, "ja").pop();
  assert.match(last, /（96\.4%）.*（67\.9%）で、差は 28\.5 ポイントです。$/);
});

test("two conditions: one sentence for each colour; equal values are said to be equal; nothing without answers", () => {
  const def = make(PITCH, "q1", `音程のずれ：${SIZE}\n方向：${WAY}\n正答：${WAY}`), ja = said(PITCH, def, PEOPLE, "ja");
  assert.equal(ja.length, 3);
  assert.match(ja[0], /^方向が「上」の条件では、正答率の平均は、音程のずれが「大」のとき 100\.0%、/);
  assert.match(ja[2], /^最も高いのは「大・上」（100\.0%）、最も低いのは「小・上」（58\.3%）で、差は 41\.7 ポイントです。$/);
  const all = PEOPLE.map(p => ({ ...p, answers: { q1: Object.fromEntries(WAY.split(" ").map((w, i) => ["r" + (i + 1), w === "上" ? "up" : "dn"])) } }));
  assert.deepEqual(said(PITCH, make(PITCH, "q1", `音程のずれ：${SIZE}\n正答：${WAY}`), all, "ja"), ["正答率の平均は、どの条件でも 100.0% でした。"]);
  assert.deepEqual(said(PITCH, def, [], "ja"), []);
  // What to do when there is nothing to show
  const why = (d, rows) => whyNone(analyse(PITCH, d, rows), d, T.ja, rows);
  assert.equal(why(def, []), "まだ回答がありません。");
  assert.equal(why(make(PITCH, "q1", `音程のずれ：${SIZE}`), PEOPLE), "問題ごとに正答を選ぶと、正答率を表示します。");
  assert.equal(why(cleanDef(PITCH, { ...def, conds: [{ name: "音程のずれ", levels: ["大"], at: {} }], x: "c0", by: "" }), PEOPLE), "問題ごとに条件の水準を選ぶと、条件別の値を表示します。");
  assert.equal(why(def, PEOPLE), "");
});

test("a line may not end inside 「70 dB」 or 「SD 9.7」, or before でした; what is copied or saved has ordinary spaces", () => {
  const def = make(SCALE, "s0", "音圧：50 dB, 60 dB, 70 dB, 80 dB, 50 dB, 60 dB, 70 dB, 80 dB\n耳：右 右 右 右 左 左 左 左"), r = analyse(SCALE, def, RATES);
  const [first] = resultText(r, def, T.ja);
  assert.match(first, /「50\u00a0dB」のとき .*「80\u00a0dB」のとき \d\.\d\d\u00a0でした。$/);
  assert.match(resultText(r, { ...def, by: "" }, T.en).join(" "), /“50\u00a0dB”/);
  assert.match(resultText(analyse(PITCH, make(PITCH, "q1", `音程のずれ：${SIZE}\n正答：${WAY}`), PEOPLE), def, T.ja)[0], /（SD\u00a09\.7）/);
  assert.ok(!csvLines(r, def, T.ja, { title: "", text: resultText(r, def, T.ja) }).flat().join("").includes("\u00a0"));
});

test("the title: which value by what; the mean of answers by answers is only called a mean", () => {
  const title = (form, def, rows, lang = "ja") => titleOf(analyse(form, def, rows), def, T[lang]);
  const pitch = make(PITCH, "q1", `音程のずれ：${SIZE}\n方向：${WAY}\n正答：${WAY}`), form = cleanForm({ ...SCALE, items: [...SCALE.items, { id: "g", type: "radio", title: "イヤホン", vis: "teacher", options: opt("有線", "無線") }] });
  const rates = RATES.map((p, i) => ({ ...p, answers: { ...p.answers, g: "o" + (i % 2) } })), scale = make(form, "s0", "音圧：50 60 70 80 50 60 70 80");
  assert.equal(title(PITCH, pitch, PEOPLE), "音程のずれ・方向別の正答率");
  assert.equal(title(PITCH, { ...pitch, by: "q:q2" }, PEOPLE), "音程のずれ・Q2 の回答別の正答率");
  assert.equal(title(PITCH, { ...pitch, x: "trial", by: "c0" }, PEOPLE), "問題別の正答率");
  assert.equal(title(form, scale, rates), "音圧別の回答の平均");
  assert.equal(title(form, { ...scale, by: "q:g" }, rates), "音圧・Q9 の回答別の平均値");
  assert.equal(title(form, { ...scale, by: "q:g" }, rates, "en"), "Mean by 音圧 and answer to Q9");
});

test("the respondents' dots stay above their own bar, also when all have the same value", () => {
  const def = make(SCALE, "s0", "音圧：50 60 70 80 50 60 70 80\n耳：右 右 右 右 左 左 左 左"), same = Array.from({ length: 40 }, (_, i) => ({ no: i + 1, at: 0, answers: Object.fromEntries(SCALE.items.map(q => [q.id, 7])) }));
  for (const width of [300, 760]) {
    const svg = anSvg(analyse(SCALE, def, same), def, { width, words: chartWords(analyse(SCALE, def, same), def, T.ja, same) });
    const bars = [...svg.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*fill-opacity="\.26"\/>(.*?)<\/g>/g)];
    assert.equal(bars.length, 8);
    for (const [, x, w, inside] of bars) for (const [, cx, r] of inside.matchAll(/<circle cx="([\d.]+)" cy="[\d.]+" r="([\d.]+)"/g))
      assert.ok(+cx - +r >= +x - 0.2 && +cx + +r <= +x + +w + 0.2, `${width}: ${cx} in ${x}+${w}`);
  }
});

test("every kind of analysis, in both languages: whole sentences, a full table, a CSV, a chart and a picture", () => {
  const two = `音程のずれ：${SIZE}\n方向：${WAY}\n正答：${WAY}`, list = [
    [PITCH, PEOPLE, make(PITCH, "q1", two)],
    [PITCH, PEOPLE, make(PITCH, "q1", two, { x: "trial", by: "c0" })],
    [PITCH, PEOPLE, make(PITCH, "q1", two, { x: "q:q2", by: "", err: "se" })],
    [PITCH, PEOPLE, make(PITCH, "q1", two, { by: "q:q2", err: "ci", chart: "line" })],
    [PITCH, PEOPLE, make(PITCH, "q1", two, { value: "answer", answer: "q1.up", by: "", err: "none", dots: false })],
    [PITCH, PEOPLE, make(PITCH, "q1", two, { value: "answer" })],
    [PITCH, PEOPLE, make(PITCH, "q1", two, { chart: "table" })],
    [PITCH, PEOPLE, make(PITCH, "q1", "ずれ：大 中 大 小 中 小 中 小 大 中 - -\n正答：1 1 2 1 1 2 2 1 2 2 1 2")],
    [PITCH, PEOPLE.slice(0, 1), make(PITCH, "q1", two)],
    [PITCH, PEOPLE, newDef(PITCH, "q2")],
    [PITCH, [], make(PITCH, "q1", two)],
    [SCALE, RATES, make(SCALE, "s0", "音圧：50 60 70 80 50 60 70 80\n耳：右 右 右 右 左 左 左 左")],
    [SCALE, RATES, make(SCALE, "s0", "音圧：50 60 70 80 50 60 70 80", { chart: "line", err: "ci" })],
  ];
  for (const [form, rows, def] of list) for (const lang of ["ja", "en"]) {
    const t = T[lang], r = analyse(form, def, rows), at = `${titleOf(r, def, t)} (${def.chart}, ${rows.length})`;
    const words = [...resultText(r, def, t), ...howText(r, def, t), ...leftText(r, t)], tb = tableOf(r, def, t), cw = chartWords(r, def, t, rows);
    for (const s of words) assert.match(s, lang === "ja" ? /。$/ : /\.$/, at);
    assert.equal(words.length > 0, rows.length > 0, at);
    assert.ok(tb.rows.every(row => row.length === tb.head.length && row.every(c => c != null)), at);
    const lines = csvLines(r, def, t, { title: at, about: [["x", "y"]], text: textOf(r, def, t) });
    const flat = [...words, ...tb.head, ...tb.rows.flat().map(c => (typeof c === "object" ? `${c.text} ${c.note}` : c)), cw.x, cw.y, cw.legend, cw.none, cw.chance, ...lines.flat().map(String)];
    for (const s of flat) assert.ok(!ODD.test(s), `${at}: ${s}`);
    // The means of the CSV are those of the table, and each respondent has a line
    const people = lines.slice(lines.findIndex(l => l[0] === t("csv.no").replace(/[\u200b\u2060]/g, "")) + 1);
    assert.equal(people.length, r.people, at);
    for (const width of [300, 700]) {
      const svg = anSvg(r, def, { width, words: cw });
      assert.match(svg, /^<svg viewBox="0 0 [\d.]+ [\d.]+"/);
      assert.ok(!ODD.test(svg), at);
    }
    assert.ok(!ODD.test(analysisReport(form, def, rows, t, { eyebrow: "第12回", sub: ["2026年12月25日"] })), at);
  }
});

test("names that a teacher or a student typed are text in the chart, the picture and the table, never markup", () => {
  const bad = '<img src=x onerror="alert(1)">&', form = cleanForm({ ...PITCH, items: [{ ...PITCH.items[0], title: bad, cols: [{ id: "up", label: "<b>上</b>" }, { id: "dn", label: "下" }] }] });
  const def = cleanDef(form, { of: ["q1"], title: bad, note: bad, conds: [{ name: bad, levels: ["<i>", "\"'"], at: { "q1.r1": 0, "q1.r2": 1 } }], right: { "q1.r1": "up", "q1.r2": "up" }, x: "c0", value: "right" });
  const r = analyse(form, def, PEOPLE), svgs = [anSvg(r, def, { width: 600, words: chartWords(r, def, T.ja, PEOPLE) }), analysisReport(form, def, PEOPLE, T.ja, { eyebrow: bad, sub: [bad] })];
  for (const svg of svgs) {
    assert.ok(!/<(?:img|b|i|script)\b/i.test(svg));
    assert.ok(svg.includes("&lt;i&gt;"));
  }
  assert.ok(svgs[1].includes("&lt;img src=x"));
});

test("the teacher's own words stand in the picture instead of the automatic sentences", () => {
  const def = make(PITCH, "q1", `音程のずれ：${SIZE}\n正答：${WAY}`, { note: "ずれが大きいほど正答率が高くなりました。\n\n4分の1半音でも、半分以上の人が正答しています。" });
  assert.deepEqual(textOf(analyse(PITCH, def, PEOPLE), def, T.ja), ["ずれが大きいほど正答率が高くなりました。", "4分の1半音でも、半分以上の人が正答しています。"]);
  const all = analysisReport(PITCH, def, PEOPLE, T.ja).replace(/<[^>]+>/g, "").replace(/\s/g, "");
  assert.ok(all.includes("ずれが大きいほど正答率が高くなりました。") && !all.includes("最も高いのは"));
});

test("question numbers in a row are written as a range", () => {
  assert.equal(questionList([1], T.ja), "Q1");
  assert.equal(questionList([3, 1, 2, 5], T.ja), "Q1〜Q3・Q5");
  assert.equal(questionList([4, 5], T.en), "Q4, Q5");
});

// ---------------------------------------------------------------- the AI chat, and the guide

const FENCE = "```", GUIDE = readFileSync(new URL("../../survey/ai-guide.md", import.meta.url), "utf8");
const has = (text, name) => new RegExp(`(^|[^A-Za-z])${name}([^A-Za-z]|$)`).test(text);
const SAMPLE = toJson(PITCH, make(PITCH, "q1", `音程のずれ：${SIZE}\n正答：${WAY}`));
const NAMES = [...Object.keys(SAMPLE).filter(k => k !== "format"), ...Object.keys(SAMPLE.conditions[0]), ...AN_VALUES, ...AN_ERRS, ...AN_CHARTS, "trial"];

test("the request for an AI chat: the questions, the wish and every field of the format, but no student's answer", () => {
  for (const lang of ["ja", "en"]) {
    const def = make(PITCH, "q1", `音程のずれ：${SIZE}\n正答：${WAY}`), wish = "SD も出してください", text = aiRequest(PITCH, def, wish, lang);
    for (const n of NAMES) assert.ok(has(text, n), `${lang}: ${n}`);
    for (const s of ["2つめの純音の高さはどう聞こえましたか？", "12番", "上がった", "楽器の経験", wish, "q1", "q2", String(AN_LIMITS.conds)]) assert.ok(text.includes(s), `${lang}: ${s}`);
    assert.ok(!ODD.test(text), lang);
    // The settings in it can be read back; so can the empty form, as an AI may send it back unchanged
    const now = text.match(/```json\n([\s\S]*?)\n```/)[1];
    assert.deepEqual(readJson(PITCH, now, newDef(PITCH, "q1")).defs, [cleanDef(PITCH, def)]);
    assert.ok(aiRequest(PITCH, newDef(PITCH, "q1"), "", lang).split(FENCE + "json").length === 2, "without conditions yet, only the form of the reply");
  }
  // A quiz: the right answers it has are in the request; scales say that the answers are numbers
  const quiz = cleanForm({ ...PITCH, quiz: { on: true, show: "teacher" }, items: [{ ...PITCH.items[0], key: { points: 1, answer: Object.fromEntries(WAY.split(" ").map((w, i) => ["r" + (i + 1), w === "上" ? "up" : "dn"])) } }] });
  assert.ok(aiRequest(quiz, newDef(quiz, "q1"), "", "ja").includes('登録済みの正答（問題の順）："上がった", "上がった", "下がった"'));
  assert.ok(aiRequest(SCALE, newDef(SCALE, "s0"), "", "ja").includes("数値"));
});

test("ai-guide: the format of an analysis, in both languages, with examples that can be read", () => {
  const split = GUIDE.indexOf("\n## English");
  const parts = { ja: GUIDE.slice(GUIDE.indexOf("## 条件別の集計の設定"), split), en: GUIDE.slice(GUIDE.indexOf("### Analyses by condition")) };
  const form = cols => cleanForm({ title: "", quiz: { on: false }, items: [{ id: "q1", type: "grid", title: "高さ", vis: "teacher", rows: Array.from({ length: 6 }, (_, i) => ({ id: "r" + i, label: `${i + 1}番` })), cols }] });
  const forms = { ja: form([{ id: "up", label: "上がった" }, { id: "dn", label: "下がった" }]), en: form([{ id: "up", label: "up" }, { id: "dn", label: "down" }]) };
  for (const [lang, part] of Object.entries(parts)) {
    assert.ok(part.length > 1000, lang);
    for (const n of NAMES) assert.ok(has(part, n), `guide (${lang}): ${n}`);
    for (const n of [AN_LIMITS.conds, AN_LIMITS.levels, AN_LIMITS.defs, AN_LIMITS.title]) assert.ok(part.includes(String(n)), `guide (${lang}): ${n}`);
    const f = forms[lang], base = newDef(f, "q1"), [lines, byNumber, json] = [...part.matchAll(/^```text\n([\s\S]*?)\n```$/gm)].map(m => m[1]);
    const a = readText(lines, trialsOf(f, ["q1"])), b = readText(byNumber, trialsOf(f, ["q1"])), c = readJson(f, json, base);
    assert.deepEqual([a.problems, b.problems, c.problems], [[], [], []], lang);
    assert.deepEqual(a.conds[0].at, b.conds[0].at, `${lang}: the two ways to write it say the same`);
    assert.deepEqual(c.defs[0].conds[0], a.conds[0]);
    assert.deepEqual(c.defs[0].right, a.right);
    assert.equal(Object.keys(a.right).length, 6);
  }
});

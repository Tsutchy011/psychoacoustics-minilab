// Tests of the words and the pictures of 統計の図 (js/survey/figure-text.js, figure-chart.js): the result in sentences,
// how to read a figure, the table, the CSV and the picture to share, in Japanese and English; every kind of figure drawn
// as SVG, on light and dark, small and large; what people wrote is only ever shown as text.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import { LIGHT } from "../../js/charts.js";
import { KINDS, cleanFig, figureOf, suggestions } from "../../js/survey/figure.js";
import { figSvg, footHeight } from "../../js/survey/figure-chart.js";
import { sourceWords, titleOf, figWords, resultText, howText, textOf, shortText, playedText, tableOf, csvLines, figReport, valueText } from "../../js/survey/figure-text.js";
import { widthOf } from "../../js/svg-text.js";
import { FORM, ROWS, QUIZ, QUIZ_ROWS, opt } from "./fixtures/figure-class.mjs";
import * as SOUND from "./fixtures/sound-class.mjs";
import * as PITCH from "./fixtures/pitch-class.mjs";
import { wordsOf, ODD } from "./words.mjs";

const T = { ja: await wordsOf("ja"), en: await wordsOf("en") };
const DARK = { ...LIGHT, chartBg: "#141B25", line: "#44526A", grid: "#2E3A4C", ink: "#E8ECF2", muted: "#ACB6C4", accent: "#FF7A45", dot: "#7B889C", cats: ["#3D97DE", "#F2662E", "#12A592", "#A97BE0", "#C78E14", "#E05A98"] };
const asRead = s => s.replace(/\u00a0/g, " ");      // a space that keeps a number with its unit, as an ordinary one
const make = (raw, lang = "ja", { form = FORM, rows = ROWS } = {}) => {
  const ctx = { rows, lang, words: sourceWords(T[lang]) }, def = cleanFig(form, raw, ctx);
  return { def, t: T[lang], R: figureOf(form, def, rows, ctx) };
};
const said = (raw, lang, more) => { const { R, def, t } = make(raw, lang, more); return resultText(R, def, t).map(asRead); };
const under = (raw, lang = "ja") => { const { R, def, t } = make(raw, lang); return figWords(R, def, t).sub.map(asRead).join(" / "); };

/** Is this SVG well formed? Every tag is closed in its turn, and nothing is left over. */
function wellFormed(svg) {
  const open = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|#39|#\d+);)/g)) {
    assert.ok(m[2], `stray character in …${svg.slice(Math.max(0, m.index - 60), m.index + 40)}…`);
    if (m[1]) assert.equal(open.pop(), m[2]); else if (!m[4]) open.push(m[2]);
  }
  assert.deepEqual(open, []);
}

test("the result in sentences: the most frequent answers, means of groups, and what changed", () => {
  assert.deepEqual(said({ of: ["q2"] }), ["回答者10人のうち、最も多かった回答は「残響」（5人、50%）です。次に多いのは「定常雑音」（3人、30%）です。"]);
  assert.deepEqual(said({ of: ["q2"] }, "en"), ["Most common answer among 10 respondents: “残響” (5, 50%). Next: “定常雑音” (3, 30%)."]);
  assert.deepEqual(said({ of: ["q5"] }), ["回答者9人のうち、最も多く選ばれたのは「デモ」（7人、78%）です。次に多いのは「実験」（4人、44%）です。"]);
  assert.deepEqual(said({ of: ["q3"] }), ["平均は 2.70 です（回答者 10人）。", "回答者10人のうち、最も多かった回答は「2」（4人、40%）です。"]);
  assert.deepEqual(said({ of: ["q3"], by: "q1", kind: "mean" }), ["平均は、「ある」と答えた人で 3.00（SD 0.82、4人）、「ない」と答えた人で 2.00（SD 0.71、5人）です。", "差は 1.00 です。"]);
  assert.deepEqual(said({ of: ["q5"], by: "q1" }), ["最も多い回答は、「ある」と答えた人で「デモ」（75%）、「ない」と答えた人で「デモ」・「実験」（75%）です。", "2つのグループの差が最も大きいのは「実験」で、50 ポイントです。"]);
  assert.deepEqual(said({ of: ["q3", "q4"] }), ["平均は 2.70 から 3.60 へ、0.90 上がりました（10人）。", "10人のうち、上がった人は6人、変わらない人は3人、下がった人は1人です。"]);
  assert.deepEqual(said({ of: ["q3", "q4"] }, "en"), ["The mean went up by 0.90, from 2.70 to 3.60 (n = 10).", "Of 10 respondents, 6 went up, 3 stayed the same and 1 went down."]);
  assert.deepEqual(said({ of: ["q6"] }), ["平均が最も高いのは「説明は分かりやすかった」（3.70）、最も低いのは「速さは適切だった」（3.20）です。", "「そう思う」側の割合が最も高いのは「説明は分かりやすかった」（70%）、最も低いのは「速さは適切だった」（40%）です。"]);
  assert.deepEqual(said({ of: ["q8"] }), ["平均は 23:53（SD 1:07、9人）、中央値は 23:30 です。最小は 22:30、最大は 2:00 です。"]);
  assert.deepEqual(said({ of: ["q9"] }), ["どの言葉も、書いた人の割合は同じです（67%）。"]);
  assert.deepEqual(said({ of: ["$right"] }, "ja", { form: QUIZ, rows: QUIZ_ROWS }), ["正答率が最も高いのは Q1（75%）、最も低いのは Q3（25%）です。"]);
  assert.deepEqual(said({ of: ["k1"] }, "ja", { form: QUIZ, rows: QUIZ_ROWS })[1], "正解は「高さ」です。", "how many chose it has just been said");
  assert.deepEqual(said({ of: ["k3"], hide: [] }, "en", { form: QUIZ, rows: QUIZ_ROWS })[1], "Right answer: “音色”.");
  assert.deepEqual(said({ of: ["q4"], by: "q5=o1", kind: "mean" })[0], "平均は、「デモ」を選んだ人で 3.71（SD 1.11、7人）、「デモ」を選ばなかった人で 3.00（SD 1.41、2人）です。");
  assert.deepEqual(said({ of: ["q3"], by: "q7", kind: "mean" })[0], "平均は、2以下の人で 2.00（SD 0.82、4人）、2.5以上の人で 3.40（SD 1.14、5人）です。");
});

test("a word cloud: what the size of a word means, which words are in it, and what is said where there is none", () => {
  const form = cleanForm({ title: "音当て", items: [{ id: "s1", type: "short", title: "何の音？" }, { id: "s2", type: "paragraph", title: "感想" }] });
  const rows = [["水の音", "水の音がした"], ["水", "大きい音だった"], ["雨の音", "面白かった"]].map(([s1, s2]) => ({ answers: { s1, s2 } }));
  const how = (raw, lang = "ja", data = rows) => { const { R, def, t } = make(raw, lang, { form, rows: data }); return R.people ? howText(R, def, t).map(asRead) : figWords(R, def, t).none; };
  assert.deepEqual(how({ of: ["s1"] }), ["文字が大きい言葉ほど、多くの人が書いています。"]);
  for (const raw of [{ of: ["s1"], rare: "off" }, { of: ["s2"] }]) assert.deepEqual(how(raw), ["文字が大きい言葉ほど、多くの人が書いています。", "2人以上が書いた言葉だけを示しています。"]);
  assert.deepEqual(how({ of: ["s2"] }, "en"), ["The larger a word, the more people wrote it.", "Only words that two or more people wrote are shown."]);
  assert.deepEqual(how({ of: ["s2"], kind: "bar" }), ["割合は、その言葉を書いた人の割合です。", "2人以上が書いた言葉だけを示しています。"]);
  assert.deepEqual(said({ of: ["s1"] }, "ja", { form, rows }), ["回答者3人のうち、最も多くの人が書いた言葉は「水」（2人、67%）です。次に多いのは「雨」（1人、33%）です。"]);
  // Nothing that two people wrote; nothing at all (特になし)
  assert.deepEqual([how({ of: ["s1"], rare: "off" }, "ja", rows.slice(1)), how({ of: ["s1"] }, "ja", [{ answers: { s1: "特になし" } }])], [T.ja("svf.none.words"), T.ja("svf.none.noWord")]);
});

test("a test, when it is asked for, comes with the difference and its interval, and is not said twice", () => {
  const two = said({ of: ["q3"], by: "q1", kind: "mean", test: true });
  assert.deepEqual(two.slice(1), ["平均の差（ない − ある）は −1.00（95%信頼区間 −2.26〜0.26）です。Welch の t 検定の結果は、t(6.0) = −1.94、p = .101、d = −1.32 でした。"]);
  assert.equal(said({ of: ["q3", "q4"], test: true })[2], "変化の平均は 0.90（95%信頼区間 0.11〜1.69）です。対応のある t 検定の結果は、t(9) = 2.59、p = .029、dz = 0.82 でした。");
  assert.equal(said({ of: ["q2"], by: "q1", test: true }, "en")[2], "Chi-squared test: χ²(3) = 4.14, p = .247, Cramér's V = 0.68. Many combinations have few people, so p is only a rough guide.");
  assert.match(said({ of: ["q3", "q7"], test: true })[1], /^無相関検定の結果は、t\(7\) = 2\.17、p = \.067 でした。Spearman の順位相関係数は ρ = 0\.81 です。$/);
  const { R, def, t } = make({ of: ["q3"], by: "q1", kind: "mean", test: true });
  assert.ok(howText(R, def, t).includes("授業の回答は無作為に選んだ標本ではないため、検定の結果は目安としてください。"));
  // Means that lie closer than they look when rounded: 3.88 and 3.81 differ by 0.06, and so says the test
  const rows = [...Array(8).fill([5, "o0"]), ...Array(8).fill([4, "o0"]), ...Array(15).fill([4, "o1"]), [5, "o1"]].map(([q3, q1], i) => ({ no: i + 1, answers: { q3: i === 0 ? 3 : q3, q1 } }));
  const close = said({ of: ["q3"], by: "q1", kind: "mean", test: true }, "ja", { rows });
  assert.ok(close.length === 2 && !close.some(s => s.startsWith("差は")), close.join(" / "));
});

test("whose answers they are stands under the title: the groups, the condition, and what was left out", () => {
  assert.equal(under({ of: ["q3"], by: "q1" }), "「楽器を習った経験はありますか。」の回答別　回答者 9人");
  assert.equal(under({ of: ["q2"], where: [{ v: "q1", in: ["o0"] }] }), "対象：「楽器を習った経験はありますか。」に「ある」と答えた人　回答者 4人");
  assert.equal(under({ of: ["q2"], hide: ["q2=o1", "q2=~"] }), "「変調雑音」・「その他」を除く　回答者 8人");
  assert.equal(under({ of: ["q2"], hide: ["q2=o1"] }, "en"), "without “変調雑音” · 9 respondents");
  assert.equal(under({ of: ["q5"], hide: ["q5=o1"] }), "回答者 9人", "a tick that is not shown leaves nobody out");
  const { R, def, t } = make({ of: ["q3"], by: "q1", title: "楽器の経験と理解度" });
  assert.equal(titleOf(R, def, t), "楽器の経験と理解度");
  assert.deepEqual(textOf(R, { ...def, note: "1行目\n\n2行目" }, t), ["1行目", "2行目"], "the teacher's own words");
});

test("why there is no figure yet", () => {
  const none = (raw, rows) => { const { R, def, t } = make(raw, "ja", { rows }); assert.equal(R.people, 0); return figWords(R, def, t).none; };
  assert.equal(none({ of: [] }), "図にする設問を選んでください。");
  assert.equal(none({ of: ["q1"] }, []), "回答が届くと、ここに図が表示されます。");
  assert.equal(none({ of: ["q1"] }, ROWS.slice(9)), "この設問への回答はまだありません。");
  assert.equal(none({ of: ["q9"] }, ROWS.slice(0, 1)), "2人以上が書いた言葉は、まだありません。");
  assert.equal(none({ of: ["q5"], hide: ["q5=o0", "q5=o1", "q5=o2"] }), "すべての項目が非表示になっています。");
  assert.equal(none({ of: ["q1"], hide: ["q1=o0", "q1=o1"] }), "すべての項目が非表示になっています。");
  assert.equal(none({ of: ["q1"], where: [{ v: "q7", lo: 20, hi: null }] }), "この条件にあてはまる回答はありません。");
  assert.equal(none({ of: ["q1", "q7"] }), "この組み合わせで作れる図はありません。設問を減らすか、同じ形式の設問を選んでください。");
});

test("values as they are read", () => {
  assert.deepEqual([valueText(23 * 60 + 30, "clock"), valueText(25 * 60 + 5, "clock"), valueText(65, "time"), valueText(-5, "time"), valueText(2.5), valueText(-1.25, "", 2), valueText(null)], ["23:30", "1:05", "1:05", "−0:05", "2.5", "−1.25", "—"]);
});

test("what is picked out keeps its colour: an answer, a group or a question, each among its own", () => {
  const { chartBg, cats, muted, ink, grid, dot, line } = LIGHT, plainInk = [chartBg, muted, ink, grid, dot, line, "none"];
  const fills = raw => { const { R, def, t } = make(raw, "ja", raw.of[0] === "k1" ? { form: QUIZ, rows: QUIZ_ROWS } : {}); return [...new Set([...figSvg(R, def, { words: figWords(R, def, t) }).matchAll(/<(?:path|rect|circle)[^>]*? fill="([^"]+)"([^>]*)/g)].map(m => m[1] + (/fill-opacity="\.3"/.test(m[2]) ? " faint" : "")))].filter(f => !plainInk.includes(f.replace(" faint", ""))); };
  assert.deepEqual(fills({ of: ["q2"] }), [cats[0]]);
  assert.deepEqual(fills({ of: ["k1"], mark: ["k1=o0"] }), [cats[0], "#C3CCD8"], "the right answer of a quiz, the others grey");
  assert.deepEqual(fills({ of: ["q5"], by: "q1", mark: ["q5=o1"] }).sort(), [cats[0], cats[0] + " faint", cats[1], cats[1] + " faint"].sort(), "the groups keep their colours, fainter in the other answers");
  assert.deepEqual(fills({ of: ["q5"], by: "q1", mark: ["q1=o0"] }).sort(), [cats[0], "#C3CCD8"].sort(), "one group");
  assert.deepEqual(fills({ of: ["q2"], mark: ["q5=o1"] }), [cats[0]], "a mark on something that is not in the figure changes nothing");
  // … and says so where it is the right answer
  const how = raw => { const { R, def, t } = make(raw, "ja", { form: QUIZ, rows: QUIZ_ROWS }); return howText(R, def, t); };
  assert.deepEqual([how({ of: ["k1"], mark: ["k1=o0"] }), how({ of: ["k1"], mark: ["k1=o1"] }), how({ of: ["k1"] })], [["色のついた回答が正解です。"], [], []]);
});

test("the table and the CSV hold the numbers behind the figure", () => {
  const read = raw => { const { R, def, t } = make(raw); return { ...tableOf(R, def, t), csv: csvLines(R, def, t, { title: titleOf(R, def, t), about: [["アンケート", "第13回 ふりかえり"]], text: textOf(R, def, t) }) }; };
  const mean = read({ of: ["q3"], by: "q1", kind: "mean" });
  assert.deepEqual([mean.head, ...mean.rows], [["グループ", "平均", "SD", "中央値", "四分位範囲", "最小〜最大", "人数"], ["ある", "3.00", "0.82", "3", "2.75–3.25", "2–4", "4"], ["ない", "2.00", "0.71", "2", "2–2", "1–3", "5"]]);
  assert.deepEqual(mean.csv.slice(0, 2), [["授業の前の理解度"], ["アンケート", "第13回 ふりかえり"]]);
  const at = mean.csv.findIndex(l => l[0] === "番号");
  assert.deepEqual([mean.csv[at], mean.csv[at + 1], mean.csv.length - at - 1], [["番号", "グループ", "授業の前の理解度"], [1, "ある", 2], 9], "one line for each respondent");
  const share = read({ of: ["q2"], share: true });
  assert.deepEqual([share.head, share.rows[2]], [["回答", "割合", "95%信頼区間", "人数"], ["残響", "50.0%", "23.7–76.3%", "5"]]);
  const head = share.csv.find(l => l[0] === "項目");
  assert.deepEqual([head.length, new Set(head).size], [7, 7], "every column has its own heading");
  assert.ok(read({ of: ["q8"] }).csv.some(l => /^時刻は、0時からの分/.test(l[0])), "times are written as minutes, and it says so");
  assert.ok(!mean.csv.some(l => /0時からの分/.test(l[0])));
});

// Every kind there is, with what it can be made of
const ALL = [
  { of: ["q1"] }, { of: ["q2"], kind: "column" }, { of: ["q2"], kind: "donut" }, { of: ["q2"], kind: "stack" }, { of: ["q2"], by: "q1", kind: "bar", share: true, line: 50 }, { of: ["q2"], by: "q1", kind: "column", unit: "n" }, { of: ["q2"], by: "q1", test: true }, { of: ["q2"], by: "q1", kind: "heat" },
  { of: ["q3"] }, { of: ["q3"], by: "q1", kind: "likert" }, { of: ["q3"], by: "q1", kind: "dots" }, { of: ["q3"], by: "q1", kind: "box", dots: "on" }, { of: ["q3"], by: "q1", kind: "violin" }, { of: ["q3"], by: "q1", kind: "mean", err: "ci", shape: "bar", join: true, line: 3, test: true }, { of: ["q3"], by: "q6.r1", cut: "third", kind: "mean" },
  { of: ["q3", "q4"], test: true }, { of: ["q3", "q4"], by: "q1", kind: "pair", stat: "med" }, { of: ["q3", "q4"], by: "q1", kind: "mean" }, { of: ["q5"] }, { of: ["q5"], by: "q1", mark: ["q5=o1"] }, { of: ["q6"] }, { of: ["q6"], kind: "stack", sort: "desc" }, { of: ["q6"], kind: "heat", color: "mono" }, { of: ["q6"], kind: "mean", flip: "h" },
  { of: ["q7"] }, { of: ["q7"], by: "q1", kind: "hist", bins: 1 }, { of: ["q7"], by: "q2", kind: "box" }, { of: ["q8"] }, { of: ["q8"], by: "q1", kind: "violin", flip: "v" }, { of: ["q9"] }, { of: ["q9"], kind: "cloud" }, { of: ["q3", "q7"] }, { of: ["q3", "q7"], by: "q1", test: true }, { of: ["q3", "q4", "q7"] }, { of: ["q4"], by: "q5", kind: "mean" },
];

test("every kind of figure can be drawn, in both languages, light and dark, small and large, and says nothing odd", () => {
  const kinds = new Set();
  const look = (raw, lang, more, name) => {
    const { R, def, t } = make(raw, lang, more), words = figWords(R, def, t);
    kinds.add(R.kind);
    const texts = [titleOf(R, def, t), ...words.sub, words.note, ...resultText(R, def, t), ...howText(R, def, t), ...tableOf(R, def, t).head, ...tableOf(R, def, t).rows.flat().map(x => (typeof x === "object" ? x.text + x.note : x)), ...csvLines(R, def, t, { title: "x" }).flat()];
    for (const s of texts) assert.doesNotMatch(String(s), ODD, `${name}: ${s}`);
    for (const [pal, width, x] of [[LIGHT, 720, {}], [DARK, 340, {}], [LIGHT, 104, { small: true }], [DARK, 720, { aspect: 0.5 }]]) {
      const svg = figSvg(R, def, { width, pal, words, ...x });
      wellFormed(svg);
      assert.doesNotMatch(svg, ODD, name);
      const [w, h] = svg.match(/^<svg viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
      assert.ok(w > 0 && h > 0 && h < 6000, `${name}: ${w} × ${h}`);
      if (x.small && R.kind !== "cloud") assert.doesNotMatch(svg, /<text/, "a small picture has no words");
      // Nothing lies outside the sheet
      for (const m of svg.matchAll(/<(?:rect|circle|line|text)[^>]* (?:x|cx|x1)="(-?[\d.]+)"[^>]* (?:y|cy|y1)="(-?[\d.]+)"/g)) assert.ok(Number(m[1]) >= -1 && Number(m[1]) <= w + 1 && Number(m[2]) >= -1 && Number(m[2]) <= h + 1, `${name}, ${width}: ${m[0]} in ${w} × ${h}`);
    }
    const report = figReport(R, def, t, { eyebrow: "聴覚心理学", sub: ["2027年1月8日"] });
    wellFormed(report);
    assert.doesNotMatch(report, ODD, name);
  };
  for (const lang of ["ja", "en"]) {
    for (const raw of ALL) look(raw, lang, {}, JSON.stringify(raw));
    for (const raw of [{ of: ["$score"] }, { of: ["$right"] }]) look(raw, lang, { form: QUIZ, rows: QUIZ_ROWS }, JSON.stringify(raw));
    for (const raw of [{}, { flip: "v" }, { share: true, sort: "asc" }, { unit: "n", line: 6 }]) for (const form of [PITCH.NAMED, PITCH.QUIZ]) look({ of: ["g1"], kind: "rate", ...raw }, lang, { form, rows: PITCH.ROWS }, `rate ${JSON.stringify(raw)}`);
    for (const raw of suggestions(FORM, { rows: ROWS, lang, words: sourceWords(T[lang]) })) look({ ...raw, size: "xl", ratio: "16:9" }, lang, {}, JSON.stringify(raw) + " xl");
    // One person, and nobody
    for (const raw of ALL) for (const rows of [ROWS.slice(0, 1), []]) look(raw, lang, { rows }, `${JSON.stringify(raw)} with ${rows.length}`);
  }
  for (const k of KINDS) assert.ok(kinds.has(k), k);
});

test("made-up numbers are marked in the figure itself, also without its title; the large one fills the window", () => {
  const { R, def, t } = make({ of: ["q3"], by: "q1", parts: { title: false } }), words = { ...figWords(R, def, t), made: "見本の数値" };
  assert.match(figSvg(R, def, { words }), /見本の数値/);
  assert.doesNotMatch(figSvg(R, def, { words: { ...words, made: "" } }), /見本の数値/);
  for (const aspect of [0.4, 0.6, 1.2]) {
    const [w, h] = figSvg(R, def, { width: 800, words, aspect }).match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
    assert.ok(Math.abs(h / w - aspect) < 0.02, `${h / w} is ${aspect}`);
  }
});

test("what teachers and students wrote is only text: in the picture, and in the names that the mouse shows", () => {
  const nasty = '"><script>alert(1)</script>&\'<img src=x onerror=alert(1)>';
  const form = cleanForm({ title: nasty, quiz: { on: false }, items: [
    { id: "a", type: "radio", title: nasty, vis: "teacher", options: [...opt(nasty, "b"), { id: "x", label: "c" }], other: true },
    { id: "b", type: "scale", title: "b" + nasty, vis: "teacher", lo: 1, hi: 5, loLabel: nasty, hiLabel: nasty },
    { id: "c", type: "paragraph", title: "c", vis: "teacher" },
  ] });
  const rows = Array.from({ length: 6 }, (_, i) => ({ no: i + 1, answers: { a: ["o0", "o1", "~" + nasty][i % 3], b: 1 + (i % 5), c: "<script>alert(2)</script> ロンドン橋" } }));
  for (const raw of [{ of: ["a"] }, { of: ["a"], kind: "donut" }, { of: ["b"], by: "a", kind: "mean" }, { of: ["c"], kind: "cloud" }, { of: ["b"], by: "a", kind: "box", title: nasty, xName: nasty, yName: nasty, names: { "a=o1": nasty } }]) {
    const { R, def, t } = make(raw, "ja", { form, rows }), words = figWords(R, def, t);
    for (const svg of [figSvg(R, def, { words }), figReport(R, def, t, { eyebrow: nasty, sub: [nasty] })]) {
      assert.doesNotMatch(svg, /<script|<img|onerror="/);
      wellFormed(svg);
    }
  }
});

// ---------------------------------------------------------------- after class: what was played, who was right

const sound = (raw, lang = "ja") => make(raw, lang, { form: SOUND.FORM, rows: SOUND.ROWS });

test("what was played, in words: alone for one question, with its name where there are several questions or rows", () => {
  const said1 = (raw, lang) => { const { R, def, t } = sound(raw, lang); return playedText(SOUND.FORM, R, def, t); };
  assert.deepEqual(said1({ of: ["e1"], stimulus: SOUND.PLAYED }), ["水を注ぐ音"]);
  assert.deepEqual(said1({ of: ["e1"] }), []);
  assert.deepEqual(said1({ of: ["e2", "e1"], stimulus: SOUND.PLAYED, names: { e1: "1番" } }), ["① 2番：缶を開ける音", "1番：水を注ぐ音"]);
  assert.deepEqual(said1({ of: ["g1"], stimulus: { g1: "純音", "g1.r1": "雑音に重ねた純音" } }), ["純音", "雑音あり・途切れあり：雑音に重ねた純音"]);
  assert.deepEqual(said1({ of: ["g1"], stimulus: { "g1.r1": "a tone in noise" } }, "en"), ["雑音あり・途切れあり: a tone in noise"]);
});

test("the result in a few words: how many were right, where that is known; else the usual sentences, or the teacher's", () => {
  const short = (raw, lang) => { const { R, def, t } = sound(raw, lang); return shortText(R, def, t); };
  assert.deepEqual(short({ of: ["e1"], mark: ["e1=o7"], right: true }), ["24人中23人が正解"]);
  assert.deepEqual(short({ of: ["e1"], mark: ["e1=o7"], right: true }, "en"), ["23 of 24 chose the right answer"]);
  assert.deepEqual(short({ of: ["e6"], mark: ["e6=o0", "e6=o3"], right: true }), ["24人中14人が正解"], "two that count as right");
  const usual = sound({ of: ["e1"], mark: ["e1=o7"] });
  assert.deepEqual(short({ of: ["e1"], mark: ["e1=o7"] }), textOf(usual.R, usual.def, usual.t), "a mark alone does not say that it is right");
  assert.deepEqual(short({ of: ["e1"], mark: ["e1=o7"], right: true, note: "ほぼ全員が\n正解しました。" }), ["ほぼ全員が", "正解しました。"]);
  const { R, def, t } = make({ of: ["k1"], mark: ["k1=o0"] }, "ja", { form: QUIZ, rows: QUIZ_ROWS });
  assert.deepEqual(shortText(R, def, t), ["4人中3人が正解"], "a quiz knows it by itself");
  // The usual sentences name the right answer as well, and how to read the colour
  const marked = sound({ of: ["e5"], mark: ["e5=o2"], right: true });
  assert.ok(resultText(marked.R, marked.def, marked.t).join("").includes("正解は「教会の鐘」です。"));
  assert.ok(howText(marked.R, marked.def, marked.t).includes("色のついた回答が正解です。"));
  assert.ok(!howText(usual.R, usual.def, usual.t).includes("色のついた回答が正解です。"));
});

test("a picture of one figure carries what was played under it, unless the teacher takes it out", () => {
  const { R, def, t } = sound({ of: ["e5"], mark: ["e5=o2"], right: true, stimulus: SOUND.PLAYED }), played = playedText(SOUND.FORM, R, def, t), words = { ...figWords(R, def, t), played };
  const svg = figSvg(R, def, { words, width: 640 }), bare = figSvg(R, def, { words: figWords(R, def, t), width: 640 }), tall = s => Number(s.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)[1]);
  wellFormed(svg);
  assert.ok(svg.includes("教会の鐘（雑音駆動音声、8チャンネル）") && svg.includes("<ellipse"));
  assert.ok(tall(svg) > tall(bare) + 20 && !bare.includes("雑音駆動"), "on the page it stands beside the picture");
  assert.equal(figSvg(R, { ...def, parts: { ...def.parts, stimulus: false } }, { words, width: 640 }), bare);
  // Between the figure and how to read it
  const y = s => Number(svg.match(new RegExp(`y="([\\d.]+)"[^>]*>${s}`))[1]);
  assert.ok(y("教会の鐘（雑音") < y("色のついた回答が") && y("教会の鐘（雑音") > 200);
  const report = figReport(R, def, t, { form: SOUND.FORM });
  wellFormed(report);
  assert.ok(report.includes("教会の鐘（雑音駆動音声"));
  assert.ok(!figReport(R, { ...def, parts: { ...def.parts, stimulus: false } }, t, { form: SOUND.FORM }).includes("教会の鐘（雑音駆動音声"));
});

/** The bars of a figure that lie: { x, y, w } */
const lying = svg => [...svg.matchAll(/<path d="M(-?[\d.]+) (-?[\d.]+)h(-?[\d.]+)q([\d.]+) 0/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]) + Number(m[4]) }));

test("the number beside a bar of 100% is not cut off", () => {
  const { R, def, t } = sound({ of: ["e3"] });
  for (const width of [316, 444, 720]) {
    const svg = figSvg(R, def, { width, words: figWords(R, def, t) }), W = Number(svg.match(/viewBox="0 0 ([\d.]+)/)[1]), m = svg.match(/<text x="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*font-weight="700"[^>]*>100%</);
    // Measured in a browser: 41 px for letters of 13 px in bold
    assert.ok(Number(m[1]) + 3.15 * Number(m[2]) <= W, `${width}: from ${m[1]} in ${W}`);
  }
});

test("the small picture to choose from shows the answers that were given, not only the first ones", () => {
  const { R, def, t } = sound({ of: ["e1"] }), small = kind => figSvg(R, { ...def, kind }, { width: 104, small: true, words: figWords(R, def, t) });
  const bars = lying(small("bar")).filter(b => b.w > 1);
  assert.equal(bars.length, 2, "23 people chose the eighth answer and one the ninth");
  assert.ok(Math.max(...bars.map(b => b.w)) > 80);
  // A table whose cells are darker: among nine of ten answers, those that were given
  const many = cleanForm({ title: "T", quiz: { on: false }, items: [{ id: "m", type: "grid", title: "m", rows: [{ id: "a", label: "A" }, { id: "b", label: "B" }], cols: opt(..."abcdefghij") }] }), given = [{ no: 1, answers: { m: { a: "o9", b: "o9" } } }];
  const heat = make({ of: ["m"], kind: "heat" }, "ja", { form: many, rows: given }), last = heat.R.cats.length - 1;
  assert.equal(last, 9);
  const pic = figSvg(heat.R, heat.def, { width: 104, small: true, words: figWords(heat.R, heat.def, heat.t) }), cells = [...pic.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" fill="([^"]+)" rx="3"/g)].map(m => m[1]);
  assert.equal(cells.length, 18);
  assert.ok(new Set(cells).size > 1, "not all of them empty");
  // In their order, and as many as before where there are only a few
  const few = sound({ of: ["a1"] });
  assert.equal(lying(figSvg(few.R, few.def, { width: 104, small: true, words: figWords(few.R, few.def, few.t) })).length, 3);
});

test("room for what is told later: with the lines under the plot or without them, the bars stand in the same places", () => {
  const size = svg => svg.match(/viewBox="([^"]+)"/)[1];
  for (const wide of [0, 9 / 16]) {
    const { R, def, t } = sound({ of: ["e1"], mark: ["e1=o7"], right: true, stimulus: { e1: "水を注ぐ音" } }), told = { ...figWords(R, def, t), played: playedText(SOUND.FORM, R, def, t) };
    const { R: R0, def: def0 } = sound({ of: ["e1"] }), quiet = figWords(R0, def0, t), foot = footHeight(R, def, { width: 780, words: told });
    assert.ok(foot > footHeight(R0, def0, { width: 780, words: quiet }));
    const a = figSvg(R, def, { width: 780, aspect: wide, words: told, foot }), b = figSvg(R0, def0, { width: 780, aspect: wide, words: quiet, foot });
    assert.equal(size(a), size(b));
    assert.equal(lying(a).length, 2);
    assert.deepEqual(lying(a), lying(b));
    assert.ok(a.includes("水を注ぐ音") && !b.includes("水を注ぐ音"));
    assert.equal(a, figSvg(R, def, { width: 780, aspect: wide, words: told }), "its own lines have their room anyway");
  }
});

test("on a narrow sheet the lines of the axis do not run through the names above the bars", () => {
  const { R, def, t } = sound({ of: ["e1"] }), names = [...figSvg(R, def, { width: 300, words: figWords(R, def, t) }).matchAll(/<text [^>]*>([^<]+)<\/text>/g)].filter(m => SOUND.NAMES.includes(m[1]));
  assert.equal(names.length, SOUND.NAMES.length);
  for (const m of names) assert.match(m[0], /text-anchor="start".* paint-order="stroke" stroke="#/);
});

test("bars that stand side by side share their ends: equal shares are equally long", () => {
  const w = (id, same) => { const { R, def, t } = sound({ of: [id] }); return lying(figSvg(R, def, { width: 316, words: figWords(R, def, t), same })); };
  const same = { top: 100, names: widthOf("ガラスが割れる", 13), values: widthOf("100%", 13) }, long = l => Math.max(...l.map(b => b.w));
  const [a, b] = [w("e3", same), w("e6", same)];
  assert.equal(a[0].x, b[0].x);
  assert.ok(Math.abs(long(b) / long(a) - 0.5) < 0.01, "50% is half of 100%");
  assert.ok(long(w("e6", {})) > long(b) * 1.5, "alone, a figure uses its whole width");
});

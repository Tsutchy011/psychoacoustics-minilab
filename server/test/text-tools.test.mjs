// Tests for the free-text tools of the teacher's survey results (js/survey/text-tools.js).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normText, groupSame, groupSimilar, similarity, wordsOf, keywords, splitKeywords, categorize,
} from "../../js/survey/text-tools.js";

test("normText: width, case, kana, punctuation and spaces do not matter", () => {
  assert.equal(normText("ＡＢＣ、カタカナ　です！ ﾃｽﾄ"), "abcかたかなですてすと");
  assert.equal(normText("楽しかった。"), normText(" 楽しかった "));
  assert.equal(normText("タノシカッタ"), normText("たのしかった"));
  assert.equal(normText("「音」が・大きい…"), "音が大きい");
  assert.equal(normText("Hello,  World!"), "helloworld");
  assert.equal(normText(null), "");
  assert.equal(normText(12), "12");
});

test("groupSame: the same answers counted together, most frequent first", () => {
  const texts = ["楽しかった", "楽しかった。", "たのしかった", "タノシカッタ", "難しい", "楽しかった"];
  const g = groupSame(texts);
  assert.deepEqual(g, [
    { text: "楽しかった", n: 3, idx: [0, 1, 5] },
    { text: "たのしかった", n: 2, idx: [2, 3] },
    { text: "難しい", n: 1, idx: [4] },
  ]);
  // the form shown is the one written most often
  assert.equal(groupSame(["OK!", "ok", "ok", "OK!", "Ok"])[0].text, "OK!");
  assert.deepEqual(groupSame([]), []);
  // every answer is in exactly one group
  const all = groupSame(texts).flatMap(x => x.idx).sort();
  assert.deepEqual(all, [0, 1, 2, 3, 4, 5]);
});

test("groupSimilar: similar answers in groups (character bigrams)", () => {
  const texts = ["音が大きかった", "音が大きかったです", "大きい音がこわい", "高い音が聞こえにくい", "高い音が聞こえにくかった", "楽しかった"];
  const g = groupSimilar(texts, { threshold: 0.4 });
  assert.deepEqual(g.map(x => [x.rep, x.n, x.idx]), [
    ["音が大きかった", 2, [0, 1]],
    ["高い音が聞こえにくい", 2, [3, 4]],
    ["大きい音がこわい", 1, [2]],
    ["楽しかった", 1, [5]],
  ]);
  // a strict threshold keeps them apart; identical answers always stay together
  const strict = groupSimilar(["音が大きかった", "音が大きかったです", "音が大きかった。"], { threshold: 0.99 });
  assert.deepEqual(strict.map(x => x.n), [2, 1]);
  // a loose one puts everything that shares enough together
  assert.equal(groupSimilar(["abcd", "abce", "abcf"], { threshold: 0.3 }).length, 1);
  assert.equal(similarity("同じ", "同じ"), 1);
  assert.equal(similarity("あい", "うえ"), 0);
  assert.equal(similarity("", ""), 1);
  const every = groupSimilar(texts, { threshold: 0.2 }).flatMap(x => x.idx).sort();
  assert.deepEqual(every, [0, 1, 2, 3, 4, 5]);
});

// The word breaker comes with the ICU data of the browser (or of Node), which may change a little between
// versions; so with Intl.Segmenter these tests ask for the words that matter, not for an exact list.
function hasWords(text, want, lang = "ja") {
  const got = wordsOf(text, lang);
  for (const w of want) assert.ok(got.includes(w), `${text}: "${w}" not in ${JSON.stringify(got)}`);
  assert.ok(!got.some(w => /^[\p{sc=Hiragana}]{1,2}$/u.test(w)), `${text}: a particle in ${JSON.stringify(got)}`);
  return got;
}

test("wordsOf: nouns, katakana words and adjectives; particles and common words left out", () => {
  hasWords("音が大きかった", ["音", "大きい"]);
  hasWords("ラウドネスとピッチの違いが難しい", ["ラウドネス", "ピッチ", "違い", "難しい"]);
  hasWords("イヤホンの音量が小さくて聞き取りにくかった", ["イヤホン", "音量", "小さい"]);
  hasWords("音の大きさの違いが面白かった", ["音", "大きさ", "違い", "面白い"]);
  hasWords("音の大きさは周波数によって変わる", ["音", "大きさ", "周波数"]);
  hasWords("1kHzの純音と2AFCの違い", ["1khz", "2afc", "違い"]);
  assert.deepEqual(wordsOf("分かった"), []);
  assert.deepEqual(wordsOf("もう一度やってみたい"), []);
  assert.deepEqual(wordsOf("It was hard to hear the high tones.", "en"), ["hard", "hear", "high", "tones"]);
  assert.deepEqual(wordsOf("The loudness doubled, it's about 10 dB.", "en"), ["loudness", "doubled", "db"]);
  // each word once per answer
  assert.deepEqual(wordsOf("音、音、音"), ["音"]);
  // without Intl.Segmenter: runs of kanji (with an adjective's okurigana), katakana and letters
  const plainRuns = { segmenter: false };
  assert.deepEqual(wordsOf("周波数弁別閾の実験が面白かった！", "ja", plainRuns), ["周波数弁別閾", "実験", "面白い"]);
  assert.deepEqual(wordsOf("マスキングとITD、音が大きかった", "ja", plainRuns), ["マスキング", "itd", "音", "大きい"]);
});

test("keywords: how many answers use each word, most first", () => {
  const texts = ["音が大きかった", "大きい音がこわい", "高い音が聞こえにくい", "ＩＴＤとILDの違い", "ITDが分かった", "楽しかった"];
  // exact counts without the word breaker
  const k = keywords(texts, "ja", { top: 3, segmenter: false });
  assert.deepEqual(k, [{ w: "音", n: 3 }, { w: "ITD", n: 2 }, { w: "大きい", n: 1 }]);
  assert.equal(keywords(texts, "ja", { top: 100, segmenter: false }).length, 9);   // 音 ITD 大きい 大 高 聞 ILD 違 楽しい
  // with it: the same leaders
  const s = keywords(texts, "ja", { top: 100 });
  assert.deepEqual(s[0], { w: "音", n: 3 });
  assert.ok(s.some(x => x.w === "ITD" && x.n === 2), JSON.stringify(s));
  assert.deepEqual(keywords([], "ja"), []);
  assert.deepEqual(keywords(["。。。", "です"], "ja"), []);
  // the word as shown matches wordsOf() in lower case (for filtering the list)
  for (const { w } of s) assert.ok(texts.some(x => wordsOf(x).includes(w.toLowerCase())), w);
});

test("categorize: the teacher's categories by keyword", () => {
  assert.deepEqual(splitKeywords("大きい、うるさい, loud  音量／ボリューム"), ["大きい", "うるさい", "loud", "音量", "ボリューム"]);
  assert.deepEqual(splitKeywords(""), []);
  const cats = [{ name: "大きさ", kw: "大き, うるさい" }, { name: "高さ", kw: ["高い", "高さ", "ピッチ"] }];
  const texts = ["音が大きかった", "高い音が聞こえにくい", "楽しかった", "ウルサイ", "大きくて高い、ピッチも", "ぴっち"];
  // "大きくて高い、ピッチも": two keywords of 高さ against one of 大きさ; katakana and hiragana match each other
  assert.deepEqual(categorize(texts, cats), [0, 1, -1, 0, 1, 1]);
  // a tie goes to the first category; no keywords, no answers
  assert.deepEqual(categorize(["大きくて高い"], [{ name: "a", kw: "大き" }, { name: "b", kw: "高い" }]), [0]);
  assert.deepEqual(categorize(["何か"], [{ name: "空", kw: "" }]), [-1]);
  assert.deepEqual(categorize(["x"], []), [-1]);
});

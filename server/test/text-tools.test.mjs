// Tests for the free-text tools of the teacher's survey results (js/survey/text-tools.js).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normText, groupSame, groupSimilar, similarity, wordsOf, keywords, splitKeywords, categorize, counting, wordKey, among,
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

test("a short answer without any of these words is one as it stands: kana that browsers cut up, one sign, a common word", () => {
  const short = { short: true }, one = (s, want, lang = "ja") => { for (const segmenter of [true, false]) assert.deepEqual(wordsOf(s, lang, { short: true, segmenter }), want, `${s} (${segmenter})`); };
  for (const s of ["じかん", "かね", "あしおと", "みずのおと", "が", "前", "右", "わからない", "いいえ", "なし", "3番", "8"]) one(s, [s]);
  one("「じかん」。", ["じかん"]);
  one("A", ["a"], "en");
  one("No.", ["no"], "en");
  assert.deepEqual(keywords(["じかん", "みかん", "じかん。", "みかん", "ミカン", "みかん"], "ja", short).slice(0, 2), [{ w: "みかん", n: 3 }, { w: "じかん", n: 2 }]);
  // Several of them in one answer
  for (const s of ["みかん、じかん", "みかん　じかん", "「みかん」と「じかん」", "みかん（じかん）", "みかん・じかん。"]) assert.deepEqual(wordsOf(s, "ja", short), ["みかん", "じかん"], s);
  one("A, C", ["a", "c"], "en");
  one("よく わからない", ["わからない"]);
  // Not where a word counts already, not a sentence, not that there is nothing more to say; and not where sentences are asked for
  assert.deepEqual(wordsOf("時計の音", "ja", short), wordsOf("時計の音"));
  assert.deepEqual(wordsOf("雑音があって、よくわからないです", "ja", short), ["雑音"]);
  for (const s of ["", "。。。", "1234567890123"]) assert.deepEqual(wordsOf(s, "ja", short), [], s);
  for (const s of ["とくになし", "特になし。", "とくにありません。", "特にございません", "何もないです", "何もなかったです。"]) for (const opts of [{}, short]) assert.deepEqual(wordsOf(s, "ja", opts), [], s);
  for (const s of ["かね", "前", "が", "なし", "8"]) assert.deepEqual(wordsOf(s), [], s);
});

test("no pieces of words: polite endings, adjectives in kana, a verb of two", () => {
  const all = (s, want) => assert.deepEqual(wordsOf(s).sort(), want.sort(), s);
  all("違いがありました。", ["違い"]);
  all("とくに違いはありませんでした。", ["違い"]);
  all("知りませんでした", ["知り"]);
  all("話がおもしろかったです。", ["話", "おもしろい"]);
  all("雑音があるとむずかしかった", ["雑音", "むずかしい"]);
  all("たのしくて、おもしろい", ["たのしい", "おもしろい"]);
  all("わかりやすかったです", ["わかりやすい"]);
  all("雑音で聞き取れなかった", ["雑音", "聞き取れない"]);
  all("音が途切れても、つながって聞こえた", ["音", "途切れ", "聞こえ"]);
  all("脳が補っていると知って驚いた", ["脳", "補う", "知る", "驚いた"]);
  all("音って不思議", ["音", "不思議"]);
  all("雑音のほうが、何を言っているか分からない", ["雑音", "言う"]);
  all("音だけだと、声などが聞こえた", ["音", "声", "聞こえ"]);
  assert.deepEqual(keywords(["おもしろかったです", "おもしろい！", "とてもおもしろくて"])[0], { w: "おもしろい", n: 3 });
});

test("何の音？ — what a short answer comes to: without 音, verbs in one form, hiragana and katakana together", () => {
  const how = counting(true), is = (s, want, lang = "ja") => assert.deepEqual(wordsOf(s, lang, how).sort(), want.map(w => wordKey(w, how)).sort(), s);
  for (const s of ["水", "水の音", "水だと思います", "水の音に聞こえた", "「水」の音。"]) is(s, ["水"]);
  is("音", ["音"]);                                          // where nothing else is said, it stays
  is("sound of water", ["water"], "en");
  is("It sounds like rain", ["rain"], "en");
  for (const s of ["ガラスが割れた音", "ガラスの割れる音", "ガラスが割れている"]) is(s, ["ガラス", "割れる"]);
  const verbs = { "注いだ": "注ぐ", "飛んだ": "飛ぶ", "楽しんで": "楽しむ", "歩いている": "歩く", "閉めた": "閉める", "閉まった": "閉まる", "洗っている": "洗う", "流して": "流す", "見た": "見る", "似ていた": "似る", "上がりました": "上がる", "電話した": "電話", "多かった": "多い" };
  for (const [s, want] of Object.entries(verbs)) is(s, [want]);
  for (const s of ["全て", "皆さん", "右", "3番", "じかん"]) is(s, [s]);
  // Those who could not tell are one word, however they say it
  for (const s of ["分かりません", "わからなかったです。", "よく分からない"]) is(s, ["わからない"]);
  for (const s of ["I don't know", "No idea.", "not sure"]) is(s, ["not sure"], "en");
  // Counted together, and shown as most people wrote it
  const list = ["にわとり", "ニワトリ", "ニワトリの声", "ガラスが割れた音", "お皿の割れる音", "割れた"], ws = keywords(list, "ja", how);
  assert.deepEqual(ws.map(x => [x.w, x.n]), [["ニワトリ", 3], ["割れる", 3], ["声", 1], ["ガラス", 1], ["皿", 1]]);
  for (const x of ws) assert.equal(list.filter(s => wordsOf(s, "ja", how).includes(x.k)).length, x.n, x.w);
  // A word that the teacher took out, in any of its forms (also as an earlier version kept it)
  for (const [out, left] of [[["ニワトリ"], 4], [["にわとり"], 4], [["割れ"], 4], [["割れる", "皿"], 3], [["割"], 5], [[], 5]]) assert.equal(ws.filter(x => !among(out)(x)).length, left, out.join());
});

test("sentences: verbs have one form, too; everything else is counted as it was", () => {
  const how = counting(false);
  assert.deepEqual(wordsOf("水を注いだ音が聞こえた", "ja", how), ["水", "注ぐ", "音", "聞こえる"]);
  assert.deepEqual(wordsOf("にわとりとニワトリ", "ja", how), ["にわとり", "ニワトリ"]);
  assert.deepEqual(wordsOf("分かりません", "ja", how), []);
  assert.deepEqual(keywords(["音が割れた", "割れていた音"], "ja", how).map(x => [x.w, x.n]), [["音", 2], ["割れる", 2]]);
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

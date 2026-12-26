// Tests for the marks that let Japanese lines break between phrases (js/wrap-ja.js): "|" is a place where a line may
// break (U+200B); joiners (U+2060) are left out here.   npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakJa, plain } from "../../js/wrap-ja.js";
import { linesOf, widthOf } from "../../js/svg-text.js";

const marks = s => breakJa(s).replace(/\u200b/g, "|").replace(/\u2060/g, "");

test("お and ご stay with their word: a line may break before them, not after", () => {
  for (const s of ["案内を|お願いします", "開くまで|お待ちください", "閉じずに|お待ちください。", "新しいブラウザで|お試しください", "結果を|お送りください", "お知らせ", "ご確認ください"]) {
    assert.equal(marks(s.replace(/\|/g, "")), s);
  }
  // … and words that end in お or ご are no prefixes
  assert.equal(marks("いちご味の飴"), "いちご|味の|飴");
  assert.equal(marks("なお本日は休講です"), "なお|本日は|休講です");
});

test("no break inside compound words, names of buttons, numbers with units", () => {
  for (const s of ["聞き分ける", "絞り込む", "使い方", "べき指数", "約15分", "配布・集計", "［コードで参加］", "マグニチュード推定"]) assert.equal(marks(s), s);
  assert.equal(marks("端末の音量を調整して、もう一度測定します。"), "端末の|音量を|調整して、|もう一度|測定します。");
  assert.equal(marks("前半（ギャップ）を求めます"), "前半|（ギャップ）を|求めます");
});

test("a quotation in an English sentence, too, keeps its closing mark", () => {
  assert.equal(marks("Most common: “途切れて聞こえた” (88%), “水を注ぐ” (8%)"), "Most common: “途切れて|聞こえた” (88%), “水を|注ぐ” (8%)");
  assert.equal(marks("正解は“みかん”です"), "正解は|“みかん”です");
  assert.equal(marks("Weber’s law, ウェーバーの法則"), "Weber’s law, ウェーバーの|法則");
  for (const max of [60, 80, 100, 140]) for (const l of linesOf("Most common answers – 雑音なし: “途切れて聞こえた” (88%), 雑音あり: “続いて聞こえた” (92%).", max, 12, 9)) assert.ok(!l.startsWith("”"), `${l} in ${max}`);
});

test("the marks come out again, and other languages have none", () => {
  const s = "説明を聞いて、お待ちください（1回だけ）。";
  assert.equal(plain(breakJa(s)), s);
  assert.equal(breakJa("Please wait a moment."), "Please wait a moment.");
});

test("in a picture, a phrase that is wider than its line breaks between its words; what still has no room ends in …", () => {
  const lines = (s, max, most = 4) => { const ls = linesOf(s, max, 12, most); for (const l of ls) assert.ok(widthOf(l, 12) <= max, `${l} in ${max}`); return ls; };
  assert.deepEqual(lines("どちらともいえない", 140), ["どちらともいえない"]);
  assert.deepEqual(lines("どちらともいえない", 95), ["どちらとも", "いえない"]);
  assert.deepEqual(lines("まったくそう思わない", 66), ["まったく", "そう", "思わない"]);
  assert.deepEqual(lines("説明が分かりやすかった", 80), ["説明が分かり", "やすかった"]);
  assert.deepEqual(lines("その他（自由記述）", 80), ["その他", "（自由記述）"]);
  assert.deepEqual(lines("変調雑音＋残響", 60), ["変調雑音", "＋残響"]);
  assert.deepEqual(lines("Modulated noise", 80), ["Modulated", "noise"]);
  // No line begins with 。or ） or っ, and none ends with （
  for (const max of [40, 60, 90]) for (const s of ["授業の前、マスキングをどのくらい理解していましたか。", "最も聞き取りにくかった条件（複数）", "「純音」と「雑音」の違いが分かった。"]) for (const l of lines(s, max, 9)) assert.doesNotMatch(l, /^[、。）」っゃゅょー]|[（「]$/, s);
  const cut = lines("授業の前、マスキングをどのくらい理解していましたか。", 66, 2);
  assert.ok(cut.length === 2 && cut[1].endsWith("…"));
});

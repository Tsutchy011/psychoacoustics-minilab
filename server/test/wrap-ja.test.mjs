// Tests for the marks that let Japanese lines break between phrases (js/wrap-ja.js): "|" is a place where a line may
// break (U+200B); joiners (U+2060) are left out here.   npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakJa, plain } from "../../js/wrap-ja.js";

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

test("the marks come out again, and other languages have none", () => {
  const s = "説明を聞いて、お待ちください（1回だけ）。";
  assert.equal(plain(breakJa(s)), s);
  assert.equal(breakJa("Please wait a moment."), "Please wait a moment.");
});

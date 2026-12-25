// Tests for taking questions from surveys made before (survey/past.js): the list of them, the search, and what comes
// along with the chosen questions. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { pastSources, findIn, pagesOf, takeItems } from "../../survey/past.js";
import { cleanForm } from "../../js/survey/form.js";

const q = (id, title, more = {}) => ({ id, type: "short", title, required: false, vis: "teacher", ...more });
const form = (title, ...items) => ({ v: 1, title, desc: "", quiz: { on: false, show: "teacher" }, items });

test("pastSources: handed out (packs included), saved and sets; the newest first; no surveys without questions", () => {
  const kept = [
    { sid: "aaaaaaa", exp: "survey", title: "第10回", at: 100, form: form("ふりかえり", q("a", "感想")) },
    { sid: "bbbbbbb", exp: "lesson", title: "第11回", at: 300, pack: { steps: [
      { sid: "ccccccc", exp: "survey", title: "聞こえ方", form: form("", q("a", "1番"), q("b", "2番")) },
      { sid: "ddddddd", exp: "streaming" },
      { sid: "eeeeeee", exp: "survey", title: "質問を読めなかったもの" }] } },
    { sid: "fffffff", exp: "masking", title: "第9回", at: 200 },
  ];
  const lib = { subjects: [{ id: "s", name: "聴覚心理学" }], surveys: [
    { id: "x", subject: "s", title: "古い", saved_at: 10, form: form("古い", q("a", "あ")) },
    { id: "y", subject: "s", title: "新しい", saved_at: 20, form: form("題", q("a", "い")) },
    { id: "z", subject: "s", title: "質問なし", saved_at: 30, form: form("質問なし", { id: "t", type: "text", title: "説明" }) }] };
  const sets = [{ id: "k", name: "毎回使う", updated_at: 5, templates: [{ id: "1", name: "出席", form: form("出席", q("a", "学籍番号")) }] }];
  const list = pastSources({ kept, lib, sets });
  assert.deepEqual(list.map(x => [x.group, x.name, x.where, x.questions]), [
    ["handed", "聞こえ方", "第11回", 2],
    ["handed", "ふりかえり", "第10回", 1],
    ["saved", "新しい", "聴覚心理学", 1],
    ["saved", "古い", "聴覚心理学", 1],
    ["sets", "出席", "毎回使う", 1],
  ]);
  assert.equal(new Set(list.map(x => x.key)).size, list.length, "every survey has a key of its own");
  assert.equal(pastSources({ kept: [{ sid: "g", at: 1, title: "第1回", form: form("第1回", q("a", "あ")) }] })[0].where, "", "the same as the name: said once");
  assert.deepEqual(pastSources(), []);
});

test("findIn: by name, class, or the words of one question; case and width do not matter", () => {
  const src = { name: "第11回 ふりかえり", where: "聴覚心理学", form: form("", q("a", "マスキングの量（dB）"), q("b", "ＳＮ比について", { type: "radio", options: [{ id: "x", label: "Louder" }, { id: "y", label: "同じ" }] })) };
  assert.deepEqual(findIn(src, ""), { ok: true, items: [] });
  assert.deepEqual(findIn(src, "第11回"), { ok: true, items: [] });
  assert.deepEqual(findIn(src, "sn比"), { ok: true, items: ["b"] });
  assert.deepEqual(findIn(src, "louder 同じ"), { ok: true, items: ["b"] }, "all words in one question");
  assert.deepEqual(findIn(src, "聴覚　マスキング"), { ok: true, items: ["a"] }, "one word in the name, one in a question");
  assert.deepEqual(findIn(src, "マスキング louder"), { ok: false, items: [] }, "not spread over two questions");
});

test("pagesOf: a section and what is under it", () => {
  const f = form("", q("a", ""), { id: "s", type: "section", title: "後半" }, q("b", ""), q("c", ""), { id: "t", type: "section", title: "" });
  assert.deepEqual(pagesOf(f), [["a"], ["s", "b", "c"], ["t"]]);
});

test("takeItems: in the order of the form; jumps only to sections that come along; answers only from a quiz", () => {
  const f = form("",
    q("a", "1番", { type: "radio", options: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }, { id: "z", label: "?" }], goto: { x: "s", y: "t", z: "submit" }, key: { points: 1, answer: "x" } }),
    { id: "s", type: "section", title: "S", next: "t" }, q("b", "2番"),
    { id: "t", type: "section", title: "T", next: "submit" }, q("c", "3番", { key: { points: 2 } }));
  f.quiz.on = true;
  const before = JSON.stringify(f);

  const one = takeItems(f, ["c", "a"]);
  assert.deepEqual(one.items.map(it => it.id), ["a", "c"]);
  assert.equal(one.items[0].goto, undefined, "neither section came along");
  assert.equal(one.graded, true);

  const some = takeItems(f, new Set(["a", "s", "b"]));
  assert.deepEqual(some.items[0].goto, { x: "s", z: "submit" });
  assert.equal(some.items[1].next, undefined, "section T stays behind");
  assert.equal(takeItems(f, ["t", "c"]).items[0].next, "submit");
  assert.equal(takeItems(f, ["c"]).graded, false, "points alone are not an answer");
  assert.equal(JSON.stringify(f), before, "the survey they come from is left as it was");
  cleanForm({ title: "", items: some.items });              // what comes out passes the checks

  f.quiz.on = false;
  const off = takeItems(f, ["a"]);
  assert.equal(off.items[0].key, undefined);
  assert.equal(off.graded, false);
});

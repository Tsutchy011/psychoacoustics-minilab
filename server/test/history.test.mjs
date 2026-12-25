// Tests for undo and redo in the survey editor (survey/history.js): which changes make one step, and where the page
// goes to show what came back. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, kindOfInput, changeEnd, placeOf, PAUSE_MS, RUN_MS } from "../../survey/history.js";

/** A history of plain texts with a clock that the test moves: h.type("abc", 100) is typing 100 ms later. */
function texts(first = "", opts = {}) {
  let at = 1_000_000;
  const h = createHistory({ json: first }, { now: () => at, ...opts });
  const box = {};
  return {
    h, box,
    type: (json, dt = 100, typed = {}) => { at += dt; return h.commit({ json }, { box, kind: "in", ime: 0, ...typed }); },
    set: (json, dt = 100) => { at += dt; return h.commit({ json }); },
    undo: () => { const r = h.undo(); return r && r.to.json; },
    redo: () => { const r = h.redo(); return r && r.to.json; },
  };
}

test("typing in one box is one step until it pauses; other changes are a step each", () => {
  const x = texts();
  for (const s of ["a", "ab", "abc"]) x.type(s);
  x.type("abcd", PAUSE_MS + 1);                 // after a pause
  x.set("abcd!");                               // a button
  x.set("abcd!!");
  assert.deepEqual([x.undo(), x.undo(), x.undo(), x.undo(), x.undo()], ["abcd!", "abcd", "abc", "", null]);
  assert.deepEqual([x.redo(), x.redo(), x.redo(), x.redo(), x.redo()], ["abc", "abcd", "abcd!", "abcd!!", null]);
});

test("typing without a pause is cut after a while, and deleting is a step of its own", () => {
  const x = texts();
  let s = "";
  for (let i = 0; i < 8; i++) x.type(s += "x", 900);      // 7.2 s of typing with pauses under a second
  assert.ok(8 * 900 > RUN_MS);
  assert.equal(x.undo(), "xxxxxx", "the last two characters came after the first five seconds");
  assert.equal(x.undo(), "");
  const y = texts();
  y.type("ab"); y.type("abc");
  y.type("ab", 100, { kind: "out" }); y.type("a", 100, { kind: "out" });
  y.type("az");
  assert.deepEqual([y.undo(), y.undo(), y.undo()], ["a", "abc", ""]);
});

test("another box begins another step; pasting is always one", () => {
  const x = texts();
  x.type("a");
  x.type("ab", 50, { box: {} });
  assert.equal(x.undo(), "a");
  const y = texts();
  y.type("a"); y.type("a(pasted)", 50, { kind: "one" }); y.type("a(pasted)b", 50);
  assert.deepEqual([y.undo(), y.undo(), y.undo()], ["a(pasted)", "a", ""]);
});

test("a word under conversion in the IME stays whole, however long it takes", () => {
  const x = texts();
  x.type("お", 100, { ime: 1 });
  x.type("おと", 100, { ime: 1 });
  x.type("音", RUN_MS * 3, { ime: 1 });          // converted after thinking about it
  assert.equal(x.undo(), "", "never the unconverted kana");
  const y = texts();
  y.type("お", 100, { ime: 1 }); y.type("音", 4000, { ime: 1 });
  y.type("音の", 200, { ime: 2 });               // the next word soon after: still the same step
  y.type("音の高", 2000, { ime: 3 });            // after a pause: the next one
  assert.deepEqual([y.undo(), y.undo()], ["音の", ""]);
});

test("a number brought into its range when the box is left belongs to the typing before it", () => {
  const x = texts("30");
  x.type("3"); x.type("300");
  x.type("90", 8000, { settle: true });
  assert.equal(x.undo(), "30");
  const y = texts("30");
  assert.equal(y.type("30", 100, { settle: true }), false, "nothing changed: no step");
  assert.equal(y.h.canUndo(), false);
});

test("written and deleted again: nothing to undo; a change after Undo clears Redo", () => {
  const x = texts("abc");
  x.type("abcd"); x.type("abc", 100);
  assert.equal(x.h.canUndo(), false);
  x.set("1"); x.set("2");
  assert.equal(x.undo(), "1");
  assert.equal(x.h.canRedo(), true);
  x.type("1!", 10);
  assert.equal(x.h.canRedo(), false);
  assert.deepEqual([x.undo(), x.undo()], ["1", "abc"], "typing after Undo is a step of its own");
});

test("only the latest steps are kept", () => {
  const x = texts("0", { max: 3 });
  for (const s of ["1", "2", "3", "4", "5"]) x.set(s);
  assert.deepEqual([x.undo(), x.undo(), x.undo(), x.undo()], ["4", "3", "2", null]);
});

test("what goes with a state is kept with it, and saving is no step", () => {
  const h = createHistory({ json: "a", savedId: "" });
  h.note({ savedId: "s1" });
  assert.equal(h.canUndo(), false);
  h.commit({ json: "b", savedId: "s1" });
  h.commit({ json: "new", savedId: "" });
  assert.equal(h.undo().to.savedId, "s1");
  assert.equal(h.current().json, "b");
});

test("kinds of input events", () => {
  const cases = { insertText: "in", insertCompositionText: "in", insertFromComposition: "in", deleteCompositionText: "in", "": "in",
    deleteContentBackward: "out", deleteWordBackward: "out", deleteSoftLineBackward: "out",
    insertFromPaste: "one", deleteByCut: "one", insertFromDrop: "one", insertReplacementText: "one", historyUndo: "one" };
  for (const [type, kind] of Object.entries(cases)) assert.equal(kindOfInput(type), kind, type);
  assert.equal(kindOfInput(undefined), "in", "the arrows of a number box");
});

test("the cursor goes to the end of what changed", () => {
  assert.equal(changeEnd("", "音の高さ"), 4);
  assert.equal(changeEnd("音の高さ", "音の大きさ"), 4, "高 → 大き, before さ");
  assert.equal(changeEnd("aaa", "aa"), 2);
  assert.equal(changeEnd("abc", "abc"), 3);
  assert.equal(changeEnd(undefined, "x"), 1);
});

// ---------------------------------------------------------------- where the change was

const opt = (id, label) => ({ id, label });
const base = () => ({
  form: {
    title: "聴力", desc: "", quiz: { on: false, show: "teacher" },
    items: [
      { id: "a", type: "radio", title: "1番", required: true, vis: "live", options: [opt("x", "はい"), opt("y", "いいえ")] },
      { id: "b", type: "section", title: "後半" },
      { id: "c", type: "grid", title: "表", required: false, vis: "live", rows: [opt("r", "行1")], cols: [opt("k", "列1"), opt("l", "列2")] },
    ],
  },
  prov: [], bulk: "", days: 30, cls: "", lang: "",
});
/** From the plain survey to the one that `change` makes of it. */
const go = change => { const b = base(); change(b); return placeOf(base(), b); };
const back = change => { const b = base(); change(b); return placeOf(b, base()); };

test("placeOf: texts, with the place in them", () => {
  assert.deepEqual(go(b => { b.form.title = "聴力の復習"; }), { tab: "q", item: "form", part: "title", opt: "", at: 5 });
  assert.deepEqual(go(b => { b.form.desc = "10分"; }), { tab: "q", item: "form", part: "desc", opt: "", at: 3 });
  assert.deepEqual(go(b => { b.form.items[0].title = "1番の音"; }), { tab: "q", item: "a", part: "title", opt: "", at: 4 });
  assert.deepEqual(back(b => { b.form.items[0].title = "1番の音"; }), { tab: "q", item: "a", part: "title", opt: "", at: 2 });
  assert.deepEqual(go(b => { b.form.items[0].options[1].label = "いいえ？"; }), { tab: "q", item: "a", part: "options", opt: "y", at: 4 });
  assert.deepEqual(go(b => { b.form.items[2].cols[0].label = "左"; }), { tab: "q", item: "c", part: "cols", opt: "k", at: 1 });
});

test("placeOf: items and options that came, went or moved", () => {
  const extra = { id: "n", type: "short", title: "" };
  assert.equal(go(b => b.form.items.splice(1, 0, extra)).item, "n");
  assert.equal(back(b => b.form.items.splice(1, 0, extra)).item, "b", "the one that stands there now");
  assert.equal(back(b => b.form.items.push(extra)).item, "c");
  assert.equal(go(b => b.form.items.reverse()).tab, "q");
  assert.equal(go(b => { const i = b.form.items; i.unshift(i.pop()); }).item, "c", "moved from the end to the top");
  assert.equal(go(b => { const i = b.form.items; i.push(i.shift()); }).item, "a", "moved from the top to the end");
  assert.deepEqual(go(b => { b.form.items = []; }), { tab: "q", item: "form", part: "title", opt: "", at: null });
  const z = opt("z", "わからない");
  assert.deepEqual(go(b => b.form.items[0].options.push(z)), { tab: "q", item: "a", part: "options", opt: "z", at: 5 });
  assert.deepEqual(back(b => b.form.items[0].options.push(z)), { tab: "q", item: "a", part: "options", opt: "y", at: 3 });
  assert.deepEqual(back(b => b.form.items[0].options.unshift(z)), { tab: "q", item: "a", part: "options", opt: "x", at: 2 });
});

test("placeOf: settings of an item and of the survey", () => {
  assert.equal(go(b => { b.form.items[0].required = false; }).part, "required");
  assert.equal(go(b => { b.form.items[0].vis = "after"; }).part, "vis");
  assert.equal(go(b => { b.form.items[0].type = "dropdown"; }).part, "type");
  assert.deepEqual(go(b => { b.form.items[0].key = { points: 1, explain: "理由" }; }), { tab: "q", item: "a", part: "explain", opt: "", at: 2 });
  assert.equal(go(b => { b.form.items[0].key = { points: 1, answer: "x" }; }).part, "key");
  assert.equal(go(b => { b.form.items[1].next = "submit"; }).part, "next");
  assert.deepEqual(go(b => { b.form.next = "submit"; }), { tab: "q", item: "form", part: "next", opt: "", at: null });
  const setting = change => { const r = go(change); assert.equal(r.tab, "s"); return r.part; };
  assert.equal(setting(b => { b.form.quiz.on = true; }), "quiz");
  assert.equal(setting(b => { b.form.quiz.show = "submit"; }), "show");
  assert.equal(setting(b => { b.form.send = "end"; }), "send");
  assert.equal(setting(b => { b.bulk = "after"; for (const it of b.form.items) if (it.vis) it.vis = "after"; }), "bulk");
  assert.equal(setting(b => { b.days = 14; }), "days");
  assert.equal(setting(b => { b.cls = "第1回"; }), "cls");
  assert.equal(setting(b => { b.lang = "en"; }), "lang");
});

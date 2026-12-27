// Tests of what the teacher's pages count and keep of a survey (js/survey/answers.js): the results page and the page of a
// 授業パック read the answers, the figures and the categories of written answers through it, so that both draw the same.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { FORM, ROWS, RIGHT, PLAYED } from "./fixtures/sound-class.mjs";
import * as PITCH from "./fixtures/pitch-class.mjs";
import { wordsOf } from "./words.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";
import { catsOf, choicesOf, fingerprint, inOrder, resultsOf, rowsOf, sortInto, stateOf, textsOf } from "../../js/survey/answers.js";
import { cleanFig, ctxOf, figureOf, readFigs } from "../../js/survey/figure.js";
import { sourceWords } from "../../js/survey/figure-text.js";
import { cleanSheet, sheetsOf, sheetSvg } from "../../js/survey/section-report.js";

/** The answers of the class as the server gives them. */
const ITEMS = ROWS.map(r => ({ device: r.dev, value: checkAnswers(FORM, r.answers).value, updated_at: r.at, n: 1, omit: 0 }));
const EIGHT = Object.entries(RIGHT).map(([id, o], i) => ({ id: "g" + (i + 1), of: [id], mark: [`${id}=${o}`], right: true, stimulus: { [id]: PLAYED[id] } }));

test("the answers: the newest first, with their numbers in the CSV; without those that are taken out or cannot be read", () => {
  const items = ITEMS.slice(0, 5).map((x, i) => ({ ...x, omit: i === 1 ? 1 : 0, value: i === 3 ? "???" : x.value }));
  assert.deepEqual(inOrder([...items].reverse()).map(i => i.device), ["d0", "d2", "d3", "d4"]);
  const rows = rowsOf(new Map(items.map(i => [i.device, i])).values());
  assert.deepEqual(rows.map(r => [r.dev, r.no]), [["d4", 4], ["d2", 2], ["d0", 1]]);
  assert.deepEqual(rows[2].answers, ROWS[0].answers);
  assert.equal(rows[2].at, ROWS[0].at);
});

test("what was written: to a question, and as その他 of a choice", () => {
  const rows = [
    { dev: "a", at: 3, answers: { q1: "残響", q2: "~駅のホーム", q3: ["o1", "~廊下"] } }, { dev: "b", at: 2, answers: { q1: "  ", q2: "o1", q3: ["o1"] } }, { dev: "c", at: 1, answers: { q1: 12 } },
  ];
  assert.deepEqual(textsOf({ id: "q1" }, rows), [{ dev: "a", at: 3, text: "残響" }, { dev: "c", at: 1, text: "12" }]);
  assert.deepEqual(textsOf({ id: "q2" }, rows, true).map(x => x.text), ["駅のホーム"]);
  assert.deepEqual(textsOf({ id: "q3" }, rows, true).map(x => x.text), ["廊下"]);
});

test("categories: by their words, or by hand for as long as the student's answer is the same text", () => {
  const list = [["a", "残響が長い"], ["b", "雑音が大きい"], ["c", "分からない"], ["d", "残響と雑音"]].map(([dev, text]) => ({ dev, at: 1, text }));
  const s = choicesOf({ cats: [{ id: "c1", name: " 残響 ", kw: "残響" }, { id: "c2", name: "", kw: "雑音" }], man: { c: ["c2", fingerprint("分からない")], d: ["", fingerprint("残響と雑音")], a: ["c2", fingerprint("前の回答")] } });
  const at = sortInto(list, s);
  assert.deepEqual(at.map(x => [x.j, x.manual]), [[0, false], [1, false], [1, true], [-1, true]]);
  const c = catsOf(list, s);
  assert.deepEqual(c.list, [{ id: "c1", name: "残響" }, { id: "c2", name: "" }]);
  assert.deepEqual(["a", "b", "c", "d", "x"].map(dev => c.of({ dev })), ["c1", "c2", "c2", null, null]);
  assert.equal(catsOf(list, choicesOf({})), null);
});

test("what this browser has kept is put right before it is read", () => {
  assert.deepEqual(stateOf(null), { v: 1, q: {} });
  assert.deepEqual(stateOf({ v: 2, q: {} }), { v: 1, q: {} });
  const own = { v: 1, q: {}, figs: [] };
  assert.equal(stateOf(own), own);
  const s = choicesOf({ cats: [{ id: "a" }, { name: "no id" }, null], man: [], picks: ["x", 3], hide: "word", summary: 5, view: "list" });
  assert.deepEqual(s, { cats: [{ id: "a", name: "", kw: "" }], man: {}, picks: ["x"], hide: [], summary: "", show: {}, view: "list" });
});

test("the figures of a page: without those whose question is gone, each with an id of its own, not more than can be read", () => {
  const some = [{ id: "g1", of: ["e1"] }, { id: "g1", of: ["e2"] }, { id: "g2", of: ["zz"] }, "?", { id: "g3", of: ["e3"] }];
  assert.deepEqual(readFigs(FORM, some).map(d => [d.id, d.of[0]]), [["g1", "e1"], ["g2", "e2"], ["g3", "e3"]]);
  assert.equal(readFigs(FORM, some, {}, 2).length, 2);
  assert.deepEqual(readFigs(FORM, null), []);
});

test("the pictures from the page of a pack are those of the results page", async () => {
  const t = await wordsOf("ja"), words = sourceWords(t), shuffled = [...ITEMS].reverse();
  const draw = (x, form = FORM) => sheetsOf(form, x.defs, x.ctx, {}).map(s => sheetSvg(form, s, t, { ctx: x.ctx, options: cleanSheet(), eyebrow: "第11回", day: "2026年12月25日" }));
  const mine = { rows: rowsOf(ITEMS), defs: EIGHT.map(d => cleanFig(FORM, d, { words })) };
  const pack = resultsOf(FORM, shuffled, stateOf({ v: 1, q: {}, figs: EIGHT }), { lang: "ja", words });
  assert.deepEqual(pack.defs, mine.defs);
  const [, , quiz] = draw(pack);
  assert.equal(draw(pack).length, 3);
  assert.deepEqual(draw(pack), draw({ ...mine, ctx: ctxOf(FORM, mine.rows, { lang: "ja", words, cats: () => null, hide: () => [] }) }));
  assert.ok(quiz.includes(PLAYED.e5));
  assert.equal(figureOf(FORM, pack.defs[0], pack.rows, pack.ctx).people, 24);
});

test("the figures of an earlier handout of the same questions, until this one has its own", async () => {
  const words = sourceWords(await wordsOf("ja")), kept = [{ sid: "2222222", at: 1, form: FORM, figs: EIGHT }], ask = state => resultsOf(FORM, ITEMS, stateOf(state), { sid: "3333333", kept, words }).defs.length;
  assert.equal(ask(null), 8);
  assert.equal(ask({ v: 1, q: {}, figs: [] }), 0, "deleted here on purpose");
  assert.equal(ask({ v: 1, q: {}, figs: EIGHT.slice(0, 3) }), 3);
});

test("the right answers of a grid that the results page knows: from its figures, from 条件別に集計, from an earlier handout", async () => {
  const words = sourceWords(await wordsOf("ja")), form = PITCH.FORM, items = PITCH.ROWS.map(r => ({ device: r.dev, value: checkAnswers(form, r.answers).value, updated_at: r.at, n: 1, omit: 0 }));
  const read = (state, more = {}) => resultsOf(form, items, stateOf({ v: 1, q: {}, ...state }), { sid: "3333333", lang: "ja", words, ...more });
  const rate = x => { const [s] = sheetsOf(form, x.defs, x.ctx, {}), R = s.figs[0].R; return R.kind === "rate" ? R.cats.map((_, i) => R.bands[0].cells[i].k) : null; };
  const right = Object.fromEntries(PITCH.RIGHT.map((o, i) => ["g1.r" + (i + 1), o])), an = [{ id: "a1", of: ["g1"], right }];
  assert.equal(rate(read({})), null, "nothing is known: the answers are shown as they are");
  assert.deepEqual(rate(read({ an })), PITCH.OK);
  assert.deepEqual(rate(read({ figs: [{ id: "g1", of: ["g1"], mark: Object.entries(right).map(([r, o]) => `${r}=${o}`), right: true }] })), PITCH.OK);
  assert.deepEqual(rate(read({}, { keptAn: [{ sid: "2222222", at: 1, form, an }] })), PITCH.OK, "of the same questions last year");
  assert.equal(rate(read({ an: [] }, { keptAn: [{ sid: "2222222", at: 1, form, an }] })), null, "deleted here on purpose");
  assert.equal(rate(read({ an: [null, 5, { right: "?" }] })), null, "what cannot be read is no answer");
});

test("only whole answers, hidden words and the categories count as on the results page", async () => {
  const words = sourceWords(await wordsOf("ja")), waits = JSON.stringify({ ">": "s3", ...ROWS[0].answers });
  const items = [{ ...ITEMS[0], value: waits }, ...ITEMS.slice(1)], read = state => resultsOf(FORM, items, stateOf({ v: 1, q: {}, ...state }), { lang: "ja", words });
  assert.deepEqual([read({}).rows.length, read({ whole: true }).rows.length], [24, 23], "a student who waits before a section");
  const q = { a2: { cats: [{ id: "c1", name: "散歩", kw: "散歩" }, { id: "c2", name: "", kw: "さっぽろ" }], hide: ["天気"] } };
  const x = read({ q, figs: [{ id: "g1", of: ["a2#"] }, { id: "g2", of: ["a2"] }] });
  assert.equal(x.defs.length, 2);
  const cats = figureOf(FORM, x.defs[0], x.rows, x.ctx).cats.map(c => c.label).filter(n => n !== words.other);
  assert.deepEqual([...cats].sort(), ["散歩", "（名前なし）"].sort(), "a category without a name is said to have none");
  const often = ctx => figureOf(FORM, x.defs[1], x.rows, ctx).cats.map(c => c.label);
  assert.ok(often(read({}).ctx).includes("天気") && often(x.ctx).length && !often(x.ctx).includes("天気"));
});

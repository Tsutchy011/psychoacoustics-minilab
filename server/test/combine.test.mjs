// Tests for one survey made from the templates of a set (survey/combine.js): the two ways of putting them
// together, titles and descriptions, new ids and the jumps that follow them, what must stay (options, quiz
// answers, resRows, vis), marking, and the limits.
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm, LIMITS, sectionsOf } from "../../js/survey/form.js";
import { combineTemplates, combineSet, pickIndexes, formStats, templateTitle, MODES } from "../../survey/combine.js";

const radio = (id, title, extra = {}) => ({
  id, type: "radio", title, required: false, vis: "live",
  options: [{ id: "o1", label: "はい" }, { id: "o2", label: "いいえ" }], ...extra,
});
const para = (id, title) => ({ id, type: "paragraph", title, required: false, vis: "teacher" });
const form = (title, items, extra = {}) => ({ v: 1, title, desc: "", quiz: { on: false, show: "teacher" }, items, ...extra });
const tpl = (name, f) => ({ name, form: f });
const ids = f => f.items.map(it => it.id);
const types = f => f.items.map(it => it.type);

// Two lectures' reaction papers that both use the ids q1, q2 (as forms made from the same preset do).
const l10 = tpl("第10回 リアペ", form("第10回 リアペ", [radio("q1", "わかりましたか"), para("q2", "質問")], { desc: "第10回の振り返り" }));
const l11 = tpl("第11回 リアペ", form("第11回 リアペ", [radio("q1", "わかりましたか"), para("q2", "質問")], { desc: "第11回の振り返り" }));
const l12 = tpl("第12回", form("", [para("q1", "感想")]));

test("section: a section (a new page) before each template after the first, with its title and description", () => {
  const { form: f, notes, stats } = combineTemplates([l10, l11, l12], { mode: "section", name: "音響学2 リアペ" });
  assert.equal(f.title, "音響学2 リアペ");
  assert.equal(f.desc, "");
  assert.deepEqual(types(f), ["text", "radio", "paragraph", "section", "radio", "paragraph", "section", "paragraph"]);
  // The first template's title and description in a heading at the top, the others' in their sections.
  assert.deepEqual([f.items[0].title, f.items[0].desc], ["第10回 リアペ", "第10回の振り返り"]);
  assert.deepEqual([f.items[3].title, f.items[3].desc], ["第11回 リアペ", "第11回の振り返り"]);
  assert.equal(f.items[6].title, "第12回", "a template without a survey title goes under its name in the set");
  assert.equal(f.items[6].desc, undefined);
  assert.equal(new Set(ids(f)).size, f.items.length, "every id once");
  assert.deepEqual(notes, []);
  assert.deepEqual([stats.questions, stats.items, stats.pages, stats.fits], [5, 8, 3, true]);
  assert.equal(sectionsOf(cleanForm(f)).length, 3);
});

test("single: headings (text blocks) only, so the templates follow on one page", () => {
  const { form: f, stats } = combineTemplates([l10, l11], { mode: "single", name: "まとめ" });
  assert.deepEqual(types(f), ["text", "radio", "paragraph", "text", "radio", "paragraph"]);
  assert.equal(f.items[3].title, "第11回 リアペ");
  assert.equal(f.items[3].desc, "第11回の振り返り");
  assert.equal(stats.pages, 1);
  assert.doesNotThrow(() => cleanForm(f));
});

test("titles: the one asked for, else the set's name, else the first template's; the same title is not repeated", () => {
  assert.equal(combineTemplates([l10, l11], { title: "第10・11回", name: "セット" }).form.title, "第10・11回");
  assert.equal(combineTemplates([l10, l11], { name: "セット" }).form.title, "セット");
  const r = combineTemplates([l10, l11]);
  assert.equal(r.form.title, "第10回 リアペ");
  // The first template's title is the survey's: its description becomes the survey's, with no heading for it.
  assert.equal(r.form.desc, "第10回の振り返り");
  assert.equal(r.form.items[0].type, "radio");
});

test("one template comes back as it is (a copy), with the title only when one is asked for", () => {
  const r = combineTemplates([l11], { name: "セット" });
  assert.deepEqual(r.form, l11.form);
  assert.notEqual(r.form, l11.form);
  assert.equal(combineTemplates([l11], { title: "今日のリアペ" }).form.title, "今日のリアペ");
  assert.equal(l11.form.title, "第11回 リアペ", "the template itself is not changed");
});

test("ids: those taken get new ones and the jumps of that template follow; options, rows, answers stay", () => {
  // Both templates have a section s1 and a radio q1 that jumps to it; the second also jumps from its first page.
  const quizA = form("A", [
    radio("q1", "どちらへ", { goto: { o1: "s1", o2: "submit" }, key: { points: 2, answer: "o1", explain: "A の解説" } }),
    { id: "s1", type: "section", title: "A の後半", next: "submit" },
    { id: "g1", type: "grid", title: "評価", required: false, vis: "after",
      rows: [{ id: "r1", label: "1番" }, { id: "r2", label: "2番" }], cols: [{ id: "c1", label: "良" }, { id: "c2", label: "否" }],
      resRows: [{ id: "r2", label: "段階1" }, { id: "r1", label: "段階2" }] },
  ], { quiz: { on: true, show: "teacher" } });
  const quizB = form("B", [
    radio("q1", "どちらへ", { goto: { o1: "s1", o2: "next" }, key: { points: 1, answer: "o2" } }),
    { id: "s1", type: "section", title: "B の後半" },
    para("g1", "感想"),
  ], { next: "s1", quiz: { on: true, show: "teacher" } });
  const { form: f, notes } = combineTemplates([tpl("A", quizA), tpl("B", quizB)], { name: "AB" });
  assert.deepEqual(notes, []);
  const clean = cleanForm(f);                                  // passes the server's checks
  assert.equal(new Set(ids(f)).size, f.items.length);
  const [, a1, as1, ag1, bsec, b1, bs1, bg1] = f.items;
  // The first template keeps its ids and jumps.
  assert.deepEqual([a1.id, as1.id, ag1.id], ["q1", "s1", "g1"]);
  assert.deepEqual(a1.goto, { o1: "s1", o2: "submit" });
  assert.equal(as1.next, "submit");
  // The second one's ids are new, and its jumps name its own section under the new id.
  assert.ok(![b1.id, bs1.id, bg1.id].some(id => ["q1", "s1", "g1"].includes(id)));
  assert.deepEqual(b1.goto, { o1: bs1.id, o2: "next" });
  assert.equal(bsec.type, "section");
  assert.equal(bsec.next, bs1.id, "the first page's jump of B moves to the section before it");
  // Option, row and column ids, answers and resRows are as they were.
  assert.deepEqual(b1.options, quizB.items[0].options);
  assert.deepEqual(b1.key, { points: 1, answer: "o2" });
  assert.deepEqual(a1.key, { points: 2, answer: "o1", explain: "A の解説" });
  assert.deepEqual(ag1.resRows, [{ id: "r2", label: "段階1" }, { id: "r1", label: "段階2" }]);
  assert.equal(ag1.vis, "after");
  assert.deepEqual(clean.items.find(it => it.id === ag1.id).resRows, ag1.resRows);
  assert.deepEqual(clean.items.find(it => it.id === b1.id).key, { points: 1, answer: "o2" });
  // The page a student reaches from B's first question is B's own second page.
  assert.deepEqual(sectionsOf(clean).map(s => s.title), ["AB", "A の後半", "B", "B の後半"]);
});

test("a jump to what is not in the same template is dropped, with a note; single drops a first page's jump", () => {
  const b = form("B", [radio("x1", "次へ", { goto: { o1: "zz9" } }), { id: "t2", type: "section", title: "B2" }], { next: "t2" });
  const r = combineTemplates([l10, tpl("B", b)], { mode: "single", name: "S" });
  assert.equal(r.form.items.find(it => it.title === "次へ").goto, undefined);
  assert.deepEqual(r.notes.map(n => [n.code, n.template, n.name]), [["jumps_dropped", 1, "B"], ["next_dropped", 1, "B"]]);
  assert.doesNotThrow(() => cleanForm(r.form));
});

test("marking: on when any template marks; answers at once only when every marked one shows them at once", () => {
  const q = (show, on = true) => form("Q", [radio("q1", "?")], { quiz: { on, show } });
  const one = combineTemplates([tpl("1", q("submit")), tpl("2", q("submit"))]);
  assert.deepEqual(one.form.quiz, { on: true, show: "submit" });
  assert.deepEqual(one.notes, []);
  const mixed = combineTemplates([tpl("1", q("submit")), tpl("2", q("teacher")), tpl("3", q("teacher", false))]);
  assert.deepEqual(mixed.form.quiz, { on: true, show: "teacher" });
  assert.deepEqual(mixed.notes.map(n => n.code), ["quiz_mixed", "quiz_show_mixed"]);
  assert.deepEqual(combineTemplates([l10, l11]).form.quiz, { on: false, show: "teacher" });
});

test("how answers arrive: all at once only when every template says so, with a note when they differ", () => {
  const f = more => form("Q", [radio("q1", "?")], more);
  const both = combineTemplates([tpl("1", f({ send: "end" })), tpl("2", f({ send: "end" }))]);
  assert.equal(both.form.send, "end");
  assert.deepEqual(both.notes, []);
  const mixed = combineTemplates([tpl("1", f({ send: "end" })), tpl("2", f())]);
  assert.equal(mixed.form.send, undefined);
  assert.deepEqual(mixed.notes.map(n => n.code), ["send_mixed"]);
  assert.equal(combineTemplates([tpl("1", f({ send: "end" }))]).form.send, "end", "one template is taken as it is");
  // A quiz is always sent whole: nothing to say about it
  const quiz = combineTemplates([tpl("1", f({ send: "end", quiz: { on: true, show: "submit" } })), tpl("2", f({ quiz: { on: true, show: "submit" } }))]);
  assert.deepEqual(quiz.notes, []);
});

test("limits: items over 60 or a form over the size limit (64 KB) do not fit", () => {
  const many = n => form("多い", Array.from({ length: n }, (_, i) => para("p" + i, "質問 " + i)));
  const r = combineTemplates([tpl("a", many(30)), tpl("b", many(30))]);
  assert.equal(r.stats.items, 61);                          // the section before the second counts too
  assert.deepEqual([r.stats.fits, r.stats.over], [false, ["items"]]);
  assert.equal(r.stats.maxItems, LIMITS.items);
  const big = s => form("大", [para("p1", "長い"), { id: "t1", type: "text", title: "本文", desc: s }]);
  const long = "あ".repeat(LIMITS.desc);
  const r2 = combineTemplates(Array.from({ length: 16 }, (_, i) => tpl("t" + i, big(long))));
  assert.ok(r2.stats.bytes > LIMITS.formBytes);
  assert.deepEqual(r2.stats.over, ["bytes"]);
  assert.equal(formStats(l10.form).fits, true);
});

test("picking: indexes in the set's order, each once; what is not there is refused", () => {
  assert.deepEqual(pickIndexes(4), [0, 1, 2, 3]);
  assert.deepEqual(pickIndexes(4, [2, 0, 2]), [0, 2]);
  assert.deepEqual(pickIndexes(4, "3, 1"), [1, 3]);
  for (const bad of [[4], [-1], [1.5], ["x"], [], ""]) assert.throws(() => pickIndexes(4, bad), { code: "bad_select" }, JSON.stringify(bad));
  assert.throws(() => pickIndexes(0), { code: "no_templates" });
  const set = { name: "音響学2 リアペ", templates: [l10, l11, l12] };
  const r = combineSet(set, { select: [2, 0] });
  assert.deepEqual(r.picked, [0, 2]);
  assert.equal(r.form.title, "音響学2 リアペ");
  assert.deepEqual(r.form.items.filter(it => it.type === "section").map(it => it.title), ["第12回"]);
  assert.equal(combineSet(set, { select: [1] }).form.title, "第11回 リアペ", "one template keeps its own title");
  assert.throws(() => combineTemplates([l10, l11], { mode: "pages" }), { code: "bad_combine" });
  assert.throws(() => combineTemplates([]), { code: "no_templates" });
  assert.deepEqual(MODES, ["section", "single"]);
  assert.equal(templateTitle(l12), "第12回");
});

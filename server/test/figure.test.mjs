// Tests of 統計の図 (js/survey/figure.js): the questions as variables, the kinds of figure that fit them, what happens
// when one more question is chosen, the numbers of every family of figures, names, order and hidden items, the figures
// to start with, and those that come along when the same questions are handed out again. The class (ten people,
// fixtures/figure-class.mjs) is small enough to count by hand.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import {
  FIG_LIMITS, KINDS, FAMILY, scaleOf, sourcesOf, groupings, pick, kindsFor, cleanFig, newFigId, figForKeeping, usedBy, figureOf, cutsFor, itemsOf, moved, swapped,
  suggestions, rightOf, earlierFigs, classesOf,
} from "../../js/survey/figure.js";
import { FORM, ROWS, QUIZ, QUIZ_ROWS, opt } from "./fixtures/figure-class.mjs";

const WORDS = { other: "その他", yes: "選んだ", no: "選ばなかった", right: "正答", wrong: "誤答", score: "得点", rightRate: "正答率" };
const ctx = (rows = ROWS, more = {}) => ({ rows, lang: "ja", words: WORDS, ...more });
const make = (raw, { form = FORM, rows = ROWS, more } = {}) => { const def = cleanFig(form, raw, ctx(rows, more)); return { def, R: figureOf(form, def, rows, ctx(rows, more)) }; };
const near = (a, b, eps = 0.005) => assert.ok(Math.abs(a - b) < eps, `${a} is about ${b}`);
const counts = R => R.bands.map(b => b.cells.map(c => c.k));
const names = R => R.cats.map(c => c.label);
const means = R => R.cells.map(l => l.map(c => (c.mean == null ? null : Math.round(c.mean * 100) / 100)));

test("answers in words that go from less to more become 1, 2, 3 …; words of another kind do not", () => {
  const pts = (...l) => { const s = scaleOf(l); return s && s.pts; };
  assert.deepEqual(scaleOf(["まったくそう思わない", "そう思わない", "どちらともいえない", "そう思う", "とてもそう思う"]), { pts: [1, 2, 3, 4, 5], two: true });
  assert.deepEqual(scaleOf(["とても満足", "満足", "不満", "とても不満"]), { pts: [4, 3, 2, 1], two: true }, "the other way round");
  assert.deepEqual(pts("Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"), [1, 2, 3, 4, 5]);
  assert.deepEqual(pts("いつも", "ときどき", "まったくない"), [3, 2, 1]);
  assert.deepEqual(pts("1時間未満", "1〜2時間", "3時間以上"), [1, 2, 3]);
  assert.deepEqual(pts("0", "5", "10"), [0, 5, 10], "numbers keep their value");
  assert.deepEqual(pts("易しすぎた", "ちょうどよかった", "難しすぎた"), [1, 2, 3]);
  for (const l of [["定常雑音", "変調雑音", "残響"], ["1年", "2年"], ["上がった", "下がった", "同じ"], ["Violin", "Piano", "None of these"]]) assert.equal(pts(...l), null, l.join());
});

test("the questions as variables: what each kind of question can be drawn from", () => {
  const list = sourcesOf(FORM, ctx());
  assert.deepEqual(list.map(s => [s.id, s.no, s.vars.length, s.vars[0].type]), [
    ["q1", 1, 1, "cat"], ["q2", 2, 1, "cat"], ["q3", 3, 1, "ord"], ["q4", 4, 1, "ord"], ["q5", 5, 1, "multi"], ["q6", 6, 2, "ord"], ["q7", 7, 1, "num"], ["q8", 8, 1, "num"], ["q9", 9, 1, "multi"],
  ]);
  assert.deepEqual(list[5].vars.map(v => [v.id, v.row, v.pts, v.two]), [["q6.r1", "説明は分かりやすかった", [1, 2, 3, 4, 5], true], ["q6.r2", "速さは適切だった", [1, 2, 3, 4, 5], true]]);
  assert.deepEqual(list[1].vars[0].opts.map(o => [o.id, o.label, !!o.other]), [["o0", "定常雑音", false], ["o1", "変調雑音", false], ["o2", "残響", false], ["~", "その他", true]]);
  // Written answers: the words that more than one person wrote, without the hidden ones; the teacher's categories beside them
  assert.deepEqual(list[8].vars[0].opts.map(o => o.label).sort(), ["残響", "面白い"].sort());
  const more = { hide: id => (id === "q9" ? ["残響"] : []), cats: id => (id === "q9" ? { list: [{ id: "c1", name: "音について" }], of: r => (/残響/.test(r.answers.q9) ? "c1" : null) } : null) };
  const with1 = sourcesOf(FORM, ctx(ROWS, more));
  assert.deepEqual(with1.slice(8).map(s => [s.id, s.what, s.vars[0].opts.map(o => o.label)]), [["q9", "words", ["面白い"]], ["q9#", "cats", ["音について", "その他"]]]);
  const { R } = make({ of: ["q9#"] }, { more });
  assert.deepEqual([names(R), counts(R), R.people], [["音について", "その他"], [[2, 1]], 3]);
  // What can make groups: a question, or one option of a checkbox question; not words that students wrote
  const by = groupings(list, ["q3"], WORDS).map(g => g.id);
  assert.ok(["q1", "q5", "q5=o1", "q6.r1", "q7"].every(id => by.includes(id)) && !by.includes("q3") && !by.includes("q9"));
});

test("choosing one more question: side by side when they are alike, two numbers against each other, else as groups", () => {
  const list = sourcesOf(FORM, ctx()), from = (of, by, id, on = true) => pick(list, { of, by }, id, on);
  assert.deepEqual(from([], "", "q3"), { of: ["q3"], by: "" });
  assert.deepEqual(from(["q3"], "", "q4"), { of: ["q3", "q4"], by: "" }, "the same scale");
  assert.deepEqual(from(["q3"], "", "q7"), { of: ["q3", "q7"], by: "" }, "two numbers");
  assert.deepEqual(from(["q3"], "", "q1"), { of: ["q3"], by: "q1" }, "an answer to choose from makes the groups");
  assert.deepEqual(from(["q1"], "", "q3"), { of: ["q3"], by: "q1" }, "in either order");
  assert.deepEqual(from(["q2"], "", "q1"), { of: ["q1"], by: "q2" }, "two questions with answers to choose from: the first one makes the groups");
  assert.deepEqual(from(["q3"], "q1", "q1", false), { of: ["q3"], by: "" });
  assert.deepEqual(from(["q3"], "q1", "q3", false), { of: ["q1"], by: "" }, "what is left stays in the figure");
  assert.deepEqual(from(["q3", "q4"], "q1", "q4", false), { of: ["q3"], by: "q1" });
  // Every choice leads to a figure
  for (const a of list) for (const b of list) if (a !== b) {
    const def = cleanFig(FORM, { ...from([a.id], "", b.id) }, ctx());
    assert.ok(figureOf(FORM, def, ROWS, ctx()).kind, `${a.id}, then ${b.id}`);
  }
});

test("the kinds that fit: the usual one first, no pie of a scale by group, no kind that nothing can be drawn with", () => {
  const list = sourcesOf(FORM, ctx()), of = (...ids) => ids.flatMap(id => list.find(s => s.id === id).vars), first = (vars, g) => kindsFor(vars, g)[0];
  assert.deepEqual(["q1", "q3", "q5", "q6", "q7", "q9"].map(id => first(of(id))), ["bar", "column", "bar", "likert", "hist", "bar"]);
  assert.deepEqual([first(of("q2"), true), first(of("q3"), true), first(of("q7"), true), first(of("q3", "q4")), first(of("q3", "q7")), first(of("q3", "q4", "q7"))], ["stack", "stack", "box", "pair", "scatter", "corr"]);
  assert.ok(!kindsFor(of("q1"), true).includes("donut"));
  assert.ok(kindsFor(of("q9")).includes("cloud") && !kindsFor(of("q5")).includes("cloud"));
  assert.deepEqual(kindsFor(of("q1", "q3")), [], "a word and a number have no figure in common");
  assert.deepEqual(new Set(Object.keys(FAMILY)), new Set(KINDS));
});

test("shares: counted by hand, with Other at the end; hidden answers leave the shares, one name makes one answer", () => {
  const { R } = make({ of: ["q2"] });
  assert.deepEqual([R.kind, names(R), counts(R), R.people], ["bar", ["定常雑音", "変調雑音", "残響", "その他"], [[3, 1, 5, 1]], 10]);
  assert.deepEqual(R.bands[0].cells.map(c => Math.round(c.p)), [30, 10, 50, 10]);
  assert.deepEqual(names(make({ of: ["q2"], sort: "desc" }).R), ["残響", "定常雑音", "変調雑音", "その他"]);
  const hidden = make({ of: ["q2"], hide: ["q2=o2"] }).R;
  assert.deepEqual([counts(hidden), hidden.people, Math.round(hidden.bands[0].cells[0].p)], [[[3, 1, 1]], 5, 60]);
  const joined = make({ of: ["q2"], names: { "q2=o0": "雑音", "q2=o1": "雑音" } }).R;
  assert.deepEqual([names(joined), counts(joined)], [["雑音", "残響", "その他"], [[4, 5, 1]]]);
  // Several answers per person: the share of the people, the most frequent first
  const multi = make({ of: ["q5"] }).R;
  assert.deepEqual([names(multi), counts(multi), multi.people, Math.round(multi.bands[0].cells[0].p)], [["デモ", "実験", "スライド"], [[7, 4, 3]], 9, 78]);
  assert.deepEqual(names(make({ of: ["q5"], top: 2 }).R), ["デモ", "実験"]);
  // The rows of a grid as bands
  const grid = make({ of: ["q6"] }).R;
  assert.deepEqual([grid.kind, counts(grid), grid.middle], ["likert", [[1, 1, 1, 4, 3], [1, 1, 4, 3, 1]], 3]);
  assert.deepEqual(make({ of: ["q6"], sort: "asc" }).R.bands.map(b => b.label), ["速さは適切だった", "説明は分かりやすかった"]);
});

test("groups: by an answer, by an option that was chosen, by a number cut in two; and only some people", () => {
  const { R } = make({ of: ["q2"], by: "q1" });
  assert.deepEqual([R.group.levels.map(l => l.label), counts(R), R.bands.map(b => b.n), R.people], [["ある", "ない"], [[2, 0, 2, 0], [0, 1, 3, 1]], [4, 5], 9]);
  near(R.test.chi, 4.14);
  assert.ok(R.test.few === 8 && !R.test.exact);
  const chosen = make({ of: ["q4"], by: "q5=o1", kind: "mean" }).R;
  assert.deepEqual([chosen.cells.map(l => l[0].n), means(chosen)], [[7, 2], [[3.71], [3]]]);
  // By several answers at once a person stands in several groups: no test
  const over = make({ of: ["q4"], by: "q5", kind: "mean", test: true }).R;
  assert.deepEqual([over.group.over, over.cells.map(l => l[0].n), over.people, over.test], [true, [3, 7, 4], 9, null]);
  const cut = make({ of: ["q3"], by: "q7", kind: "mean" }).R;
  assert.deepEqual([cut.group.cut, cut.group.levels.map(l => [l.lo, l.hi]), cut.cells.map(l => l[0].n), means(cut)], ["half", [[0.5, 2], [2.5, 6]], [4, 5], [[2], [3.4]]]);
  assert.deepEqual(cutsFor([1, 1, 1, 1, 2, 3], 2), [2], "equal numbers stay together");
  assert.deepEqual(cutsFor([4, 4, 4], 2), []);
  assert.equal(make({ of: ["q3"], by: "q7", cut: "third", kind: "mean" }).R.group.levels.length, 3);
  // Whose answers count: all conditions together
  const some = make({ of: ["q3"], kind: "mean", where: [{ v: "q1", in: ["o1"] }, { v: "q7", lo: 1, hi: null }] }).R;
  assert.deepEqual([some.asked, some.of, some.people, means(some)], [3, 10, 3, [[2.33]]]);
  assert.equal(make({ of: ["q3"], where: [{ v: "q5=o1", in: ["0"] }] }).R.people, 2, "did not choose it");
  assert.equal(make({ of: ["q3"], where: [{ v: "q1", in: [] }, { v: "q7", lo: null, hi: null }] }).R.people, 10, "an empty condition asks for nothing");
});

test("numbers: means, SDs and quartiles; times around midnight stand in one stretch", () => {
  const { R } = make({ of: ["q3"], by: "q1", kind: "mean" });
  assert.deepEqual([means(R), R.cells.map(l => l[0].n), R.people], [[[3], [2]], [4, 5], 9]);
  near(R.cells[0][0].sd, 0.8165);
  assert.equal(R.test.kind, "two");
  near(R.test.diff, -1);
  assert.deepEqual(R.axis.scale, [1, 5]);
  const hours = make({ of: ["q7"] }).R, h = hours.cells[0][0];
  assert.deepEqual([hours.kind, h.n, h.med, h.min, h.max], ["hist", 9, 2.5, 0.5, 6]);
  near(h.mean, 24 / 9);
  // 22:30 to 2:00: the middle is 23:30, not noon
  const bed = make({ of: ["q8"] }).R, b = bed.cells[0][0];
  assert.deepEqual([bed.axis.unit, b.min, b.med, b.max], ["clock", 22 * 60 + 30, 23 * 60 + 30, 26 * 60]);
  near(b.mean, 24 * 60 - 60 / 9);
  // Side by side, and in groups
  const both = make({ of: ["q3", "q4"], by: "q1", kind: "mean" }).R;
  assert.deepEqual([both.several, both.series.length, means(both)], [true, 2, [[3, 2], [4.25, 2.8]]]);
  assert.deepEqual(make({ of: ["q3", "q4"], kind: "mean", sort: "desc" }).R.xs.map(x => x.id), ["q4", "q3"]);
  assert.deepEqual(make({ of: ["q3"], kind: "mean", hide: ["q3=5"] }).R.cells[0][0].n, 9, "a hidden answer does not count as a number either");
});

test("the same people twice, two numbers of each person, and how all of them go together", () => {
  const { R } = make({ of: ["q3", "q4"] });
  assert.deepEqual([R.kind, R.moves, R.people, means(R)], ["pair", { up: 6, same: 3, down: 1 }, 10, [[2.7], [3.6]]]);
  near(R.test.t, 2.5861);
  near(R.test.p, 0.0294, 0.0001);
  assert.deepEqual(make({ of: ["q3", "q4"], by: "q1", kind: "pair" }).R.folk.length, 9);
  const xy = make({ of: ["q3", "q7"] }).R;
  assert.deepEqual([xy.kind, xy.pts.length, xy.people], ["scatter", 9, 9]);
  near(xy.fits[0].r, 0.6338);
  assert.equal(make({ of: ["q3", "q7"], by: "q1" }).R.fits.length, 2);
  const all = make({ of: ["q3", "q4", "q7"] }).R;
  assert.deepEqual([all.kind, all.r[0][0], all.r.length, all.people], ["corr", null, 3, 10]);
  near(all.r[0][2].r, all.r[2][0].r, 1e-12);
});

test("a quiz: the points, and the share of right answers per question", () => {
  const quiz = { form: QUIZ, rows: QUIZ_ROWS }, score = make({ of: ["$score"] }, quiz).R, right = make({ of: ["$right"] }, quiz).R;
  assert.deepEqual([score.kind, score.cells[0][0].vals.map(x => x.v), score.axis.range], ["hist", [3, 2, 1, 0], [0, 3]]);
  assert.deepEqual([right.kind, right.bands[0].cells.map(c => [c.k, c.n])], ["bar", [[3, 4], [2, 4], [1, 4]]]);
  // Somebody who has not sent the quiz yet has no points
  const going = [...QUIZ_ROWS.slice(0, 3), { ...QUIZ_ROWS[3], answers: { ...QUIZ_ROWS[3].answers, ">": "k2" } }];
  assert.equal(make({ of: ["$score"] }, { form: QUIZ, rows: going }).R.people, 3);
  assert.deepEqual(sourcesOf(FORM, ctx()).filter(s => s.id.startsWith("$")), []);
});

test("nothing chosen, nobody answered: no figure and no error", () => {
  const empty = make({ of: [] });
  assert.deepEqual([empty.R.kind, empty.R.kinds, empty.R.people], ["", [], 0]);
  for (const of of [["q1"], ["q3"], ["q5"], ["q6"], ["q7"], ["q8"], ["q9"], ["q3", "q4"], ["q3", "q7"], ["q3", "q4", "q7"]]) for (const by of ["", "q1"]) {
    const { R } = make({ of, by: of.includes(by) ? "" : by }, { rows: [] });
    assert.equal(R.people, 0, of.join());
  }
  assert.equal(make({ of: ["q3"], hide: ["q3=1", "q3=2", "q3=3", "q3=4", "q3=5"] }).R.people, 0, "everything hidden");
});

test("a definition from storage: what is not known goes, what is too long is cut", () => {
  const bad = cleanFig(FORM, { id: "<b>", of: ["q3", "q3", "zz", 7, "q5=o1"], by: "q3", kind: "pie3d", err: "xx", top: 1e9, bins: -3, line: "4", where: [{ v: "zz", in: [] }, null, { v: "q1", in: ["o0", 3] }, { v: "q7", lo: "1", hi: 5 }],
    names: { "q3=1": "x".repeat(200), "<img>": "y", "q3=2": 7 }, hide: ["q3=1", "q3=1", { a: 1 }], title: "あ".repeat(500), parts: { title: false }, unit: "n", join: "yes", extra: 1 }, ctx());
  assert.deepEqual([bad.id, bad.of, bad.by, bad.kind, bad.err, bad.top, bad.bins, bad.line, bad.unit, bad.join], ["g1", ["q3"], "", "", "sd", FIG_LIMITS.top, 0, null, "n", false]);
  assert.deepEqual(bad.where, [{ v: "q1", in: ["o0"] }, { v: "q7", lo: null, hi: 5 }]);
  assert.deepEqual([Object.keys(bad.names), bad.names["q3=1"].length, bad.hide, bad.title.length, bad.parts], [["q3=1"], FIG_LIMITS.name, ["q3=1"], FIG_LIMITS.title, { title: false, note: true, values: true }]);
  assert.ok(!("extra" in bad));
  assert.deepEqual(cleanFig(FORM, bad, ctx()), bad, "clean stays as it is");
  for (const raw of [null, 3, "x", [], {}, { of: "q1" }, { of: ["zz"] }]) assert.equal(cleanFig(FORM, raw, ctx()), null);
  assert.deepEqual(cleanFig(FORM, { of: [] }, ctx()).of, [], "a figure that has just been begun");
  assert.equal(newFigId(new Set(["g1", "g3"])), "g2");
  assert.deepEqual(usedBy(cleanFig(FORM, { of: ["q6.r1", "q6.r2"], by: "q5=o1", where: [{ v: "q1", in: ["o0"] }] }, ctx())), ["q6", "q5", "q1"]);
});

test("names and order: every item once, a step up or down, and questions that change places with the groups", () => {
  const def = cleanFig(FORM, { of: ["q6"], by: "q1" }, ctx()), sets = itemsOf(FORM, def, ROWS, ctx());
  assert.deepEqual(sets.map(s => [s.what, s.items.length]), [["vars", 2], ["answers", 5], ["groups", 2]]);
  assert.deepEqual(sets[1].items[0].keys, ["q6=c1"], "one key for the whole table");
  const two = cleanFig(FORM, { of: ["q3", "q4"], kind: "stack" }, ctx());
  assert.deepEqual(itemsOf(FORM, two, ROWS, ctx())[1].items[0].keys, ["q3=1", "q4=1"], "the same answer in both questions");
  const bar = cleanFig(FORM, { of: ["q2"] }, ctx()), items = itemsOf(FORM, bar, ROWS, ctx())[0].items;
  const down = cleanFig(FORM, { ...bar, order: moved(bar, items, 0, 1) }, ctx());
  assert.deepEqual(names(figureOf(FORM, down, ROWS, ctx())), ["変調雑音", "定常雑音", "残響", "その他"]);
  assert.deepEqual(itemsOf(FORM, { ...down, hide: ["q2=o0"] }, ROWS, ctx())[0].items.map(x => x.label), ["変調雑音", "定常雑音", "残響", "その他"], "a hidden one is still in the list");
  assert.equal(moved(bar, items, 0, -1), bar.order);
  const list = sourcesOf(FORM, ctx());
  assert.deepEqual(swapped(list, cleanFig(FORM, { of: ["q2"], by: "q1" }, ctx())), { of: ["q1"], by: "q2" });
  assert.equal(swapped(list, cleanFig(FORM, { of: ["q6"], by: "q1" }, ctx())), null);
  assert.equal(swapped(list, cleanFig(FORM, { of: ["q2"] }, ctx())), null);
});

test("figures to start with follow from the questions, never from how the answers turned out", () => {
  const some = suggestions(FORM, ctx());
  assert.deepEqual(some[0], { of: ["q3", "q4"], by: "", kind: "pair" }, "before and after");
  assert.ok(some.length <= 10 && new Set(some.map(x => x.kind)).size >= 7, "many kinds of figure");
  assert.deepEqual(new Set(some.map(x => JSON.stringify(x))).size, some.length);
  for (const x of some) { const { R } = make(x); assert.equal(R.kind, x.kind, JSON.stringify(x)); assert.ok(R.people > 0); }
  const other = ROWS.map(r => ({ ...r, answers: { ...r.answers, q3: 3, q4: 1 } }));
  assert.deepEqual(suggestions(FORM, ctx(other)), some);
  // A survey with one question has several figures of it; one with only text has none that says nothing
  const one = cleanForm({ title: "", quiz: { on: false }, items: [{ id: "a", type: "radio", title: "どちらの音が高く聞こえましたか。", vis: "teacher", options: opt("1つめ", "2つめ") }] });
  assert.deepEqual(suggestions(one, ctx([])).map(x => x.kind).sort(), ["bar", "column", "donut", "stack"]);
  // A quiz: the points and the share of right answers, then each question with its right answer picked out
  const quiz = suggestions(QUIZ, ctx(QUIZ_ROWS));
  assert.deepEqual(quiz.slice(0, 2).map(x => x.of[0]), ["$score", "$right"]);
  assert.deepEqual(quiz.slice(2), [["k1", "o0"], ["k2", "o1"], ["k3", "o0"]].map(([k, o]) => ({ of: [k], by: "", kind: "bar", mark: [`${k}=${o}`] })));
  // … with who they are, and how sure they were
  const more = cleanForm({ ...QUIZ, items: [...QUIZ.items, { id: "w", type: "radio", title: "楽器の経験", options: [{ id: "a", label: "ある" }, { id: "b", label: "ない" }] }, { id: "c", type: "scale", title: "自信の程度", lo: 1, hi: 5 }] });
  const seen = suggestions(more, ctx(QUIZ_ROWS)).map(x => `${x.of.join("+")} by ${x.by || "-"}: ${x.kind}`);
  for (const s of ["$score by w: box", "c+$score by -: scatter", "c by w: mean"]) assert.ok(seen.includes(s), `${s} in ${seen.join(", ")}`);
  assert.ok(!seen.some(s => /by k/.test(s)), "nobody is grouped by a graded question unasked");
  // The right answers that can be pointed out; not in a survey that is no quiz
  assert.deepEqual([rightOf(QUIZ, "k2"), rightOf(more, "c"), rightOf({ ...QUIZ, quiz: { on: false } }, "k2")], [["k2=o1"], [], []]);
});

test("the same questions handed out again bring the figures along, without what was written about last year's answers", () => {
  const def = cleanFig(FORM, { id: "g1", of: ["q3"], by: "q1", kind: "mean", title: "理解度", note: "今年は経験のある人が高めでした。", names: { "q1=o0": "経験あり" } }, ctx());
  const words = cleanFig(FORM, { id: "g2", of: ["q9"], names: { "q9=残響": "響き" }, hide: ["q9=面白い"], where: [{ v: "q9", in: ["残響"] }] }, ctx());
  const kept = [def, words].map(d => figForKeeping(FORM, d));
  assert.deepEqual([kept[0].note, kept[0].title, kept[0].names], ["", "理解度", { "q1=o0": "経験あり" }]);
  assert.deepEqual([kept[1].names, kept[1].hide, kept[1].where], [{}, [], []], "no word that a student wrote is kept");
  const last = { sid: "lastyear", at: 1000, form: FORM, figs: kept };
  assert.deepEqual(earlierFigs(FORM, "thisyear", [last], ctx([])), { figs: kept, at: 1000 });
  assert.equal(earlierFigs(FORM, "lastyear", [last], ctx([])).at, 0, "the same handout: nothing to tell");
  // A question that changed takes its figures with it; the others come
  const changed = cleanForm({ ...FORM, items: FORM.items.map(q => (q.id === "q3" ? { ...q, hi: 7 } : q)) });
  assert.deepEqual(earlierFigs(changed, "thisyear", [last], ctx([])).figs.map(d => d.of), [["q9"]]);
  // All of them deleted on purpose last time: none
  assert.equal(earlierFigs(FORM, "thisyear", [{ ...last, sid: "newer", at: 2000, figs: [] }, last], ctx([])), null);
  assert.equal(earlierFigs(FORM, "thisyear", [], ctx([])), null);
});

test("classes of a histogram have round widths and hold every value", () => {
  const c = classesOf([3, 12, 18, 25, 31, 44, 58, 60]);
  assert.deepEqual([c.w, c.edges], [20, [0, 20, 40, 60, 80]], "60 belongs to the last class, 60 up to 80");
  assert.deepEqual(classesOf([23 * 60, 23 * 60 + 30, 25 * 60], { unit: "clock" }).w % 5, 0);
  assert.equal(classesOf([1, 2, 3, 4], { whole: true }).w, 1);
  assert.equal(classesOf([1, 2, 3, 4], { width: 2 }).w, 2);
  assert.ok(classesOf([0, 1e6], { width: 1 }).edges.length < 70, "a width that would make a million classes");
  assert.deepEqual(classesOf([5, 5, 5]).edges.length, 2);
});

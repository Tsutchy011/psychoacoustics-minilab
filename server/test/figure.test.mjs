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
  suggestions, rightOf, earlierFigs, classesOf, playedIn, playedOf, seriesOf, styleOf, withStyle, drawnIn, drawsItself, notesNow, withNotes,
} from "../../js/survey/figure.js";
import { FORM, ROWS, QUIZ, QUIZ_ROWS, opt } from "./fixtures/figure-class.mjs";
import * as SOUND from "./fixtures/sound-class.mjs";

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
  assert.deepEqual(["q1", "q3", "q5", "q6", "q7", "q9"].map(id => first(of(id))), ["bar", "column", "bar", "likert", "hist", "cloud"]);
  assert.deepEqual([first(of("q2"), true), first(of("q3"), true), first(of("q7"), true), first(of("q3", "q4")), first(of("q3", "q7")), first(of("q3", "q4", "q7"))], ["stack", "stack", "box", "pair", "scatter", "corr"]);
  assert.ok(!kindsFor(of("q1"), true).includes("donut"));
  assert.deepEqual(kindsFor(of("q9")), ["cloud", "bar", "column"], "written answers");
  assert.ok(!kindsFor(of("q5")).includes("cloud"));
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

test("written answers are a word cloud at first; the words of one person are in it where a few words are asked for, or as chosen", () => {
  const form = cleanForm({ title: "音当て", items: [{ id: "s1", type: "short", title: "何の音？" }, { id: "s2", type: "paragraph", title: "感想" }] });
  const rows = [["水の音", "水の音が大きかった"], ["水", "大きい音だった"], ["雨の音", "雨の音に似ていた"], ["川が流れる音", ""], ["", "面白かった"]].map(([s1, s2]) => ({ answers: { ...(s1 ? { s1 } : {}), ...(s2 ? { s2 } : {}) } }));
  const words = (raw, more) => { const { R } = make(raw, { form, rows, more }); return [R.kind, R.cats.map((c, i) => c.label + R.bands[0].cells[i].k).join(" "), R.people]; };
  assert.deepEqual(words({ of: ["s1"] }), ["cloud", "水2 雨1 川1 流れる1", 4]);
  assert.deepEqual(words({ of: ["s1"], rare: "off" }), ["cloud", "水2", 4]);
  assert.deepEqual(words({ of: ["s2"] }), ["cloud", "音3 大きい2", 4], "in sentences: what two people or more wrote");
  assert.match(words({ of: ["s2"], rare: "on" })[1], /面白い1/);
  // Bars have what two people or more wrote, whatever was chosen for the cloud
  for (const rare of ["", "on"]) assert.deepEqual(words({ of: ["s1"], kind: "bar", rare }), ["bar", "水2", 4]);
  assert.deepEqual(words({ of: ["s1"], top: 2 }), ["cloud", "水2 雨1", 4]);
  // A word that the teacher took out on the other tab; no word is left
  assert.deepEqual(words({ of: ["s1"] }, { hide: id => (id === "s1" ? ["水", "流れる"] : []) })[1], "雨1 川1");
  const none = make({ of: ["s1"], rare: "off" }, { form, rows: rows.slice(2) }).R;
  assert.deepEqual([none.people, none.answered], [0, 2]);
  // Kept with the figure and part of its style; what is not known is left out
  assert.deepEqual([{ rare: "on" }, { rare: "off" }, { rare: "?" }, {}].map(x => cleanFig(form, { of: ["s1"], ...x }, ctx(rows)).rare), ["on", "off", "", ""]);
  const [s1, s2] = [{ of: ["s1"] }, { of: ["s2"], rare: "off" }].map(x => cleanFig(form, x, ctx(rows)));
  assert.equal(withStyle(form, s1, styleOf(s2), ctx(rows)).def.rare, "off");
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
  assert.deepEqual([Object.keys(bad.names), bad.names["q3=1"].length, bad.hide, bad.title.length, bad.parts], [["q3=1"], FIG_LIMITS.name, ["q3=1"], FIG_LIMITS.title, { title: false, stimulus: true, note: true, values: true }]);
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

// ---------------------------------------------------------------- what was played, and the right answers

const noted = (form, notes) => cleanForm({ ...form, items: form.items.map(it => ({ ...it, ...(notes[it.id] ? { stimulus: notes[it.id] } : {}), ...(it.rows ? { rows: it.rows.map(r => ({ ...r, ...(notes[`${it.id}.${r.id}`] ? { stimulus: notes[`${it.id}.${r.id}`] } : {}) })) } : {}) })) });

test("what was played stands with a figure: the text of the questionnaire, or the one written here; a grid says it by row", () => {
  const form = noted(SOUND.FORM, { e1: "水を注ぐ音", g1: "純音（1 kHz）", "g1.r2": "短い途切れ" }), c = ctx(SOUND.ROWS);
  const said = (raw, more) => { const def = cleanFig(form, raw, c); return playedOf(form, def, figureOf(form, def, SOUND.ROWS, c).vars, more).map(x => [x.id, x.v && x.v.row, x.text]); };
  assert.deepEqual(said({ of: ["e1"] }), [["e1", null, "水を注ぐ音"]]);
  assert.deepEqual(said({ of: ["e2"] }), []);
  assert.deepEqual(said({ of: ["e2"] }, { all: true }), [["e2", null, ""]], "where one can be written");
  assert.deepEqual(said({ of: ["e1"], stimulus: { e1: "水道の水" } }), [["e1", null, "水道の水"]]);
  assert.deepEqual(said({ of: ["e1"], stimulus: { e1: "" } }), [], "taken away here, though the questionnaire has it");
  // A grid: the question, then the rows in the order and under the names of the figure, without those that are hidden
  const grid = { of: ["g1"], stimulus: { "g1.r0": "途切れのない純音", "g1.r3": "雑音に重ねた純音" } };
  assert.deepEqual(said(grid), [["g1", null, "純音（1 kHz）"], ["g1.r2", "雑音なし・途切れあり", "短い途切れ"], ["g1.r0", "雑音なし・途切れなし", "途切れのない純音"], ["g1.r3", "雑音あり・途切れなし", "雑音に重ねた純音"]]);
  assert.deepEqual(said({ ...grid, hide: ["g1.r2", "g1.r3"] }).map(x => x[0]), ["g1", "g1.r0"]);
  assert.deepEqual(said({ of: ["g1.r3"], stimulus: grid.stimulus }).map(x => x[0]), ["g1", "g1.r3"]);
  // Several questions in one figure, and the ones that only make its groups
  assert.deepEqual(said({ of: ["e1", "e2"], stimulus: { e2: "缶を開ける音" } }).map(x => x[0]), ["e1", "e2"]);
  assert.deepEqual(said({ of: ["e2"], by: "e1" }), []);
  assert.deepEqual([...playedIn(form)].filter(e => e[1]), [["g1", "純音（1 kHz）"], ["g1.r2", "短い途切れ"], ["e1", "水を注ぐ音"]]);
  assert.deepEqual(playedOf(QUIZ, cleanFig(QUIZ, { of: ["$score"] }, ctx(QUIZ_ROWS)), figureOf(QUIZ, cleanFig(QUIZ, { of: ["$score"] }, ctx(QUIZ_ROWS)), QUIZ_ROWS, ctx(QUIZ_ROWS)).vars, { all: true }), []);
});

test("it is kept as a line or two under a question or a row that is there, and an old definition has none", () => {
  const def = cleanFig(SOUND.FORM, { of: ["e1"], stimulus: { e1: " 水を\n\n注ぐ音 ", e2: "あ".repeat(400), zz: "x", "g1.r0": "行", "g1.zz": "x", e3: 5, e4: "", constructor: "x" }, right: "yes" }, ctx(SOUND.ROWS));
  assert.deepEqual(Object.entries(def.stimulus).map(([k, s]) => [k, s.length]), [["e1", 6], ["e2", 300], ["g1.r0", 1]]);
  assert.deepEqual([def.stimulus.e1, def.right], ["水を\n注ぐ音", false]);
  assert.deepEqual(cleanFig(SOUND.FORM, def, ctx(SOUND.ROWS)), def);
  const old = cleanFig(SOUND.FORM, { of: ["e1"], stimulus: "水", parts: { title: true, note: false, values: true } }, ctx(SOUND.ROWS));
  assert.deepEqual([old.stimulus, old.right, old.parts], [{}, false, { title: true, stimulus: true, note: false, values: true }]);
});

test("the right answers: of a quiz its own, else those that the teacher marks as right; a mark alone says nothing", () => {
  const right = (raw, form = SOUND.FORM, rows = SOUND.ROWS) => figureOf(form, cleanFig(form, raw, ctx(rows)), rows, ctx(rows)).right;
  assert.deepEqual(right({ of: ["e1"], mark: ["e1=o7"] }), []);
  assert.deepEqual(right({ of: ["e1"], mark: ["e1=o7"], right: true }), ["e1=o7"]);
  assert.deepEqual(right({ of: ["e1"], mark: ["e2=o3", "e1=o7", "e1=o1"], right: true }), ["e1=o7", "e1=o1"], "only of the question that is drawn");
  assert.deepEqual(right({ of: ["k1"], mark: ["k1=o1"], right: true }, QUIZ, QUIZ_ROWS), ["k1=o0"], "a quiz knows better");
});

test("what was played and which answer is right come along to the next year; a text written anew in the questionnaire goes first", () => {
  const c = ctx(SOUND.ROWS), def = cleanFig(SOUND.FORM, { id: "g1", of: ["e1"], mark: ["e1=o7"], right: true, stimulus: { e1: "水を注ぐ音", e2: "缶を開ける音" }, note: "全員が正解しました。" }, c);
  const kept = figForKeeping(SOUND.FORM, def), last = { sid: "lastyear", at: 1000, form: SOUND.FORM, figs: [kept] };
  assert.deepEqual([kept.stimulus, kept.right, kept.mark, kept.note], [{ e1: "水を注ぐ音", e2: "缶を開ける音" }, true, ["e1=o7"], ""]);
  assert.deepEqual(earlierFigs(SOUND.FORM, "thisyear", [last], c).figs, [kept]);
  const form = noted(SOUND.FORM, { e1: "コップに水を注ぐ音" });
  assert.deepEqual(earlierFigs(form, "thisyear", [last], c).figs[0].stimulus, { e2: "缶を開ける音" }, "the questions asked are still the same");
  // … but what the teacher had put in its place on the page last year still stands
  assert.deepEqual(earlierFigs(form, "thisyear", [{ ...last, form }], c).figs[0].stimulus, { e1: "水を注ぐ音", e2: "缶を開ける音" });
});

test("notes for many questions at once: each figure takes what belongs to it, and is the same figure where nothing changes", () => {
  const c = ctx(SOUND.ROWS), form = noted(SOUND.FORM, { e2: "缶を開ける音" }), fig = raw => cleanFig(form, raw, c), put = (raw, list) => withNotes(form, fig(raw), list, c);
  const LIST = [{ id: "e1", stimulus: "水を注ぐ音", answer: ["o7"] }, { id: "e2", stimulus: "缶を開ける音", answer: ["o3"] }, { id: "g1.r1", stimulus: "雑音に重ねた純音" }];
  const one = put({ of: ["e1"], title: "見出し", note: "補足", kind: "donut", color: "3", parts: { values: false } }, LIST);
  assert.deepEqual([one.stimulus, one.mark, one.right], [{ e1: "水を注ぐ音" }, ["e1=o7"], true]);
  assert.deepEqual([one.title, one.note, one.kind, one.color, one.parts.values], ["見出し", "補足", "donut", "3", false], "the rest of it stays");
  // A text that the questionnaire has already is not written a second time, and one written here in its place goes
  assert.deepEqual(put({ of: ["e2"], stimulus: { e2: "缶" } }, LIST).stimulus, {});
  assert.deepEqual(put({ of: ["g1"] }, LIST).stimulus, { "g1.r1": "雑音に重ねた純音" });
  assert.deepEqual(put({ of: ["g1.r1"] }, LIST).stimulus, { "g1.r1": "雑音に重ねた純音" });
  // Several questions in one figure: what was played, but no right answer, as there would be one for each of them
  const two = put({ of: ["e1", "e3"], mark: ["e1=o2"] }, LIST);
  assert.deepEqual([two.stimulus, two.mark, two.right], [{ e1: "水を注ぐ音" }, ["e1=o2"], false]);
  // Nothing for this figure, or nothing new: the figure itself
  const other = fig({ of: ["e4"] }), done = fig(one);
  assert.equal(withNotes(form, other, LIST, c), other);
  assert.equal(withNotes(form, done, LIST, c), done);
  // Only one of the two; another right answer in place of the first; and none at all
  assert.deepEqual([put(one, [{ id: "e1", answer: ["o2", "o7"] }]).mark, put(one, [{ id: "e1", answer: ["o2", "o7"] }]).stimulus], [["e1=o2", "e1=o7"], { e1: "水を注ぐ音" }]);
  assert.deepEqual([put(one, [{ id: "e1", answer: [] }]).mark, put(one, [{ id: "e1", answer: [] }]).right], [[], false]);
  assert.deepEqual(put({ of: ["e1"], mark: ["e1=o2"] }, [{ id: "e1", answer: [] }]).mark, ["e1=o2"], "a colour that says nothing about the right answer stays");
  assert.deepEqual(put(one, [{ id: "e1", stimulus: "" }]).stimulus, {});
  // A quiz knows its right answers
  const quiz = withNotes(QUIZ, cleanFig(QUIZ, { of: ["k1"] }, ctx(QUIZ_ROWS)), [{ id: "k1", stimulus: "純音", answer: ["o1"] }], ctx(QUIZ_ROWS));
  assert.deepEqual([quiz.stimulus, quiz.mark, quiz.right], [{ k1: "純音" }, [], false]);
});

test("what is known now of every question: the words under the first figure that has its own, else those of the questionnaire", () => {
  const c = ctx(SOUND.ROWS), form = noted(SOUND.FORM, { e1: "水を注ぐ音", e2: "缶を開ける音" }), fig = raw => cleanFig(form, raw, c);
  const now = notesNow(form, [fig({ of: ["e1", "e2"], stimulus: { e1: "コップに注ぐ水の音" } }), fig({ of: ["e1"], stimulus: { e1: "水" }, mark: ["e1=o7"], right: true }), fig({ of: ["e3"], mark: ["e3=o1"] }), fig({ of: ["g1"], stimulus: { "g1.r2": "短い途切れ" } })]);
  assert.deepEqual(now.get("e1"), { text: "コップに注ぐ水の音", right: ["o7"] });
  assert.deepEqual(now.get("e2"), { text: "缶を開ける音", right: [] });
  assert.deepEqual(now.get("e3"), { text: "", right: [] }, "a colour alone does not say that the answer is right");
  assert.deepEqual([now.get("g1").text, now.get("g1.r2").text, now.size], ["", "短い途切れ", 11 + 4]);
  assert.deepEqual(notesNow(QUIZ, [cleanFig(QUIZ, { of: ["k1"], mark: ["k1=o1"], right: true }, ctx(QUIZ_ROWS))]).get("k1").right, []);
});

test("which figure shows a question or a row, and which questions get a figure without being asked for", () => {
  const is = (of, id) => drawnIn({ of }, id);
  assert.deepEqual([is(["e1"], "e1"), is(["e1"], "e2"), is(["g1"], "g1"), is(["g1"], "g1.r2"), is(["g1.r2"], "g1"), is(["g1.r2"], "g1.r1"), is(["e1", "e2"], "e2"), is(["e1#"], "e1"), is([], "e1")],
    [true, false, true, true, true, false, true, true, false]);
  assert.deepEqual(SOUND.FORM.items.map(it => it.id).filter(id => drawsItself(SOUND.FORM, id)), ["g1", "a1", "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"], "not the one that is answered in words of one's own, and no headings");
});

// ---------------------------------------------------------------- questions with the same choices, figures in one style

test("questions with the same choices are found: in one section, whatever stands between them, parted at the headings when asked", () => {
  const short = l => l.map(s => [s.ids.join(" "), s.nos.join(" "), s.type, s.section.title, s.head]);
  assert.deepEqual(short(seriesOf(SOUND.FORM)), [["e1 e2 e3 e4 e5 e6 e7 e8", "4 5 6 7 8 9 10 11", "dropdown", "環境音クイズ", ""]]);
  assert.deepEqual(short(seriesOf(SOUND.FORM, { by: "head" })), [["e1 e2 e3 e4", "4 5 6 7", "dropdown", "環境音クイズ", "①（そのままの音）"], ["e5 e6 e7 e8", "8 9 10 11", "dropdown", "環境音クイズ", "②（雑音駆動音声）"]]);
  assert.deepEqual(short(seriesOf(FORM)), [["q3 q4", "3 4", "scale", "第13回 ふりかえり", ""]], "a survey without sections");
  // Full- and half-width letters, spaces and the order of the choices do not count; another type, one more choice or Other do
  const q = (id, type, labels, more = {}) => ({ id, type, title: id, options: labels.map((label, i) => ({ id: id + i, label })), ...more }), form = items => cleanForm({ title: "", items });
  const found = (...items) => seriesOf(form(items)).map(s => s.ids.join(" "));
  assert.deepEqual(found(q("a", "radio", ["1 kHz", "はい"]), q("b", "radio", ["１ｋＨｚ", "はい "]), q("c", "radio", ["はい", "1 kHz"])), ["a b c"]);
  assert.deepEqual(found(q("a", "radio", ["A", "B"]), q("b", "dropdown", ["A", "B"]), q("c", "radio", ["A", "B", "C"]), q("d", "radio", ["A", "B"], { other: true }), q("e", "checkbox", ["A", "B"])), []);
  assert.deepEqual(found(q("a", "radio", ["A", "B"]), { id: "x", type: "paragraph", title: "理由" }, q("b", "radio", ["A", "B"]), q("c", "checkbox", ["A", "B"]), q("d", "checkbox", ["A", "B"])), ["a b", "c d"]);
  const scale = (id, lo, hi, more = {}) => ({ id, type: "scale", title: id, lo, hi, ...more });
  assert.deepEqual(found(scale("a", 1, 5, { loLabel: "弱い" }), scale("b", 1, 5), scale("c", 0, 5), scale("d", 1, 7), { id: "e", type: "rating", title: "", hi: 5 }, { id: "f", type: "rating", title: "", hi: 5, icon: "heart" }), ["a b", "e f"], "the same range");
  // Not across sections; not written answers and grids, which have figures of their own kind
  assert.deepEqual(found(q("a", "radio", ["A", "B"]), { id: "s", type: "section", title: "2" }, q("b", "radio", ["A", "B"])), []);
  const grid = id => ({ id, type: "grid", title: "", rows: opt("1番", "2番"), cols: opt("A", "B") }), text = id => ({ id, type: "short", title: "" });
  assert.deepEqual(found(grid("a"), grid("b"), text("c"), text("d")), []);
  // A heading without words does not part them
  const parted = form([q("a", "radio", ["A", "B"]), { id: "t", type: "text", title: "", desc: "説明" }, q("b", "radio", ["A", "B"])]);
  assert.deepEqual(seriesOf(parted, { by: "head" }).map(s => s.ids.join(" ")), ["a b"]);
});

test("one style for several figures: what each of them says about its own question stays", () => {
  const c = ctx(SOUND.ROWS), from = cleanFig(SOUND.FORM, { id: "g1", of: ["e1"], kind: "column", unit: "n", sort: "desc", top: 5, share: true, line: 12, size: "l", ratio: "16:9", color: "3", xName: "音の名前", yName: "人", flip: "v", err: "ci",
    parts: { title: true, stimulus: false, note: false, values: false }, title: "1番の音", mark: ["e1=o7"], right: true, note: "ほぼ全員が正解", stimulus: { e1: "水を注ぐ音" }, names: { "e1=o7": "水" }, hide: ["e1=o8"], order: ["e1=o7", "e1=o0"], by: "a1", where: [{ v: "a1", in: ["o0"] }] }, c);
  const mine = { id: "g2", of: ["e5"], title: "鐘", mark: ["e5=o2"], right: true, note: "鐘が難しい", stimulus: { e5: "教会の鐘" }, names: { "e5=o2": "鐘の音" }, hide: ["e5=o0"], order: ["e5=o3"], where: [{ v: "a1", in: ["o1"] }] };
  const to = cleanFig(SOUND.FORM, mine, c), before = JSON.stringify([from, to]);
  const { def, kept } = withStyle(SOUND.FORM, to, styleOf(from), c);
  assert.equal(kept, false);
  for (const k of ["kind", "unit", "sort", "top", "share", "line", "size", "ratio", "color", "xName", "yName", "flip", "err", "parts"]) assert.deepEqual(def[k], from[k], k);
  for (const k of ["id", "of", "by", "where", "title", "mark", "right", "note", "stimulus", "names", "hide", "order", "cut"]) assert.deepEqual(def[k], to[k], k);
  assert.equal(JSON.stringify([from, to]), before, "neither of the two is changed");
  assert.deepEqual(cleanFig(SOUND.FORM, def, c), def);
  // Asked for: the names, the order and the hidden choices, by what the choices are called
  const all = withStyle(SOUND.FORM, to, styleOf(from), c, { items: true }).def;
  assert.deepEqual([all.names, all.hide, all.order], [{ "e5=o7": "水" }, ["e5=o8"], ["e5=o7", "e5=o0"]]);
  assert.deepEqual([all.mark, all.stimulus, all.title], [to.mark, to.stimulus, to.title]);
});

test("choices in another order are found by their words when names and order are taken over", () => {
  const form = cleanForm({ title: "", items: [{ id: "a", type: "radio", title: "1", options: [{ id: "x", label: "高い" }, { id: "y", label: "低い" }], other: true }, { id: "b", type: "radio", title: "2", options: [{ id: "x", label: "低い" }, { id: "y", label: "高い" }], other: true }] });
  const c = ctx([]), from = cleanFig(form, { of: ["a"], names: { "a=x": "上がった", "a=~": "ほか" }, hide: ["a=y"], order: ["a=~", "a=x"] }, c);
  const { def } = withStyle(form, cleanFig(form, { of: ["b"] }, c), styleOf(from), c, { items: true });
  assert.deepEqual([def.names, def.hide, def.order], [{ "b=y": "上がった", "b=~": "ほか" }, ["b=x"], ["b=~", "b=y"]]);
});

test("a kind that a question cannot be drawn as leaves the figure with its own; what belongs to other answers does not come along", () => {
  const c = ctx(), style = raw => styleOf(cleanFig(FORM, raw, c), figureOf(FORM, cleanFig(FORM, raw, c), ROWS, c).kind), to = raw => cleanFig(FORM, raw, c);
  const hist = style({ of: ["q7"], kind: "hist", bins: 2, line: 3, unit: "n", color: "2", xName: "時間" }), got = withStyle(FORM, to({ of: ["q3"], kind: "stack" }), hist, c);
  assert.deepEqual([got.kept, got.def.kind, got.def.unit, got.def.color], [true, "stack", "n", "2"]);
  assert.deepEqual([got.def.bins, got.def.line, got.def.xName], [0, null, ""], "a width and a line on another scale mean nothing here");
  // The kind that is found by itself: the same questions find it too, others get the one that is seen
  assert.deepEqual([withStyle(FORM, to({ of: ["q4"], kind: "donut" }), style({ of: ["q3"] }), c).def.kind, withStyle(FORM, to({ of: ["q1"], kind: "donut" }), style({ of: ["q3"] }), c).def.kind], ["", "column"]);
  // A figure of two questions, and one with groups, take what suits them
  const two = withStyle(FORM, to({ of: ["q3", "q4"], kind: "pair" }), style({ of: ["q3"], kind: "box", dots: "on" }), c);
  assert.deepEqual([two.kept, two.def.kind, two.def.dots, two.def.of], [false, "box", "on", ["q3", "q4"]]);
  assert.equal(withStyle(FORM, to({ of: ["q1"], by: "q2" }), style({ of: ["q1"], kind: "donut" }), c).kept, true);
  // Numbers of no known kind: 50 ms is no width for another question
  const form = cleanForm({ title: "", items: ["a", "b"].map(id => ({ id, type: "short", title: id, valid: { kind: "number" } })) }), c0 = ctx([]);
  assert.equal(withStyle(form, cleanFig(form, { of: ["b"] }, c0), styleOf(cleanFig(form, { of: ["a"], bins: 50 }, c0)), c0).def.bins, 0);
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

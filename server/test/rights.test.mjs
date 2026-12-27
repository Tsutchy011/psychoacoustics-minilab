// Tests of the right answers that a teacher gives after the class (js/survey/rights.js), and of the figure made with them, the
// share of right answers of each row (the kind "rate" of js/survey/figure.js, its words and its picture).
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm, studentForm } from "../../js/survey/form.js";
import { says, choiceSaid, rightsOf, rightsFor, keyFrom, NONE } from "../../js/survey/rights.js";
import { aiMessages, answerSaid, askText, draftFrom, readReply, targetsOf } from "../../js/survey/stimulus.js";
import { analyse, listsIn, newDef, readText, mergeText, rightOf, trialsOf, withKnown } from "../../js/survey/analysis.js";
import { cleanFig, ctxOf, figureOf, notesNow, withNotes, suggestions, figForKeeping, styleOf, withStyle } from "../../js/survey/figure.js";
import { sourceWords, titleOf, resultText, shortText, howText, playedText, tableOf, csvLines, figWords, rateNames } from "../../js/survey/figure-text.js";
import { figSvg } from "../../js/survey/figure-chart.js";
import { FORM, NAMED, QUIZ, ROWS, TOLD, ONLY, OK, PLAYED, RIGHT, STEP, TITLE, WAY } from "./fixtures/pitch-class.mjs";
import * as SOUND from "./fixtures/sound-class.mjs";
import { wordsOf } from "./words.mjs";

const T = { ja: await wordsOf("ja"), en: await wordsOf("en") };
const asRead = s => String(s).replace(/\u00a0/g, " ");
const make = (raw, { form = FORM, rows = ROWS, lang = "ja", notes = null, right = null } = {}) => {
  const ctx = ctxOf(form, rows, { lang, words: sourceWords(T[lang]), ...(right ? { right } : {}) }), base = cleanFig(form, { of: ["g1"], ...raw }, ctx), def = notes ? withNotes(form, base, notes, ctx) : base;
  return { ctx, def, t: T[lang], R: figureOf(form, def, rows, ctx) };
};
const ids = m => Object.fromEntries([...m].map(([k, v]) => [k, v.join()]));
const EACH = Object.fromEntries(RIGHT.map((o, i) => ["g1.r" + (i + 1), o]));

test("words say an answer: another form of the same verb, one of the parts, or a word that only this answer has", () => {
  const ud = [{ id: "u", label: "上がった" }, { id: "d", label: "下がった" }], said = s => choiceSaid(s, ud);
  for (const s of ["大・上がる", "上がった", "2半音上がる", "大（上がる）", "中　上がります", "上がる・大"]) assert.equal(said(s), "u", s);
  for (const s of ["小・下がる", "半音下がった"]) assert.equal(said(s), "d", s);
  for (const s of ["", "1番", "大", "上がらない", "上がってから下がる", "上がりも下がりもしない", "上昇", "440 Hz"]) assert.equal(said(s), "", s);
  const heard = [{ id: "y", label: "聞こえた" }, { id: "n", label: "聞こえなかった" }];
  assert.deepEqual(["聞こえる", "聞こえない", "聞こえません"].map(s => choiceSaid(s, heard)), ["y", "n", "n"], "not the other way round");
  const five = [{ id: "a", label: "上がった" }, { id: "b", label: "少し上がった" }, { id: "c", label: "下がった" }];
  assert.deepEqual(["大・上がる", "少し上がった", "下がる"].map(s => choiceSaid(s, five)), ["", "b", "c"], "two of the answers could be meant: none");
  const en = [{ id: "u", label: "Went up" }, { id: "d", label: "Went down" }];
  assert.deepEqual(["large, up", "Small · down", "went", "upper"].map(s => choiceSaid(s, en)), ["u", "d", "", ""]);
  // What was heard is not what was played: 途切れあり is not 「途切れて聞こえた」, and a kind of sound is not a syllable
  assert.equal(choiceSaid("雑音なし・途切れあり", [{ id: "a", label: "途切れて聞こえた" }, { id: "b", label: "続いて聞こえた" }]), "");
  assert.equal(choiceSaid("段階3（/ba/ に近い）", [{ id: "a", label: "/ba/（バ）" }, { id: "b", label: "/da/（ダ）" }]), "");
  assert.ok(says("鳥のさえずり", "鳥のさえずり") && !says("鳥の声", "鳥のさえずり") && !says("鳥のはねおと", "鳥のさえずり"));
});

test("the right answers of the rows are found where a teacher has given them, once for all", () => {
  assert.deepEqual(ids(rightsOf(FORM)), {}, "1番, 2番 … say nothing");
  assert.deepEqual(ids(rightsOf(NAMED)), EACH, "the names in the results");
  assert.deepEqual(ids(rightsOf(QUIZ)), EACH, "a quiz");
  assert.deepEqual(ids(rightsOf({ ...QUIZ, quiz: { on: false } })), {}, "a quiz that is switched off has no right answers");
  const an = [{ right: { "g1.r1": "up", "g1.r2": "", "g1.r3": "gone" } }];
  assert.deepEqual(ids(rightsOf(FORM, { an })), { "g1.r1": "up", "g1.r2": "" }, "条件別に集計; what is no answer of the question is left out");
  const ctx = ctxOf(FORM, ROWS), told = withNotes(FORM, cleanFig(FORM, { of: ["g1"] }, ctx), TOLD, ctx);
  assert.deepEqual(ids(rightsOf(FORM, { figs: [told] })), EACH, "a figure");
  assert.deepEqual(ids(rightsOf(FORM, { figs: [{ ...told, mark: [], right: false }] })), EACH, "what was played there, if it says it of every row");
  assert.deepEqual(ids(rightsOf(FORM, { figs: [{ ...told, mark: [], right: false, stimulus: { ...told.stimulus, "g1.r4": "雑音だけ" } }] })), {}, "… of every one");
  assert.deepEqual(ids(rightsOf(FORM, { figs: [{ ...told, mark: ["g1.r1=dn"], right: true }] }))["g1.r1"], "dn", "what the teacher has marked comes before what words say");
  // A quiz decides, whatever a figure says
  assert.equal(ids(rightsOf(QUIZ, { figs: [{ ...told, mark: ["g1.r1=dn"] }] }))["g1.r1"], "up");
  // The figure of one row has its right answer under the question's name, as those of single questions
  const one = cleanFig(FORM, { of: ["g1.r2"], mark: ["g1=up"], right: true }, ctx);
  assert.deepEqual(ids(rightsOf(FORM, { figs: [one] })), { "g1.r2": "up" });
  assert.deepEqual(rightsFor(FORM, one)("g1.r2"), ["up"]);
  assert.deepEqual(rightsFor(FORM, told, id => (id === "g1.r1" ? ["dn"] : ["up"]))("g1.r1"), ["up"], "its own marks come before the page's");
  assert.deepEqual(keyFrom(FORM.items[0], id => rightsOf(FORM, { figs: [told] }).get(id)), { answer: Object.fromEntries(RIGHT.map((o, i) => ["r" + (i + 1), o])) });
  assert.equal(keyFrom(FORM.items[0], () => []), null);
});

const said = list => Object.fromEntries(list.map(i => [i.id.replace("g1.", ""), [i.stimulus, ...i.answer].join()]));
const WHOLE = Object.fromEntries(PLAYED.map((s, i) => ["r" + (i + 1), `${s},${RIGHT[i]}`])), BARE = Object.fromEntries(RIGHT.map((o, i) => ["r" + (i + 1), "," + o]));

test("the notes of the class give each row what was played and its right answer, without an AI", () => {
  const each = f => PLAYED.map((s, i) => f(s, i + 1));
  for (const [how, memo] of Object.entries({
    "a line for each": each((s, n) => `${n}番 ${s}`).join("\n"), "numbers only": each((s, n) => `${n}. ${s}`).join("\n"), "in one line": each((s, n) => `${n}番 ${s}`).join("、"),
    "from a table": each((s, n) => `${n}\t${s}`).join("\n"), "with the question": "Q1\n" + each((s, n) => `${n}番：${s}`).join("\n"),
  })) assert.deepEqual(said(draftFrom(FORM, memo)), WHOLE, how);
  // Only the right answers: nothing to say under the figure
  assert.deepEqual(said(draftFrom(FORM, "1番 上がった、2番 上、3番 下がった")), { r1: ",up", r2: ",up", r3: ",dn" });
  assert.deepEqual(said(draftFrom(FORM, `1〜12番：${WAY.join("、")}`)), BARE);
  assert.deepEqual(said(draftFrom(FORM, "1番 大、2番 中")), { r1: "大", r2: "中" }, "no word on up or down: no right answer");
  // Where the same numbers are in two questions, only the one that the notes are about
  const two = cleanForm({ title: "", items: ["a", "b"].map(id => ({ ...FORM.items[0], id })) });
  assert.deepEqual([draftFrom(two, "1番 上がった、2番 下がった").length, draftFrom(two, "1番 上がった、2番 下がった", "b").map(i => i.id + i.answer)], [0, ["b.r1up", "b.r2dn"]]);
  assert.deepEqual(said(draftFrom(QUIZ, "1番 大・下がる")), { r1: "大・下がる" }, "a quiz has its own");
  assert.deepEqual(said(draftFrom(SOUND.FORM, "まず聴いてみる\n1番 雑音なし・途切れなし\n3番 雑音なし・途切れあり")), { r0: "雑音なし・途切れなし", r2: "雑音なし・途切れあり" }, "what was heard is not what was played");
});

test("lists in the order of the rows: 正答：上 上 下 …, as 条件別に集計 takes them", () => {
  const list = (text, form = FORM, only = "") => said(listsIn(form, text, only)), Right = `正答：${WAY.join(" ")}`;
  for (const text of [Right, `正解：${WAY.map(s => s + "がる").join("、")}`, WAY.join(""), WAY.join(" "), `Q1 正答：${WAY.join("")}`, `Answers: ${RIGHT.map(o => (o === "up" ? 1 : 2)).join(" ")}`]) assert.deepEqual(list(text), BARE, text);
  assert.deepEqual(list(`音程のずれ：${STEP.join(" ")}\n${Right}`), Object.fromEntries(STEP.map((s, i) => ["r" + (i + 1), `${s},${RIGHT[i]}`])), "with a condition");
  assert.deepEqual(list(`${Right.slice(0, -1)}―`), Object.fromEntries(Object.entries(BARE).slice(0, 11)), "a trial without a right answer");
  for (const text of ["", "正答：上 上 下", `Q2 ${Right}`, "正答：" + "右".repeat(12), PLAYED.map((s, i) => `${i + 1}番 ${s}`).join("\n"), "きょうの授業のまとめ：音の高さ"]) assert.deepEqual(list(text), {}, text);
  // Eight questions with the same choices are such a list too; notes with numbers are not
  assert.deepEqual(list("正解：海、缶、ガラス、鳥、教会、足音、ニワトリ、時計", SOUND.FORM), {}, "one of the words is none of the choices");
  assert.deepEqual(list("正解：水、缶、ガラス、鳥、教会、足音、ニワトリ、時計", SOUND.FORM), Object.fromEntries([7, 3, 1, 5, 2, 0, 6, 4].map((o, i) => ["e" + (i + 1), ",o" + o])));
  assert.deepEqual(list("①：水を注ぐ、缶を開ける、水を注ぐ、缶を開ける\n② 雑音駆動音声：鐘、足音、ニワトリ、時計", SOUND.FORM), {});
  // Two questions with as many rows: only where the number of the question, or the page, says which one is meant
  const two = cleanForm({ title: "", items: ["a", "b"].map(id => ({ ...FORM.items[0], id })) });
  assert.deepEqual([listsIn(two, Right).length, listsIn(two, `Q2 ${Right}`)[0].id, listsIn(two, Right, "b")[0].id], [0, "b.r1", "b.r1"]);
});

test("an AI's reply may have the right answer of a row; one that only says what was played gives it by its words", () => {
  const read = v => said(readReply(FORM, { stimuli: v }).items);
  assert.deepEqual(read(PLAYED.map((s, i) => ({ q: "Q1", row: `${i + 1}番`, stimulus: s, answer: "" }))), WHOLE);
  assert.deepEqual(read([{ q: "Q1", row: "1番", stimulus: "大", answer: "上がった" }, { q: "Q1", row: "2番", stimulus: "中", answer: "下" }, { id: "g1.r3", stimulus: "小", answer: "下がった" }]), { r1: "大,up", r2: "中,dn", r3: "小,dn" });
  assert.deepEqual(read([{ q: "Q1", stimulus: ["大", "中"], answer: ["上がった", "上がった", "下がった"] }]), { r1: "大,up", r2: "中,up", r3: ",dn" }, "the rows at once");
  assert.deepEqual(read([{ q: "Q1", stimulus: "2つの純音", answer: { "1番": "上がった", "3番": "下がった" } }]), { g1: "2つの純音", r1: ",up", r3: ",dn" });
  assert.deepEqual(read([{ q: "Q1", row: "1番", stimulus: "大", answer: "わからない" }]), { r1: "大" });
  assert.deepEqual(said(readReply(QUIZ, [{ q: "Q1", row: "1番", stimulus: "大・下がる", answer: "下がった" }]).items), { r1: "大・下がる" });
  const [, row] = targetsOf(FORM);
  assert.deepEqual([answerSaid(row, "大・上がる"), answerSaid(row, "大"), answerSaid(targetsOf(QUIZ)[1], "大・上がる"), answerSaid(targetsOf(SOUND.FORM)[7], "水を注ぐ音")], [["up"], [], [], []], "only of a row, and not in a quiz");
  // The request shows which answers the rows have
  assert.match(askText(FORM, "", "ja"), /Q1：2つめの純音の高さはどう聞こえましたか？［選択肢：上がった ／ 下がった］\n　行：1番 ／ 2番/);
  // A question that only asks how something sounded has no right answer, and another AI is told so. The small one of this server is
  // not even asked: shown the columns, it made right answers up
  for (const [lang, line] of [["ja", /^- 行のある設問の answer は、その行の正解です。.*正解が決まっていない設問では "" /m], ["en", /^- Where a question has rows, answer is the right answer of that row\. A question that has none.* gets ""/m]]) {
    const own = aiMessages(FORM, "", lang)[1].content;
    assert.match(askText(FORM, "", lang), line);
    assert.ok(!line.test(own) && !own.includes("上がった") && own.includes("1番 ／ 2番".replaceAll("／", lang === "ja" ? "／" : "/")), "the rows, without their columns");
    assert.doesNotMatch(askText({ ...FORM, items: FORM.items.filter(q => q.type !== "grid") }, "", lang), line, "no rows, no word about them");
  }
});

test("条件別に集計 counts with the right answers of the page, and takes its conditions from what was played", () => {
  const map = new Map(TOLD.map(x => [x.id, x])), known = id => (map.get(id) || {}).answer || [], said = id => (map.get(id) || {}).stimulus || "";
  const bare = newDef(FORM, "g1"), def = newDef(FORM, "g1", { said }), trials = trialsOf(FORM, ["g1"]);
  assert.deepEqual([bare.conds, bare.x], [[], "trial"], "1番, 2番 … tell nothing");
  assert.deepEqual([def.conds.map(c => c.levels), def.x, def.by, def.right], [[["大", "中", "小"], ["上がる", "下がる"]], "c0", "c1", {}]);
  assert.equal(newDef(FORM, "g1", { said: id => (id === "g1.r3" ? "" : said(id)) }).conds.length, 0, "only where every trial has its text");
  const full = withKnown(FORM, def, known), r = analyse(FORM, full, ROWS), mean = i => Math.round(r.cells[i].reduce((a, c) => a + c.mean, 0) / 2);
  assert.deepEqual(trials.map(tr => rightOf(full, tr)), RIGHT);
  assert.deepEqual([0, 1, 2].map(mean), [96, 88, 73], "大, 中, 小");
  assert.deepEqual(def.right, {}, "nothing is copied into it: a right answer that is taken back is gone here, too");
  // What is written there itself comes first; "" is 「なし」
  const own = withKnown(FORM, { ...def, right: { "g1.r1": "dn", "g1.r2": "" } }, known);
  assert.deepEqual(trials.slice(0, 3).map(tr => rightOf(own, tr)), ["dn", "", "dn"]);
  assert.equal(withKnown(FORM, def, () => []), def);
  assert.equal(withKnown(QUIZ, def, () => ["dn"]), def, "a quiz knows them");
  // And the other way round: pasted there, they are known to the figures
  const pasted = mergeText(FORM, bare, readText(`音程のずれ：${STEP.join(" ")}\n正答：${WAY.join(" ")}`, trials)).def;
  assert.deepEqual(ids(rightsOf(FORM, { an: [pasted] })), EACH);
});

test("nothing of a survey for the classes on hearing /ba/ and /da/, or on what was heard, is taken for a right answer", () => {
  assert.deepEqual(ids(rightsOf(SOUND.FORM)), {});
  const ba = cleanForm({ v: 1, title: "x", items: [{ id: "g1", type: "grid", title: "どちらに聞こえましたか？", rows: [1, 2, 3].map(n => ({ id: "r" + n, label: n + "番" })), cols: [{ id: "a", label: "/ba/（バ）" }, { id: "b", label: "/da/（ダ）" }], resRows: [1, 2, 3].map(n => ({ id: "r" + n, label: `段階${n}` })) }] });
  assert.deepEqual(ids(rightsOf(ba)), {});
});

test("the share of right answers of every row: the first kind where they are known, and never where they are not", () => {
  const none = make({});
  assert.deepEqual([none.R.kind, none.R.kinds], ["stack", ["stack", "heat"]], "as it always was");
  const { R, def } = make({}, { notes: TOLD });
  assert.deepEqual([R.kind, R.kinds], ["rate", ["rate", "stack", "heat"]]);
  assert.deepEqual(R.bands[0].cells.map(c => [c.k, c.n]), OK.map(k => [k, 12]));
  assert.deepEqual(R.bands[0].cells.map(c => Math.round(c.p)), [100, 58, 92, 58, 100, 92, 100, 58, 92, 92, 100, 83]);
  assert.equal(def.kind, "", "the figure keeps its automatic kind");
  assert.equal(make({ kind: "stack" }, { notes: TOLD }).R.kind, "stack", "what the teacher chose stays");
  assert.equal(make({ kind: "rate" }).R.kind, "stack", "without right answers there is no such figure");
  // Names of the results, a quiz, and what is known elsewhere on the page
  assert.equal(make({}, { form: NAMED }).R.kind, "rate");
  assert.equal(make({}, { form: QUIZ }).R.kind, "rate");
  assert.equal(make({}, { right: id => (id.startsWith("g1.") ? ["up"] : []) }).R.bands[0].cells[2].k, 1);
  // Those without a right answer are left out, and said to be
  const some = make({}, { notes: ONLY.slice(0, 10) });
  assert.deepEqual([some.R.cats.length, some.R.left.map(v => v.row)], [10, ["11番", "12番"]]);
  assert.equal(make({}, { notes: ONLY.slice(0, 1) }).R.kind, "stack", "one is no comparison");
  assert.equal(make({ hide: ["g1.r1"] }, { notes: TOLD }).R.cats.length, 11, "a hidden row stays hidden");
  assert.deepEqual(make({ sort: "asc" }, { notes: TOLD }).R.cats.slice(0, 3).map(c => c.label), ["2番", "4番", "8番"]);
});

test("who left a row out is not counted there; by groups, the shares are those of the group", () => {
  const rows = ROWS.map((r, i) => (i < 4 ? { answers: { g1: Object.fromEntries(Object.entries(r.answers.g1).slice(0, 6)) } } : r)), { R } = make({}, { rows, notes: TOLD });
  assert.deepEqual(R.bands[0].cells.map(c => c.n), [12, 12, 12, 12, 12, 12, 8, 8, 8, 8, 8, 8]);
  const form = cleanForm({ ...FORM, items: [...FORM.items, { id: "w1", type: "radio", title: "楽器の経験", options: [{ id: "y", label: "ある" }, { id: "n", label: "ない" }] }] });
  const by = make({ by: "w1" }, { form, rows: ROWS.map((r, i) => ({ answers: { ...r.answers, w1: i % 3 ? "n" : "y" } })), notes: TOLD });
  assert.equal(by.R.kind, "rate");
  assert.deepEqual(by.R.bands.map(b => b.n), [4, 8]);
  assert.equal(by.R.bands[0].cells[1].k + by.R.bands[1].cells[1].k, OK[1]);
  assert.match(resultText(by.R, by.def, by.t).join(""), /^全体の正答率は、「ある」と答えた人で \d+%、「ない」と答えた人で \d+%です。$/);
});

test("several ticks in a row have to be just the right ones; separate questions can be compared too, but keep their usual figure", () => {
  const form = cleanForm({ v: 1, title: "x", items: [{ id: "g1", type: "checkgrid", title: "聞こえた楽器", rows: [{ id: "r1", label: "1番" }, { id: "r2", label: "2番" }], cols: ["ピアノ", "フルート", "ドラム"].map((label, i) => ({ id: "c" + i, label })) }] });
  const rows = [["c0", "c1"], ["c0"], ["c0", "c1", "c2"], ["c1", "c0"]].map(a => ({ answers: { g1: { r1: a, r2: ["c2"] } } }));
  const { R } = make({}, { form, rows, notes: [{ id: "g1.r1", answer: ["c0", "c1"] }, { id: "g1.r2", answer: ["c2"] }] });
  assert.deepEqual([R.kind, ...R.bands[0].cells.map(c => c.k)], ["rate", 2, 4]);
  const known = id => (SOUND.RIGHT[id] ? [SOUND.RIGHT[id]] : []), eight = ["e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"], q = make({ of: eight }, { form: SOUND.FORM, rows: SOUND.ROWS, right: known });
  assert.ok(q.R.kind !== "rate" && q.R.kinds.at(-1) === "rate", q.R.kinds.join());
  const r = make({ of: eight, kind: "rate" }, { form: SOUND.FORM, rows: SOUND.ROWS, right: known });
  assert.deepEqual(r.R.bands[0].cells.map(c => c.k), eight.map(id => SOUND.COUNTS[id][SOUND.FORM.items.find(i => i.id === id).options.findIndex(o => o.id === SOUND.RIGHT[id])]));
  assert.equal(titleOf(r.R, r.def, r.t), "設問ごとの正答率");
});

test("in words: how many were right in all, where the most and the fewest, and in brackets what was played or the right answer", () => {
  const told = make({}, { notes: TOLD }), only = make({}, { notes: ONLY }), en = make({}, { notes: ONLY, lang: "en" });
  assert.equal(titleOf(told.R, told.def, told.t), `「${TITLE}」の正答率`);
  assert.equal(titleOf(told.R, { ...told.def, title: "上がったか、下がったか" }, told.t), "上がったか、下がったか");
  assert.deepEqual(resultText(told.R, told.def, told.t).map(asRead), ["全体の正答率は 85% です。", "最も高いのは「1番」・「5番」・「7番」 ほか1つ（100%）、最も低いのは「2番」・「4番」・「8番」（58%）です。"]);
  assert.deepEqual(resultText(en.R, en.def, en.t).map(asRead)[0], "Overall, 85% of the answers were right.");
  assert.equal(shortText(told.R, told.def, told.t)[0] ?? shortText(told.R, told.def, told.t), resultText(told.R, told.def, told.t)[0]);
  const names = x => x.R.cats.slice(0, 2).map(c => figWords(x.R, x.def, x.t).cat(c));
  assert.deepEqual([names(told), names(only), names(en)], [["1番（大・上がる）", "2番（中・上がる）"], ["1番（上がった）", "2番（上がった）"], ["1番 (上がった)", "2番 (上がった)"]]);
  assert.deepEqual([howText(told.R, told.def, told.t), howText(only.R, only.def, only.t)], [["（ ）の中は、流した音です。"], ["（ ）の中は、正解です。"]]);
  assert.deepEqual(playedText(FORM, told.R, told.def, told.t), [], "not said twice");
  const stack = make({ kind: "stack" }, { notes: TOLD });
  assert.equal(playedText(FORM, stack.R, stack.def, stack.t).length, 12);
  // Long words stay under the figure
  const long = make({}, { notes: TOLD.map((n, i) => ({ ...n, stimulus: `1000 Hz の純音のあとに、${PLAYED[i]}純音を 0.5 秒流しました` })) });
  assert.deepEqual([names(long)[0], playedText(FORM, long.R, long.def, long.t).length, howText(long.R, long.def, long.t)], ["1番（上がった）", 12, ["（ ）の中は、正解です。"]]);
  // Names of the results that say it themselves; two rows with the same one are told apart
  const named = make({}, { form: NAMED });
  assert.deepEqual(named.R.cats.slice(0, 4).map(c => rateNames(named.R, named.def, named.t).get(c.id).full), ["大・上がる（1番）", "大・下がる（3番）", "大・下がる（9番）", "大・上がる（11番）"]);
  assert.deepEqual(howText(named.R, named.def, named.t), []);
  const some = make({}, { notes: ONLY.slice(0, 10) });
  assert.match(howText(some.R, some.def, some.t).join(""), /正解の決まっていない「11番」・「12番」は入れていません。/);
});

test("the table and the CSV have the right answer, how many had it, and the share", () => {
  const { R, def, t } = make({}, { notes: TOLD }), table = tableOf(R, def, t), csv = csvLines(R, def, t, { title: "x" });
  assert.deepEqual(table.head, ["項目", "正解", "正答率", "正解した人数"]);
  assert.deepEqual(table.rows[1], ["2番（中・上がる）", "上がった", "58.3%", "7/12"]);
  const at = csv.findIndex(l => l[0] === "項目");
  assert.deepEqual(csv.slice(at, at + 3).map(l => l.slice(0, 5)), [["項目", "正解", "正解した人数", "回答者数", "正答率 (%)"], ["1番（大・上がる）", "上がった", 12, 12, 100], ["2番（中・上がる）", "上がった", 7, 12, 58.3333]]);
});

test("the axis of a share of right answers always ends at 100 %", () => {
  const rows = ROWS.map(r => ({ answers: { g1: Object.fromEntries(Object.entries(r.answers.g1).map(([k, v], i) => [k, i === 1 && RIGHT[1] === v ? v : RIGHT[i] === "up" ? "dn" : "up"])) } }));
  for (const flip of ["", "v"]) {
    const { R, def, t } = make({ kind: "rate", flip }, { rows, notes: ONLY });
    assert.match(figSvg(R, def, { words: figWords(R, def, t) }), />100%</, flip);
    assert.ok(R.bands[0].cells.every(c => c.p < 60));
  }
});

test("what the teacher gives for the rows is kept with the figure: for the other devices, for another year, and through a new style", () => {
  const { def, ctx } = make({}, { notes: ONLY });
  assert.deepEqual([def.right, def.mark.length, def.mark[0]], [true, 12, "g1.r1=up"]);
  assert.equal(withNotes(FORM, def, ONLY, ctx), def, "the same again changes nothing");
  assert.deepEqual(cleanFig(FORM, JSON.parse(JSON.stringify(def)), ctx), def);
  assert.deepEqual(figForKeeping(FORM, def).mark, def.mark);
  const styled = withStyle(FORM, def, styleOf(cleanFig(FORM, { of: ["g1"], color: "4" }, ctx)), ctx).def;
  assert.deepEqual([styled.color, styled.right, styled.mark.length], ["4", true, 12]);
  // "None" is an answer too: it holds against what the words say
  const no = withNotes(NAMED, cleanFig(NAMED, { of: ["g1"] }, ctxOf(NAMED, ROWS)), RIGHT.map((_, i) => ({ id: "g1.r" + (i + 1), answer: [] })), ctxOf(NAMED, ROWS));
  assert.deepEqual([no.mark[0], figureOf(NAMED, no, ROWS, ctxOf(NAMED, ROWS)).kind], [`g1.r1=${NONE}`, "stack"]);
  // What is known now, for the dialog
  assert.deepEqual(notesNow(FORM, [def]).get("g1.r3").right, ["dn"]);
  assert.deepEqual(notesNow(NAMED, []).get("g1.r1").right, ["up"]);
  assert.deepEqual(notesNow(QUIZ, []).get("g1.r1").right, [], "a quiz has its own");
});

test("a figure of right answers is among the first ideas, where they are known", () => {
  const ideas = (form, more = {}) => suggestions(form, ctxOf(form, ROWS, { words: sourceWords(T.ja), ...more })).map(x => [x.of.join(), x.kind].join());
  assert.equal(ideas(NAMED)[0], "g1,rate");
  assert.ok(ideas(FORM).every(x => !x.endsWith("rate")));
  assert.equal(ideas(FORM, { right: id => (id.startsWith("g1.r") ? ["up"] : []) })[0], "g1,rate");
});

test("students get none of it", () => {
  const s = JSON.stringify(studentForm(QUIZ));
  assert.doesNotMatch(s, /"answer"/);
});

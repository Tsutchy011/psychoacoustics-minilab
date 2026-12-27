// Tests of the pictures to hand out after class, one for each section of a survey (js/survey/section-report.js): which figures
// stand on which sheet, in one or two columns, what is written under them, and what never gets there by itself (the words
// that students wrote). The class of 24 is fixtures/sound-class.mjs.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIGHT } from "../../js/charts.js";
import { cleanForm, namedPages, sectionsOf } from "../../js/survey/form.js";
import { cleanFig, cleanLook, firstFig, lookBeside, seriesOf, withLook } from "../../js/survey/figure.js";
import { sourceWords } from "../../js/survey/figure-text.js";
import { cleanSheet, colsOf, figsIn, sheetScale, sheetsOf, sheetSvg, withoutFig } from "../../js/survey/section-report.js";
import { FORM, ROWS, RIGHT, PLAYED } from "./fixtures/sound-class.mjs";
import { FORM as CLASS, ROWS as CLASS_ROWS, QUIZ, QUIZ_ROWS } from "./fixtures/figure-class.mjs";
import { combineTemplates } from "../../survey/combine.js";
import { wordsOf, ODD } from "./words.mjs";

const T = { ja: await wordsOf("ja"), en: await wordsOf("en") };
const ctxOf = (rows = ROWS, lang = "ja") => ({ rows, lang, words: sourceWords(T[lang]) });
const figs = (list, form = FORM, rows = ROWS) => list.map((raw, i) => cleanFig(form, { id: "g" + (i + 1), ...raw }, ctxOf(rows)));
/** A figure for each of the eight sounds, with its right answer and what was played. */
const EIGHT = figs(Object.entries(RIGHT).map(([id, o]) => ({ of: [id], mark: [`${id}=${o}`], right: true, stimulus: { [id]: PLAYED[id] } })));
const keys = list => list.map(s => [s.title, s.figs.map(f => f.key).join(" ")]);
const draw = (sheet, raw = {}, { form = FORM, rows = ROWS, lang = "ja", ...more } = {}) => sheetSvg(form, sheet, T[lang], { ctx: ctxOf(rows, lang), options: cleanSheet(raw), day: "2026年12月25日", ...more });
const linesOf = svg => [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, " ").replace(/\u00a0/g, " "));
const wordsIn = svg => linesOf(svg).join("").replace(/\s/g, "");
const sizeOf = svg => svg.match(/^<svg viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);
function wellFormed(svg) {
  const open = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|#39|#\d+);)/g)) {
    assert.ok(m[2], `stray character in …${svg.slice(Math.max(0, m.index - 60), m.index + 40)}…`);
    if (m[1]) assert.equal(open.pop(), m[2]); else if (!m[4]) open.push(m[2]);
  }
  assert.deepEqual(open, []);
}

test("one sheet for each section, with every question on it, before any figure has been made", () => {
  const list = sheetsOf(FORM, [], ctxOf());
  assert.deepEqual(keys(list), [["まず聴いてみる", "q:g1"], ["音韻修復", "q:a1"], ["環境音クイズ", "q:e1 q:e2 q:e3 q:e4 q:e5 q:e6 q:e7 q:e8"]], "what was written (a2) is not among them");
  assert.deepEqual(list[2].figs.map(f => [f.no, f.made]), [4, 5, 6, 7, 8, 9, 10, 11].map(n => [n, false]));
  assert.deepEqual(list[2].figs.map(f => f.head), ["①（そのままの音）", "", "", "", "②（雑音駆動音声）", "", "", ""]);
  // A survey without sections is one sheet under its own title; numbers and times are figures, words are not
  assert.deepEqual(keys(sheetsOf(CLASS, [], ctxOf(CLASS_ROWS))), [["第13回 ふりかえり", "q:q1 q:q2 q:q3 q:q4 q:q5 q:q6 q:q7 q:q8"]]);
});

test("a question with a figure stands there as the teacher made it; the others get the usual one, in the same style where the choices are the same", () => {
  const made = figs([{ of: ["e2"], kind: "column", color: "3", title: "2番の音", mark: ["e2=o3"], right: true }, { of: ["a2"], kind: "cloud" }, { of: ["a1"] }, { of: ["a1"], by: "e5" }]), list = sheetsOf(FORM, made, ctxOf());
  assert.deepEqual(keys(list), [["まず聴いてみる", "q:g1"], ["音韻修復", "f:g3 f:g4 f:g2"], ["環境音クイズ", "q:e1 f:g1 q:e3 q:e4 q:e5 q:e6 q:e7 q:e8"]], "written answers only where a figure of them was made; two figures of one question both stand there");
  const sound = list[2].figs;
  assert.deepEqual(sound.map(f => [f.def.kind, f.def.color]), Array.from({ length: 8 }, () => ["column", "3"]));
  assert.deepEqual(sound.map(f => [f.def.title, f.def.right]), sound.map(f => (f.made ? ["2番の音", true] : ["", false])), "its title and its right answer are its own");
  assert.equal(made.length, 4, "no figure was made for the page");
  // Someone's own style of a part of the class is no example for the others
  assert.equal(firstFig(FORM, "e1", figs([{ of: ["e2"], kind: "donut", where: [{ v: "a1", in: ["o0"] }] }]), ctxOf()).kind, "");
  // In a quiz the right answer is picked out without being asked for
  assert.deepEqual(firstFig(QUIZ, "k2", [], ctxOf(QUIZ_ROWS)).mark, ["k2=o1"]);
});

test("a figure of several questions stands with the last of them, and takes the place of their own; points of a quiz come last", () => {
  const both = figs([{ of: ["e1", "e2", "e3", "e4"] }, { of: ["a1", "e6"] }, { of: [] }]);
  assert.deepEqual(keys(sheetsOf(FORM, both, ctxOf())), [["まず聴いてみる", "q:g1"], ["音韻修復", "q:a1"], ["環境音クイズ", "f:g1 q:e5 f:g2 q:e7 q:e8"]]);
  const rows = figs([{ of: ["g1.r0", "g1.r2"] }]);
  assert.deepEqual(keys(sheetsOf(FORM, rows, ctxOf()))[0], ["まず聴いてみる", "f:g1"]);
  const quiz = figs([{ of: ["$score"] }, { of: ["k3"] }], QUIZ, QUIZ_ROWS);
  assert.deepEqual(keys(sheetsOf(QUIZ, quiz, ctxOf(QUIZ_ROWS))), [["小テスト", "q:k1 q:k2 f:g2 f:g1"]]);
});

test("a section with headings can be parted into one sheet for each of them", () => {
  const list = sheetsOf(FORM, EIGHT, ctxOf(), { split: true });
  assert.deepEqual(keys(list), [["まず聴いてみる", "q:g1"], ["音韻修復", "q:a1"], ["環境音クイズ　①（そのままの音）", "f:g1 f:g2 f:g3 f:g4"], ["環境音クイズ　②（雑音駆動音声）", "f:g5 f:g6 f:g7 f:g8"]]);
  assert.equal(new Set(list.map(s => s.id)).size, 4);
  assert.ok(list.every(s => s.figs.every(f => !f.head)), "the heading is in the title");
  // Questions before the first heading, and a heading with nothing to show
  const q = id => ({ id, type: "radio", title: id, options: [{ id: "x", label: "A" }, { id: "y", label: "B" }] });
  const form = cleanForm({ title: "T", items: [q("a"), { id: "h1", type: "text", title: "見出し1" }, { id: "w", type: "paragraph", title: "感想" }, { id: "h2", type: "text", title: "見出し2" }, q("b")] }), c = ctxOf([]);
  assert.deepEqual(keys(sheetsOf(form, [], c, { split: true })), [["T", "q:a"], ["T　見出し2", "q:b"]]);
  assert.deepEqual(sheetsOf(form, [], c)[0].figs.map(f => f.head), ["", "見出し2"]);
});

test("a survey put together from templates: its first section is called by the heading that it begins with", () => {
  const q = (id, title) => ({ id, type: "radio", title, options: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }] }), text = (id, title) => ({ id, type: "text", title });
  const tpl = (title, ...items) => ({ form: { title, items } });
  const form = cleanForm(combineTemplates([
    tpl("まず聴いてみる（第11回）", q("a", "1番"), q("b", "2番")), tpl("音韻修復（第11回）", q("c", "聞こえましたか")),
    tpl("環境音クイズ（第11回）", text("t1", "①"), q("d", "3番"), text("t2", "②"), q("e", "4番")),
  ], { name: "第11回 聴覚心理学" }).form), c = ctxOf([]);
  assert.equal(sectionsOf(form)[0].title, "第11回 聴覚心理学", "for students: the title of the survey, with a heading under it");
  assert.deepEqual(namedPages(form).map(s => [s.title, s.own, s.items.length]), [["まず聴いてみる（第11回）", true, 2], ["音韻修復（第11回）", true, 1], ["環境音クイズ（第11回）", true, 4]]);
  const list = sheetsOf(form, [], c);
  assert.deepEqual(keys(list), [["まず聴いてみる（第11回）", "q:a q:b"], ["音韻修復（第11回）", "q:c"], ["環境音クイズ（第11回）", "q:d q:e"]]);
  assert.deepEqual(list[0].figs.map(f => f.head), ["", ""], "its name does not stand over the figures once more");
  assert.deepEqual(keys(sheetsOf(form, [], c, { split: true })).map(s => s[0]), ["まず聴いてみる（第11回）", "音韻修復（第11回）", "環境音クイズ（第11回）　①", "環境音クイズ（第11回）　②"]);
  assert.deepEqual(seriesOf(form).map(s => s.section.title), ["まず聴いてみる（第11回）", "環境音クイズ（第11回）"]);

  // One heading among others, or the only page: then it is a heading on that page, and the page goes by the title of the survey
  const names = (...items) => sheetsOf(cleanForm({ title: "T", items }), [], c).map(s => [s.title, s.figs.map(f => f.head).join("|")]), sec = { id: "s", type: "section", title: "S" };
  assert.deepEqual(names(text("t", "A"), q("a", "1"), text("u", "B"), q("b", "2"), sec, q("c", "3")), [["T", "A|B"], ["S", ""]]);
  assert.deepEqual(names(text("t", "A"), q("a", "1"), q("b", "2")), [["T", "A|"]]);
  assert.deepEqual(names(text("t", "A"), text("u", "B"), q("a", "1"), text("v", "C"), q("b", "2"), sec, q("c", "3")), [["A", "B|C"], ["S", ""]], "over all of its page");
  assert.deepEqual(names(q("a", "1"), text("t", "A"), q("b", "2"), sec, q("c", "3")), [["T", "|A"], ["S", ""]]);
  assert.deepEqual(names(sec, q("c", "3")), [["S", ""]]);
});

test("the sheet of the quiz with sounds: names, sounds, how many were right, in two columns and in both languages", () => {
  for (const lang of ["ja", "en"]) {
    const [, , sheet] = sheetsOf(FORM, EIGHT, ctxOf(ROWS, lang)), svg = draw(sheet, {}, { lang, eyebrow: "音響学2 <第11回>" });
    wellFormed(svg);
    assert.doesNotMatch(svg, ODD);
    assert.equal(sizeOf(svg)[0], 728, "eight figures: two columns");
    const all = wordsIn(svg);
    for (const s of Object.values(PLAYED)) assert.ok(all.includes(s.replace(/\s/g, "")), s);
    assert.ok(all.includes("音響学2&lt;第11回&gt;") && all.includes("環境音クイズ"));
    for (const [k, n] of [[23, 1], [21, 1], [24, 2], [15, 1], [12, 1], [14, 1], [16, 1]]) assert.equal(all.split(lang === "ja" ? `24人中${k}人が正解` : `${k}of24chosetherightanswer`).length - 1, n, `${k} were right`);
    assert.ok(all.includes(lang === "ja" ? "色のついた棒が正解です。だれも選ばなかった選択肢は省いています。" : "Thebarincolouristherightanswer.Answersthatnobodychoseareleftout."));
    assert.equal((svg.match(/<svg x=/g) || []).length, 8);
    assert.equal((svg.match(/<ellipse/g) || []).length, 8);
  }
});

test("choices that nobody made are left out, never the right one, a step of a scale or an answer that was given", () => {
  const [, , sheet] = sheetsOf(FORM, EIGHT, ctxOf()), all = wordsIn(draw(sheet, { every: true })), some = wordsIn(draw(sheet));
  assert.equal(all.split("教会の鐘").length - 1, 9, "in each of the eight figures, and once as a sound");
  assert.equal(some.split("教会の鐘").length - 1, 2);
  assert.ok(!all.includes("省いています"));
  // Nobody was right: the right answer is still there, at 0%
  const wrong = ROWS.map(r => ({ ...r, answers: { ...r.answers, e1: "o8" } })), one = figs([{ of: ["e1"], mark: ["e1=o7"], right: true }]);
  const svg = draw(sheetsOf(FORM, one, ctxOf(wrong))[2], { skip: ["e2", "e3", "e4", "e5", "e6", "e7", "e8"].map(id => "q:" + id) }, { rows: wrong }), words = wordsIn(svg);
  assert.ok(words.includes("水を注ぐ") && words.includes("24人中0人が正解") && !words.includes("足音"));
  assert.equal(sizeOf(svg)[0], 500, "one figure: one column");
  // A scale is shown from end to end, also where nobody chose 1; so are shares of a grid in words that stand in an order
  const scales = wordsIn(draw(sheetsOf(CLASS, [], ctxOf(CLASS_ROWS))[0], {}, { form: CLASS, rows: CLASS_ROWS }));
  assert.ok(scales.includes("0%12345") || /0%/.test(scales), "授業の後の理解度: 1 at 0%");
  // What the teacher left out is told, what was only empty is not
  const hidden = figs([{ of: ["e5"], hide: ["e5=o8"] }]), lines = linesOf(draw(sheetsOf(FORM, hidden, ctxOf())[2]));
  assert.deepEqual(lines.filter(s => s.includes("を除く")), ["「わからない」を除く"]);
});

test("the parts of a sheet: each can be left out, tables are only there when asked for", () => {
  const [, , sheet] = sheetsOf(FORM, EIGHT, ctxOf()), all = raw => wordsIn(draw(sheet, raw));
  assert.ok(!all({ parts: { title: false } }).includes("①1番") && all({}).includes("①1番"));
  assert.ok(!all({ parts: { stimulus: false } }).includes("水を注ぐ音"));
  assert.ok(!all({ parts: { text: false } }).includes("人が正解"));
  assert.ok(!all({}).includes("95.8%") && all({ parts: { table: true } }).includes("95.8%"));
  // One figure without its sound: the teacher took it out of that one
  const own = EIGHT.map((d, i) => (i ? d : { ...d, parts: { ...d.parts, stimulus: false } }));
  const words = wordsIn(draw(sheetsOf(FORM, own, ctxOf())[2]));
  assert.ok(!words.includes("水を注ぐ音") && words.includes("缶を開ける音"));
  // Left out by its key, whether it is one of the page or the usual one; a heading goes with the last of its figures
  const less = draw(sheet, { skip: ["f:g1", "f:g5", "f:g6", "f:g7", "f:g8"] });
  assert.ok(!wordsIn(less).includes("①1番") && wordsIn(less).includes("①2番") && wordsIn(less).includes("①（そのままの音）") && !wordsIn(less).includes("②（雑音駆動音声）"));
});

test("columns: by the number of figures that are drawn, or as chosen; a figure of many rows takes both", () => {
  const list = sheetsOf(FORM, EIGHT, ctxOf()), cols = (s, raw = {}) => colsOf(s, cleanSheet(raw));
  assert.deepEqual(list.map(s => cols(s)), [1, 1, 2]);
  assert.deepEqual([cols(list[2], { cols: 1 }), cols(list[0], { cols: 2 }), cols(list[2], { skip: ["f:g1", "f:g2", "f:g3", "f:g4", "f:g5"] })], [1, 2, 1]);
  const svg = draw(list[0], { cols: 2 }), [, x, , w] = svg.match(/<svg x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/);
  assert.deepEqual([Number(x), Number(w)], [34, 660]);
  const one = draw(list[2], { cols: 1 }), two = draw(list[2], { cols: 2 });
  assert.ok(sizeOf(one)[1] / sizeOf(one)[0] > 4 && sizeOf(two)[1] / sizeOf(two)[0] < 1.9, "for a phone, and for a page");
});

test("figures nobody has answered are not drawn, and people are counted by section", () => {
  const rows = ROWS.map((r, i) => ({ ...r, answers: i < 10 ? r.answers : { g1: r.answers.g1, a1: r.answers.a1 } })).map(r => { const { e8: _, ...rest } = r.answers; return { ...r, answers: rest }; });
  const list = sheetsOf(FORM, [], ctxOf(rows)), n = s => linesOf(draw(s, {}, { rows })).find(l => /回答者 \d+人$/.test(l));
  assert.deepEqual(list.map(n), ["2026年12月25日　回答者 24人", "2026年12月25日　回答者 24人", "2026年12月25日　回答者 10人"]);
  assert.equal(figsIn(list[2], cleanSheet({})).length, 7);
  assert.ok(!wordsIn(draw(list[2], {}, { rows })).includes("②8番"));
  assert.deepEqual(figsIn(sheetsOf(FORM, [], ctxOf([]))[2], cleanSheet({})), []);
});

test("words of students get on a sheet only by a figure that the teacher made, and only as text", () => {
  const rows = ROWS.map((r, i) => ({ ...r, answers: { ...r.answers, a2: i % 2 ? "秘密の感想<b>です</b>" : "秘密の感想" } }));
  for (const s of sheetsOf(FORM, [], ctxOf(rows))) for (const raw of [{}, { every: true, parts: { table: true } }]) assert.ok(!draw(s, raw, { rows }).includes("秘密"));
  const [, sheet] = sheetsOf(FORM, figs([{ of: ["a2"] }], FORM, rows), ctxOf(rows)), svg = draw(sheet, {}, { rows });
  assert.ok(svg.includes("秘密"));
  wellFormed(svg);
  assert.ok(!svg.includes("<b>"));
});

test("written questions: offered to the teacher, and on the sheet once they are chosen", () => {
  const heard = ["みかん", "じかん", "みかん", "じかん。", "みかん", "わたしだけが書いたこと"], rows = ROWS.map((r, i) => ({ ...r, answers: { ...r.answers, a2: heard[i % 5], ...(i ? {} : { a2: heard[5] }) } })), c = ctxOf(rows);
  const [, sheet] = sheetsOf(FORM, [], c, { offer: true });
  assert.deepEqual([sheet.figs.map(f => f.key), sheet.more.map(f => [f.key, f.no, f.written, f.R.people])], [["q:a1"], [["q:a2", 3, true, 24]]]);
  assert.ok(!("more" in sheetsOf(FORM, [], c)[1]) && !draw(sheet, {}, { rows }).includes("かん"));
  // In its place, with the words that several people wrote and how many; what one person wrote stays out
  const [, chosen] = sheetsOf(FORM, [], c, { take: ["q:a2"], offer: true }), svg = draw(chosen, { take: ["q:a2"], every: true, parts: { table: true } }, { rows }), words = wordsIn(svg);
  assert.deepEqual([chosen.figs.map(f => f.key), chosen.more], [["q:a1", "q:a2"], []]);
  wellFormed(svg);
  assert.ok(words.includes("聞こえた文を書いてください。") && words.includes("最も多くの人が書いた言葉は「みかん」"), words);
  assert.ok(words.includes("じかん") && !words.includes("わたし") && !words.includes("書いたこと"), words);
  assert.ok(!draw(chosen, { take: ["q:a2"], skip: ["q:a2"] }, { rows }).includes("みかん"));
  // The teacher's categories come first; a question with a figure on the page is not offered; one without a common word is, but has nothing to draw
  const sorted = { ...c, cats: id => (id === "a2" ? { list: [{ id: "m", name: "ミカンと聞こえた" }], of: r => (/みかん/.test(r.answers.a2) ? "m" : null) } : null) };
  assert.ok(wordsIn(sheetSvg(FORM, sheetsOf(FORM, [], sorted, { take: ["q:a2"] })[1], T.ja, { ctx: sorted, options: cleanSheet({}) })).includes("ミカンと聞こえた"));
  assert.deepEqual(sheetsOf(FORM, figs([{ of: ["a2"] }], FORM, rows), c, { take: ["q:a2"], offer: true })[1].figs.map(f => f.key), ["q:a1", "f:g1"]);
  const apart = ROWS.map((r, i) => ({ ...r, answers: { a2: "こたえ" + "アイウエオカキクケコサシスセソタチツテトナニヌネ"[i] } })), lone = sheetsOf(FORM, [], ctxOf(apart), { offer: true })[1].more[0].R;
  assert.deepEqual([lone.people, lone.answered], [0, 24]);
  // A section of written questions alone: only where they are offered
  const form = cleanForm({ title: "T", items: [{ id: "a", type: "rating", title: "a" }, { id: "s2", type: "section", title: "感想" }, { id: "b", type: "paragraph", title: "b" }] }), x = ctxOf([]);
  assert.deepEqual([sheetsOf(form, [], x), sheetsOf(form, [], x, { offer: true }), sheetsOf(form, [], x, { take: ["q:b"] })].map(l => l.map(s => s.title)), [["T"], ["T", "感想"], ["T", "感想"]]);
});

test("a word cloud on a sheet: a word that only one person wrote is there where the teacher has said so, never by itself", () => {
  const form = cleanForm({ title: "T", items: [{ id: "a", type: "short", title: "何の音？" }] }), rows = ["水の音", "水", "雨の音", "わたしだけの言葉"].map((a, i) => ({ dev: "d" + i, answers: { a } })), c = ctxOf(rows);
  const on = (defs, take = []) => { const list = sheetsOf(form, defs.map((d, i) => cleanFig(form, { ...d, id: "g" + (i + 1) }, c)), c, { take }); return list.length ? wordsIn(sheetSvg(form, list[0], T.ja, { ctx: c, options: cleanSheet({ take, every: true, parts: { table: true } }) })) : ""; };
  for (const words of [on([{ of: ["a"] }]), on([], ["q:a"]), on([{ of: ["a"], rare: "off" }])]) {
    assert.ok(words.includes("水") && words.includes("2人以上が書いた言葉だけを示しています。"), words);
    assert.ok(!/雨|わたし/.test(words), words);
  }
  const all = on([{ of: ["a"], rare: "on" }]);
  assert.ok(all.includes("雨") && !all.includes("2人以上"), all);
});

test("a figure can have a kind and a style of its own on the sheet: everything else goes on following the figure of the page", () => {
  const made = figs([{ of: ["e2"], kind: "column", color: "3", title: "2番の音", mark: ["e2=o3"], right: true, stimulus: { e2: PLAYED.e2 } }]), was = JSON.stringify(made), c = ctxOf();
  const looks = { "f:g1": { kind: "bar", unit: "n" }, "q:e1": { color: "5", values: false }, "q:g1": { kind: "heat" }, "q:a1": { kind: "donut" } }, list = sheetsOf(FORM, made, c, { looks }), at = k => list.flatMap(s => s.figs).find(f => f.key === k);
  assert.deepEqual([at("f:g1"), at("q:e1"), at("q:e3"), at("q:g1"), at("q:a1")].map(f => [f.R.kind, f.def.unit, f.def.color, f.def.parts.values]), [["bar", "n", "3", true], ["column", "p", "5", false], ["column", "p", "3", true], ["heat", "p", "", true], ["donut", "p", "", true]]);
  assert.deepEqual([at("f:g1").def.title, at("f:g1").def.mark, at("f:g1").def.right, at("f:g1").def.stimulus], ["2番の音", ["e2=o3"], true, { e2: PLAYED.e2 }], "what the figure says stays");
  assert.equal(JSON.stringify(made), was, "the figure of the page is as it was");
  assert.deepEqual([at("f:g1").own, at("q:e1").own.color], [made[0], "3"]);
  const svg = draw(list[2], { looks });
  wellFormed(svg);
  assert.ok(/\d+人/.test(wordsIn(svg)) && !svg.includes("data-key"), "in people; and nothing to press in a picture that is saved");
  // What cannot be drawn, and what is not there (any more), changes nothing
  const usual = sheetsOf(FORM, made, c), odd = sheetsOf(FORM, made, c, { looks: { "q:e1": { kind: "scatter" }, "f:g9": { kind: "bar" }, "q:zz": { color: "2" }, "q:e2": { kind: "donut" } } });
  assert.deepEqual(odd.map(s => draw(s)), usual.map(s => draw(s)));
});

test("a style for the sheet, as it is kept: only what was chosen, only what is known, nothing that the figure has anyway", () => {
  assert.deepEqual(cleanLook({ kind: "donut", unit: "n", sort: "desc", top: 5, share: true, values: false, color: "3" }), { kind: "donut", unit: "n", sort: "desc", top: 5, share: true, values: false, color: "3" });
  for (const raw of [null, 3, "x", [], { kind: "pie", unit: 1, top: "5", share: "yes", values: 0, color: "<b>", title: "T", note: "N", mark: ["e1=o1"], size: "xl", line: 3, of: ["e2"] }]) assert.deepEqual(cleanLook(raw), {});
  const [def] = figs([{ of: ["e1"], color: "3" }]);
  assert.deepEqual(lookBeside(def, { kind: "bar", unit: "n", color: "3", values: true, rare: "off" }, "bar"), { unit: "n" });
  assert.deepEqual(lookBeside(def, { kind: "column", values: false, rare: "on" }, "bar"), { kind: "column", values: false, rare: "on" });
  assert.deepEqual(withLook(FORM, def, {}, ctxOf()), def);
  // A new figure has the number of one that is gone: what was chosen for that one is not for this one
  const o = { cols: 2, skip: ["f:g1", "q:e1"], take: ["q:a2"], looks: { "f:g1": { kind: "donut" }, "f:g2": { unit: "n" } } };
  assert.deepEqual(withoutFig(o, "f:g1"), cleanSheet({ ...o, skip: ["q:e1"], looks: { "f:g2": { unit: "n" } } }));
});

test("a style for the sheet and the words of students: those of one person only where the teacher has said so", () => {
  const form = cleanForm({ title: "T", items: [{ id: "a", type: "short", title: "何の音？" }, { id: "b", type: "short", title: "これは？" }] }), rows = [["水の音", "鐘"], ["水", "ベル"], ["わたしだけの言葉", "チャイム"]].map(([a, b], i) => ({ dev: "d" + i, answers: { a, b } })), c = ctxOf(rows), take = ["q:a", "q:b"];
  const on = looks => { const [s] = sheetsOf(form, [], c, { take, looks }), options = cleanSheet({ take, looks }); return [figsIn(s, options).map(f => [f.key, f.R.kind]), wordsIn(sheetSvg(form, s, T.ja, { ctx: c, options }))]; };
  assert.deepEqual(on({})[0], [["q:a", "cloud"]], "no two people wrote the same about b");
  const [kinds, bars] = on({ "q:a": { kind: "bar" } });
  assert.deepEqual(kinds, [["q:a", "bar"]]);
  assert.ok(bars.includes("水") && !bars.includes("わたし"), bars);
  const [all, words] = on({ "q:b": { rare: "on" } });
  assert.deepEqual(all, [["q:a", "cloud"], ["q:b", "cloud"]]);
  assert.ok(["鐘", "ベル", "チャイム"].every(x => words.includes(x)) && !words.includes("わたし"), words);
});

test("for the dialog, the place of each figure can be pressed; bars that stand keep beside each other with four names", () => {
  const looks = Object.fromEntries(Object.keys(RIGHT).map(id => ["q:" + id, { kind: "column" }])), [, , sheet] = sheetsOf(FORM, [], ctxOf(), { looks }), svg = draw(sheet, { looks }, { keyed: true });
  wellFormed(svg);
  const places = [...svg.matchAll(/<rect data-key="([^"]+)" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => [m[1], ...m.slice(2).map(Number)]);
  assert.deepEqual(places.map(p => p[0]), sheet.figs.map(f => f.key));
  const [w, h] = sizeOf(svg);
  assert.ok(places.every(([, x, y, dx, dy]) => x >= 0 && y >= 0 && x + dx <= w && y + dy <= h && dx < w / 2), "all of them take one of the two columns");
  for (const [k, x, y, dx, dy] of places) for (const [k2, x2, y2, dx2, dy2] of places) assert.ok(k === k2 || x + dx <= x2 || x2 + dx2 <= x || y + dy <= y2 || y2 + dy2 <= y, `${k} and ${k2} are apart`);
  assert.equal(draw(sheet, { looks }, { keyed: true }).replace(/<rect data-key[^>]*>/g, ""), draw(sheet, { looks }));
});

test("one sheet per heading: those to save are the same, whether written questions are offered or not", () => {
  const head = (id, title) => ({ id, type: "text", title }), write = id => ({ id, type: "short", title: id }), pick = id => ({ id, type: "rating", title: id });
  const ids = (items, opts) => { const form = cleanForm({ title: "T", items }); return sheetsOf(form, [], ctxOf([]), { split: true, ...opts }).map(s => [s.title, s.figs.map(f => f.key).join(" "), (s.more || []).map(f => f.key).join(" "), s.heads.length, s.id]); };
  const two = [head("h1", "①"), pick("a"), write("b"), head("h2", "②"), write("c")], [one] = ids(two), [same, ...none] = ids(two, { offer: true });
  assert.deepEqual([one.slice(0, 4), same.slice(0, 4), none], [["T", "q:a", "", 0], ["T", "q:a", "q:b q:c", 0], []], "only one heading has a figure: nothing to split");
  assert.equal(one[4], same[4]);
  // Chosen under the other heading: now there are two
  assert.deepEqual(ids(two, { take: ["q:c"], offer: true }).map(s => s.slice(0, 4)), [["T　①", "q:a", "q:b", 2], ["T　②", "q:c", "", 2]]);
  const three = [...two, head("h3", "③"), pick("d")], all = ids(three, { offer: true });
  assert.deepEqual(all.map(s => s.slice(0, 4)), [["T　①", "q:a", "q:b", 2], ["T　②", "", "q:c", 2], ["T　③", "q:d", "", 2]]);
  assert.deepEqual(ids(three).map(s => s[4]), all.filter(s => s[1]).map(s => s[4]));
});

test("equal shares are equally long bars all over the sheet", () => {
  const svg = draw(sheetsOf(FORM, EIGHT, ctxOf())[2]), bars = [...svg.matchAll(/<path d="M(-?[\d.]+) (-?[\d.]+)h(-?[\d.]+)q([\d.]+) 0[^"]*" fill="([^"]+)"/g)].map(m => ({ x: Number(m[1]), w: Number(m[3]) + Number(m[4]), fill: m[5] }));
  const right = bars.filter(b => b.fill === LIGHT.cats[0]);
  assert.equal(right.length, 8);
  [23, 21, 24, 24, 15, 12, 14, 16].forEach((k, i) => assert.ok(Math.abs(right[i].w / right[2].w - k / 24) < 0.01, `figure ${i + 1}: ${(right[i].w / right[2].w).toFixed(3)} is ${k} of 24`));
  assert.equal(new Set(bars.map(b => b.x)).size, 1, "and begin at the same place");
});

test("made-up numbers are marked, and the picture is large enough without being too large for a phone", () => {
  const [, , sheet] = sheetsOf(FORM, EIGHT, ctxOf()), svg = draw(sheet, {}, { made: "見本の数値（実際の回答ではありません）" });
  assert.ok(wordsIn(svg).includes("見本の数値（実際の回答ではありません）"));
  const px = s => sizeOf(s).map(v => Math.round(v * sheetScale(s)));
  assert.equal(px(svg)[0], 1920);
  assert.equal(px(draw(sheet, { cols: 1 }))[0], 1080);
  const long = `<svg viewBox="0 0 728 20000">`, [w, h] = px(long);
  assert.ok(w * h <= 16.1e6 && w >= 728);
});

test("the choices of the dialog, from storage: what is not known goes", () => {
  const plain = { cols: 0, split: false, every: false, parts: { title: true, stimulus: true, text: true, table: false }, skip: [], take: [], looks: {} };
  for (const raw of [undefined, null, 3, "x", [], {}]) assert.deepEqual(cleanSheet(raw), plain);
  assert.deepEqual(cleanSheet({ cols: 3, split: "yes", parts: { title: 0, table: 1 }, skip: "f:g1", take: { 0: "q:a2" } }), plain);
  const own = { cols: 2, split: true, every: true, parts: { title: false, stimulus: false, text: false, table: true }, skip: ["f:g1", "q:e1", "q:$score"], take: ["q:a2"], looks: { "f:g1": { kind: "donut" }, "q:e1": { unit: "n", values: false } } };
  assert.deepEqual(cleanSheet({ ...own, more: 1, skip: [...own.skip, "f:g1", "<b>", 3, "x:g1"], take: [...own.take, "q:a2", "f:g1", "<b>", null] }), own);
  assert.deepEqual(cleanSheet(own), own);
});

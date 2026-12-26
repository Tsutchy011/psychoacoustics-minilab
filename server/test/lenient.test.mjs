// Tests for importing AI or hand-written JSON (survey/lenient.js) and for the AI instructions that describe the
// format (survey/ai-prompt.js, survey/ai-guide.md).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  extractJson, normalizeImport, errorMessage, errorReport, ImportError, AI_FORMAT, GUIDE_URL, SET_TEMPLATES_MAX, SET_NAME_MAX,
} from "../../survey/lenient.js";
import { aiPrompt, AI_EXAMPLES, formatJson } from "../../survey/ai-prompt.js";
import { cleanForm, sampleForm, scoreOf, sectionsOf, LIMITS, VIS, ICONS } from "../../js/survey/form.js";
import { TEMPLATES_MAX, NAME_MAX } from "../../survey/sets.js";

const GUIDE = readFileSync(new URL("../../survey/ai-guide.md", import.meta.url), "utf8");
const FENCE = "`".repeat(3);
const BOM = String.fromCharCode(0xfeff);
const ID_RE = /^[a-z0-9]{1,8}$/;
const imp = (v, lang = "ja") => normalizeImport(v, { lang });
/** The ImportError that importing v throws (fails the test when nothing is thrown). */
function why(v, lang = "ja") {
  try { imp(v, lang); } catch (e) { assert.ok(e instanceof ImportError, String(e)); return e; }
  assert.fail("no error for " + JSON.stringify(v).slice(0, 120));
}
const one = q => ({ schemaVersion: 1, title: "t", questions: [q] });
const quizOne = q => ({ schemaVersion: 1, title: "t", quiz: true, questions: [q] });
const labels = list => list.map(o => o.label);
const idOf = (list, label) => list.find(o => o.label === label).id;

function internalQuiz() {
  return {
    title: "小テスト", quiz: { on: true, show: "teacher" },
    items: [
      { id: "q1", type: "radio", title: "1 kHz の周期は？", required: true, vis: "after",
        options: [{ id: "a", label: "1 ms" }, { id: "b", label: "10 ms" }], key: { points: 2, answer: "a", explain: "1/1000 s" } },
      { id: "s1", type: "section", title: "後半" },
      { id: "q2", type: "short", title: "単位は？", vis: "teacher", key: { points: 1, answer: ["Hz", "ヘルツ"] } },
      { id: "q3", type: "checkbox", title: "両耳の手がかり", vis: "live", media: { kind: "tone", tones: [{ f: 500, ms: 300, db: -25 }], gap: 400 },
        options: [{ id: "i", label: "ITD" }, { id: "l", label: "ILD" }, { id: "s", label: "スペクトル" }], key: { answer: ["i", "l"] } },
    ],
  };
}

// ---------------------------------------------------------------- finding the JSON

test("extractJson: Markdown fences and prose around the JSON", () => {
  const body = '{"title": "a", "questions": [{"type": "short"}]}';
  const want = { title: "a", questions: [{ type: "short" }] };
  assert.deepEqual(extractJson(`承知しました。以下が JSON です。\n\n${FENCE}json\n${body}\n${FENCE}\n\nご確認ください。`), want);
  assert.deepEqual(extractJson(`Here you go:\n${FENCE}\n${body}\n${FENCE}`), want);
  assert.deepEqual(extractJson(`~~~json\n${body}\n~~~`), want);
  assert.deepEqual(extractJson(`前置き ${body} 後書き`), want);
  assert.deepEqual(extractJson(BOM + body), want);
  // a json fence is preferred to another fence; without fences, the longest JSON value wins
  assert.deepEqual(extractJson(`${FENCE}js\nconst x = {"x": 1};\n${FENCE}\n${FENCE}json\n${body}\n${FENCE}`), want);
  assert.deepEqual(extractJson(`例：{"type": "radio"} のように書きます。本体：${body}`), want);
  // prose with brackets is not JSON; a truncated fence still holds the JSON
  assert.deepEqual(extractJson(`注意{例}と[1]を参照。\n${body}`), want);
  assert.deepEqual(extractJson(`${FENCE}json\n${body}\n`), want);
  // an array of questions
  assert.deepEqual(extractJson('[{"type": "short"}]'), [{ type: "short" }]);
});

test("extractJson: trailing commas, comments, smart quotes and line breaks inside strings", () => {
  assert.deepEqual(extractJson('{"a": [1, 2,], "b": {"c": 3,},}'), { a: [1, 2], b: { c: 3 } });
  assert.deepEqual(extractJson('{ // note\n "a": 1, /* x */ "b": "https://x.example//y" }'), { a: 1, b: "https://x.example//y" });
  assert.deepEqual(extractJson("{“title”: “音の実験”, “questions”: [{“type”: “short”}]}"),
    { title: "音の実験", questions: [{ type: "short" }] });
  // quotes inside Japanese text stay as they are
  assert.deepEqual(extractJson('{"title": "“音”の実験"}'), { title: "“音”の実験" });
  assert.deepEqual(extractJson("{“title”: “「音」の“高さ”について”}"), { title: "「音」の“高さ”について" });
  assert.deepEqual(extractJson("{＂a＂: 1}"), { a: 1 });
  // an ASCII quote inside a smart-quoted string, and a raw line break inside a string
  assert.deepEqual(extractJson('{“a”: “say "hi"”}'), { a: 'say "hi"' });
  assert.deepEqual(extractJson('{"a": "line 1\nline 2\ttab"}'), { a: "line 1\nline 2\ttab" });
});

test("extractJson: no JSON, a syntax error with its place, and JSON that stops early", () => {
  assert.throws(() => extractJson("JSON はありません。"), ImportError);
  let e;
  try { extractJson("JSON はありません。{例} と [1] だけです。"); } catch (x) { e = x; }
  assert.equal(e.code, "no_json");
  try { extractJson('前置き\n{\n  "a": 1\n  "b": 2\n}\n'); } catch (x) { e = x; }
  assert.equal(e.code, "bad_json");
  assert.deepEqual([e.line, e.column], [4, 3]);
  assert.deepEqual(e.near, ["  ", '"b": 2']);
  try { extractJson(`${FENCE}json\n{"title": "x", "questions": [\n  {"type": "short"`); } catch (x) { e = x; }
  assert.equal(e.code, "bad_json");
  assert.equal(e.detail, "unclosed");
  assert.equal(e.line, 2);
  assert.match(errorMessage(e, "ja"), /途中で終わっています/);
  assert.match(errorMessage(e, "en"), /ends too early/);
});

// ---------------------------------------------------------------- the minimal format

test("normalizeImport: every type of the minimal format", () => {
  const src = {
    schemaVersion: 1, title: "すべての形式", description: "説明\n2行目", quiz: false,
    questions: [
      { type: "radio", title: "R", options: ["a", "b"], other: true, shuffle: true, required: true, visibility: "after" },
      { type: "dropdown", title: "D", options: ["x", "y", "z"] },
      { type: "checkbox", title: "C", options: ["p", "q", "r"], min: 1, max: 2, other: true },
      { type: "short", title: "S", validation: { number: { min: 0, max: 100, integer: true }, message: "0〜100 の整数で" } },
      { type: "short", title: "S2", validation: "email" },
      { type: "short", title: "S3", validation: { regex: "^[0-9]{7}$" } },
      { type: "paragraph", title: "P", validation: { length: { min: 10, max: 400 } } },
      { type: "scale", title: "SC", min: 0, max: 10, minLabel: "低い", maxLabel: "高い" },
      { type: "rating", title: "RT", levels: 7, icon: "heart" },
      { type: "grid", title: "G", rows: ["r1", "r2"], columns: ["c1", "c2", "c3"], oncePerColumn: true, shuffle: true },
      { type: "checkgrid", title: "CG", rows: ["r1"], columns: ["c1", "c2"] },
      { type: "date", title: "DT", includeYear: false, includeTime: true },
      { type: "time", title: "TM", duration: true },
      { type: "section", title: "後半", description: "ここから後半です。" },
      { type: "text", title: "注意", description: "音量に注意してください。" },
      { type: "image", title: "図", image: "https://example.com/a.png", alt: "図1" },
      { type: "video", title: "動画", video: "https://youtu.be/dQw4w9WgXcQ" },
      { type: "radio", title: "画像つき", options: ["A", "B"], image: "https://example.com/b.png", alt: "図2" },
      { type: "short", title: "音声つき", audio: "https://example.com/s.mp3" },
      { type: "paragraph", title: "動画つき", video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    ],
  };
  const r = imp(src);
  assert.equal(r.kind, "form");
  assert.deepEqual(r.notes, []);
  const f = r.form;
  assert.deepEqual(f, cleanForm(f));                                   // already clean
  assert.equal(f.title, "すべての形式");
  assert.equal(f.desc, "説明\n2行目");
  assert.deepEqual(f.quiz, { on: false, show: "teacher" });
  const it = f.items;
  assert.equal(it.length, 20);
  assert.ok(it.every(x => ID_RE.test(x.id)));
  assert.equal(new Set(it.map(x => x.id)).size, 20);
  const strip = x => { const o = { ...x }; delete o.id; for (const k of ["options", "rows", "cols"]) if (o[k]) o[k] = labels(o[k]); return o; };
  assert.deepEqual(it.map(strip), [
    { type: "radio", title: "R", required: true, vis: "after", options: ["a", "b"], other: true, shuffle: true },
    { type: "dropdown", title: "D", required: false, vis: "live", options: ["x", "y", "z"] },
    { type: "checkbox", title: "C", required: false, vis: "live", options: ["p", "q", "r"], other: true, min: 1, max: 2 },
    { type: "short", title: "S", required: false, vis: "teacher", valid: { kind: "number", int: true, min: 0, max: 100, msg: "0〜100 の整数で" } },
    { type: "short", title: "S2", required: false, vis: "teacher", valid: { kind: "email" } },
    { type: "short", title: "S3", required: false, vis: "teacher", valid: { kind: "regex", pattern: "^[0-9]{7}$" } },
    { type: "paragraph", title: "P", required: false, vis: "teacher", valid: { kind: "length", min: 10, max: 400 } },
    { type: "scale", title: "SC", required: false, vis: "live", lo: 0, hi: 10, loLabel: "低い", hiLabel: "高い" },
    { type: "rating", title: "RT", required: false, vis: "live", hi: 7, icon: "heart" },
    { type: "grid", title: "G", required: false, vis: "live", rows: ["r1", "r2"], cols: ["c1", "c2", "c3"], perCol: true, shuffle: true },
    { type: "checkgrid", title: "CG", required: false, vis: "live", rows: ["r1"], cols: ["c1", "c2"] },
    { type: "date", title: "DT", required: false, vis: "live", year: false, time: true },
    { type: "time", title: "TM", required: false, vis: "live", duration: true },
    { type: "section", title: "後半", desc: "ここから後半です。" },
    { type: "text", title: "注意", desc: "音量に注意してください。" },
    { type: "image", title: "図", src: "https://example.com/a.png", alt: "図1" },
    { type: "video", title: "動画", src: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    { type: "radio", title: "画像つき", required: false, vis: "live", media: { kind: "image", src: "https://example.com/b.png", alt: "図2" }, options: ["A", "B"] },
    { type: "short", title: "音声つき", required: false, vis: "teacher", media: { kind: "audio", src: "https://example.com/s.mp3" } },
    { type: "paragraph", title: "動画つき", required: false, vis: "teacher", media: { kind: "video", src: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } },
  ]);
  assert.equal(sectionsOf(f).length, 2);
  // also from the text of an AI reply
  assert.deepEqual(labels(imp(`${FENCE}json\n${JSON.stringify(src)}\n${FENCE}`).form.items[0].options), ["a", "b"]);
});

test("normalizeImport: how answers arrive (send), and what it cannot be", () => {
  const qs = [{ type: "radio", title: "Q", options: ["a", "b"] }];
  assert.equal(imp({ title: "t", questions: qs }).form.send, undefined, "question by question, when nothing is said");
  assert.equal(imp({ title: "t", send: "each", questions: qs }).form.send, undefined);
  assert.equal(imp({ title: "t", send: "end", questions: qs }).form.send, "end");
  assert.throws(() => imp({ title: "t", send: "later", questions: qs }), { code: "bad_value" });
  // The site's own format keeps it as well
  const own = imp({ title: "t", send: "end", items: [{ id: "q1", type: "radio", title: "Q", options: [{ id: "o1", label: "a" }] }] });
  assert.equal(own.form.send, "end");
});

test("normalizeImport: quiz answers name options, rows and columns by their text", () => {
  const r = imp({
    title: "小テスト", quiz: { show: "submit" },
    questions: [
      { type: "radio", title: "Q1", options: ["1 ms", "10 ms"], answer: "1 ms", points: 2, explain: "1/1000 s" },
      { type: "dropdown", title: "Q2", options: ["A", "B"], answer: ["B"] },
      { type: "checkbox", title: "Q3", options: ["ITD", "ILD", "スペクトル"], answer: ["ILD", "ITD"] },
      { type: "short", title: "Q4", answer: "Hz" },
      { type: "short", title: "Q5", answer: ["dB", "デシベル", 10] },
      { type: "grid", title: "Q6", rows: ["低い音", "高い音"], columns: ["ITD", "ILD"], answer: { "低い音": "ITD", "高い音": "ILD" } },
      { type: "checkgrid", title: "Q7", rows: ["左", "右"], columns: ["a", "b", "c"], answer: { "左": ["c", "a"], "右": "b" } },
      { type: "radio", title: "Q8", options: ["Ａ案", "b 案"], answer: "B 案" },
      { type: "radio", title: "Q9", options: ["1", "2", "3"], answer: 2 },
    ],
  });
  const [q1, q2, q3, q4, q5, q6, q7, q8, q9] = r.form.items;
  assert.deepEqual(r.form.quiz, { on: true, show: "submit" });
  assert.deepEqual(q1.key, { points: 2, explain: "1/1000 s", answer: idOf(q1.options, "1 ms") });
  assert.deepEqual(q2.key, { points: 1, answer: idOf(q2.options, "B") });
  assert.deepEqual(q3.key.answer, [idOf(q3.options, "ITD"), idOf(q3.options, "ILD")]);   // in the order of the options
  assert.deepEqual(q4.key.answer, ["Hz"]);
  assert.deepEqual(q5.key.answer, ["dB", "デシベル", "10"]);
  assert.deepEqual(q6.key.answer, { [idOf(q6.rows, "低い音")]: idOf(q6.cols, "ITD"), [idOf(q6.rows, "高い音")]: idOf(q6.cols, "ILD") });
  assert.deepEqual(q7.key.answer, { [idOf(q7.rows, "左")]: [idOf(q7.cols, "a"), idOf(q7.cols, "c")], [idOf(q7.rows, "右")]: [idOf(q7.cols, "b")] });
  assert.equal(q8.key.answer, idOf(q8.options, "b 案"));                                 // width, case and spaces do not matter
  assert.equal(q9.key.answer, idOf(q9.options, "2"));
  // the keys mark answers: full marks for the right ones
  const answers = Object.fromEntries(r.form.items.map(q => [q.id, q.type === "short" ? q.key.answer.at(-1) : q.key.answer]));
  const s = scoreOf(r.form, answers);
  assert.equal(s.got, s.max);
  assert.equal(s.max, 10);
});

test("normalizeImport: tones (frequency, length, level, labels, gap)", () => {
  const r = imp(one({ type: "radio", title: "どちらが高い？", options: ["A", "B"], gap: 250,
    tones: [{ freq: 1000, ms: 400, db: -20, label: "A" }, { freq: "1.5 kHz", ms: "300ms", db: "−30 dB", label: "B" }, { freq: 500 }] }));
  assert.deepEqual(r.form.items[0].media, {
    kind: "tone", tones: [{ f: 1000, ms: 400, db: -20 }, { f: 1500, ms: 300, db: -30 }, { f: 500, ms: 500, db: -20 }],
    gap: 250, labels: ["A", "B", ""],
  });
  assert.deepEqual(imp(one({ type: "short", tones: [{ freq: 440 }] })).form.items[0].media, { kind: "tone", tones: [{ f: 440, ms: 500, db: -20 }], gap: 400 });
  assert.deepEqual(imp(one({ type: "short", tones: { freq: 20000, ms: 20, db: -60 } })).form.items[0].media.tones, [{ f: 20000, ms: 20, db: -60 }]);
});

test("normalizeImport: quiz switched on or off by the answers, and answers that cannot be marked", () => {
  const on = imp({ title: "t", questions: [{ type: "radio", title: "Q", options: ["a", "b"], answer: "a" }] });
  assert.equal(on.form.quiz.on, true);
  assert.deepEqual(on.notes, ["answer があるため、採点あり（quiz: true）として読みました。"]);
  const off = imp({ title: "t", quiz: false, questions: [{ type: "radio", title: "Q", options: ["a", "b"], answer: "a" }] }, "en");
  assert.equal(off.form.quiz.on, false);
  assert.equal(off.form.items[0].key, undefined);
  assert.deepEqual(off.notes, [`"quiz" is false, so "answer", "points" and "explain" were not used.`]);
  const para = imp(quizOne({ type: "paragraph", title: "P", answer: "x", explain: "y" }));
  assert.equal(para.form.items[0].key, undefined);
  assert.deepEqual(para.notes, ["paragraph は自動採点できないため、answer・points・explain は使いませんでした（1問目）。"]);
  // an explanation without an answer is kept (nothing is marked)
  const ex = imp(quizOne({ type: "short", title: "S", explain: "説明" }));
  assert.deepEqual(ex.form.items[0].key, { points: 1, explain: "説明" });
});

test("normalizeImport: notes for fields written another way, unknown fields and cut text", () => {
  const r = imp({
    title: "t", desc: "説明", foo: 1,
    questions: [
      { type: "multiple_choice", question: "Q", choices: ["a", "b", "a", ""], bar: true, validation: "email" },
      { title: "推測", options: ["x", "y"] },
      { type: "short", title: "x".repeat(250) },
      { type: "rating", title: "R", max: 4, icon: "smile" },
    ],
  });
  assert.equal(r.form.desc, "説明");
  assert.deepEqual(r.form.items.map(q => q.type), ["radio", "radio", "short", "rating"]);
  assert.deepEqual(labels(r.form.items[0].options), ["a", "b"]);
  assert.equal(r.form.items[2].title.length, LIMITS.title);
  assert.deepEqual([r.form.items[3].hi, r.form.items[3].icon], [4, "star"]);
  assert.deepEqual(r.notes, [
    "desc を description として読みました。",
    "未知の項目 foo を無視しました。",
    "question を title として読みました（1問目）。",
    "choices を options として読みました（1問目）。",
    'type "multiple_choice" を "radio" として読みました（1問目）。',
    "未知の項目 bar を無視しました（1問目）。",
    "validation はこの形式では使われないため、無視しました（1問目）。",
    "options の重複を1つにまとめました（1問目）。",
    "options の空の項目を除きました（1問目）。",
    'type がないため、"radio" として読みました（2問目）。',
    "title が上限の文字数を超えたため、切り詰めました（3問目）。",
    "max を levels として読みました（4問目）。",
    'icon "smile" は使えないため、"star" にしました（4問目）。',
  ]);
  const en = imp({ title: "t", foo: 1, questions: [{ type: "short", title: "a" }, { type: "short", title: "b", foo: 2 }, { type: "short", title: "c", foo: 3 }] }, "en");
  assert.deepEqual(en.notes, [`Ignored the unknown field "foo".`, `Ignored the unknown field "foo" (Q2, Q3).`]);
});

// ---------------------------------------------------------------- template sets and the site's own format

test("normalizeImport: a template set of two templates", () => {
  const r = imp({
    schemaVersion: 1, set: "音響音声学のリアペセット",
    templates: [
      { name: "第1回", title: "第1回 ふりかえり", questions: [{ type: "paragraph", title: "感想" }] },
      { name: "第2回", quiz: true, questions: [{ type: "radio", title: "Q", options: ["a", "b"], answer: "a" }] },
      { title: "名前なし", questions: [{ type: "short", title: "x" }] },
      { questions: [{ type: "short", title: "y" }] },
    ],
  });
  assert.equal(r.kind, "set");
  assert.deepEqual(r.notes, []);
  assert.equal(r.set.name, "音響音声学のリアペセット");
  assert.deepEqual(r.set.templates.map(t => t.name), ["第1回", "第2回", "名前なし", "テンプレート 4"]);
  for (const t of r.set.templates) assert.deepEqual(t.form, cleanForm(t.form));
  assert.equal(r.set.templates[0].form.title, "第1回 ふりかえり");
  assert.equal(r.set.templates[1].form.quiz.on, true);
  assert.ok(r.set.templates[1].form.items[0].key.answer);
  // the data of a set file saved by the editor (survey/keepfile.js): forms in the site's own format
  const file = {
    schemaVersion: 1, format: "psychoacoustics-minilab/survey", kind: "set", lang: "ja", saved_at: "2026-12-12T01:00:00.000Z",
    set: { name: "S", templates: [{ name: "A", form: sampleForm("ja") }, { name: "B", form: internalQuiz(), prov: ["q1", 3] }] },
  };
  const k = imp(file);
  assert.equal(k.kind, "set");
  assert.deepEqual(k.notes, []);
  assert.deepEqual(k.set.templates[0], { name: "A", form: cleanForm(sampleForm("ja")) });
  assert.deepEqual(k.set.templates[1], { name: "B", form: cleanForm(internalQuiz()), prov: ["q1"] });
  // an array of templates is a set too
  assert.equal(imp([{ name: "x", questions: [{ type: "short" }] }, { name: "y", items: sampleForm().items }]).kind, "set");
});

test("normalizeImport: the site's own format passes through cleanForm unchanged", () => {
  for (const f of [sampleForm("ja"), sampleForm("en"), internalQuiz()]) {
    const want = cleanForm(f);
    for (const v of [f, JSON.stringify(f), { v: 1, form: f, savedId: "", base: "", bulk: "", created: 1, at: 2 },
      { schemaVersion: 1, format: "psychoacoustics-minilab/survey", kind: "form", lang: "ja", created_at: "2026-12-12T00:00:00Z", saved_at: "2026-12-12T00:00:00Z", bulk: "live", form: f }]) {
      const r = imp(v);
      assert.equal(r.kind, "form");
      assert.deepEqual(r.form, want);
      assert.deepEqual(r.notes, []);
    }
  }
  // missing, invalid or repeated ids get new ones (with a note); valid ones stay
  const r = imp({ title: "x", items: [{ type: "short", title: "a" }, { id: "q1", type: "short", title: "b" }, { id: "q1", type: "short", title: "c" }, { id: "next", type: "short", title: "d" }] });
  const ids = r.form.items.map(q => q.id);
  assert.equal(ids[1], "q1");
  assert.ok(ids.every(id => ID_RE.test(id) && id !== "next"));
  assert.equal(new Set(ids).size, 4);
  assert.deepEqual(r.notes, ["id のない項目、または重複した id に新しい id を付けました（3）。"]);
  // quiz written as true in the site's format
  assert.equal(imp({ title: "x", quiz: true, items: internalQuiz().items }).form.quiz.on, true);
});

// ---------------------------------------------------------------- problems and their messages

test("errors: each code names the place, in Japanese and English", () => {
  const many = n => Array.from({ length: n }, () => ({ type: "short", title: "q" }));
  const big = { title: "x", questions: Array.from({ length: 30 }, () => ({ type: "short", title: "長".repeat(200), description: "説".repeat(1500) })) };
  const cases = [
    ["no_json", "JSON はありません。", {}],
    ["bad_json", '{"title": "x" "questions": []}', { line: 1, column: 15 }],
    ["not_survey", { title: "x" }, { path: "" }],
    ["empty", { title: "x", questions: [] }, { path: "questions" }],
    ["empty", { title: "x", questions: [{ type: "section", title: "s" }] }, { path: "questions", detail: "no_questions" }],
    ["empty", { set: "s", templates: [] }, { path: "templates" }],
    ["too_many", { questions: many(LIMITS.items + 1) }, { path: "questions", n: LIMITS.items + 1, max: LIMITS.items }],
    ["too_many", one({ type: "radio", options: Array.from({ length: 41 }, (_, i) => `o${i}`) }), { path: "questions[0].options", max: LIMITS.options }],
    ["too_many", one({ type: "short", tones: Array.from({ length: 7 }, () => ({ freq: 1000 })) }), { path: "questions[0].tones", max: LIMITS.tones }],
    ["unknown_type", one({ type: "slider", title: "音量" }), { path: "questions[0].type", index: 0, value: '"slider"' }],
    ["unknown_type", { items: [{ id: "q1", type: "slider" }] }, { path: "items[0].type", index: 0 }],
    ["no_options", one({ type: "radio", title: "x" }), { path: "questions[0].options", field: "options" }],
    ["no_options", one({ type: "grid", title: "x", rows: ["a"], columns: [] }), { path: "questions[0].columns" }],
    ["answer_not_option", quizOne({ type: "grid", rows: ["r"], columns: ["c"], answer: { r: "d" } }), { path: "questions[0].answer", list: "columns" }],
    ["answer_not_row", quizOne({ type: "grid", rows: ["r"], columns: ["c"], answer: { s: "c" } }), { path: "questions[0].answer", value: '"s"' }],
    ["bad_answer", quizOne({ type: "radio", options: ["A", "B"], answer: ["A", "B"] }), { path: "questions[0].answer", detail: "radio" }],
    ["bad_answer", quizOne({ type: "grid", rows: ["r"], columns: ["c"], answer: "c" }), { detail: "grid" }],
    ["bad_scale", one({ type: "scale", min: 2 }), { path: "questions[0].min", value: "2", allowed: "0 | 1" }],
    ["bad_scale", one({ type: "scale", max: 11 }), { path: "questions[0].max", allowed: "2–10" }],
    ["bad_scale", one({ type: "rating", levels: 2 }), { path: "questions[0].levels", allowed: "3–10" }],
    ["bad_tone", one({ type: "short", title: "高さ", tones: [{ freq: 30000 }] }), { path: "questions[0].tones[0].freq", allowed: "20–20000" }],
    ["bad_tone", one({ type: "short", tones: [{ ms: 300 }] }), { path: "questions[0].tones[0].freq", value: "undefined" }],
    ["bad_tone", one({ type: "short", tones: [{ freq: 1000, db: 6 }] }), { path: "questions[0].tones[0].db", allowed: "-60–0" }],
    ["bad_tone", one({ type: "short", tones: [{ freq: 1000, ms: 10 }] }), { path: "questions[0].tones[0].ms" }],
    ["bad_tone", one({ type: "short", tones: [{ freq: 1000 }], gap: 5000 }), { path: "questions[0].gap" }],
    ["not_https", one({ type: "short", image: "http://example.com/a.png" }), { path: "questions[0].image" }],
    ["not_https", one({ type: "image", title: "図" }), { path: "questions[0].image" }],
    ["not_https", one({ type: "short", audio: "https://user:pw@example.com/a.mp3" }), { path: "questions[0].audio" }],
    ["not_youtube", one({ type: "video", video: "https://vimeo.com/123" }), { path: "questions[0].video" }],
    ["bad_pick", one({ type: "checkbox", options: ["a", "b"], min: 3 }), { path: "questions[0].min", allowed: "1–2" }],
    ["bad_pick", one({ type: "checkbox", options: ["a", "b", "c"], min: 2, max: 1 }), { path: "questions[0].min" }],
    ["bad_validation", one({ type: "paragraph", validation: "email" }), { path: "questions[0].validation", detail: "email:short" }],
    ["bad_validation", one({ type: "short", validation: { regex: "(" } }), { detail: "regex" }],
    ["bad_validation", one({ type: "short", validation: { contains: "x" } }), { path: "questions[0].validation" }],
    ["bad_validation", one({ type: "short", validation: { length: { min: 5, max: 2 } } }), { detail: "range" }],
    ["bad_value", one({ type: "short", visibility: "students" }), { path: "questions[0].visibility", allowed: VIS.join(" | ") }],
    ["bad_value", { title: "x", quiz: { show: "later" }, questions: [{ type: "short" }] }, { path: "quiz.show" }],
    ["bad_value", one({ type: "short", required: "yes" }), { path: "questions[0].required" }],
    ["bad_value", quizOne({ type: "short", points: 500 }), { path: "questions[0].points" }],
    ["bad_value", { title: "x", questions: ["質問"] }, { path: "questions[0]" }],
    ["too_large", big, { path: "" }],
    ["form_error", { title: "x", items: [{ id: "q1", type: "radio", title: "x", options: [{ id: "BAD!", label: "a" }] }] },
      { path: "items[0].options", index: 0, detail: "bad_option" }],
  ];
  const seen = new Set();
  for (const [code, input, props] of cases) {
    const e = why(input);
    assert.equal(e.code, code, JSON.stringify(input).slice(0, 80));
    for (const [k, v] of Object.entries(props)) assert.deepEqual(e[k], v, `${code}.${k}`);
    const ja = errorMessage(e, "ja"), en = errorMessage(e, "en");
    assert.match(ja, /。$/, ja);
    assert.match(en, /\.$/, en);
    assert.ok(!/undefined|\[object/.test(ja.replace(/値 undefined/, "")) && !/\[object/.test(en), `${ja} / ${en}`);
    for (const lang of ["ja", "en"]) {
      const rep = errorReport(e, lang);
      assert.ok(rep.includes(FENCE + "json"), rep);
      assert.ok(rep.includes(GUIDE_URL));
      if (e.path) assert.ok(rep.includes(e.path), rep);
    }
    assert.ok(errorReport(e, "en").endsWith("Return the corrected JSON only, in one " + FENCE + "json block."));
    seen.add(code);
  }
  assert.equal(seen.size, 19);
});

test("errors: the exact sentences for the screen and the report for the AI", () => {
  const e = why({ title: "t", quiz: true, questions: [{ type: "short", title: "a" }, { type: "short", title: "b" },
    { type: "radio", title: "音の高さ", options: ["A", "B"], answer: "C" }] });
  assert.equal(e.code, "answer_not_option");
  assert.deepEqual([e.path, e.index, e.field, e.title], ["questions[2].answer", 2, "answer", "音の高さ"]);
  assert.equal(errorMessage(e, "ja"), '3問目（音の高さ）：answer の "C" が options にありません。');
  assert.equal(errorMessage(e, "en"), 'Question 3 ("音の高さ"): The answer "C" is not one of the "options".');
  assert.equal(errorReport(e, "ja"), [
    "アンケートの JSON を取り込めませんでした。次の点を直してください。",
    "",
    "- 場所：questions[2].answer（3問目「音の高さ」）",
    '- 問題：answer の "C" が options にありません。',
    '- 値："C"',
    '- 使える値：options にある文字列のいずれか："A", "B"',
    "",
    `形式の説明：${GUIDE_URL}`,
    "ほかの部分も同じ規則に合っているか確認してください。",
    `修正した JSON だけを、1つの ${FENCE}json ブロックで返してください（Return the corrected JSON only, in one ${FENCE}json block.）`,
  ].join("\n"));
  assert.equal(errorReport(e, "en"), [
    "The survey JSON could not be imported. Please fix this:",
    "",
    '- Where: questions[2].answer — Question 3 ("音の高さ")',
    '- Problem: The answer "C" is not one of the "options".',
    '- Value: "C"',
    '- Allowed: one of the strings in "options": "A", "B"',
    "",
    `The format: ${GUIDE_URL}`,
    "Check the rest of the JSON against the same rules.",
    `Return the corrected JSON only, in one ${FENCE}json block.`,
  ].join("\n"));
  // the other sentences, one per kind of place
  assert.equal(errorMessage(why(one({ type: "slider", title: "音量" })), "ja"), '1問目（音量）：type の "slider" は使えません。');
  assert.equal(errorMessage(why(one({ type: "slider", title: "音量" })), "en"), 'Question 1 ("音量"): The type "slider" is not supported.');
  assert.equal(errorMessage(why(one({ type: "short", tones: [{ freq: 30000 }] }))), "1問目：純音の tones[0].freq の値 30000 は使えません（20–20000）。");
  assert.equal(errorMessage(why("JSON はありません。")), `貼り付けた文章に JSON が見つかりませんでした。AI の返答のうち、${FENCE}json から ${FENCE} までの部分を貼り付けてください。`);
  assert.equal(errorMessage(why('{"title": "x" "questions": []}')), "JSON の書き方に誤りがあります（1行目 15文字目付近）。");
  assert.equal(errorMessage(why({ title: "x", questions: [] }), "en"), `"questions" is empty.`);
  const set = why({ set: "s", templates: [{ name: "第1回", questions: [{ type: "short" }] },
    { name: "第2回", quiz: true, questions: [{ type: "radio", title: "Q", options: ["a"], answer: "b" }] }] });
  assert.deepEqual([set.path, set.template, set.templateName, set.index], ["templates[1].questions[0].answer", 1, "第2回", 0]);
  assert.equal(errorMessage(set, "ja"), 'テンプレート2（第2回）の1問目（Q）：answer の "b" が options にありません。');
  assert.equal(errorMessage(set, "en"), 'Template 2 ("第2回"), question 1 ("Q"): The answer "b" is not one of the "options".');
  const fe = why({ title: "x", items: [{ id: "q1", type: "radio", title: "x", options: [{ id: "BAD!", label: "a" }] }] });
  assert.equal(errorMessage(fe, "ja"), "1問目（x）：選択肢の設定が正しくありません（bad_option）。");
  // a JSON syntax error: the report shows the place
  const bj = why('前置き\n{\n  "a": 1\n  "b": 2\n}');
  assert.ok(errorReport(bj, "ja").includes('- 該当箇所：  <<<ここ>>>"b": 2'));
  assert.ok(errorReport(bj, "en").includes("- Where: near line 4, column 3"));
  // anything else still gets a sentence
  assert.equal(errorMessage(new Error("boom"), "en"), "The import failed (boom).");
});

// ---------------------------------------------------------------- one specification in two places

const has = (text, name) => new RegExp(`(^|[^A-Za-z])${name.replace(/\$/g, "\\$")}([^A-Za-z]|$)`).test(text);
const FORM_NAMES = [...AI_FORMAT.top, ...AI_FORMAT.quiz, ...AI_FORMAT.question, ...AI_FORMAT.tone, ...AI_FORMAT.validation,
  ...AI_FORMAT.types, ...VIS, ...ICONS, "submit"];

test("ai-prompt and ai-guide: every field of the format is explained, in Japanese and English", () => {
  for (const lang of ["ja", "en"]) {
    const form = aiPrompt(lang), set = aiPrompt(lang, { kind: "set" });
    for (const n of FORM_NAMES) {
      assert.ok(has(form, n), `aiPrompt("${lang}"): ${n}`);
      assert.ok(has(set, n), `aiPrompt("${lang}", set): ${n}`);
    }
    for (const n of AI_FORMAT.set) assert.ok(has(set, n), `aiPrompt("${lang}", set): ${n}`);
    for (const p of [form, set]) {
      assert.ok(p.includes(`${FENCE}json`));
      assert.ok(p.includes(GUIDE_URL));
      for (const n of [LIMITS.items, LIMITS.options, LIMITS.tones, LIMITS.accepted]) assert.ok(p.includes(String(n)));
    }
  }
  assert.equal(aiPrompt(), aiPrompt("ja", { kind: "form" }));
  assert.ok(aiPrompt("ja").includes("JSON のみ"));
  assert.ok(aiPrompt("en").includes("Reply with the JSON only, in one " + FENCE + "json block."));
  const split = GUIDE.indexOf("\n## English");
  assert.ok(split > 0);
  const ja = GUIDE.slice(0, split), en = GUIDE.slice(split);
  for (const n of [...FORM_NAMES, ...AI_FORMAT.set]) {
    assert.ok(has(ja, n), `guide (ja): ${n}`);
    assert.ok(has(en, n), `guide (en): ${n}`);
  }
  assert.ok(GUIDE.includes("開く・取り込む") && GUIDE.includes("AI・テキストから一括取り込み"));
  assert.ok(GUIDE.includes(GUIDE_URL));
});

test("ai-guide: its examples are the prompt's and import without errors or notes", () => {
  const blocks = [...GUIDE.matchAll(/^```json\n([\s\S]*?)\n```$/gm)].map(m => m[1]);
  const want = [AI_EXAMPLES.ja.quiz, AI_EXAMPLES.ja.survey, AI_EXAMPLES.ja.set, AI_EXAMPLES.en.quiz, AI_EXAMPLES.en.survey, AI_EXAMPLES.en.set];
  assert.equal(blocks.length, want.length);
  blocks.forEach((text, i) => {
    assert.equal(text, formatJson(want[i]));                       // the same text as in the prompt
    const r = normalizeImport(text, { lang: i < 3 ? "ja" : "en" });
    assert.equal(r.kind, i % 3 === 2 ? "set" : "form");
    assert.deepEqual(r.notes, []);
  });
  for (const lang of ["ja", "en"]) {
    assert.ok(aiPrompt(lang).includes(formatJson(AI_EXAMPLES[lang].quiz)));
    assert.ok(aiPrompt(lang).includes(formatJson(AI_EXAMPLES[lang].survey)));
    assert.ok(aiPrompt(lang, { kind: "set" }).includes(formatJson(AI_EXAMPLES[lang].set)));
    // the quiz example: 4 questions with explanations, one of them with tones
    const quiz = normalizeImport(AI_EXAMPLES[lang].quiz).form;
    assert.equal(quiz.items.length, 4);
    assert.ok(quiz.items.every(q => q.key && q.key.explain && q.key.answer));
    assert.equal(quiz.items.filter(q => q.media && q.media.kind === "tone").length, 1);
  }
  // the limits of sets are those of survey/sets.js
  assert.equal(SET_TEMPLATES_MAX, TEMPLATES_MAX);
  assert.equal(SET_NAME_MAX, NAME_MAX);
});

test("normalizeImport: what was played (stimulus), on questions of every type and on the rows of a grid", () => {
  const rows = q => q.rows.map(r => r.stimulus);
  for (const type of ["radio", "dropdown", "checkbox", "short", "paragraph", "scale", "rating", "date", "time"]) {
    const r = imp(one({ type, title: "1番", options: ["a", "b"], stimulus: " 水を注ぐ音\n\n\n（8チャンネル） " }));
    assert.equal(r.form.items[0].stimulus, "水を注ぐ音\n（8チャンネル）", type);
  }
  // A grid: for all of it, or for each row by its text (width and spaces do not matter), as a list, or in the rows themselves
  const grid = more => imp(one({ type: "grid", title: "G", rows: ["1番", "2番"], columns: ["a", "b"], ...more }));
  const whole = grid({ stimulus: "純音の列" }).form.items[0];
  assert.deepEqual([whole.stimulus, rows(whole)], ["純音の列", [undefined, undefined]]);
  assert.deepEqual(rows(grid({ stimulus: { "２番 ": "純音と雑音" } }).form.items[0]), [undefined, "純音と雑音"]);
  assert.deepEqual(rows(grid({ stimulus: ["純音", ""] }).form.items[0]), ["純音", undefined]);
  assert.deepEqual(rows(grid({ rows: "1番\n2番", stimulus: ["純音", "雑音"] }).form.items[0]), ["純音", "雑音"]);
  const both = grid({ rows: [{ label: "1番", stimulus: "純音" }, { label: "2番" }], stimulus: "全体" }).form.items[0];
  assert.deepEqual([both.stimulus, rows(both)], ["全体", ["純音", undefined]]);
  // A blank or double row is left out: each text stays with its own row
  assert.deepEqual(rows(grid({ rows: ["1番", "", "1番", "2番"], stimulus: ["純音", "x", "", "雑音"] }).form.items[0]), ["純音", "雑音"]);
  assert.deepEqual(rows(imp(one({ type: "checkgrid", title: "C", rows: ["1番"], columns: ["a"], stimulus: { "1番": "純音" } })).form.items[0]), ["純音"]);
  // Written another way, too long, or where it has no place: said in the notes
  assert.deepEqual(imp(one({ type: "radio", title: "R", options: ["a"], played: "雨の音" })).notes, ["played を stimulus として読みました（1問目）。"]);
  assert.equal(imp(one({ type: "radio", title: "R", options: ["a"], stimulus: ["A：1000 Hz", "B：1050 Hz"] })).form.items[0].stimulus, "A：1000 Hz\nB：1050 Hz");
  const long = imp(one({ type: "radio", title: "R", options: ["a"], stimulus: "あ".repeat(LIMITS.stimulus + 1) }));
  assert.equal([...long.form.items[0].stimulus].length, LIMITS.stimulus);
  assert.match(long.notes.join(), /stimulus/);
  const sec = imp({ title: "t", questions: [{ type: "section", title: "S", stimulus: "x" }, { type: "short", title: "Q" }] });
  assert.equal(sec.form.items[0].stimulus, undefined);
  assert.match(sec.notes.join(), /stimulus/);
  // The site's own format keeps it too
  assert.equal(imp(cleanForm({ title: "t", items: [{ id: "a1", type: "short", title: "Q", stimulus: "雨の音" }] })).form.items[0].stimulus, "雨の音");
  // Problems name the field, in both languages
  for (const [code, more, value] of [["bad_stimulus", { stimulus: ["純音"] }, '["純音"]'], ["stimulus_not_row", { stimulus: { "3番": "純音" } }, '"3番"'], ["bad_value", { stimulus: { "1番": { a: 1 } } }, '{"a":1}']]) {
    const e = why(one({ type: "grid", title: "x", rows: ["1番", "2番"], columns: ["c"], ...more }));
    assert.deepEqual([e.code, e.value], [code, value]);
    for (const lang of ["ja", "en"]) {
      assert.match(errorMessage(e, lang), /stimulus/);
      assert.match(errorReport(e, lang), /stimulus/);
      assert.doesNotMatch(errorReport(e, lang), /undefined|\[object/);
    }
  }
  assert.match(errorReport(why(one({ type: "grid", rows: ["1番"], columns: ["c"], stimulus: { "3番": "x" } })), "ja"), /使える値：rows にある文字列のいずれか：.*1番/);
});

test("normalizeImport: resultOrder and resultLabels sort a grid's results (2026-12-18)", () => {
  // Numbers 1–4 read out in order; behind them, steps 3, 1, 4, 2. The results come out by step.
  const f = imp(one({
    type: "grid", title: "G", rows: ["1番", "2番", "3番", "4番"], columns: ["/ba/", "/da/"],
    resultOrder: [3, 1, 4, 2], resultLabels: ["段階1", "段階2", "段階3", "段階4"],
  })).form;
  const q = f.items[0];
  assert.deepEqual(labels(q.rows), ["1番", "2番", "3番", "4番"]);          // students answer in this order
  assert.deepEqual(q.resRows.map(r => [r.id, r.label]), [
    [idOf(q.rows, "2番"), "段階1"], [idOf(q.rows, "4番"), "段階2"], [idOf(q.rows, "1番"), "段階3"], [idOf(q.rows, "3番"), "段階4"]]);
  assert.deepEqual(cleanForm(f).items[0].resRows, q.resRows);              // the form check keeps it
  // resultLabels alone renames in place; resultOrder alone keeps the row names
  const g = imp(one({ type: "checkgrid", title: "C", rows: ["a", "b"], columns: ["x"], resultLabels: ["A", "B"] })).form.items[0];
  assert.deepEqual(g.resRows.map(r => r.label), ["A", "B"]);
  const h = imp(one({ type: "grid", title: "H", rows: ["a", "b"], columns: ["x"], resultOrder: [2, 1] })).form.items[0];
  assert.deepEqual(h.resRows.map(r => [r.id, r.label]), [[idOf(h.rows, "b"), ""], [idOf(h.rows, "a"), ""]]);
  // problems name the field, in both languages
  for (const bad of [[1, 1], [1, 3], [1], "2,1", [1, "x"]]) {
    const e = why(one({ type: "grid", title: "x", rows: ["a", "b"], columns: ["c"], resultOrder: bad }));
    assert.equal(e.code, "bad_result_order");
    assert.match(errorMessage(e, "ja"), /resultOrder/);
    assert.match(errorReport(e, "en"), /resultOrder/);
  }
  const e = why(one({ type: "grid", title: "x", rows: ["a", "b"], columns: ["c"], resultLabels: ["A"] }));
  assert.equal(e.code, "bad_result_labels");
  assert.match(errorMessage(e, "en"), /resultLabels/);
});

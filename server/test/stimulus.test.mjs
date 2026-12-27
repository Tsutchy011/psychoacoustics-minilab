// Tests for 「どんな音だったか」, what was played, which a teacher notes for the figures of the results (`stimulus` on a
// question and on a row of a grid): the format (js/survey/form.js), and above all that it never reaches the students,
// by the server against real SQLite and by the trial server (js/demo-server.js); and from a teacher's notes to every
// question at once, with an AI or without (js/survey/stimulus.js).
// Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import {
  cleanForm, checkAnswers, studentForm, previewForm, answerKey, shapeChange, questions, openSection, cleanStimulus, LIMITS, TYPES, BLOCKS,
} from "../../js/survey/form.js";
import { aggregate, studentView } from "../../js/survey/aggregate.js";
import { MEMO_MAX, REPLY, aiMessages, askText, cleanMemo, draftFrom, isAsk, readReply, targetsOf } from "../../js/survey/stimulus.js";
import { extractJson } from "../../survey/lenient.js";
import * as sound from "./fixtures/sound-class.mjs";

ensureWebCrypto();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;
const travel = ms => { shift += ms; };

const envs = [];
after(async () => { for (const e of envs) await e.DB.close(); });
async function makeEnv(extra = {}) {
  const DB = await openD1(":memory:");
  await DB.exec(SCHEMA);
  const env = { DB, ALLOWED_ORIGINS: "https://x.example", ALLOW_LOCALHOST: "1", CREATE_PER_MIN: "1000", ...extra };
  envs.push(env);
  return env;
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
async function onWorker(env, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers["Content-Type"] = "text/plain;charset=UTF-8"; }
  const res = await worker.fetch(new Request("https://api.example.test/v1" + path, init), env, ctx);
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}
const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: k => { store.delete(k); } };
globalThis.location = new URL("http://localhost/share.html");
const demo = await import("../../js/demo-server.js");
const later = globalThis.setTimeout;                  // (the trial server answers after a moment, like a real one: not here)
globalThis.setTimeout = (f, ms, ...a) => later(f, 0, ...a);
async function onDemo(_, method, path, body) {
  const said = (status, json) => ({ status, json, text: JSON.stringify(json) });
  try { return said(200, await demo.handle(method, "/v1" + path, body || {})); } catch (e) { return said(e.status || 500, { error: e.code || String(e), ...(e.errors ? { errors: e.errors } : {}) }); }
}

const SECRET = "ひみつの音";
const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
let nth = 0;
const noted = o => ({ ...o, stimulus: `${SECRET}${++nth}` });
/** Every type of question, each with a note of its own, and the rows of the grids too. */
const FORM = cleanForm({
  title: "第11回", quiz: { on: true, show: "submit" },
  items: [
    { id: "s1", type: "section", title: "環境音クイズ", stimulus: `${SECRET}（見出しには書けない）` },
    noted({ id: "a1", type: "dropdown", title: "1番", vis: "live", options: opt("水を注ぐ", "鳥のさえずり"), key: { points: 1, answer: "o0", explain: "水の音です" } }),
    noted({ id: "a2", type: "radio", title: "2番", vis: "after", options: opt("缶を開ける", "時計"), key: { points: 1, answer: "o0" } }),
    noted({ id: "a3", type: "checkbox", title: "手がかり", vis: "live", options: opt("ITD", "ILD"), key: { answer: ["o0", "o1"] } }),
    noted({ id: "a4", type: "short", title: "聞こえたことば", vis: "live", key: { answer: ["はし"] } }),
    noted({ id: "a5", type: "paragraph", title: "感想", vis: "live" }),
    noted({ id: "a6", type: "scale", title: "聞きやすさ", vis: "live", lo: 1, hi: 5 }),
    noted({ id: "a7", type: "rating", title: "自信", vis: "live", hi: 5 }),
    noted({ id: "a8", type: "date", title: "日付", vis: "live" }),
    noted({ id: "a9", type: "time", title: "時刻", vis: "live" }),
    { id: "s2", type: "section", title: "まず聴いてみる", wait: true, waitNote: "音声のあとで始めます" },
    noted({ id: "g1", type: "grid", title: "本数", vis: "live", rows: opt("1番", "2番").map(noted), cols: opt("1本", "2本"), key: { answer: { o0: "o0", o1: "o1" } } }),
    noted({ id: "g2", type: "checkgrid", title: "聞こえた音", vis: "after", rows: opt("1番", "2番").map(noted), cols: opt("高い", "低い") }),
  ],
});
const ANSWERS = { a1: "o0", a2: "o1", a3: ["o0"], a4: "はし", a5: "よく聞こえた", a6: 4, a7: 3, a8: "2026-12-25", a9: "13:05", g1: { o0: "o0", o1: "o1" }, g2: { o0: ["o0"] } };

// ---------------------------------------------------------------- the format

test("what was played: on every type of question and on the rows of a grid, a line or two, never on a block or a choice", () => {
  assert.deepEqual([...new Set(questions(FORM).map(q => q.type))].sort(), [...TYPES].sort(), "the form of these tests has every type");
  for (const q of questions(FORM)) assert.match(q.stimulus, /^ひみつの音\d+$/, q.id);
  for (const id of ["g1", "g2"]) for (const r of FORM.items.find(it => it.id === id).rows) assert.match(r.stimulus, /^ひみつの音\d+$/);
  assert.ok(FORM.items.filter(it => BLOCKS.includes(it.type)).every(it => !("stimulus" in it)));
  const one = (q, more = {}) => cleanForm({ title: "", items: [{ id: "q1", type: "radio", title: "1番", options: opt("a", "b"), ...q }], ...more }).items[0];
  assert.equal(one({ stimulus: "  水を注ぐ音 \r\n\n\n（8チャンネルの\t雑音駆動） " }).stimulus, "水を注ぐ音\n（8チャンネルの 雑音駆動）", "lines without empty ones between them");
  assert.equal([...one({ stimulus: "𠮷".repeat(400) }).stimulus].length, LIMITS.stimulus);
  for (const none of [undefined, null, "", "  \n ", 5, ["水"], { a: 1 }]) assert.ok(!("stimulus" in one({ stimulus: none })), String(none));
  assert.deepEqual(one({ options: [{ id: "a", label: "a", stimulus: "選択肢には書けない" }] }).options, [{ id: "a", label: "a" }]);
  const grid = cleanForm({ title: "", items: [{ id: "g", type: "grid", title: "", rows: [{ id: "r1", label: "1番", stimulus: "A4" }, { id: "r2", label: "2番", stimulus: " " }], cols: [{ id: "c1", label: "はい", stimulus: "x" }] }] }).items[0];
  assert.deepEqual([grid.rows, grid.cols], [[{ id: "r1", label: "1番", stimulus: "A4" }, { id: "r2", label: "2番" }], [{ id: "c1", label: "はい" }]]);
  assert.equal(cleanStimulus("a\n\n\nb"), "a\nb");
  // a survey that is no quiz keeps it (the answers of a quiz go with the quiz)
  assert.equal(cleanForm({ ...FORM, quiz: { on: false } }).items.find(it => it.id === "a1").stimulus, FORM.items.find(it => it.id === "a1").stimulus);
  assert.deepEqual(cleanForm(FORM), FORM, "cleaned again, it is the same");
});

test("it may be corrected after handing out, as wording is; the rows, choices and answers stay as they are", () => {
  const other = structuredClone(FORM);
  for (const q of questions(other)) { delete q.stimulus; for (const r of q.rows || []) r.stimulus = "別の説明"; }
  assert.equal(shapeChange(FORM, other), null);
  assert.equal(shapeChange(other, FORM), null);
  other.items.find(it => it.id === "g1").rows.reverse();
  assert.equal(shapeChange(FORM, other), "g1");
});

// ---------------------------------------------------------------- never to the students

const clear = (what, text) => assert.ok(!text.includes(SECRET) && !text.includes("stimulus"), `${what}: ${text.slice(0, 300)}`);

test("what students receive has neither the quiz answers nor what was played; the preview only lacks what was played", () => {
  const before = JSON.stringify(FORM), out = studentForm(FORM);
  clear("studentForm", JSON.stringify(out));
  assert.ok(!JSON.stringify(out).includes("水の音です") && out.items.every(it => !("key" in it)));
  assert.equal(JSON.stringify(FORM), before, "the form itself is not touched");
  // Nothing else is taken away
  const less = structuredClone(FORM);
  for (const it of less.items) { delete it.key; delete it.stimulus; for (const r of it.rows || []) delete r.stimulus; }
  assert.deepEqual(out, less);
  const seen = previewForm(FORM);
  clear("previewForm", JSON.stringify(seen));
  assert.deepEqual(answerKey(seen), answerKey(FORM), "the preview marks a quiz by itself");
  clear("answerKey", JSON.stringify(answerKey(FORM)));
});

test("the class results that students may see do not have it, with everything open", () => {
  const agg = aggregate(FORM, [{ answers: ANSWERS }]), opened = Object.fromEntries([...questions(FORM).map(q => [q.id, 1]), ["keys", 1]]);
  const shown = { a4: { picks: ["はし"], summary: "要約" }, a5: { cats: [{ name: "感想", n: 1 }], words: [{ w: "音", n: 1 }] } };
  const view = studentView(FORM, agg, { opened, shown });
  assert.equal(Object.keys(view.items).length, questions(FORM).length, "every question is in it");
  assert.ok(view.keys && view.keys.a1);
  clear("studentView", JSON.stringify(view));
});

for (const [name, call] of [["server", onWorker], ["trial server", onDemo]]) {
  test(`${name}: no reply that a student can get has it, the teacher's results do`, async () => {
    const env = await makeEnv();
    const made = await call(env, "POST", "/sessions", { exp: "survey", form: FORM, config: { title: "1年A組", lang: "ja" } });
    const { sid, key } = made.json, dev = "device-0001", student = [];
    const ask = async (method, path, body) => { const r = await call(env, method, `/sessions/${sid}${path}`, body); student.push([`${method} ${path || "/"} ${r.status}`, r.text]); return r; };
    assert.deepEqual(made.json.form, FORM, "it is stored with the questions");

    assert.equal((await ask("GET", "")).json.form.items.length, FORM.items.length);
    await ask("GET", "/view");
    const value = checkAnswers(FORM, ANSWERS).value;
    // the answers up to the waiting page; wrong answers; the whole answers (the reply has the quiz answers); the same again
    await ask("POST", "/submit", { device: dev, value: JSON.stringify({ ">": "s2", ...JSON.parse(checkAnswers(FORM, ANSWERS).value) }) });
    await ask("POST", "/submit", { device: dev, value: '{"a1":"zz"}' });
    travel(7000);
    const sent = await ask("POST", "/submit", { device: dev, value });
    assert.equal(sent.status, 200, sent.text);
    assert.ok(sent.json.key && sent.json.key.a1, "a quiz that shows its answers on sending");
    assert.equal((await ask("POST", "/submit", { device: dev, value })).json.same, true);
    // everything opened and published
    const opened = { ...Object.fromEntries(questions(FORM).map(q => [q.id, 1])), ...openSection(FORM, {}, "s2", true), keys: 1 };
    const pub = studentView(FORM, aggregate(FORM, [{ answers: ANSWERS }]), { opened });
    assert.equal((await call(env, "POST", `/sessions/${sid}/publish`, { key, pub, opened })).status, 200);
    assert.ok((await ask("GET", "/view?since=0")).json.pub.items.a1);
    await ask("GET", "");
    // … nor when somebody asks for the results without the key
    assert.equal((await ask("POST", "/results", { key: "x".repeat(22), since: 0, form: true })).status, 403);
    // corrected by the teacher after handing out
    const corrected = structuredClone(FORM);
    corrected.items.find(it => it.id === "a1").stimulus = `${SECRET}（直した）`;
    corrected.items.find(it => it.id === "g1").rows[0].stimulus = `${SECRET}（直した行）`;
    const r = await call(env, "POST", `/sessions/${sid}/form`, { key, form: corrected, was: FORM });
    assert.equal(r.status, 200, r.text);
    await ask("GET", "");
    for (const [what, text] of student) clear(what, text);
    assert.ok(student.length >= 9);

    const mine = await call(env, "POST", `/sessions/${sid}/results`, { key, since: 0 });
    assert.deepEqual(mine.json.form, corrected);
  });
}

// ---------------------------------------------------------------- from a teacher's notes to every question

const MEMO = "① 1番 水を注ぐ、2番 缶を開ける、3番 ガラスが割れる、4番 鳥のさえずり\n② 5番 教会の鐘、6番 足音、7番 ニワトリ、8番 時計（②は8チャンネルの雑音駆動音声）";
const short = r => r && Object.fromEntries(r.items.map(i => [i.id, [i.stimulus, ...i.answer]]));

test("what can have a note: every question and every row, with its section, its heading and the choices that can be right", () => {
  const all = targetsOf(sound.FORM), at = id => all.find(x => x.id === id);
  assert.deepEqual(all.map(x => x.id), ["g1", "g1.r0", "g1.r1", "g1.r2", "g1.r3", "a1", "a2", "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"]);
  assert.deepEqual([at("e5").no, at("e5").title, at("e5").head, at("e5").sec.title, at("e5").opts.length], [8, "② 5番", "②（雑音駆動音声）", "環境音クイズ", 9]);
  assert.deepEqual([at("g1.r2").no, at("g1.r2").row, at("g1.r2").names], [1, "3番", ["雑音なし・途切れあり"]], "a row, also by its name in the results");
  assert.deepEqual([at("g1").opts, at("g1.r2").opts.map(o => o.label), at("g1.r2").many, at("g1.r2").known], [[], ["途切れて聞こえた", "続いて聞こえた"], false, []], "a grid has a right answer in each of its rows");
  assert.deepEqual([at("a1").many, at("a2").opts], [false, []]);
  // a quiz has its answers; what the questionnaire says already is known
  const quiz = targetsOf(FORM), q = id => quiz.find(x => x.id === id);
  assert.deepEqual([q("a1").known, q("a3").known, q("a3").many, q("a4").known, q("a1").said], [["o0"], ["o0", "o1"], true, [], FORM.items.find(it => it.id === "a1").stimulus]);
  assert.deepEqual([q("g1.o0").known, q("g1.o1").known, q("g2.o0").many, q("g2.o0").known, q("g2.o0").opts.length], [["o0"], ["o1"], true, [], 2], "and the rows of a grid");
  const off = targetsOf({ ...FORM, quiz: { on: false } });
  assert.deepEqual([off.find(x => x.id === "a1").known, off.find(x => x.id === "g1.o0").known], [[], []]);
});

test("the request has the questions as they stand on the page, the notes and the rules; no answers, and nothing twice", () => {
  for (const lang of ["ja", "en"]) {
    const [system, user] = aiMessages(sound.FORM, MEMO, lang), copied = askText(sound.FORM, MEMO, lang);
    assert.deepEqual([system.role, user.role], ["system", "user"]);
    for (const s of ["Q1", "Q11", "② 8番", "②（雑音駆動音声）", "環境音クイズ", "雑音なし・途切れあり", ...MEMO.split("\n")]) for (const text of [user.content, copied]) assert.ok(text.includes(s), `${lang}: ${s}`);
    assert.equal(user.content.split("ニワトリ").length - 1, 2, "in the notes, and once in the choices that eight questions share");
    for (const text of [user.content, copied]) { assert.ok(text.includes('"stimuli"') && text.includes('"answer"')); assert.ok(!/undefined|\[object|NaN/.test(text)); }
    assert.ok(copied.includes("```json"), "a code block can be copied at one press in the usual chats");
    assert.equal(/[\u3040-\u30ff]/.test(system.content), lang === "ja");
  }
  // the names of the fields that it asks for are those of the form of the reply; only the model of this server has to say what each text rests on
  const { properties, required } = REPLY.json_schema.properties.stimuli.items;
  assert.deepEqual([required, Object.keys(properties)], [["q", "row", "from", "stimulus", "answer"], ["q", "row", "from", "stimulus", "answer"]]);
  for (const lang of ["ja", "en"]) {
    const asked = aiMessages(sound.FORM, MEMO, lang)[1].content, sample = JSON.parse(asked.slice(asked.lastIndexOf('{\n  "stimuli"')));
    assert.deepEqual(sample.stimuli.map(x => Object.keys(x)), [required, required]);
    assert.ok(/^- from[：:]/m.test(asked) && !/from[：:]|"from"/.test(askText(sound.FORM, MEMO, lang)));
    assert.deepEqual(readReply(cleanForm({ title: "", items: ["a", "b", "c", "d"].map(id => ({ id, type: "short", title: id })).concat({ id: "g", type: "grid", title: "g", rows: opt("1番", "No. 1"), cols: opt("x", "y") }) }), sample,
      { memo: sample.stimuli.map(x => x.from).join("\n"), strict: true }).items.length, 2, "its example obeys the rule itself");
  }
  assert.match(askText(sound.FORM, "", "ja"), /ここにメモを書いてください/, "copied without notes, it says where they go");
  // it has an example in the form of a reply: pasted back in place of the reply, it is known
  for (const lang of ["ja", "en"]) {
    const text = askText(sound.FORM, MEMO, lang);
    assert.ok(extractJson(text.match(/```json\n([\s\S]*)\n```/)[1]).stimuli.length === 2 && isAsk(text) && isAsk(text.replace(/\n/g, "\r\n")));
  }
  assert.ok(!isAsk('```json\n{ "stimuli": [] }\n```') && !isAsk(""));
  assert.equal([...cleanMemo("あ".repeat(MEMO_MAX + 50))].length, MEMO_MAX);
});

test("a reply is put into its places: numbers, titles, rows, choices, however they are written", () => {
  const read = (v, memo = MEMO) => readReply(sound.FORM, v, { memo });
  const usual = read(extractJson('はい、次のとおりです。\n```json\n{ "stimuli": [{ "q": "Q4", "row": "", "stimulus": "水を注ぐ音", "answer": "水を注ぐ" }, { "q": "Q8", "row": "", "stimulus": "教会の鐘（雑音駆動音声、8チャンネル）", "answer": "教会の鐘" }, { "q": "Q1", "row": "1番", "stimulus": "ピーという音（雑音なし）", "answer": "" }, { "q": "Q12", "row": "", "stimulus": "犬", "answer": "" }] }\n```\nご確認ください。'));
  assert.deepEqual(short(usual), { "g1.r0": ["ピーという音（雑音なし）"], e1: ["水を注ぐ音", "o7"], e5: ["教会の鐘（雑音駆動音声、8チャンネル）", "o2"] }, "in the order of the questionnaire");
  assert.deepEqual(usual.unknown, ["Q12"], "a question that is not here is named, and left out");
  assert.deepEqual(short(read([{ question: 5, sound: "缶を開ける音", correct: "缶を開ける音" }, { 設問: "① 3番", 説明: "ガラスが割れる音", 正解: "ガラス" }, { id: "e6", stimulus: "足音", answer: "o0" }])),
    { e2: ["缶を開ける音", "o3"], e3: ["ガラスが割れる音", "o1"], e6: ["足音", "o0"] }, "other names for the fields, titles and ids");
  assert.deepEqual(short(read({ Q4: "水を注ぐ音", Q5: { stimulus: "缶を開ける音", answer: "缶を開ける" } })), { e1: ["水を注ぐ音"], e2: ["缶を開ける音", "o3"] }, "a map");
  assert.deepEqual(short(read([{ q: "Q1", stimulus: { "1番": "そのまま", "雑音あり・途切れなし": "雑音を重ねた音" } }])), { "g1.r0": ["そのまま"], "g1.r3": ["雑音を重ねた音"] }, "rows at once, also by their names in the results");
  assert.deepEqual(short(read([{ q: "Q1", stimulus: ["一", "二", "三", "四", "五"] }])), { "g1.r0": ["一"], "g1.r1": ["二"], "g1.r2": ["三"], "g1.r3": ["四"] });
  assert.deepEqual(short(read([{ q: "Q1", row: "9番", stimulus: "？" }])), {});
  // the first text for a question counts, and an answer said later is added to it
  assert.deepEqual(short(read([{ q: "Q4", stimulus: "水を注ぐ音" }, { q: "Q4", stimulus: "別の音", answer: "水を注ぐ" }])), { e1: ["水を注ぐ音", "o7"] });
  for (const none of [null, "x", 5, { hello: 1 }]) assert.equal(read(none), null);
  assert.deepEqual(read({ stimuli: [] }), { items: [], unknown: [] });
});

test("an answer is only what the choices have; “I don't know” is never one, and a quiz keeps its own", () => {
  const answer = (q, a) => readReply(sound.FORM, [{ q, stimulus: "音", answer: a }]).items[0].answer;
  assert.deepEqual(answer("Q4", "水を注ぐ"), ["o7"]);
  assert.deepEqual(answer("Q4", "「水を注ぐ」音"), ["o7"]);
  assert.deepEqual(answer("Q4", "鐘"), ["o2"], "a part of one choice only");
  assert.deepEqual(answer("Q4", "音"), [], "not 足音");
  for (const a of ["わからない", "I don't know", "", null, "カナリア", "足音か時計", 7, {}]) assert.deepEqual(answer("Q4", a), [], String(a));
  assert.deepEqual(answer("Q2", "B"), ["o1"]);
  assert.deepEqual(answer("Q3", "天気"), [], "an answer in words has no choices");
  // in other words, or in another language: the choice that the text names. Not where it does not know, or names two
  const beside = (stimulus, a) => readReply(sound.FORM, [{ q: "Q4", stimulus, answer: a }]).items[0].answer;
  assert.deepEqual([beside("水を注ぐ音", "pouring water"), beside("鳥のさえずり（ウグイス）", "ウグイス"), beside("水を注ぐ音", ""), beside("水を注ぐ音", "わからない"), beside("水を注ぐ音", "足音か時計"), beside("水の流れる音", "water")],
    [["o7"], ["o5"], [], [], [], []]);
  const several = cleanForm({ title: "", items: [{ id: "c", type: "checkbox", title: "手がかり", options: opt("ITD", "ILD", "スペクトル") }] });
  assert.deepEqual(readReply(several, [{ q: "Q1", stimulus: "雑音", answer: "ITD、ILD" }]).items[0].answer, ["o0", "o1"]);
  assert.deepEqual(readReply(several, [{ q: "Q1", stimulus: "雑音", answer: ["ILD", "ITD"] }]).items[0].answer, ["o1", "o0"]);
  assert.deepEqual(readReply(FORM, [{ q: "Q1", stimulus: "音", answer: "鳥のさえずり" }]).items[0].answer, [], "the quiz knows its own answer");
  const both = cleanForm({ title: "", items: [{ id: "c", type: "checkbox", title: "楽器", options: opt("ピアノ", "電子ピアノ", "フルート", "わからない") }] });
  const inText = a => readReply(both, [{ q: 1, answer: a }]).items.flatMap(i => i.answer);
  assert.deepEqual([inText("電子ピアノとフルートの重奏"), inText("ピアノとフルート"), inText("ギター")], [["o1", "o2"], ["o0", "o2"], []], "all that are named, but not one that is only part of another");
  assert.deepEqual(draftFrom(both, "問1 ピアノとフルートの重奏")[0].answer, ["o0", "o2"]);
});

test("what a reply says beyond the notes is pointed out", () => {
  const fresh = (stimulus, memo = MEMO, q = "Q6") => readReply(sound.FORM, [{ q, stimulus }], { memo }).items[0].fresh;
  assert.deepEqual(fresh("ガラスが割れる音"), []);
  assert.deepEqual(fresh("ガラスのコップが割れる音"), ["コップ"]);
  assert.deepEqual(fresh("教会の鐘の音（8チャンネル雑音駆動音声）", MEMO, "Q8"), [], "said in other words, but nothing new");
  assert.deepEqual(fresh("教会の鐘（16チャンネル）", MEMO, "Q8"), ["16"]);
  assert.deepEqual(readReply(sound.FORM, [{ q: "Q6", stimulus: "コップ" }]).items[0].fresh, [], "without notes there is nothing to compare with");
});

test("the model of this server: what it did not find in the notes, it has made up from the choices, and that is left out", () => {
  const read = (memo, ...stimuli) => readReply(sound.FORM, { stimuli }, { memo, strict: true }).items.map(i => [i.id, i.stimulus, ...i.answer]), one = (q, from, stimulus, answer = "", row = "") => ({ q, row, from, stimulus, answer });
  // As it happened in the trials: notes about one sound, and a text with a right answer for every question
  const memo = "5番だけ差しかえました。教会の鐘ではなく、お寺の鐘です。", quote = "5番だけ差しかえました";
  assert.deepEqual(read(memo, one("Q4", quote, "足音", "足音"), one("Q6", "お寺の鐘", "お寺の鐘"), one("Q7", "5番 お寺の鐘", "お寺の鐘"), one("Q8", "5番だけ…お寺の鐘です", "お寺の鐘"), one("Q9", "", "鳥のさえずり（雑音を重ねたもの）", "鳥のさえずり"),
    one("Q1", quote, "「ピー」という音（雑音なし・途切れなし）", "", "1番")), [["e3", "お寺の鐘"], ["e5", "お寺の鐘"]], "without a number in what it quotes, the place cannot be checked: the teacher sees the text");
  const spoken = "最初は水をコップに注ぐ音、4つめが鳥（ウグイス）でした。後半は8チャンネルの雑音駆動音声です。";
  assert.deepEqual(read(spoken, one("Q4", "最初は水をコップに注ぐ音", "水をコップに注ぐ音", "水を注ぐ"), one("Q7", "4つめが鳥（ウグイス）", "ウグイスのさえずり", "鳥のさえずり"), one("Q1", "後半は8チャンネルの雑音駆動音声", "「ピー」という音（雑音なし・途切れあり）", "", "3番")),
    [["e1", "水をコップに注ぐ音", "o7"], ["e4", "ウグイスのさえずり", "o5"]]);
  // short notes, said in a whole sentence; and what it copied, not quite word by word
  assert.deepEqual(read("1番 水、2番 缶、3番 ガラス", one("Q4", "1番 水", "水を注ぐ音", "水を注ぐ"), one("Q5", "2番：缶", "缶を開ける音", "缶を開ける"), one("Q6", "3番ガラス", "ガラスが割れる音", "ガラスが割れる")).map(i => i[0]), ["e1", "e2", "e3"]);
  // notes in another language than the texts
  assert.deepEqual(read("1 pouring water, 2 opening a can", one("Q4", "1 pouring water", "水を注ぐ音", "水を注ぐ"), one("Q5", "2 opening a can", "缶を開ける音", "缶を開ける")).map(i => i[0]), ["e1", "e2"]);
  // the number it quotes has to be that of the question: its own, that with a Q, or its place under the ring
  assert.deepEqual(read("4番 鐘", one("Q4", "4番 鐘", "鐘の音")), [], "Q4 is called ① 1番");
  assert.deepEqual(read("Q4 鐘", one("Q4", "Q4 鐘", "鐘の音")), [["e1", "鐘の音"]]);
  assert.deepEqual(read("② 1番 鐘", one("Q8", "② 1番 鐘", "鐘の音"), one("Q4", "② 1番 鐘", "鐘の音")), [["e5", "鐘の音"]], "under another ring");
  // what it copied from the list of the questions, or nothing at all, where it says so of others
  assert.deepEqual(read("②は4チャンネルの雑音駆動音声。5番 鐘", one("Q4", "①（そのままの音）", "そのままの音"), one("Q8", "5番 鐘", "鐘（雑音駆動音声）"), one("Q5", "", "そのままの音")), [["e5", "鐘（雑音駆動音声）"]]);
  assert.deepEqual(read("1番と2番は純音", one("Q1", "1番と2番は純音", "純音", "", "2番"), one("Q1", "1番と2番は純音", "純音", "", "3番")), [["g1.r1", "純音"]]);
  assert.deepEqual(read("3番は純音", one("Q1", "3番は純音", "純音")), [["g1", "純音"]], "a question with rows may have a text on one of them");
  // what it copied belongs to another question, by the numbers in the notes: 「②の1番」 is ② 5番, and not ① 1番
  const later = "まず聴いてみる：1番と2番は1000 Hzの純音、3番と4番はスイープ音。1番と3番は途中が無音。\n環境音クイズの後半（②）は、1番 鐘、2番 足音、3番 ニワトリ、4番 時計。4チャンネルの雑音駆動音声。";
  assert.deepEqual(read(later, one("Q1", "1番と3番は途中が無音", "1000 Hzの純音（途中が無音）", "", "1番"), one("Q1", "3番と4番はスイープ音", "スイープ音", "", "4番"), one("Q4", "1番 鐘", "教会の鐘", "教会の鐘"), one("Q9", "2番 足音", "足音（4チャンネルの雑音駆動音声）", "足音")),
    [["g1.r0", "1000 Hzの純音（途中が無音）"], ["g1.r3", "スイープ音"], ["e6", "足音（4チャンネルの雑音駆動音声）", "o0"]]);
  assert.deepEqual(read("環境音クイズ\n1番 鳥のさえずり、4番も同じ", one("Q4", "1番 鳥のさえずり", "鳥のさえずり"), one("Q7", "4番も同じ", "鳥のさえずり")).map(i => i[0]), ["e1", "e4"], "said to be the same: that is no other place");
  // the name of the section again, and nothing about the sound
  const none = "音韻修復は、Bのほうがなめらかに聞こえた人が多かった。Aは無音、Bは雑音。";
  assert.deepEqual(read(none, one("Q2", "音韻修復は、Bのほうがなめらかに聞こえた人が多かった", "音韻修復の音"), one("Q3", "Aは無音、Bは雑音", "音韻修復の音（Aは無音、Bは雑音）")), [["a2", "音韻修復の音（Aは無音、Bは雑音）"]]);
  // another AI may have had the slides, too: then the words are only pointed out
  assert.deepEqual(readReply(sound.FORM, [one("Q4", "", "犬の声")], { memo }).items, [{ id: "e1", stimulus: "犬の声", answer: [], fresh: ["犬"] }]);
});

test("numbered notes give a first draft without an AI; where a number is not clear, nothing", () => {
  const draft = memo => Object.fromEntries(draftFrom(sound.FORM, memo).map(i => [i.id, [i.stimulus, ...i.answer]]));
  const all = draft(MEMO);
  assert.deepEqual(Object.keys(all), ["e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"]);
  assert.deepEqual(all.e1, ["水を注ぐ", "o7"]);
  assert.deepEqual(all.e5, ["教会の鐘（8チャンネルの雑音駆動音声）", "o2"], "a remark on a group goes to each of its questions");
  assert.deepEqual(Object.fromEntries(Object.entries(all).map(([id, [, o]]) => [id, o])), sound.RIGHT);
  // the example of the plan: the grid has a 1番 too, but the choices say which one is meant
  assert.deepEqual(draft("1番 水を注ぐ、2番 缶を開ける… ②5番 教会の鐘（雑音駆動）"), { e1: ["水を注ぐ", "o7"], e2: ["缶を開ける", "o3"], e5: ["教会の鐘（雑音駆動）", "o2"] });
  assert.deepEqual(draft("環境音クイズ\n1. 水を注ぐ音\n2) 缶を開ける\n（3） ガラスが割れる\n４． 鳥のさえずり"), { e1: ["水を注ぐ音", "o7"], e2: ["缶を開ける", "o3"], e3: ["ガラスが割れる", "o1"], e4: ["鳥のさえずり", "o5"] });
  assert.deepEqual(draft("まず聴いてみる：1番 雑音なし・途切れなし、2番 雑音あり"), { "g1.r0": ["雑音なし・途切れなし"], "g1.r1": ["雑音あり"] }, "the name of a section says where the numbers belong");
  assert.deepEqual(draft("Q4 水を注ぐ\n問5：缶を開ける"), { e1: ["水を注ぐ", "o7"], e2: ["缶を開ける", "o3"] });
  assert.deepEqual(draft("5番\n教会の鐘\n6番\n「足音」"), { e5: ["教会の鐘", "o2"], e6: ["足音", "o0"] }, "the text on the next line");
  assert.deepEqual(draft("7番はニワトリ、8番は 時計"), { e7: ["ニワトリ", "o6"], e8: ["時計", "o4"] });
  assert.deepEqual(draft("1番 はと"), {}, "two questions have this number, and nothing says which");
  assert.deepEqual(draft("今日は水の音や鐘の音を流しました"), {});
  // a sentence about a number is no text for it
  assert.deepEqual(draft("5番だけ差しかえました。"), {});
  assert.deepEqual(draft("5番の音は教会の鐘、6番の音量を下げました"), { e5: ["教会の鐘", "o2"] });
  // a sentence after a list is not about its last number; it is about all of them, if it says so
  assert.deepEqual(draft("5番 教会の鐘、6番 足音。4チャンネルの雑音駆動音声。"), { e5: ["教会の鐘", "o2"], e6: ["足音", "o0"] });
  assert.deepEqual(draft("5番 教会の鐘、6番 足音。すべて4チャンネルの雑音駆動音声です。"), { e5: ["教会の鐘（4チャンネルの雑音駆動音声）", "o2"], e6: ["足音（4チャンネルの雑音駆動音声）", "o0"] });
  assert.deepEqual(draft("5番 教会の鐘。遠くで鳴っています。"), { e5: ["教会の鐘。遠くで鳴っています", "o2"] }, "alone on its line, it is");
  // counted from one again under a ring; a ring that is not there changes nothing
  assert.deepEqual(draft("① 1番 水を注ぐ ② 1番 教会の鐘、2番 足音"), { e1: ["水を注ぐ", "o7"], e5: ["教会の鐘", "o2"], e6: ["足音", "o0"] });
  assert.deepEqual(draft("② 5番 教会の鐘、1番 水を注ぐ"), { e1: ["水を注ぐ", "o7"], e5: ["教会の鐘", "o2"] });
  assert.deepEqual(draft("③ 5番 教会の鐘"), { e5: ["教会の鐘", "o2"] });
  assert.deepEqual(draft("環境音クイズの後半（②）は、1番 教会の鐘、2番 足音"), { e5: ["教会の鐘", "o2"], e6: ["足音", "o0"] });
  assert.deepEqual(draftFrom(sound.FORM, ""), []);
  for (const i of draftFrom(sound.FORM, MEMO)) assert.deepEqual(Object.keys(i), ["id", "stimulus", "answer", "fresh"], "of the same shape as the proposals of an AI");
});

test("a line of the notes that names a section or a heading says where the numbers under it belong", () => {
  const draft = (memo, form = sound.COMBINED) => Object.fromEntries(draftFrom(form, memo).map(i => [i.id, i.stimulus]));
  const four = { "g1.r0": "途切れなし", "g1.r1": "途切れあり＋雑音", "g1.r2": "途切れあり", "g1.r3": "雑音だけを重ねる" }, first = "1番 途切れなし\n2番 途切れあり＋雑音\n3番 途切れあり\n4番 雑音だけを重ねる";
  const two = { e1: "水を注ぐ", e2: "缶を開ける" };
  // the title as it stands in the questionnaire, and without the number of the class; with a mark or a number of its own
  for (const name of ["まず聴いてみる（第11回）", "まず聴いてみる", "■ まず聴いてみる", "【まず聴いてみる】", "1. まず聴いてみる", "第11回　まず聴いてみる", "まず 聴いてみる："]) assert.deepEqual(draft(`${name}\n${first}`), four, name);
  assert.deepEqual(draft(`まず聴いてみる\n${first}\n\n環境音クイズ\n① 1番 水を注ぐ、2番 缶を開ける`), { ...four, ...two }, "each number belongs to the last name above it");
  assert.deepEqual(draft(`1. まず聴いてみる\n${first}\n2. 環境音クイズ\n1番 水を注ぐ\n2番 缶を開ける`), { ...four, ...two });
  assert.deepEqual(draft(first), {}, "without a name: the same numbers stand in two sections");
  assert.deepEqual(draft(`第11回 聴覚心理学\n${first}`), {}, "the title of the survey names no part of it");
  // a heading within a section; the number in it is not that of a question
  assert.deepEqual(draft("②（雑音駆動音声）\n1番 鐘の音\n2番 歩く音", cleanForm({ title: "T", items: [
    { id: "t1", type: "text", title: "①（そのままの音）" }, ...["a", "b"].map((id, i) => ({ id, type: "short", title: `${i + 1}番` })),
    { id: "t2", type: "text", title: "②（雑音駆動音声）" }, ...["c", "d"].map((id, i) => ({ id, type: "short", title: `${i + 1}番` })),
  ] })), { c: "鐘の音", d: "歩く音" });
  // the questions of the section have numbers of their own (「1. …」), and still 「1番」 is the row
  const asked = cleanForm({ title: "T", items: [
    { id: "g", type: "grid", title: "1. どう聞こえましたか？", rows: ["1番", "2番", "3番", "4番"].map((label, i) => ({ id: "r" + i, label })), cols: opt("途切れて聞こえた", "続いて聞こえた") },
    { id: "f", type: "paragraph", title: "2. 気づいたことがあれば書いてください。" },
  ] });
  const rows = { "g.r0": "純音", "g.r1": "純音＋雑音", "g.r2": "複合音", "g.r3": "複合音＋雑音" };
  assert.deepEqual(draft("1番 純音\n2番 純音＋雑音\n3番 複合音\n4番 複合音＋雑音", asked), rows);
  assert.deepEqual(draft("1. 純音\n2. 純音＋雑音\n3. 複合音\n4. 複合音＋雑音", asked), rows, "there are four rows, and only two questions");
  assert.deepEqual(draft("1. 純音\n2. 純音＋雑音", asked), {}, "the rows, or the questions?");
  // a choice that is called like a section is an answer, and not the name of that section
  const same = cleanForm({ title: "T", items: [{ id: "s1", type: "section", title: "音楽" }, { id: "m", type: "radio", title: "1番", options: opt("音楽", "話し声") }, { id: "s2", type: "section", title: "話し声" }, { id: "v", type: "short", title: "2番" }] });
  assert.deepEqual(draft("1番 話し声\n2番 朗読", same), { m: "話し声", v: "朗読" });
});

test("what is said of several numbers at once goes to each of them, beside its own text", () => {
  const draft = memo => Object.fromEntries(draftFrom(sound.COMBINED, memo).map(i => [i.id, i.stimulus])), all = (ids, s) => Object.fromEntries(ids.map(id => [id, s])), late = ["e5", "e6", "e7", "e8"];
  for (const said of ["5〜8番は雑音駆動音声", "5番〜8番は、すべて雑音駆動音声です。", "5番から8番は雑音駆動音声", "5-8番は雑音駆動音声", "5〜8番 雑音駆動音声", "5〜8：雑音駆動音声", "②（5〜8番）は雑音駆動音声"]) assert.deepEqual(draft(said), all(late, "雑音駆動音声"), said);
  for (const memo of ["5番 教会の鐘、8番 時計\n5〜8番は雑音駆動音声（8チャンネル）", "5〜8番は雑音駆動音声（8チャンネル）。\n5番 教会の鐘\n8番 時計"]) {
    assert.deepEqual(draft(memo), { e5: "教会の鐘（雑音駆動音声、8チャンネル）", e6: "雑音駆動音声（8チャンネル）", e7: "雑音駆動音声（8チャンネル）", e8: "時計（雑音駆動音声、8チャンネル）" }, memo);
  }
  assert.deepEqual(draft("まず聴いてみる\n1番と3番は純音です。2番・4番は純音と雑音です。"), { "g1.r0": "純音", "g1.r1": "純音と雑音", "g1.r2": "純音", "g1.r3": "純音と雑音" });
  assert.deepEqual(draft("まず聴いてみる\n1番と2番は純音、3番と4番は複合音。1番と3番は途中が無音、2番と4番は途中が雑音。"), { "g1.r0": "純音（途中が無音）", "g1.r1": "純音（途中が雑音）", "g1.r2": "複合音（途中が無音）", "g1.r3": "複合音（途中が雑音）" });
  assert.deepEqual(draft("5番と7番は無音を、6番と8番は雑音を入れた音"), { e6: "雑音を入れた音", e8: "雑音を入れた音" }, "half a sentence is no text");
  assert.deepEqual(draft("5番は雑音駆動音声の鐘です\n5番と6番は雑音駆動音声"), { e5: "雑音駆動音声の鐘", e6: "雑音駆動音声" }, "not said twice");
  assert.deepEqual(draft("1-2番 缶を開ける"), {}, "the second one of the first set, perhaps");
  assert.deepEqual(draft("Sounds 5-8 are noise-vocoded.\nSound 5: a church bell"), { e5: "a church bell (noise-vocoded)", ...all(late.slice(1), "noise-vocoded") });
});

test("one thing for each of several numbers: a list in their order, after 5〜8番, Q8 to Q11 or a ring", () => {
  const draft = memo => Object.fromEntries(draftFrom(sound.COMBINED, memo).map(i => [i.id, [i.stimulus, ...i.answer]])), late = (list, more = "") => Object.fromEntries(list.map((s, i) => ["e" + (i + 5), [s + more, ["o2", "o0", "o6", "o4"][i]]]));
  const names = ["鐘", "足音", "ニワトリ", "時計"];
  for (const memo of ["5〜8番：鐘、足音、ニワトリ、時計", "5番から8番は、鐘・足音・ニワトリ・時計の順です。", "5-8番 鐘、足音、ニワトリ、時計", "Q8〜Q11：鐘、足音、ニワトリ、時計", "問8〜11 鐘／足音／ニワトリ／時計", "② 鐘、足音、ニワトリ、時計", "環境音クイズ\n②：鐘、足音、ニワトリ、時計"]) assert.deepEqual(draft(memo), late(names), memo);
  for (const memo of ["5〜8番は雑音駆動音声（8チャンネル）：鐘、足音、ニワトリ、時計", "②は雑音駆動音声（8チャンネル）で、鐘、足音、ニワトリ、時計"]) assert.deepEqual(draft(memo), late(names, "（雑音駆動音声、8チャンネル）"), memo);
  assert.deepEqual(draft("3番と4番 ガラス、鳥のさえずり"), { e3: ["ガラス", "o1"], e4: ["鳥のさえずり", "o5"] });
  assert.deepEqual(draft("Q8 to Q11 were noise-vocoded (8 channels): church bell, footsteps, rooster and clock."), Object.fromEntries(["church bell", "footsteps", "rooster", "clock"].map((s, i) => ["e" + (i + 5), [`${s} (noise-vocoded, 8 channels)`]])));
  // Without choices: three at least, and neither measures nor parts of a sentence. As many as there are numbers, or none
  const rows = memo => Object.values(draft("まず聴いてみる\n" + memo)).map(([s]) => s);
  assert.deepEqual(rows("1〜4番は、短い純音、長い純音、上昇音、下降音の順です"), ["短い純音", "長い純音", "上昇音", "下降音"]);
  assert.deepEqual(rows("1〜3番は、純音、1000 Hz、60 dB"), Array(3).fill("純音、1000 Hz、60 dB"));
  assert.deepEqual(rows("1〜3番は、音を鳴らし、止めて、また鳴らした音"), Array(3).fill("音を鳴らし、止めて、また鳴らした音"));
  assert.deepEqual(rows("1番と2番は、純音、雑音"), Array(2).fill("純音、雑音"));
  for (const memo of ["5〜8番：鐘、足音、ニワトリ", "1〜4番は、水を注ぐ音や缶を開ける音です。"]) assert.deepEqual(draft(memo), {}, memo + ": not clear");
});

test("a list copied from a table, and one whose words are not those of the choices", () => {
  const draft = memo => Object.fromEntries(draftFrom(sound.COMBINED, memo).map(i => [i.id, [i.stimulus, ...i.answer]]));
  assert.deepEqual(draft("環境音クイズ\n1\t水を注ぐ\n2\t缶を開ける"), { e1: ["水を注ぐ", "o7"], e2: ["缶を開ける", "o3"] });
  assert.deepEqual(draft("番号\t音\n1番\t水を注ぐ\n2番\t缶を開ける"), { e1: ["水を注ぐ", "o7"], e2: ["缶を開ける", "o3"] });
  assert.deepEqual(Object.keys(draft(Array.from({ length: 8 }, (_, i) => `${i + 1}. サンプル${"ABCDEFGH"[i]}`).join("\n"))), ["e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"], "one to eight: only the quiz has as many");
  // the numbers begin again: another list
  assert.deepEqual(Object.keys(draft("1. サンプルA\n2. サンプルB\n3. サンプルC\n4. サンプルD\n1. 水を注ぐ\n2. 缶を開ける")), ["e1", "e2"]);
  assert.deepEqual(draft("5番 教会の鐘 8チャンネル、6番 足音 16チャンネル"), { e5: ["教会の鐘 8チャンネル", "o2"], e6: ["足音 16チャンネル", "o0"] }, "other numbers are none of a question");
});

// ---------------------------------------------------------------- the same by the AI of the server

const aiOf = reply => ({ calls: [], async run(model, input) { this.calls.push({ model, input }); return typeof reply === "function" ? reply(model) : reply; } });
const REPLIED = { response: { stimuli: [{ q: "Q4", row: "", stimulus: "水を注ぐ音", answer: "水を注ぐ" }, { q: "Q6", row: "", stimulus: "ガラスのコップが割れる音", answer: "ガラスが割れる" }, { q: "Q11", row: "", from: "", stimulus: "犬の声", answer: "足音" }, { q: "Q40", row: "", stimulus: "犬", answer: "" }] } };

test("server: the notes go to the AI with the questions, never with an answer of a student, and are not kept", async () => {
  const ai = aiOf(REPLIED), env = await makeEnv({ AI: ai });
  const { sid, key } = (await onWorker(env, "POST", "/sessions", { exp: "survey", form: sound.FORM, config: { lang: "ja" } })).json;
  const sent = await onWorker(env, "POST", `/sessions/${sid}/submit`, { device: "device-0001", value: checkAnswers(sound.FORM, { ...sound.ROWS[0].answers, a2: "学生だけが書いたこと" }).value });
  assert.equal(sent.status, 200, sent.text);
  const r = await onWorker(env, "POST", `/sessions/${sid}/stimuli`, { key, memo: MEMO, lang: "ja" });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.items, [{ id: "e1", stimulus: "水を注ぐ音", answer: ["o7"], fresh: [] }, { id: "e3", stimulus: "ガラスのコップが割れる音", answer: ["o1"], fresh: ["コップ"] }], "without what it has made up about Q11");
  assert.equal(r.json.left, 19);
  const asked = JSON.stringify(ai.calls[0].input);
  assert.ok(asked.includes("② 8番") && asked.includes("8チャンネルの雑音駆動音声"));
  assert.ok(!asked.includes("学生だけが書いたこと"));
  assert.deepEqual(ai.calls[0].input.response_format, REPLY);
  // nothing of the notes is in the database, nor of the reply; the questionnaire is as it was
  for (const { name } of (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results) {
    const all = JSON.stringify((await env.DB.prepare(`SELECT * FROM "${name}"`).all()).results);
    for (const word of ["8チャンネル", "水を注ぐ音", "コップ"]) assert.ok(!all.includes(word), `${name}: ${word}`);
  }
  assert.deepEqual((await onWorker(env, "POST", `/sessions/${sid}/results`, { key, since: 0 })).json.form, sound.FORM);
});

test("server: only with the key, only with notes, and within the limits that the summaries share", async () => {
  const none = await makeEnv(), made = async env => (await onWorker(env, "POST", "/sessions", { exp: "survey", form: sound.FORM })).json;
  const plain = await made(none);
  let r = await onWorker(none, "POST", `/sessions/${plain.sid}/stimuli`, { key: plain.key, memo: MEMO });
  assert.deepEqual([r.status, r.json.error], [501, "no_ai"]);

  const ai = aiOf(REPLIED), env = await makeEnv({ AI: ai, AI_PER_SURVEY: "2" }), s = await made(env), ask = more => onWorker(env, "POST", `/sessions/${s.sid}/stimuli`, { key: s.key, memo: MEMO, ...more });
  assert.equal((await ask({ key: "x".repeat(22) })).status, 403);
  for (const memo of ["", "  \n ", null, 5, ["1番"]]) assert.equal((await ask({ memo })).status, 400, String(memo));
  assert.equal((await onWorker(env, "GET", `/sessions/${s.sid}/stimuli`)).status, 404);
  assert.equal(ai.calls.length, 0);
  const long = await ask({ memo: "あ".repeat(MEMO_MAX) });
  assert.equal(long.status, 200, long.text);
  assert.equal((await ask({ memo: "あ".repeat(MEMO_MAX * 2) })).status, 413);
  assert.equal((await onWorker(env, "POST", `/sessions/${s.sid}/summarize`, { key: s.key, qid: "a2", task: "summary", texts: ["a"] })).status, 502, "the summary counts too (this model gave no text)");
  r = await ask();
  assert.deepEqual([r.status, r.json.error, r.json.per], [429, "ai_limit", "survey"]);
  // a pack or an experiment has no questions of this kind
  const exp = (await onWorker(env, "POST", "/sessions", { exp: "streaming" })).json;
  assert.equal((await onWorker(env, "POST", `/sessions/${exp.sid}/stimuli`, { key: exp.key, memo: MEMO })).status, 400);
});

test("server: text around the JSON is no harm, and a reply that cannot be used is said to be one", async () => {
  const run = async reply => {
    const env = await makeEnv({ AI: aiOf(reply) }), { sid, key } = (await onWorker(env, "POST", "/sessions", { exp: "survey", form: sound.FORM })).json;
    return onWorker(env, "POST", `/sessions/${sid}/stimuli`, { key, memo: MEMO, lang: "en" });
  };
  const text = await run({ response: 'Here it is:\n{"stimuli":[{"q":"Q4","row":"","stimulus":"water","answer":""}]}\nDone.' });
  assert.deepEqual(text.json.items, [{ id: "e1", stimulus: "water", answer: [], fresh: ["water"] }]);
  for (const bad of [{ response: "分かりません" }, { response: '{"stimuli":' }, { response: { groups: [] } }]) { const r = await run(bad); assert.deepEqual([r.status, r.json.error], [502, "ai_failed"], JSON.stringify(bad)); }
});

test("trial server: the numbers in the notes, without an AI", async () => {
  const env = null, { sid, key } = (await onDemo(env, "POST", "/sessions", { exp: "survey", form: sound.FORM })).json;
  const r = await onDemo(env, "POST", `/sessions/${sid}/stimuli`, { key, memo: MEMO });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.items, draftFrom(sound.FORM, MEMO));
  assert.equal((await onDemo(env, "POST", `/sessions/${sid}/stimuli`, { key, memo: " " })).status, 400);
  assert.equal((await onDemo(env, "POST", `/sessions/${sid}/stimuli`, { key: "x".repeat(22), memo: MEMO })).status, 403);
});

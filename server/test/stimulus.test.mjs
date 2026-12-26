// Tests for 「どんな音だったか」, what was played, which a teacher notes for the figures of the results (`stimulus` on a
// question and on a row of a grid): the format (js/survey/form.js), and above all that it never reaches the students,
// by the server against real SQLite and by the trial server (js/demo-server.js).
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

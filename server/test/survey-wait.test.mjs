// Tests for the waiting page before a section of a survey (「しばらくお待ちください」, `wait` on a section): the format
// and the way through it (js/survey/form.js), the counting (js/survey/aggregate.js), the AI format (survey/lenient.js),
// and the server's part answers, against real SQLite; the trial server (js/demo-server.js) follows the same rules.
// Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import {
  cleanForm, checkAnswers, checkPart, partOf, pathOf, sectionsOf, studentForm, shapeChange, waitsOf, heldAt, openSection, LIMITS,
} from "../../js/survey/form.js";
import { aggregate, studentView } from "../../js/survey/aggregate.js";
import { normalizeImport } from "../../survey/lenient.js";
import { buildKeepFile, KEEP_ID } from "../../survey/keepfile.js";
import words from "../../survey/i18n/edit.ja.js";

ensureWebCrypto();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;
const travel = ms => { shift += ms; };

const envs = [];
after(async () => { for (const e of envs) await e.DB.close(); });
async function makeEnv() {
  const DB = await openD1(":memory:");
  await DB.exec(SCHEMA);
  const env = { DB, ALLOWED_ORIGINS: "https://x.example", ALLOW_LOCALHOST: "1", CREATE_PER_MIN: "1000" };
  envs.push(env);
  return env;
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
async function onWorker(env, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers["Content-Type"] = "text/plain;charset=UTF-8"; }
  const res = await worker.fetch(new Request("https://api.example.test/v1" + path, init), env, ctx);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const dev = i => "device-" + String(i).padStart(4, "0");
/** Three pages: students wait before the second and the third. */
const RAW = {
  title: "第11回 聞き取り", quiz: { on: true, show: "submit" },
  items: [
    { id: "q1", type: "radio", title: "1つめの音は？", required: true, options: opt("高い", "低い"), key: { points: 2, answer: "o0" } },
    { id: "q2", type: "short", title: "感想", valid: { kind: "regex", pattern: "^.{3,}$" } },
    { id: "s2", type: "section", title: "2つめの音", wait: true, waitNote: " 音の説明を聞いてから、\n次に進みます。 " },
    { id: "q3", type: "radio", title: "2つめの音は？", required: true, options: opt("高い", "低い"), key: { points: 1, answer: "o1" } },
    { id: "s3", type: "section", title: "", wait: true },
    { id: "q4", type: "scale", title: "難しさ", lo: 1, hi: 5 },
  ],
};
const FORM = cleanForm(RAW);
const PART1 = '{">":"s2","q1":"o0","q2":"よく聞こえた"}';

test("form: a section may have a waiting page with a line; nothing else may", () => {
  const s2 = FORM.items.find(it => it.id === "s2");
  assert.deepEqual([s2.wait, s2.waitNote], [true, "音の説明を聞いてから、 次に進みます。"]);
  const one = extra => cleanForm({ title: "t", items: [{ id: "q1", type: "short", title: "q", wait: true, waitNote: "x" }, { id: "s1", type: "section", title: "s", ...extra }, { id: "q2", type: "short", title: "q" }] });
  assert.equal("wait" in one({}).items[0] || "waitNote" in one({}).items[0], false);                 // not on a question
  assert.equal("wait" in one({ wait: false, waitNote: "x" }).items[1], false);
  assert.equal("waitNote" in one({ wait: false, waitNote: "x" }).items[1], false);                    // the line goes with it
  assert.equal("wait" in one({ wait: "yes" }).items[1], false);
  assert.equal("waitNote" in one({ wait: true, waitNote: "  " }).items[1], false);
  assert.equal(one({ wait: true, waitNote: "あ".repeat(200) }).items[1].waitNote.length, LIMITS.waitNote);
  assert.deepEqual(cleanForm(FORM), FORM);
  assert.deepEqual(studentForm(FORM).items.find(it => it.id === "s2"), s2);                          // students get it
  assert.deepEqual(sectionsOf(FORM).map(s => [s.id, s.wait]), [["", false], ["s2", true], ["s3", true]]);
  assert.deepEqual(waitsOf(FORM), [{ id: "s2", title: "2つめの音", page: 1, note: "音の説明を聞いてから、 次に進みます。" }, { id: "s3", title: "", page: 2, note: "" }]);
});

test("form: after handing out, the line may be corrected, the waiting page itself may not come or go", () => {
  const change = f => { const x = structuredClone(FORM); f(x.items.find(it => it.id === "s2")); return shapeChange(FORM, cleanForm(x)); };
  assert.equal(change(s => { s.waitNote = "説明のあとで進みます。"; }), null);
  assert.equal(change(s => { delete s.waitNote; }), null);
  assert.ok(change(s => { delete s.wait; }));
});

test("the way: a student is held before the first section that is not open", () => {
  const path = pathOf(FORM, {});
  assert.deepEqual(path, [0, 1, 2]);
  assert.equal(heldAt(FORM, path, 0, {}), -1);
  assert.equal(heldAt(FORM, path, 1, {}), 1);
  assert.equal(heldAt(FORM, path, 2, {}), 1);
  assert.equal(heldAt(FORM, path, 1, { s2: 1 }), -1);
  assert.equal(heldAt(FORM, path, 2, { s2: 1 }), 2);
  assert.equal(heldAt(FORM, path, 2, { s2: 1, s3: 1 }), -1);
  assert.equal(heldAt(FORM, path, 2), 1);
  // only sections on this student's way count
  const jump = cleanForm({ title: "t", items: [
    { id: "q1", type: "radio", title: "q", options: opt("a", "b"), goto: { o0: "s3" } },
    { id: "s2", type: "section", title: "2", wait: true }, { id: "q2", type: "short", title: "q" },
    { id: "s3", type: "section", title: "3" }, { id: "q3", type: "short", title: "q" }] });
  assert.equal(heldAt(jump, pathOf(jump, { q1: "o0" }), 2, {}), -1);
  assert.equal(heldAt(jump, pathOf(jump, { q1: "o1" }), 2, {}), 1);
});

test("opening a section opens those before it; closing one closes that one only", () => {
  assert.deepEqual(openSection(FORM, { q1: 1 }, "s2", true), { q1: 1, s2: 1 });
  assert.deepEqual(openSection(FORM, { q1: 1 }, "s3", true), { q1: 1, s2: 1, s3: 1 });
  assert.deepEqual(openSection(FORM, { s2: 1, s3: 1 }, "s2", false), { s3: 1 });
  assert.deepEqual(openSection(FORM, { q1: 1 }, "nope", true), { q1: 1 });
});

test("answers up to a section: only the pages before it, in the stored shape", () => {
  const p = checkPart(FORM, { q3: "o1", q2: "よく聞こえた", q1: "o0", q4: 3 }, "s2");
  assert.deepEqual([p.ok, p.value], [true, PART1]);
  assert.equal(partOf(JSON.parse(p.value)), "s2");
  assert.equal(partOf({ q1: "o0" }), "");
  assert.equal(partOf(null), "");
  // the stored string is checked again as it is, without change
  assert.equal(checkPart(FORM, JSON.parse(PART1), "s2").value, PART1);
  assert.equal(checkPart(FORM, { q1: "o0", q3: "o1", q4: 3 }, "s3").value, '{">":"s3","q1":"o0","q3":"o1"}');
  // a required question before it, and (on the student's page) the teacher's checks
  assert.deepEqual(checkPart(FORM, { q2: "よく聞こえた" }, "s2").errors, { q1: "required" });
  assert.equal(checkPart(FORM, { q1: "o0", q2: "はい" }, "s2").ok, true);
  assert.equal(checkPart(FORM, { q1: "o0", q2: "はい" }, "s2", { strict: true }).ok, false);
  // questions after it are not asked for yet
  assert.equal(checkPart(FORM, { q1: "o0" }, "s2", { strict: true }).ok, true);
  // not a section that students wait for, or not on the way there
  assert.equal(checkPart(FORM, { q1: "o0" }, "q3"), null);
  assert.equal(checkPart(FORM, { q1: "o0" }, ""), null);
  assert.equal(checkPart(cleanForm({ ...RAW, items: RAW.items.map(it => ({ ...it, wait: undefined })) }), { q1: "o0" }, "s2"), null);
  // whole answers never carry the mark
  assert.equal(checkAnswers(FORM, { ...JSON.parse(PART1), q3: "o1" }).value, '{"q1":"o0","q2":"よく聞こえた","q3":"o1"}');
});

test("counting: parts count for their questions, but have no score yet", () => {
  const rows = [{ answers: JSON.parse(PART1) }, { answers: { q1: "o1", q3: "o1" } }];
  const agg = aggregate(FORM, rows);
  assert.equal(agg.n, 2);
  assert.deepEqual(agg.per.q1.counts, { o0: 1, o1: 1 });
  assert.equal(agg.per.q1.right, 1);
  assert.deepEqual(agg.score.dist, { 1: 1 });
  assert.equal(JSON.stringify(studentView(FORM, agg, { opened: { s2: 1 } })).includes('"s2"'), false);   // no results of a section
});

test("AI format: wait and waitNote of a section", () => {
  const src = more => JSON.stringify({ title: "t", questions: [{ type: "short", title: "a" }, { type: "section", title: "後半", ...more }, { type: "short", title: "b" }] });
  const section = more => normalizeImport(src(more)).form.items[1];
  assert.deepEqual([section({ wait: true, waitNote: "説明を聞いてください。" }).wait, section({ wait: true, waitNote: "説明を聞いてください。" }).waitNote], [true, "説明を聞いてください。"]);
  assert.equal("wait" in section({}), false);
  assert.equal("wait" in section({ wait: false, waitNote: "x" }), false);
});

test("the printable copy says where students wait, with the line escaped, and opens again as it was", () => {
  const form = structuredClone(FORM);
  form.items.find(it => it.id === "s2").waitNote = "<b>スライド</b> & 説明";
  const w = (k, v = {}) => (words[k.replace(/^sve\./, "")] || k).replace(/\{(\w+)\}/g, (_, n) => v[n]);
  const html = buildKeepFile({ form, lang: "ja", w });
  const lines = html.replace(/<script[\s\S]*$/, "").replace(/<\/?(?:span|wbr)[^>]*>|[\u200b\u2060]/g, "").split("\n").filter(l => l.includes("待機画面"));
  assert.equal(lines.length, 2, lines.join("\n"));
  assert.ok(lines[0].includes("このセクションの前に待機画面を表示（ひとこと：&lt;b&gt;スライド&lt;/b&gt; &amp; 説明）"), lines[0]);
  assert.ok(lines[1].includes("このセクションの前に待機画面を表示") && !lines[1].includes("ひとこと"), lines[1]);
  const data = JSON.parse(html.match(new RegExp(`id="${KEEP_ID}">([\\s\\S]*?)</script>`))[1]);
  assert.deepEqual(cleanForm(data.form), form);
});

// ---------------------------------------------------------------- the server, and the trial server in the page

const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: k => { store.delete(k); } };
globalThis.location = new URL("http://localhost/share.html");
const demo = await import("../../js/demo-server.js");
const later = globalThis.setTimeout;                  // (the trial server answers after a moment, like a real one: not here)
globalThis.setTimeout = (f, ms, ...a) => later(f, 0, ...a);
async function onDemo(_, method, path, body) {
  try { return { status: 200, json: await demo.handle(method, "/v1" + path, body || {}) }; } catch (e) { return { status: e.status || 500, json: { error: e.code || String(e), ...(e.errors ? { errors: e.errors } : {}) } }; }
}

for (const [name, call] of [["server", onWorker], ["trial server", onDemo]]) {
  test(`${name}: answers up to a section, then the whole answers in their place`, async () => {
    const env = await makeEnv();
    const post = (path, body) => call(env, "POST", path, body), get = path => call(env, "GET", path);
    const made = await post("/sessions", { exp: "survey", form: { ...RAW, quiz: { on: false } } });
    const { sid, key } = made.json;
    const form = cleanForm({ ...RAW, quiz: { on: false } });
    const whole = checkAnswers(form, { q1: "o0", q2: "よく聞こえた", q3: "o1" }).value;
    assert.deepEqual((await get(`/sessions/${sid}`)).json.opened, {});
    let r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: PART1 });
    assert.deepEqual([r.status, r.json.n], [200, 1], JSON.stringify(r.json));
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: PART1 });
    assert.equal(r.json.same, true);
    // a part that is not in the stored shape, that misses a required question, or stops where nobody waits
    r = await post(`/sessions/${sid}/submit`, { device: dev(2), value: '{"q1":"o0",">":"s2"}' });
    assert.deepEqual([r.status, r.json.errors], [400, { form: "not_canonical" }]);
    r = await post(`/sessions/${sid}/submit`, { device: dev(2), value: '{">":"s2"}' });
    assert.deepEqual([r.status, r.json.errors], [400, { q1: "required" }]);
    r = await post(`/sessions/${sid}/submit`, { device: dev(2), value: '{">":"zz","q1":"o0"}' });
    assert.deepEqual([r.status, r.json.error], [400, "bad_request"]);
    // the teacher sees it, and opens the section; the pages of waiting students learn it with a very large since
    r = await post(`/sessions/${sid}/results`, { key, since: 0 });
    assert.deepEqual(r.json.items.map(i => partOf(JSON.parse(i.value))), ["s2"]);
    r = await get(`/sessions/${sid}/view?since=999999999999999`);
    assert.deepEqual([r.json.same, r.json.open, r.json.opened], [true, true, {}]);
    r = await post(`/sessions/${sid}/publish`, { key, opened: openSection(form, {}, "s2", true) });
    assert.deepEqual(r.json.opened, { s2: 1 });
    r = await get(`/sessions/${sid}/view?since=999999999999999`);
    assert.deepEqual(r.json.opened, { s2: 1 });
    assert.equal("pub" in r.json, false);
    assert.deepEqual((await get(`/sessions/${sid}`)).json.opened, { s2: 1 });
    // another part too soon has to wait; whole answers may follow at once
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: '{">":"s3","q1":"o0","q3":"o1"}' });
    assert.deepEqual([r.status, r.json.error], [429, "too_fast"]);
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: whole });
    assert.deepEqual([r.status, r.json.n], [200, 2], JSON.stringify(r.json));
    // a part that arrives late leaves the whole answers alone
    travel(7000);
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: PART1 });
    assert.deepEqual([r.status, r.json.same], [200, true]);
    r = await post(`/sessions/${sid}/results`, { key, since: 0 });
    assert.deepEqual(r.json.items.map(i => i.value), [whole]);
    assert.deepEqual(r.json.opened, { s2: 1 });
    // closed: no more parts, and the waiting pages are told so
    await post(`/sessions/${sid}/update`, { key, open: false });
    r = await post(`/sessions/${sid}/submit`, { device: dev(3), value: PART1 });
    assert.deepEqual([r.status, r.json.error], [409, "closed"]);
    r = await get(`/sessions/${sid}/view?since=999999999999999`);
    assert.equal(r.json.open, false);
  });

  test(`${name}: a quiz that takes one answer: parts show no right answers and do not count as it`, async () => {
    const env = await makeEnv();
    const post = (path, body) => call(env, "POST", path, body);
    const { sid } = (await post("/sessions", { exp: "survey", form: RAW })).json;
    let r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: PART1 });
    assert.deepEqual([r.status, "key" in r.json], [200, false]);
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: PART1 });
    assert.deepEqual([r.json.same, "key" in r.json], [true, false]);
    // back to the first page while waiting: another choice before the whole quiz is sent
    travel(7000);
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: '{">":"s2","q1":"o1"}' });
    assert.deepEqual([r.status, "key" in r.json], [200, false]);
    const whole = checkAnswers(FORM, { q1: "o0", q3: "o1" }).value;
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: whole });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.key.q1.answer, "o0");
    travel(7000);
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: checkAnswers(FORM, { q1: "o1", q3: "o1" }).value });
    assert.deepEqual([r.status, r.json.error], [409, "locked"]);
    r = await post(`/sessions/${sid}/submit`, { device: dev(1), value: PART1 });
    assert.deepEqual([r.status, r.json.same, "key" in r.json], [200, true, false]);
  });
}

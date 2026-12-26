// Tests for correcting the wording of a survey after it was handed out: what counts as wording
// (js/survey/form.js shapeChange) and the server's POST /v1/sessions/{sid}/form, against real SQLite.
// Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import { cleanForm, shapeChange, formShape } from "../../js/survey/form.js";

ensureWebCrypto();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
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
async function call(env, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers["Content-Type"] = "text/plain;charset=UTF-8"; }
  const res = await worker.fetch(new Request("https://api.example.test" + path, init), env, ctx);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const FORM = cleanForm({
  title: "第11回 ふりかえり", desc: "名前は書かないでください。",
  quiz: { on: true, show: "teacher" },
  items: [
    { id: "q1", type: "radio", title: "1 kHz の純音の周期は？", options: opt("1 ms", "10 ms"), key: { points: 1, answer: "o0", explain: "周期は周波数の逆数" } },
    { id: "s1", type: "section", title: "後半" },
    { id: "q2", type: "scale", title: "理解できましたか。", lo: 1, hi: 5, loLabel: "全く", hiLabel: "よく" },
    { id: "q3", type: "grid", title: "聞こえ方", rows: opt("A", "B"), cols: opt("1本", "2本") },
    { id: "q4", type: "short", title: "測定値", valid: { kind: "number", msg: "数で答えてください" } },
    { id: "b1", type: "image", title: "図", src: "https://example.org/a.png", alt: "図の説明" },
  ],
});
const fix = f => { const x = structuredClone(FORM); f(x); return cleanForm(x); };
const item = (form, id) => form.items.find(it => it.id === id);

test("wording only: titles, descriptions and every kind of words may change, nothing else", () => {
  assert.equal(shapeChange(FORM, FORM), null);
  const words = fix(f => {
    f.title = "第11回 ふりかえり（修正）";
    delete f.desc;
    item(f, "q1").title = "1 kHz の純音の周期はいくつですか。";
    item(f, "q1").desc = "単位に注意";
    item(f, "q1").options[1].label = "10 ms（ミリ秒）";
    item(f, "q1").key.explain = "周期 = 1 / 周波数";
    item(f, "s1").title = "後半の質問";
    Object.assign(item(f, "q2"), { loLabel: "まったく", hiLabel: "よく理解できた" });
    item(f, "q3").rows[0].label = "A の音";
    item(f, "q3").cols[1].label = "2本に分かれた";
    item(f, "q4").valid.msg = "数字で答えてください";
    item(f, "b1").alt = "周期の図";
  });
  assert.equal(shapeChange(FORM, words), null);
  assert.deepEqual(formShape(words), formShape(FORM));

  const changed = edit => shapeChange(FORM, fix(edit));
  assert.equal(changed(f => item(f, "q1").options.push({ id: "o2", label: "100 ms" })), "q1", "a choice added");
  assert.equal(changed(f => item(f, "q1").options.reverse()), "q1", "choices moved");
  assert.equal(changed(f => { item(f, "q1").key.answer = "o1"; }), "q1", "another right answer");
  assert.equal(changed(f => { item(f, "q1").key.points = 2; }), "q1");
  assert.equal(changed(f => { item(f, "q2").hi = 7; }), "q2");
  assert.equal(changed(f => { item(f, "q3").required = true; }), "q3");
  assert.equal(changed(f => { item(f, "q4").vis = "live"; }), "q4");
  assert.equal(changed(f => { item(f, "q4").valid = { kind: "number", int: true }; }), "q4");
  assert.equal(changed(f => { item(f, "b1").src = "https://example.org/b.png"; }), "b1");
  assert.equal(changed(f => { f.items[0].type = "dropdown"; }), "q1");
  assert.equal(changed(f => { [f.items[2], f.items[3]] = [f.items[3], f.items[2]]; }), "q2", "questions moved");
  assert.equal(changed(f => f.items.push({ id: "q9", type: "paragraph", title: "感想" })), "form", "a question added");
  assert.equal(changed(f => { f.quiz.show = "submit"; }), "form");
});

test("the server takes corrected wording with the key, keeps the answers, and refuses anything else", async () => {
  const env = await makeEnv();
  const sv = await call(env, "POST", "/v1/sessions", { exp: "survey", form: FORM, config: { title: "第11回" } });
  const ex = await call(env, "POST", "/v1/sessions", { exp: "magnitude", config: {} });
  assert.deepEqual([sv.status, ex.status], [201, 201]);
  const value = JSON.stringify({ q1: "o0", q2: 4 });
  const sent = await call(env, "POST", `/v1/sessions/${sv.json.sid}/submit`, { device: "student-0001", value });
  assert.equal(sent.status, 200);

  const words = fix(f => { item(f, "q1").title = "1 kHz の純音の周期はいくつですか。"; item(f, "q1").options[1].label = "10 ミリ秒"; });
  const r = await call(env, "POST", `/v1/sessions/${sv.json.sid}/form`, { key: sv.json.key, form: words });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.form, words);
  const shown = await call(env, "GET", `/v1/sessions/${sv.json.sid}`);
  assert.equal(item(shown.json.form, "q1").title, "1 kHz の純音の周期はいくつですか。");
  assert.ok(!("key" in item(shown.json.form, "q1")), "students still get no answer keys");
  const res = await call(env, "POST", `/v1/sessions/${sv.json.sid}/results`, { key: sv.json.key });
  assert.deepEqual(res.json.items.map(i => i.value), [value], "the answers already sent stay");
  assert.equal(item(res.json.form, "q1").options[1].label, "10 ミリ秒");
  // The same answers sent again still fit the questions as they are now
  assert.equal((await call(env, "POST", `/v1/sessions/${sv.json.sid}/submit`, { device: "student-0001", value })).json.same, true);

  const why = x => `${x.status} ${x.json.error}${x.json.why ? " " + x.json.why : ""}${x.json.at ? "@" + x.json.at : ""}`;
  const moved = fix(f => { item(f, "q1").options.reverse(); });
  assert.equal(why(await call(env, "POST", `/v1/sessions/${sv.json.sid}/form`, { key: sv.json.key, form: moved })), "400 bad_form shape@q1");
  assert.equal(why(await call(env, "POST", `/v1/sessions/${sv.json.sid}/form`, { key: sv.json.key, form: { items: [] } })), "400 bad_form no_questions@form");
  assert.equal((await call(env, "POST", `/v1/sessions/${sv.json.sid}/form`, { key: "x".repeat(22), form: words })).status, 403);
  assert.equal((await call(env, "POST", `/v1/sessions/${ex.json.sid}/form`, { key: ex.json.key, form: words })).status, 400, "only surveys have questions");
  assert.equal(item((await call(env, "GET", `/v1/sessions/${sv.json.sid}`)).json.form, "q1").options[0].label, "1 ms", "a refused change changes nothing");
});

test("corrected on two devices: the later one is told what the words are now, and nothing of the first one is undone", async () => {
  const env = await makeEnv(), sv = (await call(env, "POST", "/v1/sessions", { exp: "survey", form: FORM, config: {} })).json;
  const send = (form, was) => call(env, "POST", `/v1/sessions/${sv.sid}/form`, { key: sv.key, form, ...(was ? { was } : {}) });
  const now = async () => (await call(env, "POST", `/v1/sessions/${sv.sid}/results`, { key: sv.key })).json.form;
  const phone = fix(f => { item(f, "q1").title = "1 kHz の純音の周期はいくつですか。"; }), mac = fix(f => { item(f, "q1").options[1].label = "10 ミリ秒"; });
  assert.equal((await send(phone, sv.form)).status, 200);
  const late = await send(mac, sv.form);
  assert.deepEqual([late.status, late.json.error, late.json.form], [409, "changed", phone]);
  assert.deepEqual(await now(), phone, "nothing was stored");
  const both = fix(f => { item(f, "q1").title = "1 kHz の純音の周期はいくつですか。"; item(f, "q1").options[1].label = "10 ミリ秒"; });
  assert.equal((await send(both, late.json.form)).status, 200);
  assert.deepEqual(await now(), both);
  // Both at the same moment: one of them, and the other one hears of it
  const got = await Promise.all([send(phone, both), send(mac, both)]);
  assert.deepEqual(got.map(r => r.status).sort(), [200, 409]);
  const [first, second] = got[0].status === 200 ? got : [got[1], got[0]];
  assert.deepEqual([second.json.form, await now()], [first.json.form, first.json.form]);
  // Not a form at all; and a page from before, which does not say what it has corrected
  assert.equal((await send(both, "x")).status, 409);
  assert.equal((await send(both)).status, 200);
});

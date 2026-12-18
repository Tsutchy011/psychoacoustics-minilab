// Tests for surveys: the question format (js/survey/form.js), counting (js/survey/aggregate.js)
// and the server's survey routes, against real SQLite through tools/d1-local.
// Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker, { cleanup } from "../src/index.js";
import {
  cleanForm, FormError, checkAnswers, pathOf, sectionsOf, studentForm, scoreOf, sampleForm, blankItem,
  normAnswer, youtubeId, LIMITS, TYPES, resultRows,
} from "../../js/survey/form.js";
import { aggregate, studentView, toNumber } from "../../js/survey/aggregate.js";

ensureWebCrypto();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const DAY = 86_400_000;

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
async function call(env, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.body = typeof body === "string" ? body : JSON.stringify(body); init.headers["Content-Type"] = "text/plain;charset=UTF-8"; }
  const res = await worker.fetch(new Request("https://api.example.test" + path, init), env, ctx);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}
const post = (env, path, body) => call(env, "POST", path, body);
const get = (env, path) => call(env, "GET", path);
const dev = i => "device-" + String(i).padStart(4, "0");
const canon = (form, a) => checkAnswers(form, a).value;

function quizForm(show = "teacher") {
  return {
    title: "小テスト", quiz: { on: true, show },
    items: [
      { id: "q1", type: "radio", title: "1 kHz の周期は？", required: true, vis: "after",
        options: [{ id: "a", label: "1 ms" }, { id: "b", label: "10 ms" }], key: { points: 2, answer: "a", explain: "1/1000 s" } },
      { id: "q2", type: "short", title: "単位は？", vis: "teacher", key: { points: 1, answer: ["Hz", "ヘルツ"] } },
      { id: "q3", type: "checkbox", title: "両耳の手がかり", vis: "live",
        options: [{ id: "i", label: "ITD" }, { id: "l", label: "ILD" }, { id: "s", label: "スペクトル" }], key: { answer: ["i", "l"] } },
    ],
  };
}

// ---------------------------------------------------------------- the question format

test("form: cleaning keeps what is allowed and fills defaults", () => {
  const f = cleanForm(sampleForm("ja"));
  assert.equal(f.v, 1);
  assert.equal(f.items.length, 4);
  assert.equal(f.items[3].vis, "teacher");
  assert.equal(f.items[1].hi, 5);
  assert.equal(f.quiz.on, false);
  // every type can be made from the editor's blank item (after giving it a title)
  for (const type of TYPES) {
    const it = { ...blankItem(type), title: "x" };
    assert.doesNotThrow(() => cleanForm({ title: "t", items: [it] }), type);
  }
  const g = cleanForm({ title: "  a\n b ", items: [{ id: "x1", type: "short", title: "t", vis: "nope", extra: 1 }] });
  assert.equal(g.title, "a b");
  assert.equal(g.items[0].vis, "teacher");
  assert.equal(g.items[0].extra, undefined);
});

test("form: problems are named", () => {
  const why = raw => { try { cleanForm(raw); return "ok"; } catch (e) { assert.ok(e instanceof FormError); return e.code; } };
  assert.equal(why(null), "bad_form");
  assert.equal(why({ items: [] }), "no_questions");
  assert.equal(why({ items: [{ id: "a", type: "text", title: "only text" }] }), "no_questions");
  assert.equal(why({ items: [{ id: "a", type: "short" }, { id: "a", type: "short" }] }), "dup_id");
  assert.equal(why({ items: [{ id: "A!", type: "short" }] }), "bad_id");
  assert.equal(why({ items: [{ id: "a", type: "radio", options: [] }] }), "no_options");
  assert.equal(why({ items: [{ id: "a", type: "radio", options: [{ id: "x" }, { id: "x" }] }] }), "bad_option");
  assert.equal(why({ items: [{ id: "a", type: "short", valid: { kind: "regex", pattern: "(" } }] }), "bad_regex");
  assert.equal(why({ items: [{ id: "a", type: "short", media: { kind: "image", src: "http://x.example/a.png" } }] }), "bad_media");
  assert.equal(why({ items: [{ id: "a", type: "nope" }] }), "bad_type");
  const many = Array.from({ length: LIMITS.items + 1 }, (_, i) => ({ id: "q" + i, type: "short" }));
  assert.equal(why({ items: many }), "too_many_items");
  const long = Array.from({ length: 40 }, (_, i) => ({ id: "q" + i, type: "paragraph", title: "あ".repeat(200), desc: "い".repeat(1500) }));
  assert.equal(why({ items: long }), "too_large");
});

test("form: jumps only to sections of the form; loops end the form", () => {
  const f = cleanForm({
    title: "分岐",
    items: [
      { id: "q1", type: "radio", title: "経験は？", options: [{ id: "y", label: "ある" }, { id: "n", label: "ない" }], goto: { y: "s2", n: "s3", zz: "s2" } },
      { id: "s2", type: "section", title: "経験がある人", next: "submit" },
      { id: "q2", type: "short", title: "いつ？", required: true },
      { id: "s3", type: "section", title: "ない人", next: "nowhere" },
      { id: "q3", type: "scale", title: "興味", required: true, lo: 1, hi: 5 },
      { id: "s4", type: "section", title: "loop", next: "s3" },
      { id: "q4", type: "short", title: "last" },
    ],
  });
  assert.deepEqual(f.items[0].goto, { y: "s2", n: "s3" });
  assert.equal(f.items[3].next, undefined);
  assert.equal(sectionsOf(f).length, 4);
  assert.deepEqual(pathOf(f, { q1: "y" }), [0, 1]);
  assert.deepEqual(pathOf(f, { q1: "n" }), [0, 2, 3]);       // s4 jumps back to s3: stop there
  // a required question on a page that is skipped is not required
  assert.equal(checkAnswers(f, { q1: "n", q3: 4 }).ok, true);
  const c = checkAnswers(f, { q1: "y", q3: 4 });
  assert.deepEqual(c.errors, { q2: "required" });
  // answers to skipped pages are dropped
  assert.equal(checkAnswers(f, { q1: "y", q2: "昨年", q3: 4 }).value, JSON.stringify({ q1: "y", q2: "昨年" }));
});

test("answers: shapes and the teacher's checks", () => {
  const f = cleanForm({
    title: "checks",
    items: [
      { id: "n", type: "short", title: "数", valid: { kind: "number", int: true, min: 0, max: 100 } },
      { id: "l", type: "paragraph", title: "長さ", valid: { kind: "length", min: 3 } },
      { id: "e", type: "short", title: "mail", valid: { kind: "email" } },
      { id: "r", type: "short", title: "re", valid: { kind: "regex", pattern: "^[0-9]{3}$" } },
      { id: "c", type: "checkbox", title: "c", other: true, min: 2, max: 3, options: [{ id: "a" }, { id: "b" }, { id: "x" }] },
      { id: "g", type: "grid", title: "g", required: true, perCol: true, rows: [{ id: "r1" }, { id: "r2" }], cols: [{ id: "c1" }, { id: "c2" }] },
      { id: "d", type: "date", title: "d", year: false, time: true },
      { id: "t", type: "time", title: "t", duration: true },
      { id: "s", type: "scale", title: "s", lo: 0, hi: 10 },
      { id: "o", type: "radio", title: "o", other: true, options: [{ id: "a" }] },
    ],
  });
  const ok = {
    n: "４２", l: "abc", e: "a@b.cd", r: "123", c: ["x", "a", "~ほか"], g: { r1: "c2", r2: "c1" },
    d: "12-11T10:30", t: "1:05:00", s: 0, o: "~ その他 ",
  };
  const r = checkAnswers(f, ok, { strict: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.answers.c, ["a", "x", "~ほか"]);      // form order, "other" last
  assert.equal(r.answers.o, "~その他");
  const errs = a => checkAnswers(f, { ...ok, ...a }, { strict: true }).errors;
  assert.deepEqual(errs({ n: "1.5" }), { n: "int" });
  assert.deepEqual(errs({ n: "101" }), { n: "max" });
  assert.deepEqual(errs({ n: "abc" }), { n: "number" });
  assert.deepEqual(errs({ l: "ab" }), { l: "length_min" });
  assert.deepEqual(errs({ e: "nope" }), { e: "email" });
  assert.deepEqual(errs({ r: "12a" }), { r: "regex" });
  assert.deepEqual(errs({ c: ["a"] }), { c: "pick_min" });
  assert.deepEqual(errs({ c: ["a", "b", "x", "~y"] }), { c: "pick_max" });
  assert.deepEqual(errs({ c: ["zz"] }), { c: "bad" });
  assert.deepEqual(errs({ g: { r1: "c1", r2: "c1" } }), { g: "col_once" });
  assert.deepEqual(errs({ g: { r1: "c1" } }), { g: "row_required" });
  assert.deepEqual(errs({ d: "2026-12-11T10:30" }), { d: "bad" });   // the year is not asked
  assert.deepEqual(errs({ d: "02-30T10:30" }), { d: "bad" });
  assert.deepEqual(errs({ t: "1:65:00" }), { t: "bad" });
  assert.deepEqual(errs({ s: 11 }), { s: "bad" });
  assert.deepEqual(errs({ o: "~" + "あ".repeat(201) }), { o: "too_long" });
  // the server leaves out the teacher's own patterns (but keeps numbers and lengths)
  assert.equal(checkAnswers(f, { ...ok, r: "abc", e: "x" }).ok, true);
  assert.equal(checkAnswers(f, { ...ok, n: "x" }).ok, false);
  // empty answers are no answers
  assert.equal(checkAnswers(f, { n: "", l: "  ", c: [], g: { r1: "c1", r2: "c2" } }).value, JSON.stringify({ g: { r1: "c1", r2: "c2" } }));
});

test("quiz: answers are kept from students, and marked", () => {
  const f = cleanForm(quizForm());
  assert.equal(f.items[0].key.points, 2);
  assert.deepEqual(f.items[1].key.answer, ["Hz", "ヘルツ"]);
  assert.equal(f.items[2].key.points, 1);
  const s = studentForm(f);
  assert.ok(s.items.every(it => it.key === undefined));
  const sc = scoreOf(f, { q1: "a", q2: " ｈｚ ", q3: ["l", "i"] });
  assert.deepEqual([sc.got, sc.max], [4, 4]);
  const sc2 = scoreOf(f, { q1: "b", q3: ["i"] });
  assert.deepEqual([sc2.got, sc2.max], [0, 4]);
  assert.equal(normAnswer("ヘルツ"), normAnswer("へるつ"));
  // keys are dropped when the quiz is off
  assert.equal(cleanForm({ ...quizForm(), quiz: { on: false } }).items[0].key, undefined);
});

test("counting and what students see", () => {
  const f = cleanForm({
    ...sampleForm("ja"),
    items: [...sampleForm("ja").items, { id: "q5", type: "short", title: "数", vis: "live", valid: { kind: "number" } }],
  });
  const rows = [
    { answers: { q1: "a", q2: 4, q3: ["a", "~むずかしい"], q4: "楽しかった", q5: "3" } },
    { answers: { q1: "b", q2: 5, q3: ["b"], q4: "名前: 山田", q5: "1,000" } },
    { answers: { q1: "a", q2: 2 } },
  ];
  const agg = aggregate(f, rows);
  assert.equal(agg.n, 3);
  assert.deepEqual(agg.per.q1.counts, { a: 2, b: 1, c: 0, d: 0 });
  assert.equal(agg.per.q2.mean, 11 / 3);
  assert.equal(agg.per.q2.median, 4);
  assert.deepEqual(agg.per.q3.counts, { a: 1, b: 1, c: 0 });
  assert.deepEqual(agg.per.q3.other, ["むずかしい"]);
  assert.deepEqual(agg.per.q4.texts, ["楽しかった", "名前: 山田"]);
  assert.deepEqual(agg.per.q5.values, [3, 1000]);
  assert.equal(toNumber("１,０００"), 1000);
  // students: q1 waits for the teacher (vis "after"), q4 is for the teacher only;
  // "other" texts never go out, and free text only as the teacher chose
  let v = studentView(f, agg);
  assert.deepEqual(Object.keys(v.items).sort(), ["q2", "q3", "q5"]);
  assert.equal(v.items.q3.other, undefined);
  assert.equal(v.items.q3.otherN, 1);
  v = studentView(f, agg, { opened: { q1: 1 } });
  assert.ok(v.items.q1);
  const f2 = cleanForm({ ...f, items: f.items.map(it => (it.id === "q4" ? { ...it, vis: "live" } : it)) });
  v = studentView(f2, aggregate(f2, rows), { shown: { q4: { cats: [{ name: "感想", n: 1 }], summary: "楽しかった人が多い" } } });
  assert.deepEqual(v.items.q4, { type: "paragraph", n: 2, cats: [{ name: "感想", n: 1 }], summary: "楽しかった人が多い" });
  assert.equal(JSON.stringify(v).includes("山田"), false);
});

test("quiz counting: right answers and the score spread", () => {
  const f = cleanForm(quizForm());
  const agg = aggregate(f, [{ answers: { q1: "a", q2: "Hz", q3: ["i", "l"] } }, { answers: { q1: "b", q3: ["i"] } }]);
  assert.equal(agg.per.q1.right, 1);
  assert.equal(agg.score.max, 4);
  assert.deepEqual(agg.score.dist, { 4: 1, 0: 1 });
  const v = studentView(f, agg, { opened: { keys: 1 } });
  assert.equal(v.keys.q1.answer, "a");
  assert.equal(v.items.q1, undefined);              // results of q1 are still closed
  assert.equal(studentView(f, agg).keys, undefined);
});

test("youtube addresses", () => {
  assert.equal(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://example.com/watch?v=dQw4w9WgXcQ"), "");
});

// ---------------------------------------------------------------- the server

async function newSurvey(env, form = sampleForm("ja"), extra = {}) {
  const r = await post(env, "/v1/sessions", { exp: "survey", form, config: { title: "1年A組", lang: "ja" }, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json;
}

test("server: making a survey; students get the questions without answers", async () => {
  const env = await makeEnv();
  const s = await newSurvey(env, quizForm());
  assert.equal(s.exp, "survey");
  assert.equal(s.form.items[0].key.answer, "a");
  const r = await get(env, `/v1/sessions/${s.sid}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.exp, "survey");
  assert.equal(r.json.form.title, "小テスト");
  assert.ok(r.json.form.items.every(it => it.key === undefined));
  assert.equal(r.json.pub_at, 0);
  let bad = await post(env, "/v1/sessions", { exp: "survey", form: { items: [] } });
  assert.equal(bad.status, 400);
  assert.deepEqual([bad.json.error, bad.json.why], ["bad_form", "no_questions"]);
  bad = await post(env, "/v1/sessions", { exp: "survey" });
  assert.equal(bad.json.why, "bad_form");
});

test("server: a survey of 20 KB is accepted (bodies above 2 KB)", async () => {
  const env = await makeEnv();
  const items = Array.from({ length: 30 }, (_, i) => ({ id: "q" + i, type: "paragraph", title: "質問".repeat(60), desc: "説明".repeat(60) }));
  const form = { title: "大きいアンケート", items };
  const bytes = new TextEncoder().encode(JSON.stringify(form)).length;
  assert.ok(bytes > 20_000 && bytes < 32_000, String(bytes));
  const s = await newSurvey(env, form);
  assert.equal(s.form.items.length, 30);
  // a long Japanese answer (3 bytes a character) also fits
  const long = cleanForm({ title: "t", items: [{ id: "p", type: "paragraph", title: "長文" }] });
  const t2 = await newSurvey(env, long);
  const value = checkAnswers(long, { p: "あ".repeat(2000) }).value;
  const r = await post(env, `/v1/sessions/${t2.sid}/submit`, { device: dev(9), value });
  assert.equal(r.status, 200, JSON.stringify(r.json));
});

test("server: a quiz of about 60 KB is accepted (40 questions with explanations); over 64 KB is refused", async () => {
  const env = await makeEnv();
  const words = "音の大きさと高さ、マスキング、臨界帯域、残響時間、両耳聴、音源定位、ラウドネス".split("、");
  const text = n => Array.from({ length: n }, (_, i) => words[(i * 3) % words.length]).join("").slice(0, n);
  const quiz = n => ({
    title: "期末の復習小テスト", quiz: { on: true, show: "teacher" },
    items: Array.from({ length: n }, (_, i) => ({
      id: "q" + i, type: "radio", title: text(80), vis: "after",
      options: Array.from({ length: 4 }, (_, k) => ({ id: "o" + k, label: text(20) })),
      key: { points: 1, answer: "o0", explain: text(280) },
    })),
  });
  const bytes = new TextEncoder().encode(JSON.stringify(cleanForm(quiz(40)))).length;
  assert.ok(bytes > 56_000 && bytes <= LIMITS.formBytes, String(bytes));
  const s = await newSurvey(env, quiz(40));
  assert.equal(s.form.items.length, 40);
  assert.equal(s.form.items[39].key.explain.length, 280);
  // Over the limit but within the request size: the form's own check says so.
  const over = quiz(44);
  assert.ok(new TextEncoder().encode(JSON.stringify(over)).length > LIMITS.formBytes);
  const r = await post(env, "/v1/sessions", { exp: "survey", form: over });
  assert.deepEqual([r.status, r.json.error, r.json.why], [400, "bad_form", "too_large"]);
});

test("server: answers are checked against the questions", async () => {
  const env = await makeEnv();
  const s = await newSurvey(env);
  const form = cleanForm(sampleForm("ja"));
  const good = canon(form, { q1: "a", q2: 4, q4: "よかった" });
  let r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: good });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.n, 1);
  // required question missing
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(2), value: JSON.stringify({ q1: "a" }) });
  assert.equal(r.status, 400);
  assert.deepEqual(r.json.errors, { q2: "required" });
  // not in the stored shape (order, spaces)
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(2), value: JSON.stringify({ q2: 4, q1: "a" }) });
  assert.equal(r.status, 400);
  assert.deepEqual(r.json.errors, { form: "not_canonical" });
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(2), value: "not json" });
  assert.equal(r.status, 400);
  // changing an answer later (not a quiz) is fine
  travel(7000);
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: canon(form, { q1: "b", q2: 3 }) });
  assert.equal(r.json.n, 2);
});

test("server: a quiz that shows answers on sending takes one answer", async () => {
  const env = await makeEnv();
  const s = await newSurvey(env, quizForm("submit"));
  const form = cleanForm(quizForm("submit"));
  const a1 = canon(form, { q1: "b" });
  let r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: a1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.key.q1.answer, "a");
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: a1 });
  assert.equal(r.json.same, true);
  assert.ok(r.json.key);
  travel(7000);
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: canon(form, { q1: "a" }) });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "locked");
  // a quiz shown by the teacher keeps its answers back
  const t = await newSurvey(env, quizForm("teacher"));
  r = await post(env, `/v1/sessions/${t.sid}/submit`, { device: dev(1), value: a1 });
  assert.equal(r.json.key, undefined);
});

test("server: the teacher's results carry the questions once, then only changes", async () => {
  const env = await makeEnv();
  const s = await newSurvey(env);
  const form = cleanForm(sampleForm("ja"));
  await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: canon(form, { q1: "a", q2: 4 }) });
  let r = await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key, since: 0 });
  assert.equal(r.status, 200);
  assert.equal(r.json.items.length, 1);
  assert.equal(r.json.form.title, form.title);
  assert.deepEqual(r.json.opened, {});
  r = await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key, since: r.json.now });
  assert.equal(r.json.form, undefined);
  r = await post(env, `/v1/sessions/${s.sid}/results`, { key: "x".repeat(22), since: 0 });
  assert.equal(r.status, 403);
});

test("server: publishing class results for students, and reading them", async () => {
  const env = await makeEnv();
  const s = await newSurvey(env);
  let r = await get(env, `/v1/sessions/${s.sid}/view`);
  assert.deepEqual([r.status, r.json.same, r.json.pub_at], [200, true, 0]);
  r = await post(env, `/v1/sessions/${s.sid}/publish`, { key: s.key, pub: { v: 1, n: 3, items: {} }, opened: { q1: 1, nope: 1, keys: 1 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.opened, { q1: 1, keys: 1 });
  const at = r.json.pub_at;
  r = await get(env, `/v1/sessions/${s.sid}/view?since=0`);
  assert.deepEqual(r.json.pub, { v: 1, n: 3, items: {} });
  r = await get(env, `/v1/sessions/${s.sid}/view?since=${at}`);
  assert.equal(r.json.same, true);
  // too soon after the last one
  r = await post(env, `/v1/sessions/${s.sid}/publish`, { key: s.key, pub: { v: 1, n: 4, items: {} } });
  assert.equal(r.status, 429);
  // opening questions alone is never too soon
  r = await post(env, `/v1/sessions/${s.sid}/publish`, { key: s.key, opened: {} });
  assert.equal(r.status, 200);
  travel(2500);
  r = await post(env, `/v1/sessions/${s.sid}/publish`, { key: s.key, pub: { pad: "x".repeat(48_100) } });
  assert.equal(r.status, 413);
  r = await post(env, `/v1/sessions/${s.sid}/publish`, { key: "y".repeat(22), pub: {} });
  assert.equal(r.status, 403);
  // deleting the results also takes away what students see
  await post(env, `/v1/sessions/${s.sid}/delete`, { key: s.key, what: "results" });
  r = await get(env, `/v1/sessions/${s.sid}/view?since=${at}`);
  assert.equal(r.json.pub, null);
  // not a survey: no view
  const m = await post(env, "/v1/sessions", { exp: "magnitude" });
  r = await get(env, `/v1/sessions/${m.json.sid}/view`);
  assert.equal(r.status, 404);
  r = await post(env, `/v1/sessions/${m.json.sid}/publish`, { key: m.json.key, pub: {} });
  assert.equal(r.status, 400);
});

test("server: surveys go away with their session", async () => {
  const env = await makeEnv();
  const s = await newSurvey(env, sampleForm("ja"), { days: 1 });
  const keep = await newSurvey(env);
  await post(env, `/v1/sessions/${keep.sid}/delete`, { key: keep.key, what: "session" });
  let n = await env.DB.prepare("SELECT COUNT(*) AS c FROM surveys").first("c");
  assert.equal(n, 1);
  travel(DAY + 1000);
  const done = await cleanup(env, Date.now());
  assert.equal(done.surveys, 1);
  n = await env.DB.prepare("SELECT COUNT(*) AS c FROM surveys").first("c");
  assert.equal(n, 0);
  const r = await get(env, `/v1/sessions/${s.sid}`);
  assert.equal(r.status, 404);
});

function fakeAi(reply) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      calls.push({ model, input });
      return typeof reply === "function" ? reply(model, input) : reply;
    },
  };
}

test("server: AI summary and groups (with a stand-in model)", async () => {
  const texts = ["音が大きかった", "大きい音がこわい", "高い音が聞こえにくい", "楽しかった"];
  const plain = await makeEnv();
  const p = await newSurvey(plain);
  let r = await post(plain, `/v1/sessions/${p.sid}/summarize`, { key: p.key, qid: "q4", task: "summary", texts });
  assert.deepEqual([r.status, r.json.error], [501, "no_ai"]);

  const ai = fakeAi((model, input) => (input.response_format
    ? { response: { groups: [{ name: "音の大きさ", items: [1, 2] }, { name: "高さ", items: [3, 99] }] } }
    : { response: "<think>…</think>・音が大きいという意見が多い（2件）" }));
  const env = await makeEnv({ AI: ai, AI_PER_SURVEY: "2" });
  const s = await newSurvey(env);
  r = await post(env, `/v1/sessions/${s.sid}/summarize`, { key: s.key, qid: "q4", task: "summary", texts, lang: "ja" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.summary, "・音が大きいという意見が多い（2件）");
  assert.equal(r.json.model, "@cf/mistralai/mistral-small-3.1-24b-instruct");
  assert.match(ai.calls[0].input.messages[1].content, /1\. 音が大きかった/);
  r = await post(env, `/v1/sessions/${s.sid}/summarize`, { key: s.key, qid: "q4", task: "groups", texts });
  assert.deepEqual(r.json.groups, [{ name: "音の大きさ", items: [0, 1] }, { name: "高さ", items: [2] }, { name: "", items: [3] }]);
  r = await post(env, `/v1/sessions/${s.sid}/summarize`, { key: s.key, qid: "q4", task: "summary", texts });
  assert.deepEqual([r.status, r.json.error, r.json.per], [429, "ai_limit", "survey"]);
  // only free-text questions (or choices with "Other")
  const t = await newSurvey(env);
  r = await post(env, `/v1/sessions/${t.sid}/summarize`, { key: t.key, qid: "q2", task: "summary", texts });
  assert.equal(r.status, 400);
  r = await post(env, `/v1/sessions/${t.sid}/summarize`, { key: t.key, qid: "q3", task: "summary", texts: [] });
  assert.equal(r.status, 400);
});

test("server: AI falls back to another model, and reports a used-up allowance", async () => {
  const ai = fakeAi(model => {
    if (model.includes("mistral")) throw new Error("5028: the model was deprecated");
    if (model.includes("gpt-oss")) throw new Error("5018: This account is not allowed to access the model");
    return { response: "- ok" };
  });
  const env = await makeEnv({ AI: ai });
  const s = await newSurvey(env);
  let r = await post(env, `/v1/sessions/${s.sid}/summarize`, { key: s.key, qid: "q4", task: "summary", texts: ["a"], lang: "en" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  const quota = await makeEnv({ AI: fakeAi(() => { throw new Error("4006: you have used up your daily free allocation of 10,000 neurons"); }) });
  const q = await newSurvey(quota);
  r = await post(quota, `/v1/sessions/${q.sid}/summarize`, { key: q.key, qid: "q4", task: "summary", texts: ["a"] });
  assert.deepEqual([r.status, r.json.error], [429, "ai_quota"]);
});

test("form: a grid's resRows (results in another order) is kept only when it lists every row once (2026-12-18)", () => {
  const base = {
    title: "t", items: [{ id: "q1", type: "grid", title: "G", rows: [{ id: "r1", label: "1番" }, { id: "r2", label: "2番" }, { id: "r3", label: "3番" }],
      cols: [{ id: "c1", label: "/ba/" }, { id: "c2", label: "/da/" }] }],
  };
  const withRes = rr => cleanForm({ ...base, items: [{ ...base.items[0], resRows: rr }] }).items[0];
  const good = [{ id: "r2", label: "段階1" }, { id: "r3", label: "" }, { id: "r1", label: "段階3" }];
  assert.deepEqual(withRes(good).resRows, good);
  assert.equal(withRes([{ id: "r1", label: "a" }, { id: "r2", label: "b" }]).resRows, undefined);              // a row left out
  assert.equal(withRes([...good.slice(0, 2), { id: "r2", label: "x" }]).resRows, undefined);                   // a row twice
  assert.equal(withRes([...good.slice(0, 2), { id: "zz", label: "x" }]).resRows, undefined);                   // not a row
  assert.equal(withRes("r2,r3,r1").resRows, undefined);
  // the results list rows in that order; a row shown under another name has the row the students answered in
  // brackets, one that keeps its name does not (no "3番（3番）")
  assert.deepEqual(resultRows(withRes(good)), [
    { id: "r2", label: "段階1", row: "2番" }, { id: "r3", label: "3番", row: null }, { id: "r1", label: "段階3", row: "1番" }]);
  assert.deepEqual(resultRows(withRes([{ id: "r3", label: "" }, { id: "r1", label: "1番" }, { id: "r2", label: "" }])).map(r => [r.label, r.row]),
    [["3番", null], ["1番", null], ["2番", null]]);                                                            // order only
  assert.deepEqual(resultRows(cleanForm(base).items[0]).map(r => [r.id, r.row]), [["r1", null], ["r2", null], ["r3", null]]);
  // students get it too (their published results use it), and their answers are checked by rows as before
  assert.deepEqual(studentForm(cleanForm({ ...base, items: [{ ...base.items[0], resRows: good }] })).items[0].resRows, good);
});

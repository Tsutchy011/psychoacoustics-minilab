// Tests for 授業パック (lesson packs): checking a pack and the text for the reaction paper (js/lesson-pack.js), the
// server's pack routes (against real SQLite through tools/d1-local), and reading pasted reaction papers (js/stats.js).
// Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import { cleanForm, answerKey } from "../../js/survey/form.js";
import { resultRegex } from "../../js/formats.js";
import { collectTable } from "../../js/stats.js";
import ja from "../../locales/ja.js";
import en from "../../locales/en.js";
import {
  PACK, PACK_LIMITS, PackError, cleanPack, cleanRiape, packConfig, surveySummary, riapeTexts, riapeLink, readPrefill,
  guessWhat, gformUrl, waitPos, holdAt, nextWait, setWait, readHandout,
} from "../../js/lesson-pack.js";

ensureWebCrypto();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const DAY = 86_400_000;
const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;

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

// The example of the plan (設計/授業パック_計画_20261220.md): 第11回, a survey and the stream segregation experiment.
const FORM_ID = "1FAIpQLSfXk3vT9mQe2Lr8NpZcYw4HbUoD7aJs6KgVt1RxE5iPq0nM2w";
const FORM = cleanForm({
  title: "第11回 ふりかえり",
  items: [
    { id: "q1", type: "scale", title: "今日の内容は、どのくらい理解できましたか。", lo: 1, hi: 5 },
    { id: "q2", type: "radio", title: "速いテンポの音は、いくつの流れに聞こえましたか。",
      options: [{ id: "a", label: "1本" }, { id: "b", label: "2本" }, { id: "c", label: "わからない" }] },
    { id: "s1", type: "section", title: "後半" },
    { id: "q3", type: "checkbox", title: "難しかったところを選んでください。", other: true,
      options: [{ id: "a", label: "音脈分凝" }, { id: "b", label: "グラフの読み方" }, { id: "c", label: "用語" }] },
    { id: "q4", type: "paragraph", title: "質問や感想があれば書いてください。" },
  ],
});
const ANSWERS = { q1: 4, q2: "b", q3: ["a", "b"], q4: "あ".repeat(42) };
const RESULT = "split2:188, fuse2:48, split4:141, fuse4:44, split8:105, fuse8:36, split12:88, fuse12:30";
const PACK_CFG = packConfig({
  title: "第11回 聴覚心理学", lang: "ja",
  steps: [{ sid: "k7m3x9p", exp: "survey", title: "第11回 ふりかえり" }, { sid: "q4r8tz2", exp: "streaming", title: "音脈分凝の境界" }],
  riape: { mode: "gform", form: FORM_ID, entries: [{ entry: "1234567890", what: "all" }] },
});
const time = at => (at === 1 ? "10:31" : "10:40");
const rowsOf = (pack, a = ANSWERS) => [
  { step: pack.steps[0], done: a ? { at: 1, text: surveySummary(FORM, a, { lang: pack.lang }) } : null },
  { step: pack.steps[1], done: { at: 2, text: RESULT } },
];

test("checking a pack: steps, codes and the reaction paper's settings", () => {
  const sid = "k7m3x9p";
  const code = f => { try { f(); return "ok"; } catch (e) { assert.ok(e instanceof PackError); return `${e.code}${e.at == null ? "" : "@" + e.at}`; } };
  assert.equal(code(() => cleanPack(null)), "bad_pack");
  assert.equal(code(() => cleanPack({ steps: [] })), "no_steps");
  assert.equal(code(() => cleanPack({ steps: Array.from({ length: PACK_LIMITS.steps + 1 }, () => ({ sid })) })), "too_many_steps");
  assert.equal(code(() => cleanPack({ steps: [{ sid }, { sid: "0oO1lIi" }] })), "bad_step@1");
  assert.equal(code(() => cleanPack({ steps: [{ sid }, { sid: " K7M3X9P " }] })), "same_step@1");
  assert.equal(code(() => cleanPack({ steps: [{ sid }], riape: { mode: "mail" } })), "riape_mode");
  assert.equal(code(() => cleanPack({ steps: [{ sid }], riape: { mode: "gform", form: "x", entries: [{ entry: "1234", what: "all" }] } })), "riape_form");
  const gf = entries => code(() => cleanPack({ steps: [{ sid }], riape: { mode: "gform", form: FORM_ID, entries } }));
  assert.equal(gf([]), "riape_entries");
  assert.equal(gf([{ entry: "1234", what: "all" }, { entry: "5678", what: "exp" }]), "riape_entries", "everything in one field is that field alone");
  assert.equal(gf([{ entry: "1234", what: "exp" }, { entry: "1234", what: "survey" }]), "riape_entries", "one field once");
  assert.equal(gf([{ entry: "1234", what: "exp" }, { entry: "5678", what: "exp" }]), "riape_entries", "one use once");
  assert.equal(gf([{ entry: "12a4", what: "exp" }]), "riape_entries");
  assert.equal(gf([{ entry: "1234", what: "exp" }, { entry: "5678", what: "survey" }]), "ok");
  assert.equal(code(() => cleanPack({ steps: [{ sid }], riape: { mode: "page", url: "http://example.org/" } })), "riape_url");
  assert.equal(code(() => cleanPack({ steps: [{ sid }], riape: { mode: "page", url: "https://u:p@example.org/" } })), "riape_url");

  const p = cleanPack({ steps: [{ sid: " K7M3X9P ", title: "  第11回\nふりかえり  ", exp: "magnitude" }] });
  assert.deepEqual(p, { steps: [{ sid, title: "第11回 ふりかえり" }], riape: { mode: "none", includeSurvey: "summary" } });
  assert.deepEqual(cleanRiape({ mode: "page", url: "https://classroom.google.com/c/abc", label: "Classroom", includeSurvey: "status" }),
    { mode: "page", url: "https://classroom.google.com/c/abc", label: "Classroom", includeSurvey: "status" });
  // Reading a stored pack never throws: what is wrong is left out.
  assert.deepEqual(packConfig({ title: 5, lang: "fr", steps: [{ sid }, { sid }, { sid: "nope" }], riape: { mode: "gform" } }),
    { title: "", lang: "ja", steps: [{ sid, exp: "", title: "" }], riape: { mode: "none", includeSurvey: "summary" } });
});

test("waiting pages: one before a step or before the end, in the pack's order; what holds a step back, and opening them", () => {
  const steps = [{ sid: "k7m3x9p", exp: "survey" }, { sid: "q4r8tz2", exp: "streaming" }, { sid: "srm2345", exp: "srm" }];
  const code = f => { try { f(); return "ok"; } catch (e) { assert.ok(e instanceof PackError); return `${e.code}${e.at == null ? "" : "@" + e.at}`; } };
  // As a teacher sends them: in any order, the line cut and on one line, a second one before the same step left out
  const waits = [{ before: "end", note: "" }, { before: " SRM2345 ", note: "x\ny".padEnd(300, "あ") }, { before: "q4r8tz2", note: "スライド", open: true }, { before: "q4r8tz2", note: "二つ目" }];
  const pack = cleanPack({ steps, waits });
  assert.deepEqual(pack.waits.map(w => [w.before, w.open]), [["q4r8tz2", true], ["srm2345", false], ["end", false]]);
  assert.equal(pack.waits[0].note, "スライド");
  assert.deepEqual([[...pack.waits[1].note].length, pack.waits[1].note.slice(0, 4)], [PACK_LIMITS.note, "x yあ"]);
  assert.deepEqual(pack.waits.map(w => waitPos(pack, w)), [1, 2, 3]);
  assert.ok(!("waits" in cleanPack({ steps })) && !("waits" in cleanPack({ steps, waits: [] })), "none: as before");
  assert.equal(code(() => cleanPack({ steps, waits: [{ before: "end" }, { before: "zzzzzzz" }] })), "bad_wait@1");
  assert.equal(code(() => cleanPack({ steps, waits: {} })), "bad_wait");
  assert.equal(packConfig({ steps, waits: [{ before: "zzzzzzz" }, { before: "end" }] }).waits.length, 1, "as received: what does not fit is left out");

  // Held back: at a closed wait and at everything after it
  const held = p => [0, 1, 2, 3].map(i => (holdAt(p, i) || {}).before || "-").join(" ");
  assert.equal(held(pack), "- - srm2345 srm2345");
  assert.equal(nextWait(pack).before, "srm2345");
  const next = setWait(pack, "srm2345", true);
  assert.equal(held(next), "- - - end");
  assert.equal(held(pack), "- - srm2345 srm2345", "the pack itself is not changed");
  assert.equal(held(setWait(pack, "end", true)), "- - - -", "opening a later one opens those on the way");
  assert.equal(held(setWait(setWait(pack, "end", true), "q4r8tz2", false)), "- q4r8tz2 q4r8tz2 q4r8tz2", "closing closes that one");
  assert.equal(setWait(pack, "k7m3x9p", true), null, "no wait there");
  assert.deepEqual([nextWait(setWait(pack, "end", true)), nextWait({ steps }), holdAt({ steps }, 3)], [null, null, null]);
});

test("what a teacher pastes to add a handout: a code, a student link, a teacher URL, or a line of a notice", () => {
  const key = "Ab3_-".repeat(4) + "xy", site = "https://tsutchy011.github.io/psychoacoustics-minilab/";
  const code = { sid: "k7m3x9p", key: "" };
  for (const s of ["k7m3x9p", " K7M3X9P ", "k7m 3x9p", "k7m-3x9p", "ｋ７ｍ３ｘ９ｐ", "参加コード：k7m3x9p", "参加コード「K7M3X9P」を入力してください。",
    `${site}survey/?s=k7m3x9p`, `${site}experiments/magnitude/?s=k7m3x9p&lang=ja`, `${site}survey/?s=k7m3x9p&p=pack234`,
    `第11回のアンケートです。\n${site}survey/?s=k7m3x9p\nスマホで開いてください。`, `${site}share.html#open=k7m3x9p`, `${site}lesson.html?p=k7m3x9p`]) {
    assert.deepEqual(readHandout(s), code, s);
  }
  assert.deepEqual(readHandout(`${site}share.html#s=k7m3x9p&k=${key}`), { sid: "k7m3x9p", key });
  assert.deepEqual(readHandout(`集計はこちら ${site}share.html#k=${key}&s=k7m3x9p です`), { sid: "k7m3x9p", key });
  assert.deepEqual(readHandout(`${site}share.html#s=k7m3x9p&k=short`), code, "a key cut short is no key");
  for (const s of ["", null, "聴覚心理学", "k7m3x9", "k7m3x9p q4r8tz2", `${site}share.html`, `${site}survey/?s=k7`, "https://example.com/abc"]) assert.equal(readHandout(s), null, String(s));
});

test("a survey's answers in one short line, numbered as in the editor", () => {
  assert.equal(surveySummary(FORM, ANSWERS), "Q1 4｜Q2 2本｜Q3 音脈分凝、グラフの読み方｜Q4 記述 42字");
  assert.equal(surveySummary(FORM, { q2: "c", q3: ["~周波数の話"] }), "Q2 わからない｜Q3 周波数の話", "unanswered ones are left out; Other: the text");
  assert.equal(surveySummary(FORM, ANSWERS, { lang: "en" }), "Q1 4 | Q2 2本 | Q3 音脈分凝, グラフの読み方 | Q4 text, 42 chars");
  const quiz = cleanForm({
    quiz: { on: true, show: "submit" },
    items: [
      { id: "k1", type: "radio", title: "1 kHz の純音の周期は？", options: [{ id: "a", label: "1 ms" }, { id: "b", label: "10 ms" }], key: { points: 1, answer: "a" } },
      { id: "k2", type: "short", title: "単位は？", key: { points: 2, answer: ["ミリ秒"] } },
    ],
  });
  assert.equal(surveySummary(quiz, { k1: "a", k2: "秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒" }, { keys: answerKey(quiz) }), "得点 1/3｜Q1 1 ms｜Q2 秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒秒…");
});

test("the reaction paper: the example of the plan, one field or two, and steps not done", () => {
  const x = riapeTexts(PACK_CFG, rowsOf(PACK_CFG), { time });
  assert.equal(x.all, [
    "第11回 聴覚心理学",
    "① 第11回 ふりかえり（アンケート）：送信 10:31",
    "Q1 4｜Q2 2本｜Q3 音脈分凝、グラフの読み方｜Q4 記述 42字",
    "② 音脈分凝の境界（ミニ実験）：送信 10:40",
    RESULT,
  ].join("\n"));
  assert.equal(x.exp, RESULT, "one experiment: its result alone, as the experiment pages send it");
  assert.equal(x.survey, "① 第11回 ふりかえり：送信 10:31\nQ1 4｜Q2 2本｜Q3 音脈分凝、グラフの読み方｜Q4 記述 42字");

  const one = riapeLink(PACK_CFG, rowsOf(PACK_CFG), { time });
  assert.equal(one.level, 0);
  assert.ok(one.url.length < 1000, `${one.url.length} characters`);
  assert.equal(new URL(one.url).searchParams.get("entry.1234567890"), x.all);
  assert.equal(one.text, x.all);

  const two = { ...PACK_CFG, riape: cleanRiape({ mode: "gform", form: FORM_ID, entries: [{ entry: "111111", what: "exp" }, { entry: "222222", what: "survey" }] }) };
  const u = new URL(riapeLink(two, rowsOf(two), { time }).url);
  assert.equal(u.searchParams.get("entry.111111"), RESULT);
  assert.equal(u.searchParams.get("entry.222222"), x.survey);

  // Not done yet: the words the experiments' form checks and the results page know
  const none = riapeTexts(PACK_CFG, [{ step: PACK_CFG.steps[0], done: null }, { step: PACK_CFG.steps[1], done: null }], { time });
  assert.equal(none.all, "第11回 聴覚心理学\n① 第11回 ふりかえり（アンケート）：未回答\n② 音脈分凝の境界（ミニ実験）：未実施");
  assert.equal(none.exp, "未実施");

  // How much of the survey goes in
  const status = { ...PACK_CFG, riape: { ...PACK_CFG.riape, includeSurvey: "status" } };
  assert.equal(riapeTexts(status, rowsOf(status), { time }).survey, "① 第11回 ふりかえり：送信 10:31");
  const no = { ...PACK_CFG, riape: { ...PACK_CFG.riape, includeSurvey: "none" } };
  const t3 = riapeTexts(no, rowsOf(no), { time });
  assert.equal(t3.all, `第11回 聴覚心理学\n② 音脈分凝の境界（ミニ実験）：送信 10:40\n${RESULT}`);
  assert.equal(t3.survey, "");

  // In English
  const en = { ...PACK_CFG, title: "Class 11: Psychoacoustics", lang: "en", steps: [{ ...PACK_CFG.steps[0], title: "Class 11 review" }, { ...PACK_CFG.steps[1], title: "Stream segregation boundaries" }] };
  assert.equal(riapeTexts(en, rowsOf(en), { time }).all, [
    "Class 11: Psychoacoustics",
    "1. Class 11 review (survey): sent 10:31",
    "Q1 4 | Q2 2本 | Q3 音脈分凝, グラフの読み方 | Q4 text, 42 chars",
    "2. Stream segregation boundaries (mini experiment): sent 10:40",
    RESULT,
  ].join("\n"));

  // Two experiments: each result under its step's name, on a line of its own
  const pair = { ...PACK_CFG, steps: [...PACK_CFG.steps, { sid: "m2n3p4q", exp: "magnitude", title: "マグニチュード推定" }] };
  const rows = [...rowsOf(pair), { step: pair.steps[2], done: null }];
  assert.equal(riapeTexts(pair, rows, { time }).exp, `② 音脈分凝の境界：送信 10:40\n${RESULT}\n③ マグニチュード推定：未実施`);
});

test("the reaction paper's link stays within its length: shorter answers, then 'sent' only, then an empty form", () => {
  const long = cleanForm({ items: [{ id: "q1", type: "radio", title: "感想", options: [{ id: "a", label: "とてもよく理解できたと思う（具体例が多くてわかりやすかった）" }] }] });
  const rows = [{ step: PACK_CFG.steps[0], done: { at: 1, text: surveySummary(long, { q1: "a" }) } }, { step: PACK_CFG.steps[1], done: { at: 2, text: RESULT } }];
  const lens = [0, 1, 2].map(level => gformUrl(FORM_ID, [{ entry: "1234567890", text: riapeTexts(PACK_CFG, rows, { level, time }).all }]).length);
  assert.ok(lens[0] > lens[1] && lens[1] > lens[2], lens.join(" > "));
  const at = budget => riapeLink(PACK_CFG, rows, { time, budget });
  assert.equal(at(lens[0]).level, 0);
  assert.equal(at(lens[0] - 1).level, 1);
  assert.match(new URL(at(lens[0] - 1).url).searchParams.get("entry.1234567890"), /Q1 とてもよく理解できたと…\n/);
  assert.equal(at(lens[1] - 1).level, 2);
  assert.ok(!new URL(at(lens[1] - 1).url).searchParams.get("entry.1234567890").includes("Q1"));
  const over = at(lens[2] - 1);
  assert.deepEqual([over.level, over.over, over.url], [3, true, `https://docs.google.com/forms/d/e/${FORM_ID}/viewform`]);
  assert.ok(over.text.includes("Q1 とてもよく理解できたと思う（具体例が多くてわか…\n"), "the copied text is always the whole");
});

test("a teacher's pre-filled Google Form link: which field gets what", () => {
  const base = `https://docs.google.com/forms/d/e/${FORM_ID}/viewform?usp=pp_url`;
  assert.deepEqual(readPrefill(`${base}&entry.111111=x`), { form: FORM_ID, entries: [{ entry: "111111", value: "x", what: "all" }] });
  assert.deepEqual(readPrefill(`${base}&entry.111111=%E3%81%B5%E3%82%8A%E3%81%8B%E3%81%88%E3%82%8A`).entries[0].what, "all", "one field: everything");
  const r = readPrefill(`${base}&entry.111111=${encodeURIComponent("実験")}&entry.222222=${encodeURIComponent("アンケート")}&entry.333333=${encodeURIComponent("氏名")}`);
  assert.deepEqual(r.entries.map(e => [e.entry, e.what]), [["111111", "exp"], ["222222", "survey"], ["333333", ""]]);
  assert.deepEqual(readPrefill("https://example.org/form"), { error: "not_form" });
  assert.deepEqual(readPrefill(`https://docs.google.com/forms/d/e/${FORM_ID}/viewform`), { error: "no_entry" });
  assert.deepEqual(["X", "すべて", "ミニ実験の結果", "Survey", "学籍番号"].map(guessWhat), ["all", "all", "exp", "survey", ""]);
  // The words that the drawn guide tells teachers to type (js/gform-guide.js), in both languages
  for (const [l, words] of [["ja", ja], ["en", en]]) {
    assert.deepEqual(["x", "exp", "survey"].map(k => guessWhat(words["pack.guide.fig." + k])), ["all", "exp", "survey"], l);
  }
});

test("the server: a pack of codes that exist, given to students with each step's experiment, changed with its key", async () => {
  const env = await makeEnv();
  const sv = await call(env, "POST", "/v1/sessions", { exp: "survey", form: FORM, config: { title: "第11回", lang: "ja" } });
  const ex = await call(env, "POST", "/v1/sessions", { exp: "streaming", config: { title: "第11回", lang: "ja" } });
  assert.deepEqual([sv.status, ex.status], [201, 201]);
  const riape = { mode: "gform", form: FORM_ID, entries: [{ entry: "1234567890", what: "all" }] };
  const steps = [{ sid: sv.json.sid, title: "第11回 ふりかえり" }, { sid: ex.json.sid, title: "音脈分凝の境界", exp: "magnitude" }];
  const pk = await call(env, "POST", "/v1/sessions", { exp: PACK, config: { title: "第11回 聴覚心理学", lang: "ja" }, pack: { steps, riape } });
  assert.equal(pk.status, 201);
  assert.match(pk.json.key, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(pk.json.config, {
    title: "第11回 聴覚心理学", lang: "ja",
    steps: [{ sid: sv.json.sid, exp: "survey", title: "第11回 ふりかえり" }, { sid: ex.json.sid, exp: "streaming", title: "音脈分凝の境界" }],
    riape: { ...riape, includeSurvey: "summary" },
  }, "each step's experiment comes from the server, not from the request");
  const got = await call(env, "GET", `/v1/sessions/${pk.json.sid}`);
  assert.equal(got.json.exp, PACK);
  assert.deepEqual(got.json.config, pk.json.config);
  assert.ok(!("key" in got.json) && !("form" in got.json));

  // A pack takes no results
  assert.equal((await call(env, "POST", `/v1/sessions/${pk.json.sid}/submit`, { device: "abcdefgh12", value: RESULT })).status, 400);
  assert.equal((await call(env, "GET", `/v1/sessions/${pk.json.sid}/view`)).status, 404);
  const res = await call(env, "POST", `/v1/sessions/${pk.json.sid}/results`, { key: pk.json.key });
  assert.deepEqual([res.status, res.json.items, res.json.config.steps.length], [200, [], 2]);

  // Codes that do not exist (or no longer), a pack inside a pack, and broken settings
  const make = pack => call(env, "POST", "/v1/sessions", { exp: PACK, config: {}, pack });
  const why = r => `${r.status} ${r.json.error} ${r.json.why}${r.json.at == null ? "" : "@" + r.json.at}`;
  assert.equal(why(await make({ steps: [{ sid: sv.json.sid }, { sid: "zzzzzzz" }] })), "400 bad_pack step_missing@1");
  assert.equal(why(await make({ steps: [{ sid: pk.json.sid }] })), "400 bad_pack step_pack@0");
  assert.equal(why(await make({ steps: [] })), "400 bad_pack no_steps");
  assert.equal(why(await make({ steps: [{ sid: sv.json.sid }], riape: { mode: "page", url: "javascript:alert(1)" } })), "400 bad_pack riape_url");

  // Changing it: the name keeps the steps; new steps and settings need the key
  const u1 = await call(env, "POST", `/v1/sessions/${pk.json.sid}/update`, { key: pk.json.key, config: { title: "第11回（改）", lang: "en" } });
  assert.deepEqual([u1.json.config.title, u1.json.config.lang, u1.json.config.steps.length], ["第11回（改）", "en", 2]);
  const u2 = await call(env, "POST", `/v1/sessions/${pk.json.sid}/update`, {
    key: pk.json.key, pack: { steps: [{ sid: ex.json.sid }], riape: { mode: "page", url: "https://classroom.google.com/c/abc", includeSurvey: "status" } },
  });
  assert.equal(u2.status, 200);
  assert.deepEqual(u2.json.config.steps, [{ sid: ex.json.sid, exp: "streaming", title: "" }]);
  assert.deepEqual(u2.json.config.riape, { mode: "page", url: "https://classroom.google.com/c/abc", includeSurvey: "status" });
  assert.equal((await call(env, "GET", `/v1/sessions/${pk.json.sid}`)).json.config.title, "第11回（改）");
  assert.equal((await call(env, "POST", `/v1/sessions/${pk.json.sid}/update`, { key: "x".repeat(22), pack: { steps: [{ sid: sv.json.sid }] } })).status, 403);
  assert.equal((await call(env, "POST", `/v1/sessions/${sv.json.sid}/update`, { key: sv.json.key, pack: { steps: [{ sid: ex.json.sid }] } })).status, 400,
    "only a pack has steps");
  assert.equal(why(await call(env, "POST", `/v1/sessions/${pk.json.sid}/update`, { key: pk.json.key, pack: { steps: [{ sid: "zzzzzzz" }] } })), "400 bad_pack step_missing@0");

  // A step that has ended cannot go into a new pack
  const short = await call(env, "POST", "/v1/sessions", { exp: "magnitude", config: {}, days: 1 });
  shift += 2 * DAY;
  try {
    assert.equal(why(await make({ steps: [{ sid: sv.json.sid }, { sid: short.json.sid }] })), "400 bad_pack step_missing@1");
  } finally { shift -= 2 * DAY; }
});

test("the server: waiting pages are kept with the pack, and opened or closed one by one with its key", async () => {
  const env = await makeEnv();
  const day = 1, make = (exp, extra) => call(env, "POST", "/v1/sessions", { exp, config: { title: "第13回", lang: "ja" }, ...extra });
  const [a, b, c] = [await make("magnitude"), await make("streaming", { days: day }), await make("srm")];
  const steps = [a, b, c].map(r => ({ sid: r.json.sid, title: "" }));
  const waits = [{ before: b.json.sid, note: "スライドの説明を聞いてください", open: false }, { before: "end", note: "", open: false }];
  const pk = await make(PACK, { pack: { steps, waits } });
  assert.equal(pk.status, 201);
  assert.deepEqual(pk.json.config.waits, waits);
  const sid = pk.json.sid, key = pk.json.key;
  const got = async () => (await call(env, "GET", `/v1/sessions/${sid}`)).json.config.waits.map(w => w.open);
  const update = (body, k = key) => call(env, "POST", `/v1/sessions/${sid}/update`, { key: k, ...body });
  assert.deepEqual(await got(), [false, false]);

  let r = await update({ wait: { before: b.json.sid, open: true } });
  assert.deepEqual([r.status, r.json.config.waits.map(w => w.open)], [200, [true, false]]);
  assert.deepEqual(await got(), [true, false]);
  assert.equal(r.json.config.steps.length, 3);

  // Only with the key, only where there is a wait, and only yes or no
  assert.equal((await update({ wait: { before: "end", open: true } }, "x".repeat(22))).status, 403);
  r = await update({ wait: { before: a.json.sid, open: true } });
  assert.deepEqual([r.status, r.json.error, r.json.why], [400, "bad_pack", "no_wait"]);
  for (const wait of [null, "end", { before: "end" }, { before: "end", open: 1 }, { open: true }]) assert.equal((await update({ wait })).status, 400);
  assert.equal((await call(env, "POST", `/v1/sessions/${a.json.sid}/update`, { key: a.json.key, wait: { before: "end", open: true } })).status, 400, "an experiment has none");
  assert.equal((await make(PACK, { pack: { steps, waits: [{ before: "zzzzzzz" }] } })).json.why, "bad_wait");

  // The class goes on although one step has ended; a new heading keeps the waits; new steps without waits take them away
  shift += 2 * DAY;
  try {
    r = await update({ wait: { before: "end", open: true } });
    assert.deepEqual([r.status, await got()], [200, [true, true]]);
  } finally { shift -= 2 * DAY; }
  r = await update({ config: { title: "第13回 聴覚心理学", lang: "ja" } });
  assert.deepEqual([r.json.config.title, r.json.config.waits.length], ["第13回 聴覚心理学", 2]);
  r = await update({ pack: { steps } });
  assert.ok(!("waits" in r.json.config));

  // A pack at its limits, all in Japanese, fits in a request
  const full = { steps: [], waits: [] };
  for (let i = 0; i < PACK_LIMITS.steps; i++) {
    const s = (await make("magnitude")).json.sid;
    full.steps.push({ sid: s, title: "あ".repeat(PACK_LIMITS.stepTitle) });
    full.waits.push({ before: s, note: "あ".repeat(PACK_LIMITS.note), open: false });
  }
  full.waits.push({ before: "end", note: "あ".repeat(PACK_LIMITS.note), open: false });
  full.riape = { mode: "page", url: "https://example.com/" + "a".repeat(PACK_LIMITS.url - 20), label: "あ".repeat(PACK_LIMITS.label) };
  r = await update({ pack: full, config: { title: "あ".repeat(PACK_LIMITS.title), lang: "ja" } });
  assert.deepEqual([r.status, r.json.config.waits.length], [200, PACK_LIMITS.steps + 1]);
  assert.equal((await update({ pack: { ...full, pad: "あ".repeat(6000) } })).status, 413, "there is still a limit");
  assert.equal((await update({ config: { title: "あ".repeat(700), lang: "ja" } })).status, 413, "and without a pack in it, the one of all updates");
});

test("pasted reaction papers: a result on a line of its own inside a cell is read", () => {
  const cell = s => `"${s.replace(/"/g, '""')}"`;
  const done = `第11回 聴覚心理学\n① 第11回 ふりかえり（アンケート）：送信 10:31\nQ1 4\n② 音脈分凝の境界（ミニ実験）：送信 10:40\n${RESULT}`;
  const notDone = "第11回 聴覚心理学\n① 第11回 ふりかえり（アンケート）：送信 10:31\n② 音脈分凝の境界（ミニ実験）：未実施";
  const text = `タイムスタンプ\t学籍番号\tリアペ\n2026/12/24 10:41\t24A001\t${cell(done)}\n2026/12/24 10:42\t24A002\t${cell(notDone)}\n`;
  const c = collectTable(text, { id: "streaming", parse: s => s }, resultRegex("streaming"));
  assert.deepEqual(c.values, [RESULT]);
  assert.deepEqual([c.skipped, c.bad], [1, 0]);
});

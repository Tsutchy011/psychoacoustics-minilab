// Tests for handing out a survey without the editor's button (survey/publish.js): the settings and the request,
// the addresses, the notice (the share page's), and POST /v1/sessions against the real Worker (SQLite through
// tools/d1-local). Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import { cleanForm } from "../../js/survey/form.js";
import panelJa from "../../js/survey/i18n/panel.ja.js";
import panelEn from "../../js/survey/i18n/panel.en.js";
import localeJa from "../../locales/ja.js";
import localeEn from "../../locales/en.js";
import {
  sessionSettings, sessionRequest, sessionUrls, surveyNotice, noticeWords, postSession, PUBLIC_SITE, DAYS,
} from "../../survey/publish.js";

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
const viaWorker = env => (url, init) => worker.fetch(new Request(url, init), env, ctx);
const API = "https://api.example.test";

const form = cleanForm({
  title: "第4回 小テスト", quiz: { on: true, show: "teacher" },
  items: [{ id: "q1", type: "radio", title: "同時マスキングで…", options: [{ id: "o1", label: "上方" }, { id: "o2", label: "下方" }], key: { points: 1, answer: "o1" } }],
});

test("settings: 1–90 days (30 when left out), ja or en, a class title of at most 80 characters; the draft's otherwise", () => {
  assert.deepEqual(sessionSettings({}), { days: DAYS.dflt, lang: "ja", classTitle: "" });
  assert.deepEqual(sessionSettings({ days: "7", lang: "en", classTitle: "  1年  A組 " }), { days: 7, lang: "en", classTitle: "1年 A組" });
  assert.deepEqual(sessionSettings({}, { days: 14, lang: "en", classTitle: "B組" }), { days: 14, lang: "en", classTitle: "B組" });
  assert.equal(sessionSettings({ days: 3 }, { days: 14 }).days, 3);
  for (const days of [0, 91, 1.5, "x", -1, "1.5"]) assert.throws(() => sessionSettings({ days }), { code: "bad_days" }, String(days));
  assert.throws(() => sessionSettings({ lang: "fr" }), { code: "bad_lang" });
  assert.equal(sessionSettings({ classTitle: "あ".repeat(100) }).classTitle.length, 80);
  assert.deepEqual(sessionRequest(form, { days: 10, classTitle: "A組" }),
    { exp: "survey", config: { title: "A組", lang: "ja", link: { mode: "none" } }, days: 10, form });
});

test("addresses: for students, the management link, this browser's, and the one to edit again", () => {
  const u = sessionUrls({ sid: "abc2def", key: "K_ey-123", importPayload: "z.xyz" });
  assert.equal(u.studentUrl, PUBLIC_SITE + "?s=abc2def");
  assert.equal(u.teacherUrl, PUBLIC_SITE + "share.html#s=abc2def&k=K_ey-123");
  assert.equal(u.teacherUrlHere, PUBLIC_SITE + "share.html#open=abc2def");
  assert.equal(u.importUrl, PUBLIC_SITE + "survey/edit.html#import=z.xyz");
  const local = sessionUrls({ site: "http://localhost:8792", sid: "abc2def", key: "k", editor: "http://localhost:8792/survey/edit.html", importPayload: "j.e30" });
  assert.equal(local.studentUrl, "http://localhost:8792/?s=abc2def");
  assert.equal(local.teacherUrl, "http://localhost:8792/share.html#s=abc2def&k=k");
  assert.equal(local.importUrl, "http://localhost:8792/survey/edit.html#import=j.e30");
  assert.equal(sessionUrls({ sid: "abc2def", key: "k", demo: true }).studentUrl, PUBLIC_SITE + "index.html#s=abc2def");
  assert.equal(sessionUrls({ sid: "abc2def", key: "k" }).importUrl, undefined);
});

test("the notice: the share page's lines in either language, and never the management link", () => {
  const ja = noticeWords(panelJa, localeJa), en = noticeWords(panelEn, localeEn);
  const url = PUBLIC_SITE + "?s=abc2def";
  assert.equal(surveyNotice({ words: ja, quiz: true, title: "第4回 小テスト", classTitle: "1年A組", url, code: "abc2def" }), [
    "【小テスト】第4回 小テスト（1年A組）",
    "参加URL：" + url,
    "参加コード：abc2def（トップページ右上の［コードで参加］からも入力できます）",
    "各問に解答し、［回答を送信］を押してください。",
  ].join("\n"));
  assert.equal(surveyNotice({ words: ja, title: "", classTitle: "", url, code: "abc2def" }).split("\n")[0], "【アンケート】");
  assert.equal(surveyNotice({ words: ja, title: "", classTitle: "B組", url, code: "abc2def" }).split("\n")[0], "【アンケート】B組");
  const e = surveyNotice({ words: en, quiz: false, title: "Week 4", url, code: "abc2def" }).split("\n");
  assert.deepEqual([e[0], e[3]], ["[Survey] Week 4", "Answer the survey and press Send answers."]);
  assert.ok(e[1].includes(url) && e[2].includes("abc2def"));
  // Answers that arrive while they are given: the button at the end reads otherwise
  assert.equal(surveyNotice({ words: ja, live: true, title: "A", url, code: "abc2def" }).split("\n")[3], "アンケートに回答し、最後に［回答を送信（完了）］を押してください。");
  assert.equal(surveyNotice({ words: en, live: true, title: "A", url, code: "abc2def" }).split("\n")[3], "Answer the survey and press Send answers (finish) at the end.");
});

test("POST /v1/sessions without a browser: a session, its key, and the key opens the results", async () => {
  const env = await makeEnv();
  const r = await postSession(API, sessionRequest(form, { days: 7, classTitle: "A組" }), { fetchImpl: viaWorker(env) });
  assert.match(r.sid, /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/);
  assert.match(r.key, /^[A-Za-z0-9_-]{22}$/);
  assert.ok(r.expires_at > Date.now() + 6.9 * 86400e3 && r.expires_at < Date.now() + 7.1 * 86400e3);
  assert.equal(r.config.title, "A組");
  // What the management link (share.html#s=…&k=…) checks: the key opens the results.
  const res = await viaWorker(env)(`${API}/v1/sessions/${r.sid}/results`, { method: "POST", body: JSON.stringify({ key: r.key, since: 0 }) });
  assert.equal(res.status, 200);
  const bad = await viaWorker(env)(`${API}/v1/sessions/${r.sid}/results`, { method: "POST", body: JSON.stringify({ key: "x".repeat(22), since: 0 }) });
  assert.equal(bad.status, 403);
});

test("POST /v1/sessions: the server's errors, and no answer at all", async () => {
  const env = await makeEnv();
  await assert.rejects(postSession(API, { exp: "survey", config: {}, days: 7, form: { title: "x", items: [] } }, { fetchImpl: viaWorker(env) }),
    e => e.code === "bad_form" && e.status === 400 && e.why === "no_questions");
  await assert.rejects(postSession(API, sessionRequest(form), { fetchImpl: async () => { throw new TypeError("fetch failed"); } }), { code: "network" });
  const never = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  await assert.rejects(postSession(API, sessionRequest(form), { fetchImpl: never, timeoutMs: 30 }), { code: "timeout" });
  await assert.rejects(postSession(API, sessionRequest(form), { fetchImpl: async () => new Response("<html>", { status: 502 }) }), { code: "http_502" });
});

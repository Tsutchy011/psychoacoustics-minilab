// Tests for the answers of a survey that reach the teacher while they are given: the format and the rules
// (js/survey/form.js checkAnswers partial, checkLive, receive), when they are sent (survey/live.js, with a clock of its
// own), and the server against real SQLite; the trial server (js/demo-server.js) uses the same rules.
// Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import { cleanForm, checkAnswers, checkPart, checkLive, isWhole, liveOf, partOf, parseValue, receive, sendsLive, shapeChange, studentForm, LIMITS } from "../../js/survey/form.js";
import { aggregate } from "../../js/survey/aggregate.js";
import { liveSender, WAIT, LATEST, APART } from "../../survey/live.js";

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
async function call(env, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers["Content-Type"] = "text/plain;charset=UTF-8"; }
  const res = await worker.fetch(new Request("https://api.example.test/v1" + path, init), env, ctx);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const RAW = {
  title: "第13回 ふりかえり", quiz: { on: false },
  items: [
    { id: "q1", type: "radio", title: "聞き取れましたか", required: true, options: opt("はい", "いいえ") },
    { id: "q2", type: "checkbox", title: "2つ以上", required: true, options: opt("a", "b", "c"), min: 2 },
    { id: "q3", type: "grid", title: "表", required: true, rows: opt("行1", "行2"), cols: opt("x", "y") },
    { id: "s2", type: "section", title: "2" },
    { id: "q4", type: "short", title: "数", required: true, valid: { kind: "number", min: 0 } },
    { id: "q5", type: "short", title: "メール", valid: { kind: "email" } },
    { id: "s3", type: "section", title: "3", wait: true },
    { id: "q6", type: "paragraph", title: "感想", valid: { kind: "length", min: 5 } },
  ],
};
const FORM = cleanForm(RAW);
const WHOLE = { q1: "o0", q2: ["o0", "o1"], q3: { o0: "o0", o1: "o1" }, q4: "3", q6: "とてもよかった" };
const quiz = show => cleanForm({ ...RAW, quiz: { on: true, show }, items: RAW.items.map(it => (it.id === "q1" ? { ...it, key: { points: 1, answer: "o0" } } : it)) });
const snap = (answers, no, at = "", form = FORM) => checkLive(form, answers, { at, no }).value;

test("a survey sends its answers while they are given, unless it is set to send them all at once; a quiz never does", () => {
  assert.equal(sendsLive(FORM), true);
  const end = cleanForm({ ...RAW, send: "end" });
  assert.equal(end.send, "end");
  assert.equal(sendsLive(end), false);
  assert.equal(sendsLive(quiz("teacher")), false);
  assert.equal(sendsLive(null), false);
  assert.equal("send" in cleanForm({ ...RAW, send: "live" }), false);
  assert.equal(studentForm(end).send, "end");                       // the students' page knows
  assert.equal(shapeChange(FORM, end), "form");                     // no wording: not under the same QR code
  assert.deepEqual(cleanForm(end), end);
});

test("partial answers: what is missing is no problem, what does not fit is left out, the rest is checked as always", () => {
  const p = a => checkAnswers(FORM, a, { partial: true });
  assert.deepEqual(p({}), { ok: true, errors: {}, answers: {}, value: "{}" });
  assert.deepEqual(p({ q2: ["o0"], q3: { o1: "o0" }, q6: "短い" }).answers, { q2: ["o0"], q3: { o1: "o0" }, q6: "短い" });    // not finished
  assert.deepEqual(p({ q1: "o9", q4: "約3" }).answers, {});         // no such choice; words where a number belongs
  assert.deepEqual(p({ q1: "o1", q4: "-1", q5: "x" }).answers, { q1: "o1", q5: "x" });
  assert.deepEqual(checkAnswers(FORM, { q5: "x" }, { partial: true, strict: true }).answers, {});                              // the students' page: the teacher's patterns, too
  assert.equal(checkAnswers(FORM, { q2: ["o0"] }).errors.q2, "pick_min");                                                      // whole answers: as before
  assert.equal(checkAnswers(FORM, WHOLE).ok, true);
});

test("the mark of answers that are not whole: a number, and the section the student waits for", () => {
  assert.equal(snap({ q1: "o0" }, 12), '{">":"~12","q1":"o0"}');
  assert.equal(snap({ q1: "o0" }, 3, "s3"), '{">":"s3~3","q1":"o0"}');
  assert.equal(checkLive(FORM, {}, { at: "s2", no: 1 }), null);     // no waiting page there
  assert.equal(checkLive(FORM, {}, { at: "zz", no: 1 }), null);
  const live = parseValue(snap({ q1: "o0" }, 12, "s3")), part = { ">": "s3", q1: "o0" };
  assert.deepEqual([liveOf(live), partOf(live), isWhole(live)], [{ at: "s3", no: 12 }, "s3", false]);
  assert.deepEqual([liveOf(part), partOf(part), isWhole(part)], [null, "s3", false]);
  assert.deepEqual([liveOf({ q1: "o0" }), partOf({ q1: "o0" }), isWhole({ q1: "o0" })], [null, "", true]);
  assert.deepEqual([liveOf(null), partOf(null), isWhole(null)], [null, "", false]);
  assert.equal(partOf(parseValue(snap({}, 1))), "");
  for (const bad of ["~0", "~", "~1x", "~1234567", "S3~1", "~-1"]) assert.equal(liveOf({ ">": bad }), null, bad);
  // Results count what is there, question by question
  const agg = aggregate(FORM, [live, parseValue(snap({ q1: "o1", q4: "5" }, 1)), WHOLE].map(answers => ({ answers })));
  assert.deepEqual([agg.n, agg.per.q1.n, agg.per.q4.n, agg.per.q2.n], [3, 3, 2, 1]);
});

test("the rules: the newest number stays, whole answers stay, a quiz takes no answers that are not finished", () => {
  const row = (value, n = 1) => ({ value, n }), whole = checkAnswers(FORM, WHOLE).value;
  assert.deepEqual(receive(FORM, snap({ q1: "o0" }, 1)), { store: true, gap: false, key: false });
  assert.deepEqual(receive(FORM, snap({ q1: "o1" }, 2), row(snap({ q1: "o0" }, 1))), { store: true, gap: false, key: false });   // no waiting between them
  assert.deepEqual(receive(FORM, snap({ q1: "o0" }, 1), row(snap({ q1: "o1" }, 2))), { same: true, no: 2, key: false });          // late
  assert.deepEqual(receive(FORM, snap({ q1: "o0" }, 2), row(snap({ q1: "o1" }, 2))), { same: true, no: 2, key: false });          // another tab
  assert.deepEqual(receive(FORM, snap({ q1: "o0" }, 9), row(whole)), { same: true, key: false });
  assert.deepEqual(receive(FORM, whole, row(snap({ q1: "o0" }, 9))), { store: true, gap: false, key: false });
  assert.deepEqual(receive(FORM, checkAnswers(FORM, { ...WHOLE, q1: "o1" }).value, row(whole)), { store: true, gap: true, key: false });
  assert.deepEqual(receive(FORM, snap({}, 3), row(snap({ q1: "o0" }, 2))), { store: true, gap: false, key: false });              // an answer taken back
  assert.deepEqual(receive(FORM, snap({ q1: "o0" }, 1), null, false), { error: "closed", status: 409 });
  assert.equal(receive(FORM, '{">":"~1","q1":"o9"}').errors.form, "not_canonical");
  assert.equal(receive(FORM, '{">":"~1","q4":"約3"}').errors.form, "not_canonical");
  assert.equal(receive(FORM, '{">":"s2~1","q1":"o0"}').error, "bad_request");
  assert.equal(receive(FORM, "[]").error, "bad_request");
  assert.equal(receive(FORM, snap({ q1: "o0" }, 900), row(snap({ q1: "o1" }, 899), LIMITS.live)).error, "too_many");
  assert.equal(receive(FORM, whole, row(snap({ q1: "o1" }, 899), LIMITS.live)).store, true);
  for (const f of [quiz("submit"), quiz("teacher"), cleanForm({ ...RAW, send: "end" })]) {
    assert.deepEqual(receive(f, snap({ q1: "o0" }, 1)), { error: "bad_answers", status: 400, errors: { form: "no_partial" } });
    assert.equal(receive(f, checkPart(f, WHOLE, "s3").value).store, true);                                                          // the way into a waiting page: as before
  }
});

test("server: a class answers question by question; the results carry the answers so far, and the whole ones at the end", async () => {
  const env = await makeEnv(), s = (await call(env, "POST", "/sessions", { exp: "survey", config: {}, form: RAW })).json;
  const send = (value, device = "device-0001") => call(env, "POST", `/sessions/${s.sid}/submit`, { device, value });
  const stored = async () => (await call(env, "POST", `/sessions/${s.sid}/results`, { key: s.key, since: 0 })).json;
  assert.deepEqual((await send(snap({ q1: "o0" }, 1))).json, { ok: true, n: 1 });
  assert.deepEqual((await send(snap({ q1: "o0", q2: ["o0"] }, 2))).json, { ok: true, n: 2 });                    // at once
  assert.deepEqual((await send(snap({ q1: "o1" }, 1))).json, { ok: true, n: 2, same: true, no: 2 });             // an old one, late
  let r = await stored();
  assert.deepEqual([r.devices, r.items.map(i => i.value)], [1, [snap({ q1: "o0", q2: ["o0"] }, 2)]]);
  const whole = checkAnswers(FORM, WHOLE).value;
  assert.equal((await send(whole)).status, 200);
  assert.deepEqual((await send(snap({ q1: "o1" }, 3))).json, { ok: true, n: 3, same: true });                    // whole answers stay
  r = await stored();
  assert.deepEqual(r.items.map(i => i.value), [whole]);
  // Changed after sending: whole again, not within a few seconds
  const other = checkAnswers(FORM, { ...WHOLE, q1: "o1" }).value;
  assert.equal((await send(other)).json.error, "too_fast");
  travel(6100);
  assert.equal((await send(other)).status, 200);
  // Closed: nothing more, and what is there stays
  await call(env, "POST", `/sessions/${s.sid}/update`, { key: s.key, open: false });
  assert.equal((await send(snap({ q1: "o1" }, 1), "device-0002")).json.error, "closed");
  assert.equal((await stored()).devices, 1);
});

test("server: requests of one phone that overlap end with the newest answers; a quiz is not locked by unfinished ones", async () => {
  const env = await makeEnv(), s = (await call(env, "POST", "/sessions", { exp: "survey", config: {}, form: RAW })).json;
  const value = async device => (await env.DB.prepare("SELECT value FROM submissions WHERE sid = ? AND device = ?").bind(s.sid, device).first("value"));
  for (let k = 0; k < 12; k++) {
    const device = "device-" + String(100 + k), order = [3, 1, 4, 2].map((_, i, a) => a[(i + k) % 4]);
    const all = await Promise.all(order.map(no => call(env, "POST", `/sessions/${s.sid}/submit`, { device, value: snap({ q1: no % 2 ? "o0" : "o1", q4: String(no) }, no) })));
    assert.deepEqual(all.map(r => r.status), [200, 200, 200, 200]);
    assert.equal(await value(device), snap({ q1: "o1", q4: "4" }, 4), order.join());
  }
  // The whole answers and an older snapshot at the same moment
  const whole = checkAnswers(FORM, WHOLE).value;
  for (let k = 0; k < 8; k++) {
    const device = "device-" + String(200 + k), both = [whole, snap({ q1: "o1" }, 5)];
    await Promise.all((k % 2 ? both : both.reverse()).map(v => call(env, "POST", `/sessions/${s.sid}/submit`, { device, value: v })));
    assert.equal(await value(device), whole);
  }
  assert.equal(await env.DB.prepare("SELECT devices FROM sessions WHERE sid = ?").bind(s.sid).first("devices"), 20);

  const form = { ...RAW, quiz: { on: true, show: "submit" }, items: quiz("submit").items };
  const z = (await call(env, "POST", "/sessions", { exp: "survey", config: {}, form })).json;
  const send = v => call(env, "POST", `/sessions/${z.sid}/submit`, { device: "device-0001", value: v });
  const no = await send(snap({ q1: "o0" }, 1));
  assert.deepEqual([no.status, no.json.error, no.json.errors], [400, "bad_answers", { form: "no_partial" }]);
  const yes = await send(whole);
  assert.deepEqual([yes.status, yes.json.key.q1.answer], [200, "o0"]);
  assert.equal((await send(checkAnswers(FORM, { ...WHOLE, q1: "o1" }).value)).json.error, "locked");
});

// ---------------------------------------------------------------- when they are sent

/** A clock that the test moves, a student who answers, and a server that replies when told to. */
function desk({ done = "" } = {}) {
  let now = 1000, id = 0;
  const timers = new Map(), sent = [], states = [], kept = [], passed = [];
  let known = done;                                                 // as the page keeps it (null: not known)
  let answers = "", respond = () => Promise.resolve({ ok: true }), low = 0;
  const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  const live = liveSender({
    read: () => answers, none: "", done, chance: () => 0.5,
    post: opts => { sent.push({ t: now, answers, ...(opts.last ? { last: true } : {}) }); return respond(sent.length); },
    passed: no => passed.push(no), kept: text => { known = text; if (text !== null) kept.push(text); }, say: s => states.push(s),
    lost: e => ["network", "too_fast"].includes(e.code),
    clock: { now: () => now, set: (f, ms) => { timers.set(++id, { f, at: now + ms }); return id; }, clear: k => timers.delete(k) },
  });
  return {
    live, sent, states, kept, passed,
    get known() { return known; },
    answer(a) { answers = a; live.change(); },
    write(a) { answers = a; },
    reply(f) { respond = f; },
    async pass(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        timers.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].f();
        await settle();
        if (++low > 10000) throw new Error("endless");
      }
      now = end;
      await settle();
    },
    settle,
  };
}
const fail = code => () => Promise.reject(Object.assign(new Error(code), { code }));

test("sending: once after a pause, 4 s at the latest while answers go on, 2 s apart, nothing when nothing changed", async () => {
  const d = desk();
  d.live.start();
  assert.deepEqual([d.sent.length, d.states], [0, [""]]);
  d.answer("a");
  await d.pass(WAIT - 1);
  assert.equal(d.sent.length, 0);
  await d.pass(1);
  assert.deepEqual(d.sent, [{ t: 1000 + WAIT, answers: "a" }]);
  assert.deepEqual([d.states, d.kept], [["", "going", "ok"], ["a"]]);
  // Answer after answer, a second apart: not one request each, and not only at the end
  const from = 1000 + WAIT;
  for (let i = 0; i < 9; i++) { d.answer("b" + i); await d.pass(1000); }
  const times = d.sent.slice(1).map(x => x.t - from);
  assert.equal(times[0], LATEST);
  assert.ok(times.every((t, i) => !i || t - times[i - 1] >= APART), times.join());
  await d.pass(5000);
  assert.equal(d.sent.at(-1).answers, "b8");
  assert.equal(d.states.at(-1), "ok");
  // Changed and changed back: nothing to send
  const n = d.sent.length;
  d.answer("c");
  await d.pass(500);
  d.answer("b8");
  await d.pass(10000);
  assert.deepEqual([d.sent.length, d.states.at(-1)], [n, "ok"]);
});

test("sending: at once on 次へ, one request at a time, and beside it when the page is left", async () => {
  const d = desk();
  d.live.start();
  const free = [];
  d.reply(() => new Promise(r => free.push(r)));
  d.answer("a");
  d.live.now();
  await d.pass(0);
  assert.equal(d.sent.length, 1);
  d.answer("ab");
  d.live.now();
  await d.pass(3000);
  assert.equal(d.sent.length, 1);                                   // the first is still on its way
  free[0]({ ok: true });
  await d.pass(0);
  assert.deepEqual(d.sent.map(x => x.answers), ["a", "ab"]);        // then at once
  d.live.leave();
  assert.equal(d.sent.length, 2);                                   // on its way already
  d.write("abc");
  d.live.leave();
  assert.deepEqual(d.sent.at(-1), { t: 4000, answers: "abc", last: true });
  free[2]({ ok: true });
  await d.pass(2000);
  assert.deepEqual([d.sent.length, d.states.at(-1), d.known], [3, "ok", "abc"]);
  free[1]({ ok: true });                                            // the older one comes back last: nothing changes
  await d.pass(20000);
  assert.deepEqual([d.sent.length, d.states.at(-1), d.known], [3, "ok", "abc"]);
  d.live.stop();
  d.answer("abcd");
  d.live.leave();
  await d.pass(20000);
  assert.equal(d.sent.length, 3);                                   // the whole answers are on their way: no more of these
  d.live.start();
  await d.pass(WAIT);
  assert.equal(d.sent.at(-1).answers, "abcd");
});

test("a reply that was lost: an answer changed back is sent again, as the server may have the other one", async () => {
  const d = desk({ done: "a" });
  d.write("a");
  d.live.start();
  d.reply(fail("network"));
  d.answer("ab");
  await d.pass(WAIT);
  assert.deepEqual([d.sent.length, d.known], [1, null]);
  d.reply(() => Promise.resolve({ ok: true }));
  d.answer("a");
  assert.equal(d.states.at(-1), "waiting");
  await d.pass(5000);
  assert.deepEqual([d.sent.map(x => x.answers), d.states.at(-1), d.known], [["ab", "a"], "ok", "a"]);
  // The page was closed before the reply came: what is there is not known, so the answers go once more
  const e = desk({ done: null });
  e.write("a");
  e.live.start();
  await e.pass(WAIT);
  assert.deepEqual([e.sent.length, e.known], [1, "a"]);
});

test("no connection: the newest answers are sent later, and at once when it is back; nothing is sent twice", async () => {
  const d = desk({ done: "a" });                                    // opened again: "a" is at the teacher's already
  d.write("a");
  d.live.start();
  await d.pass(60000);
  assert.deepEqual([d.sent.length, d.states], [0, ["ok"]]);
  d.reply(fail("network"));
  d.answer("ab");
  await d.pass(WAIT);
  assert.equal(d.states.at(-1), "waiting");
  d.answer("abc");
  assert.equal(d.states.at(-1), "waiting");                         // not "sending" again while there is no connection
  await d.pass(1999);
  assert.equal(d.sent.length, 1);
  await d.pass(1);
  assert.deepEqual(d.sent.map(x => x.answers), ["ab", "abc"]);      // the newest, not the lost one again
  await d.pass(60000);
  const gaps = d.sent.slice(1).map((x, i) => x.t - d.sent[i].t);
  assert.deepEqual(gaps, [2000, 5000, 10000, 20000, 20000]);
  d.reply(() => Promise.resolve({ ok: true }));
  d.live.wake();
  await d.pass(0);
  assert.deepEqual([d.sent.at(-1).answers, d.states.at(-1), d.kept], ["abc", "ok", ["abc"]]);
  const n = d.sent.length;
  d.live.wake();
  await d.pass(60000);
  assert.equal(d.sent.length, n);
});

test("refused: closed, ended or full is said, and tried again only with another answer; another tab's number is passed", async () => {
  const d = desk();
  d.live.start();
  d.reply(fail("closed"));
  d.answer("a");
  await d.pass(60000);
  assert.deepEqual([d.sent.length, d.states.at(-1), d.known], [1, "closed", ""]);       // refused: nothing changed there
  d.live.leave();
  assert.equal(d.sent.length, 1);
  d.reply(() => Promise.resolve({ ok: true }));                     // opened again
  d.answer("ab");
  await d.pass(WAIT + APART);
  assert.deepEqual([d.sent.length, d.states.at(-1)], [2, "ok"]);
  d.reply(k => Promise.resolve(k === 3 ? { ok: true, same: true, no: 7 } : { ok: true }));
  d.answer("abc");
  await d.pass(WAIT + APART);
  assert.deepEqual([d.passed, d.sent.length, d.states.at(-1), d.kept.at(-1)], [[7], 4, "ok", "abc"]);
  for (const [code, state] of [["not_found", "gone"], ["too_many", "off"]]) {
    const x = desk();
    x.live.start();
    x.reply(fail(code));
    x.answer("a");
    await x.pass(WAIT);
    assert.equal(x.states.at(-1), state);
    x.answer("ab");
    await x.pass(60000);
    assert.equal(x.sent.length, 1, code);                           // for good
  }
  for (const [code, state] of [["full", "full"], ["bad_answers", "off"]]) {
    const x = desk();
    x.live.start();
    x.reply(fail(code));
    x.answer("a");
    await x.pass(60000);
    assert.deepEqual([x.sent.length, x.states.at(-1)], [1, state]);
  }
});

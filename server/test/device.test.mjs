// Tests for where a tab keeps the teacher's things (js/device.js): in this browser, or on a shared PC in the tab only.
// Run from the repository root:  npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { SHARED_KEY, SHARED_MS, endShared, isShared, isTeacherKey, keysOf, onTeacherChange, sharedIsOver, startShared, storageFor, teacherStorage, usedShared } from "../../js/device.js";
import { memoryStorage, readLibrary, addSubject, writeLibrary, LIB_KEY } from "../../survey/saved.js";
import { mySessions, rememberSession, updateSession, findSession, forgetSession, endedSessions, LIST_KEY, TWICE_KEY } from "../../js/sessions.js";
import { store } from "../../js/util.js";

beforeEach(() => { globalThis.localStorage = memoryStorage(); globalThis.sessionStorage = memoryStorage(); });
const all = s => Object.fromEntries(keysOf(s).sort().map(k => [k, s.getItem(k)]));
const HOUR = 3600_000, handout = (sid, more) => ({ sid, key: "k".repeat(22), exp: "srm", title: "", expires_at: Date.now() + 24 * HOUR, ...more });

test("which keys are the teacher's", () => {
  for (const k of ["pc.sessions", "pc.workspace", "pc.workspace.sessions", "pc.workspace.surveys", "pc.workspace.ended", "pc.kept", "pc.survey.library", "pc.survey.saved", "pc.survey.sets", "pc.survey.draft",
    "pc.survey.panel.k7m3x9p", "pc.report.k7m3x9p", "pc.teacher.code", "pc.teacher.base", SHARED_KEY]) assert.ok(isTeacherKey(k), k);
  // … and which belong to somebody who answers, or to the browser
  for (const k of ["pc.dev.k7m3x9p", "pc.exp.srm", "pc.pending", "pc.sent.k7m3x9p", "pc.sess.k7m3x9p", "pc.lesson.done.k7m3x9p", "pc.pack.k7m3x9p", "pc.survey.ans.k7m3x9p", "pc.survey.sent.k7m3x9p",
    "pc.survey.form.k7m3x9p", "pc.survey.preview", "pc.lang", "pc.theme", "pc.workspace.view", "xpc.sessions", "pc.sessionsx"]) assert.ok(!isTeacherKey(k), k);
});

test("as a rule everything is in this browser; a change is told once, and only when something has changed", () => {
  const heard = [], stop = onTeacherChange(k => heard.push(k));
  rememberSession(handout("k7m3x9p"));
  assert.deepEqual(heard, [LIST_KEY, TWICE_KEY]);
  heard.length = 0;
  updateSession("k7m3x9p", { n: 0 });
  assert.deepEqual(heard, [], "the same again is no change");
  updateSession("k7m3x9p", { n: 3 });
  assert.deepEqual(heard, [LIST_KEY, TWICE_KEY]);
  heard.length = 0;
  store.set("pc.lang", "en");
  store.set("pc.survey.ans.k7m3x9p", { a: 1 });
  assert.deepEqual(heard, []);
  store.set("pc.report.k7m3x9p", { note: "x" });
  store.del("pc.report.k7m3x9p");
  store.del("pc.report.k7m3x9p");
  assert.deepEqual(heard, ["pc.report.k7m3x9p", "pc.report.k7m3x9p"]);
  stop();
  store.set("pc.report.k7m3x9p", { note: "x" });
  assert.equal(heard.length, 2);
  assert.deepEqual(keysOf(sessionStorage), []);
});

test("on a shared PC: nothing in the browser, nothing left afterwards, and what the PC holds of somebody else is untouched", () => {
  const { lib } = readLibrary();
  addSubject(lib, "ほかの先生の科目");
  assert.ok(writeLibrary(lib));
  rememberSession(handout("aaaaaaa"));
  store.set("pc.lang", "ja");
  const before = all(localStorage);

  assert.equal(isShared(), false);
  assert.ok(startShared());
  assert.ok(isShared());
  assert.deepEqual([mySessions(), readLibrary().lib.subjects], [[], []], "the other teacher's list is not shown");
  const mine = readLibrary().lib;
  addSubject(mine, "聴覚心理学");
  assert.ok(writeLibrary(mine));
  rememberSession(handout("bbbbbbb"));
  store.set("pc.survey.draft", { form: { items: [] } });
  store.set("pc.teacher.code", { code: "x" });
  assert.deepEqual(readLibrary().lib.subjects.map(s => s.name), ["聴覚心理学"]);
  assert.ok(findSession("bbbbbbb"));
  store.set("pc.lang", "en");                                             // (a setting of the browser stays one)
  assert.deepEqual({ ...all(localStorage), "pc.lang": '"ja"' }, before);
  sessionStorage.setItem("pc.lesson.sample", "{}");

  endShared();
  assert.deepEqual(keysOf(sessionStorage), ["pc.lesson.sample"]);
  assert.equal(isShared(), false);
  assert.deepEqual(mySessions().map(s => s.sid), ["aaaaaaa"]);
});

test("a shared PC that was not used for two hours: over, also when the browser brings the closed tab back", () => {
  const t0 = 1_800_000_000_000;
  startShared(t0);
  store.set("pc.survey.draft", { form: { items: [] } });
  usedShared(t0 + 30_000);
  assert.equal(sessionStorage.getItem(SHARED_KEY), String(t0), "noted once a minute");
  usedShared(t0 + HOUR);
  assert.equal(sharedIsOver(t0 + HOUR + SHARED_MS), false);
  assert.ok(isShared());
  assert.equal(sharedIsOver(t0 + HOUR + SHARED_MS + 1), true);
  assert.deepEqual(keysOf(sessionStorage), []);
  assert.equal(sharedIsOver(t0 + 9 * HOUR), false, "said once");
  usedShared(t0 + 9 * HOUR);
  assert.equal(isShared(), false, "using a page afterwards does not make it one again");
});

test("a browser that refuses to store anything breaks nothing", () => {
  for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(globalThis, name, { configurable: true, get() { throw new Error("SecurityError"); } });
  try {
    assert.equal(isShared(), false);
    assert.equal(startShared(), false);
    assert.equal(teacherStorage(), null);
    assert.equal(storageFor("pc.lang"), null);
    endShared();
    assert.equal(store.set("pc.kept", { v: 1 }), false);
    assert.deepEqual(store.get("pc.kept"), { v: 1 }, "kept until the page is closed");
    store.del("pc.kept");
    assert.equal(store.get("pc.kept"), null);
    assert.deepEqual(readLibrary().lib.subjects, []);
  } finally {
    for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: memoryStorage() });
  }
  assert.equal(teacherStorage().getItem(LIB_KEY), null);
});

test("a handout's key: renewed elsewhere, its number goes up by one; the same key again keeps it", () => {
  rememberSession(handout("k7m3x9p"));
  assert.equal(findSession("k7m3x9p").kv, undefined);
  rememberSession(handout("k7m3x9p", { title: "第13回" }));
  assert.equal(findSession("k7m3x9p").kv, undefined);
  rememberSession(handout("k7m3x9p", { key: "n".repeat(22) }));
  rememberSession(handout("k7m3x9p", { key: "n".repeat(22) }));
  assert.deepEqual([findSession("k7m3x9p").kv, findSession("k7m3x9p").key], [1, "n".repeat(22)]);
  forgetSession("k7m3x9p");
  assert.deepEqual(mySessions(), []);
});

test("a handout taken off the list is noted, so that nobody takes it for a lost one; added again, it is not", () => {
  for (const sid of ["k7m3x9p", "abc2345"]) { rememberSession(handout(sid)); forgetSession(sid); }
  forgetSession("abc2345");
  assert.deepEqual(endedSessions(), ["abc2345", "k7m3x9p"]);
  rememberSession(handout("k7m3x9p"));
  assert.deepEqual(endedSessions(), ["abc2345"]);
  for (let i = 0; i < 230; i++) forgetSession("x" + i);
  assert.deepEqual([endedSessions().length, endedSessions()[0]], [200, "x229"]);
  store.set("pc.workspace.ended", { no: "list" });
  assert.deepEqual(endedSessions(), []);
});

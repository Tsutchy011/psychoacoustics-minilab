// Tests for where a tab keeps the teacher's things (js/device.js): in this browser, or on a shared PC in the tab only.
// Run from the repository root:  npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  ENDED_KEY, OVER_KEY, SHARED_KEY, SHARED_MS, VISIT_KEY, changedHands, closeShared, endShared, isShared, isTeacherKey, keysOf, onTeacherChange, sharedIsOver, sharedNote, startShared, storageFor,
  teacherStorage, usedShared,
} from "../../js/device.js";
import { memoryStorage, readLibrary, addSubject, writeLibrary, LIB_KEY } from "../../survey/saved.js";
import { mySessions, rememberSession, updateSession, findSession, forgetSession, endedSessions, unstored, LIST_KEY, TWICE_KEY } from "../../js/sessions.js";
import { store } from "../../js/util.js";

beforeEach(() => { globalThis.localStorage = memoryStorage(); globalThis.sessionStorage = memoryStorage(); endShared(); });
const all = s => Object.fromEntries(keysOf(s).sort().map(k => [k, s.getItem(k)]));
/** … without the note that a visit has ended, which holds nothing but its number and the time. */
const kept = s => { const { [ENDED_KEY]: _, ...rest } = all(s); return rest; };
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

// A page that is opened now: js/device.js looks at the tab when it loads
let pages = 0;
const open = () => import(`../../js/device.js?page=${++pages}`);

test("a page that is still there after the end reads and writes nothing, and what somebody else has then is not touched", async () => {
  rememberSession(handout("aaaaaaa"));
  const before = all(localStorage);
  startShared();
  store.set("pc.teacher.code", { code: "x" });
  sessionStorage.setItem("pc.workspace.view", "{}");
  const first = await open(), number = sharedNote(VISIT_KEY);
  assert.ok(first.isShared() && !first.changedHands() && first.teacherStorage().getItem("pc.teacher.code"));
  assert.ok(number.length > 5);

  closeShared("ended");
  assert.deepEqual(all(sessionStorage), { [OVER_KEY]: "ended" }, "nothing but the reason, for the top page");
  for (const page of [first, { changedHands, teacherStorage, storageFor }]) {
    assert.ok(page.changedHands());
    assert.equal(page.teacherStorage(), null);
    assert.equal(page.storageFor("pc.survey.draft"), null);
  }
  assert.equal(store.set("pc.survey.draft", { form: { items: [] } }), false);
  store.del("pc.survey.draft");
  assert.deepEqual([kept(localStorage), all(sessionStorage)], [before, { [OVER_KEY]: "ended" }]);
  const [[id, at], ...more] = JSON.parse(localStorage.getItem(ENDED_KEY));
  assert.ok(id === number && Date.now() - at < 5000 && !more.length);

  // The top page belongs to nobody's visit: it shows what the PC has
  const top = await open();
  assert.ok(!top.isShared() && !top.changedHands() && top.teacherStorage().getItem(LIST_KEY));

  // The next teacher in the same tab: the pages of the one before stay out of it
  const next = await open();
  assert.ok(next.startShared());
  assert.notEqual(sharedNote(VISIT_KEY), number);
  assert.equal(sharedNote(OVER_KEY), "", "that was about the one before");
  next.teacherStorage().setItem("pc.survey.draft", "theirs");
  assert.ok(!next.changedHands() && first.changedHands() && first.isShared());
  assert.equal(first.teacherStorage(), null);
  assert.ok(top.changedHands(), "the list of the PC is not shown in between either");
  next.closeShared("ended");
});

// "Duplicate" in the menu of a tab: the browser gives the new one a copy of what this one keeps
const copyOf = s => { const c = memoryStorage(); for (const k of keysOf(s)) c.setItem(k, s.getItem(k)); return c; };

test("a copy of the tab that was closed before the end, and is brought back afterwards, has nothing left either", async () => {
  startShared();
  store.set("pc.teacher.code", { code: "x" });
  store.set("pc.survey.draft", { form: { items: [] } });
  const first = globalThis.sessionStorage, closed = copyOf(first), away = copyOf(first);
  globalThis.sessionStorage = away;
  const page = await open();                                              // (this one has gone to another site, and comes back with Back)
  assert.ok(page.teacherStorage().getItem("pc.teacher.code"));
  globalThis.sessionStorage = first;
  closeShared("ended");
  globalThis.sessionStorage = away;
  assert.ok(page.sharedIsOver() && page.changedHands());
  assert.deepEqual(all(away), { [OVER_KEY]: "ended" });
  assert.equal(page.teacherStorage(), null);

  globalThis.sessionStorage = closed;
  const back = await open();
  assert.deepEqual(all(closed), { [OVER_KEY]: "ended" });
  assert.ok(!back.isShared() && !back.changedHands());

  // Somebody else in the same tab: another visit
  assert.ok(back.startShared());
  assert.ok(!back.changedHands() && !back.sharedIsOver());
  back.closeShared("renewed");
  assert.equal(JSON.parse(localStorage.getItem(ENDED_KEY)).length, 2);

  // After two hours no copy of them could be used any more, and the note goes as well
  localStorage.setItem(ENDED_KEY, JSON.stringify(JSON.parse(localStorage.getItem(ENDED_KEY)).map(([id, at]) => [id, at - SHARED_MS - 1000])));
  await open();
  assert.equal(localStorage.getItem(ENDED_KEY), null);
  localStorage.setItem(ENDED_KEY, "{no list");
  await open();
  assert.equal(localStorage.getItem(ENDED_KEY), null);
});

test("not used for two hours ends the tab, not the copy of it that is in use", async () => {
  startShared(Date.now() - SHARED_MS - 1000);
  store.set("pc.teacher.code", { code: "x" });
  const used = copyOf(globalThis.sessionStorage);
  used.setItem(SHARED_KEY, String(Date.now()));
  await open();
  assert.deepEqual(all(sessionStorage), { [OVER_KEY]: "over" });
  globalThis.sessionStorage = used;
  const page = await open();
  assert.ok(page.isShared() && !page.changedHands() && page.teacherStorage().getItem("pc.teacher.code"));
});

test("a page that is left while the code is still being looked up: the tab is not on a shared PC", async () => {
  startShared();
  const page = await open();
  assert.equal(page.isShared(), false);
  assert.deepEqual(keysOf(sessionStorage), []);
  assert.ok(page.teacherStorage());
});

test("a tab that was closed and is brought back after two hours has nothing left", async () => {
  startShared(Date.now() - SHARED_MS - 1000);
  for (const [k, v] of [["pc.teacher.code", { code: "x" }], ["pc.survey.draft", { form: { items: [] } }], ["pc.workspace", {}]]) store.set(k, v);
  const page = await open();
  assert.deepEqual(all(sessionStorage), { [OVER_KEY]: "over" });
  assert.ok(!page.isShared() && !page.changedHands());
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
  assert.deepEqual(all(sessionStorage), { [OVER_KEY]: "over" }, "only the reason, which the top page says");
  assert.equal(sharedIsOver(t0 + 9 * HOUR), false, "said once");
  usedShared(t0 + 9 * HOUR);
  assert.equal(isShared(), false, "using a page afterwards does not make it one again");
});

test("a browser that refuses to store anything breaks nothing", () => {
  for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(globalThis, name, { configurable: true, get() { throw new Error("SecurityError"); } });
  try {
    assert.equal(isShared(), false);
    assert.equal(startShared(), false);
    assert.equal(changedHands(), false);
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

/** A browser that has room for `room` characters. */
function small(room) {
  const s = memoryStorage(), size = () => keysOf(s).reduce((n, k) => n + k.length + s.getItem(k).length, 0);
  const box = { ...s, room, size, getItem: k => s.getItem(k), removeItem: k => s.removeItem(k), key: i => s.key(i), get length() { return s.length; },
    setItem(k, v) {
      const was = s.getItem(k);
      if (size() - (was == null ? 0 : k.length + was.length) + k.length + String(v).length > box.room) throw new Error("QuotaExceededError");
      s.setItem(k, v);
    } };
  return (globalThis.localStorage = box);
}

test("a browser that is full: what is handed out is on this page, which knows that it is not stored, until there is room", () => {
  const box = small(Infinity), heard = [], stop = onTeacherChange(k => heard.push(k));
  assert.equal(rememberSession(handout("k7m3x9p")), true);
  box.room = box.size() + 20;
  heard.length = 0;
  // Its second copy of the list gives way first (js/sessions.js)
  assert.equal(rememberSession(handout("abc2345")), true);
  assert.deepEqual([JSON.parse(box.getItem(LIST_KEY)).map(s => s.sid), JSON.parse(box.getItem(TWICE_KEY))], [["abc2345", "k7m3x9p"], []]);
  assert.equal(store.holds(), false);

  box.room = box.size() + 20;
  heard.length = 0;
  assert.equal(rememberSession(handout("n8w8w8w")), false);
  assert.ok(heard.includes(LIST_KEY), "it is told as well: the page goes on with it");
  assert.equal(findSession("n8w8w8w").key, "k".repeat(22));
  assert.deepEqual(JSON.parse(box.getItem(LIST_KEY)).map(s => s.sid), ["abc2345", "k7m3x9p"]);
  assert.deepEqual([[findSession("n8w8w8w")], [findSession("abc2345")], []].map(unstored), [true, false, false]);
  assert.deepEqual([store.holds(), store.holds(k => k === LIST_KEY), store.holds(k => k === "pc.kept")], [true, true, false]);
  store.retry();
  assert.equal(store.holds(), true, "still no room");

  box.room = Infinity;
  store.retry();
  assert.equal(store.holds(), false);
  assert.deepEqual(JSON.parse(box.getItem(LIST_KEY)).map(s => s.sid), ["n8w8w8w", "abc2345", "k7m3x9p"]);
  assert.equal(unstored([findSession("n8w8w8w")]), false);
  stop();
});

test("what a full browser did not take does not hide, or overwrite, what somebody else has written since", () => {
  const box = small(Infinity);
  store.set("pc.kept", { v: 1, n: 1 });
  box.room = box.size();
  assert.equal(store.set("pc.kept", { v: 1, n: 1, more: "x" }), false);
  assert.deepEqual([store.get("pc.kept"), store.stored("pc.kept")], [{ v: 1, n: 1, more: "x" }, { v: 1, n: 1 }]);
  box.setItem("pc.kept", '{"v":1,"n":2}');                                 // another tab, or what came from another device
  assert.equal(store.holds(), false);
  assert.deepEqual(store.get("pc.kept"), { v: 1, n: 2 });
  box.room = Infinity;
  store.retry();
  assert.equal(box.getItem("pc.kept"), '{"v":1,"n":2}');
  // … and what was taken away since is gone
  box.room = box.size();
  assert.equal(store.set("pc.kept", { v: 1, n: 2, more: "x" }), false);
  box.removeItem("pc.kept");
  assert.deepEqual([store.get("pc.kept"), store.holds()], [null, false]);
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

// Tests for when the sync of a teacher's browsers runs (js/sync-runner.js, 教員コード): with a pretend sync and a pretend clock.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { DRAFT_KEY } from "../../js/workspace.js";
import { syncRunner } from "../../js/sync-runner.js";

const LIST = "pc.workspace", T0 = 1_800_000_000_000;
let sync, rounds, told, looked, full, runner, wait;     // wait: the running round goes on when it is called
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: T0 });
  rounds = []; told = []; looked = true; full = false; wait = null;
  sync = {
    code: { code: "x" }, at: 0, fail: null, held: false, left: 0,
    mine() { return this.code; },
    base() { return { at: this.at }; },
    async round({ read }) {
      rounds.push([read ? "read" : "send", (Date.now() - T0) / 1000]);
      if (this.held) await new Promise(r => { wait = r; });
      if (this.fail) { if (this.fail.code === "gone") this.code = null; throw this.fail; }
      runner.reading();
      this.at = Date.now();
      return true;
    },
    due() { return !!this.code && !!this.code.renew; },
    async catchUp() { rounds.push(["catch up", (Date.now() - T0) / 1000]); delete this.code.renew; runner.changed(LIST); },
  };
  runner = syncRunner({ sync, tell: s => told.push(s), hidden: () => !looked, full: () => full });
});
afterEach(() => mock.timers.reset());
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
/** Time goes by, second by second. */
async function later(s) { for (let i = 0; i < s; i++) { mock.timers.tick(1000); await settle(); } }
const since = () => rounds.splice(0);
const error = (code, more) => Object.assign(new Error(code), { code, ...more });

test("a page asks when it opens and when somebody comes back, not while it stays open, and not when that was just now", async () => {
  assert.equal(await runner.open(), true);
  assert.deepEqual(since(), [["read", 0]]);
  assert.deepEqual(runner.state(), { on: true, at: T0, sent: true, busy: false, error: "", why: "" });
  await later(3600);
  assert.deepEqual(since(), [], "it stays open: nothing");
  await runner.back();
  assert.deepEqual(since(), [["read", 3600]]);
  await later(20);
  await runner.back();
  assert.deepEqual(since(), [["send", 3620]], "20 s later: only what is new here");

  sync.at = Date.now() - 9000;
  await runner.open();
  sync.at = Date.now() - 11_000;
  await runner.open();
  sync.at = Date.now() + 60_000;                        // (a clock that was put back)
  await runner.open();
  assert.deepEqual(since().map(x => x[0]), ["send", "read", "read"]);
});

test("a change is sent some seconds after the first one, a survey being written after 15; a shorter wait counts", async () => {
  await runner.open(); since();
  runner.changed(LIST);
  assert.equal(runner.state().sent, false);
  await later(2);
  runner.changed(LIST);
  assert.deepEqual(since(), []);
  await later(1);
  assert.deepEqual(since(), [["send", 3]], "not put off by the second change");
  assert.equal(runner.state().sent, true);
  await later(60);
  assert.deepEqual(since(), []);

  runner.changed(DRAFT_KEY);
  await later(14);
  assert.deepEqual(since(), []);
  await later(1);
  assert.deepEqual(since().length, 1);
  runner.changed(DRAFT_KEY);
  await later(5);
  runner.changed(LIST);
  await later(3);
  assert.deepEqual(since().length, 1, "8 s after the first");
  await later(30);
  assert.deepEqual(since(), [], "and that was both of them");
});

test("a change that comes while a round runs is in it when it was there before the stores were read, else in the next", async () => {
  await runner.open(); since();
  sync.held = true;
  runner.changed(LIST);
  await later(3);
  assert.equal(runner.state().busy, true);
  runner.changed(LIST);                                 // (the stores are read when `wait` is called)
  wait(); await settle();
  assert.deepEqual([runner.state().sent, runner.state().busy], [true, false]);
  await later(30);
  assert.deepEqual(since().length, 1);

  // Read already, not answered yet
  sync.round = async () => { rounds.push("round"); runner.reading(); await new Promise(r => { wait = r; }); return true; };
  runner.changed(LIST);
  await later(3);
  runner.changed(LIST);
  wait(); await settle();
  assert.equal(runner.state().sent, false);
  await later(3);
  assert.deepEqual(since().length, 2);
});

test("when it does not work: again after 30 s, 1, 2, 4 … 10 minutes, and at once when the connection or the teacher is back", async () => {
  sync.fail = error("network");
  assert.equal(await runner.open(), false);
  assert.deepEqual([runner.state().error, runner.state().sent, runner.state().at], ["network", false, 0]);
  since();
  await later(3600);
  assert.deepEqual(since().map(x => x[1]), [30, 90, 210, 450, 930, 1530, 2130, 2730, 3330]);
  assert.ok(told.at(-1).error === "network" && !told.at(-1).busy);
  sync.fail = null;
  runner.online(); await settle();
  assert.deepEqual(since(), [["read", 3600]], "what it wanted to ask at first is still asked");
  assert.deepEqual([runner.state().error, runner.state().sent], ["", true]);
  runner.online(); await settle();
  assert.deepEqual(since(), [], "nothing was wrong");

  sync.fail = error("timeout");
  runner.changed(LIST);
  await later(3);
  looked = false; runner.leave(); await settle();
  since();
  await later(600);
  assert.deepEqual(since(), [], "nobody looks");
  looked = true; sync.fail = null;
  await runner.back();
  assert.deepEqual(since().length, 1);
  await later(600);
  assert.deepEqual(since(), [], "and the waiting begins anew the next time");
  sync.fail = error("server");
  runner.changed(LIST);
  await later(33);
  const [a, b, ...rest] = since();
  assert.deepEqual([b[1] - a[1], rest.length], [30, 0]);
});

test("what will not go away by itself is not tried again and again, only with the next change or on opening", async () => {
  for (const code of ["too_large", "full", "storage", "newer", "unreadable", "differs"]) {
    sync.fail = error(code);
    await runner.open();
    assert.equal(runner.state().error, code);
    since();
    await later(900);
    assert.deepEqual(since(), [], code);
  }
  runner.changed(LIST);
  await later(3);
  assert.equal(since().length, 1);
});

test("the page is left: at once what is not sent, also what is written while leaving", async () => {
  await runner.open(); since();
  runner.leave(); await settle();
  assert.deepEqual(since(), [], "all is sent");
  runner.changed(DRAFT_KEY);
  looked = false; runner.leave(); await settle();
  assert.equal(since().length, 1);
  runner.changed(DRAFT_KEY);                            // the editor writes the last words down after that
  mock.timers.tick(0); await settle();
  assert.equal(since().length, 1);
  assert.equal(runner.state().sent, true);
});

test("this browser has not taken something that is on the page: all is not the same, until there is room", async () => {
  await runner.open(); since();
  full = true;
  runner.changed(LIST);
  await later(3);
  assert.deepEqual(since(), [["send", 3]], "what it has taken goes");
  assert.deepEqual([runner.state().sent, runner.state().error], [false, "storage"]);
  await later(600);
  assert.deepEqual(since(), [], "not tried again and again");
  assert.equal(await runner.leave(), false, "the page is left, or a shared PC finished with: not everything is sent");
  assert.equal(await runner.now(), false);
  since();
  full = false;
  assert.equal(await runner.back(), true);
  assert.deepEqual([runner.state().sent, runner.state().error], [true, ""]);
  // Without a teacher code nothing is said here (js/share.js does)
  sync.code = null; full = true;
  assert.equal(await runner.leave(), true);
  assert.equal(runner.state().error, "");
});

test("the place is gone, or there is no code: nothing runs", async () => {
  await runner.open(); since();
  sync.fail = error("gone", { why: "renewed" });
  assert.equal(await runner.now(), false);
  assert.deepEqual(told.at(-1), { on: false, at: T0, sent: true, busy: false, error: "gone", why: "renewed" });
  since();
  runner.changed(LIST); runner.online(); runner.leave(); runner.refresh();
  await runner.back(); await runner.open(); await runner.now();
  await later(600);
  assert.deepEqual(since(), []);
});

test("after the code was made anew, what is left of that is done with the next round, and the new keys are sent", async () => {
  sync.code = { code: "y", renew: { old: { id: "i", key: "k" } } };
  await runner.open();
  assert.deepEqual(since().map(x => x[0]), ["read", "catch up", "send"]);
  assert.equal(runner.state().sent, true);
  await later(30);
  assert.deepEqual(since(), []);
});

test("issuing, linking …: alone, its error goes to the page, and a round that was asked for meanwhile runs after it", async () => {
  sync.held = true;
  const first = runner.open(); await settle();
  let ran = 0, end;
  const act = runner.act(() => { ran++; return new Promise(r => { end = r; }); });
  await settle();
  assert.equal(ran, 0, "the round comes first");
  sync.held = false; wait(); await first; await settle();
  assert.equal(ran, 1);
  since();
  runner.now(); await settle();
  assert.deepEqual(since(), []);
  assert.equal(runner.state().busy, true);
  end("done");
  assert.equal(await act, "done");
  await settle();
  assert.deepEqual(since().map(x => x[0]), ["read"]);

  await assert.rejects(runner.act(async () => { throw error("network"); }), { code: "network" });
  assert.deepEqual([runner.state().busy, runner.state().error], [false, ""], "that is for the page to say");
});

test("another tab has linked this browser: this one looks once", async () => {
  sync.code = null;
  await runner.open();
  assert.deepEqual(since(), []);
  sync.code = { code: "z" };
  runner.refresh(); await settle();
  assert.deepEqual(since().map(x => x[0]), ["send"]);
  runner.refresh(); await settle();
  assert.deepEqual(since(), []);
});

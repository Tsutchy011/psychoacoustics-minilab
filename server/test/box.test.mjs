// Tests for the places where teachers' lists are kept (server/src/box.js, 教員コード) and for another key for a handout
// (rekey, server/src/index.js), against real SQLite through tools/d1-local. Run from the repository root:  npm test
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1 } from "../../tools/d1-local/d1.mjs";
import worker, { cleanup } from "../src/index.js";
import { newCode, placeOf } from "../../js/teacher-code.js";

const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const DAY = 86_400_000;
const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;
const travel = ms => { shift += ms; };

const envs = [];
after(async () => { for (const e of envs) await e.DB.close(); });
async function makeEnv(extra = {}, schema = SCHEMA) {
  const DB = await openD1(":memory:");
  await DB.exec(schema);
  const env = { DB, ALLOW_LOCALHOST: "1", ...extra };
  envs.push(env);
  return env;
}
async function post(env, path, body, headers = {}) {
  const res = await worker.fetch(new Request("https://api.example.test" + path, { method: "POST", headers, body: JSON.stringify(body) }), env);
  return { status: res.status, ...(await res.json()) };
}
/** A request to a place. The two times in a reply are looked at in a test of their own. */
const boxAt = (env, action, body) => post(env, "/v1/box/" + action, body);
const box = async (env, action, body) => { const { born, now, ...r } = await boxAt(env, action, body); return r; };
let n = 0;
const by = () => `write-${String(++n).padStart(6, "0")}`;
const place = async () => { const { id, key } = await placeOf(newCode()); return { id, key }; };
const count = (env, sql) => env.DB.prepare(sql).first("c");

test("create, read, write: only the parts written since then come back, and the names of the last writes", async () => {
  const env = await makeEnv(), me = await place(), w1 = by(), w2 = by();
  assert.deepEqual(await box(env, "read", { ...me, since: 0 }), { status: 404, ok: false, error: "no_box" });
  assert.deepEqual(await box(env, "write", { ...me, seen: 0, by: w1, parts: { lists: "AAAA" } }), { status: 404, ok: false, error: "no_box" });
  assert.deepEqual(await box(env, "create", { ...me, by: w1, parts: { lists: "AAAA", surveys: "BBBBBB" } }), { status: 201, ok: true, rev: 1, size: 10 });
  assert.deepEqual(await box(env, "create", { ...me, by: by(), parts: { lists: "XXXX" } }), { status: 409, ok: false, error: "exists" });
  assert.deepEqual(await box(env, "read", { ...me, since: 0 }), { status: 200, ok: true, rev: 1, by: [w1], from: 0, size: 10, parts: { lists: "AAAA", surveys: "BBBBBB" } });
  assert.deepEqual(await box(env, "write", { ...me, seen: 1, by: w2, parts: { lists: "CC", kept: "D" } }), { status: 200, ok: true, rev: 2, size: 9 });
  assert.deepEqual(await box(env, "read", { ...me, since: 1 }), { status: 200, ok: true, rev: 2, by: [w2, w1], from: 1, size: 9, parts: { lists: "CC", kept: "D" } });
  assert.deepEqual(await box(env, "read", { ...me, since: 2 }), { status: 200, ok: true, rev: 2, by: [w2, w1], from: 2, size: 9, parts: {} });
  // A page that has seen more than there is (the database was put back to an earlier day) gets everything
  assert.deepEqual((await box(env, "read", { ...me, since: 7 })).from, 0);
  assert.deepEqual(Object.keys((await box(env, "read", { ...me, since: 7 })).parts).sort(), ["kept", "lists", "surveys"]);
});

test("every reply says when the place was made, and what time it is on the server", async () => {
  const env = await makeEnv(), me = await place(), near = (a, b) => assert.ok(Math.abs(a - b) < 5000, `${a} ${b}`);
  const made = await boxAt(env, "create", { ...me, by: by(), parts: { lists: "A" } });
  near(made.born, Date.now());
  assert.equal(made.now, made.born);
  travel(3 * DAY);
  for (const [action, more] of [["read", { since: 0 }], ["write", { seen: 0, by: by(), parts: { lists: "B" } }]]) {      // (this write comes too late: 409)
    const r = await boxAt(env, action, { ...me, ...more });
    assert.equal(r.born, made.born, action);
    near(r.now, Date.now());
  }
  near((await boxAt(env, "write", { ...me, seen: 1, by: by(), parts: { lists: "B" } })).now, Date.now());
  // Made anew after the server had lost it: another date, though the numbers of its writes start again
  await env.DB.exec("DELETE FROM box_parts; DELETE FROM boxes;");
  await box(env, "create", { ...me, by: by(), parts: { lists: "A" } });
  assert.ok((await boxAt(env, "read", { ...me, since: 1 })).born > made.born);
});

test("two devices: the one that has not seen the last write stores nothing and gets what is new", async () => {
  const env = await makeEnv(), me = await place(), w = [by(), by(), by(), by()];
  await box(env, "create", { ...me, by: w[0], parts: { lists: "A", surveys: "B" } });
  assert.equal((await box(env, "write", { ...me, seen: 1, by: w[1], parts: { lists: "mac" } })).rev, 2);
  assert.deepEqual(await box(env, "write", { ...me, seen: 1, by: w[2], parts: { lists: "phone", surveys: "phone" } }),
    { status: 409, ok: false, error: "changed", rev: 2, by: [w[1], w[0]], from: 1, size: 4, parts: { lists: "mac" } });
  assert.equal((await box(env, "read", { ...me, since: 0 })).parts.surveys, "B", "all parts of a write or none");
  assert.equal((await box(env, "write", { ...me, seen: 2, by: w[3], parts: { lists: "both", surveys: "phone" } })).rev, 3);
  assert.deepEqual((await box(env, "read", { ...me, since: 0 })).parts, { lists: "both", surveys: "phone" });
});

test("at the same moment: exactly one of the writes gets in, whole", async () => {
  const env = await makeEnv(), me = await place();
  await box(env, "create", { ...me, by: by(), parts: { lists: "A", surveys: "A" } });
  for (let round = 1; round <= 5; round++) {
    const all = await Promise.all(["b", "c", "d", "e", "f"].map(x => box(env, "write", { ...me, seen: round, by: by(), parts: { lists: x + round, surveys: x + round } }).then(r => ({ x, r }))));
    const won = all.filter(a => a.r.ok);
    assert.equal(won.length, 1);
    assert.ok(all.every(a => a.r.ok || (a.r.error === "changed" && a.r.rev === round + 1)));
    const now = await box(env, "read", { ...me, since: 0 });
    assert.deepEqual([now.rev, now.parts], [round + 1, { lists: won[0].x + round, surveys: won[0].x + round }]);
  }
  assert.equal((await box(env, "read", { ...me, since: 0 })).by.length, 6);
  // … also when two devices make the same place anew (the server had lost it)
  const other = await place(), two = await Promise.all([1, 2].map(i => box(env, "create", { ...other, by: by(), parts: { lists: "n" + i } })));
  assert.deepEqual(two.map(r => r.status).sort(), [201, 409]);
  assert.equal((await box(env, "read", { ...other, since: 0 })).parts.lists, "n" + (two.findIndex(r => r.ok) + 1));
});

test("the names of the last ten writes are kept, so that a page whose reply got lost can tell that it had arrived", async () => {
  const env = await makeEnv(), me = await place(), names = Array.from({ length: 14 }, by);
  await box(env, "create", { ...me, by: names[0], parts: { lists: "A" } });
  for (let i = 1; i < 14; i++) assert.equal((await box(env, "write", { ...me, seen: i, by: names[i], parts: { lists: "A" } })).rev, i + 1);
  assert.deepEqual((await box(env, "read", { ...me, since: 14 })).by, names.slice(-10).reverse());
});

test("without the right key nothing is read, written or deleted; what the key and the code are is not stored", async () => {
  const env = await makeEnv(), code = newCode(), p = await placeOf(code), me = { id: p.id, key: p.key }, wrong = { id: me.id, key: "x".repeat(43) };
  const secret = await p.seal("lists", { items: { "h:k7m3x9p": { key: "geheim" } } });
  await box(env, "create", { ...me, by: by(), parts: { lists: secret } });
  for (const [a, more] of [["read", { since: 0 }], ["write", { seen: 1, by: by(), parts: { lists: "B" } }], ["delete", {}], ["create", { by: by(), parts: { lists: "B" } }]]) {
    assert.deepEqual(await box(env, a, { ...wrong, ...more }), { status: 403, ok: false, error: "bad_key" }, a);
  }
  assert.deepEqual((await box(env, "read", { ...me, since: 0 })).parts, { lists: secret });
  const rows = JSON.stringify([(await env.DB.prepare("SELECT * FROM boxes").all()).results, (await env.DB.prepare("SELECT * FROM box_parts").all()).results]);
  for (const x of [code, me.key, "geheim", "k7m3x9p"]) assert.ok(!rows.includes(x), "stored: " + (x === code ? "the code" : x === me.key ? "the key" : x));
});

test("deleted by the teacher: the content is gone at once, and every other device is told so", async () => {
  const env = await makeEnv(), me = await place(), other = await place();
  await box(env, "create", { ...me, by: by(), parts: { lists: "A", surveys: "B" } });
  await box(env, "create", { ...other, by: by(), parts: { lists: "A" } });
  assert.deepEqual(await box(env, "delete", me), { status: 200, ok: true });
  assert.equal(await count(env, "SELECT COUNT(*) AS c FROM box_parts"), 1);
  for (const [a, more] of [["read", { since: 0 }], ["write", { seen: 2, by: by(), parts: { lists: "B" } }], ["delete", {}], ["create", { by: by(), parts: { lists: "B" } }]]) {
    assert.deepEqual(await box(env, a, { ...me, ...more }), { status: 410, ok: false, error: "gone", why: "deleted" }, a);
  }
  assert.equal((await box(env, "read", { ...other, since: 0 })).parts.lists, "A");
});

test("a new code: the new place comes and the old one goes in the same moment, or neither", async () => {
  const env = await makeEnv({ BOX_PER_MIN: "100" }), old = await place(), me = await place(), parts = { lists: "NEW", kept: "K" };
  const left = () => count(env, "SELECT COUNT(*) AS c FROM boxes WHERE gone_at = 0");
  await box(env, "create", { ...old, by: by(), parts: { lists: "A", surveys: "B" } });
  // Refused, for whatever reason: the old one goes on
  assert.equal((await box(env, "create", { ...me, by: by(), parts, old: { id: old.id, key: "x".repeat(43) } })).error, "bad_key");
  for (const bad of [{}, "x", null, { id: old.id }, { ...me }]) assert.equal((await box(env, "create", { ...me, by: by(), parts, old: bad })).error, "bad_request", JSON.stringify(bad));
  assert.deepEqual([await left(), (await box(env, "read", { ...old, since: 0 })).parts, (await box(env, "read", { ...me, since: 0 })).error], [1, { lists: "A", surveys: "B" }, "no_box"]);
  assert.deepEqual(await box(env, "create", { ...me, by: by(), parts, old }), { status: 201, ok: true, rev: 1, size: 4 });
  assert.deepEqual((await box(env, "read", { ...me, since: 0 })).parts, parts);
  assert.equal(await count(env, "SELECT COUNT(*) AS c FROM box_parts"), 2, "nothing of the old one is left");
  for (const [a, more] of [["read", { since: 0 }], ["write", { seen: 1, by: by(), parts: { lists: "B" } }]]) assert.deepEqual(await box(env, a, { ...old, ...more }), { status: 410, ok: false, error: "gone", why: "renewed" }, a);
  // Another device that was about to do the same is told so, and makes no place
  const late = await place();
  assert.deepEqual(await box(env, "create", { ...late, by: by(), parts, old }), { status: 410, ok: false, error: "gone", why: "renewed" });
  assert.equal((await box(env, "read", { ...late, since: 0 })).error, "no_box");
  // One that is not there any more (nobody has used it for two years) does not matter
  assert.equal((await box(env, "create", { ...late, by: by(), parts, old: await place() })).ok, true);
  // Both at the same moment: one of them
  const both = [await place(), await place()], got = await Promise.all(both.map(p => box(env, "create", { ...p, by: by(), parts, old: me })));
  assert.deepEqual(got.map(r => r.ok ? "made" : r.error + " " + r.why).sort(), ["gone renewed", "made"]);
  assert.equal(await left(), 2);
  assert.deepEqual((await Promise.all(both.map(p => box(env, "read", { ...p, since: 0 })))).map(r => r.ok ? r.parts.lists : r.error).sort(), ["NEW", "no_box"]);
  // It takes the room of the old one, also when there is no other room left
  const full = await makeEnv({ BOX_ALL_MAX: "70000" }), a = await place(), b = await place();
  await box(full, "create", { ...a, by: by(), parts: { lists: "x".repeat(60_000) } });
  assert.equal((await box(full, "create", { ...b, by: by(), parts: { lists: "x".repeat(60_000) } })).error, "full");
  assert.equal((await box(full, "create", { ...b, by: by(), parts: { lists: "x".repeat(60_000) }, old: a })).ok, true);
  assert.equal(await count(full, "SELECT SUM(room) AS c FROM boxes"), 65_536);
});

test("after two years without use a place is deleted; reading counts as use, and is noted once a day", async () => {
  const env = await makeEnv(), used = await place(), left = await place(), gone = await place();
  for (const p of [used, left, gone]) await box(env, "create", { ...p, by: by(), parts: { lists: "A" } });
  await box(env, "delete", gone);
  const at = () => env.DB.prepare("SELECT used_at AS c FROM boxes WHERE id = ?").bind(used.id).first("c"), t0 = await at();
  travel(DAY / 2);
  await box(env, "read", { ...used, since: 1 });
  assert.equal(await at(), t0);
  travel(400 * DAY);
  await box(env, "read", { ...used, since: 1 });
  assert.ok(await at() > t0 + 400 * DAY);
  assert.equal((await cleanup(env, Date.now())).boxes, 0);
  travel(330 * DAY);
  assert.equal((await cleanup(env, Date.now())).boxes, 2);
  assert.deepEqual([await count(env, "SELECT COUNT(*) AS c FROM boxes"), await count(env, "SELECT COUNT(*) AS c FROM box_parts")], [1, 1]);
  assert.equal((await box(env, "read", { ...used, since: 0 })).parts.lists, "A");
  assert.equal((await box(env, "read", { ...left, since: 0 })).error, "no_box");
});

test("limits: size of one place, of all together, new places a minute", async () => {
  const env = await makeEnv({ BOX_MAX: "100000", BOX_ALL_MAX: "140000", BOX_PER_MIN: "3" }), me = await place(), x = k => "x".repeat(k);
  assert.deepEqual(await box(env, "create", { ...me, by: by(), parts: { lists: x(60_000), kept: x(40_001) } }), { status: 413, ok: false, error: "box_full" });
  assert.equal((await box(env, "create", { ...me, by: by(), parts: { lists: x(30_000) } })).ok, true);
  assert.deepEqual(await box(env, "write", { ...me, seen: 1, by: by(), parts: { kept: x(70_001) } }), { status: 413, ok: false, error: "box_full" });
  assert.deepEqual(await box(env, "write", { ...me, seen: 1, by: by(), parts: { kept: x(60_000) } }), { status: 200, ok: true, rev: 2, size: 90_000 });      // room: 98,304
  const two = await place();
  assert.deepEqual(await box(env, "create", { ...two, by: by(), parts: { lists: x(40_000) } }), { status: 507, ok: false, error: "full" });                     // … + 65,536
  assert.equal((await box(env, "create", { ...two, by: by(), parts: { lists: x(30_000) } })).ok, true);
  assert.deepEqual(await box(env, "write", { ...two, seen: 1, by: by(), parts: { lists: x(33_000) } }), { status: 507, ok: false, error: "full" });
  assert.equal((await box(env, "write", { ...me, seen: 2, by: by(), parts: { kept: "x" } })).ok, true);
  assert.deepEqual(await box(env, "write", { ...two, seen: 1, by: by(), parts: { lists: x(33_000) } }), { status: 507, ok: false, error: "full" }, "what was set aside stays so");
  assert.equal((await box(env, "write", { ...me, seen: 3, by: by(), parts: { kept: x(60_000) } })).ok, true, "… and can always be used again");
  await box(env, "delete", me);
  assert.equal((await box(env, "write", { ...two, seen: 1, by: by(), parts: { lists: x(33_000) } })).ok, true);
  assert.equal((await box(env, "create", { ...(await place()), by: by(), parts: { lists: "A" } })).ok, true);
  assert.deepEqual(await box(env, "create", { ...(await place()), by: by(), parts: { lists: "A" } }), { status: 429, ok: false, error: "too_fast" });
  travel(60_001);
  assert.equal((await box(env, "create", { ...(await place()), by: by(), parts: { lists: "A" } })).ok, true);
  const alone = await makeEnv({ BOX_ALL_MAX: "100000" });
  await box(alone, "create", { ...me, by: by(), parts: { lists: "A" } });
  assert.equal((await box(alone, "write", { ...me, seen: 1, by: by(), parts: { lists: x(90_000) } })).ok, true, "its own room is not counted twice");
  const big = await makeEnv(), it = await place();
  assert.equal((await box(big, "create", { ...it, by: by(), parts: { a: x(1_900_000), b: x(1_050_000) } })).ok, true);
  assert.equal((await box(big, "create", { ...(await place()), by: by(), parts: { a: x(1_900_001) } })).error, "box_full");
  assert.equal((await box(big, "create", { ...(await place()), by: by(), parts: { a: x(1_600_000), b: x(1_600_000) } })).error, "too_large");
});

test("places made for nothing do not take the room of those that are in use, and go by themselves", async () => {
  const env = await makeEnv({ BOX_ALL_MAX: "400000", BOX_NEW_MAX: "100000", BOX_PER_MIN: "100" }), x = k => "x".repeat(k);
  const make = async (parts, more = {}) => { const p = await place(); return { p, r: await box(env, "create", { ...p, by: by(), parts, ...more }) }; };
  const { p: used } = await make({ lists: "A" }), { p: gone } = await make({ lists: "A" });
  await box(env, "delete", gone);
  travel(DAY + 1000);
  assert.equal((await box(env, "read", { ...used, since: 0 })).ok, true);              // on another day: it is in use now
  const { p: early } = await make({ lists: "A" });                                     // (32,768 each)
  assert.equal((await make({ lists: x(60_000) })).r.ok, true);
  const said = (await make({ lists: "A" })).r;
  assert.deepEqual(said, { status: 507, ok: false, error: "full" }, "the new ones have taken their room");
  assert.equal((await box(env, "write", { ...early, seen: 1, by: by(), parts: { lists: x(33_000) } })).error, "full");
  // The teacher who uses a code goes on, and may have a new one, which counts as in use from the first moment
  assert.equal((await box(env, "write", { ...used, seen: 1, by: by(), parts: { lists: x(150_000) } })).ok, true);
  const { p: next, r } = await make({ lists: x(200_000) }, { old: used });
  assert.equal(r.ok, true);
  assert.equal((await box(env, "write", { ...next, seen: 1, by: by(), parts: { lists: x(250_000) } })).ok, true);
  assert.equal((await box(env, "write", { ...next, seen: 2, by: by(), parts: { lists: x(290_000) } })).ok, true, "… after a write as well");

  // Whoever comes back on another day is in use too, and gives the room back to the new ones
  travel(DAY + 1000);
  assert.equal((await box(env, "write", { ...early, seen: 1, by: by(), parts: { lists: x(33_000) } })).error, "full", "all together have their limit");
  assert.equal((await box(env, "write", { ...early, seen: 1, by: by(), parts: { lists: "B" } })).ok, true);
  const { p: late, r: fits } = await make({ lists: "A" });
  assert.equal(fits.error, "full", "(all together again)");
  assert.equal((await box(env, "write", { ...next, seen: 3, by: by(), parts: { lists: "small" } })).ok, true);
  await box(env, "delete", next);
  assert.equal((await box(env, "create", { ...late, by: by(), parts: { lists: "A" } })).ok, true);

  // The one that nobody has come back to: it goes after a month, since the new ones take more than half of their room
  const left = () => count(env, "SELECT COUNT(*) AS c FROM boxes WHERE gone_at = 0");
  travel(28 * DAY);
  await cleanup(env, Date.now());
  assert.equal(await left(), 3);
  assert.equal((await box(env, "read", { ...late, since: 0 })).ok, true);
  travel(2 * DAY);
  await cleanup(env, Date.now());
  assert.equal(await left(), 2);
  assert.equal(await count(env, "SELECT COUNT(DISTINCT id) AS c FROM box_parts"), 2);
  assert.equal((await box(env, "read", { ...gone, since: 0 })).error, "gone", "what tells the other devices stays");
  assert.equal((await make({ lists: x(60_000) })).r.ok, true);
});

test("a new place that nobody comes back to stays for two years, as long as the new ones take little room", async () => {
  const env = await makeEnv(), me = await place();
  await box(env, "create", { ...me, by: by(), parts: { lists: "A" } });
  travel(700 * DAY);
  await cleanup(env, Date.now());
  assert.equal((await box(env, "read", { ...me, since: 0 })).ok, true);
});

test("requests of another shape are refused", async () => {
  const env = await makeEnv(), me = await place(), good = { ...me, by: by(), parts: { lists: "A" } };
  for (const bad of [{ id: "short" }, { id: undefined }, { key: "short" }, { key: 5 }, { by: undefined }, { by: "x" }, { parts: undefined }, { parts: {} }, { parts: ["A"] }, { parts: { lists: "" } },
    { parts: { lists: "日本語" } }, { parts: { lists: { a: 1 } } }, { parts: { Lists: "A" } }, { parts: { "__proto__x": "A" } }, { parts: Object.fromEntries("abcdefghi".split("").map(x => [x, "A"])) }]) {
    assert.equal((await box(env, "create", { ...good, ...bad })).error, "bad_request", JSON.stringify(bad));
  }
  await box(env, "create", good);
  for (const bad of [{ seen: "1" }, { seen: -1 }, { seen: 1.5 }, {}]) assert.equal((await box(env, "write", { ...good, ...bad })).error, "bad_request", JSON.stringify(bad));
  assert.equal((await box(env, "read", { ...me, since: null })).error, "bad_request");
  assert.equal((await box(env, "write", { ...good, seen: 1, parts: Object.fromEntries("abcdefgh".split("").map(x => [x, "A"])) })).error, "bad_request", "more than eight parts in the end");
  assert.equal((await box(env, "toString", good)).status, 404);
  assert.equal((await worker.fetch(new Request(`https://api.example.test/v1/box/read`), env)).status, 404);
});

test("a server that has no such tables yet: students' answers are still deleted on time", async () => {
  const env = await makeEnv({}, SCHEMA.slice(0, SCHEMA.indexOf("-- 教員コード")));
  const s = await post(env, "/v1/sessions", { exp: "magnitude", days: 1 });
  await post(env, `/v1/sessions/${s.sid}/submit`, { device: "device-0001", value: "8,12,16,20,14,10,8,22,15,11" });
  travel(2 * DAY);
  assert.deepEqual(await cleanup(env, Date.now()), { submissions: 1, surveys: 0, sessions: 1, boxes: 0 });
  assert.equal((await box(env, "read", { ...(await place()), since: 0 })).status, 500);
});

test("another key for a handout: the old one stops working, answers stay, and asking twice does no harm", async () => {
  const env = await makeEnv(), s = await post(env, "/v1/sessions", { exp: "magnitude" }), at = `/v1/sessions/${s.sid}`, next = "n".repeat(22);
  await post(env, at + "/submit", { device: "device-0001", value: "8,12,16,20,14,10,8,22,15,11" });
  assert.equal((await post(env, at + "/rekey", { key: next, next: "z".repeat(22) })).error, "bad_key");
  for (const bad of [{ key: s.key }, { key: s.key, next: "short" }, { next }]) assert.equal((await post(env, at + "/rekey", bad)).error, "bad_request");
  assert.deepEqual(await post(env, at + "/rekey", { key: s.key, next }), { status: 200, ok: true });
  assert.deepEqual(await post(env, at + "/rekey", { key: s.key, next }), { status: 200, ok: true }, "the reply to the first one got lost");
  assert.equal((await post(env, at + "/results", { key: s.key })).error, "bad_key");
  assert.equal((await post(env, at + "/rekey", { key: s.key, next: "z".repeat(22) })).error, "bad_key");
  assert.equal((await post(env, at + "/results", { key: next })).items.length, 1);
  assert.equal((await post(env, "/v1/sessions/aaaaaaa/rekey", { key: s.key, next })).error, "not_found");
  const two = await Promise.all(["a", "b"].map(x => post(env, at + "/rekey", { key: next, next: x.repeat(22) })));
  assert.equal(two.filter(r => r.ok).length, 1, "two devices at the same moment");
  assert.equal((await post(env, at + "/results", { key: (two[0].ok ? "a" : "b").repeat(22) })).ok, true);
});

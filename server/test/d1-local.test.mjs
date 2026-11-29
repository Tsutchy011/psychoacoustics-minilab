// Checks the local D1 stand-in (tools/d1-local) behaves like D1 where the Worker relies on it.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openD1 } from "../../tools/d1-local/d1.mjs";

const db = await openD1(":memory:");
after(() => db.close());

await db.exec(`
  CREATE TABLE t (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
  CREATE TABLE u (k TEXT PRIMARY KEY) WITHOUT ROWID;
`);

test("run() reports changes; ON CONFLICT DO NOTHING reports 0", async () => {
  const a = await db.prepare("INSERT INTO t (k, v) VALUES (?, ?) ON CONFLICT(k) DO NOTHING").bind("a", 1).run();
  assert.equal(a.success, true);
  assert.equal(a.meta.changes, 1);
  const b = await db.prepare("INSERT INTO t (k, v) VALUES (?, ?) ON CONFLICT(k) DO NOTHING").bind("a", 2).run();
  assert.equal(b.meta.changes, 0);
});

test("first() returns a row, a column, or null", async () => {
  assert.deepEqual(await db.prepare("SELECT k, v FROM t WHERE k = ?").bind("a").first(), { k: "a", v: 1 });
  assert.equal(await db.prepare("SELECT v FROM t WHERE k = ?").bind("a").first("v"), 1);
  assert.equal(await db.prepare("SELECT v FROM t WHERE k = ?").bind("zz").first(), null);
  await assert.rejects(db.prepare("SELECT v FROM t").first("nope"), /D1_COLUMN_NOTFOUND/);
});

test("all() returns results; booleans bind as 1/0; undefined is refused", async () => {
  await db.prepare("INSERT INTO t (k, v) VALUES (?, ?)").bind("b", true).run();
  const r = await db.prepare("SELECT k, v FROM t ORDER BY k").all();
  assert.deepEqual(r.results, [{ k: "a", v: 1 }, { k: "b", v: 1 }]);
  assert.throws(() => db.prepare("SELECT ?").bind(undefined), /D1_TYPE_ERROR/);
});

test("batch() is one transaction: an error undoes the earlier statements", async () => {
  await assert.rejects(db.batch([
    db.prepare("INSERT INTO t (k, v) VALUES (?, ?)").bind("c", 3),
    db.prepare("INSERT INTO t (k, v) VALUES (?, ?)").bind("a", 9),   // duplicate key
  ]), /D1_ERROR/);
  assert.equal(await db.prepare("SELECT COUNT(*) AS c FROM t WHERE k = 'c'").first("c"), 0);
  const ok = await db.batch([
    db.prepare("INSERT INTO t (k, v) VALUES (?, ?)").bind("c", 3),
    db.prepare("UPDATE t SET v = v + 1 WHERE k IN ('a', 'c')"),
  ]);
  assert.deepEqual(ok.map(r => r.meta.changes), [1, 2]);
});

test("non-ASCII text survives the round trip", async () => {
  const s = "第8回　音源定位 🎧 Ünïcode";
  await db.prepare("INSERT INTO u (k) VALUES (?)").bind(s).run();
  assert.equal(await db.prepare("SELECT k FROM u").first("k"), s);
});

test("SQL errors are reported, and the bridge keeps working", async () => {
  await assert.rejects(db.prepare("SELEC 1").all(), /D1_ERROR/);
  assert.equal(await db.prepare("SELECT 41 + 1 AS x").first("x"), 42);
});

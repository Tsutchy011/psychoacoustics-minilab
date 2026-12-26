// Tests for putting together what a page has and what another tab has stored meanwhile (js/join.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { join, weave } from "../../js/join.js";

const copy = v => JSON.parse(JSON.stringify(v));
/** The settings of a results page (js/survey/panel.js). */
const state = () => ({
  v: 1, pubAt: 5, whole: 1,
  q: { q1: { view: "cats", sim: "mid", cats: [{ id: "c1", name: "音", kw: "音" }, { id: "c2", name: "耳", kw: "" }], man: { d1: ["c1", "音が高い"] }, picks: ["高い"], summary: "", show: {}, hide: [] } },
  figs: [{ id: "g1", of: ["q1"], title: "図1", names: {}, hide: [] }, { id: "g2", of: ["q2"], title: "図2", names: {}, hide: [] }],
});
const change = (from, fn) => { const x = copy(from); fn(x); return x; };

test("only one side has changed: it is as there, whichever side that is", () => {
  const was = state(), other = change(was, s => { s.figs.push({ id: "g3", title: "新しい図" }); s.q.q1.cats[0].name = "音色"; delete s.whole; });
  assert.deepEqual(join(was, copy(was), other), other);
  assert.deepEqual(join(was, other, copy(was)), other);
  assert.deepEqual(join(was, other, copy(other)), other);
});

test("the figure and the category from the phone stay when this page saves what it had open", () => {
  const was = state();
  const theirs = change(was, s => { s.figs.push({ id: "g9", title: "電話で作った図" }); s.q.q1.cats.push({ id: "c9", name: "電話で足した分類", kw: "x" }); });
  const mine = change(was, s => { s.pubAt = 123; s.figs[0].title = "回答の内訳"; s.q.q1.cats[1].kw = "耳, 蝸牛"; });
  const out = join(was, mine, theirs);
  assert.deepEqual(out.figs.map(f => f.title), ["回答の内訳", "図2", "電話で作った図"]);
  assert.deepEqual(out.q.q1.cats, [{ id: "c1", name: "音", kw: "音" }, { id: "c2", name: "耳", kw: "耳, 蝸牛" }, { id: "c9", name: "電話で足した分類", kw: "x" }]);
  assert.equal(out.pubAt, 123);
});

test("taken away on one side: gone; changed on the other as well: it stays", () => {
  const was = state(), gone = change(was, s => { s.figs = s.figs.filter(f => f.id !== "g1"); delete s.whole; }), title = change(was, s => { s.figs[0].title = "別の題"; });
  const else_ = change(was, s => { s.pubAt = 9; });
  assert.deepEqual(join(was, else_, gone).figs.map(f => f.id), ["g2"]);
  assert.equal("whole" in join(was, else_, gone), false);
  assert.deepEqual(join(was, gone, else_).figs.map(f => f.id), ["g2"]);
  assert.deepEqual(join(was, title, gone).figs.map(f => f.title), ["別の題", "図2"]);
  assert.deepEqual(join(was, gone, title).figs.map(f => f.title), ["別の題", "図2"]);
});

test("the same field on both sides: as here; an order changed here is kept, with what is new there", () => {
  const was = state(), a = change(was, s => { s.figs[0].title = "ここ"; }), b = change(was, s => { s.figs[0].title = "そこ"; s.figs[0].hide = ["x"]; });
  assert.deepEqual(join(was, a, b).figs[0], { id: "g1", of: ["q1"], title: "ここ", names: {}, hide: ["x"] });
  const turned = change(was, s => { s.figs.reverse(); }), more = change(was, s => { s.figs.splice(1, 0, { id: "g5", title: "間の図" }); });
  assert.deepEqual(join(was, turned, more).figs.map(f => f.id), ["g2", "g1", "g5"]);
  assert.deepEqual(join(was, more, turned).figs.map(f => f.id), ["g2", "g1", "g5"]);
});

test("what a page fills in by itself is no change: what was stored meanwhile counts", () => {
  const was = { v: 1, q: {} }, mine = { v: 1, q: { q1: { view: "list", cats: [], man: {}, picks: [], summary: "", show: {}, hide: [] } } };
  const theirs = { v: 1, q: { q1: { cats: [{ id: "c1", name: "音", kw: "" }], picks: ["高い"], summary: "まとめ" } } };
  const q1 = join(was, mine, theirs).q.q1;
  assert.deepEqual([q1.cats, q1.picks, q1.summary, q1.view], [theirs.q.q1.cats, ["高い"], "まとめ", "list"]);
  assert.deepEqual(join(undefined, mine, theirs).q.q1.cats, theirs.q.q1.cats);
});

test("two orders in one", () => {
  assert.deepEqual(weave(["a", "b", "c"], ["a", "x", "b", "c", "y"]), ["a", "x", "b", "c", "y"]);
  assert.deepEqual(weave([], ["a", "b"]), ["a", "b"]);
  assert.deepEqual(weave(["a"], []), ["a"]);
});

test("many random changes on both sides: nothing is lost that one side has added, and nothing is invented", () => {
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 3000; i++) {
    const was = state();
    const some = (s, side) => {
      for (let k = rnd(4); k > 0; k--) {
        const f = s.figs[rnd(Math.max(1, s.figs.length))], c = s.q.q1.cats;
        [() => s.figs.splice(rnd(s.figs.length + 1), 0, { id: side + i + k, title: side }), () => { if (f) f.title = side + k; }, () => { if (f) s.figs = s.figs.filter(x => x !== f); },
          () => c.push({ id: "k" + side + k, name: side, kw: "" }), () => { if (c[0]) c[0].kw = side; }, () => c.shift(), () => { s.whole = s.whole ? undefined : 1; }, () => { s.q["q" + side] = { cats: [] }; }][rnd(8)]();
      }
      return copy(s);
    };
    const mine = some(copy(was), "m"), theirs = some(copy(was), "t"), out = join(was, mine, theirs);
    for (const list of [s => s.figs, s => s.q.q1.cats]) {
      const ids = s => list(s).map(x => x.id), now = ids(out);
      for (const id of [...ids(mine), ...ids(theirs)]) if (!ids(was).includes(id)) assert.ok(now.includes(id), `added: ${id}`);
      for (const id of now) assert.ok(ids(mine).includes(id) || ids(theirs).includes(id), `from nowhere: ${id}`);
      for (const id of ids(was)) if (ids(mine).includes(id) && ids(theirs).includes(id)) assert.ok(now.includes(id), `lost: ${id}`);
      assert.equal(new Set(now).size, now.length);
    }
    assert.deepEqual(join(was, mine, mine), mine);
    assert.deepEqual(join(out, out, out), out);
  }
});

// Tests for joining what the devices of one teacher have (js/sync-merge.js), rule by rule. What random histories do with
// all of it together: sync.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import { PART_NAMES, baseOf, baseWith, contentOf, endOf, hashOf, merge, news, partOf, pick, tidy } from "../../js/sync-merge.js";

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 26, 9, 0), TODAY = Math.floor(NOW / DAY);
const form = (title, n = 1) => cleanForm({ title, items: Array.from({ length: n }, (_, i) => ({ id: "q" + (i + 1), type: "short", title: `${title} ${i + 1}` })) });
const survey = (title, at = NOW - 9 * DAY, n = 1) => ({ title, saved_at: at, form: form(title, n) });
const spot = (subject = "", topic = "", at = 0, more = {}) => ({ subject, topic, at, ...more });
const handout = (key, more = {}) => ({ key, exp: "survey", title: "金3", created_at: NOW - DAY, expires_at: NOW + 20 * DAY, n: 0, ...more });

/** A list with one of everything, as js/sync-store.js makes it. */
const list = () => ({
  "h:abc2345": handout("key-1"),
  "j:subj22": { name: "聴覚心理学", created_at: NOW - 90 * DAY },
  "w:week22": { subject: "subj22", name: "第1回", at: NOW - 80 * DAY }, "w:week33": { subject: "subj22", name: "第2回", at: NOW - 80 * DAY },
  "o:subj22": ["week22", "week33"], "v:order": "new",
  "s:one222": survey("ふりかえり"), "p:f:one222": spot("subj22", "week22", NOW - 9 * DAY),
  "a:plan22": { kind: "pack", exp: "pack", title: "第2回のパック", at: NOW - 8 * DAY, set: { steps: [{ src: "exp", exp: "srm", title: "" }] } }, "p:p:plan22": spot("subj22", "week33", NOW - 8 * DAY),
  "p:s:abc2345": spot("subj22", "week22", NOW - DAY), "l:s:abc2345": "f:one222",
  "t:set222": { name: "リアペ", created_at: NOW - 70 * DAY, updated_at: NOW - 70 * DAY, order: ["tem222", "tem333"] },
  "u:set222/tem222": { name: "1", form: form("感想"), added_at: NOW - 70 * DAY }, "u:set222/tem333": { name: "2", form: form("質問"), added_at: NOW - 69 * DAY },
  "k:abc2345": { sid: "abc2345", exp: "survey", title: "", lang: "ja", days: 30, at: NOW - DAY, form: form("ふりかえり") },
  "c:abc2345/q1": [{ id: "c1", name: "音", kw: "" }],
  "e:abc2345/a1": { title: "条件別", conds: [], note: "" }, "f:abc2345/g1": { title: "図1", of: ["q1"], note: "" },
  "y:abc2345": { an: ["a1"], figs: ["g1"] }, "n:abc2345": { note: "静かな部屋で実施" },
});
const all = (items, gone = {}) => pick({ items, gone }, PART_NAMES);
/** A round of one device. common: what it had in common with the server; null: nothing yet. */
const round = (common, mine, theirs, { gone = {}, was = {}, ...more } = {}) =>
  merge({ base: common && baseOf({ items: common, gone: was }), mine, theirs: all(theirs, gone), now: NOW, named: s => `${s}（Mac の版）`, device: "Mac", ...more });
const with_ = (items, more, ...without) => { const out = { ...items, ...more }; for (const k of without) delete out[k]; return out; };

test("a list in order stays as it is; nothing is sent when nothing has changed", () => {
  const L = list();
  assert.deepEqual(tidy(list()), L);
  const r = round(L, list(), L);
  assert.deepEqual([r.items, r.gone, r.moved, r.twice, r.again], [L, {}, {}, [], false]);
  assert.deepEqual(news(r, baseOf({ items: L, gone: {} })), {});
  // Without a request, too: nothing came, and nothing is missing
  const quiet = merge({ base: baseOf({ items: L, gone: {} }), mine: list(), theirs: {}, now: NOW, over: 0 });
  assert.deepEqual([quiet.items, quiet.again], [L, false]);
  assert.deepEqual([...new Set(Object.keys(L).map(partOf))].sort(), [...PART_NAMES].sort(), "one of every part is in this list");
});

test("changed on one side only: that side counts, whichever it is, and only that part is sent", () => {
  const L = list();
  const changes = {
    "h:abc2345": handout("key-1", { title: "月2" }), "j:subj22": { ...L["j:subj22"], name: "音響学2" }, "w:week22": { ...L["w:week22"], name: "第1回 音の三要素" }, "o:subj22": ["week33", "week22"],
    "v:order": "old", "s:one222": survey("ふりかえり 改", NOW, 3), "p:f:one222": spot("subj22", "week33", NOW), "a:plan22": { ...L["a:plan22"], title: "別の題", at: NOW },
    "t:set222": { ...L["t:set222"], name: "授業後", updated_at: NOW }, "u:set222/tem222": { ...L["u:set222/tem222"], name: "いつもの" }, "k:abc2345": { ...L["k:abc2345"], title: "金3" },
    "c:abc2345/q1": [{ id: "c1", name: "音の高さ", kw: "高い" }], "e:abc2345/a1": { ...L["e:abc2345/a1"], note: "SRM" }, "f:abc2345/g1": { ...L["f:abc2345/g1"], title: "図2" },
    "y:abc2345": { an: ["a1"], figs: ["g1"], whole: 1 }, "n:abc2345": { note: "" },
  };
  for (const [k, v] of Object.entries(changes)) {
    const changed = with_(L, { [k]: v });
    const here = round(L, changed, L), there = round(L, list(), changed);
    assert.deepEqual(here.items, changed, "changed here: " + k);
    assert.deepEqual(there.items, changed, "changed elsewhere: " + k);
    assert.deepEqual([here.twice, there.twice, here.gone, there.gone], [[], [], {}, {}]);
    assert.deepEqual(Object.keys(news(here, baseOf({ items: L, gone: {} }))), [partOf(k)]);
    assert.deepEqual(news(there, baseOf({ items: changed, gone: {} })), {}, "nothing to send back: " + k);
  }
});

test("different things changed on two devices: both changes are there", () => {
  const L = list(), mac = with_(L, { "s:one222": survey("ふりかえり", NOW, 3), "n:abc2345": { note: "Mac で書いた" } }), phone = with_(L, { "j:subj22": { ...L["j:subj22"], name: "音響学2" }, "v:order": "old" });
  assert.deepEqual(round(L, mac, phone).items, with_(L, { "s:one222": mac["s:one222"], "n:abc2345": mac["n:abc2345"], "j:subj22": phone["j:subj22"], "v:order": "old" }));
});

test("the same survey changed on both: both versions stay, the one from here under a new id and with the name of this device", () => {
  const L = list(), mac = with_(L, { "s:one222": survey("Mac で直した", NOW - 1000, 2) }), phone = with_(L, { "s:one222": survey("iPhone で直した", NOW, 3) });
  const { items, twice, moved } = round(L, mac, phone), [k] = twice, id = k.slice(2);
  assert.equal(twice.length, 1);
  assert.notEqual(id, "one222");
  assert.deepEqual(items["s:one222"], phone["s:one222"]);
  assert.deepEqual(items[k], { ...mac["s:one222"], title: "Mac で直した（Mac の版）" });
  assert.deepEqual(items["p:f:" + id], spot("subj22", "week22", NOW - 9 * DAY, { own: 1 }), "next to the first one, and with a name of its own");
  assert.equal(moved["s:one222"], k, "the editor that has it open goes on with its own version");
  // What was handed out before was made from the version both know; what is handed out here now, from this one
  const out = round(L, with_(mac, { "h:def2345": handout("key-2"), "l:s:def2345": "f:one222", "p:s:def2345": spot("subj22", "", NOW) }), phone).items;
  assert.equal(out["l:s:abc2345"], "f:one222");
  assert.match(out["l:s:def2345"], /^f:(?!one222)/);
  // Of the same date, as only the title was changed: another date, so that all devices list them in the same order
  const names = round(L, with_(L, { "s:one222": { ...L["s:one222"], title: "甲" } }), with_(L, { "s:one222": { ...L["s:one222"], title: "乙" } }));
  assert.equal(names.items[names.twice[0]].saved_at, L["s:one222"].saved_at - 1);
  // The same change on both is one
  for (const [a, b] of [[0, 5], [5, 0]]) {
    const saved = at => with_(phone, { "s:one222": { ...phone["s:one222"], saved_at: NOW + at } });
    assert.deepEqual(round(L, saved(a), saved(b)).items["s:one222"], { ...phone["s:one222"], saved_at: NOW + 5 }, "with the later date");
  }
  // …also when only a blank is different, which students never see: the words of a handout that were corrected on one of them
  // come to the other one from the server as well
  const blank = with_(L, { "s:one222": { ...phone["s:one222"], saved_at: NOW + 9, form: { ...phone["s:one222"].form, desc: " ", items: phone["s:one222"].form.items.map(it => ({ ...it, title: it.title + " ", desc: "" })) } } });
  const one = round(L, blank, phone);
  assert.deepEqual([one.items["s:one222"], one.twice], [{ ...phone["s:one222"], saved_at: NOW + 9 }, []]);
  const other = round(L, with_(blank, { "s:one222": { ...blank["s:one222"], title: "別の名前" } }), phone);
  assert.equal(other.twice.length, 1, "with another name it is another version");
});

test("the words of a handout corrected on both devices, one after the other: what students had later counts, in its copy and in its saved survey", () => {
  const L = list(), words = (t, seen) => ({ ...L["k:abc2345"], form: form("ふりかえり " + t), ...(seen ? { seen } : {}) });
  /** What a device has that sent these words to the students: the copy of the handout, and the saved survey it was made from. */
  const applied = (t, seen, at) => with_(L, { "k:abc2345": words(t, seen), "s:one222": { title: "ふりかえり " + t, saved_at: at, form: form("ふりかえり " + t) } });
  const first = applied("一度目", NOW - 5000, NOW - 5000), second = applied("二度目", NOW, NOW - 9000);          // (the clock of the second one is wrong)
  for (const [mine, theirs] of [[first, second], [second, first]]) {
    const { items, twice } = round(L, mine, theirs);
    assert.deepEqual([items["k:abc2345"], twice], [second["k:abc2345"], []]);
    assert.deepEqual(items["s:one222"], { ...second["s:one222"], saved_at: NOW - 5000 });
  }
  // The settings of its results page were changed here meanwhile: they stay, with the words from there
  const an = [{ id: "a9", title: "条件別" }], settings = with_(L, { "k:abc2345": { ...L["k:abc2345"], an } });
  assert.deepEqual(round(L, settings, second).items["k:abc2345"], { ...second["k:abc2345"], an });
  assert.deepEqual(round(L, second, settings).items["k:abc2345"], { ...second["k:abc2345"], an });
  // In a pack the same, step by step
  const pack = (t, seen) => ({ sid: "pack333", exp: "pack", title: "", lang: "ja", days: 30, at: NOW - DAY, pack: { steps: [{ sid: "abc2345", exp: "survey", title: "", form: form(t), ...(seen ? { seen } : {}) }, { sid: "exp3333", exp: "srm", title: "" }], riape: { mode: "none" } } });
  const P = with_(L, { "k:pack333": pack("元") }, "k:abc2345"), late = pack("二度目", NOW);
  for (const [mine, theirs] of [[pack("一度目", NOW - 5000), late], [late, pack("一度目", NOW - 5000)]]) assert.deepEqual(round(P, with_(P, { "k:pack333": mine }), with_(P, { "k:pack333": theirs })).items["k:pack333"], late);
  // Written further here without being sent to anybody: that is a version of its own
  const own = with_(first, { "s:one222": survey("ふりかえり 続き", NOW, 4) });
  assert.equal(round(L, own, second).twice.length, 1);
  assert.deepEqual(round(L, own, second).items["s:one222"], second["s:one222"]);
});

test("a template, a plan, an analysis and a figure changed on both stay twice as well, next to each other", () => {
  const L = list();
  for (const [k, field, order] of [["u:set222/tem222", "name", "t:set222"], ["a:plan22", "title", ""], ["e:abc2345/a1", "title", "y:abc2345"], ["f:abc2345/g1", "title", "y:abc2345"]]) {
    const { items, twice } = round(L, with_(L, { [k]: { ...L[k], [field]: "Mac" } }), with_(L, { [k]: { ...L[k], [field]: "iPhone" } }));
    assert.equal(twice.length, 1, k);
    assert.equal(items[k][field], "iPhone");
    const mine = items[twice[0]], id = twice[0].split(/[:/]/).pop(), first = k.split(/[:/]/).pop();
    if (k[0] === "u") assert.equal(mine.name, "Mac（Mac の版）");
    else if (k[0] === "a") { assert.deepEqual([mine.title, mine.dev], ["Mac", "Mac"], "a plan says which device it is from"); assert.deepEqual(items["p:p:" + id], L["p:p:plan22"]); } else assert.equal(mine.title, "Mac");
    if (order) { const o = items[order].order || items[order][k[0] === "e" ? "an" : "figs"]; assert.equal(o.indexOf(id), o.indexOf(first) + 1); }
  }
});

test("how many have answered: the higher number, whoever has it; no reason to send anything", () => {
  const L = list(), h = more => with_(L, { "h:abc2345": handout("key-1", more) });
  for (const [mine, theirs, want] of [[{ n: 12 }, { n: 7 }, 12], [{ n: 7 }, { n: 12 }, 12], [{ n: 3, title: "月2" }, { n: 9 }, 9], [{ n: 9 }, { n: 3, title: "月2" }, 9]]) assert.equal(round(L, h(mine), h(theirs)).items["h:abc2345"].n, want);
  assert.deepEqual(news(round(L, h({ n: 30 }), L), baseOf({ items: L, gone: {} })), {});
});

test("a date that this browser has lost comes back without a request", () => {
  const L = list(), later = with_(L, { "s:one222": { ...L["s:one222"], saved_at: NOW } });
  const r = merge({ base: baseOf({ items: later, gone: {} }), mine: list(), theirs: {}, now: NOW, over: 0 });
  assert.equal(r.items["s:one222"].saved_at, NOW);
  assert.deepEqual(news(r, baseOf({ items: later, gone: {} })), {});
});

test("anything else changed on both is put together", () => {
  const L = list(), both = (k, l, r) => round(L, with_(L, { [k]: l }), with_(L, { [k]: r })).items[k];
  // A handout: the key renewed last, open as long as either of them knows
  assert.deepEqual(both("h:abc2345", handout("new", { kv: 1, title: "月2" }), handout("key-1", { expires_at: NOW + 40 * DAY, n: 7 })), handout("new", { kv: 1, title: "月2", expires_at: NOW + 40 * DAY, n: 7 }));
  assert.equal(both("h:abc2345", handout("key-1", { closed: 1 }), handout("new", { kv: 1 })).key, "new");
  for (const [a, b] of [[3, 5], [5, 3]]) assert.deepEqual(both("j:subj22", { name: "聴覚心理学 A", created_at: a }, { name: "聴覚心理学 B", created_at: b }), { name: "聴覚心理学 A", created_at: 3 });
  assert.equal(both("w:week22", { ...L["w:week22"], name: "第１回" }, { ...L["w:week22"], name: "第1回 音の三要素" }).name, "第1回 音の三要素", "a week that got a name keeps it");
  assert.deepEqual(both("p:s:abc2345", spot("subj22", "week33", NOW), spot("", "", NOW - 5)), spot("subj22", "week33", NOW), "where it was put last");
  assert.deepEqual(both("n:abc2345", { note: "静かな部屋で実施。イヤホン" }, { note: "静かな部屋で実施。32名" }).note, "静かな部屋で実施。32名\n静かな部屋で実施。イヤホン");
  assert.deepEqual(both("n:abc2345", { note: "静かな部屋で実施。イヤホン" }, { note: "静かな部屋で実施。" }).note, "静かな部屋で実施。イヤホン");
  const cats = both("c:abc2345/q1", [{ id: "c1", name: "音", kw: "音色" }, { id: "cmac22", name: "速さ", kw: "" }], [{ id: "c1", name: "音", kw: "" }, { id: "cphone", name: "話者", kw: "" }]);
  assert.deepEqual(cats, [{ id: "c1", name: "音", kw: "音色" }, { id: "cphone", name: "話者", kw: "" }, { id: "cmac22", name: "速さ", kw: "" }]);
  // Copies: what either of them knows; the sets, by their templates
  const def = id => ({ id, title: id }), k = L["k:abc2345"];
  assert.deepEqual(both("k:abc2345", { ...k, an: [def("a1"), def("a3")] }, { ...k, figs: [def("g1")], an: [def("a1"), def("a2")] }), { ...k, figs: [def("g1")], an: [def("a1"), def("a3"), def("a2")] });
  const tem = (name, at) => ({ name, form: form(name), added_at: at });
  const sets = round(L, with_(L, { "t:set222": { ...L["t:set222"], updated_at: NOW, order: ["mac222", "tem222", "tem333"] }, "u:set222/mac222": tem("Mac", NOW) }),
    with_(L, { "t:set222": { ...L["t:set222"], updated_at: NOW - 5, order: ["tem222", "pho222", "tem333"] }, "u:set222/pho222": tem("iPhone", NOW - 5) })).items;
  assert.deepEqual([sets["t:set222"].order, sets["t:set222"].updated_at], [["mac222", "tem222", "pho222", "tem333"], NOW]);
});

test("the order of the weeks: both orders in one, a new week after the same neighbour; one made elsewhere by its number", () => {
  const L = list(), week = (name, more = {}) => ({ subject: "subj22", name, at: NOW, ...more });
  const mine = with_(L, { "w:mac222": week("まとめ"), "o:subj22": ["week22", "week33", "mac222"] }), theirs = with_(L, { "w:pho222": week("補講"), "o:subj22": ["week22", "pho222", "week33"] });
  assert.deepEqual(round(L, mine, theirs).items["o:subj22"], ["week22", "pho222", "week33", "mac222"]);
  // A week that no order knows stands before the first one with a later number
  const lone = tidy(with_(L, { "w:new222": week("第1回 B"), "w:new333": week("第5回") }));
  assert.deepEqual(lone["o:subj22"], ["week22", "new222", "week33", "new333"]);
});

test("deleted on one side and untouched on the other: deleted on both, with a mark", () => {
  const L = list();
  const cases = [["s:one222", "p:f:one222", "l:s:abc2345"], ["a:plan22", "p:p:plan22"], ["w:week22"], ["u:set222/tem222"], ["t:set222", "u:set222/tem222", "u:set222/tem333"], ["e:abc2345/a1"], ["f:abc2345/g1"], ["h:abc2345", "c:abc2345/q1", "e:abc2345/a1", "f:abc2345/g1", "y:abc2345", "n:abc2345"]];
  for (const keys of cases) {
    const without = tidy(with_(L, {}, ...keys)), here = round(L, without, L), there = round(L, list(), without);
    assert.deepEqual(here.items, without, "deleted here: " + keys[0]);
    assert.deepEqual(there.items, without, "deleted elsewhere: " + keys[0]);
    assert.deepEqual(here.gone[keys[0]].slice(0, 2), [contentOf(hashOf(keys[0], L[keys[0]])).split(".")[0], TODAY], "the mark says which version");
  }
  // Without a request the server is told as well: what is missing here, and has not changed there
  const r = merge({ base: baseOf({ items: L, gone: {} }), mine: with_(L, {}, "s:one222", "p:f:one222"), theirs: {}, now: NOW, over: 0 });
  assert.ok(!("s:one222" in r.items) && r.gone["s:one222"] && !r.again);
  assert.deepEqual(Object.keys(news(r, baseOf({ items: L, gone: {} }))).sort(), ["lists", "surveys"]);
});

test("deleted on one side and changed on the other: it stays; a handout only when it has got a new key", () => {
  const L = list(), newer = { "s:one222": survey("ふりかえり 改", NOW, 2) };
  assert.deepEqual(round(L, tidy(with_(L, {}, "s:one222", "p:f:one222")), with_(L, newer)).items["s:one222"], newer["s:one222"]);
  assert.deepEqual(round(L, with_(L, newer), tidy(with_(L, {}, "s:one222"))).items["s:one222"], newer["s:one222"]);
  // Only its date, or how many have answered: that is no change
  assert.ok(!("s:one222" in round(L, tidy(with_(L, {}, "s:one222")), with_(L, { "s:one222": { ...L["s:one222"], saved_at: NOW } })).items));
  const end = tidy(with_(L, {}, "h:abc2345")), touched = with_(L, { "h:abc2345": handout("key-1", { title: "月2", n: 30, closed: 1, expires_at: NOW + 60 * DAY }) }), renewed = with_(L, { "h:abc2345": handout("key-2", { kv: 1 }) });
  assert.ok(!("h:abc2345" in round(L, end, touched).items), "a handout that was deleted on the server is not in any list");
  assert.ok(!("h:abc2345" in round(L, touched, end).items));
  assert.equal(round(L, end, renewed).items["h:abc2345"].key, "key-2");
});

test("a subject deleted here, while its surveys were changed elsewhere: they stay, without a subject", () => {
  const L = list(), dropped = tidy(with_(L, { "p:f:one222": spot("", "", NOW - 9 * DAY) }, "j:subj22", "w:week22", "w:week33", "o:subj22"));
  const { items } = round(L, dropped, with_(L, { "s:one222": survey("ふりかえり 改", NOW, 2) }));
  assert.ok(!Object.keys(items).some(k => "jwo".includes(k[0])));
  assert.deepEqual([items["s:one222"].form.items.length, items["p:f:one222"].subject, items["p:s:abc2345"].topic], [2, "", ""]);
});

test("marks: a device that was away, or takes part anew, does not bring back what was deleted; a newer version stays", () => {
  const L = list(), without = tidy(with_(L, {}, "s:one222", "p:f:one222")), gone = { "s:one222": [contentOf(hashOf("s:one222", L["s:one222"])), TODAY - 5] };
  assert.ok(!("s:one222" in round(null, list(), without, { gone }).items));
  assert.ok("s:one222" in round(null, with_(L, { "s:one222": survey("ふりかえり", NOW, 5) }), without, { gone }).items);
  // Put back on purpose after the deletion had gone round: this device knew of the deletion
  const back = round(without, list(), without, { gone, was: gone });
  assert.ok("s:one222" in back.items && !("s:one222" in back.gone));
  // Marks are kept for 400 days, and no more than 2000 of them: the latest
  const many = Object.fromEntries(Array.from({ length: 2100 }, (_, i) => ["s:x" + i, ["x", TODAY - (i % 300)]])), kept = round(without, without, without, { gone: many }).gone;
  assert.deepEqual([Object.keys(kept).length, Math.min(...Object.values(kept).map(m => m[1])) >= TODAY - 299], [2000, true]);
  assert.equal(Object.values(many).filter(m => m[1] === TODAY).length, Object.values(kept).filter(m => m[1] === TODAY).length);
  assert.deepEqual(Object.keys(round(without, without, without, { gone: { "s:old222": ["x", TODAY - 401], "s:new222": ["x", TODAY - 399] } }).gone), ["s:new222"]);
});

test("two devices that both have a list already: the same things become one, nothing is lost, everything finds its new id", () => {
  const phone = tidy({
    "j:phsubj": { name: "聴覚 心理学", created_at: NOW - 95 * DAY }, "w:phweek": { subject: "phsubj", name: "第２回 音の大きさ", at: NOW }, "w:phwee3": { subject: "phsubj", name: "第3回", at: NOW }, "o:phsubj": ["phweek", "phwee3"], "v:order": "old",
    "s:same22": { ...survey("ふりかえり"), saved_at: NOW }, "p:f:same22": spot("phsubj", "", 5),
    "s:other2": survey("予習"), "p:f:other2": spot("phsubj", "phweek", 7),
    "a:phplan": { ...list()["a:plan22"], set: { steps: [{ src: "survey", exp: "survey", title: "", fid: "same22", form: form("ふりかえり") }] } }, "p:p:phplan": spot("phsubj", "phweek", 8),
    "h:pho2345": handout("key-9"), "p:s:pho2345": spot("phsubj", "phwee3", 9), "l:s:pho2345": "f:same22",
    "t:phset2": { name: "リアペ", created_at: NOW, updated_at: NOW, order: ["a22222", "tem333"] }, "u:phset2/a22222": { name: "1", form: form("感想"), added_at: NOW }, "u:phset2/tem333": { name: "3", form: form("要望"), added_at: NOW },
  });
  const L = list(), { items, moved, twice } = round(null, phone, L);
  assert.deepEqual(Object.keys(items).filter(k => "jwst".includes(k[0])).sort(), ["j:subj22", "s:one222", "s:other2", "t:set222", "w:phwee3", "w:week22", "w:week33"]);
  assert.deepEqual([twice, items["v:order"]], [[], "new"]);
  assert.deepEqual([moved["j:phsubj"], moved["w:phweek"], moved["s:same22"], moved["t:phset2"], moved["u:phset2/a22222"]], ["j:subj22", "w:week33", "s:one222", "t:set222", "u:set222/tem222"]);
  assert.deepEqual([items["j:subj22"], items["w:week33"].name], [{ name: "聴覚心理学", created_at: NOW - 95 * DAY }, "第２回 音の大きさ"]);
  assert.deepEqual(items["o:subj22"], ["week22", "week33", "phwee3"]);
  assert.deepEqual([items["p:f:other2"].subject, items["p:f:other2"].topic, items["p:s:pho2345"].topic, items["l:s:pho2345"]], ["subj22", "week33", "phwee3", "f:one222"]);
  assert.equal(items["a:phplan"].set.steps[0].fid, "one222", "a plan finds its survey");
  const ids = items["t:set222"].order;
  assert.deepEqual(ids.map(x => items["u:set222/" + x].name).sort(), ["1", "2", "3"], "templates of the same name of the set: the same ones once");
  assert.equal(new Set(ids).size, 3);
  // The same questions in two different subjects are two things
  const two = round(null, tidy({ "j:other2": { name: "音声学", created_at: NOW }, "s:same22": survey("ふりかえり"), "p:f:same22": spot("other2"), "v:order": "new" }), L).items;
  assert.ok("s:same22" in two && "s:one222" in two);
});

test("one subject here and others there: what had no place was in the only subject, and stays there", () => {
  const here = tidy({ "j:only22": { name: "音響学", created_at: NOW }, "v:order": "new", "s:mine22": survey("予習"), "p:f:mine22": spot(), "h:mac2345": handout("k") });
  const { items } = round(null, here, list());
  assert.deepEqual([items["p:f:mine22"].subject, items["p:s:mac2345"].subject], ["only22", "only22"]);
});

test("subjects of the same name that two devices made at the same time become one, with the weeks and materials of both", () => {
  const L = list(), mk = (id, wk, at) => ({ [`j:${id}`]: { name: "音声学", created_at: at }, [`w:${wk}`]: { subject: id, name: "第1回", at }, [`o:${id}`]: [wk], [`s:${id}`]: survey(id), [`p:f:${id}`]: spot(id, wk, at) });
  // The other device does not know of this one yet; a third one brings its own
  const { items, gone, moved } = round(L, with_(L, mk("mac222", "macwk2", NOW - 50)), with_(L, mk("pho222", "phowk2", NOW - 100)));
  assert.deepEqual(Object.keys(items).filter(k => k[0] === "j").sort(), ["j:pho222", "j:subj22"]);
  assert.deepEqual([items["p:f:mac222"].subject, items["p:f:mac222"].topic, items["p:f:pho222"].topic], ["pho222", "phowk2", "phowk2"]);
  assert.equal(moved["j:mac222"], "j:pho222");
  assert.deepEqual(items["o:pho222"], ["phowk2"]);
  assert.deepEqual(gone, {}, "the server has never heard of the other one");
  // One gets the name here that a new one has there: they become one as well, and the mark says into which, for a device that
  // still has the other id. (A place that names only the week finds it, too)
  const B = with_(L, { "j:bbb222": { name: "聴覚実験", created_at: NOW - 60 }, "w:bbbwk2": { subject: "bbb222", name: "第1回", at: NOW - 60 }, "o:bbb222": ["bbbwk2"], "s:bbb222": survey("bbb"), "p:f:bbb222": spot("bbb222"), "p:s:abc2345": spot("", "bbbwk2", NOW) });
  const one = round(B, with_(B, { "j:bbb222": { ...B["j:bbb222"], name: "音声学" } }), with_(B, mk("aaa222", "aaawk2", NOW - 100)));
  assert.deepEqual([one.gone["j:bbb222"][2], one.gone["w:bbbwk2"][2], one.items["p:f:bbb222"].subject], ["aaa222", "aaawk2", "aaa222"]);
  assert.deepEqual([one.items["p:s:abc2345"].subject, one.items["p:s:abc2345"].topic], ["aaa222", "aaawk2"]);
  const later = round(null, tidy(with_(B, { "s:late22": survey("あとから"), "p:f:late22": spot("bbb222") })), one.items, { gone: one.gone });
  assert.equal(later.items["p:f:late22"].subject, "aaa222");
});

test("of two weeks with the same number or name, one; it has the longer name", () => {
  const L = list(), mk = (id, names, at) => Object.assign({ [`j:${id}`]: { name: "音声学", created_at: at }, [`o:${id}`]: names.map((_, i) => id + i) }, ...names.map((name, i) => ({ [`w:${id}${i}`]: { subject: id, name, at } })));
  const { items } = round(L, with_(L, mk("mac22", ["第1回 導入", "まとめ", "第2回"], NOW - 50)), with_(L, mk("pho22", ["第1回", "第2回 母音", "まとめ"], NOW - 100)));
  assert.deepEqual(items["o:pho22"].map(x => items["w:" + x].name), ["第1回 導入", "第2回 母音", "まとめ"]);
  assert.ok(!("o:mac22" in items));
});

test("a handout that was given more time here stays, though it had run out for the others and left their list", () => {
  const L = list(), end = NOW - DAY, had = with_(L, { "h:abc2345": handout("key-1", { expires_at: end }), "n:abc2345": { note: "x" } });
  const longer = with_(had, { "h:abc2345": handout("key-1", { expires_at: NOW + 30 * DAY }) }), there = tidy(with_(L, {}, "h:abc2345"));
  assert.equal(round(had, longer, there).items["h:abc2345"].expires_at, NOW + 30 * DAY);
  assert.deepEqual(round(had, longer, there).items["n:abc2345"], { note: "x" });
  assert.ok(!("h:abc2345" in round(had, had, there).items), "without more time it goes here as well");
  assert.ok(!("h:abc2345" in round(had, longer, there, { gone: { "h:abc2345": [hashOf("h:abc2345", had["h:abc2345"]).split(".")[0], Math.floor(NOW / DAY)] } }).items), "deleted there on purpose: deleted");
});

test("deleted there, and the same made there again: what belonged to the deleted one here does not go to the new one", () => {
  const L = list();
  const { items, moved } = round(L, list(), tidy(with_(L, { "s:copy22": { ...L["s:one222"], saved_at: NOW }, "p:f:copy22": spot("subj22", "", NOW, { own: 1 }) }, "s:one222")));
  assert.deepEqual([Object.keys(items).filter(k => k[0] === "s"), items["l:s:abc2345"], moved], [["s:copy22"], undefined, {}]);
  const sets = round(L, list(), tidy(with_(L, { "t:set333": { ...L["t:set222"], order: ["new222"] }, "u:set333/new222": { name: "新", form: form("新"), added_at: NOW } }, "t:set222", "u:set222/tem222", "u:set222/tem333"))).items;
  assert.deepEqual(Object.keys(sets).filter(k => "tu".includes(k[0])), ["t:set333", "u:set333/new222"]);
  const plans = round(L, list(), tidy(with_(L, { "a:plan33": { ...L["a:plan22"], at: NOW } }, "a:plan22")));
  assert.deepEqual([Object.keys(plans.items).filter(k => k[0] === "a"), plans.moved], [["a:plan33"], {}]);
});

test("two subjects that one device has side by side under almost the same name stay two, on every device", () => {
  const L = list(), two = with_(L, { "j:wide22": { name: "ＡＣＯＵＳＴＩＣＳ", created_at: NOW - 60 }, "j:narrow": { name: "Acoustics", created_at: NOW - 50 } });
  assert.deepEqual(round(L, two, L).items, two);
  assert.deepEqual(round(L, list(), two).items, two);
  assert.deepEqual(round(null, { "v:order": "new" }, two).items, two, "a new device, too");
});

test("a handout that is over leaves every list without a mark; a wrong clock here does not end it", () => {
  const L = list(), old = with_(L, { "h:abc2345": handout("key-1", { expires_at: NOW - 1000 }) });
  const over = round(old, old, old);
  assert.ok(!Object.keys(over.items).some(k => k[0] === "h" || k.startsWith("n:")) && !("h:abc2345" in over.gone));
  assert.ok("k:abc2345" in over.items && "p:s:abc2345" in over.items, "its copy stays, where it was");
  // The clock here is 40 days ahead: this browser does not list it any more, and says nothing about it
  const ahead = tidy(with_(L, {}, "h:abc2345")), theirs = round(L, ahead, L, { clock: NOW + 40 * DAY });
  assert.deepEqual([theirs.items["h:abc2345"], theirs.gone], [L["h:abc2345"], {}]);
  // Nobody has been asked: then nothing is over yet, and what is missing by the clock here is asked for
  const base = baseOf({ items: L, gone: {} }), blind = merge({ base, mine: ahead, theirs: {}, now: NOW + 40 * DAY, clock: NOW + 40 * DAY, over: 0 });
  assert.equal(blind.again, true);
  const late = merge({ base: baseOf({ items: old, gone: {} }), mine: old, theirs: {}, now: NOW, over: 0 });
  assert.ok("h:abc2345" in late.items);
  assert.equal(endOf(hashOf("h:abc2345", L["h:abc2345"])), NOW + 20 * DAY);
});

test("what this browser has lost comes back: it is asked for, and nothing counts as deleted", () => {
  const L = list(), cut = with_(L, {}, "s:one222", "j:subj22", "p:f:one222");
  const r = merge({ base: baseOf({ items: L, gone: {} }), mine: cut, theirs: {}, lost: new Set(["s", "j"]), now: NOW, over: 0 });
  assert.equal(r.again, true);
  assert.deepEqual(round(L, cut, L, { lost: new Set(["s", "j"]) }).items, L);
  // The settings of one results page
  const page = with_(L, {}, "c:abc2345/q1", "e:abc2345/a1", "f:abc2345/g1", "y:abc2345", "n:abc2345");
  assert.deepEqual(round(L, page, L, { lost: new Set(["abc2345", "n:abc2345"]) }).items, L);
  assert.ok(!("n:abc2345" in round(L, page, L).items), "(without that, they were deleted)");
});

test("only some parts came: the rest counts as it was; when that is not enough, everything is asked for", () => {
  const L = list(), base = baseOf({ items: L, gone: {} }), newer = survey("ふりかえり 改", NOW, 2);
  const mine = with_(L, { "n:abc2345": { note: "Mac" } }), r = merge({ base, mine, theirs: pick({ items: with_(L, { "s:one222": newer }), gone: {} }, ["surveys"]), now: NOW });
  assert.deepEqual([r.items, r.again], [with_(L, { "s:one222": newer, "n:abc2345": { note: "Mac" } }), false]);
  assert.deepEqual(Object.keys(news(r, baseWith(base, pick({ items: with_(L, { "s:one222": newer }), gone: {} }, ["surveys"])))), ["lists"]);
  // Deleted here and changed there: it comes back, but nobody has said where it was
  const back = merge({ base, mine: tidy(with_(L, {}, "s:one222")), theirs: pick({ items: with_(L, { "s:one222": newer }), gone: {} }, ["surveys"]), now: NOW });
  assert.equal(back.again, true);
});

test("more copies than there is room for: the oldest go, on all devices alike, and are not missed", () => {
  const copy = i => ({ sid: "abc" + "23456789"[Math.floor(i / 512) % 8] + "23456789"[Math.floor(i / 64) % 8] + "23456789"[Math.floor(i / 8) % 8] + "23456789"[i % 8], exp: "srm", title: "", lang: "ja", days: 30, at: NOW - i * 1000 });
  const some = (from, to) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => copy(from + i)).map(c => ["k:" + c.sid, c]));
  const a = round(null, { "v:order": "new", ...some(0, 400) }, { "v:order": "new", ...some(300, 700) }), n = Object.keys(a.items).filter(k => k[0] === "k").length;
  assert.ok(n >= 400 && n < 700, String(n));
  assert.ok("k:" + copy(0).sid in a.items && !("k:" + copy(699).sid in a.items));
  assert.deepEqual(a.gone, {}, "that is no deletion");
});

test("the hash of an item: any change of the content, not the order of its fields; dates and counts apart", () => {
  const s = survey("題"), h = handout("k");
  assert.equal(hashOf("s:a", { form: s.form, title: s.title, saved_at: s.saved_at }), hashOf("s:a", s));
  assert.notEqual(hashOf("s:a", s), hashOf("s:a", { ...s, title: "題 " }));
  assert.notEqual(hashOf("s:a", s), hashOf("s:a", { ...s, saved_at: 5 }), "a later date is sent");
  assert.equal(contentOf(hashOf("s:a", s)), contentOf(hashOf("s:a", { ...s, saved_at: 5 })));
  assert.equal(hashOf("h:a", h), hashOf("h:a", { ...h, n: 9 }));
  for (const more of [{ key: "x" }, { title: "x" }, { expires_at: 5 }, { closed: 1 }, { kv: 1 }]) assert.notEqual(hashOf("h:a", h), hashOf("h:a", { ...h, ...more }));
  const seen = new Set(Array.from({ length: 5000 }, (_, i) => hashOf("n:a", { note: "回答 " + i })));
  assert.equal(seen.size, 5000);
});

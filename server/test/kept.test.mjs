// Tests for the copies of what was handed out (過去の配布・控え, js/kept.js): what goes into a copy and what does not
// (no teacher key, no answer), a pack with the questions of its steps, corrected wording, the settings of 条件別の集計 and
// of 統計の図, the limits, and the file that carries the copies to another browser. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import { memoryStorage } from "../../survey/saved.js";
import {
  KEPT_KEY, KEPT_FORMAT, KEPT_MAX, KEPT_CHARS, readKept, findKept, keptForm, keepHandout, fixKept, forgetKept, keptFile, readKeptFile, addKept, keepAn, keptAn, keepFigs, keptFigs,
} from "../../js/kept.js";

const AT = Date.UTC(2026, 11, 25, 4, 0);
const FORM = cleanForm({
  title: "第11回 ふりかえり", quiz: { on: true, show: "submit" },
  items: [{ id: "q1", type: "radio", title: "速いテンポの音は、いくつの流れに聞こえましたか。", key: { points: 1, answer: "b", explain: "速いと2つに分かれます。" },
    options: [{ id: "a", label: "1本" }, { id: "b", label: "2本" }] }],
});
const FORM_ID = "1FAIpQLSfXk3vT9mQe2Lr8NpZcYw4HbUoD7aJs6KgVt1RxE5iPq0nM2w";
const PACK = {
  sid: "pack234", exp: "pack", title: "第11回 聴覚心理学", lang: "ja", days: 30, at: AT,
  pack: {
    steps: [{ sid: "k7m3x9p", exp: "survey", title: "第11回 ふりかえり", form: FORM }, { sid: "q4r8tz2", exp: "streaming", title: "" }],
    waits: [{ before: "q4r8tz2", note: "スライドの説明を聞いてください", open: true }],
    riape: { mode: "gform", form: FORM_ID, entries: [{ entry: "1234567890", what: "all" }], includeSurvey: "summary" },
  },
};
const SURVEY = { sid: "k7m3x9p", exp: "survey", title: "第11回", lang: "ja", days: 30, at: AT - 1000, form: FORM };
const raw = s => s.getItem(KEPT_KEY) || "";

test("a copy holds the questions and settings, and neither a teacher key nor anything a student sent", () => {
  const s = memoryStorage();
  assert.deepEqual(readKept(s), []);
  assert.equal(keepHandout({ ...SURVEY, key: "A".repeat(22), items: [{ device: "abcdefgh12", value: "4" }], n: 31 }, s), true);
  assert.deepEqual(readKept(s), [SURVEY]);
  assert.ok(!/AAAAAAAA|abcdefgh12|device|"n"/.test(raw(s)));
  assert.equal(keptForm("k7m3x9p", s).items[0].key.answer, "b", "a quiz keeps its answers: the teacher needs them next year");

  // An experiment: its settings, with a hand-in page only when it is one
  const exp = { sid: "srm2345", exp: "srm", title: "第9回", lang: "ja", days: 14, at: AT };
  assert.equal(keepHandout({ ...exp, link: { mode: "page", url: "https://example.com/riape" } }, s), true);
  assert.deepEqual(findKept("srm2345", s), { ...exp, link: { mode: "page", url: "https://example.com/riape" } });
  assert.equal(keepHandout({ ...exp, sid: "srm2346", link: { mode: "page", url: "javascript:alert(1)" } }, s), true);
  assert.deepEqual(findKept("srm2346", s), { ...exp, sid: "srm2346" });

  // Not a handout: nothing is kept
  assert.equal(keepHandout({ ...exp, sid: "zz" }, s), false);
  assert.equal(keepHandout({ ...SURVEY, sid: "sv23456", form: null }, s), false, "a survey without its questions is of no use");
  assert.equal(readKept(s).length, 3);
  forgetKept("srm2346", s);
  assert.deepEqual(readKept(s).map(e => e.sid), ["srm2345", "k7m3x9p"], "newest first");
});

test("a pack takes in the questions of its steps; its waiting pages are kept closed; what is not known again stays", () => {
  const s = memoryStorage();
  keepHandout(SURVEY, s);
  // The pack is made from a survey handed out before: no questions are given with it
  const bare = { ...PACK, pack: { ...PACK.pack, steps: PACK.pack.steps.map(({ form, ...x }) => x) } };
  assert.equal(keepHandout(bare, s), true);
  assert.deepEqual(readKept(s).map(e => e.sid), ["pack234"], "the survey sits inside the pack now");
  const kept = findKept("pack234", s);
  assert.deepEqual(kept.pack.steps[0].form, FORM);
  assert.deepEqual(kept.pack.waits, [{ before: "q4r8tz2", note: "スライドの説明を聞いてください", open: false }]);
  assert.deepEqual(kept.pack.riape, PACK.pack.riape);
  assert.deepEqual(keptForm("k7m3x9p", s), FORM, "found inside the pack as well");
  assert.equal(findKept("k7m3x9p", s), null);

  // Opened again later, and extended: the day it was handed out and its period stay; the new name comes in
  keepHandout({ ...bare, title: "第11回（改）", at: AT + 9e8, days: 61 }, s);
  const again = findKept("pack234", s);
  assert.deepEqual([again.title, again.at, again.days, again.pack.steps[0].form.title], ["第11回（改）", AT, 30, FORM.title]);
  // The step's own page is opened: it gets no entry of its own
  assert.equal(keepHandout({ ...SURVEY, form: undefined }, s), true);
  assert.equal(readKept(s).length, 1);
});

test("wording corrected after handing out reaches the copy, alone or inside a pack", () => {
  const s = memoryStorage(), better = cleanForm({ ...FORM, title: "第11回 ふりかえり（訂正）" });
  assert.equal(fixKept("k7m3x9p", better, s), false, "no copy to correct");
  keepHandout(SURVEY, s);
  assert.equal(fixKept("k7m3x9p", better, s), true);
  assert.equal(keptForm("k7m3x9p", s).title, "第11回 ふりかえり（訂正）");
  keepHandout(PACK, s);
  assert.equal(fixKept("k7m3x9p", better, s), true);
  assert.equal(findKept("pack234", s).pack.steps[0].form.title, "第11回 ふりかえり（訂正）");
});

test("with the corrected words, the copy keeps when students had them; what is the same is not written again", () => {
  const s = memoryStorage(), better = cleanForm({ ...FORM, title: "訂正" }), best = cleanForm({ ...FORM, title: "再訂正" });
  const step = () => findKept("pack234", s).pack.steps[0];
  keepHandout(SURVEY, s);
  assert.ok(!("seen" in findKept("k7m3x9p", s)), "as it was handed out");
  fixKept("k7m3x9p", better, s, AT + 5000);
  assert.deepEqual(findKept("k7m3x9p", s), { ...SURVEY, form: better, seen: AT + 5000 });
  // Read from the server again, just as it is here: nothing changes, so nothing has to go to the other devices
  const was = raw(s);
  assert.ok(fixKept("k7m3x9p", better, s, AT + 9000) && keepHandout({ ...SURVEY, form: better, seen: AT + 9000 }, s) && keepHandout({ ...SURVEY, form: undefined }, s));
  assert.equal(raw(s), was);
  // Corrected on another device meanwhile: the results page brings it, alone or as a step of a pack
  keepHandout({ ...SURVEY, form: best, seen: AT + 9000 }, s);
  assert.deepEqual([keptForm("k7m3x9p", s).title, findKept("k7m3x9p", s).seen], ["再訂正", AT + 9000]);
  keepHandout({ ...PACK, pack: { ...PACK.pack, steps: PACK.pack.steps.map(({ form, ...x }) => x) } }, s);
  assert.deepEqual([step().form.title, step().seen], ["再訂正", AT + 9000]);
  keepHandout({ ...SURVEY, form: better, seen: AT + 12_000 }, s);
  assert.deepEqual([step().form.title, step().seen], ["訂正", AT + 12_000]);
  // A copy that was not there yet
  const b = memoryStorage();
  keepHandout({ ...SURVEY, seen: AT + 700 }, b);
  assert.equal(findKept("k7m3x9p", b).seen, AT + 700);
  for (const bad of ["x", -3, 0, null, {}]) { const c = memoryStorage(); keepHandout({ ...SURVEY, seen: bad }, c); assert.ok(!("seen" in findKept("k7m3x9p", c))); }
});

test("the settings of 条件別の集計 are kept with the questions, alone, inside a pack and in the file", () => {
  const s = memoryStorage(), def = { id: "a1", of: ["q1"], conds: [{ name: "テンポ", levels: ["速い"], at: { q1: 0 } }], right: { q1: "b" }, x: "c0" };
  assert.equal(keepAn("k7m3x9p", [def], s), false, "no copy to put them in");
  keepHandout(SURVEY, s);
  assert.deepEqual(keptAn(s), [], "none made yet");
  assert.equal(keepAn("k7m3x9p", [{ ...def, note: "今年のクラスでは、2本に聞こえた人が多数でした。" }], s), true);
  assert.deepEqual(findKept("k7m3x9p", s).an, [def], "without the sentences about this year's answers");
  assert.ok(!raw(s).includes("今年のクラス"));
  assert.deepEqual(keptAn(s), [{ sid: "k7m3x9p", at: SURVEY.at, form: FORM, an: [def] }]);

  // The results page is opened again, and the wording corrected: they stay
  keepHandout(SURVEY, s);
  fixKept("k7m3x9p", cleanForm({ ...FORM, title: "訂正" }), s);
  assert.deepEqual(findKept("k7m3x9p", s).an, [def]);
  // The survey becomes a step of a pack, whose page brings the questions, or not
  keepHandout(PACK, s);
  assert.deepEqual(findKept("pack234", s).pack.steps[0].an, [def]);
  keepHandout({ ...PACK, pack: { ...PACK.pack, steps: PACK.pack.steps.map(({ form, ...x }) => x) } }, s);
  assert.deepEqual(findKept("pack234", s).pack.steps[0], { ...PACK.pack.steps[0], an: [def] });
  // Changed on the results page of the step, and all deleted
  assert.equal(keepAn("k7m3x9p", [def, { ...def, id: "a2" }], s), true);
  assert.deepEqual(keptAn(s).map(x => [x.sid, x.at, x.an.length]), [["k7m3x9p", AT, 2]]);
  const b = memoryStorage(), got = readKeptFile(keptFile(readKept(s), AT));
  assert.deepEqual([addKept(got.items, b), got.skipped], [1, 0]);
  assert.deepEqual(keptAn(b), keptAn(s));
  keepAn("k7m3x9p", [], s);
  assert.deepEqual(keptAn(s)[0].an, [], "deleted on purpose: that is kept as well");

  // Nothing but objects, and only so many
  keepAn("k7m3x9p", [null, 3, "x", ["y"], ...Array.from({ length: 70 }, (_, i) => ({ id: "a" + i }))], s);
  assert.equal(keptAn(s)[0].an.length, 60);
  keepAn("k7m3x9p", Array.from({ length: 30 }, () => ({ title: "あ".repeat(5000) })), s);
  assert.equal(keptAn(s)[0].an.length, 23);
  assert.ok(JSON.stringify(keptAn(s)[0].an).length < 121_000);
  assert.equal(keepAn("k7m3x9p", "x", s), false);
});

test("the settings of the figures are kept beside those of 条件別の集計, each by itself, also in the file", () => {
  const s = memoryStorage(), an = { id: "a1", of: ["q1"], conds: [], right: {}, x: "c0" }, fig = { id: "g1", of: ["q1"], by: "", kind: "bar", names: { "q1=a": "1つ" }, title: "聞こえた流れの数" };
  assert.equal(keepFigs("k7m3x9p", [fig], s), false, "no copy to put them in");
  keepHandout(SURVEY, s);
  assert.deepEqual(keptFigs(s), [], "none made yet");
  assert.equal(keepFigs("k7m3x9p", [{ ...fig, note: "今年のクラスでは、2本に聞こえた人が多数でした。" }], s), true);
  assert.deepEqual([findKept("k7m3x9p", s).figs, findKept("k7m3x9p", s).an], [[fig], undefined], "without the sentences about this year's answers, and nothing else touched");
  assert.ok(!raw(s).includes("今年のクラス"));
  keepAn("k7m3x9p", [an], s);
  assert.deepEqual([keptFigs(s), keptAn(s)], [[{ sid: "k7m3x9p", at: SURVEY.at, form: FORM, figs: [fig] }], [{ sid: "k7m3x9p", at: SURVEY.at, form: FORM, an: [an] }]]);

  // Opened again, corrected, and made a step of a pack: both stay
  keepHandout(SURVEY, s);
  fixKept("k7m3x9p", cleanForm({ ...FORM, title: "訂正" }), s);
  keepHandout({ ...PACK, pack: { ...PACK.pack, steps: PACK.pack.steps.map(({ form, ...x }) => x) } }, s);
  assert.deepEqual([findKept("pack234", s).pack.steps[0].figs, findKept("pack234", s).pack.steps[0].an], [[fig], [an]]);
  assert.equal(keepFigs("k7m3x9p", [fig, { ...fig, id: "g2" }], s), true);
  // The file has the format it had before; a browser with an older page reads it, and leaves the figures out
  const text = keptFile(readKept(s), AT), b = memoryStorage(), got = readKeptFile(text);
  assert.deepEqual([JSON.parse(text).format, JSON.parse(text).schemaVersion, addKept(got.items, b), got.skipped], [KEPT_FORMAT, 1, 1, 0]);
  assert.deepEqual([keptFigs(b), keptAn(b)], [keptFigs(s), keptAn(s)]);
  // Deleted on purpose: that is kept as well, and the analyses stay
  keepFigs("k7m3x9p", [], s);
  assert.deepEqual([keptFigs(s)[0].figs, keptAn(s)[0].an], [[], [an]]);
  // Nothing but objects, and only so many
  keepFigs("k7m3x9p", [null, 3, "x", ["y"], ...Array.from({ length: 100 }, (_, i) => ({ id: "g" + i }))], s);
  assert.equal(keptFigs(s)[0].figs.length, 90);
  keepFigs("k7m3x9p", Array.from({ length: 30 }, () => ({ title: "あ".repeat(5000) })), s);
  assert.equal(keptFigs(s)[0].figs.length, 23);
  assert.ok(JSON.stringify(keptFigs(s)[0].figs).length < 121_000);
  assert.equal(keepFigs("k7m3x9p", "x", s), false);
});

test("limits: the oldest copies go first, and storage that is full or blocked breaks nothing", () => {
  const s = memoryStorage(), code = i => "s" + String(100000 + i).replace(/0/g, "x").replace(/1/g, "y");
  for (let i = 0; i < KEPT_MAX + 5; i++) assert.ok(keepHandout({ ...SURVEY, sid: code(i), at: AT + i }, s));
  const items = readKept(s);
  assert.equal(items.length, KEPT_MAX);
  assert.equal(items[0].sid, code(KEPT_MAX + 4));
  assert.equal(findKept(code(0), s), null);

  const big = memoryStorage(), long = n => cleanForm({ ...FORM, desc: "", items: Array.from({ length: 30 }, (_, i) => ({ id: "t" + i, type: "text", title: `${n}-${i}`, desc: "あ".repeat(500) })).concat(FORM.items) });
  for (let i = 0; i < 90; i++) keepHandout({ ...SURVEY, sid: code(i), at: AT + i, form: long(i) }, big);
  assert.ok(raw(big).length <= KEPT_CHARS + 100, `${raw(big).length} characters`);
  assert.equal(readKept(big)[0].sid, code(89), "the newest is there");

  const full = { getItem: () => null, setItem() { throw new Error("QuotaExceededError"); } };
  assert.equal(keepHandout(SURVEY, full), false);
  assert.equal(addKept([SURVEY], full), -1);
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); } };
  assert.deepEqual(readKept(blocked), []);
  assert.equal(keepHandout(SURVEY, blocked), false);
  const odd = memoryStorage();
  odd.setItem(KEPT_KEY, '{"v":1,"items":[null,{"sid":"k7m3x9p"},7]}');
  assert.deepEqual(readKept(odd), []);
});

test("the file with all copies opens in another browser; what is there already is not doubled; other files are refused", () => {
  const a = memoryStorage(), b = memoryStorage();
  keepHandout(PACK, a);
  keepHandout({ sid: "srm2345", exp: "srm", title: "第9回", lang: "ja", days: 14, at: AT - 5 }, a);
  const text = keptFile(readKept(a), AT), file = JSON.parse(text);
  assert.deepEqual([file.format, file.schemaVersion, file.saved_at], [KEPT_FORMAT, 1, "2026-12-25T04:00:00.000Z"]);
  const got = readKeptFile("\ufeff" + text);
  assert.deepEqual([got.items.length, got.skipped], [2, 0]);
  assert.equal(addKept(got.items, b), 2);
  assert.deepEqual(readKept(b), readKept(a));
  assert.equal(addKept(got.items, b), 0);
  assert.equal(addKept([SURVEY], b), 0, "a step of a pack that is there");
  assert.equal(readKept(b).length, 2);

  // Changed by hand: broken questions are not taken over, the rest is
  file.items[0].pack.steps[0].form.items[0].type = "script";
  file.items.push({ ...SURVEY, sid: "sv23456", form: { title: "x", items: [{ type: "??" }] } });
  const odd = readKeptFile(JSON.stringify(file));
  assert.deepEqual([odd.items.length, odd.skipped], [2, 1]);
  assert.ok(!("form" in odd.items[0].pack.steps[0]));
  for (const other of ["", "{", "[]", "null", '{"format":"psychoacoustics-minilab/survey","items":[]}', '{"items":[]}']) assert.equal(readKeptFile(other), null);
});

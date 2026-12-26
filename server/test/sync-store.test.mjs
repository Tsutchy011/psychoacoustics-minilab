// Tests for the way from the stores of a browser to the items that are synced, and back (js/sync-store.js, 教員コード).
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEPT_KEY, keepHandout, readKept } from "../../js/kept.js";
import { ENDED_KEY, LIST_KEY, TWICE_KEY, mySessions } from "../../js/sessions.js";
import { LIB_KEY, MORE_KEY, OLD_KEY, UNFILED, memoryStorage, readLibrary } from "../../survey/saved.js";
import { SETS_KEY, readSets } from "../../survey/sets.js";
import { DRAFT_KEY, WS_KEY, arrange, change, keepSurvey, readWs, rowsOf } from "../../js/workspace.js";
import { NOTE_KEY, PANEL_KEY, collect, onlyHere, prepare, settle } from "../../js/sync-store.js";
import { PART_NAMES, baseOf, hashOf, merge, pick, tidy } from "../../js/sync-merge.js";
import { cleanForm } from "../../js/survey/form.js";
import { figForKeeping } from "../../js/survey/figure.js";
import { markOf } from "../../survey/resume.js";
import { DAY, NOW, SECRET, resultsState, surveyForm, teacherBrowser } from "./fixtures/teacher-browser.mjs";

const json = v => JSON.parse(JSON.stringify(v));
const boxOf = st => ({ get: (k, d) => JSON.parse(st.getItem(k) || "null") ?? d, set: (k, v) => st.setItem(k, JSON.stringify(v)) });
const all = st => Object.fromEntries(Array.from({ length: st.length }, (_, i) => st.key(i)).sort().map(k => [k, st.getItem(k)]));
const slotOf = st => JSON.parse(st.getItem(DRAFT_KEY) || "null");
const itemsOf = (st, now = NOW) => tidy(collect(st, { now }).items);
const hashes = items => baseOf({ items, gone: {} }).items;
/** What the page 授業・マイ教材 shows. */
const page = (st, now = NOW) => {
  const d = { ws: readWs(st), lib: readLibrary(st).lib, sessions: mySessions(boxOf(st), now), kept: readKept(st), draft: slotOf(st) }, rows = rowsOf(d);
  return arrange({ ...d, rows }).map(g => [g.subject && g.subject.name, g.topics.map(t => [t.topic && t.topic.name, t.rows.map(r => [r.key, r.kind, r.state, r.title, r.cls, r.questions, r.steps, r.sid, r.closed, r.pack])])]);
};
/** This browser takes over what the server has, over the network. */
const receive = (st, items, { base = null, now = NOW, ...more } = {}) => {
  assert.equal(prepare(st, { base, now }), true);
  const { items: mine, lost } = collect(st, { base, now });
  const m = merge({ base, mine, lost, theirs: pick({ items: json(items), gone: {} }, PART_NAMES), named: s => s + "（Mac の版）", device: "Mac", now, ...more });
  return { m, r: settle(st, m, { base, now }) };
};

test("everything a teacher has made comes to an empty browser, and both pages show the same", () => {
  const { st } = teacherBrowser(), phone = memoryStorage();
  prepare(st, { now: NOW });
  const items = itemsOf(st), { r } = receive(phone, items);
  assert.equal(r.ok, true);
  assert.deepEqual(hashes(itemsOf(phone)), hashes(items));
  assert.deepEqual(page(phone), page(st));
  assert.deepEqual(readSets(phone), readSets(st));
  assert.deepEqual(readKept(phone), readKept(st));
  const list = s => mySessions(boxOf(s), NOW).sort((a, b) => (a.sid < b.sid ? -1 : 1));
  assert.deepEqual(list(phone), list(st), "with their keys: the phone can open the results");
  assert.equal(phone.getItem(TWICE_KEY), phone.getItem(LIST_KEY));
  assert.deepEqual(json(readLibrary(phone).lib.surveys), json(readLibrary(st).lib.surveys));
  assert.deepEqual(json(readWs(phone)), json(readWs(st)));
  assert.equal(phone.getItem(NOTE_KEY + "sv22222"), st.getItem(NOTE_KEY + "sv22222"));
  // Once more: nothing changes, nothing is written
  const was = all(phone), again = receive(phone, items);
  assert.deepEqual([again.r.keys, all(phone)], [[], was]);
});

test("nothing of the students is among it, and nothing that is not the teacher's; all of that stays where it is", () => {
  const { st, others } = teacherBrowser(), panel = st.getItem(PANEL_KEY + "sv22222");
  assert.equal(panel.split(SECRET).length - 1, 8, "the results page of the fixture has the words of students in eight places");
  prepare(st, { now: NOW });
  const items = itemsOf(st), text = JSON.stringify(items);
  assert.ok(!text.includes(SECRET));
  assert.ok(!text.includes("device-1") && !text.includes("dev-1"), "no names of students' devices");
  for (const own of ["picks", "summary", "man", "show", "view"]) assert.ok(!Object.keys(items).some(k => k[0] === "c" && items[k].some(c => own in c)));
  // The results page as it is on another device: what the teacher made, without the students' part
  const phone = memoryStorage();
  receive(phone, items);
  const there = JSON.parse(phone.getItem(PANEL_KEY + "sv22222")), here = resultsState();
  assert.deepEqual([there.q, there.an, there.whole], [{ q2: { cats: here.q.q2.cats } }, here.an, 1]);
  assert.deepEqual(there.figs.map(({ id, title, note, names, hide, mark }) => ({ id, title, note, names, hide, mark })), [
    { id: "g1", title: "図 1", note: "棒グラフ", names: { "q1=a": "理解できた", q2: "感想" }, hide: ["q1=b"], mark: ["q1=a"] }, { id: "g2", title: "図 2", note: "", names: {}, hide: [], mark: [] }]);
  // It is changed there, and comes back: here, what only this browser has is still in its place
  there.q.q2.cats[0].name = "ラウドネス";
  there.figs[1].title = "図 2（改）";
  there.an.push({ id: "a2", title: "二つめ", of: "q1", by: "", conds: [], note: "" });
  phone.setItem(PANEL_KEY + "sv22222", JSON.stringify(there));
  const base = baseOf({ items, gone: {} }), { r } = receive(st, itemsOf(phone), { base });
  assert.deepEqual([r.ok, r.keys], [true, [PANEL_KEY + "sv22222"]]);
  const now = JSON.parse(st.getItem(PANEL_KEY + "sv22222")), want = resultsState();
  want.q.q2.cats[0].name = "ラウドネス"; want.figs[1].title = "図 2（改）"; want.an.push(there.an[1]);
  assert.deepEqual(now, want);
  for (const [k, v] of Object.entries(others)) assert.equal(st.getItem(k), v, k);
});

test("what was played, and the right answer, go along with a figure: to the other device, back, and into the copy for next year", () => {
  const { st } = teacherBrowser(), key = PANEL_KEY + "sv22222", phone = memoryStorage(), state = JSON.parse(st.getItem(key));
  Object.assign(state.figs[0], { stimulus: { q1: "純音（1000 Hz）\n1秒" }, right: true });
  st.setItem(key, JSON.stringify(state));
  prepare(st, { now: NOW });
  const items = itemsOf(st), of = s => JSON.parse(s.getItem(key)).figs.map(d => [d.stimulus, d.right]);
  receive(phone, items);
  assert.deepEqual(of(phone)[0], [{ q1: "純音（1000 Hz）\n1秒" }, true]);
  // Written anew on the phone
  const there = JSON.parse(phone.getItem(key));
  there.figs[0].stimulus.q1 = "純音（2000 Hz）";
  phone.setItem(key, JSON.stringify(there));
  receive(st, itemsOf(phone), { base: baseOf({ items, gone: {} }) });
  assert.deepEqual(of(st)[0], [{ q1: "純音（2000 Hz）" }, true]);
  // Next year's class starts from the copy: the same sounds
  const form = surveyForm(), kept = figForKeeping(form, { names: {}, hide: [], order: [], where: [], ...JSON.parse(st.getItem(key)).figs[0] });
  assert.deepEqual([kept.stimulus, kept.right, kept.note], [{ q1: "純音（2000 Hz）" }, true, ""]);
});

test("a figure without its questions at hand: nothing that could be a student's word goes out", () => {
  const { st } = teacherBrowser();
  writeWithout(st, "sv22222");
  const text = JSON.stringify(itemsOf(st));
  assert.ok(!text.includes(SECRET) && text.includes("図 2"));
  function writeWithout(s, sid) { const k = JSON.parse(s.getItem(KEPT_KEY)); k.items = k.items.filter(e => e.sid !== sid); s.setItem(KEPT_KEY, JSON.stringify(k)); }
});

test("the first time: every store is there, a survey that is only in the editor is filed, an old library is taken over", () => {
  const st = memoryStorage();
  assert.equal(prepare(st, { now: NOW }), true);
  assert.deepEqual(Object.keys(all(st)).sort(), [KEPT_KEY, LIB_KEY, LIST_KEY, SETS_KEY, WS_KEY].sort());
  assert.deepEqual(Object.keys(itemsOf(st)), ["v:order"]);
  // The survey in the editor: among the saved ones, and the editor goes on with it
  const { st: used, id } = teacherBrowser(), slot = slotOf(used);
  prepare(used, { now: NOW });
  const now = slotOf(used), e = readLibrary(used).lib.surveys.find(x => x.id === now.savedId);
  assert.deepEqual([now.savedId, now.form, now.base], ["d" + slot.created.toString(36), slot.form, JSON.stringify(slot.form)]);
  assert.deepEqual([e.title, e.subject, e.saved_at], ["次回の予告", id.a, slot.at]);
  assert.ok(!page(used).flatMap(g => g[1].flatMap(t => t[1])).some(r => r[0] === "d:"));
  // …in both windows, or after a break, under the same id
  assert.equal(slotOf((() => { const x = teacherBrowser().st; prepare(x, { now: NOW }); return x; })()).savedId, now.savedId);
  // An empty one is no survey
  const blank = memoryStorage();
  blank.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: { v: 1, title: "", items: [] }, savedId: "", base: "", created: NOW, at: NOW }));
  prepare(blank, { now: NOW });
  assert.equal(readLibrary(blank).lib.surveys.length, 0);
  // A list of saved surveys of the first version of this site
  const old = memoryStorage();
  old.setItem(OLD_KEY, JSON.stringify([{ id: "x1", title: "昔の", saved_at: NOW - 100 * DAY, form: surveyForm("昔の") }]));
  prepare(old, { now: NOW });
  const first = itemsOf(old);
  assert.equal(old.getItem(OLD_KEY), null);
  assert.deepEqual(Object.keys(first).filter(k => k[0] === "s").length, 1);
  assert.deepEqual(itemsOf(old), first, "with the same ids when it is read again");
});

test("what was done with single answers on a results page is known to be here only", () => {
  const { st } = teacherBrowser(), key = PANEL_KEY + "sv22222", was = JSON.parse(st.getItem(key));
  const put = change => { const x = json(was); change(x, x.q.q2); st.setItem(key, JSON.stringify(x)); return onlyHere(st); };
  const all = put((x, q) => { q.show = {}; });
  assert.deepEqual(all, [{ sid: "sv22222", what: ["sorted", "picks", "summary", "names"] }]);
  // Students see them: the other devices take them over from there
  assert.deepEqual(put((x, q) => { q.show = { picks: true, summary: true }; }), [{ sid: "sv22222", what: ["sorted", "names"] }]);
  // Nothing of it, and what is shared: names of the categories, analyses, figures with names for the options of a question
  assert.deepEqual(put((x, q) => { Object.assign(q, { man: {}, picks: [], summary: " ", show: {} }); x.figs = [x.figs[0]]; }), []);
  assert.deepEqual(put((x, q) => { Object.assign(q, { cats: [], picks: [], summary: "" }); x.figs = []; }), [], "of categories that are deleted");
  for (const text of ["", "null", "[]", '{"q":3}', '{"q":{"q1":4}}']) { st.setItem(key, text); assert.deepEqual(onlyHere(st), [], text); }
  assert.deepEqual(onlyHere(memoryStorage()), []);
});

test("corrected words of a survey that is handed out wait in the editor, on this device", () => {
  const { st, id } = teacherBrowser(), begun = all(st), out = readLibrary(st).lib.surveys.find(e => e.id === id.two).form, form = json(out);
  form.items[0].title = "よく理解できましたか";
  st.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form, savedId: id.two, base: JSON.stringify(out), out: { sid: "sv22222" }, created: NOW, at: NOW, place: null, prov: [] }));
  prepare(st, { now: NOW });
  const items = itemsOf(st);
  assert.deepEqual(items["s:" + id.two].form, out, "the survey is as it is handed out");
  assert.ok(!JSON.stringify(items).includes("よく理解できましたか"));
  const { r } = receive(st, items, { base: baseOf({ items, gone: {} }) });
  assert.equal(r.ok, true);
  assert.deepEqual(slotOf(st).form, form);
  // …also when the saved survey itself is changed on another device
  const { r: two } = receive(st, { ...items, ["s:" + id.two]: { title: "第12回 ふりかえり", saved_at: NOW, form: surveyForm("第12回 ふりかえり", 5) } }, { base: baseOf({ items, gone: {} }) });
  assert.deepEqual([two.ok, slotOf(st).form, slotOf(st).savedId, readLibrary(st).lib.surveys.find(e => e.id === id.two).form.items.length], [true, form, id.two, 6]);
  // Its words were corrected and applied on another device. Untouched here, the editor has them, and knows that students do;
  // with something corrected here, it stays as it is (the editor puts both together when it opens: survey/edit.js)
  const fixed = json(out), there = { ...items, ["s:" + id.two]: { ...items["s:" + id.two], form: fixed }, "k:sv22222": { ...items["k:sv22222"], form: fixed } };
  fixed.items[0].title = "理解できましたか？（5段階）";
  for (const corrected of [false, true]) {
    const pc = memoryStorage(), was = { sid: "sv22222", at: NOW, mark: markOf(out), copy: false, form: out };
    for (const [k, v] of Object.entries(begun)) pc.setItem(k, v);
    pc.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: corrected ? form : out, savedId: id.two, base: JSON.stringify(out), out: was, created: NOW, at: NOW, place: null, prov: [] }));
    prepare(pc, { now: NOW });
    assert.equal(receive(pc, there, { base: baseOf({ items, gone: {} }) }).r.ok, true);
    assert.deepEqual([slotOf(pc).form, slotOf(pc).out], corrected ? [form, was] : [fixed, { ...was, mark: markOf(fixed), form: fixed }]);
  }
  // The words of a step of a pack, whose survey is not among the saved ones: not filed as a new survey
  const step = readKept(st).find(e => e.sid === "pack333").pack.steps[0].form, words = json(step);
  words.items[0].title = "よく理解できましたか";
  const slot = JSON.stringify({ v: 1, form: words, savedId: "", base: JSON.stringify(step), out: { sid: "stepa33" }, created: NOW, at: NOW, place: null, prov: [] }), n = readLibrary(st).lib.surveys.length;
  st.setItem(DRAFT_KEY, slot);
  prepare(st, { base: baseOf({ items, gone: {} }), now: NOW });
  assert.deepEqual([st.getItem(DRAFT_KEY), readLibrary(st).lib.surveys.length], [slot, n]);
});

test("a store that this browser has lost is no deletion: it comes back", () => {
  const { st } = teacherBrowser();
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} }), was = page(st);
  for (const [key, kinds] of [[LIST_KEY, "h"], [LIB_KEY, "js"], [WS_KEY, "woplav"], [SETS_KEY, "tu"], [KEPT_KEY, "k"]]) {
    const x = memoryStorage();
    for (const [k, v] of Object.entries(all(st))) if (k !== key && !(key === LIST_KEY && k === TWICE_KEY) && !(key === LIB_KEY && k === MORE_KEY)) x.setItem(k, v);
    const { lost } = collect(x, { base, now: NOW });
    for (const c of kinds) assert.ok(!Object.keys(items).some(k => k[0] === c) || lost.has(c), `${key}: ${c}`);
    // Without a request: enough is missing to ask for everything
    prepare(x, { base, now: NOW });
    const c = collect(x, { base, now: NOW });
    assert.equal(merge({ base, mine: c.items, lost: c.lost, theirs: {}, now: NOW, over: 0 }).again, true, key);
    assert.equal(receive(x, items, { base }).r.ok, true, key);
    assert.deepEqual(hashes(itemsOf(x)), hashes(items), key);
    assert.deepEqual(page(x), was, key);
  }
  // One that has begun anew meanwhile: what is new stays, the rest comes back
  const y = memoryStorage();
  for (const [k, v] of Object.entries(all(st))) if (k !== LIB_KEY && k !== DRAFT_KEY) y.setItem(k, v);
  const made = change(d => keepSurvey(d, { form: surveyForm("その後に作成") }, NOW), y).value.entry.id;
  receive(y, items, { base });
  assert.deepEqual(Object.keys(itemsOf(y)).filter(k => k[0] === "s").sort(), [...Object.keys(items).filter(k => k[0] === "s"), "s:" + made].sort());
  // The settings of one results page, and what was written about it
  const z = memoryStorage();
  for (const [k, v] of Object.entries(all(st))) if (!k.endsWith(".sv22222")) z.setItem(k, v);
  receive(z, items, { base });
  assert.deepEqual(hashes(itemsOf(z)), hashes(items));
});

test("a handout is deleted for all only when it was taken off the list on purpose", () => {
  const { st } = teacherBrowser();
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} });
  const list = JSON.parse(st.getItem(LIST_KEY)).filter(s => s.sid !== "exp3333");
  for (const k of [LIST_KEY, TWICE_KEY]) st.setItem(k, JSON.stringify(list));
  const lostOne = memoryStorage(), ended = memoryStorage();
  for (const [k, v] of Object.entries(all(st))) { lostOne.setItem(k, v); ended.setItem(k, v); }
  ended.setItem(ENDED_KEY, JSON.stringify(["exp3333"]));
  assert.ok("h:exp3333" in receive(lostOne, items, { base }).m.items);
  const { m, r } = receive(ended, items, { base });
  assert.ok(!("h:exp3333" in m.items) && m.gone["h:exp3333"]);
  assert.equal(r.ok, true);
  // On the other device, the settings of its results page go with it
  const phone = memoryStorage();
  receive(phone, items);
  const without = tidy(Object.fromEntries(Object.entries(items).filter(([k]) => k !== "h:sv22222")));
  receive(phone, without, { base });
  assert.deepEqual([phone.getItem(PANEL_KEY + "sv22222"), phone.getItem(NOTE_KEY + "sv22222")], [null, null]);
  assert.ok(page(phone).flatMap(g => g[1].flatMap(t => t[1])).some(x => x[0].startsWith("f:") || x[0] === "s:sv22222"), "its copy is still there");
});

test("no room in this browser: nothing is changed at all", () => {
  const { st, id } = teacherBrowser();
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} }), was = all(st);
  const more = { ...items, "s:big222": { title: "大きい", saved_at: NOW, form: surveyForm("大きい", 40) }, "p:f:big222": { subject: id.a, topic: "", at: NOW }, "n:sv22222": { note: "短い" } };
  // It takes what is there now, and not a character more
  let writes = 0;
  const size = s => Object.values(all(s)).reduce((n, v) => n + v.length, 0), room = size(st) + 200;
  const full = { ...st, get length() { return st.length; }, setItem(k, v) { writes++; if (size(st) - (st.getItem(k) || "").length + v.length > room) throw new Error("QuotaExceededError"); st.setItem(k, v); } };
  const c = collect(full, { base, now: NOW }), m = merge({ base, mine: c.items, lost: c.lost, theirs: pick({ items: json(more), gone: {} }, PART_NAMES), now: NOW });
  assert.deepEqual(settle(full, m, { base, now: NOW }), { ok: false, code: "storage" });
  assert.ok(writes > 1, "it had begun");
  assert.deepEqual(all(st), was);
  // …nor when the browser refuses from the start
  const none = { ...st, get length() { return st.length; }, setItem() { throw new Error("SecurityError"); } };
  assert.equal(prepare({ ...memoryStorage(), setItem() { throw new Error("SecurityError"); } }, { now: NOW }), false);
  assert.equal(settle(none, m, { base, now: NOW }).code, "storage");
  assert.deepEqual(all(st), was);
  // No room for the survey that is only in the editor
  const { st: x } = teacherBrowser(), n = x.getItem(LIB_KEY).length + 100;
  assert.equal(prepare({ ...x, get length() { return x.length; }, setItem(k, v) { if (k === LIB_KEY && v.length > n) throw new Error("QuotaExceededError"); x.setItem(k, v); } }, { now: NOW }), false);
});

test("another tab has written meanwhile: nothing is written over it", () => {
  const { st } = teacherBrowser();
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} });
  const m = merge({ base, mine: items, theirs: pick({ items: { ...json(items), "n:sv22222": { note: "iPhone" } }, gone: {} }, PART_NAMES), now: NOW });
  let reads = 0;
  const tab = { ...st, get length() { return st.length; }, getItem: k => { if (k === NOTE_KEY + "sv22222" && ++reads === 2) st.setItem(k, '{"note":"別のタブ"}'); return st.getItem(k); } };
  assert.equal(settle(tab, m, { base, now: NOW }).code, "busy");
  assert.equal(st.getItem(NOTE_KEY + "sv22222"), '{"note":"別のタブ"}');
  // …or has made a new store
  st.setItem(NOTE_KEY + "sv22222", '{"note":"静かな部屋で、各自のイヤホンを使用した。"}');
  let first = true;
  const other = { ...st, get length() { return st.length; }, getItem: k => { const v = st.getItem(k); if (first && k === NOTE_KEY + "sv22222") { first = false; st.setItem(NOTE_KEY + "exp3333", '{"note":"新しい"}'); } return v; } };
  assert.equal(settle(other, m, { base, now: NOW }).code, "busy");
  assert.equal(st.getItem(NOTE_KEY + "exp3333"), '{"note":"新しい"}');
});

test("items that do not fit into the stores as they are: a mistake, and nothing is written", () => {
  const { st } = teacherBrowser();
  prepare(st, { now: NOW });
  const items = itemsOf(st), was = all(st);
  const r = settle(st, { items: { ...json(items), "t:setone": { ...items["t:setone"], name: "長".repeat(200) }, "s:bad222": { title: "x", saved_at: NOW, form: null } } }, { now: NOW });
  assert.deepEqual([r.ok, r.code], [false, "differs"]);
  assert.ok(r.keys.includes("t:setone") && r.keys.includes("s:bad222"));
  assert.deepEqual(all(st), was);
});

test("the survey in the editor follows its saved one, but never loses what is typed there", () => {
  const start = () => {
    const { st, id } = teacherBrowser();
    prepare(st, { now: NOW });
    const e = readLibrary(st).lib.surveys.find(x => x.id === id.three);
    st.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: e.form, savedId: e.id, base: JSON.stringify(e.form), out: null, created: NOW, at: NOW, place: { subject: id.b, topic: id.week }, prov: [{ id: "q1" }] }));
    const items = itemsOf(st);
    return { st, id, e, key: "s:" + e.id, items, base: baseOf({ items, gone: {} }) };
  };
  const newer = surveyForm("予習 iPhone", 3), typed = surveyForm("予習 入力中", 2), type = st => st.setItem(DRAFT_KEY, JSON.stringify({ ...slotOf(st), form: typed, at: NOW + 10 }));
  { // changed elsewhere, untouched here: the editor shows the new one
    const { st, key, items, base } = start();
    receive(st, { ...items, [key]: { title: "予習", saved_at: NOW + 5, form: newer } }, { base });
    assert.deepEqual([slotOf(st).form, slotOf(st).base, slotOf(st).prov], [newer, JSON.stringify(newer), []]);
  }
  { // typed here, untouched elsewhere: it is sent as it is in the editor, and the saved one here stays for 元に戻す
    const { st, id, e, key, items, base } = start();
    type(st);
    const { m, r } = receive(st, { ...items, "s:other2": { title: "ほかの", saved_at: NOW, form: surveyForm("ほかの") } }, { base });
    assert.deepEqual([r.ok, m.items[key].form, m.items[key].saved_at], [true, typed, NOW + 10]);
    assert.ok(readLibrary(st).lib.surveys.some(x => x.id === "other2"));
    assert.deepEqual([slotOf(st).form, slotOf(st).base], [typed, JSON.stringify(e.form)]);
    assert.deepEqual(json(readLibrary(st).lib.surveys.find(x => x.id === id.three).form), json(e.form));
  }
  { // the same as in the editor, saved later elsewhere: the later date, in the editor as well
    const { st, key, items, base } = start();
    type(st);
    const { m, r } = receive(st, { ...items, [key]: { title: "予習 入力中", saved_at: NOW + 500, form: typed } }, { base });
    assert.deepEqual([r.ok, m.twice, slotOf(st).at], [true, [], NOW + 500]);
  }
  { // typed here and changed elsewhere: two surveys, and the editor goes on with its own
    const { st, key, items, base } = start();
    type(st);
    const { m } = receive(st, { ...items, [key]: { title: "予習", saved_at: NOW + 5, form: newer } }, { base });
    const slot = slotOf(st);
    assert.equal(m.twice.length, 1);
    assert.deepEqual([slot.form, "s:" + slot.savedId], [typed, m.twice[0]]);
    assert.deepEqual(m.items[key].form, newer);
  }
  { // deleted elsewhere: with it goes what is in the editor, when nothing was typed; else it stays
    const { st, key, items, base } = start(), rest = tidy(Object.fromEntries(Object.entries(items).filter(([k]) => k !== key)));
    receive(st, rest, { base });
    assert.equal(slotOf(st), null);
    const two = start();
    type(two.st);
    const { m } = receive(two.st, tidy(Object.fromEntries(Object.entries(two.items).filter(([k]) => k !== two.key))), { base: two.base });
    assert.deepEqual([m.items[two.key].form, slotOf(two.st).form], [typed, typed]);
  }
  { // handed out elsewhere: the editor knows it, when students have what is in the editor
    const out = ["hand333", "hand444"], form = cleanForm(readLibrary(start().st).lib.surveys.find(x => x.title === "予習").form);
    const more = (items, key, sid, f) => ({ ...items, ["h:" + sid]: { ...items["h:sv22222"], created_at: NOW - 5, title: "予習" }, ["k:" + sid]: { ...items["k:sv22222"], sid, title: "予習", form: f },
      ["p:s:" + sid]: items["p:f:" + key.slice(2)], ["l:s:" + sid]: "f:" + key.slice(2) });
    const { st, key, items, base } = start();
    receive(st, more(items, key, out[0], form), { base });
    assert.deepEqual(slotOf(st).out, { sid: out[0], at: NOW - 5, mark: markOf(form), copy: false, form });
    receive(st, more(itemsOf(st), key, out[1], form), { base: baseOf({ items: itemsOf(st), gone: {} }) });
    assert.equal(slotOf(st).out.sid, out[0], "it is out already: a second one changes nothing");
    const two = start();
    type(two.st);
    receive(two.st, more(two.items, two.key, out[0], form), { base: two.base });
    assert.equal(slotOf(two.st).out, null, "changed since: that is not what students have");
  }
  { // the library was lost and comes back, while something was typed: that is another survey now
    const { st, id, key, items, base } = start();
    type(st);
    st.removeItem(LIB_KEY); st.removeItem(MORE_KEY);
    receive(st, items, { base });
    const slot = slotOf(st);
    assert.deepEqual([slot.form, slot.savedId], [typed, ""]);
    assert.deepEqual(json(itemsOf(st)[key].form), json(items[key].form));
    prepare(st, { base, now: NOW });
    assert.equal(readLibrary(st).lib.surveys.filter(x => x.id !== id.three && x.title === "予習 入力中").length, 1);
  }
});

test("joined with a list that knows the same subjects under other ids, everything here finds its new place", () => {
  const { st: mac, id } = teacherBrowser(), { st: phone, id: there } = teacherBrowser();
  prepare(mac, { now: NOW }); prepare(phone, { now: NOW });
  const e = readLibrary(mac).lib.surveys.find(x => x.id === id.three);
  mac.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: e.form, savedId: e.id, base: JSON.stringify(e.form), created: NOW, at: NOW, place: { subject: id.b, topic: id.week }, prov: [] }));
  change(({ lib }) => { lib.current = id.b; }, mac);
  const { r, m } = receive(mac, itemsOf(phone));
  assert.deepEqual([r.ok, m.twice], [true, []]);
  assert.deepEqual(page(mac), page(phone), "two browsers with the same things: each of them once");
  assert.deepEqual([slotOf(mac).savedId, slotOf(mac).place], [there.three, { subject: there.b, topic: there.week }]);
  assert.equal(readLibrary(mac).lib.current, there.b, "the subject that was chosen last");
});

test("two devices with other categories under the same id: both stay, and the answers here stay in theirs", () => {
  const { st } = teacherBrowser(), { st: other } = teacherBrowser();
  prepare(st, { now: NOW }); prepare(other, { now: NOW });
  const s = resultsState();
  s.q.q2.cats[0].name = "静けさ";
  s.q.q2.man = {};
  other.setItem(PANEL_KEY + "sv22222", JSON.stringify(s));
  receive(st, itemsOf(other));
  const q = JSON.parse(st.getItem(PANEL_KEY + "sv22222")).q.q2;
  assert.deepEqual(q.cats.map(c => c.name), ["静けさ", "その他", "音の大きさ"]);
  assert.equal(q.man["device-1"][0], q.cats[2].id);
  assert.notEqual(q.cats[2].id, "c1a2b3");
});

test("the saved surveys keep the order they have here; one from elsewhere stands where its date puts it", () => {
  const { st, id } = teacherBrowser(), titles = () => readLibrary(st).lib.surveys.map(e => e.title);
  change(d => keepSurvey(d, { id: id.one, form: surveyForm("第11回 ふりかえり", 3) }, NOW), st);         // (saved again: it stays where it is)
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} });
  assert.deepEqual(titles(), ["次回の予告", "予習", "第12回 ふりかえり", "第11回 ふりかえり"]);
  receive(st, { ...items, "s:other2": { title: "ほかの端末で", saved_at: NOW - 4 * DAY, form: surveyForm("ほかの端末で") } }, { base });
  assert.deepEqual(titles(), ["次回の予告", "予習", "ほかの端末で", "第12回 ふりかえり", "第11回 ふりかえり"]);
});

test("subjects stand in the same order on every device: the older one first", () => {
  const { st } = teacherBrowser(), lib = JSON.parse(st.getItem(LIB_KEY));
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} });
  st.setItem(LIB_KEY, JSON.stringify({ ...JSON.parse(st.getItem(LIB_KEY)), subjects: [...lib.subjects].reverse() }));
  receive(st, items, { base });
  assert.deepEqual(readLibrary(st).lib.subjects.map(s => s.name), ["聴覚心理学", "音響学"]);
});

test("surveys without a subject have a place of their own, which is no subject for the others", () => {
  const st = memoryStorage(), phone = memoryStorage();
  prepare(st, { now: NOW });
  change(d => keepSurvey(d, { form: surveyForm("科目なし") }, NOW), st);
  const items = itemsOf(st);
  assert.ok(!Object.keys(items).some(k => k[0] === "j"));
  receive(phone, items);
  assert.deepEqual([readLibrary(phone).lib.subjects.map(s => s.id), page(phone)], [[UNFILED], page(st)]);
});

test("what is still stored here of a handout that comes back to the list: never lost, and never older than what the list says", () => {
  const { st } = teacherBrowser(), sid = "sv22222", note = s => JSON.parse(s.getItem(NOTE_KEY + sid) || "null")?.note, cats = s => JSON.parse(s.getItem(PANEL_KEY + sid)).q;
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} }), qid = Object.keys(items).find(k => k.startsWith(`c:${sid}/`)).split("/")[1];
  // The list is lost, and the code as well (no base): the note that nobody else has comes with it
  const lostList = memoryStorage();
  for (const [k, v] of Object.entries(all(st))) if (k !== LIST_KEY && k !== TWICE_KEY) lostList.setItem(k, v);
  lostList.setItem(NOTE_KEY + sid, JSON.stringify({ note: "後ろの席は聞こえにくい" }));
  const other = { ...json(items), ["n:" + sid]: { note: "静かな部屋で実施" } };
  assert.equal(receive(lostList, other).r.ok, true);
  assert.equal(note(lostList), "静かな部屋で実施\n後ろの席は聞こえにくい");
  // Nothing about it from the others: just as well
  const alone = memoryStorage();
  alone.setItem(NOTE_KEY + sid, JSON.stringify({ note: "後ろの席は聞こえにくい" }));
  const bare = tidy(Object.fromEntries(Object.entries(json(items)).filter(([k]) => !("cefyn".includes(k[0]) && k.includes(sid)))));
  assert.equal(receive(alone, bare).r.ok, true);
  assert.equal(note(alone), "後ろの席は聞こえにくい");
  // It was over here for some days, and got more time on another device, where the note and the categories were changed or taken away
  const late = NOW + 40 * DAY, longer = { ...json(items), ["h:" + sid]: { ...items["h:" + sid], expires_at: late + 20 * DAY }, ["n:" + sid]: { note: "後期も同じ部屋" }, [`c:${sid}/${qid}`]: [{ id: "new111", name: "音の高さ", kw: "" }] };
  const less = tidy(Object.fromEntries(Object.entries(longer).filter(([k]) => !("cefyn".includes(k[0]) && k.includes(sid)))));
  const copy = () => { const s = memoryStorage(); for (const [k, v] of Object.entries(all(st))) s.setItem(k, v); return s; };
  const one = copy(), two = copy(), three = copy(), man = cats(st)[qid].man;
  assert.ok(Object.keys(man).length, "answers sorted by hand here");
  assert.equal(receive(one, longer, { base, now: late }).r.ok, true);
  assert.deepEqual([note(one), cats(one)[qid].cats, cats(one)[qid].man], ["後期も同じ部屋", [{ id: "new111", name: "音の高さ", kw: "" }], man]);
  assert.equal(receive(two, less, { base, now: late }).r.ok, true);
  assert.deepEqual([two.getItem(NOTE_KEY + sid), itemsOf(two, late)[`c:${sid}/${qid}`], cats(two)[qid].man], [null, undefined, man]);
  // The clock was wrong here meanwhile: the base has heard of the new note, the store has not. Neither of them is lost
  const heard = { ...json(items), ["n:" + sid]: { note: "後期も同じ部屋" } };
  for (const k of [LIST_KEY, TWICE_KEY]) three.setItem(k, JSON.stringify(JSON.parse(three.getItem(k)).filter(s => s.sid !== sid)));
  assert.equal(receive(three, heard, { base: baseOf({ items: heard, gone: {} }) }).r.ok, true);
  assert.equal(note(three), "後期も同じ部屋\n" + items["n:" + sid].note);
});

test("a device whose clock is weeks ahead: it lists less, but takes nothing away", () => {
  const { st } = teacherBrowser(), late = NOW + 40 * DAY;
  prepare(st, { now: NOW });
  const items = itemsOf(st), base = baseOf({ items, gone: {} });
  const c = collect(st, { base, now: late }), m = merge({ base, mine: c.items, lost: c.lost, theirs: pick({ items: json(items), gone: {} }, PART_NAMES), now: NOW, clock: late, over: NOW });
  assert.deepEqual([hashes(m.items), m.gone], [hashes(items), {}]);
  assert.equal(settle(st, m, { base, now: late }).ok, true);
  assert.equal(hashOf("h:sv22222", m.items["h:sv22222"]), base.items["h:sv22222"]);
});

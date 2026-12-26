// Tests for the teacher's workspace (授業・マイ教材, js/workspace.js): the four stores of a browser are read and put
// together without a loss and without a change; weeks and places; what is handed out, copied, deleted and undone.
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm } from "../../js/survey/form.js";
import { KEPT_KEY, keepHandout, readKept } from "../../js/kept.js";
import { LIB_KEY, MORE_KEY, UNFILED, addSubject, memoryStorage, putSurvey, readLibrary, surveysIn, writeLibrary } from "../../survey/saved.js";
import { markOf } from "../../survey/resume.js";
import {
  WS_KEY, DRAFT_KEY, TOPICS_MAX, readWs, writeWs, change, weekNo, addTopic, fillTopics, renameTopic, moveTopic, removeTopic, nextNo, topicsOf, removeSubjectOf,
  rowsOf, arrange, search, hasAny, placeRow, guesses, sortIn, putPlan, findPlan, planWith, handedOut, copyRow, removeRow, settle, placeAt, followTitle, linksOf, bucketOf,
} from "../../js/workspace.js";

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 26, 3, 0);
const form = (title, n = 1, quiz = false) => cleanForm({ title, quiz: { on: quiz, show: "teacher" },
  items: Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, type: "radio", title: `質問 ${i + 1}`, options: [{ id: "a", label: "はい" }, { id: "b", label: "いいえ" }], ...(quiz ? { key: { points: 1, answer: "a" } } : {}) })) });
const session = (sid, exp, title, more = {}) => ({ sid, key: "k".repeat(22), exp, title, created_at: NOW - DAY, expires_at: NOW + 29 * DAY, n: 0, ...more });
const RIAPE = { mode: "none", includeSurvey: "summary" };

/** A browser that has been used for a while: two subjects, surveys (one of them handed out, one in the editor), a pack
 *  with two steps, a survey and an experiment handed out now, and copies of older handouts. */
function used() {
  const st = memoryStorage(), { lib } = readLibrary(st);
  const a = addSubject(lib, "聴覚心理学").subject, b = addSubject(lib, "音響学").subject;
  const one = putSurvey(lib, { subject: a.id, title: "第11回 ふりかえり", form: form("第11回 ふりかえり", 2), now: NOW - 9 * DAY }).entry;
  const two = putSurvey(lib, { subject: a.id, title: "第12回 ふりかえり", form: form("第12回 ふりかえり", 3), now: NOW - 5 * DAY }).entry;
  const three = putSurvey(lib, { subject: b.id, title: "予習", form: form("予習", 1), now: NOW - 3 * DAY }).entry;
  writeLibrary(lib, st);
  const old = { lang: "ja", days: 30 };
  keepHandout({ sid: "ayear22", exp: "survey", title: "", ...old, at: NOW - 40 * DAY, form: one.form }, st);
  keepHandout({ sid: "ayear23", exp: "survey", title: "", ...old, at: NOW - 60 * DAY, form: form("授業の感想", 4) }, st);
  keepHandout({ sid: "exp2222", exp: "streaming", title: "第11回", ...old, at: NOW - 40 * DAY }, st);
  keepHandout({ sid: "pack222", exp: "pack", title: "第10回 授業パック", ...old, at: NOW - 45 * DAY,
    pack: { steps: [{ sid: "stepa22", exp: "survey", title: "", form: form("第10回 ふりかえり") }, { sid: "stepb22", exp: "srm", title: "" }], riape: RIAPE } }, st);
  keepHandout({ sid: "sv22222", exp: "survey", title: "聴覚心理学（金3）", ...old, at: NOW - DAY, form: two.form }, st);
  keepHandout({ sid: "pack333", exp: "pack", title: "第13回 授業パック", ...old, at: NOW - DAY,
    pack: { steps: [{ sid: "stepa33", exp: "survey", title: "ふりかえり", form: form("第13回 ふりかえり") }, { sid: "stepb33", exp: "srm", title: "" }], riape: RIAPE } }, st);
  const sessions = [session("pack333", "pack", "第13回 授業パック"), session("stepa33", "survey", "第13回 授業パック", { pack: "pack333" }), session("stepb33", "srm", "第13回 授業パック", { pack: "pack333" }),
    session("sv22222", "survey", "聴覚心理学（金3）"), session("exp3333", "srm", "第9回")];
  const draft = { v: 2, form: form("次回の予告", 2), savedId: "", base: "", at: NOW - 3600_000 };
  st.setItem(DRAFT_KEY, JSON.stringify(draft));
  const read = (now = sessions) => ({ ws: readWs(st), lib: readLibrary(st).lib, sessions: now, kept: readKept(st), draft: JSON.parse(st.getItem(DRAFT_KEY) || "null") });
  return { st, a, b, one, two, three, sessions, read };
}
const by = (rows, key) => rows.find(r => r.keys.includes(key));
const names = list => list.map(g => [g.subject && g.subject.name, g.topics.map(t => [t.topic && t.topic.name, t.rows.map(r => r.title || r.exp)])]);

test("an empty browser: nothing to list, the catalogue comes first", () => {
  const st = memoryStorage(), d = { ws: readWs(st), lib: readLibrary(st).lib, sessions: [], kept: readKept(st), draft: null };
  assert.deepEqual(rowsOf(d), []);
  assert.deepEqual(arrange({ ...d, rows: [] }), []);
  assert.equal(hasAny(d), false);
  assert.equal(st.getItem(WS_KEY), null, "nothing is written by reading");
  assert.equal(hasAny({ ...d, draft: { form: { title: "", items: [{ id: "q1", type: "radio", title: "", options: [] }] } } }), false, "an empty draft is nothing");
  assert.equal(hasAny({ ...d, sessions: [session("exp3333", "srm", "")] }), true);
});

test("what a browser had before is all there, each thing once, and the four stores stay as they were, byte for byte", () => {
  const { st, one, two, three, read } = used(), keys = [LIB_KEY, MORE_KEY, KEPT_KEY, DRAFT_KEY, WS_KEY], was = keys.map(k => st.getItem(k));
  const d = read(), rows = rowsOf(d);
  arrange({ ...d, rows });
  hasAny(d);
  guesses({ ...d, rows });
  assert.deepEqual(keys.map(k => st.getItem(k)), was);
  // every saved survey, live handout, copy and the draft in exactly one row (a pack's steps are in the pack)
  const all = [one, two, three].map(e => "f:" + e.id).concat(["s:pack333", "s:sv22222", "s:exp3333", "s:ayear22", "s:ayear23", "s:exp2222", "s:pack222", "d:"]);
  assert.deepEqual(rows.flatMap(r => r.keys).sort(), all.sort());
  assert.deepEqual(rows.map(r => [r.kind, r.state, r.title || r.exp, r.cls, r.questions, r.steps.length]).sort((x, y) => (x.join() < y.join() ? -1 : 1)), [
    ["exp", "live", "srm", "第9回", 0, 0],
    ["exp", "past", "streaming", "第11回", 0, 0],
    ["pack", "live", "第13回 授業パック", "", 0, 2],
    ["pack", "past", "第10回 授業パック", "", 0, 2],
    ["survey", "draft", "予習", "", 1, 0],
    ["survey", "draft", "次回の予告", "", 2, 0],
    ["survey", "live", "第12回 ふりかえり", "聴覚心理学（金3）", 3, 0],
    ["survey", "past", "授業の感想", "", 4, 0],
    ["survey", "past", "第11回 ふりかえり", "", 2, 0],
  ]);
  // the saved survey and what was made from it are one row; steps are named as on the pack's page
  assert.deepEqual([by(rows, "s:sv22222").fid, by(rows, "s:ayear22").fid], [two.id, one.id]);
  assert.deepEqual(by(rows, "s:pack333").steps, [{ exp: "survey", title: "ふりかえり", sid: "stepa33" }, { exp: "srm", title: "", sid: "stepb33" }]);
  // where they are: a saved survey in its subject, the rest without one, as there are two subjects
  assert.deepEqual(names(arrange({ ...d, rows })), [
    ["聴覚心理学", [[null, ["第12回 ふりかえり", "第11回 ふりかえり"]]]], ["音響学", [[null, ["予習"]]]],
    [null, [[null, ["次回の予告", "第13回 授業パック", "srm", "streaming", "第10回 授業パック", "授業の感想"]]]],
  ]);
});

test("with one subject, everything is in it; without any, nothing is lost either", () => {
  const { st, a, b, read } = used(), { lib } = readLibrary(st);
  removeSubjectOf({ ws: readWs(st), lib }, b.id);
  writeLibrary(lib, st);
  const rows = rowsOf(read());
  assert.ok(rows.every(r => r.subject === a.id && r.topic === ""));
  assert.equal(rows.length, 9);
  removeSubjectOf({ ws: readWs(st), lib }, a.id);
  writeLibrary(lib, st);
  const none = read(), left = rowsOf(none);
  assert.equal(left.length, 9);
  assert.ok(left.every(r => r.subject === ""));
  assert.deepEqual(arrange({ ...none, rows: left }).map(g => g.subject), [null]);
});

test("weeks: numbers in Japanese and English, a new week in its place, first to last at once, renaming, moving, deleting", () => {
  assert.deepEqual(["第12回 音の大きさ", "第１３回", "第 3 回", "Week 4: loudness", "class #7", "第2週", "音の大きさ", "12", "第3章"].map(weekNo), [12, 13, 3, 4, 7, 2, 0, 0, 0]);
  const ws = readWs(memoryStorage());
  assert.equal(nextNo(ws, "s1"), 1);
  const t3 = addTopic(ws, "s1", "第3回"), other = addTopic(ws, "s2", "第1回"), t1 = addTopic(ws, "s1", " 第1回  はじめに "), last = addTopic(ws, "s1", "期末試験");
  assert.deepEqual(topicsOf(ws, "s1").map(t => t.name), ["第1回 はじめに", "第3回", "期末試験"]);
  assert.equal(nextNo(ws, "s1"), 4);
  assert.equal(fillTopics(ws, "s1", 5, n => `第${n}回`), 3);
  assert.deepEqual(topicsOf(ws, "s1").map(t => t.name), ["第1回 はじめに", "第2回", "第3回", "期末試験", "第4回", "第5回"], "a later number goes to the end");
  assert.equal(topicsOf(ws, "s2").length, 1);
  assert.equal(addTopic(ws, "s1", "  "), null);
  assert.ok(renameTopic(ws, t3.id, "第3回 マスキング"));
  assert.equal(renameTopic(ws, t3.id, " "), false);
  assert.ok(moveTopic(ws, last.id, 1));
  assert.equal(moveTopic(ws, t1.id, -1), false);
  assert.deepEqual(topicsOf(ws, "s1").map(t => t.name).slice(3), ["第4回", "期末試験", "第5回"]);
  assert.ok(removeTopic(ws, other.id));
  assert.equal(removeTopic(ws, other.id), false);
  while (addTopic(ws, "s3", "回")) { /* as many as there may be */ }
  assert.equal(ws.topics.length, TOPICS_MAX);
});

test("moving a material: its survey, its handouts and older copies go together; deleting the week or the subject loses nothing", () => {
  const { st, a, b, one, two, read } = used();
  let t;
  const moved = change(d => {
    t = addTopic(d.ws, b.id, "第11回");
    return placeRow(d, by(rowsOf(read()), "f:" + one.id), { subject: b.id, topic: t.id });
  }, st);
  assert.ok(moved.ok);
  let d = read(), row = by(rowsOf(d), "f:" + one.id);
  assert.deepEqual([row.subject, row.topic, row.keys.length], [b.id, t.id, 2]);
  assert.equal(d.lib.surveys.find(e => e.id === one.id).subject, b.id, "the editor lists it in that subject as well");
  // one that is handed out: when its time is over, its copy stays in the same place
  change(x => placeRow(x, by(rowsOf(read()), "s:exp3333"), { subject: b.id, topic: t.id }), st);
  keepHandout({ sid: "exp3333", exp: "srm", title: "第9回", lang: "ja", days: 30, at: NOW - DAY }, st);
  const later = rowsOf(read([]));
  assert.deepEqual([by(later, "s:exp3333").state, by(later, "s:exp3333").topic], ["past", t.id]);
  assert.equal(by(later, "s:sv22222").state, "past");
  assert.equal(by(later, "s:sv22222").fid, two.id);
  // the week goes: 未分類 in its subject
  assert.ok(change(x => removeTopic(x.ws, t.id), st).ok);
  row = by(rowsOf(read()), "f:" + one.id);
  assert.deepEqual([row.subject, row.topic], [b.id, ""]);
  // the subject goes: everything there is without one; its weeks go too
  change(x => { addTopic(x.ws, a.id, "第1回"); addTopic(x.ws, b.id, "第1回"); }, st);
  const n = rowsOf(read()).length;
  assert.ok(change(x => removeSubjectOf(x, b.id), st).ok);
  d = read();
  assert.equal(rowsOf(d).length, n);
  assert.deepEqual(d.ws.topics.map(x => x.subject), [a.id]);
  assert.equal(surveysIn(d.lib, UNFILED).length, 2);
  // out of a subject again
  assert.ok(change(x => placeRow(x, by(rowsOf(read()), "f:" + two.id), {}), st).ok);
  assert.equal(readLibrary(st).lib.surveys.find(e => e.id === two.id).subject, UNFILED);
});

test("the same questions elsewhere, and changed questions, are rows of their own", () => {
  const { st, a, b, two, read } = used();
  // Handed out from this saved survey; the same survey saved once more in another subject is not the one handed out
  change(d => handedOut(d, "sv22222", { from: "f:" + two.id }), st);
  change(d => { putSurvey(d.lib, { subject: b.id, title: "写し", form: two.form, now: NOW }); }, st);
  let rows = rowsOf(read());
  const copy = rows.find(r => r.title === "写し");
  assert.deepEqual([copy.state, copy.keys.length, copy.subject], ["draft", 1, b.id]);
  assert.deepEqual(by(rows, "s:sv22222").keys, ["s:sv22222", "f:" + two.id]);
  // Then changed: the handout, and the survey 「配布後に変更」
  change(d => { putSurvey(d.lib, { id: two.id, form: form("第12回 ふりかえり", 6), now: NOW }); }, st);
  rows = rowsOf(read());
  assert.deepEqual(["s:sv22222", "f:" + two.id].map(k => { const r = by(rows, k); return [r.state, r.questions, r.since, r.subject]; }), [["live", 3, "", a.id], ["draft", 6, "handed", a.id]]);
  // A saved survey that a pack is using
  change(d => { putSurvey(d.lib, { subject: a.id, title: "第13回 ふりかえり", form: form("第13回 ふりかえり"), now: NOW }); putSurvey(d.lib, { subject: a.id, title: "", form: form("第10回 ふりかえり"), now: NOW }); }, st);
  rows = rowsOf(read());
  assert.deepEqual(["第13回 ふりかえり", "第10回 ふりかえり"].map(x => { const r = rows.find(y => y.title === x); return [r.state, r.pack]; }), [["live", "s:pack333"], ["past", "s:pack222"]]);
});

test("a survey that is a step of a pack goes with it: out with its answers, then among the past ones; a draft of a pack knows it", () => {
  const { st, a, sessions, read } = used(), add = (title, f) => { let id = ""; change(d => { id = putSurvey(d.lib, { subject: a.id, title, form: f, now: NOW }).entry.id; }, st); return "f:" + id; };
  const key = add("第13回 ふりかえり", form("第13回 ふりかえり")), id = key.slice(2), now = () => by(rowsOf(read()), key), links = r => { const l = linksOf(r); return [l.edit, l.share, l.results]; };
  // The words of the step can be corrected, the students have the link of the pack, the answers are the step's own
  assert.deepEqual([now().state, now().sid, now().expires_at, now().questions, now().since], ["live", "stepa33", NOW + 29 * DAY, 1, ""]);
  assert.deepEqual(links(now()), ["survey/edit.html#live=stepa33", "share.html#open=pack333&view=qr", "share.html#open=stepa33"]);
  assert.equal(bucketOf(by(rowsOf(read(sessions.map(s => (s.sid === "stepa33" ? { ...s, closed: 1 } : s)))), key)), "past", "closed for answers");
  // The same questions saved once more are a row of their own (deleting one does not take the other)
  const twin = add("第13回 ふりかえり", form("第13回 ふりかえり"));
  assert.deepEqual([key, twin].map(k => by(rowsOf(read()), k).keys), [[key], [twin]]);

  // Its words are being corrected in the editor: the row says so, there is no second one, saved or not
  const draft = st.getItem(DRAFT_KEY), base = JSON.stringify(form("第13回 ふりかえり")), words = JSON.parse(base), out = { sid: "stepa33", at: NOW, mark: markOf(JSON.parse(base)), copy: false };
  words.items[0].title = "質問の文言を直しました";
  const set = d => st.setItem(DRAFT_KEY, JSON.stringify({ base, at: NOW, out, ...d }));
  set({ form: words, savedId: id });
  assert.deepEqual([now().state, now().pending, now().slot, now().title, by(rowsOf(read()), "d:")], ["live", true, true, "第13回 ふりかえり", undefined]);
  set({ form: words, savedId: "" });
  const only = by(rowsOf(read()), "d:");
  assert.deepEqual([only.state, only.sid, only.pack, only.pending, only.since, linksOf(only).edit], ["live", "stepa33", "s:pack333", true, "", "survey/edit.html#live=stepa33"]);
  // With one more question it is another survey, changed since it was handed out
  set({ form: form("第13回 ふりかえり", 2), savedId: "" });
  assert.deepEqual([by(rowsOf(read()), "d:").state, by(rowsOf(read()), "d:").pack, by(rowsOf(read()), "d:").since], ["draft", "", "handed"]);
  st.setItem(DRAFT_KEY, draft);

  // The saved survey can go while the pack is out; the pack keeps its questions
  const r = change(d => removeRow(d, now(), st), st);
  assert.deepEqual([r.ok, now(), by(rowsOf(read()), "s:pack333").steps[0].title], [true, undefined, "ふりかえり"]);
  assert.ok(r.undo());

  // The pack has ended: its survey is among the past ones too, and is handed out from its saved copy
  const later = by(rowsOf(read(sessions.filter(s => s.pack !== "pack333" && s.sid !== "pack333"))), key);
  assert.deepEqual([later.state, later.sid, later.at, later.pack], ["past", "", NOW - DAY, "s:pack333"]);
  assert.deepEqual(links(later), [`survey/edit.html#saved=${id}`, `survey/edit.html#saved=${id}&tab=distribute`, ""]);
  // Only its own answers were deleted: nothing to look at any more
  assert.equal(by(rowsOf(read(sessions.filter(s => s.sid !== "stepa33"))), key).state, "past");

  // In the draft of a pack: a draft, and the pack takes its name as it is now
  const own = add("第14回 ふりかえり", form("第14回 ふりかえり")), step = { src: "survey", exp: "survey", fid: own.slice(2), title: "", form: form("古い名前") };
  let first, second;
  change(d => { first = putPlan(d.ws, { kind: "pack", exp: "pack", title: "一", set: { steps: [step] } }, NOW); second = putPlan(d.ws, { kind: "pack", exp: "pack", title: "二", set: { steps: [step] } }, NOW + 5); }, st);
  assert.deepEqual([by(rowsOf(read()), own).state, by(rowsOf(read()), own).pack], ["draft", "p:" + second.id]);
  assert.deepEqual([planWith(readWs(st), own.slice(2)).id, planWith(readWs(st), ""), planWith(readWs(st), "none")], [second.id, null, null], "of two packs, the one changed last");
  assert.deepEqual(by(rowsOf(read()), "p:" + first.id).steps, [{ exp: "survey", title: "第14回 ふりかえり" }]);
});

test("the same experiment or pack handed out every year is one row", () => {
  const { st, read } = used();
  const e = { exp: "streaming", title: "第11回", lang: "ja", days: 30 }, before = rowsOf(read()).length;
  keepHandout({ ...e, sid: "exp4444", at: NOW - DAY }, st);
  assert.equal(rowsOf(read()).length, before);
  assert.deepEqual(by(rowsOf(read()), "s:exp4444").sid, "exp4444", "the latest one is opened");
  keepHandout({ ...e, sid: "exp5555", at: NOW, title: "第11回（再）" }, st);
  assert.equal(rowsOf(read()).length, before + 1);
  const p = readKept(st).find(x => x.sid === "pack222");
  keepHandout({ ...p, sid: "pack444", at: NOW, pack: { ...p.pack, steps: p.pack.steps.map((s, i) => ({ ...s, sid: `step${i + 4}44` })) } }, st);
  assert.deepEqual(by(rowsOf(read()), "s:pack444").keys, ["s:pack444", "s:pack222"]);
});

test("the survey in the editor: only there, changed since it was saved or handed out", () => {
  const { st, two, read } = used(), set = d => st.setItem(DRAFT_KEY, JSON.stringify(d)), base = JSON.stringify(two.form);
  assert.deepEqual([by(rowsOf(read()), "d:").title, by(rowsOf(read()), "d:").slot], ["次回の予告", true]);
  // Opened from the list, not changed: no row of its own
  set({ form: two.form, savedId: two.id, base, at: NOW });
  let rows = rowsOf(read());
  assert.equal(by(rows, "d:"), undefined);
  assert.deepEqual([by(rows, "f:" + two.id).slot, by(rows, "f:" + two.id).state], [true, "live"]);
  // Changed: the saved survey as it is in the editor
  set({ form: form("第12回 ふりかえり（改）", 5), savedId: two.id, base, at: NOW });
  rows = rowsOf(read());
  assert.deepEqual([by(rows, "f:" + two.id).title, by(rows, "f:" + two.id).questions, by(rows, "f:" + two.id).since, by(rows, "f:" + two.id).state], ["第12回 ふりかえり（改）", 5, "", "draft"]);
  assert.equal(by(rows, "s:sv22222").state, "live");
  assert.equal(by(rows, "d:"), undefined);
  // Only words of what is handed out were corrected, and not applied yet: its own row says so; with one more question it is
  // another survey, which needs a new QR code
  const out = { sid: "sv22222", at: NOW, mark: markOf(two.form), copy: false }, words = JSON.parse(base);
  words.items[0].title = "質問の文言を直しました";
  set({ form: words, savedId: two.id, base, at: NOW, out });
  rows = rowsOf(read());
  assert.deepEqual([by(rows, "s:sv22222").pending, by(rows, "s:sv22222").keys.includes("f:" + two.id), rows.filter(r => r.fid === two.id).length], [true, true, 1]);
  // The words were corrected on another device, and the copy here knows it; what is in the editor is from before, untouched
  set({ form: two.form, savedId: two.id, base, at: NOW, out: { ...out, form: words } });
  assert.equal(by(rowsOf(read()), "s:sv22222").pending, true, "corrected here: other words than those it started from");
  set({ form: words, savedId: two.id, base: JSON.stringify(words), at: NOW, out: { ...out, form: words } });
  assert.ok(!by(rowsOf(read()), "s:sv22222").pending, "nothing was corrected here");
  set({ form: form("第12回 ふりかえり", 9), savedId: two.id, base, at: NOW, out });
  rows = rowsOf(read());
  assert.deepEqual([by(rows, "s:sv22222").pending, by(rows, "f:" + two.id).state, by(rows, "f:" + two.id).questions], [false, "draft", 9]);
  // Handed out from the editor without saving: the handout only
  set({ form: form("直接"), savedId: "", base: "", at: NOW, out: { sid: "x", at: NOW, mark: markOf(form("直接")), copy: false } });
  assert.equal(by(rowsOf(read()), "d:"), undefined);
});

test("titles with 「第○回」: offered a week, sorted in one go, and back", () => {
  const { st, a, read } = used();
  change(d => { addTopic(d.ws, a.id, "第12回 音の大きさ"); }, st);
  let d = read();
  const g = guesses({ ...d, rows: rowsOf(d) });
  // (a material without a subject goes where that number is; 第9回, 第10回 and 第13回 are in neither subject)
  assert.deepEqual(g.map(x => [x.row.title || x.row.exp, x.no, x.topic && x.topic.name, x.subject]).sort((x, y) => y[1] - x[1]),
    [["第12回 ふりかえり", 12, "第12回 音の大きさ", a.id], ["第11回 ふりかえり", 11, null, a.id], ["streaming", 11, null, a.id]]);
  const was = [WS_KEY, LIB_KEY, KEPT_KEY].map(k => st.getItem(k));
  const r = change(x => sortIn(x, g, { subject: "科目 1", week: n => `第${n}回` }), st);
  assert.deepEqual([r.ok, r.value], [true, 3]);
  d = read();
  assert.deepEqual(names(arrange({ ...d, rows: rowsOf(d) }))[0], ["聴覚心理学", [["第12回 音の大きさ", ["第12回 ふりかえり"]], ["第11回", ["第11回 ふりかえり", "streaming"]]]]);
  assert.equal(guesses({ ...d, rows: rowsOf(d) }).length, 0);
  assert.ok(r.undo());
  assert.deepEqual([WS_KEY, LIB_KEY, KEPT_KEY].map(k => st.getItem(k)), was);

  // A browser with handouts only: a first subject is made for them
  const s2 = memoryStorage(), only = { ws: readWs(s2), lib: readLibrary(s2).lib, sessions: [session("sv22222", "survey", "第3回 アンケート"), session("exp3333", "srm", "第3回")], kept: [], draft: null };
  const list = guesses({ ...only, rows: rowsOf(only) });
  assert.equal(list.length, 2);
  change(x => sortIn(x, list, { subject: "科目 1", week: n => `第${n}回` }), s2);
  const after = { ...only, ws: readWs(s2), lib: readLibrary(s2).lib };
  assert.deepEqual(names(arrange({ ...after, rows: rowsOf(after) })), [["科目 1", [["第3回", ["第3回 アンケート", "srm"]]]]]);
});

test("a plan: in its week before it is handed out, and the handout in its place", () => {
  const { st, a, read } = used();
  let t, p;
  change(d => { t = addTopic(d.ws, a.id, "第14回"); p = putPlan(d.ws, { kind: "exp", exp: "localization", place: { subject: a.id, topic: t.id } }, NOW); }, st);
  let row = by(rowsOf(read()), "p:" + p.id);
  assert.deepEqual([row.state, row.kind, row.exp, row.topic, row.plan], ["draft", "exp", "localization", t.id, p.id]);
  change(d => handedOut(d, "exp6666", { from: "p:" + p.id }, NOW + 5), st);
  const now = read([session("exp6666", "localization", "")]);
  assert.equal(findPlan(now.ws, p.id), null);
  row = by(rowsOf(now), "s:exp6666");
  assert.deepEqual([row.state, row.topic, row.order], ["live", t.id, NOW], "it stands where the plan stood");
  assert.equal(rowsOf(now).filter(r => r.exp === "localization").length, 1);
  // A pack's steps are listed from its settings
  change(d => { p = putPlan(d.ws, { kind: "pack", exp: "pack", title: "第14回 授業パック", set: { steps: [{ src: "exp", exp: "srm", title: "" }, { src: "survey", exp: "survey", title: "", form: form("確認") }] } }); }, st);
  assert.deepEqual(by(rowsOf(read()), "p:" + p.id).steps, [{ exp: "srm", title: "" }, { exp: "survey", title: "確認" }]);
  // Handed out again from a copy: next to the copy
  change(d => { placeRow(d, by(rowsOf(read()), "s:exp2222"), { subject: a.id, topic: t.id }); handedOut(d, "exp7777", { from: "s:exp2222" }); }, st);
  assert.equal(readWs(st).place["s:exp7777"].topic, t.id);
});

test("plans of the same date stand in the same order, whichever of them was stored first", () => {
  const { st, a, read } = used();
  change(d => { for (const title of ["一", "二", "三"]) putPlan(d.ws, { kind: "pack", exp: "pack", title, set: { steps: [] }, place: { subject: a.id, topic: "" } }, NOW); }, st);
  const order = () => { const d = read(), rows = rowsOf(d); return JSON.stringify(names(arrange({ ...d, rows }))); }, was = order();
  change(d => { d.ws.plans.reverse(); }, st);
  assert.equal(order(), was);
});

test("a copy is a draft of its own in the same week; deleting is undone byte for byte; what is live is not deleted here", () => {
  const { st, a, two, sessions, read } = used();
  let t;
  change(d => { t = addTopic(d.ws, a.id, "第10回"); for (const k of ["s:pack222", "s:exp2222", "f:" + two.id]) placeRow(d, by(rowsOf(read()), k), { subject: a.id, topic: t.id }); }, st);
  const made = [];
  for (const [k, title] of [["s:pack222", "写し1"], ["s:exp2222", "写し2"], ["s:sv22222", "写し3"], ["s:ayear23", "写し4"]]) {
    const r = change(d => copyRow(d, by(rowsOf(read()), k), title, { storage: st }), st);
    assert.ok(r.ok, k);
    made.push(r.value.key);
  }
  const rows = rowsOf(read());
  assert.deepEqual(made.map(k => { const r = by(rows, k); return [r.kind, r.state, r.title, r.topic === t.id, r.steps.length || r.questions]; }),
    [["pack", "draft", "写し1", true, 2], ["exp", "draft", "", true, 0], ["survey", "draft", "写し3", true, 3], ["survey", "draft", "写し4", false, 4]]);
  assert.equal(readWs(st).plans[0].set.steps[0].form.title, "第10回 ふりかえり", "with its questions");
  assert.equal(change(d => copyRow(d, by(rowsOf(read()), "s:exp3333"), "x", { storage: st }), st).code, "none", "no copy of its settings here");
  // … and the copy handed out as it is belongs to that handout, not to the one before it
  change(d => handedOut(d, "sv77777", { from: made[2] }), st);
  keepHandout({ sid: "sv77777", exp: "survey", title: "", lang: "ja", days: 30, at: NOW, form: two.form }, st);
  const now = rowsOf(read([...sessions, session("sv77777", "survey", "")]));
  assert.deepEqual([by(now, "s:sv77777").keys, by(now, "s:sv22222").keys], [["s:sv77777", made[2]], ["s:sv22222", "f:" + two.id]]);
  const later = rowsOf(read([]));
  assert.deepEqual([by(later, "s:sv77777").keys.sort(), by(later, "s:sv22222").keys.sort()], [[made[2], "s:sv77777"].sort(), ["f:" + two.id, "s:sv22222"].sort()]);

  const keys = [WS_KEY, LIB_KEY, KEPT_KEY, DRAFT_KEY];
  for (const k of ["s:ayear22", "s:pack222", "d:", made[0]]) {
    const was = keys.map(x => st.getItem(x)), n = rowsOf(read()).length;
    const r = change(d => removeRow(d, by(rowsOf(read()), k), st), st);
    assert.ok(r.ok, k);
    assert.equal(rowsOf(read()).length, n - 1, k);
    assert.equal(by(rowsOf(read()), k), undefined, k);
    assert.ok(r.undo(), k);
    assert.deepEqual(keys.map(x => st.getItem(x)), was, k);
  }
  assert.equal(change(d => removeRow(d, by(rowsOf(read()), "s:pack333"), st), st).ok, false);
});

test("undo leaves alone what has changed meanwhile; a full browser changes nothing", () => {
  const { st, a, one, read } = used();
  const r = change(d => { addTopic(d.ws, a.id, "第1回"); }, st);
  change(d => { addTopic(d.ws, a.id, "第2回"); }, st);
  assert.equal(r.undo(), false);
  assert.equal(readWs(st).topics.length, 2);
  const was = [WS_KEY, LIB_KEY].map(k => st.getItem(k));
  const full = { getItem: st.getItem, removeItem: st.removeItem, setItem: (k, v) => { if (v.length > (st.getItem(k) || "").length) throw new Error("QuotaExceededError"); st.setItem(k, v); } };
  assert.deepEqual([change(d => { addTopic(d.ws, a.id, "第3回"); putSurvey(d.lib, { subject: a.id, title: "x", form: one.form }); }, full)].map(x => [x.ok, x.code]), [[false, "storage"]]);
  assert.deepEqual([WS_KEY, LIB_KEY].map(k => st.getItem(k)), was);
  assert.equal(change(() => ({ ok: false, code: "no" }), st).code, "no");
  assert.equal(rowsOf(read()).length, 9);
});

test("reading is forgiving; search finds words in any order, width and case aside", () => {
  const st = memoryStorage();
  for (const x of ["{ broken", "[]", "7", JSON.stringify({ topics: "x", place: [1], link: { a: 1 }, plans: [{ id: "p1", kind: "zzz" }, null] })]) {
    st.setItem(WS_KEY, x);
    assert.deepEqual(readWs(st), { v: 1, topics: [], place: {}, link: {}, plans: [], order: "new" }, x);
  }
  const ws = { ...readWs(st), topics: [{ id: "t1", subject: "s1", name: "第1回", at: 1 }, { id: "t1", subject: "s1", name: "同じ番号" }, { id: "BAD ID", subject: "s1" }], order: "old", place: { "s:abcdefg": { subject: "s1", topic: "gone", at: 2 }, "__proto__x": {} } };
  assert.ok(writeWs(ws, st));
  assert.deepEqual([readWs(st).topics.length, readWs(st).order, Object.keys(readWs(st).place)], [1, "old", ["s:abcdefg"]]);

  const { read } = used(), rows = rowsOf(read()), text = r => (r.exp === "srm" ? "方向性マスキング解除（SRM）" : "");
  const find = q => search(rows, q, text).map(r => r.title || r.exp).sort();
  assert.deepEqual(find("srm"), ["srm"]);
  assert.deepEqual(find("ＳＲＭ　方向性"), ["srm"]);
  assert.deepEqual(find("ふりかえり 12"), ["第12回 ふりかえり"]);
  assert.deepEqual(find("SV22222"), ["第12回 ふりかえり"]);
  assert.equal(find(" ").length, rows.length);
  assert.deepEqual(find("ない言葉"), []);
});

test("the first week makes itself: by the number in the title of the first material, as long as it holds nothing else and has no name of its own", () => {
  const words = { subject: "科目 1", week: n => `第${n}回` }, st = memoryStorage(), d = { ws: readWs(st), lib: readLibrary(st).lib };
  const { subject, topic } = placeAt(d, "first", words, true, "第13回 ふりかえり"), name = () => d.ws.topics.map(t => t.name).join();
  assert.equal(name(), "第13回");
  // While the title is written: 「第1」, 「第14回」, a title without a number, and the same after a reload
  assert.equal(followTitle(d.ws, topic, "第13回 小テスト", words), false);
  assert.equal(followTitle(d.ws, topic, "第14回 小テスト", words), true);
  assert.equal(name(), "第14回");
  writeWs(d.ws, st);
  d.ws = readWs(st);
  assert.equal(followTitle(d.ws, topic, "小テスト", words), true);
  assert.equal(name(), "第1回");
  // Its own place does not count, that of another material does
  d.ws.place["p:mine"] = { subject, topic, at: NOW };
  assert.equal(followTitle(d.ws, topic, "第2回", words, "p:mine"), true);
  d.ws.place["f:other"] = { subject, topic, at: NOW };
  assert.equal(followTitle(d.ws, topic, "第3回", words, "p:mine"), false);
  delete d.ws.place["f:other"];
  // A week with that number is there already
  const third = addTopic(d.ws, subject, "第3回 音の高さ", NOW);
  assert.equal(followTitle(d.ws, topic, "第3回", words, "p:mine"), false);
  // Named by the teacher, and weeks that the teacher made: they stay as they are
  assert.equal(followTitle(d.ws, third.id, "第4回", words), false);
  renameTopic(d.ws, topic, "第2回 聴覚の生理");
  assert.equal(followTitle(d.ws, topic, "第5回", words, "p:mine"), false);
  assert.equal(name(), "第2回 聴覚の生理,第3回 音の高さ");
  assert.equal(followTitle(d.ws, "nothere", "第5回", words), false);
});

test("a place as it was chosen: a week, 未分類, a new week, a new subject; and the places that an address names", () => {
  const words = { subject: "科目 1", week: n => `第${n}回` }, st = memoryStorage(), d = { ws: readWs(st), lib: readLibrary(st).lib };
  // Nothing there yet: "first" makes 科目 1 and 第1回, and finds them the next time; only looking makes nothing
  assert.equal(placeAt(d, "first", words, false), null);
  assert.deepEqual([d.lib.subjects.length, d.ws.topics.length], [0, 0]);
  const at = placeAt(d, "first", words);
  assert.deepEqual([d.lib.subjects.map(s => s.name), d.ws.topics.map(t => [t.id, t.subject, t.name])], [["科目 1"], [[at.topic, at.subject, "第1回"]]]);
  assert.deepEqual(placeAt(d, "first", words), at);
  assert.deepEqual(placeAt(d, at.topic, words), at);
  assert.deepEqual(placeAt(d, "s-" + at.subject, words), { subject: at.subject, topic: "" });
  for (const none of ["", "nothere", "s-nothere", "s-none", undefined, null]) assert.equal(placeAt(d, none, words), null, String(none));
  // As chosen in a sheet
  assert.deepEqual(settle(d, { subject: at.subject, topic: at.topic }, words), { ok: true, ...at });
  assert.deepEqual(settle(d, { subject: "", topic: "" }, words), { ok: true, subject: "", topic: "" });
  const next = settle(d, { subject: at.subject, week: "第5回 音の高さ" }, words), empty = settle(d, { subject: at.subject, week: " " }, words);
  assert.deepEqual([next, empty].map(r => d.ws.topics.find(t => t.id === r.topic).name), ["第5回 音の高さ", "第6回"]);
  const other = settle(d, { newSubject: "音響学", week: "第1回" }, words), again = settle(d, { newSubject: "音響学 ", week: "第2回" }, words);
  assert.equal(again.subject, other.subject, "a subject of that name is there already");
  assert.equal(settle({ ws: { ...d.ws, topics: Array(TOPICS_MAX).fill(d.ws.topics[0]) }, lib: d.lib }, { subject: at.subject, week: "第9回" }, words).code, "topics_full");
});

test("each material leads to its pages; one that is closed is found among the past ones", () => {
  const { st, one, two, sessions, read } = used();
  let id = "";
  change(d => { id = putPlan(d.ws, { kind: "exp", exp: "srm" }).id; }, st);
  const plan = putPlan(readWs(st), { kind: "pack", exp: "pack", title: "第14回" });
  const rows = rowsOf(read()), to = key => { const l = linksOf(by(rows, key)); return [l.edit, l.share, l.results]; };
  assert.deepEqual(to("s:sv22222"), ["survey/edit.html#live=sv22222", "share.html#open=sv22222&view=qr", "share.html#open=sv22222"]);
  assert.deepEqual(to("s:pack333"), ["share.html#exp=pack&edit=pack333", "share.html#open=pack333&view=qr", "share.html#open=pack333"]);
  assert.deepEqual(to("s:exp3333"), ["", "share.html#open=exp3333&view=qr", "share.html#open=exp3333"]);
  assert.deepEqual(to("f:" + one.id), [`survey/edit.html#saved=${one.id}`, `survey/edit.html#saved=${one.id}&tab=distribute`, ""]);
  assert.deepEqual(to("d:"), ["survey/edit.html", "survey/edit.html#tab=distribute", ""]);
  assert.deepEqual(to("s:ayear23"), ["survey/edit.html#from=ayear23", "survey/edit.html#from=ayear23&tab=distribute", ""]);
  assert.deepEqual(to("s:exp2222"), ["", "share.html#exp=streaming&again=exp2222", ""]);
  assert.deepEqual(to("s:pack222"), ["share.html#exp=pack&again=pack222", "share.html#exp=pack&again=pack222&view=qr", ""]);
  assert.deepEqual(to("p:" + id), ["", `share.html#exp=srm&plan=${id}`, ""]);
  assert.deepEqual(linksOf({ kind: "pack", exp: "pack", state: "draft", plan: plan.id }), { edit: `share.html#exp=pack&plan=${plan.id}`, share: `share.html#exp=pack&plan=${plan.id}&view=qr`, results: "" });
  assert.ok(by(rows, "f:" + two.id).sid, "handed out: by its class code");

  const closed = rowsOf(read(sessions.map(s => (s.sid === "sv22222" ? { ...s, closed: 1 } : s))));
  assert.deepEqual([closed, rows].map(l => bucketOf(by(l, "s:sv22222"))), ["past", "live"]);
  assert.equal(by(closed, "s:sv22222").state, "live", "its answers are still there");
});

test("the survey that is only in the editor is moved as well, and stays where it is after undo", () => {
  const { st, a, read } = used(), was = st.getItem(DRAFT_KEY);
  let t = null;
  const row = by(rowsOf(read()), "d:");
  const r = change(d => { t = addTopic(d.ws, a.id, "第14回"); return placeRow(d, row, { subject: a.id, topic: t.id }, NOW, st); }, st);
  assert.equal(r.ok, true);
  assert.deepEqual([by(rowsOf(read()), "d:").subject, by(rowsOf(read()), "d:").topic], [a.id, t.id]);
  assert.equal(r.undo(), true);
  assert.equal(st.getItem(DRAFT_KEY), was);
});

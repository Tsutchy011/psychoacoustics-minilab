// Tests for the surveys saved in this browser by subject (survey/saved.js): up to 20 in each subject, and
// the list of older pages taken in once. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIB_KEY, OLD_KEY, PER_SUBJECT, SUBJECTS_MAX, memoryStorage, readLibrary, writeLibrary, removeOld, countIn, surveysIn,
  findSubject, findSurvey, subjectNamed, addSubject, currentSubject, renameSubject, removeSubject, putSurvey,
  moveSurvey, renameSurvey, removeSurvey,
} from "../../survey/saved.js";

const form = n => ({ v: 1, title: `第${n}回`, quiz: { on: false, show: "teacher" }, items: [{ id: "q1", type: "paragraph", title: "感想" }] });
const oldList = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `old${from + i}`, title: `第${from + i + 1}回`, saved_at: 1000 + i, form: form(from + i + 1) }));

test("an empty browser: no subjects; the first save makes 「科目 1」", () => {
  const st = memoryStorage();
  const { lib, migrated } = readLibrary(st);
  assert.equal(migrated, 0);
  assert.deepEqual(lib.subjects, []);
  const r = currentSubject(lib, "科目 1");
  assert.ok(r.ok);
  assert.equal(r.subject.name, "科目 1");
  const s = putSurvey(lib, { subject: r.subject.id, title: "第1回", form: form(1) });
  assert.ok(s.ok && !s.over);
  assert.ok(writeLibrary(lib, st));
  const again = readLibrary(st).lib;
  assert.equal(again.subjects.length, 1);
  assert.equal(countIn(again, again.current), 1);
});

test("the list of older pages (up to 20) goes into one subject once; ids stay", () => {
  const st = memoryStorage();
  st.setItem(OLD_KEY, JSON.stringify(oldList(20)));
  const { lib, migrated } = readLibrary(st, { firstName: "科目 1" });
  assert.equal(migrated, 20);
  assert.deepEqual(lib.subjects.map(s => s.name), ["科目 1"]);
  assert.equal(lib.current, lib.subjects[0].id);
  assert.equal(countIn(lib, lib.current), 20);
  assert.ok(findSurvey(lib, "old7"), "the draft's link to its saved copy (its id) still works");
  assert.ok(writeLibrary(lib, st));
  removeOld(st);
  assert.equal(st.getItem(OLD_KEY), null);
  assert.equal(readLibrary(st).migrated, 0);
});

test("a page from before still open writes the old list again: only new entries come in, where there is room", () => {
  const st = memoryStorage();
  st.setItem(OLD_KEY, JSON.stringify(oldList(20)));
  const { lib } = readLibrary(st);
  writeLibrary(lib, st);
  st.setItem(OLD_KEY, JSON.stringify([...oldList(1), { id: "newer1", title: "後から", saved_at: 5, form: form(9) }]));
  const r = readLibrary(st);
  assert.equal(r.migrated, 1);
  assert.deepEqual(r.lib.subjects.map(s => [s.name, countIn(r.lib, s.id)]), [["科目 1", 20], ["科目 1 (2)", 1]]);
});

test("20 surveys in each subject; a new subject has room for 20 more", () => {
  const { lib } = readLibrary(memoryStorage());
  const a = addSubject(lib, "聴覚心理学").subject;
  for (let i = 0; i < PER_SUBJECT; i++) assert.ok(putSurvey(lib, { subject: a.id, title: `第${i + 1}回`, form: form(i + 1) }).ok);
  const full = putSurvey(lib, { subject: a.id, title: "21", form: form(21) });
  assert.deepEqual([full.ok, full.code, full.max, full.subject.name], [false, "subject_full", 20, "聴覚心理学"]);
  // saving over a copy in a full subject is fine
  const first = surveysIn(lib, a.id)[0];
  const over = putSurvey(lib, { id: first.id, form: form(99), now: 42 });
  assert.ok(over.ok && over.over);
  assert.equal(findSurvey(lib, first.id).saved_at, 42);
  assert.equal(findSurvey(lib, first.id).title, first.title);
  const b = addSubject(lib, "音響音声学");
  assert.ok(b.ok);
  assert.equal(lib.current, b.subject.id);
  assert.ok(putSurvey(lib, { subject: b.subject.id, title: "第1回", form: form(1) }).ok);
  assert.equal(countIn(lib, b.subject.id), 1);
});

test("subjects: names (the same name is the same subject), renaming, the limit, deleting with the surveys in it", () => {
  const { lib } = readLibrary(memoryStorage());
  assert.equal(addSubject(lib, "  ").code, "empty");
  const a = addSubject(lib, "音響学2").subject;
  const same = addSubject(lib, " 音響学２ ");
  assert.deepEqual([same.ok, same.code, same.subject.id], [false, "exists", a.id]);
  assert.equal(subjectNamed(lib, "音響学２"), a);
  const b = addSubject(lib, "別の科目").subject;
  assert.equal(renameSubject(lib, b.id, "音響学2").subject.name, "音響学2 (2)");
  assert.equal(renameSubject(lib, b.id, "").code, "empty");
  for (let i = lib.subjects.length; i < SUBJECTS_MAX; i++) assert.ok(addSubject(lib, `科目${i}`).ok);
  assert.equal(addSubject(lib, "もう1つ").code, "subjects_full");
  putSurvey(lib, { subject: a.id, title: "x", form: form(1) });
  putSurvey(lib, { subject: a.id, title: "y", form: form(2) });
  lib.current = a.id;
  assert.equal(removeSubject(lib, a.id), 2);
  assert.equal(findSubject(lib, a.id), null);
  assert.equal(lib.surveys.length, 0);
  assert.ok(findSubject(lib, lib.current), "another subject becomes the current one");
  assert.equal(removeSubject(lib, "nope"), -1);
});

test("surveys: moving (not into a full subject), renaming, deleting", () => {
  const { lib } = readLibrary(memoryStorage());
  const a = addSubject(lib, "A").subject, b = addSubject(lib, "B").subject;
  const e = putSurvey(lib, { subject: a.id, title: "第1回", form: form(1) }).entry;
  assert.ok(moveSurvey(lib, e.id, b.id).ok);
  assert.equal(findSurvey(lib, e.id).subject, b.id);
  for (let i = 0; i < PER_SUBJECT; i++) putSurvey(lib, { subject: a.id, title: `a${i}`, form: form(i) });
  const r = moveSurvey(lib, e.id, a.id);
  assert.deepEqual([r.ok, r.code], [false, "subject_full"]);
  assert.equal(moveSurvey(lib, "nope", a.id).code, "none");
  assert.ok(renameSurvey(lib, e.id, "  新しい   名前 "));
  assert.equal(findSurvey(lib, e.id).title, "新しい 名前");
  assert.equal(renameSurvey(lib, e.id, " "), false);
  assert.ok(removeSurvey(lib, e.id));
  assert.equal(removeSurvey(lib, e.id), false);
});

test("reading is forgiving; writing says when the browser refuses", () => {
  const st = memoryStorage();
  st.setItem(LIB_KEY, "{ not json");
  assert.deepEqual(readLibrary(st).lib.subjects, []);
  const s1 = { id: "s1", name: "A" }, s2 = { id: "s1", name: "A" };     // the same id twice, the same name twice
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `e${i}`, subject: "s1", title: `t${i}`, form: form(i) }));
  st.setItem(LIB_KEY, JSON.stringify({
    v: 2, current: "zzz", subjects: [s1, s2, "junk", null],
    surveys: [...many, { id: "x", subject: "nowhere", form: form(1) }, { id: "y", subject: "s1", form: "no" }],
  }));
  const { lib } = readLibrary(st);
  assert.deepEqual(lib.subjects.map(s => s.name), ["A", "A (2)"]);
  assert.equal(countIn(lib, "s1"), PER_SUBJECT);
  assert.equal(lib.surveys.length, PER_SUBJECT);
  assert.equal(lib.current, "s1");
  const refusing = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => {} };
  assert.equal(writeLibrary(lib, refusing), false);
});

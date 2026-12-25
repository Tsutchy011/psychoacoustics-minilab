// Tests for the surveys to go on with (survey/resume.js): what the top page lists as 作成中・保存したアンケート, and when
// putting the editor's draft away would lose something. Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { isBlank, markOf, isHandedOut, onlyHere, toResume } from "../../survey/resume.js";
import { cleanForm } from "../../js/survey/form.js";

const q = (id, title, more = {}) => ({ id, type: "short", title, required: false, vis: "teacher", ...more });
const form = (title, ...items) => ({ v: 1, title, desc: "", quiz: { on: false, show: "teacher" }, items });
const lib = (...surveys) => ({ v: 2, current: "s", subjects: [{ id: "s", name: "聴覚心理学" }], surveys });
const saved = (id, title, at, f = form(title, q("a", "感想")), subject = "s") => ({ id, subject, title, saved_at: at, form: f });
const draftOf = (f, more = {}) => ({ v: 1, form: f, savedId: "", base: "", at: 500, ...more });

test("isBlank: a survey nobody has written in; a title, a description, a picture or a sound is something", () => {
  assert.equal(isBlank(form("", q("a", ""))), true);
  assert.equal(isBlank(form("　 ", q("a", " "))), true, "spaces are nothing");
  assert.equal(isBlank(form("第11回", q("a", ""))), false);
  assert.equal(isBlank(form("", q("a", "", { desc: "ヒント" }))), false);
  assert.equal(isBlank(form("", q("a", "", { media: { kind: "image" } }))), false);
  assert.equal(isBlank(form("", { id: "v", type: "video", title: "", src: "https://example.org/v" })), false);
  assert.equal(isBlank({ items: [null, "x"] }), true, "what storage holds is not trusted");
});

test("isHandedOut: by its own mark, by a copy of a handout, and by a step of a 授業パック", () => {
  const f = form("ふりかえり", q("a", "感想を書いてください。"));
  const sent = cleanForm(f), other = cleanForm(form("ほか", q("a", "感想")));
  assert.equal(isHandedOut(f), false);
  assert.equal(isHandedOut(f, { kept: [{ sid: "aaaaaaa", form: other }, { sid: "bbbbbbb", form: sent }] }), true);
  assert.equal(isHandedOut(f, { kept: [{ sid: "ccccccc", exp: "pack", pack: { steps: [{ sid: "ddddddd" }, { sid: "eeeeeee", form: sent }] } }] }), true);
  const out = { sid: "bbbbbbb", at: 1, mark: markOf(f) };
  // Its wording was corrected on the results page since, so that the copy differs: it was still handed out as it is.
  assert.equal(isHandedOut(f, { out, kept: [{ sid: "bbbbbbb", form: other }] }), true);
  assert.equal(isHandedOut(form("ふりかえり", q("a", "感想を書いてください")), { out }), false, "changed since");
  const bad = form("", q("a", "見出しがない", { type: "radio", options: [] }));
  assert.equal(markOf(bad), "", "a survey with a problem has not been handed out");
  assert.equal(isHandedOut(bad, { out: { sid: "bbbbbbb", at: 1, mark: "" } }), false);
});

test("markOf: the order in which an item's settings were made does not matter, every word does", () => {
  const a = form("題", { id: "a", type: "short", title: "問", required: true, vis: "live" });
  const b = form("題", { vis: "live", required: true, title: "問", type: "short", id: "a" });
  assert.equal(markOf(a), markOf(b));
  assert.notEqual(markOf(a), markOf(form("題", { ...a.items[0], title: "問。" })));
});

test("onlyHere: a draft that would be lost, unless it is empty, saved as it is or handed out as it is", () => {
  const f = form("下書き", q("a", "感想")), l = lib(saved("x", "下書き", 1, f));
  assert.equal(onlyHere(draftOf(form("", q("a", "")))), false, "empty");
  assert.equal(onlyHere(draftOf(f)), true);
  assert.equal(onlyHere(draftOf(f, { base: JSON.stringify(f) })), true, "opened and not changed, but not saved here");
  assert.equal(onlyHere(draftOf(f, { savedId: "x", base: JSON.stringify(f) }), { lib: l }), false);
  assert.equal(onlyHere(draftOf(f, { savedId: "x", base: "older" }), { lib: l }), true, "changed since it was saved");
  assert.equal(onlyHere(draftOf(f, { savedId: "gone", base: JSON.stringify(f) }), { lib: l }), true, "its saved copy was deleted");
  assert.equal(onlyHere(draftOf(f, { out: { sid: "bbbbbbb", at: 1, mark: markOf(f) } })), false);
});

test("toResume: the draft first, then the saved surveys, the newest first; every survey once", () => {
  const f = form("第12回", q("a", "感想"), { id: "t", type: "text", title: "説明" });
  const l = lib(saved("x", "古い", 10), saved("y", "新しい", 20), saved("z", "第12回（保存したとき）", 5, f));
  assert.deepEqual(toResume({ draft: draftOf(f), lib: l }).map(r => [r.kind, r.id, r.title, r.at, r.questions, r.since]), [
    ["draft", "", "第12回", 500, 1, ""],
    ["saved", "y", "新しい", 20, 1, ""],
    ["saved", "x", "古い", 10, 1, ""],
    ["saved", "z", "第12回（保存したとき）", 5, 1, ""],
  ]);
  // Changed after it was saved: the draft stands for it.
  assert.deepEqual(toResume({ draft: draftOf(f, { savedId: "z", base: "older" }), lib: l }).map(r => [r.kind, r.id, r.since]),
    [["draft", "z", "saved"], ["saved", "y", ""], ["saved", "x", ""]]);
  // Changed after it was handed out; a copy of a handout is a new survey.
  const out = { sid: "bbbbbbb", at: 1, mark: markOf(form("第12回", q("a", "感想は？"))) };
  assert.deepEqual(toResume({ draft: draftOf(f, { out }) }).map(r => r.since), ["handed"]);
  assert.deepEqual(toResume({ draft: draftOf(f, { out: { ...out, copy: true } }) }).map(r => r.since), [""]);
  // Saved as it is, or handed out as it is: no draft to go on with.
  assert.deepEqual(toResume({ draft: draftOf(f, { savedId: "z", base: JSON.stringify(f) }), lib: l }).map(r => r.id), ["y", "x", "z"]);
  assert.deepEqual(toResume({ draft: draftOf(f), kept: [{ sid: "aaaaaaa", form: cleanForm(f) }] }), []);
  assert.deepEqual(toResume(), []);
  assert.deepEqual(toResume({ draft: { form: "?" } }), []);
});

test("toResume: the subject is named only when there is more than one", () => {
  const l = lib(saved("x", "一", 1), saved("y", "", 2, form("題から", q("a", "あ")), "k"));
  assert.deepEqual(toResume({ lib: l }).map(r => [r.title, r.subject]), [["題から", ""], ["一", ""]]);
  l.subjects.push({ id: "k", name: "音響学" });
  assert.deepEqual(toResume({ lib: l }).map(r => [r.title, r.subject]), [["題から", "音響学"], ["一", "聴覚心理学"]]);
});

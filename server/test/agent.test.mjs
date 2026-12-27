// Tests for what AI agents can do with the survey editor (survey/agent.js): the #import= link format, the page
// calls (window.psychoacousticsSurvey) with a stand-in for the editor, and the WebMCP tools; and with the results of a
// survey (js/survey/results-agent.js).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  encodeImport, decodeImport, importPayload, importHints, hintsPrefix, initAgent, formRev, API_NAME, API_VERSION, LINK_MAX, SAME_MS,
} from "../../survey/agent.js";
import { readFileSync } from "node:fs";
import { offerResults } from "../../js/survey/results-agent.js";
import { readReply } from "../../js/survey/stimulus.js";
import { listsIn } from "../../js/survey/analysis.js";
import { cleanFig, drawnIn, notesNow, withNotes } from "../../js/survey/figure.js";
import { cleanForm } from "../../js/survey/form.js";
import * as SOUND from "./fixtures/sound-class.mjs";
import { AI_EXAMPLES } from "../../survey/ai-prompt.js";
import { GUIDE_URL } from "../../survey/lenient.js";

const QUIZ = AI_EXAMPLES.ja.quiz, SET = AI_EXAMPLES.ja.set;
const b64url = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

test("links: z. (raw DEFLATE) and j. round trips; a link made the way the guide's Python code makes it", async () => {
  for (const compress of [true, false]) {
    const payload = await encodeImport(QUIZ, { compress });
    assert.match(payload, compress ? /^z\.[\w-]+$/ : /^j\.[\w-]+$/);
    assert.deepEqual(JSON.parse(await decodeImport(payload)), QUIZ);
  }
  const text = JSON.stringify(QUIZ);
  const python = "z." + b64url(deflateRawSync(Buffer.from(text, "utf8"), { level: 9 }));    // zlib, wbits -15
  assert.equal(await decodeImport(python), text);
  // and the page's own links unpack with an ordinary raw-DEFLATE library
  const mine = await encodeImport(QUIZ);
  assert.equal(inflateRawSync(Buffer.from(mine.slice(2).replace(/-/g, "+").replace(/_/g, "/"), "base64")).toString("utf8"), text);
  // percent-encoded JSON (and "+" is not a space in an address's hash)
  assert.equal(await decodeImport(encodeURIComponent('{"title":"1+1"}')), '{"title":"1+1"}');
});

test("links: what cannot be read is refused, and so is a survey too large", async () => {
  await assert.rejects(decodeImport(""), e => e.code === "bad_link");
  await assert.rejects(decodeImport("z.@@@"), e => e.code === "bad_link");
  await assert.rejects(decodeImport("z." + b64url(Buffer.from("not deflate"))), e => e.code === "bad_link");
  await assert.rejects(decodeImport("j." + "A".repeat(LINK_MAX)), e => e.code === "too_long");
  const bomb = "z." + b64url(deflateRawSync(Buffer.alloc(3_000_000)));
  await assert.rejects(decodeImport(bomb), e => e.code === "too_long");
});

test("importPayload: what follows #import= (it comes last)", () => {
  assert.equal(importPayload("#import=z.abc"), "z.abc");
  assert.equal(importPayload("#from=ab12&import=j.x-y_z"), "j.x-y_z");
  assert.equal(importPayload("#import=%7B%22a%22%3A1%7D"), "%7B%22a%22%3A1%7D");
  assert.equal(importPayload("#from=ab12"), "");
  assert.equal(importPayload(""), "");
});

/** A stand-in for the editor (survey/edit.js gives the real one). */
function fakeHost(over = {}) {
  const log = [];
  const host = {
    lang: () => "ja",
    words: (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k),
    guideUrl: GUIDE_URL,
    editorUrl: () => "https://example.org/survey/edit.html",
    isQuestion: it => !["section", "text", "image", "video"].includes(it.type),
    draft: () => ({ v: 1, title: "下書き", quiz: { on: false }, items: [] }),
    dirty: () => false,
    problems: () => [],
    bytes: () => 10, maxBytes: 64000, itemsMax: 100, itemsLeft: () => 100,
    savedInfo: () => null,
    replaceForm: (form, msg) => log.push(["replace", form.title, msg]),
    updateForm: (form, msg) => log.push(["update", form.title, msg]),
    appendItems: (items, o) => { log.push(["append", items.length, o.quiz]); return items.length; },
    addSet: (name, templates) => { log.push(["set", name, templates.length]); return { ok: true, msg: "ok" }; },
    library: () => ({ subjects: [] }),
    saveToBrowser: o => ({ ok: true, ...o }),
    openSaved: (id, o) => ({ ok: true, id, ...o }),
    saveFile: () => "下書き_2026-12-12.html",
    showTab: name => ["questions", "settings", "preview"].includes(name),
    openAi: (text, hints) => log.push(["ai", text, hints]),
    notify: (msg, o) => log.push(["notify", msg, !!(o && o.error)]),
    siteRoot: "https://example.org/", demo: false,
    distSettings: () => ({ days: 14, classTitle: "", lang: "ja" }),
    publish: async (form, s) => { log.push(["publish", form.title, s]); return { sid: "abc2def", key: "K".repeat(22), expires_at: Date.parse("2027-01-17T00:00:00Z") }; },
    errorText: e => "err " + e.code,
    noticeWords: async l => (k, v) => `${l}:${k}${v ? JSON.stringify(v) : ""}`,
    ...over,
  };
  return { host, log };
}

test("page calls: validate, load (replace / append / a template set), and a draft with unsaved changes", async () => {
  const { host, log } = fakeHost();
  const { calls } = initAgent(host);
  assert.equal(globalThis[API_NAME].version, API_VERSION);
  assert.equal(API_VERSION, 3);
  assert.ok(Object.isFrozen(globalThis[API_NAME]));
  const help = await calls.help();
  assert.equal(help.guide, GUIDE_URL);
  assert.ok(help.methods.load && help.methods.distribute && help.teacherOnly.length && help.rules.length);
  assert.match((await calls.format()).prompt, /schemaVersion/);

  const v = await calls.validate(QUIZ);
  assert.deepEqual([v.ok, v.kind, v.questions, v.quiz], [true, "form", QUIZ.questions.length, true]);
  // an AI answer as text: the JSON inside is found
  assert.ok((await calls.validate("こちらです。\n```json\n" + JSON.stringify(QUIZ) + "\n```\n以上です。")).ok);
  const bad = structuredClone(QUIZ);
  bad.questions[0].answer = "C";
  const e = await calls.validate(bad);
  assert.equal(e.ok, false);
  assert.match(e.message, /"C"/);
  assert.ok(e.report.includes(GUIDE_URL));

  assert.equal((await calls.load(QUIZ)).ok, true);
  assert.deepEqual(log.at(-1), ["replace", QUIZ.title, "sve.agent.replaced"]);
  const r = await calls.load(QUIZ, { mode: "append" });
  assert.deepEqual([r.ok, r.added], [true, QUIZ.questions.length]);
  assert.deepEqual(log.at(-1), ["append", QUIZ.questions.length, true]);
  const s = await calls.load(SET);
  assert.deepEqual([s.ok, s.kind, s.savedAs], [true, "set", "template set"]);
  assert.deepEqual(log.at(-1), ["set", SET.set, SET.templates.length]);

  const dirty = initAgent(fakeHost({ dirty: () => true }).host).calls;
  assert.equal((await dirty.load(QUIZ)).code, "unsaved_changes");
  assert.equal((await dirty.load(QUIZ, { force: true })).ok, true);
  assert.equal((await dirty.load(QUIZ, { mode: "append" })).ok, true, "adding never loses the draft");
});

test("page calls: update edits the draft in place (its rev guards it); replace says when the draft leaves its saved copy", async () => {
  let draft = { v: 1, title: "下書き", quiz: { on: false, show: "teacher" }, items: [] };
  const saved = { id: "7e7bdm", title: "下書き", subject: "科目 1" };
  const seen = [];
  const { host } = fakeHost({
    draft: () => draft, savedInfo: () => saved, dirty: () => true,
    updateForm: (form, msg) => { draft = form; seen.push(["update", form.title, msg]); },
    replaceForm: (form, msg) => seen.push(["replace", form.title, msg]),
  });
  const { calls } = initAgent(host);
  const g = await calls.getDraft();
  assert.equal(g.rev, formRev(draft));
  assert.deepEqual(g.saved, saved);
  assert.notEqual(formRev({ ...draft, title: "別" }), g.rev, "any change gives another rev");
  assert.ok((await calls.help()).methods.update);

  // the draft read, changed and written back: in place (no force: nothing is lost, Undo brings it back)
  const edited = { ...g.form, title: "直した下書き", items: [{ id: "q1", type: "short", title: "何の音？", required: true, vis: "after" }] };
  const u = await calls.update(edited, { rev: g.rev });
  assert.deepEqual([u.ok, u.mode, u.saved, u.questions], [true, "update", saved, 1]);
  assert.deepEqual(seen.at(-1), ["update", "直した下書き", "sve.agent.updated"]);
  assert.equal(u.rev, formRev(draft));
  // the old rev again: the draft has changed since it was read
  const again = await calls.update(edited, { rev: g.rev });
  assert.deepEqual([again.ok, again.code], [false, "draft_changed"]);
  assert.equal(seen.length, 1);
  // load with mode update is the same call; without a rev there is no check
  assert.equal((await calls.load(edited, { mode: "update" })).mode, "update");
  // a template set is not an edit of the draft, and an unknown mode no longer replaces it
  assert.equal((await calls.update(SET)).code, "update_needs_form");
  assert.equal((await calls.load(QUIZ, { mode: "edit", force: true })).code, "bad_mode");
  assert.equal(seen.filter(x => x[0] === "replace").length, 0);

  // replace: another survey in place of the draft, which is no longer the saved copy; the answer says so
  const r = await calls.load(QUIZ, { force: true });
  assert.deepEqual([r.ok, r.mode, r.unlinked.id, r.unlinked.title], [true, "replace", "7e7bdm", "下書き"]);
  assert.match(r.unlinked.message, /sve\.agent\.unlinked/);
  const plain = await initAgent(fakeHost().host).calls.load(QUIZ);
  assert.equal(plain.unlinked, undefined, "a draft that was never saved has nothing to leave");
});

test("page calls: the rest go to the editor; makeLink gives an address that reads back", async () => {
  const { host } = fakeHost();
  const { calls } = initAgent(host);
  assert.deepEqual(await calls.saveToBrowser({ subject: "聴覚心理学" }), { ok: true, subject: "聴覚心理学", asNew: false });
  assert.deepEqual(await calls.openSaved("abc123"), { ok: true, id: "abc123", force: false });
  assert.deepEqual(await calls.saveFile(), { ok: true, fileName: "下書き_2026-12-12.html" });
  assert.equal((await calls.showTab("nope")).ok, false);
  const g = await calls.getDraft();
  assert.deepEqual([g.ready, g.unsaved, g.maxBytes], [true, false, 64000]);
  const link = await calls.makeLink(QUIZ);
  assert.ok(link.url.startsWith("https://example.org/survey/edit.html#import=z."));
  assert.deepEqual(JSON.parse(await decodeImport(importPayload(link.url.slice(link.url.indexOf("#"))))), QUIZ);
});

test("a link opens in the AI dialog; a broken one says so", async () => {
  const { host, log } = fakeHost();
  const { fromLink } = initAgent(host);
  await fromLink(await encodeImport(QUIZ));
  assert.equal(log.at(-1)[0], "ai");
  assert.deepEqual(JSON.parse(log.at(-1)[1]), QUIZ);
  await fromLink("z.@@@");
  assert.deepEqual(log.at(-1), ["notify", "sve.agent.linkBad", true]);
});

test("WebMCP: the calls are registered as tools where the browser offers document.modelContext", async () => {
  const tools = [];
  globalThis.document = { modelContext: { registerTool: t => { tools.push(t); return Promise.resolve(); } } };
  try {
    const { host } = fakeHost({ dirty: () => true });
    initAgent(host);
  } finally {
    delete globalThis.document;
  }
  assert.deepEqual(tools.map(t => t.name), ["get_survey_format", "get_draft", "check_survey", "update_draft", "load_survey", "make_import_link",
    "distribute_survey", "list_saved_surveys", "save_to_browser", "open_saved_survey", "save_keep_file", "show_tab"]);
  for (const t of tools) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 20 && typeof t.execute === "function");
  }
  const byName = Object.fromEntries(tools.map(t => [t.name, t]));
  assert.equal(byName.get_draft.annotations.readOnlyHint, true);
  assert.equal(byName.load_survey.annotations, undefined);
  const checked = JSON.parse(await byName.check_survey.execute({ survey: QUIZ }, { signal: new AbortController().signal }));
  assert.equal(checked.ok, true);
  const loaded = JSON.parse(await byName.load_survey.execute({ text: JSON.stringify(QUIZ) }));
  assert.equal(loaded.code, "unsaved_changes");
  // update_draft: no force needed (Undo in the page), but a rev that is not the draft's stops it
  const draft = JSON.parse(await byName.get_draft.execute({}));
  assert.equal(JSON.parse(await byName.update_draft.execute({ survey: draft.form, rev: "r0-0" })).code, "draft_changed");
  assert.equal(JSON.parse(await byName.update_draft.execute({ survey: { ...draft.form, items: [{ id: "q1", type: "short", title: "何の音？" }] }, rev: draft.rev })).ok, true);
  assert.ok(byName.load_survey.inputSchema.properties.mode.enum.includes("update"));
  assert.match(await byName.get_survey_format.execute({ kind: "set" }), /templates/);
});

// ---------------------------------------------------------------- template sets made into one survey, and handing out

test("links for a set: the templates and the way to combine them before #import=", () => {
  assert.deepEqual(importHints("#combine=section&select=2,0,2&import=z.abc"), { combine: "section", select: [0, 2] });
  assert.deepEqual(importHints("#select=1&import=j.x"), { select: [1] });
  assert.deepEqual(importHints("#import=z.abc"), {});
  assert.deepEqual(importHints("#combine=pages&select=x,1&import=j.x"), {}, "what cannot be read is left out");
  assert.deepEqual(importHints("#from=ab12"), {});
  assert.equal(importPayload("#combine=single&select=0&import=z.abc"), "z.abc");
  assert.equal(hintsPrefix({ combine: "single", select: [1, 3] }), "combine=single&select=1,3&");
  assert.equal(hintsPrefix({}), "");
});

test("load: a set made into one survey (section / single, select, title); what cannot be is refused", async () => {
  const { host, log } = fakeHost();
  const { calls } = initAgent(host);
  const r = await calls.load(SET, { combine: "section" });
  assert.deepEqual([r.ok, r.kind, r.title, r.combined], [true, "form", SET.set, { mode: "section", picked: [0, 1] }]);
  assert.deepEqual(log.at(-1), ["replace", SET.set, 'sve.agent.combined {"n":2}']);
  const one = await calls.load(SET, { combine: "single", select: [1] });
  assert.deepEqual([one.ok, one.title, one.combined.picked], [true, "第2回 小テスト", [1]], "one template keeps its title");
  const named = await calls.load(SET, { combine: "single", title: "第1・2回" });
  assert.equal(named.title, "第1・2回");
  const added = await calls.load(SET, { combine: "section", mode: "append" });
  assert.deepEqual([added.ok, added.mode, added.combined.picked], [true, "append", [0, 1]]);
  assert.equal((await calls.load(SET, { combine: "section", select: [5] })).code, "bad_select");
  assert.equal((await calls.load(SET, { combine: "pages" })).code, "bad_combine");
  assert.equal((await calls.load(SET, { combine: "set" })).savedAs, "template set");
  const dirty = initAgent(fakeHost({ dirty: () => true }).host).calls;
  assert.equal((await dirty.load(SET, { combine: "section" })).code, "unsaved_changes");
});

test("makeLink: a set's link carries the choice; a form's does not; the dialog gets the hints", async () => {
  const { host, log } = fakeHost();
  const { calls, fromLink } = initAgent(host);
  const l = await calls.makeLink(SET, { combine: "section", select: [1] });
  const hash = l.url.slice(l.url.indexOf("#"));
  assert.ok(l.url.startsWith("https://example.org/survey/edit.html#combine=section&select=1&import=z."));
  assert.deepEqual(importHints(hash), { combine: "section", select: [1] });
  assert.deepEqual(JSON.parse(await decodeImport(importPayload(hash))), SET);
  assert.ok((await calls.makeLink(QUIZ, { combine: "section" })).url.includes("#import=z."), "a single survey has no templates to pick");
  assert.equal((await calls.makeLink(SET, { select: [7] })).code, "bad_select");
  await fromLink(importPayload(hash), importHints(hash));
  assert.deepEqual(log.at(-1)[2], { combine: "section", select: [1] });
});

test("distribute: only with confirm: true; the survey is checked; addresses, notice, and the same call within 2 minutes", async () => {
  const { host, log } = fakeHost();
  const { calls } = initAgent(host);
  const published = () => log.filter(x => x[0] === "publish").length;
  for (const confirm of [undefined, false, "yes", 1]) {
    const r = await calls.distribute({ survey: QUIZ, confirm });
    assert.deepEqual([r.ok, r.code], [false, "confirm_required"], String(confirm));
  }
  const bad = structuredClone(QUIZ);
  bad.questions[0].answer = "C";
  const b = await calls.distribute({ survey: bad, confirm: true });
  assert.equal(b.ok, false);
  assert.ok(b.report.includes(GUIDE_URL));
  assert.equal((await calls.distribute({ survey: QUIZ, confirm: true, days: 120 })).code, "bad_days");
  assert.equal(published(), 0, "nothing is handed out before the checks pass");

  const r = await calls.distribute({ survey: QUIZ, confirm: true, days: 7, classTitle: "1年A組" });
  assert.equal(r.ok, true);
  assert.deepEqual(log.at(-1), ["publish", QUIZ.title, { days: 7, lang: "ja", classTitle: "1年A組" }]);
  assert.equal(r.sid, "abc2def");
  assert.equal(r.studentUrl, "https://example.org/?s=abc2def");
  assert.equal(r.teacherUrl, "https://example.org/share.html#s=abc2def&k=" + "K".repeat(22));
  assert.equal(r.teacherUrlHere, "https://example.org/share.html#open=abc2def");
  assert.ok(r.importUrl.startsWith("https://example.org/survey/edit.html#import=z."));
  const back = JSON.parse(await decodeImport(importPayload(r.importUrl.slice(r.importUrl.indexOf("#")))));
  assert.deepEqual([back.title, back.quiz.on, back.items.length], [QUIZ.title, true, QUIZ.questions.length]);
  assert.equal(r.expiresAt, "2027-01-17T00:00:00.000Z");
  assert.deepEqual([r.days, r.classTitle, r.lang, r.questions], [7, "1年A組", "ja", QUIZ.questions.length]);
  assert.ok(r.shareText.includes("svp.notice.quiz") && r.shareText.includes(r.studentUrl) && !r.shareText.includes("share.html"));
  assert.ok(r.teacherUrlNote);

  const again = await calls.distribute({ survey: QUIZ, confirm: true, days: 7, classTitle: "1年A組" });
  assert.deepEqual([again.repeated, again.sid, published()], [true, "abc2def", 1], "no second session for the same call");
  await calls.distribute({ survey: QUIZ, confirm: true, days: 8, classTitle: "1年A組" });
  assert.equal(published(), 2, "other settings: a new session");

  // A set is made into one survey first (section unless asked otherwise); it cannot go out as a set.
  const s = await calls.distribute({ survey: SET, confirm: true });
  assert.deepEqual([s.ok, s.title, log.at(-1)[2].days], [true, SET.set, 14], "the draft's settings when none are given");
  assert.equal((await calls.distribute({ survey: SET, confirm: true, combine: "set" })).code, "combine_required");
  assert.equal(SAME_MS, 120000);
});

test("distribute: the draft when no survey is given, its problems, and a server that refuses", async () => {
  const draft = { v: 1, title: "下書き", quiz: { on: false, show: "teacher" }, items: [{ id: "q1", type: "short", title: "名前", required: false, vis: "teacher" }] };
  const ok = fakeHost({ draft: () => draft });
  const r = await initAgent(ok.host).calls.distribute({ confirm: true });
  assert.deepEqual([r.ok, r.title], [true, "下書き"]);
  assert.deepEqual(ok.log.at(-1), ["publish", "下書き", { days: 14, lang: "ja", classTitle: "" }]);
  const problems = [{ item: "q1", code: "no_options", message: "選択肢がありません" }];
  const notReady = fakeHost({ draft: () => draft, problems: () => problems });
  const n = await initAgent(notReady.host).calls.distribute({ confirm: true });
  assert.deepEqual([n.ok, n.code, n.problems], [false, "not_ready", problems]);
  assert.ok(!notReady.log.some(x => x[0] === "publish"));
  const empty = await initAgent(fakeHost().host).calls.distribute({ confirm: true });
  assert.deepEqual([empty.code, empty.problems[0].code], ["not_ready", "no_questions"]);
  const busy = fakeHost({ publish: async () => { throw Object.assign(new Error("too_fast"), { code: "too_fast" }); } });
  assert.deepEqual(await initAgent(busy.host).calls.distribute({ survey: QUIZ, confirm: true }), { ok: false, code: "too_fast", message: "err too_fast" });
});

test("WebMCP: make_import_link changes nothing; distribute_survey asks for confirm and hands out with it", async () => {
  const tools = [];
  globalThis.document = { modelContext: { registerTool: t => { tools.push(t); return Promise.resolve(); } } };
  let log;
  try {
    const fake = fakeHost();
    log = fake.log;
    initAgent(fake.host);
  } finally {
    delete globalThis.document;
  }
  const byName = Object.fromEntries(tools.map(t => [t.name, t]));
  assert.equal(byName.make_import_link.annotations.readOnlyHint, true);
  assert.deepEqual(byName.distribute_survey.inputSchema.required, ["confirm"]);
  assert.match(byName.distribute_survey.description, /explicitly asked/);
  assert.match(byName.distribute_survey.description, /teacher only/);
  const link = JSON.parse(await byName.make_import_link.execute({ survey: SET, combine: "single", select: [0] }));
  assert.ok(link.url.includes("#combine=single&select=0&import="));
  const no = JSON.parse(await byName.distribute_survey.execute({ survey: QUIZ }));
  assert.equal(no.code, "confirm_required");
  const yes = JSON.parse(await byName.distribute_survey.execute({ text: JSON.stringify(QUIZ), confirm: true, days: 3 }));
  assert.deepEqual([yes.ok, yes.days], [true, 3]);
  assert.equal(log.filter(x => x[0] === "publish").length, 1);
  const loaded = JSON.parse(await byName.load_survey.execute({ survey: SET, combine: "section", select: [0, 1] }));
  assert.deepEqual(loaded.combined, { mode: "section", picked: [0, 1] });
});

// ---------------------------------------------------------------- the results of a survey

/** A stand-in for the page of the results (js/survey/panel.js and figure-card.js give the real one): its figures and what is done with them. */
function fakeResults({ form = SOUND.FORM, figs = [], room = 30 } = {}) {
  const defs = figs.map(f => cleanFig(form, f));
  return {
    defs, form: () => form, title: () => form.title, words: k => k,
    notes: () => notesNow(form, defs), drawn: id => defs.some(d => drawnIn(d, id)),
    tellAll(list, { make }) {
      const none = make ? [...new Set(list.filter(x => !defs.some(d => drawnIn(d, x.id))).map(x => x.id.split(".")[0]))] : [], made = none.slice(0, Math.max(0, room - defs.length));
      defs.push(...made.map((id, i) => cleanFig(form, { id: "n" + i, of: [id] })));
      let told = 0;
      defs.forEach((d, i) => { const next = withNotes(form, d, list); if (next !== d) { defs[i] = next; told++; } });
      return { told, made: made.length, left: none.length - made.length };
    },
  };
}

test("results: the questions with what was played and the right answers, and nothing that a student wrote", async () => {
  const host = fakeResults({ figs: [{ id: "g1", of: ["e1"], stimulus: { e1: "水を注ぐ音" }, mark: ["e1=o7"], right: true }, { id: "g2", of: ["g1"], stimulus: { "g1.r1": "雑音に重ねた純音" } }] });
  const off = offerResults(host), api = globalThis[API_NAME];
  assert.deepEqual([api.page, Object.isFrozen(api), Object.keys(api).filter(k => typeof api[k] === "function")], ["results", true, ["help", "getQuestions", "setStimuli"]]);
  const got = await api.getQuestions(), by = Object.fromEntries(got.questions.map(q => [q.q, q]));
  assert.deepEqual([got.ok, got.title, got.questions.length], [true, SOUND.FORM.title, 11]);
  assert.deepEqual(by.Q4, { q: "Q4", id: "e1", section: "環境音クイズ", heading: "①（そのままの音）", title: "① 1番", type: "dropdown", options: SOUND.NAMES, answer: "水を注ぐ", stimulus: "水を注ぐ音", inFigure: true });
  assert.deepEqual([by.Q1.rows[1], by.Q1.inFigure, by.Q1.options], [{ row: "2番", inResults: "雑音あり・途切れあり", stimulus: "雑音に重ねた純音", answer: "" }, true, undefined]);
  assert.deepEqual(by.Q1.columns, SOUND.FORM.items.find(it => it.id === "g1").cols.map(c => c.label));
  assert.deepEqual([by.Q5.answer, by.Q5.stimulus, by.Q5.inFigure, by.Q3.type], ["", "", false, "short"]);
  const all = JSON.stringify([got, await api.help()]);
  for (const word of ["天気がよい", "散歩", "24", "\"n\"", "device"]) assert.ok(!all.includes(word), word);
  off();
  assert.equal(globalThis[API_NAME], undefined, "taken away when the results are closed");
  assert.equal((await api.getQuestions()).code, "no_results");
  assert.equal((await api.setStimuli([{ q: "Q4", stimulus: "x" }])).code, "no_results");
});

test("results: what was played goes into the figures at once; what the teacher has written stays unless replace is said", async () => {
  const host = fakeResults({ figs: [{ id: "g1", of: ["e1"], stimulus: { e1: "水を注ぐ音" } }], room: 3 }), off = offerResults(host), api = globalThis[API_NAME], text = id => host.notes().get(id);
  const first = await api.setStimuli([{ q: "Q4", stimulus: "蛇口の水", answer: "水を注ぐ" }, { q: "Q5", stimulus: "缶を開ける音", answer: "缶を開ける" }, { q: "Q77", stimulus: "犬" }]);
  assert.deepEqual(first, { ok: true, set: 2, figuresMade: 1, kept: ["Q4"], keptNote: "svf.agent.kept", unknown: ["Q77"] });
  assert.deepEqual([text("e1"), text("e2")], [{ text: "水を注ぐ音", right: ["o7"] }, { text: "缶を開ける音", right: ["o3"] }], "its text stays, the right answer was not there yet");
  assert.deepEqual([(await api.setStimuli([{ q: "Q4", stimulus: "蛇口の水", answer: "足音" }], { replace: true })).set, text("e1")], [1, { text: "蛇口の水", right: ["o0"] }]);
  // The same once more is nothing new, and nothing to be kept
  assert.deepEqual(await api.setStimuli([{ q: "Q4", stimulus: "蛇口の水", answer: "足音" }]), { ok: true, set: 0, figuresMade: 0 });
  // Without a figure: only told, or no room for more
  assert.deepEqual(await api.setStimuli([{ q: "Q6", stimulus: "ガラスが割れる音" }], { make: false }), { ok: true, set: 0, figuresMade: 0, withoutFigure: ["Q6"], withoutFigureNote: "svf.agent.noFigure" });
  const last = await api.setStimuli({ stimuli: [{ q: "Q1", row: "2番", stimulus: "雑音に重ねた純音" }, { q: "Q6", stimulus: "ガラスが割れる音" }] });
  assert.deepEqual([last.set, last.figuresMade, last.withoutFigure, last.withoutFigureNote], [1, 1, ["Q6"], "svf.agent.noRoom"]);
  // As text, in a block of code; and what is no list
  assert.equal((await api.setStimuli("こちらです。\n```json\n" + JSON.stringify({ stimuli: [{ q: "Q1", row: "3番", stimulus: "短い途切れ" }] }) + "\n```")).set, 1);
  for (const bad of ["なにか", null, undefined, 5, { a: 1 }, ""]) assert.equal((await api.setStimuli(bad)).code, "bad_stimuli", String(bad));
  off();
});

test("results: the right answer of each row of a grid, in the words of its columns; the figure then shows how many were right", async () => {
  const form = cleanForm({ title: "", quiz: { on: false }, items: [{ id: "g1", type: "grid", title: "2つめの純音の高さは？", rows: ["1番", "2番", "3番"].map((label, i) => ({ id: "r" + i, label })), cols: [{ id: "c0", label: "上がった" }, { id: "c1", label: "下がった" }] }] });
  const host = fakeResults({ form }), off = offerResults(host), api = globalThis[API_NAME];
  assert.deepEqual((await api.getQuestions()).questions[0].rows.map(r => r.answer), ["", "", ""]);
  const r = await api.setStimuli([{ q: "Q1", row: "1番", stimulus: "半音上", answer: "上がった" }, { q: "Q1", row: "2番", answer: "下がった" }, { q: "Q1", row: "3番", answer: "変わらない" }]);
  assert.deepEqual([r.ok, r.set, r.figuresMade], [true, 1, 1]);
  assert.deepEqual((await api.getQuestions()).questions[0].rows, [{ row: "1番", stimulus: "半音上", answer: "上がった" }, { row: "2番", stimulus: "", answer: "下がった" }, { row: "3番", stimulus: "", answer: "" }], "a word that is no column is no answer");
  // What the teacher has set stays, here as well
  assert.deepEqual((await api.setStimuli([{ q: "Q1", row: "2番", answer: "上がった" }])).kept, ["Q1 2番"]);
  assert.deepEqual([(await api.setStimuli([{ q: "Q1", row: "2番", answer: "上がった" }], { replace: true })).set, host.notes().get("g1.r1").right], [1, ["c0"]]);
  off();
});

test("results: WebMCP tools are registered once, and work on the results that are open", async () => {
  const { offerTools } = await import("../../js/agent-calls.js");
  assert.equal(offerTools([]), false, "no tools in this browser");
  const tools = [];
  globalThis.document = { modelContext: { registerTool: t => { tools.push(t); return Promise.reject(new Error("no")); } } };
  let one, two;
  try {
    one = offerResults(fakeResults());
    one();
    two = offerResults(fakeResults({ form: cleanForm({ title: "別のアンケート", quiz: { on: false }, items: [{ id: "q1", type: "short", title: "何の音？" }] }) }));
  } finally { delete globalThis.document; }
  assert.deepEqual(tools.map(t => t.name), ["get_questions", "set_stimuli"]);
  const [get, set] = tools;
  assert.deepEqual([get.annotations.readOnlyHint, set.annotations.readOnlyHint, set.inputSchema.required], [true, false, ["stimuli"]]);
  assert.equal(JSON.parse(await get.execute({})).title, "別のアンケート");
  assert.deepEqual(JSON.parse(await set.execute({ stimuli: [{ q: "Q1", stimulus: "雨の音" }] })), { ok: true, set: 1, figuresMade: 1 });
  assert.equal(JSON.parse(await set.execute()).code, "bad_stimuli");
  two();
  assert.equal(JSON.parse(await get.execute({})).code, "no_results");
});

test("ai-guide: what was played, in both languages: the calls, the fields, and an example that can be read", () => {
  const GUIDE = readFileSync(new URL("../../survey/ai-guide.md", import.meta.url), "utf8");
  const parts = { ja: GUIDE.slice(GUIDE.indexOf("## 音の説明と正解の入力（結果の画面）\n"), GUIDE.indexOf("## 条件別の集計の設定")), en: GUIDE.slice(GUIDE.indexOf("### What was played and what was right (the results page)\n"), GUIDE.indexOf("### Analyses by condition")) };
  const LABELS = { ja: ["水を注ぐ", "1番", "2番", "上がった", "下がった"], en: ["Pouring water", "No. 1", "No. 2", "Up", "Down"] };
  for (const [lang, part] of Object.entries(parts)) {
    assert.ok(part.length > 1200, lang);
    for (const n of ["help()", "getQuestions()", "setStimuli(", "make", "replace", "inFigure", "figuresMade", "kept", "unknown", "get_questions", "set_stimuli", API_NAME, "\"results\"", "300"]) assert.ok(part.includes(n), `${lang}: ${n}`);
    for (const f of ["q", "row", "stimulus", "answer"]) assert.match(part, new RegExp(`^\\| \`${f}\` \\|`, "m"), `${lang}: ${f}`);
    const [right, a, b, up, down] = LABELS[lang], rows = ns => ns.map((label, i) => ({ id: "r" + i, label })), cols = [{ id: "u", label: up }, { id: "d", label: down }];
    const form = cleanForm({ title: "", quiz: { on: false }, items: [
      { id: "q1", type: "grid", title: "", rows: [a, b].map((label, i) => ({ id: "r" + i, label })), cols: [{ id: "x", label: "1" }, { id: "y", label: "2" }] },
      { id: "q2", type: "radio", title: "", options: [{ id: "o0", label: "x" }, { id: "o1", label: right }] },
      { id: "q3", type: "grid", title: "", rows: rows([a, b]), cols },
    ] });
    const texts = [...part.matchAll(/```text\n([\s\S]*?)\n```/g)].map(m => m[1]), r = readReply(form, JSON.parse(texts[0]));
    assert.deepEqual([r.items.map(i => i.id), r.items[2].answer, r.items[3].answer, r.unknown], [["q1.r0", "q1.r1", "q2", "q3.r0"], ["o1"], ["u"], []], lang);
    // The lines to paste for one grid: as many rows as the example has
    const four = cleanForm({ title: "", quiz: { on: false }, items: [{ id: "g", type: "grid", title: "", rows: rows(["1", "2", "3", "4"]), cols }] }), list = listsIn(four, texts[1], "g");
    assert.deepEqual([list.map(x => x.answer), list.every(x => x.stimulus)], [[["u"], ["u"], ["d"], ["u"]], true], lang);
  }
});

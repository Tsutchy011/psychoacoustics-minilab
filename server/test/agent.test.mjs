// Tests for what AI agents can do with the survey editor (survey/agent.js): the #import= link format, the page
// calls (window.psychoacousticsSurvey) with a stand-in for the editor, and the WebMCP tools.
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { encodeImport, decodeImport, importPayload, initAgent, API_NAME, LINK_MAX } from "../../survey/agent.js";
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
    bytes: () => 10, maxBytes: 32000, itemsMax: 100, itemsLeft: () => 100,
    savedInfo: () => null,
    replaceForm: (form, msg) => log.push(["replace", form.title, msg]),
    appendItems: (items, o) => { log.push(["append", items.length, o.quiz]); return items.length; },
    addSet: (name, templates) => { log.push(["set", name, templates.length]); return { ok: true, msg: "ok" }; },
    library: () => ({ subjects: [] }),
    saveToBrowser: o => ({ ok: true, ...o }),
    openSaved: (id, o) => ({ ok: true, id, ...o }),
    saveFile: () => "下書き_2026-12-12.html",
    showTab: name => ["questions", "settings", "preview"].includes(name),
    openAi: text => log.push(["ai", text]),
    notify: (msg, o) => log.push(["notify", msg, !!(o && o.error)]),
    ...over,
  };
  return { host, log };
}

test("page calls: validate, load (replace / append / a template set), and a draft with unsaved changes", async () => {
  const { host, log } = fakeHost();
  const { calls } = initAgent(host);
  assert.equal(globalThis[API_NAME].version, 1);
  assert.ok(Object.isFrozen(globalThis[API_NAME]));
  const help = await calls.help();
  assert.equal(help.guide, GUIDE_URL);
  assert.ok(help.methods.load && help.teacherOnly.length);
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

test("page calls: the rest go to the editor; makeLink gives an address that reads back", async () => {
  const { host } = fakeHost();
  const { calls } = initAgent(host);
  assert.deepEqual(await calls.saveToBrowser({ subject: "聴覚心理学" }), { ok: true, subject: "聴覚心理学", asNew: false });
  assert.deepEqual(await calls.openSaved("abc123"), { ok: true, id: "abc123", force: false });
  assert.deepEqual(await calls.saveFile(), { ok: true, fileName: "下書き_2026-12-12.html" });
  assert.equal((await calls.showTab("nope")).ok, false);
  const g = await calls.getDraft();
  assert.deepEqual([g.ready, g.unsaved, g.maxBytes], [true, false, 32000]);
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
  assert.deepEqual(tools.map(t => t.name), ["get_survey_format", "get_draft", "check_survey", "load_survey", "list_saved_surveys",
    "save_to_browser", "open_saved_survey", "save_keep_file", "show_tab"]);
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
  assert.match(await byName.get_survey_format.execute({ kind: "set" }), /templates/);
});

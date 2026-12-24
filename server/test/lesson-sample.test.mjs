// Tests for the example 授業パック (the top page's 見本を試す: js/lesson-sample.js): its survey, answers and result fit the
// same checks as real ones, in both languages, and one tab's try is kept and cleared.
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm, checkAnswers, parseValue, shapeChange } from "../../js/survey/form.js";
import { isResult } from "../../js/formats.js";
import { riapeTexts } from "../../js/lesson-pack.js";
import {
  SAMPLE, samplePack, sampleSurvey, sampleValue, sampleRecord, recordSample, resetSample, sampleDone,
} from "../../js/lesson-sample.js";

// This tab's storage, in memory
const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.sessionStorage = memory();
globalThis.localStorage = memory();

test("the example: the same survey and steps in both languages, with answers and a result that would be accepted", () => {
  assert.doesNotMatch(SAMPLE, /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/, "never a class code");
  const [ja, en] = ["ja", "en"].map(l => cleanForm(sampleSurvey(l)));
  assert.equal(shapeChange(ja, en), null, "only the words differ, so answers stay when the language changes");
  assert.deepEqual(samplePack("ja").steps.map(s => [s.sid, s.exp]), samplePack("en").steps.map(s => [s.sid, s.exp]));
  for (const l of ["ja", "en"]) {
    const value = sampleValue("survey", l), r = checkAnswers(l === "ja" ? ja : en, parseValue(value));
    assert.deepEqual([r.ok, r.value], [true, value], l);
    const exp = samplePack(l).steps.find(s => s.exp !== "survey").exp;
    assert.ok(isResult(exp, sampleValue("exp", l)), `${exp}: ${sampleValue("exp", l)}`);
  }
});

test("one tab's try: the steps done, their text for the reaction paper, and from the start again", () => {
  const pack = samplePack("ja"), rows = () => { const d = sampleDone(pack); return pack.steps.map(step => ({ step, done: d[step.sid] || null })); };
  const time = () => "10:31", written = [...parseValue(sampleValue("survey", "ja")).q3].length;
  assert.deepEqual(sampleRecord(), {});
  assert.match(riapeTexts(pack, rows(), { time }).all, /未回答[\s\S]*未実施$/);
  recordSample("survey", sampleValue("survey", "ja"), 1);
  recordSample("exp", sampleValue("exp", "ja"), 2);
  assert.equal(riapeTexts(pack, rows(), { time }).all.split("\n").slice(1, 3).join("\n"),
    `① はじめのアンケート（アンケート）：送信 10:31\nQ1 4｜Q2 約2倍｜Q3 記述 ${written}字`);
  // The same answers in the other language
  assert.equal(sampleDone(samplePack("en")).survey.text, `Q1 4 | Q2 About twice as loud | Q3 text, ${written} chars`);
  localStorage.setItem("pc.survey.ans." + SAMPLE, "{}");
  resetSample();
  assert.deepEqual([sampleRecord(), localStorage.getItem("pc.survey.ans." + SAMPLE)], [{}, null]);
  sessionStorage.setItem("pc.lesson." + SAMPLE, "{broken");
  assert.deepEqual(sampleRecord(), {}, "a broken record reads as nothing done");
  resetSample();
});

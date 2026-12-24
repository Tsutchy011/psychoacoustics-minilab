// The example 授業パック (the top page's 見本を試す: lesson.html?preview=1): what students see in a lesson pack, from the
// first step to the reaction paper, for a teacher who wants to try it. Nothing is handed out or sent, and the server
// is not asked: the survey below runs in the survey page's preview (survey/?preview=1&p=sample), the experiment page
// runs as it does on its own (?preview=1&p=sample), and the reaction paper's button only says what it would do.
// js/lesson-bar.js (openSample) and js/lesson.js draw it.
//
// Kept in this tab only: sessionStorage pc.lesson.sample { done: { <step>: { at, value } } }. 見本を試す starts afresh.
// Text written here is the example's own content, in both languages (as sampleForm in js/survey/form.js).

import { FORM_V, SURVEY, cleanForm, checkAnswers, parseValue } from "./survey/form.js";
import { stepKind, surveySummary } from "./lesson-pack.js";

export const SAMPLE = "sample";                  // ?p= of the example's steps (class codes have 7 characters)
const EXP = "magnitude";
const KEY = "pc.lesson." + SAMPLE;
const WRITING = "pc.survey.ans." + SAMPLE;       // answers being written on the survey page (survey/answer.js)

/** The example's survey: asked before the experiment, with a guess that the experiment then puts to the test. */
export function sampleSurvey(lang = "ja") {
  const ja = lang !== "en";
  return {
    v: FORM_V,
    title: ja ? "はじめのアンケート" : "Before we start",
    desc: ja ? "ミニ実験の前に答えてください。1分ほどで終わります。" : "Answer this before the mini experiment. It takes about a minute.",
    quiz: { on: false, show: "teacher" },
    items: [
      { id: "q1", type: "scale", title: ja ? "前回の授業の内容を、どのくらい覚えていますか。" : "How well do you remember the last class?",
        vis: "live", lo: 1, hi: 5, loLabel: ja ? "ほとんど覚えていない" : "Hardly at all", hiLabel: ja ? "よく覚えている" : "Very well" },
      { id: "q2", type: "radio", title: ja ? "音圧レベルが 10 dB 上がると、音の大きさは何倍に感じられると思いますか。" : "When the sound level goes up by 10 dB, how much louder do you think it sounds?",
        vis: "after",
        options: [{ id: "a", label: ja ? "ほとんど変わらない" : "About the same" }, { id: "b", label: ja ? "約2倍" : "About twice as loud" },
          { id: "c", label: ja ? "約10倍" : "About ten times as loud" }, { id: "d", label: ja ? "わからない" : "Not sure" }] },
      { id: "q3", type: "paragraph", title: ja ? "今日の授業で知りたいことがあれば書いてください。" : "Is there anything you would like to learn today?", vis: "teacher" },
    ],
  };
}

/** The example pack, in the shape of js/lesson-pack.js packConfig (its steps are not class codes). */
export function samplePack(lang = "ja") {
  const ja = lang !== "en";
  return {
    title: ja ? "見本の授業：音の大きさ" : "Example class: loudness",
    lang: ja ? "ja" : "en",
    steps: [
      { sid: "survey", exp: SURVEY, title: sampleSurvey(lang).title },
      { sid: "exp", exp: EXP, title: "" },
    ],
    riape: { mode: "gform", form: "", entries: [{ entry: "", what: "all" }], includeSurvey: "summary" },
  };
}

/** An example of what a student sends in a step ("survey" or "exp"), to go on without answering or measuring. */
export function sampleValue(kind, lang = "ja") {
  // Ten loudness numbers in the order of the experiment's levels (experiments/magnitude/spec.js ORDER)
  if (kind !== "survey") return "20,3,10,40,5,18,2,35,11,6";
  const q3 = lang !== "en" ? "音の大きさを、どうやって測るのか知りたいです。" : "How can loudness be measured?";
  return checkAnswers(cleanForm(sampleSurvey(lang)), { q1: 4, q2: "b", q3 }).value;
}

// ---------------------------------------------------------------- this tab's try

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/** What was "sent" in this tab: { <step>: { at, value } }. */
export function sampleRecord() {
  let rec = null;
  try { rec = JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { rec = null; }
  const out = {};
  for (const [sid, d] of Object.entries(isObj(rec) && isObj(rec.done) ? rec.done : {})) {
    if (isObj(d) && typeof d.value === "string" && Number.isFinite(d.at)) out[sid] = { at: d.at, value: d.value };
  }
  return out;
}

export function recordSample(sid, value, at = Date.now()) {
  const done = { ...sampleRecord(), [sid]: { at, value: String(value) } };
  try { sessionStorage.setItem(KEY, JSON.stringify({ done })); } catch { /* blocked: the steps are not ticked */ }
}

/** From the start again: nothing sent, nothing written. */
export function resetSample() {
  try { sessionStorage.removeItem(KEY); } catch { /* blocked */ }
  try { localStorage.removeItem(WRITING); } catch { /* blocked */ }
}

/** The steps done in this tab, as js/lesson-bar.js doneOf gives them: { <step>: { at, text } }, in the pack's language. */
export function sampleDone(pack) {
  const rec = sampleRecord(), out = {};
  for (const s of pack.steps) {
    const d = rec[s.sid];
    if (!d) continue;
    const text = stepKind(s) === "survey" ? surveySummary(cleanForm(sampleSurvey(pack.lang)), parseValue(d.value) || {}, { lang: pack.lang }) : d.value;
    out[s.sid] = { at: d.at, text };
  }
  return out;
}

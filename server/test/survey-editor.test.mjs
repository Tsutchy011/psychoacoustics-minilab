// Tests for the survey editor's pure parts: the ready-made structures (survey/presets.js) and the
// printable keep-copy files (survey/keepfile.js), without a browser.
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForm, questions } from "../../js/survey/form.js";
import { PRESETS, PART_KINDS, DEFAULT_PARTS, buildForm, presetForm } from "../../survey/presets.js";
import { buildKeepFile, buildSetFile, readSurveyFile, KEEP_ID } from "../../survey/keepfile.js";
import words from "../../survey/i18n/edit.ja.js";

// A stand-in for DOMParser: finds the embedded data block by its id.
const parseHtml = html => ({
  getElementById(id) {
    const m = html.match(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`));
    return m ? { textContent: m[1] } : null;
  },
});
const w = k => k;   // page words are not needed for these checks

test("every preset makes a form that passes the checks, in both languages", () => {
  for (const lang of ["ja", "en"]) {
    for (const id of PRESETS) {
      const { form } = presetForm(id, lang);
      assert.doesNotThrow(() => cleanForm(form), `${id} (${lang})`);
    }
  }
});

test("the default builder rows: 4 graded choices, 1 short answer, 1 reaction for the teacher only", () => {
  const { form } = buildForm(DEFAULT_PARTS, { lang: "ja" });
  const f = cleanForm(form);
  const qs = questions(f);
  assert.equal(qs.length, 6);
  assert.deepEqual(qs.map(q => q.type), ["radio", "radio", "radio", "radio", "short", "paragraph"]);
  assert.equal(f.quiz.on, true);
  assert.ok(qs.slice(0, 4).every(q => q.vis === "live"));
  assert.equal(qs[5].vis, "teacher");
  assert.ok(f.items.some(it => it.type === "section"), "the reaction starts a new page");
});

test("構成から作る makes no pure tones: not a kind of the builder, and in no ready-made survey", () => {
  // 2026-12-20: a class answers together, and sounds come from the teacher's speaker (as the editor's ＋ buttons)
  assert.ok(!PART_KINDS.includes("tone"));
  const withTones = form => cleanForm(form).items.filter(it => it.media && it.media.kind === "tone").length;
  for (const lang of ["ja", "en"]) {
    for (const id of PRESETS) assert.equal(withTones(presetForm(id, lang).form), 0, `${id} (${lang})`);
    assert.equal(withTones(buildForm(PART_KINDS.map(kind => ({ kind, n: 2 })), { lang }).form), 0, `every kind (${lang})`);
    // a row of the old kind (from an older page) makes a multiple-choice question, without tones
    const old = cleanForm(buildForm([{ kind: "tone", n: 1 }], { lang }).form);
    assert.deepEqual(questions(old).map(q => q.type), ["radio"]);
    assert.equal(withTones(old), 0);
  }
  const lab = cleanForm(presetForm("lab", "ja").form);
  assert.deepEqual(lab.items.map(it => it.type), ["short", "radio", "scale", "paragraph"]);
});

test("a keep-copy file opens back to the same form; the embedded data is indented and safe", () => {
  const form = cleanForm({
    title: "</script><img src=x onerror=alert(1)> & テスト",
    quiz: { on: true, show: "teacher" },
    items: [
      { id: "q1", type: "radio", title: "どちらが高い？", options: [{ id: "a", label: "A" }, { id: "b", label: "B <b>" }],
        media: { kind: "tone", tones: [{ f: 1000, ms: 400, db: -20 }, { f: 1010, ms: 400, db: -20 }], gap: 300, labels: ["A", "B"] },
        key: { points: 2, answer: "b", explain: "B が 10 Hz 高い" } },
      { id: "q2", type: "paragraph", title: "感想\u2028改行" },
    ],
  });
  const html = buildKeepFile({ form, lang: "ja", w });
  assert.equal((html.match(/<\/script>/g) || []).length, 2, "the title cannot close the data block");
  const data = html.match(new RegExp(`id="${KEEP_ID}">([\\s\\S]*?)</script>`))[1];
  assert.ok(!/[<>&\u2028\u2029]/.test(data), "no raw <, >, & or line separators in the data");
  assert.match(data, /^\{\n  "schemaVersion": 1,/, "pretty-printed with schemaVersion first");
  assert.ok(!html.includes("<img src=x"), "typed text is escaped in the page");
  const back = readSurveyFile(html, parseHtml);
  assert.equal(back.kind, "form");
  assert.deepEqual(cleanForm(back.form), form);
});

test("a keep-copy says what was played, for the teacher: with the settings, which the sheet for students is printed without", () => {
  const form = cleanForm({ title: "環境音", items: [
    { id: "q1", type: "dropdown", title: "1番", options: [{ id: "a", label: "水" }], stimulus: "水を注ぐ音 <b>\n（雑音駆動音声）" },
    { id: "q2", type: "grid", title: "サイン波", rows: [{ id: "r1", label: "1番", stimulus: "無音を入れたもの" }, { id: "r2", label: "2番" }], cols: [{ id: "c", label: "続いて聞こえた" }] },
    { id: "q3", type: "short", title: "感想" }] });
  const say = (k, v = {}) => (words[k.replace(/^sve\./, "")] || k).replace(/\{(\w+)\}/g, (_, n) => v[n]);
  const html = buildKeepFile({ form, lang: "ja", w: say });
  const told = [...html.replace(/<\/?(?:span|wbr)[^>]*>|[\u200b\u2060]/g, "").matchAll(/<p class="info">(どんな音だったか[^<]*)<\/p>/g)].map(m => m[1]);
  assert.deepEqual(told, ["どんな音だったか：水を注ぐ音 &lt;b&gt;\n（雑音駆動音声）", "どんな音だったか（1番）：無音を入れたもの"]);
  assert.match(html, /body\.hide-key \.key, body\.hide-key \.info \{ display: none !important; \}/);
  assert.deepEqual(cleanForm(readSurveyFile(html, parseHtml).form), form);
});

test("a template-set file opens back to the same set", () => {
  const a = cleanForm(presetForm("lecture", "ja").form);
  const b = cleanForm(presetForm("quiz", "ja").form);
  const set = { name: "音響音声学のリアペセット", templates: [{ name: "第1回", form: a }, { name: "第2回", form: b }] };
  const html = buildSetFile({ set, lang: "ja", w });
  const back = readSurveyFile(html, parseHtml);
  assert.equal(back.kind, "set");
  assert.equal(back.set.name, set.name);
  assert.deepEqual(back.set.templates.map(t => t.name), ["第1回", "第2回"]);
  assert.deepEqual(back.set.templates.map(t => cleanForm(t.form)), [a, b]);
});

test("older JSON exports and broken or unrelated files", () => {
  const form = cleanForm(presetForm("sample", "ja").form);
  assert.deepEqual(cleanForm(readSurveyFile(JSON.stringify(form, null, 2), parseHtml).form), form);
  assert.throws(() => readSurveyFile("<!doctype html><p>関係のないページ</p>", parseHtml));
  assert.throws(() => readSurveyFile(`<!doctype html><script type="application/json" id="${KEEP_ID}">{"form":{oops</script>`, parseHtml));
});

// A browser in which a teacher has worked for a while, for the tests of 教員コード (sync-store.test.mjs, sync.test.mjs): two
// subjects with weeks, saved surveys, one that is only in the editor, a pack in preparation, template sets, handouts that are
// open, copies of older ones, a results page with all that a teacher does there, and what the same person did as a student.
import { cleanForm } from "../../../js/survey/form.js";
import { keepHandout } from "../../../js/kept.js";
import { writeSessions } from "../../../js/sessions.js";
import { addSubject, memoryStorage, putSurvey, readLibrary } from "../../../survey/saved.js";
import { makeSet, writeSets } from "../../../survey/sets.js";
import { DRAFT_KEY, addTopic, change, fillTopics, handedOut, putPlan } from "../../../js/workspace.js";

export const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 26, 3, 0);

export const surveyForm = (title, n = 1) => cleanForm({ title,
  items: [{ id: "q1", type: "radio", title: "理解できましたか", options: [{ id: "a", label: "はい" }, { id: "b", label: "いいえ" }] }, ...Array.from({ length: n }, (_, i) => ({ id: `q${i + 2}`, type: "paragraph", title: `${title} 自由記述 ${i + 1}` }))] });
/** What students wrote, or what only they and this teacher may know: must never be in anything that is sent. */
export const SECRET = "学生の回答そのまま";
/** The results page of a survey handed out: categories, analyses, figures, picks, a summary, answers put into categories by hand. */
export const resultsState = () => ({ v: 1, whole: 1,
  q: {
    q2: { view: "cats", cats: [{ id: "c1a2b3", name: "音の大きさ", kw: "大き うるさ" }, { id: "cxyz", name: "その他", kw: "" }], man: { "device-1": ["c1a2b3", `${SECRET} 1`] }, picks: [`${SECRET} 2`], summary: `${SECRET} 3`, show: { picks: true, summary: true }, hide: [`${SECRET} 4`] },
    q1: { view: "bars", cats: [], show: { bars: true } },
  },
  an: [{ id: "a1", title: "理解度別", of: "q1", by: "", conds: [], note: "全体の傾向" }],
  figs: [
    { id: "g1", of: ["q1"], by: "", kind: "bar", names: { "q1=a": "理解できた", q2: "感想" }, hide: ["q1=b"], order: [], mark: ["q1=a"], where: [], title: "図 1", note: "棒グラフ" },
    { id: "g2", of: ["q2"], by: "", kind: "bar", names: { [`q2=${SECRET} 5`]: "短く" }, hide: [`q2=${SECRET} 6`], order: [`q2=${SECRET} 7`], mark: [], where: [{ v: "q2", is: [`${SECRET} 8`] }], title: "図 2", note: "" },
  ],
});
/** Not the teacher's: what this person did as a student, and the settings of this browser. None of it is ever touched. */
const OTHERS = { "pc.lang": '"ja"', "pc.theme": "dark", "pc.dev.sv22222": '"dev-1"', "pc.survey.ans.sv22222": `{"q2":"${SECRET} 9"}`, "pc.pending": `[{"value":"${SECRET} 10"}]`, "pc.exp.srm": "{}", "pc.survey.preview": "{}", "other.site": "x" };

export function teacherBrowser() {
  const st = memoryStorage();
  for (const [k, v] of Object.entries(OTHERS)) st.setItem(k, v);
  const session = (sid, exp, title, more = {}) => ({ sid, key: `KEY-OF-${sid}-0123456789`, exp, title, created_at: NOW - DAY, expires_at: NOW + 29 * DAY, n: 0, ...more });
  const old = { lang: "ja", days: 30 }, RIAPE = { mode: "none", includeSurvey: "summary" };
  const { lib } = readLibrary(st), a = addSubject(lib, "聴覚心理学").subject.id, b = addSubject(lib, "音響学").subject.id;
  const id = {};
  // Written by the same code as on the pages
  const must = r => { if (!r.ok) throw new Error("the fixture does not fit: " + JSON.stringify(r)); return r.value; };
  id.a = a; id.b = b;
  const steps = must(change(d => {
    Object.assign(d.lib, lib);
    d.lib.subjects.forEach((s, i) => { s.created_at = NOW - (90 - i) * DAY; });
    fillTopics(d.ws, a, 3, n => `第${n}回`, NOW - 80 * DAY);
    id.week = addTopic(d.ws, b, "第1回 音の性質", NOW - 70 * DAY).topic?.id || d.ws.topics.at(-1).id;
    const put = (key, title, subject, n, days) => { id[key] = putSurvey(d.lib, { subject, title, form: surveyForm(title, n), now: NOW - days * DAY }).entry.id; };
    put("one", "第11回 ふりかえり", a, 2, 9);
    put("two", "第12回 ふりかえり", a, 3, 5);
    put("three", "予習", b, 1, 3);
    const w = d.ws.topics.filter(t => t.subject === a);
    d.ws.place["f:" + id.one] = { subject: a, topic: w[0].id, at: NOW - 9 * DAY };
    d.ws.place["f:" + id.three] = { subject: b, topic: id.week, at: NOW - 3 * DAY, own: 1 };
    id.plan = putPlan(d.ws, { kind: "pack", exp: "pack", title: "第3回 授業パック", place: { subject: a, topic: w[2].id },
      set: { ...old, steps: [{ src: "exp", exp: "srm", title: "" }, { src: "survey", exp: "survey", title: "ふりかえり", fid: id.two, form: d.lib.surveys.find(e => e.id === id.two).form }], riape: RIAPE } }, NOW - 2 * DAY).id;
    return d.lib.surveys.map(e => e.form);
  }, st));
  const [three, two, one] = steps;
  keepHandout({ sid: "ayear22", exp: "survey", title: "", ...old, at: NOW - 40 * DAY, form: one }, st);
  keepHandout({ sid: "exp2222", exp: "streaming", title: "第11回", ...old, at: NOW - 40 * DAY }, st);
  keepHandout({ sid: "sv22222", exp: "survey", title: "聴覚心理学（金3）", ...old, at: NOW - DAY, form: two }, st);
  keepHandout({ sid: "pack333", exp: "pack", title: "第13回 授業パック", ...old, at: NOW - DAY,
    pack: { steps: [{ sid: "stepa33", exp: "survey", title: "ふりかえり", form: three }, { sid: "stepb33", exp: "srm", title: "" }], riape: RIAPE } }, st);
  writeSessions([session("pack333", "pack", "第13回 授業パック"), session("stepa33", "survey", "第13回 授業パック", { pack: "pack333" }), session("stepb33", "srm", "第13回 授業パック", { pack: "pack333" }),
    session("sv22222", "survey", "聴覚心理学（金3）", { n: 32 }), session("exp3333", "srm", "第9回", { closed: 1, kv: 2 })], { set: (k, v) => st.setItem(k, JSON.stringify(v)) });
  must(change(d => { handedOut(d, "sv22222", { from: "f:" + id.two }, NOW - DAY); handedOut(d, "exp3333", { place: { subject: b, topic: id.week } }, NOW - DAY); }, st));
  writeSets([makeSet("リアペ", [{ name: "感想", form: surveyForm("感想") }, { name: "質問", form: surveyForm("質問", 2) }]), makeSet("国試", [{ name: "一問一答", form: surveyForm("一問一答") }])].map((s, i) => ({ ...s, id: ["setone", "settwo"][i], created_at: NOW - i * DAY, updated_at: NOW - i * DAY })), st);
  st.setItem("pc.survey.panel.sv22222", JSON.stringify(resultsState()));
  st.setItem("pc.report.sv22222", JSON.stringify({ note: "静かな部屋で、各自のイヤホンを使用した。" }));
  st.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: surveyForm("次回の予告", 2), savedId: "", base: "", out: null, bulk: "", created: NOW - 3600_000, at: NOW - 1800_000, place: { subject: a, topic: "" }, prov: [] }));
  return { st, id, others: OTHERS };
}

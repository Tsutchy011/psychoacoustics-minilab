// Ready-made structures for the survey editor (survey/edit.html: 構成から作る), and the built-in template set.
//   presetForm(id, lang)        → { form, prov }   one of PRESETS: a whole survey in one click
//   buildForm(parts, opts)      → { form, prov }   counts of question kinds, in order, with section breaks
// Titles that only say what goes there ("Multiple-choice question 2") are provisional: their item ids come back
// in `prov` ("form" for the survey title), and the editor selects such a title when its box is entered, so that
// typing replaces it. Options are "Option 1" … for the same reason (the editor selects those labels too).
// Text written here goes into the survey itself (as in sampleForm of js/survey/form.js); the words of the page
// (names of the presets and kinds) are in survey/i18n/edit.*.js. Pure: no DOM, no storage.

import { FORM_V, LIMITS, blankItem, newId, sampleForm } from "../js/survey/form.js";

export const PRESETS = ["quiz", "lecture", "lab", "blank", "sample"];
// Kinds of the builder: 選択式 (radio, marked in a quiz), チェックボックス, 記述式 (short), 自由リアクション
// (paragraph, teacher only), 均等目盛 (1–5 scale) and 純音つき設問 (radio with two tones, A and B).
export const PART_KINDS = ["choice", "short", "reaction", "scale", "tone", "checkbox"];
export const PART_MAX = 20;          // questions of one kind in one row of the builder
export const PARTS_MAX = 12;         // rows of the builder
export const GRADED_KINDS = ["choice", "checkbox", "short"];
// The row a new builder starts with: the usual quiz of a lecture.
export const DEFAULT_PARTS = [{ kind: "choice", n: 4 }, { kind: "short", n: 1 }, { kind: "reaction", n: 1, sec: true }];

const WORDS = {
  ja: {
    choice: k => `選択式の問題 ${k}`,
    checkbox: k => `チェックボックスの問題 ${k}`,
    short: k => `記述式の問題 ${k}`,
    reaction1: "今日の授業について、感想や質問を自由に書いてください。",
    reaction: k => `自由記述 ${k}`,
    scale: k => `5段階で答える質問 ${k}`,
    scaleLo: "あてはまらない",
    scaleHi: "あてはまる",
    tone: k => `A と B の音を聞いて答える問題 ${k}`,
    opt: i => `選択肢 ${i}`,
    head: { choice: "選択式", checkbox: "チェックボックス", short: "記述式", reaction: "自由リアクション", scale: "5段階の質問", tone: "音を聞いて答える問題" },
  },
  en: {
    choice: k => `Multiple-choice question ${k}`,
    checkbox: k => `Checkbox question ${k}`,
    short: k => `Short-answer question ${k}`,
    reaction1: "Write any comments or questions about today's class.",
    reaction: k => `Free comment ${k}`,
    scale: k => `Rating question ${k} (1 to 5)`,
    scaleLo: "Disagree",
    scaleHi: "Agree",
    tone: k => `Listen to A and B and answer (question ${k})`,
    opt: i => `Option ${i}`,
    head: { choice: "Multiple choice", checkbox: "Checkboxes", short: "Short answer", reaction: "Free comments", scale: "Rating", tone: "Listening" },
  },
};
const wordsOf = lang => (lang === "en" ? WORDS.en : WORDS.ja);

const clampInt = (v, lo, hi, dflt) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};

/** Ids for one form: items get ids not used before; options get ids unique within their item. */
function maker(lang) {
  const taken = new Set();
  const item = type => {
    const it = blankItem(type, taken, lang);
    taken.add(it.id);
    return it;
  };
  const options = (it, labels) => {
    const ids = new Set();
    it.options = labels.map(label => {
      const id = newId(ids, 3);
      ids.add(id);
      return { id, label };
    });
    return it;
  };
  return { item, options };
}

const TWO_TONES = (f2 = 1100) => ({
  kind: "tone", tones: [{ f: 1000, ms: 500, db: -20 }, { f: f2, ms: 500, db: -20 }], gap: 400, labels: ["A", "B"],
});

/** One question of a builder kind; `k` counts the questions of that kind (1, 2 …). */
function question(kind, k, mk, w, quiz) {
  const opts4 = [1, 2, 3, 4].map(w.opt);
  let it, prov = true;
  if (kind === "choice" || kind === "checkbox") {
    it = mk.options(mk.item(kind === "choice" ? "radio" : "checkbox"), opts4);
    it.title = w[kind](k);
    it.vis = "live";
  } else if (kind === "short") {
    it = mk.item("short");
    it.title = w.short(k);
    it.vis = "teacher";
  } else if (kind === "reaction") {
    it = mk.item("paragraph");
    it.title = k === 1 ? w.reaction1 : w.reaction(k);
    prov = k !== 1;
    it.vis = "teacher";
  } else if (kind === "scale") {
    it = mk.item("scale");
    Object.assign(it, { title: w.scale(k), lo: 1, hi: 5, loLabel: w.scaleLo, hiLabel: w.scaleHi, vis: "live" });
  } else {
    it = mk.options(mk.item("radio"), ["A", "B"]);
    Object.assign(it, { title: w.tone(k), media: TWO_TONES(), vis: "live" });
  }
  if (quiz && GRADED_KINDS.includes(kind)) it.key = { points: 1 };
  return { it, prov };
}

/** Whether the builder's rows make a quiz by default: when they hold multiple-choice questions. */
export const quizByDefault = parts => (Array.isArray(parts) ? parts : []).some(p => p && p.kind === "choice" && clampInt(p.n, 0, PART_MAX, 0) > 0);

/** The number of questions the rows make (sections not counted) and of items in all. */
export function partsCount(parts) {
  let q = 0, items = 0;
  for (const p of Array.isArray(parts) ? parts : []) {
    const n = clampInt(p && p.n, 0, PART_MAX, 0);
    if (!n) continue;
    if (p.sec && items) items++;
    q += n;
    items += n;
  }
  return { questions: q, items };
}

/**
 * A form from the builder's rows: [{ kind, n, sec }], in order. `sec` starts a new section (a new page) before
 * the row, headed with the kind's name; before the first question it is left out (page 1 is the top of the form).
 * opts: lang, quiz (true/false; null = on when there are multiple-choice questions), title, desc.
 * Items beyond LIMITS.items are left out.
 */
export function buildForm(parts, { lang = "ja", quiz = null, title = "", desc = "" } = {}) {
  const w = wordsOf(lang), mk = maker(lang);
  const on = quiz == null ? quizByDefault(parts) : !!quiz;
  const items = [], prov = [], count = {};
  for (const p of (Array.isArray(parts) ? parts : []).slice(0, PARTS_MAX)) {
    const kind = PART_KINDS.includes(p && p.kind) ? p.kind : "choice";
    const n = clampInt(p && p.n, 0, PART_MAX, 0);
    if (!n) continue;
    if (p.sec && items.length && items.length < LIMITS.items) {
      const s = mk.item("section");
      s.title = w.head[kind];
      items.push(s);
    }
    for (let i = 0; i < n && items.length < LIMITS.items; i++) {
      count[kind] = (count[kind] || 0) + 1;
      const q = question(kind, count[kind], mk, w, on);
      items.push(q.it);
      if (q.prov) prov.push(q.it.id);
    }
  }
  return { form: { v: FORM_V, title, desc, quiz: { on, show: "teacher" }, items }, prov };
}

/** A whole survey in one click. Unknown ids give the blank survey. */
export function presetForm(id, lang = "ja") {
  const ja = lang !== "en", w = wordsOf(lang);
  if (id === "sample") return { form: sampleForm(ja ? "ja" : "en"), prov: [] };
  if (id === "quiz") {
    const r = buildForm(DEFAULT_PARTS, {
      lang, quiz: true,
      title: ja ? "第◯回 小テスト" : "Quiz for class ◯",
      desc: ja ? "問題に答えてから、最後のページに授業の感想や質問を書いてください。" : "Answer the questions, then write your comments or questions on the last page.",
    });
    r.prov.push("form");
    return r;
  }
  const mk = maker(lang);
  const q = (type, title, more = {}) => Object.assign(mk.item(type), { title }, more);
  const choice = (type, title, labels, more = {}) => Object.assign(mk.options(mk.item(type), labels), { title }, more);
  if (id === "lecture") {
    return {
      form: {
        v: FORM_V,
        title: ja ? "第◯回 講義のふりかえり" : "Class ◯: a quick look back",
        desc: ja ? "名前は書かないでください。1〜2分で終わります。" : "Please do not write your name. It takes a minute or two.",
        quiz: { on: false, show: "teacher" },
        items: [
          q("scale", ja ? "今日の内容は、どのくらい理解できましたか。" : "How well did you understand today's topic?", {
            required: true, vis: "live", lo: 1, hi: 5,
            loLabel: ja ? "ほとんど理解できなかった" : "Hardly at all", hiLabel: ja ? "よく理解できた" : "Very well",
          }),
          choice("radio", ja ? "授業の進み方はどうでしたか。" : "How was the pace of the class?",
            ja ? ["速すぎた", "ちょうどよかった", "遅すぎた"] : ["Too fast", "About right", "Too slow"], { vis: "live" }),
          choice("checkbox", ja ? "難しかったところを選んでください（いくつでも）。" : "Which parts were hard? (choose any)",
            [1, 2, 3].map(w.opt), { vis: "live", other: true }),
          q("paragraph", ja ? "今日の授業でわかったことを、自分の言葉で1〜2文で書いてください。" : "In one or two sentences of your own, what did you learn today?", { vis: "teacher" }),
          q("paragraph", ja ? "質問や感想があれば書いてください。" : "Any questions or comments?", { vis: "teacher" }),
        ],
      },
      prov: ["form"],
    };
  }
  if (id === "lab") {
    return {
      form: {
        v: FORM_V,
        title: ja ? "ミニ実験のふりかえり" : "Mini experiment: a look back",
        desc: ja ? "実験の結果と、気づいたことを記録します。" : "Record your result and what you noticed.",
        quiz: { on: false, show: "teacher" },
        items: [
          q("short", ja ? "あなたの測定結果（数値）を入力してください。" : "Enter your measured result (a number).", { vis: "after", valid: { kind: "number" } }),
          choice("radio", ja ? "結果は、教科書の値と比べてどうでしたか。" : "How did your result compare with the textbook value?",
            ja ? ["ほぼ同じ", "大きかった", "小さかった", "わからない"] : ["About the same", "Larger", "Smaller", "Not sure"], { vis: "after" }),
          choice("radio", ja ? "A と B のどちらの音が高く聞こえましたか。" : "Which sounded higher, A or B?", ["A", "B"], { vis: "live", media: TWO_TONES(1050) }),
          q("scale", ja ? "実験の手順はわかりやすかったですか。" : "Was the procedure easy to follow?", {
            vis: "live", lo: 1, hi: 5, loLabel: ja ? "わかりにくかった" : "Hard to follow", hiLabel: ja ? "わかりやすかった" : "Easy to follow",
          }),
          q("paragraph", ja ? "実験をして気づいたことや、疑問に思ったことを書いてください。" : "Write what you noticed or wondered about during the experiment.", { vis: "teacher" }),
        ],
      },
      prov: [],
    };
  }
  return { form: { v: FORM_V, title: "", desc: "", quiz: { on: false, show: "teacher" }, items: [mk.item("radio")] }, prov: [] };
}

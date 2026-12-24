// 授業パック (lesson packs): the surveys and mini experiments of one class behind one student link, and the text
// that students send to the class's reaction paper (リアペ) at the end.
// Pure: no DOM, no storage. Used by the server (server/src/index.js: checking a pack), the trial server
// (js/demo-server.js), the student pages (js/lesson.js, js/lesson-bar.js) and the teacher's page (js/pack-admin.js).
//
// A pack is a session with exp "pack". Its config, as the server keeps it and gives it to students:
//   { title, lang, steps: [{ sid, exp, title }], waits?: [{ before, note, open }],
//     riape: { mode, form?, entries?, url?, label?, includeSurvey } }
//   title    the heading of the stepper on every student page ("" : 「授業パック」)
//   steps    the class codes of surveys (exp "survey") and mini experiments, in order; `exp` is filled in by the server
//   waits    where students wait for the teacher (「しばらくお待ちください」), in order; left out when there are none
//            before: the code of the step that follows, or "end" (the reaction paper); note: a line for the waiting
//            page; open: the teacher has let students go on
//   riape    mode "none" | "gform" (a Google Form, filled in in advance) | "page" (another page: copy, then open)
//            entries (gform): [{ entry, what }], what "all" (everything in one field) | "exp" | "survey"
//            includeSurvey: "summary" (the answers, short) | "status" (sent or not) | "none"
// Text written here goes to the teacher's form (as in survey/presets.js, the survey itself): both languages are here.

import { questions, isOther, otherText, scoreOf } from "./survey/form.js";

export const PACK = "pack";
export const PACK_LIMITS = Object.freeze({
  steps: 10,          // steps of one pack
  title: 80,          // the pack's name (as any class title)
  stepTitle: 40,      // a step's name in the list of steps
  entries: 3,         // fields of the Google Form that the pack fills in
  label: 40,          // the name of another submission page
  note: 120,          // the line on a waiting page
  url: 500,           // its address
  urlBudget: 2000,    // the longest Google Form link the pack makes (characters)
  short: 20,          // a short answer in the text, at most
  choice: 24,         // a choice's words in the text, at most (12 when the link would be too long)
});
export const RIAPE_MODES = Object.freeze(["none", "gform", "page"]);
export const ENTRY_WHAT = Object.freeze(["all", "exp", "survey"]);
export const INCLUDE = Object.freeze(["summary", "status", "none"]);

export const END = "end";          // the last stop of a pack: the reaction paper (or, without one, the summary)

const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
const GFORM_RE = /^[A-Za-z0-9_-]{10,120}$/;
const ENTRY_RE = /^\d{4,12}$/;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

export class PackError extends Error {
  constructor(code, at = null) {
    super(code);
    this.code = code;
    this.at = at;
  }
}

/** One line of plain text: control characters become spaces, at most `max` characters (code points). */
export function line(v, max) {
  if (typeof v !== "string") return "";
  const one = v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s{2,}/g, " ").trim();
  return [...one].slice(0, max).join("").trim();
}

const cut = (s, max) => {
  const a = [...String(s)];
  return a.length > max ? a.slice(0, Math.max(1, max - 1)).join("") + "…" : a.join("");
};

// ---------------------------------------------------------------- checking a pack

/**
 * The reaction paper's settings. strict: a wrong setting throws PackError (when a teacher makes or changes a pack);
 * otherwise it becomes "none" (when reading a stored pack).
 */
export function cleanRiape(raw, strict = false) {
  const r = isObj(raw) ? raw : {};
  const includeSurvey = INCLUDE.includes(r.includeSurvey) ? r.includeSurvey : "summary";
  const none = { mode: "none", includeSurvey };
  const bad = code => {
    if (strict) throw new PackError(code);
    return none;
  };
  if (r.mode === "gform") {
    const form = typeof r.form === "string" ? r.form.trim() : "";
    if (!GFORM_RE.test(form)) return bad("riape_form");
    const list = Array.isArray(r.entries) ? r.entries : [];
    if (!list.length || list.length > PACK_LIMITS.entries) return bad("riape_entries");
    const entries = [];
    for (const e of list) {
      const entry = isObj(e) && (typeof e.entry === "string" || typeof e.entry === "number") ? String(e.entry).trim() : "";
      const what = isObj(e) ? e.what : "";
      if (!ENTRY_RE.test(entry) || !ENTRY_WHAT.includes(what)) return bad("riape_entries");
      if (entries.some(x => x.entry === entry || x.what === what)) return bad("riape_entries");
      entries.push({ entry, what });
    }
    // "Everything in one field" is that field alone.
    if (entries.length > 1 && entries.some(x => x.what === "all")) return bad("riape_entries");
    return { mode: "gform", form, entries, includeSurvey };
  }
  if (r.mode === "page") {
    const raw = typeof r.url === "string" ? r.url.trim() : "";
    let u = null;
    try { u = /^https:\/\//i.test(raw) && raw.length <= PACK_LIMITS.url ? new URL(raw) : null; } catch { u = null; }
    if (!u || u.protocol !== "https:" || !u.hostname || u.username || u.password || u.href.length > PACK_LIMITS.url) return bad("riape_url");
    const out = { mode: "page", url: u.href, includeSurvey };
    const label = line(r.label, PACK_LIMITS.label);
    if (label) out.label = label;
    return out;
  }
  if (r.mode !== undefined && r.mode !== "none") return bad("riape_mode");
  return none;
}

/** The waiting pages for these steps, in order (one before each step at most, and one before the end). strict: a wait
 *  before something that is not in the pack throws PackError; otherwise it is left out. */
function cleanWaits(raw, steps, strict = false) {
  const list = Array.isArray(raw) ? raw : [];
  if (strict && raw !== undefined && !Array.isArray(raw)) throw new PackError("bad_wait");
  const at = new Map();
  list.forEach((w, i) => {
    const before = isObj(w) && typeof w.before === "string" ? w.before.trim().toLowerCase() : "";
    const pos = before === END ? steps.length : steps.findIndex(s => s.sid === before);
    if (pos < 0 || !before) { if (strict) throw new PackError("bad_wait", i); return; }
    if (!at.has(pos)) at.set(pos, { before, note: line(w.note, PACK_LIMITS.note), open: w.open === true });
  });
  return [...at.keys()].sort((a, b) => a - b).map(pos => at.get(pos));
}
/** { waits } for a pack's settings, or nothing when there are none. */
const withWaits = waits => (waits.length ? { waits } : {});

/**
 * The steps and the reaction paper as a teacher sends them → { steps: [{ sid, title }], waits?, riape }.
 * Throws PackError (code, at = the step's index) when something is wrong. Whether the codes exist is the server's
 * to check (it also writes each step's `exp`).
 */
export function cleanPack(raw) {
  if (!isObj(raw)) throw new PackError("bad_pack");
  const list = raw.steps;
  if (!Array.isArray(list) || !list.length) throw new PackError("no_steps");
  if (list.length > PACK_LIMITS.steps) throw new PackError("too_many_steps");
  const seen = new Set();
  const steps = list.map((s, i) => {
    const sid = isObj(s) && typeof s.sid === "string" ? s.sid.trim().toLowerCase() : "";
    if (!SID_RE.test(sid)) throw new PackError("bad_step", i);
    if (seen.has(sid)) throw new PackError("same_step", i);
    seen.add(sid);
    return { sid, title: line(s.title, PACK_LIMITS.stepTitle) };
  });
  return { steps, ...withWaits(cleanWaits(raw.waits, steps, true)), riape: cleanRiape(raw.riape, true) };
}

/** A pack as stored or received (never throws): { title, lang, steps: [{ sid, exp, title }], waits?, riape }. */
export function packConfig(raw) {
  const c = isObj(raw) ? raw : {};
  const steps = [];
  for (const s of Array.isArray(c.steps) ? c.steps : []) {
    if (!isObj(s) || !SID_RE.test(s.sid) || steps.some(x => x.sid === s.sid)) continue;
    steps.push({ sid: s.sid, exp: typeof s.exp === "string" && /^[a-z_]{1,40}$/.test(s.exp) ? s.exp : "", title: line(s.title, PACK_LIMITS.stepTitle) });
    if (steps.length >= PACK_LIMITS.steps) break;
  }
  return { title: line(c.title, PACK_LIMITS.title), lang: c.lang === "en" ? "en" : "ja", steps, ...withWaits(cleanWaits(c.waits, steps)), riape: cleanRiape(c.riape) };
}

// ---------------------------------------------------------------- waiting for the teacher

/** The place of a wait in the pack: the index of the step after it (the number of steps: before the end). */
export const waitPos = (pack, w) => (w.before === END ? pack.steps.length : pack.steps.findIndex(s => s.sid === w.before));

/** What holds students back from step i (i = the number of steps: from the end): the first wait up to there that the
 *  teacher has not opened, or null. */
export const holdAt = (pack, i) => (pack.waits || []).find(w => !w.open && waitPos(pack, w) <= i) || null;

/** The wait that the teacher opens next, or null (none, or all open). */
export const nextWait = pack => (pack.waits || []).find(w => !w.open) || null;

/** Open the wait before a step (and those before it: students come through them), or close that one again.
 *  → the pack with its new waits, or null when there is no such wait. */
export function setWait(pack, before, open) {
  const waits = pack.waits || [], k = waits.findIndex(w => w.before === before);
  if (k < 0) return null;
  return { ...pack, waits: waits.map((w, i) => ({ ...w, open: i === k ? !!open : w.open || (!!open && i < k) })) };
}

// ---------------------------------------------------------------- adding what was handed out in another browser

const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * What a teacher pastes to add a handout made elsewhere: a class code, a student link, or the teacher URL
 * (share.html#s=…&k=…), also inside other words → { sid, key }, or null when there is no code in it.
 * key "": the step can be added, but its results do not open with it.
 */
export function readHandout(raw) {
  const s = String(raw == null ? "" : raw).normalize("NFKC").trim();
  const at = name => { const m = s.match(new RegExp(`[?#&]${name}=([^&#\\s]+)`)); return m ? m[1] : ""; };
  const code = v => { const c = v.toLowerCase().replace(/[^0-9a-z]/g, ""); return SID_RE.test(c) ? c : ""; };
  const inLink = ["s", "open", "p"].map(at).find(Boolean);        // of a step opened in a pack (s, p): the step
  if (inLink) {
    const sid = code(inLink), key = at("k");
    return sid ? { sid, key: at("s") && KEY_RE.test(key) ? key : "" } : null;
  }
  // Typed by hand (K7M 3X9P), or a line such as 「参加コード：k7m3x9p」
  const words = [...new Set(s.toLowerCase().split(/[^0-9a-z]+/).filter(w => SID_RE.test(w)))];
  const sid = code(s) || (words.length === 1 ? words[0] : "");
  return sid ? { sid, key: "" } : null;
}

/** A step's kind: "survey" or "exp" (a mini experiment). */
export const stepKind = step => (step && step.exp === "survey" ? "survey" : "exp");

// ---------------------------------------------------------------- the text for the reaction paper

const MARKS = "①②③④⑤⑥⑦⑧⑨⑩";
const TEXT = {
  ja: {
    kind: { survey: "アンケート", exp: "ミニ実験" },
    mark: i => MARKS[i] || `(${i + 1})`,
    step: (mark, title, kind) => `${mark} ${title}（${kind}）`,
    stepBare: (mark, title) => `${mark} ${title}`,
    state: (head, s) => `${head}：${s}`,
    sent: time => `送信 ${time}`,
    // Not done: "未実施" is what the experiments' Google Form checks accept (js/formats.js NOT_DONE), and what the
    // results page counts as "not done" when the form's answers are pasted there.
    notDone: { survey: "未回答", exp: "未実施" },
    score: (got, max) => `得点 ${got}/${max}`,
    text: n => `記述 ${n}字`,
    grid: "回答あり",
    join: "｜",
    list: "、",
  },
  en: {
    kind: { survey: "survey", exp: "mini experiment" },
    mark: i => `${i + 1}.`,
    step: (mark, title, kind) => `${mark} ${title} (${kind})`,
    stepBare: (mark, title) => `${mark} ${title}`,
    state: (head, s) => `${head}: ${s}`,
    sent: time => `sent ${time}`,
    notDone: { survey: "not answered", exp: "N/A" },
    score: (got, max) => `score ${got}/${max}`,
    text: n => `text, ${n} ${n === 1 ? "char" : "chars"}`,
    grid: "answered",
    join: " | ",
    list: ", ",
  },
};
const wordsOf = lang => (lang === "en" ? TEXT.en : TEXT.ja);
export { wordsOf as riapeWords };

/** One answer, short. "" when not answered. */
function answerShort(q, a, W, choiceMax) {
  if (a == null || a === "") return "";
  const label = id => {
    if (isOther(id)) return cut(otherText(id), PACK_LIMITS.short);
    const o = (q.options || []).find(x => x.id === id);
    return cut(o ? o.label : id, choiceMax);
  };
  switch (q.type) {
    case "radio":
    case "dropdown":
      return typeof a === "string" ? label(a) : "";
    case "checkbox":
      return Array.isArray(a) ? a.map(label).filter(Boolean).join(W.list) : "";
    case "scale":
    case "rating":
      return String(a);
    case "short":
      return cut(line(String(a), 400), PACK_LIMITS.short);
    case "paragraph": {
      const n = [...String(a).trim()].length;
      return n ? W.text(n) : "";
    }
    case "grid":
    case "checkgrid":
      return isObj(a) && Object.keys(a).length ? W.grid : "";
    case "date":
      return String(a).replace("T", " ");
    default:
      return String(a);
  }
}

/**
 * One student's survey answers in one line: "Q1 4｜Q2 ちょうどよかった｜Q3 用語、グラフの読み方｜Q4 記述 42字".
 * Questions are numbered as in the editor (Q1 …); unanswered ones are left out. keys: the quiz keys the student
 * received on sending (a quiz that shows its answers at once): the score comes first.
 */
export function surveySummary(form, answers, { lang = "ja", keys = null, choiceMax = PACK_LIMITS.choice } = {}) {
  const W = wordsOf(lang);
  const a = isObj(answers) ? answers : {};
  const parts = [];
  const s = keys ? scoreOf(form, a, keys) : null;
  if (s) parts.push(W.score(s.got, s.max));
  questions(form).forEach((q, i) => {
    const v = answerShort(q, a[q.id], W, choiceMax);
    if (v) parts.push(`Q${i + 1} ${v}`);
  });
  return parts.join(W.join);
}

/** A summary made shorter: each answer to `max` characters. */
function shorter(summary, W, max) {
  return String(summary).split(W.join).map(p => {
    const m = p.match(/^(Q\d+ )([\s\S]*)$/);
    return m ? m[1] + cut(m[2], max) : p;
  }).join(W.join);
}

const pad2 = n => String(n).padStart(2, "0");
/** "10:31" in this device's time. */
export const clock = at => { const d = new Date(at); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

/**
 * The texts for the reaction paper.
 * rows: one per step, in order: { step, done: { at, text } | null } (text = the survey's summary or the experiment's
 *   result string).
 * opts: level 0 as written, 1 shorter answers, 2 surveys as "sent" only; time: at → "10:31".
 * Returns { all, exp, survey }: everything (with the pack's name on the first line), the experiments only (one
 * experiment: its result string alone, as the experiment pages send it), the surveys only.
 */
export function riapeTexts(pack, rows, { level = 0, time = clock } = {}) {
  const W = wordsOf(pack.lang);
  const include = (pack.riape && pack.riape.includeSurvey) || "summary";
  const lines = { all: [line(pack.title, PACK_LIMITS.title)].filter(Boolean), exp: [], survey: [] };
  const exps = rows.filter(r => stepKind(r.step) === "exp");
  rows.forEach((r, i) => {
    const kind = stepKind(r.step);
    const title = r.step.title || "";
    const mark = W.mark(i);
    const state = r.done ? W.sent(time(r.done.at)) : W.notDone[kind];
    if (kind === "exp") {
      const head = W.state(W.step(mark, title, W.kind.exp), state);
      const value = r.done ? line(r.done.text, 600) : "";
      lines.all.push(head);
      if (value) lines.all.push(value);
      if (exps.length === 1) lines.exp.push(value || W.notDone.exp);
      else {
        lines.exp.push(W.state(W.stepBare(mark, title), state));
        if (value) lines.exp.push(value);
      }
      return;
    }
    if (include === "none") return;
    let summary = r.done && include === "summary" && level < 2 ? line(r.done.text, 2000) : "";
    if (summary && level === 1) summary = shorter(summary, W, 12);
    lines.all.push(W.state(W.step(mark, title, W.kind.survey), state));
    lines.survey.push(W.state(W.stepBare(mark, title), state));
    if (summary) { lines.all.push(summary); lines.survey.push(summary); }
  });
  return { all: lines.all.join("\n"), exp: lines.exp.join("\n"), survey: lines.survey.join("\n") };
}

/** A Google Form link that opens with fields filled in: pairs [{ entry, text }] (empty texts are left out). */
export function gformUrl(form, pairs = []) {
  let u = `https://docs.google.com/forms/d/e/${encodeURIComponent(form)}/viewform`;
  const filled = pairs.filter(p => p && ENTRY_RE.test(String(p.entry)) && p.text);
  if (filled.length) u += "?usp=pp_url" + filled.map(p => `&entry.${p.entry}=${encodeURIComponent(p.text)}`).join("");
  return u;
}

/**
 * What the reaction paper gets: { text, url?, level, over }.
 *   text  everything, as written (for copying)
 *   url   (Google Form) the link with the fields filled in, made shorter step by step to stay within
 *         PACK_LIMITS.urlBudget characters; over = true: even the shortest is too long, so the link opens the
 *         form empty and students paste the copied text.
 */
export function riapeLink(pack, rows, { time = clock, budget = PACK_LIMITS.urlBudget } = {}) {
  const full = riapeTexts(pack, rows, { level: 0, time });
  const r = pack.riape || { mode: "none" };
  if (r.mode !== "gform") return { text: full.all, level: 0, over: false };
  for (let level = 0; level <= 2; level++) {
    const x = level ? riapeTexts(pack, rows, { level, time }) : full;
    const url = gformUrl(r.form, r.entries.map(e => ({ entry: e.entry, text: x[e.what] })));
    if (url.length <= budget) return { text: full.all, url, level, over: false };
  }
  return { text: full.all, url: gformUrl(r.form), level: 3, over: true };
}

// ---------------------------------------------------------------- the teacher's Google Form link

/** What a field is for, from the words the teacher typed into it when making the pre-filled link. */
export function guessWhat(value) {
  const s = String(value == null ? "" : value).normalize("NFKC").trim().toLowerCase();
  if (/^(x|all|すべて|全部|ぜんぶ|まとめ|まとめて)$/.test(s)) return "all";
  if (/実験|exp/.test(s)) return "exp";
  if (/アンケート|survey|questionnaire/.test(s)) return "survey";
  return "";
}

/**
 * A Google Form "pre-filled link" → { form, entries: [{ entry, value, what }] } or { error }.
 * One field: everything goes there. Several: each by what was typed into it ("" = not used).
 */
export function readPrefill(raw) {
  const s = String(raw == null ? "" : raw).trim();
  const fm = s.match(/\/forms\/d\/e\/([\w-]+)\/(?:viewform|formResponse)/);
  if (!fm || !GFORM_RE.test(fm[1])) return { error: "not_form" };
  const entries = [];
  for (const m of s.matchAll(/[?&]entry\.(\d+)=([^&#]*)/g)) {
    if (!ENTRY_RE.test(m[1]) || entries.some(e => e.entry === m[1])) continue;
    let v = m[2];
    try { v = decodeURIComponent(v.replace(/\+/g, " ")); } catch { /* keep */ }
    entries.push({ entry: m[1], value: v.trim() });
  }
  if (!entries.length) return { error: "no_entry" };
  return { form: fm[1], entries: entries.map(e => ({ ...e, what: entries.length === 1 ? "all" : guessWhat(e.value) })) };
}

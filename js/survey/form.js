// Surveys and quizzes that a teacher writes: the question format, checks and scoring.
// Used by the editor, the student page, the teacher's results page, the trial server
// (js/demo-server.js) and the real server (server/src/index.js), so it has no DOM code.
//
// A form:
//   { v: 1, title, desc, next, send, quiz: { on, show }, items: [item, …] }
//   send: "end" when the answers go to the teacher all at once, with the button at the end. Else those of a survey go
//        while they are given, question by question; a quiz always takes whole answers (sendsLive).
// An item is a question (TYPES) or a block (BLOCKS). Every item has an id ([a-z0-9]{1,8}).
//   question: { id, type, title, desc, required, vis, media?, key?, …type settings }
//   vis: "teacher" (results for the teacher only) | "live" (students see the class results
//        after they answer) | "after" (students see them when the teacher opens them)
//   key (quizzes only): { points, answer, explain }
//   stimulus (optional, also on each row of a grid): what was played or shown, in a line or two, for the figures of the
//        results and the pictures to hand out (「どんな音だったか」). It would give answers away: like key, it is never in
//        what students receive (studentForm).
//   resRows (grid and checkgrid, optional): [{ id: <row id>, label }, …], every row once, in the order the results
//        show them, each with its own name there ("" keeps the row's label). Students still answer in the order of
//        rows. For speaker tasks: numbers read out in order, stimuli played in random steps, results shown by step.
//        Dropped when it does not list every row exactly once (e.g. after rows were added or removed).
//   section: { id, type, title, desc?, next?, wait?, waitNote? }
//   wait: students wait before this section (「しばらくお待ちください」) until the teacher opens it on the results page;
//        waitNote: a line for them there. The answers up to it are sent on the way in, so that the teacher has them.
// Answers (one student): { <question id>: value }, in the shapes of ANSWER below.
// The server stores answers as one JSON string (canonical: form order, answered questions only). Answers sent on the
// way into a section with wait begin with { ">": "<section id>" } (partOf, checkPart), those sent while they are given
// with { ">": "<section waited for, or nothing>~<number>" } (liveOf, checkLive): the newest number stays. The whole
// answers replace both, and nothing but whole answers replaces those (receive).

export const SURVEY = "survey";      // the "experiment" id of a survey session
export const FORM_V = 1;

export const TYPES = ["short", "paragraph", "radio", "checkbox", "dropdown", "scale", "rating", "grid", "checkgrid", "date", "time"];
export const BLOCKS = ["section", "text", "image", "video"];
export const VIS = ["teacher", "live", "after"];
export const TEXT_TYPES = ["short", "paragraph"];
export const CHOICE_TYPES = ["radio", "checkbox", "dropdown"];
export const GRID_TYPES = ["grid", "checkgrid"];
/** Question types a quiz can mark by itself. */
export const GRADABLE = ["short", "radio", "checkbox", "dropdown", "grid", "checkgrid"];
export const ICONS = ["star", "heart", "thumb"];

export const LIMITS = {
  formBytes: 64000,      // the whole form as JSON (UTF-8): about 40 quiz questions with explanations
  answerChars: 8000,     // one student's answers as JSON
  submitBytes: 32000,    // the whole "send" request in UTF-8 bytes (Japanese takes 3 bytes a character)
  items: 60,
  options: 40,
  rows: 20,
  cols: 10,
  title: 200,
  desc: 1500,
  label: 200,
  short: 300,            // a short answer
  paragraph: 2000,       // a paragraph answer
  other: 200,            // the text of an "Other" choice
  accepted: 20,          // accepted answers for a short-answer quiz question
  tones: 6,
  explain: 1000,
  msg: 200,
  pattern: 200,
  waitNote: 120,         // the line on the waiting page before a section
  stimulus: 300,         // what was played (of a question, of a row of a grid)
  live: 300,             // how often one student's answers are stored while they are given
};

const ID_RE = /^[a-z0-9]{1,8}$/;
const ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789";
const OTHER = "~";                    // an "Other" answer is "~" + the text
const PART = ">";                     // answers that are not whole yet (see above)
const LIVE = /^([a-z0-9]{0,8})~([1-9]\d{0,5})$/;
const URL_MAX = 500;

export class FormError extends Error {
  /** code: what is wrong; at: the item id or "form" */
  constructor(code, at = "form") {
    super(`${code} (${at})`);
    this.code = code;
    this.at = at;
  }
}
const bad = (code, at) => { throw new FormError(code, at); };

// ---------------------------------------------------------------- small helpers

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** One line of text: control characters become spaces, runs of spaces shrink, at most `max` code points. */
export function cleanLine(v, max) {
  if (typeof v !== "string") return "";
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/ {2,}/g, " ").trim();
  return [...s].slice(0, max).join("").trim();
}

/** Text that may keep line breaks (at most two in a row). */
export function cleanBlock(v, max) {
  if (typeof v !== "string") return "";
  const s = v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/ {2,}/g, " ").trim();
  return [...s].slice(0, max).join("").trim();
}

/** What was played, for the figures of the results: a few lines without empty ones between them. */
export const cleanStimulus = v => cleanBlock(v, LIMITS.stimulus).replace(/\n{2,}/g, "\n");

const utf8 = s => new TextEncoder().encode(s).length;
export const formBytes = form => utf8(JSON.stringify(form));

function int(v, lo, hi, dflt) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}
function num(v) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** A new id that is not in `taken` (a Set). */
export function newId(taken = new Set(), len = 5) {
  for (;;) {
    const b = new Uint8Array(len);
    if (globalThis.crypto && globalThis.crypto.getRandomValues) globalThis.crypto.getRandomValues(b);
    else for (let i = 0; i < len; i++) b[i] = Math.floor(Math.random() * 256);
    let s = "";
    for (const x of b) s += ID_CHARS[x % ID_CHARS.length];   // 32 characters: every one equally likely
    if (!taken.has(s)) return s;
  }
}

function cleanUrl(v, { youtube = false } = {}) {
  if (typeof v !== "string") return "";
  const raw = v.trim();
  if (!/^https:\/\//i.test(raw) || raw.length > URL_MAX) return "";
  let u;
  try { u = new URL(raw); } catch { return ""; }
  if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return "";
  if (youtube) return youtubeId(u.href) ? u.href : "";
  return u.href;
}

/** The video id of a YouTube address (watch, youtu.be, shorts, embed), or "". */
export function youtubeId(url) {
  let u;
  try { u = new URL(String(url)); } catch { return ""; }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id = "";
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      if (m) id = m[1];
    }
  }
  return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : "";
}

// ---------------------------------------------------------------- cleaning a form

function cleanOptions(list, at, max = LIMITS.options) {
  if (!Array.isArray(list) || !list.length) bad("no_options", at);
  if (list.length > max) bad("too_many_options", at);
  const seen = new Set(), out = [];
  for (const o of list) {
    if (!isObj(o) || typeof o.id !== "string" || !ID_RE.test(o.id) || seen.has(o.id)) bad("bad_option", at);
    seen.add(o.id);
    out.push({ id: o.id, label: cleanLine(o.label, LIMITS.label) });
  }
  return out;
}

/** The rows of a grid: as options, each with what was played (stimulus) where the teacher wrote it. */
function cleanRows(list, at) {
  const rows = cleanOptions(list, at, LIMITS.rows);
  rows.forEach((r, i) => { const s = cleanStimulus(list[i].stimulus); if (s) r.stimulus = s; });
  return rows;
}

/** resRows of a grid: every row id once, with a label for the results. null when it does not fit the rows. */
function cleanResRows(list, rows) {
  if (!Array.isArray(list) || list.length !== rows.length) return null;
  const ids = new Set(rows.map(r => r.id)), seen = new Set(), out = [];
  for (const o of list) {
    if (!isObj(o) || typeof o.id !== "string" || !ids.has(o.id) || seen.has(o.id)) return null;
    seen.add(o.id);
    out.push({ id: o.id, label: cleanLine(o.label, LIMITS.label) });
  }
  return out;
}

/** The rows of a grid in the order its results are shown: [{ id, label, row }]. `row` is the label the students
 *  answered under, when the results show the row under another name (else null: the name says which row it is,
 *  wherever it stands, and "c（c）" would only repeat it). */
export function resultRows(q) {
  if (!Array.isArray(q.resRows)) return q.rows.map(r => ({ id: r.id, label: r.label, row: null }));
  const byId = new Map(q.rows.map(r => [r.id, r]));
  return q.resRows.filter(o => byId.has(o.id)).map(o => {
    const answered = byId.get(o.id).label, label = o.label || answered;
    return { id: o.id, label, row: label !== answered ? answered : null };
  });
}

function cleanMedia(m, at) {
  if (!isObj(m)) return null;
  if (m.kind === "image") {
    const src = cleanUrl(m.src);
    return src ? { kind: "image", src, alt: cleanLine(m.alt, LIMITS.label) } : bad("bad_media", at);
  }
  if (m.kind === "audio") {
    const src = cleanUrl(m.src);
    return src ? { kind: "audio", src } : bad("bad_media", at);
  }
  if (m.kind === "video") {
    const id = youtubeId(m.src || "");
    return id ? { kind: "video", src: `https://www.youtube.com/watch?v=${id}` } : bad("bad_media", at);
  }
  if (m.kind === "tone") {
    if (!Array.isArray(m.tones) || !m.tones.length || m.tones.length > LIMITS.tones) bad("bad_media", at);
    const tones = m.tones.map(x => {
      if (!isObj(x)) bad("bad_media", at);
      const f = num(x.f);
      if (f == null || f < 20 || f > 20000) bad("bad_media", at);
      return { f: Math.round(f * 100) / 100, ms: int(x.ms, 20, 5000, 500), db: int(x.db, -60, 0, -20) };
    });
    const out = { kind: "tone", tones, gap: int(m.gap, 0, 3000, 400) };
    const labels = Array.isArray(m.labels) ? m.labels.slice(0, tones.length).map(s => cleanLine(s, 20)) : [];
    if (labels.some(Boolean)) out.labels = labels;
    return out;
  }
  return null;
}

function cleanValid(v, type, at) {
  if (!isObj(v)) return null;
  const msg = cleanLine(v.msg, LIMITS.msg);
  const withMsg = o => (msg ? { ...o, msg } : o);
  if (v.kind === "length") {
    const max = type === "paragraph" ? LIMITS.paragraph : LIMITS.short;
    const lo = v.min == null || v.min === "" ? null : int(v.min, 0, max, null);
    const hi = v.max == null || v.max === "" ? null : int(v.max, 1, max, null);
    if (lo == null && hi == null) return null;
    if (lo != null && hi != null && lo > hi) bad("bad_valid", at);
    const o = { kind: "length" };
    if (lo != null) o.min = lo;
    if (hi != null) o.max = hi;
    return withMsg(o);
  }
  if (v.kind === "regex") {
    const pattern = typeof v.pattern === "string" ? v.pattern.slice(0, LIMITS.pattern) : "";
    if (!pattern) return null;
    const flags = v.flags === "i" ? "i" : "";
    try { new RegExp(pattern, flags + "u"); } catch { bad("bad_regex", at); }
    const o = { kind: "regex", pattern };
    if (flags) o.flags = flags;
    if (v.not === true) o.not = true;
    return withMsg(o);
  }
  if (type !== "short") return null;
  if (v.kind === "number") {
    const o = { kind: "number" };
    if (v.int === true) o.int = true;
    const lo = num(v.min), hi = num(v.max);
    if (lo != null) o.min = lo;
    if (hi != null) o.max = hi;
    if (lo != null && hi != null && lo > hi) bad("bad_valid", at);
    return withMsg(o);
  }
  if (v.kind === "email" || v.kind === "url") return withMsg({ kind: v.kind });
  if (v.kind === "contains" || v.kind === "not_contains") {
    const text = cleanLine(v.text, LIMITS.label);
    return text ? withMsg({ kind: v.kind, text }) : null;
  }
  return null;
}

function cleanKey(k, q, at) {
  if (!isObj(k)) return null;
  const out = { points: int(k.points, 0, 100, 1) };
  const explain = cleanBlock(k.explain, LIMITS.explain);
  if (explain) out.explain = explain;
  const ids = new Set((q.options || []).map(o => o.id));
  const cols = new Set((q.cols || []).map(c => c.id));
  const a = k.answer;
  if (q.type === "radio" || q.type === "dropdown") {
    if (typeof a === "string" && ids.has(a)) out.answer = a;
  } else if (q.type === "checkbox") {
    if (Array.isArray(a)) {
      const set = [...new Set(a.filter(x => typeof x === "string" && ids.has(x)))];
      if (set.length) out.answer = (q.options || []).map(o => o.id).filter(id => set.includes(id));
    }
  } else if (q.type === "short") {
    if (Array.isArray(a)) {
      const list = [...new Set(a.map(s => cleanLine(s, LIMITS.short)).filter(Boolean))].slice(0, LIMITS.accepted);
      if (list.length) out.answer = list;
    }
  } else if (q.type === "grid") {
    if (isObj(a)) {
      const m = {};
      for (const r of q.rows) if (typeof a[r.id] === "string" && cols.has(a[r.id])) m[r.id] = a[r.id];
      if (Object.keys(m).length) out.answer = m;
    }
  } else if (q.type === "checkgrid") {
    if (isObj(a)) {
      const m = {};
      for (const r of q.rows) {
        if (!Array.isArray(a[r.id])) continue;
        const set = a[r.id].filter(x => typeof x === "string" && cols.has(x));
        if (set.length) m[r.id] = q.cols.map(c => c.id).filter(id => set.includes(id));
      }
      if (Object.keys(m).length) out.answer = m;
    }
  }
  return out;
}

function cleanItem(raw, quizOn) {
  if (!isObj(raw)) bad("bad_item");
  const id = raw.id;
  if (typeof id !== "string" || !ID_RE.test(id)) bad("bad_id");
  const type = raw.type;
  const at = id;
  if (BLOCKS.includes(type)) {
    const it = { id, type, title: cleanLine(raw.title, LIMITS.title) };
    const desc = cleanBlock(raw.desc, LIMITS.desc);
    if (desc) it.desc = desc;
    if (type === "section") {
      if (raw.next === "submit" || (typeof raw.next === "string" && ID_RE.test(raw.next))) it.next = raw.next;
      if (raw.wait === true) {
        it.wait = true;
        const note = cleanLine(raw.waitNote, LIMITS.waitNote);
        if (note) it.waitNote = note;
      }
    } else if (type === "image") {
      const src = cleanUrl(raw.src);
      if (!src) bad("bad_media", at);
      it.src = src;
      const alt = cleanLine(raw.alt, LIMITS.label);
      if (alt) it.alt = alt;
    } else if (type === "video") {
      const vid = youtubeId(raw.src || "");
      if (!vid) bad("bad_media", at);
      it.src = `https://www.youtube.com/watch?v=${vid}`;
    }
    return it;
  }
  if (!TYPES.includes(type)) bad("bad_type", at);

  const q = { id, type, title: cleanLine(raw.title, LIMITS.title) };
  const desc = cleanBlock(raw.desc, LIMITS.desc);
  if (desc) q.desc = desc;
  q.required = raw.required === true;
  q.vis = VIS.includes(raw.vis) ? raw.vis : defaultVis(type);
  const media = cleanMedia(raw.media, at);
  if (media) q.media = media;
  const stimulus = cleanStimulus(raw.stimulus);
  if (stimulus) q.stimulus = stimulus;

  if (type === "short" || type === "paragraph") {
    const v = cleanValid(raw.valid, type, at);
    if (v) q.valid = v;
  } else if (CHOICE_TYPES.includes(type)) {
    q.options = cleanOptions(raw.options, at);
    if (type !== "dropdown" && raw.other === true) q.other = true;
    if (raw.shuffle === true) q.shuffle = true;
    if (type === "checkbox") {
      const lo = raw.min == null || raw.min === "" ? null : int(raw.min, 1, q.options.length + (q.other ? 1 : 0), null);
      const hi = raw.max == null || raw.max === "" ? null : int(raw.max, 1, q.options.length + (q.other ? 1 : 0), null);
      if (lo != null && hi != null && lo > hi) bad("bad_pick", at);
      if (lo != null) q.min = lo;
      if (hi != null) q.max = hi;
    }
    if (type !== "checkbox" && isObj(raw.goto)) {
      const g = {};
      for (const [k, v] of Object.entries(raw.goto)) {
        const okKey = k === OTHER ? q.other : q.options.some(o => o.id === k);
        if (okKey && (v === "submit" || v === "next" || (typeof v === "string" && ID_RE.test(v)))) g[k] = v;
      }
      if (Object.keys(g).length) q.goto = g;
    }
  } else if (type === "scale") {
    q.lo = raw.lo === 0 ? 0 : 1;
    q.hi = int(raw.hi, 2, 10, 5);
    const loLabel = cleanLine(raw.loLabel, 60), hiLabel = cleanLine(raw.hiLabel, 60);
    if (loLabel) q.loLabel = loLabel;
    if (hiLabel) q.hiLabel = hiLabel;
  } else if (type === "rating") {
    q.hi = int(raw.hi, 3, 10, 5);
    q.icon = ICONS.includes(raw.icon) ? raw.icon : "star";
  } else if (GRID_TYPES.includes(type)) {
    q.rows = cleanRows(raw.rows, at);
    q.cols = cleanOptions(raw.cols, at, LIMITS.cols);
    if (type === "grid" && raw.perCol === true) q.perCol = true;
    if (raw.shuffle === true) q.shuffle = true;
    const rr = cleanResRows(raw.resRows, q.rows);
    if (rr) q.resRows = rr;
  } else if (type === "date") {
    q.year = raw.year !== false;
    if (raw.time === true) q.time = true;
  } else if (type === "time") {
    if (raw.duration === true) q.duration = true;
  }

  if (quizOn && GRADABLE.includes(type)) {
    const key = cleanKey(raw.key, q, at);
    if (key) q.key = key;
  }
  return q;
}

/** Results of free-text questions start as "teacher only"; the others are shown to students after they answer. */
export const defaultVis = type => (TEXT_TYPES.includes(type) ? "teacher" : "live");

/** Check and tidy a form. Throws FormError. */
export function cleanForm(raw) {
  if (!isObj(raw)) bad("bad_form");
  const quizOn = isObj(raw.quiz) && raw.quiz.on === true;
  const form = {
    v: FORM_V,
    title: cleanLine(raw.title, LIMITS.title),
    quiz: { on: quizOn, show: isObj(raw.quiz) && raw.quiz.show === "submit" ? "submit" : "teacher" },
    items: [],
  };
  const desc = cleanBlock(raw.desc, LIMITS.desc);
  if (desc) form.desc = desc;
  if (raw.next === "submit" || (typeof raw.next === "string" && ID_RE.test(raw.next))) form.next = raw.next;
  if (raw.send === "end") form.send = "end";
  if (!Array.isArray(raw.items)) bad("bad_form");
  if (raw.items.length > LIMITS.items) bad("too_many_items");
  const seen = new Set();
  for (const r of raw.items) {
    const it = cleanItem(r, quizOn);
    if (seen.has(it.id)) bad("dup_id", it.id);
    seen.add(it.id);
    form.items.push(it);
  }
  if (!form.items.some(it => TYPES.includes(it.type))) bad("no_questions");
  // Jumps may only name sections of this form.
  const sections = new Set(form.items.filter(it => it.type === "section").map(it => it.id));
  const okTarget = v => v === "submit" || v === "next" || sections.has(v);
  if (form.next && !okTarget(form.next)) delete form.next;
  for (const it of form.items) {
    if (it.type === "section" && it.next && !okTarget(it.next)) delete it.next;
    if (it.goto) {
      for (const k of Object.keys(it.goto)) if (!okTarget(it.goto[k])) delete it.goto[k];
      if (!Object.keys(it.goto).length) delete it.goto;
    }
  }
  if (formBytes(form) > LIMITS.formBytes) bad("too_large");
  return form;
}

// ---------------------------------------------------------------- reading a form

export const isQuestion = it => TYPES.includes(it.type);
export const questions = form => form.items.filter(isQuestion);
export const itemById = (form, id) => form.items.find(it => it.id === id) || null;
/** Do the answers go to the teacher while they are given? (A quiz: never. It takes one whole answer.) */
export const sendsLive = form => !!form && !(form.quiz && form.quiz.on) && form.send !== "end";

/** What only the teacher has of a question, and of a row of a grid: the quiz answers with their explanations, and what
 *  was played. Whatever is added to a question and would give answers away belongs here. */
const TEACHER_ONLY = ["key", "stimulus"];
/** A copy of a form without these fields of its questions and rows. */
function without(form, fields) {
  const out = JSON.parse(JSON.stringify(form));
  for (const it of out.items) for (const x of [it, ...(Array.isArray(it.rows) ? it.rows : [])]) for (const k of fields) delete x[k];
  return out;
}

/** What students receive: the form without what only the teacher has. */
export const studentForm = form => without(form, TEACHER_ONLY);
/** What the answer page gets for the teacher's own preview: as students do, but with the quiz answers, which it marks with. */
export const previewForm = form => without(form, TEACHER_ONLY.filter(k => k !== "key"));

/** The quiz answers and explanations only: { <id>: key }. */
export function answerKey(form) {
  const out = {};
  for (const q of questions(form)) if (q.key) out[q.id] = q.key;
  return out;
}

// ---------------------------------------------------------------- wording after handing out

/** The words of a form that may change after it is handed out: titles, descriptions, the words of choices, rows,
 *  columns and scale ends, alternative texts, tone names, check messages, quiz explanations, the lines of waiting
 *  pages, what was played. Nothing else does: the answers already sent stay counted under the same questions and choices. */
const WORDING = new Set(["title", "desc", "label", "labels", "loLabel", "hiLabel", "alt", "msg", "explain", "waitNote", "stimulus"]);

/** A form without its wording. */
export function formShape(form) {
  const strip = v => (Array.isArray(v) ? v.map(strip)
    : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !WORDING.has(k)).map(([k, x]) => [k, strip(x)])) : v);
  return strip(form);
}

/**
 * Whether `b` differs from `a` in wording only (both as cleanForm gives them): null when it does, else where it does
 * not: the id of the first item that differs, or "form" (the form's own settings, or items added or taken out).
 */
export function shapeChange(a, b) {
  const sa = formShape(a), sb = formShape(b);
  const head = s => JSON.stringify({ ...s, items: null });
  if (head(sa) !== head(sb) || sa.items.length !== sb.items.length) return "form";
  for (let i = 0; i < sa.items.length; i++) {
    if (JSON.stringify(sa.items[i]) !== JSON.stringify(sb.items[i])) return String(a.items[i].id);
  }
  return null;
}

/** Pages: [{ id, title, desc, next, wait, note, items }]. The first page holds the items before the first section break. */
export function sectionsOf(form) {
  const list = [{ id: "", title: form.title, desc: form.desc || "", next: form.next || null, wait: false, note: "", items: [] }];
  for (const it of form.items) {
    if (it.type === "section") list.push({ id: it.id, title: it.title, desc: it.desc || "", next: it.next || null, wait: it.wait === true, note: it.waitNote || "", items: [] });
    else list[list.length - 1].items.push(it);
  }
  return list;
}

/**
 * The same pages for the results, where each of them is called something: [{ …, own }]; own: it has a name of its own. The
 * first one has none, but the title of the survey. In a survey put together from templates (survey/combine.js) it begins
 * with a heading that stands over all of it, as the titles of the sections stand over the others: that is its name then,
 * and not a heading within it any more.
 */
export function namedPages(form) {
  const named = s => !!String(s.title || "").trim(), [first, ...rest] = sectionsOf(form).map((s, i) => ({ ...s, own: i > 0 && named(s) }));
  const heads = it => it.type === "text" && named(it), [top, ...items] = first.items;
  if (!top || !heads(top) || !rest.some(named)) return [first, ...rest];
  const next = items.findIndex(heads);
  // Another heading after some questions: then both are parts of this page
  return next > 0 && items.slice(0, next).some(isQuestion) ? [first, ...rest] : [{ ...first, title: top.title, own: true, items }, ...rest];
}

/** The pages a student passes through for these answers (indexes into sectionsOf), following jumps.
 *  A page that would be shown twice ends the form (no loops). */
export function pathOf(form, answers = {}) {
  const secs = sectionsOf(form);
  const index = new Map(secs.map((s, i) => [s.id, i]));
  const path = [];
  const seen = new Set();
  let i = 0;
  while (i >= 0 && i < secs.length && !seen.has(i)) {
    seen.add(i);
    path.push(i);
    const s = secs[i];
    let target = s.next || "next";
    // The last question on the page that jumps by its answer decides (as in Google Forms).
    for (const q of s.items) {
      if (!q.goto || !(q.type === "radio" || q.type === "dropdown")) continue;
      const a = answers[q.id];
      if (typeof a !== "string") continue;
      const k = a.startsWith(OTHER) ? OTHER : a;
      if (own(q.goto, k)) target = q.goto[k];
    }
    if (target === "submit") break;
    i = target === "next" ? i + 1 : (index.has(target) ? index.get(target) : i + 1);
  }
  return path;
}

/** The questions a student answers for these answers (in form order). */
export function shownQuestions(form, answers = {}) {
  const secs = sectionsOf(form);
  const on = new Set(pathOf(form, answers));
  return secs.filter((_, i) => on.has(i)).flatMap(s => s.items.filter(isQuestion));
}

// ---------------------------------------------------------------- waiting before a section

/** The sections that students wait for, in order: [{ id, title, page (index into sectionsOf), note }]. */
export const waitsOf = form => sectionsOf(form).map((s, page) => ({ ...s, page })).filter(s => s.wait)
  .map(({ id, title, page, note }) => ({ id, title, page, note }));

/**
 * Where a student on this way (pathOf) has to wait before page i: the index of the first section with wait up to there
 * that the teacher has not opened, or -1. opened: { <section id>: 1 }, as the server keeps it.
 */
export function heldAt(form, path, i, opened = {}) {
  const secs = sectionsOf(form);
  for (const k of path) {
    if (secs[k].wait && !own(opened, secs[k].id)) return k;
    if (k === i) break;
  }
  return -1;
}

/** The opened list after the teacher opens a section (and those before it that students wait for: they come through
 *  them), or closes that one again. */
export function openSection(form, opened, id, on) {
  const waits = waitsOf(form), k = waits.findIndex(w => w.id === id), out = { ...opened };
  if (!on) delete out[id];
  else for (const w of waits.slice(0, k + 1)) out[w.id] = 1;
  return out;
}

const markOf = answers => (isObj(answers) && typeof answers[PART] === "string" ? answers[PART] : null);
/** The section where these answers stop (the student waits before it), or "". */
export const partOf = answers => (markOf(answers) || "").split("~")[0];
/** Are these all the answers of a student, sent with the button at the end? */
export const isWhole = answers => isObj(answers) && markOf(answers) === null;
/** Answers sent while they are given: { at: the section waited for or "", no: their number }, else null. */
export function liveOf(answers) {
  const m = (markOf(answers) || "").match(LIVE);
  return m ? { at: m[1], no: Number(m[2]) } : null;
}

// ---------------------------------------------------------------- answers

const DATE_RE = /^(?:(\d{4})-)?(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;
const DUR_RE = /^(\d{1,3}):(\d{2}):(\d{2})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDate(s, q) {
  const m = typeof s === "string" ? s.match(DATE_RE) : null;
  if (!m) return false;
  const [, y, mo, d, h, mi] = m;
  if (!!y !== !!q.year || !!h !== !!q.time) return false;
  const month = +mo, day = +d;
  if (month < 1 || month > 12 || day < 1) return false;
  const days = [31, y ? ((+y % 4 === 0 && +y % 100 !== 0) || +y % 400 === 0 ? 29 : 28) : 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (day > days) return false;
  if (h != null && (+h > 23 || +mi > 59)) return false;
  return true;
}
function validTime(s, q) {
  if (typeof s !== "string") return false;
  if (q.duration) {
    const m = s.match(DUR_RE);
    return !!m && +m[2] < 60 && +m[3] < 60;
  }
  const m = s.match(TIME_RE);
  return !!m && +m[1] < 24 && +m[2] < 60;
}

/** Tidy one answer to its stored shape, or return undefined (no answer) / null (not a valid shape). */
function cleanAnswer(q, a) {
  if (a == null || a === "") return undefined;
  switch (q.type) {
    case "short":
    case "paragraph": {
      if (typeof a !== "string" && typeof a !== "number") return null;
      const s = q.type === "short" ? cleanLine(String(a), LIMITS.short + 1) : cleanBlock(String(a), LIMITS.paragraph + 1);
      return s === "" ? undefined : s;
    }
    case "radio":
    case "dropdown": {
      if (typeof a !== "string") return null;
      if (a.startsWith(OTHER)) {
        if (!q.other) return null;
        const s = cleanLine(a.slice(1), LIMITS.other + 1);
        return s ? OTHER + s : undefined;
      }
      return q.options.some(o => o.id === a) ? a : null;
    }
    case "checkbox": {
      if (!Array.isArray(a)) return null;
      const out = [];
      let other = "";
      for (const x of a) {
        if (typeof x !== "string") return null;
        if (x.startsWith(OTHER)) {
          if (!q.other) return null;
          other = cleanLine(x.slice(1), LIMITS.other + 1);
        } else if (q.options.some(o => o.id === x)) {
          if (!out.includes(x)) out.push(x);
        } else return null;
      }
      const ordered = q.options.map(o => o.id).filter(id => out.includes(id));
      if (other) ordered.push(OTHER + other);
      return ordered.length ? ordered : undefined;
    }
    case "scale": {
      const n = typeof a === "number" ? a : Number(a);
      return Number.isInteger(n) && n >= q.lo && n <= q.hi ? n : null;
    }
    case "rating": {
      const n = typeof a === "number" ? a : Number(a);
      return Number.isInteger(n) && n >= 1 && n <= q.hi ? n : null;
    }
    case "grid": {
      if (!isObj(a)) return null;
      const out = {};
      for (const r of q.rows) {
        const v = a[r.id];
        if (v == null || v === "") continue;
        if (typeof v !== "string" || !q.cols.some(c => c.id === v)) return null;
        out[r.id] = v;
      }
      return Object.keys(out).length ? out : undefined;
    }
    case "checkgrid": {
      if (!isObj(a)) return null;
      const out = {};
      for (const r of q.rows) {
        const v = a[r.id];
        if (v == null) continue;
        if (!Array.isArray(v) || !v.every(x => typeof x === "string" && q.cols.some(c => c.id === x))) return null;
        const set = q.cols.map(c => c.id).filter(id => v.includes(id));
        if (set.length) out[r.id] = set;
      }
      return Object.keys(out).length ? out : undefined;
    }
    case "date":
      return validDate(a, q) ? a : null;
    case "time":
      return validTime(a, q) ? a : null;
    default:
      return null;
  }
}

/** Problems that the student page checks as well as the server ("strict" adds the teacher's own patterns). */
function problem(q, a, strict) {
  if (q.type === "short" || q.type === "paragraph") {
    const max = q.type === "short" ? LIMITS.short : LIMITS.paragraph;
    if ([...a].length > max) return "too_long";
    const v = q.valid;
    if (!v) return "";
    if (v.kind === "length") {
      const n = [...a].length;
      if (v.min != null && n < v.min) return "length_min";
      if (v.max != null && n > v.max) return "length_max";
    } else if (v.kind === "number") {
      const s = a.normalize("NFKC").replace(/,/g, "").trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return "number";
      const n = Number(s);
      if (v.int && !Number.isInteger(n)) return "int";
      if (v.min != null && n < v.min) return "min";
      if (v.max != null && n > v.max) return "max";
    } else if (strict) {
      if (v.kind === "email" && !EMAIL_RE.test(a)) return "email";
      if (v.kind === "url" && !/^https?:\/\/\S+\.\S+/i.test(a)) return "url";
      if (v.kind === "contains" && !a.includes(v.text)) return "contains";
      if (v.kind === "not_contains" && a.includes(v.text)) return "not_contains";
      if (v.kind === "regex") {
        let ok = true;
        try { ok = new RegExp(v.pattern, (v.flags || "") + "u").test(a); } catch { ok = true; }
        if (v.not ? ok : !ok) return "regex";
      }
    }
    return "";
  }
  if (q.type === "radio" || q.type === "dropdown") {
    if (a.startsWith(OTHER) && [...a].length - 1 > LIMITS.other) return "too_long";
    return "";
  }
  if (q.type === "checkbox") {
    const other = a.find(x => x.startsWith(OTHER));
    if (other && [...other].length - 1 > LIMITS.other) return "too_long";
    if (q.min != null && a.length < q.min) return "pick_min";
    if (q.max != null && a.length > q.max) return "pick_max";
    return "";
  }
  if (q.type === "grid") {
    if (q.required && q.rows.some(r => !own(a, r.id))) return "row_required";
    if (q.perCol) {
      const used = Object.values(a);
      if (new Set(used).size !== used.length) return "col_once";
    }
    return "";
  }
  if (q.type === "checkgrid") {
    if (q.required && q.rows.some(r => !own(a, r.id))) return "row_required";
    return "";
  }
  return "";
}

/** Problems of answers that are not finished, rather than wrong. */
const NOT_YET = new Set(["row_required", "pick_min", "length_min"]);

/**
 * Check one student's answers against the form.
 *   strict: also run the teacher's text patterns (e-mail, URL, contains, regular expression).
 *           The server leaves these out: a pattern written by a person could take a long time.
 *   pages:  only these page indexes (for checking one page before "Next"); default: the whole path.
 *   partial: the student is still answering. What is missing is no problem (a required question, a row of a grid, a
 *           choice too few), and an answer that does not fit its question (words where a number belongs) is left out.
 * Returns { ok, errors: { <id>: code }, answers: cleaned object, value: JSON string to store }.
 * Answers to questions on pages the student skips are dropped.
 */
export function checkAnswers(form, raw, { strict = false, pages = null, partial = false } = {}) {
  const src = isObj(raw) ? raw : {};
  const errors = {};
  const clean = {};
  // Jumps depend on answers, so tidy the choices that may jump first.
  const pre = {};
  for (const q of questions(form)) {
    if (q.goto && own(src, q.id)) {
      const a = cleanAnswer(q, src[q.id]);
      if (a != null) pre[q.id] = a;
    }
  }
  const path = pathOf(form, pre);
  const secs = sectionsOf(form);
  const check = pages ? new Set(pages) : null;
  for (const i of path) {
    for (const q of secs[i].items) {
      if (!isQuestion(q)) continue;
      const a = own(src, q.id) ? cleanAnswer(q, src[q.id]) : undefined;
      const checking = !check || check.has(i);
      if (a === null) { if (checking && !partial) errors[q.id] = "bad"; continue; }
      if (a === undefined) {
        if (q.required && checking && !partial) errors[q.id] = "required";
        continue;
      }
      const p = checking ? problem(q, a, strict) : "";
      if (partial && p && !NOT_YET.has(p)) continue;
      if (p && !partial) errors[q.id] = p;
      clean[q.id] = a;
    }
  }
  const value = JSON.stringify(clean);
  if (!Object.keys(errors).length && value.length > LIMITS.answerChars) errors.form = "too_long";
  return { ok: !Object.keys(errors).length, errors, answers: clean, value };
}

/**
 * The same for the answers up to a section that students wait for: only the pages before it, on the way there.
 * null when there is no such section (or it does not have wait, or these answers do not lead there).
 */
export function checkPart(form, raw, section, { strict = false } = {}) {
  const secs = sectionsOf(form), at = secs.findIndex(s => s.wait && s.id === section);
  const path = pathOf(form, checkAnswers(form, raw).answers), k = path.indexOf(at);
  if (at < 0 || k < 0) return null;
  const pages = path.slice(0, k), r = checkAnswers(form, raw, { strict, pages });
  const answers = {};
  for (const i of pages) for (const q of secs[i].items) if (own(r.answers, q.id)) answers[q.id] = r.answers[q.id];
  const value = JSON.stringify({ [PART]: section, ...answers });
  const errors = Object.keys(r.errors).length ? r.errors : value.length > LIMITS.answerChars ? { form: "too_long" } : {};
  return { ok: !Object.keys(errors).length, errors, answers, value };
}

/**
 * The answers so far, sent while they are given: at = the section this student waits for, or ""; no = their number (the
 * server keeps the newest). null when there is no such section.
 */
export function checkLive(form, raw, { at = "", no, strict = false }) {
  if (at && !form.items.some(it => it.type === "section" && it.wait && it.id === at)) return null;
  const { answers } = checkAnswers(form, raw, { strict, partial: true });
  const value = JSON.stringify({ [PART]: `${at}~${no}`, ...answers });
  const errors = value.length > LIMITS.answerChars ? { form: "too_long" } : {};
  return { ok: !errors.form, errors, answers, value };
}

/**
 * What the server does with the answers of a survey that arrive (server/src/index.js, js/demo-server.js).
 *   value: the string that was sent. row: { value, n } stored for this device, or null. open: are answers taken?
 * Returns one of
 *   { store: true, gap, key }   keep them (gap: refuse them when the last ones came a few seconds ago)
 *   { same: true, no, key }     nothing to do: what is stored is the same, newer (no: its number), or whole
 *   { error, status, errors }
 * key: the reply carries the right answers (a quiz that shows them on sending).
 */
export function receive(form, value, row = null, open = true) {
  const refuse = (error, status, errors) => ({ error, status, ...(errors ? { errors } : {}) });
  const answers = parseValue(value), live = liveOf(answers), part = live ? "" : partOf(answers), whole = !live && !part;
  const once = !!(form.quiz && form.quiz.on && form.quiz.show === "submit"), key = once && whole;
  if (row && row.value === value) return { same: true, key };       // (the first reply was lost)
  if (!open) return refuse("closed", 409);
  if (!answers || value.length > LIMITS.answerChars) return refuse("bad_request", 400);
  if (live && !sendsLive(form)) return refuse("bad_answers", 400, { form: "no_partial" });
  // shapes, lengths, numbers, required (not the teacher's patterns)
  const c = live ? checkLive(form, answers, live) : part ? checkPart(form, answers, part) : checkAnswers(form, answers);
  if (!c) return refuse("bad_request", 400);
  if (!c.ok) return refuse("bad_answers", 400, c.errors);
  if (c.value !== value) return refuse("bad_answers", 400, { form: "not_canonical" });
  if (!row) return { store: true, gap: false, key };
  const old = parseValue(row.value), was = liveOf(old), wasWhole = isWhole(old);
  if (wasWhole && !whole) return { same: true, key };               // whole answers stay
  if (wasWhole && once) return refuse("locked", 409);
  if (live && was && was.no >= live.no) return { same: true, no: was.no, key };
  if (live && row.n >= LIMITS.live) return refuse("too_many", 429);
  return { store: true, gap: !live && !(whole && !wasWhole), key };  // (whole answers may follow the others at once)
}

/** Read a stored answer string (null when it is not an object). */
export function parseValue(value) {
  if (typeof value !== "string") return null;
  try {
    const o = JSON.parse(value);
    return isObj(o) ? o : null;
  } catch {
    return null;
  }
}

export const isOther = a => typeof a === "string" && a.startsWith(OTHER);
export const otherText = a => (isOther(a) ? a.slice(1) : "");
export const OTHER_MARK = OTHER;

// ---------------------------------------------------------------- quizzes

/** Text for comparing short answers: full/half width, case, hiragana/katakana and spaces do not matter. */
export function normAnswer(s) {
  return String(s == null ? "" : s).normalize("NFKC").toLowerCase().trim()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, " ");
}

function sameSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const s = new Set(a);
  return b.every(x => s.has(x));
}

/** Is this answer right? true / false, or null when the question has no answer key. */
export function isRight(q, a, key = q.key) {
  if (!key || key.answer == null) return null;
  if (a == null) return false;
  switch (q.type) {
    case "radio":
    case "dropdown":
      return a === key.answer;
    case "checkbox":
      return sameSet(a.filter(x => !isOther(x)), key.answer) && !a.some(isOther);
    case "short": {
      const n = normAnswer(a);
      return key.answer.some(x => normAnswer(x) === n);
    }
    case "grid":
      return Object.keys(key.answer).every(r => a[r] === key.answer[r]);
    case "checkgrid":
      return Object.keys(key.answer).every(r => sameSet(a[r] || [], key.answer[r]));
    default:
      return null;
  }
}

/**
 * Score one student's answers. `keys` defaults to the form's own keys; the student page passes
 * the keys it received from the server ({ <id>: key }).
 * Returns { got, max, per: { <id>: { right, got, max } } } or null when nothing is marked.
 */
export function scoreOf(form, answers, keys = null) {
  let got = 0, max = 0, any = false;
  const per = {};
  for (const q of shownQuestions(form, answers)) {
    const key = keys ? keys[q.id] : q.key;
    if (!key || key.answer == null) continue;
    any = true;
    const right = isRight(q, answers[q.id], key);
    const pts = key.points == null ? 1 : key.points;
    per[q.id] = { right: !!right, got: right ? pts : 0, max: pts };
    max += pts;
    if (right) got += pts;
  }
  return any ? { got, max, per } : null;
}

// ---------------------------------------------------------------- new items (editor)

/** A new item with sensible defaults. `taken` = the ids already in the form. */
export function blankItem(type, taken = new Set(), lang = "ja") {
  const ja = lang === "ja";
  const id = newId(taken);
  const ids = new Set([...taken, id]);
  const opt = label => { const oid = newId(ids, 3); ids.add(oid); return { id: oid, label }; };
  if (BLOCKS.includes(type)) {
    const it = { id, type, title: "" };
    if (type === "image" || type === "video") it.src = "";
    return it;
  }
  const q = { id, type, title: "", required: false, vis: defaultVis(type) };
  if (CHOICE_TYPES.includes(type)) q.options = [opt(ja ? "選択肢 1" : "Option 1")];
  if (type === "scale") Object.assign(q, { lo: 1, hi: 5 });
  if (type === "rating") Object.assign(q, { hi: 5, icon: "star" });
  if (GRID_TYPES.includes(type)) {
    q.rows = [opt(ja ? "行 1" : "Row 1"), opt(ja ? "行 2" : "Row 2")];
    q.cols = [opt(ja ? "列 1" : "Column 1"), opt(ja ? "列 2" : "Column 2")];
  }
  if (type === "date") q.year = true;
  return q;
}

/** A new survey: no title, and one question to begin with. */
export const blankForm = (lang = "ja") => ({ v: FORM_V, title: "", desc: "", quiz: { on: false, show: "teacher" }, items: [blankItem("radio", new Set(), lang)] });

/** A small example form (the editor's "start from an example", and the tests). */
export function sampleForm(lang = "ja") {
  const ja = lang === "ja";
  return {
    v: FORM_V,
    title: ja ? "今日の授業のふりかえり" : "Today's class: a quick look back",
    desc: ja ? "名前は書かないでください。1分ほどで終わります。" : "Please do not write your name. It takes about a minute.",
    quiz: { on: false, show: "teacher" },
    items: [
      { id: "q1", type: "radio", title: ja ? "実験の結果は、教科書の値と比べてどうでしたか。" : "How did your result compare with the textbook value?",
        required: true, vis: "after",
        options: [{ id: "a", label: ja ? "ほぼ同じ" : "About the same" }, { id: "b", label: ja ? "大きかった" : "Larger" },
          { id: "c", label: ja ? "小さかった" : "Smaller" }, { id: "d", label: ja ? "わからない" : "Not sure" }] },
      { id: "q2", type: "scale", title: ja ? "今日の内容は、どのくらい理解できましたか。" : "How well did you understand today's topic?",
        required: true, vis: "live", lo: 1, hi: 5, loLabel: ja ? "まったく" : "Not at all", hiLabel: ja ? "よく理解できた" : "Very well" },
      { id: "q3", type: "checkbox", title: ja ? "難しかったところを選んでください（いくつでも）。" : "Which parts were hard? (choose any)",
        vis: "live", other: true,
        options: [{ id: "a", label: ja ? "用語" : "The terms" }, { id: "b", label: ja ? "グラフの読み方" : "Reading the graphs" },
          { id: "c", label: ja ? "実験の手順" : "The procedure" }] },
      { id: "q4", type: "paragraph", title: ja ? "質問や感想があれば書いてください。" : "Any questions or comments?", vis: "teacher" },
    ],
  };
}

// Lenient import of surveys written by an AI chat, an AI agent or by hand (survey/edit.html: 開く・取り込む →
// AI・テキストから一括取り込み). No DOM code: it runs in browsers and in Node (the tests).
//
//   extractJson(text)                 → the JSON object or array in a reply. Tolerated: Markdown fences, prose
//                                       around the JSON, a byte order mark, commas before a closing bracket,
//                                       comments, line breaks inside strings and "smart quotes" used as JSON quotes.
//   normalizeImport(value, { lang })  → { kind: "form", form, notes } | { kind: "set", set: { name, templates }, notes }
//   errorMessage(err, lang)           → one sentence for the screen
//   errorReport(err, lang)            → a block the teacher can paste back to the AI
//   ImportError                       → every problem: .code, .path ("questions[2].options"), .index, .field, …
//   AI_FORMAT                         → the field names of the AI format (ai-prompt.js and ai-guide.md name them all)
//
// What normalizeImport accepts (a string is passed through extractJson first):
//   a) the minimal format for AI: { schemaVersion: 1, title, description, quiz, send, questions: [{ type, title, … }] }
//      (the specification: survey/ai-guide.md and the prompt in survey/ai-prompt.js). Choices, rows and columns are
//      plain strings, and quiz answers name them by their text; ids are made here.
//   b) this site's own form { v, title, items: [{ id, type, … }] }, the data of a saved file or the editor's draft
//      record ({ …, form }): missing or repeated ids are replaced, then cleanForm.
//   c) a template set: { schemaVersion: 1, set: "name", templates: [{ name, …a form as in a) or b)… }] }, also
//      { set: { name, templates: [{ name, form }] } } as in the set files of survey/keepfile.js.
// Every form ends in cleanForm (js/survey/form.js). Problems throw an ImportError that names the question (index,
// title) and the field; small fixes (another name for a field, unknown fields left out, text cut to its limit)
// become notes: short sentences in `lang`.

import {
  FORM_V, TYPES, BLOCKS, VIS, ICONS, GRADABLE, CHOICE_TYPES, GRID_TYPES, LIMITS,
  FormError, cleanForm, cleanLine, cleanBlock, newId, youtubeId, defaultVis,
} from "../js/survey/form.js";

export const SCHEMA_VERSION = 1;
export const GUIDE_URL = "https://tsutchy011.github.io/psychoacoustics-minilab/survey/ai-guide.md";
export const SET_TEMPLATES_MAX = 40;     // templates in one set (as TEMPLATES_MAX in survey/sets.js)
export const SET_NAME_MAX = 80;          // the name of a set or a template (as NAME_MAX in survey/sets.js)
export const SCALE_LABEL_MAX = 60;       // the end labels of a scale (as in form.js)
/** Pure tones (as js/survey/form.js cleans them): ranges [lo, hi], defaults, and the length of a label. */
export const TONE = Object.freeze({
  freq: [20, 20000], ms: [20, 5000], db: [-60, 0], gap: [0, 3000],
  msDefault: 500, dbDefault: -20, gapDefault: 400, label: 20,
});

/** The field names of the AI format. Every one of them is explained in ai-prompt.js and ai-guide.md (a test checks). */
export const AI_FORMAT = Object.freeze({
  top: ["schemaVersion", "title", "description", "quiz", "send", "questions"],
  quiz: ["show"],
  question: ["type", "title", "description", "required", "visibility", "stimulus", "options", "other", "shuffle", "min", "max",
    "answer", "points", "explain", "minLabel", "maxLabel", "levels", "icon", "rows", "columns", "oncePerColumn",
    "resultOrder", "resultLabels", "wait", "waitNote",
    "includeYear", "includeTime", "duration", "validation", "tones", "gap", "image", "alt", "video", "audio"],
  tone: ["freq", "ms", "db", "label"],
  validation: ["number", "length", "email", "url", "regex", "integer", "message"],
  set: ["set", "templates", "name"],
  types: [...TYPES, ...BLOCKS],
});

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const str = v => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const ID_RE = /^[a-z0-9]{1,8}$/;
const FORM_KB = Math.round(LIMITS.formBytes / 1000);   // the size limit of a survey, in the messages
const RESERVED = new Set(["next", "submit", "form"]);   // jump targets and FormError's "whole form": never item ids
const ALL_TYPES = AI_FORMAT.types;

/** A value as it is shown in messages: strings in double quotes, other values as short JSON. */
export function showValue(v) {
  if (v === undefined) return "undefined";
  let s;
  try { s = JSON.stringify(v); } catch { s = String(v); }
  if (s === undefined) s = String(v);
  return [...s].length > 80 ? [...s].slice(0, 77).join("") + "…" : s;
}

// ---------------------------------------------------------------- errors

/**
 * One problem in an import.
 *   code      what is wrong (see MSG below)
 *   path      where in the JSON: "questions[2].options", "templates[1].questions[0].answer" ("" = the whole)
 *   index     the 0-based index of the question in its list (questions or items), or null
 *   field     the field concerned ("options", "tones[0].freq" …), or ""
 *   title     the question's title (for messages); template / templateName: the template of a set, or null / ""
 *   value     the value in question, as shown (showValue); allowed: what may be written there (language-neutral)
 *   list      for answer_not_option: "options" or "columns"
 *   n, max    for too_many: how many there are and the limit
 *   line, column, near   for bad_json: where (1-based) and the text before and after that point
 *   detail    more about it (bad_json: the parser's words or "unclosed"; form_error: the FormError code)
 */
export class ImportError extends Error {
  constructor(code, { path = "", index = null, field = "", detail = "", title = "", value, allowed = "", list = "",
    template = null, templateName = "", n, max, line = 0, column = 0, near = null } = {}) {
    super(path ? `${code} (${path})` : code);
    this.name = "ImportError";
    Object.assign(this, { code, path, index, field, detail, title, value, allowed, list, template, templateName, n, max, line, column, near });
  }
}

// ---------------------------------------------------------------- finding the JSON in a reply

const QUOTES = "\u201C\u201D\u201E\u201F\uFF02";   // “ ” „ ‟ ＂ : quotes that word processors and chats put in place of "
const isQuote = c => !!c && QUOTES.includes(c);
const SPACE = /\s/;

/** The next index from j that is not white space or inside a comment. */
function skipSpace(s, j, to) {
  for (;;) {
    while (j < to && SPACE.test(s[j])) j++;
    if (s[j] === "/" && s[j + 1] === "/") { while (j < to && s[j] !== "\n") j++; continue; }
    if (s[j] === "/" && s[j + 1] === "*") { const e = s.indexOf("*/", j + 2); j = e < 0 || e >= to ? to : e + 2; continue; }
    return j;
  }
}

/**
 * Copy one JSON value that starts at s[start] ("{" or "[") into strict JSON, up to its closing bracket (not past
 * `to`): smart quotes used as quotes become ", control characters inside strings become escapes, comments and
 * commas right before a closing bracket are left out. A smart quote closes a string only when the next thing
 * is ":", ",", "}", "]" or the end, so that quotes inside Japanese text stay as they are.
 * Returns { out, map, end }: map[k] is the index in s of out[k]; end is the index after the closing bracket, or -1.
 */
function repair(s, start, to) {
  let out = "";
  const map = [];
  const put = (t, at) => { out += t; for (let k = 0; k < t.length; k++) map.push(at); };
  let depth = 0;
  let i = start;
  while (i < to) {
    const c = s[i];
    if (c === '"' || isQuote(c)) {
      const smart = c !== '"';
      put('"', i++);
      let closed = false;
      while (i < to) {
        const d = s[i];
        if (d === "\\") { put(d + (i + 1 < to ? s[i + 1] : ""), i); i += 2; continue; }
        if (!smart && d === '"') { put('"', i++); closed = true; break; }
        if (smart && isQuote(d)) {
          const j = skipSpace(s, i + 1, to);
          if (j >= to || ":,}]".includes(s[j])) { put('"', i++); closed = true; break; }
        }
        if (smart && d === '"') { put('\\"', i++); continue; }
        const code = d.charCodeAt(0);
        if (code < 0x20) {
          put(code === 10 ? "\\n" : code === 13 ? "\\r" : code === 9 ? "\\t" : "\\u" + code.toString(16).padStart(4, "0"), i++);
          continue;
        }
        put(d, i++);
      }
      if (!closed) return { out, map, end: -1 };
      continue;
    }
    if (c === "/" && (s[i + 1] === "/" || s[i + 1] === "*")) { i = skipSpace(s, i, to); continue; }
    if (c === ",") {
      const j = skipSpace(s, i + 1, to);
      if (s[j] === "}" || s[j] === "]") { i++; continue; }
    }
    put(c, i++);
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth <= 0) return { out, map, end: i };
    }
  }
  return { out, map, end: -1 };
}

/** The index of the first error in strict JSON text t, or -1 (JSON.parse does not always say where). */
function errorAt(t) {
  let i = 0;
  const ws = () => { while (i < t.length && " \t\n\r".includes(t[i])) i++; };
  const fail = () => { throw i; };
  const string = () => {
    i++;
    while (i < t.length) {
      const c = t[i];
      if (c === "\\") {
        const e = t[i + 1];
        if (e === "u") { if (!/^[0-9a-fA-F]{4}$/.test(t.slice(i + 2, i + 6))) { i++; fail(); } i += 6; continue; }
        if (!e || !'"\\/bfnrt'.includes(e)) { i++; fail(); }
        i += 2;
        continue;
      }
      if (c === '"') { i++; return; }
      if (c < " ") fail();
      i++;
    }
    fail();
  };
  const value = () => {
    ws();
    const c = t[i];
    if (c === "{") {
      i++; ws();
      if (t[i] === "}") { i++; return; }
      for (;;) {
        ws();
        if (t[i] !== '"') fail();
        string(); ws();
        if (t[i] !== ":") fail();
        i++;
        value(); ws();
        if (t[i] === ",") { i++; continue; }
        if (t[i] === "}") { i++; return; }
        fail();
      }
    }
    if (c === "[") {
      i++; ws();
      if (t[i] === "]") { i++; return; }
      for (;;) {
        value(); ws();
        if (t[i] === ",") { i++; continue; }
        if (t[i] === "]") { i++; return; }
        fail();
      }
    }
    if (c === '"') return string();
    const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(t.slice(i, i + 64));
    if (!m) fail();
    i += m[0].length;
  };
  try {
    value(); ws();
    if (i < t.length) fail();
    return -1;
  } catch (e) {
    return typeof e === "number" ? e : -1;          // -1 also when the nesting is too deep to follow
  }
}

/** Line and column (1-based) of index `at` in s, and up to 40 characters before and after it on that line. */
function placeOf(s, at) {
  const a = Math.max(0, Math.min(at, s.length));
  const lineStart = s.lastIndexOf("\n", a - 1) + 1;
  let lineEnd = s.indexOf("\n", a);
  if (lineEnd < 0) lineEnd = s.length;
  const before = [...s.slice(lineStart, a)].slice(-40).join("");
  const after = [...s.slice(a, lineEnd)].slice(0, 40).join("");
  let line = 1;
  for (let k = 0; k < lineStart; k++) if (s[k] === "\n") line++;
  return { line, column: a - lineStart + 1, near: [before, after.replace(/\r$/, "")] };
}

/** Does s[i] ("{" or "[") start something that looks like JSON (not "{例}" or "[1]" in prose)? */
function looksLikeJson(s, i, to) {
  const j = skipSpace(s, i + 1, to);
  const c = s[j];
  if (s[i] === "{") return c === '"' || c === "}" || isQuote(c);
  return c === "{";
}

/** The JSON values in s[from, to): the outermost ones only. Returns { value } for the longest that parses,
 *  or { err } for the longest that does not, or {} when there is none. */
function scan(s, from, to) {
  let best = null, bad = null;
  for (let i = from; i < to; i++) {
    const c = s[i];
    if ((c !== "{" && c !== "[") || !looksLikeJson(s, i, to)) continue;
    const r = repair(s, i, to);
    if (r.end < 0) {
      const err = new ImportError("bad_json", { detail: "unclosed", ...placeOf(s, i) });
      if (!bad || to - i > bad.span) bad = { span: to - i, err };
      break;                                      // everything after it is inside it
    }
    const span = r.end - i;
    try {
      const value = JSON.parse(r.out);
      if (!best || span > best.span) best = { span, value };
    } catch (e) {
      const k = errorAt(r.out);
      const at = r.map[Math.max(0, Math.min(k < 0 ? r.out.length - 1 : k, r.map.length - 1))];
      const why = String((e && e.message) || "").replace(/\s*in JSON at position.*$/, "").replace(/,\s*".*$/, "").trim();
      const err = new ImportError("bad_json", { detail: why, ...placeOf(s, at) });
      if (!bad || span > bad.span) bad = { span, err };
    }
    i = r.end - 1;
  }
  return best ? { value: best.value } : bad ? { err: bad.err } : {};
}

/**
 * The JSON object or array in a text: the whole text, or the contents of a Markdown fence (```json fences first),
 * or the longest JSON value found in the text. Throws ImportError "no_json" (nothing that looks like JSON) or
 * "bad_json" (with line, column, near and detail).
 */
export function extractJson(text) {
  const s = String(text == null ? "" : text).replace(/^\uFEFF/, "");
  const whole = s.trim();
  if (/^[[{]/.test(whole)) {
    try {
      const v = JSON.parse(whole);
      if (v && typeof v === "object") return v;
    } catch { /* look closer below */ }
  }
  const fences = [];
  const re = /(```+|~~~+)[ \t]*([^\n`]*)\n/g;
  for (let m; (m = re.exec(s));) {
    const from = m.index + m[0].length;
    const close = s.indexOf(m[1], from);
    fences.push({ lang: m[2].trim().toLowerCase(), from, to: close < 0 ? s.length : close });
    re.lastIndex = close < 0 ? s.length : close + m[1].length;
  }
  const isJson = f => /^json/.test(f.lang);
  const regions = [...fences.filter(isJson), ...fences.filter(f => !isJson(f)), { from: 0, to: s.length }];
  let firstErr = null;
  for (const r of regions) {
    const got = scan(s, r.from, r.to);
    if (own(got, "value")) return got.value;
    if (got.err && !firstErr) firstErr = got.err;
  }
  throw firstErr || new ImportError("no_json");
}

// ---------------------------------------------------------------- notes (fixes that need no answer from the teacher)

/** Notes of one import: the same fix in several questions becomes one note that lists them. */
class Notes {
  constructor(ja) { this.ja = ja; this.map = new Map(); }
  add(kind, arg = "", at = null) {
    const w = at ? whereShort(at, this.ja) : "";
    const key = `${kind}|${arg}|${w ? "in" : "top"}`;      // the top of the form apart from its questions
    let e = this.map.get(key);
    if (!e) this.map.set(key, (e = { kind, arg, where: [] }));
    if (w && !e.where.includes(w)) e.where.push(w);
  }
  list() {
    return [...this.map.values()].map(e => {
      const text = NOTE[this.ja ? "ja" : "en"][e.kind](e.arg);
      if (!e.where.length) return text + (this.ja ? "。" : ".");
      const shown = e.where.slice(0, 6).join(this.ja ? "、" : ", ");
      const more = e.where.length > 6 ? (this.ja ? ` ほか${e.where.length - 6}件` : ` and ${e.where.length - 6} more`) : "";
      return this.ja ? `${text}（${shown}${more}）。` : `${text} (${shown}${more}).`;
    });
  }
}

const pair = a => a.split("→");
const NOTE = {
  ja: {
    alias: a => `${pair(a)[0]} を ${pair(a)[1]} として読みました`,
    type_alias: a => `type "${pair(a)[0]}" を "${pair(a)[1]}" として読みました`,
    type_guess: a => `type がないため、"${a}" として読みました`,
    unknown_field: a => `未知の項目 ${a} を無視しました`,
    unused_field: a => `${a} はこの形式では使われないため、無視しました`,
    cut: a => `${a} が上限の文字数を超えたため、切り詰めました`,
    dup: a => `${a} の重複を1つにまとめました`,
    blank: a => `${a} の空の項目を除きました`,
    quiz_on: () => "answer があるため、採点あり（quiz: true）として読みました",
    quiz_off: () => "quiz が false のため、answer・points・explain は使いませんでした",
    not_gradable: a => `${a} は自動採点できないため、answer・points・explain は使いませんでした`,
    media_extra: a => `画像・音声・動画・純音は1つの質問に1つまでのため、${a} は使いませんでした`,
    pick_clamp: () => "max が選択肢の数を超えていたため、選択肢の数にしました",
    icon: a => `icon ${a} は使えないため、"star" にしました`,
    id_fixed: a => `id のない項目、または重複した id に新しい id を付けました（${a}）`,
    version: a => `schemaVersion ${a} には対応していないため、1 として読みました`,
  },
  en: {
    alias: a => `Read "${pair(a)[0]}" as "${pair(a)[1]}"`,
    type_alias: a => `Read type "${pair(a)[0]}" as "${pair(a)[1]}"`,
    type_guess: a => `No type given: read as "${a}"`,
    unknown_field: a => `Ignored the unknown field "${a}"`,
    unused_field: a => `Ignored "${a}", which this type does not use`,
    cut: a => `Shortened "${a}" to its maximum length`,
    dup: a => `Merged repeated entries in "${a}"`,
    blank: a => `Removed empty entries from "${a}"`,
    quiz_on: () => `Read as a quiz ("quiz": true), since answers are given`,
    quiz_off: () => `"quiz" is false, so "answer", "points" and "explain" were not used`,
    not_gradable: a => `"${a}" questions are not marked automatically, so "answer", "points" and "explain" were not used`,
    media_extra: a => `A question carries one image, audio file, video or set of tones: "${a}" was not used`,
    pick_clamp: () => `"max" was more than the number of options and was lowered to it`,
    icon: a => `The icon ${a} is not available: "star" is used`,
    id_fixed: a => `Gave new ids to items without an id or with a repeated one (${a})`,
    version: a => `schemaVersion ${a} is not known: read as 1`,
  },
};

/** "3問目" / "テンプレート2の3問目" (ja), "Q3" / "template 2, Q3" (en). */
function whereShort(at, ja) {
  const t = at.template != null ? (ja ? `テンプレート${at.template + 1}` : `template ${at.template + 1}`) : "";
  const q = at.index != null ? (ja ? `${at.index + 1}問目` : `Q${at.index + 1}`) : "";
  if (t && q) return ja ? `${t}の${q}` : `${t}, ${q}`;
  return t || q;
}

// ---------------------------------------------------------------- reading values

const pathJoin = (a, b) => (!b ? a : !a ? b : b.startsWith("[") ? a + b : `${a}.${b}`);
const topAt = cx => ({ path: cx.base, index: null, title: "", template: cx.template, templateName: cx.templateName });
/** Throw an ImportError at `at` (a question or the top of a form) for `field`. */
function fail(code, at, field = "", more = {}) {
  throw new ImportError(code, { ...at, path: pathJoin(at.path, field), field, ...more });
}

/**
 * A grid's resultOrder (where each row goes in the results: 1…n, in the order of rows) and resultLabels (the names of
 * the places 1…n in the results) → the form's resRows: the rows in the order of the results. resultLabels alone keeps
 * the order. Students still answer in the order of rows.
 */
function resultRowsOf(q, rows, at) {
  const n = rows.length;
  let order = rows.map((_, i) => i + 1);
  if (q.resultOrder != null) {
    const arr = Array.isArray(q.resultOrder) ? q.resultOrder.map(v => intIn(v, 1, n)) : null;
    if (!arr || arr.length !== n || arr.some(v => v == null) || new Set(arr).size !== n) {
      fail("bad_result_order", at, "resultOrder", { value: showValue(q.resultOrder), n });
    }
    order = arr;
  }
  let names = [];
  if (q.resultLabels != null) {
    if (!Array.isArray(q.resultLabels) || q.resultLabels.length !== n) {
      fail("bad_result_labels", at, "resultLabels", { value: showValue(q.resultLabels), n });
    }
    names = q.resultLabels.map((v, k) => {
      if (v != null && typeof v !== "string" && !(typeof v === "number" && Number.isFinite(v))) {
        fail("bad_value", at, `resultLabels[${k}]`, { value: showValue(v), allowed: "string" });
      }
      return cleanLine(str(v), LIMITS.label);
    });
  }
  const out = new Array(n);
  order.forEach((pos, i) => { out[pos - 1] = { id: rows[i].id, label: names[pos - 1] || "" }; });
  return out;
}

/**
 * What was played in a question, for the results (js/survey/form.js: stimulus; students never get it): a text. A grid can have
 * one for each row instead: { "row": "text" }, a list as long as rows, or in the rows themselves ({ "label", "stimulus" }).
 */
function readStimulus(q, it, at, cx) {
  const put = (o, v, field) => { const s = block(v, LIMITS.stimulus, at, field, cx); if (s) o.stimulus = s; };
  const v = q.stimulus;
  if (GRID_TYPES.includes(it.type)) {
    const given = (typeof q.rows === "string" ? q.rows.split(/\r?\n/) : q.rows).map(r => ({ o: r, row: byLabel(it.rows, str(labelOf(r))) }));      // (it.rows has no blank or double ones)
    for (const { o, row } of given) if (row && isObj(o)) put(row, o.stimulus, "rows");
    if (Array.isArray(v)) {
      if (v.length !== given.length) fail("bad_stimulus", at, "stimulus", { value: showValue(v), n: given.length });
      given.forEach(({ row }, i) => { if (row) put(row, v[i], `stimulus[${i}]`); });
      return;
    }
    if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        const row = byLabel(it.rows, k);
        if (!row) fail("stimulus_not_row", at, "stimulus", { value: showValue(k), allowed: shortList(it.rows.map(o => o.label)) });
        put(row, x, "stimulus");
      }
      return;
    }
  }
  put(it, Array.isArray(v) && v.every(isLabel) ? v.join("\n") : v, "stimulus");
}

/** Text on one line, at most `max` characters (a note when it was cut). Numbers become text. */
function line(v, max, at, field, cx) {
  if (v == null) return "";
  if (typeof v !== "string" && !(typeof v === "number" && Number.isFinite(v))) fail("bad_value", at, field, { value: showValue(v), allowed: "string" });
  const full = cleanLine(String(v), Infinity), out = cleanLine(full, max);
  if (out !== full) cx.notes.add("cut", field, at);
  return out;
}
/** Text that may keep line breaks. */
function block(v, max, at, field, cx) {
  if (v == null) return "";
  if (typeof v !== "string" && !(typeof v === "number" && Number.isFinite(v))) fail("bad_value", at, field, { value: showValue(v), allowed: "string" });
  const full = cleanBlock(String(v), Infinity), out = cleanBlock(full, max);
  if (out !== full) cx.notes.add("cut", field, at);
  return out;
}
function bool(v, at, field, dflt) {
  if (v === undefined || v === null) return dflt;
  if (v === true || v === "true") return true;
  if (v === false || v === "false") return false;
  return fail("bad_value", at, field, { value: showValue(v), allowed: "true | false" });
}
/** A number, also from text such as "1000", "1 kHz", "500ms", "−20 dB" (a minus sign or a full-width digit is fine). */
function numberish(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.normalize("NFKC").replace(/\u2212/g, "-").replace(/,/g, "").trim();
  let k = 1;
  const m = s.match(/^(.*?)\s*(khz|hz|ms|db)$/i);
  if (m) { s = m[1]; if (m[2].toLowerCase() === "khz") k = 1000; }
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) * k : null;
}
const intIn = (v, lo, hi) => { const n = numberish(v); return n != null && Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const numIn = (v, lo, hi) => { const n = numberish(v); return n != null && n >= lo && n <= hi ? n : null; };
const loose = s => String(s).normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const shortList = list => { const s = list.map(showValue).join(", "); return [...s].length > 400 ? [...s].slice(0, 399).join("") + "…" : s; };

/** Rename fields written under another name (`map`: alias → name); a note for each. */
function aliased(o, map, at, cx) {
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    const to = own(map, k) ? map[k] : "";
    if (!to) { if (!own(out, k)) out[k] = v; continue; }
    if (own(o, to)) { cx.notes.add("unknown_field", k, at); continue; }   // both written: the alias is left out
    out[to] = v;
    cx.notes.add("alias", `${k}→${to}`, at);
  }
  return out;
}

/** What an entry of such a list says: a string, or { label }. */
const labelOf = x => (isObj(x) ? (x.label ?? x.text ?? x.title) : x);
/** Choices, rows or columns: strings (or { label }) → [{ id, label }], without empty or repeated ones. */
function labels(list, max, field, at, cx) {
  if (list === undefined || list === null) fail("no_options", at, field);
  const arr = typeof list === "string" ? list.split(/\r?\n/) : list;
  if (!Array.isArray(arr)) fail("bad_value", at, field, { value: showValue(list), allowed: '["…", "…"]' });
  const out = [], seen = new Set(), ids = new Set();
  arr.forEach((x, k) => {
    const raw = labelOf(x);
    if (raw != null && typeof raw !== "string" && !(typeof raw === "number" && Number.isFinite(raw))) {
      fail("bad_value", at, `${field}[${k}]`, { value: showValue(x), allowed: "string" });
    }
    const full = cleanLine(str(raw), Infinity), label = cleanLine(full, LIMITS.label);
    if (label !== full) cx.notes.add("cut", field, at);
    if (!label) { cx.notes.add("blank", field, at); return; }
    if (seen.has(label)) { cx.notes.add("dup", field, at); return; }
    seen.add(label);
    const id = newId(ids, 3);
    ids.add(id);
    out.push({ id, label });
  });
  if (!out.length) fail("no_options", at, field);
  if (out.length > max) fail("too_many", at, field, { n: out.length, max });
  return out;
}

/** The entry of `list` whose label is v (exactly, or else the only one that matches without case, width or spaces). */
function byLabel(list, v) {
  const s = cleanLine(String(v), LIMITS.label);
  const exact = list.find(o => o.label === s);
  if (exact) return exact;
  const n = loose(s), hits = list.filter(o => loose(o.label) === n);
  return hits.length === 1 ? hits[0] : null;
}
const isLabel = v => typeof v === "string" || (typeof v === "number" && Number.isFinite(v));

function pick(list, v, at, listName, type) {
  if (!isLabel(v)) fail("bad_answer", at, "answer", { value: showValue(v), detail: type });
  const hit = byLabel(list, v);
  if (!hit) fail("answer_not_option", at, "answer", { value: showValue(v), list: listName, allowed: shortList(list.map(o => o.label)) });
  return hit.id;
}

/** A quiz answer written with labels → the shape of form.js (option, row and column ids). */
function readAnswer(type, a, it, at) {
  const bad = () => fail("bad_answer", at, "answer", { value: showValue(a), detail: type });
  if (type === "radio" || type === "dropdown") {
    const v = Array.isArray(a) ? (a.length === 1 ? a[0] : bad()) : a;
    return pick(it.options, v, at, "options", type);
  }
  if (type === "checkbox") {
    const ids = new Set((Array.isArray(a) ? a : [a]).map(x => pick(it.options, x, at, "options", type)));
    return it.options.map(o => o.id).filter(id => ids.has(id));
  }
  if (type === "short") {
    const list = Array.isArray(a) ? a : [a];
    if (!list.every(isLabel)) bad();
    const out = [...new Set(list.map(x => cleanLine(String(x), LIMITS.short)).filter(Boolean))];
    if (out.length > LIMITS.accepted) fail("too_many", at, "answer", { n: out.length, max: LIMITS.accepted });
    return out;
  }
  // grid, checkgrid: { "row": "column" } / { "row": ["column", …] }
  if (!isObj(a)) bad();
  const out = {};
  for (const [rk, cv] of Object.entries(a)) {
    const row = byLabel(it.rows, rk);
    if (!row) fail("answer_not_row", at, "answer", { value: showValue(rk), allowed: shortList(it.rows.map(o => o.label)) });
    if (cv == null || cv === "") continue;
    if (type === "grid") {
      const v = Array.isArray(cv) ? (cv.length === 1 ? cv[0] : bad()) : cv;
      out[row.id] = pick(it.cols, v, at, "columns", type);
    } else {
      const ids = new Set((Array.isArray(cv) ? cv : [cv]).map(x => pick(it.cols, x, at, "columns", type)));
      if (ids.size) out[row.id] = it.cols.map(c => c.id).filter(id => ids.has(id));
    }
  }
  return out;
}

/** An https address (as form.js accepts it), or not_https. */
function httpsUrl(v, at, field) {
  const raw = typeof v === "string" ? v.trim() : "";
  let ok = /^https:\/\//i.test(raw) && raw.length <= 500;
  if (ok) {
    try { const u = new URL(raw); ok = u.protocol === "https:" && !!u.hostname && !u.username && !u.password; } catch { ok = false; }
  }
  if (!ok) fail("not_https", at, field, { value: showValue(v), allowed: "https://…" });
  return raw;
}
function videoUrl(v, at, field = "video") {
  const id = youtubeId(typeof v === "string" ? v.trim() : "");
  if (!id) fail("not_youtube", at, field, { value: showValue(v), allowed: "https://www.youtube.com/watch?v=… | https://youtu.be/…" });
  return `https://www.youtube.com/watch?v=${id}`;
}

const TONE_ALIAS = { f: "freq", frequency: "freq", hz: "freq", duration: "ms", length: "ms", level: "db", dB: "db", name: "label" };
const range = ([lo, hi]) => `${lo}–${hi}`;

/** tones (+ gap) → { kind: "tone", tones: [{ f, ms, db }], gap, labels? } */
function readTones(list0, gap, at, cx) {
  const list = isObj(list0) || typeof list0 === "number" ? [list0] : list0;
  if (!Array.isArray(list) || !list.length) fail("bad_tone", at, "tones", { value: showValue(list0), allowed: '[{ "freq": 1000, "ms": 500, "db": -20 }]' });
  if (list.length > LIMITS.tones) fail("too_many", at, "tones", { n: list.length, max: LIMITS.tones });
  const tones = [], names = [];
  list.forEach((t0, j) => {
    const f0 = `tones[${j}]`;
    if (!isObj(t0) && typeof t0 !== "number") fail("bad_tone", at, f0, { value: showValue(t0), allowed: '{ "freq": 1000, "ms": 500, "db": -20 }' });
    const t = typeof t0 === "number" ? { freq: t0 } : aliased(t0, TONE_ALIAS, at, cx);
    for (const k of Object.keys(t)) if (!AI_FORMAT.tone.includes(k)) cx.notes.add("unknown_field", `${f0}.${k}`, at);
    const get = (k, rng, dflt) => {
      if (t[k] === undefined || t[k] === null) {
        if (dflt === undefined) fail("bad_tone", at, `${f0}.${k}`, { value: "undefined", allowed: range(rng) });
        return dflt;
      }
      const n = numIn(t[k], rng[0], rng[1]);
      return n == null ? fail("bad_tone", at, `${f0}.${k}`, { value: showValue(t[k]), allowed: range(rng) }) : n;
    };
    const f = get("freq", TONE.freq);
    const ms = get("ms", TONE.ms, TONE.msDefault);
    const db = get("db", TONE.db, TONE.dbDefault);
    tones.push({ f: Math.round(f * 100) / 100, ms: Math.round(ms), db: Math.round(db) });
    names.push(line(t.label, TONE.label, at, `${f0}.label`, cx));
  });
  let g = TONE.gapDefault;
  if (gap !== undefined && gap !== null) {
    const n = numIn(gap, TONE.gap[0], TONE.gap[1]);
    if (n == null) fail("bad_tone", at, "gap", { value: showValue(gap), allowed: range(TONE.gap) });
    g = Math.round(n);
  }
  const m = { kind: "tone", tones, gap: g };
  if (names.some(Boolean)) m.labels = names;
  return m;
}

/** The one picture or sound of a question: tones, audio, image or video (the first given; the rest is noted). */
function readMedia(q, at, cx) {
  const given = ["tones", "audio", "image", "video"].filter(k => q[k] !== undefined && q[k] !== null && q[k] !== "");
  if (!given.length) {
    if (q.gap !== undefined) cx.notes.add("unused_field", "gap", at);
    if (q.alt !== undefined) cx.notes.add("unused_field", "alt", at);
    return null;
  }
  for (const k of given.slice(1)) cx.notes.add("media_extra", k, at);
  const k = given[0];
  if (k !== "tones" && q.gap !== undefined) cx.notes.add("unused_field", "gap", at);
  if (k !== "image" && q.alt !== undefined) cx.notes.add("unused_field", "alt", at);
  if (k === "tones") return readTones(q.tones, q.gap, at, cx);
  if (k === "audio") return { kind: "audio", src: httpsUrl(q.audio, at, "audio") };
  if (k === "video") return { kind: "video", src: videoUrl(q.video, at) };
  const m = { kind: "image", src: httpsUrl(q.image, at, "image") };
  const alt = line(q.alt, LIMITS.label, at, "alt", cx);
  if (alt) m.alt = alt;
  return m;
}

const VALID_ALLOWED = '{"number": {"min", "max", "integer"}} | {"length": {"min", "max"}} | "email" | "url" | {"regex": "…"}';

/** validation (short, paragraph) → form.js `valid`. number, email and url are for short answers only. */
function readValid(v, type, at, cx) {
  if (v === undefined || v === null || v === false || v === "") return null;
  const bad = (detail = "") => fail("bad_validation", at, "validation", { value: showValue(v), allowed: VALID_ALLOWED, detail });
  const shortOnly = k => { if (type !== "short") bad(`${k}:short`); };
  if (typeof v === "string") {
    const k = v.trim().toLowerCase();
    if (k !== "email" && k !== "url") bad();
    shortOnly(k);
    return { kind: k };
  }
  if (!isObj(v)) bad();
  const kinds = Object.keys(v).filter(k => k !== "message");
  if (kinds.length !== 1) bad("one");
  const k = kinds[0], x = v[k];
  let out;
  if (k === "number") {
    shortOnly(k);
    const o = x === true ? {} : x;
    if (!isObj(o)) bad();
    out = { kind: "number" };
    if (bool(o.integer, at, "validation.number.integer", false)) out.int = true;
    for (const e of ["min", "max"]) {
      if (o[e] == null || o[e] === "") continue;
      const n = numberish(o[e]);
      if (n == null) bad();
      out[e] = n;
    }
    if (out.min != null && out.max != null && out.min > out.max) bad("range");
  } else if (k === "length") {
    if (!isObj(x)) bad();
    const cap = type === "paragraph" ? LIMITS.paragraph : LIMITS.short;
    out = { kind: "length" };
    for (const [e, lo] of [["min", 0], ["max", 1]]) {
      if (x[e] == null || x[e] === "") continue;
      const n = intIn(x[e], lo, cap);
      if (n == null) bad("range");
      out[e] = n;
    }
    if (out.min == null && out.max == null) bad();
    if (out.min != null && out.max != null && out.min > out.max) bad("range");
  } else if (k === "email" || k === "url") {
    shortOnly(k);
    if (x !== true) bad();
    out = { kind: k };
  } else if (k === "regex") {
    const pattern = typeof x === "string" ? x : isObj(x) && typeof x.pattern === "string" ? x.pattern : "";
    if (!pattern || pattern.length > LIMITS.pattern) bad("regex");
    try { new RegExp(pattern, "u"); } catch { bad("regex"); }
    out = { kind: "regex", pattern };
  } else bad();
  const msg = line(v.message, LIMITS.msg, at, "validation.message", cx);
  if (msg) out.msg = msg;
  return out;
}

// ---------------------------------------------------------------- the minimal format → form.js items

const TYPE_ALIAS = {
  multiple_choice: "radio", multiplechoice: "radio", choice: "radio", single: "radio", single_choice: "radio",
  radio_button: "radio", radiobutton: "radio",
  checkboxes: "checkbox", multi: "checkbox", multiple: "checkbox", multi_choice: "checkbox", multiple_select: "checkbox",
  select: "dropdown", pulldown: "dropdown", pull_down: "dropdown", list: "dropdown",
  short_answer: "short", shortanswer: "short", short_text: "short", text_short: "short", input: "short",
  long: "paragraph", long_answer: "paragraph", long_text: "paragraph", textarea: "paragraph", essay: "paragraph",
  linear_scale: "scale", linearscale: "scale", likert: "scale",
  stars: "rating", star: "rating",
  multiple_choice_grid: "grid", radio_grid: "grid", choice_grid: "grid",
  checkbox_grid: "checkgrid", check_grid: "checkgrid", checkboxgrid: "checkgrid",
  page: "section", page_break: "section", pagebreak: "section",
  title: "text", heading: "text", title_and_description: "text", statement: "text",
  picture: "image", photo: "image", youtube: "video",
};
const Q_ALIAS = {
  desc: "description", vis: "visibility", explanation: "explain", choices: "options", cols: "columns",
  lo: "min", hi: "max", loLabel: "minLabel", hiLabel: "maxLabel", perCol: "oncePerColumn",
  year: "includeYear", time: "includeTime", question: "title", correct: "answer", correctAnswer: "answer", score: "points",
  stimuli: "stimulus", played: "stimulus", stimulusNote: "stimulus",
};
const BASE_F = ["type", "title", "description", "required", "visibility", "stimulus"];        // (the first three: other items too)
const MEDIA_F = ["tones", "gap", "image", "alt", "audio", "video"];
const QUIZ_F = ["answer", "points", "explain"];
const TYPE_F = {
  radio: ["options", "other", "shuffle"], dropdown: ["options", "shuffle"],
  checkbox: ["options", "other", "shuffle", "min", "max"],
  short: ["validation"], paragraph: ["validation"],
  scale: ["min", "max", "minLabel", "maxLabel"], rating: ["levels", "icon"],
  grid: ["rows", "columns", "shuffle", "oncePerColumn", "resultOrder", "resultLabels"],
  checkgrid: ["rows", "columns", "shuffle", "resultOrder", "resultLabels"],
  date: ["includeYear", "includeTime"], time: ["duration"],
  section: ["wait", "waitNote"], text: [], image: ["image", "alt"], video: ["video"],
};
const KNOWN_Q = new Set(AI_FORMAT.question);

function readType(q, at, cx) {
  const t = q.type;
  if (t === undefined || t === null || t === "") {
    const g = q.rows !== undefined && q.columns !== undefined ? "grid"
      : q.options !== undefined ? (Array.isArray(q.answer) && q.answer.length > 1 ? "checkbox" : "radio") : "short";
    cx.notes.add("type_guess", g, at);
    return g;
  }
  if (typeof t === "string") {
    if (ALL_TYPES.includes(t)) return t;
    const k = t.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (ALL_TYPES.includes(k)) return k;
    if (own(TYPE_ALIAS, k)) { cx.notes.add("type_alias", `${t}→${TYPE_ALIAS[k]}`, at); return TYPE_ALIAS[k]; }
  }
  return fail("unknown_type", at, "type", { value: showValue(t), allowed: ALL_TYPES.join(" | ") });
}

/** An id given in the JSON is kept when it is valid and not taken; otherwise a new one. */
function takeId(v, taken) {
  const id = typeof v === "string" && ID_RE.test(v) && !RESERVED.has(v) && !taken.has(v) ? v : newId(taken);
  taken.add(id);
  return id;
}

/** One entry of "questions" → an item of form.js. */
function convertEntry(q0, i, cx) {
  const at = { path: pathJoin(cx.base, `questions[${i}]`), index: i, title: "", template: cx.template, templateName: cx.templateName };
  if (!isObj(q0)) fail("bad_value", at, "", { value: showValue(q0), allowed: '{ "type": "…", "title": "…" }' });
  at.title = cleanLine(str(q0.title ?? q0.question), 40);
  let q = aliased(q0, Q_ALIAS, at, cx);
  const type = readType(q, at, cx);
  if ((type === "image" || type === "video") && q[type] === undefined) {
    const k = ["src", "url"].find(x => q[x] !== undefined);
    if (k) { q = { ...q, [type]: q[k] }; delete q[k]; cx.notes.add("alias", `${k}→${type}`, at); }
  }
  if (type === "rating" && q.levels === undefined && q.max !== undefined) {
    q = { ...q, levels: q.max };
    delete q.max;
    cx.notes.add("alias", "max→levels", at);
  }
  const isBlock = BLOCKS.includes(type);
  const fields = new Set(["id", ...(isBlock ? BASE_F.slice(0, 3) : [...BASE_F, ...MEDIA_F, ...QUIZ_F]), ...TYPE_F[type]]);
  for (const k of Object.keys(q)) {
    if (fields.has(k)) continue;
    cx.notes.add(KNOWN_Q.has(k) ? "unused_field" : "unknown_field", k, at);
  }
  const id = takeId(q.id, cx.taken);
  const title = line(q.title, LIMITS.title, at, "title", cx);
  const desc = block(q.description, LIMITS.desc, at, "description", cx);

  if (isBlock) {
    const it = { id, type, title };
    if (desc) it.desc = desc;
    if (type === "image") {
      it.src = httpsUrl(q.image, at, "image");
      const alt = line(q.alt, LIMITS.label, at, "alt", cx);
      if (alt) it.alt = alt;
    } else if (type === "video") it.src = videoUrl(q.video, at);
    else if (type === "section" && bool(q.wait, at, "wait", false)) {
      it.wait = true;
      const note = line(q.waitNote, LIMITS.waitNote, at, "waitNote", cx);
      if (note) it.waitNote = note;
    }
    return it;
  }

  const it = { id, type, title, required: bool(q.required, at, "required", false) };
  if (desc) it.desc = desc;
  if (q.visibility == null || q.visibility === "") it.vis = defaultVis(type);
  else if (VIS.includes(q.visibility)) it.vis = q.visibility;
  else fail("bad_value", at, "visibility", { value: showValue(q.visibility), allowed: VIS.join(" | ") });
  const media = readMedia(q, at, cx);
  if (media) it.media = media;

  if (CHOICE_TYPES.includes(type)) {
    it.options = labels(q.options, LIMITS.options, "options", at, cx);
    if (type !== "dropdown" && bool(q.other, at, "other", false)) it.other = true;
    if (bool(q.shuffle, at, "shuffle", false)) it.shuffle = true;
    if (type === "checkbox") readPicks(q, it, at, cx);
  } else if (type === "short" || type === "paragraph") {
    const v = readValid(q.validation, type, at, cx);
    if (v) it.valid = v;
  } else if (type === "scale") {
    it.lo = q.min == null || q.min === "" ? 1 : intIn(q.min, 0, 1) ?? fail("bad_scale", at, "min", { value: showValue(q.min), allowed: "0 | 1" });
    it.hi = q.max == null || q.max === "" ? 5 : intIn(q.max, 2, 10) ?? fail("bad_scale", at, "max", { value: showValue(q.max), allowed: "2–10" });
    const lo = line(q.minLabel, SCALE_LABEL_MAX, at, "minLabel", cx), hi = line(q.maxLabel, SCALE_LABEL_MAX, at, "maxLabel", cx);
    if (lo) it.loLabel = lo;
    if (hi) it.hiLabel = hi;
  } else if (type === "rating") {
    it.hi = q.levels == null || q.levels === "" ? 5 : intIn(q.levels, 3, 10) ?? fail("bad_scale", at, "levels", { value: showValue(q.levels), allowed: "3–10" });
    it.icon = "star";
    if (q.icon != null && q.icon !== "") {
      if (ICONS.includes(q.icon)) it.icon = q.icon;
      else cx.notes.add("icon", showValue(q.icon), at);
    }
  } else if (GRID_TYPES.includes(type)) {
    it.rows = labels(q.rows, LIMITS.rows, "rows", at, cx);
    it.cols = labels(q.columns, LIMITS.cols, "columns", at, cx);
    if (type === "grid" && bool(q.oncePerColumn, at, "oncePerColumn", false)) it.perCol = true;
    if (bool(q.shuffle, at, "shuffle", false)) it.shuffle = true;
    if (q.resultOrder != null || q.resultLabels != null) it.resRows = resultRowsOf(q, it.rows, at);
  } else if (type === "date") {
    it.year = bool(q.includeYear, at, "includeYear", true);
    if (bool(q.includeTime, at, "includeTime", false)) it.time = true;
  } else if (type === "time") {
    if (bool(q.duration, at, "duration", false)) it.duration = true;
  }
  readStimulus(q, it, at, cx);

  if (q.answer !== undefined || q.points !== undefined || q.explain !== undefined) {
    if (!cx.quizOn) cx.notes.add("quiz_off", "", topAt(cx));
    else if (!GRADABLE.includes(type)) cx.notes.add("not_gradable", type, at);
    else {
      const key = { points: 1 };
      if (q.points != null && q.points !== "") {
        const n = numIn(q.points, 0, 100);
        if (n == null) fail("bad_value", at, "points", { value: showValue(q.points), allowed: "0–100" });
        key.points = Math.round(n);
      }
      const ex = block(q.explain, LIMITS.explain, at, "explain", cx);
      if (ex) key.explain = ex;
      if (q.answer != null && q.answer !== "") {
        const a = readAnswer(type, q.answer, it, at);
        if (Array.isArray(a) ? a.length : isObj(a) ? Object.keys(a).length : a) key.answer = a;
      }
      it.key = key;
    }
  }
  return it;
}

/** min, max of a checkbox question: how many may be picked (1 … the number of options, "Other" counted). */
function readPicks(q, it, at, cx) {
  const count = it.options.length + (it.other ? 1 : 0);
  const read = k => {
    if (q[k] == null || q[k] === "") return null;
    const n = numberish(q[k]);
    if (n == null || !Number.isInteger(n) || n < 1) fail("bad_pick", at, k, { value: showValue(q[k]), allowed: `1–${count}` });
    return n;
  };
  const lo = read("min");
  let hi = read("max");
  if (lo != null && lo > count) fail("bad_pick", at, "min", { value: showValue(q.min), allowed: `1–${count}` });
  if (hi != null && hi > count) { hi = count; cx.notes.add("pick_clamp", "", at); }
  if (lo != null && hi != null && lo > hi) fail("bad_pick", at, "min", { value: `${lo} > ${hi}`, allowed: "min ≤ max" });
  if (lo != null) it.min = lo;
  if (hi != null) it.max = hi;
}

/** quiz: true | false | { show } (also form.js's { on, show }). Missing: a quiz when some question has an answer. */
function readQuiz(v, anyAnswer, at, cx) {
  if (v === undefined || v === null) {
    if (!anyAnswer) return { on: false, show: "teacher" };
    cx.notes.add("quiz_on", "", at);
    return { on: true, show: "teacher" };
  }
  if (v === true || v === "true") return { on: true, show: "teacher" };
  if (v === false || v === "false") return { on: false, show: "teacher" };
  if (!isObj(v)) fail("bad_value", at, "quiz", { value: showValue(v), allowed: 'true | false | {"show": "submit" | "teacher"}' });
  for (const k of Object.keys(v)) if (k !== "show" && k !== "on") cx.notes.add("unknown_field", `quiz.${k}`, at);
  if (v.show != null && v.show !== "submit" && v.show !== "teacher") fail("bad_value", at, "quiz.show", { value: showValue(v.show), allowed: "submit | teacher" });
  return { on: bool(v.on, at, "quiz.on", true), show: v.show === "submit" ? "submit" : "teacher" };
}

const TOP_QUIET = new Set(["$schema", "v", "id", "format", "kind", "lang", "version", "created_at", "saved_at", "created", "bulk"]);
const TOP_F = new Set(AI_FORMAT.top);

function fromMinimal(src0, cx) {
  const at = topAt(cx);
  const src = aliased(src0, { desc: "description" }, at, cx);
  for (const k of Object.keys(src)) if (!TOP_F.has(k) && !TOP_QUIET.has(k) && !cx.extra.includes(k)) cx.notes.add("unknown_field", k, at);
  const qs = src.questions;
  if (!qs.length) fail("empty", at, "questions");
  if (qs.length > LIMITS.items) fail("too_many", at, "questions", { n: qs.length, max: LIMITS.items });
  const quiz = readQuiz(src.quiz, qs.some(q => isObj(q) && q.answer != null && q.answer !== ""), at, cx);
  const form = { v: FORM_V, title: line(src.title, LIMITS.title, at, "title", cx), quiz, items: [] };
  const desc = block(src.description, LIMITS.desc, at, "description", cx);
  if (desc) form.desc = desc;
  if (src.send != null && src.send !== "each" && src.send !== "end") fail("bad_value", at, "send", { value: showValue(src.send), allowed: "each | end" });
  if (src.send === "end") form.send = "end";
  const qcx = { ...cx, quizOn: quiz.on, taken: new Set() };
  form.items = qs.map((q, i) => convertEntry(q, i, qcx));
  if (!form.items.some(it => TYPES.includes(it.type))) fail("empty", at, "questions", { detail: "no_questions" });
  return form;
}

/** This site's own form: valid, unique ids (new ones where needed), then cleanForm. */
function fromInternal(src, cx) {
  const at = topAt(cx);
  const items = src.items;
  if (!items.length) fail("empty", at, "items");
  if (items.length > LIMITS.items) fail("too_many", at, "items", { n: items.length, max: LIMITS.items });
  const good = id => typeof id === "string" && ID_RE.test(id) && !RESERVED.has(id);
  const taken = new Set();
  const keep = items.map(it => isObj(it) && good(it.id) && !taken.has(it.id) && (taken.add(it.id), true));
  let fixed = 0;
  const out = items.map((it, i) => {
    const iat = { ...at, path: pathJoin(cx.base, `items[${i}]`), index: i, title: isObj(it) ? cleanLine(str(it.title), 40) : "" };
    if (!isObj(it)) fail("bad_value", iat, "", { value: showValue(it), allowed: '{ "id": "…", "type": "…" }' });
    if (!ALL_TYPES.includes(it.type)) fail("unknown_type", iat, "type", { value: showValue(it.type), allowed: ALL_TYPES.join(" | ") });
    if (keep[i]) return it;
    fixed++;
    const id = newId(taken);
    taken.add(id);
    return { ...it, id };
  });
  if (fixed) cx.notes.add("id_fixed", String(fixed), at);
  const form = { ...src, items: out };
  if (typeof src.quiz === "boolean") form.quiz = { on: src.quiz, show: "teacher" };
  return form;
}

const FORM_FIELD = {
  no_options: "options", too_many_options: "options", bad_option: "options", bad_media: "media",
  bad_valid: "valid", bad_regex: "valid", bad_pick: "min", bad_type: "type", bad_id: "id", dup_id: "id",
};

/** cleanForm, with a FormError turned into an ImportError at the same item. */
function finish(raw, cx, list) {
  try {
    return cleanForm(raw);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    const at = topAt(cx);
    if (e.code === "too_many_items") fail("too_many", at, list, { n: raw.items.length, max: LIMITS.items });
    if (e.code === "no_questions") fail("empty", at, list, { detail: "no_questions" });
    if (e.code === "too_large") fail("too_large", at, "", { detail: e.code });
    const i = raw.items.findIndex(it => isObj(it) && it.id === e.at);
    const iat = i < 0 ? at : { ...at, path: pathJoin(cx.base, `${list}[${i}]`), index: i, title: cleanLine(str(raw.items[i].title), 40) };
    return fail("form_error", iat, FORM_FIELD[e.code] || "", { detail: e.code });
  }
}

function checkVersion(src, cx) {
  const v = src.schemaVersion;
  if (v !== undefined && v !== null && v !== SCHEMA_VERSION && v !== String(SCHEMA_VERSION)) cx.notes.add("version", showValue(v), topAt(cx));
}

/** One form in any accepted shape → a cleaned form. */
function importForm(src, cx) {
  if (!Array.isArray(src.questions) && !Array.isArray(src.items) && isObj(src.form)) {
    return importForm(src.form, { ...cx, base: pathJoin(cx.base, "form") });   // a saved file's data, the editor's draft record
  }
  checkVersion(src, cx);
  if (Array.isArray(src.questions)) return finish(fromMinimal(src, cx), cx, "questions");
  if (Array.isArray(src.items)) return finish(fromInternal(src, cx), cx, "items");
  const at = topAt(cx);
  if (src.questions !== undefined) fail("bad_value", at, "questions", { value: showValue(src.questions), allowed: "[{ … }, …]" });
  return fail("not_survey", at, "");
}

const SET_TOP = new Set(["schemaVersion", "set", "templates", "name", "title"]);

/** Where the templates of a set are: { set: { name, templates } } or { set: "name", templates } or { name, templates }. */
function setBox(v) {
  if (isObj(v.set) && Array.isArray(v.set.templates)) return { name: v.set.name, templates: v.set.templates, path: "set.templates", namePath: "set.name" };
  if (Array.isArray(v.templates)) {
    const named = typeof v.set === "string";
    return { name: named ? v.set : v.name ?? v.title, templates: v.templates, path: "templates", namePath: named ? "set" : "name" };
  }
  return null;
}

function importSet(box, cx) {
  const at = topAt(cx);
  const list = box.templates;
  if (!list.length) fail("empty", at, box.path);
  if (list.length > SET_TEMPLATES_MAX) fail("too_many", at, box.path, { n: list.length, max: SET_TEMPLATES_MAX });
  const name = line(box.name, SET_NAME_MAX, at, box.namePath, cx);
  const templates = list.map((t, k) => {
    const path = `${box.path}[${k}]`;
    const tat = { ...at, path, template: k };
    if (!isObj(t)) fail("bad_value", tat, "", { value: showValue(t), allowed: '{ "name": "…", "questions": [ … ] }' });
    const inner = isObj(t.form) && !Array.isArray(t.questions) && !Array.isArray(t.items) ? t.form : t;
    const tname = cleanLine(str(t.name) || str(t.title) || str(inner.title), SET_NAME_MAX) || (cx.ja ? `テンプレート ${k + 1}` : `Template ${k + 1}`);
    const form = importForm(inner, { ...cx, base: inner === t ? path : `${path}.form`, template: k, templateName: tname, extra: ["name", "prov", "added_at"] });
    const out = { name: tname, form };
    if (Array.isArray(t.prov)) {
      const prov = t.prov.filter(x => typeof x === "string");
      if (prov.length) out.prov = prov;
    }
    return out;
  });
  return { name, templates };
}

/**
 * Any accepted value (or text holding JSON) → { kind: "form", form, notes } or { kind: "set", set, notes }.
 * Forms are cleaned by cleanForm. notes: short sentences in `lang` about what was fixed or left out.
 * Throws ImportError.
 */
export function normalizeImport(value, { lang = "ja" } = {}) {
  const ja = lang === "ja";
  const notes = new Notes(ja);
  const cx = { notes, ja, base: "", template: null, templateName: "", extra: [], quizOn: false, taken: null };
  let v = typeof value === "string" ? extractJson(value) : value;
  if (Array.isArray(v)) {
    if (!v.length) fail("empty", topAt(cx), "questions");
    const templates = v.every(x => isObj(x) && (Array.isArray(x.questions) || Array.isArray(x.items) || isObj(x.form)));
    v = templates ? { templates: v } : { questions: v };
  }
  if (!isObj(v)) fail("not_survey", topAt(cx), "", { value: showValue(v) });
  const box = setBox(v);
  if (box) {
    checkVersion(v, cx);
    for (const k of Object.keys(v)) if (!SET_TOP.has(k) && !TOP_QUIET.has(k)) notes.add("unknown_field", k, null);
    const set = importSet(box, cx);
    return { kind: "set", set, notes: notes.list() };
  }
  const form = importForm(v, cx);
  return { kind: "form", form, notes: notes.list() };
}

// ---------------------------------------------------------------- messages

const FORM_ERR = {
  ja: {
    bad_form: "アンケートの形式を読み取れません", bad_item: "読み取れない項目があります", bad_id: "項目の id が正しくありません",
    dup_id: "同じ id の項目があります", bad_type: "対応していない形式です", no_options: "選択肢がありません",
    too_many_options: "選択肢・行・列が多すぎます", bad_option: "選択肢の設定が正しくありません",
    bad_valid: "回答の検証の範囲が正しくありません", bad_regex: "正規表現として読み取れません",
    bad_pick: "選択できる数の下限が上限を超えています", bad_media: "画像・音声・動画・純音の指定が正しくありません",
  },
  en: {
    bad_form: "The survey cannot be read", bad_item: "An item cannot be read", bad_id: "An item's id is not valid",
    dup_id: "Two items have the same id", bad_type: "The type is not supported", no_options: "There are no options",
    too_many_options: "There are too many options, rows or columns", bad_option: "An option is not valid",
    bad_valid: "The range of the answer check is not valid", bad_regex: "The regular expression cannot be read",
    bad_pick: "The smallest number of picks is larger than the largest", bad_media: "The image, audio, video or tones are not valid",
  },
};

const VALID_DETAIL = {
  ja: {
    one: "number・length・email・url・regex のうち1種類だけを指定してください",
    range: "min が max を超えているか、範囲外です",
    regex: "正規表現として読み取れません（200字まで）",
    "number:short": "number は short（記述式・短い回答）でのみ使えます",
    "email:short": "email は short（記述式・短い回答）でのみ使えます",
    "url:short": "url は short（記述式・短い回答）でのみ使えます",
  },
  en: {
    one: "give exactly one of number, length, email, url or regex",
    range: "min is larger than max, or out of range",
    regex: "the regular expression cannot be read (at most 200 characters)",
    "number:short": `"number" is for "short" questions only`,
    "email:short": `"email" is for "short" questions only`,
    "url:short": `"url" is for "short" questions only`,
  },
};

const MSG = {
  ja: {
    no_json: () => "貼り付けた文章に JSON が見つかりませんでした。AI の返答のうち、```json から ``` までの部分を貼り付けてください。",
    bad_json: e => (e.detail === "unclosed"
      ? `JSON が途中で終わっています（${e.line}行目から始まる括弧が閉じていません）。AI の返答が途中で切れていないか確認してください。`
      : `JSON の書き方に誤りがあります（${e.line}行目 ${e.column}文字目付近）。`),
    not_survey: () => "アンケートの JSON として読み取れませんでした（questions がありません）。",
    empty: e => (e.detail === "no_questions" ? "質問がありません（セクションや説明だけではアンケートになりません）。" : `${e.field} が空です。`),
    too_many: e => `${e.field} が多すぎます（${e.n}、上限 ${e.max}）。`,
    unknown_type: e => `type の ${e.value} は使えません。`,
    no_options: e => `${e.field} がありません（1つ以上必要です）。`,
    answer_not_option: e => `answer の ${e.value} が ${e.list} にありません。`,
    answer_not_row: e => `answer の行 ${e.value} が rows にありません。`,
    bad_answer: e => `answer の書き方が ${e.detail} の質問に合っていません。`,
    bad_scale: e => `${e.field} の値 ${e.value} は使えません（${e.allowed}）。`,
    bad_result_order: e => `resultOrder は、1〜${e.n} を1回ずつ、rows と同じ ${e.n} 個並べてください（いまは ${e.value}）。`,
    bad_result_labels: e => `resultLabels は、rows と同じ ${e.n} 個の文字列にしてください（いまは ${e.value}）。`,
    bad_stimulus: e => `行ごとの stimulus は、{"行の文字列": "説明", …} とするか、rows と同じ ${e.n} 個の文字列にしてください（いまは ${e.value}）。`,
    stimulus_not_row: e => `stimulus の行 ${e.value} が rows にありません。`,
    bad_tone: e => (e.value === "undefined" ? `純音の ${e.field} がありません（${e.allowed}）。` : `純音の ${e.field} の値 ${e.value} は使えません（${e.allowed}）。`),
    not_https: e => `${e.field} には https:// で始まる URL を指定してください。`,
    not_youtube: e => `${e.field} には YouTube 動画の URL を指定してください。`,
    bad_pick: e => `選択できる数（${e.field}）の値 ${e.value} は使えません（${e.allowed}）。`,
    bad_validation: e => `validation の指定が正しくありません${VALID_DETAIL.ja[e.detail] ? `（${VALID_DETAIL.ja[e.detail]}）` : ""}。`,
    bad_value: e => `${e.field ? `${e.field} の値` : "値"} ${e.value} は使えません（${e.allowed}）。`,
    too_large: () => `アンケート全体の容量が上限（${FORM_KB} KB）を超えています。説明や選択肢を短くしてください。`,
    form_error: e => `${FORM_ERR.ja[e.detail] || "アンケートの形式に問題があります"}（${e.detail}）。`,
    unknown: e => `取り込めませんでした（${e.detail || e.code}）。`,
  },
  en: {
    no_json: () => "No JSON was found in the pasted text. Paste the AI's reply, including the part from ```json to ```.",
    bad_json: e => (e.detail === "unclosed"
      ? `The JSON ends too early: the bracket that opens on line ${e.line} is not closed. Check whether the AI's reply was cut off.`
      : `The JSON has a syntax error near line ${e.line}, column ${e.column}${e.detail ? ` (${e.detail})` : ""}.`),
    not_survey: () => `This JSON is not a survey: it has no "questions".`,
    empty: e => (e.detail === "no_questions" ? "There are no questions (sections and text alone do not make a survey)." : `"${e.field}" is empty.`),
    too_many: e => `"${e.field}" has too many entries (${e.n}; at most ${e.max}).`,
    unknown_type: e => `The type ${e.value} is not supported.`,
    no_options: e => `"${e.field}" is missing or empty (at least one is needed).`,
    answer_not_option: e => `The answer ${e.value} is not one of the "${e.list}".`,
    answer_not_row: e => `The answer names the row ${e.value}, which is not in "rows".`,
    bad_answer: e => `The answer is not written as a "${e.detail}" question needs.`,
    bad_scale: e => `"${e.field}" cannot be ${e.value} (allowed: ${e.allowed}).`,
    bad_result_order: e => `"resultOrder" must list 1–${e.n}, each once, as many as "rows" (${e.n}); it is ${e.value}.`,
    bad_result_labels: e => `"resultLabels" must be ${e.n} strings, as many as "rows"; it is ${e.value}.`,
    bad_stimulus: e => `"stimulus" for each row must be {"row text": "…", …} or ${e.n} strings, as many as "rows"; it is ${e.value}.`,
    stimulus_not_row: e => `"stimulus" names the row ${e.value}, which is not in "rows".`,
    bad_tone: e => (e.value === "undefined" ? `The tone's "${e.field}" is missing (allowed: ${e.allowed}).` : `The tone's "${e.field}" cannot be ${e.value} (allowed: ${e.allowed}).`),
    not_https: e => `"${e.field}" needs an address that starts with https://.`,
    not_youtube: e => `"${e.field}" needs the address of a YouTube video.`,
    bad_pick: e => `The number of picks "${e.field}" cannot be ${e.value} (allowed: ${e.allowed}).`,
    bad_validation: e => `"validation" is not written correctly${VALID_DETAIL.en[e.detail] ? ` (${VALID_DETAIL.en[e.detail]})` : ""}.`,
    bad_value: e => `${e.field ? `"${e.field}"` : "This entry"} cannot be ${e.value} (allowed: ${e.allowed}).`,
    too_large: () => `The survey is larger than the limit (${FORM_KB} KB). Shorten descriptions or options.`,
    form_error: e => `${FORM_ERR.en[e.detail] || "The survey has a problem"} (${e.detail}).`,
    unknown: e => `The import failed (${e.detail || e.code}).`,
  },
};

/** What may be written instead, for the report to the AI. */
const ANSWER_SHAPE = {
  ja: {
    radio: 'options の文字列を1つ（例："1 ms"）', dropdown: 'options の文字列を1つ（例："1 ms"）',
    checkbox: '正解の選択肢の文字列の配列（例：["ITD", "ILD"]）', short: "文字列、または認める回答の文字列の配列（20個まで）",
    grid: '{"行の文字列": "列の文字列", …}', checkgrid: '{"行の文字列": ["列の文字列", …], …}',
  },
  en: {
    radio: 'one string from "options" (e.g. "1 ms")', dropdown: 'one string from "options" (e.g. "1 ms")',
    checkbox: 'an array of the right options\' strings (e.g. ["ITD", "ILD"])', short: "a string, or an array of accepted answers (at most 20)",
    grid: '{"row text": "column text", …}', checkgrid: '{"row text": ["column text", …], …}',
  },
};
const ALLOWED = {
  ja: {
    no_options: () => '文字列の配列（例：["はい", "いいえ"]）',
    answer_not_option: e => `${e.list} にある文字列のいずれか：${e.allowed}`,
    answer_not_row: e => `rows にある文字列のいずれか：${e.allowed}`,
    stimulus_not_row: e => `rows にある文字列のいずれか：${e.allowed}`,
    bad_result_order: e => `1〜${e.n} を1回ずつ並べた配列（例：[3, 1, 2]。rows の各行が、集計の何番めに来るか）`,
    bad_result_labels: e => `${e.n} 個の文字列の配列（集計で、1番めから順に付ける行の名前）`,
    bad_answer: e => ANSWER_SHAPE.ja[e.detail] || "",
    bad_validation: () => VALID_ALLOWED + "（number・email・url は short のみ）。任意で message",
    too_many: e => `${e.max} 個まで`,
    too_large: () => `UTF-8 で ${FORM_KB} KB まで`,
    not_https: () => "https:// で始まる、実在する公開 URL",
    not_youtube: () => "YouTube の URL（https://www.youtube.com/watch?v=…、https://youtu.be/…、shorts）",
  },
  en: {
    no_options: () => 'an array of strings (e.g. ["Yes", "No"])',
    answer_not_option: e => `one of the strings in "${e.list}": ${e.allowed}`,
    answer_not_row: e => `one of the strings in "rows": ${e.allowed}`,
    stimulus_not_row: e => `one of the strings in "rows": ${e.allowed}`,
    bad_result_order: e => `an array of 1–${e.n}, each once (e.g. [3, 1, 2]: where each row of "rows" goes in the results)`,
    bad_result_labels: e => `an array of ${e.n} strings (the names of the rows in the results, from the first place on)`,
    bad_answer: e => ANSWER_SHAPE.en[e.detail] || "",
    bad_validation: () => VALID_ALLOWED + ` (number, email and url for "short" only), optionally "message"`,
    too_many: e => `at most ${e.max}`,
    too_large: () => `at most ${FORM_KB} KB in UTF-8`,
    not_https: () => "a real, public address starting with https://",
    not_youtube: () => "a YouTube address (https://www.youtube.com/watch?v=…, https://youtu.be/…, shorts)",
  },
};

const cut = (s, n) => ([...s].length > n ? [...s].slice(0, n - 1).join("") + "…" : s);

/** "テンプレート2（第2回）の3問目（音の高さ）" / "Template 2 ("Week 2"), question 3 ("Pitch")", or "". */
function placeText(e, ja, quoted = false) {
  const name = s => (ja ? (quoted ? `「${cut(s, 30)}」` : `（${cut(s, 30)}）`) : ` ("${cut(s, 30)}")`);
  const t = e.template == null ? ""
    : ja ? `テンプレート${e.template + 1}${e.templateName ? name(e.templateName) : ""}`
      : `Template ${e.template + 1}${e.templateName ? name(e.templateName) : ""}`;
  const q = e.index == null ? ""
    : ja ? `${e.index + 1}問目${e.title ? name(e.title) : ""}`
      : `${t ? "question" : "Question"} ${e.index + 1}${e.title ? name(e.title) : ""}`;
  if (t && q) return ja ? `${t}の${q}` : `${t}, ${q}`;
  return t || q;
}

function asImportError(err) {
  if (err instanceof ImportError) return err;
  if (err instanceof FormError) return new ImportError("form_error", { detail: err.code });
  return new ImportError("unknown", { detail: String((err && err.message) || err || "") });
}

/** One clear sentence for the screen, e.g. 「3問目（音の高さ）：answer の "C" が options にありません。」 */
export function errorMessage(err, lang = "ja") {
  const ja = lang === "ja";
  const e = asImportError(err);
  const words = MSG[ja ? "ja" : "en"];
  const body = (words[e.code] || words.unknown)(e);
  const where = placeText(e, ja);
  return where ? (ja ? `${where}：${body}` : `${where}: ${body}`) : body;
}

/**
 * A block for the teacher to paste back to the AI: what is wrong (path, value), what is allowed, and the request
 * to send the corrected JSON only, in one ```json block.
 */
export function errorReport(err, lang = "ja") {
  const ja = lang === "ja";
  const L = ja ? "ja" : "en";
  const e = asImportError(err);
  const out = [];
  const where = placeText(e, ja, true);
  if (e.code === "no_json" || e.code === "bad_json") {
    out.push(ja ? "あなたの返答から、アンケートの JSON を読み取れませんでした。" : "The survey JSON in your reply could not be read.");
    out.push("");
    out.push((ja ? "- 問題：" : "- Problem: ") + errorMessage(e, lang));
    if (e.code === "bad_json") {
      out.push(ja ? `- 場所：${e.line}行目 ${e.column}文字目付近` : `- Where: near line ${e.line}, column ${e.column}`);
      if (e.near) out.push((ja ? "- 該当箇所：" : "- Text there: ") + `${e.near[0]}<<<${ja ? "ここ" : "HERE"}>>>${e.near[1]}`);
    }
  } else {
    out.push(ja ? "アンケートの JSON を取り込めませんでした。次の点を直してください。" : "The survey JSON could not be imported. Please fix this:");
    out.push("");
    if (e.path) out.push((ja ? "- 場所：" : "- Where: ") + e.path + (where ? (ja ? `（${where}）` : ` — ${where}`) : ""));
    else if (where) out.push((ja ? "- 場所：" : "- Where: ") + where);
    out.push((ja ? "- 問題：" : "- Problem: ") + (MSG[L][e.code] || MSG[L].unknown)(e));
    if (e.value !== undefined && e.value !== "undefined") out.push((ja ? "- 値：" : "- Value: ") + e.value);
    const allowed = ALLOWED[L][e.code] ? ALLOWED[L][e.code](e) : e.allowed;
    if (allowed) out.push((ja ? "- 使える値：" : "- Allowed: ") + allowed);
  }
  out.push("");
  if (ja) {
    out.push(`形式の説明：${GUIDE_URL}`);
    out.push("ほかの部分も同じ規則に合っているか確認してください。");
    out.push("修正した JSON だけを、1つの ```json ブロックで返してください（Return the corrected JSON only, in one ```json block.）");
  } else {
    out.push(`The format: ${GUIDE_URL}`);
    out.push("Check the rest of the JSON against the same rules.");
    out.push("Return the corrected JSON only, in one ```json block.");
  }
  return out.join("\n");
}

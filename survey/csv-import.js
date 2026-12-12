// Google Forms results (CSV) → question drafts, for the survey editor (survey/edit.html). Everything happens in the
// browser: the file is read here and nothing is sent anywhere. No DOM code (the tests run it in Node).
//
//   decodeCsvBytes(bytes)                    → { text, encoding: "utf-8" | "utf-8-bom" | "shift_jis" }
//   readCsvFile(file)                        → Promise<{ text, encoding, name }>   (Error .code "too_big" past CSV_MAX)
//   parseCsv(text)                           → string[][]  (RFC 4180)
//   META_HEADERS, isMetaHeader(header)       → { meta, kind }: columns left out by default
//   inferColumns(table, { lang })            → { columns: [Column], rows }   one Column per question
//   columnsToItems(columns, { lang, taken }) → items in the shape of js/survey/form.js
//   csvToTemplate(table, { name, lang })     → { name, form }
//   nameFromFile(fileName)                   → a name from a downloaded file's name ("第1回（回答）.csv" → "第1回";
//                                              .xlsx and .zip too). Excel and ZIP files: survey/xlsx-read.js
//
// Column: { index, header, title, meta, metaKind, type, options?, lo?, hi?, gridBase?, gridRows?, indexes?,
//           other?, rare?, answered, distinct, use }
//   index     the column in the file (a grid: its first column; indexes: all of them)
//   header    the header as written (a grid: the question part before " [row]")
//   title     the question title made from the header (the caller may edit it)
//   meta      a column left out by default (metaKind: "time" | "score" | "email" | "id" | "name")
//   type      "scale" | "radio" | "checkbox" | "short" | "paragraph" | "grid" | "checkgrid" (the caller may change it)
//   options   choice labels (grids: the column labels); lo, hi: the ends of a scale; gridRows: the row labels
//   other     a guess: some answers were used once only (perhaps "Other" texts); rare: how many such values
//   answered  answers in the column (a grid: respondents who answered any row); distinct: different values
//   use       whether the column becomes a question: true by default, false for meta columns. The caller's switch:
//             columnsToItems skips use: false, and meta columns unless use is true (then only the header is used)
//
// Privacy: a Column holds headers, counts and the option labels of choice-like columns, nothing else. An option
// label is a value that at least two answers share: written answers, values used once (a name, a comment, an
// "Other" text), every cell of an excluded column and the rows themselves are never kept or returned. Meta
// columns are not even counted (answered and distinct are 0).

import { FORM_V, TYPES, CHOICE_TYPES, GRID_TYPES, LIMITS, newId, defaultVis, cleanLine } from "../js/survey/form.js";

export const CSV_MAX = 10_000_000;     // bytes; one class's results are far smaller (40 answers × 30 questions ≈ 100 KB)
export const NAME_MAX = 80;            // a template's name (as survey/sets.js)

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const SEP = ", ";                      // Google Forms joins the boxes ticked in one answer with ", "
const RADIO_MAX = 12;                  // a column reads as one choice when it has at most this many repeated values…
const SHARE = 0.7;                     // … and repeated values make up at least this share of its answers
const LONG_MEAN = 40;                  // characters: a longer mean answer reads as a paragraph question

// ---------------------------------------------------------------- reading the file

/** The text of a CSV file's bytes. Google Forms and "CSV UTF-8" from Excel are UTF-8 (Excel adds a byte order
 *  mark); plain "CSV" from Excel on Japanese Windows is Shift_JIS. Bytes that are not strict UTF-8 are read as
 *  Shift_JIS (Japanese text in Shift_JIS is practically never valid UTF-8). */
export function decodeCsvBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(b.subarray(3)), encoding: "utf-8-bom" };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), encoding: "utf-8" };
  } catch { /* not UTF-8 */ }
  try {
    return { text: new TextDecoder("shift_jis").decode(b), encoding: "shift_jis" };
  } catch {
    // A browser without Shift_JIS: UTF-8 with replacement characters, so that the page can still say what it saw.
    return { text: new TextDecoder("utf-8").decode(b), encoding: "utf-8" };
  }
}

/** Read a chosen or dropped file (a Blob with a name). */
export async function readCsvFile(file) {
  if (Number(file && file.size) > CSV_MAX) throw Object.assign(new Error("too_big"), { code: "too_big" });
  const buf = await file.arrayBuffer();
  return { ...decodeCsvBytes(new Uint8Array(buf)), name: typeof file.name === "string" ? file.name : "" };
}

/**
 * CSV text → rows of fields (RFC 4180): fields separated by commas; a field in double quotes may hold commas,
 * line breaks and doubled quotes (""); rows end with CRLF, LF or CR. The line break at the end of the file
 * does not make an empty row. Rows may differ in length. A quote inside an unquoted field, or text after a
 * closing quote, is kept as it is.
 */
export function parseCsv(text) {
  let s = String(text == null ? "" : text);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const rows = [];
  let row = [], field = "", quoted = false, atStart = true, dirty = false;
  const endField = () => { row.push(field); field = ""; atStart = true; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    dirty = true;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && atStart) { quoted = true; atStart = false; continue; }
    if (c === ",") { endField(); continue; }
    if (c === "\r" || c === "\n") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      endField();
      rows.push(row);
      row = [];
      dirty = false;
      continue;
    }
    field += c;
    atStart = false;
  }
  if (dirty) { endField(); rows.push(row); }
  return rows;
}

// ---------------------------------------------------------------- columns left out by default

/** Whole headers of columns that are left out by default (compared without case, width or a trailing "*" / ":"). */
export const META_HEADERS = Object.freeze({
  time: ["タイムスタンプ", "Timestamp", "送信日時", "回答日時", "開始時刻", "完了時刻", "最終変更時刻",
    "Start time", "Completion time", "Last modified time"],
  score: ["スコア", "Score", "合計点", "合計得点", "得点", "点数", "Total score", "Total points", "Points"],
  email: ["メールアドレス", "メール", "Eメール", "Eメールアドレス", "Email Address", "Email", "E-mail", "E-mail address",
    "Mail address"],
  id: ["学籍番号", "学生番号", "学生証番号", "出席番号", "Student ID", "Student number", "Student No.", "ID",
    "ユーザー名", "Username", "User name"],
  name: ["氏名", "名前", "お名前", "姓名", "フルネーム", "あなたの名前", "あなたのお名前",
    "Name", "Full name", "Your name", "First name", "Last name", "Family name", "Given name", "Surname"],
});

/** A header for comparing: NFKC (full-width letters and brackets become plain ones), lower case, one space,
 *  without Google's required mark ("*") or a final colon. */
const normHeader = h => String(h == null ? "" : h).normalize("NFKC").replace(/\s+/g, " ").trim()
  .replace(/\s*\*$/, "").replace(/\s*:$/, "").trim().toLowerCase();

const META_WHOLE = new Map();
for (const [kind, list] of Object.entries(META_HEADERS)) for (const h of list) META_WHOLE.set(normHeader(h), kind);

// Headers that start with one of these words and go on with a note in brackets, a colon or a request to write it
// ("氏名（フルネーム）", "学籍番号を入力してください", "お名前をご記入ください", "Name (in English)"). Questions such as
// "名前の由来は？", "名前をつけるとしたら？" or "Name of the instrument" go on differently and stay questions.
const ASK = "を(?:ご?入力|ご?記入|書|お書き|教え|お教え)";
const META_START = [
  ["id", /^(?:学籍|学生証?|出席)番号(?!の)/],
  ["id", /^student (?:id|number|no\b)/],
  ["email", new RegExp(`^(?:メールアドレス|eメール(?:アドレス)?|e-?mail(?: address)?)(?:\\s*[(\\[【:]|${ASK})`)],
  ["name", new RegExp(`^(?:氏名|お?名前|フルネーム)(?:\\s*[(\\[【:]|${ASK})`)],
  ["name", /^(?:(?:your|full) )?name\s*[(\[:]/],
  ["time", /^(?:タイムスタンプ|timestamp)\s*[(\[:]/],
  ["score", /^(?:スコア|score)\s*[(\[:]/],
];

/** Is this the header of a column that is left out by default? { meta, kind } (kind null when not). */
export function isMetaHeader(header) {
  const h = normHeader(header);
  if (!h) return { meta: false, kind: null };
  const whole = META_WHOLE.get(h);
  if (whole) return { meta: true, kind: whole };
  for (const [kind, re] of META_START) if (re.test(h)) return { meta: true, kind };
  return { meta: false, kind: null };
}

// ---------------------------------------------------------------- inferring the questions

const cellOf = (row, i) => (row[i] == null ? "" : String(row[i]).trim());
const len = s => [...s].length;
/** A plain number ("12", "1,000", "-0.5", full-width digits), or null. */
function toNum(v) {
  const s = String(v).normalize("NFKC").replace(/,/g, "").trim();
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}
/** A question's title from its header: one line, without Google's required mark, at most LIMITS.title. */
const titleFrom = h => cleanLine(String(h == null ? "" : h).replace(/\s*\*\s*$/, ""), LIMITS.title);
/** "Question [Row]" → { base, row } (Google Forms writes one column per row of a grid question). */
function gridHead(h) {
  const m = String(h).match(/^(.*\S)\s*\[([^\]]*\S[^\]]*)\]\s*$/);
  return m ? { base: m[1].trim(), row: m[2].trim() } : null;
}

/** How often each value (or each ", "-separated piece) occurs; `reps` are the values used at least twice,
 *  in order of first appearance, `covered` the answers they account for, `rare` the values used once. */
function tally(values, split) {
  const counts = new Map();
  let total = 0;
  for (const v of values) {
    for (const piece of split ? v.split(SEP) : [v]) {
      const s = piece.trim();
      if (!s) continue;
      counts.set(s, (counts.get(s) || 0) + 1);
      total++;
    }
  }
  const reps = [];
  let covered = 0;
  for (const [s, n] of counts) if (n >= 2) { reps.push(s); covered += n; }
  return { reps, covered, total, rare: counts.size - reps.length, distinct: counts.size };
}

/** Labels in their order of first appearance; numbers ("1" … "5") in numerical order. */
const ordered = labels => (labels.length && labels.every(s => toNum(s) != null) ? [...labels].sort((a, b) => toNum(a) - toNum(b)) : labels);

function choice(type, t) {
  const out = { type, options: ordered(t.reps), distinct: t.distinct };
  if (t.rare) { out.rare = t.rare; out.other = true; }
  return out;
}

/**
 * The type of one ordinary column, from its answers (non-empty, trimmed), checked in this order:
 *   no answers               → short
 *   a line break in any      → paragraph
 *   scale                    all answers whole numbers 0–10 (at most 11 values) with a largest value of 2–10:
 *                            lo = 0 when 0 occurs (else 1), hi = the largest value
 *   other numbers            → short (age, frequency in Hz, counts …)
 *   checkbox                 at least 2 answers (or 1 in 5) contain ", ", and the ", "-separated pieces repeat:
 *                            at least 2 pieces used twice or more, which make up ≥ 70 % of all pieces
 *   radio                    1–12 values used twice or more that make up ≥ 70 % of the answers, and either
 *                            2 or more such values or no value used only once (one value that most people wrote,
 *                            next to unique ones, is a written answer such as "特になし")
 *   otherwise                paragraph when the mean length is over 40 characters (or one is over 300), else short
 * Options are only values used twice or more; values used once are left out (other: true marks that there were some).
 */
function guess(values) {
  const n = values.length;
  if (!n) return { type: "short" };
  if (values.some(v => /[\r\n]/.test(v))) return { type: "paragraph" };
  if (values.every(v => /^\d{1,2}$/.test(v))) {
    let lo = Infinity, hi = -Infinity;
    const seen = new Set();
    for (const v of values) { const x = Number(v); seen.add(x); if (x < lo) lo = x; if (x > hi) hi = x; }
    if (hi <= 10 && hi >= 2 && seen.size <= 11) return { type: "scale", lo: lo === 0 ? 0 : 1, hi };
  }
  if (values.every(v => toNum(v) != null)) return { type: "short" };
  const multi = values.filter(v => v.includes(SEP)).length;
  if (multi >= 2 || (multi >= 1 && multi >= n * 0.2)) {
    const t = tally(values, true);
    if (t.reps.length >= 2 && t.reps.length <= LIMITS.options && t.covered >= SHARE * t.total) return choice("checkbox", t);
  }
  const t = tally(values, false);
  if (t.reps.length >= 1 && t.reps.length <= RADIO_MAX && t.covered >= SHARE * t.total && (t.reps.length >= 2 || t.rare === 0)
    && t.reps.every(s => len(s) <= LIMITS.label)) return choice("radio", t);
  let sum = 0, max = 0;
  for (const v of values) { const k = len(v); sum += k; if (k > max) max = k; }
  return { type: sum / n > LONG_MEAN || max > LIMITS.short ? "paragraph" : "short" };
}

function metaColumn(index, header, kind) {
  return { index, header, title: titleFrom(header), meta: true, metaKind: kind, type: "short", answered: 0, distinct: 0, use: false };
}

function plainColumn(index, header, data) {
  const values = [];
  for (const r of data) { const v = cellOf(r, index); if (v) values.push(v); }
  if (!header && !values.length) return null;                 // an empty column with no header (a trailing comma)
  const col = { index, header, title: titleFrom(header), meta: false, metaKind: null, type: "short",
    answered: values.length, distinct: new Set(values).size, use: true };
  return Object.assign(col, guess(values));
}

/** A grid: consecutive columns "Question [Row]" with the same question. The answers are column labels
 *  (", "-joined for a check box grid); the labels used twice or more over the whole grid become its columns.
 *  null when the answers do not look like a grid (then the columns are read one by one). */
function gridColumn(heads, data) {
  const cells = [];
  let answered = 0;
  for (const r of data) {
    let any = false;
    for (const h of heads) { const v = cellOf(r, h.index); if (v) { cells.push(v); any = true; } }
    if (any) answered++;
  }
  const base = heads[0].base;
  const col = { index: heads[0].index, indexes: heads.map(h => h.index), header: base, title: titleFrom(base),
    meta: false, metaKind: null, type: "grid", options: [], gridBase: base, gridRows: heads.map(h => h.row),
    answered, distinct: 0, use: true };
  if (!cells.length) return col;
  if (cells.some(v => /[\r\n]/.test(v))) return null;
  const multi = cells.some(v => v.includes(SEP));
  const t = tally(cells, multi);
  if (!t.reps.length || t.reps.length > LIMITS.cols || t.covered < SHARE * t.total) return null;
  col.type = multi ? "checkgrid" : "grid";
  col.options = ordered(t.reps);
  col.distinct = t.distinct;
  if (t.rare) col.rare = t.rare;
  return col;
}

/**
 * The questions of a results table (the first row holds the headers). Rows with no answer at all are not
 * counted. Columns with neither a header nor an answer are left out; so are cells beyond the headers.
 * `lang` is accepted for symmetry with columnsToItems (the result has no words of its own).
 */
export function inferColumns(table, { lang = "ja" } = {}) {
  const all = Array.isArray(table) ? table.filter(Array.isArray) : [];
  if (!all.length) return { columns: [], rows: 0 };
  const header = all[0].map(h => (h == null ? "" : String(h).replace(/^\uFEFF/, "").trim()));
  const data = all.slice(1).filter(r => r.some(c => c != null && String(c).trim() !== ""));
  const metas = header.map(isMetaHeader);
  const columns = [];
  for (let i = 0; i < header.length;) {
    if (metas[i].meta) { columns.push(metaColumn(i, header[i], metas[i].kind)); i++; continue; }
    const g = gridHead(header[i]);
    if (g) {
      const heads = [{ index: i, ...g }];
      for (let j = i + 1; j < header.length && !metas[j].meta; j++) {
        const g2 = gridHead(header[j]);
        if (!g2 || g2.base !== g.base) break;
        heads.push({ index: j, ...g2 });
      }
      if (heads.length >= 2 && heads.length <= LIMITS.rows) {
        const col = gridColumn(heads, data);
        if (col) { columns.push(col); i += heads.length; continue; }
      }
    }
    const col = plainColumn(i, header[i], data);
    if (col) columns.push(col);
    i++;
  }
  return { columns, rows: data.length };
}

// ---------------------------------------------------------------- columns → questions

/** Labels → [{ id, label }]: one line each, no empty or repeated ones, at most `max`; `dflt` when none remain. */
function labelList(list, max, dflt) {
  const out = [], seen = new Set(), ids = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const label = cleanLine(isObj(x) ? x.label : typeof x === "number" ? String(x) : x, LIMITS.label);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const id = newId(ids, 3);
    ids.add(id);
    out.push({ id, label });
    if (out.length >= max) break;
  }
  if (!out.length) for (const label of dflt) { const id = newId(ids, 3); ids.add(id); out.push({ id, label }); }
  return out;
}

function clampInt(v, lo, hi, dflt) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
}

/**
 * Columns (as inferColumns returns them, possibly edited in the preview) → questions in the exact shapes of
 * js/survey/form.js: new ids (not in `taken`), titles from the headers (or the edited `title`), required: false,
 * results "live" for choices, scales and grids and "teacher" for written answers. Columns with use: false are
 * skipped, and so are meta columns unless the caller set use: true (then the header becomes a question title;
 * the column's cells were never read). At most LIMITS.items questions. A non-empty result passes
 * cleanForm({ title, items }).
 */
export function columnsToItems(columns, { lang = "ja", taken = new Set() } = {}) {
  const ja = lang === "ja";
  const ids = new Set(taken);
  const items = [];
  for (const c of Array.isArray(columns) ? columns : []) {
    if (!isObj(c) || c.use === false || (c.meta && c.use !== true)) continue;
    if (items.length >= LIMITS.items) break;
    const type = TYPES.includes(c.type) ? c.type : "short";
    const id = newId(ids);
    ids.add(id);
    const at = Number.isInteger(c.index) ? c.index + 1 : items.length + 1;
    const title = (typeof c.title === "string" ? cleanLine(c.title, LIMITS.title) : titleFrom(c.gridBase || c.header))
      || (ja ? `列 ${at}` : `Column ${at}`);
    const q = { id, type, title, required: false, vis: defaultVis(type) };
    if (CHOICE_TYPES.includes(type)) {
      q.options = labelList(c.options, LIMITS.options, [ja ? "選択肢 1" : "Option 1"]);
      if (type !== "dropdown" && c.other === true) q.other = true;
    } else if (type === "scale") {
      q.lo = c.lo === 0 ? 0 : 1;
      q.hi = clampInt(c.hi, 2, 10, 5);
    } else if (type === "rating") {
      q.hi = clampInt(c.hi, 3, 10, 5);
      q.icon = "star";
    } else if (GRID_TYPES.includes(type)) {
      q.rows = labelList(c.gridRows, LIMITS.rows, ja ? ["行 1", "行 2"] : ["Row 1", "Row 2"]);
      q.cols = labelList(c.options, LIMITS.cols, ja ? ["列 1", "列 2"] : ["Column 1", "Column 2"]);
    } else if (type === "date") {
      q.year = true;
    }
    items.push(q);
  }
  return items;
}

/** One results table → a template { name, form } (for "many CSV files → one template set"). The form is a
 *  draft in the shape of js/survey/form.js; with at least one question it passes cleanForm. */
export function csvToTemplate(table, { name = "", lang = "ja" } = {}) {
  const { columns } = inferColumns(table, { lang });
  const items = columnsToItems(columns, { lang });
  const title = cleanLine(name, LIMITS.title);
  return { name: cleanLine(name, NAME_MAX), form: { v: FORM_V, title, quiz: { on: false, show: "teacher" }, items } };
}

/** A name from the file's name: without the folder, ".csv" / ".xlsx" (and ".zip" around them), Google's
 *  "（回答）" / "(Responses)" and the sheet's " - フォームの回答 1" / " - Form Responses 1". */
export function nameFromFile(fileName) {
  let s = String(fileName == null ? "" : fileName).replace(/^.*[\\/]/, "").replace(/\.zip$/i, "").replace(/\.(?:csv|tsv|txt|xlsx)$/i, "");
  s = s.replace(/\s+-\s+(?:フォームの回答|Form [Rr]esponses)\s*\d*$/, "");
  s = s.replace(/\s*[（(](?:回答|Responses)[）)]$/, "");
  return cleanLine(s, NAME_MAX);
}

// Excel workbooks (.xlsx) and ZIP files → tables and CSV files, for 「Google フォームの回答から取り込む」
// (survey/edit-csv.js). Google Sheets downloads a spreadsheet as .xlsx, and Google Forms downloads its
// responses as a ZIP file that holds the CSV file. Everything happens in this browser: nothing is sent anywhere.
// No library: ZIP is read here and unpacked with the browser's DecompressionStream ("deflate-raw"). No DOM
// code (the tests run it in Node).
//
//   fileKind(bytes)            → "zip" | "ole" | "other"     ole: an old .xls file, or an Excel file with a password
//   listZip(bytes)             → [Entry]                    the ZIP's table of contents
//   unzip(bytes, entry, opts)  → Promise<Uint8Array>        one file in the ZIP
//   isXlsx(entries)            → boolean
//   readXlsx(bytes)            → Promise<{ sheets: [{ name, hidden, table }] }>   table: string[][] (rows of cells)
//   csvInZip(bytes, opts)      → Promise<[{ name, bytes }]>                       the .csv files in a ZIP
// Errors carry .code: "bad_zip", "zip64", "encrypted", "method", "too_big", "no_inflate", "not_xlsx", "ole".
//
// Cells become text the way Google Forms writes them in its CSV files: numbers in their shortest form, dates as
// 2026/12/12 and times as 10:30:00 (numbers with a date or time format), TRUE / FALSE. Rich text is joined;
// Japanese reading aids (furigana, <rPh>) that Excel keeps beside a text are left out.
// Limits against broken or hostile files: ENTRY_MAX bytes for one unpacked file, TOTAL_MAX for one workbook,
// ROWS_MAX rows and COLS_MAX columns of a sheet (one class's results are far smaller).

export const ENTRY_MAX = 50_000_000;
export const TOTAL_MAX = 120_000_000;
export const ROWS_MAX = 20_000;
export const COLS_MAX = 1_000;
const ENTRIES_MAX = 5_000;

const fail = code => Object.assign(new Error(code), { code });
const u8 = b => (b instanceof Uint8Array ? b : new Uint8Array(b || 0));
const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

// ---------------------------------------------------------------- ZIP

/** What the bytes look like from their first ones. */
export function fileKind(bytes) {
  const b = u8(bytes);
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 0x03 && b[3] === 0x04) || (b[2] === 0x05 && b[3] === 0x06))) return "zip";
  const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (b.length >= 8 && OLE.every((x, i) => b[i] === x)) return "ole";
  return "other";
}

/** A file name in a ZIP: UTF-8 when the flag says so (Google, macOS); older Windows tools write Shift_JIS. */
function nameText(raw, utf8) {
  if (utf8) return new TextDecoder("utf-8").decode(raw);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(raw); } catch { /* not UTF-8 */ }
  try { return new TextDecoder("shift_jis").decode(raw); } catch { /* no Shift_JIS here */ }
  let s = "";
  for (const c of raw) s += String.fromCharCode(c);
  return s;
}

/**
 * The table of contents (central directory) of a ZIP file:
 * [{ name, flags, method, csize, size, offset }]   method 0: stored, 8: deflated; offset: its local header.
 * ZIP64 (files over 4 GB) is not read.
 */
export function listZip(bytes) {
  const b = u8(bytes);
  let end = -1;
  for (let i = b.length - 22, lo = Math.max(0, b.length - 22 - 65535); i >= lo; i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) { end = i; break; }
  }
  if (end < 0) throw fail("bad_zip");
  const count = le16(b, end + 10), size = le32(b, end + 12), start = le32(b, end + 16);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) throw fail("zip64");
  if (start + size > b.length) throw fail("bad_zip");
  const out = [];
  let p = start;
  for (let k = 0; k < count && k < ENTRIES_MAX; k++) {
    if (p + 46 > b.length || le32(b, p) !== 0x02014b50) throw fail("bad_zip");
    const flags = le16(b, p + 8), method = le16(b, p + 10);
    const csize = le32(b, p + 20), usize = le32(b, p + 24);
    const nlen = le16(b, p + 28), xlen = le16(b, p + 30), clen = le16(b, p + 32);
    const offset = le32(b, p + 42);
    if (p + 46 + nlen > b.length) throw fail("bad_zip");
    if (csize === 0xffffffff || usize === 0xffffffff || offset === 0xffffffff) throw fail("zip64");
    out.push({ name: nameText(b.subarray(p + 46, p + 46 + nlen), (flags & 0x800) !== 0), flags, method, csize, size: usize, offset });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

function concat(chunks, total) {
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Deflated bytes → bytes, stopping past `max` (a ZIP may claim a small size and unpack to a huge one). */
async function inflateRaw(data, max) {
  let ds;
  try { ds = new DecompressionStream("deflate-raw"); } catch { throw fail("no_inflate"); }
  const reader = new Blob([data]).stream().pipeThrough(ds).getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        reader.cancel().catch(() => {});
        throw fail("too_big");
      }
      chunks.push(value);
    }
  } catch (e) {
    throw e && e.code ? e : fail("bad_zip");               // damaged data
  }
  return concat(chunks, total);
}

/** The bytes of one file in the ZIP (at most `max` once unpacked). */
export async function unzip(bytes, entry, { max = ENTRY_MAX } = {}) {
  const b = u8(bytes);
  if (entry.flags & 1) throw fail("encrypted");
  if (entry.size > max) throw fail("too_big");
  const p = entry.offset;
  if (p + 30 > b.length || le32(b, p) !== 0x04034b50) throw fail("bad_zip");
  const from = p + 30 + le16(b, p + 26) + le16(b, p + 28), to = from + entry.csize;
  if (to > b.length) throw fail("bad_zip");
  const data = b.subarray(from, to);
  if (entry.method === 0) {
    if (data.length > max) throw fail("too_big");
    return data.slice();
  }
  if (entry.method === 8) return inflateRaw(data, max);
  throw fail("method");
}

const plainName = s => String(s).replace(/^\/+/, "");
/** Files to skip in a ZIP: folders, and what macOS adds (__MACOSX/, ._name). */
const junk = name => /\/$/.test(name) || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\._/.test(name);

/** Whether the ZIP is an Excel workbook (a SpreadsheetML package). */
export const isXlsx = entries => entries.some(e => /^xl\/workbook\.xml$/i.test(plainName(e.name)))
  || (entries.some(e => /^\[Content_Types\]\.xml$/.test(plainName(e.name))) && entries.some(e => /(^|\/)workbook\.xml$/i.test(e.name)));

/** The .csv files in a ZIP (what Google Forms downloads), each at most `max` bytes once unpacked. */
export async function csvInZip(bytes, { max = ENTRY_MAX, limit = 20 } = {}) {
  const b = u8(bytes);
  const out = [];
  let budget = TOTAL_MAX;
  for (const e of listZip(b)) {
    if (junk(e.name) || !/\.(?:csv|tsv|txt)$/i.test(e.name)) continue;
    if (out.length >= limit) break;
    const data = await unzip(b, e, { max: Math.min(max, budget) });
    budget -= data.length;
    out.push({ name: plainName(e.name).replace(/^.*\//, ""), bytes: data });
  }
  return out;
}

// ---------------------------------------------------------------- XML (the few parts of SpreadsheetML used here)

const P = "(?:[\\w.-]+:)?";                                   // a namespace prefix (some tools write x:c, x:row …)
const ATTRS = "((?:[^>\"']|\"[^\"]*\"|'[^']*')*?)";              // attributes, where a value may hold ">"
const tagRe = (name, flags = "g") => new RegExp(`<${P}${name}\\b${ATTRS}(?:\\/>|>([\\s\\S]*?)<\\/${P}${name}>)`, flags);
const emptyTagRe = name => new RegExp(`<${P}${name}\\b${ATTRS}\\/?>`, "g");
const RE = {
  sheet: emptyTagRe("sheet"),
  rel: emptyTagRe("Relationship"),
  si: tagRe("si"),
  t: tagRe("t"),
  rPh: tagRe("rPh"),
  row: tagRe("row"),
  c: tagRe("c"),
  v: tagRe("v", ""),
  is: tagRe("is", ""),
  numFmt: emptyTagRe("numFmt"),
  cellXfs: new RegExp(`<${P}cellXfs\\b${ATTRS}>([\\s\\S]*?)<\\/${P}cellXfs>`),
  xf: emptyTagRe("xf"),
  wbPr: new RegExp(`<${P}workbookPr\\b${ATTRS}\\/?>`),
};
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML text → text: entities, then Excel's escapes of characters that XML cannot hold (_x000D_, _x005F_ …). */
function xmlText(s) {
  return String(s)
    .replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g, (m, d, h, n) => {
      if (n) return ENT[n];
      const cp = d ? Number(d) : parseInt(h, 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

/** The attributes of a tag: { name: value }, names as written (with their prefix). */
function attrs(s) {
  const out = {};
  for (const m of String(s || "").matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = xmlText(m[2] != null ? m[2] : m[3]);
  return out;
}
/** An attribute by its name without the prefix ("r:id" → "id" with a prefix), for the relationship ids. */
const prefixedId = a => {
  const k = Object.keys(a).find(x => /^[\w.-]+:id$/.test(x));
  return k ? a[k] : "";
};

/** The text of a shared or inline string: its runs joined, without the reading aids (<rPh>). */
function richText(inner) {
  const s = String(inner || "").replace(RE.rPh, "");
  let out = "";
  for (const m of s.matchAll(RE.t)) out += m[2] ? xmlText(m[2]) : "";
  return out;
}

function sharedStrings(xml) {
  const out = [];
  for (const m of String(xml || "").matchAll(RE.si)) out.push(m[2] ? richText(m[2]) : "");
  return out;
}

// ---- number formats: which cells hold dates and times

// Built-in formats: 14–17 dates, 18–21 times, 22 date and time, 45–47 times; 27–36 and 50–58 differ by language
// (in Japanese Excel: dates and Japanese-era dates, but 32 and 33 are times).
const BUILTIN = new Map([
  ...[14, 15, 16, 17, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58].map(i => [i, "date"]),
  ...[18, 19, 20, 21, 32, 33, 45, 46, 47].map(i => [i, "time"]),
  [22, "datetime"],
]);

/** "date" | "time" | "datetime" | "" for a format code such as yyyy/mm/dd h:mm:ss or "#,##0". */
export function formatKind(code) {
  let s = String(code == null ? "" : code);
  if (!s || /^general$/i.test(s.trim()) || s.trim() === "@") return "";
  s = s.split(";")[0]
    .replace(/"[^"]*"/g, "")                   // quoted text
    .replace(/\\./g, "")                       // an escaped character
    .replace(/\[(?![hms]+\])[^\]]*\]/gi, "")   // [$-411], [Red], [>=100] (but not the elapsed [h], [mm], [ss])
    .replace(/[_*]./g, "")                     // spacing and fill characters
    .toLowerCase();
  if (/[0#?]/.test(s) && /e[+-]/.test(s)) return "";   // scientific: 0.00E+00
  const time = /[hs]/.test(s) || /am\/pm|a\/p/.test(s);
  const date = /[ydge]/.test(s) || (/m/.test(s) && !time);
  return date && time ? "datetime" : date ? "date" : time ? "time" : "";
}

/** For each cell style (the s attribute of a cell): "date" | "time" | "datetime" | "". */
function cellKinds(xml) {
  const s = String(xml || "");
  const custom = new Map();
  for (const m of s.matchAll(RE.numFmt)) {
    const a = attrs(m[1]);
    if (a.numFmtId != null) custom.set(Number(a.numFmtId), formatKind(a.formatCode));
  }
  const box = s.match(RE.cellXfs);
  if (!box) return [];
  const out = [];
  for (const m of box[2].matchAll(RE.xf)) {
    const id = Number(attrs(m[1]).numFmtId) || 0;
    out.push(custom.has(id) ? custom.get(id) : BUILTIN.get(id) || "");
  }
  return out;
}

// ---- cells

const pad = n => String(n).padStart(2, "0");
/** A number as Google Forms would write it: 3, 0.5, 1000 (not 3.0 or 1E+3). */
function numText(raw) {
  const x = Number(raw);
  return Number.isFinite(x) ? String(x) : String(raw);
}

/** A date or time number (days since 1900, or since 1904 in some Mac workbooks) → 2026/12/12, 10:30:00 … */
function serialText(raw, kind, d1904) {
  const x = Number(raw);
  if (!Number.isFinite(x)) return String(raw);
  const sec = Math.round(x * 86400);
  const days = Math.floor(sec / 86400), rest = sec - days * 86400;
  const time = `${pad(Math.floor(rest / 3600))}:${pad(Math.floor((rest % 3600) / 60))}:${pad(rest % 60)}`;
  if (kind === "time") return time;
  // days from the start of each system to 1970-01-01 (the 1900 system counts a 29 February 1900 that never was)
  const base = d1904 ? 24107 : days < 61 ? 25568 : 25569;
  const d = new Date((days - base) * 86400000);
  if (Number.isNaN(d.getTime())) return numText(raw);
  const date = `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;
  return kind === "date" ? date : `${date} ${time}`;
}

/** "AB12" → 27 (the column, from 0); -1 when there is none. */
function colIndex(ref) {
  const m = String(ref || "").match(/^\$?([A-Za-z]{1,4})/);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
const rowIndex = ref => {
  const m = String(ref || "").match(/(\d+)$/);
  return m ? Number(m[1]) - 1 : -1;
};

function cellText(a, inner, ctx) {
  const type = a.t || "n";
  if (type === "inlineStr") {
    const m = String(inner || "").match(RE.is);
    return m && m[2] ? richText(m[2]) : "";
  }
  const vm = String(inner || "").match(RE.v);
  const raw = vm && vm[2] != null ? xmlText(vm[2]) : "";
  if (type === "s") {
    const i = Number(raw);
    return Number.isInteger(i) && i >= 0 && i < ctx.strings.length ? ctx.strings[i] : "";
  }
  if (type === "str" || type === "e") return raw;
  if (type === "b") return raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
  if (type === "d") {
    return raw.replace(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2})[^]*)?$/, (m, y, mo, d, tm) => `${y}/${mo}/${d}` + (tm && tm !== "00:00:00" ? " " + tm : ""));
  }
  if (raw === "") return "";
  const kind = ctx.kinds[Number(a.s) || 0] || "";
  return kind ? serialText(raw, kind, ctx.d1904) : numText(raw);
}

/** A worksheet's XML → rows of cells (text; missing cells are ""). */
function sheetTable(xml, ctx) {
  const rows = [];
  let nextRow = 0, last = -1;
  for (const m of String(xml || "").matchAll(RE.row)) {
    const ra = attrs(m[1]);
    const r = Number(ra.r) > 0 ? Number(ra.r) - 1 : nextRow;
    nextRow = r + 1;
    if (r >= ROWS_MAX) break;
    if (!m[2]) continue;
    const cells = [];
    let nextCol = 0;
    for (const c of m[2].matchAll(RE.c)) {
      const ca = attrs(c[1]);
      let col = ca.r ? colIndex(ca.r) : nextCol;
      if (col < 0) col = nextCol;
      nextCol = col + 1;
      if (col >= COLS_MAX) continue;
      const v = cellText(ca, c[2] || "", ctx);
      if (v !== "") cells[col] = v;
    }
    if (cells.length) { rows[r] = cells; last = Math.max(last, r); }
  }
  // from the first row with something in it (a sheet may start lower down)
  let first = 0;
  while (first <= last && !rows[first]) first++;
  const out = [];
  for (let i = first; i <= last; i++) {
    const row = rows[i] || [];
    const dense = new Array(row.length);
    for (let j = 0; j < row.length; j++) dense[j] = row[j] == null ? "" : row[j];
    out.push(dense);
  }
  return out;
}

/** "worksheets/sheet1.xml" from "xl/workbook.xml" → "xl/worksheets/sheet1.xml" ("/xl/…" is from the root). */
function resolvePath(from, target) {
  const t = String(target || "");
  const parts = (t.startsWith("/") ? [] : String(from).split("/").slice(0, -1)).concat(t.replace(/^\/+/, "").split("/"));
  const out = [];
  for (const s of parts) {
    if (s === "..") out.pop();
    else if (s && s !== ".") out.push(s);
  }
  return out.join("/");
}

function relations(xml, from) {
  const out = [];
  for (const m of String(xml || "").matchAll(RE.rel)) {
    const a = attrs(m[1]);
    if (a.Id && a.Target && a.TargetMode !== "External") out.push({ id: a.Id, type: String(a.Type || ""), path: resolvePath(from, a.Target) });
  }
  return out;
}

/**
 * The sheets of an Excel workbook (.xlsx), in their order in the workbook: [{ name, hidden, table }].
 * Chart sheets are left out. Throws (Error .code) when the file is not a workbook or cannot be read.
 */
export async function readXlsx(bytes) {
  const b = u8(bytes);
  const kind = fileKind(b);
  if (kind !== "zip") throw fail(kind === "ole" ? "ole" : "not_xlsx");
  const entries = listZip(b);
  const byName = new Map(), lower = new Map();
  for (const e of entries) { byName.set(plainName(e.name), e); lower.set(plainName(e.name).toLowerCase(), e); }
  let budget = TOTAL_MAX;
  const text = async path => {
    const e = byName.get(path) || lower.get(String(path).toLowerCase());
    if (!e) return null;
    const data = await unzip(b, e, { max: Math.min(ENTRY_MAX, budget) });
    budget -= data.length;
    return new TextDecoder("utf-8").decode(data);
  };

  let wbPath = "xl/workbook.xml";
  const root = relations(await text("_rels/.rels"), "");
  const doc = root.find(r => /\/officeDocument$/.test(r.type));
  if (doc) wbPath = doc.path;
  const wb = await text(wbPath);
  if (wb == null) throw fail("not_xlsx");
  const relsPath = resolvePath(wbPath, "_rels/" + wbPath.replace(/^.*\//, "") + ".rels");
  const rels = relations(await text(relsPath), wbPath);
  const relOf = type => rels.find(r => new RegExp(`/${type}$`).test(r.type));
  const ssRel = relOf("sharedStrings"), stRel = relOf("styles");
  const ctx = {
    strings: sharedStrings(await text(ssRel ? ssRel.path : "xl/sharedStrings.xml")),
    kinds: cellKinds(await text(stRel ? stRel.path : "xl/styles.xml")),
    d1904: (() => {
      const m = wb.match(RE.wbPr);
      const v = m ? attrs(m[1]).date1904 : "";
      return v === "1" || v === "true";
    })(),
  };

  const sheets = [];
  for (const m of wb.matchAll(RE.sheet)) {
    const a = attrs(m[1]);
    const rel = rels.find(r => r.id === prefixedId(a));
    if (!rel || !/\/worksheet$/.test(rel.type)) continue;      // chart sheets, dialog sheets …
    const xml = await text(rel.path);
    if (xml == null) continue;
    sheets.push({ name: String(a.name || ""), hidden: a.state === "hidden" || a.state === "veryHidden", table: sheetTable(xml, ctx) });
  }
  if (!sheets.length) throw fail("not_xlsx");
  return { sheets };
}

// for the tests
export const _internal = { xmlText, richText, cellKinds, serialText, colIndex, rowIndex, resolvePath, sheetTable };

// Tests for reading Google Forms results from Excel workbooks (.xlsx) and the ZIP files Google Forms downloads
// (survey/xlsx-read.js), with survey/csv-import.js guessing the questions. Fixtures: server/test/fixtures/
// (made-up answers; forms-results.xlsx and .csv.zip are made from forms-results.csv by make-fixtures.py).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import {
  fileKind, listZip, unzip, isXlsx, readXlsx, csvInZip, formatKind, _internal,
} from "../../survey/xlsx-read.js";
import { decodeCsvBytes, parseCsv, inferColumns } from "../../survey/csv-import.js";

const fixture = name => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const csvTable = bytes => parseCsv(decodeCsvBytes(bytes).text);

// ---- a small ZIP writer for hand-made cases (no CRC check is made when reading)

const enc = s => (typeof s === "string" ? new TextEncoder().encode(s) : s);
function zip(files, { flags = 0x800 } = {}) {
  const parts = [], central = [];
  let offset = 0;
  const u16 = n => [n & 255, (n >> 8) & 255];
  const u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = f.nameBytes || enc(f.name), raw = enc(f.data);
    const method = f.method == null ? 8 : f.method;
    const data = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const fl = f.flags == null ? flags : f.flags;
    const size = f.size == null ? raw.length : f.size;
    const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(fl), ...u16(method), 0, 0, 0, 0, ...u32(0), ...u32(data.length), ...u32(size), ...u16(name.length), ...u16(0)];
    parts.push(new Uint8Array(head), name, data);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(fl), ...u16(method), 0, 0, 0, 0, ...u32(0), ...u32(data.length), ...u32(size),
      ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
    offset += head.length + name.length + data.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), 0, 0]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** A workbook from sheet XML bodies: [{ name, rows (the <sheetData> inside), hidden?, chart? }]. */
function workbook(sheets, { strings = [], styles = "", d1904 = false, prefix = "" } = {}) {
  const x = prefix ? prefix + ":" : "";
  const files = [
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    {
      name: "xl/workbook.xml",
      data: `<${x}workbook xmlns:r="${REL}">${d1904 ? `<${x}workbookPr date1904="1"/>` : ""}<${x}sheets>`
        + sheets.map((s, i) => `<${x}sheet name="${s.name}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")
        + `</${x}sheets></${x}workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: "<Relationships>" + sheets.map((s, i) => s.chart
        ? `<Relationship Id="rId${i + 1}" Type="${REL}/chartsheet" Target="chartsheets/sheet${i + 1}.xml"/>`
        : `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="/xl/worksheets/sheet${i + 1}.xml"/>`).join("")
        + `<Relationship Id="rS" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>`
        + `<Relationship Id="rT" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "xl/sharedStrings.xml", data: `<${x}sst>${strings.join("")}</${x}sst>` },
    { name: "xl/styles.xml", data: styles || "<styleSheet/>" },
    ...sheets.map((s, i) => ({
      name: s.chart ? `xl/chartsheets/sheet${i + 1}.xml` : `xl/worksheets/sheet${i + 1}.xml`,
      data: s.chart ? "<chartsheet/>" : `<${x}worksheet><${x}sheetData>${s.rows}</${x}sheetData></${x}worksheet>`,
    })),
  ];
  return zip(files);
}

// ---------------------------------------------------------------- the fixtures: the same questions as the CSV

test("an Excel workbook from the responses gives the same questions as the CSV file", async () => {
  const xb = fixture("forms-results.xlsx");
  assert.equal(fileKind(xb), "zip");
  assert.ok(isXlsx(listZip(xb)));
  const { sheets } = await readXlsx(xb);
  assert.deepEqual(sheets.map(s => [s.name, s.hidden]), [["フォームの回答 1", false], ["集計", false], ["メモ", true]]);
  const csv = csvTable(fixture("forms-results.csv"));
  // cells as Google Forms writes them in CSV: the timestamp as text, 4 not 4.0
  assert.deepEqual(sheets[0].table[0], csv[0]);
  assert.equal(sheets[0].table[1][0], "2026/05/12 10:41:03");
  assert.equal(sheets[0].table[1][4], "4");
  assert.deepEqual(inferColumns(sheets[0].table), inferColumns(csv));
  assert.deepEqual(sheets[1].table, [["項目", "件数"], ["回答数", "6"]]);
});

test("the ZIP file Google Forms downloads: the CSV inside is read", async () => {
  const zb = fixture("forms-results.csv.zip");
  assert.equal(fileKind(zb), "zip");
  assert.equal(isXlsx(listZip(zb)), false);
  const inner = await csvInZip(zb);
  assert.deepEqual(inner.map(f => f.name), ["第3回（回答）.csv"]);
  assert.deepEqual(inferColumns(csvTable(inner[0].bytes)), inferColumns(csvTable(fixture("forms-results.csv"))));
});

// ---------------------------------------------------------------- cells

test("shared and inline strings: runs joined, furigana left out, entities and _x000D_ escapes decoded", async () => {
  const strings = [
    '<si><r><rPr><b/></rPr><t>周波数</t></r><r><t xml:space="preserve"> 弁別閾</t></r><rPh sb="0" eb="3"><t>シュウハスウ</t></rPh><phoneticPr fontId="1"/></si>',
    "<si><t>A&amp;B &lt;x&gt; &#x3042;_x000D_</t></si>",
    "<si><t/></si>",
    "<si><t>_x005F_x0041_</t></si>",
  ];
  const rows = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c>'
    + '<c r="E1" t="inlineStr"><is><t>その他</t></is></c><c r="F1" t="b"><v>1</v></c><c r="G1" t="e"><v>#N/A</v></c><c r="H1"><v>0.10000000000000001</v></c>'
    + '<c r="I1" t="str"><f>A1</f><v>式の値</v></c><c r="J1" t="s"><v>99</v></c></row>';
  const { sheets } = await readXlsx(workbook([{ name: "S", rows }], { strings }));
  // J1 points past the shared strings: an empty cell, so the row ends at I1
  assert.deepEqual(sheets[0].table, [["周波数 弁別閾", "A&B <x> あ\r", "", "_x0041_", "その他", "TRUE", "#N/A", "0.1", "式の値"]]);
});

test("dates and times become text as in Google's CSV; numbers with other formats stay numbers", async () => {
  const styles = '<styleSheet><numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy/mm/dd h:mm:ss"/>'
    + '<numFmt numFmtId="165" formatCode="[$-411]ggge&quot;年&quot;m&quot;月&quot;d&quot;日&quot;"/><numFmt numFmtId="166" formatCode="0.00%"/></numFmts>'
    + '<cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs>'
    + '<cellXfs count="6"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="14"/><xf numFmtId="20"/><xf numFmtId="165"><alignment/></xf><xf numFmtId="166"/></cellXfs></styleSheet>';
  const rows = '<row r="1"><c r="A1" s="1"><v>46154.445173611111</v></c><c r="B1" s="2"><v>46154</v></c><c r="C1" s="3"><v>0.5</v></c>'
    + '<c r="D1" s="4"><v>46154</v></c><c r="E1" s="5"><v>0.25</v></c><c r="F1" s="0"><v>46154</v></c><c r="G1" t="d"><v>2026-05-12T10:41:03</v></c></row>';
  const { sheets } = await readXlsx(workbook([{ name: "S", rows }], { styles }));
  assert.deepEqual(sheets[0].table[0], ["2026/05/12 10:41:03", "2026/05/12", "12:00:00", "2026/05/12", "0.25", "46154", "2026/05/12 10:41:03"]);
  // a workbook in the 1904 date system (some Mac workbooks)
  const old = await readXlsx(workbook([{ name: "S", rows: '<row r="1"><c r="A1" s="2"><v>44692</v></c></row>' }], { styles, d1904: true }));
  assert.equal(old.sheets[0].table[0][0], "2026/05/12");
});

test("formatKind: which number formats are dates or times", () => {
  const cases = {
    "yyyy/mm/dd h:mm:ss": "datetime", "m/d/yyyy h:mm": "datetime", "yyyy\"年\"m\"月\"d\"日\"": "date", "[$-411]ge.m.d": "date",
    "h:mm": "time", "mm:ss": "time", "[h]:mm:ss": "time", "h:mm AM/PM": "time",
    General: "", "@": "", "0": "", "#,##0.00": "", "0.00%": "", "0.00E+00": "", "[Red]0": "", "\"¥\"#,##0": "", "[$¥-411]#,##0": "", "0_);(0)": "",
  };
  for (const [code, kind] of Object.entries(cases)) assert.equal(formatKind(code), kind, code);
});

// ---------------------------------------------------------------- sheets and rows

test("sheets in the workbook's order; chart sheets left out; tags with a prefix; rows and cells without numbers", async () => {
  const rows1 = '<x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>見出し</x:t></x:is></x:c><x:c t="inlineStr"><x:is><x:t>次</x:t></x:is></x:c></x:row>'
    + '<x:row><x:c r="C3"><x:v>3</x:v></x:c></x:row><x:row r="5"><x:c r="B5"><x:v>5</x:v></x:c></x:row>';
  const bytes = workbook([{ name: "回答", rows: rows1 }, { name: "グラフ", chart: true }, { name: "空", rows: "" }], { prefix: "x" });
  const { sheets } = await readXlsx(bytes);
  assert.deepEqual(sheets.map(s => s.name), ["回答", "空"]);
  // the sheet starts at its first row with something in it; the gap at row 4 stays an empty row
  assert.deepEqual(sheets[0].table, [["見出し", "次"], ["", "", "3"], [], ["", "5"]]);
  assert.deepEqual(sheets[1].table, []);
});

test("internal helpers: column letters, paths", () => {
  const { colIndex, resolvePath } = _internal;
  assert.equal(colIndex("A1"), 0);
  assert.equal(colIndex("Z9"), 25);
  assert.equal(colIndex("AA10"), 26);
  assert.equal(colIndex("$AB$12"), 27);
  assert.equal(resolvePath("xl/workbook.xml", "worksheets/sheet1.xml"), "xl/worksheets/sheet1.xml");
  assert.equal(resolvePath("xl/workbook.xml", "/xl/worksheets/sheet2.xml"), "xl/worksheets/sheet2.xml");
  assert.equal(resolvePath("xl/worksheets/sheet1.xml", "../drawings/d1.xml"), "xl/drawings/d1.xml");
});

// ---------------------------------------------------------------- ZIP files

test("ZIP: names in UTF-8 or Shift_JIS, stored and deflated files, macOS extras skipped", async () => {
  const sjis = new Uint8Array([0x89, 0xf1, 0x93, 0x9a, 0x2e, 0x63, 0x73, 0x76]);   // 回答.csv in Shift_JIS
  const bytes = zip([
    { name: "__MACOSX/._第1回.csv", data: "junk" },
    { name: "フォルダ/", data: "" },
    { name: "第1回（回答）.csv", data: "a,b\n1,2\n" },
    { name: "x", nameBytes: sjis, flags: 0, method: 0, data: "c\n3\n" },
    { name: "._第2回.csv", data: "junk" },
    { name: "readme.pdf", data: "%PDF" },
  ]);
  assert.deepEqual(listZip(bytes).map(e => e.name), ["__MACOSX/._第1回.csv", "フォルダ/", "第1回（回答）.csv", "回答.csv", "._第2回.csv", "readme.pdf"]);
  const inner = await csvInZip(bytes);
  assert.deepEqual(inner.map(f => [f.name, new TextDecoder().decode(f.bytes)]), [["第1回（回答）.csv", "a,b\n1,2\n"], ["回答.csv", "c\n3\n"]]);
});

test("ZIP: limits against files that unpack to far more than they say, and what cannot be read", async () => {
  const zeros = new Uint8Array(3_000_000);
  const bomb = zip([{ name: "big.csv", data: zeros, size: 10 }]);          // claims 10 bytes
  const [e] = listZip(bomb);
  await assert.rejects(unzip(bomb, e, { max: 1_000_000 }), err => err.code === "too_big");
  const stored = zip([{ name: "s.csv", data: "abc", method: 0 }]);
  await assert.rejects(unzip(stored, listZip(stored)[0], { max: 2 }), err => err.code === "too_big");
  const locked = zip([{ name: "l.csv", data: "abc", flags: 0x801 }]);
  await assert.rejects(unzip(locked, listZip(locked)[0]), err => err.code === "encrypted");
  assert.throws(() => listZip(new TextEncoder().encode("not a zip at all")), err => err.code === "bad_zip");
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  assert.equal(fileKind(ole), "ole");
  assert.equal(fileKind(new TextEncoder().encode("a,b\n")), "other");
  await assert.rejects(readXlsx(ole), err => err.code === "ole");
  await assert.rejects(readXlsx(zip([{ name: "a.csv", data: "a" }])), err => err.code === "not_xlsx");
});

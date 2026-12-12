// Tests for reading Google Forms result files into question drafts (survey/csv-import.js).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeCsvBytes, readCsvFile, parseCsv, META_HEADERS, isMetaHeader, inferColumns, columnsToItems, csvToTemplate,
  nameFromFile, CSV_MAX, NAME_MAX,
} from "../../survey/csv-import.js";
import { cleanForm, LIMITS } from "../../js/survey/form.js";
import { NAME_MAX as SETS_NAME_MAX } from "../../survey/sets.js";

const BOM = String.fromCharCode(0xfeff);
const utf8 = s => new TextEncoder().encode(s);
const cat = (...parts) => { const out = []; for (const p of parts) out.push(...p); return new Uint8Array(out); };
const byHeader = (cols, h) => cols.find(c => c.header === h);

// ---------------------------------------------------------------- a realistic Google Forms export (12 students)

const NAMES = ["山田 太郎", "佐藤 花子", "鈴木 一郎", "高橋 美咲", "田中 健", "伊藤 さくら", "渡辺 翔", "中村 葵", "小林 大輝", "加藤 結衣", "吉田 蓮", "山本 陽菜"];
const EMAILS = NAMES.map((_, i) => `s26010${String(i + 10)}@example.ac.jp`);
const IDS = NAMES.map((_, i) => `2601${String(i + 10).padStart(3, "0")}`);
const STAMPS = NAMES.map((_, i) => `2026/12/01 10:${String(i + 10)}:05`);
const SCORES = ["8 / 10", "6 / 10", "9 / 10", "7 / 10", "5 / 10", "10 / 10", "8 / 10", "7 / 10", "6 / 10", "9 / 10", "8 / 10", "7 / 10"];
const UNDERSTAND = ["3", "4", "5", "2", "4", "4", "5", "3", "4", "5", "4", "3"];
const HARD = ["用語, グラフの読み方", "用語", "実験の手順", "グラフの読み方, 実験の手順", "用語, 実験の手順", "グラフの読み方",
  "用語", "", "用語, グラフの読み方, 実験の手順", "実験の手順", "グラフの読み方", "数式が多かった"];
const RESULT = ["ほぼ同じ", "大きかった", "ほぼ同じ", "小さかった", "ほぼ同じ", "大きかった", "小さかった", "ほぼ同じ",
  "機材の都合で測れなかった", "小さかった", "大きかった", "ほぼ同じ"];
const HIGHEST = ["16000", "15000", "17500", "16000", "14000", "18000", "12500", "16000", "15000", "17000", "16500", "15500"];
const COMMENTS = ["音が左右に動くのが不思議でした。\n次回も楽しみです。", "グラフの縦軸の意味がよく分かりませんでした。",
  "臨界帯域の考え方を、もう少し例を挙げて説明してほしいです。", "特になし", "実験が楽しかったです。\nありがとうございました。",
  "耳の仕組みとの関係が分かりました。", "周波数と音の高さの違いが理解できました。", "", "マスキングの図をもう一度見たいです。",
  "音量に気をつけます。", "ヘッドホンの左右を間違えました。", "質問はありません。"];
const ONE_WORD = ["楽しかった", "眠かった", "難しい", "また受けたい", "耳が疲れた", "面白い", "興味深い", "音が大きかった",
  "よく分かった", "もう少し説明がほしい", "速かった", "特になし"];
const BRIGHT = ["そう思う", "どちらでもない", "そう思う", "そう思わない", "そう思う", "どちらでもない", "そう思う", "そう思わない", "そう思う", "どちらでもない", "そう思う", "そう思う"];
const LOUD = ["どちらでもない", "そう思う", "そう思わない", "そう思わない", "どちらでもない", "そう思う", "そう思う", "どちらでもない", "そう思わない", "そう思う", "どちらでもない", "そう思う"];
const SMOOTH = ["そう思う", "そう思う", "どちらでもない", "そう思う", "そう思わない", "そう思う", "どちらでもない", "そう思う", "そう思う", "そう思わない", "そう思う", "どちらでもない"];
const LOW = ["左耳, 右耳", "左耳", "右耳", "左耳, 右耳", "左耳", "左耳, 右耳", "右耳", "左耳", "左耳, 右耳", "右耳", "左耳", "左耳, 右耳"];
const HIGH = ["右耳", "左耳, 右耳", "左耳", "右耳", "左耳, 右耳", "右耳", "左耳", "左耳, 右耳", "右耳", "左耳", "左耳, 右耳", "右耳"];
const ORIGIN = ["祖父がつけた", "覚えていない", "母の好きな花から", "生まれた季節", "画数で決めた", "父の名前から一字", "海の近くで生まれた",
  "不明", "響きがよいから", "読みやすさ", "祖母の希望", "春に生まれたから"];
const SELF = ["0", "7", "10", "5", "8", "6", "7", "9", "3", "10", "8", "7"];

const HEADERS = ["タイムスタンプ", "メールアドレス", "スコア", "氏名", "学籍番号", "今日の授業の理解度", "難しかったところ（いくつでも）",
  "実験の結果は教科書の値と比べてどうでしたか。", "聞こえた最も高い周波数（Hz）", "質問・感想", "一言",
  "音の印象 [明るさ]", "音の印象 [大きさ]", "音の印象 [なめらかさ]", "聞こえた音 [低音]", "聞こえた音 [高音]", "名前の由来は？", "自己評価（0〜10）"];
const COLUMNS = [STAMPS, EMAILS, SCORES, NAMES, IDS, UNDERSTAND, HARD, RESULT, HIGHEST, COMMENTS, ONE_WORD, BRIGHT, LOUD, SMOOTH, LOW, HIGH, ORIGIN, SELF];

/** CSV as Google Forms writes it: quotes only where needed, CRLF between rows. */
function toCsv(rows) {
  const field = v => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map(r => r.map(field).join(",")).join("\r\n") + "\r\n";
}
const SAMPLE = toCsv([HEADERS, ...NAMES.map((_, i) => COLUMNS.map(c => c[i]))]);

// ---------------------------------------------------------------- reading bytes

test("decodeCsvBytes: UTF-8 with and without a byte order mark, and Shift_JIS", () => {
  const text = "q,a\nはい,いいえ\n";
  assert.deepEqual(decodeCsvBytes(cat([0xef, 0xbb, 0xbf], utf8(text))), { text, encoding: "utf-8-bom" });
  assert.deepEqual(decodeCsvBytes(utf8(text)), { text, encoding: "utf-8" });
  // 「はい」 in Shift_JIS is 82 CD 82 A2: not valid UTF-8, so it is read as Shift_JIS
  const sjis = new Uint8Array([0x71, 0x0d, 0x0a, 0x82, 0xcd, 0x82, 0xa2, 0x0d, 0x0a]);
  assert.deepEqual(decodeCsvBytes(sjis), { text: "q\r\nはい\r\n", encoding: "shift_jis" });
  assert.deepEqual(parseCsv(decodeCsvBytes(sjis).text), [["q"], ["はい"]]);
  // an ArrayBuffer is fine too; plain ASCII is UTF-8
  assert.deepEqual(decodeCsvBytes(utf8("a,b").buffer), { text: "a,b", encoding: "utf-8" });
  assert.deepEqual(decodeCsvBytes(new Uint8Array(0)), { text: "", encoding: "utf-8" });
});

test("readCsvFile: a File gives its text, encoding and name; very large files are refused", async () => {
  const file = new File([cat([0xef, 0xbb, 0xbf], utf8("q\nはい\n"))], "第1回（回答）.csv", { type: "text/csv" });
  assert.deepEqual(await readCsvFile(file), { text: "q\nはい\n", encoding: "utf-8-bom", name: "第1回（回答）.csv" });
  const huge = { size: CSV_MAX + 1, name: "big.csv", arrayBuffer: async () => new ArrayBuffer(0) };
  await assert.rejects(readCsvFile(huge), e => e.code === "too_big");
});

// ---------------------------------------------------------------- parsing

test("parseCsv: quotes, doubled quotes, commas and line breaks inside quotes", () => {
  assert.deepEqual(parseCsv('a,b,c\r\n1,"x, y","he said ""hi"""\r\n'), [["a", "b", "c"], ["1", "x, y", 'he said "hi"']]);
  assert.deepEqual(parseCsv('q\n"line 1\nline 2"\n"crlf\r\ninside"\n'), [["q"], ["line 1\nline 2"], ["crlf\r\ninside"]]);
  assert.deepEqual(parseCsv('"",x\n,,\n'), [["", "x"], ["", "", ""]]);
  // a quote inside an unquoted field, and text after a closing quote, stay as they are
  assert.deepEqual(parseCsv('ab"c,"d"e\n'), [['ab"c', "de"]]);
});

test("parseCsv: CRLF, LF and CR; one trailing line break makes no row; ragged rows; byte order mark", () => {
  assert.deepEqual(parseCsv("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseCsv("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseCsv("a\rb\r"), [["a"], ["b"]]);
  assert.deepEqual(parseCsv("a,b\n\n"), [["a", "b"], [""]]);
  assert.deepEqual(parseCsv("a,b,c\n1\n1,2,3,4\n"), [["a", "b", "c"], ["1"], ["1", "2", "3", "4"]]);
  assert.deepEqual(parseCsv(BOM + "a,b\n"), [["a", "b"]]);
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv(null), []);
  // the realistic sample: 13 rows of 18 fields, line breaks kept inside answers
  const t = parseCsv(SAMPLE);
  assert.equal(t.length, 13);
  assert.ok(t.every(r => r.length === 18));
  assert.equal(t[1][9], COMMENTS[0]);
  assert.equal(t[1][6], "用語, グラフの読み方");
});

// ---------------------------------------------------------------- columns left out by default

test("isMetaHeader: time stamp, score, e-mail, student number and name; questions are not caught", () => {
  const kinds = {
    time: ["タイムスタンプ", "Timestamp", "timestamp"],
    score: ["スコア", "Score", "合計点", "Total score"],
    email: ["メールアドレス", "Email Address", "Email", "E-mail", "Ｅメール", "メールアドレス *", "メールアドレスを入力してください", "Email (optional)"],
    id: ["学籍番号", "学生番号", "Student ID", "ID", "ＩＤ", "学籍番号（7桁）", "学籍番号を入力してください", "student number:", "ユーザー名", "Username"],
    name: ["氏名", "名前", "お名前", "Name", "Full name", "Your name", "氏名（フルネーム）", "お名前をご記入ください", "Name (in English)", "名前：", "あなたの名前"],
  };
  for (const [kind, list] of Object.entries(kinds)) {
    for (const h of list) assert.deepEqual(isMetaHeader(h), { meta: true, kind }, h);
  }
  for (const h of ["名前の由来は？", "名前をつけるとしたら？", "この音に名前をつけてください", "Name of the instrument",
    "Names of the tones", "メールアドレスの形式は？", "学籍番号の末尾は奇数ですか", "スコアの読み方", "IDの意味", "今日の理解度", "", null]) {
    assert.deepEqual(isMetaHeader(h), { meta: false, kind: null }, String(h));
  }
  // every listed header is caught
  for (const [kind, list] of Object.entries(META_HEADERS)) for (const h of list) assert.equal(isMetaHeader(h).kind, kind, h);
});

// ---------------------------------------------------------------- inferring the types

test("inferColumns: each type on a Google-Forms-like sample", () => {
  const { columns, rows } = inferColumns(parseCsv(SAMPLE));
  assert.equal(rows, 12);
  assert.deepEqual(columns.map(c => [c.index, c.meta ? "meta:" + c.metaKind : c.type]), [
    [0, "meta:time"], [1, "meta:email"], [2, "meta:score"], [3, "meta:name"], [4, "meta:id"],
    [5, "scale"], [6, "checkbox"], [7, "radio"], [8, "short"], [9, "paragraph"], [10, "short"],
    [11, "grid"], [14, "checkgrid"], [16, "short"], [17, "scale"],
  ]);
  const scale = byHeader(columns, "今日の授業の理解度");
  assert.equal(scale.lo, 1);
  assert.equal(scale.hi, 5);
  assert.equal(scale.answered, 12);
  const self = byHeader(columns, "自己評価（0〜10）");
  assert.deepEqual([self.lo, self.hi], [0, 10]);
  // check boxes: ", "-joined answers; the pieces used twice or more are the options (first-appearance order)
  const box = byHeader(columns, "難しかったところ（いくつでも）");
  assert.deepEqual(box.options, ["用語", "グラフの読み方", "実験の手順"]);
  assert.equal(box.answered, 11);
  assert.equal(box.other, true);
  assert.equal(box.rare, 1);
  // one choice: repeated values; the one used once is left out (perhaps an "Other" text)
  const radio = byHeader(columns, "実験の結果は教科書の値と比べてどうでしたか。");
  assert.deepEqual(radio.options, ["ほぼ同じ", "大きかった", "小さかった"]);
  assert.equal(radio.other, true);
  assert.equal(radio.distinct, 4);
  // a grid: three columns "音の印象 [row]" → one question
  const grid = byHeader(columns, "音の印象");
  assert.equal(grid.gridBase, "音の印象");
  assert.deepEqual(grid.gridRows, ["明るさ", "大きさ", "なめらかさ"]);
  assert.deepEqual(grid.indexes, [11, 12, 13]);
  assert.deepEqual(grid.options, ["そう思う", "どちらでもない", "そう思わない"]);
  const cg = byHeader(columns, "聞こえた音");
  assert.equal(cg.type, "checkgrid");
  assert.deepEqual(cg.gridRows, ["低音", "高音"]);
  assert.deepEqual(cg.options, ["左耳", "右耳"]);
  // meta columns are not even counted, and are not used by default
  for (const c of columns.filter(x => x.meta)) {
    assert.equal(c.answered, 0);
    assert.equal(c.use, false);
    assert.equal(c.options, undefined);
  }
  assert.ok(columns.filter(x => !x.meta).every(c => c.use === true));
});

test("inferColumns: smaller rules (numbers, 0–10, unique values, long answers, numeric options in order)", () => {
  const col = values => inferColumns([["q"], ...values.map(v => [v])]).columns[0];
  assert.equal(col(["1", "2", "1", "2"]).type, "scale");
  assert.equal(col(["1", "1", "0", "1"]).type, "short");                // a largest value of 1 is no scale: numbers
  assert.equal(col(["1", "1", "0", "1"]).options, undefined);
  assert.equal(col(["18", "19", "20", "19"]).type, "short");             // numbers beyond 10: a short answer
  assert.equal(col(["0.5", "1.5", "0.5"]).type, "short");
  // one value most people wrote, next to unique ones, is a written answer
  assert.equal(col(["特になし", "特になし", "特になし", "音が大きかった", "眠かった"]).type, "short");
  // unique values never become options
  const uniq = col(["A01", "A02", "A03", "A04"]);
  assert.equal(uniq.type, "short");
  assert.equal(uniq.options, undefined);
  // long answers → paragraph
  assert.equal(col(["あ".repeat(50), "い".repeat(45)]).type, "paragraph");
  assert.equal(col(["短い", "答え"]).type, "short");
  // option labels that are numbers come in numerical order
  assert.deepEqual(col(["12回", "8回", "12回", "8回"]).options, ["12回", "8回"]);
  assert.deepEqual(inferColumns([["g [a]", "g [b]"], ["3", "1"], ["1", "2"], ["2", "3"], ["3", "1"]]).columns[0].options, ["1", "2", "3"]);
  // no answers at all
  const empty = inferColumns([["q", "g [a]", "g [b]"], ["", "", ""]]);
  assert.equal(empty.rows, 0);
  assert.deepEqual(empty.columns.map(c => c.type), ["short", "grid"]);
  // a single bracketed column is an ordinary question; columns with neither header nor answers are left out
  const one = inferColumns([["周波数 [Hz]", ""], ["はい", ""], ["はい", ""]]);
  assert.deepEqual(one.columns.map(c => [c.header, c.type]), [["周波数 [Hz]", "radio"]]);
  // ragged rows: cells beyond the headers are ignored, missing cells are empty
  const rag = inferColumns([["a", "b"], ["x", "y", "z", "w"], ["x"], ["y", "y"]]);
  assert.deepEqual(rag.columns.map(c => [c.header, c.answered]), [["a", 3], ["b", 2]]);
  assert.deepEqual(inferColumns([]), { columns: [], rows: 0 });
});

// ---------------------------------------------------------------- privacy

test("privacy: no answer of a written question, no cell of an excluded column and no value used once leaves the module", () => {
  const table = parseCsv(SAMPLE);
  const inferred = inferColumns(table);
  const items = columnsToItems(inferred.columns);
  const all = JSON.stringify(inferred) + JSON.stringify(items) + JSON.stringify(csvToTemplate(table, { name: "第1回" }));
  const secret = [
    ...NAMES, ...EMAILS, ...IDS, ...STAMPS, ...SCORES,           // excluded columns
    ...COMMENTS.filter(Boolean).flatMap(s => s.split("\n")), ...ONE_WORD, ...ORIGIN, ...HIGHEST,   // written answers
    "機材の都合で測れなかった", "数式が多かった",                       // values used once in choice columns
  ];
  for (const s of secret) assert.ok(!all.includes(s), `found "${s}"`);
  // the result holds no rows
  assert.ok(!("data" in inferred) && Object.keys(inferred).sort().join() === "columns,rows");
});

// ---------------------------------------------------------------- columns → questions

test("columnsToItems: the shapes of form.js, ready for cleanForm", () => {
  const taken = new Set(["abcde"]);
  const { columns } = inferColumns(parseCsv(SAMPLE));
  const items = columnsToItems(columns, { lang: "ja", taken });
  assert.equal(items.length, 10);                                   // 15 columns − 5 excluded
  const form = cleanForm({ title: "x", items });
  assert.equal(form.items.length, 10);
  assert.deepEqual(items.map(q => [q.type, q.vis, q.required]), [
    ["scale", "live", false], ["checkbox", "live", false], ["radio", "live", false], ["short", "teacher", false],
    ["paragraph", "teacher", false], ["short", "teacher", false], ["grid", "live", false], ["checkgrid", "live", false],
    ["short", "teacher", false], ["scale", "live", false],
  ]);
  assert.ok(items.every(q => !taken.has(q.id)));
  assert.equal(new Set(items.map(q => q.id)).size, items.length);
  const radio = items[2];
  assert.equal(radio.title, "実験の結果は教科書の値と比べてどうでしたか。");
  assert.deepEqual(radio.options.map(o => o.label), ["ほぼ同じ", "大きかった", "小さかった"]);
  assert.equal(radio.other, true);
  assert.equal(new Set(radio.options.map(o => o.id)).size, 3);
  const grid = items[6];
  assert.equal(grid.title, "音の印象");
  assert.deepEqual(grid.rows.map(o => o.label), ["明るさ", "大きさ", "なめらかさ"]);
  assert.deepEqual(grid.cols.map(o => o.label), ["そう思う", "どちらでもない", "そう思わない"]);
  assert.deepEqual([items[0].lo, items[0].hi, items[9].lo, items[9].hi], [1, 5, 0, 10]);
  // what cleanForm keeps is what was made (nothing dropped or changed)
  assert.deepEqual(form.items, items);
});

test("columnsToItems: titles without Google's asterisk; edits in the preview are respected", () => {
  const { columns } = inferColumns([["今日の理解度 *", "氏名", "感想 ", "一言"], ["4", "山田", "よかった", "はい"], ["5", "佐藤", "眠い", "はい"]]);
  assert.equal(columns[0].title, "今日の理解度");
  const edited = columns.map(c => ({ ...c }));
  assert.equal(edited[1].use, false);                        // the name column is left out by default …
  edited[1].use = true;                                      // … unless the teacher keeps it: its title only
  edited[2].use = false;                                     // leave this one out
  edited[3].type = "dropdown";
  edited[3].options = ["はい", "いいえ", "はい", " "];        // repeated and empty labels are dropped
  edited[0].type = "rating";
  edited[0].hi = 7;
  const items = columnsToItems(edited, { lang: "en" });
  assert.deepEqual(items.map(q => [q.type, q.title]), [["rating", "今日の理解度"], ["short", "氏名"], ["dropdown", "一言"]]);
  assert.equal(items[0].hi, 7);
  assert.deepEqual(items[2].options.map(o => o.label), ["はい", "いいえ"]);
  assert.doesNotThrow(() => cleanForm({ title: "x", items }));
  // a column changed to a choice without options, or to a grid, gets the editor's placeholders
  const bare = columnsToItems([{ index: 4, header: "", type: "checkbox" }, { index: 5, header: "g", type: "checkgrid" }], { lang: "ja" });
  assert.equal(bare[0].title, "列 5");
  assert.deepEqual(bare[0].options.map(o => o.label), ["選択肢 1"]);
  assert.deepEqual(bare[1].rows.map(o => o.label), ["行 1", "行 2"]);
  assert.doesNotThrow(() => cleanForm({ title: "x", items: bare }));
  // at most LIMITS.items questions
  const many = Array.from({ length: LIMITS.items + 10 }, (_, i) => ({ index: i, header: `Q${i}`, type: "short" }));
  assert.equal(columnsToItems(many).length, LIMITS.items);
  assert.deepEqual(columnsToItems(null), []);
});

test("csvToTemplate and nameFromFile", () => {
  const t = csvToTemplate(parseCsv(SAMPLE), { name: "第1回 リアペ", lang: "ja" });
  assert.equal(t.name, "第1回 リアペ");
  assert.equal(t.form.title, "第1回 リアペ");
  assert.equal(t.form.quiz.on, false);
  assert.doesNotThrow(() => cleanForm(t.form));
  assert.equal(nameFromFile("第1回 リアペ（回答） - フォームの回答 1.csv"), "第1回 リアペ");
  assert.equal(nameFromFile("Lecture 1 (Responses) - Form Responses 1.csv"), "Lecture 1");
  assert.equal(nameFromFile("C:\\Users\\me\\Downloads\\第2回（回答）.CSV"), "第2回");
  assert.equal(nameFromFile("results.csv"), "results");
  assert.equal(NAME_MAX, SETS_NAME_MAX);                     // the same limit as survey/sets.js
});

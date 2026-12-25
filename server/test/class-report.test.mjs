// Tests of the results in words and as one picture (js/class-report.js, js/report.js, the summary() of each experiment's
// spec.js): every experiment that collects results, in Japanese and English, for a class, for a few people and for one.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, existsSync } from "node:fs";
import { summarize, topRows } from "../../js/stats.js";
import { chartSvg, matrixOf, matrixSvg } from "../../js/charts.js";
import { widthOf, linesOf } from "../../js/svg-text.js";
import { classTable, chartNotes, classWords, classReport } from "../../js/class-report.js";
import { reportSvg, daysText, fileName } from "../../js/report.js";
import { plain } from "../../js/wrap-ja.js";
import { wordsOf, ODD } from "./words.mjs";

const FOLDER = new URL("../../experiments/", import.meta.url);
const IDS = readdirSync(FOLDER).filter(id => existsSync(new URL(id + "/spec.js", FOLDER)));
const specOf = async id => (await import(`../../experiments/${id}/spec.js`)).default;
/** The same made-up people every time (js/share.js makes sample results in the same way). */
function dice(seed) {
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  return { chance: p => rnd() < p, normal: (m, sd) => m + sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) };
}
const people = (spec, n, seed = 3) => { const r = dice(seed); return Array.from({ length: n }, () => spec.parse(spec.sample(r))).filter(Boolean); };
const textOf = svg => [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, " ")).join("\n");
/** Every tag that opens is closed, and nothing stands where an attribute has no end. */
function wellFormed(svg) {
  const open = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (m[1]) assert.equal(open.pop(), m[2]); else if (!m[4]) open.push(m[2]);
  }
  assert.deepEqual(open, []);
  const rest = svg.replace(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g, "");
  assert.ok(!/[<>]/.test(rest), "no loose < or >: " + (rest.match(/.{0,30}[<>].{0,30}/) || [""])[0]);
}

test("every experiment: its result in sentences, its table and its picture, in both languages", async () => {
  assert.ok(IDS.length >= 11);
  for (const id of IDS) {
    const spec = await specOf(id);
    assert.equal(typeof spec.summary, "function", `${id} says something about its results`);
    for (const lang of ["ja", "en"]) {
      const t = await wordsOf(lang, { exp: id });
      for (const n of [1, 2, 24]) {
        const recs = people(spec, n), st = summarize(recs, spec, t), at = `${id} ${lang} ${n}`;
        const words = classWords(st, spec, t).map(plain), table = classTable(st, spec, t), notes = chartNotes(spec, n, t);
        for (const s of [...words, ...notes, ...table.head, ...table.rows.flat().map(c => (typeof c === "object" ? `${c.text} ${c.note}` : c))]) {
          assert.equal(typeof s, "string", at);
          assert.ok(!ODD.test(s), `${at}: ${s}`);
        }
        for (const s of words) assert.match(s, lang === "ja" ? /。$/ : /\.$/, `${at}: a whole sentence: ${s}`);
        if (n === 24) assert.ok(words.length, `${at}: a class gives sentences`);
        assert.ok(table.rows.length && table.rows.every(r => r.length === table.head.length), `${at}: every row fits the head`);
        const svg = classReport(recs, spec, t, { eyebrow: "第12回 <聴覚> & 心理学", title: t(`exp.${id}.title`), sub: ["2026年12月25日", ""], more: [] });
        assert.match(svg, /^<svg viewBox="0 0 [\d.]+ [\d.]+" width="\d+" height="\d+"/);
        assert.ok(!ODD.test(svg), `${at}: ${(svg.match(new RegExp(`.{0,40}(?:${ODD.source}).{0,40}`)) || [""])[0]}`);
        wellFormed(svg);
        assert.ok(svg.includes("第12回 &lt;聴覚&gt; &amp; 心理学"), "what a teacher typed is text");
        const all = textOf(svg).replace(/\s/g, "");
        for (const s of words) assert.ok(all.includes(s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/\s/g, "")), `${at}: the picture has the sentence`);
      }
    }
  }
});

test("the teacher's own words take the place of the automatic ones in the picture", async () => {
  const spec = await specOf("srm"), t = await wordsOf("ja", { exp: "srm" }), recs = people(spec, 12);
  const svg = classReport(recs, spec, t, { title: "SRM", summary: ["雑音を離すと聞き取りやすくなりました。", "差は約4dBです。"], more: ["読み取れない結果が1件ありました。"] });
  const all = textOf(svg).replace(/\s/g, "");
  assert.ok(all.includes("雑音を離すと聞き取りやすくなりました。") && all.includes("差は約4dBです。") && all.includes("読み取れない結果が1件ありました。"));
  for (const s of classWords(summarize(recs, spec, t), spec, t)) assert.ok(!all.includes(plain(s).replace(/\s/g, "")));
  assert.ok(all.indexOf("結果の説明") < all.indexOf("グラフの見方"));
});

test("which rows are the largest: ties are named, a tie of all or of many says nothing", () => {
  const rows = (...v) => v.map((x, i) => ({ v: x, id: i })), ids = list => list.map(r => r.id);
  assert.deepEqual(ids(topRows(rows(1, 5, 3))), [1]);
  assert.deepEqual(ids(topRows(rows(5, 5, 3))), [0, 1]);
  assert.deepEqual(ids(topRows(rows(5, 5, 5))), []);
  assert.deepEqual(ids(topRows(rows(5, 5, 5, 5, 1))), []);
  assert.deepEqual(ids(topRows(rows(1, 5, 1), r => r.v, -1)), [0, 2]);
  assert.deepEqual(ids(topRows([])), []);
});

test("charts: the legend stays inside the picture and its items do not run into each other", async () => {
  for (const id of IDS) {
    const spec = await specOf(id);
    if (spec.chart.type === "grid") continue;
    for (const lang of ["ja", "en"]) {
      const t = await wordsOf(lang, { exp: id }), recs = people(spec, 12), st = summarize(recs, spec, t);
      for (const width of [327, 700]) {
        const svgs = [chartSvg(recs, st, spec, { width, t })];
        if (spec.chart.matrix) svgs.push(matrixSvg(matrixOf(recs, spec), spec, { width, t }));
        for (const svg of svgs) {
          const [, W, H] = svg.match(/^<svg viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number), rows = new Map();
          // Labels that start at their x (the legend and the note under it)
          for (const m of svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="11" fill="[^"]+">([^<]*)<\/text>/g)) {
            const x = Number(m[1]), y = Number(m[2]), end = x + widthOf(plain(m[3]), 11);
            assert.ok(end <= W + 1 && y <= H, `${id} ${lang} ${width}: "${m[3]}" ends at ${end.toFixed(0)} of ${W}`);
            rows.set(y, [...(rows.get(y) || []), { x, end, s: m[3] }]);
          }
          for (const list of rows.values()) list.sort((a, b) => a.x - b.x).forEach((q, i) => assert.ok(!i || q.x >= list[i - 1].end + 4, `${id} ${lang} ${width}: "${q.s}" stands apart from "${(list[i - 1] || {}).s}"`));
        }
      }
    }
  }
});

test("lines in a picture: no word is cut, a number keeps its unit, marks do not begin a line", () => {
  const lines = linesOf("最も高いのは「大」、最も低いのは「小」で、差は 22.9 ポイントです。平均は 95.8% でした。", 200, 17, 99);
  assert.ok(lines.length > 2);
  assert.equal(lines.join("").replace(/\s/g, ""), "最も高いのは「大」、最も低いのは「小」で、差は22.9ポイントです。平均は95.8%でした。");
  for (const l of lines) {
    assert.ok(widthOf(l, 17) <= 210, l);
    assert.ok(!/^[、。）」%]/.test(l) && !/[（「]$/.test(l) && !/\d\s*$/.test(l), l);
  }
  assert.equal(linesOf("one two three four five six seven", 60, 12, 2).length, 2, "at most so many lines");
});

test("the day of the results, and names of files", () => {
  const at = (y, m, d) => new Date(y, m - 1, d, 13, 0).getTime();
  assert.equal(daysText([], "ja"), "");
  assert.equal(daysText([at(2026, 12, 25), at(2026, 12, 25)], "ja"), "2026年12月25日");
  assert.equal(daysText([at(2026, 12, 25), at(2026, 12, 18)], "ja"), "2026年12月18日〜25日");
  assert.equal(daysText([at(2026, 11, 27), at(2026, 12, 4)], "ja"), "2026年11月27日〜12月4日");
  assert.equal(daysText([at(2026, 12, 25), at(2027, 1, 8)], "ja"), "2026年12月25日〜2027年1月8日");
  assert.equal(daysText([at(2026, 12, 25)], "en"), "25 December 2026");
  assert.equal(daysText([at(2026, 12, 18), at(2026, 12, 25)], "en"), "18 December 2026 – 25 December 2026");

  assert.equal(fileName(["第12回 聴覚心理学", "音程のずれ別の正答率", "結果のまとめ", "20261225"], "png"), "第12回聴覚心理学_音程のずれ別の正答率_結果のまとめ_20261225.png");
  assert.equal(fileName(["Year 1 A", "", null, "Mean by size"], "csv"), "Year-1-A_Mean-by-size.csv");
  assert.equal(fileName(["../a:b*c?", "<x>|\"y\""], "png"), "abc_xy.png");
  assert.equal(fileName(["", "///"], "png"), "result.png");
  assert.ok(fileName(["あ".repeat(200)], "png").length < 70);
});

test("several charts in one picture, each with its own words under it", () => {
  const chart = (w, h, s) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><text x="4" y="20">${s}</text></svg>`;
  const svg = reportSvg({ title: "ふりかえり", charts: [{ svg: chart(720, 300, "図A"), text: ["平均は 2.70 です。", "上がった人は6人です。"] }, { title: "2つ目", svg: chart(720, 200, "図B"), text: ["<b>50%</b> です。"] }, { svg: chart(720, 200, "図C") }] });
  wellFormed(svg);
  const at = s => { const i = svg.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at("図A") < at("平均は 2.70 です。") && at("平均は 2.70 です。") < at("上がった人は6人です。") && at("上がった人は6人です。") < at("図B") && at("図B") < at("&lt;b&gt;50%&lt;/b&gt; です。") && at("です。</text>") < at("図C"));
  const tall = s => Number(s.match(/^<svg viewBox="0 0 [\d.]+ ([\d.]+)"/)[1]);
  assert.ok(tall(svg) > tall(reportSvg({ title: "ふりかえり", charts: [{ svg: chart(720, 300, "図A") }, { title: "2つ目", svg: chart(720, 200, "図B") }, { svg: chart(720, 200, "図C") }] })) + 70, "the words take their own room");
});

test("a picture is only as wide as its table and chart need, and never too wide", () => {
  const svg = reportSvg({ title: "表だけ", table: { head: ["条件", "A"], rows: [["大", { text: "95.8%", note: "SD 9.7" }]] }, summary: ["1行目\n2行目"], heads: { summary: "結果の説明" } });
  assert.match(svg, /^<svg viewBox="0 0 856 /);
  wellFormed(svg);
  assert.ok(textOf(svg).includes("2行目"));
  const wide = reportSvg({ title: "広い表", table: { head: ["条件", ...Array.from({ length: 14 }, (_, i) => "水準" + i)], rows: [["大", ...Array.from({ length: 14 }, () => ({ text: "100.0%", note: "SD 12.3" }))]] } });
  assert.match(wide, /^<svg viewBox="0 0 1196 /);
});

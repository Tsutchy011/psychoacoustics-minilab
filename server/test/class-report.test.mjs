// Tests of the results in words and as one picture (js/class-report.js, js/report.js, the summary() of each experiment's
// spec.js): every experiment that collects results, in Japanese and English, for a class, for a few people and for one.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, existsSync } from "node:fs";
import { summarize, topRows } from "../../js/stats.js";
import { chartSvg, matrixOf, matrixSvg } from "../../js/charts.js";
import { widthOf, linesOf } from "../../js/svg-text.js";
import { classTable, chartNotes, classWords, classPicture, classReport, readClass } from "../../js/class-report.js";
import { reportSvg, chartRoom, daysText, fileName } from "../../js/report.js";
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

// ---------------------------------------------------------------- many charts on one sheet: one or two columns

const box = (w, h, s) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img"><rect width="${w}" height="${h}" fill="#FFFFFF"/><text x="4" y="20">${s}</text></svg>`;
/** The charts on a sheet: { x, y, w, h } in their order; and where a line of text stands: { x, y }. */
const chartsAt = svg => [...svg.matchAll(/<svg x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => m.slice(1, 5).map(Number)).map(([x, y, w, h]) => ({ x, y, w, h }));
const lineAt = (svg, s) => { const m = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].find(x => x[3] === s); assert.ok(m, s); return { x: Number(m[1]), y: Number(m[2]) }; };
const sizeOf = svg => svg.match(/^<svg viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number);

test("two columns: what stands side by side is aligned, a heading and a wide chart take the whole width", () => {
  const w = chartRoom(2), c = (i, h, more = {}) => ({ title: `問${i}`, svg: box(w, h, "図" + i), ...more });
  const svg = reportSvg({ cols: 2, eyebrow: "第11回", title: "環境音クイズ", sub: ["2026年12月25日"], notes: ["色のついた棒が正解です。"], foot: "MiniLab", charts: [
    c(1, 60, { head: "①（そのままの音）", played: ["水を注ぐ音"], text: ["24人中23人が正解"] }), c(2, 120, { played: ["缶を開ける音"], text: ["24人中21人が正解"] }),
    c(3, 60, { text: ["24人中24人が正解"] }), c(4, 100, { head: "②（雑音駆動音声）" }), { title: "広い図", svg: box(660, 200, "図5"), wide: true }, c(6, 80), c(7, 80),
  ] });
  wellFormed(svg);
  assert.equal(sizeOf(svg)[0], 728);
  const at = chartsAt(svg), [a, b, third, fourth, wide, f6, f7] = at;
  assert.equal(at.length, 7);
  assert.deepEqual([a.x, b.x, a.w, b.w, a.h, b.h], [34, 34 + w + 28, w, w, 60, 120], "each chart keeps its size");
  assert.equal(a.y, b.y);
  for (const [l, r] of [["問1", "問2"], ["水を注ぐ音", "缶を開ける音"], ["24人中23人が正解", "24人中21人が正解"], ["問6", "問7"]]) assert.equal(lineAt(svg, l).y, lineAt(svg, r).y, `${l} and ${r} on one line`);
  assert.ok(lineAt(svg, "水を注ぐ音").y > b.y + b.h, "under the taller of the two charts");
  assert.ok(lineAt(svg, "24人中23人が正解").y > lineAt(svg, "水を注ぐ音").y);
  assert.ok(lineAt(svg, "①（そのままの音）").y < lineAt(svg, "問1").y && lineAt(svg, "②（雑音駆動音声）").y < lineAt(svg, "問4").y);
  assert.deepEqual([third.x, fourth.x], [34, 34], "after a heading, a new row");
  assert.ok(fourth.y > third.y + third.h);
  assert.deepEqual([wide.x, wide.w], [34, 660]);
  assert.ok(wide.y > fourth.y + fourth.h && f6.y > wide.y + wide.h && f6.y === f7.y && f7.x > f6.x);
  assert.equal((svg.match(/<ellipse/g) || []).length, 2, "a ♪ before each sound");
  // Nothing runs over what comes next, or off the sheet
  const below = at.map(r => r.y + r.h), H = sizeOf(svg)[1];
  assert.ok(Math.max(...below) < lineAt(svg, "色のついた棒が正解です。").y && lineAt(svg, "MiniLab").y < H);
});

test("one column: a sheet that a phone shows without zooming, everything one under the other", () => {
  const charts = [1, 2, 3, 4, 5].map(i => ({ title: `問${i}`, svg: box(444, 90, "図" + i), played: [`音${i}`], text: [`文${i}`], wide: i === 3 }));
  const one = reportSvg({ cols: 1, title: "環境音クイズ", charts }), at = chartsAt(one);
  wellFormed(one);
  assert.equal(sizeOf(one)[0], 500);
  assert.ok(at.every(r => r.x === 28 && r.w === 444));
  for (let i = 1; i < 6; i++) {
    const ys = [lineAt(one, `問${i}`).y, at[i - 1].y + at[i - 1].h, lineAt(one, `音${i}`).y, lineAt(one, `文${i}`).y, i < 5 ? lineAt(one, `問${i + 1}`).y - 16 : 1e9];
    assert.deepEqual([...ys].sort((a, b) => a - b), ys, `問${i} stands in its place`);
  }
  const two = reportSvg({ cols: 2, title: "環境音クイズ", charts: charts.map(c => ({ ...c, wide: false, svg: box(316, 90, "図") })) });
  assert.ok(sizeOf(two)[1] < sizeOf(one)[1] * 0.75, "two columns are lower");
});

test("a table under each chart: its own numbers, none of them cut, however many columns there are", () => {
  const small = { head: ["回答", "割合", "人数"], rows: [["水を注ぐ", "95.8%", "23"], ["わからない", "4.2%", "1"]] }, long = { head: ["項目", ...Array.from({ length: 9 }, (_, i) => "選択肢" + i), "人数"], rows: [["雑音なし・途切れあり", ...Array.from({ length: 9 }, (_, i) => ({ text: `${i}1.8%`, note: "12" })), "24"]] };
  const svg = reportSvg({ cols: 2, title: "表", charts: [{ svg: box(316, 80, "a"), table: small }, { svg: box(316, 120, "b"), table: small }, { svg: box(660, 80, "c"), table: long, wide: true }] });
  wellFormed(svg);
  const all = textOf(svg);
  for (let i = 0; i < 9; i++) assert.ok(all.includes(`${i}1.8%`), `${i}1.8% is there`);
  assert.equal((all.match(/95\.8%/g) || []).length, 2);
  const groups = [...svg.matchAll(/<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)"><rect x="0" y="0.0" width="([\d.]+)"/g)].map(m => m.slice(1).map(Number));
  assert.equal(groups.length, 3);
  assert.equal(groups[0][1], groups[1][1], "side by side at one height");
  assert.deepEqual([groups[0][2], groups[0][3]], [1, 316]);
  assert.ok(groups[2][2] < 1 && Math.abs(groups[2][2] * groups[2][3] - 660) < 1, "a wide one is made smaller as a whole");
});

test("what teachers wrote is only text on a sheet, and an empty part takes no room", () => {
  const bad = '<img src=x onerror="alert(1)">&', svg = reportSvg({ cols: 2, title: bad, eyebrow: bad, sub: [bad], notes: [bad], foot: bad, charts: [{ head: bad, title: bad, sub: [bad], svg: box(316, 60, "a"), played: [bad], text: [bad], table: { head: [bad, bad], rows: [[bad, { text: bad, note: bad }]] } }] });
  wellFormed(svg);
  assert.ok(!svg.includes("<img") && svg.includes("&lt;img"));
  const bare = reportSvg({ cols: 1, title: "T", charts: [{ svg: box(444, 100, "a") }] }), empty = reportSvg({ cols: 1, title: "T", sub: ["", null], charts: [{ head: "", title: "", sub: [], svg: box(444, 100, "a"), played: [""], text: [], table: { head: [], rows: [] } }], notes: [""], foot: "" });
  assert.equal(empty, bare);
});

test("what was played also stands in the large picture of one figure, between the chart and the words", () => {
  const svg = reportSvg({ title: "1番", charts: [{ svg: box(720, 200, "図"), played: ["水を注ぐ音", "コップに<b>入れる</b>"] }], summary: ["23人が正解しました。"], heads: { summary: "結果の説明" } });
  wellFormed(svg);
  const [c] = chartsAt(svg), at = ["水を注ぐ音", "コップに&lt;b&gt;入れる&lt;/b&gt;", "結果の説明", "23人が正解しました。"].map(s => lineAt(svg, s).y);
  assert.ok(c.y + c.h < at[0]);
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.equal((svg.match(/<ellipse/g) || []).length, 2);
});

test("the picture of a handout is the same wherever it is saved: from its results as the server gives them", async () => {
  const spec = await specOf("srm"), t = await wordsOf("ja", { exp: "srm" }), r = dice(3), title = t("exp.srm.title");
  const items = Array.from({ length: 14 }, (_, i) => ({ device: "d" + i, value: spec.sample(r), updated_at: Date.UTC(2026, 11, 25, 5, i), omit: i === 2 ? 1 : 0 }));
  items[5] = { ...items[5], value: "an earlier version" };
  const { recs, times, unread } = readClass(items, spec);
  assert.deepEqual([recs.length, times.length, unread], [12, 13, 1], "without the one taken out by the teacher; one cannot be read");
  const give = { exp: "srm", lang: "ja", cls: "第9回 聴覚心理学", times, unread, day: "20261225" }, { svg, name } = classPicture(recs, spec, t, give);
  wellFormed(svg);
  assert.equal(name, `第9回聴覚心理学_${title}_結果のまとめ_20261225.png`);
  assert.equal(svg, classReport(recs, spec, t, { eyebrow: "第9回 聴覚心理学", title, sub: [`2026年12月25日　${plain(t("rep.people", { n: 12 }))}`], more: [t("share.unread", { n: 1 })] }));
  // What the teacher wrote stands in place of the sentences; without a class, the word for results
  const own = classPicture(recs, spec, t, { ...give, cls: "", summary: ["空間的に離すと聴き取りやすくなりました。"] });
  assert.ok(textOf(own.svg).replace(/\s/g, "").includes("空間的に離すと聴き取りやすくなりました。"));
  assert.ok(textOf(own.svg).includes(plain(t("share.results"))) && !own.name.startsWith("_"));
  const en = await wordsOf("en", { exp: "srm" });
  assert.match(textOf(classPicture(recs, spec, en, { ...give, lang: "en" }).svg).replace(/\s+/g, " "), / · 12 participants/);
});

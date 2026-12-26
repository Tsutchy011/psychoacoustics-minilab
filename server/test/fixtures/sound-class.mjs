// A made-up class for the tests of what is handed out after it (figure.test.mjs, section-report.test.mjs, stimulus.test.mjs):
// a survey answered while sounds are played, in three parts, the last one with eight questions that have the same choices,
// under two headings; and the answers of 24 people, with how many gave each of them written below.
import { cleanForm } from "../../../js/survey/form.js";
import { combineTemplates } from "../../../survey/combine.js";

export const NAMES = ["足音", "ガラスが割れる", "教会の鐘", "缶を開ける", "時計", "鳥のさえずり", "ニワトリ", "水を注ぐ", "わからない"];
const opts = l => l.map((label, i) => ({ id: "o" + i, label }));
const drop = (id, title, stimulus) => ({ id, type: "dropdown", title, required: true, options: opts(NAMES), vis: "after", ...(stimulus ? { stimulus } : {}) });
const RAW = {
  title: "第11回 スピーカーで答えるアンケート", quiz: { on: false },
  items: [
    { id: "s1", type: "section", title: "まず聴いてみる" },
    { id: "g1", type: "grid", title: "「ピー」という音は、どう聞こえましたか？", required: true, rows: ["1番", "2番", "3番", "4番"].map((label, i) => ({ id: "r" + i, label })), cols: [{ id: "c0", label: "途切れて聞こえた" }, { id: "c1", label: "続いて聞こえた" }],
      resRows: [{ id: "r2", label: "雑音なし・途切れあり" }, { id: "r0", label: "雑音なし・途切れなし" }, { id: "r1", label: "雑音あり・途切れあり" }, { id: "r3", label: "雑音あり・途切れなし" }], vis: "after" },
    { id: "s2", type: "section", title: "音韻修復" },
    { id: "a1", type: "radio", title: "A と B のうち、音が消えていたのは、どちらだと思いますか？", required: true, options: opts(["A", "B", "わからない"]), vis: "after" },
    { id: "a2", type: "short", title: "聞こえた文を書いてください。" },
    { id: "s3", type: "section", title: "環境音クイズ" },
    { id: "t1", type: "text", title: "①（そのままの音）" },
    drop("e1", "① 1番"), drop("e2", "① 2番"), drop("e3", "① 3番"), drop("e4", "① 4番"),
    { id: "t2", type: "text", title: "②（雑音駆動音声）" },
    drop("e5", "② 5番"), drop("e6", "② 6番"), drop("e7", "② 7番"), drop("e8", "② 8番"),
  ],
};
export const FORM = cleanForm(RAW);
/** The same questions as a survey put together from three templates, each with 「（第11回）」 in its title: the first one has
 *  no section of its own, but a heading. */
export const COMBINED = (() => {
  const { items } = FORM, at = [...items.flatMap((it, i) => (it.type === "section" ? [i] : [])), items.length];
  const templates = at.slice(0, -1).map((a, k) => ({ form: { title: `${items[a].title}（第11回）`, items: items.slice(a + 1, at[k + 1]) } }));
  return cleanForm(combineTemplates(templates, { name: "第11回 聴覚心理学" }).form);
})();

/** How many of the 24 gave each answer (place among the choices: people). */
export const COUNTS = {
  e1: { 7: 23, 8: 1 }, e2: { 3: 21, 1: 2, 8: 1 }, e3: { 1: 24 }, e4: { 5: 24 },
  e5: { 2: 15, 4: 4, 1: 2, 8: 3 }, e6: { 0: 12, 4: 6, 3: 2, 8: 4 }, e7: { 6: 14, 5: 6, 8: 4 }, e8: { 4: 16, 0: 5, 8: 3 },
  a1: { 0: 5, 1: 13, 2: 6 },
};
const list = c => Object.entries(c).flatMap(([o, n]) => Array.from({ length: n }, () => "o" + o));
const given = Object.fromEntries(Object.entries(COUNTS).map(([id, c]) => [id, list(c)]));
const ON = { r0: 23, r1: 18, r2: 1, r3: 23 };      // of the grid: how many heard the tone go on
export const ROWS = Array.from({ length: 24 }, (_, i) => ({
  no: i + 1, dev: "d" + i, at: Date.UTC(2026, 11, 25, 5, i),
  answers: {
    ...Object.fromEntries(Object.keys(given).map((id, k) => [id, given[id][(i * 7 + k * 5) % 24]])),
    g1: Object.fromEntries(Object.entries(ON).map(([r, n], k) => [r, (i * 5 + k * 3) % 24 < n ? "c1" : "c0"])),
    a2: ["天気がよいので散歩に行きました", "天気がよいのでさっぽろに行きました"][i % 2],
  },
}));
/** The right answers of the last part, and what was played. */
export const RIGHT = { e1: "o7", e2: "o3", e3: "o1", e4: "o5", e5: "o2", e6: "o0", e7: "o6", e8: "o4" };
export const PLAYED = {
  e1: "水を注ぐ音", e2: "缶を開ける音", e3: "ガラスが割れる音", e4: "鳥のさえずり",
  e5: "教会の鐘（雑音駆動音声、8チャンネル）", e6: "足音（雑音駆動音声、8チャンネル）", e7: "ニワトリの鳴き声（雑音駆動音声、8チャンネル）", e8: "時計の音（雑音駆動音声、8チャンネル）",
};

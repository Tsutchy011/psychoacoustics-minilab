// A class with twelve trials of two pure tones in the rows of one grid: did the second one go up or down? Made-up answers of 12
// people. As in class, the students' page has only 1番 … 12番: which way each tone went is in the teacher's notes.
import { cleanForm } from "../../../js/survey/form.js";

/** How many heard each one go up, which way it went, and how far (大: two semitones, 中: one, 小: a quarter). */
export const UP = [12, 7, 1, 7, 12, 1, 0, 7, 1, 1, 12, 2], WAY = [..."上上下上上下下上下下上下"], STEP = [..."大中大小中小中小大中大小"];
const rows = UP.map((_, i) => ({ id: "r" + (i + 1), label: `${i + 1}番` })), cols = [{ id: "up", label: "上がった" }, { id: "dn", label: "下がった" }];
export const TITLE = "2つめの純音の高さはどう聞こえましたか？";
export const PLAYED = STEP.map((s, i) => `${s}・${WAY[i]}がる`);
export const RIGHT = WAY.map(x => (x === "上" ? "up" : "dn"));
const make = more => cleanForm({ v: 1, title: "第12回 ミニ実験", items: [{ id: "g1", type: "grid", title: TITLE, rows, cols, ...more }] });

export const FORM = make({});
/** The same, with names for the results that say what was played, and in another order: 大 first, then 中, 小. */
const order = ["大", "中", "小"].flatMap(s => STEP.map((x, i) => (x === s ? i : -1)).filter(i => i >= 0));
export const NAMED = make({ resRows: order.map(i => ({ id: "r" + (i + 1), label: PLAYED[i] })) });
/** … and as a quiz. */
export const QUIZ = cleanForm({ ...FORM, quiz: { on: true }, items: FORM.items.map(q => ({ ...q, key: { answer: Object.fromEntries(RIGHT.map((o, i) => ["r" + (i + 1), o])), points: 12 } })) });
export const ROWS = Array.from({ length: 12 }, (_, p) => ({ dev: "p" + p, answers: { g1: Object.fromEntries(UP.map((n, i) => ["r" + (i + 1), (p + i * 5) % 12 < n ? "up" : "dn"])) } }));
/** What the teacher tells the results page, all of it or only the right answers. */
export const TOLD = RIGHT.map((o, i) => ({ id: "g1.r" + (i + 1), stimulus: PLAYED[i], answer: [o] }));
export const ONLY = TOLD.map(({ id, answer }) => ({ id, answer }));
/** The right answers out of 12, 1番 to 12番. */
export const OK = UP.map((n, i) => (WAY[i] === "上" ? n : 12 - n));

// The colours on the real pages: every word stands out from its ground, in light and in dark, and what is filled in dark
// (the main button, the chosen tab) has white words on a deep colour. The colours themselves: server/test/colours.test.mjs.
import { test, expect, id, has, handOut, answer, mine, library } from "./fixtures/teacher.mjs";
import { faintWords } from "./fixtures/contrast.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const SURVEY = cleanForm({ v: 1, title: "第13回 ふりかえり", desc: "", quiz: { on: false }, items: [
  { id: "q1", type: "radio", title: "楽器を習った経験はありますか。", vis: "live", options: opt("ある", "ない") },
  { id: "q2", type: "checkbox", title: "理解に役立ったものを選んでください。", vis: "teacher", options: opt("スライド", "ミニ実験", "配布資料") },
  { id: "q3", type: "scale", title: "マスキングを理解できましたか。", vis: "teacher", lo: 1, hi: 5 },
  { id: "q4", type: "grid", title: "授業について選んでください。", vis: "teacher", rows: [{ id: "r0", label: "分かりやすかった" }, { id: "r1", label: "難しかった" }], cols: [{ id: "c0", label: "いいえ" }, { id: "c1", label: "はい" }] },
  { id: "q5", type: "rating", title: "今日の授業の満足度", vis: "teacher", hi: 5 },
] });
const ANSWERS = [0, 1, 2, 3, 4, 5, 6].map(i => ({ q1: "o" + (i % 2), q2: ["o1", ...(i % 3 ? ["o0"] : [])], q3: 1 + (i % 5), q4: { r0: i ? "c1" : "c0", r1: i % 3 ? "c0" : "c1" }, q5: 3 + (i % 3) }));

/** What cannot be read well. The orange of light mode is the maintainer's choice (4.05 : 1 with white). */
const unreadable = async page => (await faintWords(page)).filter(x => !([x.front, x.back].includes("#e04b0b") && x.ratio >= 4));
const inTheme = (page, theme) => page.addInitScript(th => { if (location.protocol.startsWith("http")) localStorage.setItem("pc.theme", th); }, theme);

for (const theme of ["light", "dark"]) {
  test(`every word can be read in ${theme}: the list, the catalogue, an experiment, writing, answering, the results`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await inTheme(page, theme);
    await page.goto("privacy.html");
    const s = await handOut(page, { exp: "survey", config: { title: "聴覚心理学（金3）", lang: "ja", link: { mode: "none" } }, form: SURVEY });
    for (const [i, a] of ANSWERS.entries()) await answer(page, s.sid, `device-${i}-abcdefgh`, checkAnswers(SURVEY, a).value);
    await has(page, { "pc.survey.library": library("第12回 ふりかえり", "第13回 予習"), "pc.sessions": [mine(s, "聴覚心理学（金3）", { n: 7 })] });
    const reads = async where => expect(await unreadable(page), `${where}, ${theme}`).toEqual([]);

    await page.goto("./#my"); await expect(page.locator(".ws-tabs [aria-current]")).toBeVisible(); await reads("My classes");
    await page.goto("./#catalog"); await expect(page.locator(".xcard").first()).toBeVisible(); await reads("the catalogue");
    await page.goto("experiments/magnitude/index.html"); await expect(page.locator("h1")).toBeVisible(); await reads("an experiment");
    await page.goto("survey/edit.html"); await expect(page.locator(".sve-item").first()).toBeVisible(); await reads("the survey editor");
    await page.goto(`share.html#open=${s.sid}&view=results`); await expect(page.locator(".sv-grid")).toBeVisible(); await reads("the results");
    await page.goto(`survey/index.html?s=${s.sid}`);
    await page.locator('.sva-q input[type="radio"]').first().check(); await page.locator('.sva-q input[type="checkbox"]').first().check();
    await reads("the students' page");
    await page.goto("teacher.html"); await expect(id(page, "tc-issue")).toBeVisible(); await reads("the page of the teacher code");
  });
}

test("in dark, the main button and what is chosen are deep navy with white words; links and headings stay a bright blue", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await inTheme(page, "dark");
  const WHITE = "rgb(255, 255, 255)", DEEP = "rgb(45, 82, 184)", BRIGHT = "rgb(169, 190, 255)";
  const look = (sel, pseudo = null) => page.locator(sel).first().evaluate((n, p) => [getComputedStyle(n).color, getComputedStyle(p ? n.parentElement : n, p).backgroundColor], pseudo);
  await page.goto("./#catalog");
  expect(await look(".ws-tabs [aria-current]", "::before")).toEqual([WHITE, DEEP]);
  expect(await look('.cat[aria-pressed="true"]')).toEqual([WHITE, DEEP]);
  expect(await look('.seg button[aria-pressed="true"]')).toEqual([WHITE, DEEP]);
  expect((await look("h1"))[0]).toBe(BRIGHT);
  await page.goto("survey/edit.html");
  expect(await look(".btn.primary")).toEqual([WHITE, DEEP]);
  expect(await look('.sve-tabs [aria-selected="true"]')).toEqual([WHITE, DEEP]);
  expect(await look(".ws-views [aria-current]", "::before")).toEqual([WHITE, DEEP]);
});

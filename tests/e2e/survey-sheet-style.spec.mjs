// 図のスタイル in the dialog of the pictures to hand out (js/survey/section-card.js), in real browsers: the kind and the style
// of all figures of a section at once, of those that go together, or of one that is pressed in the picture. It is for these
// pictures alone: the figures of the page stay as they are. From here the right answers of a grid can be entered, too, and
// the written questions of a section taken in at one press.
// The classes are those of the unit tests (server/test/fixtures/sound-class.mjs and pitch-class.mjs).
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FORM, RIGHT, ROWS } from "../../server/test/fixtures/sound-class.mjs";
import { FORM as PITCH, OK, ROWS as PITCH_ROWS, STEP, WAY } from "../../server/test/fixtures/pitch-class.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const reads = (locator, text) => expect.poll(() => plainText(locator)).toBe(text);
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const IDS = Object.keys(RIGHT), CLASS = "第11回 聴覚心理学";

/** A survey with answers on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, { form = FORM, rows = ROWS } = {}) {
  const post = async (path, data) => {
    const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  const sv = await post("/sessions", { exp: "survey", days: 1, config: { title: CLASS, lang: "ja", link: { mode: "none" } }, form });
  await Promise.all(rows.map((r, i) => post(`/sessions/${sv.sid}/submit`, { device: `device-${i}-abcdefgh`, value: checkAnswers(form, r.answers).value })));
  return sv;
}
/** 統計の図 in the teacher's browser, with the dialog of the pictures open at a section. */
async function openSheet(page, sv, section = 0) {
  if (!page.url().startsWith("http")) await page.goto("./");
  await page.evaluate(([s, title]) => localStorage.setItem("pc.sessions", JSON.stringify([{ sid: s.sid, key: s.key, exp: "survey", title, created_at: Date.now(), expires_at: s.expires_at, n: 0 }])), [sv, CLASS]);
  await page.goto("about:blank");
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
  await byId(page, "tab-figs").click();
  await byId(page, "fig-sheets").click();
  const dlg = byId(page, "sheet-dialog");
  await expect(dlg).toBeVisible();
  if (section) await dlg.locator('[data-testid="sheet-sections"] label').nth(section).click();
  return dlg;
}
const stored = (page, sv) => page.evaluate(k => JSON.parse(localStorage.getItem(k)) || {}, "pc.survey.panel." + sv.sid);
const looksOf = (page, sv) => stored(page, sv).then(st => (st.sheet || {}).looks || {});
/** The figures that stand upright in the picture (a column has its values above it): the keys of their places. */
const upright = dlg => dlg.locator('[data-testid="sheet-picture"] > svg').evaluate(svg => {
  const at = r => { const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
  return [...svg.querySelectorAll("[data-key]")].filter(r => {
    const [x0, y0, x1, y1] = at(r), bars = [...svg.querySelectorAll("path")].map(at).filter(([a, b, c, d]) => a >= x0 && c <= x1 && b >= y0 && d <= y1);
    return bars.length && bars.every(b => Math.abs(b[3] - bars[0][3]) < 1.5) && (bars.length > 1 || bars[0][3] - bars[0][1] > bars[0][2] - bars[0][0]);
  }).map(r => r.dataset.key);
});
const words = locator => locator.locator("svg text").evaluateAll(all => all.map(n => n.textContent.replace(/\u3000/g, " ").trim()));
const kind = (dlg, k) => dlg.locator(`[data-testid="fig-kind-${k}"]`);
const chosen = dlg => dlg.locator('[data-testid="sheet-look-of"]').evaluate(n => n.selectedOptions[0].textContent).then(plain);
const framed = dlg => dlg.locator('[data-testid="sheet-picture"] [data-key].on').evaluateAll(all => all.map(n => n.dataset.key));
const keys = ids => ids.map(id => "q:" + id);

test("the kind of all figures of a section at one press; the figures of the page stay, and there is a way back", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), dlg = await openSheet(page, sv, 2);
  await reads(dlg.locator('[data-testid="sheet-look"] > span').first(), "図のスタイル");
  expect(await chosen(dlg)).toBe("すべての図（8個）");
  await expect(kind(dlg, "bar")).toHaveAttribute("aria-pressed", "true");
  expect(await upright(dlg)).toEqual([]);
  await expect(byId(page, "sheet-look-changed")).toHaveCount(0);

  await kind(dlg, "column").focus();                                                      // (a click gives no focus to a button in WebKit)
  await page.keyboard.press("Enter");
  await expect.poll(() => upright(dlg)).toEqual(keys(IDS));
  await expect(kind(dlg, "column")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(dlg, "column")).toBeFocused();
  await reads(byId(page, "sheet-look-changed").locator("p"), "配布用の画像だけの変更です。結果の画面の図は変わりません。");

  // The other settings: people in place of percentages, no numbers in the bars, one colour
  await dlg.locator('[data-testid="sheet-look-more"] summary').click();
  await dlg.locator('[data-testid="fig-unit"] [data-value="n"]').click();
  await expect.poll(async () => (await words(byId(page, "sheet-picture"))).some(x => x === "23人")).toBe(true);
  await dlg.locator('[data-testid="fig-color"] [data-value="3"]').click();
  await dlg.locator('[data-testid="fig-values"]').uncheck();
  await expect.poll(async () => (await words(byId(page, "sheet-picture"))).some(x => /^\d+人$/.test(x))).toBe(false);
  await expect.poll(() => looksOf(page, sv)).toEqual(Object.fromEntries(keys(IDS).map(k => [k, { kind: "column", unit: "n", color: "3", values: false }])));
  const [f] = await Promise.all([page.waitForEvent("download"), byId(page, "sheet-svg").click()]), svg = readFileSync(await f.path(), "utf8");
  expect(svg).not.toContain("data-key");                                                  // the places to press are for the dialog alone

  // It is there the next time; no figure was made, or changed, on the page
  await page.reload();
  await byId(page, "fig-sheets").click();
  await dlg.locator('[data-testid="sheet-sections"] label').nth(2).click();
  await expect.poll(() => upright(dlg)).toEqual(keys(IDS));
  expect((await stored(page, sv)).figs || []).toEqual([]);
  await byId(page, "sheet-look-own").click();
  await expect.poll(() => upright(dlg)).toEqual([]);
  await expect(byId(page, "sheet-look-changed")).toHaveCount(0);
  await expect(dlg.locator('[data-testid="sheet-look-of"]')).toBeFocused();
  await expect.poll(() => looksOf(page, sv)).toEqual({});
});

test("a figure pressed in the picture is the only one that changes; or those under one heading, from the menu", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), dlg = await openSheet(page, sv, 2), place = id => dlg.locator(`[data-key="q:${id}"]`), menu = dlg.locator('[data-testid="sheet-look-of"]');
  await place("e5").click();
  await expect.poll(() => chosen(dlg)).toBe("Q8 ② 5番");
  expect(await framed(dlg)).toEqual(["q:e5"]);
  await kind(dlg, "column").click();
  await expect.poll(() => upright(dlg)).toEqual(["q:e5"]);
  expect(await chosen(dlg)).toBe("Q8 ② 5番（変更済み）");
  // Once more: all of them again. They differ now, so that no kind is that of all, and one press makes them alike
  await place("e5").click();
  await expect.poll(() => chosen(dlg)).toBe("すべての図（8個）");
  expect(await framed(dlg)).toEqual([]);
  await expect(dlg.locator('[data-testid="fig-kinds"] [aria-pressed="true"]')).toHaveCount(0);
  await kind(dlg, "bar").click();
  await expect.poll(() => upright(dlg)).toEqual([]);
  await expect.poll(() => looksOf(page, sv)).toEqual({});

  // With the keyboard: the menu has the same, and those that go together
  expect((await menu.locator("option").allTextContents()).map(plain)).toEqual(["すべての図（8個）", "①（そのままの音）の4個", "②（雑音駆動音声）の4個", ...IDS.map((id, i) => `Q${i + 4} ${i < 4 ? "①" : "②"} ${i + 1}番`)]);
  await menu.focus();
  await menu.selectOption({ index: 2 });
  await expect.poll(() => framed(dlg)).toEqual(keys(IDS.slice(4)));
  await expect(menu).toBeFocused();
  await kind(dlg, "column").click();
  await expect.poll(() => upright(dlg)).toEqual(keys(IDS.slice(4)));
  // Another section starts with all of its figures: here one, so that there is nothing to choose
  await dlg.locator('[data-testid="sheet-sections"] label').nth(1).click();
  await expect(menu).toHaveCount(0);
  await kind(dlg, "donut").click();
  await expect.poll(() => looksOf(page, sv).then(l => l["q:a1"])).toEqual({ kind: "donut" });
});

test("a figure of the page keeps its own style, and a new one does not get what was chosen for one that is gone", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), dlg = await openSheet(page, sv, 1);
  await byId(page, "sheet-close").click();
  await byId(page, "tab-each").click();
  await byId(page, "fig-make-a1").click();
  await expect(byId(page, "fig-card-g1")).toBeVisible();
  const on = () => page.locator('[data-testid="fig-card-g1"] [data-testid="fig-kinds"] [aria-pressed="true"]').getAttribute("data-testid");
  expect(await on()).toBe("fig-kind-bar");
  await byId(page, "fig-sheets").click();
  await dlg.locator('[data-testid="sheet-sections"] label').nth(1).click();
  await kind(dlg, "donut").click();
  await expect.poll(() => looksOf(page, sv)).toEqual({ "f:g1": { kind: "donut" } });
  await byId(page, "sheet-close").click();
  await expect(dlg).toHaveCount(0);
  expect(await on()).toBe("fig-kind-bar");
  expect((await stored(page, sv)).figs.map(d => d.kind)).toEqual([""]);

  // Deleted, and another one made: it has the same number, and its picture is as usual
  await byId(page, "fig-more-g1").click();
  await byId(page, "fig-del").click();
  await expect(byId(page, "fig-card-g1")).toHaveCount(0);
  await page.reload();
  await byId(page, "tab-each").click();
  await byId(page, "fig-make-a1").click();
  await expect(byId(page, "fig-card-g1")).toBeVisible();
  await expect.poll(() => looksOf(page, sv)).toEqual({});
});

test("from the picture of a grid to how many were right: the right answers are entered, and the dialog is there again", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: PITCH, rows: PITCH_ROWS }), dlg = await openSheet(page, sv), pic = byId(page, "sheet-picture"), share = OK.map(k => `${Math.round(100 * k / 12)}%`);
  await expect(kind(dlg, "stack")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(dlg, "rate")).toHaveCount(0);
  await reads(dlg.locator(".sv-fig-ratehint span").first(), "行ごとの正解を入れると、正答率の図も選べます。");
  await byId(page, "sheet-right-add").click();
  await expect(byId(page, "tell-dialog")).toBeVisible();
  await expect(dlg).toHaveCount(0);
  await byId(page, "tell-memo").fill(`音程のずれ：${STEP.join(" ")}\n正答：${WAY.join(" ")}`);
  await expect(byId(page, "tell-apply")).toBeEnabled();
  await byId(page, "tell-apply").click();
  await expect(dlg).toBeVisible();
  await expect(kind(dlg, "rate")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await words(pic)).filter(x => /^\d+%$/.test(x)).slice(-12)).toEqual(share);
  await reads(byId(page, "sheet-right-add"), "正解を直す");
  // What was done is said here, over the page, with the way back
  await expect(page.locator(".toast:not([hidden])")).toHaveCount(0);
  await reads(byId(page, "sheet-status"), "Q1 に正解を入れました。図を1個作りました。 元に戻す");
  await byId(page, "fig-untell").click();
  await expect(kind(dlg, "stack")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(dlg, "rate")).toHaveCount(0);
  await expect(byId(page, "sheet-status")).toBeEmpty();
  await expect(kind(dlg, "stack")).toBeFocused();
  await byId(page, "sheet-right-add").click();
  await byId(page, "tell-memo").fill(`正答：${WAY.join(" ")}`);
  await expect(byId(page, "tell-apply")).toBeEnabled();
  await byId(page, "tell-apply").click();
  await expect(kind(dlg, "rate")).toHaveAttribute("aria-pressed", "true");
  // The answers as they were given are still one press away
  await kind(dlg, "stack").click();
  await expect.poll(async () => (await words(pic)).includes("上がった")).toBe(true);
  // Given up: back in the dialog, with nothing changed
  await byId(page, "sheet-right-add").click();
  await byId(page, "tell-cancel").click();
  await expect(dlg).toBeVisible();
  await expect(kind(dlg, "stack")).toHaveAttribute("aria-pressed", "true");
  await byId(page, "sheet-close").click();
  await expect(dlg).toHaveCount(0);
  await expect(byId(page, "tell-dialog")).toHaveCount(0);
});

test("written questions: all of them at one press, as clouds or as bars; one without a common word only when the teacher says so", async ({ page, baseURL }) => {
  const form = cleanForm({ title: "環境音クイズ", items: [...["雨", "鐘", "鳥"].map((x, i) => ({ id: "w" + i, type: "short", title: `${i + 1}番は何の音ですか？` })), { id: "w3", type: "short", title: "ほかに気づいた音は？" }] });
  const ODD = ["ピアノ", "ギター", "オルガン", "バイオリン", "ハープ", "フルート"], rows = ODD.map((x, i) => ({ answers: { w0: i % 2 ? "雨" : "雨の音", w1: i < 4 ? "鐘" : "時計", w2: i < 3 ? "鳥" : "犬", w3: x } }));
  const sv = await handOut(page, baseURL, { form, rows }), dlg = await openSheet(page, sv), pic = byId(page, "sheet-picture"), list = byId(page, "sheet-figs");
  await reads(pic, "入れる設問を1つ以上選んでください。");
  await expect(byId(page, "sheet-look")).toHaveCount(0);
  await reads(byId(page, "sheet-take-all"), "記述式の3問をすべて入れる");
  // One after the other: the list stays open
  await byId(page, "sheet-fig").nth(0).check();
  await expect(byId(page, "sheet-fig").nth(1)).toBeVisible();
  await reads(byId(page, "sheet-take-all"), "記述式の2問をすべて入れる");
  await byId(page, "sheet-take-all").click();
  await reads(list.locator("summary"), "入れる設問を選ぶ（4問中3問）");
  await expect(byId(page, "sheet-take-all")).toHaveCount(0);
  await expect(kind(dlg, "cloud")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await words(pic)).filter(x => ["雨", "鐘", "時計", "鳥", "犬"].includes(x)).length).toBe(5);

  await kind(dlg, "bar").click();
  await expect.poll(async () => (await words(pic)).includes("100%")).toBe(true);
  expect((await words(pic)).join("")).not.toMatch(new RegExp(ODD.join("|")));
  const last = list.locator(".sv-sheet-fig").nth(3);
  await expect(last.locator("input")).toBeDisabled();
  await reads(last.locator("small"), "2人以上が書いた言葉なし");
  await reads(last.locator('[data-testid="sheet-rare"]'), "1人だけが書いた言葉も入れる");
  await last.locator('[data-testid="sheet-rare"]').click();
  await expect(last.locator("input")).toBeChecked();
  await expect.poll(async () => { const said = (await words(pic)).join(""); return ODD.filter(x => said.includes(x)).length; }).toBe(ODD.length);
  await expect.poll(() => looksOf(page, sv).then(l => l["q:w3"])).toEqual({ rare: "on" });
  await last.locator("input").uncheck();
  await expect.poll(async () => (await words(pic)).join("")).not.toMatch(new RegExp(ODD.join("|")));
});

test("written answers that all differ: the way to have them in the picture is in sight", async ({ page, baseURL }) => {
  const form = cleanForm({ title: "ふりかえり", items: [{ id: "w0", type: "short", title: "何の音でしたか？" }] }), sv = await handOut(page, baseURL, { form, rows: ["ピアノ", "ギター", "オルガン"].map(w0 => ({ answers: { w0 } })) });
  const dlg = await openSheet(page, sv), pic = byId(page, "sheet-picture");
  await reads(pic, "入れる設問を1つ以上選んでください。");
  await expect(byId(page, "sheet-save")).toBeDisabled();
  await expect(byId(page, "sheet-rare")).toBeVisible();
  await byId(page, "sheet-rare").click();
  await expect.poll(() => words(pic)).toEqual(expect.arrayContaining(["ピアノ", "ギター", "オルガン"]));
  await expect(byId(page, "sheet-save")).toBeEnabled();
  await expect(kind(dlg, "cloud")).toHaveAttribute("aria-pressed", "true");
  // Taken back in the style of the figure: nothing is left to draw, and the list says so again
  await dlg.locator('[data-testid="sheet-look-more"] summary').click();
  await dlg.locator('[data-testid="fig-rare"]').click();                                  // (it is gone with the figure: uncheck() would look for it)
  await reads(pic, "入れる設問を1つ以上選んでください。");
  await expect(byId(page, "sheet-look")).toHaveCount(0);
  await expect(byId(page, "sheet-rare")).toBeVisible();
});

test("on a phone, in English: a figure is pressed in the picture, its style is in sight, and nothing is wider than the screen", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const sv = await handOut(page, baseURL);
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("pc.lang", JSON.stringify("en")));
  const dlg = await openSheet(page, sv, 2);
  await reads(dlg.locator('[data-testid="sheet-look"] > span').first(), "Style of the figures");
  await dlg.locator('[data-key="q:e3"]').click();
  await expect.poll(() => chosen(dlg)).toBe("Q6 · ① 3番");
  await expect(kind(dlg, "column")).toBeInViewport({ ratio: 1 });
  await kind(dlg, "column").click();
  await expect.poll(() => upright(dlg)).toEqual(["q:e3"]);
  await dlg.locator('[data-testid="sheet-look-more"] summary').click();
  expect(await dlg.evaluate(n => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  expect(await dlg.locator('[data-testid="sheet-look"] *').evaluateAll(all => all.filter(n => n.scrollWidth - n.clientWidth > 1 && getComputedStyle(n).display !== "inline" && !n.closest("svg, .sv-fig-thumb") && !n.matches("select")).map(n => n.className || n.tagName))).toEqual([]);
});

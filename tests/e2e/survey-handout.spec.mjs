// 結果を画像にして配る on the teacher's results page of a survey, in real browsers: one picture for each section
// (js/survey/section-card.js), the questions with the same choices made and set at one press (js/survey/style-card.js),
// and what was played, under each figure and in the pictures. Above all: what was played never reaches the students.
// The class is that of the unit tests (server/test/fixtures/sound-class.mjs): three sections, the last one with eight
// questions that have the same choices, under two headings; 24 people.
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FORM, ROWS, RIGHT, PLAYED } from "../../server/test/fixtures/sound-class.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const CLASS = "第11回 聴覚心理学", IDS = Object.keys(RIGHT);
/** The same questions with what was played written into the survey, on questions and on the rows of the grid. */
const NOTED = cleanForm({ ...FORM, items: FORM.items.map(it => (PLAYED[it.id] ? { ...it, stimulus: PLAYED[it.id] } : it.id === "g1" ? { ...it, rows: it.rows.map((r, i) => ({ ...r, stimulus: `サイン波の${i + 1}つめ` })) } : it)) });

const post = async (page, baseURL, path, data) => {
  const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
const answer = (page, baseURL, sv, form, who, answers) => post(page, baseURL, `/sessions/${sv.sid}/submit`, { device: `device-${who}-abcdefgh`, value: checkAnswers(form, answers).value });
/** A survey with answers on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, { form = FORM, rows = ROWS } = {}) {
  const sv = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: CLASS, lang: "ja", link: { mode: "none" } }, form });
  await Promise.all(rows.map((r, i) => answer(page, baseURL, sv, form, i, r.answers)));
  return sv;
}
/** 統計の図 in the teacher's browser. */
async function openFigures(page, sv) {
  if (!page.url().startsWith("http")) await page.goto("./");
  await page.evaluate(([s, title]) => localStorage.setItem("pc.sessions", JSON.stringify([{ sid: s.sid, key: s.key, exp: "survey", title, created_at: Date.now(), expires_at: s.expires_at, n: 0 }])), [sv, CLASS]);
  await page.goto("about:blank");
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
  await byId(page, "tab-figs").click();
  await expect(byId(page, "figures")).toBeVisible();
}
const stored = (page, sv) => page.evaluate(k => JSON.parse(localStorage.getItem(k)) || {}, "pc.survey.panel." + sv.sid);
const figsOf = async (page, sv) => (await stored(page, sv)).figs || [];
const cards = page => page.locator("[data-testid^=fig-card-]");
/** The words of a picture on the page, as they were drawn. */
const words = locator => locator.locator("svg text").evaluateAll(all => all.map(n => n.textContent.replace(/\u3000/g, " ")));
const sizeOf = locator => locator.locator("svg").first().evaluate(n => [n.viewBox.baseVal.width, n.viewBox.baseVal.height]);
const file = async (page, press) => { const [f] = await Promise.all([page.waitForEvent("download"), press()]); return { path: await f.path(), name: f.suggestedFilename().normalize("NFC") }; };
const png = path => { const b = readFileSync(path); expect(b.subarray(1, 4).toString()).toBe("PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const reads = (locator, text) => expect.poll(() => plainText(locator)).toBe(text);
/** One of the buttons side by side of a setting: columns, values … */
const pick = (scope, key, value) => scope.locator(`[data-testid="fig-${key}"] [data-value="${value}"]`);
const noOverflow = async (page, what = "html") => expect(await page.locator(what).first().evaluate(n => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);

test("what was played is nowhere on the students' pages, nor in anything they load", async ({ page, browser, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: NOTED }), secrets = [...Object.values(PLAYED).filter(s => s !== "鳥のさえずり"), "雑音駆動音声、8チャンネル", "サイン波の"];
  await openFigures(page, sv);                                                          // the teacher's page sends the results to the class
  await expect(byId(page, "figures")).toBeVisible();

  const student = await (await browser.newContext({ baseURL, locale: "ja-JP" })).newPage(), got = [], waits = [];
  student.on("response", r => { if (r.request().method() !== "OPTIONS") waits.push(r.text().then(s => got.push([r.url(), s]), () => {})); });
  const look = async () => { const html = await student.content(); for (const s of secrets) expect(html.includes(s), s).toBe(false); };
  await student.goto(`survey/?s=${sv.sid}`);
  const q = id => student.locator(`.sva-q[data-qid="${id}"]`), next = student.locator(".sva-next");
  await next.click();                                                                    // (the first page has only the title)
  for (let i = 0; i < 4; i++) await q("g1").locator(".sva-grid-row").nth(i).locator("label").first().click();
  await look();
  await next.click();
  await q("a1").locator("label").first().click();
  await look();
  await next.click();
  for (const id of IDS) await q(id).locator("select").selectOption({ label: "時計" });
  await look();
  await next.click();
  await expect(student.locator(".sva-done")).toBeVisible();
  await look();
  await student.reload();
  await student.waitForTimeout(600);
  await look();
  await Promise.all(waits);
  const own = got.filter(([url]) => url.includes("/v1/"));
  expect(own.length).toBeGreaterThan(1);
  for (const [url, body] of got) for (const s of secrets) expect(body.includes(s), `${s} in ${new URL(url).pathname}`).toBe(false);
  for (const [, body] of own) expect(body).not.toContain("stimulus");
  await student.context().close();

  // The teacher has it under each figure that is made of the question
  await byId(page, "fig-bar-make").click();
  expect(await plainText(byId(page, "fig-played-g5"))).toContain(PLAYED.e5);
});

test("one picture for each section, without a single figure made before: layout, contents, files", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openFigures(page, sv);
  await byId(page, "fig-sheets").click();
  const dlg = byId(page, "sheet-dialog"), pic = byId(page, "sheet-picture"), rows = byId(page, "sheet-sections").locator("label");
  await expect(dlg).toBeVisible();
  expect((await rows.allTextContents()).map(plain)).toEqual(["まず聴いてみる図1個", "音韻修復図1個", "環境音クイズ図8個"]);
  expect(await pic.getAttribute("aria-label")).toBe("「まず聴いてみる」のまとめ画像の見本");
  expect(await words(pic)).toEqual(expect.arrayContaining([CLASS + " 第11回 スピーカーで答えるアンケート", "まず聴いてみる"]));

  // Eight figures stand in two columns by themselves; one column is narrower and longer
  await rows.nth(2).click();
  const two = await sizeOf(pic), said = await words(pic);
  for (const s of ["環境音クイズ", "①（そのままの音）", "① 1番", "② 8番", "だれも選ばなかった選択肢は省いています。"]) expect(said).toContain(s);
  await pick(dlg, "sheet-cols", 1).click();
  const one = await sizeOf(pic);
  expect(one[0]).toBeLessThan(two[0]);
  expect(one[1]).toBeGreaterThan(two[1]);
  await pick(dlg, "sheet-cols", 2).click();
  expect(await sizeOf(pic)).toEqual(two);

  // What is in the picture
  await byId(page, "fig-sheet-title").uncheck();
  expect(await words(pic)).not.toContain("② 8番");
  await byId(page, "fig-sheet-title").check();
  await byId(page, "fig-sheet-less").uncheck();
  expect((await words(pic)).filter(s => s === "足音").length).toBe(8);                  // every choice in every figure
  await byId(page, "fig-sheet-less").check();
  await byId(page, "sheet-figs").locator("summary").click();
  await byId(page, "sheet-fig").nth(7).uncheck();
  expect(await words(pic)).not.toContain("② 8番");
  expect(await plainText(byId(page, "sheet-figs").locator("summary"))).toBe("入れる設問を選ぶ（8問中7問）");
  await expect(byId(page, "sheet-fig")).toHaveCount(8);                                 // and it stays open for the next one
  await expect(byId(page, "sheet-fig").nth(7)).toBeVisible();

  // The files: this one, all of them, a drawing
  const f = await file(page, () => byId(page, "sheet-save").click());
  expect(f.name).toMatch(/^第11回聴覚心理学_環境音クイズ_\d{8}\.png$/);
  const [w, h] = png(f.path);
  expect(Math.abs(h / w - (await sizeOf(pic)).reduce((a, b) => b / a))).toBeLessThan(0.01);
  await expect(byId(page, "sheet-status")).not.toBeEmpty();
  const svg = await file(page, () => byId(page, "sheet-svg").click());
  expect(svg.name).toMatch(/環境音クイズ_\d{8}\.svg$/);
  expect(readFileSync(svg.path, "utf8")).toContain("①（そのままの音）");
  const got = [];
  page.on("download", d => got.push(d.suggestedFilename().normalize("NFC")));
  expect(await plainText(byId(page, "sheet-all"))).toBe("3セクションをそれぞれ保存（3枚）");
  await byId(page, "sheet-all").click();
  await expect.poll(() => plainText(byId(page, "sheet-status")), { timeout: 12_000 }).toBe("3枚を保存しました。");
  expect(got.map(n => n.split("_")[1])).toEqual(["まず聴いてみる", "音韻修復", "環境音クイズ"]);

  // One picture for each heading: ① and ② apart
  await byId(page, "fig-sheet-split").check();
  expect((await rows.allTextContents()).map(plain)).toEqual(["まず聴いてみる図1個", "音韻修復図1個", "環境音クイズ ①（そのままの音）図4個", "環境音クイズ ②（雑音駆動音声）図3個"]);
  expect(await words(pic)).toContain("① 4番");
  expect(await words(pic)).not.toContain("② 5番");

  // The choices are there the next time; no figure was made of it
  await byId(page, "sheet-close").click();
  await expect(dlg).toHaveCount(0);
  await expect.poll(() => stored(page, sv).then(st => st.sheet && st.sheet.split)).toBe(true);
  await page.reload();
  await expect(byId(page, "figures")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await byId(page, "fig-sheets").click();
  await expect(byId(page, "fig-sheet-split")).toBeChecked();
  await expect(pick(byId(page, "sheet-dialog"), "sheet-cols", 2)).toHaveAttribute("aria-pressed", "true");
});

test("eight questions with the same choices: their figures at one press, one style for all, back at a press", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openFigures(page, sv);
  const bar = byId(page, "fig-bar");
  await expect(bar).toHaveCount(1);
  expect(await plainText(bar.locator("b"))).toBe("同じ選択肢の設問が8問あります");
  expect(await plainText(bar.locator("span").first())).toBe("環境音クイズ：Q4 ① 1番 〜 Q11 ② 8番");

  // Only the first four, then the rest; everything stands in the order of the questionnaire
  await byId(page, "fig-bar-heads").click();
  await page.locator('.menu.open [data-testid="fig-bar-head"]').nth(1).click();
  await expect(cards(page)).toHaveCount(4);
  expect(await plainText(bar.locator("b"))).toBe("同じ選択肢の設問8問のうち、4問にはまだ図がありません");
  await byId(page, "fig-bar-make").click();
  await expect(cards(page)).toHaveCount(8);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.of[0]))).toEqual(IDS);
  await byId(page, "fig-unmake").click();
  await expect(cards(page)).toHaveCount(4);
  await byId(page, "fig-bar-make").click();
  await expect(cards(page)).toHaveCount(8);
  expect(await plainText(bar.locator("b"))).toBe("図1〜図8は、同じ選択肢の設問です");

  // The style of one, given to the other seven; what a figure says stays its own
  const id = await cards(page).first().evaluate(n => n.dataset.testid.slice(9));
  await byId(page, "fig-open-" + id).click();
  await byId(page, "fig-kind-column").click();
  await byId(page, "fig-part-look").locator("summary").click();
  await byId(page, "fig-title").fill("最初の音");
  expect(await plainText(byId(page, "fig-style-alike"))).toBe("同じ選択肢の7枚にも使う");
  await byId(page, "fig-style-alike").click();
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.kind))).toEqual(Array(8).fill("column"));
  expect((await figsOf(page, sv)).map(d => d.title)).toEqual(["最初の音", ...Array(7).fill("")]);
  await byId(page, "fig-unstyle").click();
  await expect.poll(() => figsOf(page, sv).then(l => l.filter(d => d.kind === "column").length)).toBe(1);

  // The dialog: chosen figures only, with a sample of what comes of it
  await byId(page, "fig-bar-style").click();
  const dlg = byId(page, "style-dialog"), sample = byId(page, "style-sample");
  await expect(dlg).toBeVisible();
  const before = await sample.innerHTML();
  await pick(dlg, "unit", "n").click();
  expect(await sample.innerHTML()).not.toBe(before);
  expect(await words(sample)).toContain("23人");
  expect((await figsOf(page, sv)).every(d => d.unit !== "n")).toBe(true);                // nothing is changed before it is asked for
  await byId(page, "style-set-head-1").click();
  expect(await plainText(byId(page, "style-apply"))).toBe("4枚にそろえる");
  await dlg.locator('input[type="checkbox"][data-testid^="style-fig-"]').nth(7).uncheck();
  expect(await plainText(byId(page, "style-apply"))).toBe("3枚にそろえる");
  await byId(page, "style-apply").click();
  await expect(dlg).toHaveCount(0);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.unit === "n"))).toEqual([false, false, false, false, true, true, true, false]);
  expect(await plainText(page.locator(".toast"))).toContain("3枚のスタイルをそろえました。");
});

test("what was played: written under a figure, and printed in its picture and in that of its section", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: NOTED });
  await openFigures(page, sv);
  await byId(page, "fig-bar-make").click();
  const ids = await cards(page).evaluateAll(all => all.map(n => n.dataset.testid.slice(9))), line = byId(page, "fig-played-" + ids[0]);
  expect(await plainText(line.locator("p"))).toBe("水を注ぐ音");                              // from the survey, as it was prepared
  await line.locator('[data-testid="fig-played-edit"]').click();
  const area = line.locator("textarea");
  await expect(area).toBeFocused();
  expect(await plainText(line)).toContain("学生の回答画面には出ません");
  await area.fill("水道の水をコップに注ぐ音\n<b>録音</b>したままの音");
  await line.locator('[data-testid="fig-played-done"]').click();
  await reads(line.locator("p"), "水道の水をコップに注ぐ音\n<b>録音</b>したままの音");              // only ever text
  await expect.poll(() => figsOf(page, sv).then(l => l[0] && l[0].stimulus)).toEqual({ e1: "水道の水をコップに注ぐ音\n<b>録音</b>したままの音" });
  await page.reload();
  await reads(line.locator("p"), "水道の水をコップに注ぐ音\n<b>録音</b>したままの音");

  // In the picture of the figure, in that of the section, and not where the teacher does not want it
  const draw = async id => { await byId(page, "fig-save-" + id).click(); return readFileSync((await file(page, () => page.locator('.menu.open [data-testid="fig-svg"]').click())).path, "utf8"); };
  expect(await draw(ids[0])).toContain("水道の水をコップに注ぐ音");
  await byId(page, "fig-open-" + ids[1]).click();
  await byId(page, "fig-part-look").locator("summary").click();
  await byId(page, "fig-part-stimulus").filter({ visible: true }).uncheck();
  await expect(byId(page, "fig-played-" + ids[1])).toBeHidden();
  expect(await draw(ids[1])).not.toContain("缶を開ける音");
  await byId(page, "fig-sheets").click();
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  const pic = byId(page, "sheet-picture"), has = async s => (await words(pic)).some(x => x.includes(s));
  expect(await has("水道の水をコップに注ぐ音")).toBe(true);
  expect(await has("ガラスが割れる音")).toBe(true);
  await byId(page, "fig-sheet-stimulus").uncheck();
  expect(await has("水道の水を")).toBe(false);
  await byId(page, "sheet-close").click();

  // Back to the text in the survey
  await line.locator('[data-testid="fig-played-edit"]').click();
  await line.locator('[data-testid="fig-played-back"]').click();
  expect(await plainText(line.locator("p"))).toBe("水を注ぐ音");
  await expect.poll(() => figsOf(page, sv).then(l => l[0] && l[0].stimulus)).toEqual({});
});

test("large, for the class: the right answer and what was played are told at a press, and the bars stay in place", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: NOTED });
  await openFigures(page, sv);
  await byId(page, "fig-bar-make").click();
  // The right answer of this figure, picked out by hand
  const id = await cards(page).first().evaluate(n => n.dataset.testid.slice(9));
  await byId(page, "fig-open-" + id).click();
  await byId(page, "fig-part-items").locator("summary").click();
  await byId(page, "fig-part-items").locator('[data-testid="fig-mark"][data-fk="m:e1=o7"]').click();
  await byId(page, "fig-right").check();
  await expect.poll(() => figsOf(page, sv).then(l => l[0] && [l[0].mark, l[0].right])).toEqual([["e1=o7"], true]);
  await byId(page, "fig-close-" + id).click();
  await byId(page, "fig-big-" + id).click();
  const stage = byId(page, "fig-stage"), tell = byId(page, "fig-big-tell");
  const bars = () => stage.locator("svg rect, svg path").evaluateAll(all => all.map(n => n.getBoundingClientRect()).filter(r => r.width > 4 && r.height > 4).map(r => [r.x, r.y, r.width, r.height].map(Math.round).join()));
  await expect(tell).toBeVisible();
  await expect.poll(() => byId(page, "fig-large").evaluate(n => n.getAnimations().length)).toBe(0);      // it grows out of its card
  expect(await plainText(tell)).toBe("正解と音の説明を表示");
  expect((await words(stage)).join()).not.toContain("水を注ぐ音");
  expect((await words(stage)).join()).not.toContain("正解");
  expect(await stage.getAttribute("aria-label")).not.toContain("水を注ぐ音");
  const quiet = await bars();
  await tell.click();
  expect((await words(stage)).join()).toContain("水を注ぐ音");
  expect((await words(stage)).join()).toContain("正解");
  expect((await bars()).slice(0, quiet.length)).toEqual(quiet);
  await page.keyboard.press("ArrowRight");                                              // the next question: untold again
  expect((await words(stage)).join()).not.toContain("缶を開ける音");
  expect(await plainText(tell)).toBe("音の説明を表示");
  await page.keyboard.press("ArrowDown");
  expect((await words(stage)).join()).toContain("缶を開ける音");
  await byId(page, "fig-big-close").click();
});

test("before class the pictures show made-up numbers, say so, and cannot be saved; answers that arrive take their place", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { rows: [] });
  await openFigures(page, sv);
  await byId(page, "fig-sheets").click();
  const pic = byId(page, "sheet-picture");
  expect((await words(pic)).join()).toContain("見本");
  await expect(byId(page, "sheet-save")).toBeDisabled();
  await expect(byId(page, "sheet-svg")).toBeDisabled();
  await expect(byId(page, "sheet-all")).toBeHidden();
  expect(await plainText(byId(page, "sheet-status"))).toContain("まだ回答がないため、見本の数値で表示しています。");
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  await answer(page, baseURL, sv, FORM, 0, ROWS[0].answers);
  await expect(byId(page, "sheet-save")).toBeEnabled({ timeout: 15_000 });               // the open dialog goes on with the answers of now
  expect((await words(pic)).join()).not.toContain("見本");
  await expect(byId(page, "sheet-sections").locator("input").nth(2)).toBeChecked();
  await expect(byId(page, "sheet-status")).toBeEmpty();
});

test("on a phone, in English: the dialogs fit the screen, and the button to save stays in sight", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const sv = await handOut(page, baseURL);
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("pc.lang", JSON.stringify("en")));
  await openFigures(page, sv);
  await noOverflow(page);
  await byId(page, "fig-sheets").click();
  const dlg = byId(page, "sheet-dialog");
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  await noOverflow(page, '[data-testid="sheet-dialog"]');
  await expect(byId(page, "sheet-save")).toBeInViewport({ ratio: 1 });
  await dlg.evaluate(n => n.scrollTo(0, n.scrollHeight));
  await expect(byId(page, "sheet-save")).toBeInViewport({ ratio: 1 });
  await expect(byId(page, "sheet-svg")).toBeInViewport({ ratio: 1 });
  await byId(page, "sheet-close").click();
  await byId(page, "fig-bar-make").click();
  await noOverflow(page);
  await byId(page, "fig-bar-style").click();
  await noOverflow(page, '[data-testid="style-dialog"]');
  await expect(byId(page, "style-apply")).toBeInViewport({ ratio: 1 });
  expect(await plainText(byId(page, "style-apply"))).toBe("Change 8 figures");
});

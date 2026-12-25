// 1番, 2番 … go on by themselves in the survey editor: new options, rows, questions and copies start with the text that
// comes next, selected, so that typing replaces it. Which labels count as a series: server/test/series.test.mjs
import { test, expect } from "@playwright/test";

const id = (page, name) => page.locator(`[data-testid=${name}]`);
const draft = page => page.evaluate(async () => (await window.psychoacousticsSurvey.getDraft()).form);
const labels = async (page, i = 0, list = "options") => (await draft(page)).items[i][list].map(o => o.label);
const titles = async page => (await draft(page)).items.map(it => it.title);
/** The text that typing would replace in the box that has the focus. */
const selected = page => page.evaluate(() => { const a = document.activeElement; return a.value.slice(a.selectionStart, a.selectionEnd); });

async function openWith(page, questions) {
  await page.goto("survey/edit.html");
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  await page.evaluate(async q => {
    const r = await window.psychoacousticsSurvey.load({ title: "聴取の記録", questions: q }, { force: true });
    if (!r.ok) throw new Error(r.code);
  }, questions);
}

test("options go on: Enter and ＋ add the next one, typing replaces it, Undo takes it away", async ({ page }) => {
  await openWith(page, [{ type: "radio", title: "何番の音ですか", options: ["選択肢 1"] }]);
  await id(page, "opt-1").click();
  await page.keyboard.type("1番");                                         // over the default label
  await page.keyboard.press("Enter");
  await expect(id(page, "opt-2")).toBeFocused();
  await expect(id(page, "opt-2")).toHaveValue("2番");
  expect(await selected(page)).toBe("2番");
  await page.keyboard.press("Enter");
  await expect(id(page, "opt-3")).toHaveValue("3番");
  await id(page, "opt-add").click();
  await expect(id(page, "opt-4")).toHaveValue("4番");
  expect(await selected(page)).toBe("4番");
  await page.keyboard.type("わからない");                                  // not what comes next: simply typed over
  await page.keyboard.press("Enter");
  expect(await labels(page)).toEqual(["1番", "2番", "3番", "わからない", "選択肢 5"]);
  await page.keyboard.type("その他の音");
  await id(page, "opt-3").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");                                      // between two others
  await expect(id(page, "opt-4")).toHaveValue("4番");
  await id(page, "tb-undo").click();
  expect(await labels(page)).toEqual(["1番", "2番", "3番", "わからない", "その他の音"]);
});

test("a number in front of a text goes on without the text; quantities and other texts are left alone", async ({ page }) => {
  await openWith(page, [
    { type: "radio", title: "高さ", options: ["① 高い"] },
    { type: "radio", title: "周波数", options: ["1 kHz", "2 kHz"] },
    { type: "radio", title: "聞こえ", options: ["はい", "いいえ"] },
  ]);
  await id(page, "q-card-1").locator("[data-testid=opt-add]").click();
  await page.keyboard.type("低い");
  expect(await labels(page, 0)).toEqual(["① 高い", "② 低い"]);
  await id(page, "q-card-2").locator("[data-testid=opt-add]").click();
  await id(page, "q-card-3").locator("[data-testid=opt-add]").click();
  expect(await labels(page, 1)).toEqual(["1 kHz", "2 kHz", "選択肢 3"]);
  expect(await labels(page, 2)).toEqual(["はい", "いいえ", "選択肢 3"]);
});

test("the rows of a grid: Enter goes on to the second row it was made with", async ({ page }) => {
  await openWith(page, [{ type: "grid", title: "各音の聞こえ方", rows: ["行 1", "行 2"], cols: ["列 1", "列 2"] }]);
  await id(page, "row-1").click();
  await page.keyboard.type("音A");
  await page.keyboard.press("Enter");
  await expect(id(page, "row-2")).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await labels(page, 0, "rows")).toEqual(["音A", "音B", "音C"]);
  await id(page, "col-1").click();
  await page.keyboard.type("高い");
  await page.keyboard.press("Enter");
  await expect(id(page, "col-2")).toBeFocused();
  expect(await selected(page)).toBe("列 2");
  await page.keyboard.type("低い");
  expect(await labels(page, 0, "cols")).toEqual(["高い", "低い"]);
});

test("new and copied questions go on too, and never repeat a title that is there", async ({ page }) => {
  await openWith(page, [{ type: "radio", title: "1番の音は、いくつの流れに聞こえましたか", options: ["1つ", "2つ"] }]);
  await id(page, "q-card-1").click();
  await id(page, "q-card-1").locator("[data-testid=item-copy]").click();
  await id(page, "q-card-2").locator("[data-testid=item-copy]").click();
  expect(await titles(page)).toEqual([1, 2, 3].map(n => `${n}番の音は、いくつの流れに聞こえましたか`));
  await id(page, "q-card-1").locator("[data-testid=item-copy]").click();   // 2番 is there: the copy keeps its title
  expect((await titles(page))[1]).toBe("1番の音は、いくつの流れに聞こえましたか");

  await openWith(page, [{ type: "short", title: "1番" }, { type: "short", title: "2番" }]);
  await id(page, "q-card-2").click();
  await id(page, "add-question").click();
  await id(page, "add-type-short").click();
  expect(await titles(page)).toEqual(["1番", "2番", "3番"]);
  expect(await selected(page)).toBe("3番");
  await page.keyboard.type("感想");
  expect(await titles(page)).toEqual(["1番", "2番", "感想"]);
});

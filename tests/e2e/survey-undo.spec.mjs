// 元に戻す・やり直す in the survey editor: ⌘/Ctrl + Z and ⌘/Ctrl + Shift + Z, also inside its text boxes, and the
// buttons ↶ ↷ (beside the tabs; on phones in the dock). Which changes make one step: server/test/history.test.mjs
import { test, expect } from "@playwright/test";

const PAUSE = 1150;                                      // longer than the pause that ends a step of typing (1 s)
const id = (page, name) => page.locator(`[data-testid=${name}]`);
const titles = page => page.evaluate(async () => (await window.psychoacousticsSurvey.getDraft()).form.items.map(it => it.title));
const labels = page => page.evaluate(async () => ((await window.psychoacousticsSurvey.getDraft()).form.items[0].options || []).map(o => o.label));

async function openEditor(page) {
  await page.goto("survey/edit.html");
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  // ⌘ or Ctrl, as the page reads this browser (survey/keys.js isMac)
  const mod = await page.evaluate(async () => (await import(new URL("keys.js", location.href).href)).isMac() ? "Meta" : "Control");
  return { undo: () => page.keyboard.press(`${mod}+z`), redo: () => page.keyboard.press(`${mod}+Shift+z`) };
}

test("typing goes back a step at a time in its own box, and forward again; the cursor stays in it", async ({ page }) => {
  const key = await openEditor(page);
  await expect(id(page, "tb-undo")).toBeDisabled();
  await expect(id(page, "tb-redo")).toBeDisabled();
  const box = id(page, "form-title");
  await box.click();
  await box.pressSequentially("聴力の");
  await page.waitForTimeout(PAUSE);
  await box.pressSequentially("復習");
  await expect(id(page, "tb-undo")).toBeEnabled();

  await key.undo();
  await expect(box).toHaveValue("聴力の");
  await expect(box).toBeFocused();
  await key.undo();
  await expect(box).toHaveValue("");
  await expect(id(page, "tb-undo")).toBeDisabled();
  await key.undo();                                      // nothing left: stays as it is
  await expect(box).toHaveValue("");
  await key.redo();
  await key.redo();
  await expect(box).toHaveValue("聴力の復習");
  await expect(id(page, "tb-redo")).toBeDisabled();
  await box.pressSequentially("（1）");                   // the cursor is at the end of what came back
  await expect(box).toHaveValue("聴力の復習（1）");
});

test("options, moving, copying and deleting items each come back; what was undone is kept after a reload", async ({ page }) => {
  const key = await openEditor(page);
  const title = id(page, "item-title");
  await title.first().fill("1番の音");
  const option = page.locator(".sve-opt-label");
  await option.first().fill("高い");
  await option.first().press("Enter");
  await page.keyboard.type("低い");
  expect(await labels(page)).toEqual(["高い", "低い"]);

  const before = await titles(page);
  await id(page, "item-copy").first().click();
  await expect(title.nth(1)).toHaveValue("2番の音");       // a copy goes on with the number (survey-series.spec.mjs)
  await title.nth(1).fill("雑音の中の音");
  await id(page, "item-up").nth(1).click();
  await expect(title.first()).toHaveValue("雑音の中の音");
  await id(page, "item-delete").first().click();
  await expect(title).toHaveCount(1);

  await key.undo();
  await expect(title.first()).toHaveValue("雑音の中の音");  // deleted
  await key.undo();
  await expect(title.nth(1)).toHaveValue("雑音の中の音");   // moved
  await key.undo();
  await expect(title.nth(1)).toHaveValue("2番の音");       // renamed
  await key.undo();
  expect(await titles(page)).toEqual(before);            // copied
  await key.undo();
  await expect.poll(() => labels(page)).toEqual(["高い", ""].map((l, i) => l || expect.any(String)));
  await key.redo();
  await expect.poll(() => labels(page)).toEqual(["高い", "低い"]);

  await page.reload();
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  expect(await labels(page)).toEqual(["高い", "低い"]);
  await expect(id(page, "tb-undo")).toBeDisabled();        // a page just opened has no steps
});

test("the buttons do the same as the keys, and a new change clears やり直す", async ({ page }) => {
  await openEditor(page);
  const title = id(page, "item-title").first();
  await title.fill("音の高さ");
  await id(page, "item-required").first().click();
  await id(page, "tb-undo").click();
  await expect(title).toHaveValue("音の高さ");
  await id(page, "tb-undo").press("Enter");
  await expect(title).toHaveValue("");
  await expect(id(page, "tb-undo")).toBeDisabled();
  await expect(id(page, "tb-redo")).toBeFocused();         // the focus does not get lost with the button that went off
  await id(page, "tb-redo").click();
  await expect(title).toHaveValue("音の高さ");
  await title.fill("音の大きさ");
  await expect(id(page, "tb-redo")).toBeDisabled();
});

test("going back past 新規作成 brings back the survey before it, its settings and its saved copy", async ({ page }) => {
  const key = await openEditor(page);
  await id(page, "form-title").fill("第1回の復習");
  await id(page, "tab-settings").click();
  await id(page, "opt-class").fill("第1回");
  await id(page, "opt-days").fill("300");
  await id(page, "opt-class").focus();                     // left: brought to the most days there are
  await expect(id(page, "opt-days")).toHaveValue("90");
  const savedId = await page.evaluate(async () => (await window.psychoacousticsSurvey.saveToBrowser()).id);

  await id(page, "tb-new").click();
  await id(page, "form-title").fill("第2回の復習");
  await key.undo();
  await expect(id(page, "form-title")).toHaveValue("");
  await key.undo();
  await expect(id(page, "form-title")).toHaveValue("第1回の復習");
  await expect(id(page, "opt-class")).toHaveValue("第1回");
  const d = await page.evaluate(() => window.psychoacousticsSurvey.getDraft());
  expect(d.saved.id).toBe(savedId);
  expect(d.unsaved).toBe(false);

  await key.undo();                                        // the number, typing and its correction together
  await expect(id(page, "panel-settings")).toBeVisible();
  await expect(id(page, "opt-days")).toHaveValue("30");
  await expect(id(page, "opt-class")).toHaveValue("第1回");
  await key.undo();
  await expect(id(page, "opt-class")).toHaveValue("");
});

test("on a phone the two buttons are in the dock, and give way to a message", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openEditor(page);
  await expect(id(page, "tb-undo")).toBeHidden();
  await expect(id(page, "dock-undo")).toBeVisible();
  await id(page, "item-title").first().fill("音の高さ");
  await id(page, "item-delete").first().click();
  await expect(id(page, "msg-undo")).toBeVisible();
  await expect(id(page, "dock-undo")).toBeHidden();
  await id(page, "msg-undo").click();
  await expect(id(page, "item-title").first()).toHaveValue("音の高さ");
  await expect(id(page, "dock-undo")).toBeVisible({ timeout: 8000 });
  await id(page, "dock-undo").click();
  await expect(id(page, "item-title").first()).toHaveValue("");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

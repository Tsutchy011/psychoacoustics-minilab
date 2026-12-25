// 新規作成 in the survey editor, and what 作成・配布 on the top page opens: an empty survey. A draft that is neither
// saved nor handed out is asked about before it is put away.   npm run test:e2e
import { test, expect } from "@playwright/test";

const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const title = page => page.locator("[data-testid=form-title]");
const undo = page => page.locator("[data-testid=dock-message] .sve-undo");

test("作成・配布 opens an empty survey; a reload keeps what was written, and unsaved work is asked about", async ({ page }) => {
  await page.goto("./");
  await page.locator("#surveyMake").click();
  await ready(page);
  expect(new URL(page.url()).hash).toBe("");
  await expect(title(page)).toHaveValue("");
  await title(page).fill("聴力の復習");
  await page.reload();
  await ready(page);
  await expect(title(page)).toHaveValue("聴力の復習");

  await page.goto("./");
  await page.locator("#surveyMake").click();
  await ready(page);
  await expect(page.locator("[data-testid=ask-save]")).toBeVisible();
  await expect(title(page)).toHaveValue("聴力の復習");
  await page.locator("#askDiscard").click();
  await expect(title(page)).toHaveValue("");
  await undo(page).click();
  await expect(title(page)).toHaveValue("聴力の復習");
});

test("新規作成 comes first in the toolbar; a survey handed out as it is now makes way without a question", async ({ page }) => {
  await page.goto("survey/edit.html");
  await ready(page);
  await expect(page.locator(".sve-toolbar button").first()).toHaveAttribute("data-testid", "tb-new");
  await title(page).fill("配布済みのアンケート");
  await page.locator("[data-testid=tab-settings]").click();
  await page.locator("[data-testid=opt-class]").fill("第1回");
  await page.locator("[data-testid=tb-distribute]").click();
  await page.locator("[data-testid=distribute]").click();
  await page.waitForURL(/share\.html/);

  await page.goto("survey/edit.html");
  await ready(page);
  await expect(title(page)).toHaveValue("配布済みのアンケート");
  await page.locator("[data-testid=tb-new]").click();
  await expect(page.locator("[data-testid=ask-save]")).toBeHidden();
  await expect(title(page)).toHaveValue("");
  await expect(page.locator("[data-testid=opt-class]")).toHaveValue("");
  await undo(page).click();
  await expect(title(page)).toHaveValue("配布済みのアンケート");
  await expect(page.locator("[data-testid=opt-class]")).toHaveValue("第1回");
});

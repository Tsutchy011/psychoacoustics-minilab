// 新規作成 in the survey editor, and what ［＋ 新しく作る］ on the top page opens: an empty survey. What was being written stays
// among the drafts by itself, and Undo brings it back.   npm run test:e2e
import { test, expect } from "@playwright/test";

const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const title = page => page.locator("[data-testid=form-title]");
const undo = page => page.locator("[data-testid=dock-message] .sve-undo");

test("新しく作る opens an empty survey; a reload keeps what was written, and unsaved work stays among the drafts", async ({ page }) => {
  await page.goto("./#my");
  await page.locator("[data-testid=start-survey]").click();
  await ready(page);
  expect(new URL(page.url()).hash).toBe("");
  await expect(title(page)).toHaveValue("");
  await title(page).fill("聴力の復習");
  await page.reload();
  await ready(page);
  await expect(title(page)).toHaveValue("聴力の復習");

  await page.goto("./");
  await page.locator("[data-testid=ws-new]").click();
  await page.locator("[data-testid=new-survey]").click();
  await ready(page);
  await expect(page.locator("[data-testid=ask-save]")).toBeHidden();
  await expect(title(page)).toHaveValue("");
  await expect.poll(() => page.locator("[data-testid=dock-message]").evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, ""))).toContain("「聴力の復習」は下書きに残しています");
  await undo(page).click();
  await expect(title(page)).toHaveValue("聴力の復習");
  // Listed once, whichever way it was put away
  await page.goto("./");
  await expect(page.locator("#my .item")).toHaveCount(1);
  await expect(page.locator("#my .item")).toContainText("聴力");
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

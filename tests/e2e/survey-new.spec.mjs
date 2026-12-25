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

test("配布・QR before handing out: a page of its own, read from its top; what is allowed but seldom meant is said there", async ({ page, browser, baseURL }) => {
  const id = (p, name) => p.locator(`[data-testid=${name}]`), list = p => id(p, "check-list").evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, ""));
  await page.setViewportSize({ width: 1200, height: 860 });
  await page.goto("survey/edit.html");
  await ready(page);
  await id(page, "tb-distribute").click();                                      // nothing is written yet, and nothing is missed
  expect(await list(page)).toBe("タイトルや質問文を入力すると、ここで配布前の確認ができます。");
  await id(page, "view-edit").click();
  await title(page).fill("第13回 ふりかえり");
  await page.evaluate(() => scrollTo(0, 300));
  await id(page, "tb-distribute").click();
  expect(await list(page)).toMatch(/^✓ 配布できる状態です。.*質問文が未入力の質問があります（1）.*選択肢が1つだけの質問があります（1）/);
  await expect(id(page, "distribute")).toBeFocused();
  await expect(id(page, "tb-new")).toBeHidden();                               // the tools for editing, and the note about the draft
  await expect(id(page, "draft-note")).toBeHidden();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await id(page, "check-list").locator("button").first().click();              // to the question without text
  await expect(id(page, "tb-new")).toBeVisible();
  await expect(id(page, "draft-note")).toBeVisible();
  await expect(id(page, "item-title").first()).toBeFocused();
  await id(page, "item-title").first().fill("今日の内容は理解できましたか。");
  await id(page, "opt-add").first().click();
  await id(page, "status-chip").click();
  expect(await list(page)).toBe("✓ 配布できる状態です。");
  await expect(id(page, "distribute")).toBeFocused();

  // On a phone the button is further down: the page still starts at its top
  const phone = await browser.newContext({ baseURL, viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, locale: "ja-JP" }), p = await phone.newPage();
  await p.goto("survey/edit.html");
  await ready(p);
  await title(p).fill("第13回 ふりかえり");
  await p.evaluate(() => scrollTo(0, 300));
  await id(p, "tb-distribute").click();
  await expect(id(p, "distribute")).toBeVisible();
  expect(await p.evaluate(() => scrollY)).toBe(0);
  await phone.close();
});

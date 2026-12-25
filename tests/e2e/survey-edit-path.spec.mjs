// The way back to a survey that was made before: the rows of 授業・マイ教材 (js/workspace-view.js) and 編集 on the pages of
// share.html; and the two ways of changing one that is handed out, both in the editor (survey/edit.js): its words under the
// same QR code, or a copy with a new one. Surveys are handed out on the local server.   npm run test:e2e
import { test, expect } from "@playwright/test";

const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const id = (page, name) => page.locator(`[data-testid=${name}]`);
const title = page => id(page, "form-title");
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").replace(/\s+/g, " ").trim());
const q = (n, text) => ({ id: "q" + n, type: "short", title: text, required: false, vis: "teacher" });
const listed = page => page.locator("#my .item");
const off = locator => expect(locator).toHaveAttribute("aria-disabled", "true"), on = locator => expect(locator).toHaveAttribute("aria-disabled", "false");
const FORM = name => ({ v: 1, title: name, desc: "", quiz: { on: false, show: "teacher" }, items: [q(1, "今日の感想を書いてください。")] });

/** Write a survey in the editor and hand it out there; the page is then its 配布・QR. → its code */
async function handOut(page, name) {
  await page.goto("survey/edit.html#new");
  await ready(page);
  await title(page).fill(name);
  await page.locator(".sve-item .sve-title").first().fill("よく分かった内容を書いてください。");
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(/share\.html#open=/);
  await expect(id(page, "edit-survey")).toBeVisible();
  return new URL(page.url()).hash.match(/open=(\w{7})/)[1];
}

test("授業・マイ教材 lists the survey being written and the saved ones, and each goes back to the editor", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("#my")).toBeHidden();              // nothing made yet: no list
  const at = Date.now();
  await page.evaluate(([forms, now]) => {
    localStorage.setItem("pc.survey.library", JSON.stringify({ v: 2, current: "s", subjects: [{ id: "s", name: "聴覚心理学", created_at: 1 }],
      surveys: forms.map((form, i) => ({ id: "f" + i, subject: "s", title: form.title, saved_at: now - i * 1000, form })) }));
  }, [["第1回", "第2回", "第3回", "第4回", "第5回"].map(FORM), at]);
  await page.goto("survey/edit.html");
  await ready(page);
  await title(page).fill("第6回 作成中");

  await page.goto("./");
  const rows = listed(page);
  await expect(rows).toHaveCount(6);
  expect(await plainText(id(page, "item-editor"))).toMatch(/^アンケート\s*下書き\s*第6回 作成中.*に編集\s*編集\s*配布する$/);
  expect(await plainText(id(page, "item-f0"))).toMatch(/^アンケート\s*下書き\s*第1回.*編集\s*配布する$/);
  await id(page, "item-edit-editor").click();
  await ready(page);
  await expect(title(page)).toHaveValue("第6回 作成中");

  // Another one in its place: the draft was only there, and is kept among the saved ones by itself
  await page.goto("./");
  await id(page, "item-edit-f1").click();
  await ready(page);
  expect(new URL(page.url()).hash).toBe("");
  await expect(id(page, "ask-save")).toBeHidden();
  await expect(title(page)).toHaveValue("第2回");

  // Now both are among the saved ones, and the one in the editor, as it was saved, is listed once.
  await page.goto("./");
  await expect(rows).toHaveCount(6);
  await expect(id(page, "item-editor")).toHaveCount(0);
  const kept = rows.filter({ hasText: "作成中" });
  await expect(kept).toHaveCount(1);
  await kept.locator("a").first().click();
  await ready(page);
  await expect(title(page)).toHaveValue("第6回 作成中");
  // Changed after saving: its row has the changes, and there is no second one.
  await page.goto("./");
  await id(page, "item-edit-f1").click();
  await ready(page);
  await title(page).fill("第2回（改訂）");
  await page.goto("./");
  expect(await plainText(id(page, "item-f1"))).toMatch(/第2回（改訂）.*編集\s*配布する$/);
  await expect(rows).toHaveCount(6);
});

test("編集 on a survey handed out: the wording in place, or a copy with a new link; the editor says which one it shows", async ({ page, baseURL }) => {
  const sid = await handOut(page, "第11回 ふりかえり");

  // Handed out as it is: one row of 授業・マイ教材, with 編集, and no longer a draft besides.
  await page.goto("./");
  await expect(listed(page)).toHaveCount(1);
  await id(page, `mine-edit-${sid}`).click();
  await ready(page);
  expect(new URL(page.url()).hash).toBe("");                   // a reload goes on with what is there
  await expect(title(page)).toHaveValue("第11回 ふりかえり");
  await expect(id(page, "out-note")).toBeVisible();
  expect(await plainText(id(page, "out-note"))).toContain(`参加コード ${sid}`);
  await expect(page.locator("#editPack")).toHaveCount(0);

  // The first way: the words, under the same QR code. Until they are applied, the students have the old ones, and the list says so.
  const apply = id(page, "out-apply");
  await off(apply);
  await title(page).fill("第11回 振り返り");
  await on(apply);
  await page.goto("./");
  expect(await plainText(listed(page))).toContain("反映していない変更があります");
  await id(page, `mine-edit-${sid}`).click();
  await ready(page);
  await expect(title(page)).toHaveValue("第11回 振り返り");
  const asked = async () => (await (await page.request.get(new URL(`v1/sessions/${sid}`, baseURL).href)).json()).form.title;
  expect(await asked()).toBe("第11回 ふりかえり");
  await apply.click();
  await off(apply);
  expect(await asked()).toBe("第11回 振り返り");

  // 集計 and back: the same survey, with the words as they are now
  await id(page, "view-results").click();
  await expect(page.locator("#liveTitle")).toContainText("第11回 振り返り");
  await id(page, "edit-survey").click();
  await ready(page);
  await expect(title(page)).toHaveValue("第11回 振り返り");
  await off(apply);

  // The second way: a copy in the editor, handed out with a link of its own. The one it is of needs no question.
  await id(page, "edit-copy").click();
  await expect(id(page, "ask-save")).toBeHidden();
  await expect(title(page)).toHaveValue("第11回 振り返り");
  await expect.poll(() => plainText(id(page, "out-note"))).toContain("コピーです");
  await expect(apply).toHaveCount(0);
  await title(page).fill("第12回 振り返り");
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(url => /share\.html/.test(url.href) && !url.hash.includes(sid));
  await expect(page.locator("#liveTitle")).toContainText("第12回 振り返り");
  await page.goto("./");
  await expect(listed(page)).toHaveCount(2);
  await expect(page.locator("#my .item[data-state=live]")).toHaveCount(2);

  // 新規作成 takes the note away, and Undo brings it back with the survey.
  await page.goto("survey/edit.html");
  await ready(page);
  await expect(id(page, "out-note")).toBeVisible();
  await id(page, "tb-new").click();
  await expect(id(page, "ask-save")).toBeHidden();
  await expect(id(page, "out-note")).toBeHidden();
  await page.locator("[data-testid=dock-message] .sve-undo").click();
  await expect(title(page)).toHaveValue("第12回 振り返り");
  await expect(id(page, "out-note")).toBeVisible();
});

test("a survey changed after handing out is listed as such; the wording corrected under the same QR code does not count", async ({ page }) => {
  const sid = await handOut(page, "第11回 質問");
  await id(page, "edit-survey").click();
  await ready(page);
  await title(page).fill("第11回 質問（訂正）");
  await id(page, "out-apply").click();
  await off(id(page, "out-apply"));
  await page.goto("./");
  await expect(id(page, `mine-open-${sid}`)).toBeVisible();
  await expect(listed(page)).toHaveCount(1);

  // One question more is another survey: it needs a new QR code, and has a row of its own
  await page.goto("survey/edit.html");
  await ready(page);
  await title(page).fill("第11回 質問 その2");
  await id(page, "add-section").click();
  await expect(id(page, "out-apply")).toHaveCount(0);
  await expect(id(page, "tb-distribute")).toBeVisible();
  await page.goto("./");
  await expect(listed(page)).toHaveCount(2);
  expect(await plainText(id(page, "item-editor"))).toMatch(/第11回 質問 その2.*配布後に変更あり.*編集\s*配布する$/);
  await id(page, "ws-new").click();
  await id(page, "new-survey").click();
  await ready(page);
  await expect(title(page)).toHaveValue("");
  await page.goto("./");                                       // it was only there: not thrown away
  await expect(listed(page)).toHaveCount(2);
  await expect(listed(page).filter({ hasText: "その2" })).toHaveCount(1);
});

test("a survey inside a lesson pack: a copy of it takes its place through the pack's own 編集, under the same link", async ({ page, context }) => {
  const first = await handOut(page, "第11回 質問"), second = await handOut(page, "第11回 ふりかえり");
  await page.goto("share.html#exp=pack");
  await id(page, "pack-title").fill("第11回 聴覚心理学");
  await id(page, "pack-add-mine").click();
  await id(page, `pack-pick-${first}`).click();
  await id(page, `pack-pick-${second}`).click();
  await id(page, "pack-riape-none").check();
  await id(page, "pack-publish").click();
  await expect(id(page, "pack-code")).toBeVisible();
  const pack = (await id(page, "pack-code").textContent()).trim();

  await id(page, "view-results").click();
  await id(page, "pack-open-1").click();
  await id(page, "step-edit").click();
  await ready(page);
  await expect(page.locator("#editPack")).toBeVisible();       // it says what to do about the pack
  await id(page, "edit-copy").click();
  await expect.poll(() => plainText(id(page, "out-note"))).toContain("コピーです");
  await title(page).fill("第11回 質問（改訂）");
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(url => /share\.html/.test(url.href) && !url.hash.includes(first));
  const third = new URL(page.url()).hash.match(/open=(\w{7})/)[1];

  await page.goto("./");
  await id(page, `mine-edit-${pack}`).click();
  await expect(id(page, "pack-step-1-name")).toHaveValue("第11回 質問");
  await id(page, "pack-step-1-remove").click();
  await id(page, "pack-add-mine").click();
  await id(page, `pack-pick-${third}`).click();
  await expect(id(page, "pack-step-2-name")).toHaveValue("第11回 質問（改訂）");
  await id(page, "pack-publish").click();
  await expect(id(page, "pack-code")).toHaveText(pack);
  expect(await plainText(id(page, "pack-steps"))).toContain("第11回 質問（改訂）");

  const student = await context.newPage();
  await student.goto(`lesson.html?p=${pack}`);
  await expect(id(student, "lesson-steps").locator("li").nth(1)).toContainText("第11回");
  expect(await plainText(id(student, "lesson-steps"))).toContain("第11回 質問（改訂）");
});

test("back to the editor as the browser kept it: it can hand out again, and says that its survey was handed out", async ({ page }) => {
  await page.goto("survey/edit.html");
  await ready(page);
  await title(page).fill("第11回");
  await page.locator(".sve-item .sve-title").first().fill("質問を書いてください。");
  await id(page, "tab-distribute").click();
  let answered;
  const left = new Promise(done => { answered = done; });
  await page.route("**/share.html", async route => { await route.fulfill({ status: 204 }); answered(); });   // no page comes: this one stays as it is left
  await id(page, "distribute").click();
  await expect(id(page, "distribute")).toBeDisabled();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("pc.sessions") || "[]").length === 1);
  await left;                                                                    // asked for, not only about to be
  await page.unroute("**/share.html");
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(id(page, "distribute")).toBeEnabled();
  await expect(id(page, "out-note")).toBeVisible();
  await expect(title(page)).toHaveValue("第11回");
  await id(page, "distribute").click();
  await page.waitForURL(/share\.html#open=/);
});

test("an AI answer taken into the editor and not saved stays when 新しく作る opens another", async ({ page }) => {
  await page.goto("survey/edit.html");
  await ready(page);
  await page.evaluate(form => window.psychoacousticsSurvey.load(form, { mode: "replace" }), FORM("AI が作ったアンケート"));
  await expect(title(page)).toHaveValue("AI が作ったアンケート");
  await page.goto("./");
  expect(await plainText(id(page, "item-editor"))).toContain("AI が作ったアンケート");
  await id(page, "ws-new").click();
  await id(page, "new-survey").click();
  await ready(page);
  await expect(title(page)).toHaveValue("");
  await page.goto("./");
  await expect(listed(page)).toHaveCount(1);
  await listed(page).locator("a").first().click();
  await ready(page);
  await expect(title(page)).toHaveValue("AI が作ったアンケート");
});

for (const [name, size] of [["a small window", { width: 1100, height: 640 }], ["a phone", { width: 375, height: 667 }]]) {
  test(`開く・取り込む: the saved surveys first, and all of the panel can be reached in ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("./");
    await page.evaluate(forms => {
      localStorage.setItem("pc.survey.library", JSON.stringify({ v: 2, current: "s", subjects: [{ id: "s", name: "聴覚心理学", created_at: 1 }],
        surveys: forms.map((form, i) => ({ id: "f" + i, subject: "s", title: form.title, saved_at: 1000 - i, form })) }));
    }, Array.from({ length: 8 }, (_, i) => FORM(`第${i + 1}回`)));
    await page.goto("survey/edit.html");
    await ready(page);
    await id(page, "tb-open").click();
    const panel = id(page, "open-panel"), rows = page.locator("#savedList li");
    await expect(rows.first().locator(".sve-open")).toBeFocused();
    await expect(rows).toHaveCount(4);
    const box = await panel.boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    await id(page, "open-ai").scrollIntoViewIfNeeded();
    const last = await id(page, "open-ai").boundingBox();
    expect(last.y + last.height).toBeLessThanOrEqual(size.height);

    // The other actions are behind ⋯, one survey at a time.
    await id(page, "saved-more").click();
    await expect(rows).toHaveCount(8);
    await expect(rows.nth(4).locator(".sve-open")).toBeFocused();
    await rows.nth(1).locator("[data-testid=saved-acts]").click();
    await rows.nth(1).locator(".sve-ren").click();
    await rows.nth(1).locator("input").fill("第2回（名前を変更）");
    await page.keyboard.press("Enter");
    expect(await plainText(rows.nth(1).locator(".what"))).toBe("第2回（名前を変更）");
    await rows.nth(1).locator(".sve-open").click();
    await expect(panel).toBeHidden();
    await expect(title(page)).toHaveValue("第2回");
  });
}

// The way back to a survey that was made before: 作成中・保存したアンケート and 編集 on the top page (survey/resume.js,
// js/home.js), the two ways of 編集 on the results page (share.html), and the editor's note that its survey was handed
// out. Surveys are handed out on the local server.   npm run test:e2e
import { test, expect } from "@playwright/test";

const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const id = (page, name) => page.locator(`[data-testid=${name}]`);
const title = page => id(page, "form-title");
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").replace(/\s+/g, " ").trim());
const q = (n, text) => ({ id: "q" + n, type: "short", title: text, required: false, vis: "teacher" });
const FORM = name => ({ v: 1, title: name, desc: "", quiz: { on: false, show: "teacher" }, items: [q(1, "今日の感想を書いてください。")] });

/** Write a survey in the editor and hand it out there; the page is then the results page. → its code */
async function handOut(page, name) {
  await page.goto("survey/edit.html");
  await ready(page);
  await title(page).fill(name);
  await page.locator(".sve-item .sve-title").first().fill("よく分かった内容を書いてください。");
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(/share\.html#open=/);
  await expect(id(page, "edit-survey")).toBeVisible();
  return new URL(page.url()).hash.match(/open=(\w{7})/)[1];
}

test("the top page lists the survey being written and the saved ones, and each goes back to the editor", async ({ page }) => {
  await page.goto("./");
  await expect(id(page, "home-forms")).toBeHidden();          // nothing made yet: no list
  const at = Date.now();
  await page.evaluate(([forms, now]) => {
    localStorage.setItem("pc.survey.library", JSON.stringify({ v: 2, current: "s", subjects: [{ id: "s", name: "聴覚心理学", created_at: 1 }],
      surveys: forms.map((form, i) => ({ id: "f" + i, subject: "s", title: form.title, saved_at: now - i * 1000, form })) }));
  }, [["第1回", "第2回", "第3回", "第4回", "第5回"].map(FORM), at]);
  await page.goto("survey/edit.html");
  await ready(page);
  await title(page).fill("第6回 作成中");

  await page.goto("./");
  const rows = page.locator("#formsList li");
  await expect(rows).toHaveCount(3);
  expect(await plainText(rows.nth(0))).toMatch(/^第6回 作成中.*作成中.*編集を続ける$/);
  expect(await plainText(rows.nth(1))).toMatch(/^第1回.*保存.*編集$/);
  await page.locator("#formsMore").click();
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(3).locator("a")).toBeFocused();

  await id(page, "form-draft").locator("a").click();
  await ready(page);
  await expect(title(page)).toHaveValue("第6回 作成中");

  // Another one in its place: the draft is only there, so it is asked about first.
  await page.goto("./");
  await id(page, "form-saved-f1").locator("a").click();
  await ready(page);
  expect(new URL(page.url()).hash).toBe("");
  await expect(id(page, "ask-save")).toBeVisible();
  await page.locator("#askSave").click();
  await expect(title(page)).toHaveValue("第2回");

  // Now both are among the saved ones, and the one in the editor, saved as it is, is listed once.
  await page.goto("./");
  await expect(id(page, "form-draft")).toHaveCount(0);
  await page.locator("#formsMore").click();
  await expect(rows).toHaveCount(6);
  // Changed after saving: its row is the draft's.
  await id(page, "form-saved-f1").locator("a").click();
  await ready(page);
  await title(page).fill("第2回（改訂）");
  await page.goto("./");
  expect(await plainText(id(page, "form-draft"))).toMatch(/^第2回（改訂）.*保存後に変更あり.*編集を続ける$/);
  await expect(id(page, "form-saved-f1")).toHaveCount(0);
});

test("編集 on a survey handed out: the wording in place, or a copy with a new link; the editor says which one it shows", async ({ page }) => {
  const sid = await handOut(page, "第11回 ふりかえり");

  // Handed out as it is: on the top page it is among the links, with 編集, and no longer something to go on with.
  await page.goto("./");
  await expect(id(page, "home-forms")).toBeHidden();
  await id(page, `mine-edit-${sid}`).click();
  await expect(id(page, "edit-card")).toBeVisible();
  await expect(page.locator("#editHead")).toBeFocused();
  expect(new URL(page.url()).hash).toBe(`#open=${sid}`);       // a reload shows the results
  await expect(page.locator("#editPack")).toBeHidden();
  await id(page, "edit-close").click();
  await expect(id(page, "edit-card")).toBeHidden();
  await expect(id(page, "edit-survey")).toBeFocused();

  // The first way: the words, on the same page
  await id(page, "edit-survey").click();
  await id(page, "fix-words").click();
  await expect(id(page, "edit-card")).toBeHidden();
  await id(page, "fix-form-title").fill("第11回 振り返り");
  await id(page, "fix-save").click();
  await expect(page.locator("#fixCard")).toBeHidden();
  await expect(page.locator("#liveTitle")).toContainText("第11回 振り返り");

  // The draft it came from says that it was handed out, and leads to the same two places.
  await page.goto("survey/edit.html");
  await ready(page);
  await expect(id(page, "out-note")).toBeVisible();
  expect(await plainText(id(page, "out-note"))).toContain(`参加コード ${sid}`);
  await id(page, "out-words").click();
  await expect(id(page, "fix-form-title")).toHaveValue("第11回 振り返り");
  await id(page, "fix-cancel").click();
  await expect(id(page, "edit-survey")).toBeFocused();

  // The second way: a copy in the editor, handed out with a link of its own. The draft, handed out before, needs no question.
  await id(page, "edit-survey").click();
  await id(page, "edit-copy").click();
  await ready(page);
  await expect(id(page, "ask-save")).toBeHidden();
  await expect(title(page)).toHaveValue("第11回 振り返り");
  expect(await plainText(id(page, "out-note"))).toContain("コピーです");
  await expect(id(page, "out-words")).toHaveCount(0);
  await title(page).fill("第12回 振り返り");
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(url => /share\.html/.test(url.href) && !url.hash.includes(sid));
  await expect(page.locator("#liveTitle")).toContainText("第12回 振り返り");
  await page.goto("./");
  await expect(page.locator("#mineList li")).toHaveCount(2);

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

test("a survey changed after handing out is listed as such; the wording corrected on the results page does not count", async ({ page }) => {
  const sid = await handOut(page, "第11回 質問");
  await id(page, "edit-survey").click();
  await id(page, "fix-words").click();
  await id(page, "fix-form-title").fill("第11回 質問（訂正）");
  await id(page, "fix-save").click();
  await expect(page.locator("#fixCard")).toBeHidden();
  await page.goto("./");
  await expect(id(page, `mine-open-${sid}`)).toBeVisible();
  await expect(id(page, "home-forms")).toBeHidden();

  await page.goto("survey/edit.html");
  await ready(page);
  await title(page).fill("第11回 質問 その2");
  await page.goto("./");
  expect(await plainText(id(page, "form-draft"))).toMatch(/配布後に変更あり.*編集を続ける$/);
  await page.locator("#surveyMake").click();
  await ready(page);
  await expect(id(page, "ask-save")).toBeVisible();            // it is only there: not thrown away unasked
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

  await id(page, "pack-open-1").click();
  await id(page, "edit-survey").click();
  await expect(page.locator("#editPack")).toBeVisible();       // it says what to do about the pack
  await id(page, "edit-copy").click();
  await ready(page);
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

test("an AI answer taken into the editor and not saved is asked about by 作成・配布", async ({ page }) => {
  await page.goto("survey/edit.html");
  await ready(page);
  await page.evaluate(form => window.psychoacousticsSurvey.load(form, { mode: "replace" }), FORM("AI が作ったアンケート"));
  await expect(title(page)).toHaveValue("AI が作ったアンケート");
  await page.goto("./");
  expect(await plainText(id(page, "form-draft"))).toContain("AI が作ったアンケート");
  await page.locator("#surveyMake").click();
  await ready(page);
  await expect(id(page, "ask-save")).toBeVisible();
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

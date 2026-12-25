// The waiting page before a section (「しばらくお待ちください」) in real browsers: the switch in the editor
// (survey/edit.js flowRow), the students' pages that wait and go on by themselves (survey/answer.js), and the teacher's
// results page that opens the section (js/survey/panel.js).   npm run test:e2e
import { test, expect } from "@playwright/test";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());
const byId = (page, id) => page.locator(`[data-testid=${id}]`);

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
// Sent with the button only (`send`), so the way into a waiting page sends the answers up to it. Those of other surveys
// are with the teacher by then: survey-live.spec.mjs.
const FORM = {
  title: "第11回 聞き取り", quiz: { on: false }, send: "end",
  items: [
    { id: "q1", type: "radio", title: "1つめの音は、どう聞こえましたか。", required: true, vis: "live", options: opt("1つの流れ", "2つの流れ") },
    { id: "s2", type: "section", title: "2つめの音", wait: true, waitNote: "スライドの説明を聞いてから進みます。" },
    { id: "q2", type: "radio", title: "2つめの音は、どう聞こえましたか。", vis: "live", options: opt("1つの流れ", "2つの流れ") },
    { id: "s3", type: "section", title: "", wait: true },
    { id: "q3", type: "paragraph", title: "質問があれば書いてください。", vis: "teacher" },
  ],
};

/** A survey on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, form = FORM) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ exp: "survey", days: 1, config: { title: "第11回", lang: "ja", link: { mode: "none" } }, form }),
  });
  expect(res.ok()).toBe(true);
  return res.json();
}
/** The results page in the teacher's browser, which keeps what it handed out. */
async function openResults(page, sv) {
  await page.goto("./");
  await page.evaluate(s => localStorage.setItem("pc.sessions", JSON.stringify([s])),
    { sid: sv.sid, key: sv.key, exp: "survey", title: "第11回", created_at: Date.now(), expires_at: sv.expires_at, n: 0 });
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(byId(page, "survey-waits")).toBeVisible();
}
const next = page => page.locator(".sva-next");
const choose = (page, i) => page.locator(".sva-q label").nth(i).click();

/** What the button on the results page does, for a test that is about the students' page. */
async function publishOpened(page, baseURL, sv, opened) {
  const res = await page.request.post(new URL(`v1/sessions/${sv.sid}/publish`, baseURL).href, { headers: { "Content-Type": "text/plain" }, data: JSON.stringify({ key: sv.key, opened }) });
  expect(res.ok()).toBe(true);
}
async function answersOf(page, baseURL, sv) {
  const res = await page.request.post(new URL(`v1/sessions/${sv.sid}/results`, baseURL).href, { headers: { "Content-Type": "text/plain" }, data: JSON.stringify({ key: sv.key, since: 0 }) });
  return (await res.json()).items.map(i => i.value);
}

test("students send the answers so far and wait; their pages go on when the teacher opens the section", async ({ page, baseURL, browser }) => {
  const sv = await handOut(page, baseURL);
  const student = await browser.newContext({ locale: "ja-JP" }).then(c => c.newPage());
  await student.goto(new URL(`survey/?s=${sv.sid}`, baseURL).href);

  // The button and the footer say that the answers are sent now; a required question is asked for first
  expect(await plainText(next(student))).toBe("送信して次へ");
  expect(await plainText(student.locator("footer.site p").first())).toContain("［送信して次へ］または［回答を送信］を押したときのみ");
  await next(student).click();
  await expect(byId(student, "survey-wait")).toHaveCount(0);
  await expect(student.locator(".sva-summary")).not.toBeEmpty();
  await choose(student, 1);
  await next(student).click();
  await expect(byId(student, "survey-wait")).toBeVisible();
  expect(await plainText(student.locator("#waitTitle"))).toBe("しばらくお待ちください");
  await expect(student.locator("#waitTitle")).toBeFocused();
  expect(await plainText(byId(student, "wait-note"))).toBe("スライドの説明を聞いてから進みます。");
  expect(await plainText(byId(student, "wait-next"))).toBe("次は「2つめの音」です。教員が開くと、この画面が自動で切り替わります。");
  await expect.poll(() => plainText(byId(student, "wait-part"))).toBe("✓ ここまでの回答を送信しました。");
  await expect(student.locator(".sva-q")).toHaveCount(0);                                   // the next questions stay unseen

  // The teacher sees who waits and the answers so far, and opens the section
  await openResults(page, sv);
  await expect.poll(() => plainText(byId(page, "survey-wait-count-2"))).toBe("待っている学生：1人");
  expect(await plainText(byId(page, "survey-wait-count-3"))).toBe("待っている学生：0人");
  await expect.poll(() => plainText(byId(page, "count-part"))).toBe("完了 0名・回答中 1名");
  expect(await plainText(page.locator("#lastAt"))).toMatch(/^最終受信 \d+:\d+$/);
  await expect(byId(page, "survey-wait-open-2")).toHaveClass(/primary/);
  await expect(byId(page, "survey-wait-open-3")).not.toHaveClass(/primary/);
  await byId(page, "survey-wait-open-2").click();
  await expect(byId(page, "survey-wait-2")).toHaveClass(/open/);
  await expect(byId(page, "survey-wait-open-3")).toHaveClass(/primary/);
  await expect(byId(page, "survey-wait-count-2")).toHaveCount(0);

  // The student's page goes on by itself
  await expect(student.locator(".sva-q")).toHaveCount(1, { timeout: 12_000 });
  expect(await plainText(student.locator("#secTitle"))).toBe("2つめの音");

  // Waiting there again for the students who come later
  await byId(page, "survey-wait-open-2").click();
  await expect(byId(page, "survey-wait-2")).not.toHaveClass(/open/);
  await student.context().close();
});

test("the way through: a reload keeps the place, back and on again, and the whole answers at the end", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await publishOpened(page, baseURL, sv, { s2: 1 });
  await page.goto(`survey/?s=${sv.sid}`);
  await choose(page, 1);
  await next(page).click();                                                                  // open already: no waiting page
  expect(await plainText(page.locator("#secTitle"))).toBe("2つめの音");
  await expect.poll(() => answersOf(page, baseURL, sv)).toEqual(['{">":"s2","q1":"o1"}']);   // but the answers go
  await choose(page, 0);
  await next(page).click();
  expect(await plainText(byId(page, "wait-next"))).toBe("教員が次のページを開くと、この画面が自動で切り替わります。");
  await expect(byId(page, "wait-note")).toHaveCount(0);
  await page.reload();
  await expect(byId(page, "survey-wait")).toBeVisible();
  await byId(page, "wait-back").click();
  await expect(page.locator(".sva-q input").first()).toBeChecked();
  await next(page).click();
  await expect(byId(page, "survey-wait")).toBeVisible();
  await publishOpened(page, baseURL, sv, { s2: 1, s3: 1 });
  await byId(page, "wait-check").click();
  await expect(page.locator(".sva-q textarea")).toBeVisible();
  expect(await plainText(next(page))).toBe("回答を送信");
  await next(page).click();
  await expect(page.locator(".sva-class")).toBeVisible();
  expect(await answersOf(page, baseURL, sv)).toEqual(['{"q1":"o1","q2":"o0"}']);

  // Changing the answers afterwards: no waiting, nothing sent on the way
  await publishOpened(page, baseURL, sv, {});
  await page.reload();
  await page.locator("button", { hasText: "修正" }).first().click();
  expect(await plainText(next(page))).toBe("次へ");
  await next(page).click();
  expect(await plainText(page.locator("#secTitle"))).toBe("2つめの音");
  expect(await answersOf(page, baseURL, sv)).toEqual(['{"q1":"o1","q2":"o0"}']);
});

test("the answers so far go again when the connection is back; a survey closed meanwhile says so", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await page.goto(`survey/?s=${sv.sid}`);
  await choose(page, 0);
  await page.route("**/submit", r => r.abort());
  await page.clock.install();
  await next(page).click();
  await expect.poll(() => plainText(byId(page, "wait-part"))).toBe("ここまでの回答を送信しています…");
  await expect.poll(async () => { await page.clock.runFor(1000); return plainText(byId(page, "wait-part")); }).toContain("まだ送信できていません");
  await page.unroute("**/submit");
  await byId(page, "wait-check").click();
  await expect.poll(() => plainText(byId(page, "wait-part"))).toBe("✓ ここまでの回答を送信しました。");
  await page.request.post(new URL(`v1/sessions/${sv.sid}/update`, baseURL).href, { headers: { "Content-Type": "text/plain" }, data: JSON.stringify({ key: sv.key, open: false }) });
  await byId(page, "wait-check").click();
  await expect.poll(() => plainText(page.locator("#waitTitle"))).toBe("回答受付は終了しました");
  expect(await plainText(byId(page, "wait-part"))).toBe("✓ ここまでの回答を送信しました。");
});

test("the editor: a switch between the sections, a line for the students, undo, and the preview", async ({ page, context }) => {
  await page.goto("survey/edit.html");
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  const items = () => page.evaluate(async () => (await window.psychoacousticsSurvey.getDraft()).form.items);
  const title = byId(page, "item-title");
  await byId(page, "form-title").fill("第11回 聞き取り");
  await title.first().fill("1つめの音は？");
  await page.locator(".sve-opt-label").first().fill("高い");
  await expect(page.locator(".sve-flow")).toHaveCount(0);                                   // one page: nothing between
  await byId(page, "add-section").click();
  await title.nth(1).fill("2つめの音");
  await byId(page, "add-question").click();
  await byId(page, "add-type-short").click();
  await title.nth(2).fill("2つめの音は？");

  // Off at first; not after the last page
  const on = byId(page, "sec-wait-2"), note = byId(page, "sec-wait-note-2");
  await expect(on).not.toBeChecked();
  await expect(page.locator("[data-testid^=sec-wait-]")).toHaveCount(1);
  expect(await plainText(page.locator(".sve-flow .sve-switch"))).toBe("セクション 2 の前に待機画面を表示");
  await on.click();
  await expect(on).toBeChecked();
  await expect(on).toBeFocused();
  await expect(note).toBeVisible();
  await note.fill("スライドの説明を聞いてから進みます。");
  expect((await items())[1]).toMatchObject({ type: "section", title: "2つめの音", wait: true, waitNote: "スライドの説明を聞いてから進みます。" });

  // Undo: the line, then the switch; redo brings both back
  await byId(page, "tb-undo").first().click();
  await expect(note).toHaveValue("");
  await byId(page, "tb-undo").first().click();
  await expect(on).not.toBeChecked();
  expect("wait" in (await items())[1]).toBe(false);
  await byId(page, "tb-redo").first().click();
  await byId(page, "tb-redo").first().click();
  await expect(on).toBeChecked();
  await expect(note).toHaveValue("スライドの説明を聞いてから進みます。");

  // The preview shows the waiting page, and goes on without a teacher; nothing is sent
  const asked = [];
  const [view] = await Promise.all([context.waitForEvent("page"), byId(page, "preview-top").click()]);
  view.on("request", r => { if (/\/v1\//.test(r.url())) asked.push(r.url()); });
  await expect(view.locator(".sva-q")).toHaveCount(1);
  expect(await plainText(next(view))).toBe("次へ");
  await next(view).click();
  await expect(byId(view, "survey-wait")).toBeVisible();
  expect(await plainText(byId(view, "wait-note"))).toBe("スライドの説明を聞いてから進みます。");
  await expect(byId(view, "wait-part")).toBeEmpty();
  await byId(view, "wait-preview-go").click();
  expect(await plainText(view.locator("#secTitle"))).toBe("2つめの音");
  expect(asked).toEqual([]);

  // Off again: the line is not handed out
  await on.click();
  await expect(note).toHaveCount(0);
  const sec = (await items())[1];
  expect(["wait" in sec, "waitNote" in sec]).toEqual([false, false]);
});

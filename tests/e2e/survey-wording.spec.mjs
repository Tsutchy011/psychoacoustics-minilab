// Correcting the wording of a survey after it was handed out (編集 → 変更を反映する, survey/edit.js) in real browsers: the
// teacher fixes a question and a choice, the answers already sent stay, and students opening the survey afterwards read the
// new words. The survey is handed out on the local server; this browser has its key, and no copy.   npm run test:e2e
import { test, expect } from "@playwright/test";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());

const FORM = {
  title: "第11回 ふりかえり", quiz: { on: false },
  items: [
    { id: "q1", type: "radio", title: "速いテンポの音は、いくつの流れに聞こえましたか？", vis: "live",
      options: [{ id: "a", label: "1本" }, { id: "b", label: "2ほん" }] },
    { id: "q2", type: "paragraph", title: "質問や感想があれば書いてください。", vis: "teacher" },
  ],
};

test("a teacher fixes the wording of a survey handed out; answers stay, and students read the new words", async ({ page, baseURL, context }) => {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ exp: "survey", days: 1, config: { title: "第11回", lang: "ja", link: { mode: "none" } }, form: FORM }),
  });
  expect(res.ok()).toBe(true);
  const sv = await res.json();
  const sent = await page.request.post(new URL(`v1/sessions/${sv.sid}/submit`, baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ device: "student-0001", value: JSON.stringify({ q1: "b" }) }),
  });
  expect(sent.ok()).toBe(true);

  // The teacher's browser keeps what it handed out, with the key (as the editor does when handing out).
  await page.goto("./");
  await page.evaluate(s => localStorage.setItem("pc.sessions", JSON.stringify([s])),
    { sid: sv.sid, key: sv.key, exp: "survey", title: "第11回", created_at: Date.now(), expires_at: sv.expires_at, n: 1 });
  const screen = await context.newPage();                      // the results on the classroom screen, open all the while
  await screen.goto(`share.html#open=${sv.sid}`);
  await expect(screen.locator("#surveyCard")).toContainText("2ほん");
  await page.goto(`share.html#open=${sv.sid}`);
  await page.locator("[data-testid=edit-survey]").click();
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  await expect(page.locator("[data-testid=form-title]")).toHaveValue("第11回 ふりかえり");
  const apply = page.locator("[data-testid=out-apply]"), q = page.locator(".sve-item").first();
  await expect(apply).toHaveAttribute("aria-disabled", "true");                        // nothing to apply yet
  // Only words can be applied: with a choice more, the one button on the page is for a new QR code, until it is taken back
  await q.locator("[data-testid=opt-add]").click();
  await expect(apply).toHaveCount(0);
  await expect(page.locator("[data-testid=tb-distribute]")).toBeVisible();
  await page.locator("[data-testid=tb-undo]").first().click();
  await expect(apply).toHaveAttribute("aria-disabled", "true");
  await q.locator("[data-testid=item-title]").fill("速いテンポの音は、いくつの流れに聞こえましたか。");
  await q.locator("[data-testid=opt-2]").fill("2本");
  await expect(apply).toHaveAttribute("aria-disabled", "false");
  await apply.click();
  await expect(apply).toHaveAttribute("aria-disabled", "true");
  await expect(screen.locator("#surveyCard")).toContainText("2本");
  await page.locator("[data-testid=view-results]").click();
  await expect(page.locator("#surveyCard")).toContainText("2本");

  // Students opening the survey now read the new words; the answer sent before is still counted.
  const shown = await (await page.request.get(new URL(`v1/sessions/${sv.sid}`, baseURL).href)).json();
  expect(shown.form.items[0].options.map(o => o.label)).toEqual(["1本", "2本"]);
  await page.goto(`survey/?s=${sv.sid}`);
  const q1 = page.locator(".sva-q").first();
  await expect(q1).toBeVisible();
  expect(await plainText(q1)).toContain("速いテンポの音は、いくつの流れに聞こえましたか。");
  expect(await plainText(q1)).toContain("2本");
  const results = await (await page.request.post(new URL(`v1/sessions/${sv.sid}/results`, baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ key: sv.key }),
  })).json();
  expect(results.items.map(i => i.value)).toEqual([JSON.stringify({ q1: "b" })]);
});

test("corrected on another computer meanwhile (the management link is open on both): nothing of that is undone", async ({ page, baseURL }) => {
  const post = async (path, data) => {
    const res = await page.request.post(new URL(path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
    return { status: res.status(), ...await res.json() };
  };
  const sv = await post("v1/sessions", { exp: "survey", days: 1, config: { title: "第11回", lang: "ja", link: { mode: "none" } }, form: FORM });
  /** There: the words as they are now, some of them corrected. */
  const elsewhere = async fix => {
    const { form } = await post(`v1/sessions/${sv.sid}/results`, { key: sv.key }), was = structuredClone(form);
    fix(form.items);
    expect((await post(`v1/sessions/${sv.sid}/form`, { key: sv.key, form, was })).status).toBe(200);
  };
  const students = async () => (await (await page.request.get(new URL(`v1/sessions/${sv.sid}`, baseURL).href)).json()).form.items.map(it => [it.title, ...(it.options || []).map(o => o.label)]);
  await page.goto("./");
  await page.evaluate(s => localStorage.setItem("pc.sessions", JSON.stringify([s])), { sid: sv.sid, key: sv.key, exp: "survey", title: "第11回", created_at: Date.now(), expires_at: sv.expires_at, n: 0 });
  await page.goto(`survey/edit.html#live=${sv.sid}`);
  const q = n => page.locator(".sve-item").nth(n), title = n => q(n).locator("[data-testid=item-title]"), apply = page.locator("[data-testid=out-apply]"), note = page.locator("#dockMsg");
  await expect(title(1)).toHaveValue("質問や感想があれば書いてください。");
  // Something else there, and the same text on both: the one that is sent last counts
  await title(1).fill("質問や感想を書いてください。");
  await elsewhere(items => { items[0].options[1].label = "2本"; items[1].title = "感想"; });
  await apply.click();
  await expect.poll(() => note.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, ""))).toContain("ほかの端末で修正された文言も残っています");
  expect(await students()).toEqual([["速いテンポの音は、いくつの流れに聞こえましたか？", "1本", "2本"], ["質問や感想を書いてください。"]]);
  await expect(q(0).locator("[data-testid=opt-2]")).toHaveValue("2本");
  await expect(apply).toHaveAttribute("aria-disabled", "true");
  // Undo takes the other one's words out of this page only; the students keep them until this is sent as well
  await page.locator("[data-testid=tb-undo]").first().click();
  await expect(q(0).locator("[data-testid=opt-2]")).toHaveValue("2ほん");
  await expect(apply).toHaveAttribute("aria-disabled", "false");
  await page.locator("[data-testid=tb-redo]").first().click();
  await expect(apply).toHaveAttribute("aria-disabled", "true");

  // Corrected there while this page was closed, with something that is not sent yet: both are here when it opens again
  await title(0).fill("速いテンポの音は、いくつの流れに聞こえましたか。");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pc.survey.draft")).form.items[0].title)).toBe("速いテンポの音は、いくつの流れに聞こえましたか。");
  await page.goto("about:blank");
  await elsewhere(items => { items[0].options[0].label = "1本の流れ"; });
  await page.goto(`survey/edit.html#live=${sv.sid}`);
  await expect(q(0).locator("[data-testid=opt-1]")).toHaveValue("1本の流れ");
  await expect(title(0)).toHaveValue("速いテンポの音は、いくつの流れに聞こえましたか。");
  await apply.click();
  await expect.poll(students).toEqual([["速いテンポの音は、いくつの流れに聞こえましたか。", "1本の流れ", "2本"], ["質問や感想を書いてください。"]]);
  await expect(apply).toHaveAttribute("aria-disabled", "true");
  // Nothing of its own here: the page simply shows what students have
  await page.goto("about:blank");
  await elsewhere(items => { items[1].title = "質問・感想"; });
  await page.goto("survey/edit.html");
  await expect(title(1)).toHaveValue("質問・感想");
  await expect(apply).toHaveAttribute("aria-disabled", "true");
});

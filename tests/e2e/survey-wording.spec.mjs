// Correcting the wording of a survey after it was handed out (share.html 編集 → 文言を直す, js/survey/wording.js) in real
// browsers: the teacher fixes a question and a choice, the answers already sent stay, and students opening the survey
// afterwards read the new words. The survey is handed out on the local server.   npm run test:e2e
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

test("a teacher fixes the wording of a survey handed out; answers stay, and students read the new words", async ({ page, baseURL }) => {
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
  await page.goto(`share.html#open=${sv.sid}`);
  const fix = page.locator("[data-testid=fix-words]");
  await expect(fix).toBeHidden();                              // under 編集, beside the way to change the questions
  await page.locator("[data-testid=edit-survey]").click();
  await expect(fix).toBeVisible();
  await fix.click();
  await expect(fix).toHaveAttribute("aria-expanded", "true");
  // Only words: no field for adding, moving or changing questions
  await expect(page.locator("#fixCard select, #fixCard input[type=checkbox], #fixCard input[type=radio]")).toHaveCount(0);
  await page.locator("[data-testid=fix-q1-title]").fill("速いテンポの音は、いくつの流れに聞こえましたか。");
  await page.locator("[data-testid=fix-q1-o-2]").fill("2本");
  await page.locator("[data-testid=fix-save]").click();
  await expect(page.locator("#fixCard")).toBeHidden();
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

// 授業パック in real browsers: what students see (lesson.html and the steps' pages, js/lesson-bar.js) and what
// teachers do (share.html, js/pack-admin.js), with surveys and experiments handed out on the local server. Also the
// 「← 実験一覧」 link, which class links hide.   npm run test:e2e
import { test, expect } from "@playwright/test";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());

const FORM_ID = "1FAIpQLSfXk3vT9mQe2Lr8NpZcYw4HbUoD7aJs6KgVt1RxE5iPq0nM2w";
const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const SURVEY = {
  title: "第11回 ふりかえり", quiz: { on: false },
  items: [
    { id: "q1", type: "scale", title: "今日の内容は、どのくらい理解できましたか。", lo: 1, hi: 5, vis: "live" },
    { id: "q2", type: "radio", title: "速いテンポの音は、いくつの流れに聞こえましたか。", options: opt("1本", "2本", "わからない"), vis: "live" },
    { id: "q3", type: "paragraph", title: "質問や感想があれば書いてください。", vis: "teacher" },
  ],
};
const CONFIG = { title: "第11回 聴覚心理学", lang: "ja", link: { mode: "none" } };
const COMMENT = "テンポが速いと二つに分かれて聞こえました。";

/** A handout on the local server (never the public one). Keys stay in the test: they are not printed. */
async function handOut(page, baseURL, body) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ days: 1, ...body }),
  });
  expect(res.ok()).toBe(true);
  return res.json();
}
async function lesson(page, baseURL, riape) {
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  const pk = await handOut(page, baseURL, { exp: "pack", config: { title: "第11回 聴覚心理学", lang: "ja" },
    pack: { steps: [{ sid: sv.sid, title: "第11回 ふりかえり" }, { sid: ex.sid }], riape } });
  return { sv, ex, pk };
}

test("class links hide 「← 実験一覧」; the page on its own and the teacher's preview keep it", async ({ page, baseURL }) => {
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  await page.goto(`experiments/magnitude/?s=${ex.sid}`);
  await expect(page.locator("#classBanner")).toBeVisible();
  await expect(page.locator("header .crumb")).toBeHidden();
  await page.goto(`survey/?s=${sv.sid}`);
  await expect(page.locator(".sva-q").first()).toBeVisible();
  await expect(page.locator("header .crumb")).toBeHidden();
  for (const path of ["experiments/magnitude/", "survey/?preview=1"]) {
    await page.goto(path);
    await expect(page.locator("header .crumb")).toBeVisible();
    expect(await plainText(page.locator("header .crumb"))).toBe("← 実験一覧");
  }
});

test("a lesson pack: the steps in order under the stepper, 'next' after sending, and everything in the reaction paper", async ({ page, baseURL }) => {
  const { sv, ex, pk } = await lesson(page, baseURL, { mode: "gform", form: FORM_ID, entries: [{ entry: "1234567890", what: "all" }] });
  await page.goto(`lesson.html?p=${pk.sid}`);
  expect(await plainText(page.locator("[data-testid=lesson-pos]"))).toBe("全3ステップ");
  expect(await plainText(page.locator("[data-testid=lesson-steps]"))).toMatch(/第11回 ふりかえり[\s\S]*ラウドネスのマグニチュード推定[\s\S]*リアペ提出/);
  await expect(page.locator("header .crumb")).toHaveCount(0);

  // ① the survey
  await page.locator("[data-testid=lesson-go]").click();
  await expect(page).toHaveURL(new RegExp(`/survey/\\?s=${sv.sid}&p=${pk.sid}$`));
  expect(await plainText(page.locator("[data-testid=lesson-pos]"))).toBe("ステップ 1 / 3");
  await expect(page.locator("header .crumb")).toBeHidden();
  await expect(page.locator("#classBanner")).toBeHidden();
  const qs = page.locator(".sva-q");
  await qs.nth(0).locator("label").nth(3).click();
  await qs.nth(1).locator("label").nth(1).click();
  await qs.nth(2).locator("textarea").fill(COMMENT);
  await page.locator(".sva-next").click();
  const next = page.locator("[data-testid=lesson-next]");
  await expect(next).toBeVisible();
  expect(await plainText(next)).toBe("次へ：② ラウドネスのマグニチュード推定 へ進む →");
  await expect(page.locator("[data-testid=lesson-chip-1]")).toHaveClass(/done/);

  // ② the experiment: ten numbers, then send
  await next.click();
  await expect(page).toHaveURL(new RegExp(`/experiments/magnitude/\\?s=${ex.sid}&p=${pk.sid}$`));
  expect(await plainText(page.locator("[data-testid=lesson-pos]"))).toBe("ステップ 2 / 3");
  await expect(page.locator("header .crumb")).toBeHidden();
  await expect(page.locator("#classBanner")).toBeHidden();
  for (const [i, v] of [3, 8, 1, 10, 5, 2, 7, 4, 9, 6].entries()) await page.locator("#a" + i).fill(String(v));
  await page.locator("#send .sendbox .btn.primary").click();
  const last = page.locator("[data-testid=lesson-next]");
  await expect(last).toBeVisible();
  expect(await plainText(last)).toBe("最終ステップ：リアペにまとめて送る →");
  await expect(page.locator("[data-testid=lesson-chip-2]")).toHaveClass(/done/);

  // ③ the summary and the reaction paper
  await last.click();
  await expect(page).toHaveURL(new RegExp(`/lesson\\.html\\?p=${pk.sid}&v=end$`));
  const text = await plainText(page.locator("[data-testid=lesson-text]"));
  expect(text).toMatch(new RegExp([
    "^第11回 聴覚心理学",
    "① 第11回 ふりかえり（アンケート）：送信 \\d\\d:\\d\\d",
    `Q1 4｜Q2 2本｜Q3 記述 ${[...COMMENT].length}字`,
    "② ラウドネスのマグニチュード推定（ミニ実験）：送信 \\d\\d:\\d\\d",
    "3,8,1,10,5,2,7,4,9,6$",
  ].join("\\n")));
  const href = await page.locator("[data-testid=lesson-riape]").getAttribute("href");
  expect(new URL(href).searchParams.get("entry.1234567890")).toBe(text);
  await expect(page.locator("[data-testid=lesson-missing]")).toHaveCount(0);
  await expect(page.locator("[data-testid=lesson-chip-3]")).toHaveAttribute("aria-current", "step");
});

test("on a phone the stepper is one line, and the list of steps opens under it; without a reaction paper it ends in a summary", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  const { sv, pk } = await lesson(page, baseURL, { mode: "none" });
  await page.goto(`survey/?s=${sv.sid}&p=${pk.sid}`);
  const bar = page.locator("[data-testid=lesson-bar]");
  await expect(bar).toBeVisible();
  await expect(bar.locator(".lb-steps")).toBeHidden();
  expect(await plainText(bar.locator(".lb-current"))).toBe("● 第11回 ふりかえり");
  await bar.locator("[data-testid=lesson-toc]").click();
  await expect(bar.locator(".lb-steps")).toBeVisible();
  expect(await plainText(bar.locator("[data-testid=lesson-chip-3]"))).toContain("まとめ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Not done yet: the summary says so, with the way back
  await page.goto(`lesson.html?p=${pk.sid}&v=end`);
  await expect(page.locator("[data-testid=lesson-missing]")).toBeVisible();
  expect(await plainText(page.locator("[data-testid=lesson-text]"))).toBe(
    "第11回 聴覚心理学\n① 第11回 ふりかえり（アンケート）：未回答\n② ラウドネスのマグニチュード推定（ミニ実験）：未実施");
  await expect(page.locator("[data-testid=lesson-riape]")).toHaveCount(0);
});

test("lesson.html: the code of a survey opens the survey; an unknown code says so", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  await page.goto(`lesson.html?p=${sv.sid}`);
  await expect(page).toHaveURL(new RegExp(`/survey/\\?s=${sv.sid}$`));
  await page.goto("lesson.html?p=zzzzzzz");
  expect(await plainText(page.locator("[data-testid=lesson-message]"))).toContain("この授業パックは見つかりません");
});

test("a teacher makes a pack from what was handed out, gets one link, and moves between the steps' results", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  // As the share page and the editor do: this browser keeps what it handed out, with the keys.
  await page.goto("./");
  await page.evaluate(list => localStorage.setItem("pc.sessions", JSON.stringify(list)), [
    { sid: ex.sid, key: ex.key, exp: "magnitude", title: CONFIG.title, created_at: Date.now(), expires_at: ex.expires_at, n: 0 },
    { sid: sv.sid, key: sv.key, exp: "survey", title: CONFIG.title, created_at: Date.now(), expires_at: sv.expires_at, n: 0 },
  ]);
  await page.goto("share.html#exp=pack");
  await page.locator("[data-testid=pack-title]").fill("第11回 聴覚心理学");
  await page.locator("[data-testid=pack-add-mine]").click();
  await page.locator(`[data-testid=pack-pick-${sv.sid}]`).click();
  await expect(page.locator("[data-testid=pack-step-1-name]")).toHaveValue("第11回 ふりかえり");   // the survey's own title
  await page.locator(`[data-testid=pack-pick-${ex.sid}]`).click();
  await expect(page.locator("[data-testid=pack-step-2-name]")).toHaveAttribute("placeholder", "ラウドネスのマグニチュード推定");
  await page.locator("[data-testid=pack-riape-gform]").check();
  await page.locator("[data-testid=pack-gform-url]").fill(
    `https://docs.google.com/forms/d/e/${FORM_ID}/viewform?usp=pp_url&entry.111111=${encodeURIComponent("実験")}&entry.222222=${encodeURIComponent("アンケート")}`);
  await expect(page.locator("[data-testid=pack-entry-111111]")).toHaveValue("exp");
  await expect(page.locator("[data-testid=pack-entry-222222]")).toHaveValue("survey");
  await expect(page.locator("[data-testid=pack-length]")).toBeVisible();
  expect(await plainText(page.locator("[data-testid=pack-length]"))).toMatch(/^リンクの長さ：\d+ \/ 2,000 字$/);
  expect(await plainText(page.locator("[data-testid=pack-preview]"))).toMatch(/^第11回 聴覚心理学\n① 第11回 ふりかえり（アンケート）：送信 10:31\n/);

  await page.locator("[data-testid=pack-publish]").click();
  await expect(page).toHaveURL(/share\.html#open=[2-9a-z]{7}$/);
  const code = (await page.locator("[data-testid=pack-code]").textContent()).trim();
  expect(await plainText(page.locator("[data-testid=pack-url]"))).toBe(new URL(`lesson.html?p=${code}`, baseURL).href);
  await expect(page.locator("[data-testid=pack-qr] svg")).toBeVisible();
  expect(await plainText(page.locator("[data-testid=pack-riape]"))).toBe("Googleフォーム（欄を分ける）");

  // Each step's results, under the pack's tabs
  await page.locator("[data-testid=pack-open-1]").click();
  await expect(page).toHaveURL(new RegExp(`#open=${sv.sid}&pack=${code}$`));
  await expect(page.locator("#packTabs")).toBeVisible();
  await expect(page.locator("#live .share-grid")).toBeHidden();
  await expect(page.locator("[data-testid=pack-tab-1]")).toHaveClass(/here/);
  await page.locator("[data-testid=pack-tab-2]").click();
  await expect(page).toHaveURL(new RegExp(`#open=${ex.sid}&pack=${code}$`));
  await expect(page.locator("[data-testid=pack-tab-2]")).toHaveClass(/here/);
  await page.locator("[data-testid=pack-tab-home]").click();
  await expect(page.locator("[data-testid=pack-steps]")).toBeVisible();

  // The top page lists the pack; its steps are inside it
  await page.goto("./");
  const mine = await plainText(page.locator("#mineList"));
  expect(mine).toContain("第11回 聴覚心理学 · 授業パック");
  expect(mine).not.toContain(sv.sid);
  expect(mine).not.toContain(ex.sid);
});

// 授業パック in real browsers: what students see (lesson.html and the steps' pages, js/lesson-bar.js) and what
// teachers do (share.html, js/pack-admin.js), with surveys and experiments handed out on the local server. Also the
// 「← 実験一覧」 link, which class links hide, the example pack (見本を試す), the waiting pages, and handing out again
// from the copies this browser keeps (js/kept.js).   npm run test:e2e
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
  await expect.poll(() => plainText(page.locator("[data-testid=lesson-message]"))).toContain("この授業パックは見つかりません");   // after 「読み込んでいます…」
});

test("見本を試す: the example pack from the top page to the reaction paper, with nothing sent", async ({ page, context }) => {
  const asked = [];
  page.on("request", r => { if (/\/v1\//.test(r.url())) asked.push(`${r.method()} ${r.url()}`); });
  await page.goto("./");
  await page.locator("[data-testid=home-pack-try]").click();
  await expect(page).toHaveURL(/\/lesson\.html\?preview=1$/);
  await expect(page.locator("[data-testid=sample-note]")).toBeVisible();
  expect(await plainText(page.locator("header .crumb"))).toBe("← 実験一覧");      // a teacher can go back
  await expect(page.locator("[data-testid=sample-again]")).toHaveCount(0);

  // ① answered by hand: what students see after sending
  await page.locator("[data-testid=lesson-go]").click();
  await expect(page).toHaveURL(/\/survey\/\?preview=1&p=sample$/);
  await expect(page.locator("#previewBanner")).toBeHidden();
  const qs = page.locator(".sva-q");
  await qs.nth(0).locator("label").nth(2).click();
  await qs.nth(1).locator("label").nth(1).click();
  await page.locator(".sva-next").click();
  await expect(page.locator("[data-testid=lesson-next]")).toBeVisible();
  expect(await plainText(page.locator(".sva-done h2"))).toContain("回答を送信しました");
  await expect(page.locator("[data-testid=lesson-chip-1]")).toHaveClass(/done/);
  await expect(page.locator("[data-testid=sample-skip]")).toHaveCount(0);           // done: nothing to skip
  await page.reload();
  await expect(page.locator(".sva-done")).toBeVisible();                            // still "sent" in this tab

  // ② not measured: an example result stands in
  await page.locator("[data-testid=lesson-next]").click();
  await expect(page).toHaveURL(/\/experiments\/magnitude\/\?preview=1&p=sample$/);
  expect(await plainText(page.locator("[data-testid=lesson-pos]"))).toBe("ステップ 2 / 3");
  await page.locator("[data-testid=sample-skip]").click();

  // ③ everything together; the button says what it would do, and no form opens
  await expect(page).toHaveURL(/\/lesson\.html\?preview=1&v=end$/);
  expect(await plainText(page.locator("[data-testid=lesson-text]"))).toMatch(
    /^見本の授業：音の大きさ\n① はじめのアンケート（アンケート）：送信 \d\d:\d\d\nQ1 3｜Q2 約2倍\n② ラウドネスのマグニチュード推定（ミニ実験）：送信 \d\d:\d\d\n[\d,]+$/);
  await page.locator("[data-testid=lesson-riape]").click();
  expect(await plainText(page.locator("[data-testid=lesson-copy-status]"))).toContain("フォームは開きません");
  expect(context.pages()).toHaveLength(1);

  // From the start again; the server was never asked, and the editor's preview was left alone
  await page.locator("[data-testid=sample-again]").click();
  await expect(page.locator("[data-testid=lesson-steps]")).toBeVisible();
  await expect(page.locator("[data-testid=lesson-chip-1]")).toHaveClass(/todo/);
  expect(asked).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("pc.survey.preview"))).toBe(null);
});

test("見本を試す: the experiment done by hand is ticked too, and the editor's own preview stays as it was", async ({ page }) => {
  await page.goto("experiments/magnitude/?preview=1&p=sample");
  for (const [i, v] of [3, 8, 1, 10, 5, 2, 7, 4, 9, 6].entries()) await page.locator("#a" + i).fill(String(v));
  await page.locator("[data-testid=sample-send]").click();
  await expect(page.locator("[data-testid=lesson-next]")).toBeVisible();
  expect(await plainText(page.locator("#send [role=status]"))).toContain("実際には送信していません");
  // Without a pack, an experiment tried on its own has neither the note nor the stepper
  await page.goto("experiments/magnitude/");
  await expect(page.locator("header .crumb")).toBeVisible();
  await expect(page.locator("[data-testid=sample-note], [data-testid=lesson-bar]")).toHaveCount(0);
  await page.goto("survey/?preview=1");
  await expect(page.locator("#previewBanner")).toBeVisible();
  await expect(page.locator("[data-testid=sample-note]")).toHaveCount(0);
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
  await expect(page).toHaveURL(/share\.html#open=[2-9a-z]{7}&view=qr$/);
  const code = (await page.locator("[data-testid=pack-code]").textContent()).trim();
  expect(await plainText(page.locator("[data-testid=pack-url]"))).toBe(new URL(`lesson.html?p=${code}`, baseURL).href);
  await expect(page.locator("[data-testid=pack-qr] svg")).toBeVisible();
  expect(await plainText(page.locator("[data-testid=pack-riape]"))).toBe("Googleフォーム（欄を分ける）");

  // Each step's results, under the pack's tabs
  await page.locator("[data-testid=view-results]").click();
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

  // 授業・マイ教材 lists the pack; its steps are inside it
  await page.goto("./");
  await expect(page.locator("#my .item")).toHaveCount(1);
  const mine = await plainText(page.locator("#my .item"));
  expect(mine).toMatch(/^授業パック受付中第11回 聴覚心理学①/);
  expect(mine).not.toContain(sv.sid);
  expect(mine).not.toContain(ex.sid);
});

test("the row of steps stands over a step's results at once: nothing is pushed down, and no press lost, when the replies come", async ({ page, baseURL }) => {
  const { sv, ex, pk } = await lesson(page, baseURL, { mode: "none" }), id = name => page.locator(`[data-testid="${name}"]`);
  const post = (what, body) => page.request.post(new URL(`v1/sessions/${pk.sid}/${what}`, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ key: pk.key, ...body }) });
  const row = page.locator("#packTabs"), place = () => page.locator("#stepHead").evaluate(n => [n.getBoundingClientRect().top, n.lastElementChild.offsetLeft, n.lastElementChild.offsetTop]);
  await teacherHas(page, [pk, "pack"], [sv, "survey", { pack: pk.sid }], [ex, "magnitude", { pack: pk.sid }]);
  await page.goto(`share.html#open=${pk.sid}`);
  await expect(id("pack-kept")).not.toHaveText("");                                     // read, and copied for another year
  await expect.poll(() => plainText(id("pack-pics"))).toContain("回答が届くと");           // the answers to its steps have been read, too: nobody's yet
  // From now on what the server says of the pack, and of its survey, comes only when the test lets it through
  const held = [], late = [];
  await page.route(`**/v1/sessions/${pk.sid}/results`, route => { held.push(route); });
  await page.route(`**/v1/sessions/${sv.sid}/results`, route => { late.push(route); });
  const letGo = async () => { await expect.poll(() => held.length).toBe(1); await held.pop().continue(); };

  await id("pack-open-1").click();
  await expect(id("pack-tab-1")).toHaveClass(/here/);
  expect(await plainText(row)).toContain("第11回 聴覚心理学");
  expect(await plainText(page.locator("#stepTitle"))).toBe("第11回 ふりかえり");        // beside the button: its name, too
  expect((await post("update", { config: { title: "第12回 聴覚心理学", lang: "ja" } })).ok()).toBe(true);   // changed in another browser meanwhile
  await id("step-edit").hover();
  await page.mouse.down();
  const at = await place();
  await letGo();
  await expect.poll(() => late.length).toBe(1);
  await late.pop().continue();
  await expect(page.locator(".sv-q").first()).toBeVisible();
  await expect.poll(() => plainText(row)).toContain("第12回 聴覚心理学");               // the reply is on the page …
  expect(await place()).toEqual(at);                                                    // … and the button still under the finger
  await page.mouse.up();
  await expect(page).toHaveURL(new RegExp(`/survey/edit\\.html#live=${sv.sid}$`));
  await page.unroute(`**/v1/sessions/${sv.sid}/results`);

  // Opened by its address: with the copy in this browser. From step to step the row stays
  await page.goto(`share.html#open=${sv.sid}&pack=${pk.sid}`);
  await expect(id("pack-tab-1")).toHaveClass(/here/);
  await letGo();
  await id("pack-tab-2").click();
  await expect(id("pack-tab-2")).toHaveClass(/here/);
  await expect(page.locator("#resultsCard")).toBeVisible();
  // The pack is gone from the server: so is its row
  expect((await post("delete", { what: "session" })).ok()).toBe(true);
  await expect(row).toBeVisible();
  await letGo();
  await expect(row).toBeHidden();
});

test("a pack from nothing: a survey made inside it and written in the editor, which leads back; in the list it goes with its pack", async ({ page, baseURL }) => {
  const id = name => page.locator(`[data-testid="${name}"]`), ready = () => page.waitForFunction(() => !!window.psychoacousticsSurvey);
  const kinds = () => page.locator("[data-testid^=pack-add-]").evaluateAll(l => l.map(b => b.dataset.testid.slice(9)));
  await page.goto("share.html#exp=pack");
  await expect(id("pack-add-survey")).toBeVisible();
  expect(await kinds()).toEqual(["survey", "exp", "paste"]);                  // nothing is handed out: nothing of that to add
  await expect(page.getByText("待機ページ")).toBeHidden();                     // what is about steps waits for the first one
  await id("pack-title").fill("第3回 音の高さ");
  await id("pack-add-survey").click();
  await id("pack-new-survey").click();
  await ready();

  // The editor knows where it belongs: the one way on is back to the pack
  const band = id("draft-note");
  expect(await plainText(band)).toContain("授業パック「第3回 音の高さ」のステップです");
  await expect(id("tb-distribute")).toHaveCount(0);
  await expect(id("place-pack")).toHaveAttribute("href", /share\.html#exp=pack&plan=\w+$/);
  await id("to-pack").click();
  // Nothing is written yet: the step says so, and the pack is not handed out like that
  await expect.poll(() => plainText(id("pack-step-1-questions"))).toBe("質問を作る");
  await expect(page.getByText("待機ページ").first()).toBeVisible();
  await id("pack-publish").click();
  expect(await plainText(id("pack-msg"))).toContain("1番目のアンケートには、まだ質問がありません");
  await id("pack-step-1-questions").click();
  await ready();
  await id("form-title").fill("第3回 ふりかえり");
  await id("item-title").fill("音の高さの説明は、理解できましたか。");
  await id("opt-1").fill("はい");
  await id("tab-distribute").click();                                          // handing it out alone is still possible, and what that means is said
  expect(await plainText(band)).toContain("このアンケートだけのQRコードになります");
  await id("to-pack").filter({ visible: true }).click();
  await expect(id("pack-step-1-name")).toHaveAttribute("placeholder", "第3回 ふりかえり");
  expect(await plainText(id("pack-step-1-questions"))).toBe("質問を編集");
  await page.reload();
  await expect(id("pack-step-1-name")).toHaveAttribute("placeholder", "第3回 ふりかえり");
  await expect(id("pack-title")).toHaveValue("第3回 音の高さ");
  await id("pack-publish").click();
  await expect(page).toHaveURL(/share\.html#open=[2-9a-z]{7}&view=qr$/);
  const code = (await id("pack-code").textContent()).trim();

  // Students read the name that the page showed for the step
  await page.goto(`lesson.html?p=${code}`);
  expect(await plainText(id("lesson-steps"))).toMatch(/^①第3回 ふりかえり/);

  // The list: the pack, and after it the survey, out like its pack; its answers are one press away, the link is the pack's
  await page.goto("./");
  await expect(page.locator("#my .item")).toHaveCount(2);
  expect((await page.locator("#my .item .t").evaluateAll(l => l.map(n => n.textContent.replace(/[\u200b\u2060]/g, ""))))).toEqual(["第3回 音の高さ", "第3回 ふりかえり"]);
  const row = page.locator("#my .item").nth(1), hrefs = () => row.locator(".acts a").evaluateAll(l => l.map(a => a.getAttribute("href")));
  expect(await plainText(row)).toMatch(/^アンケート受付中第3回 ふりかえり.*授業パックのステップ/);
  const [edit, share, results] = await hrefs();
  expect([edit, share, results]).toEqual([expect.stringMatching(/^survey\/edit\.html#live=\w{7}$/), `share.html#open=${code}&view=qr`, expect.stringMatching(/^share\.html#open=\w{7}$/)]);
  await row.locator("a").nth(2).click();
  await expect(id("pack-tab-1")).toHaveClass(/here/);
  await expect(page.locator("#surveyCard")).toBeVisible();
  // The saved survey can go; the pack stays as it is
  await page.goto("./");
  await row.locator("[data-testid^=item-more-]").click();
  await expect(page.locator(".menu.open [data-testid=item-end]")).toHaveCount(0);
  await page.locator(".menu.open [data-testid=item-remove]").click();
  await expect(page.locator("#my .item")).toHaveCount(1);
  expect(await plainText(page.locator(".toast").last())).toContain("配布中の授業パックは、そのまま使えます");
  await id("undo").click();
  await expect(page.locator("#my .item")).toHaveCount(2);
});

test("the drawn guide to the Google Form's link: one field or two, and the words it shows are the ones the page reads", async ({ page, baseURL }) => {
  const guide = page.locator("[data-testid=gform-guide]"), url = page.locator("[data-testid=pack-gform-url]");
  const marks = () => guide.locator("ol > li").nth(1).locator(".gf-mark").evaluateAll(ns => ns.map(n => n.textContent.replace(/[\u200b\u2060]/g, "")));
  const link = words => `https://docs.google.com/forms/d/e/${FORM_ID}/viewform?usp=pp_url`
    + words.map((w, i) => `&entry.${111111 * (i + 1)}=${encodeURIComponent(w)}`).join("");
  await page.goto("share.html#exp=pack");
  await page.locator("[data-testid=pack-riape-gform]").check();
  await expect(guide).toHaveAttribute("open", "");
  await expect(guide.locator("ol > li")).toHaveCount(4);
  expect(await plainText(guide.locator("ol > li").nth(0))).toContain("フォームに事前入力する");
  // Everything in one field: the word of the drawing, typed into the form, is read as "everything"
  expect(await marks()).toEqual(["x"]);
  await url.fill(link(await marks()));
  await expect(page.locator("[data-testid=pack-entry-111111]")).toHaveValue("all");
  // Separate fields
  await guide.locator("[data-testid=gform-guide-split]").click();
  expect(await marks()).toEqual(["実験", "アンケート"]);
  await url.fill(link(await marks()));
  await expect(page.locator("[data-testid=pack-entry-111111]")).toHaveValue("exp");
  await expect(page.locator("[data-testid=pack-entry-222222]")).toHaveValue("survey");
  // Another setting draws this part again: the guide stays as it was
  await page.locator("[data-testid=pack-include-status]").check();
  await expect(guide.locator("[data-testid=gform-guide-split]")).toHaveAttribute("aria-pressed", "true");
  await expect(url).toHaveValue(link(["実験", "アンケート"]));

  // Changing a pack that has its form already: the guide is folded, and the link reads as a teacher typed it
  const { pk } = await lesson(page, baseURL, { mode: "gform", form: FORM_ID, entries: [{ entry: "333333", what: "exp" }, { entry: "444444", what: "survey" }] });
  await page.evaluate(s => localStorage.setItem("pc.sessions", JSON.stringify([s])),
    { sid: pk.sid, key: pk.key, exp: "pack", title: CONFIG.title, created_at: Date.now(), expires_at: pk.expires_at, n: 0 });
  await page.goto(`share.html#exp=pack&edit=${pk.sid}`);
  await page.reload();
  await expect(guide).toBeVisible();
  await expect(guide).not.toHaveAttribute("open", "");
  await expect(guide.locator("[data-testid=gform-guide-split]")).toHaveAttribute("aria-pressed", "true");
  expect(new URL(await url.inputValue()).searchParams.get("entry.333333")).toBe("実験");
  await expect(page.locator("[data-testid=pack-entry-444444]")).toHaveValue("survey");
});

/** What the share page and the editor leave in a teacher's browser: the handouts, with their keys. */
async function teacherHas(page, ...list) {
  await page.goto("./");
  await page.evaluate(l => localStorage.setItem("pc.sessions", JSON.stringify(l)), list.map(([r, exp, more = {}]) =>
    ({ sid: r.sid, key: r.key, exp, title: CONFIG.title, created_at: Date.now(), expires_at: r.expires_at, n: 0, ...more })));
}

test("steps picked quickly one after the other stay in that order while the server is slow, and a name typed meanwhile stays", async ({ page, baseURL }) => {
  const a = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  const b = await handOut(page, baseURL, { exp: "survey", form: { ...SURVEY, title: "第11回 質問" }, config: CONFIG });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  await teacherHas(page, [a, "survey"], [b, "survey"], [ex, "magnitude"]);
  // The surveys' own titles come only when the test lets them through
  let through;
  const held = new Promise(done => { through = done; });
  for (const s of [a, b]) await page.route(`**/v1/sessions/${s.sid}`, async route => { await held; await route.continue(); });
  await page.goto("share.html#exp=pack");
  await page.locator("[data-testid=pack-add-mine]").click();
  for (const s of [a, b, ex]) await page.locator(`[data-testid=pack-pick-${s.sid}]`).click();
  const name = n => page.locator(`[data-testid=pack-step-${n}-name]`);
  await expect(name(3)).toHaveAttribute("placeholder", "ラウドネスのマグニチュード推定");
  await expect(page.locator("[data-testid^=pack-pick-]")).toHaveCount(0);        // each of them once
  await name(2).fill("質問コーナー");
  await expect(name(1)).toHaveValue("");
  // Handed out before the titles are there: the pack waits for them
  await page.locator("[data-testid=pack-publish]").click();
  through();
  await expect(page).toHaveURL(/share\.html#open=[2-9a-z]{7}&view=qr$/);
  await page.locator("[data-testid=view-results]").click();
  await expect(page.locator("[data-testid=pack-steps]")).toBeVisible();
  expect(await plainText(page.locator("[data-testid=pack-steps]"))).toMatch(/第11回 ふりかえり[\s\S]*質問コーナー[\s\S]*ラウドネスのマグニチュード推定/);
});

test("この授業の流れ: the steps are there to read, and one button goes on", async ({ page, baseURL }) => {
  const { sv, pk } = await lesson(page, baseURL, { mode: "none" });
  await page.goto(`lesson.html?p=${pk.sid}`);
  const list = page.locator("[data-testid=lesson-steps]");
  await expect(list.locator("li")).toHaveCount(3);
  await expect(list.locator("a, button")).toHaveCount(0);
  await expect(page.locator("#app a, #app button")).toHaveCount(1);
  await expect(page.locator("[data-testid=lesson-go]")).toHaveAttribute("href", new RegExp(`/survey/\\?s=${sv.sid}&p=${pk.sid}$`));
});

test("the heading over the stepper: written on the pack's page at any time, 「授業パック」 without one", async ({ page, baseURL, context }) => {
  const { sv, ex } = await lesson(page, baseURL, { mode: "none" });
  const pk = await handOut(page, baseURL, { exp: "pack", config: { title: "", lang: "ja" }, pack: { steps: [{ sid: sv.sid }, { sid: ex.sid }] } });
  await teacherHas(page, [pk, "pack", { title: "" }]);
  const student = await context.newPage(), heading = () => plainText(student.locator("[data-testid=lesson-bar]"));
  await student.goto(`lesson.html?p=${pk.sid}`);
  expect(await heading()).toContain("授業パック");

  await page.goto(`share.html#open=${pk.sid}&view=qr`);
  const edit = page.locator("[data-testid=pack-title-edit]");
  expect(await plainText(edit)).toBe("見出しを付ける");
  await edit.click();
  await page.locator("[data-testid=pack-title-input]").fill("第11回 聴覚心理学");
  await page.locator("[data-testid=pack-title-save]").click();
  await expect.poll(() => plainText(page.locator("#liveTitle"))).toBe("第11回 聴覚心理学");
  await expect(page.locator("[data-testid=pack-open-1]")).toHaveCount(0);             // no keys of the steps here: only the heading changed
  await student.evaluate(() => sessionStorage.clear());
  await student.goto(`survey/?s=${sv.sid}&p=${pk.sid}`);
  await student.evaluate(p => localStorage.removeItem("pc.pack." + p), pk.sid);
  await student.reload();
  expect(await heading()).toContain("第11回 聴覚心理学");
  expect(await heading()).not.toContain("授業パック");
});

test("adding what another browser handed out: a code, a teacher URL, and what is not one", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  await page.goto("share.html#exp=pack");
  await page.locator("[data-testid=pack-add-paste]").click();
  const box = page.locator("[data-testid=pack-paste]"), add = page.locator("[data-testid=pack-paste-add]"), msg = page.locator("[data-testid=pack-paste-msg]");
  await box.fill("聴覚心理学");
  await add.click();
  await expect(msg).toHaveClass(/err-text/);
  await box.fill("zzzzzzz");
  await add.click();
  await expect.poll(() => plainText(msg)).toContain("参加コード zzzzzzz の配布が見つかりません");
  await expect(page.locator("[data-testid=pack-edit-steps]")).toHaveCount(0);

  // The student link of the survey: a step, named after the survey, without its results in this browser
  await box.fill(new URL(`survey/?s=${sv.sid}`, baseURL).href);
  await add.click();
  await expect(page.locator("[data-testid=pack-step-1-name]")).toHaveValue("第11回 ふりかえり");
  expect(await plainText(page.locator("[data-testid=pack-edit-steps] .pack-row").first())).toContain("このブラウザでは集計を開けません");
  await box.fill(sv.sid.toUpperCase());
  await add.click();
  await expect.poll(() => plainText(msg)).toContain("すでにステップに入っています");
  // The teacher URL of the experiment: its results open here too
  await box.fill(new URL(`share.html#s=${ex.sid}&k=${"x".repeat(22)}`, baseURL).href);
  await add.click();
  await expect.poll(() => plainText(msg)).toContain("管理URLが正しくありません");
  await box.fill(new URL(`share.html#s=${ex.sid}&k=${ex.key}`, baseURL).href);
  await add.click();
  await expect(page.locator("[data-testid=pack-step-2-name]")).toHaveAttribute("placeholder", "ラウドネスのマグニチュード推定");

  await page.locator("[data-testid=pack-publish]").click();
  await page.locator("[data-testid=view-results]").click();
  await expect(page.locator("[data-testid=pack-steps]")).toBeVisible();
  await expect(page.locator("[data-testid=pack-open-1]")).toHaveCount(0);
  await expect(page.locator("[data-testid=pack-open-2]")).toBeVisible();
  // The copy for another year says which step's questions it could not read
  await page.locator("[data-testid=view-share]").click();
  await page.locator("[data-testid=pack-about] > summary").click();
  await expect.poll(() => plainText(page.locator("[data-testid=pack-kept]"))).toContain("① 第11回 ふりかえり");
});

test("a waiting page between two steps: students wait there, and go on by themselves when the teacher opens the step", async ({ page, baseURL, context }) => {
  // The teacher puts them in: before ② and before the end
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  await teacherHas(page, [sv, "survey"], [ex, "magnitude"]);
  await page.goto("share.html#exp=pack");
  await page.locator("[data-testid=pack-add-mine]").click();
  await page.locator(`[data-testid=pack-pick-${sv.sid}]`).click();
  await page.locator(`[data-testid=pack-pick-${ex.sid}]`).click();
  await page.locator("[data-testid=pack-wait-add-2]").click();
  await page.locator("[data-testid=pack-wait-note-2]").fill("スライドの説明を聞いてください");
  await page.locator("[data-testid=pack-wait-add-1]").click();
  await page.locator("[data-testid=pack-wait-1-remove]").click();
  await page.locator("[data-testid=pack-wait-add-end]").click();
  await page.locator("[data-testid=pack-publish]").click();
  await expect(page.locator("[data-testid=pack-qr] svg")).toBeVisible();
  await page.locator("[data-testid=view-results]").click();
  await expect(page.locator("[data-testid=pack-wait-open-2]")).toBeVisible();
  const code = (await page.locator("[data-testid=pack-code]").textContent()).trim();
  await expect(page.locator("[data-testid=pack-wait-1]")).toHaveCount(0);

  // A student sends ①: the way on leads to the waiting page
  const student = await context.newPage(), wait = student.locator("[data-testid=lesson-wait]"), next = student.locator("[data-testid=lesson-next]");
  await student.goto(`survey/?s=${sv.sid}&p=${code}`);
  await student.locator(".sva-q").nth(0).locator("label").nth(2).click();
  await student.locator(".sva-next").click();
  await expect(next).toBeVisible();
  expect(await plainText(next)).toBe("次へ：待機ページへ進む →");
  expect(await plainText(student.locator("[data-testid=lesson-next-note]"))).toBe("② ラウドネスのマグニチュード推定 は、教員が開くまでお待ちください。");
  await expect(student.locator("a[data-testid=lesson-chip-2]")).toHaveCount(0);
  await next.click();
  await expect(wait).toBeVisible();
  expect(await plainText(wait.locator("h1"))).toBe("しばらくお待ちください");
  await expect(student.locator("[data-testid=lesson-wait-note]")).toHaveText("スライドの説明を聞いてください");
  // The step's own link does not get round it
  await student.goto(`experiments/magnitude/?s=${ex.sid}&p=${code}`);
  await expect(wait).toBeVisible();
  await expect(student).toHaveURL(new RegExp(`/lesson\\.html\\?p=${code}&v=2$`));

  // The teacher, looking at ①'s results, opens ②
  await page.locator("[data-testid=pack-open-1]").click();
  const open = page.locator("[data-testid=pack-tab-open]");
  expect(await plainText(open)).toBe("② を開く");
  await open.click();
  await expect.poll(() => plainText(open)).toBe("まとめ を開く");
  await expect(student).toHaveURL(new RegExp(`/experiments/magnitude/\\?s=${ex.sid}&p=${code}$`), { timeout: 15_000 });

  // The end is held back too: sent, then opened while the student is still on ②'s page
  for (const [i, v] of [3, 8, 1, 10, 5, 2, 7, 4, 9, 6].entries()) await student.locator("#a" + i).fill(String(v));
  await student.locator("#send .sendbox .btn.primary").click();
  await expect.poll(async () => (await next.count()) && plainText(next)).toBe("次へ：待機ページへ進む →");
  await open.click();
  await expect(open).toHaveCount(0);
  await student.evaluate(() => dispatchEvent(new Event("online")));                    // back on the network: asked at once
  await expect.poll(() => plainText(next)).toBe("まとめへ進む →");
  await next.click();
  await expect(student.locator("[data-testid=lesson-text]")).toBeVisible();
});

test("copies: what was handed out can be handed out again after its period, with new codes and without the old answers", async ({ page, baseURL, browser }) => {
  const post = (path, body) => page.request.post(new URL(path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(body) });
  const riape = { mode: "gform", form: FORM_ID, entries: [{ entry: "1234567890", what: "all" }] };
  const { sv, ex } = await lesson(page, baseURL, riape);
  const pk = await handOut(page, baseURL, { exp: "pack", config: { title: "第11回 聴覚心理学", lang: "ja" }, pack: {
    steps: [{ sid: sv.sid, title: "ふりかえり" }, { sid: ex.sid }], waits: [{ before: ex.sid, note: "説明を聞いてください", open: true }], riape } });
  const solo = await handOut(page, baseURL, { exp: "srm", config: { ...CONFIG, title: "第9回", link: { mode: "page", url: "https://example.com/riape" } } });
  await teacherHas(page, [pk, "pack"], [sv, "survey", { pack: pk.sid }], [ex, "magnitude", { pack: pk.sid }], [solo, "srm"]);

  // Handed out before there were copies: the top page fills them in by itself. Neither keys nor answers are in them.
  await page.reload();
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem("pc.kept") || "{}").items || []).length)).toBe(2);
  const kept = await page.evaluate(() => localStorage.getItem("pc.kept"));
  for (const r of [pk, sv, ex, solo]) expect(kept.includes(r.key)).toBe(false);
  const rows = page.locator("#my .item");
  await expect(rows).toHaveCount(2);                                                   // still handed out: listed once, not as copies too
  await expect(page.locator("#my .item[data-state=live]")).toHaveCount(2);

  // The period is over
  for (const r of [pk, sv, ex, solo]) expect((await post(`v1/sessions/${r.sid}/delete`, { key: r.key, what: "session" })).ok()).toBe(true);
  await page.evaluate(() => localStorage.setItem("pc.sessions", "[]"));
  await page.reload();
  await expect(rows).toHaveCount(2);
  await expect(page.locator("#my .item[data-state=past]")).toHaveCount(2);
  const saving = page.waitForEvent("download");
  await page.locator("[data-testid=kept-save]").click();
  const file = await (await saving).path();

  // The pack, as it was: new codes for it and for its steps
  await page.locator(`[data-testid=kept-again-${pk.sid}]`).click();
  await expect(page.locator("[data-testid=pack-from]")).toBeVisible();
  await expect(page.locator("[data-testid=pack-title]")).toHaveValue("第11回 聴覚心理学");
  await expect(page.locator("[data-testid=pack-step-1-name]")).toHaveValue("ふりかえり");
  await expect(page.locator("[data-testid=pack-wait-note-2]")).toHaveValue("説明を聞いてください");
  await expect(page.locator("[data-testid=pack-entry-1234567890]")).toHaveValue("all");
  await page.locator("[data-testid=pack-publish]").click();
  await expect(page.locator("[data-testid=pack-qr] svg")).toBeVisible();
  const code = (await page.locator("[data-testid=pack-code]").textContent()).trim();
  const now = await (await page.request.get(new URL(`v1/sessions/${code}`, baseURL).href)).json();
  expect(now.config.steps.map(s => [s.exp, s.title])).toEqual([["survey", "ふりかえり"], ["magnitude", ""]]);
  expect(new Set([code, pk.sid, sv.sid, ex.sid, ...now.config.steps.map(s => s.sid)]).size).toBe(6);
  expect(now.config.waits.map(w => [w.note, w.open])).toEqual([["説明を聞いてください", false]]);
  const again = await (await page.request.get(new URL(`v1/sessions/${now.config.steps[0].sid}`, baseURL).href)).json();
  expect(again.form.items.map(q => q.title)).toEqual(SURVEY.items.map(q => q.title));

  // An experiment: its settings
  await page.goto(`share.html#exp=srm&again=${solo.sid}`);
  await expect(page.locator("#optTitle")).toHaveValue("第9回");
  await expect(page.locator("#linkPage")).toBeChecked();
  await expect(page.locator("#pageUrl")).toHaveValue("https://example.com/riape");

  // The survey of the pack, alone: into a new draft
  await page.goto(`survey/edit.html#from=${sv.sid}`);
  await expect.poll(() => page.evaluate(() => (localStorage.getItem("pc.survey.draft") || "").includes("第11回 ふりかえり"))).toBe(true);

  // Another computer: the file brings the copies
  const other = await browser.newContext({ baseURL, locale: "ja-JP" }), pc2 = await other.newPage();
  await pc2.goto("share.html#exp=pack");
  await pc2.locator("[data-testid=pack-base] summary").click();
  await expect(pc2.locator("[data-testid=pack-base] li")).toHaveCount(0);
  await pc2.locator("[data-testid=pack-base-file]").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"items":[]}') });
  await expect.poll(() => plainText(pc2.locator(".toast"))).toContain("控えのファイルとして読み込めませんでした");
  await pc2.locator("[data-testid=pack-base-file]").setInputFiles(file);
  await expect(pc2.locator("[data-testid=pack-base] li")).toHaveCount(1);
  await pc2.locator(`[data-testid=kept-again-${pk.sid}]`).click();
  await expect(pc2.locator("[data-testid=pack-from]")).toBeVisible();
  await pc2.goto("./");
  const there = pc2.locator("#my .item");
  await expect(there).toHaveCount(2);
  await pc2.locator(`[data-testid=item-more-${solo.sid}]`).click();
  await pc2.locator("[data-testid=item-remove]").click();
  await expect(there).toHaveCount(1);
  await expect(pc2.locator(`[data-testid=item-${pk.sid}]`)).toBeVisible();
  await other.close();
});

test("a student's browser has no list of copies, and no page shows an empty part as the word 'null'", async ({ page, baseURL }) => {
  const words = () => page.evaluate(() => document.body.innerText.match(/\b(null|undefined)\b/g) || []);
  const sv = await handOut(page, baseURL, { exp: "survey", form: SURVEY, config: CONFIG });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG });
  await page.goto(`survey/?s=${sv.sid}`);                                              // outside a pack
  await page.locator(".sva-q").nth(0).locator("label").nth(3).click();
  await page.locator(".sva-next").click();
  await expect(page.locator(".sva-done")).toBeVisible();
  expect(await words()).toEqual([]);
  await page.goto(`experiments/magnitude/?s=${ex.sid}`);
  for (const [i, v] of [3, 8, 1, 10, 5, 2, 7, 4, 9, 6].entries()) await page.locator("#a" + i).fill(String(v));
  await expect(page.locator("#send .sendbox")).toBeVisible();
  expect(await words()).toEqual([]);
  await page.locator("#send .sendbox .btn.primary").click();
  await expect(page.locator("#send .ok-text, #send [role=status]").first()).toBeVisible();
  expect(await words()).toEqual([]);
  await page.goto("./");
  await expect(page.locator("#my")).toBeHidden();                                       // the catalogue, and nothing listed
  await expect(page.locator("#catalog")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("pc.kept"))).toBe(null);
  await page.goto("share.html#exp=pack");
  await expect(page.locator("[data-testid=pack-preview]")).toBeVisible();
  expect(await words()).toEqual([]);
});

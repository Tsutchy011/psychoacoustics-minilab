// 授業・マイ教材 (index.html#my, js/workspace-view.js): the teacher's materials by subject and class week, and the bar that
// joins the pages of one material (js/item-bar.js). Handouts are made on the local server.   npm run test:e2e
import { test, expect } from "@playwright/test";
import { cleanForm } from "../../js/survey/form.js";

const id = (page, name) => page.locator(`[data-testid="${name}"]`);
const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/\s+/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const rows = (page, more = "") => page.locator("#my .item" + more);
const names = page => rows(page).locator(".t").allTextContents().then(l => l.map(plain));
const menu = (page, name) => page.locator(`.menu.open [data-testid="${name}"]`);      // (a menu that is closing is still there for a moment)
const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const FORM = title => ({ v: 1, title, desc: "", quiz: { on: false, show: "teacher" }, items: [{ id: "q1", type: "short", title: "今日の感想を書いてください。", required: false, vis: "teacher" }] });
const CONFIG = title => ({ title, lang: "ja", link: { mode: "none" } });
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** A handout on the local server (never the public one), and what this browser keeps of it. Keys are not printed. */
async function handOut(page, baseURL, body) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ days: 30, ...body }) });
  expect(res.ok()).toBe(true);
  return res.json();
}
const mine = (r, title, more = {}) => ({ sid: r.sid, key: r.key, exp: r.exp, title, created_at: Date.now(), expires_at: r.expires_at, n: 0, ...more });
const answer = async (page, baseURL, sid, device, value) => expect((await page.request.post(new URL(`v1/sessions/${sid}/submit`, baseURL).href, {
  headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ device, value }) })).ok()).toBe(true);
/** What a teacher's browser has: { "pc.sessions": […], … }. The page is opened again with it. */
async function has(page, data) {
  await page.goto("./");
  await page.evaluate(d => { for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v)); }, data);
  await page.reload();
}
const library = (...titles) => ({ v: 2, current: "s", subjects: [{ id: "s", name: "聴覚心理学", created_at: 1 }],
  surveys: titles.map((title, i) => ({ id: "f" + i, subject: "s", title, saved_at: 1_000_000 - i, form: FORM(title) })) });
const pick = (page, field, name) => id(page, field).evaluate((n, name) => {
  n.value = [...n.options].find(o => o.textContent.replace(/[\u200b\u2060]/g, "").startsWith(name)).value;
  n.dispatchEvent(new Event("change", { bubbles: true }));
}, name);

test("a new browser opens the catalogue, one with something of a teacher their materials; an address and Back lead to either", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("#catalog")).toBeVisible();
  await expect(page.locator("#my")).toBeHidden();
  await expect(id(page, "tab-catalog")).toHaveAttribute("aria-current", "page");
  await id(page, "tab-my").click();
  await expect(id(page, "ws-start")).toBeVisible();                           // three ways to begin, and nothing else to read
  await expect(rows(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("#catalog")).toBeVisible();

  await has(page, { "pc.survey.library": library("第3回 質問") });
  await expect(page.locator("#my")).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await page.goto("./#catalog");
  await expect(page.locator("#catalog")).toBeVisible();
  await expect(page.locator("#topics .xcard").first()).toBeVisible();
  await id(page, "tab-my").click();
  await expect(rows(page)).toHaveCount(1);
});

for (const lang of ["ja", "en"]) test(`between a phone and a wide window every button of the header stays on one line, and nothing is wider than the page (${lang})`, async ({ page }) => {
  await page.addInitScript(l => localStorage.setItem("pc.lang", JSON.stringify(l)), lang);
  await page.goto("./");
  for (const width of [1100, 1020, 1008, 996, 990, 840]) {
    await page.setViewportSize({ width, height: 700 });
    const high = await page.locator(".ws-head :is(button, .ws-tabs a)").evaluateAll(all => all.filter(e => e.offsetWidth).map(e => [e.offsetHeight, e.textContent]).filter(([h]) => h > 42));
    expect(high, String(width)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBeLessThanOrEqual(0);
  }
});

test("the page of the materials opens at its top, with the header: its address names a part of the page, where Safari would go", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await has(page, { "pc.survey.library": library(...Array.from({ length: 9 }, (_, i) => `第${i + 1}回 質問`)) });
  await expect(rows(page).first()).toBeVisible();
  for (const to of ["my", "catalog", "my"]) {
    await page.evaluate(h => { scrollTo(0, 0); document.getElementById(h).hidden = false; location.hash = ""; location.hash = h; }, to);
    await expect(page.locator(`#tabs a[data-tab=${to}]`)).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(Math.round(scrollY))))))).toBe(0);
  }
});

test("what this browser kept before is listed once each, with the same buttons in the same places, and is not changed by looking at it", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { exp: "survey", form: FORM("第11回 ふりかえり"), config: CONFIG("第11回") });
  const ex = await handOut(page, baseURL, { exp: "magnitude", config: CONFIG("第10回") });
  const st = await handOut(page, baseURL, { exp: "survey", form: FORM("パックの質問"), config: CONFIG("第12回") });
  const pk = await handOut(page, baseURL, { exp: "pack", config: { title: "第12回 聴覚心理学", lang: "ja" }, pack: { steps: [{ sid: st.sid, title: "パックの質問" }] } });
  await answer(page, baseURL, sv.sid, "device-0001", JSON.stringify({ q1: "よく分かりました" }));
  const now = Date.now(), copy = (r, title, more = {}) => ({ sid: r.sid, exp: r.exp, title, lang: "ja", days: 30, at: now, ...more });
  const lib = library("第3回 質問", "第11回 ふりかえり"), draft = { v: 1, form: FORM("書きかけ"), savedId: "", base: "", at: now };
  const kept = { v: 1, items: [
    copy(pk, "第12回 聴覚心理学", { pack: { steps: [{ sid: st.sid, exp: "survey", title: "パックの質問", form: cleanForm(FORM("パックの質問")) }], riape: { mode: "none", includeSurvey: "summary" } } }),
    copy(sv, "第11回", { form: cleanForm(FORM("第11回 ふりかえり")) }), copy(ex, "第10回", { link: { mode: "none" } }),
    { sid: "past222", exp: "srm", title: "第9回", lang: "ja", days: 30, at: now - 50 * 86_400_000, link: { mode: "none" } },
    { sid: "past333", exp: "survey", title: "第8回", lang: "ja", days: 30, at: now - 60 * 86_400_000, form: cleanForm(FORM("第8回 質問")) }] };
  await has(page, { "pc.survey.library": lib, "pc.survey.draft": draft, "pc.kept": kept,
    "pc.sessions": [mine(pk, "第12回 聴覚心理学"), mine(st, "第12回", { pack: pk.sid }), mine(sv, "第11回"), mine(ex, "第10回")] });

  // The saved survey that was handed out as it is and its handout are one row; the pack's step is inside its pack
  await expect(rows(page)).toHaveCount(7);
  await expect(rows(page, "[data-state=live]")).toHaveCount(3);
  await expect(rows(page, "[data-state=draft]")).toHaveCount(2);
  await expect(rows(page, "[data-state=past]")).toHaveCount(2);
  await expect(id(page, `item-${sv.sid}`)).toContainText("1名");                 // asked for by itself
  const acts = async name => (await id(page, `item-${name}`).locator(".acts > .btn").allTextContents()).map(plain);
  expect(await acts(sv.sid)).toEqual(["編集", "配布・QR", "集計を見る"]);
  expect(await acts(pk.sid)).toEqual(["編集", "配布・QR", "集計を見る"]);
  expect(await acts(ex.sid)).toEqual(["配布・QR", "集計を見る"]);
  expect(await acts("f0")).toEqual(["編集", "配布する"]);
  expect(await acts("past333")).toEqual(["編集", "もう一度配布"]);
  expect(await acts("past222")).toEqual(["もう一度配布"]);
  // The button that matters stands at the same place in every row
  const right = await rows(page).locator(".acts > .a3").evaluateAll(l => [...new Set(l.map(b => Math.round(b.getBoundingClientRect().right)))]);
  expect(right.length).toBe(1);

  const after = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  expect(JSON.parse(after["pc.survey.library"])).toEqual(lib);
  expect(JSON.parse(after["pc.survey.draft"])).toEqual(draft);
  expect(JSON.parse(after["pc.kept"]).items.map(x => x.sid)).toEqual(kept.items.map(x => x.sid));
  expect(JSON.parse(after["pc.sessions"]).map(x => [x.sid, x.key])).toEqual([pk, st, sv, ex].map(x => [x.sid, x.key]));
  expect(after["pc.workspace"]).toBeUndefined();                              // nothing is written before the teacher changes something
});

test("weeks: a whole term at once, renamed, moved and deleted; what is in a deleted week stays, and Undo brings the week back", async ({ page }) => {
  await has(page, { "pc.survey.library": library("第3回 質問") });
  await id(page, "week-add").click();
  await expect(id(page, "week-name")).toHaveValue("第1回 ");                    // the next number is filled in
  await id(page, "week-fill").click();
  const weeks = page.locator("#my .lec:not(.loose) .fold > b"), list = async () => (await weeks.allTextContents()).map(plain);
  await expect(weeks).toHaveCount(15);
  expect((await list()).slice(0, 3)).toEqual(["第1回", "第2回", "第3回"]);       // as in a syllabus

  // The title says the week: one press sorts it
  await id(page, "sort-go").click();
  const third = page.locator("#my .lec", { has: page.locator(".fold > b", { hasText: /^第[\u200b\u2060]*3[\u200b\u2060]*回$/ }) });
  await expect(third.locator(".item")).toHaveCount(1);
  const week = (await third.getAttribute("data-testid")).replace("week-", "");

  await id(page, `week-${week}-more`).click();
  await menu(page, "week-rename").click();
  await id(page, "name-in").fill("第3回 音の高さ");
  await id(page, "name-go").click();
  expect((await list())[2]).toBe("第3回 音の高さ");
  await id(page, `week-${week}-more`).click();
  await menu(page, "week-up").click();
  expect((await list()).slice(0, 3)).toEqual(["第1回", "第3回 音の高さ", "第2回"]);

  await id(page, `week-${week}-more`).click();
  await menu(page, "week-remove").click();
  await expect(weeks).toHaveCount(14);
  await expect(id(page, "week-none").locator(".item")).toHaveCount(1);
  await id(page, "undo").click();
  await expect(weeks).toHaveCount(15);
  await expect(third.or(page.locator(`[data-testid="week-${week}"]`)).locator(".item")).toHaveCount(1);
});

test("a whole term prepared in advance: the empty weeks to come stand in one line, so that the week in use is at the top", async ({ page }) => {
  await has(page, { "pc.survey.library": library("第5回 質問"), "pc.workspace": { v: 1, order: "new", topics: [{ id: "wk5", subject: "s", name: "第5回 音の大きさ", at: 1 }], place: { "f:f0": { subject: "s", topic: "wk5", at: 1 } }, plans: [], link: {} } });
  const ahead = id(page, "weeks-ahead"), cards = page.locator("#my .lec .fold b"), texts = l => l.allTextContents().then(x => x.map(plain));
  await expect(ahead).toHaveCount(0);
  await id(page, "week-add").click();
  await id(page, "week-fill").click();
  await expect(ahead.locator("button")).toHaveCount(10);
  expect((await texts(ahead.locator("button"))).slice(0, 2)).toEqual(["＋第6回", "＋第7回"]);
  expect(await texts(cards)).toEqual(["第5回 音の大きさ", "第4回", "第3回", "第2回", "第1回"]);

  // A button adds to its week, and renames or deletes it
  const week = n => ahead.locator("button").filter({ hasText: `第${n}回` });
  await week(8).click();
  await menu(page, "week-rename").click();
  await id(page, "name-in").fill("第8回 両耳聴");
  await page.keyboard.press("Enter");
  await expect.poll(() => plainText(week(8))).toBe("＋第8回 両耳聴");
  await week(15).click();
  await menu(page, "week-remove").click();
  await expect(ahead.locator("button")).toHaveCount(9);
  await week(8).click();
  await page.locator('.menu.open [data-testid$="-survey"]').click();
  await ready(page);
  expect(await plainText(page.locator("#itemBar .place"))).toMatch(/第8回 両耳聴/);
  await id(page, "form-title").fill("予習アンケート");
  await page.locator(".sve-item .sve-title").first().fill("方向は、何で分かると思いますか。");
  await page.goto("./");
  await expect.poll(async () => (await texts(cards)).slice(0, 4)).toEqual(["第8回 両耳聴", "第7回", "第6回", "第5回 音の大きさ"]);
  expect(await texts(ahead.locator("button"))).toEqual([9, 10, 11, 12, 13, 14].map(n => `＋第${n}回`));

  // While something is looked for there is only what was found
  await id(page, "state-draft").click();
  await expect(ahead).toHaveCount(0);
  expect(await texts(cards)).toEqual(["第8回 両耳聴", "第5回 音の大きさ"]);

  // On a phone they are one line, pushed sideways; the page itself is never wider than the screen
  await id(page, "state-all").click();
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(ahead).toBeVisible();
    expect((await ahead.boundingBox()).height).toBeLessThan(60);
    expect(await wide(page)).toBeLessThanOrEqual(0);
  }
});

test("a survey made for a week: it stays there from the draft to the results, and each of its three pages is one press from the others", async ({ page }) => {
  await has(page, { "pc.survey.library": library("第3回 質問"), "pc.workspace": { v: 1, order: "new", topics: [
    { id: "wk12", subject: "s", name: "第12回 マスキング", at: 1 }, { id: "wk13", subject: "s", name: "第13回 音声の知覚", at: 2 }], place: {}, plans: [], link: {} } });
  await id(page, "week-wk13-add").click();
  await menu(page, "week-new-survey").click();
  await ready(page);
  const place = () => plainText(page.locator("#itemBar .place"));
  const views = async () => (await page.locator("#itemBar .ws-views > *").allTextContents()).map(plain);
  expect(await place()).toMatch(/^授業・マイ教材\/聴覚心理学\/第13回 音声の知覚/);
  await expect(id(page, "draft-note")).toBeVisible();
  await expect(id(page, "view-results")).toHaveAttribute("aria-disabled", "true");       // nothing to see before it is handed out
  await id(page, "form-title").fill("第13回 ふりかえり");
  await page.locator(".sve-item .sve-title").first().fill("よく分かった内容を書いてください。");
  await expect(page.locator("#itemBar h1")).toHaveText(/第13回/);
  // A draft like any other in the list, in its week
  await page.goto("./");
  await expect(id(page, "week-wk13").locator(".item")).toHaveCount(1);
  expect(await plainText(id(page, "week-wk13").locator(".item .t"))).toBe("第13回 ふりかえり");
  await id(page, "item-hand-editor").click();                                  // ［配布する］: the last look before it
  await id(page, "distribute").click();
  await page.waitForURL(/share\.html#open=\w{7}&view=qr$/);
  const sid = page.url().match(/open=(\w{7})/)[1];

  // 配布・QR → 集計 → 編集 → 配布・QR → 編集 → 集計: always one press, always the same three words in the same places
  await expect(page.locator("#qrBox svg")).toBeVisible();
  expect(await place()).toMatch(/第13回 音声の知覚/);
  expect(await views()).toEqual(["編集", "配布・QR", "集計"]);
  await id(page, "view-results").click();
  await expect(page.locator("#surveyCard")).toBeVisible();
  await expect(page.locator("#qrBox svg")).toBeHidden();
  await id(page, "edit-survey").click();
  await ready(page);
  await expect(id(page, "form-title")).toHaveValue("第13回 ふりかえり");
  expect(await place()).toMatch(/第13回 音声の知覚/);
  expect(await views()).toEqual(["編集", "配布・QR", "集計"]);
  await id(page, "tab-distribute").click();
  await expect(page.locator("#qrBox svg")).toBeVisible();
  await id(page, "edit-survey").click();
  await ready(page);
  await id(page, "view-results").click();
  await expect(page.locator("#surveyCard")).toBeVisible();

  // Another week, chosen on the page itself; Undo; and in the list it stands where the bar says
  await id(page, "place-change").click();
  await pick(page, "place", "第12回");
  await id(page, "place-go").click();
  expect(await place()).toMatch(/第12回 マスキング/);
  await id(page, "undo").click();
  await expect.poll(place).toMatch(/第13回 音声の知覚/);
  await page.locator("#itemBar .place a").nth(2).click();
  await expect(id(page, "week-wk13").locator(`[data-testid="item-${sid}"]`)).toBeVisible();
  await expect(id(page, "week-wk12").locator(".item")).toHaveCount(0);
});

test("the first material of all: its subject and week make themselves, the week by the number in its title", async ({ page }) => {
  const place = () => plainText(page.locator("#itemBar .place"));
  await page.goto("./#my");
  await id(page, "start-survey").click();
  await ready(page);
  await expect.poll(place).toMatch(/^授業・マイ教材\/未分類/);
  await id(page, "form-title").fill("第13回 ふりかえり");
  await expect.poll(place).toMatch(/^授業・マイ教材\/科目 1\/第13回/);
  await id(page, "form-title").fill("第14回 ふりかえり");
  await expect.poll(place).toMatch(/^授業・マイ教材\/科目 1\/第14回/);
  await page.goto("./");
  const week = page.locator('[data-testid^="week-"]').filter({ has: page.locator(".item") }).first();
  expect(await plainText(week)).toMatch(/第14回[\s\S]*第14回 ふりかえり/);
  await expect(rows(page)).toHaveCount(1);

  await page.evaluate(() => localStorage.clear());
  await page.goto("./#catalog");
  await id(page, "tab-my").click();
  await id(page, "start-pack").click();
  await id(page, "pack-title").fill("聴覚心理学");
  await expect.poll(place).toMatch(/科目 1\/第1回/);
  await id(page, "pack-title").fill("第12回 聴覚心理学");
  await expect.poll(place).toMatch(/科目 1\/第12回/);
});

test("finding: by words of the title, the week and the class code, and by state; a long week is shown in part", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { exp: "survey", form: FORM("聴力検査の復習"), config: CONFIG("第2回") });
  const titles = Array.from({ length: 16 }, (_, i) => `小問 ${i + 1}`), lib = library(...titles);
  await has(page, { "pc.survey.library": lib, "pc.sessions": [mine(sv, "第2回")], "pc.workspace": { v: 1, order: "new", topics: [{ id: "wk1", subject: "s", name: "第1回 音波", at: 1 }],
    place: Object.fromEntries(lib.surveys.map((x, i) => ["f:" + x.id, { subject: "s", topic: "wk1", at: 100 - i }])), plans: [], link: {} } });
  await expect(id(page, "week-wk1").locator(".item")).toHaveCount(12);
  await id(page, "week-rest").click();
  await expect(id(page, "week-wk1").locator(".item")).toHaveCount(16);
  await expect(id(page, "week-wk1").locator(".item").nth(12).locator("a").first()).toBeFocused();

  const q = id(page, "ws-q");
  for (const [words, n] of [["音波 小問 16", 1], ["ちょうりょく", 0], ["聴力検査", 1], [sv.sid, 1], [sv.sid.toUpperCase(), 1], ["小問　１６", 1], ["受付中", 1]]) {
    await q.fill(words);
    await expect(rows(page), words).toHaveCount(n);
  }
  await q.fill("ない言葉");
  await expect(id(page, "ws-none")).toBeVisible();
  await id(page, "ws-none").locator("xpath=..").locator("button").click();
  await expect(q).toHaveValue("");
  await id(page, "state-live").click();
  await expect(rows(page)).toHaveCount(1);
  expect(await plainText(id(page, "state-draft"))).toBe("下書き16");
  await id(page, "state-draft").click();
  await expect(id(page, "week-wk1").locator(".item").first()).toBeVisible();
  await expect(rows(page, "[data-state=live]")).toHaveCount(0);
});

test("an experiment from the catalogue: kept for a week, handed out from its row, and handed out again when its period is over", async ({ page, baseURL }) => {
  await has(page, { "pc.workspace": { v: 1, order: "new", topics: [{ id: "wk5", subject: "s", name: "第5回 ラウドネス", at: 1 }], place: {}, plans: [], link: {} }, "pc.survey.library": library() });
  await id(page, "week-wk5-add").click();
  await menu(page, "week-new-exp").click();
  await expect(page.locator("#pickBand")).toContainText("第5回");
  await id(page, "use-magnitude").click();
  await id(page, "use-keep").click();
  const row = id(page, "week-wk5").locator(".item");
  await expect(row).toHaveCount(1);
  expect(await plainText(row)).toMatch(/^ミニ実験\s*下書き\s*ラウドネスのマグニチュード推定.*配布する$/);
  await row.locator(".a3").click();
  await expect(page.locator("#itemBar .place")).toContainText("第5回");
  await page.locator("#startBtn").click();
  await page.waitForURL(/#open=\w{7}&view=qr$/);
  const sid = page.url().match(/open=(\w{7})/)[1];
  await page.goto("./");
  await expect(row).toHaveCount(1);
  await expect(id(page, `mine-open-${sid}`)).toBeVisible();

  // Deleted on another computer, or its period over: the copy is left, at the same place
  const { key } = await page.evaluate(() => JSON.parse(localStorage.getItem("pc.sessions"))[0]);
  expect((await page.request.post(new URL(`v1/sessions/${sid}/delete`, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ key, what: "session" }) })).ok()).toBe(true);
  await page.reload();
  await expect(id(page, "week-wk5").locator(".item[data-state=past]")).toHaveCount(1);
  await expect(id(page, "week-wk5-fold")).toHaveAttribute("aria-expanded", "false");      // a week that is over is folded
  await id(page, "week-wk5-fold").click();
  await expect(id(page, `kept-again-${sid}`)).toBeVisible();
  await id(page, `kept-again-${sid}`).click();
  await page.locator("#startBtn").click();
  await page.waitForURL(url => /view=qr$/.test(url.href) && !url.hash.includes(sid));
  await page.goto("./");
  await expect(row).toHaveCount(1);
  await expect(id(page, "week-wk5").locator(".item[data-state=live]")).toHaveCount(1);
});

test("⋯ of a material: moved to a new week, copied, deleted, and each of them undone", async ({ page }) => {
  await has(page, { "pc.survey.library": library("小テストの問題") });
  await id(page, "item-more-f0").click();
  await menu(page, "item-move").click();
  await pick(page, "place", "＋");
  await expect(id(page, "week-name")).toBeFocused();
  await id(page, "week-name").fill("第7回 音色");
  await id(page, "place-go").click();
  const week = page.locator("#my .lec:not(.loose)");
  await expect(week.locator(".item")).toHaveCount(1);
  expect(await plainText(week.locator(".fold > b"))).toBe("第7回 音色");
  await id(page, "item-more-f0").click();
  await menu(page, "item-copy").click();
  await expect(week.locator(".item")).toHaveCount(2);
  expect((await names(page)).sort()).toEqual(["小テストの問題", "小テストの問題（複製）"].sort());
  await id(page, "item-more-f0").click();
  await menu(page, "item-remove").click();
  expect(await names(page)).toEqual(["小テストの問題（複製）"]);
  await id(page, "undo").click();
  await expect(rows(page)).toHaveCount(2);
  // Another change since then: it says so rather than taking back the wrong thing
  await id(page, "item-more-f0").click();
  await menu(page, "item-remove").click();
  await page.evaluate(() => { const l = JSON.parse(localStorage.getItem("pc.survey.library")); l.current = "other"; localStorage.setItem("pc.survey.library", JSON.stringify(l)); });
  await id(page, "undo").click();
  await expect(page.locator(".toast")).toContainText("元に戻せませんでした");
  await expect(rows(page)).toHaveCount(1);
});

for (const lang of ["ja", "en"]) {
  test(`on a phone nothing is wider than the screen, menus and sheets included (${lang})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 780 });
    const sv = await handOut(page, baseURL, { exp: "survey", form: FORM("第11回 ふりかえり（前半のまとめと、次回の予告についての質問）"), config: CONFIG("第11回") });
    await has(page, { "pc.lang": lang, "pc.survey.library": library("第3回 質問"), "pc.sessions": [mine(sv, "第11回")] });
    if (lang === "en") await page.evaluate(() => document.querySelector("[data-lang-btn=en]").click());
    await expect(rows(page)).toHaveCount(2);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    const inside = async node => { const b = await node.boundingBox(); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(375); expect(b.y).toBeGreaterThanOrEqual(0); };
    await id(page, "ws-new").click();
    await expect(page.locator(".menu.open")).toBeVisible();
    await inside(page.locator(".menu.open"));
    await page.keyboard.press("Escape");
    await id(page, `item-more-${sv.sid}`).click();
    await inside(page.locator(".menu.open"));
    await menu(page, "item-move").click();
    await inside(id(page, "place-sheet"));
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    for (const path of [`share.html#open=${sv.sid}&view=qr`, `share.html#open=${sv.sid}`, `survey/edit.html#live=${sv.sid}`, "share.html#exp=pack", "share.html#exp=magnitude"]) {
      await page.goto("about:blank");
      await page.goto(path);
      await expect(page.locator("#itemBar .ws-views")).toBeVisible();
      await page.waitForTimeout(300);
      expect(await wide(page), path).toBeLessThanOrEqual(0);
    }
  });
}

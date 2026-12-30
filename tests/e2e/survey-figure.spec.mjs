// 統計の図 on the teacher's results page of a survey (js/survey/figure-card.js) in real browsers: a question becomes a
// figure; kinds, groups, names, headings; the result in sentences and numbers, the files; answers that arrive meanwhile;
// made-up numbers before class; what stays after a reload, and what comes along when the questions are handed out again.
// The class is the one of the unit tests, small enough to count by hand (server/test/fixtures/figure-class.mjs).
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FORM, ROWS, QUIZ, QUIZ_ROWS } from "../../server/test/fixtures/figure-class.mjs";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases left out, every space an ordinary one
const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);

const post = async (page, baseURL, path, data) => {
  const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
const answer = (page, baseURL, sv, who, answers) => post(page, baseURL, `/sessions/${sv.sid}/submit`, { device: `device-${who}-abcdefgh`, value: JSON.stringify(answers) });
/** A survey with answers on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, { form = FORM, rows = ROWS } = {}) {
  const sv = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: "第13回 聴覚心理学", lang: "ja", link: { mode: "none" } }, form });
  await Promise.all(rows.map((r, i) => answer(page, baseURL, sv, i, r.answers)));
  return sv;
}
/** The results page in the teacher's browser, which lists what it handed out. */
async function openResults(page, ...list) {
  if (!page.url().startsWith("http")) await page.goto("./");
  await page.evaluate(all => localStorage.setItem("pc.sessions", JSON.stringify(all)),
    list.map(sv => ({ sid: sv.sid, key: sv.key, exp: "survey", title: "第13回 聴覚心理学", created_at: Date.now(), expires_at: sv.expires_at, n: 0 })));
  await page.goto("about:blank");
  await page.goto(`share.html#open=${list[0].sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
}
const says = (page, id = "g1") => plainText(byId(page, "fig-text-" + id).locator(".result-words-text"));
const chart = (page, id = "g1") => byId(page, "fig-chart-" + id);
const label = async (page, id = "g1") => plain(await chart(page, id).getAttribute("aria-label"));
/** The words in the picture, from top to bottom as they were drawn. */
const inPicture = (page, id = "g1") => chart(page, id).locator("svg text").evaluateAll(all => all.map(n => n.textContent));
const table = (page, id = "g1") => byId(page, "fig-table-" + id).locator("tr").evaluateAll(rows => rows.map(r => [...r.children].map(c => c.textContent.replace(/[\u200b\u2060]/g, "").trim())));
const part = async (page, key) => { const d = byId(page, "fig-part-" + key); if (!(await d.evaluate(n => n.open))) await d.locator("summary").click(); };
const kinds = page => byId(page, "fig-kinds").locator("button").evaluateAll(all => all.map(b => b.dataset.testid.slice(9)));
const kept = page => page.waitForTimeout(600);                                           // the settings are saved after a short while
/** A file from the menu ［保存］, and its name (WebKit gives names with decomposed kana). */
const save = async (page, what, id = "g1") => {
  await byId(page, "fig-save-" + id).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator(`.menu.open [data-testid="fig-${what}"]`).click()]);
  return { path: await file.path(), name: file.suggestedFilename().normalize("NFC") };
};
const png = path => { const b = readFileSync(path); expect(b.subarray(1, 4).toString()).toBe("PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("more figures than one device can add, as from several (教員コード): all are shown, and none goes when one is changed", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), key = "pc.survey.panel." + sv.sid, stored = () => page.evaluate(k => ((JSON.parse(localStorage.getItem(k)) || {}).figs || []).map(d => d.title), key);
  await openResults(page, sv);
  await byId(page, "fig-make-q3").click();
  await part(page, "look");
  await byId(page, "fig-title").fill("見出し 1");
  await expect.poll(stored).toEqual(["見出し 1"]);
  await page.goto("about:blank");                                                          // (the page writes when it is left)
  await page.goto("./");
  await page.evaluate(k => {
    const st = JSON.parse(localStorage.getItem(k));
    st.figs = Array.from({ length: 34 }, (_, i) => ({ ...st.figs[0], id: "g" + (i + 1), title: "見出し " + (i + 1) }));
    localStorage.setItem(k, JSON.stringify(st));
  }, key);
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator("[data-testid^=fig-card-]")).toHaveCount(34);
  await byId(page, "fig-open-g34").click();
  await part(page, "look");
  await byId(page, "fig-title").filter({ visible: true }).fill("最後の図");
  await expect.poll(stored).toEqual([...Array.from({ length: 33 }, (_, i) => "見出し " + (i + 1)), "最後の図"]);
});

test("a question becomes a figure; kind, groups, a test and a heading at a press; all of it is there after a reload", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  await expect(byId(page, "tab-each")).toHaveAttribute("aria-pressed", "true");
  await byId(page, "fig-make-q3").click();
  await expect(byId(page, "tab-figs")).toHaveAttribute("aria-pressed", "true");
  await expect(byId(page, "fig-card-g1")).toBeVisible();
  await expect(page.locator(".sv-q").first()).toBeHidden();
  await expect(byId(page, "fig-q-q3")).toBeChecked();
  expect(await label(page)).toBe("授業の前の理解度 回答者 10人 平均は 2.70 です（回答者 10人）。 回答者10人のうち、最も多かった回答は「2」（4人、40%）です。");
  expect(await kinds(page)).toEqual(expect.arrayContaining(["column", "bar", "mean", "box", "stack"]));
  const first = await chart(page).innerHTML();

  // The mean of two groups
  await byId(page, "fig-kind-mean").click();
  await byId(page, "fig-by").selectOption("q1");
  expect(await says(page)).toBe("平均は、「ある」と答えた人で 3.00（SD 0.82、4人）、「ない」と答えた人で 2.00（SD 0.71、5人）です。差は 1.00 です。");
  expect(await chart(page).innerHTML()).not.toBe(first);
  expect(await inPicture(page)).toEqual(expect.arrayContaining(["ある", "ない", "3.00", "2.00"]));
  await byId(page, "fig-table-g1").locator("summary").click();
  expect(await table(page)).toEqual([["グループ", "平均", "SD", "中央値", "四分位範囲", "最小〜最大", "人数"], ["ある", "3.00", "0.82", "3", "2.75–3.25", "2–4", "4"], ["ない", "2.00", "0.71", "2", "2–2", "1–3", "5"]]);
  await part(page, "how");
  await byId(page, "fig-err").locator('[data-value="ci"]').click();
  await byId(page, "fig-test").check();
  expect(await says(page)).toContain("Welch の t 検定の結果は、t(6.0) = −1.94、p = .101、d = −1.32 でした。");

  // A heading of one's own, while the picture follows
  await part(page, "look");
  await byId(page, "fig-title").fill("楽器の経験と理解度");
  await expect.poll(() => inPicture(page).then(l => l[0])).toBe("楽器の経験と理解度");
  await byId(page, "fig-size").locator('[data-value="xl"]').click();
  await noOverflow(page);
  await kept(page);
  await page.reload();
  await expect(byId(page, "fig-card-g1")).toBeVisible();                                  // the tab is the one that was open
  expect(await plainText(page.locator("#figT-g1"))).toBe("図1楽器の経験と理解度");
  expect(await says(page)).toContain("Welch の t 検定");

  // The settings close, and the question leads to its figure
  await byId(page, "fig-open-g1").click();
  await byId(page, "fig-close-g1").click();
  await expect(byId(page, "fig-kinds")).toBeHidden();
  await expect(byId(page, "fig-open-g1")).toBeFocused();
  await byId(page, "tab-each").click();
  await expect(byId(page, "fig-card-g1")).toBeHidden();
  expect(await plainText(byId(page, "fig-make-q3"))).toBe("図1を見る");
  await byId(page, "fig-make-q3").click();
  await expect(byId(page, "fig-card-g1")).toBeVisible();
  await expect(byId(page, "fig-card-g2")).toHaveCount(0);
});

test("several questions, whose answers count, and groups with the questions the other way round", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "tab-figs").click();
  await byId(page, "fig-new").click();
  await expect(byId(page, "fig-kinds")).toHaveCount(0);                                   // nothing to draw before a question is chosen
  await byId(page, "fig-q-q3").check();
  await byId(page, "fig-q-q4").check();
  // The same scale twice: how each person changed
  await expect(byId(page, "fig-kind-pair")).toHaveAttribute("aria-pressed", "true");
  expect(await says(page)).toBe("平均は 2.70 から 3.60 へ、0.90 上がりました（10人）。10人のうち、上がった人は6人、変わらない人は3人、下がった人は1人です。");
  await part(page, "where");
  await byId(page, "fig-where-add").click();
  await byId(page, "fig-where-0").selectOption("q1");
  await byId(page, "fig-where-in-0").getByRole("button", { name: "ない" }).click();
  expect(await plainText(byId(page, "fig-where-count"))).toMatch(/10人.*5人/);
  await expect.poll(() => label(page)).toContain("対象：「楽器を習った経験はありますか。」に「ない」と答えた人 回答者 5人");
  await byId(page, "fig-where-0").selectOption("q7");
  await byId(page, "fig-where-lo-0").fill("２．５");                                       // full-width digits are numbers too
  await expect.poll(() => label(page)).toContain("回答者 5人");
  await byId(page, "fig-where-del-0").click();
  await expect.poll(() => label(page)).toContain("回答者 10人");

  // A table question goes in as a whole, or row by row
  await byId(page, "fig-q-q3").uncheck();
  await byId(page, "fig-q-q4").uncheck();
  await byId(page, "fig-q-q6").check();
  await expect(byId(page, "fig-q-q6.r2")).toBeChecked();
  await byId(page, "fig-q-q6.r2").uncheck();
  await expect(byId(page, "fig-q-q6")).toHaveJSProperty("indeterminate", true);
  await byId(page, "fig-q-q6").uncheck();
  // One question by another, and the other way round
  await byId(page, "fig-q-q2").check();
  await byId(page, "fig-by").selectOption("q1");
  expect(await label(page)).toMatch(/^最も聞き取りにくかった条件はどれですか。 「楽器を習った経験はありますか。」の回答別 回答者 9人/);
  await byId(page, "fig-swap").click();
  expect(await label(page)).toMatch(/^楽器を習った経験はありますか。 「最も聞き取りにくかった条件はどれですか。」の回答別 回答者 9人/);
});

test("names, order, items left out and picked out; copied, moved, deleted and back", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "fig-make-q2").click();
  await part(page, "items");
  const item = name => byId(page, "fig-items-answers").locator("li").filter({ has: page.getByRole("textbox", { name: `「${name}」の表示名` }) });
  await item("残響").getByRole("textbox").fill("残響あり");
  await expect.poll(() => inPicture(page)).toContain("残響あり");
  await item("変調雑音").getByRole("checkbox").uncheck();
  await expect.poll(() => label(page)).toContain("「変調雑音」を除く 回答者 9人");
  await item("残響").getByRole("button", { name: "強調する" }).click();
  await item("残響").getByRole("button", { name: "1つ上へ" }).click();
  await expect.poll(() => byId(page, "fig-items-answers").getByRole("textbox").evaluateAll(l => l.map(n => n.getAttribute("placeholder")))).toEqual(["定常雑音", "残響", "変調雑音", "その他"]);
  await byId(page, "fig-items-reset").click();
  await expect.poll(() => label(page)).toBe("最も聞き取りにくかった条件はどれですか。 回答者 10人 回答者10人のうち、最も多かった回答は「残響」（5人、50%）です。次に多いのは「定常雑音」（3人、30%）です。");
  await expect(byId(page, "fig-items-reset")).toHaveCount(0);

  // A second one, copied from the first: moved up, deleted, and back at its place
  const menu = async (id, what) => { await byId(page, "fig-more-" + id).click(); await page.locator(`.menu.open [data-testid="fig-${what}"]`).click(); };
  await menu("g1", "dup");
  const ring = byId(page, "fig-card-g2").locator('[data-testid="fig-kind-donut"]');
  await expect(byId(page, "fig-open-g1")).toHaveAttribute("aria-expanded", "false");       // one at a time is being worked on
  await ring.click();
  const order = () => page.locator(".sv-figs > section").evaluateAll(l => l.map(n => n.dataset.testid));
  expect(await order()).toEqual(["fig-card-g1", "fig-card-g2"]);
  await menu("g2", "up");
  expect(await order()).toEqual(["fig-card-g2", "fig-card-g1"]);
  await menu("g2", "del");
  await expect(byId(page, "fig-card-g2")).toHaveCount(0);
  await expect(byId(page, "fig-undelete")).toBeFocused();
  await byId(page, "fig-undelete").click();
  expect(await order()).toEqual(["fig-card-g2", "fig-card-g1"]);
  expect(await plainText(byId(page, "tab-figs"))).toBe("統計の図2");
  // Back to how it began, and that taken back
  await byId(page, "fig-open-g2").click();
  await menu("g2", "reset");
  await expect(ring).toHaveAttribute("aria-pressed", "false");
  await byId(page, "fig-unreset").click();
  await expect(ring).toHaveAttribute("aria-pressed", "true");
});

test("answers that arrive are drawn at once, and nobody's typing is disturbed", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await byId(page, "fig-make-q3").click();
  await part(page, "look");
  const title = byId(page, "fig-title");
  await title.click();
  await page.keyboard.type("授業の");
  await answer(page, baseURL, sv, 20, { q1: "o0", q3: 5 });
  await expect.poll(() => label(page), { timeout: 12_000 }).toContain("回答者 11人");
  await expect(title).toBeFocused();
  await page.keyboard.type("前");
  await expect(title).toHaveValue("授業の前");
  expect(await inPicture(page).then(l => l[0])).toBe("授業の前");

  // While the other tab is open too: a new figure brings the older ones up to date with it
  await byId(page, "tab-each").click();
  await answer(page, baseURL, sv, 21, { q1: "o1", q3: 5 });
  await expect.poll(() => plainText(page.locator(".sv-q").first()), { timeout: 12_000 }).toContain("回答 11");
  await byId(page, "fig-make-q1").click();
  expect(await label(page, "g2")).toContain("回答者 11人");                                  // two people have not answered q1
  expect(await label(page, "g1")).toContain("回答者 12人");
});

test("a button pressed right after another press, and held down while an answer comes in, does its work", async ({ page, baseURL }) => {
  // The figures are drawn anew when nothing is pressed any more: not under the second press, which would be lost
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await byId(page, "tab-figs").click();
  const idea = byId(page, "fig-idea").first(), middle = b => [b.x + b.width / 2, b.y + b.height / 2];
  await idea.click({ trial: true });                                                       // in its place, and at rest
  const next = middle(await idea.boundingBox());
  await page.mouse.click(...middle(await byId(page, "fig-ideas").locator("p.hint").first().boundingBox()));
  await page.mouse.move(...next);
  await page.mouse.down();
  await answer(page, baseURL, sv, 20, { q1: "o0", q3: 5 });
  await expect(page.locator("#countN")).toHaveText(String(ROWS.length + 1), { timeout: 12_000 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(byId(page, "fig-card-g1")).toBeVisible();
});

test("the result in one's own words, and the files: pictures, a drawing, numbers, everything in one", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "fig-make-q3").click();
  await byId(page, "fig-kind-mean").click();
  await byId(page, "fig-by").selectOption("q1");
  await byId(page, "fig-text-g1-edit").click();
  await byId(page, "fig-text-g1-area").fill("楽器の経験がある人のほうが、授業の前の理解度が高くなりました。\n<b>4人と5人</b>の比較です。");
  await byId(page, "fig-text-g1-done").click();
  expect(await says(page)).toBe("楽器の経験がある人のほうが、授業の前の理解度が高くなりました。<b>4人と5人</b>の比較です。");

  const picture = await save(page, "png");
  expect(picture.name).toMatch(/^第13回聴覚心理学_授業の前の理解度_図_\d{8}\.png$/);
  expect(png(picture.path)[0]).toBeGreaterThanOrEqual(1900);                              // sharp on a slide
  const report = await save(page, "report");
  expect(report.name).toContain("_結果のまとめ_");
  expect(png(report.path)[1]).toBeGreaterThan(png(picture.path)[1]);                     // the table and the words stand under it
  const svg = readFileSync((await save(page, "svg")).path, "utf8");
  expect(svg).toMatch(/^<svg viewBox="0 0 \d+ \d+"[^>]* xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).not.toMatch(/data-tip|undefined|NaN/);
  const lines = readFileSync((await save(page, "csv")).path, "utf8").replace(/^\ufeff/, "").split(/\r?\n/);
  expect(lines[0]).toBe("授業の前の理解度");
  expect(lines).toContain("<b>4人と5人</b>の比較です。");
  expect(lines.filter(l => /^\d+,(ある|ない),[1-5]$/.test(l))).toHaveLength(9);            // a line for each respondent

  // From two figures on, all of them in one picture
  await expect(byId(page, "fig-all")).toBeHidden();
  await byId(page, "tab-each").click();
  await byId(page, "fig-make-q6").click();
  const [all] = await Promise.all([page.waitForEvent("download"), byId(page, "fig-all").click()]);
  expect(all.suggestedFilename().normalize("NFC")).toMatch(/^第13回聴覚心理学_統計の図_\d{8}\.png$/);
  expect(png(await all.path())[1]).toBeGreaterThan(1500);
});

test("a picture goes to the clipboard, and a mark says its numbers under the pointer", async ({ page, baseURL }) => {
  await page.addInitScript(() => { navigator.clipboard.write = async items => { const b = await items[0].getType("image/png"); window.copied = [items.length, b.type, b.size > 5000]; }; });
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "fig-make-q2").click();
  await byId(page, "fig-copy-g1").click();
  await expect.poll(() => page.evaluate(() => window.copied)).toEqual([1, "image/png", true]);
  await expect(page.locator(".toast")).toContainText("コピーしました");
  await chart(page).locator("[data-tip]").nth(2).hover();
  await expect(page.locator(".sv-fig-tip")).toBeVisible();
  expect(await plainText(page.locator(".sv-fig-tip"))).toBe("50.0%（10人中5人）残響");
  await page.mouse.move(5, 5);
  await expect(page.locator(".sv-fig-tip")).toHaveCount(0);
});

test("before class the figures are made from made-up numbers, which say so; the first answer takes their place", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { rows: [] });
  await openResults(page, sv);
  await byId(page, "tab-figs").click();
  await expect(byId(page, "fig-made")).toBeVisible();
  await byId(page, "fig-ideas").locator('[data-kind="pair"]').click();
  await expect.poll(() => inPicture(page)).toContain("見本の数値（実際の回答ではありません）");
  expect(await label(page)).toMatch(/見本の数値（実際の回答ではありません）$/);
  for (const id of ["fig-save-g1", "fig-text-g1", "fig-table-g1", "fig-all"]) await expect(byId(page, id)).toBeHidden();     // nothing to take away
  await kept(page);
  await answer(page, baseURL, sv, 1, ROWS[0].answers);
  await expect(byId(page, "fig-save-g1")).toBeVisible({ timeout: 12_000 });
  await expect(byId(page, "fig-made")).toBeHidden();
  expect(await inPicture(page)).not.toContain("見本の数値（実際の回答ではありません）");
  expect(await label(page)).toContain("回答者 1人");
});

test("handed out again: the figures of the last time are there, without what was written about that class", async ({ page, baseURL }) => {
  const first = await handOut(page, baseURL);
  await openResults(page, first);
  await byId(page, "fig-make-q3").click();
  await byId(page, "fig-by").selectOption("q1");
  await part(page, "look");
  await byId(page, "fig-title").fill("楽器の経験と理解度");
  await byId(page, "fig-text-g1-edit").click();
  await byId(page, "fig-text-g1-area").fill("今年のクラスの結果です。");
  await byId(page, "fig-text-g1-done").click();
  await kept(page);
  await expect(byId(page, "fig-kept")).toHaveCount(0);

  // The same questions with a new code: as next year
  const second = await handOut(page, baseURL, { rows: ROWS.slice(0, 6) });
  await openResults(page, second, first);
  expect(await plainText(byId(page, "tab-figs"))).toBe("統計の図1");
  await byId(page, "tab-figs").click();
  expect(await plainText(byId(page, "fig-kept").locator("span").first())).toMatch(/^\d{4}年\d{1,2}月\d{1,2}日に配布したときの図の設定を引き継ぎました。$/);
  expect(await label(page)).toMatch(/^楽器の経験と理解度 「楽器を習った経験はありますか。」の回答別 回答者 6人/);
  expect(await says(page)).not.toContain("今年のクラス");
  await byId(page, "fig-kept-ok").click();
  await expect(byId(page, "fig-kept")).toHaveCount(0);
  await kept(page);
  await page.reload();
  await expect(byId(page, "fig-card-g1")).toBeVisible();
  await expect(byId(page, "fig-kept")).toHaveCount(0);

  // Other questions: nothing comes along
  const other = await handOut(page, baseURL, { form: { ...FORM, items: [{ ...FORM.items[2], title: "音の大きさ" }] }, rows: [] });
  await openResults(page, other, second, first);
  expect(await plainText(byId(page, "tab-figs"))).toBe("統計の図");
});

test("a quiz: the points, the share of right answers, and the right answer picked out", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL, { form: QUIZ, rows: QUIZ_ROWS }));
  await byId(page, "fig-make-k3").click();
  expect(await label(page)).toBe("スペクトルが決めるものは 回答者 4人 回答者4人のうち、最も多かった回答は「大きさ」（3人、75%）です。次に多いのは「音色」（1人、25%）です。 正解は「音色」です。");
  expect(await inPicture(page)).toContain("色のついた回答が正解です。");
  // Another question instead: its own right answer; and the questions together
  await byId(page, "fig-q-k3").uncheck();
  await byId(page, "fig-q-k2").check();
  await expect.poll(() => label(page)).toMatch(/正解は「大きさ」です。$/);
  await byId(page, "fig-ideas").locator("summary").click();
  await byId(page, "fig-ideas").locator('[data-kind="hist"]').click();
  expect(await label(page, "g2")).toBe("得点 回答者 4人 平均は 1.50（SD 1.29、4人）、中央値は 1.5 です。最小は 0、最大は 3 です。");
});

test("written answers: the teacher's categories become the figure, or the words that many of them used", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  const card = page.locator(".sv-q").filter({ hasText: "感想" });
  await card.getByRole("button", { name: "分類", exact: true }).click();
  for (const [i, word] of ["残響", "デモ"].entries()) {
    await card.getByRole("button", { name: "＋ 分類を追加" }).click();
    await card.getByRole("textbox", { name: "分類名" }).nth(i).fill(word + "について");
    await card.getByRole("textbox", { name: "キーワード" }).nth(i).fill(word);
  }
  await byId(page, "fig-make-q9").click();
  await expect(byId(page, "fig-q-q9#")).toBeChecked();
  expect(await inPicture(page)).toEqual(expect.arrayContaining(["残響について", "デモについて", "67%", "33%"]));
  // A category renamed on the other tab is renamed in the figure
  await byId(page, "tab-each").click();
  await card.getByRole("textbox", { name: "分類名" }).nth(1).fill("デモ音源");
  await byId(page, "tab-figs").click();
  await expect.poll(() => inPicture(page)).toContain("デモ音源");
  // The words themselves; one that says nothing is taken out where the answers are read
  await byId(page, "fig-q-q9#").uncheck();
  await byId(page, "fig-q-q9").check();
  await byId(page, "fig-kind-cloud").click();
  await expect.poll(() => inPicture(page)).toEqual(expect.arrayContaining(["残響", "面白い"]));
  await byId(page, "tab-each").click();
  await card.getByRole("button", { name: "一覧", exact: true }).click();
  await card.getByRole("button", { name: "「面白い」をよく使われた語から外す" }).click();
  await byId(page, "tab-figs").click();
  await expect.poll(() => inPicture(page)).not.toContain("面白い");
});

test("large, on the whole window: the arrow keys lead from figure to figure", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  for (const q of ["q2", "q3"]) { await byId(page, "tab-each").click(); await byId(page, "fig-make-" + q).click(); }
  await byId(page, "fig-big-g1").click();
  const stage = byId(page, "fig-stage");
  await expect(stage).toHaveAttribute("aria-label", /^最も聞き取りにくかった条件はどれですか。/);
  const box = () => stage.locator("svg").boundingBox(), view = page.viewportSize();
  await expect.poll(async () => (await box()).width).toBeGreaterThan(view.width * 0.95);  // (it grows out of its button)
  expect((await box()).height).toBeGreaterThan(view.height * 0.7);
  await expect(byId(page, "fig-big-prev")).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(stage).toHaveAttribute("aria-label", /^授業の前の理解度/);
  await expect(byId(page, "fig-big-next")).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await expect(stage).toHaveAttribute("aria-label", /^最も聞き取りにくかった条件はどれですか。/);
  await page.keyboard.press("Escape");
  await expect(byId(page, "fig-large")).toHaveCount(0);
  await expect(byId(page, "fig-big-g1")).toBeFocused();
});

test("what people wrote is only ever text, in the figure and in its settings", async ({ page, baseURL }) => {
  const nasty = '<img src=x onerror="window.hit=1">"&\'';
  const form = { title: "x", quiz: { on: false }, items: [{ id: "a", type: "radio", title: nasty, vis: "teacher", options: [{ id: "o0", label: nasty }, { id: "o1", label: "b" }], other: true }, { id: "b", type: "scale", title: "b", vis: "teacher", lo: 1, hi: 5 }] };
  await openResults(page, await handOut(page, baseURL, { form, rows: [["o0", 1], ["o1", 2], ["~" + nasty, 3], ["o0", 5]].map(([a, b]) => ({ answers: { a, b } })) }));
  await byId(page, "fig-make-a").click();
  for (const k of await kinds(page)) await byId(page, "fig-kind-" + k).click();
  await part(page, "items");
  await part(page, "look");
  await byId(page, "fig-title").fill(nasty);
  await byId(page, "fig-by").selectOption("b");
  await part(page, "where");
  await byId(page, "fig-where-add").click();
  await chart(page).locator("[data-tip]").first().hover();
  expect(await inPicture(page).then(l => l.slice(0, 4).join(""))).toContain("<img src=x");
  expect(await page.evaluate(() => [window.hit, document.querySelectorAll(".sv-figtab img, .sv-fig-tip img").length])).toEqual([undefined, 0]);
});

test("on a phone, in English: nothing is wider than the screen, and the picture stays above its settings", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("pc.lang", JSON.stringify("en")));
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "tab-figs").click();
  await noOverflow(page);
  await byId(page, "fig-ideas").locator('[data-kind="mean"]').first().click();
  const above = await Promise.all([chart(page), byId(page, "fig-kinds")].map(l => l.boundingBox()));
  expect(above[0].y + above[0].height).toBeLessThanOrEqual(above[1].y);
  for (const key of ["where", "how", "items", "look"]) await part(page, key);
  await byId(page, "fig-where-add").click();
  await noOverflow(page);
  const [pic, card] = await Promise.all([chart(page).boundingBox(), byId(page, "fig-card-g1").boundingBox()]);
  expect(pic.x).toBeGreaterThanOrEqual(card.x);
  expect(pic.x + pic.width).toBeLessThanOrEqual(card.x + card.width + 1);
  expect(pic.y).toBeGreaterThanOrEqual(0);                                                // still in sight beside the last settings
  expect(await label(page)).toMatch(/\d respondents/);
  await byId(page, "fig-big-g1").click();
  await noOverflow(page);
  expect((await byId(page, "fig-stage").locator("svg").boundingBox()).width).toBeLessThanOrEqual(375);
});

// Written answers that name something (何の音？) on the teacher's results page of a survey, in real browsers: the words as a
// cloud on the card of the question (js/survey/panel.js) and as the first figure of it (js/survey/figure-card.js), how a
// press on a word narrows the list of answers, and what students see of the words. A class of eight with made-up answers.
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { cleanForm, checkAnswers } from "../../js/survey/form.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const FORM = cleanForm({ title: "環境音クイズ", items: [
  { id: "w1", type: "short", title: "1番の音は、何の音だと思いますか？", vis: "teacher" },
  { id: "w2", type: "short", title: "2番の音は、何の音だと思いますか？", vis: "after" },
  { id: "w3", type: "paragraph", title: "気づいたことを書いてください。", vis: "teacher" },
] });
const WATER = ["水の音", "水を注ぐ音", "水", "川が流れる音", "水を注いだ", "雨の音", "水の流れる音", "水道の水"];
const BIRD = ["ニワトリ", "にわとり", "鶏の鳴き声", "ニワトリの声", "わかりません", "分からない", "赤ちゃん", "ニワトリ"];
const ROWS = WATER.map((w1, i) => ({ w1, w2: BIRD[i], w3: i % 2 ? "雑音が大きいと分かりにくい。" : "静かな部屋で聞きたい。" }));

const post = async (page, baseURL, path, data) => {
  const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
const answer = (page, baseURL, sv, who, answers) => post(page, baseURL, `/sessions/${sv.sid}/submit`, { device: `device-${who}-abcdefgh`, value: checkAnswers(FORM, answers).value });
/** The results of the class in the teacher's browser, on the local server (never the public one). */
async function openResults(page, baseURL) {
  const sv = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: "音の実験", lang: "ja", link: { mode: "none" } }, form: FORM });
  await Promise.all(ROWS.map((r, i) => answer(page, baseURL, sv, i, r)));
  await page.goto("./");
  await page.evaluate(s => localStorage.setItem("pc.sessions", JSON.stringify([{ sid: s.sid, key: s.key, exp: "survey", title: "音の実験", created_at: Date.now(), expires_at: s.expires_at, n: 0 }])), sv);
  await page.goto("about:blank");
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
  return sv;
}
/** The words of a cloud, the largest first: [word, size of its letters]. */
const words = locator => locator.locator("svg text").evaluateAll(all => all.map(n => [n.textContent, parseFloat(n.getAttribute("font-size"))]).filter(([w]) => w).sort((a, b) => b[1] - a[1]));
const only = async locator => (await words(locator)).map(x => x[0]);
const card = (page, id) => page.locator(".sv-q").filter({ has: byId(page, "fig-make-" + id) });
const listed = c => c.locator(".sv-ans-text").evaluateAll(all => all.map(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim())).then(l => l.sort());
const part = async (scope, key) => { const d = byId(scope, "fig-part-" + key); if (!(await d.evaluate(n => n.open))) await d.locator("summary").click(); };
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("a question that asks for a few words shows them as a cloud; a word in it narrows the list, like the one below", async ({ page, baseURL }) => {
  await openResults(page, baseURL);
  const cloud = byId(page, "res-cloud-w1"), c = card(page, "w1"), chip = w => c.locator(".sv-chip-w").filter({ hasText: w });
  await expect(cloud).toBeVisible();
  // Largest: what most people wrote. 音 is in nearly every answer and is left out; 注ぐ and 注いだ are one word
  const [first, second] = await words(cloud);
  expect(first[0]).toBe("水");
  expect(first[1]).toBeGreaterThan(second[1]);
  expect(new Set(await only(cloud))).toEqual(new Set(["水", "注ぐ", "流れる", "川", "雨", "水道"]));
  const [most, ...next] = (await c.locator(".sv-chip-w").evaluateAll(all => all.map(n => n.textContent))).slice(0, 3);
  expect([most, new Set(next)]).toEqual(["水6", new Set(["注ぐ2", "流れる2"])]);
  expect(plain(await cloud.getAttribute("aria-label"))).toMatch(/^ワードクラウド/);
  // Hiragana and katakana count together, as most people wrote it; those who could not tell are one word
  expect((await only(byId(page, "res-cloud-w2")))[0]).toBe("ニワトリ");
  expect(await only(byId(page, "res-cloud-w2"))).toContain("わからない");
  await expect(byId(page, "res-cloud-w3")).toHaveCount(0);
  // Pressed in the cloud, the word limits the list and is marked in both places; once more, and all are back
  await cloud.locator('[data-word="注ぐ"]').click();
  expect(await listed(c)).toEqual(["水を注いだ", "水を注ぐ音"].sort());
  await expect(chip("注ぐ")).toHaveAttribute("aria-pressed", "true");
  await expect(cloud.locator('[data-word="注ぐ"]')).toHaveClass(/on/);
  await cloud.locator('[data-word="注ぐ"]').click();
  await expect(c.locator(".sv-ans-text")).toHaveCount(8);
  await expect(chip("注ぐ")).toHaveAttribute("aria-pressed", "false");
  // Taken out below, it is gone from the cloud as well, also after a reload
  await c.getByRole("button", { name: "「流れる」をよく使われた語から外す" }).click();
  await expect.poll(() => only(cloud)).not.toContain("流れる");
  await page.waitForTimeout(600);
  await page.reload();
  await expect(cloud).toBeVisible();
  expect(await only(cloud)).toEqual(expect.arrayContaining(["水", "注ぐ"]));
  expect(await only(cloud)).not.toContain("流れる");
});

test("the cloud is as wide as its place, in the colours of the page, and takes in what arrives", async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const sv = await openResults(page, baseURL), cloud = byId(page, "res-cloud-w1"), svg = cloud.locator("svg"), wide = () => svg.evaluate(n => n.viewBox.baseVal.width);
  expect(await wide()).toBeGreaterThan(500);
  const colour = () => svg.locator("text").first().evaluate(n => n.getAttribute("fill")), light = await colour();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect.poll(wide).toBeLessThan(345);
  await noOverflow(page);
  // No word is cut off or lies on another one
  const boxes = await svg.locator("text").evaluateAll(all => all.map(n => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; })), frame = await svg.boundingBox();
  for (const [l, , r] of boxes) { expect(l).toBeGreaterThanOrEqual(frame.x - 1); expect(r).toBeLessThanOrEqual(frame.x + frame.width + 1); }
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; dispatchEvent(new CustomEvent("themechange")); });
  await expect.poll(colour).not.toBe(light);
  await answer(page, baseURL, sv, 20, { w1: "滝の音" });
  await expect.poll(() => only(cloud), { timeout: 15_000 }).toContain("滝");
});

test("made into a figure, written answers are a word cloud at first; the words of one person can be left out", async ({ page, baseURL }) => {
  await openResults(page, baseURL);
  await byId(page, "fig-make-w1").click();
  const chart = byId(page, "fig-chart-g1");
  await expect(byId(page, "fig-kind-cloud")).toHaveAttribute("aria-pressed", "true");
  expect(await only(chart)).toEqual(expect.arrayContaining(["水", "注ぐ", "川", "雨"]));
  const rare = byId(page, "fig-rare");
  await part(page, "how");
  await expect(rare).toBeChecked();
  await rare.uncheck();
  await expect.poll(() => only(chart)).not.toContain("川");
  const left = await only(chart);
  expect(left).toEqual(expect.arrayContaining(["水", "注ぐ", "流れる"]));
  expect(plain(left.join(""))).toContain("2人以上が書いた言葉だけを示しています。");
  // Bars have the shares, and nothing to choose about these words
  await byId(page, "fig-kind-bar").click();
  await expect.poll(() => only(chart)).toEqual(expect.arrayContaining(["水", "75%"]));
  await expect(rare).toHaveCount(0);
  // Where sentences are written, a cloud as well; the words of one person only if the teacher wants them
  await byId(page, "tab-each").click();
  await byId(page, "fig-make-w3").click();
  const g2 = byId(page, "fig-card-g2");
  await expect(byId(g2, "fig-kind-cloud")).toHaveAttribute("aria-pressed", "true");
  await part(g2, "how");
  await expect(byId(g2, "fig-rare")).not.toBeChecked();
  expect(await only(byId(page, "fig-chart-g2"))).toEqual(expect.arrayContaining(["雑音", "部屋"]));
});

test("in the pictures to hand out, a word that one person wrote is there only if the teacher has said so", async ({ page, baseURL }) => {
  await openResults(page, baseURL);
  await byId(page, "fig-make-w1").click();
  await expect.poll(() => only(byId(page, "fig-chart-g1"))).toContain("川");
  await byId(page, "fig-sheets").click();
  const picture = byId(page, "sheet-picture");
  await expect.poll(() => only(picture)).toContain("注ぐ");
  expect(await only(picture)).not.toContain("川");
  await byId(page, "sheet-close").click();
  const own = byId(page, "fig-card-g1");                                                  // (the dialog has the same setting, for its pictures alone)
  await part(own, "how");
  await byId(own, "fig-rare").uncheck();
  await byId(own, "fig-rare").check();
  await byId(page, "fig-sheets").click();
  await expect.poll(() => only(picture)).toContain("川");
});

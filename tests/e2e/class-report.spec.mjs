// 結果のまとめ on the results page of a mini experiment (js/share.js, js/class-report.js, js/result-words.js) in real browsers:
// the result in sentences under the chart, written anew by the teacher, and one picture with the chart, the table and
// these sentences.   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);

/** A class session of an experiment on the local server, with results that the experiment's spec.js makes up. */
async function handOut(page, baseURL, exp, n) {
  const post = async (path, data) => {
    const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  const spec = (await import(`../../experiments/${exp}/spec.js`)).default;
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const dice = { chance: p => rnd() < p, normal: (m, sd) => m + sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) };
  const s = await post("/sessions", { exp, days: 1, config: { title: "第9回 聴覚心理学", lang: "ja", link: { mode: "none" } } });
  await Promise.all(Array.from({ length: n }, () => spec.sample(dice)).map((value, i) => post(`/sessions/${s.sid}/submit`, { device: `device-${i}-abcdefgh`, value })));
  return s;
}
/** Its results page in the teacher's browser. The key stays in the test: it is not printed. */
async function openResults(page, exp, s) {
  await page.goto("./");
  await page.evaluate(x => localStorage.setItem("pc.sessions", JSON.stringify([x])), { sid: s.sid, key: s.key, exp, title: "第9回 聴覚心理学", created_at: Date.now(), expires_at: s.expires_at, n: 0 });
  await page.goto(`share.html#open=${s.sid}`);
  await expect(page.locator("#chart svg")).toBeVisible();
}
/** The picture 結果のまとめ: its name (WebKit gives names with decomposed kana) and its size in pixels. */
async function saveReport(page) {
  const [file] = await Promise.all([page.waitForEvent("download"), byId(page, "save-report").click()]), png = readFileSync(await file.path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  return { name: file.suggestedFilename().normalize("NFC"), width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}
const paragraphs = page => byId(page, "words").locator(".result-words-text p");
const sentences = page => paragraphs(page).evaluateAll(all => all.map(n => n.textContent.replace(/[\u200b\u2060]/g, "")));

test("the sentences stand under the chart; the teacher's own text stays after a reload and goes into the picture", async ({ page, baseURL }) => {
  const s = await handOut(page, baseURL, "srm", 14);
  await openResults(page, "srm", s);
  const auto = await sentences(page);
  expect(auto.length).toBeGreaterThan(0);
  expect(auto.join("")).toMatch(/正答率.*dB/);
  expect(auto.join("")).not.toMatch(/undefined|NaN|\{|\?\?/);
  const [chart, words] = [await page.locator("#chart").boundingBox(), await byId(page, "words").boundingBox()];
  expect(words.y).toBeGreaterThan(chart.y + chart.height - 1);
  const first = await saveReport(page);
  expect(first.name).toMatch(/^第9回聴覚心理学_方向性マスキング解除（SRM）_結果のまとめ_\d{8}\.png$/);
  expect(first.width).toBeGreaterThan(1500);                                              // wide enough to read on a slide

  // The automatic sentences are there to start from, without the invisible marks for line breaks
  await byId(page, "words-edit").click();
  await expect(byId(page, "words-area")).toBeFocused();
  expect(await byId(page, "words-area").inputValue()).toBe(auto.join("\n"));
  // Nothing changed: they stay automatic
  await byId(page, "words-area").press("End");
  await byId(page, "words-area").pressSequentially("。");
  await byId(page, "words-area").press("Backspace");
  await byId(page, "words-done").click();
  await expect(byId(page, "words-auto")).toHaveCount(0);

  // Written anew: a longer text makes a taller picture
  await byId(page, "words-edit").click();
  await byId(page, "words-area").fill(Array.from({ length: 12 }, (_, i) => `${i + 1}つめの文です。`).join("\n"));
  await byId(page, "words-done").click();
  await expect(paragraphs(page)).toHaveCount(12);
  expect((await saveReport(page)).height).toBeGreaterThan(first.height + 200);
  await page.reload();
  await expect(paragraphs(page)).toHaveCount(12);
  await byId(page, "words-auto").click();
  expect(await sentences(page)).toEqual(auto);
  expect(await page.evaluate(sid => localStorage.getItem("pc.report." + sid), s.sid)).toBeNull();
  await page.locator("[data-lang-btn=en]").first().click();
  await expect(byId(page, "words")).toContainText("Result in words");
  expect((await sentences(page)).join("")).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
});

test("two charts, on a phone: nothing is wider than the screen; a deleted session takes the text along", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  const s = await handOut(page, baseURL, "localization", 8);
  await openResults(page, "localization", s);
  await expect(page.locator("#matrix svg")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const picture = await saveReport(page);
  expect(picture.name).toContain("_結果のまとめ_");
  expect(picture.height).toBeGreaterThan(picture.width);                                  // both charts are in it, one below the other

  await byId(page, "words-edit").click();
  await byId(page, "words-area").fill("前後の取りちがえが見られました。");
  await byId(page, "words-done").click();
  const kept = () => page.evaluate(sid => localStorage.getItem("pc.report." + sid), s.sid);
  expect(await kept()).toContain("前後の取りちがえ");
  await byId(page, "view-share").click();
  await page.locator("#delSession").evaluate(n => { const d = n.closest("details"); if (d) d.open = true; });
  await page.locator("#delSession").click();
  await page.locator("#confirmYes").click();
  await expect.poll(kept).toBeNull();
});

// 条件別の集計 on the teacher's results page of a survey (js/survey/analysis-card.js) in real browsers: conditions and right
// answers chosen by hand, pasted, or written by an AI chat; the chart, the table, the result in sentences, the files;
// what stays after a reload, and what comes along when the same questions are handed out again.   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out, a space that keeps
// a number with its unit (U+00A0) as an ordinary one
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").replace(/\u00a0/g, " ").trim());
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);

// 12 trials in one grid, and 12 made-up people: in trial i, UP[i] of them answer 上がった
const FORM = {
  title: "音の高さの実験", quiz: { on: false },
  items: [
    { id: "q1", type: "grid", title: "2つめの純音の高さはどう聞こえましたか？", vis: "teacher", rows: Array.from({ length: 12 }, (_, i) => ({ id: "r" + (i + 1), label: `${i + 1}番` })),
      cols: [{ id: "up", label: "上がった" }, { id: "dn", label: "下がった" }] },
    { id: "q2", type: "radio", title: "楽器を習った経験はありますか。", vis: "teacher", options: [{ id: "a", label: "ある" }, { id: "b", label: "ない" }] },
    { id: "q3", type: "paragraph", title: "感想", vis: "teacher" },
  ],
};
const SIZE = "大 中 大 小 中 小 中 小 大 中 大 小", WAY = "上 上 下 上 上 下 下 上 下 下 上 下";
const UP = [12, 7, 1, 7, 12, 1, 0, 7, 1, 1, 12, 2];
const PEOPLE = Array.from({ length: 12 }, (_, p) => ({
  q1: Object.fromEntries(UP.map((k, i) => ["r" + (i + 1), (p + 12 - (i * 5) % 12) % 12 < k ? "up" : "dn"])), q2: p < 5 ? "a" : "b",
}));

/** A survey with answers on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, { form = FORM, people = PEOPLE } = {}) {
  const post = async (path, data) => {
    const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  const sv = await post("/sessions", { exp: "survey", days: 1, config: { title: "第12回 聴覚心理学", lang: "ja", link: { mode: "none" } }, form });
  await Promise.all(people.map((a, i) => post(`/sessions/${sv.sid}/submit`, { device: `device-${i}-abcdefgh`, value: JSON.stringify(a) })));
  return sv;
}
/** The results page in the teacher's browser, which lists what it handed out. */
async function openResults(page, ...list) {
  if (!page.url().startsWith("http")) await page.goto("./");
  await page.evaluate(all => localStorage.setItem("pc.sessions", JSON.stringify(all)),
    list.map(sv => ({ sid: sv.sid, key: sv.key, exp: "survey", title: "第12回 聴覚心理学", created_at: Date.now(), expires_at: sv.expires_at, n: 0 })));
  await page.goto("about:blank");
  await page.goto(`share.html#open=${list[0].sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
}
async function pasteIn(page, text) {
  if (!(await byId(page, "an-paste").isVisible())) await byId(page, "an-paste-open").click();
  await byId(page, "an-paste").fill(text);
  await byId(page, "an-apply").click();
}
/** The table of values, row by row, as read. */
const table = (page, id = "a1") => byId(page, "an-table-" + id).locator("tr").evaluateAll(rows => rows.map(r => [...r.children].map(c => c.textContent.replace(/[\u200b\u2060]/g, "").trim())));
/** A file saved by a button, and its name (WebKit gives names with decomposed kana). */
const save = async (page, id) => { const [file] = await Promise.all([page.waitForEvent("download"), byId(page, id).click()]); return { path: await file.path(), name: file.suggestedFilename().normalize("NFC") }; };
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("more of them than one device can add, as from several (教員コード): all are shown, and none goes when one is changed", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), stored = () => page.evaluate(k => ((JSON.parse(localStorage.getItem(k)) || {}).an || []).map(d => d.title), "pc.survey.panel." + sv.sid);
  await openResults(page, sv);
  await byId(page, "an-make-q1").click();
  await expect(byId(page, "an-card-a1")).toBeVisible();
  await byId(page, "an-title").fill("集計 1");
  await expect.poll(stored).toEqual(["集計 1"]);
  await page.goto("about:blank");                                                          // (the page writes when it is left)
  await page.goto("./");
  await page.evaluate(k => {
    const st = JSON.parse(localStorage.getItem(k));
    st.an = Array.from({ length: 24 }, (_, i) => ({ ...st.an[0], id: "a" + (i + 1), title: "集計 " + (i + 1) }));
    localStorage.setItem(k, JSON.stringify(st));
  }, "pc.survey.panel." + sv.sid);
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator("[data-testid^=an-card-]")).toHaveCount(24);
  await byId(page, "an-open-a24").click();
  await byId(page, "an-title").filter({ visible: true }).fill("最後の集計");
  await expect.poll(stored).toEqual([...Array.from({ length: 23 }, (_, i) => "集計 " + (i + 1)), "最後の集計"]);
});

test("conditions and right answers chosen by hand give means and SDs; everything is there again after a reload", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await byId(page, "an-make-q1").click();
  await expect(byId(page, "an-card-a1")).toBeVisible();
  await expect(byId(page, "an-make-q3")).toHaveCount(0);                                   // written answers have no mean

  // A name and its levels, then a level and the right answer for every trial
  await byId(page, "an-cond-name-0").fill("音程のずれ");
  await byId(page, "an-cond-levels-0").fill("大、中、小");
  const sizes = SIZE.split(" "), ways = WAY.split(" ");
  for (let i = 0; i < 12; i++) {
    await byId(page, `an-level-0-${i}`).getByRole("button", { name: sizes[i], exact: true }).click();
    await byId(page, `an-right-${i}`).getByRole("button", { name: ways[i] === "上" ? "上がった" : "下がった" }).click();
  }
  await byId(page, "an-table-a1").locator("summary").click();
  await expect.poll(() => table(page)).toEqual([
    ["音程のずれ", "平均", "SD", "人数", "問題数"],
    ["大", "95.8%", "9.7", "12", "4"], ["中", "87.5%", "13.1", "12", "4"], ["小", "72.9%", "19.8", "12", "4"],
  ]);
  expect(await plainText(page.locator("#anT-a1"))).toBe("音程のずれ別の正答率");
  expect(await plainText(byId(page, "an-text-a1").locator(".result-words-text"))).toBe("正答率の平均は、音程のずれが「大」のとき 95.8%（SD 9.7）、「中」のとき 87.5%（SD 13.1）、「小」のとき 72.9%（SD 19.8）でした。"
    + "最も高いのは「大」、最も低いのは「小」で、差は 22.9 ポイントです。");
  await expect(byId(page, "an-chart-a1")).toHaveAttribute("aria-label", /音程のずれ別の正答率.*95\.8%/);
  // A chosen level pressed again is taken back: the trial is left out
  await byId(page, "an-level-0-11").getByRole("button", { name: "小", exact: true }).click();
  await expect.poll(async () => (await table(page))[3]).toEqual(["小", "69.4%", "22.3", "12", "3"]);
  await byId(page, "an-level-0-11").getByRole("button", { name: "小", exact: true }).click();

  // Names that change between press and release (a word still being converted in the field ends with the press): it counts
  const small = byId(page, "an-level-0-0").getByRole("button", { name: "小", exact: true });
  await small.hover();                                                                     // (the last press was at the end of the table: the first row can be out of sight)
  await page.mouse.down();
  await byId(page, "an-cond-levels-0").evaluate(n => { n.value = "大、中、小、なし"; n.dispatchEvent(new Event("input", { bubbles: true })); });
  await expect(byId(page, "an-level-0-0").getByRole("button")).toHaveCount(4);
  await page.mouse.up();
  await expect(small).toHaveAttribute("aria-pressed", "true");
  await byId(page, "an-level-0-0").getByRole("button", { name: "大", exact: true }).click();
  await expect(small).toHaveAttribute("aria-pressed", "false");
  expect(await byId(page, "an-level-0-0").getAttribute("aria-label")).toBe("1番の音程のずれ");
  await byId(page, "an-cond-levels-0").fill("大、中、小");
  await expect(byId(page, "an-level-0-0").getByRole("button")).toHaveCount(3);
  await byId(page, "an-cond-levels-0").press("Enter");

  // Another level name while typing: the trials keep their level
  await byId(page, "an-cond-levels-0").fill("2半音、1半音、4分の1半音");
  await expect.poll(async () => (await table(page)).map(r => r[0])).toEqual(["音程のずれ", "2半音", "1半音", "4分の1半音"]);
  // By the instrument question, as colours; error bars and the form of the chart
  await byId(page, "an-by").selectOption("q:q2");
  await expect.poll(async () => (await table(page))[0]).toEqual(["音程のずれ", "ある", "ない", "人数", "問題数"]);
  await byId(page, "an-by").selectOption("");
  await byId(page, "an-err").locator('[data-value="ci"]').click();
  await byId(page, "an-form").locator('[data-value="line"]').click();
  await expect.poll(async () => (await table(page))[0]).toContain("95%信頼区間");
  await byId(page, "an-title").fill("ずれの大きさと正答率");
  await byId(page, "an-open-a1").click();
  await expect(byId(page, "an-grid")).toHaveCount(0);

  await page.waitForTimeout(600);                                                         // saved after a short while
  await page.reload();
  await expect(byId(page, "an-card-a1")).toBeVisible();
  expect(await plainText(page.locator("#anT-a1"))).toBe("ずれの大きさと正答率");
  await expect.poll(async () => (await table(page)).map(r => r[1])).toEqual(["平均", "95.8%", "87.5%", "72.9%"]);
  await noOverflow(page);
});

test("everything pasted at once, taken back, and written by an AI chat", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "an-make-q1").click();
  await pasteIn(page, `音程のずれ：${SIZE}\n正答：${WAY}`);
  expect(await plainText(byId(page, "an-msg").locator("p").first())).toBe("反映しました（条件 1つ、正答 12問）。");
  await expect.poll(async () => (await table(page)).length).toBe(4);
  // One entry too few is said, and nothing is guessed
  await pasteIn(page, "方向：上 上 下");
  expect(await plainText(byId(page, "an-msg"))).toContain("「方向」の数（3個）が、問題の数（12問）と合いません。");
  await expect(byId(page, "an-paste")).toHaveValue("方向：上 上 下");
  await pasteIn(page, `方向：${WAY}`);
  await expect.poll(async () => (await table(page))[0]).toEqual(["音程のずれ", "上", "下", "人数", "問題数"]);
  await byId(page, "an-undo").click();
  await expect.poll(async () => (await table(page))[0]).toEqual(["音程のずれ", "平均", "SD", "人数", "問題数"]);

  // The request holds the questions and the wish, no answer of a student
  await byId(page, "an-ai-open").click();
  await byId(page, "an-wish").fill("問題ごとの正答率も出してください");
  const request = await byId(page, "an-request").inputValue();
  for (const s of ["2つめの純音の高さはどう聞こえましたか？", "問題ごとの正答率も出してください", '"trials":["大","中","大"']) expect(request).toContain(s);
  expect(request).not.toMatch(/[\u200b\u2060]|undefined|device/);
  // Its reply, with words around the JSON: two analyses
  const set = JSON.parse(request.match(/```json\n([\s\S]*?)\n```/)[1]);
  await pasteIn(page, "はい、2つ作りました。\n```json\n" + JSON.stringify([{ ...set, error: "se" }, { ...set, x: "trial", color: "音程のずれ" }]) + "\n```\nご確認ください。");
  expect(await plainText(byId(page, "an-msg").locator("p").first())).toBe("反映しました（集計 2件、条件 1つ、正答 12問）。");
  await expect(byId(page, "an-card-a2")).toBeVisible();
  await expect.poll(async () => (await table(page))[0]).toEqual(["音程のずれ", "平均", "SD", "SE", "人数", "問題数"]);
  expect(await plainText(page.locator("#anT-a2"))).toBe("問題別の正答率");
  await expect.poll(async () => (await table(page, "a2"))[2]).toEqual(["2番", "中", "上がった", "58.3%", "12", "1"]);

  // Deleted, and back again
  await byId(page, "an-del-a2").click();
  await expect(byId(page, "an-card-a2")).toHaveCount(0);
  await expect(byId(page, "an-undelete")).toBeFocused();
  await byId(page, "an-undelete").click();
  await expect(byId(page, "an-card-a2")).toBeVisible();
  await expect(page.locator(".sv-an-gone")).toHaveCount(0);
});

test("the result in words can be written anew, and goes into the picture to share", async ({ page, baseURL }) => {
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "an-make-q1").click();
  await pasteIn(page, `音程のずれ：${SIZE}\n正答：${WAY}`);
  await byId(page, "an-text-a1-edit").click();
  await expect(byId(page, "an-text-a1-area")).toBeFocused();
  await expect(byId(page, "an-text-a1-area")).toHaveValue(/^正答率の平均は/);
  await byId(page, "an-text-a1-area").fill("音程のずれが大きいほど、正答率が高くなりました。\n<b>4分の1半音</b>でも、7割の人が正答しています。");
  await byId(page, "an-text-a1-done").click();
  const words = byId(page, "an-text-a1").locator(".result-words-text p");
  await expect(words).toHaveCount(2);
  expect(await plainText(words.nth(1))).toBe("<b>4分の1半音</b>でも、7割の人が正答しています。");
  await page.waitForTimeout(600);
  await page.reload();
  await expect(words).toHaveCount(2);

  const report = await save(page, "an-report-a1"), png = readFileSync(report.path);
  expect(report.name).toMatch(/^第12回聴覚心理学_音程のずれ別の正答率_結果のまとめ_\d{8}\.png$/);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16)).toBeGreaterThan(1500);                                     // wide enough to read on a slide
  expect((await save(page, "an-png-a1")).name).toContain("_グラフ_");
  const csv = await save(page, "an-csv-a1"), lines = readFileSync(csv.path, "utf8").replace(/^\ufeff/, "").split(/\r?\n/);
  expect(csv.name).toMatch(/^第12回聴覚心理学_音程のずれ別の正答率_表_\d{8}\.csv$/);
  expect(lines[0]).toBe("音程のずれ別の正答率");
  expect(lines.some(l => l.startsWith("大,95.8333,9.7312,"))).toBe(true);
  expect(lines.filter(l => /^\d+,/.test(l))).toHaveLength(12);                             // a line for each respondent

  await byId(page, "an-text-a1-auto").click();
  expect(await plainText(words.first())).toMatch(/^正答率の平均は/);
});

test("handed out again: the settings of the last time are there, with a line that asks to check them", async ({ page, baseURL }) => {
  const first = await handOut(page, baseURL);
  await openResults(page, first);
  await byId(page, "an-make-q1").click();
  await pasteIn(page, `音程のずれ：${SIZE}\n正答：${WAY}`);
  await byId(page, "an-text-a1-edit").click();
  await byId(page, "an-text-a1-area").fill("今年のクラスの結果です。");
  await byId(page, "an-text-a1-done").click();
  await page.waitForTimeout(600);
  await expect(byId(page, "an-kept")).toHaveCount(0);

  // The same questions with a new code: as next year
  const second = await handOut(page, baseURL, { people: PEOPLE.slice(0, 6) });
  await openResults(page, second, first);
  await byId(page, "tab-figs").click();
  await expect(byId(page, "an-card-a1")).toBeVisible();
  expect(await plainText(byId(page, "an-kept").locator("span").first())).toMatch(/^\d{4}年\d{1,2}月\d{1,2}日に配布したときの集計の設定を引き継ぎました。問題の順番や条件が今回も同じか、確認してください。$/);
  await expect.poll(async () => (await table(page)).map(r => r[0])).toEqual(["音程のずれ", "大", "中", "小"]);
  await expect.poll(async () => (await table(page))[1][3]).toBe("6");
  expect(await plainText(byId(page, "an-text-a1"))).not.toContain("今年のクラスの結果です。");         // what was written about the first class stays there
  await byId(page, "an-kept-ok").click();
  await expect(byId(page, "an-kept")).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(byId(page, "an-card-a1")).toBeVisible();
  await expect(byId(page, "an-kept")).toHaveCount(0);

  // Other questions: nothing comes along
  const other = await handOut(page, baseURL, { form: { ...FORM, items: [{ ...FORM.items[0], title: "2つめの純音の長さはどう聞こえましたか？" }] }, people: [] });
  await openResults(page, other, second, first);
  await expect(byId(page, "an-make-q1")).toBeVisible();
  await expect(byId(page, "an-card-a1")).toHaveCount(0);
});

test("on a phone, in English: nothing is wider than the screen", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("pc.lang", JSON.stringify("en")));
  await openResults(page, await handOut(page, baseURL));
  await byId(page, "an-make-q1").click();
  await pasteIn(page, "Size: L M L S M S M S L M L S\nAnswer: 1 1 2 1 1 2 2 1 2 2 1 2");
  await noOverflow(page);
  await expect.poll(async () => (await table(page))[0]).toEqual(["Size", "Mean", "SD", "n", "Trials"]);
  expect(await plainText(byId(page, "an-text-a1").locator(".result-words-text"))).toContain("Highest for “L”, lowest for “S”: a difference of 22.9 points.");
  await byId(page, "an-open-a1").click();
  await noOverflow(page);
  // The chart is as wide as the card
  const [chart, card] = [await byId(page, "an-chart-a1").boundingBox(), await byId(page, "an-card-a1").boundingBox()];
  expect(chart.x).toBeGreaterThanOrEqual(card.x);
  expect(chart.x + chart.width).toBeLessThanOrEqual(card.x + card.width + 1);
});

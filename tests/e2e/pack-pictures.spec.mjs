// 結果を画像にして配る on the page of a 授業パック (集計, js/pack-pictures.js), in real browsers: the pictures of its surveys,
// one for each section, and those of its experiments, each saved at one press; they are the same as those of the step's own
// results page, and what the teacher has set there counts here.
// The survey is that of the unit tests (server/test/fixtures/sound-class.mjs): three sections, 24 people.
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FORM, ROWS, PLAYED } from "../../server/test/fixtures/sound-class.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const reads = (locator, text) => expect.poll(() => plainText(locator)).toBe(text);
const CLASS = "第11回 聴覚心理学";
/** A survey without sections: one picture; what students write in it is never drawn by itself. */
const SHORT = cleanForm({ title: "授業のふりかえり", items: [
  { id: "r1", type: "scale", title: "今日の授業の理解度", lo: 1, hi: 5 }, { id: "r2", type: "paragraph", title: "感想・質問" }] });

const post = async (page, baseURL, path, data) => {
  const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
const send = (page, baseURL, s, values) => Promise.all(values.map((value, i) => post(page, baseURL, `/sessions/${s.sid}/submit`, { device: `device-${i}-abcdefgh`, value })));
const valuesOf = (form, answers) => answers.map(a => checkAnswers(form, a).value);
/** Handouts on the local server (never the public one). Their keys stay in the test: they are not printed. */
const survey = async (page, baseURL, form, answers) => {
  const s = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: CLASS, lang: "ja", link: { mode: "none" } }, form });
  await send(page, baseURL, s, valuesOf(form, answers));
  return { ...s, exp: "survey", title: form.title };
};
const madeUp = async (exp, n) => {
  const spec = (await import(`../../experiments/${exp}/spec.js`)).default;
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const dice = { chance: p => rnd() < p, normal: (m, sd) => m + sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) };
  return Array.from({ length: n }, () => spec.sample(dice));
};
const experiment = async (page, baseURL, exp, n) => {
  const s = await post(page, baseURL, "/sessions", { exp, days: 1, config: { title: CLASS, lang: "ja", link: { mode: "none" } } });
  await send(page, baseURL, s, await madeUp(exp, n));
  return { ...s, exp };
};
const packOf = (page, baseURL, steps) => post(page, baseURL, "/sessions", { exp: "pack", days: 1, config: { title: CLASS, lang: "ja" },
  pack: { steps: steps.map(s => ({ sid: s.sid, ...(s.title ? { title: s.title } : {}) })), riape: { mode: "none" } } });
/** 集計 of the pack in the teacher's browser, which has the keys of the pack and of `known`. */
async function openPack(page, pk, known, wait = true) {
  await page.goto("privacy.html");                                                          // (a page that writes nothing itself)
  await page.evaluate(([all, title]) => {
    localStorage.removeItem("pc.workspace.sessions");                                      // (the second copy of the list: js/sessions.js)
    localStorage.setItem("pc.sessions", JSON.stringify(all.map(s => ({ sid: s.sid, key: s.key, exp: s.exp, title, created_at: Date.now(), expires_at: s.expires_at, n: 0 }))));
  }, [[{ ...pk, exp: "pack" }, ...known], CLASS]);
  await page.goto("about:blank");
  await page.goto("share.html#open=" + pk.sid);
  if (wait) await expect(byId(page, "pack-pics")).toBeVisible();
}
const file = async (page, id) => {
  const [f] = await Promise.all([page.waitForEvent("download"), byId(page, id).click()]);
  return { bytes: readFileSync(await f.path()), name: f.suggestedFilename().normalize("NFC") };
};
const widthOf = ({ bytes }) => { expect(bytes.subarray(1, 4).toString()).toBe("PNG"); return bytes.readUInt32BE(16); };
const rows = (page, group) => byId(page, "pack-pics-" + group).locator("li").evaluateAll(all => all.map(n => [...n.children].map(c => c.textContent.replace(/[\u200b\u2060]/g, "")).join(" | ")));
const picture = page => byId(page, "sheet-picture").locator("svg").first().evaluate(n => n.outerHTML);

test("the surveys, one picture for each section, and the experiments, one for each: every one of them at one press", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, ROWS.map(r => r.answers)), ex = await experiment(page, baseURL, "streaming", 23), none = await experiment(page, baseURL, "gap_detection", 0),
    short = await survey(page, baseURL, SHORT, [3, 4, 4, 5].map(n => ({ r1: n, r2: "残響の話が印象に残りました。" }))), steps = [sv, ex, none, short];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await expect(byId(page, "pack-pics-survey")).toBeVisible();
  await reads(byId(page, "pack-pics-survey").locator("h3"), "アンケートの結果（セクションごとに1枚）");
  await reads(byId(page, "pack-pics-exp").locator("h3"), "ミニ実験の結果（実験ごとに1枚）");
  expect(await rows(page, "survey")).toEqual(["まず聴いてみる | 図1個 | 画像を保存", "音韻修復 | 図1個 | 画像を保存", "環境音クイズ | 図8個 | 画像を保存", "④授業のふりかえり | 図1個 | 画像を保存"]);
  expect(await rows(page, "exp")).toEqual(["②音脈分凝の境界 | 23名 | 画像を保存", "③ギャップ検知閾の測定 | 回答なし | 画像を保存"]);
  await expect(byId(page, "pack-pic-3")).toBeDisabled();
  await expect(byId(page, "pack-pic-1-3")).toHaveAttribute("aria-label", "「環境音クイズ」の画像を保存");
  await expect(byId(page, "pack-pic-2")).toHaveAttribute("aria-label", "「② 音脈分凝の境界」の画像を保存");

  const quiz = await file(page, "pack-pic-1-3"), first = await file(page, "pack-pic-1-1"), whole = await file(page, "pack-pic-4-1"), exp = await file(page, "pack-pic-2");
  expect(quiz.name).toMatch(/^第11回聴覚心理学_環境音クイズ_\d{8}\.png$/);
  expect(widthOf(quiz)).toBeGreaterThan(widthOf(first));                                  // eight figures: two columns
  expect(whole.name).toMatch(/^第11回聴覚心理学_授業のふりかえり_\d{8}\.png$/);
  expect(exp.name).toMatch(/^第11回聴覚心理学_音脈分凝の境界_結果のまとめ_\d{8}\.png$/);
  await expect(page.locator(".toast")).toHaveText("保存しました");

  const names = [];
  page.on("download", f => names.push(f.suggestedFilename().normalize("NFC").replace(/_\d{8}/, "")));
  await reads(byId(page, "pack-pic-1-all"), "3枚とも保存");
  await expect(byId(page, "pack-pic-4-all")).toHaveCount(0);
  await byId(page, "pack-pic-1-all").click();
  await expect.poll(() => names).toEqual(["まず聴いてみる", "音韻修復", "環境音クイズ"].map(s => `第11回聴覚心理学_${s}.png`));
  await reads(page.locator(".toast"), "3枚を保存しました。");

  // The experiment's picture is the one of its own page, byte for byte
  await byId(page, "pack-open-2").click();
  await expect(page.locator("#chart svg")).toBeVisible();
  const own = await file(page, "save-report");
  expect(own.name).toBe(exp.name);
  expect(own.bytes.equals(exp.bytes)).toBe(true);
});

test("one press after the other, without waiting for the pictures: all of them are saved, in turn, and nothing is refused", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, ROWS.map(r => r.answers)), ex = await experiment(page, baseURL, "srm", 14), steps = [sv, ex], names = [];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await expect(byId(page, "pack-pic-2")).toBeEnabled();
  await expect(byId(page, "pack-pic-1-3")).toBeEnabled();
  page.on("download", f => names.push(f.suggestedFilename().normalize("NFC").replace(/_\d{8}/, "")));
  // Twice on the first one: that is one press by a hasty hand
  await page.evaluate(ids => { for (const id of ids) document.querySelector(`[data-testid="${id}"]`).click(); }, ["pack-pic-1-3", "pack-pic-1-3", "pack-pic-2", "pack-pic-1-1", "pack-pic-1-choose"]);
  await expect(byId(page, "sheet-dialog")).toBeVisible();
  await reads(page.locator(".toast"), "3枚を保存しました。");
  expect(names).toEqual(["第11回聴覚心理学_環境音クイズ.png", "第11回聴覚心理学_方向性マスキング解除（SRM）_結果のまとめ.png", "第11回聴覚心理学_まず聴いてみる.png"]);
  await byId(page, "sheet-close").click();

  // One of two cannot be read: the other is saved, and the last word is what went wrong. The next press works as ever
  const all = `**/v1/sessions/${sv.sid}/results`;
  await page.route(all, route => (JSON.parse(route.request().postData()).since ? route.fallback() : route.abort()));
  await page.evaluate(ids => { for (const id of ids) document.querySelector(`[data-testid="${id}"]`).click(); }, ["pack-pic-1-1", "pack-pic-2"]);
  await expect(page.locator(".toast")).toContainText("サーバーに接続できませんでした。");
  expect(names.length).toBe(4);
  await page.unroute(all);
  await byId(page, "pack-pic-1-2").click();
  await expect(page.locator(".toast")).toHaveText("保存しました");
  expect(names.slice(3)).toEqual([names[1], "第11回聴覚心理学_音韻修復.png"]);
});

test("a written question that the teacher has chosen is in the picture of its section, saved from here at one press", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, SHORT, ["残響の話", "残響が印象に残りました", "聴力のこと"].map((r2, i) => ({ r1: i + 3, r2 }))), steps = [sv];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await expect.poll(() => rows(page, "survey")).toEqual(["①授業のふりかえり | 図1個 | 画像を保存"]);
  const before = await file(page, "pack-pic-1-1");
  await byId(page, "pack-pic-1-choose").click();
  await reads(byId(page, "sheet-written"), "記述式の設問は、選んだときだけ入ります。よく使われる言葉か分類の図になります。1人だけが書いた言葉は、図のスタイルで選ばない限り出ません。");
  await byId(page, "sheet-figs").locator("summary").click();
  await byId(page, "sheet-fig").nth(1).check();
  await expect.poll(() => picture(page)).toContain("残響");
  await byId(page, "sheet-close").click();
  await expect.poll(() => rows(page, "survey")).toEqual(["①授業のふりかえり | 図2個 | 画像を保存"]);
  const after = await file(page, "pack-pic-1-1");
  expect(after.bytes.readUInt32BE(20)).toBeGreaterThan(before.bytes.readUInt32BE(20));

  // Everything taken out: the way back stays, and the list of the questions is open
  await byId(page, "pack-pic-1-choose").click();
  await expect(byId(page, "sheet-fig").nth(0)).toBeHidden();
  await byId(page, "sheet-figs").locator("summary").click();
  for (const i of [0, 1]) await byId(page, "sheet-fig").nth(i).uncheck();
  await reads(byId(page, "sheet-picture"), "入れる設問を1つ以上選んでください。");
  await expect(byId(page, "sheet-save")).toBeDisabled();
  await byId(page, "sheet-close").click();
  await expect.poll(() => rows(page, "survey")).toEqual(["①授業のふりかえり | 入れる図なし | 画像を保存"]);
  await expect(byId(page, "pack-pic-1-1")).toBeDisabled();
  await byId(page, "pack-pic-1-choose").click();
  await expect(byId(page, "sheet-fig").nth(0)).toBeVisible();
});

test("a survey of written questions alone: what can be done is said, and its picture is there once a question is chosen", async ({ page, baseURL }) => {
  const form = cleanForm({ title: "リアクションペーパー", items: [{ id: "r1", type: "paragraph", title: "印象に残ったこと" }, { id: "r2", type: "short", title: "お名前" }] });
  const sv = await survey(page, baseURL, form, ["残響の話", "残響が印象に残りました", "聴力のこと"].map((r1, i) => ({ r1, r2: ["あおき", "いのうえ", "うえだ"][i] }))), steps = [sv];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await reads(byId(page, "pack-pics-survey").locator(".hint"), "記述式の設問だけのため、画像はまだありません。「図のスタイルや内容を選ぶ」で、入れる設問を選べます。");
  expect(await rows(page, "survey")).toEqual([]);
  await byId(page, "pack-pic-1-choose").click();
  await expect(byId(page, "sheet-fig")).toHaveCount(2);                                    // the list is open: there is nothing in the picture yet
  await expect(byId(page, "sheet-fig").nth(0)).toBeVisible();
  await reads(byId(page, "sheet-figs").locator("label").nth(1), "Q2お名前2人以上が書いた言葉なし");
  await expect(byId(page, "sheet-fig").nth(1)).toBeDisabled();
  await byId(page, "sheet-fig").nth(0).check();
  await expect.poll(() => picture(page)).toContain("残響");
  expect(await picture(page)).not.toMatch(/あおき|いのうえ|うえだ|聴力/);
  await byId(page, "sheet-close").click();
  await expect.poll(() => rows(page, "survey")).toEqual(["①リアクションペーパー | 図1個 | 画像を保存"]);
  expect((await file(page, "pack-pic-1-1")).name).toMatch(/_リアクションペーパー_\d{8}\.png$/);
});

test("the kind of the figures is chosen here, too: one press saves them so, and the figures of the survey's own page stay", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, ROWS.map(r => r.answers)), steps = [sv], dlg = byId(page, "sheet-dialog"), kind = k => dlg.locator(`[data-testid="fig-kind-${k}"]`);
  await openPack(page, await packOf(page, baseURL, steps), steps);
  const bars = await file(page, "pack-pic-1-3");
  await byId(page, "pack-pic-1-choose").click();
  // A grid: its right answers are entered on the survey's own page, and that is said
  await reads(dlg.locator(".sv-fig-ratehint"), "行ごとの正解を入れると、正答率の図も選べます。正解は、このアンケートの結果の画面で入れられます。");
  await expect(byId(page, "sheet-right-add")).toHaveCount(0);
  await dlg.locator('[data-testid="sheet-sections"] label').nth(2).click();
  await expect(kind("bar")).toHaveAttribute("aria-pressed", "true");
  await kind("column").click();
  await expect(byId(page, "sheet-look-changed")).toBeVisible();
  const here = await picture(page);
  await byId(page, "sheet-close").click();
  const columns = await file(page, "pack-pic-1-3");
  expect([columns.name, columns.bytes.equals(bars.bytes)]).toEqual([bars.name, false]);

  await byId(page, "pack-open-1").click();
  await byId(page, "tab-figs").click();
  await byId(page, "fig-sheets").click();
  await dlg.locator('[data-testid="sheet-sections"] label').nth(2).click();
  await expect(kind("column")).toHaveAttribute("aria-pressed", "true");
  expect(await picture(page)).toBe(here);
  await byId(page, "sheet-close").click();
  await byId(page, "fig-bar-make").click();                                               // the figures made for this page are the usual ones
  await byId(page, "fig-open-g1").click();
  await expect(page.locator('[data-testid="fig-card-g1"] [data-testid="fig-kind-bar"]')).toHaveAttribute("aria-pressed", "true");
});

test("what the teacher sets on a step's own page counts here, and the layout chosen here counts there", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, ROWS.map(r => r.answers)), ex = await experiment(page, baseURL, "srm", 14), steps = [sv, ex];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  const plainExp = await file(page, "pack-pic-2");

  // Nothing is said of the sounds yet: the link opens 統計の図 of that survey
  await reads(byId(page, "pack-pic-1-tell"), "音の説明と正解を入れる");
  await byId(page, "pack-pic-1-tell").click();
  await expect(byId(page, "figures")).toBeVisible();
  await byId(page, "fig-bar-make").click();                                               // a figure for each of the eight sounds
  await expect(byId(page, "fig-card-g8")).toBeVisible();
  await byId(page, "fig-tell").click();
  await byId(page, "tell-memo").fill(Object.values(PLAYED).map((s, i) => `${i + 1}番 ${s}`).join("\n"));
  await byId(page, "tell-apply").click();
  await expect(byId(page, "fig-played-g5")).toContainText("教会の鐘");
  await page.goBack();
  await expect(byId(page, "pack-pics-survey")).toBeVisible();
  await expect(byId(page, "pack-pic-1-tell")).toHaveCount(0);

  // The dialog is that of the survey's page, with the same picture; one column is chosen here
  await byId(page, "pack-pic-1-choose").click();
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  await expect(byId(page, "sheet-picture").locator("svg").first()).toBeVisible();
  await byId(page, "sheet-dialog").locator('[data-testid="fig-sheet-cols"] [data-value="1"]').click();
  const here = await picture(page);
  expect(here).toContain("教会の鐘（雑音駆動音声");
  await byId(page, "sheet-close").click();
  const narrow = await file(page, "pack-pic-1-3");
  await byId(page, "pack-open-1").click();
  await expect(byId(page, "figures")).toBeVisible();
  await byId(page, "fig-sheets").click();
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  await expect(byId(page, "sheet-dialog").locator('[data-testid="fig-sheet-cols"] [data-value="1"]')).toHaveAttribute("aria-pressed", "true");
  expect(await picture(page)).toBe(here);
  const there = await file(page, "sheet-save");
  expect([there.name, there.bytes.equals(narrow.bytes)]).toEqual([narrow.name, true]);

  // An experiment: the result in the teacher's own words
  await byId(page, "sheet-close").click();
  await page.locator('#packTabs a[href*="' + ex.sid + '"]').click();
  await expect(page.locator("#chart svg")).toBeVisible();
  await byId(page, "words-edit").click();
  await byId(page, "words-area").fill("雑音を離して置くと、正答率が上がりました。");
  await page.locator("#packTabs .home").click();
  const told = await file(page, "pack-pic-2");
  expect(told.name).toBe(plainExp.name);
  expect(told.bytes.equals(plainExp.bytes)).toBe(false);
});

test("a button pressed right after another one, and held down for a moment, does its work", async ({ page, baseURL }) => {
  // The card is drawn anew when the press that closes the dialog is over: not under the next press, which would be lost
  const sv = await survey(page, baseURL, FORM, ROWS.map(r => r.answers)), steps = [sv];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await byId(page, "pack-pic-1-choose").click();
  await byId(page, "sheet-close").click({ trial: true });                                  // the dialog has opened, and is at rest
  const middle = b => [b.x + b.width / 2, b.y + b.height / 2], next = middle(await byId(page, "pack-pic-1-3").boundingBox());
  await page.mouse.click(...middle(await byId(page, "sheet-close").boundingBox()));
  await page.mouse.move(...next);
  await page.mouse.down();
  await expect(byId(page, "sheet-dialog")).toHaveCount(0);
  await page.waitForTimeout(250);
  const [f] = await Promise.all([page.waitForEvent("download"), page.mouse.up()]);
  expect(f.suggestedFilename().normalize("NFC")).toContain("環境音クイズ");
});

test("before anybody has answered, one sentence; what comes in is there without a reload", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, []), ex = await experiment(page, baseURL, "streaming", 0), steps = [sv, ex];
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await reads(byId(page, "pack-pics").locator("p"), "回答が届くと、そのまま配布できる画像（PNG）を、ここから保存できます。");
  await expect(byId(page, "pack-pics").locator("button")).toHaveCount(0);
  await send(page, baseURL, ex, await madeUp("streaming", 3));
  await page.getByRole("button", { name: "人数を更新" }).click();
  await expect(byId(page, "pack-pic-2")).toBeEnabled();
  expect(await rows(page, "exp")).toEqual(["②音脈分凝の境界 | 3名 | 画像を保存"]);
  expect((await rows(page, "survey"))[2]).toBe("環境音クイズ | 回答なし | 画像を保存");
  // One press takes in what has been answered since then
  await send(page, baseURL, sv, valuesOf(FORM, ROWS.slice(0, 6).map(r => r.answers)));
  await page.getByRole("button", { name: "人数を更新" }).click();
  await expect(byId(page, "pack-pic-1-3")).toBeEnabled();
  expect((await file(page, "pack-pic-1-3")).name).toContain("環境音クイズ");
});

test("without a step's key, without a connection, and after a step has been deleted", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, ROWS.slice(0, 5).map(r => r.answers)), ex = await experiment(page, baseURL, "streaming", 4), pk = await packOf(page, baseURL, [sv, ex]);
  // Only what this browser can read; nothing at all when it has no key of a step
  await openPack(page, pk, [ex]);
  await expect(byId(page, "pack-pic-2")).toHaveCount(0);
  await expect(byId(page, "pack-pic-1")).toBeEnabled();
  await expect(byId(page, "pack-pics-survey")).toHaveCount(0);
  await openPack(page, pk, [], false);
  await expect(byId(page, "pack-steps")).toBeVisible();
  await page.waitForTimeout(400);
  await expect(byId(page, "pack-pics")).toBeHidden();

  // The answers of one step cannot be read: said beside its name, with a way to try again
  const all = `**/v1/sessions/${sv.sid}/results`;
  await page.route(all, route => (JSON.parse(route.request().postData()).since ? route.fallback() : route.abort()));
  await openPack(page, pk, [sv, ex]);
  const again = byId(page, "pack-pic-again-1");
  await expect(again).toBeVisible();
  expect((await rows(page, "survey"))[0]).toContain("サーバーに接続できませんでした。");
  await page.unroute(all);
  await again.click();
  await expect(byId(page, "pack-pic-1-3")).toBeEnabled();

  // Deleted on another device meanwhile: no picture, and no old one
  await post(page, baseURL, `/sessions/${ex.sid}/delete`, { key: ex.key, what: "session" });
  let files = 0;
  page.on("download", () => files++);
  await byId(page, "pack-pic-2").click();
  await expect(page.locator(".toast")).toHaveText("終了しています");
  await expect(byId(page, "pack-pics-exp")).toHaveCount(0);
  expect(files).toBe(0);
});

test("on a phone, in English: every name in full above its button, nothing wider than the screen", async ({ page, baseURL }) => {
  const sv = await survey(page, baseURL, FORM, ROWS.slice(0, 8).map(r => r.answers)), ex = await experiment(page, baseURL, "streaming", 5), steps = [sv, ex];
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("pc.lang", JSON.stringify("en")));
  await openPack(page, await packOf(page, baseURL, steps), steps);
  await expect(byId(page, "pack-pic-1-3")).toBeVisible();
  expect(await rows(page, "exp")).toEqual(["②Stream segregation boundaries | 5 people | Save picture"]);
  for (const row of await byId(page, "pack-pics").locator("li").all()) {
    const [name, button] = [await row.locator(".pack-pic-name").boundingBox(), await row.locator("button").boundingBox()];
    expect(button.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
    expect(button.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await byId(page, "pack-pic-1-choose").click();
  await expect(byId(page, "sheet-dialog")).toBeVisible();
  await page.goBack();                                                                    // the dialog goes with its page
  await expect(byId(page, "sheet-dialog")).toHaveCount(0);
});

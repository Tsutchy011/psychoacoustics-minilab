// A browser that has no room left (or may not store anything): what is handed out then is not lost without a word.
//   npm run test:e2e
import { FORM, expect, handOut, has, id, issue, mine, says, stored, sync, test, text, useCode } from "./fixtures/teacher.mjs";

const title = page => id(page, "form-title");
const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
/** From full(page) to full(page, false) the storage of this browser takes nothing longer than what it has. */
const canBeFull = page => page.addInitScript(() => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (localStorage.getItem("test.full") && String(value).length > (this.getItem(key) || "").length) throw new DOMException("full", "QuotaExceededError");
    set.call(this, key, value);
  };
  navigator.clipboard.writeText = async s => { window.copied = s; };
});
const full = (page, yes = true) => page.evaluate(y => { if (y) localStorage.setItem("test.full", "1"); else localStorage.removeItem("test.full"); }, yes);
/** A survey is written, there is no room any more, and it is handed out. → its code */
async function handOutFull(page, name) {
  await page.goto("survey/edit.html#new");
  await ready(page);
  await title(page).fill("第13回");
  await page.locator(".sve-item .sve-title").first().fill("よく分かった内容を書いてください。");
  await expect(page.locator("#draftState")).toContainText("自動保存済み");
  await full(page);
  await title(page).fill(name);
  await says(id(page, "draft-note"), "保存できませんでした");
  await expect(page.locator("#draftState")).toHaveText("");
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(/share\.html#open=/);
  await says(page.locator("#pageMsg"), "この配布の管理キーを、ブラウザに保存できませんでした");
  return new URL(page.url()).hash.match(/open=(\w{7})/)[1];
}
const listed = page => stored(page, "pc.sessions").then(l => (l || []).map(s => s.sid));
/** The page asks for new answers when somebody turns to it. */
const look = page => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test("handed out from a browser that is full: the page keeps the key and says so, also after a reload, until there is room", async ({ device }) => {
  const page = await device();
  await canBeFull(page);
  const sid = await handOutFull(page, "第13回 ふりかえり"), code = `share.html#open=${sid}`;
  expect(page.url()).not.toMatch(/[#&]k=/);
  await id(page, "unstored-copy").click();
  await expect.poll(() => page.evaluate(s => new RegExp(`/share\\.html#s=${s}&k=[\\w-]{22}$`).test(window.copied || ""), sid)).toBe(true);
  await page.locator("[data-lang-btn=en]").click();
  await says(page.locator("#pageMsg"), "could not store the management key");
  await page.locator("[data-lang-btn=ja]").click();
  expect(await listed(page)).toEqual([]);

  // The tab has the key: a reload, and back from another page
  await page.reload();
  await expect(page.locator("#liveTitle")).toHaveText("第13回 ふりかえり");
  await expect(id(page, "unstored-copy")).toBeVisible();
  await page.goto("privacy.html");
  await page.goBack();
  await expect(page.locator("#liveTitle")).toHaveText("第13回 ふりかえり");
  await expect(id(page, "unstored-copy")).toBeVisible();

  // Another tab writes the list meanwhile. Then there is room: the notice goes, and both are listed
  await full(page, false);
  const other = await handOut(page, { exp: "srm", config: { title: "別のタブ", lang: "ja", link: { mode: "none" } } });
  await page.evaluate(row => Object.getPrototypeOf(localStorage).setItem.call(localStorage, "pc.sessions", JSON.stringify([row])), mine(other, "別のタブ"));
  await look(page);
  await expect(id(page, "unstored-copy")).toHaveCount(0);
  await expect(page.locator("#pageMsg")).toBeHidden();
  expect((await listed(page)).sort()).toEqual([other.sid, sid].sort());
  expect(await page.evaluate(() => history.state)).toBeNull();
  await page.goto(code);
  await page.reload();
  await expect(page.locator("#liveTitle")).toHaveText("第13回 ふりかえり");
  await expect(id(page, "unstored-copy")).toHaveCount(0);
});

test("a lesson pack handed out from a browser that is full: the link to keep opens it with its steps elsewhere", async ({ device }) => {
  const page = await device(), other = await device();
  await canBeFull(page);
  await page.goto("./");
  const sv = await handOut(page, { exp: "survey", form: FORM("第13回 ふりかえり"), config: { title: "第13回 ふりかえり", lang: "ja", link: { mode: "none" } } });
  await has(page, { "pc.sessions": [mine(sv, "第13回 ふりかえり")] });
  await page.goto("share.html#exp=pack");
  await id(page, "pack-title").fill("第13回 聴覚心理学");
  await id(page, "pack-add-mine").click();
  await id(page, "pack-pick-" + sv.sid).click();
  await full(page);
  await id(page, "pack-publish").click();
  await expect(id(page, "pack-code")).toBeVisible();
  await says(page.locator("#pageMsg"), "この配布の管理キーを、ブラウザに保存できませんでした");
  await page.reload();
  await expect(id(page, "pack-code")).toBeVisible();
  await id(page, "unstored-copy").click();
  await expect.poll(() => page.evaluate(() => !!window.copied)).toBe(true);
  await other.goto(await page.evaluate(() => window.copied));
  await expect(id(other, "pack-code")).toBeVisible();
  await expect(id(other, "unstored-copy")).toHaveCount(0);
  expect((await listed(other)).sort()).toEqual([await id(page, "pack-code").textContent().then(s => s.trim()), sv.sid].sort());
});

test("on a shared PC that is full: ［終了］ does not take what could not be sent for sent", async ({ device }) => {
  const mac = await device(), pc = await device();
  await canBeFull(pc);
  const code = await issue(mac);
  await useCode(pc, code, "shared");
  const sid = await handOutFull(pc, "第13回 ふりかえり");
  expect(await pc.evaluate(() => history.state)).toBeNull();                        // (nothing of it stays on this PC)
  await id(pc, "shared-end").click();
  await says(id(pc, "shared-lost"), "このブラウザの保存容量がいっぱいのため");
  await id(pc, "shared-stay").click();
  await expect(id(pc, "unstored-copy")).toBeVisible();

  await full(pc, false);
  await id(pc, "shared-end").click();
  await says(id(pc, "shared-over"), "この端末に、一覧と教員コードは残っていません");
  await sync(mac);
  expect(await listed(mac)).toEqual([sid]);
  expect(await text(pc.locator("body"))).not.toContain("第13回");
});

// 教員コード on a shared PC (js/shared-pc.js): the list is in one tab, and nothing of the teacher is left on the PC when it is
// over, whichever way it ends.   npm run test:e2e
import { readFileSync } from "node:fs";
import { FORM, answer, comeBack, expect, handOut, has, id, issue, library, mine, plain, says, stored, sync, test, text, useCode } from "./fixtures/teacher.mjs";

const title = page => id(page, "form-title");
const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const names = page => page.locator("#my .item .t").allTextContents().then(l => l.map(plain).sort(), () => []);
const lists = (page, ...titles) => expect.poll(() => names(page)).toEqual([...titles].sort());
/** What the browser keeps, and what this tab keeps (without the language, the colours, and the numbers of the visits that have
 *  ended, each with the time). */
const inBrowser = async page => {
  const { "pc.shared.ended": ended, ...rest } = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => !["pc.lang", "pc.theme"].includes(k)).sort()));
  if (ended) expect(ended).toMatch(/^\[(?:\["[a-z0-9]{1,20}",\d{13}\],?)+\]$/);
  return rest;
};
const inTab = page => page.evaluate(() => Object.keys(sessionStorage).sort());
/** (A sheet that was closed is still there for a moment) */
const press = (page, name) => page.locator(`dialog[open] [data-testid="${name}"], body:not(:has(dialog[open])) [data-testid="${name}"]`).click();
/** It is over: the top page says why, and the tab holds nothing any more. */
async function isOver(page, words) {
  await expect.poll(() => page.url()).toMatch(/:\d+\/(?:index\.html)?(?:#my)?$/);
  await says(id(page, "shared-over"), words);
  expect(await inTab(page)).toEqual([]);
}
/** A teacher's computer with two surveys, and the PC of a classroom, where somebody else has a list too. */
async function room(device, more = {}) {
  const mac = await device(), pc = await device();
  await has(mac, { "pc.survey.library": library("第3回 質問", "第4回 ふりかえり"), ...more });
  const code = await issue(mac);
  await has(pc, { "pc.survey.library": library("ほかの先生の質問") });
  const own = await inBrowser(pc);
  await useCode(pc, code, "shared");
  await says(id(pc, "shared-band"), "共用のPCとして使用中です");
  return { mac, pc, code, own };
}
const edit = async (page, item) => { await id(page, `item-edit-${item}`).click(); await ready(page); };

test("the list is in this tab only; ［終了］ sends what is new, and nothing of the teacher is left", async ({ device }) => {
  const { mac, pc, code, own } = await room(device);
  await lists(pc, "第3回 質問", "第4回 ふりかえり");                             // not the one of the PC
  await pc.goto("teacher.html");
  await says(id(pc, "tc-shared-use"), "2時間使わないときも消えます");
  await expect(id(pc, "tc-code")).toHaveCount(0);
  expect(await pc.evaluate(() => document.body.innerHTML)).not.toContain(code);

  // The editor and its preview: the preview's tab gets the survey, and no copy of anything else
  await pc.goto("./");
  await edit(pc, "f0");
  await title(pc).fill("第3回 質問と感想");
  const [view] = await Promise.all([pc.context().waitForEvent("page"), press(pc, "preview-top")]);
  await says(view.locator("#app"), "第3回 質問と感想");
  await view.locator("#app textarea, #app input[type=text]").first().fill("よく分かりました");
  await title(pc).fill("第3回 感想");
  await says(view.locator("#app"), "第3回 感想");
  await expect(view.locator("#app textarea, #app input[type=text]").first()).toHaveValue("よく分かりました");
  await expect(view).toHaveTitle(/第3回 感想/);
  expect(await inTab(view)).toEqual([]);
  expect(await inBrowser(pc)).toEqual(own);

  // The last words have just been typed
  await title(pc).fill("第3回 感想と質問");
  await press(pc, "shared-end");
  await isOver(pc, "この端末に、一覧と教員コードは残っていません");
  expect(await inBrowser(pc)).toEqual(own);
  await says(view.locator("#app"), "プレビューするアンケートがありません");
  expect(await text(view.locator("body"))).not.toContain("第3回");
  await expect(view).not.toHaveTitle(/第3回/);
  await sync(mac);
  await mac.goto("./");
  await lists(mac, "第3回 感想と質問", "第4回 ふりかえり");

  // The browser's Back shows what the PC has itself
  await pc.goBack();
  await expect(pc.locator("body")).toBeVisible();
  await pc.goto("./#my");
  await lists(pc, "ほかの先生の質問");
  await expect(id(pc, "shared-over")).toHaveCount(0);                           // said once
});

test("without a connection: what is not sent yet is not lost without a question", async ({ device }) => {
  const { mac, pc, own } = await room(device);
  await edit(pc, "f0");
  expect(await sync(pc)).toBe(true);
  await pc.context().setOffline(true);
  await title(pc).fill("第3回 質問（改）");
  await press(pc, "shared-end");
  await says(id(pc, "shared-lost"), "サーバーに送れませんでした");
  await press(pc, "shared-stay");
  await expect(id(pc, "shared-end")).toHaveText("終了");
  await expect(title(pc)).toHaveValue("第3回 質問（改）");
  await press(pc, "shared-end");
  await pc.context().setOffline(false);
  await press(pc, "shared-again");
  await isOver(pc, "終了しました");
  await sync(mac);
  await mac.goto("./");
  await lists(mac, "第3回 質問（改）", "第4回 ふりかえり");

  // Once more, and this time the changes are given up: no page can be fetched, so this one becomes empty
  await useCode(pc, await mac.evaluate(() => JSON.parse(localStorage.getItem("pc.teacher.code")).code), "shared");
  await edit(pc, "f0");
  expect(await sync(pc)).toBe(true);
  await pc.context().setOffline(true);
  await title(pc).fill("だれにも見せない質問");
  await press(pc, "shared-end");
  await press(pc, "shared-drop");
  await isOver(pc, "終了しました");
  expect(await pc.evaluate(() => document.documentElement.outerHTML)).not.toContain("質問");
  expect(await pc.title()).toBe("MiniLab｜聴覚心理学 ミニ実験サイト");
  expect(await inBrowser(pc)).toEqual(own);
  await pc.context().setOffline(false);
});

test("changed here and on the teacher's own device: both stay, and the title says which one is from the shared PC", async ({ device }) => {
  const { mac, pc } = await room(device);
  await edit(pc, "f0");
  await mac.goto("./");
  await edit(mac, "f0");
  await title(mac).fill("第3回 質問と感想");
  expect(await sync(mac)).toBe(true);
  await title(pc).fill("第3回 質問（後半）");
  await press(pc, "shared-end");
  await isOver(pc, "終了しました");
  await sync(mac);
  await mac.goto("./");
  await lists(mac, "第3回 質問と感想", "第3回 質問（後半）（共用のPCの版）", "第4回 ふりかえり");
});

test("a server that does not answer: ［終了］ does not wait for ever", async ({ device }) => {
  const { pc } = await room(device);
  await pc.clock.install();
  await edit(pc, "f0");
  await expect(id(pc, "shared-end")).toHaveText("終了");
  await pc.route("**/v1/box/**", () => { /* no answer */ });
  await title(pc).fill("第3回 質問（改）");
  await press(pc, "shared-end");
  await expect(id(pc, "shared-end")).toHaveText("終了しています…");
  await pc.clock.fastForward(11_000);
  await says(id(pc, "shared-lost"), "サーバーに送れませんでした");
  await press(pc, "shared-stay");
  await expect(title(pc)).toHaveValue("第3回 質問（改）");
});

test("not used for two hours: it ends by itself, and a tab that is brought back later is empty as well", async ({ device }) => {
  const { pc, code, own } = await room(device);
  await pc.clock.install();
  await pc.reload();                                                          // (its timers go by this clock)
  await expect(id(pc, "shared-end")).toHaveText("終了");
  await lists(pc, "第3回 質問", "第4回 ふりかえり");
  await pc.clock.fastForward("01:59:00");
  await lists(pc, "第3回 質問", "第4回 ふりかえり");
  await pc.clock.fastForward("00:02:00");
  await isOver(pc, "2時間使われなかったため");
  await press(pc, "shared-enter");
  await id(pc, "tc-in").fill(code);
  await press(pc, "tc-shared");
  await press(pc, "tc-open");
  await pc.waitForURL(/#my$/);
  await edit(pc, "f0");
  await pc.evaluate(() => sessionStorage.setItem("pc.teacher.shared", String(Date.now() - 2 * 3600_000 - 1000)));
  await pc.goto("survey/edit.html?again");
  await isOver(pc, "2時間使われなかったため");
  expect(await inBrowser(pc)).toEqual(own);
});

test("a copy of the tab ends with it, and a page in another tab says where the list is", async ({ device }) => {
  const { mac, pc, own } = await room(device), all = pc.context();
  const [copy] = await Promise.all([all.waitForEvent("page"), pc.evaluate(() => { open(location.href); })]);      // (as "duplicate the tab")
  await says(id(copy, "shared-band"), "共用のPCとして使用中です");
  await edit(copy, "f1");
  const other = await all.newPage();
  await other.goto("./#my");
  await says(id(other, "shared-elsewhere"), "このPCのほかのタブで、教員コードを使用中です");
  await lists(other, "ほかの先生の質問");
  await title(copy).fill("第4回 感想");
  await press(pc, "shared-end");
  await isOver(pc, "終了しました");
  await isOver(copy, "終了しました");
  await expect(id(other, "shared-elsewhere")).toHaveCount(0);
  expect(await inBrowser(pc)).toEqual(own);
  await sync(mac);
  await mac.goto("./");
  await lists(mac, "第3回 質問", "第4回 感想");
});

test("a copy of the tab in which something else is open at the end: coming back to it, nothing is there", async ({ device }) => {
  const { pc, own } = await room(device), all = pc.context();
  const copies = [];
  for (let i = 0; i < 2; i++) copies.push((await Promise.all([all.waitForEvent("page"), pc.evaluate(() => { open(location.href); })]))[0]);
  for (const copy of copies) {
    await lists(copy, "第3回 質問", "第4回 ふりかえり");
    await copy.goto("about:blank");
  }
  await press(pc, "shared-end");
  await isOver(pc, "終了しました");
  await copies[0].goBack();                                                   // the browser's Back …
  await isOver(copies[0], "終了しました");
  await copies[1].goto(new URL("share.html#exp=srm", pc.url()).href);         // … or, like a tab that was closed, opened anew
  await isOver(copies[1], "終了しました");
  await lists(copies[1], "ほかの先生の質問");
  expect(await inBrowser(pc)).toEqual(own);
});

test("ended on the teacher's own device: a new code, or the list deleted from the server", async ({ device }) => {
  const { mac, pc, own } = await room(device);
  await press(mac, "tc-renew");
  await press(mac, "tc-renew-yes");
  await says(id(mac, "tc-made"), "教員コードを作り直しました");
  const next = await id(mac, "tc-code").inputValue();
  await id(mac, "tc-noted").check();
  await press(mac, "tc-go");
  await comeBack(pc);
  await isOver(pc, "別の端末で作り直されたため");

  await useCode(pc, next, "shared");
  await lists(pc, "第3回 質問", "第4回 ふりかえり");
  await press(mac, "tc-remove");
  await press(mac, "tc-remove-yes");
  await expect(id(mac, "tc-issue")).toBeVisible();
  await comeBack(pc);
  await isOver(pc, "別の端末で削除されたため");
  expect(await inBrowser(pc)).toEqual(own);
});

test("corrections of what is handed out, not applied yet: ［終了］ asks first", async ({ device }) => {
  const setup = await device();
  await setup.goto("./");
  const sv = await handOut(setup, { exp: "survey", form: FORM("第11回 ふりかえり"), config: { title: "第11回", lang: "ja", link: { mode: "none" } } });
  const pk = await handOut(setup, { exp: "pack", config: { title: "第12回 聴覚心理学", lang: "ja" }, pack: { steps: [{ sid: sv.sid, title: "ふりかえり" }], waits: [] } });
  const { pc } = await room(device, { "pc.sessions": [mine(pk, "第12回 聴覚心理学"), mine(sv, "第11回")] });
  await pc.goto("survey/edit.html#live=" + sv.sid);
  await ready(pc);
  await title(pc).fill("第11回 感想");
  await press(pc, "shared-end");
  await says(id(pc, "shared-lost"), "まだ反映していない変更があります");
  await press(pc, "shared-stay");
  await expect(title(pc)).toHaveValue("第11回 感想");
  await press(pc, "out-apply");
  await says(pc.locator("#dockMsg"), "学生の画面に反映しました");

  // The same on the page of a pack, which has nothing stored of it
  await pc.goto("share.html#exp=pack&edit=" + pk.sid);
  await id(pc, "pack-title").fill("第12回 音の流れ");
  await press(pc, "shared-end");
  await says(id(pc, "shared-lost"), "まだ反映していない変更があります");
  await press(pc, "shared-drop");
  await isOver(pc, "終了しました");
});

test("answers put into categories by hand are on this PC only: it says so there, they are in the CSV, and ［終了］ asks first", async ({ device }) => {
  const setup = await device();
  await setup.goto("./");
  const sv = await handOut(setup, { exp: "survey", form: FORM("第11回 ふりかえり"), config: { title: "第11回", lang: "ja", link: { mode: "none" } } });
  await answer(setup, sv.sid, "device-0001", JSON.stringify({ q1: "蝸牛のしくみ" }));
  await answer(setup, sv.sid, "device-0002", JSON.stringify({ q1: "音がきれいでした" }));
  const key = "pc.survey.panel." + sv.sid, state = { v: 1, q: { q1: { view: "cats", sim: "mid", cats: [{ id: "c1", name: "耳", kw: "蝸牛" }, { id: "c2", name: "音", kw: "" }] } } };
  const { mac, pc } = await room(device, { "pc.sessions": [mine(sv, "第11回")], [key]: state });
  await pc.goto("share.html#open=" + sv.sid);
  await pc.getByRole("button", { name: "分類", exact: true }).click();
  await says(id(pc, "cat-here"), "［終了］すると消えます");
  await press(pc, "shared-end");
  await isOver(pc, "終了しました");                                             // nothing done by hand yet: nothing to ask

  await useCode(pc, await mac.evaluate(() => JSON.parse(localStorage.getItem("pc.teacher.code")).code), "shared");
  await pc.goto("share.html#open=" + sv.sid);
  const row = pc.locator(".sv-ans", { hasText: "音がきれいでした" });
  await row.locator(".sv-cat-select").selectOption("c2");
  const save = async () => {
    const [file] = await Promise.all([pc.waitForEvent("download"), press(pc, "survey-csv")]);
    return readFileSync(await file.path(), "utf8").replace("\ufeff", "").trim().split("\r\n").map(l => l.split(","));
  };
  const lines = await save(), at = lines.findIndex(l => l[0] === "番号");
  expect(lines[at].slice(2, 4)).toEqual(["Q1 今日の感想を書いてください。", "Q1 分類"]);
  expect(lines.slice(at + 1).map(l => l.slice(2, 4)).sort()).toEqual([["蝸牛のしくみ", "耳"], ["音がきれいでした", "音"]]);

  // From another page as well: it names the handout, and leads there
  await pc.goto("./");
  await press(pc, "shared-end");
  await says(id(pc, "shared-lost"), "「第11回」の集計画面で行った次の作業は、教員コードでは保存されません：手動・AIによる回答の分類。");
  await press(pc, "shared-results");
  await expect(row.locator(".sv-cat-select")).toHaveValue("c2");
  await press(pc, "shared-end");
  await press(pc, "shared-back");
  await expect(row.locator(".sv-cat-select")).toHaveValue("c2");
  await press(pc, "shared-end");
  await press(pc, "shared-stay");
  await expect(id(pc, "shared-band")).toBeVisible();
  await press(pc, "shared-end");
  await press(pc, "shared-drop");
  await isOver(pc, "終了しました");

  // On the teacher's own device, with the same code: a shorter line, and nothing without a code
  await mac.goto("share.html#open=" + sv.sid);
  await mac.getByRole("button", { name: "分類", exact: true }).click();
  await says(id(mac, "cat-here"), "この端末にだけ保存されます");
});

test("a code that is not right leaves nothing behind, and the PC can still be taken for one's own", async ({ device }) => {
  const mac = await device(), pc = await device();
  await has(mac, { "pc.survey.library": library("第3回 質問") });
  const code = await issue(mac);
  await pc.goto("teacher.html");
  // At no time is it a password field, which a browser would offer to save
  const plainField = async () => { await expect(id(pc, "tc-in")).toHaveAttribute("type", "text"); await expect(id(pc, "tc-in")).toHaveAttribute("autocomplete", "off"); await expect(id(pc, "tc-in")).toHaveClass(/\bdots\b/); };
  await plainField();
  await id(pc, "tc-shared").check();
  await plainField();
  await expect(pc.locator('input[type="password"], input[autocomplete="username"]')).toHaveCount(0);
  await id(pc, "tc-in").fill(await pc.evaluate(() => import("/js/teacher-code.js").then(m => m.newCode())));
  await press(pc, "tc-open");
  await says(id(pc, "tc-msg"), "見つかりません");
  expect(await inTab(pc)).toEqual([]);
  await id(pc, "tc-in").fill(code);
  await id(pc, "tc-own").check();
  await press(pc, "tc-open");
  await lists(pc, "第3回 質問");
  await expect(id(pc, "shared-band")).toHaveCount(0);
  expect((await stored(pc, "pc.teacher.code")).code === code.replace(/-/g, "")).toBe(true);
  expect(await inTab(pc)).toEqual([]);
});

// The same page open on two devices of a teacher who uses a teacher code (js/sync-page.js, "pc:synced"): the results page
// and what students see, a pack, an experiment before it is handed out, and the survey in the editor.   npm run test:e2e
import { FORM, IPHONE, answer, expect, handOut, has, id, issue, library, menu, mine, plain, says, stored, sync, test, text, useCode } from "./fixtures/teacher.mjs";

const title = page => id(page, "form-title");
const ready = page => page.waitForFunction(() => !!window.psychoacousticsSurvey);
const WEEK = { v: 1, order: "new", topics: [{ id: "wk5", subject: "s", name: "第5回 ラウドネス", at: 1 }], place: {}, plans: [], link: {} };
/** Two devices with the same list. */
async function pair(device, data) {
  const mac = await device(), phone = await device(IPHONE);
  await has(mac, data);
  await useCode(phone, await issue(mac));
  return [mac, phone];
}
/** What was done on one of them arrives on the other. */
const pass = async (from, to) => { expect(await sync(from)).toBe(true); expect(await sync(to)).toBe(true); };

test("results on the classroom screen and on the phone: what is chosen for students on either is chosen on both, and neither undoes the other", async ({ device }) => {
  test.setTimeout(45_000);
  const setup = await device();
  await setup.goto("./");
  const q = (n, t) => ({ id: n, type: "paragraph", title: t, required: false, vis: "live" });
  const sv = await handOut(setup, { exp: "survey", form: { ...FORM("第11回 ふりかえり"), items: [q("q1", "質問があれば書いてください。"), q("q2", "感想")] }, config: { title: "第11回", lang: "ja", link: { mode: "none" } } });
  for (const [i, w] of ["蝸牛の中で音が分かれる理由", "マスキングの例をもっと知りたい", "音の高さはどうやって決まるのか"].entries()) await answer(setup, sv.sid, "device-000" + i, JSON.stringify({ q1: w, q2: "面白かった" }));
  const [mac, phone] = await pair(device, { "pc.sessions": [mine(sv, "第11回")] });
  for (const p of [mac, phone]) await p.goto("share.html#open=" + sv.sid);
  const box = (page, k) => page.locator(`#surveyCard [data-fk="${k}"]`).first();
  const students = async () => { const r = await setup.request.get(new URL(`/v1/sessions/${sv.sid}/view?since=0`, setup.url()).href), { pub } = await r.json(); return (pub && pub.items.q1.picks) || []; };
  await expect(box(phone, "p:device-0000")).toBeVisible();
  await expect(box(mac, "p:device-0000")).toBeVisible();

  await box(phone, "p:device-0000").check();
  await box(phone, "s:picks").check();
  await expect(box(mac, "p:device-0000")).toBeChecked({ timeout: 10_000 });     // read by itself, as the answers are
  await expect(box(mac, "s:picks")).toBeChecked();
  await box(mac, "p:device-0001").check();
  await expect.poll(students, { timeout: 10_000 }).toEqual(["蝸牛の中で音が分かれる理由", "マスキングの例をもっと知りたい"]);
  await expect(box(phone, "p:device-0001")).toBeChecked({ timeout: 10_000 });
  await box(phone, "p:device-0000").uncheck();
  await expect.poll(students, { timeout: 10_000 }).toEqual(["マスキングの例をもっと知りたい"]);
  await expect(box(mac, "p:device-0000")).not.toBeChecked({ timeout: 10_000 });

  // From now on nothing happens, and nothing is sent
  const count = () => [...mac.sent, ...phone.sent].filter(r => r.url.endsWith("/publish")).length, n = count();
  await mac.waitForTimeout(5000);
  expect(count()).toBe(n);
  expect(n).toBeLessThan(8);
  // Once more from the beginning: opening the page again changes nothing for students either
  await mac.reload();
  await expect(box(mac, "p:device-0001")).toBeChecked();
  await expect(box(mac, "p:device-0000")).not.toBeChecked();
  expect(await students()).toEqual(["マスキングの例をもっと知りたい"]);
});

test("results that are open while the code is made anew on the other device: they go on with the new key", async ({ device }) => {
  const setup = await device();
  await setup.goto("./");
  const sv = await handOut(setup, { exp: "survey", form: FORM("第11回 ふりかえり"), config: { title: "第11回", lang: "ja", link: { mode: "none" } } });
  const [mac, phone] = await pair(device, { "pc.sessions": [mine(sv, "第11回")] });
  await phone.goto("share.html#open=" + sv.sid);
  await expect(phone.locator("#surveyCard .sv-q, #surveyCard section").first()).toBeVisible();
  await id(mac, "tc-renew").click();
  await id(mac, "tc-renew-yes").click();
  await says(id(mac, "tc-made"), "教員コードを作り直しました");
  const code = await id(mac, "tc-code").inputValue(), key = (await stored(mac, "pc.sessions"))[0].key;
  expect(key !== sv.key).toBe(true);
  // The phone's page is told that its key does not count any more. It keeps its place in the list until the new code is typed
  await expect(phone.locator("#pageMsg")).toBeVisible({ timeout: 10_000 });
  await says(phone.locator("#pageMsg"), "この配布の管理キーは、教員コードの作り直しで新しくなりました");
  expect((await stored(phone, "pc.sessions")).map(s => s.sid)).toEqual([sv.sid]);
  await id(phone, "key-renewed").click();
  await phone.waitForURL(/teacher\.html/);
  await phone.goto("teacher.html#code=" + code.replace(/-/g, ""));
  await id(phone, "tc-own").check();
  await id(phone, "tc-open").click();
  await expect(id(phone, "tc-join-go").or(id(phone, `mine-open-${sv.sid}`))).toBeVisible();
  if (await id(phone, "tc-join-go").isVisible()) await id(phone, "tc-join-go").click();
  await expect(id(phone, `mine-open-${sv.sid}`)).toBeVisible();
  await id(phone, `mine-open-${sv.sid}`).click();
  await expect(phone.locator("#surveyCard")).toBeVisible();
  await expect(phone.locator("#pageMsg")).toBeHidden();
  expect((await stored(phone, "pc.sessions"))[0].key === key).toBe(true);
});

test("a pack: the next step is opened with the phone, and the page on the screen shows it", async ({ device }) => {
  const setup = await device();
  await setup.goto("./");
  const step = async t => handOut(setup, { exp: "survey", form: FORM(t), config: { title: t, lang: "ja", link: { mode: "none" } } });
  const a = await step("予習"), b = await step("ふりかえり");
  const pk = await handOut(setup, { exp: "pack", config: { title: "第12回 聴覚心理学", lang: "ja" }, pack: { steps: [{ sid: a.sid, title: "予習" }, { sid: b.sid, title: "ふりかえり" }], waits: [{ before: b.sid, note: "", open: false }] } });
  const [mac, phone] = await pair(device, { "pc.sessions": [mine(pk, "第12回 聴覚心理学"), mine(a, "予習", { pack: pk.sid }), mine(b, "ふりかえり", { pack: pk.sid })] });
  await mac.clock.install();
  for (const p of [mac, phone]) await p.goto("share.html#open=" + pk.sid);
  const button = page => page.locator('[data-testid^="pack-wait-open-"]');
  await says(button(mac), "を開く");
  await button(phone).click();
  await says(button(phone), "戻す");
  await mac.clock.fastForward(11_000);                                        // (asked every ten seconds, with how many have answered)
  await says(button(mac), "戻す");
});

test("the draft of a pack on both: changed there, changed on both, deleted there", async ({ device }) => {
  const [mac, phone] = await pair(device, { "pc.survey.library": library("第5回 質問"), "pc.workspace": WEEK });
  await mac.goto("share.html#exp=pack&at=wk5");
  await id(mac, "pack-title").fill("第5回 授業パック");
  await mac.waitForURL(/plan=/);
  await pass(mac, phone);
  await phone.goto(mac.url());
  await expect(id(phone, "pack-title")).toHaveValue("第5回 授業パック");
  await id(phone, "pack-title").fill("第5回 音の大きさ");
  await pass(phone, mac);
  await expect(id(mac, "pack-title")).toHaveValue("第5回 音の大きさ");           // the page stays open, and shows it

  // Both at once: the one that comes later goes on as a draft of its own
  await id(phone, "pack-title").fill("第5回 前半");
  await id(mac, "pack-title").fill("第5回 後半");
  await pass(phone, mac);
  await expect(id(mac, "pack-title")).toHaveValue("第5回 後半");                // (students read it: the list says whose version it is)
  await expect(id(phone, "pack-title")).toHaveValue("第5回 前半");
  expect(new URL(mac.url()).hash).not.toBe(new URL(phone.url()).hash);
  await pass(mac, phone);
  expect((await stored(phone, "pc.workspace")).plans.map(p => p.title).sort()).toEqual((await stored(mac, "pc.workspace")).plans.map(p => p.title).sort());
  expect((await stored(mac, "pc.workspace")).plans.length).toBe(2);

  // Deleted on the phone while it is open here: it says so, and what is written from now on is a new draft
  const own = new URL(mac.url()).hash.match(/plan=(\w+)/)[1];
  await phone.goto("./");
  expect(await text(id(phone, `item-${own}`))).toMatch(/第5回 後半.*(?:Windows|Mac)の版/);
  await id(phone, `item-more-${own}`).click();
  await menu(phone, "item-remove").click();
  await pass(phone, mac);
  await says(id(mac, "pack-band"), "ほかの端末で削除または配布されました");
  expect((await stored(mac, "pc.workspace")).plans.length).toBe(1);
  await id(mac, "pack-title").fill("第5回 やり直し");
  await expect.poll(async () => (await stored(mac, "pc.workspace")).plans.map(p => p.title).sort()).toEqual(["第5回 やり直し", "第5回 前半"]);
  await says(id(mac, "pack-band"), "下書き");
});

test("an experiment before it is handed out: its settings from the other device, and that it is out there already", async ({ device }) => {
  const [mac, phone] = await pair(device, { "pc.survey.library": library(), "pc.workspace": WEEK });
  await mac.goto("./");
  await id(mac, "week-wk5-add").click();
  await menu(mac, "week-new-exp").click();
  await id(mac, "use-magnitude").click();
  await id(mac, "use-keep").click();
  const row = page => id(page, "week-wk5").locator(".item");
  await expect(row(mac)).toHaveCount(1);
  await row(mac).locator(".a3").click();
  await expect(mac.locator("#startBtn")).toBeVisible();
  await pass(mac, phone);
  await phone.goto(mac.url());
  await phone.locator("#opts summary").click();
  await phone.locator("#optTitle").fill("第5回 音の大きさ");
  await pass(phone, mac);
  await expect(mac.locator("#optTitle")).toHaveValue("第5回 音の大きさ");
  await phone.locator("#startBtn").click();
  await phone.waitForURL(/#open=\w{7}&view=qr$/);
  await pass(phone, mac);
  await says(mac.locator("#pageMsg"), "ほかの端末で削除または配布されました");
  await mac.goto("./");
  await expect(row(mac)).toHaveCount(1);
  await expect(id(mac, "week-wk5").locator(".item[data-state=live]")).toHaveCount(1);
  // … and the QR code of what was handed out there is here as well
  await row(mac).locator(".a2, .two").first().click();
  await expect(mac.locator("#qrBox svg")).toBeVisible();
});

test("a survey that is handed out, its words corrected on both devices: students get the words of both, and nobody is disturbed while writing", async ({ device }) => {
  const setup = await device();
  await setup.goto("./");
  const q = (n, t) => ({ id: n, type: "paragraph", title: t, required: false, vis: "teacher" }), form = { ...FORM("第11回 ふりかえり"), items: [q("q1", "質問があれば書いてくさい。"), q("q2", "感想を書いてくさい。"), q("q3", "その他")] };
  const sv = await handOut(setup, { exp: "survey", form, config: { title: "第11回", lang: "ja", link: { mode: "none" } } });
  const lib = library("第11回 ふりかえり");
  lib.surveys[0].form = form;
  const [mac, phone] = await pair(device, { "pc.sessions": [mine(sv, "第11回")], "pc.survey.library": lib, "pc.workspace": { ...WEEK, link: { ["s:" + sv.sid]: "f:f0" } },
    "pc.kept": { v: 1, items: [{ sid: sv.sid, exp: "survey", title: "第11回", lang: "ja", days: 30, at: Date.now(), form }] } });
  const words = (page, n) => page.locator(".sve-item").nth(n - 1).locator("[data-testid=item-title]"), apply = page => id(page, "out-apply");
  const students = async () => (await (await setup.request.get(new URL(`/v1/sessions/${sv.sid}`, setup.url()).href)).json()).form.items.map(it => it.title);
  for (const p of [mac, phone]) {
    await p.goto("./");
    await id(p, `mine-edit-${sv.sid}`).click();
    await ready(p);
    await expect(words(p, 2)).toHaveValue("感想を書いてくさい。");
  }
  // On the computer the second question is being corrected, when the phone sends the first one to the students
  await words(mac, 2).fill("感想を書いて");
  await words(phone, 1).fill("質問があれば書いてください。");
  await expect(apply(phone)).toHaveAttribute("aria-disabled", "false");
  await apply(phone).click();
  await says(phone.locator("#dockMsg"), "学生の画面に反映しました");
  await pass(phone, mac);
  await expect(words(mac, 1)).toHaveValue("質問があれば書いてください。");
  await says(mac.locator("#dockMsg"), "ほかの端末で修正された文言を取り入れました");
  await expect(words(mac, 2)).toBeFocused();
  await mac.keyboard.type("ください。");
  await expect(words(mac, 2)).toHaveValue("感想を書いてください。");
  expect(await students()).toEqual(["質問があれば書いてください。", "感想を書いてくさい。", "その他"]);

  // The phone goes on without having heard of it: what the computer sent meanwhile stays as well
  await words(phone, 3).fill("その他（自由記述）");
  await apply(mac).click();
  await says(mac.locator("#dockMsg"), "学生の画面に反映しました");
  await expect(words(phone, 2)).toHaveValue("感想を書いてくさい。");
  await apply(phone).click();
  await says(phone.locator("#dockMsg"), "ほかの端末で修正された文言も残っています");
  const all = ["質問があれば書いてください。", "感想を書いてください。", "その他（自由記述）"];
  expect(await students()).toEqual(all);
  await expect(words(phone, 2)).toHaveValue("感想を書いてください。");
  await pass(phone, mac);
  await expect(words(mac, 3)).toHaveValue("その他（自由記述）");
  await expect(apply(mac)).toHaveAttribute("aria-disabled", "true");
  await pass(mac, phone);
  for (const p of [mac, phone]) {
    expect((await stored(p, "pc.survey.library")).surveys.map(s => [s.title, s.form.items.map(it => it.title)])).toEqual([["第11回 ふりかえり", all]]);
    expect((await stored(p, "pc.kept")).items[0].form.items.map(it => it.title)).toEqual(all);
  }
});

test("the survey in the editor: changed, handed out and deleted on the other device while it is open here", async ({ device }) => {
  const [mac, phone] = await pair(device, { "pc.survey.library": library("第5回 質問", "第6回 質問"), "pc.workspace": WEEK });
  await mac.goto("./");
  await id(mac, "item-edit-f0").click();
  await ready(mac);
  await pass(mac, phone);
  await phone.goto("./");
  await id(phone, "item-edit-f0").click();
  await ready(phone);
  await expect(title(phone)).toHaveValue("第5回 質問");
  await title(phone).fill("第5回 ふりかえり");
  await pass(phone, mac);
  await expect(title(mac)).toHaveValue("第5回 ふりかえり");
  await says(mac.locator("#dockMsg"), "ほかの端末で変更されたため");
  await id(mac, "msg-undo").click();                                          // back to what this page had
  await expect(title(mac)).toHaveValue("第5回 質問");
  await pass(mac, phone);
  await expect(title(phone)).toHaveValue("第5回 質問");

  // Handed out with the phone: here it is known as handed out, with the same bar
  await id(phone, "tb-distribute").click();
  await id(phone, "distribute").click();
  await phone.waitForURL(/share\.html#open=/);
  const sid = new URL(phone.url()).hash.match(/open=(\w{7})/)[1];
  await pass(phone, mac);
  await says(id(mac, "out-note"), sid);
  await says(mac.locator("#dockMsg"), `ほかの端末で配布されました（参加コード ${sid}）`);
  await expect(id(mac, "view-results")).toBeVisible();

  // Another one, deleted there while it is open here
  await mac.goto("./");
  await id(mac, "item-edit-f1").click();
  await ready(mac);
  await expect(title(mac)).toHaveValue("第6回 質問");
  await pass(mac, phone);
  await phone.goto("./");
  await id(phone, "item-more-f1").click();
  await menu(phone, "item-remove").click();
  await pass(phone, mac);
  await says(id(mac, "draft-note"), "このアンケートは、ほかの端末で削除されました");
  await expect(title(mac)).toHaveValue("第6回 質問");
  expect((await stored(mac, "pc.survey.library")).surveys.map(s => s.title)).not.toContain("第6回 質問");
  await title(mac).fill("第6回 質問（新）");
  await expect.poll(() => text(id(mac, "draft-note"))).not.toContain("削除されました");
  await mac.goto("./");
  await expect.poll(() => mac.locator("#my .item .t").allTextContents().then(l => l.map(plain))).toContain("第6回 質問（新）");
});

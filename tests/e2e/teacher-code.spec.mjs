// 教員コード (teacher.html, js/teacher.js): the list of 授業・マイ教材 on more than one device of a teacher. How two lists become
// one, what changes where, and what the server gets. (The rules of the sync: server/test/sync*.test.mjs)   npm run test:e2e
import { FORM, IPHONE, answer, comeBack, expect, handOut, has, id, issue, library, menu, mine, plain, says, sent, stored, sync, test, text, useCode, wide } from "./fixtures/teacher.mjs";

const rows = page => page.locator("#my .item");
const names = page => rows(page).locator(".t").allTextContents().then(l => l.map(plain).sort(), () => []);
const lists = (page, ...titles) => expect.poll(() => names(page)).toEqual([...titles].sort());
const copyOf = async (page, item) => { await id(page, `item-more-${item}`).click(); await menu(page, "item-copy").click(); };

test("a code is made and kept, the phone opens it from the QR code, and what changes on one of them is there on the other", async ({ device }) => {
  const mac = await device();
  await has(mac, { "pc.survey.library": library("第3回 質問", "第4回 ふりかえり") });
  await says(id(mac, "tc-only"), "このブラウザにだけ保存されています");
  await id(mac, "tc-enter").click();
  await id(mac, "tc-issue").click();
  const code = await id(mac, "tc-code").inputValue();
  expect(code).toMatch(/^[2-9a-hjkmnp-z]{5}(-[2-9a-hjkmnp-z]{5}){3}$/);

  // It is not over before the teacher says that the code is written down; the list says so as well
  await id(mac, "tc-go").click();
  await says(id(mac, "tc-made-msg"), "先に教員コードを控え");
  await id(mac, "tc-back").click();
  await says(id(mac, "tc-page"), "教員コードを控える");
  await id(mac, "tc-page").click();
  await expect(id(mac, "tc-made")).toBeVisible();
  await id(mac, "tc-show").click();
  await expect(id(mac, "tc-code")).toHaveValue(code);
  await id(mac, "tc-noted").check();
  await id(mac, "tc-go").click();
  await expect(id(mac, "tc-code")).toHaveAttribute("type", "password");        // from now on it is hidden until somebody asks
  expect(await text(id(mac, "tc-counts").locator("[data-kind=survey] dd"))).toBe("2件");
  await id(mac, "tc-other-go").click();
  await expect(id(mac, "tc-qr").locator("svg")).toBeVisible();
  await id(mac, "tc-other-close").click();
  await id(mac, "tc-back").click();
  await expect.poll(() => text(id(mac, "sync-sign"))).toMatch(/^同期済み \d+:\d\d$/);
  await expect(id(mac, "tc-page")).toHaveText(/^教員\W?コード$/);
  await expect(id(mac, "tc-only")).toBeHidden();                               // it is not only in this browser any more

  // The phone: the code leaves the address at once, and nothing is asked for before ［開く］
  const phone = await device(IPHONE);
  await phone.goto("teacher.html#code=" + code.replace(/-/g, ""));
  await expect(id(phone, "tc-in")).toHaveValue(code);
  await expect(id(phone, "tc-in")).toHaveClass(/\bdots\b/);                     // hidden, but no password yet: this may be a shared PC
  await expect(id(phone, "tc-in")).toHaveAttribute("type", "text");
  await expect(id(phone, "tc-in")).toHaveAttribute("autocomplete", "off");
  expect(phone.url()).not.toContain("code");
  await id(phone, "tc-open").click();
  await says(id(phone, "tc-msg"), "この端末の使い方を選んでください");
  expect(phone.sent.filter(r => r.url.includes("/v1/"))).toEqual([]);
  await id(phone, "tc-own").check();
  await expect(id(phone, "tc-in")).toHaveAttribute("type", "password");         // now a password manager may help
  await expect(id(phone, "tc-in")).toHaveAttribute("autocomplete", "current-password");
  await id(phone, "tc-open").click();
  await lists(phone, "第3回 質問", "第4回 ふりかえり");
  expect(await wide(phone)).toBeLessThanOrEqual(0);

  // Changed on the phone, which is put away: the computer has it as soon as somebody comes back to it
  await copyOf(phone, "f0");
  await expect(rows(phone)).toHaveCount(3);
  await phone.goto("teacher.html");
  await comeBack(mac);
  await lists(mac, "第3回 質問", "第3回 質問（複製）", "第4回 ふりかえり");
  // … and the other way round, without leaving the page
  await id(mac, "item-more-f1").click();
  await menu(mac, "item-remove").click();
  await expect(rows(mac)).toHaveCount(2);
  await sent(mac);
  await says(id(mac, "sync-sign"), "同期済み");
  await phone.goto("./");
  await sync(phone);
  await lists(phone, "第3回 質問", "第3回 質問（複製）");
});

test("two lists become one after a question; ［やめる］ leaves both as they are", async ({ device }) => {
  const mac = await device(), phone = await device(IPHONE);
  await has(mac, { "pc.survey.library": library("第3回 質問", "第4回 ふりかえり") });
  const code = await issue(mac);
  await has(phone, { "pc.survey.library": { ...library("第1回 アンケート"), surveys: [{ id: "z1", subject: "s", title: "第1回 アンケート", saved_at: 1_690_000_000_000, form: FORM("第1回 アンケート") }] } });
  const before = await stored(phone, "pc.survey.library");
  const type = async () => { await phone.goto("teacher.html#code=" + code.replace(/-/g, "")); await id(phone, "tc-own").check(); await id(phone, "tc-open").click(); };
  await type();
  await says(id(phone, "tc-join"), "どちらの一覧も消えません");
  expect(await text(id(phone, "tc-join").locator("dl > div").nth(1))).toBe("保存したアンケート1件2件");
  await id(phone, "tc-join-no").click();
  expect(await stored(phone, "pc.teacher.code")).toBeNull();
  expect(await stored(phone, "pc.survey.library")).toEqual(before);
  await phone.goto("./");
  await expect(rows(phone)).toHaveCount(1);

  await type();
  await id(phone, "tc-join-go").click();
  await expect(rows(phone)).toHaveCount(3);
  await sync(mac);
  await mac.goto("./");
  await lists(mac, "第1回 アンケート", "第3回 質問", "第4回 ふりかえり");
  await expect(mac.locator("#my .subj")).toHaveCount(3);                       // the same subject on both: it is one (and すべての科目, ＋)
});

test("the server gets neither the code nor a word that can be read, and what students wrote stays in the browser that chose it", async ({ device }) => {
  const mac = await device(), phone = await device(IPHONE), words = "蝸牛のしくみが分かりました";
  await mac.goto("./");
  const sv = await handOut(mac, { exp: "survey", form: FORM("第11回 ふりかえり"), config: { title: "第11回", lang: "ja", link: { mode: "none" } } });
  await answer(mac, sv.sid, "device-0001", JSON.stringify({ q1: words }));
  await has(mac, { "pc.survey.library": library("第3回 質問"), "pc.sessions": [mine(sv, "第11回")],
    ["pc.survey.panel." + sv.sid]: { v: 1, q: { q1: { view: "cats", sim: "mid", cats: [{ id: "c1", name: "耳のしくみ", kw: "蝸牛" }], man: { "device-0001": "c1" }, picks: [words], summary: words, show: { picks: true }, hide: [] } }, omit: ["device-0001"] } });
  const code = await issue(mac);
  await useCode(phone, code);
  await expect(rows(phone)).toHaveCount(2);
  await copyOf(phone, "f0");
  await phone.goto("teacher.html");
  await mac.goto("./");
  await sync(mac);
  await expect(rows(mac)).toHaveCount(3);

  // The names of the categories came along, what students wrote did not
  const there = await stored(phone, "pc.survey.panel." + sv.sid);
  expect(there.q.q1.cats).toEqual([{ id: "c1", name: "耳のしくみ", kw: "蝸牛" }]);
  expect(await phone.evaluate(() => JSON.stringify(Object.values(localStorage)))).not.toContain("分かりました");
  expect(await phone.evaluate(() => JSON.stringify(Object.values(localStorage)))).not.toContain("device-0001");
  const bare = code.replace(/-/g, ""), sent = [...mac.sent, ...phone.sent], boxes = sent.filter(r => r.url.includes("/v1/box/"));
  expect(boxes.length).toBeGreaterThan(3);
  for (const r of sent) for (const no of [code, bare, bare.toUpperCase()]) expect(r.url + r.from + r.body).not.toContain(no);
  for (const r of boxes) for (const no of ["聴覚心理学", "第3回", "蝸牛", sv.sid, sv.key]) expect(r.body).not.toContain(no);
});

test("what is not a teacher code is said for what it is; one that is typed into the box for class codes is not sent, and leads to its page", async ({ device }) => {
  const mac = await device(), other = await device();
  await has(mac, { "pc.survey.library": library("第3回 質問") });
  const code = await issue(mac), bare = code.replace(/-/g, "");
  await other.goto("teacher.html");
  await id(other, "tc-own").check();
  const typing = async (typed, words) => { await id(other, "tc-in").fill(typed); await id(other, "tc-open").click(); await says(id(other, "tc-msg"), words); };
  await typing("", "教員コードを入力してください");
  await typing("abc2345", "参加コード（7文字）のようです");
  await typing(bare.slice(0, 19), "入力されたのは19文字です");
  await typing(bare.slice(0, 18) + bare[19] + bare[18] === bare ? bare.slice(1) + bare[0] : bare.slice(0, 18) + bare[19] + bare[18], "教員コードが正しくありません");
  expect(other.sent.filter(r => r.url.includes("/v1/"))).toEqual([]);          // all of that is found out here
  await typing((await other.evaluate(() => import("/js/teacher-code.js").then(m => m.newCode()))), "見つかりません");
  expect(await stored(other, "pc.teacher.code")).toBeNull();

  other.sent.length = 0;
  await other.goto("./#catalog");
  await id(other, "tab-catalog").waitFor();
  await other.locator("#joinBtn:visible, #joinBtn2:visible").first().click();
  await other.locator("#joinCode").fill(code.toUpperCase());
  await other.locator("#joinGo").click();
  await id(other, "join-teacher").click();
  await expect(id(other, "tc-in")).toHaveValue(code);
  expect(other.sent.filter(r => r.url.includes("/v1/") || r.url.includes(bare))).toEqual([]);

  // The browser's Back, whoever presses it: the code is in none of the two boxes any more
  await other.goBack();
  await expect(id(other, "tab-catalog")).toBeVisible();
  await expect(other.locator("#joinDlg")).toBeHidden();
  await expect(other.locator("#joinCode")).toHaveValue("");
  await other.goForward();
  await expect(id(other, "tc-in")).toHaveValue("");
  await id(other, "tc-own").check();
  await id(other, "tc-in").fill(code);
  await id(other, "tc-open").click();
  await expect(rows(other)).toHaveCount(1);
});

test("without a connection the work goes on, and is sent when the connection is back; what was changed on both devices is there twice", async ({ device }) => {
  const mac = await device(), phone = await device(IPHONE);
  await has(mac, { "pc.survey.library": library("第3回 質問", "第4回 ふりかえり") });
  await useCode(phone, await issue(mac));
  await mac.goto("./");
  await expect(rows(mac)).toHaveCount(2);
  const title = page => id(page, "form-title");

  // The same survey on both, the phone without a connection. (Its page was open already)
  await id(phone, "item-edit-f0").click();
  await expect(title(phone)).toHaveValue("第3回 質問");
  expect(await sync(phone)).toBe(true);
  await phone.context().setOffline(true);
  await title(phone).fill("第3回 質問（後半）");
  await id(mac, "item-edit-f0").click();
  await expect(title(mac)).toHaveValue("第3回 質問");
  await title(mac).fill("第3回 質問と感想");
  expect(await sync(mac)).toBe(true);
  expect(await sync(phone)).toBe(false);
  expect(await phone.evaluate(() => import("/js/sync-page.js").then(m => [m.state().error, m.state().sent]))).toEqual(["network", false]);

  await phone.context().setOffline(false);
  await expect.poll(() => phone.evaluate(() => import("/js/sync-page.js").then(m => m.state().sent && !m.state().error))).toBe(true);
  await sync(mac);
  await mac.goto("./");
  await lists(mac, "第3回 質問と感想", "第3回 質問（後半）（iPhoneの版）", "第4回 ふりかえり");
});

test("a new code instead of one that somebody else has seen: the old one and the old management links stop, students notice nothing", async ({ device }) => {
  const mac = await device(), phone = await device(IPHONE), somebody = await device();
  await mac.goto("./");
  const ex = await handOut(mac, { exp: "survey", form: FORM("第10回 質問"), config: { title: "第10回", lang: "ja", link: { mode: "none" } } });
  await has(mac, { "pc.sessions": [mine(ex, "第10回")] });
  const code = await issue(mac), link = `share.html#s=${ex.sid}&k=${ex.key}`;
  await useCode(phone, code);
  await expect(rows(phone)).toHaveCount(1);

  await id(mac, "tc-renew").click();
  await says(id(mac, "tc-renew-ask"), "学生用のリンク・QRコード・参加コードは変わりません");
  await id(mac, "tc-renew-yes").click();
  await says(id(mac, "tc-made"), "教員コードを作り直しました");
  const next = await id(mac, "tc-code").inputValue();
  expect(next).not.toBe(code);
  await id(mac, "tc-noted").check();
  await id(mac, "tc-go").click();

  // The one who has seen the code, or a management link
  await somebody.goto("teacher.html#code=" + code.replace(/-/g, ""));
  await id(somebody, "tc-own").check();
  await id(somebody, "tc-open").click();
  await says(id(somebody, "tc-msg"), "この教員コードは作り直されたため、使えません");
  await somebody.goto("./");
  await somebody.goto(link);
  await says(somebody.locator("#pageMsg"), "この管理URLでは開けませんでした");
  expect(await stored(somebody, "pc.sessions") || []).toEqual([]);
  // Students
  await answer(mac, ex.sid, "device-0002", JSON.stringify({ q1: "よく分かりました" }));

  // The other device of the teacher is told, keeps its list, and goes on with the new code
  await comeBack(phone);
  await says(id(phone, "tc-gone"), "別の端末で作り直されました");
  await expect(rows(phone)).toHaveCount(1);
  await id(phone, "tc-gone-go").click();
  await id(phone, "tc-in").fill(next);
  await id(phone, "tc-own").check();
  await id(phone, "tc-open").click();
  await id(phone, "tc-join-go").click();
  await expect(rows(phone)).toHaveCount(1);
  await expect(id(phone, "tc-gone")).toBeHidden();
  await says(rows(phone).first(), "1名");                      // with the new key
  // The old link in a browser of the teacher opens all the same
  await mac.goto(link);
  await expect(mac.locator("#live")).toBeVisible();
  expect(mac.url()).toContain("#open=" + ex.sid);
});

test("the tab is closed while the code is made anew: the next page shows the new code, to be kept, and every device can go on with it", async ({ device }) => {
  const mac = await device(), phone = await device(IPHONE);
  await mac.goto("./");
  const ex = await handOut(mac, { exp: "survey", form: FORM("第10回 質問"), config: { title: "第10回", lang: "ja", link: { mode: "none" } } });
  await has(mac, { "pc.sessions": [mine(ex, "第10回")] });
  const code = await issue(mac), context = mac.context();
  let page = mac;
  // The new place is made, but the page does not hear of it any more; or the request does not even get out
  for (const arrives of [true, false]) {
    const before = (await stored(page, "pc.teacher.code")).code;
    let there;
    const closed = new Promise(r => { there = r; });
    await context.route("**/v1/box/create", async route => { if (arrives) await route.fetch(); there(); });
    await page.goto("teacher.html");
    await id(page, "tc-renew").click();
    await id(page, "tc-renew-yes").click();
    await closed;
    const next = await context.newPage();
    await page.close();
    await context.unroute("**/v1/box/create");
    await next.goto("./");
    await says(id(next, "tc-page"), "教員コードを控える");
    await id(next, "tc-page").click();
    await says(id(next, "tc-made"), "教員コードを作り直しました");
    await id(next, "tc-show").click();
    const now = await id(next, "tc-code").inputValue();
    expect(now.replace(/-/g, "") === before).toBe(false);
    expect(now).not.toBe(code);
    await sent(next);
    await id(next, "tc-noted").check();
    await id(next, "tc-go").click();
    await expect(id(next, "tc-counts")).toBeVisible();
    if (arrives) await useCode(phone, now); else {
      await comeBack(phone);
      await id(phone, "tc-gone-go").click();
      await id(phone, "tc-in").fill(now);
      await id(phone, "tc-own").check();
      await id(phone, "tc-open").click();
      await id(phone, "tc-join-go").click();
    }
    await expect(rows(phone)).toHaveCount(1);
    // The server takes the key that each of them has
    const count = page => page.evaluate(sid => import("/js/api.js").then(m => m.api.results(sid, m.findSession(sid).key, 0)).then(r => r.devices, e => e.code), ex.sid);
    expect([await count(phone), await count(next)]).toEqual([0, 0]);
    expect((await stored(phone, "pc.sessions"))[0].key === (await stored(next, "pc.sessions"))[0].key).toBe(true);
    expect((await stored(next, "pc.sessions"))[0]).not.toHaveProperty("next");
    page = next;
  }
});

test("ended on one device, with its list or without it; deleted from the server: the others are told and keep what they have", async ({ device }) => {
  const mac = await device(), phone = await device(IPHONE);
  await has(mac, { "pc.survey.library": library("第3回 質問") });
  const code = await issue(mac);
  await useCode(phone, code);
  await phone.goto("teacher.html");
  await phone.evaluate(form => { localStorage.setItem("pc.survey.preview", form); localStorage.setItem("pc.survey.ans.preview", "{}"); }, JSON.stringify({ title: "第3回 小テスト" }));       // the last preview of the editor
  await id(phone, "tc-leave").click();
  await id(phone, "tc-leave-clear").check();
  await id(phone, "tc-leave-yes").click();
  await expect(id(phone, "tc-issue")).toBeVisible();
  expect(await phone.evaluate(() => Object.keys(localStorage).filter(k => !["pc.lang", "pc.theme"].includes(k)))).toEqual([]);

  await useCode(phone, code);                                                 // and back again
  await expect(rows(phone)).toHaveCount(1);
  await id(mac, "tc-remove").click();
  await says(id(mac, "tc-remove-ask"), "この操作は元に戻せません");
  await id(mac, "tc-remove-yes").click();
  await expect(id(mac, "tc-issue")).toBeVisible();
  await comeBack(phone);
  await says(id(phone, "tc-gone"), "別の端末で削除されました");
  await expect(rows(phone)).toHaveCount(1);
  await id(phone, "tc-gone-close").click();
  await says(id(phone, "tc-only"), "このブラウザにだけ保存されています");
  await mac.goto("./");
  await expect(rows(mac)).toHaveCount(1);
});

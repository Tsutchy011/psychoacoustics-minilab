// Two tabs of one browser, and the browser's Back, while a teacher code is in use: a page that was open before something came
// from another device (heard of by another tab, or while the page was away) shows it, and takes nothing of it back when it
// writes itself.   npm run test:e2e
import { FORM, IPHONE, expect, handOut, has, id, issue, library, mine, sent, stored, sync, test, useCode } from "./fixtures/teacher.mjs";

const WEEK = { v: 1, order: "new", topics: [{ id: "wk5", subject: "s", name: "第5回 ラウドネス", at: 1 }], place: {}, plans: [], link: {} };
const STEP = { src: "exp", sid: "", exp: "srm", fid: "", form: null, title: "方向性マスキング解除", wait: null };
const PLAN = { id: "plan55", kind: "pack", exp: "pack", title: "第5回 授業パック", at: 2, set: { lang: "ja", days: 30, endWait: null, riape: { mode: "none", includeSurvey: "summary" }, steps: [STEP] } };

/** A computer and a phone with the same list. */
async function pair(device, data) {
  const mac = await device(), phone = await device(IPHONE);
  await has(mac, data);
  await useCode(phone, await issue(mac));
  return [mac, phone];
}
const pass = async (from, to) => { expect(await sync(from)).toBe(true); expect(await sync(to)).toBe(true); };
/** All of them are the same, and no round of the page that has just opened is still to come. */
const settled = async (page, from, to) => { expect(await sync(page)).toBe(true); await pass(from, to); await sent(page); };
/** From now on this page does not hear what other tabs write, as while the browser keeps it for its Back button. */
const away = page => page.evaluate(() => { window.away = true; });
const tab = async mac => { const page = await mac.context().newPage(); await page.addInitScript(() => addEventListener("storage", e => { if (window.away) e.stopImmediatePropagation(); }, true)); return page; };
const back = page => page.evaluate(() => { window.away = false; dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
/** Something is changed on that device: its list, as it is stored. */
const change = (page, key, fn, arg) => page.evaluate(([k, f, a]) => { const v = JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify((0, eval)(`(${f})`)(v, a) || v)); }, [key, fn.toString(), arg]);

test.describe("the results page in one tab, the list in another", () => {
  const FIG = (n, title) => ({ id: n, of: ["q1"], by: "", kind: "bar", names: {}, hide: [], order: [], mark: [], where: [], title, note: "" });
  const CATS = [{ id: "c1", name: "音の高さ", kw: "高さ" }];
  async function open(device) {
    const setup = await device();
    await setup.goto("./");
    const form = { ...FORM("第11回 ふりかえり"), items: [{ id: "q1", type: "radio", title: "理解できましたか。", required: false, vis: "live", options: [{ id: "a", label: "はい" }, { id: "b", label: "いいえ" }] }, { id: "q2", type: "short", title: "感想", required: false, vis: "teacher" }] };
    const sv = await handOut(setup, { exp: "survey", form, config: { title: "第11回", lang: "ja", link: { mode: "none" } } }), key = "pc.survey.panel." + sv.sid;
    const kept = { sid: sv.sid, exp: "survey", title: "第11回", lang: "ja", days: 30, at: Date.now(), form };
    const [mac, phone] = await pair(device, { "pc.sessions": [mine(sv, "第11回")], "pc.kept": { v: 1, items: [kept] }, [key]: { v: 1, q: { q2: { cats: CATS } }, figs: [FIG("g1", "回答の内訳")] } });
    const results = await tab(mac);
    await results.goto("share.html#open=" + sv.sid);
    await expect(results.locator("#surveyCard .sv-q").first()).toBeVisible();
    await settled(results, mac, phone);
    await id(results, "tab-figs").click();
    await expect.poll(async () => (await stored(results, key)).tab).toBe("figs");
    await settled(results, mac, phone);
    // On the phone: one more figure, one more category, a sentence about the results
    await change(phone, key, (s, f) => { s.figs.push(f); s.q.q2.cats.push({ id: "c9", name: "反響", kw: "反響" }); }, FIG("g9", "電話で作った図"));
    return { mac, phone, results, key };
  }
  const titles = async (page, key) => (await stored(page, key)).figs.map(f => f.title);
  const cats = async (page, key) => (await stored(page, key)).q.q2.cats.map(c => c.name);

  test("what came by way of the other tab is shown, and stays when this one is used", async ({ device }) => {
    const { mac, phone, results, key } = await open(device);
    await expect(results.getByText("回答の内訳").first()).toBeVisible();
    await expect(results.getByText("電話で作った図")).toHaveCount(0);
    await pass(phone, mac);                                                       // (the list page syncs, the results page hears of it)
    await expect(results.getByText("電話で作った図").first()).toBeVisible();
    await expect(id(results, "tab-figs")).toHaveAttribute("aria-pressed", "true");       // what is looked at here stays
    await id(results, "tab-each").click();                                     // (stored with all the settings)
    await expect.poll(async () => (await stored(results, key)).tab || "").toBe("");
    await pass(mac, phone);
    for (const p of [mac, phone]) { expect(await titles(p, key)).toEqual(["回答の内訳", "電話で作った図"]); expect(await cats(p, key)).toEqual(["音の高さ", "反響"]); }
  });

  test("this one has not heard of it: it finds out before it writes", async ({ device }) => {
    const { mac, phone, results, key } = await open(device);
    await away(results);
    await pass(phone, mac);
    expect(await titles(results, key)).toEqual(["回答の内訳", "電話で作った図"]);
    await expect(results.getByText("回答の内訳").first()).toBeVisible();
    await expect(results.getByText("電話で作った図")).toHaveCount(0);
    await id(results, "tab-each").click();                                        // (stored with all the settings)
    await expect.poll(async () => (await stored(results, key)).tab || "").toBe("");
    await id(results, "tab-figs").click();
    await expect(results.getByText("電話で作った図").first()).toBeVisible();
    await pass(mac, phone);
    for (const p of [mac, phone]) { expect(await titles(p, key)).toEqual(["回答の内訳", "電話で作った図"]); expect(await cats(p, key)).toEqual(["音の高さ", "反響"]); }
  });

  test("the browser's Back: the page is as things are now, with the sentences written on the phone", async ({ device }) => {
    const { mac, phone, results, key } = await open(device);
    await away(results);
    await pass(phone, mac);
    await expect(results.getByText("電話で作った図")).toHaveCount(0);
    await back(results);
    await expect(results.getByText("電話で作った図").first()).toBeVisible();
    expect(await titles(results, key)).toEqual(["回答の内訳", "電話で作った図"]);
  });
});

test.describe("the draft of a pack in one tab, the list in another", () => {
  async function open(device) {
    const [mac, phone] = await pair(device, { "pc.survey.library": library("第5回 質問"), "pc.workspace": { ...WEEK, plans: [PLAN], place: { "p:plan55": { subject: "s", topic: "wk5", at: 2 } } } });
    const pack = await tab(mac);
    await pack.goto("share.html#exp=pack&plan=plan55");
    await expect(id(pack, "pack-title")).toHaveValue("第5回 授業パック");
    await expect(steps(pack)).toHaveCount(1);
    await settled(pack, mac, phone);
    await change(phone, "pc.workspace", (w, s) => { w.plans[0].set.steps.push(s); w.plans[0].at++; }, { ...STEP, exp: "gap_detection", title: "電話で足した実験" });
    return { mac, phone, pack };
  }
  const steps = page => page.locator('[data-testid^="pack-step-"][data-testid$="-remove"]');
  const plans = async page => (await stored(page, "pc.workspace")).plans.map(p => [p.title, p.set.steps.length]);

  test("a step added on the phone is shown, and stays when the title is changed here", async ({ device }) => {
    const { mac, phone, pack } = await open(device);
    await pass(phone, mac);
    await expect(steps(pack)).toHaveCount(2);
    await id(pack, "pack-title").fill("第5回 授業パック（A組）");
    await expect.poll(() => plans(mac)).toEqual([["第5回 授業パック（A組）", 2]]);
    await pass(mac, phone);
    expect(await plans(phone)).toEqual([["第5回 授業パック（A組）", 2]]);
  });

  test("the browser's Back: the step is there, too", async ({ device }) => {
    const { mac, phone, pack } = await open(device);
    await away(pack);
    await pass(phone, mac);
    await expect(steps(pack)).toHaveCount(1);
    await back(pack);
    await expect(steps(pack)).toHaveCount(2);
    await id(pack, "pack-title").fill("第5回 授業パック（A組）");
    await expect.poll(() => plans(mac)).toEqual([["第5回 授業パック（A組）", 2]]);
  });

  test("this one has not heard of it when it writes: both stay, as two drafts", async ({ device }) => {
    const { mac, phone, pack } = await open(device);
    await away(pack);
    await pass(phone, mac);
    await id(pack, "pack-title").fill("第5回 授業パック（A組）");
    await expect.poll(async () => (await plans(mac)).sort()).toEqual([["第5回 授業パック", 2], ["第5回 授業パック（A組）", 1]]);
    await id(pack, "pack-title").fill("第5回 授業パック（B組）");                  // from here on it is that second one
    await expect.poll(async () => (await plans(mac)).sort()).toEqual([["第5回 授業パック", 2], ["第5回 授業パック（B組）", 1]]);
  });
});

test.describe("the settings of an experiment before it is handed out", () => {
  async function open(device) {
    const plan = { id: "plan66", kind: "exp", exp: "srm", title: "", at: 2, set: { title: "", lang: "ja", link: { mode: "none" }, days: 30 } };
    const [mac, phone] = await pair(device, { "pc.survey.library": library(), "pc.workspace": { ...WEEK, plans: [plan], place: { "p:plan66": { subject: "s", topic: "wk5", at: 2 } } } });
    const start = await tab(mac);
    await start.goto("share.html#exp=srm&plan=plan66");
    await expect(start.locator("#startBtn")).toBeVisible();
    await settled(start, mac, phone);
    await change(phone, "pc.workspace", w => { Object.assign(w.plans[0], { title: "金曜3限", at: 3 }); w.plans[0].set.title = "金曜3限"; });
    await away(start);
    await pass(phone, mac);
    return { mac, start };
  }
  const set = async page => (await stored(page, "pc.workspace")).plans.map(p => [p.set.title, p.set.days]);

  test("the browser's Back: as they are now", async ({ device }) => {
    const { mac, start } = await open(device);
    await back(start);
    await expect(start.locator("#optTitle")).toHaveValue("金曜3限");
    await start.locator("#optDays").fill("45");
    await expect.poll(() => set(mac)).toEqual([["金曜3限", 45]]);
  });

  test("this page has not heard of it when it writes: what was not touched here is as on the phone", async ({ device }) => {
    const { mac, start } = await open(device);
    await start.locator("#opts summary").click();
    await start.locator("#optDays").fill("45");
    await expect.poll(() => set(mac)).toEqual([["金曜3限", 45]]);
    await expect(start.locator("#optTitle")).toHaveValue("金曜3限");
  });
});

test("the survey editor in one tab, the list in another: the words changed on the phone are taken over, and stay", async ({ device }) => {
  const [mac, phone] = await pair(device, { "pc.survey.library": library("第5回 質問"), "pc.workspace": WEEK });
  const editor = await tab(mac), opened = async page => { await id(page, "item-edit-f0").click(); await expect(id(page, "form-title")).toHaveValue("第5回 質問"); };
  await editor.goto("./");
  await opened(editor);
  await settled(editor, mac, phone);
  await phone.goto("./");
  await opened(phone);
  await id(phone, "form-desc").fill("電話で書いた説明");
  await pass(phone, mac);
  await expect(id(editor, "form-desc")).toHaveValue("電話で書いた説明");
  await id(editor, "form-title").fill("第5回 質問（A組）");
  await expect.poll(async () => (await stored(mac, "pc.survey.draft")).form.title).toBe("第5回 質問（A組）");
  await pass(mac, phone);
  await expect(id(phone, "form-title")).toHaveValue("第5回 質問（A組）");
  await expect(id(phone, "form-desc")).toHaveValue("電話で書いた説明");
});

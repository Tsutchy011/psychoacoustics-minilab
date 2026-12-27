// The right answers of the rows of a grid (正解を入れる) on the teacher's results page, in real browsers: how many heard each
// trial rightly, in the table of the question, in its figure and in the picture to hand out (js/survey/rights.js,
// stimulus-card.js, panel.js). Nothing of it is shown before the teacher asks, and nothing of it reaches the students.
// The class is that of the unit tests (server/test/fixtures/pitch-class.mjs): twelve trials of two pure tones, up or down;
// 12 people. As in class, the students' page, and so the survey, has only 1番 … 12番.
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { FORM, NAMED, OK, PLAYED, QUIZ, RIGHT, ROWS, STEP, WAY } from "../../server/test/fixtures/pitch-class.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const reads = (locator, text) => expect.poll(() => plainText(locator)).toBe(text);
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const CLASS = "第12回 聴覚心理学", LIST = `音程のずれ：${STEP.join(" ")}\n正答：${WAY.join(" ")}`;
const RATE = OK.map(k => `${Math.round(100 * k / 12)}%`), ALL = `${Math.round(100 * OK.reduce((a, b) => a + b) / 144)}%`;

/** A survey with answers on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, { form = FORM, rows = ROWS } = {}) {
  const post = async (path, data) => {
    const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  const sv = await post("/sessions", { exp: "survey", days: 1, config: { title: CLASS, lang: "ja", link: { mode: "none" } }, form });
  await Promise.all(rows.map((r, i) => post(`/sessions/${sv.sid}/submit`, { device: `device-${i}-abcdefgh`, value: checkAnswers(form, r.answers).value })));
  return sv;
}
/** The results page in the teacher's browser, at 設問ごと. */
async function openResults(page, sv) {
  if (!page.url().startsWith("http")) await page.goto("./");
  await page.evaluate(([s, title]) => localStorage.setItem("pc.sessions", JSON.stringify([{ sid: s.sid, key: s.key, exp: "survey", title, created_at: Date.now(), expires_at: s.expires_at, n: 0 }])), [sv, CLASS]);
  await page.goto("about:blank");
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
}
const stored = (page, sv) => page.evaluate(k => JSON.parse(localStorage.getItem(k)) || {}, "pc.survey.panel." + sv.sid);
const figsOf = async (page, sv) => (await stored(page, sv)).figs || [];
const cards = page => page.locator("[data-testid^=fig-card-]");
const card = page => page.locator(".sv-q", { has: byId(page, "res-right-g1") });
/** The words of a picture on the page, as they were drawn. */
const words = locator => locator.locator("svg text").evaluateAll(all => all.map(n => n.textContent.replace(/\u3000/g, " ").trim()));
/** The share of each bar of the first figure, from its table of values. */
const values = page => cards(page).first().locator("tbody tr").evaluateAll(all => all.map(r => (r.textContent.match(/(\d+(?:\.\d+)?)\s*%/) || [])[1]).filter(Boolean).map(x => `${Math.round(x)}%`));
/** The table of the question: the share of right answers in each row, and how many cells are marked as right. */
const rates = page => card(page).locator("tbody .sv-grid-rate").allTextContents();
const green = page => card(page).locator("td.right").count();
const rightOf = (page, i) => byId(page, "tell-right-g1.r" + i);
const pressed = (page, i) => rightOf(page, i).locator('[aria-pressed="true"]').allTextContents().then(l => l.map(plain));
async function paste(page, text) {
  await byId(page, "res-right-g1").click();
  await expect(byId(page, "tell-dialog")).toBeVisible();
  await byId(page, "tell-memo").fill(text);
}
async function apply(page) {
  await byId(page, "tell-apply").click();
  await expect(byId(page, "tell-dialog")).toHaveCount(0);
}
const save = async (page, press) => { const [f] = await Promise.all([page.waitForEvent("download"), press()]); return readFileSync(await f.path(), "utf8"); };
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("two lines pasted under the question: how many were right in its table, its figure and the picture to hand out", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await reads(byId(page, "res-right-g1"), "正解を入れる");
  await expect(byId(page, "res-rate-g1")).toBeHidden();
  expect([await rates(page), await green(page)]).toEqual([[], 0]);

  await paste(page, LIST);
  await expect(page.locator('[data-testid^="tell-row-"]')).toHaveCount(12);
  await reads(byId(page, "tell-status"), "12行を読み取りました。確かめてから反映してください。");
  await reads(byId(page, "tell-apply"), "反映（12行）");
  for (const i of [1, 3, 12]) expect(await pressed(page, i)).toEqual([WAY[i - 1] === "上" ? "上がった" : "下がった"]);
  await expect(byId(page, "tell-text-g1.r4")).toHaveValue("小");
  await expect(byId(page, "tell-ai")).toHaveCount(0);                                     // for one grid nothing goes to an AI
  expect(await figsOf(page, sv)).toEqual([]);                                             // so far it is only a proposal
  await apply(page);

  // At once in the table, where the teacher is
  await expect(byId(page, "tab-each")).toHaveAttribute("aria-pressed", "true");
  expect(await plainText(page.locator(".toast"))).toContain("Q1 に正解を入れました。図を1個作りました。");
  expect([await rates(page), await green(page)]).toEqual([RATE, 12]);
  await reads(card(page).locator("tfoot"), "全体の正答率" + ALL);
  await reads(byId(page, "res-right-g1"), "正解を直す");
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => [d.of, d.mark, d.right, d.stimulus["g1.r2"]]))).toEqual([[["g1"], RIGHT.map((o, i) => `g1.r${i + 1}=${o}`), true, "中"]]);

  // The figure: the share for each trial, named with what was played and the right answer
  await byId(page, "fig-make-g1").click();
  await expect(cards(page)).toHaveCount(1);
  const pic = cards(page).first().locator(".sv-fig-pic");
  const drawn = (await words(pic)).join("|");
  expect(drawn).toContain("の正答率");
  expect(await values(page)).toEqual(RATE);
  for (const i of [1, 6]) expect(drawn).toContain(`${i}番（${STEP[i - 1]}・${WAY[i - 1]}がった）`);
  expect(await plainText(cards(page).first())).toContain(`全体の正答率は ${ALL} です。`);

  // The picture of the section has the same
  await byId(page, "fig-sheets").click();
  const svg = await save(page, () => byId(page, "sheet-svg").click());
  for (const x of ["の正答率", "10番（中・下がった）", ...new Set(RATE)]) expect(svg).toContain(x);
});

test("as a teacher would write it: 「上がったのは1、2、4番 …。ほかは下がった」, or a column of a spreadsheet; what is still open is said", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), status = byId(page, "tell-status"), up = WAY.flatMap((x, i) => (x === "上" ? [i + 1] : [])), said = WAY.map(x => (x === "上" ? "上がった" : "下がった"));
  const now = () => Promise.all(WAY.map((_, i) => pressed(page, i + 1).then(l => l.join())));
  await openResults(page, sv);
  await paste(page, `上がったのは${up.join("、")}番。`);
  await reads(status, `${up.length}行を読み取りました。確かめてから反映してください。残りの${12 - up.length}行は、「ほかは下がった」と書き足すか、下で選んでください。`);
  expect(await now()).toEqual(said.map(s => (s === "上がった" ? s : "")));               // never the other way round, and the rest is left open
  await byId(page, "tell-memo").press("End");
  await byId(page, "tell-memo").pressSequentially("ほかは下がった");
  await reads(status, "12行を読み取りました。確かめてから反映してください。");
  expect(await now()).toEqual(said);
  await expect(byId(page, "tell-text-g1.r1")).toBeHidden();                               // nothing was said of the sounds
  await byId(page, "tell-memo").fill("1番 下がった");                                       // another text takes the place of what was read before
  await expect.poll(now).toEqual(["下がった", ...Array(11).fill("")]);
  await byId(page, "tell-memo").fill(`正解\n${said.join("\n")}`);
  await expect.poll(now).toEqual(said);
  await apply(page);
  expect([await rates(page), await green(page)]).toEqual([RATE, 12]);
});

test("what the notes say themselves stays when the AI says it otherwise; its answer is offered below", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), other = { up: "dn", dn: "up" };
  // A small AI may count wrong in a list: the third and the eighth trial are the other way round here, and some have no level
  const items = RIGHT.map((o, i) => ({ id: "g1.r" + (i + 1), stimulus: i % 4 ? `音程のずれが${STEP[(i + 1) % 12]}` : "", answer: [i === 2 || i === 7 ? other[o] : o], fresh: [] })).filter(i => i.stimulus || i.answer.length);
  await page.route("**/v1/sessions/*/stimuli", route => route.fulfill({ status: 200, json: { items, unknown: [], model: "x", left: 9 } }));
  await openResults(page, sv);
  await byId(page, "tab-figs").click();
  await byId(page, "fig-tell").click();
  await byId(page, "tell-memo").fill(LIST);
  await expect(byId(page, "tell-text-g1.r4")).toHaveValue("小");
  await byId(page, "tell-ai").click();
  await expect.poll(() => plainText(byId(page, "tell-status"))).toContain("すでに説明や正解がある1問は、そのままにしました。案は、その設問の下にあります。");
  for (let i = 1; i <= 12; i++) {
    expect(await pressed(page, i)).toEqual([WAY[i - 1] === "上" ? "上がった" : "下がった"]);
    await expect(byId(page, `tell-text-g1.r${i}`)).toHaveValue(STEP[i - 1]);
  }
  await expect(page.locator(".sv-tell-offer")).toHaveCount(2);
  await reads(byId(page, "tell-row-g1.r3").locator(".sv-tell-offer .ugc"), "正解の案：上がった");
  await byId(page, "tell-use-g1.r3").click();
  expect(await pressed(page, 3)).toEqual(["上がった"]);
});

test("nothing is shown by itself: hidden at a press, and after a reload it stays as it was", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await paste(page, `正答：${WAY.join("")}`);                                              // also written in one go, 上上下…
  await reads(byId(page, "tell-apply"), "反映（12行）");
  await expect(byId(page, "tell-texts")).toBeVisible();                                   // nothing was said of the sounds: no fields for them
  await expect(byId(page, "tell-text-g1.r1")).toBeHidden();
  await apply(page);
  const show = byId(page, "res-rate-g1");
  await reads(show, "正答率を隠す");
  await show.click();
  await reads(show, "正答率を表示");
  expect([await rates(page), await green(page)]).toEqual([[], 0]);
  await expect.poll(() => stored(page, sv).then(s => !!(s.q.g1 && s.q.g1.right))).toBe(false);
  await page.reload();
  await expect(show).toBeVisible();
  expect([await rates(page), await green(page), await plainText(show)]).toEqual([[], 0, "正答率を表示"]);
  await show.click();
  expect(await rates(page)).toEqual(RATE);
  await expect.poll(() => stored(page, sv).then(s => !!(s.q.g1 && s.q.g1.right))).toBe(true);
});

test("chosen one by one, changed, taken away, and all of it back at a press", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await byId(page, "res-right-g1").click();
  const go = byId(page, "tell-apply");
  await expect(go).toBeDisabled();
  await rightOf(page, 1).locator("button").nth(0).click();
  await rightOf(page, 3).locator("button").nth(1).click();
  await reads(go, "反映（2行）");
  await apply(page);
  expect(await rates(page)).toEqual(RATE.map((x, i) => (i === 0 || i === 2 ? x : "—")));
  await reads(card(page).locator("tfoot"), `全体の正答率${Math.round(100 * (OK[0] + OK[2]) / 24)}%`);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.mark))).toEqual([["g1.r1=up", "g1.r3=dn"]]);

  // Changed: the first row to the other answer, the third to none (pressed once more), a list for the rest
  await byId(page, "res-right-g1").click();
  expect([await pressed(page, 1), await pressed(page, 2), await pressed(page, 3)]).toEqual([["上がった"], [], ["下がった"]]);
  await rightOf(page, 1).locator("button").nth(1).click();
  await rightOf(page, 3).locator("button").nth(1).click();
  expect([await pressed(page, 1), await pressed(page, 3)]).toEqual([["下がった"], []]);
  await byId(page, "tell-memo").fill(LIST);
  await expect.poll(async () => [await pressed(page, 1), await pressed(page, 2), await pressed(page, 12)]).toEqual([["下がった"], ["上がった"], ["下がった"]]);
  await apply(page);
  expect((await rates(page))[0]).toBe("0%");
  expect((await rates(page)).slice(3)).toEqual(RATE.slice(3));
  await byId(page, "fig-untell").click();
  expect(await rates(page)).toEqual(RATE.map((x, i) => (i === 0 || i === 2 ? x : "—")));
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.mark))).toEqual([["g1.r1=up", "g1.r3=dn"]]);
  // What cannot be read is said, and does no harm
  await byId(page, "res-right-g1").click();
  await byId(page, "tell-memo").fill("今日は第12回の授業でした。");
  await byId(page, "tell-memo").blur();
  expect(await plainText(byId(page, "tell-status"))).toContain("正解を読み取れませんでした。");
  await expect(go).toBeDisabled();
  await byId(page, "tell-cancel").click();
  await expect(byId(page, "tell-dialog")).toHaveCount(0);
});

test("the right answers never leave this page: not to the server, not to the students", async ({ page, browser, baseURL }) => {
  const sv = await handOut(page, baseURL), sent = [];
  page.on("request", r => { if (r.method() !== "GET") sent.push(r.postData() || ""); });
  await openResults(page, sv);
  await paste(page, LIST);
  await apply(page);
  await byId(page, "fig-make-g1").click();
  await expect(cards(page)).toHaveCount(1);
  await page.waitForTimeout(1500);                                                       // (the results for the class are sent a moment later)
  const phone = await browser.newContext(), student = await phone.newPage(), got = [];
  student.on("response", async r => { if (r.url().includes("/v1/")) got.push(await r.text().catch(() => "")); });
  await student.goto(new URL(`./?s=${sv.sid}`, baseURL).href);
  await expect.poll(() => plainText(student.locator("body")), { timeout: 15_000 }).toContain("2つめの純音の高さは");
  expect(got.length).toBeGreaterThan(0);
  for (const text of [...sent, ...got, await student.content()]) for (const secret of ["g1.r1", "大・", "音程のずれ", "=up", ...PLAYED]) expect(text.includes(secret), secret).toBe(false);
  await phone.close();
});

test("条件別に集計 takes the right answers and what was played from here, and gives those that were entered there", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await paste(page, LIST);
  await apply(page);
  await byId(page, "an-make-g1").click();
  await expect(byId(page, "an-card-a1")).toBeVisible();
  const rowsOf = () => byId(page, "an-table-a1").locator("tr").evaluateAll(all => all.map(r => [...r.children].map(c => c.textContent.replace(/[\u200b\u2060]/g, "").trim())));
  expect((await rowsOf()).slice(1).map(r => r[0])).toEqual(["大", "中", "小"]);              // the conditions are those of the sounds
  const mean = s => { const l = OK.filter((_, i) => STEP[i] === s); return 100 * l.reduce((a, b) => a + b) / (12 * l.length); };
  expect((await rowsOf()).slice(1).map(r => Number.parseFloat(r[1]))).toEqual(["大", "中", "小"].map(s => Math.round(10 * mean(s)) / 10));
  await expect.poll(() => stored(page, sv).then(s => (s.an || []).map(d => Object.keys(d.right).length))).toEqual([0]);      // known, not copied

  // The other way round, in a handout where nothing was entered yet
  const two = await handOut(page, baseURL);
  await openResults(page, two);
  await byId(page, "an-make-g1").click();
  if (!(await byId(page, "an-paste").isVisible())) await byId(page, "an-paste-open").click();
  await byId(page, "an-paste").fill(LIST);
  await byId(page, "an-apply").click();
  await byId(page, "tab-each").click();
  await expect(byId(page, "res-rate-g1")).toBeVisible();
  expect(await rates(page)).toEqual([]);
  await byId(page, "res-rate-g1").click();
  expect(await rates(page)).toEqual(RATE);
  await byId(page, "fig-make-g1").click();
  expect((await words(cards(page).first().locator(".sv-fig-pic"))).join("|")).toContain("の正答率");
});

test("large, for the class: first the answers as they were given, then how many were right", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await paste(page, LIST);
  await apply(page);
  await byId(page, "tab-figs").click();
  await page.locator('[data-testid^="fig-big-"]').first().click();
  const stage = byId(page, "fig-stage"), tell = byId(page, "fig-big-tell"), said = async () => `${(await words(stage)).join("|")}|${await stage.getAttribute("aria-label")}`;
  await reads(tell, "正解と音の説明を表示");
  for (const x of ["正答率", "大・", "（大"]) expect(await said()).not.toContain(x);
  expect(await said()).toContain("上がった");
  await tell.click();
  await expect.poll(said).toContain("の正答率");
  expect(await said()).toContain("1番（大・上がった）");
  await byId(page, "fig-big-close").click();
});

test("names that say what was played, and a quiz, need nothing to be entered", async ({ page, baseURL }) => {
  const named = await handOut(page, baseURL, { form: NAMED });
  await openResults(page, named);
  await reads(byId(page, "res-right-g1"), "正解を直す");
  expect(await rates(page)).toEqual([]);                                                 // known, and not shown before it is asked for
  await byId(page, "res-rate-g1").click();
  expect([...await rates(page)].sort()).toEqual([...RATE].sort());
  await byId(page, "fig-make-g1").click();
  await expect(cards(page)).toHaveCount(1);
  expect((await words(cards(page).first().locator(".sv-fig-pic"))).join("|")).toContain("の正答率");

  const quiz = await handOut(page, baseURL, { form: QUIZ });
  await openResults(page, quiz);
  await expect(byId(page, "res-right-g1")).toHaveCount(0);                               // a quiz has its key, and shows it
  expect(await page.locator(".sv-q tbody .sv-grid-rate").allTextContents()).toEqual(RATE);
});

test("several ticks in a row, and choices too long for buttons", async ({ page, baseURL }) => {
  const LONG = ["とても高く聞こえた音のほうが先に鳴っていた", "とても低く聞こえた音のほうが先に鳴っていた", "どちらも同じ高さに聞こえた"];
  const form = cleanForm({ title: "", quiz: { on: false }, items: [
    { id: "c1", type: "checkgrid", title: "聞こえた楽器をすべて選んでください。", rows: [{ id: "r1", label: "1番" }, { id: "r2", label: "2番" }], cols: [{ id: "a", label: "ピアノ" }, { id: "b", label: "フルート" }, { id: "c", label: "太鼓" }] },
    { id: "g2", type: "grid", title: "順番はどうでしたか？", rows: ["1番", "2番", "3番"].map((label, i) => ({ id: "r" + (i + 1), label })), cols: LONG.map((label, i) => ({ id: "x" + i, label })) },
  ] });
  const rows = Array.from({ length: 4 }, (_, p) => ({ answers: { c1: { r1: p < 3 ? ["a", "b"] : ["a"], r2: ["c"] }, g2: { r1: "x0", r2: p < 2 ? "x1" : "x2", r3: "x2" } } }));
  const sv = await handOut(page, baseURL, { form, rows });
  await openResults(page, sv);
  await byId(page, "res-right-c1").click();
  const chips = id => byId(page, "tell-right-" + id);
  await chips("c1.r1").locator("label, button").filter({ hasText: "ピアノ" }).click();
  await chips("c1.r1").locator("label, button").filter({ hasText: "フルート" }).click();
  await chips("c1.r2").locator("label, button").filter({ hasText: "太鼓" }).click();
  await apply(page);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.mark))).toEqual([["c1.r1=a", "c1.r1=b", "c1.r2=c"]]);
  await reads(byId(page, "res-rate-c1"), "正解を隠す");                                     // the counts do not say who ticked just these
  await byId(page, "fig-make-c1").click();
  expect(await values(page)).toEqual(["75%", "100%"]);

  await byId(page, "tab-each").click();
  await byId(page, "res-right-g2").click();
  await expect(byId(page, "tell-right-g2.r1").locator("option")).toHaveCount(4);             // a menu, with なし
  await byId(page, "tell-right-g2.r1").selectOption("x0");
  await byId(page, "tell-right-g2.r2").selectOption("x1");
  await apply(page);
  const g2 = page.locator(".sv-q", { has: byId(page, "res-right-g2") });
  expect(await g2.locator("tbody .sv-grid-rate").allTextContents()).toEqual(["100%", "50%", "—"]);
});

test("on a phone: the table and the dialog fit, and their Japanese lines break between phrases", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  await paste(page, LIST);
  await noOverflow(page);
  expect(await byId(page, "tell-dialog").evaluate(n => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  for (const i of [1, 12]) { const b = await rightOf(page, i).boundingBox(), r = await byId(page, "tell-row-g1.r" + i).boundingBox(); expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width + 0.5); }
  await apply(page);
  // The rows are short, 1番 …: the whole table is in sight, with how many were right
  const wrap = card(page).locator(".tablewrap");
  expect(await wrap.evaluate(n => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  await noOverflow(page);
});

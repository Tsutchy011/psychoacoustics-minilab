// The stream segregation page (experiments/streaming/) in real browsers: one step at a time with an answer after
// each, the student's own grid, what is sent, and the class results on the teacher's page. The sounds themselves are
// planned in logic.js (server/test/streaming.test.mjs); here a stand-in for Web Audio writes down the tones, and the
// test moves the clock, so that a step of 5 s takes no time.   npm run test:e2e
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { SEMIS, STEPS, N_STEP, ANSWERS, NEXT_MS, highOf, stepPlan, resultString } from "../../experiments/streaming/logic.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").trim();
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());
const WIDE = '"DejaVu Sans", Verdana, sans-serif';       // a wide system font, as on Linux and Windows
const FULL = { 2: "11111", 4: "11332", 8: "13222", 12: "32222" };

async function open(page, path = "experiments/streaming/") {
  await page.addInitScript(() => {
    window.tones = [];
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} });
    window.AudioContext = class {
      constructor() { this.state = "running"; this.destination = {}; this.t0 = performance.now(); }
      get currentTime() { return (performance.now() - this.t0) / 1000; }
      resume() { return Promise.resolve(); }
      createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
      createOscillator() {
        const o = { frequency: param(), connect() {}, disconnect() {}, start: t => window.tones.push({ t, f: o.frequency.value, o }), stop: t => { if (t == null) o.cut = true; } };
        return o;
      }
    };
  });
  await page.clock.install();
  await page.goto(path);
  await expect(page.locator("#answers button")).toHaveCount(3);
}
const fc = (page, sm) => page.locator("#fcs button").nth(SEMIS.indexOf(sm));
const answers = page => page.locator("#answers button");
/** The button of an answer ("1", "2", "3"): in the order of ANSWERS. */
const button = (page, id) => answers(page).nth(ANSWERS.findIndex(a => a.id === id));
const status = page => plainText(page.locator("#status"));
const stepLength = (k, sm) => Math.ceil(stepPlan(k, sm, 0).end * 1000) + 60;
/** The answers open when the step has sounded. Its timer starts a moment after the press, on a busy computer a longer
 *  one: then the clock goes on a little further than the length of the step. */
const opened = async page => {
  const first = answers(page).first();
  for (let i = 0; i < 40 && (await first.getAttribute("aria-disabled")) !== "false"; i++) await page.clock.runFor(50);
  await expect(first).toHaveAttribute("aria-disabled", "false");
};
const shut = page => expect(answers(page).first()).toHaveAttribute("aria-disabled", "true");

/** Choose a frequency difference and answer its steps in turn (a row of digits, slow step first). */
async function measure(page, sm, row) {
  await fc(page, sm).click();
  await page.locator("#playBtn").click();
  for (let k = 1; k <= row.length; k++) {
    await page.clock.runFor(stepLength(k, sm));
    await opened(page);
    await button(page, row[k - 1]).click();
    if (k < N_STEP) await page.clock.runFor(NEXT_MS + 20);
  }
}

test("one step at a time: each step plays, then one of three answers starts the next", async ({ page }) => {
  await open(page);
  const heads = page.locator(".step h2");
  await expect(heads).toHaveCount(3);
  expect(await Promise.all([0, 1, 2].map(i => plainText(heads.nth(i))))).toEqual(["1音量の調整", "2聞こえ方の判断", "3結果"]);
  expect((await page.locator("#answers .name").allTextContents()).map(plain)).toEqual(["1つ", "どちらにも", "2つ"]);
  expect(await status(page)).toContain("2 半音から始めます");
  await shut(page);
  await fc(page, 8).click();
  await page.locator("#playBtn").click();
  await expect(fc(page, 2)).toBeDisabled();
  const row = "13322";
  for (let k = 1; k <= N_STEP; k++) {
    expect(await plainText(page.locator("#now"))).toBe(`${k} 段目（1音あたり ${STEPS[k - 1]} ms）`);
    // Pressing an answer while the step sounds does nothing
    await page.clock.runFor(stepLength(k, 8) - 700);
    await shut(page);
    await button(page, "2").evaluate(b => b.click());
    await page.clock.runFor(700);
    await opened(page);
    const tones = await page.evaluate(() => window.tones.splice(0).map(q => [q.t, q.f]));
    const plan = stepPlan(k, 8, 0).tones;
    expect(tones.length).toBe(plan.length);
    expect(new Set(tones.map(q => Math.round(q[1])))).toEqual(new Set([500, Math.round(highOf(8))]));
    tones.forEach((q, i) => expect(Math.abs((q[0] - tones[0][0]) - (plan[i].t - plan[0].t))).toBeLessThan(1e-6));
    await button(page, row[k - 1]).click();
    await shut(page);
    if (k < N_STEP) {
      await expect(button(page, row[k - 1])).toHaveClass(/picked/);
      await page.clock.runFor(NEXT_MS + 20);
      await expect(page.locator("#answers .picked")).toHaveCount(0);
    }
  }
  expect(await status(page)).toContain("8 半音が終わりました。次は 2 半音です");
  await expect(page.locator("#send .value")).toHaveText("split8:13322");
  await expect(fc(page, 8)).toHaveClass(/done/);
  await expect(fc(page, 2)).toHaveAttribute("aria-pressed", "true");
});

test("four differences: the grid lies as in textbooks, fits narrow screens, and is there after a reload", async ({ page }) => {
  await open(page);
  await expect(page.locator("#todo")).toBeHidden();
  for (const sm of [2, 4, 8]) await measure(page, sm, FULL[sm]);
  expect(await plainText(page.locator("#todo"))).toBe("未回答の周波数差：12 半音");
  await expect(page.locator("#doneNote")).toBeHidden();      // how the answers usually fall is not told before the end
  await measure(page, 12, FULL[12]);
  await expect(page.locator("#todo")).toBeHidden();
  await expect(page.locator("#doneNote")).toBeVisible();
  expect(await status(page)).toContain("すべての周波数差が終わりました");
  await expect(page.locator("#send .value")).toHaveText(resultString(FULL));
  const grid = async () => (await page.locator("#grid tr").evaluateAll(rows => rows.map(r => [...r.cells].map(c => c.textContent)))).map(r => r.map(plain));
  expect((await grid()).slice(0, 5)).toEqual([
    ["12", "2", "2", "2", "2", "1・2"],
    ["8", "2", "2", "2", "1・2", "1"],
    ["4", "2", "1・2", "1・2", "1", "1"],
    ["2", "1", "1", "1", "1", "1"],
    ["", "63", "80", "100", "125", "160"],
  ]);
  // Both languages, also in a wide font: nothing sticks out of the page, a button or a cell of the grid
  for (const [width, font] of [[375, ""], [375, WIDE], [320, ""], [320, WIDE]]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(f => { f ? document.documentElement.style.setProperty("--font-body", f) : document.documentElement.style.removeProperty("--font-body"); }, font);
    for (const l of ["en", "ja"]) {
      await page.locator(`[data-lang-btn=${l}]`).click();
      await page.clock.runFor(300);
      const over = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - innerWidth,
        inside: [...document.querySelectorAll("#answers .btn, .run .btn, #fcs .btn, #grid td, #key i")].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent),
        grid: Math.round(document.querySelector("#grid").getBoundingClientRect().right - document.querySelector("#step3").getBoundingClientRect().right) < 0,
      }));
      expect(over, `${l} ${width} ${font}`).toEqual({ page: 0, inside: [], grid: true });
    }
  }
  await page.reload();
  await expect(page.locator("#send .value")).toHaveText(resultString(FULL));
  expect(await status(page)).toContain("すべての周波数差に回答済みです");
  // Clearing asks first
  await page.locator("#clearBtn").click();
  await page.locator("#clearNo").click();
  await expect(page.locator("#fcs .done")).toHaveCount(4);
  await page.locator("#clearBtn").click();
  await page.locator("#clearYes").click();
  await expect(page.locator("#fcs .done")).toHaveCount(0);
  expect((await grid()).slice(0, 4).every(r => r.slice(1).every(c => c === "—"))).toBe(true);
});

test("hearing a step again, going back to step 1, stopping, and leaving the page; earlier boundaries are not used", async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem("pc.exp.streaming", JSON.stringify({ last: { "split:2": 5 }, bound: { "split:2": 60 } })); } });
  await open(page);
  await expect(page.locator("#fcs .done")).toHaveCount(0);
  const play = page.locator("#playBtn"), stop = page.locator("#stopBtn"), now = () => plainText(page.locator("#now"));
  await expect(stop).toBeDisabled();
  await play.click();
  await page.clock.runFor(stepLength(1, 2));
  await opened(page);
  // Again: the same step, and the answer still counts once
  expect(await plainText(play)).toBe("▶ もう一度聞く");
  await expect(stop).toBeDisabled();
  await play.click();
  await shut(page);
  expect(await now()).toContain("1 段目");
  await page.clock.runFor(stepLength(1, 2));
  await button(page, "2").click();
  await page.clock.runFor(NEXT_MS + 20);
  await page.clock.runFor(stepLength(2, 2));
  await opened(page);
  // A wrong press: back to step 1
  expect(await plainText(stop)).toBe("1段目に戻る");
  await stop.click();
  expect(await now()).toContain("1 段目");
  await page.clock.runFor(1000);
  // Stopping while it sounds
  expect(await plainText(stop)).toBe("再生を停止");
  await stop.click();
  expect(await status(page)).toBe("再生を停止しました。［▶ 再生］を押すと、2 半音を 1 段目からやり直します。");
  expect(await page.evaluate(() => window.tones.slice(-3).every(q => q.o.cut))).toBe(true);
  await page.clock.runFor(20000);
  await expect(page.locator("#now")).toBeEmpty();
  await shut(page);
  // Leaving the page during a step
  await play.click();
  await page.clock.runFor(1000);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(await status(page)).toContain("他の画面に移動したため");
  await page.clock.runFor(20000);
  await shut(page);
  await expect(fc(page, 2)).toBeEnabled();
  expect(await plainText(page.locator("#send .value"))).not.toContain("split");
});

/** An experiment handed out on the local server (never the public one): { sid, key }. */
async function handOut(page, baseURL) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ days: 1, exp: "streaming", config: { title: "第11回 聴覚心理学", lang: "ja", link: { mode: "none" } } }),
  });
  expect(res.ok()).toBe(true);
  return res.json();
}

test("in a class: a part of the answers can be sent, and the page says what is missing", async ({ page, baseURL }) => {
  const { sid } = await handOut(page, baseURL);
  await open(page, `experiments/streaming/?s=${sid}`);
  const send = page.locator("#send .btn.primary");
  await expect(send).toBeDisabled();
  await measure(page, 2, FULL[2]);
  await measure(page, 12, FULL[12]);
  expect(await plainText(page.locator("#todo"))).toBe("未回答の周波数差：4・8 半音");
  await send.click();
  await expect(page.locator("#send [role=status]")).toContainText("送信しました");
});

test("class results: the grid, its table and CSV; results measured the earlier way are named, not mixed in", async ({ page, baseURL }) => {
  const { sid, key } = await handOut(page, baseURL);
  const submit = async (device, value) => expect((await page.request.post(new URL(`v1/sessions/${sid}/submit`, baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ device, value }),
  })).ok(), value).toBe(true);
  await submit("device-before", "split2:45, fuse2:56, split4:112");
  const link = `share.html#s=${sid}&k=${key}`;
  await page.goto(link);
  await expect(page.locator("#emptyMsg")).toBeVisible();
  expect(await plainText(page.locator("#emptyMsg"))).toContain("以前の測定方法による結果が1件");
  await submit("device-one", resultString(FULL));
  await submit("device-two", resultString({ ...FULL, 8: "33222" }));
  await submit("device-three", "split8:11222");
  await page.goto("about:blank");
  await page.goto(link);
  await expect(page.locator("#chart svg g")).toHaveCount(20);
  // A tile says the most common answer and nothing else: how many people gave it is in its colour, and in the table
  const tiles = () => page.locator("#chart svg g").evaluateAll(gs => gs.map(g => [...g.querySelectorAll("text")].map(n => n.textContent).join("")));
  expect((await tiles()).slice(5, 15)).toEqual(["2つ", "2つ", "2つ", "どちらにも", "1つ", "2つ", "どちらにも", "どちらにも", "1つ", "1つ"]);
  const depth = i => page.locator("#chart svg g").nth(i).locator("rect").evaluate(n => +n.getAttribute("fill-opacity"));
  expect(await depth(5), "three of three people").toBeGreaterThan(await depth(8) + 0.2);
  expect(await plainText(page.locator("#chart svg"))).not.toContain("%");
  // What the depth of a colour means is said in the chart, and turns over with the theme
  await expect(page.locator("#chart svg")).toContainText("色が濃いほど、回答がそろっています");
  await page.evaluate(() => localStorage.setItem("pc.theme", "dark"));
  await page.reload();
  await expect(page.locator("#chart svg")).toContainText("色が明るいほど、回答がそろっています");
  expect(await depth(5)).toBeGreaterThan(await depth(8) + 0.2);
  await page.evaluate(() => localStorage.setItem("pc.theme", "light"));
  await page.reload();
  await expect(page.locator("#chart svg")).toContainText("色が濃いほど");
  const rows = page.locator("#tbl tbody tr"), cells = async i => (await rows.nth(i).locator("td").allTextContents()).map(plain);
  await expect(rows).toHaveCount(20);
  expect(await cells(5)).toEqual(["8 半音・63 ms", "3", "0 人（0%）", "0 人（0%）", "3 人（100%）"]);
  expect(await cells(9)).toEqual(["8 半音・160 ms", "3", "2 人（67%）", "1 人（33%）", "0 人（0%）"]);
  expect(await cells(19)).toEqual(["2 半音・160 ms", "2", "2 人（100%）", "0 人（0%）", "0 人（0%）"]);
  const note = await plainText(page.locator("#chartNote"));
  expect(note).toContain("（n = 3）");
  expect(note).toContain("以前の測定方法による結果が1件");
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#saveCsv").click()]);
  const csv = (await readFile(await file.path(), "utf8")).split("\r\n");
  expect(csv).toContain("8,160,3,2,1,0,66.7,33.3,0.0");
  expect(csv.filter(l => /^\d+,"?split8:11222"?,/.test(l))[0]).toMatch(/^\d+,split8:11222,,,,,,2つ,2つ,2つ,1つ,1つ,/);
  await Promise.all([page.waitForEvent("download"), page.locator("#savePng").click()]);
  // On a phone, in both languages and a wide font: every word of the chart is inside it
  for (const font of ["", WIDE]) {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.evaluate(f => { f ? document.documentElement.style.setProperty("--font-body", f) : document.documentElement.style.removeProperty("--font-body"); }, font);
    for (const l of ["en", "ja"]) {
      await page.locator(`[data-lang-btn=${l}]`).first().click();
      const over = await page.evaluate(() => {
        const box = document.querySelector("#chart svg").getBoundingClientRect();
        const cut = [...document.querySelectorAll("#chart text")].filter(n => { const r = n.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1; });
        const out = [...document.querySelectorAll("#chart svg g")].flatMap(g => { const t = g.querySelector("rect").getBoundingClientRect(); return [...g.querySelectorAll("text")].filter(n => { const r = n.getBoundingClientRect(); return r.left < t.left + 1 || r.right > t.right - 1 || r.top < t.top || r.bottom > t.bottom; }); });
        return { page: document.documentElement.scrollWidth - innerWidth, chart: cut.map(n => n.textContent), tiles: out.map(n => n.textContent) };
      });
      expect(over, `${l} ${font}`).toEqual({ page: 0, chart: [], tiles: [] });
      expect((await tiles()).slice(8, 10)).toEqual(l === "en" ? ["Either", "One"] : ["どちらにも", "1つ"]);
    }
  }
});

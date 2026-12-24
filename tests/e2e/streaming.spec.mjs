// The stream segregation page (experiments/streaming/) in real browsers: the two boundaries in panels of their own,
// the ladder of tempo steps up and down, the answers, and what is sent. The sounds themselves are planned in
// logic.js (server/test/streaming.test.mjs); here a stand-in for Web Audio writes down the tones, and the test moves
// the clock, so that a series of 20 s takes no time.   npm run test:e2e
import { test, expect } from "@playwright/test";
import { SEMIS, SERIES, LADDER, stepsOf, noneOf, boundaryOf, highOf, seriesPlan, resultString } from "../../experiments/streaming/logic.js";

const [split, fuse] = SERIES;
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());
const value = (sr, last) => Math.round(boundaryOf(sr, last));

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
  await expect(page.locator("#counts-fuse button")).toHaveCount(1 + stepsOf(fuse).length);
}
const pick = (page, sr, sm) => page.locator(`#fcs-${sr.id} button`).nth(SEMIS.indexOf(sm)).click();
const length = (sr, sm) => Math.ceil(seriesPlan(sr, sm, 0).end * 1000) + 500;
/** Choose a frequency difference, play its series to the end, and press an answer (the last step with the first percept). */
async function measure(page, sr, sm, last) {
  await pick(page, sr, sm);
  await page.locator(`#play-${sr.id}`).click();
  await page.clock.runFor(length(sr, sm));
  await page.locator(`#counts-${sr.id} button`).nth([noneOf(sr), ...stepsOf(sr)].indexOf(last)).click();
}

test("segregation climbs the ladder in panel 2, fusion comes down in panel 3; answers open when the series ends", async ({ page }) => {
  await open(page);
  const heads = page.locator(".step h2");
  expect(await Promise.all([0, 1, 2, 3].map(i => plainText(heads.nth(i))))).toEqual(["1音量の調整", "2分凝の境界の測定", "3融合の境界の測定", "4結果"]);
  for (const [sr, other] of [[split, fuse], [fuse, split]]) {
    const steps = stepsOf(sr), play = page.locator(`#play-${sr.id}`), answers = page.locator(`#counts-${sr.id} button`);
    expect((await answers.allTextContents()).slice(1)).toEqual(steps.map(String));
    await expect(play).toBeDisabled();
    await pick(page, sr, 8);
    await expect(play).toBeEnabled();
    await page.evaluate(() => { window.tones.length = 0; });
    await play.click();
    // While it plays: no other choice, no answer yet
    await expect(page.locator(`#fcs-${other.id} button`).first()).toBeDisabled();
    await expect(answers.nth(1)).toBeDisabled();
    const seen = [];
    for (let ms = 0; ms < length(sr, 8); ms += 500) {
      await page.clock.runFor(500);
      const now = await plainText(page.locator(`#now-${sr.id}`));
      if (now && now !== seen.at(-1)) seen.push(now);
    }
    expect(seen).toEqual(steps.map(k => `${k} 段目（1音あたり ${LADDER[k - 1]} ms）`));
    const tones = await page.evaluate(() => window.tones.map(q => [q.t, q.f]));
    const plan = seriesPlan(sr, 8, 0).tones;
    expect(tones.length).toBe(plan.length);
    expect(new Set(tones.map(q => Math.round(q[1])))).toEqual(new Set([500, Math.round(highOf(8))]));
    tones.forEach((q, i) => expect(Math.abs((q[0] - tones[0][0]) - (plan[i].t - plan[0].t))).toBeLessThan(1e-6));
    // Answer with a change between steps 4 and 5: the same boundary from both sides
    await expect(answers.nth(1)).toBeEnabled();
    await answers.nth(steps.indexOf(sr === split ? 4 : 5) + 1).click();
    await expect(answers.nth(1)).toBeDisabled();
  }
  await expect(page.locator("#send .value")).toHaveText(`split8:${value(split, 4)}, fuse8:${value(fuse, 5)}`);
  expect(value(split, 4)).toBe(value(fuse, 5));
});

test("four differences in each panel: the table, triangles for boundaries out of range, and nothing lost on reload", async ({ page }) => {
  await open(page);
  const ans = { "split:2": split.to, "split:4": split.to - 1, "split:8": 4, "split:12": noneOf(split), "fuse:2": noneOf(fuse), "fuse:4": 7, "fuse:8": 5, "fuse:12": fuse.to };
  for (const sr of SERIES) {
    for (const sm of SEMIS) await measure(page, sr, sm, ans[`${sr.id}:${sm}`]);
    if (sr === split) {
      expect(await plainText(page.locator("#status-split"))).toContain("手順3に進んでください");
      expect(await plainText(page.locator("#todo"))).toBe("未測定：融合の境界（2・4・8・12 半音）");
    }
  }
  expect(await plainText(page.locator("#status-fuse"))).toContain("すべての測定が終わりました");
  await expect(page.locator("#todo")).toBeEmpty();
  await expect(page.locator("#send .value")).toHaveText(resultString(ans));
  const rows = page.locator("#table tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText(`${LADDER[split.to - 1]} ms 未満`);
  await expect(rows.nth(3)).toContainText(`${LADDER[0]} ms 超`);
  await expect(rows.nth(3)).toContainText(`${LADDER[fuse.to - 1]} ms 超`);
  await expect(page.locator("#plot path")).toHaveCount(4 + 1);     // four boundaries out of range, and one in the legend
  // Narrow screens, both languages, also in a wide system font (Linux and Windows have them): nothing sticks out of
  // the page or the chart, and the table fits its box (at 320 px it may scroll inside the box)
  for (const [width, font] of [[375, ""], [375, '"DejaVu Sans", Verdana, sans-serif'], [320, ""]]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(f => { f ? document.documentElement.style.setProperty("--font-body", f) : document.documentElement.style.removeProperty("--font-body"); }, font);
    for (const l of ["en", "ja"]) {
      await page.locator(`[data-lang-btn=${l}]`).click();
      await page.clock.runFor(300);
      const over = await page.evaluate(() => {
        const box = document.querySelector("#plot svg").getBoundingClientRect(), wrap = document.querySelector("#tableBox");
        const cut = [...document.querySelectorAll("#plot text")].filter(n => { const r = n.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1; });
        return { page: document.documentElement.scrollWidth - innerWidth, chart: cut.map(n => n.textContent), table: innerWidth < 375 || wrap.scrollWidth <= wrap.clientWidth };
      });
      expect(over, `${l} ${width} ${font}`).toEqual({ page: 0, chart: [], table: true });
    }
  }
  await page.reload();
  await expect(page.locator("#send .value")).toHaveText(resultString(ans));
  // Clearing asks first
  await page.locator("#clearBtn").click();
  await page.locator("#clearNo").click();
  await expect(rows).toHaveCount(4);
  await page.locator("#clearBtn").click();
  await page.locator("#clearYes").click();
  await expect(rows).toHaveCount(0);
  await expect(page.locator("#fcs-split .done")).toHaveCount(0);
});

test("stopping or leaving the page ends the series without an answer; boundaries saved with other steps are not used", async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem("pc.exp.streaming", JSON.stringify({ bound: { "split:2": 60, "fuse:2": 20 } })); } });
  await open(page);
  await expect(page.locator("#fcs-split .done, #fcs-fuse .done")).toHaveCount(0);
  await pick(page, split, 4);
  await page.locator("#play-split").click();
  await page.clock.runFor(4000);
  await page.locator("#stop-split").click();
  expect(await plainText(page.locator("#status-split"))).toContain("再生を停止しました");
  expect(await page.evaluate(() => window.tones.every(q => q.o.cut))).toBe(true);
  await pick(page, fuse, 4);
  await page.locator("#play-fuse").click();
  await page.clock.runFor(4000);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(await plainText(page.locator("#status-fuse"))).toContain("他の画面に移動したため");
  await page.clock.runFor(30000);
  await expect(page.locator("#now-fuse")).toBeEmpty();
  for (const sr of SERIES) await expect(page.locator(`#counts-${sr.id} button:enabled`)).toHaveCount(0);
  await expect(page.locator("#fcs-split button").first()).toBeEnabled();
});

test("in a class: a part of the measurements can be sent, and the page says what is missing", async ({ page, baseURL }) => {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ days: 1, exp: "streaming", config: { title: "第11回 聴覚心理学", lang: "ja", link: { mode: "none" } } }),
  });
  expect(res.ok()).toBe(true);
  await open(page, `experiments/streaming/?s=${(await res.json()).sid}`);
  const send = page.locator("#send .btn.primary");
  await expect(send).toBeDisabled();
  for (const sm of SEMIS) await measure(page, split, sm, 5);
  await measure(page, fuse, 12, 4);
  expect(await plainText(page.locator("#todo"))).toBe("未測定：融合の境界（2・4・8 半音）");
  await send.click();
  await expect(page.locator("#send [role=status]")).toContainText("送信しました");
});

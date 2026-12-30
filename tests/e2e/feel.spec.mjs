// How the pages feel under the hand (css/feel.css) in real browsers: a press shows at once; what opens and closes can be
// turned round half-way and always ends in the state of the last press; what goes, goes from its place with what was in
// it, and holds nobody up; the bars of the results grow on from where they were; and with 「動きを減らす」 nothing moves.
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { FORM, ROWS } from "../../server/test/fixtures/figure-class.mjs";

const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const post = async (page, baseURL, path, data) => {
  const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
const answer = (page, baseURL, sv, who, answers) => post(page, baseURL, `/sessions/${sv.sid}/submit`, { device: `device-${who}-abcdefgh`, value: JSON.stringify(answers) });
/** A survey on the local server (never the public one), and its results page. */
async function results(page, baseURL, rows = ROWS) {
  const sv = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: "第13回 聴覚心理学", lang: "ja", link: { mode: "none" } }, form: FORM });
  await Promise.all(rows.map((r, i) => answer(page, baseURL, sv, i, r.answers)));
  await page.addInitScript(one => localStorage.setItem("pc.sessions", JSON.stringify([one])), { sid: sv.sid, key: sv.key, exp: "survey", title: "第13回 聴覚心理学", created_at: Date.now(), expires_at: sv.expires_at, n: 0 });
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
  return sv;
}
const PAGES = { title: "ふりかえり", quiz: { on: false }, items: [
  { id: "a", type: "radio", title: "一つ目の質問", vis: "teacher", options: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }] },
  { id: "s", type: "section", title: "次のセクション" },
  { id: "b", type: "radio", title: "二つ目の質問", vis: "teacher", options: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }] }] };
async function survey(page, baseURL) {
  const sv = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: "", lang: "ja", link: { mode: "none" } }, form: PAGES });
  await page.goto(`survey/?s=${sv.sid}`);
  await expect(page.locator(".sva-opt").first()).toBeVisible();
}
/** From now on: what moves, and of what kind it is ("transform .menu"). Fading is not moving. */
const watch = page => page.evaluate(() => {
  if (window.moved) { window.moved.length = 0; return; }
  window.moved = [];
  const still = ["opacity", "display", "overlay", "color", "background-color", "border-color", "visibility"];
  const name = n => (n.getAttribute && n.getAttribute("class") || n.nodeName).split(" ")[0];
  document.addEventListener("transitionrun", e => { if (!still.some(s => e.propertyName.includes(s))) window.moved.push(`${e.propertyName} ${name(e.target)}${e.pseudoElement}`); }, true);
  document.addEventListener("animationstart", e => window.moved.push(`${e.animationName} ${name(e.target)}${e.pseudoElement}`), true);
});
const moved = page => page.evaluate(() => window.moved.slice());
/** Longer than anything here takes; and where only a few pictures a second are drawn (the computers of GitHub), until what moves is at its end. */
const settled = async page => {
  await page.waitForTimeout(420);
  await page.evaluate(async () => {
    const picture = () => new Promise(r => requestAnimationFrame(r)), going = a => a.playState !== "finished" && Number.isFinite(a.effect.getComputedTiming().endTime);
    do { await picture(); await picture(); } while (document.getAnimations().some(going));   // (the looks of a thing are those of the last picture)
  });
};
const looks = locator => locator.evaluate(n => { const c = getComputedStyle(n); return { transform: c.transform, opacity: Number(c.opacity), display: c.display }; });
const scale = async locator => { const m = /^matrix\(([\d.]+)/.exec((await looks(locator)).transform); return m ? Number(m[1]) : 1; };

test("a button gives way as soon as it is pressed, and comes back when it is let go", async ({ page, baseURL }) => {
  await results(page, baseURL, ROWS.slice(0, 2));
  const button = byId(page, "fig-make-q1");
  await button.scrollIntoViewIfNeeded();
  await button.hover();
  expect(await scale(button)).toBe(1);
  await page.mouse.down();
  await expect.poll(() => scale(button)).toBeCloseTo(0.97, 2);
  // Dragging off the button and letting go there presses nothing
  await page.mouse.move(4, 4);
  await page.mouse.up();
  await expect.poll(() => scale(button)).toBe(1);
  await expect(byId(page, "tab-each")).toHaveAttribute("aria-pressed", "true");
});

test("a menu, a sheet and a dialog follow the last press, however fast it comes", async ({ page, baseURL }) => {
  await results(page, baseURL, ROWS.slice(0, 2));
  await byId(page, "fig-make-q1").click();
  const more = byId(page, "fig-more-g1");
  for (const presses of [2, 3]) {                                       // each press comes while the last one is still moving
    for (let i = 0; i < presses; i++) await more.evaluate(b => b.click());
    await expect(page.locator(".menu.open")).toHaveCount(presses % 2);
    await settled(page);
    await expect(page.locator(".menu")).toHaveCount(presses % 2);       // what was closed has left the page
    await page.keyboard.press("Escape");
    await settled(page);
  }

  // The dialogs of the editor are one element each: closed and opened again at once, it keeps what is in it
  await page.goto("survey/edit.html");
  const dialog = page.locator("#dlgBuild"), open = page.locator("#buildBtn");
  await open.click();
  await expect(dialog).toBeVisible();
  await page.evaluate(() => { document.querySelector("#dlgBuild [data-testid=modal-close]").click(); document.querySelector("#buildBtn").click(); });
  await settled(page);
  await expect(dialog).toBeVisible();
  expect(await looks(dialog)).toMatchObject({ transform: "none", opacity: 1 });
  await expect(dialog.locator("button").first()).toBeEnabled();
  expect(await dialog.evaluate(d => d.open && !d.inert && d.querySelectorAll("button").length > 5)).toBe(true);
  await page.keyboard.press("Escape");
  await settled(page);
  await expect(dialog).toBeHidden();
  expect(await dialog.evaluate(d => d.childElementCount)).toBe(0);      // a closed dialog keeps nothing
});

test("a dialog goes from its place with what was in it, and the page behind it takes presses at once", async ({ page }) => {
  await page.goto("survey/edit.html");
  const seen = await page.evaluate(async () => {
    const d = document.querySelector("#dlgBuild"), frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const place = () => [d.offsetLeft, d.offsetTop, d.offsetWidth, d.offsetHeight, getComputedStyle(d).display].join(" ");
    document.querySelector("#buildBtn").click();
    await new Promise(r => setTimeout(r, 450));
    const before = place(), mid = [innerWidth / 2, d.offsetTop + 20], t0 = performance.now();
    const told = new Promise(r => d.addEventListener("close", r, { once: true }));       // Chrome says so with its next picture: the focus goes back then
    d.querySelector("[data-testid=modal-close]").click();
    await new Promise(r => setTimeout(r));
    const going = place(), open = d.open, under = document.elementFromPoint(...mid), opacity = Number(getComputedStyle(d).opacity);
    await frame();
    const later = performance.now() - t0 < 150 ? place() : going;                        // (a slow computer draws the next picture when it is gone)
    await told;
    return { before, going, later, open, reached: d.contains(under), focus: document.activeElement.id, opacity };
  });
  expect(seen.going).toBe(seen.before);
  expect(seen.later).toBe(seen.before);
  expect(seen).toMatchObject({ open: false, reached: false, focus: "buildBtn" });
  expect(seen.opacity).toBeGreaterThan(0);
});

test("the large figure and the QR code come out of the button that was pressed, and go back there", async ({ page, baseURL }) => {
  await results(page, baseURL);
  await byId(page, "fig-make-q3").click();
  await settled(page);                                   // a new figure is drawn once more when it knows its width
  const from = await byId(page, "fig-chart-g1").evaluate(n => { const b = n.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
  await byId(page, "fig-big-g1").evaluate(b => b.click());
  const origin = await page.locator(".sv-fig-large").evaluate(n => getComputedStyle(n).transformOrigin.split(" ").map(parseFloat));
  for (const i of [0, 1]) expect(Math.abs(origin[i] - from[i])).toBeLessThan(2);
  await settled(page);
  expect(await looks(page.locator(".sv-fig-large"))).toMatchObject({ transform: "none", opacity: 1, display: "grid" });
  await page.keyboard.press("Escape");
  await settled(page);
  await expect(page.locator(".sv-fig-large")).toHaveCount(0);

  await page.locator(".ws-views a, .ws-views button").nth(1).click();
  const big = page.locator("#bigBtn");
  await expect(big).toBeVisible();                                                       // (the page 配布・QR is there: before that its button has no place)
  const at = await big.evaluate(n => { const b = n.getBoundingClientRect(); return b.left + b.width / 2; });
  await big.click();
  expect(Math.abs(parseFloat(await page.locator("#overlay").evaluate(n => getComputedStyle(n).transformOrigin)) - at)).toBeLessThan(2);
  await settled(page);
  expect(await looks(page.locator("#overlay"))).toMatchObject({ transform: "none", opacity: 1 });
  await page.locator("#bigClose").click();
  await expect(page.locator("#overlay")).toBeHidden();
});

test("the bars of a question grow on from where they were when an answer arrives", async ({ page, baseURL }) => {
  const sv = await results(page, baseURL, [{ answers: { q1: "o0" } }]);
  const card = page.locator(".sv-q").first(), bars = card.locator(".sv-bar-fill");
  const widths = () => bars.evaluateAll(all => all.map(b => Math.round(100 * b.getBoundingClientRect().width / b.parentElement.getBoundingClientRect().width)));
  await expect.poll(async () => (await widths())[0]).toBe(100);
  // The way is walked through by hand as soon as it begins: how many pictures of it are drawn is up to the computer
  await page.evaluate(() => {
    new MutationObserver(() => {
      const b = document.querySelector(".sv-q .sv-bar-fill"), way = b && b.getAnimations().find(a => a.transitionProperty === "width");
      if (!way || window.seen) return;
      const long = way.effect.getComputedTiming().duration;
      way.pause();
      window.seen = [0, 0.1, 0.25, 0.5, 1].map(p => { way.currentTime = p * long; return 100 * b.getBoundingClientRect().width / b.parentElement.getBoundingClientRect().width; });
      way.currentTime = 0;
      way.play();
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  });
  await answer(page, baseURL, sv, 5, { q1: "o1" });
  await expect.poll(async () => (await widths()).slice(0, 2), { timeout: 12_000 }).toEqual([50, 50]);
  const seen = await page.evaluate(() => window.seen);
  expect(seen[0]).toBeCloseTo(100, 0);                                                   // from where it was, not from nothing
  expect(seen.slice(1, -1).every(w => w > 50 && w < 100)).toBe(true);                    // on the way
  expect(seen.every((w, i) => !i || w < seen[i - 1])).toBe(true);                        // and never back
  expect(seen.at(-1)).toBeCloseTo(50, 0);
});

test("the next section of a survey comes from the right, the one before from the left", async ({ page, baseURL }) => {
  await survey(page, baseURL);
  await watch(page);
  const turns = async () => (await moved(page)).filter(m => m.startsWith("page-"));
  await page.locator(".sva-next").click();
  await expect(page.locator(".sva-page")).toHaveClass(/\bnext\b/);
  await expect(page.getByText("二つ目の質問")).toBeVisible();
  await expect.poll(turns).toEqual(["page-next sva-page"]);                              // (what starts is told with the next picture: only then back)
  await page.locator(".sva-nav .btn:not(.primary)").first().click();
  await expect(page.locator(".sva-page")).toHaveClass(/\bback\b/);
  await expect(page.getByText("一つ目の質問")).toBeVisible();
  await expect.poll(turns).toEqual(["page-next sva-page", "page-back sva-page"]);
  await settled(page);
  expect(await turns()).toHaveLength(2);                                                 // each page came once
  // An answer draws the page again where it is: nothing slides
  await watch(page);
  await page.locator(".sva-opt").first().click();
  await settled(page);
  expect(await turns()).toEqual([]);
});

test.describe("with 「動きを減らす」", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("nothing moves on the teacher's pages; what is pressed pales instead", async ({ page, baseURL }) => {
    const sv = await results(page, baseURL, [{ answers: { q1: "o0", q3: 2 } }]);
    await watch(page);
    await byId(page, "tab-figs").click();
    await byId(page, "fig-ideas").locator("summary").click();
    await byId(page, "tab-each").click();
    await byId(page, "fig-make-q3").click();
    await byId(page, "fig-part-look").locator("summary").click();
    await byId(page, "fig-more-g1").click();
    await page.keyboard.press("Escape");
    await byId(page, "fig-big-g1").click();
    await settled(page);
    await page.keyboard.press("Escape");
    await byId(page, "tab-each").click();
    await answer(page, baseURL, sv, 5, { q1: "o1" });
    await expect.poll(() => page.locator(".sv-q .sv-bar-fill").first().evaluate(b => b.style.width), { timeout: 12_000 }).toBe("50%");
    const button = byId(page, "fig-make-q1");
    await button.scrollIntoViewIfNeeded();
    await button.hover();
    await page.mouse.down();
    await expect.poll(async () => (await looks(button)).opacity).toBeCloseTo(0.7, 2);
    expect(await scale(button)).toBe(1);
    await page.mouse.up();
    await settled(page);
    expect(await moved(page)).toEqual([]);

    await page.goto("survey/edit.html");
    await watch(page);
    await page.locator("#openBtn").click();
    await page.locator("#openBtn").click();
    await page.locator("#buildBtn").click();
    await settled(page);
    await page.keyboard.press("Escape");
    await settled(page);
    await expect(page.locator("#dlgBuild")).toBeHidden();
    // (Safari shows a dialog that goes as a picture of it: that one fades too, by an animation without a movement)
    expect((await moved(page)).filter(m => !m.startsWith("dialog-out"))).toEqual([]);
  });

  test("nothing moves on the students' page, and a chosen answer shows at once", async ({ page, baseURL }) => {
    await survey(page, baseURL);
    await watch(page);
    const first = page.locator(".sva-opt").first();
    await first.click();
    await expect(first.locator("input")).toBeChecked();
    expect(await first.locator("input").evaluate(n => { const c = getComputedStyle(n, "::before"); return [c.scale === "none" ? "1" : c.scale, c.visibility]; })).toEqual(["1", "visible"]);
    await page.locator(".sva-next").click();
    await expect(page.getByText("二つ目の質問")).toBeVisible();
    await page.locator(".sva-nav .btn:not(.primary)").first().click();
    await settled(page);
    expect(await moved(page)).toEqual([]);
  });
});

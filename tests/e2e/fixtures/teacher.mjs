// For the tests of the teacher code (教員コード): several devices of one teacher, each a browser of its own. They share
// nothing but the local server (never the public one). Codes and keys are not printed.
import { test as base, expect, devices } from "@playwright/test";

export { expect };
export const IPHONE = devices["iPhone 13"];
export const id = (page, name) => page.locator(`[data-testid="${name}"]`);
export const menu = (page, name) => page.locator(`.menu.open [data-testid="${name}"]`);
export const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/\s+/g, " ").trim();
export const text = locator => locator.evaluate(n => n.textContent).then(plain);
/** The words that a person reads there (without the marks for the line breaks). */
export const says = (locator, words) => expect.poll(() => text(locator).catch(() => ""), { message: "says: " + words }).toContain(words);
export const wide = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

export const test = base.extend({
  /** device(options) → a page in a browser of its own. .sent: every request that left it, { url, from, body }. */
  device: async ({ browser }, use) => {
    const all = [];
    await use(async (options = {}) => {
      const context = await browser.newContext(options), page = await context.newPage();
      all.push(context);
      page.sent = [];
      context.on("request", r => page.sent.push({ url: r.url(), from: r.headers().referer || "", body: r.postData() || "" }));
      return page;
    });
    for (const c of all) await c.close();
  },
});

// ---------------------------------------------------------------- what a teacher has

export const FORM = (title, ...more) => ({ v: 1, title, desc: "", quiz: { on: false, show: "teacher" }, items: [{ id: "q1", type: "short", title: "今日の感想を書いてください。", required: false, vis: "teacher" }, ...more] });
export const library = (...titles) => ({ v: 2, current: "s", subjects: [{ id: "s", name: "聴覚心理学", created_at: 1 }],
  surveys: titles.map((title, i) => ({ id: "f" + i, subject: "s", title, saved_at: 1_700_000_000_000 - i, form: FORM(title) })) });
/** What a browser has before any of the pages opens: { "pc.sessions": […], … }. The list is open after it. */
export async function has(page, data) {
  await page.goto("./");
  await page.evaluate(d => { for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v)); }, data);
  await page.reload();
}
/** What is stored there now. */
export const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || "null"), key);

const post = async (page, path, data) => {
  const res = await page.request.post(new URL(path, page.url()).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
/** A handout on the local server. (Once the page is open somewhere on it) */
export const handOut = (page, body) => post(page, "/v1/sessions", { days: 30, ...body });
export const answer = (page, sid, device, value) => post(page, `/v1/sessions/${sid}/submit`, { device, value });
export const mine = (r, title, more = {}) => ({ sid: r.sid, key: r.key, exp: r.exp, title, created_at: Date.now(), expires_at: r.expires_at, n: 0, ...more });

// ---------------------------------------------------------------- the teacher code

/** A code for what this browser has, and the teacher has kept it. → the code */
export async function issue(page) {
  await page.goto("teacher.html");
  await id(page, "tc-issue").click();
  const code = await id(page, "tc-code").inputValue();
  await id(page, "tc-noted").check();
  await id(page, "tc-go").click();
  await expect(id(page, "tc-counts")).toBeVisible();
  return code;
}
/** The code on another device, as from its QR code. how: "own" | "shared". Its list is open after that. */
export async function useCode(page, code, how = "own") {
  await page.goto("teacher.html#code=" + code.replace(/-/g, ""));
  await id(page, "tc-" + how).check();
  await id(page, "tc-open").click();
  await page.waitForURL(/\/#my$/);
}
/** What an open page does by itself after a while (js/sync-runner.js), at once. → is all the same here and there? */
export const sync = page => page.evaluate(() => import("/js/sync-page.js").then(m => m.syncNow()));
/** Everything that was changed on this page has been sent, by itself. */
export const sent = page => expect.poll(() => page.evaluate(() => import("/js/sync-page.js").then(m => { const s = m.state(); return s.sent && !s.busy && !s.error; })), { timeout: 10_000 }).toBe(true);
/** The teacher turns to something else, and comes back to this page after some minutes. */
export async function comeBack(page) {
  const turn = hidden => page.evaluate(h => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
  await turn(true);
  await expect.poll(() => page.evaluate(() => import("/js/sync-page.js").then(m => m.state().busy))).toBe(false);
  await page.evaluate(() => { const s = sessionStorage.getItem("pc.teacher.shared") ? sessionStorage : localStorage, b = JSON.parse(s.getItem("pc.teacher.base")); b.at -= 300_000; s.setItem("pc.teacher.base", JSON.stringify(b)); });
  await turn(false);
}

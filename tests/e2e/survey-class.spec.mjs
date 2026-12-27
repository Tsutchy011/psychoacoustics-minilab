// The student page after sending (survey/answer.js classCard, quizCard) in real browsers: what the class results card
// says while nothing is shared yet (one calm line, no list of the questions still waiting, nothing about how the
// results travel), and once some are shared (their charts, and one line for the rest). The survey is made on the local
// server and answered there; the class results the page asks for (/view) are given by the test, made with the
// teacher page's own code (js/survey/aggregate.js studentView).
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { cleanForm } from "../../js/survey/form.js";
import { aggregate, studentView } from "../../js/survey/aggregate.js";

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const REFLECTION = {
  title: "授業のふりかえり", quiz: { on: false },
  items: [
    { id: "q1", type: "radio", title: "今日の内容は理解できましたか。", vis: "after", options: opt("よくわかった", "わからなかった") },
    { id: "q2", type: "radio", title: "次回も同じ形式がよいですか。", vis: "live", options: opt("はい", "いいえ") },
    { id: "q3", type: "radio", title: "教材の量はどうでしたか。", vis: "after", options: opt("多い", "ちょうどよい", "少ない") },
    { id: "q4", type: "paragraph", title: "質問があれば書いてください。", vis: "teacher" },
  ],
};
const QUIZ = {
  title: "小テスト", quiz: { on: true, show: "teacher" },
  items: [{ id: "k1", type: "radio", title: "1 kHz の純音の周期は？", vis: "teacher", options: opt("1 ms", "10 ms"), key: { points: 1, answer: "o0" } }],
};

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());

/** A survey on the local server (never the public one): its code. */
async function makeSession(page, baseURL, form) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ exp: "survey", days: 1, config: { title: "", lang: "ja", link: { mode: "none" } }, form }),
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).sid;
}

/** The class results the page will get when it asks: changed by the test as it goes. */
async function serveView(page) {
  const state = { view: { ok: true, same: true, pub_at: 0, open: true } };
  await page.route(/\/v1\/sessions\/[^/]+\/view/, route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(state.view) }));
  return state;
}

/** Answer every question (the first option, a line of text) and send. */
async function answerAndSend(page, sid) {
  await page.goto(`survey/?s=${sid}`);
  await expect(page.locator(".sva-q").first()).toBeVisible();
  for (const q of await page.locator(".sva-q").all()) {
    const choice = q.locator("label").filter({ has: page.locator("input[type=radio]") }).first();
    if (await choice.count()) await choice.click();
    else await q.locator("textarea").fill("とくにありません");
  }
  await page.locator(".sva-next").click();
  await expect(page.locator(".sva-class")).toBeVisible();
}

test("class results: one calm line until something is shared, then the shared charts and one line for the rest", async ({ page, baseURL }) => {
  const sid = await makeSession(page, baseURL, REFLECTION);
  const served = await serveView(page);
  await answerAndSend(page, sid);

  const card = page.locator(".sva-class");
  await expect(card.locator("[data-testid=class-wait]")).toBeVisible();
  // A question shown at once ("live") is among those waiting: its results are on their way.
  expect(await plainText(card.locator("[data-testid=class-wait]"))).toBe("クラスの集計を読み込んでいます。しばらくすると自動で表示されます。");
  await expect(card.locator(".sva-res")).toHaveCount(0);
  const text = await plainText(card);
  expect(text).not.toContain("集計画面を開いている間");      // how results travel is the teacher's to know
  expect(text).not.toContain("教員が公開すると表示されます");  // no line per question still waiting

  // The teacher's page shares the question shown at once: its chart comes, the other two are one line.
  const form = cleanForm(REFLECTION);
  const agg = aggregate(form, [{ answers: { q1: "o0", q2: "o0", q3: "o1" } }]);
  served.view = { ok: true, pub_at: Date.now(), open: true, pub: studentView(form, agg, { opened: {} }) };
  await expect(card.locator(".sva-res")).toHaveCount(1, { timeout: 15_000 });
  await expect(card.locator(".sva-res")).toHaveAttribute("data-qid", "q2");
  expect(await plainText(card.locator("[data-testid=class-more]"))).toBe("ほか 2問の集計は、共有待ちです。");
  await expect(card.locator("[data-testid=class-wait]")).toHaveCount(0);
});

test("the bars of one question start and end on the same lines, however long the labels and numbers are", async ({ page, baseURL }) => {
  const sid = await makeSession(page, baseURL, REFLECTION);
  const served = await serveView(page);
  await answerAndSend(page, sid);
  const form = cleanForm(REFLECTION);
  const answers = [...Array.from({ length: 12 }, () => ({ answers: { q3: "o0" } })), { answers: { q3: "o1" } }];
  served.view = { ok: true, pub_at: Date.now(), open: true, pub: studentView(form, aggregate(form, answers), { opened: { q3: true } }) };
  const chart = page.locator(".sva-class .sva-res[data-qid=q3]");
  await expect(chart).toBeVisible({ timeout: 15_000 });
  await expect(chart.locator(".sv-bar-val").first()).toHaveText("12人 · 92%");

  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const boxes = await chart.locator(".sv-bar-track").evaluateAll(list => list.map(n => { const b = n.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)].join("–"); }));
    expect(boxes).toHaveLength(3);
    expect(new Set(boxes).size, `${width} px: ${boxes.join(", ")}`).toBe(1);
  }
  // … and an option nobody chose has no bar at all
  await expect(chart.locator(".sv-bar-fill")).toHaveCount(2);
});

test("frequent words that the teacher shares: the more people wrote a word, the larger it is, with their number", async ({ page, baseURL }) => {
  const FORM = { title: "音当て", items: [{ id: "w1", type: "paragraph", title: "何の音だと思いますか。", vis: "live" }] };
  const sid = await makeSession(page, baseURL, FORM), served = await serveView(page);
  await answerAndSend(page, sid);
  const form = cleanForm(FORM), agg = aggregate(form, Array.from({ length: 9 }, () => ({ answers: { w1: "水" } })));
  served.view = { ok: true, pub_at: Date.now(), open: true, pub: studentView(form, agg, { opened: {}, shown: { w1: { words: [{ w: "水", n: 8 }, { w: "注ぐ", n: 4 }, { w: "川", n: 2 }] } } }) };
  const words = page.locator(".sva-class .sv-word");
  await expect(words).toHaveCount(3, { timeout: 15_000 });
  const list = await words.evaluateAll(all => all.map(n => [n.textContent, parseFloat(getComputedStyle(n).fontSize)]));
  expect(list.map(x => x[0])).toEqual(["水8", "注ぐ4", "川2"]);
  expect(list[0][1]).toBeGreaterThan(list[1][1] * 1.2);
  expect(list[1][1]).toBeGreaterThan(list[2][1]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("a quiz before its answers are released: the same calm wording for the score and the class average", async ({ page, baseURL }) => {
  const sid = await makeSession(page, baseURL, QUIZ);
  await serveView(page);
  await answerAndSend(page, sid);
  expect(await plainText(page.locator(".sva-quiz .hint"))).toBe("正解と得点は、授業で共有されるとここに自動で表示されます。");
  expect(await plainText(page.locator(".sva-class [data-testid=class-wait]"))).toBe("クラスの平均点は、授業で共有されるとここに自動で表示されます。");
});

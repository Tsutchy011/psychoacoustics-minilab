// Answers that reach the teacher while they are given (survey/live.js), in real browsers: question by question on the
// students' page (survey/answer.js), without the button at the end, which says that they are whole. When they are sent,
// to the second: server/test/survey-live.test.mjs, with a clock of its own.   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());
const byId = (page, id) => page.locator(`[data-testid=${id}]`);

const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const FORM = {
  title: "第13回 ふりかえり", quiz: { on: false },
  items: [
    { id: "q1", type: "radio", title: "内容は理解できましたか。", required: true, vis: "teacher", options: opt("よくわかった", "少しわかった", "わからなかった") },
    { id: "q2", type: "checkbox", title: "聞こえた音をすべて選んでください。", vis: "teacher", options: opt("足音", "時計", "雨"), other: true },
    { id: "q3", type: "short", title: "今日の言葉を1つ書いてください。", required: true, vis: "teacher" },
    { id: "s2", type: "section", title: "感想" },
    { id: "q4", type: "paragraph", title: "質問があれば書いてください。", vis: "teacher" },
    { id: "q5", type: "short", title: "聞こえた回数", vis: "teacher", valid: { kind: "number", min: 0 } },
  ],
};

/** A survey on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, form = FORM) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ exp: "survey", days: 1, config: { title: "第13回", lang: "ja", link: { mode: "none" } }, form }),
  });
  expect(res.ok()).toBe(true);
  return res.json();
}
const post = (page, baseURL, path, data) => page.request.post(new URL(path, baseURL).href, { headers: { "Content-Type": "text/plain" }, data: JSON.stringify(data) });
/** What the teacher's page would get: the answers of each student, with the mark of those that are not whole apart. */
async function atTeacher(page, baseURL, sv) {
  const res = await post(page, baseURL, `v1/sessions/${sv.sid}/results`, { key: sv.key, since: 0 });
  return (await res.json()).items.map(i => { const { ">": mark, ...answers } = JSON.parse(i.value); return { mark: mark || "", answers }; });
}
/** The answers sent from this page, in order. */
function watchSent(page) {
  const sent = [];
  page.on("request", r => { if (/\/submit$/.test(r.url())) sent.push(JSON.parse(JSON.parse(r.postData()).value)); });
  return sent;
}
const q = (page, id) => page.locator(`.sva-q[data-qid="${id}"]`);
const choose = (page, id, i) => q(page, id).locator("label").nth(i).click();
/** Choices one right after the other. A click each can take longer than the pause that the page waits for, when the computer is busy. */
const chooseInARow = (page, ...list) => page.evaluate(all => {
  for (const [id, i] of all) document.querySelectorAll(`.sva-q[data-qid="${id}"] label`)[i].click();
}, list);
const next = page => page.locator(".sva-next");
const state = page => byId(page, "live-state");
const says = (page, s) => expect.poll(() => plainText(state(page))).toBe(s);
/** Everything the state line says from now on, also what is gone before a test can look: saidSince(page) → […] */
const watchState = page => state(page).evaluate(n => {
  const said = window.__said = [];
  new MutationObserver(() => { const s = n.textContent.replace(/[\u200b\u2060]/g, "").trim(); if (s && s !== said.at(-1)) said.push(s); })
    .observe(n, { childList: true, characterData: true, subtree: true });
});
const saidSince = page => page.evaluate(() => window.__said);

test("question by question: the teacher has each answer within seconds, and the button says when they are whole", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), sent = watchSent(page);
  await page.goto(`survey/?s=${sv.sid}`);
  await expect(q(page, "q1")).toBeVisible();
  await expect(state(page)).toBeHidden();                                       // nothing to say yet
  const banner = await plainText(page.locator("#classBanner"));
  expect(banner).toBe("「第13回」のアンケートです。1問答えるたびに、教員の集計画面へ反映されます。最後に［回答を送信（完了）］を押してください（氏名は送信されません）。");
  expect(await plainText(page.locator("footer.site p").first())).toContain("1問答えるたびに教員の集計画面へ送信されます");
  await expect(byId(page, "live-note")).toHaveCount(0);                        // said once

  // The first answer goes by itself; what is required and still empty is no problem
  await watchState(page);
  await choose(page, "q1", 1);
  await says(page, "回答を自動反映済み");
  expect(await saidSince(page)).toEqual(["反映中…", "回答を自動反映済み"]);
  expect(await atTeacher(page, baseURL, sv)).toEqual([{ mark: "~1", answers: { q1: "o1" } }]);

  // Several answers in a row are one request, not one each
  await chooseInARow(page, ["q1", 0], ["q2", 0], ["q2", 2]);
  await expect.poll(() => atTeacher(page, baseURL, sv)).toEqual([{ mark: "~2", answers: { q1: "o0", q2: ["o0", "o2"] } }]);
  expect(sent.length).toBe(2);

  // Text goes when the box is left, not while it is written
  await q(page, "q3").locator("input").pressSequentially("ミッシング", { delay: 20 });
  await says(page, "入力中…");
  await page.waitForTimeout(1800);
  expect(sent.length).toBe(2);
  await q(page, "q3").locator("input").blur();
  await expect.poll(() => atTeacher(page, baseURL, sv)).toEqual([{ mark: "~3", answers: { q1: "o0", q2: ["o0", "o2"], q3: "ミッシング" } }]);
  await says(page, "回答を自動反映済み");

  // The next page: words where a number belongs are left out, and only those
  await next(page).click();
  await q(page, "q5").locator("input").fill("3回くらい");
  await q(page, "q4").locator("textarea").fill("とくにありません");
  await q(page, "q4").locator("textarea").blur();
  await expect.poll(() => atTeacher(page, baseURL, sv).then(a => a[0].answers.q4)).toBe("とくにありません");
  expect("q5" in (await atTeacher(page, baseURL, sv))[0].answers).toBe(false);
  expect(await plainText(next(page))).toBe("回答を送信（完了）");
  await next(page).click();
  await expect(q(page, "q5").locator(".sva-err")).toBeVisible();                // whole answers are checked as always
  await q(page, "q5").locator("input").fill("3");
  await next(page).click();
  await expect(page.locator(".sva-done")).toBeVisible();
  const whole = { q1: "o0", q2: ["o0", "o2"], q3: "ミッシング", q4: "とくにありません", q5: "3" };
  expect(await atTeacher(page, baseURL, sv)).toEqual([{ mark: "", answers: whole }]);

  // Changed after sending: nothing goes until the button is pressed again
  const n = sent.length;
  await page.locator(".sva-done button").first().click();
  await expect(state(page)).toHaveCount(0);
  expect(await plainText(page.locator("#classBanner"))).toContain("修正後に［回答を再送信］を押してください");
  await choose(page, "q1", 2);
  await page.waitForTimeout(1800);
  expect(sent.length).toBe(n);
  expect((await atTeacher(page, baseURL, sv))[0]).toEqual({ mark: "", answers: whole });
});

test("次へ sends at once; a reload goes on where it was, and sends nothing twice", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), sent = watchSent(page);
  await page.goto(`survey/?s=${sv.sid}`);
  await q(page, "q3").locator("input").fill("倍音");
  await choose(page, "q1", 0);
  const [r] = await Promise.all([page.waitForRequest(/\/submit$/, { timeout: 900 }), next(page).click()]);       // not after a pause
  expect(JSON.parse(JSON.parse(r.postData()).value)).toMatchObject({ q1: "o0", q3: "倍音" });
  await says(page, "回答を自動反映済み");
  await page.waitForTimeout(500);
  const n = sent.length;
  await page.reload();
  await says(page, "回答を自動反映済み");
  await expect(q(page, "q4")).toBeVisible();
  await page.waitForTimeout(1600);
  expect(sent.length).toBe(n);
  // On from the same number
  await q(page, "q5").locator("input").fill("4");
  await q(page, "q5").locator("input").blur();
  await expect.poll(() => atTeacher(page, baseURL, sv)).toEqual([{ mark: `~${n + 1}`, answers: { q1: "o0", q3: "倍音", q5: "4" } }]);
});

test("leaving the page: the last answers go, a text that was still being written too", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await page.goto(`survey/?s=${sv.sid}`);
  await choose(page, "q1", 2);
  await q(page, "q3").locator("input").pressSequentially("書きかけ");
  await page.goto("privacy.html");
  await expect.poll(() => atTeacher(page, baseURL, sv).then(a => a.map(x => x.answers))).toEqual([{ q1: "o2", q3: "書きかけ" }]);
});

test("no connection: the page says so, and the newest answers go when it is back; a closed survey says so", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), sent = watchSent(page);
  await page.goto(`survey/?s=${sv.sid}`);
  await page.route("**/submit", r => r.abort());
  await choose(page, "q1", 0);
  await says(page, "通信が途切れています。回復後に自動で反映されます");
  await choose(page, "q1", 1);
  await choose(page, "q2", 1);
  await page.unroute("**/submit");
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await says(page, "回答を自動反映済み");
  expect((await atTeacher(page, baseURL, sv)).map(x => x.answers)).toEqual([{ q1: "o1", q2: ["o1"] }]);
  expect(sent.at(-1)).toMatchObject({ q1: "o1", q2: ["o1"] });

  await post(page, baseURL, `v1/sessions/${sv.sid}/update`, { key: sv.key, open: false });
  await choose(page, "q1", 2);
  await says(page, "回答受付は終了しました");
  expect((await atTeacher(page, baseURL, sv)).map(x => x.answers)).toEqual([{ q1: "o1", q2: ["o1"] }]);
  await page.reload();
  expect(await plainText(page.locator(".sva-msg"))).toContain("受付終了までの回答は、教員の集計画面に反映されています。");
});

test("the whole answers that did not arrive: changed afterwards, they are answers so far again", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { ...FORM, items: FORM.items.slice(0, 1) });
  await page.goto(`survey/?s=${sv.sid}`);
  await choose(page, "q1", 0);
  await says(page, "回答を自動反映済み");
  await page.clock.install();
  await page.route("**/submit", r => r.abort());
  await next(page).click();
  const status = page.locator(".sva-status");
  await expect.poll(async () => { await page.clock.runFor(6000); return plainText(status); }).toContain("まだ送信できていません");
  await expect(state(page)).toBeHidden();                                       // the button's own news stands there
  await page.unroute("**/submit");
  await choose(page, "q1", 1);
  await expect(status).toBeEmpty();
  await expect(state(page)).toBeVisible();
  await expect.poll(async () => { await page.clock.runFor(1000); return atTeacher(page, baseURL, sv).then(a => a.map(x => [x.mark !== "", x.answers])); }).toEqual([[true, { q1: "o1" }]]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("pc.pending") || "[]").length)).toBe(0);
  await next(page).click();
  await expect(page.locator(".sva-done")).toBeVisible();
  expect(await atTeacher(page, baseURL, sv)).toEqual([{ mark: "", answers: { q1: "o1" } }]);
});

test("a waiting page: the answers are with the teacher, who sees who waits and no longer waits", async ({ page, baseURL }) => {
  const items = FORM.items.map(it => (it.id === "s2" ? { ...it, wait: true } : it));
  const sv = await handOut(page, baseURL, { ...FORM, items });
  await page.goto(`survey/?s=${sv.sid}`);
  await choose(page, "q1", 0);
  await q(page, "q3").locator("input").fill("倍音");
  expect(await plainText(next(page))).toBe("次へ");
  await next(page).click();
  await expect(byId(page, "survey-wait")).toBeVisible();
  await expect.poll(() => plainText(byId(page, "wait-part"))).toBe("✓ ここまでの回答を送信しました。");
  expect((await atTeacher(page, baseURL, sv))[0]).toMatchObject({ mark: expect.stringMatching(/^s2~\d+$/), answers: { q1: "o0", q3: "倍音" } });
  await post(page, baseURL, `v1/sessions/${sv.sid}/publish`, { key: sv.key, opened: { s2: 1 } });
  await byId(page, "wait-check").click();
  await expect(q(page, "q4")).toBeVisible();
  await expect.poll(() => atTeacher(page, baseURL, sv).then(a => a[0].mark)).toMatch(/^~\d+$/);
});

test("a quiz, and a survey set to be sent all at once: nothing goes before the button", async ({ page, baseURL }) => {
  const quiz = { title: "小テスト", quiz: { on: true, show: "submit" }, items: [{ ...FORM.items[0], key: { points: 1, answer: "o0" } }] };
  const end = { ...FORM, send: "end", items: FORM.items.slice(0, 1) };
  const sent = watchSent(page);
  for (const form of [quiz, end]) {
    const sv = await handOut(page, baseURL, form), n = sent.length;
    await page.goto(`survey/?s=${sv.sid}`);
    await choose(page, "q1", 0);
    await expect(state(page)).toHaveCount(0);
    expect(await plainText(page.locator("#classBanner"))).toContain("回答後に［回答を送信］を押してください");
    expect(await plainText(page.locator("footer.site p").first())).toContain("［回答を送信］を押したときのみ");
    expect(await plainText(next(page))).toBe("回答を送信");
    await page.waitForTimeout(1600);
    expect(sent.length).toBe(n);
    expect(await atTeacher(page, baseURL, sv)).toEqual([]);
    await next(page).click();
    if (form.quiz.on) await page.locator(".sva-confirm button.primary").click();
    await expect(page.locator(".sva-done")).toBeVisible();
    expect(await atTeacher(page, baseURL, sv)).toEqual([{ mark: "", answers: { q1: "o0" } }]);
  }
});

/** The results page in the teacher's browser, which lists what it handed out. */
async function openResults(page, sv) {
  await page.goto("privacy.html");
  await page.evaluate(x => localStorage.setItem("pc.sessions", JSON.stringify([x])),
    { sid: sv.sid, key: sv.key, exp: "survey", title: "第13回", created_at: Date.now(), expires_at: sv.expires_at, n: 0 });
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(byId(page, "sync-mark")).toBeVisible();
}
const card = (page, id) => page.locator(`.sv-q[aria-labelledby="svq-${id}"]`);
/** The numbers beside the bars of a question: how many chose each option. */
const counted = (page, id) => card(page, id).locator(".sv-bar-val").evaluateAll(all => all.map(n => parseInt(n.textContent, 10)));
const parts = page => plainText(byId(page, "count-part"));

test("the teacher's page fills in while a student answers on another device, and says who has finished", async ({ page, browser, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openResults(page, sv);
  expect(await plainText(page.locator("#lastAt"))).toBe("まだ回答はありません。学生が1問答えるごとに、ここに反映されます。");
  await expect(byId(page, "count-part")).toBeHidden();
  await expect(byId(page, "survey-csv")).toBeDisabled();

  const phone = await browser.newContext({ baseURL }), student = await phone.newPage();
  await student.goto(`survey/?s=${sv.sid}`);
  await choose(student, "q1", 1);
  await expect.poll(() => parts(page), { timeout: 12000 }).toBe("完了 0名・回答中 1名");
  expect(await counted(page, "q1")).toEqual([0, 1, 0]);
  // Another question, on the same page of the survey and without 次へ
  await choose(student, "q2", 2);
  await expect.poll(() => counted(page, "q2"), { timeout: 12000 }).toEqual([0, 0, 1, 0]);
  await byId(student, "live-state").waitFor();
  await q(student, "q3").locator("input").fill("倍音");
  await next(student).click();
  await next(student).click();
  await expect(student.locator(".sva-done")).toBeVisible();
  await expect.poll(() => parts(page), { timeout: 12000 }).toBe("完了 1名・回答中 0名");
  await expect(byId(page, "results-counted")).toBeHidden();                     // nobody to leave out
  await phone.close();
});

test("all answers so far, or only those of students who finished: the figures, the list and the file", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  const people = [
    { q1: "o0", q3: "倍音" }, { q1: "o0", q3: "うなり" }, { q1: "o2", q3: "倍音" },           // finished
    { ">": "~3", q1: "o1" }, { ">": "~1", q1: "o1", q2: ["o0"] },                           // still answering
  ];
  for (const [i, a] of people.entries()) {
    const res = await post(page, baseURL, `v1/sessions/${sv.sid}/submit`, { device: `device-${i}-abcdefgh`, value: JSON.stringify(a) });
    expect(res.ok()).toBe(true);
  }
  await openResults(page, sv);
  await expect.poll(() => parts(page)).toBe("完了 3名・回答中 2名");
  expect(await counted(page, "q1")).toEqual([2, 2, 1]);
  const pick = byId(page, "results-counted");
  await pick.locator("[data-whole=true]").click();
  expect(await counted(page, "q1")).toEqual([2, 0, 1]);
  expect(await plainText(pick)).toContain("回答を終えていない2名を除いて集計しています。");
  expect(await parts(page)).toBe("完了 3名・回答中 2名");
  await page.reload();                                                          // stays as it was chosen
  await expect(pick.locator("[data-whole=true]")).toHaveAttribute("aria-pressed", "true");
  expect(await counted(page, "q1")).toEqual([2, 0, 1]);
  await pick.locator("[data-whole=false]").click();
  expect(await counted(page, "q1")).toEqual([2, 2, 1]);

  // Every answer is in the file, with its state
  const [file] = await Promise.all([page.waitForEvent("download"), byId(page, "survey-csv").click()]);
  const lines = readFileSync(await file.path(), "utf8").trim().split("\r\n");
  const head = lines.findIndex(l => l.startsWith("番号"));
  expect(lines[head].split(",").at(-1)).toBe("回答の状態");
  expect(lines.slice(head + 1).map(l => l.split(",").at(-1)).sort()).toEqual(["回答中", "回答中", "完了", "完了", "完了"]);

  // Closed: who did not finish will not finish
  await page.locator("#peopleBox summary").first().click();
  await expect(page.locator("#peopleBox")).toContainText("回答中");
  await post(page, baseURL, `v1/sessions/${sv.sid}/update`, { key: sv.key, open: false });
  await expect.poll(() => parts(page), { timeout: 12000 }).toBe("完了 3名・途中まで 2名");
  await expect(byId(page, "sync-mark")).toBeHidden();
  await expect(page.locator("#peopleBox")).toContainText("途中まで");
});

test("回答の届き方 in the editor: question by question unless the teacher says otherwise; a quiz is always sent whole", async ({ page }) => {
  await page.addInitScript(form => { if (!localStorage.getItem("pc.survey.draft")) localStorage.setItem("pc.survey.draft", JSON.stringify({ form, at: Date.now() })); }, { v: 1, ...FORM });
  await page.goto("survey/edit.html");
  await byId(page, "tab-settings").click();
  await expect(byId(page, "send-each")).toBeChecked();
  expect(await plainText(byId(page, "sum-send"))).toContain("1問ごとに届く");
  await byId(page, "send-end").check();
  expect(await plainText(byId(page, "sum-send"))).toContain("まとめて届く");
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem("pc.survey.draft")).form.send);
  await expect.poll(kept).toBe("end");
  await page.reload();
  await byId(page, "tab-settings").click();
  await expect(byId(page, "send-end")).toBeChecked();
  // A quiz: no choice, and it says why. The choice made is there again when marking is switched off.
  await byId(page, "quiz-on").check();
  await expect(byId(page, "send-ways")).toBeHidden();
  await expect(page.locator("#sendQuiz")).toBeVisible();
  expect(await plainText(byId(page, "sum-send"))).toContain("まとめて届く");
  await byId(page, "quiz-on").uncheck();
  await expect(byId(page, "send-end")).toBeChecked();
  await byId(page, "send-each").check();
  await expect.poll(kept).toBe(undefined);
});

test("the preview says how it goes, and sends nothing", async ({ page }) => {
  const asked = [];
  page.on("request", r => { if (/\/v1\//.test(r.url())) asked.push(r.url()); });
  await page.addInitScript(form => localStorage.setItem("pc.survey.preview", JSON.stringify(form)), { v: 1, ...FORM });
  await page.goto("survey/?preview=1");
  expect(await plainText(byId(page, "live-note"))).toContain("1問答えるたびに、教員の集計画面へ反映されます。");
  await choose(page, "q1", 0);
  await says(page, "回答を自動反映済み（プレビュー）");
  expect(asked).toEqual([]);
});

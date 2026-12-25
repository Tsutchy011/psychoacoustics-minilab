// 過去のアンケートから質問を取り込む in the survey editor: from surveys saved or handed out in this browser, and from a
// file. What comes along with the chosen questions: server/test/past.test.mjs
import { test, expect } from "@playwright/test";

const id = (page, name) => page.locator(`[data-testid=${name}]`);
const draft = page => page.evaluate(async () => (await window.psychoacousticsSurvey.getDraft()).form);
const titles = async page => (await draft(page)).items.map(it => it.title);
const HEARING = {
  title: "聴力の復習", quiz: { on: true, show: "submit" }, items: [
    { id: "a", type: "radio", title: "聞こえましたか", options: [{ id: "x", label: "はい" }, { id: "y", label: "いいえ" }], goto: { y: "s" }, key: { points: 1, answer: "x" } },
    { id: "b", type: "short", title: "周波数は何 Hz でしたか", key: { points: 1, answer: ["1000"] } },
    { id: "s", type: "section", title: "後半" },
    { id: "c", type: "short", title: "感想" },
    { id: "d", type: "short", title: "マスキングとは" },
  ],
};

async function openEditor(page) {
  await page.goto("survey/edit.html");
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
}
/** Put a survey into the editor (and save it in this browser under a subject). */
const load = (page, form, subject = "") => page.evaluate(async ([f, s]) => {
  const api = window.psychoacousticsSurvey;
  const r = await api.load(f, { force: true });
  if (!r.ok) throw new Error(r.code);
  if (s) await api.saveToBrowser({ subject: s });
}, [form, subject]);

async function openPast(page) {
  await id(page, "tb-open").click();
  await id(page, "open-past").click();
  await expect(id(page, "modal-past")).toBeVisible();
}

test("chosen questions go after the selected one, without jumps to what stays behind; Undo takes them back", async ({ page }) => {
  await openEditor(page);
  await openPast(page);
  await expect(id(page, "past-none")).toBeVisible();                       // nothing made before yet
  await page.keyboard.press("Escape");
  await load(page, HEARING, "聴覚心理学");
  await load(page, { title: "第10回の感想", questions: [{ type: "paragraph", title: "わかったこと" }] });
  await id(page, "tb-distribute").click();
  await id(page, "distribute").click();
  await page.waitForURL(/share\.html/);

  await openEditor(page);
  await load(page, { title: "今回", questions: [{ type: "short", title: "1問目" }, { type: "short", title: "2問目" }] });
  await id(page, "q-card-1").click();
  await id(page, "add-question").click();
  await id(page, "add-from-past").click();
  await expect(id(page, "past-group-handed")).toContainText("第10回の感想");
  await expect(id(page, "past-group-saved")).toContainText("聴力の復習");
  await expect(id(page, "past-group-saved")).toContainText("聴覚心理学");
  await expect(id(page, "past-search")).toHaveCount(0);                    // a few surveys need no search
  await id(page, "past-group-saved").locator("button").click();
  await expect(id(page, "past-add")).toBeDisabled();
  await id(page, "past-item-1").check();
  await id(page, "past-item-4").check();
  await expect(id(page, "past-add")).toContainText("2");
  await id(page, "past-add").click();
  await expect(id(page, "modal-past")).toBeHidden();

  expect(await titles(page)).toEqual(["1問目", "聞こえましたか", "感想", "2問目"]);
  const form = await draft(page);
  expect(form.items[1].goto).toBeUndefined();
  expect(form.quiz.on).toBe(false);                                        // this survey is not a quiz: it stays one
  await id(page, "msg-undo").click();
  expect(await titles(page)).toEqual(["1問目", "2問目"]);
});

test("a section brings what is under it; in a new survey the empty question gives way", async ({ page }) => {
  await openEditor(page);
  await load(page, HEARING, "聴覚心理学");
  await id(page, "tb-new").click();
  await openPast(page);
  await id(page, "past-1").click();
  await id(page, "past-item-3").check();
  await expect(id(page, "past-item-4")).toBeChecked();
  await expect(id(page, "past-item-5")).toBeChecked();
  await expect(id(page, "past-item-1")).not.toBeChecked();
  await id(page, "past-item-5").uncheck();
  await expect(id(page, "past-item-3")).toBeChecked();
  await id(page, "past-back").click();
  await id(page, "past-1").click();                                        // chosen anew each time
  await expect(id(page, "past-item-3")).not.toBeChecked();
  await id(page, "past-all").click();
  await id(page, "past-item-2").uncheck();
  await id(page, "past-add").click();
  expect(await titles(page)).toEqual(["聞こえましたか", "後半", "感想", "マスキングとは"]);
  const form = await draft(page);
  expect(form.items[0].goto).toEqual({ [form.items[0].options[1].id]: form.items[1].id });
  expect(form.quiz.on).toBe(true);                                         // with the answers, into an empty survey
  expect(form.items[0].key.answer).toBe(form.items[0].options[0].id);
});

test("many surveys: found by the words of a question; a file saved elsewhere works too, on a phone as well", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openEditor(page);
  await load(page, HEARING);
  const saved = page.waitForEvent("download");
  await id(page, "tb-save-file").click();
  const file = await (await saved).path();
  for (let n = 1; n <= 8; n++) await load(page, { title: `第${n}回`, questions: [{ type: "short", title: n === 5 ? "ＳＮ比について" : `質問${n}` }] }, "音響学");

  await openPast(page);
  await expect(id(page, "past-group-saved").locator("li")).toHaveCount(6);
  await id(page, "past-more-saved").click();
  await expect(id(page, "past-group-saved").locator("li")).toHaveCount(8);
  await id(page, "past-search").fill("sn比");
  await expect(id(page, "past-group-saved").locator("li")).toHaveCount(1);
  await expect(id(page, "past-1")).toContainText("第5回");
  await expect(id(page, "past-1")).toContainText("ＳＮ比について");
  await id(page, "past-search").fill("にじゅうよん");
  await expect(id(page, "past-none")).toBeVisible();

  await id(page, "past-file-input").setInputFiles(file);
  await expect(id(page, "past-items").locator("li")).toHaveCount(5);       // the only survey in it: its questions at once
  const wide = await page.evaluate(() => { const b = document.querySelector("#dlgPast .sve-dlg-body"); return b.scrollWidth - b.clientWidth; });
  expect(wide).toBeLessThanOrEqual(0);
  await id(page, "past-item-5").check();
  await id(page, "past-add").click();
  expect(await titles(page)).toEqual(["質問8", "マスキングとは"]);
});

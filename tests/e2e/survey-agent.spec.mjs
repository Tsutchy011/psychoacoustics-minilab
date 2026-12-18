// The survey editor in real browsers: what AI agents do with window.psychoacousticsSurvey (survey/agent.js), and
// what happens when the editor is open in two tabs (survey/edit.js, syncDraft). These are the checks made by hand
// on 2026-12-18, written down so that anyone (a person or an agent) can run them again:  npm run test:e2e
import { test, expect } from "@playwright/test";

const EDITOR = "survey/edit.html";
const SURVEY = {
  title: "同期テスト",
  questions: [
    { type: "dropdown", title: "① 1番", options: ["足音", "時計", "わからない"], required: true, visibility: "after" },
    { type: "dropdown", title: "② 5番", options: ["鐘", "時計", "わからない"], required: true, visibility: "after" },
  ],
};
const SYNCED = "ほかのタブで下書きが変更されたため";

async function openEditor(page) {
  await page.goto(EDITOR);
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
}

/** The editor with SURVEY as its draft, saved in this browser under テスト: { id, … } of the saved copy. */
async function openWithSaved(page) {
  await openEditor(page);
  const saved = await page.evaluate(async s => {
    const api = window.psychoacousticsSurvey;
    const r = await api.load(s, { force: true });
    if (!r.ok) throw new Error(r.code);
    return api.saveToBrowser({ subject: "テスト" });
  }, SURVEY);
  expect(saved.ok).toBe(true);
  return saved;
}

/** In the page: read the draft, make its dropdowns short answers, and give it back with update. */
const dropdownsToShort = page => page.evaluate(async () => {
  const api = window.psychoacousticsSurvey;
  const d = await api.getDraft();
  const form = structuredClone(d.form);
  for (const it of form.items) if (it.type === "dropdown") { it.type = "short"; delete it.options; }
  return api.update(form, { rev: d.rev });
});

const draftOf = page => page.evaluate(() => window.psychoacousticsSurvey.getDraft());

test("update edits the draft in place: it stays the saved copy, and saving goes over that copy", async ({ page }) => {
  const saved = await openWithSaved(page);
  const u = await dropdownsToShort(page);
  expect(u).toMatchObject({ ok: true, mode: "update", unsaved: true, saved: { id: saved.id } });
  await expect(page.locator("#dockMsg")).toContainText("AI エージェントが下書きを修正しました");
  await expect(page.locator("#dockMsg .sve-undo")).toBeVisible();
  await expect(page.locator('[data-testid="item-type"]').first()).toHaveValue("short");

  const d = await draftOf(page);
  expect(d.form.items.map(it => [it.type, it.vis, it.required, "options" in it])).toEqual([
    ["short", "after", true, false], ["short", "after", true, false],
  ]);
  const out = await page.evaluate(async () => {
    const api = window.psychoacousticsSurvey;
    return { save: await api.saveToBrowser(), lib: await api.listSaved() };
  });
  expect(out.save).toMatchObject({ ok: true, id: saved.id });
  expect(out.lib.subjects.find(s => s.name === "テスト").surveys.map(s => s.id)).toEqual([saved.id]);   // one copy
});

test("load: an unknown mode is refused; replace says the draft has left its saved copy, which stays", async ({ page }) => {
  const saved = await openWithSaved(page);
  const out = await page.evaluate(async () => {
    const api = window.psychoacousticsSurvey;
    const other = { title: "別のアンケート", questions: [{ type: "short", title: "感想" }] };
    const bad = await api.load(other, { mode: "edit", force: true });
    const r = await api.load(other, { force: true });
    return { bad, r, d: await api.getDraft(), lib: await api.listSaved() };
  });
  expect(out.bad.code).toBe("bad_mode");
  expect(out.r).toMatchObject({ ok: true, mode: "replace", unlinked: { id: saved.id, title: "同期テスト" } });
  expect(out.d.saved).toBeNull();
  const kept = out.lib.subjects.find(s => s.name === "テスト").surveys;
  expect(kept.map(s => [s.id, s.questions])).toEqual([[saved.id, 2]]);
});

test("two tabs: a change in one is taken in by the other; an edit from an older reading stops", async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage();
  const saved = await openWithSaved(a);
  await openEditor(b);
  const before = await draftOf(b);
  expect(before.rev).toBe((await draftOf(a)).rev);

  expect((await dropdownsToShort(a)).ok).toBe(true);
  await a.evaluate(() => window.psychoacousticsSurvey.saveToBrowser());

  await expect(b.locator("#dockMsg")).toContainText(SYNCED);
  await expect(b.locator("#dockMsg .sve-undo")).toBeVisible();
  await expect(b.locator('[data-testid="item-type"]').first()).toHaveValue("short");
  const inB = await draftOf(b);
  expect(inB.saved.id).toBe(saved.id);
  expect(inB.unsaved).toBe(false);                     // saved over there, so nothing is unsaved here either

  const stale = await b.evaluate(async rev => {
    const api = window.psychoacousticsSurvey;
    return api.update((await api.getDraft()).form, { rev });
  }, before.rev);
  expect(stale.code).toBe("draft_changed");
});

test("two tabs: typing in progress is not written over a change from the other tab, and Undo brings it back", async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage();
  await openWithSaved(a);
  await openEditor(b);
  const title = b.locator('[data-testid="item-title"]').first();
  await title.click();
  await title.press("End");
  await title.pressSequentially("（入力中）");           // typed in B, written 0.6 s after the typing stops

  await a.evaluate(async () => {                         // at once, A changes the draft
    const api = window.psychoacousticsSurvey;
    const d = await api.getDraft();
    const form = structuredClone(d.form);
    form.items[1].title = "② 5番（ほかのタブで変更）";
    return api.update(form, { rev: d.rev });
  });
  await expect(b.locator("#dockMsg")).toContainText(SYNCED);
  await b.waitForTimeout(1000);                          // past B's 0.6 s: B must not have written its copy
  const stored = await b.evaluate(() => JSON.parse(localStorage.getItem("pc.survey.draft")).form.items.map(it => it.title));
  expect(stored).toEqual(["① 1番", "② 5番（ほかのタブで変更）"]);

  await b.locator("#dockMsg .sve-undo").click();         // B's own copy again …
  await expect(title).toHaveValue("① 1番（入力中）");
  await expect(a.locator("#dockMsg")).toContainText(SYNCED);   // … which A takes in
  expect((await draftOf(a)).form.items.map(it => it.title)).toEqual(["① 1番（入力中）", "② 5番"]);
});

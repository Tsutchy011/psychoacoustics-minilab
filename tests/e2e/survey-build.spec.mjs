// 構成から作る (survey/edit-build.js, survey/presets.js) in real browsers: the builder offers no question with pure
// tones, and no ready-made survey carries them (2026-12-20: a class answers together, and sounds come from the
// teacher's speaker).   npm run test:e2e
import { test, expect } from "@playwright/test";

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());

test("構成から作る: no pure-tone kind in the builder, and the mini-experiment survey has no tones", async ({ page }) => {
  await page.goto("survey/edit.html");
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  await page.locator("[data-testid=tb-build]").click();

  const kinds = page.locator("[data-testid=part-1-kind] option");
  await expect(kinds).toHaveCount(5);
  expect(await kinds.evaluateAll(os => os.map(o => o.value))).toEqual(["choice", "short", "reaction", "scale", "checkbox"]);
  expect(await plainText(page.locator("[data-testid=build-parts]"))).not.toContain("純音");
  expect(await plainText(page.locator("[data-testid=preset-lab]"))).toBe(
    "ミニ実験ふりかえり測定値・教科書の値との比較・手順のわかりやすさ・気づいたこと。");

  await page.locator("[data-testid=preset-lab]").click();
  const draft = await page.evaluate(() => window.psychoacousticsSurvey.getDraft());
  expect(draft.form.title).toBe("ミニ実験のふりかえり");
  expect(draft.form.items.map(it => it.type)).toEqual(["short", "radio", "scale", "paragraph"]);
  expect(draft.form.items.filter(it => it.media)).toEqual([]);
  await expect(page.locator(".sve-tone")).toHaveCount(0);
});

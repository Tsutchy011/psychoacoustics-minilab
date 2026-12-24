// The student page (survey/index.html: survey/render.js, css/survey-answer.css) in real browsers: only questions
// are white cards. A title alone is a heading on the page, nearer to the questions under it; a title with a
// description and a section's heading are the same flat tint with a bar at the left; a picture is in a plain frame.
// Shown through the preview (?preview=1), which reads the form the editor writes to localStorage "pc.survey.preview".
//   npm run test:e2e
import { test, expect } from "@playwright/test";

// A 1×1 PNG for the picture block (the page never reaches the internet in these tests)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const opt = (...labels) => labels.map((label, i) => ({ id: "o" + i, label }));
const FORM = {
  v: 1, title: "環境音クイズ", desc: "スピーカーから流れる音を聞いて答えてください。", quiz: { on: false, show: "teacher" },
  items: [
    { id: "q0", type: "radio", title: "音は聞こえましたか。", required: false, vis: "live", options: opt("はい", "いいえ") },
    { id: "h1", type: "text", title: "①（そのままの音）" },
    { id: "q1", type: "dropdown", title: "1番の音", required: false, vis: "after", options: opt("足音", "時計", "わからない") },
    { id: "n1", type: "text", title: "このあとの問題について", desc: "次の問題は、音の高さだけを変えたものです。" },
    { id: "q2", type: "radio", title: "4番の音は高く聞こえましたか。", required: false, vis: "live", options: opt("高い", "同じ", "低い") },
    { id: "m1", type: "image", title: "図1", src: "https://example.org/figure.png", alt: "図1" },
    { id: "s2", type: "section", title: "第2部 ふりかえり", desc: "2ページ目の説明です。" },
    { id: "q3", type: "short", title: "感想", required: false, vis: "teacher" },
  ],
};

async function openPreview(page, { dark = false } = {}) {
  await page.route("https://example.org/**", route => route.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await page.addInitScript(([form, theme]) => {
    localStorage.setItem("pc.survey.preview", JSON.stringify(form));
    if (theme) localStorage.setItem("pc.theme", theme);
  }, [FORM, dark ? "dark" : ""]);
  await page.goto("survey/?preview=1");
  await expect(page.locator(".sva-q").first()).toBeVisible();
}

// Text as read: the joins that js/wrap-ja.js puts between Japanese phrases (U+200B, U+2060) left out
const plainText = locator => locator.evaluate(n => n.textContent.replace(/[\u200b\u2060]/g, "").trim());

const look = locator => locator.evaluate(n => {
  const c = getComputedStyle(n);
  return { bg: c.backgroundColor, shadow: c.boxShadow, left: c.borderLeftWidth, bottom: c.borderBottomWidth };
});

test("only questions are white cards: a heading, a description and a picture are not", async ({ page }) => {
  await openPreview(page);
  await expect(page.locator(".sva-block")).toHaveCount(3);
  expect(await plainText(page.locator(".sva-block-head"))).toBe("①（そのままの音）");
  expect(await plainText(page.locator(".sva-block-note .sva-btitle"))).toBe("このあとの問題について");
  await expect(page.locator(".sva-block-media img")).toBeVisible();

  const card = await look(page.locator(".sva-q").first());
  expect(card.bg).toBe("rgb(255, 255, 255)");
  expect(card.shadow).not.toBe("none");
  for (const sel of [".sva-block-head", ".sva-block-note", ".sva-block-media"]) {
    const b = await look(page.locator(sel));
    expect(b.shadow, sel).toBe("none");
    expect(b.bg, sel).not.toBe(card.bg);
  }
  const head = await look(page.locator(".sva-block-head"));
  expect(head.bg).toBe("rgba(0, 0, 0, 0)");
  expect(parseFloat(head.bottom)).toBeGreaterThan(0);
  const note = await look(page.locator(".sva-block-note"));
  expect(note.left).toBe("4px");

  // The heading belongs to the questions under it: nearer to them than to the card above it.
  const gaps = await page.locator(".sva-block-head").evaluate(h => {
    const r = h.getBoundingClientRect();
    return { above: r.top - h.previousElementSibling.getBoundingClientRect().bottom, below: h.nextElementSibling.getBoundingClientRect().top - r.bottom };
  });
  expect(gaps.below).toBeLessThan(gaps.above);

  // A section's heading, on its own page, looks like the description block.
  await page.locator(".sva-next").click();
  await expect(page.locator(".sva-sec h2")).toBeVisible();
  expect(await plainText(page.locator(".sva-sec h2"))).toBe("第2部 ふりかえり");
  const sec = await look(page.locator(".sva-sec"));
  expect([sec.bg, sec.left, sec.shadow]).toEqual([note.bg, "4px", "none"]);
});

test("dark: the same roles, and the tint is not a card's colour", async ({ page }) => {
  await openPreview(page, { dark: true });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const card = await look(page.locator(".sva-q").first());
  const note = await look(page.locator(".sva-block-note"));
  const head = await look(page.locator(".sva-block-head"));
  expect(card.shadow).not.toBe("none");
  expect(card.bg).not.toBe("rgb(255, 255, 255)");
  expect([note.shadow, note.left]).toEqual(["none", "4px"]);
  expect(note.bg).not.toBe(card.bg);
  expect([head.bg, head.shadow]).toEqual(["rgba(0, 0, 0, 0)", "none"]);
});

// ---------------------------------------------------------------- choices: as in Google Forms, and at once under a finger

const CHOICES = {
  v: 1, title: "選択肢の見た目", quiz: { on: false, show: "teacher" },
  items: [
    { id: "r1", type: "radio", title: "どちらが高く聞こえましたか。", required: true, vis: "teacher", options: opt("1番目", "2番目のほうが少しだけ高く聞こえた", "同じ") },
    { id: "c1", type: "checkbox", title: "聞こえた音をすべて選んでください。", required: false, vis: "teacher", other: true, options: opt("足音", "時計") },
    { id: "n1", type: "rating", title: "音のきれいさ", required: false, vis: "teacher", max: 5, icon: "star" },
    { id: "g1", type: "grid", title: "それぞれの音の高さ", required: false, vis: "teacher",
      rows: opt("1番", "2番"), cols: opt("高い", "同じ", "低い") },
  ],
};
async function openChoices(page) {
  await page.addInitScript(form => localStorage.setItem("pc.survey.preview", JSON.stringify(form)), CHOICES);
  await page.goto("survey/?preview=1");
  await expect(page.locator(".sva-q")).toHaveCount(4);
}
const q = (page, id) => page.locator(`.sva-q[data-qid="${id}"]`);

test("choices stand without frames, their marks and texts each in one column, and answering moves nothing", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await openChoices(page);
  for (const id of ["r1", "c1"]) {
    const rows = await q(page, id).locator(".sva-opt:not(.sva-other)").evaluateAll(ns => ns.map(n => {
      const c = getComputedStyle(n), mark = n.querySelector("input").getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(n.querySelector("input").nextElementSibling || n);
      return { frame: parseFloat(c.borderTopWidth) && c.borderTopColor !== "rgba(0, 0, 0, 0)" ? c.borderTopWidth : 0, bg: c.backgroundColor, mark: Math.round(mark.left), text: Math.round(text.getBoundingClientRect().left) };
    }));
    expect(rows.length, id).toBeGreaterThan(1);
    for (const r of rows) expect([r.frame, r.bg, r.mark, r.text], id).toEqual([0, "rgba(0, 0, 0, 0)", rows[0].mark, rows[0].text]);
  }
  // The stars of a rating: one line, inside their own question
  const stars = await q(page, "n1").locator(".sva-star").evaluateAll(ns => ns.map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left), Math.round(r.bottom)]; }));
  expect(new Set(stars.map(s => s[0])).size).toBe(1);
  expect(stars.every((s, i) => !i || s[1] > stars[i - 1][1])).toBe(true);
  expect(stars[0][2]).toBeLessThanOrEqual(await q(page, "n1").evaluate(n => n.getBoundingClientRect().bottom));

  // Left empty: the message shows; answering takes it away without moving the questions under it
  await page.locator(".sva-next").click();
  await expect(q(page, "r1").locator(".sva-err")).toBeVisible();
  const places = () => page.locator(".sva-q").evaluateAll(ns => ns.map(n => Math.round(n.getBoundingClientRect().top + scrollY)));
  const before = await places();
  await q(page, "r1").locator(".sva-opt").nth(1).click();
  await q(page, "c1").locator(".sva-opt").nth(0).click();
  await q(page, "n1").locator(".sva-star").nth(3).click();
  await q(page, "g1").locator(".sva-cell").nth(1).click();
  expect(await places()).toEqual(before);
  await expect(q(page, "r1").locator("input").nth(1)).toBeChecked();
  await expect(q(page, "n1").locator("input").nth(3)).toBeChecked();
  await page.locator(".sva-next").click();
  await expect(page.locator(".sva-done")).toBeVisible();
});

test("what is still missing: the line at the top goes without moving the page, and comes back at its own height", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  const form = { v: 1, title: "必須の質問", quiz: { on: false, show: "teacher" }, items: [
    { id: "t1", type: "short", title: "聞こえた単語を書いてください。", required: true, vis: "teacher" },
    { id: "t2", type: "short", title: "もう一度聞いて、書いてください。", required: true, vis: "teacher" }] };
  await page.addInitScript(f => localStorage.setItem("pc.survey.preview", JSON.stringify(f)), form);
  await page.goto("survey/?preview=1");
  const summary = page.locator(".sva-summary"), box = id => q(page, id).locator("input");
  const top = () => q(page, "t1").evaluate(n => Math.round(n.getBoundingClientRect().top + scrollY));
  await page.locator(".sva-next").click();
  await expect(summary).toBeVisible();
  const said = await summary.textContent(), at = await top();
  await box("t1").fill("時間");
  await box("t2").fill("時間");
  await expect(summary).toHaveText("");
  expect(await top()).toBe(at);
  // Emptied again, and sent: the same words, with nothing left of the kept height
  await box("t1").fill("");
  await box("t2").fill("");
  await page.locator(".sva-next").click();
  await expect(summary).toHaveText(said);
  expect(await summary.evaluate(n => n.style.height)).toBe("");
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 780 } });

  /** A finger, step by step (the browser's own taps come and go too fast to look at). */
  const finger = (locator, type, dx = 0, dy = 0) => locator.evaluate((n, [type, dx, dy]) => {
    const r = n.getBoundingClientRect();
    n.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: r.left + 20 + dx, clientY: r.top + r.height / 2 + dy }));
  }, [type, dx, dy]);

  test("a choice shows while the finger is still down; a touch that turns into scrolling chooses nothing", async ({ page }) => {
    await openChoices(page);
    const row = q(page, "r1").locator(".sva-opt"), inputs = q(page, "r1").locator("input");
    await finger(row.nth(0), "pointerdown");
    await expect(row.nth(0)).toHaveClass(/press/);
    await expect(row.nth(0)).toHaveClass(/pre( |$)/);               // before the finger is lifted
    await expect(inputs.nth(0)).not.toBeChecked();
    await finger(row.nth(0), "pointermove", 0, 40);                  // … it scrolls instead
    await expect(row.nth(0)).not.toHaveClass(/press|pre( |$)/);
    await finger(row.nth(0), "pointerup", 0, 40);
    await page.waitForTimeout(60);
    await expect(row.nth(0)).not.toHaveClass(/press|pre( |$)/);
    await expect(inputs.nth(0)).not.toBeChecked();

    // A real tap chooses; the next one shows the old choice going out
    await row.nth(0).tap();
    await expect(inputs.nth(0)).toBeChecked();
    await finger(row.nth(2), "pointerdown");
    await expect(row.nth(2)).toHaveClass(/pre( |$)/);
    await expect(row.nth(0)).toHaveClass(/off/);
    await finger(row.nth(2), "pointercancel");
    await expect(row.nth(0)).not.toHaveClass(/off/);
    await row.nth(2).tap();
    await expect(inputs.nth(2)).toBeChecked();
    await expect(q(page, "r1").locator(".press, .pre, .off")).toHaveCount(0);

    // Stars: every star up to the finger
    const stars = q(page, "n1").locator(".sva-star");
    await finger(stars.nth(2), "pointerdown");
    await expect(q(page, "n1").locator(".sva-star.pre")).toHaveCount(3);
    await finger(stars.nth(2), "pointercancel");
    await stars.nth(2).tap();
    await expect(q(page, "n1").locator("input").nth(2)).toBeChecked();
  });
});

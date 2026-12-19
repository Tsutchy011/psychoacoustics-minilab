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

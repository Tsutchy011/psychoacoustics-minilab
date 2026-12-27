// 結果を画像にして配る on the teacher's results page of a survey, in real browsers: one picture for each section
// (js/survey/section-card.js), the questions with the same choices made and set at one press (js/survey/style-card.js),
// and what was played, under each figure and in the pictures, also from the notes of the class for all questions at once
// (js/survey/stimulus-card.js; the AI is a stand-in here). Above all: what was played never reaches the students.
// The class is that of the unit tests (server/test/fixtures/sound-class.mjs): three sections, the last one with eight
// questions that have the same choices, under two headings; 24 people.
//   npm run test:e2e
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { COMBINED, FORM, ROWS, RIGHT, PLAYED } from "../../server/test/fixtures/sound-class.mjs";
import { checkAnswers, cleanForm } from "../../js/survey/form.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/[\u00a0\u3000]/g, " ").trim();
const plainText = locator => locator.evaluate(n => n.textContent).then(plain);
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);
const CLASS = "第11回 聴覚心理学", IDS = Object.keys(RIGHT);
/** The same questions with what was played written into the survey, on questions and on the rows of the grid. */
const NOTED = cleanForm({ ...FORM, items: FORM.items.map(it => (PLAYED[it.id] ? { ...it, stimulus: PLAYED[it.id] } : it.id === "g1" ? { ...it, rows: it.rows.map((r, i) => ({ ...r, stimulus: `サイン波の${i + 1}つめ` })) } : it)) });

const post = async (page, baseURL, path, data) => {
  const res = await page.request.post(new URL("v1" + path, baseURL).href, { headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify(data) });
  expect(res.ok()).toBe(true);
  return res.json();
};
const answer = (page, baseURL, sv, form, who, answers) => post(page, baseURL, `/sessions/${sv.sid}/submit`, { device: `device-${who}-abcdefgh`, value: checkAnswers(form, answers).value });
/** A survey with answers on the local server (never the public one). Its key stays in the test: it is not printed. */
async function handOut(page, baseURL, { form = FORM, rows = ROWS } = {}) {
  const sv = await post(page, baseURL, "/sessions", { exp: "survey", days: 1, config: { title: CLASS, lang: "ja", link: { mode: "none" } }, form });
  await Promise.all(rows.map((r, i) => answer(page, baseURL, sv, form, i, r.answers)));
  return sv;
}
/** 統計の図 in the teacher's browser. */
async function openFigures(page, sv) {
  if (!page.url().startsWith("http")) await page.goto("./");
  await page.evaluate(([s, title]) => localStorage.setItem("pc.sessions", JSON.stringify([{ sid: s.sid, key: s.key, exp: "survey", title, created_at: Date.now(), expires_at: s.expires_at, n: 0 }])), [sv, CLASS]);
  await page.goto("about:blank");
  await page.goto(`share.html#open=${sv.sid}`);
  await expect(page.locator(".sv-q").first()).toBeVisible();
  await byId(page, "tab-figs").click();
  await expect(byId(page, "figures")).toBeVisible();
}
const stored = (page, sv) => page.evaluate(k => JSON.parse(localStorage.getItem(k)) || {}, "pc.survey.panel." + sv.sid);
const figsOf = async (page, sv) => (await stored(page, sv)).figs || [];
const cards = page => page.locator("[data-testid^=fig-card-]");
/** The words of a picture on the page, as they were drawn. */
const words = locator => locator.locator("svg text").evaluateAll(all => all.map(n => n.textContent.replace(/\u3000/g, " ")));
const sizeOf = locator => locator.locator("svg").first().evaluate(n => [n.viewBox.baseVal.width, n.viewBox.baseVal.height]);
const file = async (page, press) => { const [f] = await Promise.all([page.waitForEvent("download"), press()]); return { path: await f.path(), name: f.suggestedFilename().normalize("NFC") }; };
const png = path => { const b = readFileSync(path); expect(b.subarray(1, 4).toString()).toBe("PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const reads = (locator, text) => expect.poll(() => plainText(locator)).toBe(text);
/** One of the buttons side by side of a setting: columns, values … */
const pick = (scope, key, value) => scope.locator(`[data-testid="fig-${key}"] [data-value="${value}"]`);
/** Where a line of these Japanese texts ends within a phrase: no space and no mark (U+200B, js/wrap-ja.js) at its end. */
const badBreaks = locator => locator.evaluateAll(all => all.flatMap(n => {
  const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), at = document.createRange(), out = [];
  let last = null, mark = false, line = "";
  for (let t = walk.nextNode(); t; t = walk.nextNode()) for (let i = 0; i < t.data.length; i++) {
    const c = t.data[i];
    if (/[\s\u200b]/.test(c)) { mark = true; continue; }
    if (c === "\u2060") continue;
    at.setStart(t, i);
    at.setEnd(t, i + 1);
    const r = [...at.getClientRects()].pop();
    if (last && r.top > last.top + last.height * 0.6) { if (!mark) out.push(`${line.slice(-8)}⏎${c}`); line = ""; }
    [last, mark, line] = [r, false, line + c];
  }
  return out;
}));
const noOverflow = async (page, what = "html") => expect(await page.locator(what).first().evaluate(n => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);

test("what was played is nowhere on the students' pages, nor in anything they load", async ({ page, browser, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: NOTED }), secrets = [...Object.values(PLAYED).filter(s => s !== "鳥のさえずり"), "雑音駆動音声、8チャンネル", "サイン波の"];
  await openFigures(page, sv);                                                          // the teacher's page sends the results to the class
  await expect(byId(page, "figures")).toBeVisible();

  const student = await (await browser.newContext({ baseURL, locale: "ja-JP" })).newPage(), got = [], waits = [];
  student.on("response", r => { if (r.request().method() !== "OPTIONS") waits.push(r.text().then(s => got.push([r.url(), s]), () => {})); });
  const look = async () => { const html = await student.content(); for (const s of secrets) expect(html.includes(s), s).toBe(false); };
  await student.goto(`survey/?s=${sv.sid}`);
  const q = id => student.locator(`.sva-q[data-qid="${id}"]`), next = student.locator(".sva-next");
  await next.click();                                                                    // (the first page has only the title)
  for (let i = 0; i < 4; i++) await q("g1").locator(".sva-grid-row").nth(i).locator("label").first().click();
  await look();
  await next.click();
  await q("a1").locator("label").first().click();
  await look();
  await next.click();
  for (const id of IDS) await q(id).locator("select").selectOption({ label: "時計" });
  await look();
  await next.click();
  await expect(student.locator(".sva-done")).toBeVisible();
  await look();
  await student.reload();
  await student.waitForTimeout(600);
  await look();
  await Promise.all(waits);
  const own = got.filter(([url]) => url.includes("/v1/"));
  expect(own.length).toBeGreaterThan(1);
  for (const [url, body] of got) for (const s of secrets) expect(body.includes(s), `${s} in ${new URL(url).pathname}`).toBe(false);
  for (const [, body] of own) expect(body).not.toContain("stimulus");
  await student.context().close();

  // The teacher has it under each figure that is made of the question
  await byId(page, "fig-bar-make").click();
  expect(await plainText(byId(page, "fig-played-g5"))).toContain(PLAYED.e5);
});

test("what will be played, written while the survey is made: by an AI or on the card of a question, and not in the preview", async ({ page, context }) => {
  await page.goto("survey/edit.html");
  await page.waitForFunction(() => !!window.psychoacousticsSurvey);
  const reply = { schemaVersion: 1, title: "環境音クイズ", questions: [
    { type: "dropdown", title: "1番", options: ["水を注ぐ", "足音"], stimulus: "水を注ぐ音" },
    { type: "grid", title: "サイン波", rows: ["1番", "2番"], columns: ["途切れて聞こえた", "続いて聞こえた"] },
    { type: "short", title: "感想" }] };
  // The reply of an AI, pasted: said before anything is taken over
  await page.locator("#openBtn").click();
  await byId(page, "open-ai").click();
  await byId(page, "ai-paste").fill("```json\n" + JSON.stringify(reply) + "\n```");
  await byId(page, "ai-read").click();
  await reads(byId(page, "ai-told"), "音の説明が1問に入っています。結果の図と、配布用の画像に使われます。学生の回答画面には出ません。");
  await byId(page, "ai-replace").click();
  const card = n => byId(page, "q-card-" + n), draft = () => page.evaluate(async () => (await window.psychoacousticsSurvey.getDraft()).form.items);
  await expect(card(1).locator('[data-testid="played"]')).toHaveValue("水を注ぐ音");
  await expect(card(1).locator('[data-testid="add-played"]')).toHaveCount(0);

  // On the card of a question; a grid has a line for each row, called as the row is called now
  await card(2).locator('[data-testid="add-played"]').click();
  await expect(card(2).locator('[data-testid="played"]')).toBeFocused();
  await card(2).locator('[data-testid="played-2"]').fill("雑音を重ねたもの");
  await card(2).locator('[data-testid="row-2"]').fill("3番");
  await reads(card(2).locator("[data-tell] > span").nth(1), "3番");
  expect((await draft())[1].rows.map(r => [r.label, r.stimulus])).toEqual([["1番", undefined], ["3番", "雑音を重ねたもの"]]);

  // A copy asks about the next sound: its line is open, and empty
  await card(1).locator('[data-testid="item-copy"]').click();
  await expect(card(2).locator('[data-testid="item-title"]')).toHaveValue("2番");
  await expect(card(2).locator('[data-testid="played"]')).toHaveValue("");
  await card(2).locator('[data-testid="played"]').fill("足音");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card(2).locator('[data-testid="played"]')).toHaveValue("");
  expect((await draft()).map(it => it.stimulus)).toEqual(["水を注ぐ音", undefined, undefined, undefined]);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(async () => (await draft())[1].stimulus).toBe("足音");
  await card(1).locator('[data-testid="played"]').fill("");                               // taken away: nothing of it is kept
  expect("stimulus" in (await draft())[0]).toBe(false);

  // The preview is what students see
  const [view] = await Promise.all([context.waitForEvent("page"), byId(page, "preview-top").click()]);
  await expect(view.locator(".sva-q").first()).toBeVisible();
  expect(await view.content()).not.toContain("雑音を重ねたもの");
  expect(await view.evaluate(() => localStorage.getItem("pc.survey.preview"))).not.toMatch(/stimulus|雑音を重ねたもの/);
});

test("one picture for each section, without a single figure made before: layout, contents, files", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openFigures(page, sv);
  await byId(page, "fig-sheets").click();
  const dlg = byId(page, "sheet-dialog"), pic = byId(page, "sheet-picture"), rows = byId(page, "sheet-sections").locator("label");
  await expect(dlg).toBeVisible();
  expect((await rows.allTextContents()).map(plain)).toEqual(["まず聴いてみる図1個", "音韻修復図1個", "環境音クイズ図8個"]);
  expect(await pic.getAttribute("aria-label")).toBe("「まず聴いてみる」のまとめ画像の見本");
  expect(await words(pic)).toEqual(expect.arrayContaining([CLASS + " 第11回 スピーカーで答えるアンケート", "まず聴いてみる"]));

  // Eight figures stand in two columns by themselves; one column is narrower and longer
  await rows.nth(2).click();
  const two = await sizeOf(pic), said = await words(pic);
  for (const s of ["環境音クイズ", "①（そのままの音）", "① 1番", "② 8番", "だれも選ばなかった選択肢は省いています。"]) expect(said).toContain(s);
  await pick(dlg, "sheet-cols", 1).click();
  const one = await sizeOf(pic);
  expect(one[0]).toBeLessThan(two[0]);
  expect(one[1]).toBeGreaterThan(two[1]);
  await pick(dlg, "sheet-cols", 2).click();
  expect(await sizeOf(pic)).toEqual(two);

  // What is in the picture
  await byId(page, "fig-sheet-title").uncheck();
  expect(await words(pic)).not.toContain("② 8番");
  await byId(page, "fig-sheet-title").check();
  await byId(page, "fig-sheet-less").uncheck();
  expect((await words(pic)).filter(s => s === "足音").length).toBe(8);                  // every choice in every figure
  await byId(page, "fig-sheet-less").check();
  await byId(page, "sheet-figs").locator("summary").click();
  await byId(page, "sheet-fig").nth(7).uncheck();
  expect(await words(pic)).not.toContain("② 8番");
  expect(await plainText(byId(page, "sheet-figs").locator("summary"))).toBe("入れる設問を選ぶ（8問中7問）");
  await expect(byId(page, "sheet-fig")).toHaveCount(8);                                 // and it stays open for the next one
  await expect(byId(page, "sheet-fig").nth(7)).toBeVisible();

  // The files: this one, all of them, a drawing
  const f = await file(page, () => byId(page, "sheet-save").click());
  expect(f.name).toMatch(/^第11回聴覚心理学_環境音クイズ_\d{8}\.png$/);
  const [w, h] = png(f.path);
  expect(Math.abs(h / w - (await sizeOf(pic)).reduce((a, b) => b / a))).toBeLessThan(0.01);
  await expect(byId(page, "sheet-status")).not.toBeEmpty();
  const svg = await file(page, () => byId(page, "sheet-svg").click());
  expect(svg.name).toMatch(/環境音クイズ_\d{8}\.svg$/);
  expect(readFileSync(svg.path, "utf8")).toContain("①（そのままの音）");
  const got = [];
  page.on("download", d => got.push(d.suggestedFilename().normalize("NFC")));
  expect(await plainText(byId(page, "sheet-all"))).toBe("3セクションをそれぞれ保存（3枚）");
  await byId(page, "sheet-all").click();
  await expect.poll(() => plainText(byId(page, "sheet-status")), { timeout: 12_000 }).toBe("3枚を保存しました。");
  expect(got.map(n => n.split("_")[1])).toEqual(["まず聴いてみる", "音韻修復", "環境音クイズ"]);

  // One picture for each heading: ① and ② apart
  await byId(page, "fig-sheet-split").check();
  expect((await rows.allTextContents()).map(plain)).toEqual(["まず聴いてみる図1個", "音韻修復図1個", "環境音クイズ ①（そのままの音）図4個", "環境音クイズ ②（雑音駆動音声）図3個"]);
  expect(await words(pic)).toContain("① 4番");
  expect(await words(pic)).not.toContain("② 5番");

  // The choices are there the next time; no figure was made of it
  await byId(page, "sheet-close").click();
  await expect(dlg).toHaveCount(0);
  await expect.poll(() => stored(page, sv).then(st => st.sheet && st.sheet.split)).toBe(true);
  await page.reload();
  await expect(byId(page, "figures")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await byId(page, "fig-sheets").click();
  await expect(byId(page, "fig-sheet-split")).toBeChecked();
  await expect(pick(byId(page, "sheet-dialog"), "sheet-cols", 2)).toHaveAttribute("aria-pressed", "true");
});

test("what students wrote is in a picture only when the teacher chooses it: the words of several people, with how many", async ({ page, baseURL }) => {
  const heard = ["みかん", "じかん", "みかん。", "じかん", "みかん"], one = "わたしだけが書いた文です";
  const sv = await handOut(page, baseURL, { rows: ROWS.map((r, i) => ({ ...r, answers: { ...r.answers, a2: i ? heard[i % 5] : one } })) });
  await openFigures(page, sv);
  await byId(page, "fig-sheets").click();
  const pic = byId(page, "sheet-picture"), row = byId(page, "sheet-sections").locator("label").nth(1), list = byId(page, "sheet-figs"), note = byId(page, "sheet-written");
  await expect(note).toHaveCount(0);                                                      // (the first section has no written question)
  await row.click();
  await reads(note, "記述式の設問は、選んだときだけ入ります。よく使われる言葉か分類の図になります。1人だけが書いた言葉は、図のスタイルで選ばない限り出ません。");
  await reads(list.locator("summary"), "入れる設問を選ぶ（2問中1問）");
  expect((await words(pic)).join("")).not.toMatch(/みかん|じかん|わたし/);

  await list.locator("summary").click();
  const box = byId(page, "sheet-fig").nth(1);
  await expect(box).not.toBeChecked();
  await reads(list.locator("label").nth(1), "Q3聞こえた文を書いてください。よく使われる言葉");
  await expect(box).toBeVisible();                                                        // WebKit gives the focus to what has been drawn, and to nothing else
  await box.focus();
  await expect(box).toBeFocused();
  await page.keyboard.press("Space");
  await reads(row, "音韻修復図2個");
  await expect(note).toHaveCount(0);
  await expect(box).toBeChecked();
  await expect(box).toBeFocused();                                                        // still there for the next key, though the list is drawn anew
  const said = await words(pic);
  // 24 people: ten wrote じかん, which browsers cut into two pieces, thirteen みかん, and one a sentence
  for (const s of ["A と B のうち、音が消えていたのは、どちらだと", "聞こえた文を書いてください。", "みかん", "じかん"]) expect(said.join("\n")).toContain(s);
  expect(said.join("")).toMatch(/最も多くの人が書いた言葉は「みかん」（1[345]人/);
  expect(said.join("")).not.toContain("わたし");
  const f = await file(page, () => byId(page, "sheet-save").click());
  expect(f.name).toMatch(/_音韻修復_\d{8}\.png$/);

  // Kept for the next time, without a figure on the page; and taken out again
  await byId(page, "sheet-close").click();
  await expect.poll(() => stored(page, sv).then(st => st.sheet && st.sheet.take)).toEqual(["q:a2"]);
  await page.reload();
  await expect(byId(page, "figures")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await byId(page, "fig-sheets").click();
  await reads(row, "音韻修復図2個");
  await row.click();
  await list.locator("summary").click();
  await box.uncheck();
  await reads(row, "音韻修復図1個");
  expect((await words(pic)).join("")).not.toMatch(/みかん|じかん/);
});

test("eight questions with the same choices: their figures at one press, one style for all, back at a press", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openFigures(page, sv);
  const bar = byId(page, "fig-bar");
  await expect(bar).toHaveCount(1);
  expect(await plainText(bar.locator("b"))).toBe("同じ選択肢の設問が8問あります");
  expect(await plainText(bar.locator("span").first())).toBe("環境音クイズ：Q4 ① 1番 〜 Q11 ② 8番");

  // Only the first four, then the rest; everything stands in the order of the questionnaire
  await byId(page, "fig-bar-heads").click();
  await page.locator('.menu.open [data-testid="fig-bar-head"]').nth(1).click();
  await expect(cards(page)).toHaveCount(4);
  expect(await plainText(bar.locator("b"))).toBe("同じ選択肢の設問8問のうち、4問にはまだ図がありません");
  await byId(page, "fig-bar-make").click();
  await expect(cards(page)).toHaveCount(8);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.of[0]))).toEqual(IDS);
  await byId(page, "fig-unmake").click();
  await expect(cards(page)).toHaveCount(4);
  await byId(page, "fig-bar-make").click();
  await expect(cards(page)).toHaveCount(8);
  expect(await plainText(bar.locator("b"))).toBe("図1〜図8は、同じ選択肢の設問です");

  // The style of one, given to the other seven; what a figure says stays its own
  const id = await cards(page).first().evaluate(n => n.dataset.testid.slice(9));
  await byId(page, "fig-open-" + id).click();
  await byId(page, "fig-kind-column").click();
  await byId(page, "fig-part-look").locator("summary").click();
  await byId(page, "fig-title").fill("最初の音");
  expect(await plainText(byId(page, "fig-style-alike"))).toBe("同じ選択肢の7枚にも使う");
  await byId(page, "fig-style-alike").click();
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.kind))).toEqual(Array(8).fill("column"));
  expect((await figsOf(page, sv)).map(d => d.title)).toEqual(["最初の音", ...Array(7).fill("")]);
  await byId(page, "fig-unstyle").click();
  await expect.poll(() => figsOf(page, sv).then(l => l.filter(d => d.kind === "column").length)).toBe(1);

  // The dialog: chosen figures only, with a sample of what comes of it
  await byId(page, "fig-bar-style").click();
  const dlg = byId(page, "style-dialog"), sample = byId(page, "style-sample");
  await expect(dlg).toBeVisible();
  const before = await sample.innerHTML();
  await pick(dlg, "unit", "n").click();
  expect(await sample.innerHTML()).not.toBe(before);
  expect(await words(sample)).toContain("23人");
  expect((await figsOf(page, sv)).every(d => d.unit !== "n")).toBe(true);                // nothing is changed before it is asked for
  await byId(page, "style-set-head-1").click();
  expect(await plainText(byId(page, "style-apply"))).toBe("4枚にそろえる");
  await dlg.locator('input[type="checkbox"][data-testid^="style-fig-"]').nth(7).uncheck();
  expect(await plainText(byId(page, "style-apply"))).toBe("3枚にそろえる");
  await byId(page, "style-apply").click();
  await expect(dlg).toHaveCount(0);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.unit === "n"))).toEqual([false, false, false, false, true, true, true, false]);
  expect(await plainText(page.locator(".toast"))).toContain("3枚のスタイルをそろえました。");
});

test("what was played, for each row of a grid: on a narrow screen its lines end between phrases", async ({ page, baseURL }) => {
  const rows = ["周波数が上がる音の途中を、無音にしたもの", "純音の途中に、強い雑音を入れたもの"];
  const form = cleanForm({ ...FORM, items: FORM.items.map(it => (it.id === "g1" ? { ...it, rows: it.rows.map((r, i) => ({ ...r, stimulus: rows[i % 2] })) } : it)) });
  await openFigures(page, await handOut(page, baseURL, { form }));
  await byId(page, "fig-ideas").locator('[data-kind="stack"]').first().click();
  const lines = page.locator(".sv-fig-heard p");
  for (const width of [320, 340, 375, 414]) {
    await page.setViewportSize({ width, height: 760 });
    await expect(lines.first()).toBeVisible();
    expect(await badBreaks(lines), `${width} px`).toEqual([]);
  }
});

test("what was played: written under a figure, and printed in its picture and in that of its section", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: NOTED });
  await openFigures(page, sv);
  await byId(page, "fig-bar-make").click();
  const ids = await cards(page).evaluateAll(all => all.map(n => n.dataset.testid.slice(9))), line = byId(page, "fig-played-" + ids[0]);
  expect(await plainText(line.locator("p"))).toBe("水を注ぐ音");                              // from the survey, as it was prepared
  await line.locator('[data-testid="fig-played-edit"]').click();
  const area = line.locator("textarea");
  await expect(area).toBeFocused();
  expect(await plainText(line)).toContain("学生の回答画面には出ません");
  await area.fill("水道の水をコップに注ぐ音\n<b>録音</b>したままの音");
  await line.locator('[data-testid="fig-played-done"]').click();
  await reads(line.locator("p"), "水道の水をコップに注ぐ音\n<b>録音</b>したままの音");              // only ever text
  await expect.poll(() => figsOf(page, sv).then(l => l[0] && l[0].stimulus)).toEqual({ e1: "水道の水をコップに注ぐ音\n<b>録音</b>したままの音" });
  await page.reload();
  await reads(line.locator("p"), "水道の水をコップに注ぐ音\n<b>録音</b>したままの音");

  // In the picture of the figure, in that of the section, and not where the teacher does not want it
  const draw = async id => { await byId(page, "fig-save-" + id).click(); return readFileSync((await file(page, () => page.locator('.menu.open [data-testid="fig-svg"]').click())).path, "utf8"); };
  expect(await draw(ids[0])).toContain("水道の水をコップに注ぐ音");
  await byId(page, "fig-open-" + ids[1]).click();
  await byId(page, "fig-part-look").locator("summary").click();
  await byId(page, "fig-part-stimulus").filter({ visible: true }).uncheck();
  await expect(byId(page, "fig-played-" + ids[1])).toBeHidden();
  expect(await draw(ids[1])).not.toContain("缶を開ける音");
  await byId(page, "fig-sheets").click();
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  const pic = byId(page, "sheet-picture"), has = async s => (await words(pic)).some(x => x.includes(s));
  expect(await has("水道の水をコップに注ぐ音")).toBe(true);
  expect(await has("ガラスが割れる音")).toBe(true);
  await byId(page, "fig-sheet-stimulus").uncheck();
  expect(await has("水道の水を")).toBe(false);
  await byId(page, "sheet-close").click();

  // Back to the text in the survey
  await line.locator('[data-testid="fig-played-edit"]').click();
  await line.locator('[data-testid="fig-played-back"]').click();
  expect(await plainText(line.locator("p"))).toBe("水を注ぐ音");
  await expect.poll(() => figsOf(page, sv).then(l => l[0] && l[0].stimulus)).toEqual({});
});

test("large, for the class: the right answer and what was played are told at a press, and the bars stay in place", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { form: NOTED });
  await openFigures(page, sv);
  await byId(page, "fig-bar-make").click();
  // The right answer of this figure, picked out by hand
  const id = await cards(page).first().evaluate(n => n.dataset.testid.slice(9));
  await byId(page, "fig-open-" + id).click();
  await byId(page, "fig-part-items").locator("summary").click();
  await byId(page, "fig-part-items").locator('[data-testid="fig-mark"][data-fk="m:e1=o7"]').click();
  await byId(page, "fig-right").check();
  await expect.poll(() => figsOf(page, sv).then(l => l[0] && [l[0].mark, l[0].right])).toEqual([["e1=o7"], true]);
  await byId(page, "fig-close-" + id).click();
  await byId(page, "fig-big-" + id).click();
  const stage = byId(page, "fig-stage"), tell = byId(page, "fig-big-tell");
  const bars = () => stage.locator("svg rect, svg path").evaluateAll(all => all.map(n => n.getBoundingClientRect()).filter(r => r.width > 4 && r.height > 4).map(r => [r.x, r.y, r.width, r.height].map(Math.round).join()));
  await expect(tell).toBeVisible();
  await expect.poll(() => byId(page, "fig-large").evaluate(n => n.getAnimations().length)).toBe(0);      // it grows out of its card
  expect(await plainText(tell)).toBe("正解と音の説明を表示");
  expect((await words(stage)).join()).not.toContain("水を注ぐ音");
  expect((await words(stage)).join()).not.toContain("正解");
  expect(await stage.getAttribute("aria-label")).not.toContain("水を注ぐ音");
  const quiet = await bars();
  await tell.click();
  expect((await words(stage)).join()).toContain("水を注ぐ音");
  expect((await words(stage)).join()).toContain("正解");
  expect((await bars()).slice(0, quiet.length)).toEqual(quiet);
  await page.keyboard.press("ArrowRight");                                              // the next question: untold again
  expect((await words(stage)).join()).not.toContain("缶を開ける音");
  expect(await plainText(tell)).toBe("音の説明を表示");
  await page.keyboard.press("ArrowDown");
  expect((await words(stage)).join()).toContain("缶を開ける音");
  await byId(page, "fig-big-close").click();
});

test("before class the pictures show made-up numbers, say so, and cannot be saved; answers that arrive take their place", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL, { rows: [] });
  await openFigures(page, sv);
  await byId(page, "fig-sheets").click();
  const pic = byId(page, "sheet-picture");
  expect((await words(pic)).join()).toContain("見本");
  await expect(byId(page, "sheet-save")).toBeDisabled();
  await expect(byId(page, "sheet-svg")).toBeDisabled();
  await expect(byId(page, "sheet-all")).toBeHidden();
  expect(await plainText(byId(page, "sheet-status"))).toContain("まだ回答がないため、見本の数値で表示しています。");
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  await answer(page, baseURL, sv, FORM, 0, ROWS[0].answers);
  await expect(byId(page, "sheet-save")).toBeEnabled({ timeout: 15_000 });               // the open dialog goes on with the answers of now
  expect((await words(pic)).join()).not.toContain("見本");
  await expect(byId(page, "sheet-sections").locator("input").nth(2)).toBeChecked();
  await expect(byId(page, "sheet-status")).toBeEmpty();
});

// ---------------------------------------------------------------- 音の説明をAIでまとめて入れる

const MEMO = "① 1番 水を注ぐ、2番 缶を開ける、3番 ガラスが割れる、4番 鳥のさえずり\n② 5番 教会の鐘、6番 足音、7番 ニワトリ、8番 時計（②は8チャンネルの雑音駆動音声）";
const textOf = (page, id) => byId(page, "tell-text-" + id), rightOf = (page, id) => byId(page, "tell-right-" + id), tellRows = page => page.locator('[data-testid^="tell-row-"]');
const settled = page => expect(byId(page, "tell-dialog")).toHaveCount(0);

test("notes with the numbers of the questions go under all figures at one press, without an AI; back at a press", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), asked = [];
  page.on("request", r => { if (r.url().includes("/stimuli")) asked.push(r.url()); });
  await openFigures(page, sv);
  await byId(page, "fig-tell").click();
  const apply = byId(page, "tell-apply");
  await expect(byId(page, "tell-dialog")).toBeVisible();
  await expect(apply).toBeDisabled();
  await expect(byId(page, "tell-table")).toBeHidden();
  await byId(page, "tell-memo").fill(MEMO);
  await expect(textOf(page, "e1")).toHaveValue("水を注ぐ");
  await expect(textOf(page, "e5")).toHaveValue("教会の鐘（8チャンネルの雑音駆動音声）");
  for (const id of IDS) await expect(rightOf(page, id)).toHaveValue(RIGHT[id]);
  await expect(tellRows(page)).toHaveCount(8);                                          // only the questions that the notes speak of
  await reads(apply, "すべて反映（8問）");
  expect(await plainText(byId(page, "tell-status"))).toContain("8問に割り当てました");

  // Words of one's own stay when the notes change; a right answer can be taken away
  await textOf(page, "e1").fill("水をコップに注ぐ音");
  await rightOf(page, "e2").selectOption("");
  await byId(page, "tell-memo").fill(MEMO.replace("缶を開ける", "缶ジュースを開ける"));
  await expect(textOf(page, "e2")).toHaveValue("缶ジュースを開ける");
  await expect(textOf(page, "e1")).toHaveValue("水をコップに注ぐ音");
  await expect(rightOf(page, "e2")).toHaveValue("");
  expect(await figsOf(page, sv)).toEqual([]);                                           // so far it is only a proposal
  await apply.click();
  await settled(page);
  await expect(cards(page)).toHaveCount(8);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => [d.of[0], d.stimulus[d.of[0]], d.mark.join(), d.right]).slice(0, 3))).toEqual([
    ["e1", "水をコップに注ぐ音", "e1=o7", true], ["e2", "缶ジュースを開ける", "", false], ["e3", "ガラスが割れる", "e3=o1", true]]);
  expect(await plainText(page.locator(".toast"))).toContain("8問に音の説明を入れました。図を8個作りました。");
  expect(await plainText(cards(page).first().locator(".sv-fig-played"))).toContain("水をコップに注ぐ音");
  await byId(page, "fig-untell").click();
  await expect(cards(page)).toHaveCount(0);

  // The notes are still there. Figures only where there are any: nothing is made of a question without one
  await byId(page, "fig-tell").click();
  await expect(byId(page, "tell-memo")).toHaveValue(/缶ジュース/);
  await expect(textOf(page, "e1")).toHaveValue("水を注ぐ");
  await byId(page, "fig-tell-make").uncheck();
  await expect(apply).toBeDisabled();
  await byId(page, "tell-cancel").click();
  await settled(page);
  await byId(page, "fig-bar-heads").click();
  await page.locator('.menu.open [data-testid="fig-bar-head"]').first().click();       // ① only
  await byId(page, "fig-tell").click();
  await reads(apply, "すべて反映（4問）");
  await apply.click();
  await expect(cards(page)).toHaveCount(4);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => Object.values(d.stimulus)[0]))).toEqual(["水を注ぐ", "缶ジュースを開ける", "ガラスが割れる", "鳥のさえずり"]);
  await byId(page, "fig-untell").click();                                               // the figures were there before
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => Object.keys(d.stimulus).length))).toEqual([0, 0, 0, 0]);
  expect(asked).toEqual([]);
});

test("after class, with a survey put together from templates: from the notes to a picture of each part in a few presses", async ({ page, baseURL }) => {
  await openFigures(page, await handOut(page, baseURL, { form: COMBINED }));
  await byId(page, "fig-tell").click();
  // Under the names of its parts the numbers begin again: 1番 to 4番 are rows of the grid here, and questions there
  await byId(page, "tell-memo").fill(`まず聴いてみる\n1番と2番は純音、3番と4番は周波数が上がる音です。\n環境音クイズ\n${MEMO}`);
  await expect(textOf(page, "e8")).toHaveValue("時計（8チャンネルの雑音駆動音声）");
  for (const [i, s] of ["純音", "純音", "周波数が上がる音", "周波数が上がる音"].entries()) await expect(textOf(page, "g1.r" + i)).toHaveValue(s);
  await byId(page, "tell-apply").click();
  await settled(page);
  await byId(page, "fig-sheets").click();
  const names = ["まず聴いてみる（第11回）", "音韻修復（第11回）", "環境音クイズ（第11回）"], pic = byId(page, "sheet-picture"), got = [];
  await expect.poll(async () => (await byId(page, "sheet-sections").locator("label > span").allTextContents()).map(plain)).toEqual(names);
  const said = await words(pic);
  expect(said.slice(0, 2)).toEqual([CLASS, names[0]]);                                  // its name stands there once, below that of the survey
  expect(said.filter(s => s.includes("まず聴いてみる"))).toHaveLength(1);
  expect(said.join("").match(/周波数が上がる音/g)).toHaveLength(2);
  page.on("download", d => got.push(d.suggestedFilename().normalize("NFC")));
  await byId(page, "sheet-all").click();
  await expect.poll(() => got.length, { timeout: 12_000 }).toBe(3);
  expect(got.map(n => n.split("_").slice(0, 2))).toEqual(names.map(n => ["第11回聴覚心理学", n]));
});

test("the AI of the server: it gets the notes and nothing of the students, and what the teacher wrote stays", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL), sent = [];
  let reply = { status: 200, json: { items: [
    { id: "g1.r1", stimulus: "純音の途切れに雑音を重ねた音", answer: [], fresh: [] }, { id: "e1", stimulus: "水を注ぐ音", answer: ["o7"], fresh: [] },
    { id: "e3", stimulus: "ガラスが割れる音", answer: ["o1"], fresh: [] }, { id: "e6", stimulus: "廊下の足音", answer: ["o0"], fresh: ["廊下"] }], unknown: ["Q40"], model: "x", left: 7 } };
  await page.route("**/v1/sessions/*/stimuli", route => { sent.push(JSON.parse(route.request().postData())); return route.fulfill(reply); });
  await openFigures(page, sv);
  await byId(page, "fig-tell").click();
  await byId(page, "tell-ai").click();
  await reads(byId(page, "tell-status"), "先に、メモを書くか貼り付けてください。");
  expect(sent).toEqual([]);
  await byId(page, "tell-memo").fill(MEMO);
  await expect(textOf(page, "e3")).toHaveValue("ガラスが割れる");
  await textOf(page, "e3").fill("コップが割れる音");
  await byId(page, "tell-ai").click();
  await expect(textOf(page, "e1")).toHaveValue("水を注ぐ音");
  expect(sent).toEqual([{ key: sv.key, memo: MEMO, lang: "ja" }]);                      // no answers of students, and no word of the questions either
  const said = await plainText(byId(page, "tell-status"));
  for (const s of ["AI の案を3問に入れました", "すでに説明や正解がある1問は、そのままにしました", "次の設問は、このアンケートにありません：Q40"]) expect(said).toContain(s);
  expect(await plainText(byId(page, "tell-note"))).toContain("本日あと7回");
  await expect(textOf(page, "e2")).toHaveValue("缶を開ける");                               // left out by the AI: as its number says
  expect(await plainText(byId(page, "tell-row-e6"))).toContain("メモにない言葉があります（廊下）。確かめてください。");
  await expect(textOf(page, "g1.r1")).toHaveValue("純音の途切れに雑音を重ねた音");
  await expect(textOf(page, "e3")).toHaveValue("コップが割れる音");
  await reads(byId(page, "tell-row-e3").locator(".sv-tell-offer .ugc"), "案：ガラスが割れる音");
  await byId(page, "tell-use-e3").click();
  await expect(textOf(page, "e3")).toHaveValue("ガラスが割れる音");
  await reads(byId(page, "tell-apply"), "すべて反映（9問）");
  await byId(page, "tell-apply").click();
  await expect(cards(page)).toHaveCount(9);
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => d.of[0]))).toEqual(["g1", ...IDS]);
  await expect.poll(() => figsOf(page, sv).then(l => l[0].stimulus)).toEqual({ "g1.r1": "純音の途切れに雑音を重ねた音" });

  // What stands under a figure already is not replaced; no AI on this server leads to the other way
  reply = { status: 200, json: { items: [{ id: "e1", stimulus: "蛇口の水", answer: ["o0"], fresh: [] }], unknown: [], model: "x", left: 6 } };
  await byId(page, "fig-tell").click();
  await expect(textOf(page, "e1")).toHaveValue("水を注ぐ音");
  await byId(page, "tell-ai").click();
  await reads(byId(page, "tell-row-e1").locator(".sv-tell-offer .ugc"), "案：蛇口の水 正解の案：足音");
  await expect(textOf(page, "e1")).toHaveValue("水を注ぐ音");
  await expect(byId(page, "tell-way")).toBeHidden();
  reply = { status: 501, json: { error: "no_ai" } };
  await byId(page, "tell-ai").click();
  await reads(byId(page, "tell-status"), "このサーバーでは AI を利用できません。下の方法で、ほかの AI に頼めます。");
  await expect(byId(page, "tell-way")).toBeVisible();
});

test("another AI: the request is copied, and its reply, pasted back, fills the table", async ({ page, baseURL }) => {
  await page.addInitScript(() => { navigator.clipboard.writeText = async s => { window.copied = s; }; });
  const sv = await handOut(page, baseURL);
  await openFigures(page, sv);
  await byId(page, "fig-tell").click();
  await byId(page, "tell-memo").fill("音の説明はスライドのとおり");
  await byId(page, "tell-other").click();
  await expect.poll(() => page.evaluate(() => window.copied || "")).toContain("音の説明はスライドのとおり");
  const copied = await page.evaluate(() => window.copied);
  for (const s of ["【環境音クイズ】", "Q4：① 1番", "Q11：② 8番", "ガラスが割れる", "雑音なし・途切れあり", '"stimuli"']) expect(copied).toContain(s);
  for (const s of ["天気がよい", "散歩", "さっぽろ", sv.key, sv.sid]) expect(copied).not.toContain(s);
  await expect(byId(page, "tell-way")).toBeVisible();
  expect(await plainText(byId(page, "tell-copied"))).toContain("依頼文をコピーしました。");
  const reply = byId(page, "tell-reply"), status = byId(page, "tell-status");
  await reply.fill(copied);
  await expect.poll(() => plainText(status)).toContain("これは、コピーした依頼文です。");
  await reply.fill("すみません、設問を教えてください。");
  await expect.poll(() => plainText(status)).toContain("返事を読み取れませんでした。");
  await reply.fill('はい。\n```json\n{ "stimuli": [{ "q": "Q4", "row": "", "stimulus": "<img src=x onerror=alert(1)>水", "answer": "水を注ぐ" }, { "q": "Q1", "row": "3番", "stimulus": "短い途切れ", "answer": "" }] }\n```');
  await expect.poll(() => plainText(status)).toContain("返事から2問分を読み取りました。");
  await expect(textOf(page, "e1")).toHaveValue("<img src=x onerror=alert(1)>水");
  await expect(textOf(page, "g1.r2")).toHaveValue("短い途切れ");
  await byId(page, "tell-apply").click();
  await expect(cards(page)).toHaveCount(2);
  expect(await plainText(cards(page).last().locator(".sv-fig-played p"))).toBe("<img src=x onerror=alert(1)>水");      // only ever text
  expect(await page.locator(".sv-figs img").count()).toBe(0);
});

test("an agent on the page puts what was played under the figures, and gets no answer of a student", async ({ page, baseURL }) => {
  const sv = await handOut(page, baseURL);
  await openFigures(page, sv);
  await byId(page, "tab-each").click();
  const got = await page.evaluate(() => window.psychoacousticsSurvey.getQuestions());
  expect([got.ok, got.questions.length, got.questions[3].title]).toEqual([true, 11, "① 1番"]);
  expect(JSON.stringify(got)).not.toMatch(/天気がよい|"n"|24/);
  const r = await page.evaluate(() => window.psychoacousticsSurvey.setStimuli([{ q: "Q4", stimulus: "水を注ぐ音", answer: "水を注ぐ" }, { q: "Q5", stimulus: "缶を開ける音" }]));
  expect(r).toEqual({ ok: true, set: 2, figuresMade: 2 });
  await expect(cards(page)).toHaveCount(2);                                             // the tab of the figures comes to the front
  await expect.poll(() => figsOf(page, sv).then(l => l.map(d => [d.stimulus[d.of[0]], d.mark.join()]))).toEqual([["水を注ぐ音", "e1=o7"], ["缶を開ける音", ""]]);
  const kept = await page.evaluate(() => window.psychoacousticsSurvey.setStimuli([{ q: "Q4", stimulus: "蛇口の水" }]));
  expect([kept.set, kept.kept]).toEqual([0, ["Q4"]]);
  expect(kept.keptNote).toMatch(/^これらの設問には、すでに/);                                // without the marks for line breaks
  await byId(page, "fig-untell").click();
  await expect(cards(page)).toHaveCount(0);
});

test("on a phone, in English: the dialogs fit the screen, and the button to save stays in sight", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const sv = await handOut(page, baseURL);
  await page.goto("./");
  await page.evaluate(() => localStorage.setItem("pc.lang", JSON.stringify("en")));
  await openFigures(page, sv);
  await noOverflow(page);
  await byId(page, "fig-sheets").click();
  const dlg = byId(page, "sheet-dialog");
  await byId(page, "sheet-sections").locator("label").nth(2).click();
  await noOverflow(page, '[data-testid="sheet-dialog"]');
  await expect(byId(page, "sheet-save")).toBeInViewport({ ratio: 1 });
  await dlg.evaluate(n => n.scrollTo(0, n.scrollHeight));
  await expect(byId(page, "sheet-save")).toBeInViewport({ ratio: 1 });
  await expect(byId(page, "sheet-svg")).toBeInViewport({ ratio: 1 });
  await byId(page, "sheet-close").click();
  await byId(page, "fig-bar-make").click();
  await noOverflow(page);
  await byId(page, "fig-bar-style").click();
  await noOverflow(page, '[data-testid="style-dialog"]');
  await expect(byId(page, "style-apply")).toBeInViewport({ ratio: 1 });
  expect(await plainText(byId(page, "style-apply"))).toBe("Change 8 figures");
  await page.keyboard.press("Escape");
  await expect(byId(page, "style-dialog")).toHaveCount(0);
  await byId(page, "fig-tell").click();
  await byId(page, "tell-memo").fill(MEMO);
  await expect(textOf(page, "e8")).toHaveValue(/時計/);
  await noOverflow(page, '[data-testid="tell-dialog"]');
  await byId(page, "tell-dialog").evaluate(n => n.scrollTo(0, 0));
  await expect(byId(page, "tell-apply")).toBeInViewport({ ratio: 1 });
  expect(await plainText(byId(page, "tell-apply"))).toBe("Apply all (8)");
  await byId(page, "tell-every").click();
  await noOverflow(page, '[data-testid="tell-dialog"]');
  // The rows of a grid are set in; their fields end where all others do
  await expect(textOf(page, "g1.r0")).toBeVisible();
  expect(new Set(await byId(page, "tell-dialog").locator(".sv-tell-row > textarea").evaluateAll(all => all.map(n => Math.round(n.getBoundingClientRect().right)))).size).toBe(1);
});

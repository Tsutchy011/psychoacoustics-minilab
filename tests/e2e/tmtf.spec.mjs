// The TMTF page (experiments/tmtf/) in real browsers: the map of sounds, a run of 18 questions, stopping and going on, the
// student's own TMTF, what is sent, and the class results on the teacher's page. The staircase and the threshold are
// calculated in logic.js (server/test/tmtf.test.mjs); here a stand-in for Web Audio writes down what is played, and the
// test moves the clock, so that a run of 90 s takes no time.   npm run test:e2e
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { faintWords } from "./fixtures/contrast.mjs";
import { RATES, SEC, N, ASK_AT, startsOf, mOf, dbOf, newRun, step, estimate, resultString, chanceRight } from "../../experiments/tmtf/logic.js";

const plain = s => s.replace(/[\u200b\u2060]/g, "").replace(/\u00a0/g, " ").trim();
const plainText = async locator => plain(await locator.evaluate(n => n.textContent));
const WIDE = '"DejaVu Sans", Verdana, sans-serif';       // a wide system font, as on Linux and Windows

/** 18 answers of a listener with this threshold: the likelier answer every time, wrong now and then near the threshold. */
function answersOf(f, thr) {
  const run = newRun(f);
  for (let i = 0; i < N; i++) step(run, chanceRight(dbOf(run.k), thr) > 0.55 + 0.3 * (i % 3 === 2));
  return run.trials;
}
const saved = ths => ({ res: Object.fromEntries(Object.entries(ths).map(([f, thr]) => [f, answersOf(+f, thr)])) });
const FULL = saved({ 4: -25, 16: -24, 64: -20, 256: -11 });
/** The longest words: two-figure percentages, and a rate at which even 100% was not surely heard. */
const LONG = { res: { ...saved({ 4: -18, 16: -17, 64: -9 }).res, 256: Array.from({ length: N }, () => [0, 0]) } };

/**
 * Open the page with a stand-in for Web Audio. "Random" numbers are always `chance`: the noise is then the same value all
 * the time, so that a sound is nothing but its amplitude, from which the depth of its modulation can be read; and
 * `chance` (0.1, 0.5, 0.9) says which interval is the modulated one (1st, 2nd, 3rd).
 */
async function open(page, { path = "experiments/tmtf/", results = null } = {}) {
  await page.addInitScript(kept => {
    if (kept && !sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem("pc.exp.tmtf", JSON.stringify(kept)); }
    window.chance = 0.5;
    Math.random = () => window.chance;
    window.sounds = [];
    const param = () => ({ value: 0, setTargetAtTime() {} });
    /** The depth in each part of 0.75 s, without its ramps: (highest − lowest) / (highest + lowest) */
    const depths = ({ d, fs }) => {
      const n = Math.round(0.75 * fs), out = [];
      for (let at = 0; at + n <= d.length; at += n) {
        const a = d.slice(at + 0.05 * fs, at + 0.7 * fs).map(Math.abs), top = Math.max(...a), low = Math.min(...a);
        out.push(Math.round((top - low) / (top + low) * 1000) / 1000);
      }
      return out;
    };
    window.AudioContext = class {
      constructor() { this.state = "running"; this.sampleRate = 8000; this.destination = {}; this.t0 = performance.now(); }
      get currentTime() { if (!window.held) this.now = (performance.now() - this.t0) / 1000; return this.now; }
      resume() { return Promise.resolve(); }
      createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
      createBuffer(c, n, fs) { const d = new Float32Array(n); return { d, fs, getChannelData: () => d }; }
      createBufferSource() {
        const s = { connect() {}, start: t => window.sounds.push({ t, loop: s.loop, depths: s.loop ? [] : depths(s.buffer), s }), stop() { s.cut = true; } };
        return s;
      }
    };
  }, results);
  await page.clock.install();
  await page.goto(path);
  await expect(page.locator("#answers button")).toHaveCount(3);
}
const press = (page, id) => page.getByTestId(id).click();
const answers = page => page.locator("#answers button");
const status = page => plainText(page.locator("#status"));
const mapStatus = page => plainText(page.locator("#mapStatus"));
/** What was played since the last call: [{ t, loop, depths }] */
const played = page => page.evaluate(() => window.sounds.splice(0).map(({ t, loop, depths }) => ({ t, loop, depths })));
const rate = (page, f) => page.getByTestId("rate-" + f);
const leave = (page, hidden) => page.evaluate(h => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

/** The answers open when the three noises are over (their timer starts a moment after the press). */
async function asked(page) {
  await page.clock.runFor(Math.ceil(ASK_AT * 1000));
  const first = answers(page).first();
  for (let i = 0; i < 60 && (await first.getAttribute("aria-disabled")) !== "false"; i++) await page.clock.runFor(50);
  await expect(first).toHaveAttribute("aria-disabled", "false");
}
/** Answer the questions of a run in turn ("o" right, "x" wrong). The run is under way, its first noises are sounding. */
async function answerAll(page, marks) {
  for (const m of marks) {
    await asked(page);
    await press(page, m === "o" ? "answer-2" : "answer-3");          // the 2nd interval is the modulated one (chance 0.5)
    await page.clock.runFor(1450);
  }
}

test("the map: a square plays without and with modulation in turn, twice each, and says what to listen for", async ({ page }) => {
  await open(page);
  const heads = page.locator(".step h2");
  expect(await Promise.all([0, 1, 2, 3].map(i => plainText(heads.nth(i))))).toEqual(["1音量の調整", "2変調の聞き比べ", "3変調検知閾の測定", "4結果"]);
  await expect(page.locator(".cell")).toHaveCount(24);
  await press(page, "cell-4-100");
  const [first] = await played(page);
  expect(first.depths).toEqual([0, 1, 0, 1]);
  expect(await mapStatus(page)).toBe("1秒間に4回の変化です。大きさの変化を、1回ずつ追うことができます。");
  expect(await plainText(page.locator("#chosen"))).toBe("4 Hz・変調深度 100%");
  await expect(page.getByTestId("cell-4-100")).toHaveAttribute("aria-pressed", "true");
  // The two waveforms light up with the sound
  const lit = () => page.locator(".wave.on").evaluateAll(ns => ns.map(n => n.id));
  await page.clock.runFor(300);
  expect(await lit()).toEqual(["wave0"]);
  await page.clock.runFor(750);
  expect(await lit()).toEqual(["wave1"]);
  await page.clock.runFor(2300);
  expect(await lit()).toEqual([]);
  await expect(page.locator(".cell[aria-pressed=true]")).toHaveCount(0);
  // A shallower one: how much the amplitude changes
  await press(page, "cell-64-25");
  expect((await played(page))[0].depths.map(m => Math.round(m * 100))).toEqual([0, 25, 0, 25]);
  expect(await mapStatus(page)).toBe("振幅は、平均の0.75倍から1.25倍の間で変化します。変調のない雑音との違いが分かりますか。");
  // Another square cuts the one that sounds; so does the test sound, and the other way round
  await press(page, "cell-256-3");
  expect(await page.evaluate(() => window.sounds[0].s.cut)).toBeUndefined();
  await press(page, "test-sound");
  expect(await page.evaluate(() => window.sounds.map(q => [q.loop, !!q.s.cut]))).toEqual([[false, true], [true, false]]);
  expect(await plainText(page.getByTestId("test-sound"))).toBe("テスト音を停止");
  await press(page, "cell-16-50");
  expect(await plainText(page.getByTestId("test-sound"))).toBe("テスト音を再生");
  // The keyboard: one stop of the Tab key, arrow keys inside
  await expect(page.locator(".cell[tabindex='0']")).toHaveCount(1);
  await page.getByTestId("cell-16-50").focus();
  for (const [key, id] of [["ArrowRight", "cell-64-50"], ["ArrowDown", "cell-64-100"], ["ArrowDown", "cell-64-100"], ["ArrowLeft", "cell-16-100"]]) {
    await page.keyboard.press(key);
    await expect(page.getByTestId(id)).toBeFocused();
  }
  // How a TMTF usually looks is not told before the student has one
  await expect(page.locator("#doneNote")).toBeHidden();
  await expect(page.locator("#plot [stroke-dasharray], #key span, .over path")).toHaveCount(0);
});

test("a run: three noises, one of them modulated; the depth follows the answers; 18 questions give the threshold", async ({ page }) => {
  test.slow();
  await open(page);
  expect(await status(page)).toBe("4 Hz から始めます。［開始］を押してください。");
  const marks = "oooxooxooxoxoooxoo", run = newRun(4), CHANCE = [0.1, 0.5, 0.9];
  await page.evaluate(c => { window.chance = c; }, CHANCE[0]);
  await press(page, "start");
  await expect(rate(page, 16)).toBeDisabled();
  for (let i = 0; i < N; i++) {
    const right = i % 3, depth = mOf(run.k);
    expect(await plainText(page.locator("#progress"))).toBe(`4 Hz：${i + 1} / 18 問`);
    // Pressing while the noises sound does nothing
    await expect(answers(page).first()).toHaveAttribute("aria-disabled", "true");
    await answers(page).nth(right).evaluate(b => b.click());
    await asked(page);
    const sounds = await played(page), t0 = sounds[0].t;
    expect(sounds).toHaveLength(3);
    sounds.forEach((q, j) => {
      expect(q.t - t0).toBeCloseTo(startsOf[j] - startsOf[0], 6);
      expect(q.depths).toHaveLength(1);
      expect(Math.abs(q.depths[0] - (j === right ? depth : 0)), `question ${i + 1}, noise ${j + 1}`).toBeLessThan(0.01);
    });
    await page.evaluate(c => { window.chance = c; }, CHANCE[(i + 1) % 3]);       // where the next one will be
    const ok = marks[i] === "o", { feedback } = step(run, ok), pick = ok ? right : (right + 1) % 3;
    if (i % 2) await page.keyboard.press(String(pick + 1)); else await answers(page).nth(pick).click();
    await expect(answers(page).nth(pick)).toHaveClass(/picked/);
    // Right or wrong: only in the first part of the run
    expect(await plainText(page.locator("#feedback"))).toBe(!feedback ? "" : ok ? "正解" : `不正解（正答は${right + 1}番目）`);
    await expect(page.locator("#answers .right")).toHaveCount(feedback ? 1 : 0);
    await page.clock.runFor(feedback && !ok ? 1420 : 670);
  }
  expect(await status(page)).toBe("4 Hz の測定が終了しました。次は 16 Hz です。［開始］を押してください。");
  await expect(rate(page, 4)).toHaveClass(/done/);
  await expect(rate(page, 16)).toHaveAttribute("aria-pressed", "true");
  const value = `4Hz:${estimate(run.trials).toFixed(1)}dB`;
  await expect(page.locator("#send .value")).toHaveText(value);
  // Every answer is a dot in the chart: filled when right
  await expect(page.locator('#plot circle[r="7"]')).toHaveCount(1);
  await expect(page.locator('#plot circle:not([r="7"])')).toHaveCount(N);
  await page.reload();
  await expect(page.locator("#send .value")).toHaveText(value);
});

test("leaving the page, going on, stopping, and an audio clock that stands still", async ({ page }) => {
  await open(page);
  const start = page.getByTestId("start"), abort = page.getByTestId("abort");
  await expect(abort).toBeDisabled();
  await start.click();
  await answerAll(page, "oo");
  await played(page);
  // Left while the noises sound: they stop, and the same question comes again
  await leave(page, true);
  await leave(page, false);
  expect(await status(page)).toBe("他の画面に移動したため、再生を停止しました。［再開］を押すと、3問目から続けます。");
  await page.clock.runFor(20000);
  expect(await played(page)).toEqual([]);
  expect(await plainText(start)).toBe("再開");
  await start.click();
  await asked(page);
  expect((await played(page))[1].depths[0]).toBeCloseTo(0.25, 2);
  // Left while the answer is awaited: it can still be given
  await leave(page, true);
  await leave(page, false);
  await expect(answers(page).first()).toHaveAttribute("aria-disabled", "false");
  await press(page, "answer-2");
  await page.clock.runFor(700);
  expect(await plainText(page.locator("#progress"))).toBe("4 Hz：4 / 18 問");
  // During a run neither the map nor the test sound plays
  await played(page);
  await press(page, "cell-4-100");
  await press(page, "test-sound");
  expect(await played(page)).toEqual([]);
  expect(await mapStatus(page)).toBe("測定中です。聞き比べる場合は、先に測定を中断してください。");
  expect(await plainText(page.locator("#testStatus"))).toBe("測定中はテスト音を再生できません。中断してから再生してください。");
  // A phone call holds the clock of the audio
  await page.evaluate(() => { window.held = true; });
  await page.clock.runFor(3000);
  expect(await status(page)).toBe("音の再生を開始できませんでした。［再開］を押すと、4問目から続けます。");
  await page.evaluate(() => { window.held = false; });
  // Stopping leaves nothing behind
  await abort.click();
  expect(await status(page)).toBe("中断しました。この変調周波数の記録は保存されません。［開始］を押すと、1問目から測定します。");
  await expect(rate(page, 4)).toBeEnabled();
  await expect(page.locator("#rates .done")).toHaveCount(0);
  await start.click();
  await page.clock.runFor(500);
  expect(await plainText(page.locator("#progress"))).toBe("4 Hz：1 / 18 問");
  // Left just after the last answer: the result is there
  await answerAll(page, "o".repeat(N - 1));
  await asked(page);
  await press(page, "answer-2");
  await leave(page, true);
  await leave(page, false);
  await expect(page.locator("#send .value")).toHaveText("4Hz:-36dB");       // everything right: shallower than the task can show
  await expect(rate(page, 4)).toHaveClass(/done/);
});

test("all four rates: the own TMTF with its words, on narrow screens, in both languages and themes; measuring again and clearing", async ({ page }) => {
  await open(page, { results: FULL });
  const value = resultString(FULL), th = f => estimate(FULL.res[f]);
  await expect(page.locator("#send .value")).toHaveText(value);
  await expect(page.locator("#doneNote")).toBeVisible();
  await expect(page.locator("#todo")).toBeHidden();
  expect(await status(page)).toContain("4つの変調周波数とも測定済みです");
  expect(await mapStatus(page)).toContain("オレンジ色の線が、測定した TMTF です");
  expect(await plainText(page.locator("#mine"))).toMatch(/^変調検知閾は、4 Hz で約\d+%、256 Hz で約\d+%でした。256 Hz の変調の検知には、4 Hz の約[\d.]+倍の変調深度が必要でした。$/);
  const rows = (await page.locator("#table tbody tr").evaluateAll(rs => rs.map(r => [...r.cells].map(c => c.textContent)))).map(r => r.map(plain));
  expect(rows.map(r => r[0])).toEqual(RATES.map(f => `${f} Hz`));
  expect(rows.map(r => r[2])).toEqual(RATES.map(f => `−${Math.abs(Math.round(th(f)))} dB`));
  // The chart lies like the map: the deeper the modulation has to be, the lower the point
  const ys = await page.locator('#plot circle[r="7"]').evaluateAll(cs => cs.map(c => +c.getAttribute("cy")));
  RATES.slice(1).forEach((f, i) => expect(Math.sign(ys[i + 1] - ys[i])).toBe(Math.sign(th(f) - th(RATES[i]))));
  expect(ys[3]).toBeGreaterThan(ys[0] + 40);
  await expect(page.locator("#plot [stroke-dasharray]")).toHaveCount(1);
  await expect(page.locator(".over .own")).not.toHaveCount(0);
  await press(page, "to-map");
  await expect(page.getByTestId("cell-4-100")).toBeFocused();

  // Nothing sticks out of the page, a button or the chart, and no two words of the chart lie on each other
  await eachWidth(page, crowded);
  for (const theme of ["dark", "light"]) {
    await page.evaluate(v => { localStorage.setItem("pc.theme", v); }, theme);
    await page.reload();
    await expect(page.locator("#doneNote")).toBeVisible();
    // (words in the accent colour stand at 4.0 to 4.4 : 1 on the paler grounds, as on every page: tests/e2e/colours.spec.mjs)
    expect((await faintWords(page)).filter(x => !([x.front, x.back].includes("#e04b0b") && x.ratio >= 4)), theme).toEqual([]);
  }

  // Measuring one rate again: the earlier result stays until the new one is complete
  await rate(page, 256).click();
  expect(await status(page)).toBe("256 Hz を選びました。［開始］を押すと、測定し直します。");
  await press(page, "start");
  await answerAll(page, "ox");
  await press(page, "abort");
  await expect(page.locator("#send .value")).toHaveText(value);
  // Clearing asks first
  await press(page, "clear");
  await press(page, "clear-no");
  await expect(page.locator("#rates .done")).toHaveCount(4);
  await press(page, "clear");
  await press(page, "clear-yes");
  await expect(page.locator("#rates .done")).toHaveCount(0);
  await expect(page.locator("#doneNote")).toBeHidden();
  await expect(page.locator("#plot [stroke-dasharray], .over path")).toHaveCount(0);
  await expect(page.locator("#send .value")).not.toContainText("dB");
});

/** What sticks out of the page, of a button or of the chart, and which words of the chart lie on each other. */
const crowded = page => page.evaluate(() => {
  const box = document.querySelector("#plot svg").getBoundingClientRect(), words = [...document.querySelectorAll("#plot text")].map(n => [n.textContent, n.getBoundingClientRect()]);
  const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 5;
  return {
    page: document.documentElement.scrollWidth - innerWidth,
    inside: [...document.querySelectorAll(".step .btn, .cell, .map .lab, .map .col, .wave, .tablewrap")].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent || n.dataset.testid),
    cut: words.filter(([, r]) => r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1).map(([s]) => s),
    meet: words.flatMap(([s, r], i) => words.slice(i + 1).filter(([, q]) => meet(r, q)).map(([q]) => s + " | " + q)),
  };
});
const ROOM = { page: 0, inside: [], cut: [], meet: [] };
async function eachWidth(page, look) {
  for (const [width, font] of [[375, ""], [375, WIDE], [320, ""], [320, WIDE], [1000, ""]]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(f => { f ? document.documentElement.style.setProperty("--font-body", f) : document.documentElement.style.removeProperty("--font-body"); }, font);
    for (const l of ["en", "ja"]) {
      await page.locator(`[data-lang-btn=${l}]`).click();
      await page.clock.runFor(300);
      expect(await look(page), `${l} ${width} ${font}`).toEqual(ROOM);
    }
  }
}

test("a rate that was not surely heard even at 100% is named, and the longest words have room under the chart", async ({ page }) => {
  await open(page, { results: LONG });
  expect(await plainText(page.locator("#mine"))).toBe("256 Hz では、変調深度 100% でも回答が定まりませんでした。静かな場所で、もう一度測定してください。");
  expect((await page.locator("#table tbody tr").last().locator("td").allTextContents()).map(plain)).toEqual(["256 Hz", "100%超", "—"]);
  await expect(page.locator("#send .value")).toContainText("256Hz:0dB");
  await eachWidth(page, crowded);
});

/** An experiment handed out on the local server (never the public one): { sid, key }. */
async function handOut(page, baseURL) {
  const res = await page.request.post(new URL("v1/sessions", baseURL).href, {
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    data: JSON.stringify({ days: 1, exp: "tmtf", config: { title: "第7回 聴覚心理学", lang: "ja", link: { mode: "none" } } }),
  });
  expect(res.ok()).toBe(true);
  return res.json();
}

test("in a class: some of the rates can be sent, and the page says which are missing", async ({ page, baseURL }) => {
  const { sid, key } = await handOut(page, baseURL), two = { res: { 4: FULL.res[4], 64: FULL.res[64] } };
  await open(page, { path: `experiments/tmtf/?s=${sid}`, results: two });
  expect(await plainText(page.locator("#todo"))).toBe("未測定の変調周波数：16・256 Hz");
  await expect(page.locator("#doneNote")).toBeHidden();
  await page.locator("#send .btn.primary").click();
  await expect(page.locator("#send [role=status]")).toContainText("送信しました");
  await page.goto(`share.html#s=${sid}&k=${key}`);
  await expect(page.locator("#tbl tbody tr")).toHaveCount(4);
  expect((await page.locator("#tbl tbody tr td:nth-child(2)").allTextContents()).map(plain)).toEqual(["1", "0", "1", "0"]);
});

test("class results: the line of the class falls as in the student's own chart; table, CSV and pictures", async ({ page, baseURL }) => {
  const { sid, key } = await handOut(page, baseURL);
  const values = ["4Hz:-26.0dB, 16Hz:-25.0dB, 64Hz:-20.0dB, 256Hz:-12.0dB", "4Hz:-24.0dB, 16Hz:-23.0dB, 64Hz:-19.0dB, 256Hz:0dB", "4Hz:-25.0dB"];
  for (const [i, value] of values.entries()) {
    expect((await page.request.post(new URL(`v1/sessions/${sid}/submit`, baseURL).href, {
      headers: { "Content-Type": "text/plain;charset=UTF-8" }, data: JSON.stringify({ device: "device-number-" + i, value }),
    })).ok(), value).toBe(true);
  }
  await page.goto(`share.html#s=${sid}&k=${key}`);
  const line = page.locator('#chart svg polyline[stroke-width="3"]');
  await expect(line).toHaveCount(1);
  const ys = (await line.getAttribute("points")).split(" ").map(p => +p.split(",")[1]);
  expect(ys).toHaveLength(4);
  ys.slice(1).forEach((y, i) => expect(y).toBeGreaterThan(ys[i]));
  await expect(page.locator("#chart svg")).toContainText("文献の目安");
  const row = async i => (await page.locator("#tbl tbody tr").nth(i).locator("td").allTextContents()).map(plain);
  expect(await row(0)).toEqual(["4 Hz", "3", "−25 dB(中央値)", "—", "−26〜−24 dB"]);
  expect(await row(3)).toEqual(["256 Hz", "2", "−6 dB(中央値)", "—", "−12〜0 dB"]);
  expect(await plainText(page.locator(".result-words-text"))).toBe(
    "変調検知閾（変調深度）の中央値は、4 Hz で約6%（−25 dB）、16 Hz で約6%（−24 dB）、64 Hz で約11%（−19 dB）、256 Hz で約50%（−6 dB）でした。256 Hz の変調の検知には、4 Hz の約8.9倍の変調深度が必要でした。");
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#saveCsv").click()]);
  const csv = (await readFile(await file.path(), "utf8")).split("\r\n");
  expect(csv).toContain("4 Hz,3,-25,中央値,,,-26,-24");
  expect(csv).toContain(`2,"${values[1]}"`);
  await Promise.all([page.waitForEvent("download"), page.locator("#savePng").click()]);
  await Promise.all([page.waitForEvent("download"), page.locator("#saveReport").click()]);
  for (const font of ["", WIDE]) {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.evaluate(f => { f ? document.documentElement.style.setProperty("--font-body", f) : document.documentElement.style.removeProperty("--font-body"); }, font);
    for (const l of ["en", "ja"]) {
      await page.locator(`[data-lang-btn=${l}]`).first().click();
      const over = await page.evaluate(() => {
        const box = document.querySelector("#chart svg").getBoundingClientRect();
        return {
          page: document.documentElement.scrollWidth - innerWidth,
          chart: [...document.querySelectorAll("#chart text")].filter(n => { const r = n.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1; }).map(n => n.textContent),
        };
      });
      expect(over, `${l} ${font}`).toEqual({ page: 0, chart: [] });
    }
  }
});

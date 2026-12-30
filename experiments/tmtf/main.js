// TMTF, as in the class version (exp_tmtf.html, 2026-12-31): a map of modulated noises to listen to (rate across, depth
// down), then the threshold at each rate (three intervals, 2-down 1-up), then the student's own TMTF, which lies like the
// map. The sounds and the procedure are in logic.js.

import { t, initLangButtons, plain, lang } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette, FONT } from "../../js/charts.js";
import { text } from "../../js/svg-text.js";
import { signed } from "../../js/stats.js";
import {
  RATES, MAP, SEC, LEVEL, POOL_N, N, N_ALT, startsOf, ASK_AT,
  mOf, dbOf, percent, typical, noisePool, samplesOf, fillNoise, trialPlan,
  newRun, step, beyond, remaining, thresholds, resultString, readSaved,
} from "./logic.js";

const KEY = "pc.exp.tmtf";
// Words that belong to a number (written out in full so that every key can be found in the dictionaries)
const FEEL = { 4: "tmtf.feel.4", 16: "tmtf.feel.16", 64: "tmtf.feel.64", 256: "tmtf.feel.256" };
const ANSWERS = ["tmtf.ans.1", "tmtf.ans.2", "tmtf.ans.3"];
const ABOUT = { over: "tmtf.about.over", under: "tmtf.about.under", "": "tmtf.about.p" };
const SHORT = { over: "tmtf.short.over", under: "tmtf.short.under", "": "tmtf.short.p" };
const [SLOWEST, FASTEST] = [RATES[0], RATES.at(-1)];
const LOW_ROW = MAP.length - 1;                 // the row of 100%

await loadSpec("tmtf");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved results (finished rates only: a stopped run leaves nothing) ----
let st = readSaved(store.get(KEY));
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- lines of words, kept as [key, vars] pairs, so that a change of language draws them again ----
const said = new Map();
function say(at, ...m) { said.set(at, m); paintSaid(at); }
const sentence = m => m.map(([key, vars]) => t(key, vars)).join(lang() === "ja" ? "" : " ");
const paintSaid = at => { $(at).textContent = sentence(said.get(at)); };

// ---- audio ----
let ctx = null, pool = null, bus = null, srcs = [];
let queue = [], ticker = 0, clock = 0, clockAt = 0;
const gain = db => Math.pow(10, db / 20);
function audio() {
  // Play although the ring/silent switch of an iPhone is on silent (Safari 16.4 and later)
  try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback"; } catch { /* not there */ }
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  if (!pool) pool = noisePool();
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
const randomStart = () => Math.floor(Math.random() * POOL_N);
/** Noise of one or more parts at one modulation rate (logic.js fillNoise). */
function noise(f, depths, off, phase) {
  const b = ctx.createBuffer(1, samplesOf(depths.length, ctx.sampleRate), ctx.sampleRate);
  fillNoise(b.getChannelData(0), pool, off, ctx.sampleRate, f, depths, phase);
  return b;
}
// Every sound goes through one gain node, so that stopping also silences what is scheduled for later.
function play(buffer, when, loop = false) {
  if (!bus) {
    bus = ctx.createGain();
    bus.gain.value = gain(LEVEL);
    bus.connect(ctx.destination);
  }
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = loop;
  s.connect(bus);
  s.start(when);
  srcs.push(s);
}
/** Do something when the sound gets to a time. The display follows the clock of the audio, not that of the page: when a
 *  sound starts late, both are late. */
function at(when, fn) {
  queue.push([when, fn]);
  queue.sort((a, b) => a[0] - b[0]);
  if (ticker) return;
  clock = ctx.currentTime;
  clockAt = Date.now();
  ticker = setInterval(() => {
    if (ctx.currentTime !== clock) { clock = ctx.currentTime; clockAt = Date.now(); }
    else if (Date.now() - clockAt > 2500) { stalled(); return; }
    while (queue.length && queue[0][0] <= ctx.currentTime - (ctx.outputLatency || 0)) queue.shift()[1]();
    if (!queue.length) { clearInterval(ticker); ticker = 0; }
  }, 25);
}
/** Stop every sound, and forget what was to happen with it. */
function hush() {
  queue = [];
  clearInterval(ticker);
  ticker = 0;
  if (!bus) return;
  const old = bus, playing = srcs;
  bus = null;
  srcs = [];
  try { old.gain.setTargetAtTime(0, ctx.currentTime, 0.008); } catch { /* closed */ }
  for (const s of playing) { try { s.stop(ctx.currentTime + 0.06); } catch { /* already stopped */ } }
  setTimeout(() => { try { old.disconnect(); } catch { /* already */ } }, 150);
}
/** The clock of the audio stands still: a phone call, or another app has taken the sound. */
function stalled() {
  const was = run ? "run" : testOn ? "test" : "map";
  stopTest();
  stopMap();
  if (was === "run") pause("tmtf.stalled");
  else say(was === "test" ? "#testStatus" : "#mapStatus", ["tmtf.stalled"], ["tmtf.again"]);
}

// ---- step 1: the noise without modulation ----
let testOn = false;
function stopTest() {
  if (!testOn) return;
  testOn = false;
  hush();
  paintTest();
  say("#testStatus");
}
const paintTest = () => { $("#testBtn").textContent = t(testOn ? "tmtf.step1.stop" : "tmtf.step1.play"); };
$("#testBtn").addEventListener("click", () => {
  if (testOn) { stopTest(); return; }
  if (run) { say("#testStatus", ["tmtf.test.busy"]); return; }
  stopMap();
  audio();
  hush();
  testOn = true;
  const b = ctx.createBuffer(1, pool.length, ctx.sampleRate);
  b.getChannelData(0).set(pool);
  play(b, ctx.currentTime + 0.05, true);
  at(ctx.currentTime + 0.2, () => {});           // so that a clock that stands still is noticed here too
  paintTest();
  say("#testStatus", ["tmtf.test.on"]);
});

// ---- step 2: the map ----
const chosen = { c: 0, r: LOW_ROW };            // column (rate) and row (depth)
let mapOn = false;
/** The outline of 0.25 s of a modulated noise: how its amplitude goes up and down. */
const envelope = (f, m, x) => 1 + m * Math.sin(2 * Math.PI * f * 0.25 * x - Math.PI / 2);
function outline(f, m, W, H, room, perPeriod) {
  const n = Math.max(48, Math.round(f * 0.25 * perPeriod)), top = [], low = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n, a = envelope(f, m, x) / 2 * (H / 2 - room);
    top.push(`${(x * W).toFixed(2)} ${(H / 2 - a).toFixed(2)}`);
    low.push(`${(x * W).toFixed(2)} ${(H / 2 + a).toFixed(2)}`);
  }
  return [top, low];
}
const cells = MAP.flatMap((k, r) => RATES.map((f, c) => {
  const b = el("button", { class: "cell", type: "button", style: `grid-area: ${r + 1} / ${c + 2}`, "data-testid": `cell-${f}-${percent(dbOf(k))}` });
  const [top, low] = outline(f, mOf(k), 60, 44, 5, 14);
  b.innerHTML = `<svg viewBox="0 0 60 44" preserveAspectRatio="none" aria-hidden="true"><path d="M${top.join("L")}L${low.reverse().join("L")}Z"/></svg>`;
  b.addEventListener("click", () => listen(c, r));
  b.addEventListener("keydown", e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const to = [c + d[0], r + d[1]];
    if (RATES[to[0]] && to[1] >= 0 && to[1] < MAP.length) { stopAt(...to); cellAt(...to).focus(); }
  });
  return b;
}));
const cellAt = (c, r) => cells[r * RATES.length + c];
/** One stop of the Tab key for the whole map; inside it the arrow keys move. */
const stopAt = (c, r) => cells.forEach(b => { b.tabIndex = b === cellAt(c, r) ? 0 : -1; });
const small = key => el("small", { dataset: { i18n: key } });
const over = document.createElementNS("http://www.w3.org/2000/svg", "svg");
for (const [k, v] of [["class", "over"], ["viewBox", `0 0 ${RATES.length} ${MAP.length}`], ["preserveAspectRatio", "none"], ["aria-hidden", "true"]]) over.setAttribute(k, v);
$("#map").replaceChildren(
  ...MAP.map((k, r) => el("div", { class: "lab", style: `grid-area: ${r + 1} / 1` },
    r === 0 ? small("tmtf.map.shallow") : null, `${percent(dbOf(k))}%`, r === LOW_ROW ? small("tmtf.map.deep") : null)),
  ...cells,
  ...RATES.map((f, c) => el("div", { class: "col", style: `grid-area: ${MAP.length + 1} / ${c + 2}` },
    String(f), c === 0 ? small("tmtf.map.slow") : null, f === FASTEST ? small("tmtf.map.fast") : null)),
  over);
stopAt(chosen.c, chosen.r);

/** The waveform of the chosen sound: the noise, and the outline of its amplitude. */
function paintWave(sel, f, m) {
  const svg = $(sel + " svg"), W = Math.max(100, Math.round(svg.getBoundingClientRect().width) || 200), H = 76;
  let s = "", seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let x = 0.5; x < W; x += 0.75) {
    const a = envelope(f, m, x / W) / 2 * (H / 2 - 3), up = a * (0.35 + 0.65 * rnd()), down = a * (0.35 + 0.65 * rnd());
    s += `M${x.toFixed(2)} ${(H / 2 - up).toFixed(1)}V${(H / 2 + down).toFixed(1)}`;
  }
  const [top, low] = outline(f, m, W, H, 3, 16);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="${s}"/><path class="env${f > 100 ? " fine" : ""}" d="M${top.join("L")}M${low.join("L")}"/>`;
}
const paintLamps = i => { $("#wave0").classList.toggle("on", i === 0); $("#wave1").classList.toggle("on", i === 1); };
const nameOf = (c, r) => t("tmtf.map.cell", { f: RATES[c], p: percent(dbOf(MAP[r])) });
function paintMap() {
  cells.forEach((b, i) => {
    const c = i % RATES.length, r = Math.floor(i / RATES.length);
    b.setAttribute("aria-label", plain(nameOf(c, r)));
    b.setAttribute("aria-pressed", String(mapOn && c === chosen.c && r === chosen.r));
  });
  $("#chosen").textContent = nameOf(chosen.c, chosen.r);
  paintWave("#wave0", RATES[chosen.c], 0);
  paintWave("#wave1", RATES[chosen.c], mOf(MAP[chosen.r]));
}
const mapHint = () => say("#mapStatus", [remaining(st).length ? "tmtf.map.start" : "tmtf.map.own"]);
function stopMap() {
  if (!mapOn) return;
  mapOn = false;
  hush();
  paintLamps(-1);
  paintMap();
}
function listen(c, r) {
  if (run) { say("#mapStatus", ["tmtf.map.busy"]); return; }
  stopTest();
  audio();
  hush();
  Object.assign(chosen, { c, r });
  mapOn = true;
  stopAt(c, r);
  cellAt(c, r).classList.add("heard");
  paintLamps(-1);
  paintMap();
  // without – with – without – with, joined without a gap
  const f = RATES[c], m = mOf(MAP[r]), t0 = ctx.currentTime + 0.1, parts = [0, m, 0, m];
  play(noise(f, parts, randomStart(), 0), t0);
  parts.forEach((_, i) => at(t0 + i * SEC, () => paintLamps(i % 2)));
  at(t0 + parts.length * SEC, stopMap);
  // At full depth, how it sounds; at the others, how much the amplitude changes
  const times = v => Number(v.toFixed(2));
  say("#mapStatus", r === LOW_ROW ? [FEEL[f]] : ["tmtf.map.range", { lo: times(1 - m), hi: times(1 + m) }]);
}

// ---- step 3: the thresholds ----
// phase: idle → play (sounding) → ask (waiting for the answer) → rest (a moment before the next question) → play …
//        pause (the page was left, or the audio stood still): goes on with the same question
let phase = "idle", run = null, target = 0, restTimer = 0, mark = null;
let pick = remaining(st)[0] || RATES[0];

const rates = RATES.map(f => el("button", { class: "btn fc", type: "button", "data-testid": "rate-" + f, onclick: () => choose(f) },
  el("span", { class: "lab" }), el("span", { class: "mark" })));
$("#rates").replaceChildren(...rates);
const answers = ANSWERS.map((key, i) => el("button", { class: "btn", type: "button", "data-testid": `answer-${i + 1}`, onclick: () => answer(i) },
  String(i + 1), el("small", { dataset: { i18n: key } })));
$("#answers").replaceChildren(...answers);

function choose(f) {
  if (run) return;
  pick = f;
  paintRun();
  say("#status", ...(st.res[f] ? [["tmtf.chosenAgain", { f }]] : [["tmtf.chosen", { f }], ["tmtf.press"]]));
}
function paintRun() {
  const on = !!run;
  rates.forEach((b, i) => {
    const f = RATES[i], done = !!st.res[f];
    b.classList.toggle("done", done);
    b.setAttribute("aria-pressed", String(pick === f));
    b.setAttribute("aria-label", plain(t(done ? "tmtf.rate.done" : "tmtf.rate", { f })));
    b.disabled = on;                             // no other choice while a run is under way
    b.querySelector(".lab").textContent = t("tmtf.rate", { f });
    b.querySelector(".mark").textContent = done ? "✓" : "—";
  });
  $("#startBtn").textContent = t(phase === "pause" ? "tmtf.resume" : "tmtf.start");
  $("#startBtn").disabled = on && phase !== "pause";
  $("#abortBtn").disabled = !on;
  // aria-disabled, not disabled: the keyboard stays on the button from question to question
  answers.forEach(b => b.setAttribute("aria-disabled", String(phase !== "ask")));
  const n = on ? run.trials.length : 0;
  $("#meter").style.width = `${n / N * 100}%`;
  $("#progress").textContent = on ? t("tmtf.progress", { f: run.f, i: Math.min(N, n + (phase === "rest" ? 0 : 1)), n: N }) : "";
  $("#clearBtn").disabled = on || remaining(st).length === RATES.length;
}
/** Right or wrong: { ok, i: the right interval }, or null for nothing. */
function setMark(v) { mark = v; paintMark(); }
function paintMark() {
  $("#feedback").textContent = !mark ? "" : mark.ok ? t("tmtf.ok") : t("tmtf.ng", { i: mark.i });
  $("#feedback").className = "feedback" + (!mark ? "" : mark.ok ? " ok-text" : " err-text");
}
const unlight = () => answers.forEach(b => b.classList.remove("playing", "picked", "right"));

function trial() {
  restTimer = 0;
  audio();
  hush();
  unlight();
  setMark(null);
  phase = "play";
  const p = trialPlan(), t0 = ctx.currentTime;
  target = p.target;
  p.parts.forEach(({ off, phase: start }, i) => {
    const from = t0 + startsOf[i];
    play(noise(run.f, [i === target ? mOf(run.k) : 0], off, start), from);
    at(from, () => answers[i].classList.add("playing"));
    at(from + SEC, () => answers[i].classList.remove("playing"));
  });
  at(t0 + ASK_AT, () => { phase = "ask"; paintRun(); say("#status", ["tmtf.question"]); });
  paintRun();
  say("#status", ["tmtf.listen"], ...(run.f >= 64 && run.trials.length < 3 ? [["tmtf.listen.fast"]] : []));
}
function answer(i) {
  if (phase !== "ask") return;
  const ok = i === target, { feedback, over: last } = step(run, ok);
  phase = "rest";
  say("#status");
  answers[i].classList.add("picked");
  if (feedback) {                                // not near the threshold (after the 2nd reversal)
    answers[target].classList.add("right");
    setMark({ ok, i: target + 1 });
  }
  paintRun();
  restTimer = setTimeout(last ? finish : trial, feedback && !ok ? 1400 : 650);
}
function finish() {
  restTimer = 0;
  const f = run.f;
  st.res[f] = run.trials;
  save();
  run = null;
  phase = "idle";
  unlight();
  setMark(null);
  const rest = remaining(st);
  pick = rest[0] || f;
  paint();
  mapHint();
  say("#status", ...(rest.length ? [["tmtf.done.one", { f, next: pick }], ["tmtf.press"]] : [["tmtf.done.all"]]));
}
/** Stop the sound; the run goes on with the same question later. */
function pause(why) {
  clearTimeout(restTimer);
  hush();
  unlight();
  setMark(null);
  if (run.trials.length >= N) { finish(); return; }     // the last answer is already in
  phase = "pause";
  paintRun();
  say("#status", [why], ["tmtf.goOn", { i: run.trials.length + 1 }]);
}
$("#startBtn").addEventListener("click", () => {
  if (run && phase !== "pause") return;
  stopTest();
  stopMap();
  $("#clearAsk").hidden = true;
  say("#note");
  if (!run) run = newRun(pick);
  trial();
});
$("#abortBtn").addEventListener("click", () => {
  if (!run) return;
  clearTimeout(restTimer);
  hush();
  unlight();
  setMark(null);
  run = null;
  phase = "idle";
  paintRun();
  say("#status", ["tmtf.aborted"]);
});
document.addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey || phase !== "ask") return;      // leave browser shortcuts alone
  const i = ["1", "2", "3"].indexOf(e.key);
  if (i >= 0) { e.preventDefault(); answer(i); }
});

// ---- step 4: the student's own TMTF ----
const TICKS = [-18, -15, -12, -9, -6, -3, 0];            // 1.6 … 100%: 6 dB apart
const wordOf = (words, db) => t(words[beyond(db)], { p: percent(db) });
const list = fs => fs.join(lang() === "ja" ? "・" : ", ");
/** Until all four rates are in, nothing says how a TMTF usually looks. */
function paintPlot(th) {
  const box = $("#plot"), pal = palette(), all = !remaining(st).length, word = key => plain(t(key));
  const W = Math.max(260, Math.min(640, Math.round(box.getBoundingClientRect().width) || 600)), nar = W < 460;
  const m = { l: 46, r: 36, t: 28, b: 60 }, PH = nar ? 272 : 320, H = m.t + PH + m.b, col = (W - m.l - m.r) / RATES.length, fT = 13, fN = 14;
  const x = f => m.l + (Math.log2(f) / 2 - 0.5) * col, low = m.t + PH, right = W - m.r;
  const y = db => m.t + (Math.max(-37.5, Math.min(1.5, db)) + 38) / 40 * PH;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${right - m.l}" height="${PH}" fill="${pal.chartBg}"/>`;
  if (all) s += `<path d="M${m.l} ${y(th[SLOWEST])}${RATES.map(f => `L${x(f)} ${y(th[f])}`).join("")}L${right} ${y(th[FASTEST])}V${low}H${m.l}Z" fill="${pal.accent}" fill-opacity="0.12"/>`;
  // Depth in percent on the left, in dB on the right: two scales of the same axis
  s += text(0, 16, word("tmtf.plot.depth"), { size: fT, fill: pal.muted, anchor: "start" }) + text(W, 16, word("tmtf.plot.db"), { size: fT, fill: pal.muted, anchor: "end" });
  for (const k of TICKS) {
    const at = y(dbOf(k));
    s += `<line x1="${m.l}" x2="${right}" y1="${at}" y2="${at}" stroke="${pal.grid}"/>`
      + text(m.l - 6, at + 4.5, `${percent(dbOf(k))}%`, { size: fT, fill: pal.muted, anchor: "end" })
      + text(right + 6, at + 4.5, signed(Math.round(dbOf(k))), { size: fT, fill: pal.muted, anchor: "start" });
  }
  for (let i = 1; i < RATES.length; i++) s += `<line x1="${m.l + i * col}" x2="${m.l + i * col}" y1="${m.t}" y2="${low}" stroke="${pal.line}"/>`;
  s += `<rect x="${m.l}" y="${m.t}" width="${right - m.l}" height="${PH}" fill="none" stroke="${pal.line}"/>`;
  if (all) {
    const p = Array.from({ length: 41 }, (_, i) => Math.pow(2, 1 + i / 5)).map(f => `${x(f).toFixed(1)} ${y(typical(f)).toFixed(1)}`);
    s += `<path d="M${p.join("L")}" fill="none" stroke="${pal.dot}" stroke-width="2" stroke-dasharray="6 5"/>`;
  }
  // Every answer: ● right, ○ wrong, from left to right in the order they were given
  for (const f of RATES) {
    if (!st.res[f]) { s += text(x(f), m.t + PH / 2, word("tmtf.plot.none"), { size: fT, fill: pal.muted }); continue; }
    const dx = col * 0.9 / N, r = Math.min(3.6, Math.max(2, dx * 0.62));
    st.res[f].forEach(([k, ok], i) => {
      s += `<circle cx="${(x(f) + (i - (N - 1) / 2) * dx).toFixed(1)}" cy="${y(dbOf(k)).toFixed(1)}" r="${r.toFixed(2)}" fill="${ok ? pal.dot : pal.chartBg}" stroke="${pal.dot}" stroke-width="1.2"/>`;
    });
  }
  RATES.slice(1).forEach((f, i) => {
    const a = RATES[i];
    if (st.res[a] && st.res[f]) s += `<line x1="${x(a)}" y1="${y(th[a])}" x2="${x(f)}" y2="${y(th[f])}" stroke="${pal.accent}" stroke-width="3"/>`;
  });
  const done = RATES.filter(f => st.res[f]);
  for (const f of done) s += `<circle cx="${x(f)}" cy="${y(th[f])}" r="7" fill="${pal.accent}" stroke="${pal.chartBg}" stroke-width="2.5"/>`;
  if (all) {
    s += text(m.l + 8, y(dbOf(-1.5)) + 5, word("tmtf.plot.can"), { size: fN, fill: pal.ink, anchor: "start", bold: true })
      + text(right - 8, y(dbOf(-16.5)) + 5, word("tmtf.plot.cannot"), { size: fN, fill: pal.muted, anchor: "end", bold: true });
  }
  for (const f of RATES) s += text(x(f), low + 18, String(f), { size: fN, fill: pal.ink });
  const tight = col < 52, under = db => (tight && !beyond(db) ? percent(db) + "%" : plain(wordOf(SHORT, db)));    // 320 px: no room for 約
  for (const f of done) s += text(x(f), low + 36, under(th[f]), { size: tight ? 13 : fN, fill: pal.accent, bold: true });
  s += text((m.l + right) / 2, H - 7, word("tmtf.chart.x"), { size: fT, fill: pal.ink });
  box.innerHTML = s + "</svg>";
  box.setAttribute("aria-label", plain([t("tmtf.plot.aria"), ...done.map(f => `${t("tmtf.rate", { f })} ${wordOf(ABOUT, th[f])}`)].join(lang() === "ja" ? "、" : ", ")));
}
/** The result in a sentence or two. */
function mine(th) {
  const beyondBy = w => RATES.filter(f => beyond(th[f]) === w), over = beyondBy("over"), under = beyondBy("under");
  if (over.length) return [["tmtf.mine.over", { list: list(over) }]];
  if (under.length) return [["tmtf.mine.under", { list: list(under) }]];
  const [lo, hi] = [th[SLOWEST], th[FASTEST]], ratio = Math.pow(10, (hi - lo) / 20), ends = { lo: SLOWEST, hi: FASTEST };
  return [
    ["tmtf.mine", { ...ends, a: wordOf(ABOUT, lo), b: wordOf(ABOUT, hi) }],
    hi > lo && hi - Math.min(lo, th[RATES[1]]) >= 4 ? ["tmtf.mine.more", { ...ends, r: ratio >= 3 ? Math.round(ratio) : ratio.toFixed(1) }] : ["tmtf.mine.flat"],
  ];
}
function paintKey(some, all) {
  const dot = filled => `<svg width="12" height="12"><circle cx="6" cy="6" r="4.6" stroke="var(--dot)" stroke-width="1.3" fill="${filled ? "var(--dot)" : "none"}"/></svg>`;
  const items = [
    ['<svg width="16" height="16"><circle cx="8" cy="8" r="6.5" fill="var(--accent)"/></svg>', "tmtf.key.thr"],
    [dot(true), "tmtf.key.ok"], [dot(false), "tmtf.key.ng"],
    all && ['<svg width="28" height="8"><path d="M0 4H28" stroke="var(--dot)" stroke-width="2" stroke-dasharray="6 5"/></svg>', "tmtf.chart.ref"],
  ];
  $("#key").replaceChildren(...(some ? items.filter(Boolean) : []).map(([mark, key]) => {
    const e = el("span");
    e.innerHTML = mark;
    e.append(t(key));
    return e;
  }));
}
/** The own line over the map: the middle of a square is its depth. */
function paintOver(th, all) {
  if (!all) { over.replaceChildren(); return; }
  const y = db => Math.max(0.08, Math.min(MAP.length - 0.08, (db - dbOf(MAP[0])) / dbOf(3) + 0.5));
  const p = RATES.map((f, i) => `${i + 0.5} ${y(th[f]).toFixed(3)}`);
  const line = (cls, w) => `<path class="${cls}" stroke-width="${w}" d="M${p.join("L")}"/>`, dots = (cls, w) => p.map(q => `<path class="${cls}" stroke-width="${w}" d="M${q}h.0001"/>`).join("");
  over.innerHTML = line("halo", 6) + dots("halo", 16) + line("own", 3) + dots("own", 12);
}
function paintResult() {
  const th = thresholds(st), left = remaining(st), all = !left.length, some = left.length < RATES.length;
  paintPlot(th);
  paintKey(some, all);
  paintOver(th, all);
  $("#doneNote").hidden = !all;
  if (all) $("#mine").textContent = sentence(mine(th));
  $("#todo").hidden = !some || all;
  $("#todo").textContent = t("tmtf.todo", { list: list(left) });
  $("#table tbody").replaceChildren(...RATES.map(f => el("tr", {},
    el("td", { text: t("tmtf.rate", { f }) }),
    el("td", { text: f in th ? wordOf(SHORT, th[f]) : "—" }),
    el("td", { text: f in th && !beyond(th[f]) ? `${signed(Math.round(th[f]))} dB` : "—" }))));
}
$("#mapBtn").addEventListener("click", () => {
  $("#map").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  cellAt(chosen.c, chosen.r).focus({ preventScroll: true });
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { if (run) return; $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  if (run) return;
  stopTest();
  stopMap();
  st = { res: {} };
  save();
  pick = RATES[0];
  for (const b of cells) b.classList.remove("heard");
  paint();
  mapHint();
  say("#status", ["tmtf.first", { f: pick }], ["tmtf.press"]);
  say("#note", ["tmtf.cleared"]);
});

let box = null;
function paint() {
  paintRun();
  paintResult();
  if (box) box.update();
}
const setTitle = () => { document.title = plain(`${t("exp.tmtf.title")} | ${t("site.page")}`); };

setTitle();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "tmtf" });
initWords();
paintTest();
paintMap();
paint();
mapHint();
say("#testStatus");
say("#note");
say("#status", ...(remaining(st).length ? [["tmtf.first", { f: pick }], ["tmtf.press"]] : [["tmtf.allDone"]]));

/** The words of the parts made here (js/i18n.js fills in those of index.html). */
function initWords() { for (const e of document.querySelectorAll("#map [data-i18n], #answers [data-i18n]")) e.textContent = t(e.dataset.i18n); }
addEventListener("langchange", () => {
  setTitle();
  paintTest();
  paintMap();
  paintMark();
  paint();
  for (const at of said.keys()) paintSaid(at);
});
let resizeTimer = 0;
addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { paintMap(); paintPlot(thresholds(st)); }, 150); });

// Leaving the page stops the sound (browsers cut it anyway); playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  stopTest();
  stopMap();
  if (phase === "play" || phase === "rest") pause("tmtf.left");      // an answer still awaited stays open
});

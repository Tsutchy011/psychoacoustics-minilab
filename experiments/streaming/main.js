// Stream segregation boundaries, moved from the class version (exp_streaming.html, 2026-11).
// The sounds and steps are the same (all numbers in logic.js): sine tones in a low–high–low–pause gallop,
// low 500 Hz, high 2/4/8/12 semitones above, −26 dB re full scale; for each frequency difference a
// segregation series (250 → 60 ms per tone) and a fusion series (60 → 20 ms per tone) of 6 steps each.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import {
  SEMIS, SERIES, N_STEP, LEVEL, RAMP, TONE, TEST_MS, TEST_SEMI,
  gain, rateOf, slotFreq, seriesPlan, boundaryOf, bkey, cleanBounds, resultString, remaining, rowsOf,
} from "./logic.js";

const KEY = "pc.exp.streaming";
const FONT = "Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif";
// Words per series (written out in full so that every key can be found in the dictionaries)
const SEQ = { split: "streaming.seq.split", fuse: "streaming.seq.fuse" };
const ASK = { split: "streaming.ask.split", fuse: "streaming.ask.fuse" };
const LABEL = { split: "streaming.series.split", fuse: "streaming.series.fuse" };

await loadSpec("streaming");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved answers: { bound: { "split:2": ms per tone, … }, updated } ----
let st = { bound: cleanBounds((store.get(KEY, null) || {}).bound) };
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };
const bound = (sid, sm) => st.bound[bkey(sid, sm)];

// ---- audio ----
let ctx = null, timer = null, beatTimer = null, nextAt = 0, slot = 0, firstAt = 0;
let srcs = [], seqTimers = [];
let current = null;            // the chosen frequency difference (semitones), or null
let stage = 0;                 // 0 = ① segregation series, 1 = ② fusion series
let testOn = false, seqRunning = false, answering = false;

function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
function beep(when, f, dur) {
  const o = ctx.createOscillator(), g = ctx.createGain(), a = gain(LEVEL);
  srcs.push(o);
  o.frequency.value = f;
  o.connect(g);
  g.connect(ctx.destination);
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(a, when + RAMP);
  g.gain.setValueAtTime(a, when + dur - RAMP);
  g.gain.linearRampToValueAtTime(0, when + dur);
  o.start(when);
  o.stop(when + dur + 0.02);
}
function silence() {
  for (const o of srcs) {
    try { o.stop(); } catch { /* already stopped */ }
    try { o.disconnect(); } catch { /* already disconnected */ }
  }
  srcs = [];
}

// The test sound: the gallop at 120 ms per tone, scheduled a little ahead, until stopped
function scheduler() {
  const d = TEST_MS / 1000;
  while (nextAt < ctx.currentTime + 0.25) {
    const f = slotFreq(slot, TEST_SEMI);
    if (f != null) beep(nextAt, f, d * TONE);
    nextAt += d;
    slot++;
  }
}
function lamps() {
  const k = Math.floor((ctx.currentTime - firstAt) * 1000 / TEST_MS) % 4;
  for (let i = 0; i < 4; i++) $("#b" + i).classList.toggle("on", i === k && i !== 3);
}
function startTest() {
  audio();
  stopAll();
  audio();
  testOn = true;
  nextAt = firstAt = ctx.currentTime + 0.1;
  slot = 0;
  timer = setInterval(scheduler, 60);
  beatTimer = setInterval(lamps, 40);
  scheduler();
  $("#testBtn").textContent = t("streaming.step1.stop");
  paintTestInfo();
}
function stopAll() {
  seqTimers.forEach(clearTimeout);
  seqTimers = [];
  silence();
  clearInterval(timer);
  timer = null;
  clearInterval(beatTimer);
  beatTimer = null;
  current = null;
  testOn = seqRunning = answering = false;
  for (let i = 0; i < 4; i++) $("#b" + i).classList.remove("on");
  $("#playBtn").disabled = true;
  $("#testBtn").textContent = t("streaming.step1.play");
  paintTestInfo();
  showStep(null);
  paintFcs();
  paintBeads(null);
  paintCounts();
}

// ---- step 1 ----
$("#testBtn").addEventListener("click", () => {
  if (testOn) { stopAll(); return; }
  startTest();
});

// ---- step 2 ----
// Steps of fixed tempo are played in order, and the answer is how many steps the first impression lasted
// (as in other class experiments). Adjusting a tempo by hand let people go back and forth around the boundary.
let fcBtns = [];
function buildButtons() {
  fcBtns = SEMIS.map(sm => {
    const b = el("button", { class: "btn fc", type: "button" }, el("span", { class: "lab" }), el("span", { class: "mark" }));
    b.addEventListener("click", () => choose(sm));
    return b;
  });
  $("#fcs").replaceChildren(...fcBtns);
  $("#beads").replaceChildren(...Array.from({ length: N_STEP }, (_, i) => el("span", { text: String(i + 1) })));
  $("#counts").replaceChildren(...Array.from({ length: N_STEP + 1 }, (_, n) => {
    const b = el("button", { class: "btn", type: "button", text: String(n) });
    b.addEventListener("click", () => answerCount(n));
    return b;
  }));
}
function paintFcs() {
  SEMIS.forEach((sm, k) => {
    const b = fcBtns[k];
    if (!b) return;
    b.classList.toggle("done", SERIES.every(sr => bound(sr.id, sm) != null));
    b.setAttribute("aria-pressed", current === sm ? "true" : "false");
    b.disabled = seqRunning;
    b.querySelector(".lab").textContent = t("streaming.chart.cond", { v: sm });
    b.querySelector(".mark").textContent = SERIES.map(sr => {
      const v = bound(sr.id, sm);
      return v == null ? "—" : t("streaming.ms", { v: Math.round(v) });
    }).join(" / ");
  });
}
function paintBeads(on) {
  [...$("#beads").children].forEach((s, i) => {
    s.classList.toggle("on", on != null && i === on);
    s.classList.toggle("past", on != null && i < on);
  });
}
function paintCounts() {
  for (const b of $("#counts").children) b.disabled = !answering;
}

// Messages that are drawn again when the language changes
let msg = { key: "streaming.choose" }, stepNow = null;
function say(key, vars) { msg = { key, vars }; paintMsg(); }
function paintMsg() { $("#mStatus").textContent = t(msg.key, msg.vars); }
function showStep(s) {
  stepNow = s;
  $("#seqNow").textContent = s ? t("streaming.stepNow", { series: t(SEQ[s.id]), i: s.i, ms: s.ms }) : "";
}
function paintTestInfo() {
  $("#testInfo").textContent = testOn ? t("streaming.test.info", { ms: TEST_MS, rate: rateOf(TEST_MS).toFixed(1) }) : "";
}

function choose(sm) {
  if (seqRunning) return;
  stopAll();
  audio();
  current = sm;
  stage = 0;
  paintFcs();
  paintBeads(null);
  paintCounts();
  $("#playBtn").disabled = false;
  say("streaming.chosen", { n: sm });
}
function playSequence() {
  if (current == null || seqRunning) return;
  audio();
  seqTimers.forEach(clearTimeout);
  seqTimers = [];
  silence();
  seqRunning = true;
  answering = false;
  $("#playBtn").disabled = true;
  paintCounts();
  paintFcs();
  const sr = SERIES[stage], plan = seriesPlan(sr, current, ctx.currentTime);
  for (const p of plan.tones) beep(p.t, p.f, p.dur);
  for (const s of plan.steps) {
    seqTimers.push(setTimeout(() => {
      paintBeads(s.i);
      showStep({ id: sr.id, i: s.i + 1, ms: Math.round(s.ms) });
    }, Math.max(0, (s.at - ctx.currentTime) * 1000)));
  }
  seqTimers.push(setTimeout(() => {
    seqRunning = false;
    srcs = [];
    answering = true;
    paintBeads(null);
    paintCounts();
    paintFcs();
    showStep(null);
    say(ASK[sr.id]);
  }, Math.max(0, (plan.end - ctx.currentTime) * 1000)));
}
function answerCount(n) {
  if (current == null || !answering) return;
  const sr = SERIES[stage], sm = current;
  // The first impression lasted n steps → the boundary is the tempo of step n
  st.bound[bkey(sr.id, sm)] = boundaryOf(sr, n);
  save();
  answering = false;
  paintCounts();
  paintBeads(null);
  if (stage === 0) {                     // on to ② the fusion series
    stage = 1;
    $("#playBtn").disabled = false;
    say("streaming.saved.split", { ms: Math.round(bound(sr.id, sm)) });
    paint();
    return;
  }
  current = null;
  stage = 0;
  seqRunning = false;
  $("#playBtn").disabled = true;
  const left = remaining(st.bound).length;
  say(left ? "streaming.saved.next" : "streaming.saved.all", { n: left });
  paint();
}
$("#playBtn").addEventListener("click", playSequence);
$("#stopBtn").addEventListener("click", () => { stopAll(); say("streaming.stopped"); });

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopAll();
  st = { bound: {} };
  save();
  paint();
  say("streaming.cleared");
});

// ---- step 3 ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Rough text width for placing the legend (Latin letters and digits are narrower)
const textW = (s, size) => [...String(s)].reduce((w, ch) => w + (ch.charCodeAt(0) < 0x2000 ? 0.6 : 1) * size, 0);

function paintPlot() {
  const pel = $("#plot"), pal = palette();
  const col = { split: pal.accent, fuse: pal.blue };
  const cw = Math.round(pel.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const fT = nar ? 13 : 12, fA = 13, fN = nar ? 12 : 11;
  const any = SERIES.some(sr => rowsOf(st.bound, sr.id).length);
  // The legend goes under the axis (outside the plot); two rows when one does not fit
  const ml = nar ? 46 : 62, labs = SERIES.map(sr => t(LABEL[sr.id]));
  const lx0 = ml + 4, lx1 = lx0 + Math.max(nar ? 118 : 142, 11 + textW(labs[0], fT) + 18);
  const two = any && lx1 + 11 + textW(labs[1], fT) > W - 4, ex = two ? 16 : 0;
  const H = (nar ? 356 : 400) + ex;
  const m = { l: ml, r: nar ? 14 : 20, t: nar ? 18 : 22, b: (nar ? 80 : 82) + ex };
  // Horizontal: tempo (tones per second), covering 20–250 ms per tone
  const lx = Math.log(rateOf(260)), hx = Math.log(rateOf(18));
  const x = r => m.l + (Math.log(r) - lx) / (hx - lx) * (W - m.l - m.r);
  const y = sm => m.t + (14 - sm) / 14 * (H - m.t - m.b);
  let g = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  g += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (const sm of [0, 2, 4, 6, 8, 10, 12, 14]) {
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(sm)}" y2="${y(sm)}" stroke="${pal.grid}"/>`;
    g += `<text x="${m.l - 8}" y="${y(sm) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${sm}</text>`;
  }
  for (const r of [4, 6, 10, 16, 25, 40]) {
    if (r < rateOf(260) || r > rateOf(18)) continue;
    g += `<line x1="${x(r)}" x2="${x(r)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    g += `<text x="${x(r)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${r}</text>`;
  }
  for (const sr of SERIES) {
    const data = rowsOf(st.bound, sr.id);
    if (data.length > 1) {
      const sorted = data.slice().sort((a, b) => a.sm - b.sm);
      g += `<polyline fill="none" stroke="${col[sr.id]}" stroke-width="2.5" points="${sorted.map(q => x(rateOf(q.ms)) + "," + y(q.sm)).join(" ")}"/>`;
    }
    for (const q of data) {
      g += `<circle cx="${x(rateOf(q.ms))}" cy="${y(q.sm)}" r="5.5" fill="${pal.chartBg}" stroke="${col[sr.id]}" stroke-width="2.5"/>`;
    }
  }
  if (any) {
    SERIES.forEach((sr, k) => {
      const cx = two ? lx0 : k ? lx1 : lx0, cy = H - 38 - (two && k === 0 ? 16 : 0);
      g += `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${pal.chartBg}" stroke="${col[sr.id]}" stroke-width="2"/>`;
      g += `<text x="${cx + 11}" y="${cy + 4}" font-size="${fT}" fill="${pal.ink}">${esc(labs[k])}</text>`;
    });
    t("streaming.chart.between").split("\n").forEach((ln, i) => {
      g += `<text x="${W - m.r - 6}" y="${m.t + fN + 6 + i * (fN + 3)}" font-size="${fN}" text-anchor="end" fill="${pal.muted}" paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3">${esc(ln)}</text>`;
    });
  } else {
    g += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("streaming.own.empty"))}</text>`;
  }
  g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("streaming.chart.y"))}</text>`;
  g += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("streaming.chart.x"))}</text>`;
  pel.innerHTML = g + "</svg>";
}
function paintTable() {
  const rows = SEMIS.filter(sm => SERIES.some(sr => bound(sr.id, sm) != null)).map(sm => el("tr", {},
    el("td", { text: t("streaming.chart.cond", { v: sm }) }),
    ...SERIES.map(sr => {
      const v = bound(sr.id, sm);
      return el("td", { text: v == null ? "—" : t("streaming.ms", { v: Math.round(v) }) });
    })));
  $("#table tbody").replaceChildren(...rows);
  $("#tableBox").hidden = !rows.length;
}

// As in the class version, the result can be sent as soon as one boundary is recorded (the format allows a part).
const value = () => resultString(st.bound) || null;

let box = null;
function paint() {
  paintFcs();
  paintPlot();
  paintTable();
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.streaming.title")} | ${t("site.name")}`); };
setTitle();
buildButtons();
box = sendBox($("#send"), cls, value, { expId: "streaming" });
paintBeads(null);
paintCounts();
paintMsg();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paint, 150); });
addEventListener("langchange", () => {
  setTitle();
  $("#testBtn").textContent = t(testOn ? "streaming.step1.stop" : "streaming.step1.play");
  paintTestInfo();
  showStep(stepNow);
  paintMsg();
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paint);

// Leaving the page stops the sound (browsers cut it anyway); playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  const busy = testOn || seqRunning || current != null;
  stopAll();
  if (busy) say("streaming.left");
});

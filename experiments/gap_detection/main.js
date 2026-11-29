// Gap detection, moved from the class version (exp_gap_detection.html, 2026-11, record format v2).
// The sounds and the staircase are the same (all numbers in logic.js): two 400 ms noise bursts, one with a gap
// in the middle; broadband noise, or a band of noise at 500 Hz over a notched background noise;
// two-interval forced choice, 2-down 1-up on the gap length.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import {
  CONDS, BG, BG_DUR, BURST, ISI, BASE_DB, POOL_N, REV_STOP,
  fmt, condOf, condPool, backPool, fillBurst, fillBackdrop, trialPlan,
  newRun, step, finishRun, doneRuns, resultString, readSaved,
} from "./logic.js";

const KEY = "pc.exp.gap_detection";

await loadSpec("gap_detection");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const gain = db => Math.pow(10, db / 20);
const label = id => t("gap_detection.cat." + id);
const isDone = id => !!(st.runs[id] && st.runs[id].done);

// ---- saved results (finished conditions only; a stopped run leaves nothing, as in the class version) ----
let st = readSaved(store.get(KEY));
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- audio ----
let ctx = null, bus = null, timers = [], testOn = 0;
const pool = {};               // condition id → noise (made once, at the sample rate of the audio context)
let bgPool = null;             // the background of the band condition
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
function prepare(c) {
  const fs = ctx.sampleRate;
  if (!pool[c.id]) pool[c.id] = condPool(c, fs);
  if (c.band && !bgPool) bgPool = backPool(c, fs);
  return pool[c.id];
}
function burst(c, gapMs, off) {
  const fs = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(BURST * fs), fs);
  fillBurst(b.getChannelData(0), pool[c.id], off, fs, gapMs);
  return b;
}
function backdrop(off) {       // runs through one whole trial, from before A to after B
  const fs = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(BG_DUR * fs), fs);
  fillBackdrop(b.getChannelData(0), bgPool, off, fs);
  return b;
}
// Every sound goes through one gain node (gain 1), so that stopping can also silence sounds already scheduled.
function out() {
  if (!bus) {
    bus = ctx.createGain();
    bus.connect(ctx.destination);
  }
  return bus;
}
function playAt(when, buf, db) {
  const g = ctx.createGain();
  g.gain.value = gain(db);
  g.connect(out());
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(g);
  s.start(when);
}
/** Stop every sound and every pending step (trial timers, the test sound). */
function silence() {
  timers.forEach(clearTimeout);
  timers = [];
  if (testOn) { clearInterval(testOn); testOn = 0; }
  if (bus) {
    const b = bus;
    bus = null;
    try { b.gain.setTargetAtTime(0, ctx.currentTime, 0.012); } catch { /* closed */ }
    setTimeout(() => { try { b.disconnect(); } catch { /* already */ } }, 150);
  }
  paintTestBtn();
}

// ---- messages (kept as keys, so that a change of language redraws them) ----
let msg = { key: "gap_detection.choose", c: null }, fb = "", note = "";
const say = (key, c = null) => { msg = { key, c }; paintStatus(); };
const paintStatus = () => { $("#tStatus").textContent = msg.key ? t(msg.key, { cond: msg.c != null ? label(msg.c) : "" }) : ""; };
const setFeedback = v => { fb = v; paintFeedback(); };
function paintFeedback() {
  const e = $("#feedback");
  e.textContent = fb ? t("gap_detection." + fb) : "";
  e.className = "feedback" + (fb === "ok" ? " ok-text" : fb === "ng" ? " err-text" : "");
}
const paintNote = () => { $("#rStatus").textContent = note ? t(note) : ""; };
const paintTestBtn = () => { $("#testBtn").textContent = t(testOn ? "gap_detection.step1.stop" : "gap_detection.step1.play"); };

// ---- step 1: broadband noise at the base level ----
$("#testBtn").addEventListener("click", () => {
  audio();
  if (testOn) { silence(); return; }
  // During a run the test sound would overlap the trial sounds
  if (run || preparing) { say("gap_detection.testBusy"); return; }
  const c = CONDS[0];
  prepare(c);
  const beep = () => playAt(ctx.currentTime + 0.05, burst(c, 0, Math.floor(Math.random() * POOL_N)), BASE_DB);
  beep();
  testOn = setInterval(beep, 700);
  paintTestBtn();
});

// ---- step 2 ----
// The condition to measure next: the first one not yet measured. The chart shows the first one measured.
let cond = (CONDS.find(c => !isDone(c.id)) || CONDS[0]).id;
let plotCond = (CONDS.find(c => isDone(c.id)) || CONDS[0]).id;
let run = null, target = null, waiting = false, preparing = false, prepToken = 0;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
function setAB(on) {
  $("#ansA").disabled = !on;
  $("#ansB").disabled = !on;
}

function trial() {
  waiting = false;
  setAB(false);
  const c = condOf(run.id);
  const p = trialPlan(c);              // which burst has the gap, where each is cut from the pool, the roved levels
  target = p.target;
  const ba = burst(c, p.target === "A" ? run.gap : 0, p.offA);
  const bb = burst(c, p.target === "B" ? run.gap : 0, p.offB);
  const t0 = ctx.currentTime + 0.35;
  playAt(t0, ba, p.dbA);
  playAt(t0 + BURST + ISI, bb, p.dbB);
  // The background is not roved: it is the same for A and B
  if (c.band) playAt(t0 - BG.lead, backdrop(p.offBg), BASE_DB + c.db);
  later(() => $("#ansA").classList.add("playing"), 350);
  later(() => $("#ansA").classList.remove("playing"), 350 + BURST * 1000);
  later(() => $("#ansB").classList.add("playing"), 350 + (BURST + ISI) * 1000);
  later(() => {
    $("#ansB").classList.remove("playing");
    waiting = true;
    setAB(true);
    say("gap_detection.question");
  }, 350 + (2 * BURST + ISI) * 1000);
  setFeedback("");
  say("gap_detection.listen");
  progress();
}

function answer(choice) {
  if (!run || !waiting) return;
  waiting = false;
  setAB(false);
  const ok = choice === target;
  const s = step(run, ok);
  setFeedback(s.feedback ? (ok ? "ok" : "ng") : "");   // none near the threshold (after the 2nd reversal)
  if (s.over) finish();
  else later(trial, 800);
  paintPlot();
  progress();
}

function finish() {
  finishRun(run);
  st.runs[run.id] = run;
  save();
  const id = run.id;
  run = null;
  plotCond = id;
  const rest = CONDS.find(c => !isDone(c.id));
  if (rest) cond = rest.id;             // select the condition still to do
  say(rest ? "gap_detection.finishedNext" : "gap_detection.finishedAll", id);
  $("#abortBtn").disabled = true;
  $("#startBtn").disabled = false;
  paint();
}

function progress() {
  $("#progress").textContent = run
    ? t("gap_detection.progress", { n: run.trials.length + 1, r: run.reversals.length, max: REV_STOP })
    : "";
}

async function begin(c) {
  if (run || preparing) return;
  $("#restartAsk").hidden = true;
  $("#clearAsk").hidden = true;
  note = "";
  paintNote();
  $("#startBtn").disabled = true;
  preparing = true;
  const my = ++prepToken;
  say("gap_detection.preparing");
  paint();
  await new Promise(r => setTimeout(r, 30));     // show the message first, then the heavy part (noise by FFT)
  if (my !== prepToken) return;                  // the page was left meanwhile
  prepare(c);
  preparing = false;
  run = newRun(c);
  plotCond = c.id;
  $("#abortBtn").disabled = false;
  paint();
  trial();
}
const paintRestart = () => { $("#restartText").textContent = t("gap_detection.restartAsk", { cond: label(cond) }); };
$("#startBtn").addEventListener("click", () => {
  audio();
  if (testOn) silence();
  if (run || preparing) return;
  if (isDone(cond)) {                   // measured before: ask once more, inside the page
    paintRestart();
    $("#restartAsk").hidden = false;
    $("#restartNo").focus();
    return;
  }
  begin(condOf(cond));
});
$("#restartNo").addEventListener("click", () => { $("#restartAsk").hidden = true; });
$("#restartYes").addEventListener("click", () => { audio(); begin(condOf(cond)); });

function abort(key) {
  silence();
  if (preparing) { prepToken++; preparing = false; }
  run = null;
  waiting = false;
  setAB(false);
  $("#ansA").classList.remove("playing");
  $("#ansB").classList.remove("playing");
  $("#startBtn").disabled = false;
  $("#abortBtn").disabled = true;
  setFeedback("");
  say(key);
  paint();
}
$("#abortBtn").addEventListener("click", () => abort("gap_detection.aborted"));

$("#ansA").addEventListener("click", () => answer("A"));
$("#ansB").addEventListener("click", () => answer("B"));
document.addEventListener("keydown", e => {
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;      // leave browser shortcuts alone
  if (["ArrowLeft", "1", "a", "A"].includes(e.key)) { e.preventDefault(); answer("A"); }
  if (["ArrowRight", "2", "b", "B"].includes(e.key)) { e.preventDefault(); answer("B"); }
});

// ---- the condition buttons (step 2: what to measure; step 3: what the chart shows) ----
function buildConds() {
  const pick = { "#conds": id => { cond = id; $("#restartAsk").hidden = true; }, "#plotConds": id => { plotCond = id; } };
  for (const sel of Object.keys(pick)) {
    $(sel).replaceChildren(...CONDS.map(c => el("button", {
      type: "button", class: "btn cond", onclick: () => { pick[sel](c.id); paint(); },
    }, el("span", { class: "name" }), el("span", { class: "mark" }))));
  }
}
function paintConds() {
  for (const [sel, cur, lock] of [["#conds", cond, !!run || preparing], ["#plotConds", plotCond, false]]) {
    CONDS.forEach((c, i) => {
      const b = $(sel).children[i], r = st.runs[c.id], done = isDone(c.id);
      b.classList.toggle("done", done);
      b.setAttribute("aria-pressed", String(cur === c.id));
      b.disabled = lock;
      b.querySelector(".name").textContent = label(c.id);
      b.querySelector(".mark").textContent = done ? t("gap_detection.markDone", { v: fmt(r.threshold) }) : t("gap_detection.markNot");
    });
  }
}

// ---- step 3 ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const okColor = () => getComputedStyle(document.documentElement).getPropertyValue("--ok").trim() || "#15803D";
// The gap on each trial (log scale): ● correct, ○ wrong, boxed = reversal; dashed line = threshold.
function paintPlot() {
  const pal = palette(), ok = okColor();
  const r = run && run.id === plotCond ? run : st.runs[plotCond];
  const box = $("#plot");
  const cw = Math.round(box.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 310 : 360, m = { l: nar ? 46 : 62, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 48 : 52 };
  const fT = nar ? 13 : 12, fA = 13;
  const tr = r ? r.trials : [];
  const n = Math.max(20, tr.length + 2);
  const vals = tr.map(q => q.gap).concat(r && r.threshold ? [r.threshold] : []);
  const lo = Math.min(1, ...vals) / 1.5, hi = Math.max(condOf(plotCond).start * 2, ...vals) * 1.5;
  const x = i => m.l + (i + 0.5) / n * (W - m.l - m.r);
  const y = v => m.t + (Math.log(hi) - Math.log(v)) / (Math.log(hi) - Math.log(lo)) * (H - m.t - m.b);
  const name = label(plotCond);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (const v of [0.5, 1, 2, 5, 10, 20, 50, 100, 200]) {
    if (v < lo || v > hi) continue;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${v}</text>`;
  }
  for (let i = 0; i < n; i += 5) s += `<text x="${x(i)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${i + 1}</text>`;
  if (tr.length > 1) s += `<polyline fill="none" stroke="${pal.accent}" stroke-opacity=".45" stroke-width="1.5" points="${tr.map((q, i) => x(i) + "," + y(q.gap)).join(" ")}"/>`;
  tr.forEach((q, i) => {
    if (q.rev) s += `<rect x="${x(i) - 8}" y="${y(q.gap) - 8}" width="16" height="16" fill="none" stroke="${pal.ink}" stroke-width="1.2"/>`;
    s += `<circle cx="${x(i)}" cy="${y(q.gap)}" r="4.5" fill="${q.ok ? pal.accent : pal.chartBg}" stroke="${q.ok ? pal.accent : pal.muted}" stroke-width="1.8"/>`;
  });
  if (r && r.threshold) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(r.threshold)}" y2="${y(r.threshold)}" stroke="${ok}" stroke-dasharray="6 4" stroke-width="1.6"/>`;
    s += `<text x="${W - m.r - 6}" y="${y(r.threshold) - 7}" font-size="${fT}" text-anchor="end" fill="${ok}">${esc(t("gap_detection.plot.thr", { v: fmt(r.threshold) }))}</text>`;
  }
  if (!tr.length) s += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("gap_detection.plot.empty", { cond: name }))}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("gap_detection.plot.x", { cond: name }))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("gap_detection.plot.y"))}</text>`;
  box.innerHTML = s + "</svg>";
}
function paintTable() {
  $("#table tbody").replaceChildren(...CONDS.map(c => {
    const r = st.runs[c.id], done = isDone(c.id);
    const cells = [label(c.id), done ? `${fmt(r.threshold)} ms` : "—", done ? String(r.trials.length) : "—"];
    return el("tr", {}, ...cells.map(v => el("td", { text: v })));
  }));
}

let box = null;
function paint() {
  paintConds();
  paintPlot();
  paintTable();
  progress();
  $("#clearBtn").disabled = !!run || preparing || !doneRuns(st).length;
  if (box) box.update();
}

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => {
  if (run || preparing) return;
  $("#clearAsk").hidden = false;
  $("#clearNo").focus();
});
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  if (run || preparing) return;
  st = { runs: {} };
  save();
  cond = plotCond = CONDS[0].id;
  $("#restartAsk").hidden = true;
  note = "gap_detection.cleared";
  paintNote();
  say("gap_detection.choose");
  paint();
});

const setTitle = () => { document.title = plain(`${t("exp.gap_detection.title")} | ${t("site.name")}`); };
setTitle();
buildConds();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "gap_detection" });
paintStatus();
paintTestBtn();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paintPlot, 150); });
addEventListener("langchange", () => {
  setTitle();
  paintTestBtn();
  paintStatus();
  paintFeedback();
  paintNote();
  paintRestart();
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paintPlot);

// Leaving the page stops the sound (browsers cut it anyway) and stops a run; playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  if (run || preparing) { abort("gap_detection.leftRun"); return; }
  const wasOn = !!testOn;
  silence();
  if (wasOn) say("gap_detection.left");
});

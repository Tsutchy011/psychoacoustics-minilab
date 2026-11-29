// Frequency difference limen, moved from the class version (exp_freq_dl.html, 2026-11).
// The sounds and the staircase are the same (all numbers in logic.js): two pairs of tones at 1 kHz or 4 kHz,
// one pair with a small frequency step on its second tone; two-interval forced choice, 2-down 1-up on Δf.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import {
  CONDS, DUR, GAP, ISI, RAMP, SET, BASE_DB, REV_STOP,
  fmt, condOf, newRun, trialPlan, step, finishRun, doneRuns, percent, resultString, readSaved,
} from "./logic.js";

const KEY = "pc.exp.freq_dl";

await loadSpec("freq_dl");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const gain = db => Math.pow(10, db / 20);
const label = f => `${f / 1000} kHz`;
const isDone = f => !!(st.runs[f] && st.runs[f].done);

// ---- saved results (finished conditions only; a stopped run leaves nothing, as in the class version) ----
let st = readSaved(store.get(KEY));
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- audio ----
let ctx = null, bus = null, timers = [], testOn = 0;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
// Every sound goes through one gain node (gain 1), so that stopping can also silence tones already scheduled.
function out() {
  if (!bus) {
    bus = ctx.createGain();
    bus.connect(ctx.destination);
  }
  return bus;
}
function toneAt(when, f, db) {
  const o = ctx.createOscillator(), g = ctx.createGain(), a = gain(db);
  o.frequency.value = f;
  o.connect(g);
  g.connect(out());
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(a, when + RAMP);
  g.gain.setValueAtTime(a, when + DUR - RAMP);
  g.gain.linearRampToValueAtTime(0, when + DUR);
  o.start(when);
  o.stop(when + DUR + 0.01);
}
/** Stop every sound and every pending step (trial timers, the test tone). */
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
let msg = { key: "freq_dl.choose", c: null }, fb = "", note = "";
const say = (key, c = null) => { msg = { key, c }; paintStatus(); };
const paintStatus = () => { $("#tStatus").textContent = msg.key ? t(msg.key, { cond: msg.c != null ? label(msg.c) : "" }) : ""; };
const setFeedback = v => { fb = v; paintFeedback(); };
function paintFeedback() {
  const e = $("#feedback");
  e.textContent = fb ? t("freq_dl." + fb) : "";
  e.className = "feedback" + (fb === "ok" ? " ok-text" : fb === "ng" ? " err-text" : "");
}
const paintNote = () => { $("#rStatus").textContent = note ? t(note) : ""; };
const paintTestBtn = () => { $("#testBtn").textContent = t(testOn ? "freq_dl.step1.stop" : "freq_dl.step1.play"); };

// ---- step 1 ----
$("#testBtn").addEventListener("click", () => {
  audio();
  if (testOn) { silence(); return; }
  // During a run the test tone would overlap the trial tones (and beat with them)
  if (run) { say("freq_dl.testBusy"); return; }
  const beep = () => toneAt(ctx.currentTime + 0.05, 1000, BASE_DB);
  beep();
  testOn = setInterval(beep, 700);
  paintTestBtn();
});

// ---- step 2 ----
// The condition to measure next: the first one not yet measured. The chart shows the first one measured.
let cond = (CONDS.find(c => !isDone(c.f)) || CONDS[0]).f;
let plotCond = (CONDS.find(c => isDone(c.f)) || CONDS[0]).f;
let run = null, target = null, waiting = false;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
function setAB(on) {
  $("#ansA").disabled = !on;
  $("#ansB").disabled = !on;
}

function trial() {
  waiting = false;
  setAB(false);
  const p = trialPlan(run);            // which pair has the difference, the frequencies and the roved levels
  target = p.target;
  const pair = (when, q) => {
    toneAt(when, q.f1, q.db1);
    toneAt(when + DUR + GAP, q.f2, q.db2);
  };
  const t0 = ctx.currentTime + 0.35;
  pair(t0, p.pairs[0]);
  pair(t0 + SET + ISI, p.pairs[1]);
  later(() => $("#ansA").classList.add("playing"), 350);
  later(() => $("#ansA").classList.remove("playing"), 350 + SET * 1000);
  later(() => $("#ansB").classList.add("playing"), 350 + (SET + ISI) * 1000);
  later(() => {
    $("#ansB").classList.remove("playing");
    waiting = true;
    setAB(true);
    say("freq_dl.question");
  }, 350 + (2 * SET + ISI) * 1000);
  setFeedback("");
  say("freq_dl.listen");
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
  st.runs[run.f] = run;
  save();
  const f = run.f;
  run = null;
  plotCond = f;
  const rest = CONDS.find(c => !isDone(c.f));
  if (rest) cond = rest.f;              // select the condition still to do
  say(rest ? "freq_dl.finishedNext" : "freq_dl.finishedAll", f);
  $("#abortBtn").disabled = true;
  $("#startBtn").disabled = false;
  paint();
}

function progress() {
  $("#progress").textContent = run
    ? t("freq_dl.progress", { n: run.trials.length + 1, r: run.reversals.length, max: REV_STOP })
    : "";
}

function begin(c) {
  if (run) return;
  $("#restartAsk").hidden = true;
  $("#clearAsk").hidden = true;
  note = "";
  paintNote();
  run = newRun(c);
  plotCond = c.f;
  $("#startBtn").disabled = true;
  $("#abortBtn").disabled = false;
  paint();
  trial();
}
const paintRestart = () => { $("#restartText").textContent = t("freq_dl.restartAsk", { cond: label(cond) }); };
$("#startBtn").addEventListener("click", () => {
  audio();
  if (testOn) silence();
  if (run) return;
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
$("#abortBtn").addEventListener("click", () => abort("freq_dl.aborted"));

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
  const pick = { "#conds": f => { cond = f; $("#restartAsk").hidden = true; }, "#plotConds": f => { plotCond = f; } };
  for (const id of Object.keys(pick)) {
    $(id).replaceChildren(...CONDS.map(c => el("button", {
      type: "button", class: "btn cond", onclick: () => { pick[id](c.f); paint(); },
    }, el("span", { class: "name" }), el("span", { class: "mark" }))));
  }
}
function paintConds() {
  for (const [id, sel, lock] of [["#conds", cond, !!run], ["#plotConds", plotCond, false]]) {
    CONDS.forEach((c, i) => {
      const b = $(id).children[i], r = st.runs[c.f], done = isDone(c.f);
      b.classList.toggle("done", done);
      b.setAttribute("aria-pressed", String(sel === c.f));
      b.disabled = lock;
      b.querySelector(".name").textContent = label(c.f);
      b.querySelector(".mark").textContent = done ? t("freq_dl.markDone", { v: fmt(r.threshold) }) : t("freq_dl.markNot");
    });
  }
}

// ---- step 3 ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const okColor = () => getComputedStyle(document.documentElement).getPropertyValue("--ok").trim() || "#15803D";
// Δf on each trial (log scale): ● correct, ○ wrong, boxed = reversal; dashed line = threshold.
function paintPlot() {
  const pal = palette(), ok = okColor();
  const r = run && run.f === plotCond ? run : st.runs[plotCond];
  const box = $("#plot");
  const cw = Math.round(box.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 310 : 360, m = { l: nar ? 46 : 62, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 48 : 52 };
  const fT = nar ? 13 : 12, fA = 13;
  const tr = r ? r.trials : [];
  const n = Math.max(20, tr.length + 2);
  const vals = tr.map(q => q.df).concat(r && r.threshold ? [r.threshold] : []);
  const lo = Math.min(1, ...vals) / 1.5, hi = Math.max(r ? condOf(r.f).start * 2 : 40, ...vals) * 1.5;
  const x = i => m.l + (i + 0.5) / n * (W - m.l - m.r);
  const y = v => m.t + (Math.log(hi) - Math.log(v)) / (Math.log(hi) - Math.log(lo)) * (H - m.t - m.b);
  const name = label(plotCond);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (const v of [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) {
    if (v < lo || v > hi) continue;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${v}</text>`;
  }
  for (let i = 0; i < n; i += 5) s += `<text x="${x(i)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${i + 1}</text>`;
  if (tr.length > 1) s += `<polyline fill="none" stroke="${pal.accent}" stroke-opacity=".45" stroke-width="1.5" points="${tr.map((q, i) => x(i) + "," + y(q.df)).join(" ")}"/>`;
  tr.forEach((q, i) => {
    if (q.rev) s += `<rect x="${x(i) - 8}" y="${y(q.df) - 8}" width="16" height="16" fill="none" stroke="${pal.ink}" stroke-width="1.2"/>`;
    s += `<circle cx="${x(i)}" cy="${y(q.df)}" r="4.5" fill="${q.ok ? pal.accent : pal.chartBg}" stroke="${q.ok ? pal.accent : pal.muted}" stroke-width="1.8"/>`;
  });
  if (r && r.threshold) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(r.threshold)}" y2="${y(r.threshold)}" stroke="${ok}" stroke-dasharray="6 4" stroke-width="1.6"/>`;
    s += `<text x="${W - m.r - 6}" y="${y(r.threshold) - 7}" font-size="${fT}" text-anchor="end" fill="${ok}">${esc(t("freq_dl.plot.thr", { v: fmt(r.threshold) }))}</text>`;
  }
  if (!tr.length) s += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("freq_dl.plot.empty", { cond: name }))}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("freq_dl.plot.x", { cond: name }))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("freq_dl.plot.y"))}</text>`;
  box.innerHTML = s + "</svg>";
}
function paintTable() {
  $("#table tbody").replaceChildren(...CONDS.map(c => {
    const r = st.runs[c.f], done = isDone(c.f);
    const cells = [label(c.f), done ? fmt(r.threshold) : "—", done ? percent(r) : "—", done ? String(r.trials.length) : "—"];
    return el("tr", {}, ...cells.map(v => el("td", { text: v })));
  }));
}

let box = null;
function paint() {
  paintConds();
  paintPlot();
  paintTable();
  progress();
  $("#clearBtn").disabled = !!run || !doneRuns(st).length;
  if (box) box.update();
}

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => {
  if (run) return;
  $("#clearAsk").hidden = false;
  $("#clearNo").focus();
});
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  if (run) return;
  st = { runs: {} };
  save();
  cond = plotCond = CONDS[0].f;
  $("#restartAsk").hidden = true;
  note = "freq_dl.cleared";
  paintNote();
  say("freq_dl.choose");
  paint();
});

const setTitle = () => { document.title = plain(`${t("exp.freq_dl.title")} | ${t("site.name")}`); };
setTitle();
buildConds();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "freq_dl" });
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
  if (run) { abort("freq_dl.leftRun"); return; }
  const wasOn = !!testOn;
  silence();
  if (wasOn) say("freq_dl.left");
});

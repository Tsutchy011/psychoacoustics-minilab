// Stream segregation. The sounds and steps are in logic.js: sine tones in a low–high–low–pause gallop, low 500 Hz,
// high 2/4/8/12 semitones above, at five tempos. After each step of about 5 s the student chooses how it sounded:
// one sequence, two streams, or either; the answer starts the next step. The result is a grid in the orientation of
// the figure in textbooks. The class version (exp_streaming.html) works the same way.

import { t, initLangButtons, plain, richText, lang } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import {
  SEMIS, STEPS, N_STEP, ANSWERS, LEVEL, RAMP, TONE, STEP_SEC, NEXT_MS, TEST_MS, TEST_SEMI,
  gain, rateOf, slotFreq, stepPlan, cleanAnswers, remaining, answerAt, resultString,
} from "./logic.js";

const KEY = "pc.exp.streaming";
// Words per answer (written out in full so that every key can be found in the dictionaries)
const WORDS = {
  one: { name: "streaming.ans.one", sub: "streaming.sub.one", cell: "streaming.cell.one" },
  either: { name: "streaming.ans.either", sub: "streaming.sub.either", cell: "streaming.cell.either" },
  two: { name: "streaming.ans.two", sub: "streaming.sub.two", cell: "streaming.cell.two" },
};

await loadSpec("streaming");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved answers: { ans: { 2: "11111", … }, updated } ----
// (until 2026-12-24 the page measured boundaries and saved them under "last" or "bound": those are not read)
let st = { ans: cleanAnswers((store.get(KEY, null) || {}).ans) };
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- audio ----
let ctx = null, timer = null, beatTimer = null, nextAt = 0, slot = 0, firstAt = 0;
let srcs = [], stepTimer = null, testOn = false;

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
/** Stop every tone, and forget the timer that waits for the end of a step or for the next one. */
function silence() {
  clearTimeout(stepTimer);
  stepTimer = null;
  for (const o of srcs) {
    try { o.stop(); } catch { /* already stopped */ }
    try { o.disconnect(); } catch { /* already disconnected */ }
  }
  srcs = [];
}

// ---- step 1: the test sound, a gallop at 120 ms per tone, scheduled a little ahead, until stopped ----
function scheduler() {
  const d = TEST_MS / 1000;
  while (nextAt < ctx.currentTime + 0.25) {
    const f = slotFreq(slot, TEST_SEMI);
    if (f != null) beep(nextAt, f, d * TONE);
    nextAt += d;
    slot++;
  }
}
function lamps(k = Math.floor((ctx.currentTime - firstAt) * 1000 / TEST_MS) % 4) {
  for (let i = 0; i < 4; i++) $("#b" + i).classList.toggle("on", i === k && i !== 3);
}
function startTest() {
  if (busy()) halt("streaming.testInstead");      // a step waiting for its answer stays open
  audio();
  testOn = true;
  nextAt = firstAt = ctx.currentTime + 0.1;
  slot = 0;
  timer = setInterval(scheduler, 60);
  beatTimer = setInterval(lamps, 40);
  scheduler();
  paintTest();
}
function stopTest() {
  if (!testOn) return;
  clearInterval(timer);
  clearInterval(beatTimer);
  timer = beatTimer = null;
  testOn = false;
  silence();
  lamps(-1);
  paintTest();
}
$("#testBtn").addEventListener("click", () => { if (testOn) stopTest(); else startTest(); });
function paintTest() {
  $("#testBtn").textContent = t(testOn ? "streaming.step1.stop" : "streaming.step1.play");
  $("#testInfo").textContent = testOn ? t("streaming.test.info", { ms: TEST_MS, rate: rateOf(TEST_MS).toFixed(1) }) : "";
}

// ---- step 2: one frequency difference at a time, step by step ----
// phase: idle → play (sounding) → ask (waiting for the answer) → wait (a moment before the next step) → play …
// got: the answers so far at this frequency difference. They are kept once all steps have one; a series that is
// stopped starts again at step 1.
const run = { sm: remaining(st.ans)[0] || null, got: "", phase: "idle" };
let msg = [];                              // the words shown, as [key, vars] pairs, to draw them again in the other language
const busy = () => run.phase === "play" || run.phase === "wait";
const stepNow = () => (run.phase === "idle" ? 0 : run.got.length + (run.phase === "wait" ? 0 : 1));

function say(...m) { msg = m; paintMsg(); }
function paintMsg() { $("#status").textContent = msg.map(([key, vars]) => t(key, vars)).join(lang() === "ja" ? "" : " "); }

const fcs = SEMIS.map(sm => el("button", { class: "btn fc", type: "button", onclick: () => choose(sm) },
  el("span", { class: "lab", text: String(sm) }), el("span", { class: "mark" })));
$("#fcs").replaceChildren(...fcs);
const beads = STEPS.map((ms, i) => el("span", { text: String(i + 1) }));
$("#beads").replaceChildren(...beads);
const answers = ANSWERS.map(a => {
  const b = el("button", { class: `btn ${a.name}`, type: "button" }, el("span", { class: "name" }), el("span", { class: "how" }));
  b.addEventListener("click", () => answer(a.id, b));
  return b;
});
$("#answers").replaceChildren(...answers);

function paintRun() {
  const on = run.phase !== "idle", k = stepNow();
  fcs.forEach((b, i) => {
    const done = !!st.ans[SEMIS[i]];
    b.classList.toggle("done", done);
    b.setAttribute("aria-pressed", String(run.sm === SEMIS[i]));
    b.setAttribute("aria-label", plain(t("streaming.semi", { v: SEMIS[i] }) + (done ? " " + t("streaming.done") : "")));
    b.disabled = on;                       // no other choice while a series is under way
    b.querySelector(".mark").textContent = done ? "✓" : "—";
  });
  beads.forEach((s, i) => {
    s.classList.toggle("on", on && i + 1 === k);
    s.classList.toggle("past", on && i + 1 < k);
  });
  $("#now").textContent = on ? t("streaming.stepNow", { i: k, ms: STEPS[k - 1] }) : "";
  $("#playBtn").disabled = run.sm == null || busy();
  $("#playBtn").textContent = t(run.phase === "ask" ? "streaming.again" : "streaming.play");
  // While an answer is awaited the second button goes back to step 1: a way out after a wrong press
  const back = run.phase === "ask" && run.got !== "";
  $("#stopBtn").textContent = t(back ? "streaming.back" : "streaming.stopSound");
  $("#stopBtn").disabled = !back && !busy();
  answers.forEach((b, i) => {
    const w = WORDS[ANSWERS[i].name];
    // aria-disabled, not disabled: the keyboard stays on the button from step to step
    b.setAttribute("aria-disabled", String(run.phase !== "ask"));
    b.classList.remove("picked");
    b.querySelector(".name").textContent = t(w.name);
    b.querySelector(".how").textContent = t(w.sub);
  });
}
function choose(sm) {
  if (run.phase !== "idle") return;
  run.sm = sm;
  paintRun();
  say([st.ans[sm] ? "streaming.chosenAgain" : "streaming.chosen", { n: sm }]);
}
function playStep() {
  stopTest();
  audio();
  silence();
  run.phase = "play";
  const plan = stepPlan(run.got.length + 1, run.sm, ctx.currentTime);
  for (const q of plan.tones) beep(q.t, q.f, q.dur);
  stepTimer = setTimeout(() => {
    stepTimer = null;
    srcs = [];
    run.phase = "ask";
    paintRun();
    say(["streaming.answerNow"], ...(run.got.length < N_STEP - 1 ? [["streaming.thenNext"]] : []));
  }, Math.max(0, (plan.end - ctx.currentTime) * 1000));
  paintRun();
  say(["streaming.playing"]);
}
function answer(id, b) {
  if (run.phase !== "ask") return;
  run.got += id;
  if (run.got.length < N_STEP) {
    run.phase = "wait";
    paintRun();
    b.classList.add("picked");             // shows the press until the next step starts
    stepTimer = setTimeout(playStep, NEXT_MS);
    return;
  }
  const sm = run.sm;
  st.ans[sm] = run.got;
  save();
  Object.assign(run, { sm: remaining(st.ans)[0] || null, got: "", phase: "idle" });
  paint();
  if (run.sm == null) say(["streaming.done.all"]);
  else say(["streaming.done.one", { n: sm, next: run.sm }]);
}
/** Stop in the middle of a series: it starts again at step 1. */
function halt(why) {
  silence();
  Object.assign(run, { got: "", phase: "idle" });
  paintRun();
  say([why], ["streaming.fromStep1", { n: run.sm }]);
}
$("#playBtn").addEventListener("click", () => { if (run.sm != null && !busy()) playStep(); });
$("#stopBtn").addEventListener("click", () => {
  if (busy()) halt("streaming.stopped");
  else if (run.phase === "ask") { run.got = ""; playStep(); }
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopTest();
  silence();
  st = { ans: {} };
  save();
  Object.assign(run, { sm: SEMIS[0], got: "", phase: "idle" });
  paint();
  say(["streaming.start", { n: run.sm }]);
});

// ---- step 3: the grid, in the orientation of the textbook figure (fast to the left, large differences on top) ----
const across = [...STEPS].reverse(), down = [...SEMIS].reverse();
const cells = Object.fromEntries(down.map(sm => [sm, across.map(() => el("td"))]));
$("#grid tbody").replaceChildren(...down.map(sm => el("tr", {}, el("th", { scope: "row", text: String(sm) }), cells[sm])));
const ends = ["streaming.chart.fast", "streaming.chart.x", "streaming.chart.slow"].map(k => el("span", { dataset: { i18n: k }, class: k === "streaming.chart.x" ? "name" : null }));
$("#grid tfoot").replaceChildren(
  el("tr", {}, el("td"), across.map(ms => el("th", { scope: "col", text: String(ms) }))),
  el("tr", {}, el("td"), el("th", { colspan: N_STEP }, el("div", { class: "ends" }, ends))));
const nameOf = id => (ANSWERS.find(a => a.id === id) || {}).name || "";

function paintResult() {
  for (const sm of down) {
    across.forEach((ms, i) => {
      const a = nameOf(answerAt(st.ans, sm, ms)), td = cells[sm][i];
      td.className = a;
      td.textContent = a ? t(WORDS[a].cell) : "—";
      td.setAttribute("aria-label", a ? plain(t(WORDS[a].name)) : "—");
    });
  }
  ends.forEach(e => { e.textContent = t(e.dataset.i18n); });
  $("#key").replaceChildren(...ANSWERS.map(a => el("span", {}, el("i", { class: a.name, text: t(WORDS[a.name].cell) }), t(WORDS[a.name].name))));
  // How the answers usually fall is said only when all are in: not before the experiment
  const left = remaining(st.ans), some = left.length < SEMIS.length;
  $("#doneNote").hidden = left.length > 0;
  $("#todo").hidden = !some || !left.length;
  $("#todo").textContent = t("streaming.todo", { list: left.join(lang() === "ja" ? "・" : ", ") });
}

// The result can be sent as soon as one frequency difference is finished.
const value = () => resultString(st.ans) || null;

let box = null;
function paint() {
  paintRun();
  paintResult();
  $("#step2Text").innerHTML = richText(t("streaming.step2.text", { n: N_STEP, sec: STEP_SEC }));
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.streaming.title")} | ${t("site.page")}`); };
setTitle();
box = sendBox($("#send"), cls, value, { expId: "streaming" });
paintTest();
paint();
say(run.sm == null ? ["streaming.allDone"] : ["streaming.start", { n: run.sm }]);

addEventListener("langchange", () => {
  setTitle();
  paintTest();
  paint();
  paintMsg();
});

// Leaving the page stops the sound (browsers cut it anyway); playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  stopTest();
  if (busy()) halt("streaming.left");      // an answer still awaited stays open
});

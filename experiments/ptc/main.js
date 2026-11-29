// Psychophysical tuning curve, moved from the class version (exp_ptc.html, 2026-11).
// The sounds are the same: a 1 kHz probe (300 ms pulses with 20 ms raised-cosine ramps, 300 ms apart, 10 per series,
// 5 dB apart) and 50 Hz wide bands of noise (sinusoids 0.5 Hz apart with random phases, a seamless 2 s loop)
// at a fixed −20 dB re full scale. Threshold elevation = masked threshold − threshold without masker.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import { signed } from "../../js/stats.js";
import {
  FCS, PROBE_F, NOISE_T, ON, OFF, N_STEP, REPEATS, PROBE_START, MASK_DB, TEST_DB, TEST_N,
  mean, gain, levels, emptyState, readState, answerQuiet, startOf, answerMasked, quietTh, rows, resultString,
  fillPulse, fillNoise,
} from "./logic.js";

const KEY = "pc.exp.ptc";

await loadSpec("ptc");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved answers ----
let st = readState(store.get(KEY, null));
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- status lines: each remembers its message, so that a language switch can redraw it ----
const said = new Map();
function say(node, key = "", vars = {}) {
  said.set(node, { key, vars });
  node.textContent = key ? t(key, vars) : "";
}
const resay = () => { for (const [node, { key, vars }] of said) node.textContent = key ? t(key, vars) : ""; };

// ---- audio ----
let ctx = null, probeBuf = null, maskNode = null, nodes = [], timers = [];
let live = null, testing = false, current = null;   // live: the series { kind: "probe" | "mask", fc, s0, playing }
const noiseBufs = {};
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
function probeBuffer() {
  if (probeBuf) return probeBuf;
  const fs = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(ON * fs), fs);
  fillPulse(b.getChannelData(0), PROBE_F, fs);
  return (probeBuf = b);
}
function noiseBuffer(fc) {
  if (noiseBufs[fc]) return noiseBufs[fc];
  const fs = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(NOISE_T * fs), fs);
  fillNoise(b.getChannelData(0), fc, fs);
  return (noiseBufs[fc] = b);
}
function pulse(buf, db, when) {
  const g = ctx.createGain();
  g.gain.value = gain(db);
  g.connect(ctx.destination);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(g);
  s.start(when);
  nodes.push({ s, g });
}
function stopPulses() {   // the pulses still to come as well as the one playing
  for (const { s, g } of nodes) {
    try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.012); s.stop(ctx.currentTime + 0.08); } catch { /* already stopped */ }
  }
  nodes = [];
}
function stopMask() {
  if (!maskNode) return;
  const n = maskNode;
  maskNode = null;
  n.g.gain.cancelScheduledValues(ctx.currentTime);
  n.g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  setTimeout(() => { try { n.src.stop(); } catch { /* already stopped */ } n.src.disconnect(); n.g.disconnect(); }, 150);
}
function beads(box, k) {
  if (!box.children.length) for (let i = 0; i < N_STEP; i++) box.append(document.createElement("span"));
  [...box.children].forEach((el, i) => { el.className = i === k ? "on" : i < k ? "past" : ""; });
}
const clearBeads = box => { for (const el of [...box.children]) el.className = ""; };
function stopAll() {
  timers.forEach(clearTimeout);
  timers = [];
  if (ctx) { stopMask(); stopPulses(); }
  clearBeads($("#beads"));
  clearBeads($("#beadsP"));
  if (live) say(live.kind === "probe" ? $("#thStatus") : $("#mStatus"), "ptc.stopped");   // a series cut short is not recorded
  live = null;
  testing = false;
  $("#testBtn").textContent = t("ptc.step1.play");
  $("#counts").hidden = true;
  $("#countsP").hidden = true;
  $("#probeBtn").disabled = false;
  $("#playBtn").disabled = current == null || st.probe == null;
}
// The probe 10 times from PROBE_START down in 5 dB steps, without masker
function probeSeries(done) {
  audio();
  const buf = probeBuffer(), t0 = ctx.currentTime + 0.4;
  levels(PROBE_START).forEach((db, i) => {
    pulse(buf, db, t0 + i * (ON + OFF));
    timers.push(setTimeout(() => beads($("#beadsP"), i), (t0 - ctx.currentTime + i * (ON + OFF)) * 1000));
  });
  timers.push(setTimeout(() => { clearBeads($("#beadsP")); nodes = []; done(); },
    (t0 - ctx.currentTime + N_STEP * (ON + OFF) + 0.2) * 1000));
  live = { kind: "probe", playing: true };
}
// The masker plays on at one level while the probe gets 5 dB softer each time.
// (An earlier class version kept the probe fixed and raised the masker step by step, but each change of the
// masker level made a click that was itself a cue. A masker that does not change avoids it. What is measured is
// the same: for each masker frequency, the probe level that is just audible, i.e. the masked threshold.)
function maskSeries(fc, s0, done) {
  audio();
  const buf = probeBuffer(), nb = noiseBuffer(fc);   // made before the start time is set (the first one takes a moment)
  const t0 = ctx.currentTime + 0.4;
  const g = ctx.createGain();
  g.gain.value = gain(MASK_DB);
  g.connect(ctx.destination);
  const src = ctx.createBufferSource();
  src.buffer = nb;
  src.loop = true;
  src.connect(g);
  src.start(t0 - 0.3);
  maskNode = { src, g };
  levels(s0).forEach((db, i) => {
    const at = t0 + i * (ON + OFF);
    pulse(buf, db, at);
    timers.push(setTimeout(() => beads($("#beads"), i), (at - ctx.currentTime) * 1000));
  });
  timers.push(setTimeout(() => { clearBeads($("#beads")); stopMask(); nodes = []; done(); },
    (t0 - ctx.currentTime + N_STEP * (ON + OFF) + 0.2) * 1000));
  live = { kind: "mask", fc, s0, playing: true };
}

// ---- step 1: six probe pulses for setting the volume ----
$("#testBtn").addEventListener("click", () => {
  audio();
  if (testing) { stopAll(); return; }
  stopAll();
  audio();
  const buf = probeBuffer(), t0 = ctx.currentTime + 0.05;
  for (let i = 0; i < TEST_N; i++) pulse(buf, TEST_DB, t0 + i * (ON + OFF));
  testing = true;
  $("#testBtn").textContent = t("ptc.step1.stop");
  timers.push(setTimeout(() => {
    testing = false;
    nodes = [];
    $("#testBtn").textContent = t("ptc.step1.play");
  }, TEST_N * (ON + OFF) * 1000 + 200));
});

// ---- step 2: threshold without masker ----
function countButtons(box, fn) {
  for (let n = 0; n <= N_STEP; n++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.textContent = String(n);
    b.addEventListener("click", () => fn(n));
    box.append(b);
  }
}
$("#probeBtn").addEventListener("click", () => {
  stopAll();
  audio();
  $("#probeBtn").disabled = true;
  $("#countsP").hidden = true;
  say($("#thStatus"), "ptc.playing");
  probeSeries(() => {
    if (live) live.playing = false;
    $("#countsP").hidden = false;
    say($("#thStatus"), "ptc.ask");
  });
});
function recordProbe(n) {
  if (!live || live.kind !== "probe" || live.playing) return;
  const th = $("#thStatus");
  $("#countsP").hidden = true;
  live = null;
  $("#probeBtn").disabled = false;
  const r = answerQuiet(st, n);
  // 0 or all 10: not recorded; the volume needs changing
  if (r.kind === "none") { say(th, "ptc.thNone"); return; }
  if (r.kind === "all") { say(th, "ptc.thAll"); return; }
  if (r.kind === "done") {
    say(th, "ptc.thDone", { th: signed(r.th), probe: signed(r.probe) });
    $("#step3").setAttribute("aria-disabled", "false");
    say($("#mStatus"), "ptc.chooseFreq");
  } else say(th, "ptc.thAgain", { n });
  save();
  paint();
}

// ---- step 3: seven masker frequencies, two runs each ----
const freqBtns = {};
for (const fc of FCS) {
  const b = document.createElement("button"), lab = document.createElement("span"), sub = document.createElement("small");
  b.type = "button";
  b.className = "btn pick";
  b.append(lab, sub);
  b.addEventListener("click", () => {
    stopAll();
    current = fc;
    paint();
    $("#playBtn").disabled = false;
    say($("#mStatus"), "ptc.freqChosen", { f: fc });
  });
  $("#fcs").append(b);
  freqBtns[fc] = { b, lab, sub };
}
function paintFcs() {
  for (const fc of FCS) {
    const { b, lab, sub } = freqBtns[fc], got = (st.masker[fc] || []).length;
    b.classList.toggle("done", got >= REPEATS);
    b.setAttribute("aria-pressed", String(current === fc));
    b.disabled = st.probe == null;
    lab.textContent = fc + " Hz";
    sub.textContent = got >= REPEATS
      ? t("ptc.freq.done", { v: signed(Math.round(mean(st.masker[fc]) - quietTh(st))) })
      : t("ptc.freq.runs", { n: got });
  }
  if (!live) $("#playBtn").disabled = current == null || st.probe == null;
}
$("#playBtn").addEventListener("click", () => {
  if (current == null || st.probe == null) return;
  const fc = current, s0 = startOf(st, fc);
  stopAll();                    // the test tone may still be playing
  $("#playBtn").disabled = true;
  $("#counts").hidden = true;
  say($("#mStatus"), "ptc.maskPlaying");
  maskSeries(fc, s0, () => {
    if (live) live.playing = false;
    $("#counts").hidden = false;
    say($("#mStatus"), "ptc.ask");
  });
});
function recordMask(n) {
  if (!live || live.kind !== "mask" || live.playing) return;
  const { fc, s0 } = live, m = $("#mStatus");
  $("#counts").hidden = true;
  live = null;
  $("#playBtn").disabled = false;
  const r = answerMasked(st, fc, s0, n);
  save();
  // None heard: start higher (at most −6 dB). All heard: start lower. Neither is recorded.
  if (r.kind === "none") { say(m, "ptc.none"); return; }
  if (r.kind === "top") { say(m, "ptc.top"); return; }
  if (r.kind === "all") { say(m, "ptc.all"); return; }
  if (r.got < REPEATS) say(m, "ptc.again", { n });
  else {
    say(m, rows(st).length < FCS.length ? "ptc.doneNext" : "ptc.doneAll",
      { f: fc, v: signed(Math.round(mean(st.masker[fc]) - quietTh(st))) });
    current = null;
  }
  paint();
}
$("#stopBtn").addEventListener("click", () => {
  const k = live ? live.kind : "";
  stopAll();
  say(k === "probe" ? $("#thStatus") : $("#mStatus"), "ptc.stopped");
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopAll();
  st = emptyState();
  save();
  current = null;
  $("#step3").setAttribute("aria-disabled", "true");
  say($("#thStatus"));
  say($("#mStatus"), "ptc.cleared");
  paint();
});

// ---- step 4: result ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
function plot(el) {
  const pal = palette();
  const cw = Math.round(el.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 330 : 380;
  const m = { l: nar ? 46 : 62, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 54 : 58 };
  const fT = nar ? 13 : 12, fA = 13, fN = nar ? 12 : 11;
  // Frequency on a linear axis (not logarithmic), ±500 Hz around 1 kHz so that both sides get the same width
  const lx = PROBE_F - 500, hx = PROBE_F + 500;
  const x = f => m.l + (f - lx) / (hx - lx) * (W - m.l - m.r);
  const data = rows(st);
  let lo = 0, hi = 40;
  for (const p of data) { lo = Math.min(lo, p.rel - 5); hi = Math.max(hi, p.rel + 5); }
  lo = Math.floor(lo / 10) * 10;
  hi = Math.ceil(hi / 10) * 10;
  const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = lo; v <= hi; v += 10) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? pal.dot : pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${signed(v)}</text>`;
  }
  // Ticks in kHz: "1000" and "1100" would run into each other on a phone
  for (const f of FCS) {
    s += `<line x1="${x(f)}" x2="${x(f)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    s += `<text x="${x(f)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${f / 1000}</text>`;
  }
  s += `<line x1="${x(PROBE_F)}" x2="${x(PROBE_F)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.accent}" stroke-dasharray="4 4" opacity=".5"/>`;
  s += `<text x="${x(PROBE_F) + 6}" y="${m.t + fN + 4}" font-size="${fN}" fill="${pal.accent}">${esc(t("ptc.chart.mark"))}</text>`;
  if (data.length > 1) s += `<polyline fill="none" stroke="${pal.accent}" stroke-width="2.5" points="${data.map(p => x(p.f) + "," + y(p.rel)).join(" ")}"/>`;
  for (const p of data) {
    s += `<circle cx="${x(p.f)}" cy="${y(p.rel)}" r="5.5" fill="${pal.chartBg}" stroke="${pal.accent}" stroke-width="2.5"/>`;
    s += `<text x="${x(p.f)}" y="${y(p.rel) - 11}" font-size="${fN}" text-anchor="middle" fill="${pal.ink}">${signed(Math.round(p.rel))}</text>`;
  }
  if (!data.length) s += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("ptc.own.empty"))}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("ptc.chart.x"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("ptc.chart.y"))}</text>`;
  el.innerHTML = s + "</svg>";
}
function paintTable() {
  const tb = $("#ownTable tbody"), q = quietTh(st);
  tb.replaceChildren();
  for (const p of rows(st)) {
    const tr = document.createElement("tr");
    for (const txt of [
      p.f + " Hz",
      signed(Math.round(p.rel)) + " dB",
      signed(Math.round(p.runs[0] - q)),
      p.runs[1] != null ? signed(Math.round(p.runs[1] - q)) : "—",
    ]) {
      const td = document.createElement("td");
      td.textContent = txt;
      tr.append(td);
    }
    tb.append(tr);
  }
}

let box = null;
function paint() {
  paintFcs();
  const ready = resultString(st) != null;
  $("#step4").hidden = !ready;          // the result shows once all seven frequencies are in
  $("#step4Wait").hidden = ready;
  paintTable();
  if (ready) plot($("#ownPlot"));
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.ptc.title")} | ${t("site.name")}`); };
setTitle();
countButtons($("#countsP"), recordProbe);
countButtons($("#counts"), recordMask);
if (st.probe != null) {
  $("#step3").setAttribute("aria-disabled", "false");
  say($("#thStatus"), "ptc.thDone", { th: signed(Math.round(mean(st.th))), probe: signed(st.probe) });
  say($("#mStatus"), "ptc.chooseFreq");
} else say($("#mStatus"), "ptc.needStep2");
box = sendBox($("#send"), cls, () => resultString(st), { expId: "ptc" });
paint();

let rt = 0;
addEventListener("resize", () => {
  clearTimeout(rt);
  rt = setTimeout(() => { if (!$("#step4").hidden) plot($("#ownPlot")); }, 150);
});
addEventListener("langchange", () => {
  setTitle();
  $("#testBtn").textContent = t(testing ? "ptc.step1.stop" : "ptc.step1.play");
  resay();
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paint);

// Leaving the page stops the sound (browsers cut it anyway); playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  const k = live ? live.kind : "";
  stopAll();
  if (k) say(k === "probe" ? $("#thStatus") : $("#mStatus"), "ptc.leftSeries");
});

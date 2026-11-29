// Masking pattern, moved from the class version (exp_masking_pattern.html, 2026-11).
// The sounds are the same: a 1 kHz band of noise 100 Hz wide (sinusoids 0.5 Hz apart with random phases, a seamless
// 2 s loop) at −24 dB re full scale, and 300 ms tone pulses (20 ms raised-cosine ramps, 300 ms apart), 10 per series,
// 5 dB apart. The threshold is the level of the last pulse heard; masking = threshold with − without the masker.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import { erbN, signed } from "../../js/stats.js";
import {
  FREQS, FC, BW, NOISE_T, MASK_DB, ON, OFF, N_PULSE, REPEATS, START, MODES,
  mean, gain, levels, emptyState, readState, startOf, answer, doneCount, val, rel, amount, resultString,
  fillPulse, fillNoise,
} from "./logic.js";

const KEY = "pc.exp.masking_pattern";
const MODE_KEY = { masked: "masking_pattern.mode.masked", quiet: "masking_pattern.mode.quiet" };

await loadSpec("masking_pattern");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const hz = f => (f >= 1000 ? f / 1000 + " kHz" : f + " Hz");
const minus = v => (v < 0 ? "−" + Math.abs(v) : String(v));   // minus sign but no plus (the class version's table)

// ---- saved answers ----
let st = readState(store.get(KEY, null));
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };
// The condition is remembered: coming back to the page must not switch to the other one halfway through.
let mode = st.mode;

// ---- status lines: each remembers its message, so that a language switch can redraw it ----
const said = new Map();
const fill = vars => Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === "function" ? v() : v]));
function say(node, key = "", vars = {}) {
  said.set(node, { key, vars });
  node.textContent = key ? t(key, fill(vars)) : "";
}
const resay = () => { for (const [node, { key, vars }] of said) node.textContent = key ? t(key, fill(vars)) : ""; };

// ---- audio ----
let ctx = null, noiseBuf = null, maskNode = null, nodes = [], timers = [];
let live = null, testing = false, practicing = false, current = null;   // live: the measured series { f, s0, playing }
const pulseBufs = {};
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
function pulseBuf(f) {
  if (pulseBufs[f]) return pulseBufs[f];
  const fs = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(ON * fs), fs);
  fillPulse(b.getChannelData(0), f, fs);
  return (pulseBufs[f] = b);
}
function noiseBuffer() {
  if (noiseBuf) return noiseBuf;
  const fs = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(NOISE_T * fs), fs);
  fillNoise(b.getChannelData(0), fs);
  return (noiseBuf = b);
}
function startMask(db) {
  stopMask();
  const g = ctx.createGain();
  g.gain.value = 0;
  g.connect(ctx.destination);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer();
  src.loop = true;
  src.connect(g);
  src.start();
  g.gain.setTargetAtTime(gain(db), ctx.currentTime, 0.02);
  maskNode = { src, g };
}
function stopMask() {
  if (!maskNode) return;
  const n = maskNode;
  maskNode = null;
  n.g.gain.cancelScheduledValues(ctx.currentTime);
  n.g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  setTimeout(() => { try { n.src.stop(); } catch { /* already stopped */ } n.src.disconnect(); n.g.disconnect(); }, 150);
}
function stopPulses() {   // the pulses still to come as well as the one playing
  for (const { s, g } of nodes) {
    try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.012); s.stop(ctx.currentTime + 0.08); } catch { /* already stopped */ }
  }
  nodes = [];
}
function beads(box, k) {
  if (!box.children.length) for (let i = 0; i < N_PULSE; i++) box.append(document.createElement("span"));
  [...box.children].forEach((el, i) => { el.className = i === k ? "on" : i < k ? "past" : ""; });
}
const clearBeads = box => { for (const el of [...box.children]) el.className = ""; };

/** 10 pulses of f Hz from s0 down in 5 dB steps, with the masker when withMask. */
function series(f, s0, withMask, box, done) {
  audio();
  const buf = pulseBuf(f);
  if (withMask) noiseBuffer();          // made before the start time is set (the first one takes a moment)
  const t0 = ctx.currentTime + 0.4;
  if (withMask) startMask(MASK_DB);
  levels(s0).forEach((db, i) => {
    const g = ctx.createGain();
    g.gain.value = gain(db);
    g.connect(ctx.destination);
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(g);
    s.start(t0 + i * (ON + OFF));
    nodes.push({ s, g });
    timers.push(setTimeout(() => beads(box, i), (t0 - ctx.currentTime + i * (ON + OFF)) * 1000));
  });
  timers.push(setTimeout(() => {
    clearBeads(box);
    if (withMask) stopMask();
    nodes = [];
    done();
  }, (t0 - ctx.currentTime + N_PULSE * (ON + OFF) + 0.2) * 1000));
}
function stopAll() {
  timers.forEach(clearTimeout);
  timers = [];
  if (ctx) { stopMask(); stopPulses(); }
  clearBeads($("#beads"));
  clearBeads($("#beadsP"));
  if (practicing) say($("#pStatus"));
  if (live) say($("#mStatus"), "masking_pattern.stopped");   // a series cut short is not recorded
  live = null;
  testing = false;
  practicing = false;
  $("#testBtn").textContent = t("masking_pattern.step1.play");
  $("#practiceBtn").disabled = false;
  $("#counts").hidden = true;
  $("#playBtn").disabled = current == null;
}

// ---- step 1: the masker alone, for setting the volume ----
$("#testBtn").addEventListener("click", () => {
  audio();
  if (testing) { stopAll(); return; }
  stopAll();
  audio();
  startMask(MASK_DB);
  testing = true;
  $("#testBtn").textContent = t("masking_pattern.step1.stop");
});

// ---- step 2: practice (1 kHz without masker, not recorded) ----
$("#practiceBtn").addEventListener("click", () => {
  stopAll();
  audio();
  $("#practiceBtn").disabled = true;
  practicing = true;
  say($("#pStatus"), "masking_pattern.practicing");
  series(1000, START.quiet, false, $("#beadsP"), () => {
    practicing = false;
    $("#practiceBtn").disabled = false;
    say($("#pStatus"), "masking_pattern.practiceDone");
  });
});

// ---- step 3: two conditions × five frequencies, two runs each ----
function pick(parent, onClick) {
  const b = document.createElement("button"), lab = document.createElement("span"), sub = document.createElement("small");
  b.type = "button";
  b.className = "btn pick";
  b.append(lab, sub);
  b.addEventListener("click", onClick);
  parent.append(b);
  return { b, lab, sub };
}
const modeBtns = {}, freqBtns = {};
for (const k of MODES) {
  modeBtns[k] = pick($("#modes"), () => {
    stopAll();
    mode = k;
    st.mode = k;
    save();
    current = null;
    paint();
    say($("#mStatus"), "masking_pattern.modeChosen", { mode: () => t(MODE_KEY[k]) });
  });
}
for (const f of FREQS) {
  freqBtns[f] = pick($("#fcs"), () => {
    stopAll();
    current = f;
    paint();
    $("#playBtn").disabled = false;
    say($("#mStatus"), "masking_pattern.freqChosen", { f: hz(f) });
  });
}
function paintButtons() {
  for (const k of MODES) {
    const { b, lab, sub } = modeBtns[k];
    b.setAttribute("aria-pressed", String(mode === k));
    lab.textContent = t(MODE_KEY[k]);
    sub.textContent = t("masking_pattern.mode.done", { n: doneCount(st, k) });
  }
  for (const f of FREQS) {
    const { b, lab, sub } = freqBtns[f], got = (st[mode][f] || []).length;
    b.classList.toggle("done", got >= REPEATS);
    b.setAttribute("aria-pressed", String(current === f));
    lab.textContent = hz(f);
    sub.textContent = got >= REPEATS
      ? t("masking_pattern.freq.done", { v: signed(Math.round(mean(st[mode][f]) - MASK_DB)) })
      : t("masking_pattern.freq.runs", { n: got });
  }
  if (!live) $("#playBtn").disabled = current == null;
}
for (let n = 0; n <= N_PULSE; n++) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn";
  b.textContent = String(n);
  b.addEventListener("click", () => record(n));
  $("#counts").append(b);
}

$("#playBtn").addEventListener("click", () => {
  if (current == null) return;
  const f = current, s0 = startOf(st, mode, f);
  stopAll();                    // the volume-setting masker or the practice may still be playing
  $("#playBtn").disabled = true;
  say($("#mStatus"), "masking_pattern.playing");
  live = { f, s0, playing: true };
  series(f, s0, mode === "masked", $("#beads"), () => {
    if (live) live.playing = false;
    $("#counts").hidden = false;
    say($("#mStatus"), "masking_pattern.ask");
  });
});
function record(n) {
  if (!live || live.playing) return;
  const { f, s0 } = live, here = mode, m = $("#mStatus");
  live = null;
  $("#counts").hidden = true;
  const r = answer(st, here, f, s0, n);
  save();
  $("#playBtn").disabled = false;
  // 0 or all 10: not recorded; the next series starts 20 dB higher or lower
  if (r.kind === "none") { say(m, "masking_pattern.none"); return; }
  if (r.kind === "top") { say(m, "masking_pattern.top"); return; }
  if (r.kind === "all") { say(m, "masking_pattern.all"); return; }
  if (r.got < REPEATS) say(m, "masking_pattern.again", { n });
  else {
    // When one condition is complete, point to the other one (the amount of masking needs both)
    const there = here === "masked" ? "quiet" : "masked";
    say(m, doneCount(st, here) < FREQS.length ? "masking_pattern.doneNext"
      : doneCount(st, there) < FREQS.length ? "masking_pattern.doneOther" : "masking_pattern.doneAll", {
      f: hz(f), v: signed(Math.round(mean(st[here][f]) - MASK_DB)),
      mode: () => t(MODE_KEY[here]), other: () => t(MODE_KEY[there]),
    });
    current = null;
  }
  paint();
}
$("#stopBtn").addEventListener("click", () => {
  const p = practicing;
  stopAll();
  say(p ? $("#pStatus") : $("#mStatus"), "masking_pattern.stopped");
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopAll();
  st = emptyState();
  st.mode = mode;
  save();
  current = null;
  paint();
  say($("#mStatus"), "masking_pattern.cleared");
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
  // ERB-number axis, ±5 ERB around 1 kHz, so that both sides of 1 kHz get the same width
  const c = erbN(FC), lx = c - 5, hx = c + 5;
  const x = f => m.l + (erbN(f) - lx) / (hx - lx) * (W - m.l - m.r);
  const pts = FREQS.filter(f => amount(st, f) != null).map(f => ({ f, v: amount(st, f) }));
  let lo = 0, hi = 30;
  for (const p of pts) { lo = Math.min(lo, p.v - 5); hi = Math.max(hi, p.v + 5); }
  lo = Math.floor(lo / 10) * 10;
  hi = Math.ceil(hi / 10) * 10;
  const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = lo; v <= hi; v += 10) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? pal.dot : pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${signed(v)}</text>`;
  }
  // Ticks in kHz, so that the numbers do not run into each other on a phone
  for (const f of FREQS) {
    s += `<line x1="${x(f)}" x2="${x(f)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    s += `<text x="${x(f)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${f / 1000}</text>`;
  }
  s += `<rect x="${x(FC - BW / 2)}" y="${m.t}" width="${Math.max(2, x(FC + BW / 2) - x(FC - BW / 2))}" height="${H - m.t - m.b}" fill="${pal.accent}" opacity=".1"/>`;
  s += `<text x="${x(FC)}" y="${m.t + fN + 4}" font-size="${fN}" text-anchor="middle" fill="${pal.accent}">${esc(t("masking_pattern.own.band"))}</text>`;
  if (pts.length > 1) s += `<polyline fill="none" stroke="${pal.accent}" stroke-width="2.5" points="${pts.map(p => x(p.f) + "," + y(p.v)).join(" ")}"/>`;
  for (const p of pts) {
    s += `<circle cx="${x(p.f)}" cy="${y(p.v)}" r="5.5" fill="${pal.chartBg}" stroke="${pal.accent}" stroke-width="2.5"/>`;
    s += `<text x="${x(p.f)}" y="${y(p.v) - 11}" font-size="${fN}" text-anchor="middle" fill="${pal.ink}">${signed(Math.round(p.v))}</text>`;
  }
  if (!pts.length) s += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("masking_pattern.own.empty"))}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("masking_pattern.chart.x"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("masking_pattern.chart.y"))}</text>`;
  el.innerHTML = s + "</svg>";
}
function paintTable() {
  const tb = $("#ownTable tbody");
  tb.replaceChildren();
  for (const f of FREQS) {
    const a = val(st, "masked", f), b = val(st, "quiet", f);
    if (a == null && b == null) continue;
    const tr = document.createElement("tr");
    for (const txt of [
      hz(f),
      a == null ? "—" : signed(Math.round(rel(a))) + " dB",
      b == null ? "—" : signed(Math.round(rel(b))) + " dB",
      a == null || b == null ? "—" : minus(Math.round(a - b)) + " dB",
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
  paintButtons();
  const ready = resultString(st) != null;
  $("#step4").hidden = !ready;          // the result shows once both conditions are complete
  $("#step4Wait").hidden = ready;
  paintTable();
  if (ready) plot($("#ownPlot"));
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.masking_pattern.title")} | ${t("site.name")}`); };
setTitle();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "masking_pattern" });
paint();
{
  const k0 = mode, any = MODES.some(k => FREQS.some(f => (st[k][f] || []).length));
  if (!any && k0 === "masked") say($("#mStatus"), "masking_pattern.start");
  else say($("#mStatus"), "masking_pattern.modeChosen", { mode: () => t(MODE_KEY[k0]) });
}

let rt = 0;
addEventListener("resize", () => {
  clearTimeout(rt);
  rt = setTimeout(() => { if (!$("#step4").hidden) plot($("#ownPlot")); }, 150);
});
addEventListener("langchange", () => {
  setTitle();
  $("#testBtn").textContent = t(testing ? "masking_pattern.step1.stop" : "masking_pattern.step1.play");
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
  const wasSeries = !!live, wasPractice = practicing;
  stopAll();
  if (wasSeries) say($("#mStatus"), "masking_pattern.leftSeries");
  else if (wasPractice) say($("#pStatus"), "masking_pattern.left");
});

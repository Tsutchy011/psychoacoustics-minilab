// Combination tone (2f₁−f₂), moved from the class version (exp_combination_tone.html, 2026-11).
// The sounds are the same: two simultaneous tones (−24 dB re full scale) and a probe tone (−38 dB) take turns
// in a 2.3 s loop, 900 ms each with 250 ms gaps and 20 ms raised-cosine ramps. The probe starts at the
// recorded pitch, or at random between 700 and 1400 Hz, and the student moves it in 5 Hz steps.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import { signed } from "../../js/stats.js";
import {
  PAIRS, TEST, PAIR_DB, PROBE_DB, RANGE, STEPS, cdt, nudge, answered, startHz, remaining, isReady,
  heard, resultString, readSaved, plotRange, phaseAt, lampsAt, toneSamples,
} from "./logic.js";

const KEY = "pc.exp.combination_tone";

await loadSpec("combination_tone");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved answers: { hz: { "f1/f2": matched Hz, or 0 for "not heard" } } ----
let st = readSaved(store.get(KEY, null));
const save = () => store.set(KEY, st);
const label = p => t("combination_tone.pair", { f1: p.f1, f2: p.f2 });

// ---- audio ----
let ctx = null, nodes = [], lampTimer = 0, t0 = 0;
const pairBufs = {};
const gain = db => Math.pow(10, db / 20);
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
function buffer(freqs, slot) {   // slot 1: the two tones, slot 2: the probe (one loop holds both)
  const d = toneSamples(ctx.sampleRate, freqs, slot);
  const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
  b.getChannelData(0).set(d);
  return b;
}
const pairBuf = p => pairBufs[p.id] || (pairBufs[p.id] = buffer([p.f1, p.f2], 1));
const probeBuf = f => buffer([f], 2);   // made each time: the slider passes through many frequencies
function play(list) {   // [[buffer, dB], …], all looped from the same moment
  stop();
  t0 = ctx.currentTime + 0.05;
  nodes = list.map(([buf, db]) => {
    const g = ctx.createGain();
    g.gain.value = gain(db);
    g.connect(ctx.destination);
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(g);
    s.start(t0);
    return { s, g };
  });
  lamps(list.length > 1);
}
function stop() {
  for (const { s, g } of nodes) {
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
    setTimeout(() => { try { s.stop(); } catch { /* already stopped */ } s.disconnect(); g.disconnect(); }, 150);
  }
  nodes = [];
  lamps(false);
}
function lamps(on) {
  clearInterval(lampTimer);
  $("#lampPair").classList.remove("on");
  $("#lampProbe").classList.remove("on");
  if (!on) return;
  lampTimer = setInterval(() => {
    const l = lampsAt(ctx.currentTime - t0);
    $("#lampPair").classList.toggle("on", l.pair);
    $("#lampProbe").classList.toggle("on", l.probe);
  }, 40);
}

// The status line under step 2 (kept as a key, so that it follows a change of language)
let said = ["combination_tone.pick", null];
function say(key, vars = null) {
  said = [key, vars];
  $("#mStatus").textContent = t(key, vars);
}

// ---- step 1 ----
let testing = false;
const testLabel = () => { $("#testBtn").textContent = t(testing ? "combination_tone.step1.stop" : "combination_tone.step1.play"); };
$("#testBtn").addEventListener("click", () => {
  audio();
  if (testing) { stopAll(); return; }
  stopAll();
  play([[pairBuf(TEST), PAIR_DB]]);
  testing = true;
  testLabel();
});

// ---- step 2 ----
let current = null;     // the pair being matched
let probeTimer = 0;
const rg = $("#probeRange");
Object.assign(rg, { min: RANGE.min, max: RANGE.max, step: RANGE.step });
rg.value = 900;

const stepBtns = STEPS.map(d => {
  const b = el("button", { class: "btn", type: "button", disabled: true, text: `${signed(d)} Hz` });
  b.addEventListener("click", () => {
    if (rg.disabled) return;
    rg.value = nudge(+rg.value, d);
    onProbe();
  });
  return b;
});
$("#steppers").replaceChildren(...stepBtns);

const picks = [];
for (const p of PAIRS) {
  const lab = el("span"), mark = el("span", { class: "mark" });
  const b = el("button", { class: "btn", type: "button" }, lab, mark);
  b.addEventListener("click", () => choose(p));
  picks.push({ p, b, lab, mark });
}
$("#picks").replaceChildren(...picks.map(x => x.b));
function paintPicks() {
  for (const { p, b, lab, mark } of picks) {
    const done = answered(st, p), v = st.hz[p.id];
    b.classList.toggle("done", done);
    b.setAttribute("aria-pressed", String(current === p));
    lab.textContent = label(p);
    mark.textContent = !done ? t("combination_tone.mark.todo") : v ? t("combination_tone.mark.hz", { hz: v }) : t("combination_tone.mark.none");
  }
}

function controls(on) {
  rg.disabled = !on;
  for (const b of stepBtns) b.disabled = !on;
  $("#recordBtn").disabled = !on;
  $("#noneBtn").disabled = !on;
}
function showProbe() {
  $("#probeNow").textContent = current ? t("combination_tone.probeNow", { hz: rg.value }) : "";
  rg.setAttribute("aria-valuetext", t("combination_tone.mark.hz", { hz: rg.value }));
}
function stopAll() {
  if (ctx) stop();
  clearTimeout(probeTimer);
  testing = false;
  testLabel();
  current = null;
  controls(false);
  showProbe();
  paintPicks();
}
function choose(p) {
  audio();
  stopAll();
  current = p;
  rg.value = startHz(st, p);
  controls(true);
  showProbe();
  play([[pairBuf(p), PAIR_DB], [probeBuf(+rg.value), PROBE_DB]]);
  say("combination_tone.choose", { pair: label(p) });
  paintPicks();
}
// The slider sends many input events, so the probe is made again 90 ms after the last one. The new probe
// starts at once, at the matching place in its loop, so that it stays in step with the two tones and the lamps.
function rebuildProbe() {
  if (!current || !nodes[1]) return;
  const keep = nodes[0], old = nodes[1];
  old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
  setTimeout(() => { try { old.s.stop(); } catch { /* already stopped */ } old.s.disconnect(); old.g.disconnect(); }, 120);
  const g = ctx.createGain();
  g.gain.value = gain(PROBE_DB);
  g.connect(ctx.destination);
  const s = ctx.createBufferSource();
  s.buffer = probeBuf(+rg.value);
  s.loop = true;
  s.connect(g);
  s.start(ctx.currentTime + 0.02, phaseAt(ctx.currentTime - t0));
  nodes = [keep, { s, g }];
}
function onProbe() {
  showProbe();
  clearTimeout(probeTimer);
  probeTimer = setTimeout(rebuildProbe, 90);
}
rg.addEventListener("input", onProbe);

function recorded(p) {
  save();
  stopAll();
  const n = remaining(st).length, v = st.hz[p.id];
  if (v) say(n ? "combination_tone.rec.next" : "combination_tone.rec.done", { pair: label(p), hz: v, n });
  else say(n ? "combination_tone.none.next" : "combination_tone.none.done", { pair: label(p), n });
  paint();
}
$("#recordBtn").addEventListener("click", () => {
  if (!current) return;
  const p = current;
  st.hz[p.id] = +rg.value;
  recorded(p);
});
$("#noneBtn").addEventListener("click", () => {
  if (!current) return;
  const p = current;
  st.hz[p.id] = 0;
  recorded(p);
});
$("#stopBtn").addEventListener("click", () => {
  const was = current != null;
  stopAll();
  if (was) say("combination_tone.pick");
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopAll();
  st = { hz: {} };
  save();
  paint();
  say("combination_tone.cleared");
});

// ---- step 3 ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
function plot(node) {
  const pal = palette();
  const cw = Math.round(node.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 330 : 380, m = { l: nar ? 52 : 66, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 54 : 58 };
  const fT = nar ? 13 : 12, fA = 13, fN = nar ? 12 : 11;
  const [lo, hi] = plotRange(st);
  const x = v => m.l + (v - lo) / (hi - lo) * (W - m.l - m.r);
  const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = lo; v <= hi; v += 100) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/>`;
    s += `<line x1="${x(v)}" x2="${x(v)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    if (v % 300 === 0) {
      s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${v}</text>`;
      s += `<text x="${x(v)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${v}</text>`;
    }
  }
  s += `<line x1="${x(lo)}" y1="${y(lo)}" x2="${x(hi)}" y2="${y(hi)}" stroke="${pal.dot}" stroke-width="1.8" stroke-dasharray="6 5"/>`;
  s += `<text x="${x(1280)}" y="${y(1280) - 10}" font-size="${fN}" text-anchor="middle" fill="${pal.muted}">${esc(t("combination_tone.own.diag"))}</text>`;
  const d = heard(st);
  for (const p of d) {
    const px = x(cdt(p)), py = y(st.hz[p.id]);
    s += `<line x1="${px}" y1="${y(cdt(p))}" x2="${px}" y2="${py}" stroke="${pal.accent}" stroke-opacity=".45" stroke-width="1.5"/>`;
    s += `<circle cx="${px}" cy="${py}" r="5.5" fill="${pal.chartBg}" stroke="${pal.accent}" stroke-width="2.5"/>`;
    s += `<text x="${px}" y="${py - 11}" font-size="${fN}" text-anchor="middle" fill="${pal.ink}">${st.hz[p.id]}</text>`;
  }
  if (!d.length) s += `<text x="${(m.l + W - m.r) / 2}" y="${m.t + 40}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("combination_tone.own.empty"))}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 12}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("combination_tone.own.x"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("combination_tone.own.y"))}</text>`;
  node.innerHTML = s + "</svg>";
}
function paintTable() {
  $("#ownTable tbody").replaceChildren(...PAIRS.filter(p => answered(st, p)).map(p => {
    const got = st.hz[p.id], dev = got ? got - cdt(p) : null;
    return el("tr", {},
      el("td", { text: label(p) }),
      el("td", { text: cdt(p) + " Hz" }),
      el("td", { text: got ? got + " Hz" : t("combination_tone.mark.none") }),
      el("td", { text: dev == null ? "—" : signed(dev) + " Hz" }));
  }));
}

let box = null;
function paint() {
  paintPicks();
  const ok = isReady(st);
  $("#step3").hidden = !ok;          // the result shows once all four pairs are answered
  $("#step3Wait").hidden = ok;
  if (ok) {
    plot($("#ownPlot"));
    paintTable();
  }
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.combination_tone.title")} | ${t("site.name")}`); };
setTitle();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "combination_tone" });
say("combination_tone.pick");
showProbe();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paint, 150); });
addEventListener("langchange", () => {
  setTitle();
  testLabel();
  showProbe();
  say(...said);
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paint);

// Leaving the page stops the sound (browsers cut it anyway); playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  const was = testing || current != null;
  stopAll();
  if (was) say("combination_tone.left");
});

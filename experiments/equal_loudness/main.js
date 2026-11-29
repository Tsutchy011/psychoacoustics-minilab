// Equal-loudness contour, moved from the class version (exp_equal_loudness.html, 2026-11).
// The sounds are the same: the 1 kHz standard (−30 dB re full scale) and the comparison tone take turns
// in a 1.5 s loop, 500 ms each with 250 ms gaps and 20 ms raised-cosine ramps. Each matching starts
// 15 dB above or below the standard (in turn), and the student moves the level in 1 dB steps.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import { signed } from "../../js/stats.js";
import {
  FREQS, MAIN, REF_F, REF_DB, RANGE, STEPS, ISO_PLOT, hz, startLevel, nudge, relOf,
  isoAt, readSaved, rows, missingMain, isReady, resultString, yRange, lampsAt, pulseSamples,
} from "./logic.js";

const KEY = "pc.exp.equal_loudness";

await loadSpec("equal_loudness");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved answers: { rel: { [Hz]: dB re the standard } } ----
let st = readSaved(store.get(KEY, null));
const save = () => store.set(KEY, st);

// ---- audio ----
let ctx = null, nodes = [], lampTimer = 0, t0 = 0;
const bufs = {};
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
function pulse(f, slot) {   // slot 1: standard, slot 2: comparison (one loop holds both)
  const k = f + ":" + slot;
  if (bufs[k]) return bufs[k];
  const d = pulseSamples(ctx.sampleRate, f, slot);
  const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
  b.getChannelData(0).set(d);
  return (bufs[k] = b);
}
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
  $("#lampRef").classList.remove("on");
  $("#lampCmp").classList.remove("on");
  if (!on) return;
  lampTimer = setInterval(() => {
    const l = lampsAt(ctx.currentTime - t0);
    $("#lampRef").classList.toggle("on", l.ref);
    $("#lampCmp").classList.toggle("on", l.cmp);
  }, 40);
}

// The status line under step 2 (kept as a key, so that it follows a change of language)
let said = ["equal_loudness.pick", null];
function say(key, vars = null) {
  said = [key, vars];
  $("#mStatus").textContent = t(key, vars);
}

// ---- step 1 ----
let testing = false;
const testLabel = () => { $("#testBtn").textContent = t(testing ? "equal_loudness.step1.stop" : "equal_loudness.step1.play"); };
$("#testBtn").addEventListener("click", () => {
  audio();
  if (testing) { stopAll(); return; }
  stopAll();
  play([[pulse(REF_F, 1), REF_DB]]);
  testing = true;
  testLabel();
});

// ---- step 2 ----
let current = null;     // the frequency being matched
let above = false;      // where the next matching starts: above or below the standard, in turn
const rg = $("#levelRange");
Object.assign(rg, { min: RANGE.min, max: RANGE.max, step: RANGE.step });
rg.value = REF_DB;

const stepBtns = STEPS.map(d => {
  const b = el("button", { class: "btn", type: "button", disabled: true, text: `${signed(d)} dB` });
  b.addEventListener("click", () => {
    if (rg.disabled) return;
    rg.value = nudge(+rg.value, d);
    setLevel();
  });
  return b;
});
$("#steppers").replaceChildren(...stepBtns);

const picks = new Map();
for (const f of FREQS) {
  const lab = el("span"), mark = el("span", { class: "mark" });
  const b = el("button", { class: "btn", type: "button" }, lab, mark);
  b.addEventListener("click", () => choose(f));
  picks.set(f, { b, lab, mark });
}
$("#picks").replaceChildren(...[...picks.values()].map(p => p.b));
function paintPicks() {
  for (const [f, { b, lab, mark }] of picks) {
    const done = st.rel[f] != null;
    b.classList.toggle("done", done);
    b.setAttribute("aria-pressed", String(current === f));
    lab.textContent = hz(f);
    mark.textContent = t(done ? "equal_loudness.mark.done" : MAIN.includes(f) ? "equal_loudness.mark.main" : "equal_loudness.mark.opt");
  }
}

function controls(on) {
  rg.disabled = !on;
  for (const b of stepBtns) b.disabled = !on;
  $("#recordBtn").disabled = !on;
}
function stopAll() {
  if (ctx) stop();
  testing = false;
  testLabel();
  current = null;
  controls(false);
  paintPicks();
}
function choose(f) {
  audio();
  stopAll();
  current = f;
  // Always a fixed start, but not always from the same side; a recorded value is never used (it would be a cue).
  above = !above;
  rg.value = startLevel(above);
  controls(true);
  play([[pulse(REF_F, 1), REF_DB], [pulse(f, 2), +rg.value]]);
  say(st.rel[f] != null ? "equal_loudness.choose.again" : "equal_loudness.choose.new", { f: hz(f) });
  paintPicks();
}
function setLevel() {
  if (nodes[1]) nodes[1].g.gain.setTargetAtTime(gain(+rg.value), ctx.currentTime, 0.02);
}
rg.addEventListener("input", setLevel);

$("#recordBtn").addEventListener("click", () => {
  if (current == null) return;
  const f = current;
  st.rel[f] = relOf(+rg.value);
  save();
  stopAll();
  const n = missingMain(st).length;
  say(n ? "equal_loudness.rec.next" : "equal_loudness.rec.done", { f: hz(f), n });
  paint();
});
$("#stopBtn").addEventListener("click", () => {
  const was = current != null;
  stopAll();
  if (was) say("equal_loudness.pick");
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopAll();
  st = { rel: {} };
  save();
  paint();
  say("equal_loudness.cleared");
});

// ---- step 3 ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
function plot(node) {
  const pal = palette();
  const cw = Math.round(node.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 330 : 380, m = { l: nar ? 46 : 62, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 54 : 58 };
  const fT = nar ? 13 : 12, fA = 13, fN = nar ? 12 : 11;
  const lx = Math.log(90), hx = Math.log(11000);
  const x = f => m.l + (Math.log(f) - lx) / (hx - lx) * (W - m.l - m.r);
  const data = rows(st);
  const [lo, hi] = yRange(data);
  const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = lo; v <= hi; v += 10) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? pal.dot : pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${signed(v)}</text>`;
  }
  for (const f of [125, 250, 500, 1000, 2000, 4000, 8000]) {
    s += `<line x1="${x(f)}" x2="${x(f)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    s += `<text x="${x(f)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${f >= 1000 ? f / 1000 + "k" : f}</text>`;
  }
  s += `<polyline fill="none" stroke="${pal.dot}" stroke-width="1.8" stroke-dasharray="6 5" points="${ISO_PLOT.map(p => x(p.f) + "," + y(p.rel)).join(" ")}"/>`;
  s += `<text x="${x(160)}" y="${y(isoAt(160)) - 8}" font-size="${fN}" fill="${pal.muted}">${esc(t("equal_loudness.own.iso"))}</text>`;
  const line = data.concat([{ f: REF_F, rel: 0 }]).sort((a, b) => a.f - b.f);
  if (data.length) s += `<polyline fill="none" stroke="${pal.accent}" stroke-width="2.5" points="${line.map(p => x(p.f) + "," + y(p.rel)).join(" ")}"/>`;
  s += `<rect x="${x(REF_F) - 5}" y="${y(0) - 5}" width="10" height="10" fill="${pal.ink}"/>`;
  s += `<text x="${x(REF_F) + 8}" y="${y(0) + 16}" font-size="${fN}" fill="${pal.ink}">${esc(t("equal_loudness.own.std"))}</text>`;
  for (const p of data) {
    s += `<circle cx="${x(p.f)}" cy="${y(p.rel)}" r="5.5" fill="${pal.chartBg}" stroke="${pal.accent}" stroke-width="2.5"/>`;
    s += `<text x="${x(p.f)}" y="${y(p.rel) - 11}" font-size="${fN}" text-anchor="middle" fill="${pal.ink}">${signed(p.rel)}</text>`;
  }
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 12}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("equal_loudness.chart.x"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("equal_loudness.chart.y"))}</text>`;
  node.innerHTML = s + "</svg>";
}
function paintTable() {
  $("#ownTable tbody").replaceChildren(...rows(st).map(p => {
    const ref = isoAt(p.f);
    return el("tr", {},
      el("td", { text: hz(p.f) }),
      el("td", { text: signed(p.rel) + " dB" }),
      el("td", { text: ref == null ? "—" : signed(Math.round(ref)) + " dB" }));
  }));
}

let box = null;
function paint() {
  paintPicks();
  const ok = isReady(st);
  $("#step3").hidden = !ok;          // the result shows once the three required frequencies are in
  $("#step3Wait").hidden = ok;
  if (ok) {
    plot($("#ownPlot"));
    paintTable();
  }
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.equal_loudness.title")} | ${t("site.name")}`); };
setTitle();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "equal_loudness" });
say("equal_loudness.pick");
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paint, 150); });
addEventListener("langchange", () => {
  setTitle();
  testLabel();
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
  if (was) say("equal_loudness.left");
});

// Magnitude estimation, moved from the class version (exp_magnitude.html, 2026-11).
// The sounds are the same: a 1 kHz tone, 1 s, 20 ms raised-cosine ramps; standard at −30 dB re full scale.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import { ORDER, LEVELS } from "./spec.js";
import { signed, slope } from "../../js/stats.js";

const REF_DB = -30, F = 1000, DUR = 1.0, GAP = 0.6, RAMP = 0.02;
const KEY = "pc.exp.magnitude";

await loadSpec("magnitude");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const gain = db => Math.pow(10, db / 20);
const toNum = s => {
  if (s == null) return NaN;
  const v = String(s).replace(/[０-９．－]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim();
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
};
const r2 = v => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

// ---- saved answers ----
let own = store.get(KEY, []);
if (!Array.isArray(own)) own = [];
const save = () => store.set(KEY, own);

// ---- audio ----
let ctx = null, nodes = [], timers = [], buf = null, loopBuf = null, playing = -1, holding = false;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
function toneBuf() {
  if (buf) return buf;
  const fs = ctx.sampleRate, n = Math.round(DUR * fs), nr = Math.round(RAMP * fs);
  const b = ctx.createBuffer(1, n, fs), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) {
    let w = 1;
    if (i < nr) w = 0.5 - 0.5 * Math.cos(Math.PI * i / nr);
    else if (i > n - nr) w = 0.5 - 0.5 * Math.cos(Math.PI * (n - i) / nr);
    d[i] = w * Math.sin(2 * Math.PI * F * i / fs);
  }
  return (buf = b);
}
function loopTone() {   // 1 s tone + 0.4 s silence, looped for setting the volume
  if (loopBuf) return loopBuf;
  const fs = ctx.sampleRate, src = toneBuf().getChannelData(0);
  const b = ctx.createBuffer(1, Math.round((DUR + 0.4) * fs), fs);
  b.getChannelData(0).set(src, 0);
  return (loopBuf = b);
}
function lamp(id) {
  for (const k of ["lampRef", "lampCmp"]) $("#" + k).classList.remove("on");
  if (id) $("#" + id).classList.add("on");
}
function stopAudio() {
  timers.forEach(clearTimeout);
  timers = [];
  if (ctx) for (const { s, g } of nodes) {
    try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.012); s.stop(ctx.currentTime + 0.08); } catch { /* already stopped */ }
  }
  nodes = [];
  playing = -1;
  lamp(null);
  holding = false;
  $("#testBtn").textContent = t("magnitude.step1.play");
  paintTrials();
}
function source(when, db, loop) {
  const g = ctx.createGain();
  g.gain.value = gain(db);
  g.connect(ctx.destination);
  const s = ctx.createBufferSource();
  s.buffer = loop ? loopTone() : toneBuf();
  s.loop = !!loop;
  s.connect(g);
  s.start(when);
  nodes.push({ s, g });
}

// ---- step 1 ----
$("#testBtn").addEventListener("click", () => {
  audio();
  if (holding) { stopAudio(); return; }
  stopAudio();
  audio();
  source(ctx.currentTime + 0.05, REF_DB, true);
  holding = true;
  $("#testBtn").textContent = t("magnitude.step1.stop");
  lamp("lampRef");
});

// ---- step 2 ----
function playTrial(i) {
  audio();
  stopAudio();
  audio();
  playing = i;
  const t0 = ctx.currentTime + 0.08, d = ORDER[i];
  for (const [when, db, id] of [[t0, REF_DB, "lampRef"], [t0 + DUR + GAP, REF_DB + d, "lampCmp"]]) {
    source(when, db, false);
    timers.push(setTimeout(() => lamp(id), Math.max(0, (when - ctx.currentTime) * 1000)));
    timers.push(setTimeout(() => lamp(null), Math.max(0, (when - ctx.currentTime + DUR) * 1000)));
  }
  timers.push(setTimeout(() => {
    playing = -1;
    paintTrials();
    const inp = $("#a" + i);
    if (inp) inp.focus();
  }, (0.08 + 2 * DUR + GAP + 0.1) * 1000));
  paintTrials();
  $("#tStatus").textContent = t("magnitude.playing", { n: i + 1 });
}

function buildTrials() {
  const box = $("#trials");
  box.replaceChildren();
  ORDER.forEach((d, i) => {
    const row = document.createElement("div");
    row.className = "trial";
    row.id = "t" + i;
    const no = document.createElement("span");
    no.className = "tno";
    no.textContent = t("magnitude.trial", { n: i + 1 });
    const btn = document.createElement("button");
    btn.className = "btn";
    btn.type = "button";
    btn.textContent = t("magnitude.listen");
    btn.addEventListener("click", () => playTrial(i));
    const inp = document.createElement("input");
    inp.type = "text";
    inp.inputMode = "decimal";
    inp.autocomplete = "off";
    inp.id = "a" + i;
    inp.setAttribute("aria-label", t("magnitude.answer", { n: i + 1 }));
    inp.value = own[i] ?? "";
    inp.addEventListener("input", () => {
      const v = toNum(inp.value);
      own[i] = isNaN(v) ? "" : v;
      save();
      paintTrials();
      paint();
    });
    row.append(no, btn, inp);
    box.append(row);
  });
}
function paintTrials() {
  let n = 0;
  ORDER.forEach((d, i) => {
    const row = $("#t" + i), inp = $("#a" + i);
    if (!row) return;
    const filled = toNum(inp.value) > 0;
    if (filled) n++;
    row.classList.toggle("done", filled);
    row.classList.toggle("now", playing === i);
    inp.classList.toggle("filled", filled);
  });
  if (playing < 0) $("#tStatus").textContent = n === 10 ? t("magnitude.allDone") : t("magnitude.progress", { n });
}
$("#stopBtn").addEventListener("click", stopAudio);

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  stopAudio();
  own = [];
  save();
  ORDER.forEach((d, i) => { $("#a" + i).value = ""; });
  paintTrials();
  paint();
  $("#tStatus").textContent = t("magnitude.cleared");
});

// ---- step 3 ----
const answers = () => ORDER.map((d, i) => toNum($("#a" + i).value));
function fit(pts) {   // log10(answer) = a + b · dB
  const p = pts.filter(q => q.v > 0);
  if (p.length < 3) return null;
  const xs = p.map(q => q.db), ys = p.map(q => Math.log10(q.v));
  const b = slope(xs, ys);
  if (!isFinite(b)) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length, my = ys.reduce((s, v) => s + v, 0) / ys.length;
  return { a: my - b * mx, b, ratio10: Math.pow(10, 10 * b), n: 10 * b };
}
function plot(el, pts, line) {
  const pal = palette();
  const cw = Math.round(el.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 330 : 380;
  const m = { l: nar ? 46 : 62, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 52 : 58 };
  const fT = nar ? 13 : 12, fA = 13, fN = nar ? 12 : 11;
  const vals = pts.map(p => p.v).filter(v => v > 0);
  let lo = Math.min(2, ...vals), hi = Math.max(50, ...vals);
  lo = Math.pow(10, Math.floor(Math.log10(lo)));
  hi = Math.pow(10, Math.ceil(Math.log10(hi)));
  const x = d => m.l + (d + 25) / 50 * (W - m.l - m.r);
  const y = v => m.t + (Math.log10(hi) - Math.log10(v)) / (Math.log10(hi) - Math.log10(lo)) * (H - m.t - m.b);
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let e = Math.log10(lo); e <= Math.log10(hi); e++) {
    for (const k of [1, 2, 5]) {
      const v = k * Math.pow(10, e);
      if (v < lo || v > hi) continue;
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/>`;
      s += `<text x="${m.l - 6}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${v}</text>`;
    }
  }
  for (const d of LEVELS) {
    s += `<line x1="${x(d)}" x2="${x(d)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    s += `<text x="${x(d)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${signed(d)}</text>`;
  }
  const refY = d => 10 * Math.pow(10, 0.03 * d);
  s += `<line x1="${x(-25)}" y1="${y(refY(-25))}" x2="${x(25)}" y2="${y(refY(25))}" stroke="${pal.dot}" stroke-width="1.6" stroke-dasharray="6 5"/>`;
  s += `<text x="${x(-24)}" y="${y(refY(-24)) - 8}" font-size="${fN}" fill="${pal.muted}">${esc(t("magnitude.chart.ref"))}</text>`;
  if (line) s += `<line x1="${x(-25)}" y1="${y(Math.pow(10, line.a + line.b * -25))}" x2="${x(25)}" y2="${y(Math.pow(10, line.a + line.b * 25))}" stroke="${pal.accent}" stroke-width="2" stroke-dasharray="3 3"/>`;
  for (const p of pts) if (p.v > 0) s += `<circle cx="${x(p.db) + p.jit}" cy="${y(p.v)}" r="5.5" fill="${pal.chartBg}" stroke="${pal.accent}" stroke-width="2.5"/>`;
  s += `<rect x="${x(0) - 5}" y="${y(10) - 5}" width="10" height="10" fill="none" stroke="${pal.ink}"/>`;
  if (!pts.length) s += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("magnitude.own.empty"))}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("magnitude.chart.x"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("magnitude.chart.y"))}</text>`;
  el.innerHTML = s + "</svg>";
}

function value() {
  const vals = answers();
  return vals.every(v => v > 0) ? vals.join(",") : null;
}

let box = null;
function paint() {
  const vals = answers();
  const pts = ORDER.map((d, i) => ({ db: d, v: vals[i], jit: 0 })).filter(p => p.v > 0);
  const seen = {};
  for (const p of pts) { seen[p.db] = (seen[p.db] || 0) + 1; p.jit = seen[p.db] > 1 ? 7 : -7; }
  const f = fit(pts);
  const all = vals.every(v => v > 0);
  $("#step3").hidden = !all;          // the result shows once all 10 are answered
  $("#step3Wait").hidden = all;
  if (all) plot($("#ownPlot"), pts, f);
  $("#ownResult").textContent = !pts.length ? "" : f
    ? t("magnitude.own.result", { ratio: r2(f.ratio10), exponent: f.n.toFixed(2) })
    : t("magnitude.own.few");
  const tb = $("#ownTable tbody");
  tb.replaceChildren();
  for (const d of LEVELS) {
    const two = ORDER.map((dd, i) => (dd === d ? vals[i] : null)).filter(v => v !== null);
    const vs = two.filter(v => v > 0);
    const gm = vs.length ? Math.exp(vs.reduce((s, v) => s + Math.log(v), 0) / vs.length) : null;
    const tr = document.createElement("tr");
    for (const txt of [signed(d) + " dB", two[0] > 0 ? r2(two[0]) : "—", two[1] > 0 ? r2(two[1]) : "—", gm ? r2(gm) : "—"]) {
      const td = document.createElement("td");
      td.textContent = txt;
      tr.append(td);
    }
    tb.append(tr);
  }
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.magnitude.title")} | ${t("site.name")}`); };
setTitle();
buildTrials();
box = sendBox($("#send"), cls, value, { expId: "magnitude" });
paintTrials();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paint, 150); });
addEventListener("langchange", () => {
  setTitle();
  const keep = own.slice();
  buildTrials();
  own = keep;
  $("#testBtn").textContent = t(holding ? "magnitude.step1.stop" : "magnitude.step1.play");   // the label follows the language while playing too
  paintTrials();
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paint);

// Leaving the page stops the sound (browsers cut it anyway); playing again would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  stopAudio();
  $("#tStatus").textContent = t("magnitude.left");
});

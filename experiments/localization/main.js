// Sound localization, moved from the class version (exp_localization.html, 2026-11-17: six directions, with a reference
// panel of 24 directions). The procedure and the timing are the same (all numbers in logic.js); this version keeps only
// the broadband condition (the class version also had low- and high-pass conditions).
// Different: the head-related impulse responses (HRIRs) are SADIE II D1 (Neumann KU100 dummy head;
// assets/hrir/README.md), and this page makes the sounds from them in OfflineAudioContexts at 48 kHz: the 24 trial
// sounds (6 directions × 4 noise tokens) on the first press that needs a sound, and the 24 reference loops (every 15°)
// when the reference panel is first used. Their levels are matched in the page too.

import { t, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette, matrixOf, matrixSvg } from "../../js/charts.js";
import {
  FS, DIRS, PEAK, LEVEL, ITI, ANSWER_AFTER, REVIEW_GAP, REVIEW_NEXT, TEST, REF_AZ, REF_SPIN,
  gain, makeTokens, refNoise, peakOf, levelOf, trimTarget, trimTable, refTrimTable, worstPeak, shiftTrims, lowerTrims,
  newRun, answerTrial, stats, arc, isFB, resultString, readSaved, wrapAz, refMix, angleOf, advance,
} from "./logic.js";

const KEY = "pc.exp.localization";
const HRIR_URL = new URL("../../assets/hrir/sadie2-d1-48k.json", import.meta.url);
const FONT = "Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif";
// Words (written out in full so that every key can be found in the dictionaries)
const DIR_KEY = {
  L90: "localization.dir.L90", L45: "localization.dir.L45", F: "localization.dir.F",
  R45: "localization.dir.R45", R90: "localization.dir.R90", B: "localization.dir.B",
};
const SHORT_KEY = {
  L90: "localization.short.L90", L45: "localization.short.L45", F: "localization.short.F",
  R45: "localization.short.R45", R90: "localization.short.R90", B: "localization.short.B",
};
const LOAD_KEY = { busy: "localization.load.busy", ready: "localization.load.ready", failed: "localization.load.failed" };
const ARROW = { L90: "◀", L45: "◀", F: "▲", R45: "▶", R90: "▶", B: "▼" };

const spec = await loadSpec("localization");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const dirOf = deg => DIRS.find(d => d.deg === deg);
const dirName = deg => t(DIR_KEY[dirOf(deg).id]);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const chs = b => [b.getChannelData(0), b.getChannelData(1)];

// ---- saved result: the 18 answers of the finished run (a stopped run leaves nothing, as in the class version) ----
let st = readSaved(store.get(KEY));
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- audio ----
let ctx = null, bus = null;
const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
// Trial, test and answer-check sounds go through one gain node, so that stopping silences what is still playing.
function out() {
  if (!bus) {
    bus = ctx.createGain();
    bus.connect(ctx.destination);
  }
  return bus;
}
function hush() {
  if (!bus) return;
  const b = bus;
  bus = null;
  try { b.gain.setTargetAtTime(0, ctx.currentTime, 0.012); } catch { /* closed */ }
  setTimeout(() => { try { b.disconnect(); } catch { /* already */ } }, 150);
}
/** Play a trial sound now (the same gain for both ears: time and level differences stay). Returns its length (s). */
function playSound(deg, tok) {
  const c = audio(), b = sounds.bufs[deg][tok - 1];
  const src = c.createBufferSource();
  src.buffer = b;
  const g = c.createGain();
  g.gain.value = gain(LEVEL + sounds.trim[deg][tok - 1]);
  src.connect(g);
  g.connect(out());
  src.start();
  return b.duration;
}

// ---- making the sounds ----
let hrirJob = null;
function loadHrir() {
  if (!hrirJob) {
    hrirJob = fetch(HRIR_URL).then(r => { if (!r.ok) throw new Error("HRIR file: " + r.status); return r.json(); })
      .then(d => {
        const good = d && +d.fs === FS && d.hrir && d.itd && REF_AZ.every(a => {
          const h = d.hrir[String(a)];
          return Array.isArray(h) && h.length === 2 && h[0].length > 0 && h[0].length === h[1].length && Number.isInteger(d.itd[String(a)]);
        });
        if (!good) throw new Error("HRIR file: unexpected contents");
        return d;
      })
      .catch(e => { hrirJob = null; throw e; });
  }
  return hrirJob;
}
function render(c) {               // promise form, and the event for browsers that have only that
  return new Promise((resolve, reject) => {
    c.oncomplete = e => resolve(e.renderedBuffer);
    try {
      const p = c.startRendering();
      if (p && typeof p.then === "function") p.then(resolve, reject);
    } catch (e) { reject(e); }
  });
}
/** A mono signal through the left and right HRIRs (a 2-channel impulse response): the left and right ear signals. */
async function convolveOnce(x, L, R, frames) {
  const c = new OAC(2, frames, FS);
  const b = c.createBuffer(1, x.length, FS);
  b.getChannelData(0).set(x);
  const src = c.createBufferSource();
  src.buffer = b;
  const ir = c.createBuffer(2, L.length, FS);
  ir.getChannelData(0).set(L);
  ir.getChannelData(1).set(R);
  const cv = c.createConvolver();
  cv.normalize = false;            // before the buffer is set: keep the HRIRs' own levels (and so the level difference)
  cv.buffer = ir;
  src.connect(cv);
  cv.connect(c.destination);
  src.start(0);
  return { c, y: await render(c) };
}
function scaleAll(list, k) {
  for (const b of list) for (const x of chs(b)) for (let i = 0; i < x.length; i++) x[i] *= k;
}
const peakAll = list => list.reduce((p, b) => Math.max(p, ...chs(b).map(peakOf)), 0);
const BATCH = 4;                              // offline renders at a time (they run in parallel)
async function inBatches(items, fn) {
  for (let i = 0; i < items.length; i += BATCH) await Promise.all(items.slice(i, i + BATCH).map(fn));
}

/** The 24 trial sounds and their trims. */
async function makeSounds() {
  const data = await loadHrir(), tokens = makeTokens();
  const frames = tokens[0].length + data.hrir["0"][0].length - 1;      // the whole convolution (1.5 s + 255 samples)
  const jobs = DIRS.flatMap(d => tokens.map((x, k) => ({ deg: d.deg, k, x })));
  const bufs = Object.fromEntries(DIRS.map(d => [d.deg, []]));
  await inBatches(jobs, async j => {
    const [L, R] = data.hrir[String(j.deg)];
    bufs[j.deg][j.k] = (await convolveOnce(j.x, L, R, frames)).y;
  });
  // One common scale for all 24 sounds (never per sound: that would remove the level difference between the ears)
  const all = DIRS.flatMap(d => bufs[d.deg]);
  scaleAll(all, PEAK / peakAll(all));
  // Trims: every sound to the power of the front (mean of its 4 tokens)
  const power = {}, peak = {};
  for (const d of DIRS) {
    const lv = bufs[d.deg].map(b => levelOf(chs(b)));
    power[d.deg] = lv.map(v => v.power);
    peak[d.deg] = lv.map(v => v.peak);
  }
  const target = trimTarget(power), raw = trimTable(power, target), worst = worstPeak(peak, raw);
  // The loudest sample after LEVEL and trim is about −12 dBFS with these HRIRs, so nothing is lowered here;
  // if it ever reached PEAK_LIMIT (−1 dBFS), every trim would go down by the same amount.
  const { trim, shift } = lowerTrims(raw, worst);
  return { bufs, trim, target, shift, worst };
}

/** The 24 reference loops (every 15°), with the time difference taken out, and their trims. */
async function makeLoops(snd) {
  const data = await loadHrir(), noise = refNoise(), n = noise.length;
  const bufs = {}, itd = {};
  await inBatches(REF_AZ, async a => {
    const key = String(a), [L, R] = data.hrir[key], d = data.itd[key];
    const two = new Float32Array(2 * n);
    two.set(noise, 0);
    two.set(noise, n);
    // Two periods through the HRIRs: the second one is the circular convolution (the HRIR is shorter than the
    // period), so the loop repeats without a seam.
    const { c, y } = await convolveOnce(two, L, R, 2 * n);
    let l = y.getChannelData(0).slice(n, 2 * n), r = y.getChannelData(1).slice(n, 2 * n);
    // Take the time difference out: the later ear moves forward by |itd| samples (circularly, as the loop repeats).
    // While playing, a delay on that ear puts it back, so at a 15° point the sound is exactly the HRIR convolution.
    if (d > 0) l = advance(l, d);
    else if (d < 0) r = advance(r, -d);
    const b = c.createBuffer(2, n, FS);
    b.getChannelData(0).set(l);
    b.getChannelData(1).set(r);
    bufs[key] = b;
    itd[key] = d / FS;
  });
  const all = REF_AZ.map(a => bufs[a]);
  scaleAll(all, PEAK / peakAll(all));                 // one common scale for the 24 loops
  const power = {}, peak = {};
  for (const a of REF_AZ) {                           // one period is the whole loop as it repeats
    const v = levelOf(chs(bufs[a]));
    power[a] = v.power;
    peak[a] = v.peak;
  }
  // The same target as the trial sounds (and the same lowering, if any), so the reference is as loud as the trials.
  const base = shiftTrims(refTrimTable(power, snd.target), snd.shift);
  const worst = worstPeak(peak, base);
  const { trim, shift } = lowerTrims(base, worst);   // about −11 dBFS with these HRIRs: nothing is lowered
  return { bufs, itd, trim, worst, shift };
}

let sounds = null, soundsJob = null, loops = null, loopsJob = null, loadState = "";
function prepSounds() {
  if (sounds) return Promise.resolve(sounds);
  if (!soundsJob) {
    loadState = "busy";
    paintLoad();
    soundsJob = makeSounds().then(v => {
      sounds = v;
      loadState = "ready";
      paintLoad();
      return v;
    }, e => {
      soundsJob = null;
      loadState = "failed";
      paintLoad();
      console.warn(e);
      throw e;
    });
  }
  return soundsJob;
}
function prepLoops() {
  if (loops) return Promise.resolve(loops);
  if (!loopsJob) {
    loopsJob = prepSounds().then(makeLoops).then(v => { loops = v; return v; }, e => { loopsJob = null; console.warn(e); throw e; });
  }
  return loopsJob;
}
const paintLoad = () => { $("#loadStatus").textContent = loadState ? t(LOAD_KEY[loadState]) : ""; };

// A press that needs sounds waits for them; only the latest press counts, and leaving the page cancels it.
let wantNo = 0;
async function need(isReady, job, wait) {
  audio();
  const no = ++wantNo;
  if (isReady()) return true;
  wait(true, true);
  let ok = true;
  try { await job(); } catch { ok = false; }
  wait(false, ok);
  return ok && no === wantNo && !document.hidden;
}

// ---- messages (kept as keys, so that a change of language redraws them) ----
const msgs = { t: { key: "localization.intro" }, a: null, r: null };
const MSG_EL = { t: "#tStatus", a: "#aStatus", r: "#rStatus" };
function say(area, key, vars) { msgs[area] = key ? { key, vars } : null; paintMsg(area); }
function paintMsg(area) { const m = msgs[area]; $(MSG_EL[area]).textContent = m ? t(m.key, m.vars) : ""; }

// ---- step 1 ----
$("#testBtn").addEventListener("click", async () => {
  if (run) { say("t", "localization.testBusy"); return; }      // it would overlap the trial sounds
  const go = await need(() => !!sounds, prepSounds, () => {});
  if (!go || run) return;
  refStop();
  stopReview();
  hush();
  playSound(TEST.deg, TEST.tok);
});

// ---- step 2 ----
let run = null, timers = [], answerable = false;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));

const ansBtns = DIRS.map((d, i) => {
  const b = el("button", { type: "button", class: "btn" + (d.deg === 180 ? " back" : ""), disabled: true },
    el("span", { class: "ar", "aria-hidden": "true", text: ARROW[d.id] }), el("span", { class: "lab" }),
    el("span", { class: "kb", "aria-hidden": "true", text: String(i + 1) }));
  b.addEventListener("click", () => answer(d.deg));
  return b;
});
$("#ansRow").replaceChildren(...ansBtns);
function paintAnsLabels() {
  DIRS.forEach((d, i) => {
    ansBtns[i].querySelector(".lab").textContent = t(SHORT_KEY[d.id]);
    ansBtns[i].setAttribute("aria-label", plain(t(DIR_KEY[d.id])) + " (" + (i + 1) + ")");
  });
}
const setAns = on => { answerable = on; ansBtns.forEach(b => { b.disabled = !on; }); };

function trialStep() {
  setAns(false);
  const q = run.list[run.i];
  const dur = playSound(q.deg, q.tok);
  $("#againBtn").disabled = true;
  later(() => {
    setAns(true);
    $("#againBtn").disabled = false;
    say("t", "localization.question");
  }, dur * 1000 + ANSWER_AFTER);
  say("t", "localization.listen");
  progress();
}
function answer(deg) {
  if (!run || !answerable) return;
  setAns(false);
  $("#againBtn").disabled = true;
  hush();                                    // a repeat still playing stops here
  if (answerTrial(run, deg)) finish();
  else later(trialStep, ITI);
  progress();
}
function finish() {
  st.trials = run.trials;
  save();
  run = null;
  showIdx = -1;
  say("t", "localization.finished");
  $("#abortBtn").disabled = true;
  $("#startBtn").disabled = false;
  $("#againBtn").disabled = true;
  paint();
}
function progress() {
  $("#progress").textContent = run
    ? t("localization.progress", { n: run.i + (run.i < run.list.length ? 1 : 0), total: run.list.length })
    : "";
}

async function begin() {
  $("#restartAsk").hidden = true;
  $("#clearAsk").hidden = true;
  refStop();                                 // the reference stops before a run
  stopReview();
  hush();
  const go = await need(() => !!sounds, prepSounds, (on, ok) => {
    if (on) say("t", "localization.preparing");
    else say("t", ok ? "localization.intro" : "localization.load.failed");
  });
  if (!go || run) return;
  run = newRun();
  $("#startBtn").disabled = true;
  $("#abortBtn").disabled = false;
  paint();
  trialStep();
}
$("#startBtn").addEventListener("click", () => {
  audio();
  if (run) return;
  if (st.trials) {                           // measured before: ask once more, inside the page
    $("#restartAsk").hidden = false;
    $("#restartNo").focus();
    return;
  }
  begin();
});
$("#restartNo").addEventListener("click", () => { $("#restartAsk").hidden = true; });
$("#restartYes").addEventListener("click", () => { audio(); begin(); });
$("#againBtn").addEventListener("click", () => {
  if (!run || !answerable) return;
  const q = run.list[run.i];
  hush();
  playSound(q.deg, q.tok);
});

function abort(key) {
  timers.forEach(clearTimeout);
  timers = [];
  hush();
  run = null;
  setAns(false);
  $("#startBtn").disabled = false;
  $("#abortBtn").disabled = true;
  $("#againBtn").disabled = true;
  say("t", key);
  paint();
}
$("#abortBtn").addEventListener("click", () => abort("localization.aborted"));
document.addEventListener("keydown", e => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;        // leave browser shortcuts alone
  const i = ["1", "2", "3", "4", "5", "6"].indexOf(e.key);
  if (i >= 0 && run && answerable) { e.preventDefault(); answer(DIRS[i].deg); }
});

// ---- reference panel: drag the dot around the circle and the sound follows it ----
// As in the class version: the two neighbouring loops are mixed (amplitudes 1 − w and w) and the time difference is
// put back with a delay on the later ear, interpolated between the neighbours' values.
let refAz = 0, refG = null, refSpinT = 0, refDrag = false, refWait = false, refFail = false;
const refHead = $("#refHead");
function refStart() {
  const c = audio();
  const mix = c.createGain();
  const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2);
  const dL = c.createDelay(0.01), dR = c.createDelay(0.01);
  mix.connect(split);
  split.connect(dL, 0);
  split.connect(dR, 1);
  dL.connect(merge, 0, 0);
  dR.connect(merge, 0, 1);
  const outG = c.createGain();
  outG.gain.value = 0;
  merge.connect(outG);
  outG.connect(c.destination);
  outG.gain.setTargetAtTime(gain(LEVEL), c.currentTime, 0.04);
  refG = { mix, dL, dR, out: outG, t0: c.currentTime, srcs: {} };
  refUpdate(true);
}
function refStop() {
  if (refSpinT) { cancelAnimationFrame(refSpinT); refSpinT = 0; }
  if (refG) {
    const g = refG;
    refG = null;
    try { g.out.gain.setTargetAtTime(0, ctx.currentTime, 0.03); } catch { /* closed */ }
    setTimeout(() => {
      Object.values(g.srcs).forEach(s => { try { s.src.stop(); } catch { /* already */ } });
      try { g.out.disconnect(); } catch { /* already */ }
    }, 250);
  }
  refPaint();
}
function refUpdate(now) {
  if (!refG || !loops) return;
  const c = ctx, tNow = c.currentTime, tc = now ? 0.003 : 0.025;
  const m = refMix(refAz, loops.itd);
  for (const key of Object.keys(refG.srcs)) {             // directions no longer used: fade out, then stop
    if (m.w[key] > 0.001) continue;
    const s = refG.srcs[key];
    delete refG.srcs[key];
    s.g.gain.setTargetAtTime(0, tNow, tc);
    setTimeout(() => { try { s.src.stop(); } catch { /* already */ } }, 300);
  }
  for (const [key, w] of Object.entries(m.w)) {
    if (w <= 0.001) continue;
    let s = refG.srcs[key];
    if (!s) {
      const src = c.createBufferSource();
      src.buffer = loops.bufs[key];
      src.loop = true;
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(refG.mix);
      const dur = src.buffer.duration;
      src.start(tNow, (((tNow - refG.t0) % dur) + dur) % dur);   // the same place in the loop (the same noise), so mixing keeps it whole
      s = refG.srcs[key] = { src, g };
    }
    s.g.gain.setTargetAtTime(w * gain(loops.trim[key]), tNow, tc);
  }
  refG.dL.delayTime.setTargetAtTime(Math.max(m.itd, 0), tNow, tc);
  refG.dR.delayTime.setTargetAtTime(Math.max(-m.itd, 0), tNow, tc);
}
function refLabel(a) {
  const d = Math.round(Math.abs(a) / 5) * 5;
  if (d === 0) return t("localization.panel.front");
  if (d === 180) return t("localization.panel.back");
  const right = a > 0;
  if (d > 90) return t(right ? "localization.panel.rightBack" : "localization.panel.leftBack", { d });
  return t(right ? "localization.panel.right" : "localization.panel.left", { d });
}
function headSvg(cx, cy, R, pal) {          // the head seen from above: nose up, ears left and right
  return `<circle cx="${cx}" cy="${cy}" r="${R * 0.22}" fill="${pal.grid}" stroke="${pal.line}"/>`
    + `<path d="M ${cx} ${cy - R * 0.22} l -${R * 0.05} ${R * 0.08} l ${R * 0.10} 0 Z" fill="${pal.line}"/>`
    + `<ellipse cx="${cx - R * 0.22}" cy="${cy}" rx="${R * 0.035}" ry="${R * 0.07}" fill="${pal.line}"/>`
    + `<ellipse cx="${cx + R * 0.22}" cy="${cy}" rx="${R * 0.035}" ry="${R * 0.07}" fill="${pal.line}"/>`;
}
function drawRef() {
  const pal = palette();
  const cw = Math.round(refHead.getBoundingClientRect().width) || 340;
  const W = Math.max(260, Math.min(380, cw)), H = W;
  const cx = W / 2, cy = H / 2, R = W * 0.35, fN = W < 330 ? 11 : 12;
  const pos = (deg, k) => { const a = deg * Math.PI / 180; return [cx + R * k * Math.sin(a), cy - R * k * Math.cos(a)]; };
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  s += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${pal.accent}" stroke-opacity=".18" stroke-width="16"/>`;
  s += headSvg(cx, cy, R, pal);
  for (const d of DIRS) {                   // the six answer directions, small, as landmarks
    const [x, y] = pos(d.deg, 1), [lx, ly] = pos(d.deg, 1.24);
    s += `<circle cx="${x}" cy="${y}" r="3.5" fill="${pal.dot}"/>`;
    s += `<text x="${lx}" y="${ly + fN * 0.35}" font-size="${fN}" text-anchor="middle" fill="${pal.muted}">${esc(t(SHORT_KEY[d.id]))}</text>`;
  }
  const [sx, sy] = pos(refAz, 1);
  s += `<line x1="${cx}" y1="${cy}" x2="${sx}" y2="${sy}" stroke="${pal.accent}" stroke-width="2" stroke-opacity=".45"/>`;
  s += `<circle cx="${sx}" cy="${sy}" r="13" fill="${pal.accent}" stroke="${pal.chartBg}" stroke-width="3"/>`;
  s += `<text x="${cx}" y="${cy + R * 0.22 + fN + 10}" font-size="${fN + 1}" text-anchor="middle" fill="${pal.accent}" font-weight="700">${esc(refLabel(refAz))}</text>`;
  refHead.innerHTML = s + "</svg>";
  refHead.setAttribute("aria-valuenow", String(Math.round(refAz)));
  refHead.setAttribute("aria-valuetext", plain(refLabel(refAz)));
}
function refPaint() {
  const busy = !!run;
  $("#refPlay").textContent = t(refG ? "localization.panel.stop" : "localization.panel.play");
  $("#refPlay").setAttribute("aria-pressed", String(!!refG));
  $("#refSpin").textContent = t(refSpinT ? "localization.panel.spinStop" : "localization.panel.spin");
  $("#refSpin").setAttribute("aria-pressed", String(!!refSpinT));
  $("#refPlay").disabled = busy;
  $("#refSpin").disabled = busy;
  $("#refStatus").textContent = busy ? t("localization.panel.busy")
    : refWait ? t("localization.panel.preparing")
    : refFail ? t("localization.panel.failed")
    : refG ? t("localization.panel.playing") : "";
}
async function refPlay() {
  if (run || refG) return;
  const go = await need(() => !!loops, prepLoops, (on, ok) => { refWait = on; refFail = !ok; refPaint(); });
  if (!go || run || refG) return;
  refStart();
  refPaint();
}
const refAngle = ev => {
  const r = refHead.getBoundingClientRect();
  return angleOf(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
};
$("#refPlay").addEventListener("click", () => { if (refG) refStop(); else refPlay(); });
$("#refSpin").addEventListener("click", async () => {
  if (refSpinT) { cancelAnimationFrame(refSpinT); refSpinT = 0; refPaint(); return; }
  if (!refG) await refPlay();
  if (!refG || refSpinT) return;
  let last = performance.now();
  const step = now => {
    refAz = wrapAz(refAz + (now - last) / 1000 * REF_SPIN);
    last = now;
    drawRef();
    refUpdate();
    refSpinT = requestAnimationFrame(step);
  };
  refSpinT = requestAnimationFrame(step);
  refPaint();
});
refHead.addEventListener("pointerdown", ev => {
  if (run) return;
  ev.preventDefault();
  try { refHead.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
  refDrag = true;
  if (refSpinT) { cancelAnimationFrame(refSpinT); refSpinT = 0; refPaint(); }
  refAz = refAngle(ev);
  drawRef();
  refUpdate();
  if (!refG) refPlay();                      // tracing starts the sound
});
refHead.addEventListener("pointermove", ev => {
  if (!refDrag) return;
  refAz = refAngle(ev);
  drawRef();
  refUpdate();
});
for (const e of ["pointerup", "pointercancel", "lostpointercapture"]) refHead.addEventListener(e, () => { refDrag = false; });
refHead.addEventListener("keydown", ev => {
  const k = { ArrowRight: 5, ArrowLeft: -5, ArrowUp: 0, ArrowDown: 0 }[ev.key];
  if (k === undefined || run) return;
  ev.preventDefault();
  if (ev.key === "ArrowUp") refAz = 0;
  else if (ev.key === "ArrowDown") refAz = 180;
  else refAz = wrapAz(refAz + k);
  drawRef();
  refUpdate();
});
// Showing and hiding the panel: closing stops its sound; the choice is kept in this browser.
const refBox = $("#refBox");
refBox.open = st.refOpen !== false;
const paintToggle = () => { $("#refTg").textContent = t(refBox.open ? "localization.panel.hide" : "localization.panel.show"); };
refBox.addEventListener("toggle", () => {
  paintToggle();
  if (st.refOpen !== refBox.open) { st.refOpen = refBox.open; store.set(KEY, st); }
  if (refBox.open) drawRef();                // its width cannot be measured while it is closed
  else refStop();
});

// ---- step 3: the answer check ----
// One trial at a time: first your answer (bold ring) with its sound; when the sound has ended and 2 s more have
// passed, the true direction (orange) with the same sound again; 1 s later the next trial (as in the class version).
let showIdx = -1, reveal = false, reviewing = false, reviewTimers = [], withSound = true;
const rt = (fn, ms) => reviewTimers.push(setTimeout(fn, ms));
function stopReview() {
  reviewTimers.forEach(clearTimeout);
  reviewTimers = [];
  if (reviewing) { reviewing = false; hush(); }
  paintReview();
}
function paintReview() {
  $("#playBtn").textContent = t(reviewing ? "localization.review.stop" : "localization.review.play");
  $("#playBtn").disabled = !!run || !st.trials;
  $("#soundToo").textContent = t(withSound ? "localization.review.soundOn" : "localization.review.soundOff");
  $("#soundToo").setAttribute("aria-pressed", String(withSound));
}
$("#soundToo").addEventListener("click", () => { withSound = !withSound; paintReview(); });
function reviewStep(trials, i) {
  if (!reviewing) return;
  if (i >= trials.length) {
    reviewing = false;
    const s = stats(trials);
    say("a", "localization.reviewDone", { ok: s.ok, n: s.n, lat: s.lat, fb: s.fb });
    paintReview();
    return;
  }
  showIdx = i;
  reveal = false;
  drawHead();
  const q = trials[i];
  const snd = () => (withSound && sounds ? playSound(q.truth, q.tok) * 1000 : 0);
  const dur = snd();                                  // the sound of that trial
  rt(() => {
    reveal = true;
    drawHead();
    snd();                                            // again, now with the true direction shown
    rt(() => reviewStep(trials, i + 1), dur + REVIEW_NEXT);
  }, dur + REVIEW_GAP);
}
$("#playBtn").addEventListener("click", async () => {
  if (reviewing) { stopReview(); say("a", null); return; }
  const trials = st.trials;
  if (run || !trials) return;
  refStop();
  hush();
  if (withSound) {
    const go = await need(() => !!sounds, prepSounds, (on, ok) => { say("a", on ? "localization.preparing" : ok ? null : "localization.load.failed"); });
    if (!go || run || reviewing) return;
  }
  reviewing = true;
  paintReview();
  say("a", "localization.reviewing");
  reviewStep(trials, 0);
});

function drawHead() {
  const box = $("#head"), pal = palette();
  const cw = Math.round(box.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(560, cw)), nar = W < 460;
  const H = Math.round(W * 1.02);
  const fA = nar ? 12 : 13, fN = nar ? 11 : 12;
  // The whole circle (the back is a direction too): between the 2 lines of text above (about 36 px) and the
  // 2 lines below (about 44 px), with room for the labels outside the circle (26 px above and below)
  const R = Math.min(W * 0.36, (H - 36 - 44 - 2 * 26) / 2), cx = W / 2, cy = 36 + 26 + R;
  const tr = st.trials || [];
  const cur = showIdx >= 0 && showIdx < tr.length ? tr[showIdx] : null;
  const pos = (deg, k) => { const a = deg * Math.PI / 180; return [cx + R * k * Math.sin(a), cy - R * k * Math.cos(a)]; };
  const text = (x, y, size, fill, str, bold) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" fill="${fill}"${bold ? ' font-weight="700"' : ""}>${esc(str)}</text>`;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  s += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${pal.grid}"/>`;
  s += headSvg(cx, cy, R, pal);
  for (const d of DIRS) {
    const [x, y] = pos(d.deg, 1);
    const isT = cur && reveal && cur.truth === d.deg, isA = cur && cur.ans === d.deg;
    const rr = isT ? 15 : isA ? 12 : 8;
    let lx, ly;
    if (Math.abs(d.deg) === 90) { lx = cx + (R - 6) * Math.sign(d.deg); ly = cy - 24; }   // straight to the side: above the mark
    else [lx, ly] = pos(d.deg, 1.16);
    s += `<circle cx="${x}" cy="${y}" r="${rr}" fill="${isT ? pal.accent : pal.chartBg}" stroke="${isA ? pal.ink : pal.line}" stroke-width="${isA ? 3 : 1.5}"/>`;
    s += text(lx, ly + fN * 0.35, fN, isT ? pal.accent : pal.muted, t(SHORT_KEY[d.id]), isT || isA);
  }
  s += text(cx, 14, fN, pal.muted, t("localization.head.title"));
  s += text(cx, 29, fN, pal.muted, t("localization.head.key"));
  if (cur && !reveal) {
    s += text(cx, H - 24, fA, pal.ink, t("localization.head.yours", { i: showIdx + 1, ans: dirName(cur.ans) }));
    s += text(cx, H - 7, fA, pal.muted, t("localization.head.wait"));
  } else if (cur) {
    const key = cur.ok ? "localization.head.ok" : isFB(cur) ? "localization.head.fb" : "localization.head.off";
    s += text(cx, H - 24, fA, pal.ink, t(key, { i: showIdx + 1, e: arc(cur.truth, cur.ans) }));
    s += text(cx, H - 7, fA, pal.muted, t("localization.head.both", { ans: dirName(cur.ans), truth: dirName(cur.truth) }));
  } else if (!tr.length) {
    s += text(cx, H - 7, fA, pal.muted, t("localization.head.empty"));
  } else {
    s += text(cx, H - 7, fA, pal.muted, t("localization.head.press"));
  }
  box.innerHTML = s + "</svg>";
}

// ---- results: the table and your own presented × answered chart (the same drawing as the class chart) ----
function paintTable() {
  const tr = st.trials;
  $("#tableBox").hidden = !tr;
  if (!tr) { $("#table tbody").replaceChildren(); return; }
  const s = stats(tr);
  $("#table tbody").replaceChildren(el("tr", {}, el("td", { text: s.hit + "%" }), el("td", { text: s.lat + "°" }),
    el("td", { text: t("localization.cell.fb", { v: s.fb, k: s.fbN, n: s.fbT }) })));
}
function paintMatrix() {
  const v = resultString(st.trials), rec = v && spec.parse(v), box = $("#mat");
  box.hidden = !rec;
  if (!rec) { box.innerHTML = ""; return; }
  const own = { chart: { ...spec.chart, cats: [{ id: spec.chart.cats[0].id, text: t("localization.own.title") }] } };
  const tOwn = (k, vars) => (k === "chart.people" ? "" : t(k, vars));    // one person: no head count
  box.innerHTML = matrixSvg(matrixOf([rec], own), own, { width: box.getBoundingClientRect().width || 640, t: tOwn, pal: palette() });
}

let box = null;
function paint() {
  drawHead();
  paintTable();
  paintMatrix();
  progress();
  drawRef();
  refPaint();
  paintReview();
  $("#clearBtn").disabled = !!run || !st.trials;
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
  stopReview();
  showIdx = -1;
  st = { trials: null, refOpen: refBox.open };
  save();
  $("#restartAsk").hidden = true;
  say("a", null);
  say("r", "localization.cleared");
  say("t", "localization.intro");
  paint();
});

const setTitle = () => { document.title = plain(`${t("exp.localization.title")} | ${t("site.name")}`); };
setTitle();
paintAnsLabels();
paintToggle();
paintLoad();
box = sendBox($("#send"), cls, () => resultString(st.trials), { expId: "localization" });
for (const a of Object.keys(msgs)) paintMsg(a);
paint();

let resizeT = 0;
addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => { drawHead(); drawRef(); paintMatrix(); }, 150); });
addEventListener("langchange", () => {
  setTitle();
  paintAnsLabels();
  paintToggle();
  paintLoad();
  for (const a of Object.keys(msgs)) paintMsg(a);
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { drawHead(); drawRef(); paintMatrix(); });

// Leaving the page stops every sound (browsers cut it anyway) and stops a run; playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  wantNo++;                                  // a press still waiting for the sounds does not play them later
  const wasPlaying = reviewing || !!refG;
  stopReview();
  refStop();
  hush();
  if (run) abort("localization.leftRun");
  else if (wasPlaying) say("t", "localization.left");
});

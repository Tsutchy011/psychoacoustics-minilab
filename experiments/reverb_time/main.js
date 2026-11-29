// Reverberation time from a hand clap, moved from the class version (exp_reverb_time.html, 2026-11).
// The phone records the clap as raw samples (AudioWorklet, or ScriptProcessor where that is missing; MediaRecorder
// would compress it and change the shape of the quiet part), with echo cancellation, noise suppression and
// automatic gain control turned off. logic.js finds the decay curve (Schroeder backward integration) and T20.
// No class results: nothing is sent anywhere, the recording never leaves this device and is not kept;
// only the numbers are saved in this browser.

import { t, add, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import ja from "./i18n/ja.js";
import en from "./i18n/en.js";
import { analyze, clapWatcher, meterPct, mixDown, toRecord, cleanList, meanOf } from "./logic.js";

add("ja", ja, "reverb_time.");
add("en", en, "reverb_time.");
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;

const KEY = "pc.exp.reverb_time";
const FONT = "Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif";
const fmt = v => v.toFixed(2);
const minus = s => String(s).replace(/-/g, "−");
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const UI = { starting: "reverb_time.ui.starting", waiting: "reverb_time.ui.waiting", after: "reverb_time.ui.after", analyzing: "reverb_time.ui.analyzing" };
const MIC = { agc: "reverb_time.mic.agc", ns: "reverb_time.mic.ns", ec: "reverb_time.mic.ec" };

// ---- saved results: { list: [{ at, T, kind, src, range, bands: { 250: 0.7, … }, warn: [] }] } ----
let st = { list: cleanList((store.get(KEY, null) || {}).list) };
const save = () => store.set(KEY, st);

// ---- recording ----
const WORKLET = `class RtCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Float32Array(2048); this.n = 0; }
    }
    return true;
  }
}
registerProcessor("rt-capture", RtCapture);`;

let rec = null;          // the recording under way: { ctx, stream, src, mute, node, w }
let live = null;         // the AudioContext of the current attempt (one at a time; closed when it ends)
let attempt = 0;         // counts presses of Start, so that a cancelled start can tell it is no longer wanted
let ui = "idle";
let prompt = null, micOn = [], rmsg = null;   // messages, drawn again when the language changes

const newContext = () => new (window.AudioContext || window.webkitAudioContext)();
function closeContext(c) {
  try { Promise.resolve(c.close()).catch(() => {}); } catch { /* already closed */ }
  if (live === c) live = null;
}
// iOS may stop the audio ("interrupted"); it restarts only from inside a tap.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (live && live.state !== "running" && live.state !== "closed") live.resume().catch(() => {}); }, true);
}

function setUi(s) {
  ui = s;
  const busy = s !== "idle";
  $("#startBtn").disabled = busy;
  $("#fileBtn").disabled = busy;
  $("#stopBtn").disabled = !(s === "waiting" || s === "after" || s === "starting");
  $("#prompt").classList.toggle("go", s === "waiting");
  prompt = UI[s] ? { key: UI[s] } : null;
  paintPrompt();
}
function say(key, vars) { prompt = key ? { key, vars } : null; paintPrompt(); }
function paintPrompt() {
  const s = prompt ? t(prompt.key, prompt.vars) : "";
  if ($("#prompt").textContent !== s) $("#prompt").textContent = s;
}
function paintMic() {
  $("#micNote").textContent = micOn.length
    ? t("reverb_time.mic.on", { list: micOn.map(k => t(MIC[k])).join(t("reverb_time.mic.join")) })
    : "";
}
function rsay(key) { rmsg = key; $("#rStatus").textContent = key ? t(key) : ""; }
const meter = peak => { $("#meter").style.width = meterPct(peak) + "%"; };

async function startRec() {
  if (rec || ui !== "idle") return;
  micOn = [];
  paintMic();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say("reverb_time.err.noMic"); return; }
  const ctx = newContext();          // made inside the press (iOS starts audio only from a tap)
  live = ctx;
  ctx.resume().catch(() => {});
  const my = ++attempt;
  setUi("starting");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
  } catch (e) {
    closeContext(ctx);
    if (my !== attempt) return;      // cancelled while the browser was asking
    setUi("idle");
    say(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "reverb_time.err.denied" : "reverb_time.err.mic");
    return;
  }
  const quit = () => { try { stream.getTracks().forEach(tr => tr.stop()); } catch { /* ignore */ } closeContext(ctx); };
  if (my !== attempt) { quit(); return; }      // Cancel was pressed while the browser was asking
  const tr = stream.getAudioTracks()[0];
  const set = tr && tr.getSettings ? tr.getSettings() : {};
  micOn = [set.autoGainControl === true && "agc", set.noiseSuppression === true && "ns", set.echoCancellation === true && "ec"].filter(Boolean);
  paintMic();
  try { await ctx.resume(); } catch { /* a later tap wakes it */ }
  if (my !== attempt) { quit(); return; }
  let src, mute;
  try {
    src = ctx.createMediaStreamSource(stream);
    mute = ctx.createGain();
    mute.gain.value = 0;             // plays nothing (some devices do not run the capture unless it reaches the output)
    mute.connect(ctx.destination);
  } catch {
    quit();
    setUi("idle");
    say("reverb_time.err.mic");
    return;
  }
  const r = rec = { ctx, stream, src, mute, node: null, w: clapWatcher(ctx.sampleRate) };
  let node = null;
  try {
    if (!ctx.audioWorklet) throw new Error("no worklet");
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    node = new AudioWorkletNode(ctx, "rt-capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
    node.port.onmessage = ev => onChunk(r, ev.data);
  } catch {
    try {
      node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = ev => onChunk(r, new Float32Array(ev.inputBuffer.getChannelData(0)));
    } catch { node = null; }
  }
  if (rec !== r) { quit(); return; }       // stopped while getting ready
  if (!node) { finishRec("error"); return; }
  r.node = node;
  src.connect(node);
  node.connect(mute);
  if (document.hidden) finishRec("hidden");
}

function onChunk(r, c) {
  if (rec !== r) return;
  const o = r.w.push(c);
  meter(o.peak);
  if (o.ready) setUi("waiting");
  if (o.ev === "trig") setUi("after");
  else if (o.ev === "none") finishRec("none");
  else if (o.ev === "done") finishRec("done");
  else if (o.ev === "left") say("reverb_time.ui.left", { n: Math.ceil(o.left) });
}
function finishRec(how) {
  const r = rec;
  if (!r) return;
  rec = null;
  try {
    if (r.node) {
      if (r.node.port) r.node.port.onmessage = null;
      r.node.onaudioprocess = null;
      r.node.disconnect();
    }
  } catch { /* already gone */ }
  try { r.src.disconnect(); r.mute.disconnect(); } catch { /* already gone */ }
  try { r.stream.getTracks().forEach(tr => tr.stop()); } catch { /* ignore */ }
  closeContext(r.ctx);
  meter(0);
  if (how !== "done") {
    setUi("idle");
    say(how === "none" ? "reverb_time.err.none" : how === "hidden" ? "reverb_time.err.hidden"
      : how === "error" ? "reverb_time.err.mic" : "reverb_time.stopped");
    return;
  }
  analyzeAndShow(r.w.samples(), r.w.fs, "mic");
}
$("#startBtn").addEventListener("click", () => { startRec(); });
$("#stopBtn").addEventListener("click", () => {
  if (rec) { finishRec("stop"); return; }
  attempt++;                        // still asking for the microphone: drop that start
  if (live) closeContext(live);
  setUi("idle");
  say("reverb_time.stopped");
});

// ---- a recorded file ----
$("#fileBtn").addEventListener("click", () => $("#fileIn").click());
$("#fileIn").addEventListener("change", () => {
  const inp = $("#fileIn"), f = inp.files && inp.files[0];
  inp.value = "";
  if (!f) return;
  setUi("analyzing");
  const ctx = newContext();
  const fail = () => { closeContext(ctx); setUi("idle"); say("reverb_time.err.file"); };
  f.arrayBuffer()
    .then(buf => new Promise((ok, ng) => {
      const p = ctx.decodeAudioData(buf, ok, ng);
      if (p && p.catch) p.catch(() => {});      // the callbacks report the result
    }))
    .then(ab => {
      const chs = [];
      for (let ch = 0; ch < ab.numberOfChannels; ch++) chs.push(ab.getChannelData(ch));
      const x = mixDown(chs);
      closeContext(ctx);
      analyzeAndShow(x, ab.sampleRate, "file");
    })
    .catch(fail);
});

// ---- calculation and display ----
let last = null;                    // the full analysis of the latest measurement (not saved)
function analyzeAndShow(x, fs, src) {
  setUi("analyzing");
  setTimeout(() => {                // show "Calculating…" first
    let res;
    try { res = analyze(x, fs); } catch { res = { ok: false, why: "error", warn: [] }; }
    setUi("idle");
    if (!res.ok) {
      say(res.why === "short" ? "reverb_time.err.short" : res.why === "range" ? "reverb_time.err.range" : "reverb_time.err.calc");
      return;
    }
    st.list.push(toRecord(res, src, new Date().toISOString()));
    save();
    last = res;
    rsay(null);
    say("reverb_time.done", { n: st.list.length });
    paint();
  }, 40);
}

function paintResult() {
  const r = last;
  $("#plotBox").hidden = !r;
  if (!r) {                         // after reloading: the newest saved number only
    const it = st.list[st.list.length - 1];
    $("#rtNum").textContent = t("reverb_time.big.value", { t: fmt(it.T) });
    $("#rtSub").textContent = t("reverb_time.noLast");
    $("#plot").replaceChildren();
    $("#bandTable tbody").replaceChildren();
    $("#moreNote").textContent = "";
    return;
  }
  $("#rtNum").textContent = t("reverb_time.big.value", { t: fmt(r.T) });
  const notes = [t(r.kind === "T20" ? "reverb_time.note.t20" : "reverb_time.note.t10")];
  if (r.warn.includes("clip")) notes.push(t("reverb_time.note.clip"));
  if (r.warn.includes("curve")) notes.push(t("reverb_time.note.curve"));
  $("#rtSub").textContent = notes.join(t("reverb_time.note.join"));
  paintPlot(r.wide);
  const rows = [{ label: t("reverb_time.band.all"), b: r.wide }]
    .concat(r.bands.map(b => ({ label: b.fc >= 1000 ? b.fc / 1000 + " kHz" : b.fc + " Hz", b })));
  $("#bandTable tbody").replaceChildren(...rows.map(({ label, b }) => el("tr", {},
    el("td", { text: label }),
    el("td", { text: b.ok ? t("reverb_time.sec", { t: fmt(b.best.T) }) + (b.kind === "T10" ? t("reverb_time.rough") : "") : "—" }),
    el("td", { text: b.range != null && isFinite(b.range) ? t("reverb_time.dB", { v: Math.round(b.range) }) : "—" }))));
  const w = r.wide;
  $("#moreNote").textContent = t("reverb_time.more.range") + t("reverb_time.note.join") + t("reverb_time.more.edt", {
    edt: w.edt ? t("reverb_time.sec", { t: fmt(w.edt.T) }) : "—",
    t30: w.t30 ? t("reverb_time.sec", { t: fmt(w.t30.T) }) : t("reverb_time.more.t30none"),
  });
}

const niceStep = r => {
  const p = Math.pow(10, Math.floor(Math.log10(r))), q = r / p;
  return (q < 1.5 ? 1 : q < 3.5 ? 2 : q < 7.5 ? 5 : 10) * p;
};
function paintPlot(w) {
  const pel = $("#plot"), pal = palette();
  const cw = Math.round(pel.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 300 : 340, m = { l: nar ? 42 : 52, r: 14, t: 24, b: 44 };
  const fT = nar ? 11 : 12;
  const f = w.best, top = f.top, bot = f.bot;
  const lineT = v => (v - f.b) / f.a;                       // when the fitted line is at v dB
  const tA = lineT(top), tB = lineT(top - 60);              // from −5 dB down by 60 dB
  const envT = k => (k + 0.5) * w.env.B / w.env.fs;
  const tEnv = envT(w.env.L.length - 1);
  const xmax = Math.max(tB * 1.08, Math.min(tEnv, w.tc * 1.6), 0.3);   // show a little of the flat part in the noise too
  const step = niceStep(xmax / 5);
  const YMIN = -70;
  const x = s => m.l + s / xmax * (W - m.l - m.r);
  const y = v => m.t + (-Math.max(YMIN, Math.min(0, v))) / -YMIN * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = 0; v >= YMIN; v -= 10) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/>`;
    s += `<text x="${m.l - 6}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${minus(v)}</text>`;
  }
  for (let tt = 0; tt <= xmax + 1e-9; tt += step) {
    s += `<line x1="${x(tt)}" x2="${x(tt)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    s += `<text x="${x(tt)}" y="${H - m.b + fT + 4}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${+tt.toFixed(3)}</text>`;
  }
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${esc(t("reverb_time.chart.x"))}</text>`;
  s += `<text x="${m.l - 6}" y="${m.t - 10}" font-size="${fT - 1}" text-anchor="end" fill="${pal.muted}">dB</text>`;
  // Level of the recording (10 ms blocks; the loudest block is 0 dB)
  let pts = [];
  for (let k = 0; k < w.env.L.length; k++) {
    const tk = envT(k);
    if (tk > xmax) break;
    pts.push(`${x(tk).toFixed(1)},${y(w.env.L[k] - w.env.Lmax).toFixed(1)}`);
  }
  s += `<polyline points="${pts.join(" ")}" fill="none" stroke="${pal.dot}" stroke-width="1.2"/>`;
  // Background noise
  if (w.noiseRel > YMIN) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(w.noiseRel)}" y2="${y(w.noiseRel)}" stroke="${pal.muted}" stroke-dasharray="2 3"/>`;
    s += `<text x="${W - m.r - 4}" y="${y(w.noiseRel) - 4}" font-size="${fT - 1}" text-anchor="end" fill="${pal.muted}">${esc(t("reverb_time.chart.noise"))}</text>`;
  }
  // Decay curve (Schroeder integration)
  pts = [];
  const c = w.curve, every = Math.max(1, Math.floor(c.t.length / 500));
  for (let j = 0; j < c.t.length; j += every) {
    if (c.t[j] > xmax) break;
    pts.push(`${x(c.t[j]).toFixed(1)},${y(c.db[j]).toFixed(1)}`);
  }
  s += `<polyline points="${pts.join(" ")}" fill="none" stroke="${pal.accent}" stroke-width="2.6"/>`;
  // The fitted range, and the line continued down by 60 dB
  s += `<line x1="${x(tA)}" y1="${y(top)}" x2="${x(tB)}" y2="${y(top - 60)}" stroke="${pal.blue}" stroke-width="1.8" stroke-dasharray="6 4"/>`;
  for (const [tt, v] of [[f.t1, top], [f.t2, bot]]) {
    s += `<circle cx="${x(tt)}" cy="${y(v)}" r="4" fill="${pal.chartBg}" stroke="${pal.blue}" stroke-width="2"/>`;
    s += `<text x="${x(tt) + 7}" y="${y(v) - 6}" font-size="${fT - 1}" fill="${pal.blue}">${minus(v)} dB</text>`;
  }
  // The time to fall 60 dB
  const yb = y(top - 60);
  s += `<line x1="${x(tA)}" x2="${x(tA)}" y1="${y(top)}" y2="${yb + 4}" stroke="${pal.blue}" stroke-width="1" stroke-dasharray="2 3"/>`;
  s += `<line x1="${x(tB)}" x2="${x(tB)}" y1="${yb - 6}" y2="${yb + 4}" stroke="${pal.blue}" stroke-width="1"/>`;
  s += `<line x1="${x(tA)}" x2="${x(tB)}" y1="${yb + 2}" y2="${yb + 2}" stroke="${pal.blue}" stroke-width="1.2"/>`;
  const lx = Math.min(Math.max((x(tA) + x(tB)) / 2, m.l + 90), W - m.r - 90);
  s += `<text x="${lx}" y="${yb - 6}" font-size="${fT}" text-anchor="middle" fill="${pal.blue}" font-weight="700">${esc(t("reverb_time.chart.t60", { t: fmt(f.T) }))}</text>`;
  pel.innerHTML = s + "</svg>";
  pel.setAttribute("aria-label", t("reverb_time.chart.ariaT", { t: fmt(f.T) }));
}

function paintList() {
  const memo = it => [
    it.src === "file" && t("reverb_time.memo.file"),
    it.kind === "T10" && t("reverb_time.memo.t10"),
    (it.warn || []).includes("clip") && t("reverb_time.memo.clip"),
    (it.warn || []).includes("curve") && t("reverb_time.memo.curve"),
  ].filter(Boolean).join(t("reverb_time.memo.join"));
  const rows = st.list.map((it, i) => el("tr", {},
    el("td", { text: t("reverb_time.list.no", { n: i + 1 }) }),
    el("td", { text: t("reverb_time.sec", { t: fmt(it.T) }) }),
    el("td", { class: "memo", text: memo(it) })));
  // The mean uses the T20 measurements only (the T10 estimates are less reliable)
  const mn = meanOf(st.list);
  if (mn) {
    rows.push(el("tr", { class: "mean" },
      el("td", { text: t("reverb_time.mean") }),
      el("td", { text: t("reverb_time.sec", { t: fmt(mn.mean) }) }),
      el("td", { class: "memo", text: t("reverb_time.mean.n", { n: mn.n })
        + (mn.note === "excl" ? t("reverb_time.mean.excl") : mn.note === "rough" ? t("reverb_time.mean.rough") : "") })));
  }
  $("#listTable tbody").replaceChildren(...rows);
}

function paint() {
  const has = st.list.length > 0;
  $("#step2").hidden = !has;
  $("#step3").hidden = !has;
  $("#step2Wait").hidden = has;
  if (!has) { $("#clearAsk").hidden = true; return; }
  paintResult();
  paintList();
}

$("#popBtn").addEventListener("click", () => {
  if (!st.list.length) return;
  st.list.pop();
  save();
  last = null;
  if (st.list.length) rsay("reverb_time.popped");
  else { rsay(null); say("reverb_time.popped"); }     // the list is hidden when empty
  paint();
});
// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => {
  if (!st.list.length) return;
  $("#clearAsk").hidden = false;
  $("#clearNo").focus();
});
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  st.list = [];
  save();
  last = null;
  rsay(null);
  say("reverb_time.cleared");                         // shown above, since the list is now hidden
  paint();
});

const setTitle = () => { document.title = plain(`${t("exp.reverb_time.title")} | ${t("site.name")}`); };
setTitle();
setUi("idle");
paint();

// Leaving the page stops the recording (clap again after coming back)
document.addEventListener("visibilitychange", () => { if (document.hidden && rec) finishRec("hidden"); });
let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (last) paintPlot(last.wide); }, 150); });
addEventListener("langchange", () => {
  setTitle();
  paintPrompt();
  paintMic();
  rsay(rmsg);
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (last) paintPlot(last.wide); });

// For checking (development): analyse and show a sound made by hand, the same way as a recording
window.rtCheck = (x, fs) => analyzeAndShow(x instanceof Float32Array ? x : Float32Array.from(x), fs, "file");

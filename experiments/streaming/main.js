// Stream segregation boundaries. The sounds and steps are in logic.js: sine tones in a low–high–low–pause gallop,
// low 500 Hz, high 2/4/8/12 semitones above, on one ladder of 8 tempo steps. For each frequency difference the
// segregation series gets faster (panel 2) and the fusion series gets slower (panel 3). The two are measured in
// panels of their own: with both in one panel, people lost track of which one they were answering.
// The class version (exp_streaming.html) works the same way.

import { t, lang, initLangButtons, plain, richText } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import {
  SEMIS, SERIES, LADDER, N_STEP, LEVEL, RAMP, TONE, TEST_MS, TEST_SEMI,
  gain, rateOf, dirOf, stepsOf, noneOf, beyond, boundaryOf, slotFreq, seriesPlan, akey, cleanAnswers, resultString, remaining, rowsOf,
} from "./logic.js";

const KEY = "pc.exp.streaming";
const FONT = "Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif";
// Words per series (written out in full so that every key can be found in the dictionaries)
const WORDS = {
  split: {
    text: "streaming.split.text", playing: "streaming.split.playing", hint: "streaming.split.hint", none: "streaming.split.none",
    mark: "streaming.split.mark", markAll: "streaming.split.markAll", markNone: "streaming.split.markNone",
    done: "streaming.done.split", label: "streaming.series.split",
  },
  fuse: {
    text: "streaming.fuse.text", playing: "streaming.fuse.playing", hint: "streaming.fuse.hint", none: "streaming.fuse.none",
    mark: "streaming.fuse.mark", markAll: "streaming.fuse.markAll", markNone: "streaming.fuse.markNone",
    done: "streaming.done.fuse", label: "streaming.series.fuse",
  },
};

await loadSpec("streaming");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

// ---- saved answers: { last: { "split:2": the last step with the first percept, … }, updated } ----
// (until 2026-12-24 the page saved boundaries under "bound", measured with other steps: those are not read)
let st = { last: cleanAnswers((store.get(KEY, null) || {}).last) };
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };
const answerOf = (sr, sm) => st.last[akey(sr.id, sm)];

// ---- audio ----
let ctx = null, timer = null, beatTimer = null, nextAt = 0, slot = 0, firstAt = 0;
let srcs = [], seqTimers = [];
let testOn = false, playing = null;      // playing: the panel whose series is being played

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
function silence() {
  for (const o of srcs) {
    try { o.stop(); } catch { /* already stopped */ }
    try { o.disconnect(); } catch { /* already disconnected */ }
  }
  srcs = [];
}

// The test sound: the gallop at 120 ms per tone, scheduled a little ahead, until stopped
function scheduler() {
  const d = TEST_MS / 1000;
  while (nextAt < ctx.currentTime + 0.25) {
    const f = slotFreq(slot, TEST_SEMI);
    if (f != null) beep(nextAt, f, d * TONE);
    nextAt += d;
    slot++;
  }
}
function lamps() {
  const k = Math.floor((ctx.currentTime - firstAt) * 1000 / TEST_MS) % 4;
  for (let i = 0; i < 4; i++) $("#b" + i).classList.toggle("on", i === k && i !== 3);
}
function startTest() {
  stopAll();
  audio();
  testOn = true;
  nextAt = firstAt = ctx.currentTime + 0.1;
  slot = 0;
  timer = setInterval(scheduler, 60);
  beatTimer = setInterval(lamps, 40);
  scheduler();
  paintTest();
}
/** Stop every sound and drop a choice or an answer that was still open. */
function stopAll() {
  seqTimers.forEach(clearTimeout);
  seqTimers = [];
  silence();
  clearInterval(timer);
  timer = null;
  clearInterval(beatTimer);
  beatTimer = null;
  testOn = false;
  playing = null;
  for (let i = 0; i < 4; i++) $("#b" + i).classList.remove("on");
  for (const p of panels) {
    p.sm = p.at = null;
    p.asking = false;
    say(p, idle(p));
  }
  paintTest();
  paintPanels();
}

// ---- step 1 ----
$("#testBtn").addEventListener("click", () => { if (testOn) stopAll(); else startTest(); });
function paintTest() {
  $("#testBtn").textContent = t(testOn ? "streaming.step1.stop" : "streaming.step1.play");
  $("#testInfo").textContent = testOn ? t("streaming.test.info", { ms: TEST_MS, rate: rateOf(TEST_MS).toFixed(1) }) : "";
}

// ---- steps 2 (segregation) and 3 (fusion) ----
// Steps of fixed tempo are played in order, and the answer is up to which step the first percept lasted
// (as in other class experiments). Adjusting a tempo by hand let people go back and forth around the boundary.
// Panel state: sm = the chosen frequency difference, at = the step being played, asking = an answer is awaited,
// msg = the words shown, as [key, vars] pairs, so that they can be drawn again in the other language.
const panels = SERIES.map(sr => {
  const by = name => $(`#${name}-${sr.id}`);
  return {
    sr, words: WORDS[sr.id], sm: null, at: null, asking: false, msg: [],
    text: by("text"), fcs: by("fcs"), beads: by("beads"), now: by("now"), play: by("play"), stop: by("stop"), status: by("status"), counts: by("counts"),
  };
});

function say(p, ...msg) { p.msg = msg; paintMsg(p); }
function paintMsg(p) { p.status.textContent = p.msg.map(([key, vars]) => t(key, vars)).join(lang() === "ja" ? "" : " "); }
/** What to do next in a panel that is neither playing nor waiting for an answer. */
function idle(p) {
  const left = remaining(st.last, p.sr).length;
  if (left) return left === SEMIS.length ? ["streaming.choose"] : ["streaming.more", { n: left }];
  return panels.every(q => !remaining(st.last, q.sr).length) ? ["streaming.done.all"] : [p.words.done];
}
/** An answer in words: "one up to step 3", "one to the end", "two from step 1". */
function answerWords(p, last) {
  if (last === noneOf(p.sr)) return t(p.words.markNone, { from: p.sr.from });
  return last === p.sr.to ? t(p.words.markAll) : t(p.words.mark, { i: last });
}

function buildPanels() {
  for (const p of panels) {
    const { sr } = p;
    p.fcs.replaceChildren(...SEMIS.map(sm => {
      const b = el("button", { class: "btn fc", type: "button" }, el("span", { class: "lab" }), el("span", { class: "mark" }));
      b.addEventListener("click", () => choose(p, sm));
      return b;
    }));
    p.beads.replaceChildren(...Array.from({ length: N_STEP }, (_, i) => el("span", { text: String(i + 1) })));
    p.counts.replaceChildren(...[noneOf(sr), ...stepsOf(sr)].map((last, i) => {
      const b = el("button", { class: "btn" + (i ? "" : " none"), type: "button", text: i ? String(last) : "" });
      b.addEventListener("click", () => answer(p, last));
      return b;
    }));
    p.play.addEventListener("click", () => playSeries(p));
    p.stop.addEventListener("click", () => {
      const busy = playing || panels.some(q => q.sm != null);
      stopAll();
      if (busy) say(p, ["streaming.stopped"]);
    });
  }
}
function paintPanels() {
  for (const p of panels) {
    const { sr, words } = p, steps = stepsOf(sr);
    p.text.innerHTML = richText(t(words.text, { from: sr.from, to: sr.to }));
    [...p.fcs.children].forEach((b, i) => {
      const v = answerOf(sr, SEMIS[i]);
      b.classList.toggle("done", v != null);
      b.setAttribute("aria-pressed", String(p.sm === SEMIS[i]));
      b.disabled = !!playing;
      b.querySelector(".lab").textContent = t("streaming.chart.cond", { v: SEMIS[i] });
      b.querySelector(".mark").textContent = v == null ? "—" : answerWords(p, v);
    });
    [...p.beads.children].forEach((s, i) => {
      const k = i + 1;
      s.classList.toggle("on", k === p.at);
      s.classList.toggle("past", p.at != null && steps.includes(k) && (k - p.at) * dirOf(sr) < 0);
      s.classList.toggle("out", !steps.includes(k));
    });
    p.now.textContent = p.at == null ? "" : t("streaming.stepNow", { i: p.at, ms: LADDER[p.at - 1] });
    p.play.disabled = p.sm == null || !!playing;
    p.play.textContent = t(p.asking ? "streaming.again" : "streaming.play");
    [...p.counts.children].forEach((b, i) => {
      b.disabled = !p.asking;
      if (!i) b.textContent = t(words.none, { from: sr.from });
      else b.setAttribute("aria-label", plain(answerWords(p, steps[i - 1])));
    });
  }
}
function choose(p, sm) {
  if (playing) return;
  stopAll();
  audio();
  p.sm = sm;
  paintPanels();
  say(p, ["streaming.chosen", { n: sm }]);
}
function playSeries(p) {
  if (p.sm == null || playing) return;
  audio();
  silence();
  playing = p;
  p.at = null;
  p.asking = false;
  paintPanels();
  say(p, [p.words.playing]);
  const plan = seriesPlan(p.sr, p.sm, ctx.currentTime);
  for (const q of plan.tones) beep(q.t, q.f, q.dur);
  const later = (at, fn) => seqTimers.push(setTimeout(fn, Math.max(0, (at - ctx.currentTime) * 1000)));
  for (const s of plan.steps) later(s.at, () => { p.at = s.k; paintPanels(); });
  later(plan.end, () => {
    playing = null;
    srcs = [];
    seqTimers = [];
    p.at = null;
    p.asking = true;
    paintPanels();
    say(p, [p.words.hint, { to: p.sr.to }]);
  });
}
function answer(p, last) {
  if (!p.asking || p.sm == null) return;
  const sm = p.sm;
  st.last[akey(p.sr.id, sm)] = last;
  save();
  p.sm = null;
  p.asking = false;
  paint();
  for (const q of panels) say(q, idle(q));       // the other panel's words may depend on this answer
  say(p, ["streaming.saved", { n: sm }], idle(p));
}

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => { $("#clearAsk").hidden = false; $("#clearNo").focus(); });
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  st = { last: {} };
  save();
  stopAll();
  paint();
});

// ---- step 4 ----
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Rough text width for placing the legend (Latin letters and digits are narrower)
const textW = (s, size) => [...plain(String(s))].reduce((w, ch) => w + (ch.charCodeAt(0) < 0x2000 ? 0.6 : 1) * size, 0);

function paintPlot() {
  const pel = $("#plot"), pal = palette();
  const col = { split: pal.accent, fuse: pal.blue };
  const cw = Math.round(pel.getBoundingClientRect().width) || 640;
  const W = Math.max(280, Math.min(640, cw)), nar = W < 460;
  const fT = nar ? 13 : 12, fA = 13, fN = 12;
  const lines = panels.map(p => ({ sr: p.sr, label: t(p.words.label), data: rowsOf(st.last, p.sr) }));
  const any = lines.some(l => l.data.length), out = lines.some(l => l.data.some(q => q.out));
  // The legend goes under the axis (outside the plot); a row more when the labels do not fit side by side,
  // and one for the triangles
  const ml = nar ? 46 : 62, lx0 = ml + 4;
  const lx1 = lx0 + Math.max(nar ? 118 : 142, 11 + textW(lines[0].label, fT) + 18);
  const two = any && lx1 + 11 + textW(lines[1].label, fT) > W - 4;
  const ex = (two ? 18 : 0) + (out ? 18 : 0);
  const H = (nar ? 356 : 400) + ex;
  const m = { l: ml, r: nar ? 14 : 20, t: nar ? 18 : 22, b: (nar ? 80 : 82) + ex };
  // Horizontal: tempo (tones per second), covering the ladder and one step beyond either end
  const lx = Math.log(rateOf(300)), hx = Math.log(rateOf(42));
  const x = r => m.l + (Math.log(r) - lx) / (hx - lx) * (W - m.l - m.r);
  const y = sm => m.t + (14 - sm) / 14 * (H - m.t - m.b);
  let g = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  g += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (const sm of [0, 2, 4, 6, 8, 10, 12, 14]) {
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(sm)}" y2="${y(sm)}" stroke="${pal.grid}"/>`;
    g += `<text x="${m.l - 8}" y="${y(sm) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${sm}</text>`;
  }
  for (const r of [4, 6, 8, 10, 15, 20]) {
    g += `<line x1="${x(r)}" x2="${x(r)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    g += `<text x="${x(r)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${r}</text>`;
  }
  if (any) {
    g += `<text x="${W - m.r - 6}" y="${m.t + fN + 5}" font-size="${fN}" text-anchor="end" fill="${pal.muted}">${esc(t("streaming.own.two"))}</text>`;
    g += `<text x="${m.l + 6}" y="${H - m.b - 7}" font-size="${fN}" fill="${pal.muted}">${esc(t("streaming.own.one"))}</text>`;
  } else {
    g += `<text x="${(m.l + W - m.r) / 2}" y="${(m.t + H - m.b) / 2}" font-size="${fA}" text-anchor="middle" fill="${pal.muted}">${esc(t("streaming.own.empty"))}</text>`;
  }
  // A point; a triangle pointing outward when the boundary lies outside the steps played
  const point = (px, py, c, dir, r) => (!dir ? `<circle cx="${px}" cy="${py}" r="${r}" fill="${pal.chartBg}" stroke="${c}" stroke-width="2.5"/>`
    : `<path d="M${px + dir * (r + 2)} ${py}L${px - dir * r} ${py - r - 1}V${py + r + 1}Z" fill="${pal.chartBg}" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>`);
  // Points of the two lines at the same place are set apart a little, up and down
  const place = (l, q) => {
    const same = lines.every(o => o.data.some(d => d.sm === q.sm && Math.abs(d.ms - q.ms) < 0.01));
    return [x(rateOf(q.ms)), y(q.sm) + (same ? (l === lines[0] ? -5 : 5) : 0)];
  };
  for (const l of lines) {
    if (l.data.length > 1) g += `<polyline fill="none" stroke="${col[l.sr.id]}" stroke-width="2.5" points="${l.data.map(q => place(l, q).join(",")).join(" ")}"/>`;
  }
  for (const l of lines) for (const q of l.data) g += point(...place(l, q), col[l.sr.id], q.out, 5.5);
  if (any) {
    let cy = H - 38 - ex;
    lines.forEach((l, k) => {
      if (k && two) cy += 18;
      const cx = k && !two ? lx1 : lx0;
      g += `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${pal.chartBg}" stroke="${col[l.sr.id]}" stroke-width="2"/>`;
      g += `<text x="${cx + 11}" y="${cy + 4}" font-size="${fT}" fill="${pal.ink}">${esc(l.label)}</text>`;
    });
    if (out) {
      cy += 18;
      g += point(lx0, cy, pal.muted, 1, 3.5) + `<text x="${lx0 + 11}" y="${cy + 4}" font-size="${fT}" fill="${pal.ink}">${esc(t("streaming.own.out"))}</text>`;
    }
  }
  g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 10}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("streaming.chart.y"))}</text>`;
  g += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("streaming.chart.x"))}</text>`;
  pel.innerHTML = g + "</svg>";
}
function paintTable() {
  // A boundary outside the steps played: under the fastest step's time, or over the slowest one's
  const cell = (sr, sm) => {
    const v = answerOf(sr, sm);
    if (v == null) return "—";
    const dir = beyond(sr, v);
    if (!dir) return t("streaming.ms", { v: Math.round(boundaryOf(sr, v)) });
    return t(dir > 0 ? "streaming.msUnder" : "streaming.msOver", { v: LADDER[Math.min(N_STEP, Math.max(1, v)) - 1] });
  };
  const rows = SEMIS.filter(sm => SERIES.some(sr => answerOf(sr, sm) != null)).map(sm => el("tr", {},
    el("td", { text: t("streaming.chart.cond", { v: sm }) }),
    ...SERIES.map(sr => el("td", { text: cell(sr, sm) }))));
  $("#table tbody").replaceChildren(...rows);
  $("#tableBox").hidden = !rows.length;
  // What is still missing: with two panels, one is easily left out before sending
  const left = panels.map(p => ({ p, semis: remaining(st.last, p.sr) })).filter(o => o.semis.length);
  const [comma, dot] = lang() === "ja" ? ["、", "・"] : [", ", ", "];
  $("#todo").textContent = rows.length && left.length ? t("streaming.todo", {
    list: left.map(o => t("streaming.todo.item", { series: t(o.p.words.label), semis: o.semis.join(dot) })).join(comma),
  }) : "";
}

// The result can be sent as soon as one boundary is recorded (the format allows a part).
const value = () => resultString(st.last) || null;

let box = null;
function paint() {
  paintPanels();
  paintPlot();
  paintTable();
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.streaming.title")} | ${t("site.name")}`); };
setTitle();
buildPanels();
box = sendBox($("#send"), cls, value, { expId: "streaming" });
for (const p of panels) say(p, idle(p));
paintTest();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paintPlot, 150); });
addEventListener("langchange", () => {
  setTitle();
  paintTest();
  for (const p of panels) paintMsg(p);
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", paintPlot);

// Leaving the page stops the sound (browsers cut it anyway); playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  if (!playing && !testOn) return;               // a choice or an open answer stays as it is
  const p = playing;
  stopAll();
  if (p) say(p, ["streaming.left"]);
});

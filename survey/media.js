// Pictures, videos and sounds in survey questions and blocks (survey/answer.js, survey/render.js).
//   image: <img> (loaded lazily, with the teacher's alternative text)
//   video: a YouTube player (youtube-nocookie.com, 16:9)
//   audio: an audio file with the browser's own controls (preload="none": nothing loads before Play)
//   tone:  sine tones made in this page (Web Audio), one after another, each with the teacher's frequency,
//          length and level (dB re full scale), the given gap between them and 10 ms raised-cosine ramps;
//          one Play/Stop button, and the tones' labels (A → B) under it, lit while each one plays.
// Only one sound plays at a time. A volume caution stays next to every sound until the first one is played
// in this visit. Leaving the page stops synthesized tones (as on the experiment pages).

import { el } from "../js/util.js";
import { plain } from "../js/wrap-ja.js";
import { youtubeId } from "../js/survey/form.js";

const RAMP_S = 0.01;    // raised-cosine onset and offset
const LEAD_S = 0.06;    // start a little after "now", so the first samples are not cut

let ac = null;          // the AudioContext, made on the first press (phones allow sound only from a tap)
let now = null;         // the tone sequence playing now: { stop() }
let ready = false;
const buffers = new WeakMap();   // media item → its rendered tones (per sample rate)

function setup() {
  if (ready || typeof document === "undefined") return;
  ready = true;
  // After leaving the page, iPhones play again only from inside a tap: wake the audio on every press.
  for (const ev of ["pointerdown", "touchend", "keydown"]) {
    document.addEventListener(ev, () => { if (ac && ac.state !== "running") ac.resume().catch(() => {}); }, true);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopTones(); });
}

function audio() {
  if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state !== "running") ac.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ac;
}

/** The volume caution is no longer needed once a sound has been played (css: .sva-heard .sva-caution). */
function heard() { document.documentElement.classList.add("sva-heard"); }
const caution = t => el("p", { class: "sva-caution", text: t("sv.media.volume") });

/** The element of one media item, or null. `t` is the page's t(). */
export function mediaNode(m, t) {
  if (!m || typeof m !== "object") return null;
  setup();
  if (m.kind === "image") return imageNode(m, t);
  if (m.kind === "video") return videoNode(m, t);
  if (m.kind === "audio") return audioNode(m, t);
  if (m.kind === "tone") return toneNode(m, t);
  return null;
}

/** Stop every sound on the page (before a new page is drawn). */
export function stopMedia() {
  stopTones();
  if (typeof document === "undefined") return;
  for (const a of document.querySelectorAll("audio")) if (!a.paused) a.pause();
}

function stopTones() { if (now) now.stop(); }

// ---------------------------------------------------------------- pictures and videos

function imageNode(m, t) {
  const img = el("img", { src: m.src, alt: m.alt || plain(t("sv.media.image")), loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
  const fig = el("figure", { class: "sva-media sva-img" }, img);
  img.addEventListener("error", () => fig.replaceChildren(el("p", { class: "hint", text: t("sva.media.imgErr") })), { once: true });
  return fig;
}

function videoNode(m, t) {
  const id = youtubeId(m.src || "");
  if (!id) return null;
  // YouTube needs the page's origin as the referrer to play embedded videos.
  return el("div", { class: "sva-media sva-video" },
    el("iframe", {
      src: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, title: plain(t("sv.media.video")), loading: "lazy",
      allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
      referrerpolicy: "strict-origin-when-cross-origin", allowfullscreen: true,
    }));
}

// ---------------------------------------------------------------- sounds

function audioNode(m, t) {
  const player = el("audio", { controls: true, preload: "none", src: m.src });
  const problem = el("p", { class: "hint", hidden: true, text: t("sva.media.audioErr") });
  player.addEventListener("play", () => {
    heard();
    stopTones();
    for (const o of document.querySelectorAll("audio")) if (o !== player && !o.paused) o.pause();
  });
  player.addEventListener("error", () => { problem.hidden = false; });
  return el("div", { class: "sva-media sva-audio" }, caution(t), player, problem);
}

/** The tones of one item as one buffer: { buf, starts: [s], lens: [s] } (kept for the next press). */
function toneBuffer(c, m) {
  const hit = buffers.get(m);
  if (hit && hit.rate === c.sampleRate) return hit;
  const fs = c.sampleRate;
  const nr = Math.max(1, Math.round(RAMP_S * fs));
  const lens = m.tones.map(x => Math.max(2 * nr, Math.round((x.ms / 1000) * fs)));
  const gap = Math.max(0, Math.round((m.gap / 1000) * fs));
  const total = lens.reduce((a, b) => a + b, 0) + gap * (lens.length - 1);
  const buf = c.createBuffer(1, Math.max(1, total), fs);
  const d = buf.getChannelData(0);
  const starts = [];
  let at = 0;
  m.tones.forEach((x, k) => {
    const n = lens[k], amp = Math.pow(10, x.db / 20), w = (2 * Math.PI * x.f) / fs;
    starts.push(at / fs);
    for (let i = 0; i < n; i++) {
      let g = 1;
      if (i < nr) g = 0.5 - 0.5 * Math.cos((Math.PI * i) / nr);
      else if (i > n - nr) g = 0.5 - 0.5 * Math.cos((Math.PI * (n - i)) / nr);
      d[at + i] = amp * g * Math.sin(w * i);
    }
    at += n + gap;
  });
  const out = { rate: fs, buf, starts, lens: lens.map(n => n / fs) };
  buffers.set(m, out);
  return out;
}

/** Play the tones of one item. onStep(k) when tone k starts (−1 between and after); onEnd() at the end or on stop. */
function playTones(m, onStep, onEnd) {
  stopMedia();   // one sound at a time
  const c = audio();
  const { buf, starts, lens } = toneBuffer(c, m);
  const g = c.createGain();
  g.connect(c.destination);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(g);
  src.start(c.currentTime + LEAD_S);
  const timers = [];
  starts.forEach((s, k) => {
    timers.push(setTimeout(() => onStep(k), (LEAD_S + s) * 1000));
    timers.push(setTimeout(() => onStep(-1), (LEAD_S + s + lens[k]) * 1000));
  });
  let over = false;
  const me = {
    stop() {
      if (over) return;
      try {
        g.gain.setTargetAtTime(0, c.currentTime, 0.008);   // a quick fade instead of a click
        src.stop(c.currentTime + 0.06);
      } catch { /* already stopped */ }
      end();
    },
  };
  function end() {
    if (over) return;
    over = true;
    timers.forEach(clearTimeout);
    if (now === me) now = null;
    onEnd();
  }
  src.onended = end;
  now = me;
  return me;
}

function toneNode(m, t) {
  if (!Array.isArray(m.tones) || !m.tones.length) return null;
  const n = m.tones.length;
  // Labels such as A, B under the button (the tone's number when a label is empty)
  const names = Array.isArray(m.labels) && m.labels.some(Boolean) ? m.tones.map((_, i) => m.labels[i] || String(i + 1)) : null;
  const marks = names ? names.map(s => el("span", { class: "sva-tone-mark ugc", text: s })) : [];
  const btn = el("button", { class: "btn sva-play", type: "button" });
  let player = null;
  const step = k => marks.forEach((x, i) => x.classList.toggle("on", i === k));
  const paint = () => {
    const on = !!player;
    btn.replaceChildren(el("span", { class: "sva-play-ico", "aria-hidden": "true", text: on ? "■" : "▶" }), " ", on ? t("sv.media.stop") : t("sv.media.play"));
    btn.classList.toggle("on", on);
  };
  btn.addEventListener("click", () => {
    if (player) { player.stop(); return; }
    heard();
    player = playTones(m, step, () => { player = null; step(-1); paint(); });
    paint();
  });
  paint();
  return el("div", { class: "sva-media sva-tone" },
    caution(t),
    el("div", { class: "sva-tone-row" }, btn, el("span", { class: "hint", text: t("sv.media.tone", { n }) })),
    names ? el("p", { class: "sva-tone-marks" }, marks.flatMap((x, i) => (i ? [el("span", { class: "sva-arrow", "aria-hidden": "true", text: "→" }), x] : [x]))) : null);
}

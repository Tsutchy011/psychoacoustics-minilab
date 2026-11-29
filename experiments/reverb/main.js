// Words in modulated noise and reverberation, moved from the class version (exp_reverb.html, 2026-11-14).
// The procedure, timing and levels are the same (all numbers in logic.js): 3 conditions × 8 words in one random order,
// 4 candidates per trial (the word and 3 others from all 24), the SNR chosen from 5 steps before the run.
// Different from the class version:
//   - the sounds are assets/speech/<lang>/reverb/ (the Japanese files are the class files, renamed). They are fetched
//     when the page opens and decoded on the first press, when the AudioContext is made;
//   - English: on the English page the words are English spondees. A run uses the language of the page when it starts
//     (saved with the answers); if the page language changes during a run, the page offers to start again;
//   - only a finished run is saved (a stopped run leaves nothing); starting again over a result asks inside the page;
//   - the sample is a word of its own (SAMPLE in logic.js), not the first steady word, so no word of the run is heard
//     beforehand; it cannot cut into a run, and an answer stops a repeat that is still playing;
//     there is no CSV file (the send box copies the result, as on the other pages).

import { t, lang, initLangButtons, plain } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import {
  CONDS, SNRS, LEVEL, LEAD, TAIL, START_DELAY, ANSWER_AFTER, ITI, CHANCE,
  gain, dbText, trialOrder, choicesFor, noiseOffset, soundFiles, wordName, noiseName, SAMPLE_NAME, condStats, allDone, resultString,
  readSaved,
} from "./logic.js";

const KEY = "pc.exp.reverb";
const FONT = "Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif";
// Words (written out in full so that every key can be found in the dictionaries)
const COND_KEY = { steady_dry: "reverb.cond.steady_dry", mod_dry: "reverb.cond.mod_dry", mod_rev: "reverb.cond.mod_rev" };
const CAT_KEY = { steady_dry: "reverb.cat.steady_dry", mod_dry: "reverb.cat.mod_dry", mod_rev: "reverb.cat.mod_rev" };
const LANG_KEY = { ja: "reverb.lang.ja", en: "reverb.lang.en" };
const LOAD_KEY = { busy: "reverb.load.busy", ready: "reverb.load.ready", failed: "reverb.load.failed" };

await loadSpec("reverb");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---- saved state: { lang, snr (the setting), usedSnr, ans: [24 answers], updated } (a finished run only) ----
let st = readSaved(store.get(KEY));
let snrSel = st.snr;                       // the setting is kept, as in the class version
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, st); };

// ---- audio ----
let ctx = null, bus = null, testUntil = 0;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});   // iOS reports "interrupted" after leaving the page
  return ctx;
}
// After leaving the page, iOS plays again only from inside a tap. Wake the audio on every press.
for (const ev of ["pointerdown", "touchend", "keydown"]) {
  document.addEventListener(ev, () => { if (ctx && ctx.state !== "running") ctx.resume().catch(() => {}); }, true);
}
// Every sound goes through one gain node, so that stopping silences what is still playing.
function out() {
  if (!bus) {
    bus = ctx.createGain();
    bus.connect(ctx.destination);
  }
  return bus;
}
function hush() {
  testUntil = 0;
  if (!bus) return;
  const b = bus;
  bus = null;
  try { b.gain.setTargetAtTime(0, ctx.currentTime, 0.012); } catch { /* closed */ }
  setTimeout(() => { try { b.disconnect(); } catch { /* already */ } }, 150);
}
const testing = () => !!ctx && ctx.currentTime < testUntil;

// ---- sound files: fetched when the page opens, decoded on the first press (the AudioContext comes with a press) ----
const banks = {}, loadState = {};
function fetchBank(l) {
  let b = banks[l];
  if (!b) {
    b = banks[l] = { bufs: null, job: null };
    loadState[l] = "busy";
    b.raw = Promise.all(soundFiles(l).map(f => fetch(new URL(f.path, import.meta.url))
      .then(r => { if (!r.ok) throw new Error(`${f.path}: ${r.status}`); return r.arrayBuffer(); })
      .then(ab => [f.name, ab])));
    b.raw.then(() => { if (banks[l] === b && !b.bufs && !b.job) { loadState[l] = "ready"; paintLoad(); } },
      e => { if (banks[l] === b) { delete banks[l]; loadState[l] = "failed"; paintLoad(); } console.warn(e); });
  }
  return b;
}
function decodeOne(ab) {
  return new Promise((ok, ng) => {
    try {
      const p = ctx.decodeAudioData(ab, ok, ng);
      if (p && p.catch) p.catch(() => {});      // the callbacks report the result
    } catch (e) { ng(e); }
  });
}
function prepBank(l) {
  const b = fetchBank(l);
  if (b.bufs) return Promise.resolve(b.bufs);
  if (!b.job) {
    loadState[l] = "busy";
    paintLoad();
    b.job = b.raw.then(list => Promise.all(list.map(([name, ab]) => decodeOne(ab).then(buf => [name, buf]))))
      .then(list => {
        b.bufs = Object.fromEntries(list);
        loadState[l] = "ready";
        paintLoad();
        return b.bufs;
      }, e => {
        if (banks[l] === b) delete banks[l];   // fetched again on the next press
        loadState[l] = "failed";
        paintLoad();
        throw e;
      });
  }
  return b.job;
}
const paintLoad = () => {
  const s = loadState[run ? run.lang : lang()];
  $("#loadStatus").textContent = s ? t(LOAD_KEY[s]) : "";
};

// A press that needs sounds waits for them; only the latest press counts, and leaving the page cancels it.
let wantNo = 0;
async function need(l, wait = () => {}) {
  audio();
  const no = ++wantNo;
  if (banks[l] && banks[l].bufs) return true;
  wait(true, true);
  let ok = true;
  try { await prepBank(l); } catch { ok = false; }
  wait(false, ok);
  return ok && no === wantNo && !document.hidden;
}

/**
 * Noise and word: the noise from a random place of its file, the word LEAD later at LEVEL + SNR. Returns the length (s).
 * `name` picks another word sound (the sample) to play in that condition's noise.
 */
function play(bufs, cond, word, snr, name = wordName(cond, word)) {
  const wb = bufs[name], nb = bufs[noiseName(cond)];
  if (!wb || !nb) return 0;
  hush();
  const c = ctx, dur = LEAD + wb.duration + TAIL, t0 = c.currentTime + START_DELAY;
  const ng = c.createGain();
  ng.gain.value = gain(LEVEL);
  ng.connect(out());
  const ns = c.createBufferSource();
  ns.buffer = nb;
  ns.loop = true;
  ns.loopStart = 0;
  ns.loopEnd = nb.duration;
  ns.connect(ng);
  ns.start(t0, noiseOffset(nb.duration, dur));      // a different part of the long noise each time
  ns.stop(t0 + dur);
  const wg = c.createGain();
  wg.gain.value = gain(LEVEL + snr);                // the SNR is the gain difference (words and noises share one reference)
  wg.connect(out());
  const ws = c.createBufferSource();
  ws.buffer = wb;
  ws.connect(wg);
  ws.start(t0 + LEAD);
  return dur;
}

// ---- messages (kept as keys, so that a change of language redraws them) ----
let msg = { key: "reverb.first" };
function say(key, vars) { msg = key ? { key, vars } : null; paintMsg(); }
const paintMsg = () => { $("#tStatus").textContent = msg ? t(msg.key, msg.vars) : ""; };

// ---- step 1: volume and SNR ----
// The SNR is chosen before the run and cannot change during it (the conditions would no longer compare).
function buildSnrs() {
  $("#snrs").replaceChildren(...SNRS.map(v => el("button", { type: "button", class: "btn", role: "radio", text: dbText(v), onclick: () => pickSnr(v) })));
}
function pickSnr(v) {
  if (run) return;
  snrSel = v;
  st.snr = v;
  save();
  paintSnr();
}
function paintSnr() {
  $("#snrNow").textContent = t("reverb.snr.now", { v: dbText(snrSel) });
  SNRS.forEach((v, k) => {
    const b = $("#snrs").children[k];
    b.setAttribute("aria-checked", String(v === snrSel));
    b.disabled = !!run;
  });
}
$("#testBtn").addEventListener("click", async () => {
  if (run) { say("reverb.testBusy"); return; }      // it would cut into the trial sounds
  const l = lang();
  const go = await need(l);
  if (!go || run) return;
  const d = play(banks[l].bufs, "steady_dry", null, snrSel, SAMPLE_NAME);   // the sample word in the steady noise
  testUntil = ctx.currentTime + START_DELAY + d;
});

// ---- step 2: the run ----
let run = null, timers = [], answerable = false, langKept = false;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

/** The candidates: shown (locked) while the sound plays, as in the class version. */
function setChoices(list, on) {
  answerable = on;
  $("#choices").replaceChildren(...list.map(w => el("button", { type: "button", class: "btn", text: w, disabled: !on, onclick: () => answer(w) })));
}
function progress() {
  $("#progress").textContent = run ? t("reverb.progress", { n: run.i + 1, total: run.list.length }) : "";
}
function trial() {
  if (!run) return;
  const q = run.list[run.i];
  setChoices(run.choices, false);
  const dur = play(run.bufs, q.cond, q.word, run.snr);
  $("#againBtn").disabled = true;
  say("reverb.listen");
  progress();
  later(() => {
    if (!run) return;
    $("#againBtn").disabled = false;
    say("reverb.question");
    setChoices(run.choices, true);
  }, dur * 1000 + ANSWER_AFTER);
}
function answer(pick) {
  if (!run || !answerable) return;
  const q = run.list[run.i];
  setChoices(run.choices, false);
  $("#againBtn").disabled = true;
  hush();                                   // a repeat still playing stops here
  run.ans.push({ cond: q.cond, word: q.word, pick, ok: pick === q.word });
  run.i++;
  if (run.i >= run.list.length) { finish(); return; }
  run.choices = choicesFor(run.lang, run.list[run.i].word);
  later(trial, ITI);
  progress();
}
function finish() {
  st = { lang: run.lang, snr: snrSel, usedSnr: run.snr, ans: run.ans };
  save();
  run = null;
  answerable = false;
  $("#choices").replaceChildren();
  progress();
  say("reverb.finished");
  paint();
}
async function begin() {
  $("#startAsk").hidden = true;
  $("#clearAsk").hidden = true;
  hush();
  const l = lang();
  const go = await need(l, (on, ok) => {
    if (on) say("reverb.preparing");
    else if (!ok) say("reverb.load.failed");
  });
  if (!go || run) return;
  // As in the class version, starting a run clears the previous answers.
  st = { lang: null, snr: snrSel, usedSnr: null, ans: [] };
  save();
  const list = trialOrder(l);
  run = { lang: l, snr: snrSel, bufs: banks[l].bufs, list, i: 0, choices: choicesFor(l, list[0].word), ans: [] };
  langKept = false;
  paint();
  trial();
}
function abort(key) {
  if (!run) return;
  clearTimers();
  hush();
  run = null;
  answerable = false;
  $("#choices").replaceChildren();
  progress();
  say(key);
  paint();
}

$("#startBtn").addEventListener("click", () => {
  audio();
  if (run) return;
  if (allDone(st)) {                        // a result is there: ask once more, inside the page
    $("#startAsk").hidden = false;
    $("#startNo").focus();
    return;
  }
  begin();
});
$("#startNo").addEventListener("click", () => { $("#startAsk").hidden = true; });
$("#startYes").addEventListener("click", () => { audio(); begin(); });
$("#againBtn").addEventListener("click", () => {
  if (!run || !answerable) return;
  const q = run.list[run.i];
  play(run.bufs, q.cond, q.word, run.snr);
});
$("#abortBtn").addEventListener("click", () => abort("reverb.aborted"));

// A change of page language during a run: offer to start again with the words of the new language.
function paintLangAsk() {
  const show = !!run && run.lang !== lang() && !langKept;
  $("#langAsk").hidden = !show;
  if (!show) return;
  $("#langText").textContent = t("reverb.langAsk", { run: t(LANG_KEY[run.lang]), page: t(LANG_KEY[lang()]) });
  $("#langYes").textContent = t("reverb.langYes", { page: t(LANG_KEY[lang()]) });
}
$("#langNo").addEventListener("click", () => { langKept = true; paintLangAsk(); });
$("#langYes").addEventListener("click", () => {
  audio();
  clearTimers();
  hush();
  run = null;
  answerable = false;
  $("#choices").replaceChildren();
  progress();
  paint();
  begin();
});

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
  st = { lang: null, snr: snrSel, usedSnr: null, ans: [] };
  save();
  $("#startAsk").hidden = true;
  say("reverb.cleared");
  paint();
});

// ---- step 3: the result ----
function paintPlot() {
  const pel = $("#plot"), pal = palette();
  const cw = Math.round(pel.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 320 : 360, m = { l: nar ? 46 : 60, r: 14, t: 20, b: nar ? 82 : 76 };
  const fT = nar ? 12 : 13, fA = 13, fN = nar ? 11 : 12;
  const y = v => m.t + (100 - v) / 100 * (H - m.t - m.b);
  const bw = (W - m.l - m.r) / CONDS.length;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = 0; v <= 100; v += 25) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${v}</text>`;
  }
  CONDS.forEach((c, i) => {
    const r = condStats(st, c), cx = m.l + bw * (i + 0.5);
    if (r.n) {
      s += `<rect x="${cx - bw * 0.3}" y="${y(r.pc)}" width="${bw * 0.6}" height="${y(0) - y(r.pc)}" fill="${c === "mod_dry" ? pal.accent : pal.dot}"/>`;
      s += `<text x="${cx}" y="${y(r.pc) - 6}" font-size="${fT}" text-anchor="middle" fill="${pal.ink}" font-weight="700">${Math.round(r.pc)}%</text>`;
    }
    t(CAT_KEY[c]).split("\n").forEach((ln, k) => {
      s += `<text x="${cx}" y="${H - m.b + fT + 6 + k * (fT + 3)}" font-size="${fN}" text-anchor="middle" fill="${pal.muted}">${esc(ln)}</text>`;
    });
  });
  // The guessing level (one of four), with its key under the chart
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(CHANCE)}" y2="${y(CHANCE)}" stroke="${pal.blue}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  s += `<line x1="${m.l}" x2="${m.l + 22}" y1="${H - 14}" y2="${H - 14}" stroke="${pal.blue}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  s += `<text x="${m.l + 28}" y="${H - 10}" font-size="${fN}" fill="${pal.ink}">${esc(t("reverb.plot.chance"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("reverb.chart.y"))}</text>`;
  pel.innerHTML = s + "</svg>";
}
function paintTable() {
  $("#table tbody").replaceChildren(...CONDS.map(c => {
    const r = condStats(st, c);
    return el("tr", {}, el("td", { text: t(COND_KEY[c]) }), el("td", { text: Math.round(r.pc) + "%" }),
      el("td", { text: t("reverb.cell.n", { ok: r.ok, n: r.n }) }));
  }));
}

let box = null;
function paint() {
  paintSnr();
  $("#startBtn").disabled = !!run;
  $("#abortBtn").disabled = !run;
  if (!run) $("#againBtn").disabled = true;
  $("#clearBtn").disabled = !!run || !allDone(st);
  paintLangAsk();
  const done = allDone(st);
  $("#step3").hidden = !done;            // the result shows once all 24 are done
  $("#step3Wait").hidden = done;
  if (done) {
    $("#usedSnr").textContent = t("reverb.usedSnr", { v: dbText(st.usedSnr), lang: t(LANG_KEY[st.lang]) });
    paintPlot();
    paintTable();
  }
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.reverb.title")} | ${t("site.name")}`); };
setTitle();
buildSnrs();
fetchBank(lang());
paintLoad();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "reverb" });
paintMsg();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (allDone(st)) paintPlot(); }, 150); });
addEventListener("langchange", () => {
  setTitle();
  langKept = false;
  if (!run) fetchBank(lang());           // the words of the next run
  paintLoad();
  paintMsg();
  progress();
  paint();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (allDone(st)) paintPlot(); });

// Leaving the page stops the sound (browsers cut it anyway) and the run; playing again by itself would surprise people.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return;
  }
  wantNo++;                                  // a press still waiting for the sounds does not play them later
  const was = testing();
  if (run) abort("reverb.leftRun");
  else {
    hush();
    if (was) say("reverb.left");
  }
});

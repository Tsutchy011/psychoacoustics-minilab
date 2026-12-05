// Spatial release from masking (SRM), moved from the class version (exp_srm.html, 2026-11-17: typed answers).
// The procedure, timing, levels and scoring are the same (all numbers in logic.js): 24 words from the front, noise from
// the front or 90° to the right, 6 blocks of 4 words (2 directions × SNR −6, −3, 0 dB) in random order, one after
// another without showing the condition; afterwards the conditions are shown and any one can be measured again.
// Which words go into which block is drawn once on each device and kept with the answers (as in the class version
// since 2026-12-06; see readPerm in logic.js). It is saved when a run starts, and drawn again when the answers are cleared.
// Different from the class version:
//   - the sounds are assets/speech/<lang>/srm/ (the same processing and levels; directions from the SADIE II HRIRs).
//     They are fetched when the page opens and decoded on the first press, when the AudioContext is made;
//   - English: on the English page the words are English spondees, typed in letters, with letters correct in place of
//     morae correct; one slip (a letter missing, added, changed or two swapped) or a plural also counts as the word.
//     A run keeps the language it started in (saved with the answers); if the page language changes in the middle of
//     a run, the page offers to start again in the new language;
//   - only finished blocks are saved: a stopped block starts again from its first word (as in the class version), and
//     measuring a condition again replaces it only when its 4 trials are done;
//   - the left–right check and the stop button do not cut into a run; there is no CSV file (the send box copies the
//     result, as on the other pages).

import { t, lang, initLangButtons, plain, richText } from "../../js/i18n.js";
import { $, el, store } from "../../js/util.js";
import { loadSpec } from "../../js/experiments.js";
import { joinClass, classBanner, sendBox, demoBackLink } from "../../js/exp-client.js";
import { DEMO, fixHomeLinks } from "../../js/api.js";
import { palette } from "../../js/charts.js";
import { signed } from "../../js/stats.js";
import {
  DIRS, SNRS, BLOCKS, PER, N_TRIALS, NOISE_DB, LEAD, TAIL, ANSWER_AFTER, NEXT_MS, BLOCK_GAP_MS, TEST_SEC,
  gain, score, blockDone, allDone, hasProgress, doneCount, blockQueue, runLanguage, pc, pm, srmDb, resultString,
  readSaved, readPerm, newPerm, planOf, noiseOffset, soundFiles,
} from "./logic.js";

const KEY = "pc.exp.srm";
const FONT = "Hiragino Sans, Yu Gothic UI, Meiryo, sans-serif";
// Words (written out in full so that every key can be found in the dictionaries)
const DIR_KEY = { az0: "srm.dir.az0", az90: "srm.dir.az90" };
const SERIES_KEY = { az0: "srm.series.same", az90: "srm.series.apart" };
const LANG_KEY = { ja: "srm.lang.ja", en: "srm.lang.en" };
const HINT_KEY = { ja: "srm.ans.hint.ja", en: "srm.ans.hint.en" };
const PH_KEY = { ja: "srm.ans.ph.ja", en: "srm.ans.ph.en" };
const ASK_KEY = { ja: "srm.ask.ja", en: "srm.ask.en" };
const PART_KEY = { ja: "srm.part.ja", en: "srm.part.en" };
const NOTE_KEY = { ja: "srm.note.ja", en: "srm.note.en" };
const MEASURED_KEY = { ja: "srm.measured.ja", en: "srm.measured.en" };
const LOAD_KEY = { busy: "srm.load.busy", ready: "srm.load.ready", failed: "srm.load.failed" };

await loadSpec("srm");
const cls = await joinClass();
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
demoBackLink($("#demoBack"), cls);
classBanner($("#classBanner"), cls);

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const blockOf = key => BLOCKS.find(b => b.key === key);
const blockName = key => { const b = blockOf(key); return t("srm.block", { dir: t(DIR_KEY[b.d]), snr: signed(b.s) }); };

// ---- saved answers: { lang, ans: { "az0:-6": [4 answers], … }, perm, updated } (finished blocks only) ----
// perm: the order of the 24 words on this device, which decides the words of each block (plan)
const saved = store.get(KEY);
let perm = readPerm(saved);
let plan = planOf(perm);
let st = readSaved(saved, plan);
const save = () => { st.updated = new Date().toISOString(); store.set(KEY, { ...st, perm }); };
const redraw = () => { perm = newPerm(); plan = planOf(perm); };     // with the answers cleared: a new order
const nextLang = () => runLanguage(st, lang());       // a run keeps the language of its saved answers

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
  const s = loadState[seq ? seq.lang : nextLang()];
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

function noise(buf, dur, when) {
  const g = ctx.createGain();
  g.gain.value = gain(NOISE_DB);
  g.connect(out());
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.connect(g);
  s.start(when, noiseOffset(buf.duration, dur));   // a different part of the long noise each time
  s.stop(when + dur);
}
/** One trial: the noise from LEAD before the word to TAIL after it, the word at NOISE_DB + SNR. Returns the word's length. */
function playTrial(bufs, wi, b) {
  hush();
  const wb = bufs["w" + wi], t0 = ctx.currentTime;
  noise(bufs[b.d], LEAD + wb.duration + TAIL, t0);
  const g = ctx.createGain();
  g.gain.value = gain(NOISE_DB + b.s);
  g.connect(out());
  const s = ctx.createBufferSource();
  s.buffer = wb;
  s.connect(g);
  s.start(t0 + LEAD);
  return wb.duration;
}

// ---- messages (kept as keys, so that a change of language redraws them) ----
let msg = { key: allDone(st) ? "srm.chooseBlock" : "srm.first" };
function say(key, vars) { msg = key ? { key, vars } : null; paintMsg(); }
function paintMsg() {
  const vars = msg && msg.vars && msg.vars.block ? { ...msg.vars, block: blockName(msg.vars.block) } : msg && msg.vars;
  $("#tStatus").textContent = msg ? t(msg.key, vars) : "";
}

// ---- step 1: left and right, and the volume ----
async function test(dir) {
  if (seq) { say("srm.testBusy"); return; }      // it would cut into the trial sounds
  const l = nextLang();
  const go = await need(l);
  if (!go || seq) return;
  hush();
  const t0 = ctx.currentTime;
  noise(banks[l].bufs[dir], TEST_SEC, t0);
  testUntil = t0 + TEST_SEC;
}
$("#rightBtn").addEventListener("click", () => test("az90"));
$("#frontBtn").addEventListener("click", () => test("az0"));
$("#stopBtn").addEventListener("click", () => { if (!seq) hush(); });

// ---- step 2: the run ----
let seq = null;             // the run in progress: { lang, single, block, i, ans, bufs, gap }
let queue = [], queueLang = null;   // blocks still to run, in their random order (kept after a stop, as in the class version)
let selected = null;        // once all 24 are done: the condition chosen to measure again
let timers = [], answering = false, langKept = false;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

function progress() {
  if (!seq || seq.gap) { $("#progress").textContent = ""; return; }
  // One count over the whole run: a count per block would show where the condition changes.
  const total = seq.single ? PER : N_TRIALS;
  const n = Math.min(total, (seq.single ? 0 : doneCount(st)) + seq.i + 1);
  $("#progress").textContent = t("srm.progress", { n, total });
}

async function begin(single) {
  $("#restartAsk").hidden = true;
  $("#clearAsk").hidden = true;
  hush();
  const l = nextLang();
  const go = await need(l, (on, ok) => {
    if (on) say("srm.preparing");
    else if (!ok) say("srm.load.failed");
  });
  if (!go || seq) return;
  if (single) {
    if (!selected || !blockDone(st, selected)) return;
    seq = { lang: l, single: true, block: blockOf(selected), i: 0, ans: [], bufs: banks[l].bufs };
  } else {
    if (queueLang !== l) queue = [];
    queue = queue.filter(b => !blockDone(st, b.key));
    if (!queue.length) queue = blockQueue(st);
    queueLang = l;
    if (!queue.length) return;
    seq = { lang: l, single: false, block: queue.shift(), i: 0, ans: [], bufs: banks[l].bufs };
  }
  save();                                     // keeps the order of the words from the first run on
  paint();
  next();
}
function next() {
  if (!seq) return;
  if (seq.i >= PER) { endBlock(); return; }
  seq.gap = false;
  const wi = plan[seq.block.key][seq.i];
  hideAnswer();
  progress();
  say("srm.listen");
  const wd = playTrial(seq.bufs, wi, seq.block);
  later(() => {
    if (!seq) return;
    say(ASK_KEY[seq.lang]);
    askAnswer();
  }, (LEAD + wd + ANSWER_AFTER) * 1000);
}
function endBlock() {
  const b = seq.block;
  st.ans[b.key] = seq.ans;
  st.lang = seq.lang;
  save();
  hideAnswer();
  if (!seq.single && queue.length) {          // on to the next block by itself
    seq = { ...seq, block: queue.shift(), i: 0, ans: [], gap: true };
    progress();
    say("srm.continue");
    paint();
    later(next, BLOCK_GAP_MS);
    return;
  }
  const single = seq.single;
  seq = null;
  selected = null;
  progress();
  if (single) say("srm.finishedOne", { block: b.key, v: Math.round(pc(st, b.d, b.s)) });
  else say(allDone(st) ? "srm.finishedAll" : "srm.finishedSome");
  paint();
}
/** Stop the run. The block in progress is not saved; in a full run it comes first when Start is pressed again. */
function abort(key, keyOne) {
  if (!seq) return;
  clearTimers();
  hush();
  hideAnswer();
  const single = seq.single;
  if (!single) queue.unshift(seq.block);
  seq = null;
  progress();
  say(single ? keyOne : key);
  paint();
}

// ---- the answer box ----
function paintAnsBox() {
  const l = seq ? seq.lang : nextLang(), inp = $("#ansInput");
  $("#ansHint").textContent = t(HINT_KEY[l]);
  inp.setAttribute("placeholder", plain(t(PH_KEY[l])));
  inp.setAttribute("lang", l);
}
function askAnswer() {
  const inp = $("#ansInput");
  paintAnsBox();
  inp.value = "";
  inp.disabled = false;
  $("#ansBtn").disabled = false;
  $("#ansBox").hidden = false;
  answering = true;
  try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
}
function hideAnswer() {
  answering = false;
  $("#ansBox").hidden = true;
  $("#ansInput").blur();
}
function submit() {
  if (!seq || !answering || seq.gap) return;
  answering = false;
  const inp = $("#ansInput");
  inp.disabled = true;
  $("#ansBtn").disabled = true;
  seq.ans.push(score(seq.lang, plan[seq.block.key][seq.i], inp.value));
  seq.i++;
  later(next, NEXT_MS);
}
$("#ansBtn").addEventListener("click", submit);
$("#ansInput").addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  if (e.isComposing || e.keyCode === 229) return;    // the Enter that confirms a kana–kanji conversion does not answer
  e.preventDefault();
  submit();
});

// ---- buttons ----
$("#startBtn").addEventListener("click", () => {
  audio();
  if (seq) return;
  if (allDone(st)) {                    // all 24 done: measure the chosen condition again, after asking once more
    if (!selected) { say("srm.chooseBlock"); return; }
    paintRestart();
    $("#restartAsk").hidden = false;
    $("#restartNo").focus();
    return;
  }
  begin(false);
});
const paintRestart = () => { if (selected) $("#restartText").textContent = t("srm.restartAsk", { block: blockName(selected) }); };
$("#restartNo").addEventListener("click", () => { $("#restartAsk").hidden = true; });
$("#restartYes").addEventListener("click", () => { audio(); begin(true); });
$("#abortBtn").addEventListener("click", () => abort("srm.aborted", "srm.abortedOne"));

// The six conditions, shown once all 24 are done (during the run they stay hidden: answers without expectations)
function buildBlocks() {
  $("#blocks").replaceChildren(...BLOCKS.map(b => el("button", { type: "button", class: "btn blk", onclick: () => pickBlock(b.key) },
    el("span", { class: "name" }), el("span", { class: "mark" }))));
}
function pickBlock(key) {
  if (seq) return;
  selected = key;
  $("#restartAsk").hidden = true;
  say("srm.chosen", { block: selected });
  paint();
}
function paintBlocks() {
  const box = $("#blocks");
  box.hidden = !allDone(st);
  BLOCKS.forEach((b, k) => {
    const e = box.children[k];
    e.setAttribute("aria-pressed", String(selected === b.key));
    e.disabled = !!seq;
    e.querySelector(".name").textContent = blockName(b.key);
    e.querySelector(".mark").textContent = blockDone(st, b.key) ? t("srm.markDone", { v: Math.round(pc(st, b.d, b.s)) }) : t("srm.markNot");
  });
}
function paintButtons() {
  $("#startBtn").disabled = !!seq || (allDone(st) && !selected);
  $("#abortBtn").disabled = !seq;
  $("#clearBtn").disabled = !!seq || !hasProgress(st);
}

// A change of page language in the middle of a full run: offer to start again with the words of the new language.
const midRun = () => (seq ? !seq.single : hasProgress(st) && !allDone(st));
function paintLangAsk() {
  const rl = seq ? seq.lang : hasProgress(st) ? st.lang : null;
  const show = !!rl && rl !== lang() && midRun() && !langKept;
  $("#langAsk").hidden = !show;
  if (!show) return;
  $("#langText").textContent = t("srm.langAsk", { run: t(LANG_KEY[rl]), page: t(LANG_KEY[lang()]) });
  $("#langYes").textContent = t("srm.langYes", { page: t(LANG_KEY[lang()]) });
}
$("#langNo").addEventListener("click", () => { langKept = true; paintLangAsk(); });
$("#langYes").addEventListener("click", () => {
  audio();
  clearTimers();
  hush();
  hideAnswer();
  seq = null;
  queue = [];
  queueLang = null;
  selected = null;
  st = { lang: null, ans: {} };
  redraw();
  save();
  progress();
  paint();
  begin(false);
});

// Clearing asks once more, inside the page
$("#clearBtn").addEventListener("click", () => {
  if (seq) return;
  $("#clearAsk").hidden = false;
  $("#clearNo").focus();
});
$("#clearNo").addEventListener("click", () => { $("#clearAsk").hidden = true; });
$("#clearYes").addEventListener("click", () => {
  $("#clearAsk").hidden = true;
  if (seq) return;
  hush();
  st = { lang: null, ans: {} };
  redraw();
  queue = [];
  queueLang = null;
  selected = null;
  save();
  $("#restartAsk").hidden = true;
  fetchBank(lang());
  paintLoad();
  say("srm.cleared");
  paint();
});

// ---- step 3: the result ----
function paintPlot() {
  const pel = $("#plot"), pal = palette();
  const cw = Math.round(pel.getBoundingClientRect().width) || 640;
  const W = Math.max(300, Math.min(640, cw)), nar = W < 460;
  const H = nar ? 330 : 380, m = { l: nar ? 46 : 60, r: nar ? 14 : 20, t: nar ? 16 : 20, b: nar ? 54 : 58 };
  const fT = nar ? 13 : 12, fA = 13, fN = nar ? 12 : 11;
  const x = v => m.l + (v + 8) / 10 * (W - m.l - m.r);          // −8 … +2 dB, as in the class version
  const y = v => m.t + (100 - v) / 100 * (H - m.t - m.b);
  const col = { az0: pal.gray, az90: pal.accent };
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}">`;
  s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="${pal.chartBg}" stroke="${pal.line}"/>`;
  for (let v = 0; v <= 100; v += 25) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 50 ? pal.line : pal.grid}"/>`;
    s += `<text x="${m.l - 8}" y="${y(v) + fT * 0.35}" font-size="${fT}" text-anchor="end" fill="${pal.muted}">${v}</text>`;
  }
  for (const v of SNRS.concat([2])) {
    s += `<line x1="${x(v)}" x2="${x(v)}" y1="${m.t}" y2="${H - m.b}" stroke="${pal.grid}"/>`;
    s += `<text x="${x(v)}" y="${H - m.b + fT + 6}" font-size="${fT}" text-anchor="middle" fill="${pal.muted}">${signed(v)}</text>`;
  }
  for (const d of DIRS) {
    const pts = SNRS.filter(v => pc(st, d.id, v) != null).map(v => [x(v), y(pc(st, d.id, v))]);
    if (pts.length > 1) s += `<polyline fill="none" stroke="${col[d.id]}" stroke-width="2.5" points="${pts.map(p => p.join(",")).join(" ")}"/>`;
    for (const p of pts) s += `<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="${pal.chartBg}" stroke="${col[d.id]}" stroke-width="2.5"/>`;
  }
  const legend = (id, yy) => `<text x="${W - m.r - 6}" y="${yy}" font-size="${fN}" text-anchor="end" fill="${col[id]}" paint-order="stroke" stroke="${pal.chartBg}" stroke-width="3">${esc(t(SERIES_KEY[id]))}</text>`;
  s += legend("az90", m.t + 16) + legend("az0", m.t + 32);
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 12}" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("srm.chart.x"))}</text>`;
  s += `<text transform="translate(${fA + 2} ${(m.t + H - m.b) / 2}) rotate(-90)" font-size="${fA}" text-anchor="middle" fill="${pal.ink}">${esc(t("srm.chart.y"))}</text>`;
  pel.innerHTML = s + "</svg>";
}
function paintTable() {
  const part = t(PART_KEY[st.lang]);
  const cell = (d, v) => {
    const p = pc(st, d, v);
    return p == null ? el("td", { text: "—" })
      : el("td", {}, `${Math.round(p)}%`, el("small", { text: t("srm.cell.part", { part, v: Math.round(pm(st, d, v)) }) }));
  };
  $("#table tbody").replaceChildren(...SNRS.map(v => {
    const a = pc(st, "az0", v), b = pc(st, "az90", v);
    return el("tr", {}, el("td", { text: signed(v) + " dB" }), cell("az0", v), cell("az90", v),
      el("td", { text: a == null || b == null ? "—" : t("srm.cell.diff", { v: signed(Math.round(b - a)) }) }));
  }));
  $("#partNote").innerHTML = richText(t(NOTE_KEY[st.lang]));
}
function paintAnswers() {
  const rows = [];
  for (const b of BLOCKS) {
    for (const q of st.ans[b.key] || []) {
      rows.push(el("tr", {},
        el("td", { text: blockName(b.key) }), el("td", { text: q.w }), el("td", { text: q.a || t("srm.cell.empty") }),
        el("td", { class: q.ok ? "ok-text" : "err-text", text: t(q.near ? "srm.cell.near" : q.ok ? "srm.cell.ok" : "srm.cell.ng") }),
        el("td", { text: q.m + "%" })));
    }
  }
  $("#ansTable tbody").replaceChildren(...rows);
  $("#thPart").textContent = t(PART_KEY[st.lang]);
  const near = BLOCKS.some(b => (st.ans[b.key] || []).some(q => q.near));
  $("#nearNote").hidden = !near;
  $("#nearNote").textContent = near ? t("srm.nearNote") : "";
}
function paintResultText() {
  $("#measured").textContent = t(MEASURED_KEY[st.lang]);
  const d = srmDb(st);
  $("#srmText").textContent = d == null ? "" : t(d > 0 ? "srm.srmPos" : "srm.srmNone", { v: d.toFixed(1).replace("-", "−") });
}

let box = null;
function paint() {
  paintBlocks();
  paintButtons();
  paintLangAsk();
  paintAnsBox();
  const done = allDone(st);
  $("#step3").hidden = !done;            // the result shows once all 24 are done
  $("#step3Wait").hidden = done;
  if (done) {
    paintPlot();
    paintTable();
    paintAnswers();
    paintResultText();
  }
  if (box) box.update();
}

const setTitle = () => { document.title = plain(`${t("exp.srm.title")} | ${t("site.name")}`); };
setTitle();
buildBlocks();
fetchBank(nextLang());
paintLoad();
box = sendBox($("#send"), cls, () => resultString(st), { expId: "srm" });
paintMsg();
paint();

let rt = 0;
addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (allDone(st)) paintPlot(); }, 150); });
addEventListener("langchange", () => {
  setTitle();
  langKept = false;
  if (!seq) fetchBank(nextLang());       // the words of the next run
  paintLoad();
  paintMsg();
  paintRestart();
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
  if (seq) abort("srm.leftRun", "srm.leftRunOne");
  else {
    hush();
    if (was) say("srm.left");
  }
});

// The teacher's results for a survey, on the "share & collect" page (share.html#open=<code>, js/share.js):
//   - one card per question in form order (sections as small headings), counted over the responses that
//     are not excluded (js/survey/aggregate.js, drawn by js/survey/charts.js). A survey of several pages can
//     show one section at a time (表示するセクション), so that in class the next questions stay out of sight;
//   - above them, when students wait before a section (`wait` in js/survey/form.js): how many are waiting there, and
//     the button that opens it, on which their pages go on by themselves;
//   - answers that arrive while students are still giving them (survey/live.js) count like the others; counts() says how
//     many are whole, and 集計に含める回答 can leave the others out;
//   - for free-text answers and the "Other" texts of choices, tools that work inside this browser
//     (js/survey/text-tools.js): the answer list with a search box, the same and the similar answers,
//     frequent words (as a cloud, too, where a few words are asked for), the teacher's own categories, answers picked for students; and, only when the
//     teacher presses the button, an AI summary or grouping (Workers AI on the server);
//   - 統計の図, a tab beside 設問ごと: figures that the teacher makes from the answers (js/survey/figure-card.js), and
//     条件別の集計 for an experiment done as a survey, the trials grouped by condition, with means and SD
//     (js/survey/analysis-card.js). A button under each question leads there;
//   - what students may see (studentView), sent to the server while this page is open, at most every 3 s. When another device
//     of the teacher has sent something since, what was chosen there counts here too (adopt), and the device that was used
//     last goes on sending while it is awake: two open pages neither undo each other's choices nor answer each other for ever;
//   - a line per response for the response list, the CSV, and sample answers for the trial version.
// The teacher's choices (categories, picks, summaries, what to show) stay in this browser
// (localStorage "pc.survey.panel.<code>"), so a reload keeps them. The settings of the figures and of 条件別の集計 also go
// into the copy of the handout (js/kept.js), for the next time the same questions are handed out.
// The page may be open in another tab as well, and the teacher's other devices change the same (教員コード): what is stored by
// now is joined with what is new here before it is written (takeIn), and synced() shows what has come.
// Styles: css/survey.css (shared .sv-* parts) and css/survey-panel.css (.sv-panel …).

import { t, tIn, lang, plain } from "../i18n.js";
import { el, store, toast, saveBlob } from "../util.js";
import { api, DEMO, mySessions } from "../api.js";
import { isShared, keysOf, teacherStorage } from "../device.js";
import { join } from "../join.js";
import {
  questions, isQuestion, parseValue, scoreOf, checkAnswers, shownQuestions, waitsOf, openSection, partOf, isWhole, sendsLive, newId, OTHER_MARK,
} from "./form.js";
import { aggregate, studentView, studentSees, isTextual, PUB_MAX } from "./aggregate.js";
import { resultNode, answerText, fmtNum, growOn } from "./charts.js";
import { palette } from "../charts.js";
import { cloudSvg } from "./figure-chart.js";
import { addSurveyWords, addPageWords } from "./words.js";
import { among, counting, groupSame, groupSimilar, keywords, normText, wordKey, wordsOf } from "./text-tools.js";
import { PANEL_KEY as STORE, catsOf, choicesOf, fingerprint, inOrder, rowsOf, sortInto, stateOf, textsOf } from "./answers.js";
import { createAnalyses } from "./analysis-card.js";
import { earlierDefs } from "./analysis.js";
import { createFigures, tips } from "./figure-card.js";
import { earlierFigs, figForKeeping } from "./figure.js";
import { keyFrom } from "./rights.js";
import { offerResults } from "./results-agent.js";
import { keptAn, keepAn, keptFigs, keepFigs } from "../kept.js";
import { waitMark } from "../wait.js";
import ja from "./i18n/panel.ja.js";
import en from "./i18n/panel.en.js";

addSurveyWords();
addPageWords("svp.", ja, en);

const PUB_GAP = 3000;          // what students see is sent at most this often (the server takes one every 2 s)
const PUB_RETRY = 2500;        // after the server answered "too_fast"
const PUB_ERR_RETRY = 10000;   // after a network or server error
const PUB_OTHER = 12000;       // another device sends what students see: this page does it when that one has not for so long
const FIRST = 20;              // answers listed before "show all"
const PICKS = 30;              // picked answers students may see (studentView keeps 30)
const WORDS = 30;              // frequent words on this page
const WORDS_OUT = 20;          // frequent words students may see (only words used in 2 answers or more)
const CAT_MAX = 12;            // categories per question
const SIM = { high: 0.55, mid: 0.4, low: 0.28 };    // groupSimilar thresholds
const VIEWS = ["list", "same", "similar", "cats"];
// The server's AI route reads up to 300 answers, 500 characters each, 12,000 in all (server/src/index.js).
const AI_TEXTS = 300, AI_CHARS = 500, AI_TOTAL = 12000;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const pct = (k, n) => (n ? Math.round((100 * k) / n) : 0);
const pad = n => String(n).padStart(2, "0");
const utcDay = () => new Date().toISOString().slice(0, 10);   // the server counts AI requests per UTC day
const keep = list => list.filter(x => x != null && x !== false);

/** One answer as the server's AI route cleans it (cleanText in server/src/index.js), so both count alike. */
function aiLine(v) {
  const one = String(v).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, " ").replace(/ {2,}/g, " ").trim();
  return [...one].slice(0, AI_CHARS).join("").trim();
}

const clock = ms => new Intl.DateTimeFormat(lang() === "ja" ? "ja-JP" : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(ms));
const localTime = ms => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const stamp = () => {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
};

/** One CSV cell. Text that a spreadsheet would read as a formula (=, +, -, @) starts with an apostrophe. */
function cell(v) {
  let s = v == null ? "" : plain(String(v));
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Replace what a region shows, without getting in the teacher's way: while they type or choose inside it,
 * the new content waits until they leave the region; a focused button or checkbox gets the focus back
 * (matched by data-fk). `build` returns the new children (an array; empty places are skipped).
 */
function patch(box, build) {
  const a = document.activeElement;
  const inside = !!a && a !== document.body && box.contains(a);
  const typing = inside && (a.tagName === "TEXTAREA" || a.tagName === "SELECT"
    || (a.tagName === "INPUT" && !/^(checkbox|radio|button)$/.test(a.type)));
  if (typing) {
    box._later = build;
    if (!box._waiting) {
      box._waiting = true;
      const later = e => {
        if (e.relatedTarget && box.contains(e.relatedTarget)) return;
        box.removeEventListener("focusout", later);
        box._waiting = false;
        const b = box._later;
        box._later = null;
        if (b) setTimeout(() => patch(box, b), 0);
      };
      box.addEventListener("focusout", later);
    }
    return;
  }
  box._later = null;
  const fk = inside && a.dataset ? a.dataset.fk : "";
  box.replaceChildren(...keep([].concat(build())));
  if (fk) {
    const b = [...box.querySelectorAll("[data-fk]")].find(x => x.dataset.fk === fk);
    if (b) b.focus({ preventScroll: true });
  }
}

// ---------------------------------------------------------------- sample answers (trial version)

const SAMPLE = {
  ja: ["音が大きかった", "高い音が聞こえにくかった", "楽しかった", "よく分からなかった", "左右の違いがはっきり分かった",
    "イヤホンの音量が小さかった", "もう一度やってみたい", "周波数によって聞こえ方が違った", "思ったより難しかった",
    "音の大きさの違いが面白かった"],
  en: ["The sound was loud", "High tones were hard to hear", "It was fun", "I did not really understand it",
    "Left and right were clearly different", "The earphone volume was low", "I would like to try it again",
    "It sounded different at each frequency", "Harder than I expected", "The loudness differences were interesting"],
};
const rand = list => list[Math.floor(Math.random() * list.length)];
const chance = p => Math.random() < p;
const rint = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = rint(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function fitLength(s, v) {
  if (!v || v.kind !== "length") return s;
  let out = s;
  while (v.min != null && [...out].length < v.min) out += s;
  return v.max != null ? [...out].slice(0, v.max).join("") : out;
}

function randomAnswer(q, L) {
  const texts = SAMPLE[L] || SAMPLE.ja;
  const key = q.key && q.key.answer != null ? q.key.answer : null;
  switch (q.type) {
    case "short": {
      const v = q.valid || {};
      if (v.kind === "number") {
        const lo = v.min != null ? v.min : 0, hi = v.max != null ? v.max : 100;
        return v.int ? String(rint(Math.ceil(lo), Math.max(Math.ceil(lo), Math.floor(hi)))) : String(Math.round((lo + Math.random() * (hi - lo)) * 10) / 10);
      }
      if (Array.isArray(key) && chance(0.6)) return rand(key);
      return fitLength(rand(texts), v);
    }
    case "paragraph":
      return fitLength(Array.from({ length: rint(1, 2) }, () => rand(texts)).join(L === "en" ? ". " : "。"), q.valid);
    case "radio":
    case "dropdown":
      if (typeof key === "string" && chance(0.6)) return key;
      if (q.other && chance(0.15)) return OTHER_MARK + rand(texts);
      return rand(q.options).id;
    case "checkbox": {
      if (Array.isArray(key) && chance(0.5)) return [...key];
      const ids = q.options.map(o => o.id);
      const lo = q.min || 1, hi = Math.max(lo, Math.min(q.max || ids.length, ids.length));
      const pick = shuffle(ids).slice(0, rint(lo, hi));
      if (q.other && chance(0.15) && (!q.max || pick.length < q.max)) pick.push(OTHER_MARK + rand(texts));
      return pick;
    }
    case "scale":
      return q.lo + Math.round(((Math.random() + Math.random()) / 2) * (q.hi - q.lo));
    case "rating":
      return 1 + Math.round(((Math.random() + Math.random()) / 2) * (q.hi - 1));
    case "grid": {
      if (isObj(key) && chance(0.5)) return { ...key };
      const out = {}, cols = shuffle(q.cols.map(c => c.id));
      q.rows.forEach((r, i) => {
        if (!q.perCol) out[r.id] = rand(q.cols).id;
        else if (i < cols.length) out[r.id] = cols[i];
      });
      return out;
    }
    case "checkgrid": {
      if (isObj(key) && chance(0.5)) return JSON.parse(JSON.stringify(key));
      const out = {};
      for (const r of q.rows) out[r.id] = shuffle(q.cols.map(c => c.id)).slice(0, rint(1, Math.min(2, q.cols.length)));
      return out;
    }
    case "date": {
      let s = `${pad(rint(1, 12))}-${pad(rint(1, 28))}`;
      if (q.year) s = `${new Date().getFullYear()}-${s}`;
      if (q.time) s += `T${pad(rint(8, 18))}:${pad(rint(0, 59))}`;
      return s;
    }
    case "time":
      return q.duration ? `${rint(0, 2)}:${pad(rint(0, 59))}:${pad(rint(0, 59))}` : `${pad(rint(8, 20))}:${pad(rint(0, 59))}`;
    default:
      return undefined;
  }
}

/** Random answers that the server accepts (checkAnswers), as the stored string; null if none came out right. */
export function sampleValue(form, L = "ja") {
  for (let tries = 0; tries < 20; tries++) {
    const raw = {};
    for (const q of questions(form)) if (q.required || chance(0.85)) raw[q.id] = randomAnswer(q, L);
    const c = checkAnswers(form, raw);
    if (c.ok && c.value !== "{}") return c.value;
  }
  return null;
}

// ---------------------------------------------------------------- the panel

const loadState = sid => stateOf(store.get(STORE + sid, null));
/** The state in the text that is stored. */
const stateIn = text => { try { return stateOf(JSON.parse(text)); } catch { return stateOf(null); } };

/** Choices kept for sessions that are no longer in this browser's list go away. */
function dropOld() {
  try {
    const live = new Set(mySessions().map(s => s.sid)), all = teacherStorage();
    for (const k of keysOf(all)) if (k.startsWith(STORE) && !live.has(k.slice(STORE.length))) all.removeItem(k);
  } catch { /* storage blocked: nothing was kept */ }
}

const cleanOpened = o => {
  const out = {};
  if (isObj(o)) for (const [k, v] of Object.entries(o)) if (v) out[k] = 1;
  return out;
};

/**
 * The survey results inside `root` (an empty element of share.html).
 * ctx: { sid, key, config: () => the session config ({ title, lang }), open: () => are answers still accepted, errorText: e => message,
 *        others: () => may other devices of the teacher have this page open as well (教員コード) }
 * js/share.js calls server() with each results reply and refresh() when the responses change.
 */
export function createPanel(root, ctx) {
  const { sid } = ctx;
  let { key } = ctx;
  const P = {
    form: null, items: new Map(), agg: null, sig: "",
    all: [], rows: [],         // the responses, and those that are counted (集計に含める回答)
    opened: {}, openBusy: false, openAt: 0,
    hidden: false, built: false, dead: false, forgotten: false,
    st: loadState(sid),        // kept in this browser
    view: new Map(),           // this page only, per question: search, filter, "show all", AI messages
    cards: new Map(), waits: null, quiz: null, head: null, list: null, hiddenMsg: null,
    sizes: typeof ResizeObserver === "function" ? new ResizeObserver(l => requestAnimationFrame(() => { for (const e of l) if (e.target.repaint) e.target.repaint(true); })) : null,       // of the word clouds
    an: null, anUi: new Map(), // 条件別の集計: its cards, and what is open or typed in them (this page only)
    figs: null, figUi: new Map(), figBox: null,   // 統計の図: the same, and the tab they are in
    pages: [],                 // the survey's pages: { node, sec, n (questions), label }
    secPick: null,             // 表示するセクション (null for a survey of one page of questions)
    adopted: null,             // what another device has sent for students, until it is taken over: { now, was, newer }
    touched: new Map(),        // questions with choices that students do not have yet: id → how often they were changed
    aiOff: false,
    people: new Set(),         // responses opened in the response list
  };
  // Questions with choices made in this browser (the names of categories alone may have come from another device)
  const own = new Set(Object.keys(P.st.q).filter(id => isObj(P.st.q[id]) && isObj(P.st.q[id].show)));
  // view, json: what students have now, as far as this page knows; mine: what this page has sent last, in place of what (over);
  // other: when another device was seen sending (0: this one is the one used last)
  const pub = { timer: 0, due: 0, sending: false, inflight: null, again: false, lastTry: 0, view: null, json: null, mine: "", over: "", was: null, at: 0, other: 0, asking: false, msg: "" };
  let saveTimer = 0, anKept = "", figsKept = "";      // 条件別の集計 and 統計の図 as last put into the copy of this handout
  const asStored = () => { try { return teacherStorage().getItem(STORE + sid) || ""; } catch { return ""; } };
  let known = asStored();    // what is stored, as this page has read or written it last
  /** Has somebody else written it since? (Deleted there: what this page has stays) */
  const isNewer = () => { const is = asStored(); return !!is && is !== known; };
  let readyDone = false;

  dropOld();
  root.classList.add("sv-panel");

  const studentLang = () => (((ctx.config && ctx.config()) || {}).lang === "en" ? "en" : "ja");
  const hasKeys = () => !!(P.form && P.form.quiz && P.form.quiz.on && questions(P.form).some(q => q.key && q.key.answer != null));
  const maxScore = () => questions(P.form).reduce((a, q) => a + (q.key && q.key.answer != null ? (q.key.points == null ? 1 : q.key.points) : 0), 0);

  // ---- what this browser keeps

  function qs(id) {
    let s = P.st.q[id];
    if (!isObj(s)) s = P.st.q[id] = {};
    if (!VIEWS.includes(s.view)) s.view = "list";
    if (!SIM[s.sim]) s.sim = "mid";
    return choicesOf(s);
  }
  function vs(id) {
    let v = P.view.get(id);
    if (!v) P.view.set(id, (v = { q: "", word: "", cat: null, all: false, confirm: false, busy: "", msg: "", bad: false, open: new Set() }));
    return v;
  }
  /** What is stored by now, from another tab or another device, with what was changed here since. What only this page looks
   *  at (the tab, the section, how the answers of a question are listed) stays as it is. */
  function takeIn() {
    const next = join(stateIn(known), P.st, stateIn(asStored()));
    for (const k of ["tab", "page"]) if (k in P.st) next[k] = P.st[k]; else delete next[k];
    for (const [id, s] of Object.entries(next.q)) {
      const here = P.st.q[id];
      if (isObj(s) && isObj(here)) for (const k of ["view", "sim"]) if (k in here) s[k] = here[k];
    }
    P.st = JSON.parse(JSON.stringify(next));
  }
  const redraw = () => { if (P.form && P.built && !P.dead) { build(); refresh(null, true); } };
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (P.forgotten) return;
    const other = isNewer();
    if (other) takeIn();
    store.set(STORE + sid, P.st);
    known = asStored();
    const an = Array.isArray(P.st.an) ? JSON.stringify(P.st.an) : "";
    if (an && an !== anKept && keepAn(sid, P.st.an)) anKept = an;
    const figs = Array.isArray(P.st.figs) && P.form ? JSON.stringify(P.st.figs) : "";
    if (figs && figs !== figsKept && keepFigs(sid, P.st.figs.map(d => figForKeeping(P.form, d)))) figsKept = figs;
    if (other) redraw();
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  // A choice made just before the page is left, or loaded again, is kept as well
  const onLeave = () => { if (saveTimer) saveNow(); };
  addEventListener("pagehide", onLeave);
  addEventListener("pc:flush", onLeave);                 // (before a sync reads it: js/sync-page.js)

  // What students saw when this page opened. A browser without its own choices for a free-text question (another computer,
  // cleared storage) takes them over, so opening this page does not wipe them; one with choices does so when something was
  // sent from elsewhere since (state.pubAt: the last that was sent from here, or taken over).
  const ready = api.view(sid, 0).then(r => { if (r) heard(r, Number.isFinite(P.st.pubAt) && r.pub_at > P.st.pubAt); },
    () => { /* unknown: the first publish sends everything */ }).then(() => {
    readyDone = true;
    if (P.dead) return;
    if (P.form && adopt().length && P.built) { build(); refresh(null, true); }
    else drawPubLine();
  });

  /** What students have now, from the server. newer: sent from elsewhere since this browser made its choices. */
  function heard(r, newer) {
    const now = isObj(r.pub) ? r.pub : null;
    P.adopted = { now, was: P.adopted ? P.adopted.was : pub.view, newer: newer || !!(P.adopted && P.adopted.newer) };
    pub.view = now;
    pub.json = now && JSON.stringify(now);
    pub.was = !!now && (Object.keys(now.items || {}).length > 0 || !!now.keys);
    pub.at = r.pub_at || 0;
  }

  /** Free-text answers: what was chosen for students on another device is chosen here as well, except for a question whose choices
   *  here have not been sent yet. What those hold that stays on that device (answers put into categories by hand or by AI, words
   *  taken out) is kept as they saw it: the numbers (frozen), and the words that may be shown (only). → the questions that changed */
  function adopt() {
    const v = P.adopted, changed = [];
    if (!v || !P.form) return changed;
    P.adopted = null;
    const full = x => Array.isArray(x) && x.length > 0;
    for (const q of v.now ? questions(P.form) : []) {
      const it = (v.now.items || {})[q.id], was = v.was && (v.was.items || {})[q.id];
      if (!isTextual(q) || !isObj(it) || P.touched.has(q.id) || (own.has(q.id) && !v.newer)) continue;
      const s = qs(q.id), before = JSON.stringify(s);
      const has = { picks: full(it.picks), summary: typeof it.summary === "string" && !!it.summary, words: full(it.words), cats: full(it.cats) };
      // Not shown there: not here either, unless it was not shown before (then nobody has taken it away)
      for (const k of Object.keys(has)) if (has[k]) s.show[k] = true; else if (own.has(q.id) && (!v.was || (isObj(was) && was[k]))) s.show[k] = false;
      if (has.picks) s.picks = it.picks.map(String).slice(0, PICKS);
      if (has.summary) s.summary = it.summary;
      if (has.words) {
        const low = list => list.map(x => String((x && x.w) || "").toLowerCase()), now = low(it.words);
        if (s.only || !own.has(q.id) || !isObj(was) || !full(was.words) || low(was.words).some(x => !now.includes(x))) s.only = now;
      }
      if (has.cats) s.frozen = it.cats.map(c => ({ name: String((c && c.name) || ""), n: Math.max(0, Math.round(Number(c && c.n) || 0)) }));
      if (JSON.stringify(s) !== before) changed.push(q.id);
    }
    sentAt();
    return changed;
  }
  /** What this browser has chosen, and what students have, are the same now. */
  function sentAt() {
    for (const q of questions(P.form)) if (isTextual(q)) own.add(q.id);
    if (P.st.pubAt === pub.at) return;
    P.st.pubAt = pub.at;
    saveSoon();
  }

  /** The teacher does something on this page: what students see comes from here. */
  function inUse() { pub.other = 0; pub.mine = ""; }

  /** Something newer than what this page has sent is on the server: it is read, and that device goes on sending. */
  async function follow(at) {
    if (pub.asking) return;
    if (pub.inflight) await pub.inflight;                      // (it may have been this page)
    if (P.dead || pub.asking || at <= pub.at) return;
    pub.asking = true;
    try {
      const r = await api.view(sid, pub.at);
      if (P.dead || !(r.pub_at > pub.at)) return;
      heard(r, true);
      pub.other = isObj(r.pub) ? Date.now() : 0;
      for (const id of adopt()) { const c = P.cards.get(id); if (c && c.tools) c.tools.redraw(); }
      drawPubLine();
      clearTimeout(pub.timer);
      pub.timer = 0;
    } catch { /* the next reply asks again */ } finally {
      pub.asking = false;
      schedulePublish();
    }
  }

  // ---- data from js/share.js

  /** A results reply: the questions (first reply), what is opened, when students' results were last sent,
   *  and the responses so far (js/share.js keeps them; refresh() counts them). */
  function server({ form, opened, pubAt, items } = {}) {
    if (P.dead) return;
    if (items) P.items = items;
    let rebuild = false;
    if (isObj(form) && !P.form) {
      P.form = form;
      if (readyDone) adopt();
      rebuild = true;
    }
    // While the teacher is opening or closing something here, this page knows better than an older reply.
    if (isObj(opened) && !P.openBusy && Date.now() - P.openAt > 8000) {
      const next = cleanOpened(opened);
      if (JSON.stringify(next) !== JSON.stringify(P.opened)) {
        P.opened = next;
        if (!rebuild && P.built) { pub.other = Date.now(); drawStates(); }      // opened on another device: its choices come next
        schedulePublish();
      }
    }
    if (pubAt && pubAt > pub.at && readyDone) follow(pubAt);
    if (rebuild) { build(); refresh(null, true); }
  }

  function signature(items) {
    let n = 0, at = 0;
    const off = [];
    for (const i of items.values()) {
      n++;
      at += i.updated_at || 0;
      if (i.omit) off.push(i.device);
    }
    return `${n}:${at}:${off.join(",")}`;
  }

  /** The responses changed (or `force`): count again, redraw, and send students' results. */
  function refresh(items, force = false) {
    if (P.dead) return;
    if (items) P.items = items;
    if (!P.built) { build(); force = true; }
    if (!P.form) return;
    const sig = signature(P.items);
    if (!force && sig === P.sig) return;
    P.sig = sig;
    P.all = rowsOf(P.items.values());          // newest first: lists show the latest answers on top
    P.rows = P.st.whole ? P.all.filter(r => isWhole(r.answers)) : P.all;
    P.agg = aggregate(P.form, P.rows);
    drawHead();
    if (P.waits) P.waits.update();
    if (P.quiz) P.quiz.update();
    for (const c of P.cards.values()) c.update();
    if (P.an) P.an.update();
    if (P.figs) P.figs.update();
    applyTab();
    schedulePublish();
  }

  // ---- building the panel

  function build() {
    P.sig = "";
    P.cards = new Map();
    if (P.sizes) P.sizes.disconnect();
    if (P.an) P.an.destroy();
    if (P.figs) P.figs.destroy();
    P.an = P.figs = P.figBox = null;
    P.waits = null;
    P.quiz = null;
    if (!P.form) {
      root.replaceChildren(el("div", { class: "card" }, el("p", { class: "muted", text: t("svp.loading") })));
      P.built = false;
      return;
    }
    P.head = headCard();
    P.waits = waitsCard();
    P.quiz = hasKeys() ? quizCard() : null;
    P.hiddenMsg = el("div", { class: "chart-hidden", text: t("share.hiddenMsg") });
    P.list = el("div", { class: "sv-qs" });
    // One block per page: the first page, then each section with its heading.
    P.pages = [];
    const newPage = (sec, label) => {
      const node = el("div", { class: "sv-page" });
      if (sec) node.append(el("h3", { class: "sv-sec ugc", text: sec.title || t("sv.type.section") }));
      const pg = { node, sec: !!sec, n: 0, label, cards: [] };
      P.pages.push(pg);
      return pg;
    };
    let page = newPage(null, firstPageLabel());
    let no = 0;
    const shared = {
      form: P.form, state: P.st, save: saveSoon, rows: () => P.rows, saveCsv: saveLines, open: () => setTab("figs"),
      about: () => ({ title: ((ctx.config && ctx.config()) || {}).title || "", survey: P.form.title || "", day: stamp().slice(0, 8) }),
    };
    // Right answers that are given in one place hold in all: here, in the figures and in 条件別に集計 (js/survey/rights.js)
    let inAn = false;
    P.an = createAnalyses({
      ...shared, ui: P.anUi, earlier: () => earlierDefs(P.form, sid, keptAn()),
      save: () => { saveSoon(); inAn = true; try { if (P.figs) P.figs.others(); } finally { inAn = false; } },
      known: id => (P.figs ? P.figs.right(id) : []), said: id => ((P.figs && P.figs.notes().get(id)) || {}).text || "",
    });
    const analyses = el("div", { class: "sv-an-all" });
    P.figs = createFigures({
      ...shared, ui: P.figUi, anyone: () => P.all.length > 0, earlier: () => earlierFigs(P.form, sid, keptFigs()), others: analyses, counted: drawTabs,
      righted: () => { for (const c of P.cards.values()) if (c.righted) c.righted(); if (P.an && !inAn) P.an.again(); },
      cats: id => { const c = P.cards.get(id); return c && c.tools ? c.tools.sorted() : null; }, hide: id => qs(id).hide, sample: () => sampleValue(P.form, studentLang()),
      offers: () => questions(P.form).map(q => P.an.button(q, "an-offer-")).filter(Boolean),
      ai: {
        lang: studentLang, left: aiLeft,
        ask: async memo => { const r = await api.stimuli(sid, key, memo, studentLang()); keepLeft(r); return r; },
        error: e => ({ text: e && e.code === "no_ai" ? t("svf.c.tell.noAi") : aiError(e), off: !!e && e.code === "no_ai" }),
      },
    });
    P.figBox = P.figs.node;
    for (const it of P.form.items) {
      if (it.type === "section") {
        page = newPage(it, String(it.title || "").trim() || t("svp.sec.untitled", { n: P.pages.length + 1 }));
        continue;
      }
      if (!isQuestion(it)) continue;
      const c = questionCard(it, ++no);
      P.cards.set(it.id, c);
      page.node.append(c.node);
      analyses.append(P.an.slot(it.id));
      page.cards.push(c);
      page.n++;
    }
    for (const pg of P.pages) inTwos(pg.cards);
    P.list.append(...P.pages.map(pg => pg.node));
    P.secPick = pagePicker();
    if (P.secPick) P.head.picks.prepend(P.secPick.node);
    root.replaceChildren(...keep([P.waits && P.waits.node, P.head.node, P.quiz && P.quiz.node, P.hiddenMsg, P.list, P.figBox]));
    drawTabs();
    applyHidden();
    applyPage();
    P.built = true;
  }

  // ---- 設問ごと | 統計の図

  const tabNow = () => (P.st.tab === "figs" ? "figs" : "each");
  function setTab(tab) {
    if (tab === "figs") P.st.tab = tab; else delete P.st.tab;
    saveSoon();
    applyTab();
  }
  function drawTabs() {
    const h = P.head;
    if (!h) return;
    const n = P.figs ? P.figs.count() + (Array.isArray(P.st.an) ? P.st.an.length : 0) : 0;
    for (const b of h.tabs) b.setAttribute("aria-pressed", String(b.dataset.tab === tabNow()));
    h.tabs[0].parentElement.style.setProperty("--i", String(h.tabs.findIndex(b => b.dataset.tab === tabNow())));
    h.figN.textContent = n ? String(n) : "";
  }
  /** Show what belongs to the tab: the questions one by one with what students see of them, or the figures. */
  function applyTab() {
    const h = P.head, figs = tabNow() === "figs";
    if (!h || !P.figs) return;
    drawTabs();
    P.list.hidden = figs || P.hidden;
    P.figBox.hidden = !figs || P.hidden;
    if (P.quiz) P.quiz.node.hidden = figs;
    if (P.secPick) P.secPick.node.hidden = figs;
    h.pub.hidden = figs;
    h.empty.hidden = !!(P.agg && P.agg.n) || (figs && !P.all.length);          // the figures say themselves what they show then
    if (P.sig) P.figs.show(figs && !P.hidden);
  }

  /** Where there is room, the cards stand in twos: one that needs the width, or has none beside it, takes the whole line. */
  function inTwos(cards) {
    let half = null;                                         // a card on the left, waiting for the one beside it
    for (const c of cards) {
      const wide = isTextual(c.q) || (Array.isArray(c.q.cols) && c.q.cols.length > 4);
      c.node.classList.toggle("wide", wide);
      if (!wide) half = half ? null : c;
      else if (half) { half.node.classList.add("wide"); half = null; }
    }
    if (half) half.node.classList.add("wide");
  }

  /** The first page's name in 表示するセクション: its first heading (a title block), else 最初のページ. */
  function firstPageLabel() {
    for (const it of P.form.items) {
      if (it.type === "section") break;
      if (it.type === "text" && String(it.title || "").trim()) return String(it.title).trim();
    }
    return t("svp.sec.first");
  }

  /** 表示するセクション: すべて, or one page of questions (pages without questions are not offered). */
  function pagePicker() {
    const offered = P.pages.map((pg, k) => ({ pg, k })).filter(x => x.pg.n > 0);
    if (offered.length < 2) return null;
    const btn = (value, text, title = "") => el("button", { type: "button", "data-page": value, title: title || null, onclick: () => setPage(value) }, text);
    const buttons = [
      btn("all", t("svp.sec.all")),
      ...offered.map(({ pg, k }, i) => btn(String(k), t("svp.sec.item", { n: i + 1, title: pg.label }), pg.label)),
    ];
    const note = el("p", { class: "hint sv-secnote", "aria-live": "polite" });
    const node = el("div", { class: "sv-secpick", "data-testid": "results-sections" },
      el("span", { id: "svSecL", class: "sv-seclabel" }, t("svp.sec.label")),
      el("div", { class: "seg sv-secseg", role: "group", "aria-labelledby": "svSecL" }, buttons),
      note);
    return { node, buttons, note, offered: offered.map(x => String(x.k)) };
  }

  function setPage(value) {
    P.st.page = value;
    saveSoon();
    applyPage();
  }

  /** Show every page, or only the one chosen (kept in this browser, so a reload shows the same). */
  function applyPage() {
    const sp = P.secPick;
    const sel = sp && sp.offered.includes(String(P.st.page)) ? String(P.st.page) : "all";
    P.pages.forEach((pg, k) => {
      // A first page without questions has nothing to show; a section without them still shows its heading.
      pg.node.hidden = sel === "all" ? (!pg.n && !pg.sec) : String(k) !== sel;
    });
    if (!sp) return;
    for (const b of sp.buttons) b.setAttribute("aria-pressed", String(b.dataset.page === sel));
    sp.note.hidden = sel === "all";
    sp.note.textContent = sel === "all" ? "" : t("svp.sec.only", { n: sp.offered.length - 1 });
  }

  /** 待機画面: each section that students wait for, how many are there now, and the button that opens it. */
  function waitsCard() {
    const waits = waitsOf(P.form);
    if (!waits.length) return null;
    const rows = el("ol", { class: "pack-rows pack-steps-live" });
    const node = el("section", { class: "card sv-waits", "aria-labelledby": "svWaitsH", "data-testid": "survey-waits" },
      el("h2", { class: "h-sm", id: "svWaitsH", text: t("svp.wait.head") }),
      el("p", { class: "hint", text: t("svp.wait.note") }),
      rows);
    const row = (w, next) => {
      const on = !!P.opened[w.id], n = w.page + 1, here = P.all.filter(r => partOf(r.answers) === w.id).length;
      return el("li", { class: "pack-wait" + (on ? " open" : ""), "data-testid": `survey-wait-${n}` },
        waitMark(),
        el("span", { class: "stack tight pack-row-text" },
          el("span", { class: "row tight-row" },
            el("b", { class: "ugc", text: w.title ? t("svp.wait.named", { n, title: w.title }) : t("svp.wait.before", { n }) }),
            el("span", { class: "chip " + (on ? "ok" : "mute"), text: t(on ? "pack.wait.isOpen" : "pack.wait.isClosed") })),
          on ? null : el("span", { class: "sv-wait-n num", "data-testid": `survey-wait-count-${n}`, text: t("svp.wait.count", { n: here }) })),
        el("button", { class: "btn" + (on ? " soft" : w === next ? " primary" : ""), type: "button", disabled: P.openBusy, "data-fk": "w:" + w.id,
          "data-testid": `survey-wait-open-${n}`, "aria-label": on ? plain(t("svp.wait.closeOf", { n })) : null, onclick: () => openWait(w, !on) },
        t(on ? "pack.wait.close" : "svp.wait.open", { n })));
    };
    function update() {
      patch(rows, () => { const next = waits.find(w => !P.opened[w.id]); return waits.map(w => row(w, next)); });
    }
    return { node, update };
  }

  /** Above the results: which of them are shown and counted, and what students see of them. */
  function headCard() {
    const hideBtn = el("button", { class: "btn", type: "button", onclick: () => { P.hidden = !P.hidden; applyHidden(); } });
    const line = el("p", { class: "sv-publine" });
    const note = el("p", { class: "hint", text: t("svp.pubNote") });
    const empty = el("p", { class: "muted" });
    const counted = countedPicker(), picks = el("div", { class: "sv-picks" }, counted.node), pub1 = el("div", { class: "sv-pubrow" }, line, note);
    const figN = el("span", { class: "n" }), tab = (key, ...kids) => el("button", { type: "button", "data-tab": key, "data-testid": "tab-" + key, onclick: () => setTab(key) }, ...kids);
    const tabs = [tab("each", t("svp.byQuestion")), tab("figs", t("svf.tab"), figN)];
    const tabBox = el("div", { class: "sv-tabs", role: "group", "aria-labelledby": "svHeadH" }, tabs);
    const node = el("section", { class: "sv-head", "aria-labelledby": "svHeadH" },
      el("h2", { class: "sr-only", id: "svHeadH", text: t("svp.results") }),
      el("div", { class: "row between" }, tabBox, el("div", { class: "row" }, hideBtn)),
      picks, pub1, empty);
    return { node, hideBtn, line, note, empty, counted, picks, pub: pub1, tabs, figN };
  }

  /** 集計に含める回答: all of them, or only the whole ones. Offered while some students are still answering. */
  function countedPicker() {
    const buttons = [[false, "svp.counted.all"], [true, "svp.counted.whole"]].map(([whole, word]) => el("button", {
      type: "button", "data-whole": String(whole), text: t(word),
      onclick: () => {
        if (whole) P.st.whole = 1; else delete P.st.whole;
        saveSoon();
        inUse();
        refresh(null, true);
      },
    }));
    const note = el("p", { class: "hint sv-secnote", "aria-live": "polite" });
    const node = el("div", { class: "sv-secpick", "data-testid": "results-counted" },
      el("span", { id: "svWholeL", class: "sv-seclabel" }, t("svp.counted.label")),
      el("div", { class: "seg sv-secseg", role: "group", "aria-labelledby": "svWholeL" }, buttons),
      note);
    return { node, buttons, note };
  }

  function drawHead() {
    const h = P.head;
    if (!h) return;
    const n = P.agg ? P.agg.n : 0, only = !!P.st.whole, left = P.all.filter(r => !isWhole(r.answers)).length;
    h.empty.textContent = t(only && left ? "svp.emptyWhole" : "svp.empty");
    h.counted.node.hidden = !left && !only;
    for (const b of h.counted.buttons) b.setAttribute("aria-pressed", String(b.dataset.whole === String(only)));
    h.counted.note.hidden = !only || !left;
    h.counted.note.textContent = only && left ? t("svp.counted.note", { n: left }) : "";
    drawPubLine();
  }

  function applyHidden() {
    const h = P.head;
    if (!h) return;
    h.hideBtn.textContent = P.hidden ? t("share.showChart") : t("share.hideChart");
    h.hideBtn.setAttribute("aria-pressed", String(P.hidden));
    P.hiddenMsg.hidden = !P.hidden;
    if (P.quiz) P.quiz.body.hidden = P.hidden;
    applyTab();
  }

  function drawPubLine() {
    const h = P.head;
    if (!h || P.dead) return;
    const visible = visibleNow();
    const quiet = !visible && !pub.was && !pub.msg;
    let text;
    if (pub.msg === "large") text = t("svp.pubLarge");
    else if (pub.msg === "err") text = t("svp.pubErr");
    else if (quiet) text = t("svp.pubNone");
    else text = pub.at ? t("svp.pubAt", { time: clock(pub.at) }) : t("svp.pubNever");
    h.line.textContent = text;
    h.line.className = "sv-publine " + (pub.msg ? "err-text" : "hint");
    h.note.hidden = quiet || !!pub.msg;
  }

  function quizCard() {
    const onSubmit = P.form.quiz.show === "submit";
    const chip = el("span");
    const btn = onSubmit ? null : el("button", { class: "btn", type: "button", onclick: () => setOpened("keys", !P.opened.keys) });
    const body = el("div", { class: "stack tight" });
    const node = el("section", { class: "card sv-q sv-quiz" },
      el("div", { class: "sv-q-head" },
        el("h3", { class: "sv-q-title", text: t("svp.quiz.head") }),
        onSubmit ? null : el("div", { class: "sv-q-vis" }, chip, btn)),
      onSubmit ? el("p", { class: "hint", text: t("svp.quiz.onSubmit") }) : null,
      body);
    function states() {
      if (onSubmit) return;
      const on = !!P.opened.keys;
      chip.className = "chip " + (on ? "ok" : "mute");
      chip.textContent = on ? t("svp.quiz.on") : t("svp.quiz.off");
      btn.textContent = on ? t("svp.quiz.close") : t("svp.quiz.open");
      btn.disabled = P.openBusy;
    }
    function update() {
      states();
      const sc = P.agg && P.agg.score;
      if (!sc) { body.replaceChildren(el("p", { class: "muted", text: t("sv.res.none") })); return; }
      const values = [];
      for (const [k, c] of Object.entries(sc.dist)) for (let i = 0; i < c; i++) values.push(Number(k));
      values.sort((a, b) => a - b);
      const r = { n: values.length, values, mean: sc.mean, median: sc.median, sd: sc.sd, min: values[0], max: values[values.length - 1] };
      const dist = resultNode({ type: "short", valid: { kind: "number" } }, r, { t });
      growOn(body, dist);
      body.replaceChildren(
        el("p", { class: "lead", text: t("sv.res.scoreMean", { v: fmtNum(sc.mean), max: sc.max }) }),
        el("h4", { class: "sv-sub", text: t("svp.quiz.dist") }), dist);
    }
    return { node, body, update, states };
  }

  function questionCard(q, no) {
    const textual = isTextual(q);
    const choice = q.type === "radio" || q.type === "dropdown" || q.type === "checkbox";
    const visBox = el("div", { class: "sv-q-vis" });
    const right = el("p", { class: "sv-q-right", hidden: true });
    const body = el("div", { class: "sv-q-body" });
    const accepted = q.type === "short" && q.key && Array.isArray(q.key.answer) && q.key.answer.length
      ? el("p", { class: "hint ugc", text: t("sv.quiz.answer", { a: q.key.answer.join(" / ") }) }) : null;
    const node = el("section", { class: "card sv-q", "aria-labelledby": "svq-" + q.id },
      el("div", { class: "sv-q-head" },
        el("div", { class: "stack tight sv-q-names" },
          el("p", { class: "sv-q-meta" },
            el("span", { class: "sv-qno", text: t("svp.qno", { n: no }) }),
            el("span", { class: "tag", text: t("sv.type." + q.type) }),
            q.key && q.key.answer != null ? el("span", { class: "tag", text: t("sv.quiz.points", { n: q.key.points == null ? 1 : q.key.points }) }) : null),
          el("h3", { class: "sv-q-title ugc", id: "svq-" + q.id, text: q.title || t("svp.untitled") }),
          accepted),
        visBox),
      right,
      body);

    let tools = null, result = null, otherBox = null, otherHead = null;
    if (textual) {
      tools = textTools(q, false);
      body.append(tools.node);
    } else {
      result = el("div", { class: "sv-q-result" });
      body.append(result);
      if (choice && q.other) {
        tools = textTools(q, true);
        otherHead = el("summary");
        otherBox = el("details", { class: "sv-tt-other", hidden: true }, otherHead, tools.node);
        body.append(otherBox);
      }
    }
    const rights = (q.type === "grid" || q.type === "checkgrid") && !(q.key && q.key.answer != null) ? rightTools(q, no, () => { if (P.agg) update(); }) : null;
    body.append(el("div", { class: "row sv-q-makes" }, ...keep([P.figs.button(q.id, plain(t("svp.qno", { n: no }))), P.an.button(q), ...(rights ? rights.nodes : [])])));

    function drawVis() {
      const kids = [el("span", { class: "sv-vis " + q.vis, text: t("sv.visShort." + q.vis) })];
      if (q.vis === "after") {
        const on = !!P.opened[q.id];
        kids.push(el("span", { class: "chip " + (on ? "ok" : "mute"), text: on ? t("svp.isOpen") : t("svp.notOpen") }),
          el("button", { class: "btn pill", type: "button", disabled: P.openBusy, "data-fk": "open",
            text: on ? t("svp.close") : t("svp.open"), onclick: () => setOpened(q.id, !on) }));
      }
      patch(visBox, () => kids);
      if (tools) tools.drawShow();
    }

    function update() {
      drawVis();
      const r = P.agg.per[q.id];
      if (r && r.right != null && r.n) {
        right.hidden = false;
        right.textContent = t("sv.res.rightRate", { n: r.right, p: pct(r.right, r.n) });
      } else right.hidden = true;
      if (result) {
        const n = resultNode(q, r, { t, key: rights ? rights.key() : q.key, teacher: true });
        // The "Other" texts are listed by the text tools below, with search and grouping.
        if (tools) { const o = n.querySelector(".sv-others"); if (o) o.remove(); }
        growOn(result, n);
        result.replaceChildren(n);
      }
      if (tools) {
        const list = textsOf(q, P.rows, !textual);
        if (otherBox) {
          otherBox.hidden = !list.length;
          otherHead.textContent = t("svp.otherHead", { n: list.length });
        }
        tools.update(list);
      }
    }

    return { q, node, tools, update, drawVis, righted: rights ? () => { rights.draw(); if (P.agg) update(); } : null };
  }

  /**
   * The right answers of the rows of a grid (1番, 2番 …), for its card: a button to give them, and one that shows them in the
   * table, with how many were right. They are never there by themselves: this page may be on the projector while the class is
   * still answering, or the right answers may be known from the year before.
   */
  function rightTools(q, no, again) {
    const known = id => P.figs.right(id), some = () => q.rows.some(r => known(`${q.id}.${r.id}`).length), name = { q: plain(t("svp.qno", { n: no })) };
    const tell = el("button", { type: "button", class: "btn pill", "data-testid": "res-right-" + q.id, onclick: () => P.figs.tell(q.id, { stay: true, applied: () => { qs(q.id).right = true; saveSoon(); } }) });
    const show = el("button", { type: "button", class: "btn pill", "data-testid": "res-rate-" + q.id, onclick: () => { const s = qs(q.id); if (s.right) delete s.right; else s.right = true; saveSoon(); draw(); again(); } });
    function draw() {
      const on = qs(q.id).right === true, has = some(), what = q.type === "grid" ? "rate" : "right";
      tell.textContent = t(has ? "svf.c.right.edit" : "svf.c.right.add");
      tell.setAttribute("aria-label", plain(t(has ? "svf.c.right.editOf" : "svf.c.right.addOf", name)));
      show.hidden = !has;
      show.textContent = t(`svp.${what}.${on ? "hide" : "show"}`);
    }
    draw();
    return { nodes: [show, tell], draw, key: () => (qs(q.id).right === true ? keyFrom(q, known) : null) };
  }

  // ---- the text tools of one question

  function textTools(q, other) {
    const v = vs(q.id);
    const s = () => qs(q.id);
    const canShow = !other && q.vis !== "teacher";
    let list = [];          // [{ dev, at, text }], newest first
    let memo = {};          // worked out once per change of the answers
    let catsUi = null;      // the category editor, while it is on screen

    const node = el("div", { class: "sv-tt" });
    const seg = el("div", { class: "seg sv-tt-seg", role: "group", "aria-label": plain(t("svp.tt.view")) });
    const search = el("input", {
      type: "search", class: "sv-tt-search", placeholder: plain(t("svp.tt.search")), "aria-label": plain(t("svp.tt.search")),
      oninput: () => { v.q = search.value; v.all = false; drawView(); },
    });
    search.value = v.q;
    // A few words are asked for (何の音？): 「じかん」 counts as it stands, and the words are first of all a cloud
    const brief = other || q.type === "short", how = counting(brief);
    const cloud = brief && !other ? tips(el("div", { class: "sv-tt-cloud", role: "img", "data-testid": "res-cloud-" + q.id, onclick: e => { const g = e.target.closest("[data-word]"); if (g) filterWord(g.dataset.word); } })) : null;
    if (cloud) {
      cloud.repaint = drawCloud;
      if (P.sizes) P.sizes.observe(cloud);
    }
    const wordsBox = el("div", { class: "sv-tt-words" });
    const viewBox = el("div", { class: "sv-tt-view" });
    const sumArea = el("textarea", {
      class: "sv-tt-summary", rows: 4, maxlength: 2000, placeholder: plain(t("svp.tt.summaryPh")), "aria-label": plain(t("svp.tt.summary")),
      oninput: () => { const st = s(); st.summary = sumArea.value; touched(); drawShow(); if (st.show.summary) schedulePublish(); },
    });
    sumArea.value = s().summary;
    const aiSum = el("button", { class: "btn pill", type: "button", onclick: () => runAi("summary") });
    const aiMsg = el("p", { class: "hint sv-ai-msg", role: "status" });
    const aiNote = el("p", { class: "hint sv-ai-note" });
    const showBox = canShow ? el("fieldset", { class: "sv-show" }) : null;

    node.append(...keep([
      cloud,
      el("div", { class: "sv-tt-top" }, seg, search),
      wordsBox,
      viewBox,
      el("div", { class: "sv-tt-sum" },
        el("div", { class: "row between" }, el("h4", { class: "sv-sub", text: t("svp.tt.summary") }), aiSum),
        sumArea),
      el("div", { class: "sv-ai" }, aiMsg, aiNote),
      showBox,
    ]));

    const touched = () => {
      P.touched.set(q.id, (P.touched.get(q.id) || 0) + 1);
      inUse();
      saveSoon();
      memo.cats = null;
      if (P.figs) P.figs.update();                           // the figures show the categories and leave out the hidden words
    };

    // worked out from the answers
    const texts = () => (memo.texts ||= list.map(a => a.text));
    const tokens = () => (memo.tokens ||= list.map(a => wordsOf(a.text, studentLang(), how)));
    const keyOf = w => wordKey(w, how);
    function words() {
      if (!memo.words) {
        const out = s().hide, off = among(out);
        memo.words = keywords(texts(), studentLang(), { top: WORDS + out.length, ...how }).filter(x => !off(x)).slice(0, WORDS);
      }
      return memo.words;
    }
    /** The category of each answer: { j: index in cats (−1 none), manual, auto }. */
    function cats() {
      if (!memo.cats) {
        memo.cats = sortInto(list, s());
      }
      return memo.cats;
    }
    function catCounts() {
      const counts = s().cats.map(() => 0);
      let none = 0;
      for (const c of cats()) if (c.j >= 0) counts[c.j]++; else none++;
      return { counts, none };
    }
    /** Students see the numbers of another device: some answers were put into categories by hand (or by AI) there, not here. */
    function elsewhere() {
      const st = s(), L = studentLang();
      if (!Array.isArray(st.frozen) || !st.frozen.length) return false;
      if (!st.cats.length || !list.length) return true;
      const { counts, none } = catCounts(), here = new Map([[plain(tIn(L, "svp.tt.catNone")), none]]);
      st.cats.forEach((c, j) => here.set(c.name.trim() || plain(tIn(L, "svp.tt.unnamed")), counts[j]));
      return st.frozen.some(c => !(here.get(c.name) >= c.n));
    }
    const catLabel = c => (c && c.name.trim()) || plain(t("svp.tt.unnamed"));
    /** The categories for 統計の図 and the CSV: { list: [{ id, name }], of(row) → an id, or null, name(device) → as in the list
     *  ("" for an answer that is not counted) }; null when there are none. */
    function sorted() {
      const st = s(), c = st.cats.length ? catsOf(list, st, cats()) : null;
      return c && { ...c, name: dev => { const j = c.at(dev); return j == null ? "" : catName(j < 0 ? "none" : st.cats[j].id); } };
    }
    const catName = id => (id === "none" ? plain(t("svp.tt.catNone")) : catLabel(s().cats.find(c => c.id === id)));
    function currentPicks() {
      const now = new Set(list.map(a => a.text));
      return s().picks.filter(p => now.has(p));
    }

    // switching views
    function drawSeg() {
      const st = s();
      seg.replaceChildren(...VIEWS.map(k => el("button", {
        type: "button", "aria-pressed": String(st.view === k), text: t("svp.tt." + k), onclick: () => setView(k),
      })));
      search.hidden = st.view !== "list";
    }
    function setView(k) {
      s().view = k;
      v.confirm = false;
      v.all = false;
      saveSoon();
      drawSeg();
      drawView(true);
    }
    function drawView(now = false) {
      const st = s();
      if (st.view === "cats") {
        if (now || !catsUi) drawCats();
        else updateCats();
        return;
      }
      catsUi = null;
      if (now) viewBox.replaceChildren(...keep([].concat(viewNodes())));
      else patch(viewBox, viewNodes);
    }
    const viewNodes = () => (s().view === "same" ? sameView() : s().view === "similar" ? similarView() : listView());

    // frequent words
    /** The cloud, as wide as its place (resized: only if that is another width now); the word that the list below is limited to
     *  is marked. The list of words under it says the same with numbers. */
    function drawCloud(resized = false) {
      if (!cloud || P.dead) return;
      const ws = words(), width = Math.min(cloud.clientWidth || cloud.drawn || 640, 760);
      if (resized && Math.abs(width - cloud.drawn) < 3) return;
      cloud.hidden = !ws.length;
      cloud.drawn = width;
      cloud.setAttribute("aria-label", plain(t("svp.tt.cloud")));
      cloud.innerHTML = cloudSvg(ws, { width, pal: palette(), tip: x => `${plain(t("svf.n", { n: x.n }))}\n${x.w}` });
      for (const g of cloud.querySelectorAll("[data-word]")) g.classList.toggle("on", !!v.word && g.dataset.word === keyOf(v.word));
    }
    function drawWords() {
      drawCloud();
      patch(wordsBox, () => {
        const st = s();
        const ws = words();
        const head = el("h4", { class: "sv-sub", text: t("svp.tt.words") });
        if (!ws.length) return [head, el("p", { class: "hint", text: t("svp.tt.noWords") })];
        const on = v.word && keyOf(v.word);
        const chips = el("div", { class: "sv-chips" }, ws.map(x => {
          const k = x.w.toLowerCase();
          const label = plain(t("svp.tt.hideWord", { w: x.w }));
          return el("span", { class: "sv-chip" + (on === x.k ? " on" : "") },
            el("button", { type: "button", class: "sv-chip-w", "aria-pressed": String(on === x.k), "data-fk": "w:" + k, onclick: () => filterWord(x.w) },
              el("span", { class: "ugc", text: x.w }), el("b", { class: "num", text: String(x.n) })),
            el("button", { type: "button", class: "sv-chip-x", "aria-label": label, title: label, "data-fk": "x:" + k, text: "×", onclick: () => hideWord(k) }));
        }));
        return [head, chips, st.hide.length
          ? el("button", { type: "button", class: "btn quiet sv-unhide", text: t("svp.tt.unhide", { n: st.hide.length }), onclick: unhide })
          : el("p", { class: "hint", text: t(brief ? "svp.tt.wordsBrief" : "svp.tt.wordsNote") })];
      });
    }
    function filterWord(w) {
      const x = words().find(y => y.k === keyOf(w));
      v.word = v.word && keyOf(v.word) === keyOf(w) ? "" : x ? x.w : w;
      v.cat = null;
      v.all = false;
      if (s().view !== "list") { s().view = "list"; saveSoon(); drawSeg(); }
      drawWords();
      drawView(true);
    }
    function hideWord(k) {
      const st = s();
      if (!st.hide.includes(k)) st.hide.push(k);
      st.only = null;
      if (v.word && keyOf(v.word) === keyOf(k)) v.word = "";
      touched();
      memo.words = null;
      drawWords();
      drawView();
      if (st.show.words) schedulePublish();
    }
    function unhide() {
      const st = s();
      st.hide = [];
      st.only = null;
      touched();
      memo.words = null;
      drawWords();
      if (st.show.words) schedulePublish();
    }
    function filterCat(id) {
      v.cat = id;
      v.word = "";
      v.all = false;
      s().view = "list";
      saveSoon();
      drawSeg();
      drawWords();
      drawView(true);
    }
    function clearFilter() {
      v.word = "";
      v.cat = null;
      v.q = "";
      v.all = false;
      search.value = "";
      drawWords();
      drawView(true);
    }
    function moreButton(n) {
      return el("button", {
        class: "btn quiet", type: "button", text: v.all ? t("svp.tt.less", { n: FIRST }) : t("svp.tt.all", { n }),
        onclick: () => { v.all = !v.all; drawView(); },
      });
    }

    // the answer list
    function filtered() {
      const qn = normText(v.q);
      const w = v.word && keyOf(v.word);
      const cs = v.cat != null ? cats() : null;
      const ids = s().cats.map(c => c.id);
      const out = [];
      list.forEach((a, i) => {
        if (qn && !normText(a.text).includes(qn)) return;
        if (w && !tokens()[i].includes(w)) return;
        if (cs && (v.cat === "none" ? cs[i].j !== -1 : cs[i].j < 0 || ids[cs[i].j] !== v.cat)) return;
        out.push(i);
      });
      return out;
    }
    function listView() {
      const kids = [];
      if (!list.length) return [el("p", { class: "muted", text: t("sv.res.none") })];
      const idx = filtered();
      const tags = [];
      if (v.word) tags.push(t("svp.tt.byWord", { w: v.word }));
      if (v.cat != null) tags.push(t("svp.tt.byCat", { c: catName(v.cat) }));
      if (tags.length || v.q) {
        kids.push(el("p", { class: "sv-tt-filter" },
          el("span", { text: t("svp.tt.found", { n: idx.length }) }),
          tags.map(x => el("span", { class: "tag", text: x })),
          el("button", { class: "btn quiet", type: "button", text: t("svp.tt.clear"), onclick: clearFilter })));
      }
      if (!idx.length) return [...kids, el("p", { class: "muted", text: t("svp.tt.noMatch") })];
      if (canShow) kids.push(el("p", { class: "hint", text: t("svp.tt.pickHint", { n: PICKS }) }));
      const shown = v.all ? idx : idx.slice(0, FIRST);
      kids.push(el("ul", { class: "sv-ans-list" }, shown.map(answerRow)));
      if (idx.length > FIRST) kids.push(moreButton(idx.length));
      return kids;
    }
    function answerRow(i) {
      const a = list[i];
      const st = s();
      const kids = [];
      if (canShow) {
        kids.push(el("input", {
          type: "checkbox", class: "sv-pick", checked: st.picks.includes(a.text), "aria-label": plain(t("svp.tt.pick")),
          title: plain(t("svp.tt.pick")), "data-fk": "p:" + a.dev, onchange: e => togglePick([a.text], e.target.checked, e.target),
        }));
      }
      kids.push(el("p", { class: "sv-ans-text ugc", text: a.text }));
      if (st.cats.length) kids.push(catSelect(i));
      return el("li", { class: "sv-ans" + (canShow ? " can-pick" : "") + (st.cats.length ? " has-cat" : "") }, kids);
    }
    function catSelect(i) {
      const st = s();
      const a = list[i], c = cats()[i];
      const auto = c.auto >= 0 ? catLabel(st.cats[c.auto]) : "";
      const sel = el("select", { class: "sv-cat-select", "aria-label": plain(t("svp.tt.catOf")), "data-fk": "c:" + a.dev, onchange: () => setCat(a, sel.value) },
        el("option", { value: "auto", text: plain(auto ? t("svp.tt.catAuto", { c: auto }) : t("svp.tt.catAutoNone")) }),
        st.cats.map(x => el("option", { value: x.id, text: catLabel(x) })),
        el("option", { value: "none", text: plain(t("svp.tt.catNone")) }));
      sel.value = c.manual ? (c.j < 0 ? "none" : st.cats[c.j].id) : "auto";
      return sel;
    }
    function setCat(a, value) {
      const st = s();
      if (value === "auto") delete st.man[a.dev];
      else st.man[a.dev] = [value === "none" ? "" : value, fingerprint(a.text)];
      st.frozen = null;
      touched();
      memo.cats = null;
      drawView();
      drawShow();
      if (st.show.cats) schedulePublish();
    }
    /** Pick (or drop) answers for students. `forms`: the texts of one answer or of a group. */
    function togglePick(forms, on, box) {
      const st = s();
      if (on) {
        if (forms.some(f => st.picks.includes(f))) return;
        if (st.picks.length >= PICKS) {
          if (box) box.checked = false;
          toast(t("svp.tt.pickMax", { n: PICKS }));
          return;
        }
        st.picks.push(forms[0]);
      } else st.picks = st.picks.filter(x => !forms.includes(x));
      touched();
      drawView();
      drawShow();
      if (st.show.picks) schedulePublish();
    }

    // the same and the similar answers
    function groupRow(text, n, idx, members) {
      const st = s();
      const forms = new Map();
      for (const i of idx) forms.set(list[i].text, (forms.get(list[i].text) || 0) + 1);
      const kids = [];
      if (canShow) {
        const texts = [text, ...[...forms.keys()].filter(f => f !== text)];
        kids.push(el("input", {
          type: "checkbox", class: "sv-pick", checked: texts.some(f => st.picks.includes(f)), "aria-label": plain(t("svp.tt.pick")),
          title: plain(t("svp.tt.pick")), "data-fk": "g:" + text, onchange: e => togglePick(texts, e.target.checked, e.target),
        }));
      }
      kids.push(el("b", { class: "sv-group-n num", text: t("svp.tt.n", { n }) }));
      if (members && forms.size > 1) {
        const d = el("details", { class: "sv-group-more", ontoggle: () => { if (d.open) v.open.add(text); else v.open.delete(text); } },
          el("summary", { class: "ugc", text }),
          el("ul", { class: "sv-texts" }, [...forms].sort((a, b) => b[1] - a[1]).map(([f, k]) =>
            el("li", { class: "ugc", text: k > 1 ? f + plain(t("svp.tt.times", { n: k })) : f }))));
        if (v.open.has(text)) d.open = true;
        kids.push(d);
      } else kids.push(el("p", { class: "sv-ans-text ugc", text }));
      return el("li", { class: "sv-group" + (canShow ? " can-pick" : "") }, kids);
    }
    function sameView() {
      if (!list.length) return [el("p", { class: "muted", text: t("sv.res.none") })];
      const groups = (memo.same ||= groupSame(texts()));
      const shown = v.all ? groups : groups.slice(0, FIRST);
      return [
        el("p", { class: "hint", text: t("svp.tt.sameNote", { n: groups.length }) }),
        el("ul", { class: "sv-groups" }, shown.map(g => groupRow(g.text, g.n, g.idx, false))),
        groups.length > FIRST ? moreButton(groups.length) : null,
      ];
    }
    function similarView() {
      const st = s();
      const level = el("div", { class: "row sv-sim" },
        el("span", { class: "hint", text: t("svp.tt.simLevel") }),
        el("div", { class: "seg", role: "group", "aria-label": plain(t("svp.tt.simLevel")) },
          ["high", "mid", "low"].map(k => el("button", {
            type: "button", "aria-pressed": String(st.sim === k), "data-fk": "sim:" + k, text: t("svp.tt.sim." + k),
            onclick: () => { st.sim = k; saveSoon(); memo.similar = null; v.all = false; drawView(); },
          }))));
      if (!list.length) return [level, el("p", { class: "muted", text: t("sv.res.none") })];
      const groups = (memo.similar ||= groupSimilar(texts(), { threshold: SIM[st.sim] }));
      const shown = v.all ? groups : groups.slice(0, FIRST);
      return [
        level,
        el("p", { class: "hint", text: t("svp.tt.simNote") }),
        el("ul", { class: "sv-groups" }, shown.map(g => groupRow(g.rep, g.n, g.idx, true))),
        groups.length > FIRST ? moreButton(groups.length) : null,
      ];
    }

    // the teacher's categories
    function drawCats() {
      const st = s();
      const rows = new Map();
      const editor = el("div", { class: "sv-cats" });
      if (st.cats.length) {
        editor.append(el("div", { class: "sv-cat-row sv-cat-headrow", "aria-hidden": "true" },
          el("span", { text: t("svp.tt.catName") }), el("span", { text: t("svp.tt.catKw") }), el("span", { text: t("svp.tt.catCount") }), el("span")));
      }
      for (const c of st.cats) editor.append(catRow(c, rows));
      const noneBtn = el("button", { type: "button", class: "btn quiet sv-cat-n", onclick: () => filterCat("none") });
      const aiBtn = el("button", { class: "btn pill", type: "button", onclick: askGroups });
      const chart = el("div", { class: "sv-cat-chart" }), frozen = el("p", { class: "hint sv-frozen", text: t(st.cats.length ? "svp.tt.frozenNames" : "svp.tt.frozen") });
      const confirm = v.confirm
        ? el("div", { class: "confirm" },
          el("span", { text: t("svp.ai.replace") }),
          el("button", { class: "btn danger solid", type: "button", text: t("svp.ai.replaceYes"), onclick: () => { v.confirm = false; drawCats(); runAi("groups"); } }),
          el("button", { class: "btn", type: "button", text: t("share.cancel"), onclick: () => { v.confirm = false; drawCats(); } }))
        : null;
      viewBox.replaceChildren(...keep([
        el("p", { class: "hint", text: t("svp.tt.catNote") }),
        isShared() || (ctx.others && ctx.others()) ? el("p", { class: "hint", "data-testid": "cat-here", text: t(isShared() ? "svp.tt.catShared" : "svp.tt.catHere") }) : null,
        frozen,
        editor,
        st.cats.length ? el("p", { class: "sv-cat-none" }, el("span", { text: t("svp.tt.catNone") }), noneBtn) : null,
        el("div", { class: "row" },
          el("button", { class: "btn pill", type: "button", text: t("svp.tt.catAdd"), disabled: st.cats.length >= CAT_MAX, onclick: addCat }),
          aiBtn),
        confirm,
        chart,
      ]));
      catsUi = { rows, noneBtn, aiBtn, chart, frozen };
      updateCats();
    }
    function catRow(c, rows) {
      const name = el("input", {
        type: "text", class: "sv-cat-name", maxlength: 80, value: c.name, placeholder: plain(t("svp.tt.catNamePh")), "aria-label": plain(t("svp.tt.catName")),
        oninput: () => { c.name = name.value; afterCats(false); },
      });
      const kw = el("input", {
        type: "text", class: "sv-cat-kw", maxlength: 300, value: c.kw, placeholder: plain(t("svp.tt.catKwPh")), "aria-label": plain(t("svp.tt.catKw")),
        oninput: () => { c.kw = kw.value; afterCats(true); },
      });
      const n = el("button", { type: "button", class: "btn quiet sv-cat-n", onclick: () => filterCat(c.id) });
      rows.set(c.id, n);
      return el("div", { class: "sv-cat-row" }, name, kw, n,
        el("button", { type: "button", class: "btn quiet sv-cat-del", "aria-label": plain(t("svp.tt.catDel", { c: catLabel(c) })), text: t("svp.tt.del"), onclick: () => removeCat(c.id) }));
    }
    function afterCats(recount) {
      const st = s();
      st.frozen = null;    // categories made here replace the ones from another computer
      touched();
      if (recount) memo.cats = null;
      updateCats();
      drawShow();
      if (st.show.cats) schedulePublish();
    }
    function updateCats() {
      if (!catsUi) return;
      const st = s();
      const { counts, none } = catCounts();
      st.cats.forEach((c, j) => { const b = catsUi.rows.get(c.id); if (b) b.textContent = t("svp.tt.people", { n: counts[j] }); });
      catsUi.noneBtn.textContent = t("svp.tt.people", { n: none });
      catsUi.frozen.hidden = !elsewhere();
      drawAi();
      if (!st.cats.length || !list.length) { catsUi.chart.replaceChildren(); return; }
      const options = st.cats.map(c => ({ id: c.id, label: catLabel(c) }));
      const r = { n: list.length, counts: {}, otherN: 0 };
      st.cats.forEach((c, j) => { r.counts[c.id] = counts[j]; });
      if (none) { options.push({ id: "~none", label: plain(t("svp.tt.catNone")) }); r.counts["~none"] = none; }
      const chart = resultNode({ type: "radio", options }, r, { t });
      growOn(catsUi.chart, chart);
      catsUi.chart.replaceChildren(el("h4", { class: "sv-sub", text: t("svp.tt.catChart") }), chart);
    }
    /** Not a number: two devices with the same teacher code may each make one. */
    const newCatId = st => "c" + newId(new Set(st.cats.map(c => c.id.slice(1))));
    function addCat() {
      const st = s();
      if (st.cats.length >= CAT_MAX) { toast(t("svp.tt.catMax", { n: CAT_MAX })); return; }
      st.cats.push({ id: newCatId(st), name: "", kw: "" });
      afterCats(true);
      drawCats();
      const names = viewBox.querySelectorAll(".sv-cat-name");
      if (names.length) names[names.length - 1].focus();
    }
    function removeCat(id) {
      const st = s();
      st.cats = st.cats.filter(c => c.id !== id);
      for (const [d, m] of Object.entries(st.man)) if (Array.isArray(m) && m[0] === id) delete st.man[d];
      if (v.cat === id) v.cat = null;
      afterCats(true);
      drawCats();
    }

    // AI (only when the teacher presses a button)
    function aiTexts() {
      const out = [];
      let total = 0;
      for (const a of list) {
        const x = aiLine(a.text);
        if (!x) continue;
        if (out.length >= AI_TEXTS || total + x.length > AI_TOTAL) break;
        total += x.length;
        out.push({ dev: a.dev, text: a.text, sent: x });
      }
      return out;
    }
    function aiSay(text, bad = false) {
      v.msg = text;
      v.bad = bad;
      aiMsg.textContent = text;
      aiMsg.className = "sv-ai-msg " + (bad ? "err-text" : "hint");
      aiMsg.hidden = !text;
    }
    function drawAi() {
      // the summary as kept (an AI reply may have come in while the page was being redrawn)
      if (document.activeElement !== sumArea && sumArea.value !== s().summary) sumArea.value = s().summary;
      aiSum.disabled = !!v.busy || P.aiOff;
      aiSum.textContent = v.busy === "summary" ? t("svp.ai.busyShort") : t("svp.ai.summary");
      if (catsUi) {
        catsUi.aiBtn.disabled = !!v.busy || P.aiOff;
        catsUi.aiBtn.textContent = v.busy === "groups" ? t("svp.ai.busyShort") : s().cats.length ? t("svp.ai.regroup") : t("svp.ai.groups");
      }
      const left = aiLeft();
      const sendable = memo.ai ||= aiTexts().length;
      aiNote.textContent = [
        t("svp.ai.note"),
        left != null ? t("svp.ai.left", { n: left }) : "",
        list.length > sendable ? t("svp.ai.part", { n: sendable }) : "",
      ].filter(Boolean).join(t("share.sp"));
      if (P.aiOff && !v.busy) aiSay(t("svp.ai.noAi"));   // not something the teacher can fix: a quiet note
      else aiSay(v.msg, v.bad);
    }
    function askGroups() {
      if (s().cats.length && !v.confirm) { v.confirm = true; drawCats(); return; }
      v.confirm = false;
      runAi("groups");
    }
    async function runAi(task) {
      if (v.busy || P.dead) return;
      if (P.aiOff) { aiSay(t("svp.ai.noAi")); return; }
      const sent = aiTexts();
      if (!sent.length) { aiSay(t("svp.ai.noTexts"), true); return; }
      v.busy = task;
      aiSay(t("svp.ai.busy"));
      drawAllAi();
      try {
        const r = await api.summarize(sid, key, q.id, task, sent.map(x => x.sent), studentLang());
        if (P.dead) return;
        keepLeft(r);
        const st = s();
        if (task === "summary") {
          st.summary = String(r.summary || "").slice(0, 2000);
          sumArea.value = st.summary;
          touched();
          if (st.show.summary) schedulePublish();
          aiSay(t("svp.ai.summarized"));
        } else {
          aiSay(t("svp.ai.grouped", { n: applyGroups(r.groups, sent) }));
        }
        drawShow();
      } catch (e) {
        const off = !!e && e.code === "no_ai";
        if (off) P.aiOff = true;
        aiSay(aiError(e), !off);
      } finally {
        v.busy = "";
        if (!P.dead) {
          drawAllAi();
          // The language was switched meanwhile: this card was drawn again, so show the result on the new one.
          if (!node.isConnected) { const c = P.cards.get(q.id); if (c && c.tools) c.tools.redraw(); }
        }
      }
    }
    function applyGroups(groups, sent) {
      const st = s();
      st.cats = [];
      st.man = {};
      st.frozen = null;
      for (const g of Array.isArray(groups) ? groups : []) {
        const name = String((g && g.name) || "").trim().slice(0, 80);
        if (!name || st.cats.length >= CAT_MAX) continue;   // the answers the AI did not place stay without a category
        const c = { id: newCatId(st), name, kw: "" };
        st.cats.push(c);
        for (const i of Array.isArray(g.items) ? g.items : []) {
          const a = sent[i];
          if (a) st.man[a.dev] = [c.id, fingerprint(a.text)];
        }
      }
      touched();
      memo.cats = null;
      st.view = "cats";
      v.cat = null;
      drawSeg();
      drawCats();
      if (st.show.cats) schedulePublish();
      return st.cats.length;
    }

    // what students see (free-text questions that students may see)
    function drawShow() {
      if (!showBox) return;
      patch(showBox, () => {
        const st = s();
        const box = (k, label, note) => el("label", { class: "choice" },
          el("input", {
            type: "checkbox", checked: !!st.show[k], "data-fk": "s:" + k,
            onchange: e => { st.show[k] = e.target.checked; if (k === "words") st.only = null; touched(); schedulePublish(); drawShow(); },
          }),
          el("span", {}, label, note ? el("span", { class: "hint", text: " " + note }) : null));
        return [
          el("legend", { text: t("svp.show.head") }),
          box("cats", t("svp.show.cats"), elsewhere() ? t("svp.show.frozen") : st.cats.length ? "" : t("svp.show.noCats")),
          box("words", t("svp.show.words"), t("svp.show.wordsNote")),
          box("picks", t("svp.show.picks", { n: currentPicks().length })),
          box("summary", t("svp.show.summary"), st.summary.trim() ? "" : t("svp.show.noSummary")),
          el("p", { class: "hint", text: t("svp.show.note") }),
          q.vis === "after" && !P.opened[q.id] ? el("p", { class: "hint sv-wait", text: t("svp.show.wait") }) : null,
        ];
      });
    }

    /** What students may see of this question (studentView's `shown`), or null. */
    function shown() {
      if (!canShow) return null;
      const st = s(), sh = st.show, L = studentLang(), o = {};
      if (sh.picks) {
        const p = currentPicks();
        if (p.length) o.picks = p.slice(0, PICKS);
      }
      if (sh.cats) {
        if (elsewhere()) o.cats = st.frozen;
        else if (st.cats.length && list.length) {
          const { counts, none } = catCounts();
          o.cats = st.cats.map((c, j) => ({ name: c.name.trim() || plain(tIn(L, "svp.tt.unnamed")), n: counts[j] }));
          if (none) o.cats.push({ name: plain(tIn(L, "svp.tt.catNone")), n: none });
        }
      }
      if (sh.words) {
        const may = Array.isArray(st.only) ? among(st.only) : () => true, w = words().filter(x => x.n >= 2 && may(x)).slice(0, WORDS_OUT);
        if (w.length) o.words = w.map(x => ({ w: x.w, n: x.n }));
      }
      if (sh.summary && st.summary.trim()) o.summary = st.summary.trim();
      return Object.keys(o).length ? o : null;
    }

    function update(next) {
      list = next;
      memo = {};
      drawWords();
      drawView();
      drawShow();
      drawAi();
    }
    function redraw() {
      memo = {};
      drawSeg();
      drawWords();
      drawView(true);
      drawShow();
      drawAi();
    }

    drawSeg();
    return { node, other, update, redraw, drawCloud, drawShow, drawAi, shown, sorted };
  }

  /** Requests to the AI that are left today for this survey, as the server said last; null: not known. */
  function aiLeft() { const ai = P.st.ai; return isObj(ai) && ai.day === utcDay() && Number.isFinite(ai.left) ? ai.left : null; }
  function keepLeft(r) { if (Number.isFinite(r.left)) { P.st.ai = { day: utcDay(), left: r.left }; saveSoon(); } }
  function drawAllAi() {
    for (const c of P.cards.values()) if (c.tools) c.tools.drawAi();
  }

  function aiError(e) {
    switch (e && e.code) {
      case "no_ai": return t("svp.ai.noAi");
      case "ai_limit": return t(e.per === "day" ? "svp.ai.limitDay" : "svp.ai.limitSurvey");
      case "ai_quota": return t("svp.ai.quota");
      case "ai_failed": return t("svp.ai.failed");
      default: return ctx.errorText(e);
    }
  }

  // ---- opening results to students

  function drawStates() {
    if (P.waits) P.waits.update();
    for (const c of P.cards.values()) c.drawVis();
    if (P.quiz) P.quiz.states();
    drawPubLine();
  }

  /** Open or close a question ("keys": a quiz's answers and scores). */
  function setOpened(k, on) {
    return sendOpened(opened => {
      const next = { ...opened };
      if (on) next[k] = 1;
      else delete next[k];
      return next;
    }, t(k === "keys" ? (on ? "svp.quiz.opened" : "svp.quiz.closed") : (on ? "svp.opened" : "svp.closed")));
  }

  /** Let the students who wait before a section go on, or wait there again. */
  function openWait(w, on) {
    return sendOpened(opened => openSection(P.form, opened, w.id, on), t(on ? "svp.wait.opened" : "svp.wait.closed", { n: w.page + 1 }), on ? 5000 : 2600);
  }

  /** The opened list goes at once; the results follow. change: the list now → the new one. */
  async function sendOpened(change, done, ms) {
    if (P.openBusy || P.dead) return;
    P.openBusy = true;
    drawStates();
    if (pub.inflight) await pub.inflight;   // an earlier publish carries the old list: let it land first
    // Something else may have been opened on another device a moment ago
    if (ctx.others && ctx.others()) try { const r = await api.view(sid, pub.at); if (isObj(r.opened)) P.opened = cleanOpened(r.opened); } catch { /* as it was known here */ }
    const next = change(P.opened);
    try {
      const r = await api.publish(sid, key, { opened: next });
      P.opened = cleanOpened(isObj(r.opened) ? r.opened : next);
      P.openAt = Date.now();
      inUse();
      toast(done, ms);
    } catch (e) {
      toast(ctx.errorText(e));
    }
    P.openBusy = false;
    if (P.dead) return;
    drawStates();
    schedulePublish();
  }

  function visibleNow() {
    if (!P.form) return false;
    if (P.opened.keys && hasKeys()) return true;
    return questions(P.form).some(q => studentSees(q, P.opened));
  }

  function shownAll() {
    const out = {};
    for (const c of P.cards.values()) {
      if (!c.tools || c.tools.other) continue;
      const s = c.tools.shown();
      if (s) out[c.q.id] = s;
    }
    return out;
  }

  /** Send what students see soon: at most every 3 s; changes made while waiting go out together. */
  function schedulePublish() {
    if (P.dead || !P.form || !P.agg) return;
    if (pub.sending) { pub.again = true; return; }
    const due = Math.max(pub.lastTry + PUB_GAP, pub.other && pub.other + PUB_OTHER, Date.now());
    if (pub.timer && pub.due <= due) return;
    clearTimeout(pub.timer);
    pub.due = due;
    pub.timer = setTimeout(sendPublish, due - Date.now());
  }

  async function sendPublish() {
    pub.timer = 0;
    if (P.dead || !P.form || !P.agg) return;
    if (P.openBusy || pub.asking) return;            // sendOpened() and follow() ask again when they are done
    pub.sending = true;
    let retry = 0;
    pub.inflight = (async () => {
      await ready;
      if (P.dead) return;
      const visible = visibleNow();
      // Nothing for students now, and nothing of theirs to take back: no request at all.
      if (!visible && pub.was === false) { pub.msg = ""; return; }
      const view = studentView(P.form, P.agg, { opened: P.opened, shown: shownAll() }), sent = new Map(P.touched);
      const json = JSON.stringify(view);
      if (json === pub.json) { pub.msg = ""; return; }
      if (json === pub.mine && pub.json === pub.over) { pub.msg = ""; return; }      // it was sent in place of just that before, and another device has put it back
      if (json.length > PUB_MAX) { pub.msg = "large"; return; }
      pub.lastTry = Date.now();
      try {
        const r = await api.publish(sid, key, { pub: view, opened: P.opened });
        pub.over = pub.json;
        pub.mine = pub.json = json;
        pub.view = JSON.parse(json);
        pub.was = visible;
        pub.at = (r && r.pub_at) || Date.now();
        pub.other = 0;
        pub.msg = "";
        for (const [id, n] of sent) if (P.touched.get(id) === n && view.items[id]) P.touched.delete(id);
        sentAt();
      } catch (e) {
        if (e && e.code === "too_fast") retry = PUB_RETRY;
        else if (!(e && (e.code === "bad_key" || e.code === "not_found"))) { pub.msg = "err"; retry = PUB_ERR_RETRY; }
      }
    })();
    try { await pub.inflight; } catch { /* nothing more to do */ }
    pub.sending = false;
    pub.inflight = null;
    if (P.dead) return;
    drawPubLine();
    if (retry) pub.timer = setTimeout(sendPublish, retry);
    else if (pub.again) { pub.again = false; schedulePublish(); }
  }

  // ---- the response list, the CSV, sample answers

  /** One response in the list: how many questions were answered (and the score); opens to all the answers. */
  function person(item) {
    const d = el("details", { class: "v sv-person" });
    const a = parseValue(item.value);
    let label = "…";
    if (P.form && !a) label = t("svp.person.bad");
    else if (P.form) {
      const asked = shownQuestions(P.form, a);
      const parts = [t("svp.person.answered", { n: asked.filter(q => a[q.id] != null).length, total: asked.length })];
      if (inParts()) parts.push(stateText(a));
      if (hasKeys() && isWhole(a)) {
        const sc = scoreOf(P.form, a);
        if (sc) parts.push(t("svp.person.score", { got: sc.got, max: sc.max }));
      }
      label = parts.join(" · ");
    }
    d.append(el("summary", { text: label }));
    const fill = () => {
      if (d.dataset.filled || !P.form || !a) return;
      d.dataset.filled = "1";
      const dl = el("dl", { class: "sv-answers" });
      questions(P.form).forEach((q, i) => {
        if (a[q.id] == null) return;
        dl.append(el("dt", { class: "ugc", text: `${plain(t("svp.qno", { n: i + 1 }))} ${q.title || ""}`.trim() }),
          el("dd", { class: "ugc", text: answerText(q, a[q.id], t) }));
      });
      d.append(dl);
    };
    if (P.people.has(item.device)) { d.open = true; fill(); }
    d.addEventListener("toggle", () => {
      if (d.open) { P.people.add(item.device); fill(); } else P.people.delete(item.device);
    });
    return d;
  }

  /** Do answers of this survey arrive before they are whole? */
  const inParts = () => !!P.form && (sendsLive(P.form) || waitsOf(P.form).length > 0);
  /** 完了 / 回答中 (途中まで once the survey is closed) / 途中まで（セクション 2 の前） for those who wait before a section. */
  function stateText(a) {
    if (isWhole(a)) return t("svp.person.whole");
    const at = partOf(a);
    if (!at) return t(!ctx.open || ctx.open() ? "svp.person.going" : "svp.person.left");
    const w = waitsOf(P.form).find(x => x.id === at);
    return t("svp.person.part", { n: w ? w.page + 1 : "?" });
  }

  function saveLines(lines, name) {
    const csv = "\ufeff" + lines.map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
    saveBlob(new Blob([csv], { type: "text/csv" }), name);
  }

  function saveCsv() {
    if (!P.form) return;
    const items = inOrder(P.items.values());
    if (!items.length) return;
    const list = questions(P.form);
    const quiz = hasKeys(), states = inParts();
    const cfg = (ctx.config && ctx.config()) || {};
    const lines = [[t("svp.csv.survey"), P.form.title || ""]];
    if (cfg.title) lines.push([t("svp.csv.title"), cfg.title]);
    lines.push([t("csv.n"), items.length], [t("csv.when"), localTime(Date.now())]);
    // With what the teacher made of written answers: the categories beside the answers, and the summary
    const cols = list.map((q, i) => { const c = P.cards.get(q.id), tools = c && c.tools; return { q, no: plain(t("svp.qno", { n: i + 1 })), cats: tools ? tools.sorted() : null, sum: tools ? qs(q.id).summary.trim() : "" }; });
    for (const { no, sum } of cols) if (sum) lines.push([`${no} ${t("svp.tt.summary")}`, sum]);
    lines.push([]);
    const head = [t("csv.no"), t("svp.csv.at"), ...cols.flatMap(({ q, no, cats }) => [`${no} ${q.title || ""}`.trim(), ...(cats ? [`${no} ${t("svp.tt.cats")}`] : [])])];
    if (quiz) head.push(t("svp.csv.score", { max: maxScore() }));
    if (states) head.push(t("svp.csv.state"));
    lines.push(head);
    items.forEach((it, k) => {
      const a = parseValue(it.value) || {};
      const row = [k + 1, localTime(it.updated_at), ...cols.flatMap(({ q, cats }) => [answerText(q, a[q.id], t), ...(cats ? [cats.name(it.device)] : [])])];
      if (quiz) { const sc = isWhole(a) ? scoreOf(P.form, a) : null; row.push(sc ? sc.got : ""); }
      if (states) row.push(stateText(a));
      lines.push(row);
    });
    saveLines(lines, `survey_${sid}_${stamp()}.csv`);
    toast(DEMO ? t("demo.saveNote") : t("share.saved"));
  }

  // ---- language, and leaving

  const onLang = () => { if (!P.dead && P.form) { build(); refresh(null, true); } };
  addEventListener("langchange", onLang);
  // The word clouds are drawn in the colours of the page, as wide as their place
  const onTheme = () => { for (const c of P.cards.values()) if (c.tools) c.tools.drawCloud(); };
  addEventListener("themechange", onTheme);

  function destroy() {
    if (P.dead) return;
    P.dead = true;
    takeAway();
    clearTimeout(pub.timer);
    if (saveTimer) saveNow();
    if (P.an) P.an.destroy();
    if (P.figs) P.figs.destroy();
    removeEventListener("langchange", onLang);
    removeEventListener("themechange", onTheme);
    if (P.sizes) P.sizes.disconnect();
    removeEventListener("pagehide", onLeave);
    removeEventListener("pc:flush", onLeave);
  }

  build();
  const takeAway = offerResults({
    form: () => P.form, title: () => P.form.title || "", words: (k, v) => plain(t(k, v)),
    notes: () => P.figs.notes(), drawn: id => P.figs.drawn(id), tellAll: (list, o) => P.figs.tellAll(list, o),
  });
  return {
    server,
    refresh,
    person,
    destroy,
    /** Do answers arrive one by one, while students give them? */
    live: () => !!P.form && sendsLive(P.form),
    /** How many responses are whole, and how many are still being given: { whole, part }; null when all of this survey's are whole. */
    counts() {
      if (!inParts()) return null;
      const out = { whole: 0, part: 0 };
      for (const i of P.items.values()) if (!i.omit) out[isWhole(parseValue(i.value)) ? "whole" : "part"]++;
      return out;
    },
    saveCsv,
    /** The key of the handout is another one now (the teacher code was made anew on another device). */
    setKey(k) { key = k; },
    /** The stores may have changed (another device of the teacher, or this page was away): drawn as they are now. */
    synced() {
      if (P.dead || P.forgotten || !isNewer()) return;
      if (saveTimer) { saveNow(); return; }
      takeIn();
      known = asStored();
      redraw();
    },
    /** The session was deleted: forget this browser's choices too. */
    forget() { destroy(); P.forgotten = true; store.del(STORE + sid); },
    /** Random answers for the trial version's "add samples" (null until the questions have arrived). */
    sample: () => (P.form ? sampleValue(P.form, studentLang()) : null),
    /** The same questions with corrected wording: drawn again and counted as before. */
    setForm(form) {
      if (P.dead || !isObj(form)) return;
      P.form = form;
      build();
      refresh(null, true);
    },
  };
}

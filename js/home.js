// Top page: the experiment list (topic tabs and keyword search), the links this browser has shared,
// and a small "Join with code" box for students whose camera cannot read the QR code.

import { t, plain, initLangButtons, fmtDate, fmtTime } from "./i18n.js";
import { $, el, param } from "./util.js";
import { EXPERIMENTS, TOPICS, pageUrl, byId } from "./experiments.js";
import { api, DEMO, SID_RE, normalizeCode, mySessions, fixHomeLinks } from "./api.js";
import ja from "../locales/ja.js";
import en from "../locales/en.js";

let cat = "all";        // the topic tab that is on
let laidOut = 0;        // number of columns the list was last laid out for

function render() {
  document.title = plain(t("site.name"));
  renderCats();
  renderTopics();
  renderMine();
}

// ---------------------------------------------------------------- the list

/** Search text: one form for full- and half-width, upper and lower case, katakana and hiragana. */
function norm(s) {
  return String(s || "").normalize("NFKC").toLowerCase()
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}
const hayCache = new Map();
/** Everything a teacher might type to find an experiment, in both languages. */
function hay(x) {
  if (!hayCache.has(x.id)) {
    const words = [x.id, x.kw];
    for (const d of [ja, en]) {
      words.push(d[`exp.${x.id}.title`], d[`exp.${x.id}.lead`], d["topic." + x.topic], d["method." + x.method], d["needs." + x.needs]);
    }
    hayCache.set(x.id, norm(words.filter(w => typeof w === "string").join(" ")));
  }
  return hayCache.get(x.id);
}

function renderCats() {
  const items = [["all", t("home.all"), EXPERIMENTS.length],
    ...TOPICS.map(k => [k, t("topic." + k), EXPERIMENTS.filter(x => x.topic === k).length])];
  $("#cats").replaceChildren(...items.map(([k, label, n]) => el("button", {
    type: "button", class: "cat", "aria-pressed": String(cat === k),
    onclick: () => { cat = k; renderCats(); renderTopics(); toListTop(); },
  }, label, el("span", { class: "n", text: t("home.count", { n }) }))));
}

function statusOf(x) {
  if (x.ready) return DEMO ? "ready" : "";
  return DEMO && x.collect ? "demo" : "wip";
}

function card(x) {
  // Without class results (reverberation time) the button only hands out the page (URL and QR code).
  const label = x.collect ? t("home.share") : t("home.shareOnly");
  const canShare = x.collect ? x.ready || DEMO : x.ready;
  const share = canShare
    ? el("a", { class: "btn primary", href: `share.html#exp=${x.id}`, text: label })
    : el("span", { class: "btn primary", "aria-disabled": "true", text: label });
  const tryIt = x.ready
    ? el("a", { class: "btn", href: pageUrl(x.id), text: t("home.try") })
    : el("span", { class: "btn", "aria-disabled": "true", text: t("home.try") });
  const st = statusOf(x);
  const meta = [t("home.minutes", { n: x.minutes }), t("method." + x.method)];
  if (x.needs !== "earphones") meta.push(t("needs." + x.needs));
  return el("article", { class: "xcard" + (x.ready ? "" : " wip") },
    el("div", { class: "xcard-head" },
      el("h3", { text: t(`exp.${x.id}.title`) }),
      st ? el("span", { class: "badge " + st, text: t("home.status." + st) }) : null),
    el("p", { class: "desc", text: t(`exp.${x.id}.lead`) }),
    el("p", { class: "meta" }, meta.map(m => el("span", { text: m }))),
    el("div", { class: "acts" }, share, tryIt));
}

/** All ways to give k topics side by side a width of at least 1 column, using at most `cols` columns. */
function* widths(k, cols) {
  if (k === 0) { yield []; return; }
  for (let w = 1; w <= cols - (k - 1); w++) for (const rest of widths(k - 1, cols - w)) yield [w, ...rest];
}

/**
 * Lay the topics out in rows, keeping their order. Each topic is a block of its cards, `w` columns wide;
 * blocks in one row sit side by side. Choose the plan with the fewest rows of cards (headings count a little),
 * then the fewest empty columns (preferably in the last row), then the fewest empty card places. With 3 columns the full list takes
 * 4 rows of cards: loudness (2 stacked) + frequency (2×2), time + space, then the last three.
 */
function pack(ns, cols) {
  const N = ns.length, best = Array(N + 1).fill(null);
  best[N] = { cost: 0, empty: 0, holes: 0, rows: [] };
  const better = (a, b) => !b || a.cost < b.cost - 1e-9 || (Math.abs(a.cost - b.cost) < 1e-9 && (a.empty < b.empty || (a.empty === b.empty && a.holes < b.holes)));
  for (let i = N - 1; i >= 0; i--) {
    for (let k = 1; k <= cols && i + k <= N; k++) {
      for (const ws of widths(k, cols)) {
        if (ws.some((w, j) => w > ns[i + j])) continue;          // never wider than its number of cards
        const hs = ws.map((w, j) => Math.ceil(ns[i + j] / w));
        const H = Math.max(...hs), used = ws.reduce((a, b) => a + b, 0), rest = best[i + k];
        const cand = {
          cost: H + 0.2 + rest.cost,
          empty: (cols - used) * H * (i + k < N ? 1 : 0.5) + rest.empty,   // gaps look most natural in the last row
          holes: ws.reduce((a, w, j) => a + w * H - ns[i + j], 0) + rest.holes,
          rows: [ws, ...rest.rows],
        };
        if (better(cand, best[i])) best[i] = cand;
      }
    }
  }
  const out = [];
  best[0].rows.forEach((ws, r) => { let c = 1; for (const w of ws) { out.push({ w, row: r + 1, col: c }); c += w; } });
  return out;
}

/** Columns of the list right now: --cols in css/pages.css (1 on phones, 2 on tablets, 3 on a PC). */
function columnsNow() {
  return Math.min(3, Math.max(1, Math.round(Number(getComputedStyle($("#topics")).getPropertyValue("--cols")) || 1)));
}

function renderTopics() {
  const words = norm($("#q").value).split(/\s+/).filter(Boolean);
  const groups = [];
  for (const topic of TOPICS) {
    if (cat !== "all" && cat !== topic) continue;
    const list = EXPERIMENTS.filter(x => x.topic === topic && words.every(w => hay(x).includes(w)));
    if (list.length) groups.push({ topic, list });
  }
  const cols = (laidOut = columnsNow());
  const plan = pack(groups.map(g => g.list.length), cols);
  $("#topics").replaceChildren(...groups.map(({ topic, list }, i) => {
    const { w, row, col } = plan[i];
    return el("section", { class: "topic", "aria-labelledby": "h-" + topic, style: `grid-column: ${col} / span ${w}; grid-row: ${row};` },
      el("h2", { class: "topic-h", id: "h-" + topic }, t("topic." + topic), " ", el("small", { text: t("home.count", { n: list.length }) })),
      el("div", { class: "cards", style: `grid-template-columns: repeat(${w}, minmax(0, 1fr));` }, list.map(card)));
  }));
  $("#noMatch").hidden = groups.length > 0;
}
// ---- the tabs follow the page (css: position: sticky) ----
const PHONE = matchMedia("(max-width: 40rem)");
const stickyBar = () => $(PHONE.matches ? ".cats" : ".filters");
/** A line under the tabs while they float over the list. */
function markStuck() {
  const list = $(".list"), r = stickyBar().getBoundingClientRect();
  list.classList.toggle("stuck", r.top <= 1 && list.getBoundingClientRect().bottom > r.bottom + 40);
}
let stuckFrame = 0;
addEventListener("scroll", () => { if (!stuckFrame) stuckFrame = requestAnimationFrame(() => { stuckFrame = 0; markStuck(); }); }, { passive: true });
/** After choosing a tab further down the page, start again from the top of the list. */
function toListTop() {
  const list = $(".list");
  if (!list.classList.contains("stuck")) return;
  const y = list.getBoundingClientRect().top + scrollY - (PHONE.matches ? 0 : 8);
  scrollTo(0, Math.max(0, y));
  markStuck();
}

// The number of columns follows the window width (css/pages.css); lay the blocks out again when it changes.
let rz = 0;
addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (columnsNow() !== laidOut) renderTopics(); }, 120); });

// ---------------------------------------------------------------- links shared from this browser

function renderMine() {
  const list = mySessions();
  $("#mine").hidden = !list.length;
  $("#mineList").replaceChildren(...list.slice(0, 5).map(s => {
    const when = `${fmtDate(s.created_at)} ${fmtTime(s.created_at)}`;
    const left = Math.max(0, Math.ceil((s.expires_at - Date.now()) / 86400000));
    return el("li", {},
      el("div", { class: "stack tight" },
        el("span", { class: "what", text: (s.title ? s.title + " · " : "") + t(`exp.${s.exp}.title`) }),
        el("span", { class: "when", text: `${when} · ${t("home.code")} ${s.sid} · ${t("home.daysLeft", { n: left })}` })),
      el("a", { class: "btn", href: `share.html#open=${s.sid}`, text: t("home.openMine") }));
  }));
}
// Keep the list fresh when the teacher comes back to this tab.
document.addEventListener("visibilitychange", () => { if (!document.hidden) renderMine(); });

// ---------------------------------------------------------------- joining with a code

async function lookUp(code) {
  try {
    const s = await api.get(code);
    const meta = byId(s.exp);
    if (!meta || !meta.ready) return { ok: false, msg: t("home.notReady", { title: t(`exp.${s.exp}.title`) }) };
    return { ok: true, s };
  } catch (e) {
    return { ok: false, msg: e.code === "not_found" ? t("home.noClass", { code }) : t("home.offline") };
  }
}

function go(code, s, replace) {
  // The experiment page reads this instead of asking the server again.
  try { sessionStorage.setItem("pc.sess." + code, JSON.stringify({ at: Date.now(), s })); } catch { /* ignore */ }
  const url = pageUrl(s.exp, code, { hash: DEMO });
  if (replace) location.replace(url);
  else location.assign(url);
}

/** Opened from a student link: say what is happening, and offer the code box if it fails. */
async function openClass(code) {
  $("#opening").hidden = false;
  $("#openingText").textContent = t("home.opening");
  $("#openingRetry").hidden = true;
  const r = SID_RE.test(code) ? await lookUp(code) : { ok: false, msg: t("home.noClass", { code }) };
  if (r.ok) { go(code, r.s, true); return; }
  $("#openingText").textContent = r.msg;
  $("#openingRetry").hidden = false;
  $("#openingRetry").onclick = () => openJoin(code);
}

const dlg = $("#joinDlg");
function setJoinMsg(text, bad = false) {
  const m = $("#joinMsg");
  m.textContent = text || "";
  m.className = "hint" + (bad ? " err-text" : "");
}
function openJoin(code = "") {
  $("#joinCode").value = code;
  setJoinMsg("");
  if (!dlg.open) {
    if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.setAttribute("open", "");
  }
  $("#joinCode").focus();
  if (code) $("#joinCode").select();
}
function closeJoin() {
  if (!dlg.open) return;
  if (typeof dlg.close === "function") dlg.close();
  else dlg.removeAttribute("open");
}
$("#joinBtn").addEventListener("click", () => openJoin());
$("#joinCancel").addEventListener("click", closeJoin);
dlg.addEventListener("click", e => { if (e.target === dlg) closeJoin(); });   // a click on the dimmed background
$("#joinForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const code = normalizeCode($("#joinCode").value);
  if (!SID_RE.test(code)) { setJoinMsg(t("home.badCode"), true); $("#joinCode").focus(); return; }
  setJoinMsg(t("home.joinChecking"));
  $("#joinGo").disabled = true;
  const r = await lookUp(code);
  $("#joinGo").disabled = false;
  if (r.ok) go(code, r.s, false);
  else setJoinMsg(r.msg, true);
});

// ---------------------------------------------------------------- start

initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
render();
addEventListener("langchange", render);
$("#q").addEventListener("input", () => { renderTopics(); toListTop(); });

// A student link (?s=k7m3x9p) goes straight on to the experiment.
const linkCode = normalizeCode(param("s"));
if (linkCode) openClass(linkCode);
else if (location.hash === "#join") openJoin();

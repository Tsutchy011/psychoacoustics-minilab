// The top page: two pages behind the two tabs of the header.
//   #my        授業・マイ教材: everything this browser has for teaching (js/workspace-view.js, loaded only when it is needed:
//              students open this page as well). &at=<week>, &sub=<subject>, &item=<material>: what to show first
//   #catalog   ミニ実験カタログ: the experiments, one section per topic, with topic tabs and keyword search. &at=<week>: what
//              is chosen goes there
// Without either, a browser with something of a teacher opens the first, any other one the second. #join opens the box for
// a class code; a student link (?s=k7m3x9p, ?p= for a 授業パック) goes straight on.

import { t, plain, initLangButtons } from "./i18n.js";
import { $, $$, el, param, store } from "./util.js";
import { EXPERIMENTS, TOPICS, pageUrl, byId } from "./experiments.js";
import { api, DEMO, SID_RE, normalizeCode, mySessions, fixHomeLinks } from "./api.js";
import { initThemeButton } from "./theme.js";
import { SURVEY, sampleForm } from "./survey/form.js";
const PACK = "pack";     // a 授業パック (js/lesson-pack.js): its students open lesson.html
import { SITE_ROOT } from "../config.js";
import { lessonUrl } from "./lesson-bar.js";
import { SAMPLE, resetSample } from "./lesson-sample.js";
import { syncing } from "./teacher-page.js";
import ja from "../locales/ja.js";
import en from "../locales/en.js";

let cat = "all";        // the topic tab that is on
let at = "";            // the week that a chosen experiment goes to (#catalog&at=<week>)
let first = true;       // nothing of a teacher in this browser: the catalogue says what this site is

// ---------------------------------------------------------------- the two pages

const TABS = ["my", "catalog"];
let tab = "", page = null;
const scrolls = {};

/** The page of the teacher's materials, once it is needed. */
let loading = null;
const workspace = () => (loading ||= import("./workspace-view.js").then(M => (page = M.workspaceView($("#my"), { examples: { survey: surveyUrl("", true), pack: lessonUrl(SAMPLE) }, tried }))))
  .catch(e => { loading = null; throw e; });

/** Is there anything of a teacher in this browser? (Asked of its storage first: a student's phone loads nothing more.) */
async function hasWork() {
  if (!mySessions().length && !["pc.kept", "pc.survey.library", "pc.survey.saved", "pc.survey.draft", "pc.workspace"].some(k => store.get(k))) return false;
  try { return (await workspace()).any(); } catch { return true; }
}

/** Show what the address says. */
async function route() {
  const p = new URLSearchParams(location.hash.slice(1)), asked = TABS.find(k => p.has(k)) || "";
  const work = await hasWork();
  let to = asked || (work ? "my" : "catalog");
  if (to === "my") try { await workspace(); } catch { to = "catalog"; }        // no network: the list of experiments is here already
  if (tab) scrolls[tab] = scrollY;
  const turned = to !== tab;
  tab = to;
  first = !work;
  at = to === "catalog" ? p.get("at") || "" : "";
  for (const k of TABS) $("#" + k).hidden = k !== to;
  for (const a of $$("#tabs a")) if (a.dataset.tab === to) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  $("#tabs").style.setProperty("--i", TABS.indexOf(to));
  titles();
  if (to === "my") page.show({ topic: p.get("at") || "", subject: p.get("sub") || "", key: p.get("item") || "" });
  else await catalogue();
  if (turned && !p.get("item") && !(to === "my" && p.get("at"))) scrollTo(0, scrolls[to] || 0);
}
function titles() {
  document.title = plain(first && tab === "catalog" ? t("site.full") : `${t("nav." + tab)} | ${t("site.page")}`);
}

function render() {
  titles();
  if (tab === "my") page.draw();
  else catalogue();
}

/** The catalogue: what this site is, for somebody new to it; else its name. */
async function catalogue() {
  $("#heroTitle").textContent = t(first ? "home.title" : "nav.catalog");
  $("#heroLead").textContent = t(first ? "home.lead" : "home.leadCatalog");
  $("#steps3").hidden = $("#alsoMake").hidden = !first;
  $("#pickBand").hidden = !at;
  $(".join-line").hidden = !!at;            // a teacher is choosing for a class
  renderCats();
  renderTopics();
  if (at) try {
    const P = await import("./place.js"), names = P.placeNamesAt(at);
    $("#pickFor").textContent = P.w("use.for", { place: names || plain(P.w("unfiled")) });
    $("#pickStop").textContent = P.w("use.stop");
    $("#pickStop").href = "#my" + (names ? "&at=" + at : "");
  } catch { $("#pickBand").hidden = true; }
}

/** ［授業で使う］: straight to the page that hands it out while there is no week to choose from, else asked for the week. */
async function use(x) {
  const go = to => { location.href = `share.html#exp=${x.id}${to ? "&at=" + to : ""}`; };
  if (first) return go("first");
  let P = null;
  try { P = await import("./place.js"); } catch { return go(""); }
  P.askUse(x, plain(t(`exp.${x.id}.title`)), at, { go, kept: key => { location.hash = `my&item=${key}`; }, stay: !at });
}

/** Before an example opens: the survey's is put where its page looks for it; the pack's starts from its first step. */
function tried(kind) {
  if (kind === "pack") resetSample();
  else store.set("pc.survey.preview", sampleForm(document.documentElement.lang === "en" ? "en" : "ja"));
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
  // Short names and no counts, so that all tabs fit beside the search box (each section heading shows its count).
  const items = [["all", t("home.all")], ...TOPICS.map(k => [k, t("topic.short." + k)])];
  $("#cats").replaceChildren(...items.map(([k, label]) => el("button", {
    type: "button", class: "cat", "aria-pressed": String(cat === k),
    onclick: () => { cat = k; renderCats(); renderTopics(); toListTop(); },
  }, label)));
  const on = $("#cats .cat[aria-pressed='true']");
  if (on && cat !== "all") on.scrollIntoView({ block: "nearest", inline: "nearest" });
  fadeCats();
}
/** A fade on the side of the tab row that has more tabs out of sight. */
function fadeCats() {
  const c = $("#cats"), max = c.scrollWidth - c.clientWidth;
  c.classList.toggle("more-l", max > 2 && c.scrollLeft > 2);
  c.classList.toggle("more-r", max > 2 && c.scrollLeft < max - 2);
}
$("#cats").addEventListener("scroll", fadeCats, { passive: true });
addEventListener("resize", fadeCats);

function statusOf(x) {
  if (x.ready) return DEMO ? "ready" : "";
  return DEMO && x.collect ? "demo" : "wip";
}

function card(x) {
  const title = plain(t(`exp.${x.id}.title`)), can = x.collect ? x.ready || DEMO : x.ready;
  const useIt = el("button", { class: "btn tint", type: "button", disabled: !can, "aria-label": plain(t("home.useOf", { title })), "data-testid": `use-${x.id}`, onclick: () => use(x) }, t("home.use"));
  const tryIt = x.ready
    ? el("a", { class: "btn soft", href: pageUrl(x.id), "aria-label": plain(t("home.tryOf", { title })), "data-testid": `try-${x.id}` }, t("home.try"))
    : el("span", { class: "btn soft", "aria-disabled": "true", text: t("home.try") });
  const st = statusOf(x);
  const meta = [t("home.minutes", { n: x.minutes }), t("method." + x.method)];
  if (x.needs !== "earphones") meta.push(t("needs." + x.needs));
  return el("article", { class: "xcard" + (x.ready ? "" : " wip") },
    el("div", { class: "xcard-head" },
      el("h3", { text: t(`exp.${x.id}.title`) }),
      st ? el("span", { class: "badge " + st, text: t("home.status." + st) }) : null),
    el("p", { class: "desc", text: t(`exp.${x.id}.lead`) }),
    el("p", { class: "meta" }, meta.map(m => el("span", { text: m }))),
    el("div", { class: "acts" }, tryIt, useIt));
}

function renderTopics() {
  const words = norm($("#q").value).split(/\s+/).filter(Boolean);
  const groups = [];
  for (const topic of TOPICS) {
    if (cat !== "all" && cat !== topic) continue;
    const list = EXPERIMENTS.filter(x => x.topic === topic && words.every(w => hay(x).includes(w)));
    if (list.length) groups.push({ topic, list });
  }
  // One full-width section per topic; css/pages.css sets 3, 2 or 1 cards across.
  $("#topics").replaceChildren(...groups.map(({ topic, list }) =>
    el("section", { class: "topic", "aria-labelledby": "h-" + topic },
      el("h2", { class: "topic-h", id: "h-" + topic },
        el("span", { text: t("topic." + topic) }), el("span", { class: "n", text: String(list.length) })),
      el("div", { class: "cards" }, list.map(card)))));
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


// ---------------------------------------------------------------- addresses of the students' pages

/** The student page of a 授業パック (js/lesson.js). */
function packUrl(code) {
  const u = new URL("lesson.html", SITE_ROOT);
  if (DEMO) u.hash = "p=" + code; else u.searchParams.set("p", code);
  return u.href;
}

/** The student page of a survey (folders do not open their index.html inside the trial viewer). */
function surveyUrl(code = "", preview = false) {
  const u = new URL("survey/" + (DEMO ? "index.html" : ""), SITE_ROOT);
  if (preview) u.searchParams.set("preview", "1");
  if (code) { if (DEMO) u.hash = "s=" + code; else u.searchParams.set("s", code); }
  return u.href;
}
// ［見本を試す］: the student page shows the example survey in preview mode, or the example pack from its first step to the
// reaction paper (nothing is sent).
$("#surveyTry").href = surveyUrl("", true);
$("#surveyTry").addEventListener("click", () => tried("survey"));
$("#packTry").href = lessonUrl(SAMPLE);
$("#packTry").addEventListener("click", () => tried("pack"));

// ---------------------------------------------------------------- joining with a code

async function lookUp(code) {
  try {
    const s = await api.get(code);
    if (s.exp === SURVEY || s.exp === PACK) return { ok: true, s };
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
  const url = s.exp === PACK ? packUrl(code) : s.exp === SURVEY ? surveyUrl(code) : pageUrl(s.exp, code, { hash: DEMO });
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
/** A teacher code (20 characters) in the box for class codes: it is not sent anywhere, and its own page takes it over. */
async function isTeacherCode() {
  const typed = $("#joinCode").value, { readCode } = await import("./teacher-code.js"), r = readCode(typed);
  if (DEMO || !(r.code || r.error === "typo" || (r.error === "length" && Math.abs(r.n - 20) <= 2))) return false;
  setJoinMsg(t("home.teacherCode"), true);
  $("#joinMsg").append(" ", el("a", { href: "teacher.html#have", "data-testid": "join-teacher", onclick: () => { try { sessionStorage.setItem("pc.teacher.typed", typed); } catch { /* typed again there */ } dropCode(); } }, t("home.teacherCodeGo")));
  return true;
}
/** What is too long for a class code does not stay in the box for the browser's Back button, whoever presses it. */
function dropCode() {
  if (normalizeCode($("#joinCode").value).length <= 14) return;
  $("#joinCode").value = "";
  closeJoin();
}
addEventListener("pagehide", dropCode);
for (const id of ["#joinBtn", "#joinBtn2"]) $(id).addEventListener("click", () => openJoin());
$("#joinCancel").addEventListener("click", closeJoin);
dlg.addEventListener("click", e => { if (e.target === dlg) closeJoin(); });   // a click on the dimmed background
$("#joinForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const code = normalizeCode($("#joinCode").value);
  if (code.length > 14 && (await isTeacherCode())) return;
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
initThemeButton($("#themeBtn"));
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
addEventListener("langchange", render);
addEventListener("hashchange", () => { if (location.hash === "#join") openJoin(); else route(); });
$("#q").addEventListener("input", () => { renderTopics(); toListTop(); });
// Fresh when the teacher comes back to this tab, or to this page with the browser's Back
document.addEventListener("visibilitychange", () => { if (!document.hidden && tab === "my") page.draw(); });
addEventListener("pageshow", e => { if (e.persisted) route(); });
addEventListener("storage", e => { if (tab === "my" && !document.hidden && /^pc\.(sessions|kept|survey\.|workspace$)/.test(e.key || "")) page.draw(); });
// From the teacher's other devices (教員コード, js/sync-page.js): shown once nobody is in the middle of something
addEventListener("pc:synced", async () => {
  const m = await syncing();
  if (m) m.whenCalm(() => { if (tab === "my") page.draw({ hold: true }); });
});

const linkCode = normalizeCode(param("s") || param("p"));
if (linkCode) openClass(linkCode);
route();
if (!linkCode && location.hash === "#join") openJoin();

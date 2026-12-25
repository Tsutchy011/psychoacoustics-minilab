// Top page: the experiment list (one section per topic, topic tabs and keyword search), the links this
// browser has shared, and a small "Join with code" box for students whose camera cannot read the QR code.

import { t, plain, initLangButtons, fmtDate, fmtTime } from "./i18n.js";
import { $, el, param, store } from "./util.js";
import { EXPERIMENTS, TOPICS, pageUrl, byId } from "./experiments.js";
import { api, DEMO, SID_RE, normalizeCode, mySessions, findSession, fixHomeLinks } from "./api.js";
import { initThemeButton } from "./theme.js";
import { SURVEY, sampleForm } from "./survey/form.js";
const PACK = "pack";     // a 授業パック (js/lesson-pack.js): its students open lesson.html
import { SITE_ROOT } from "../config.js";
import { lessonUrl } from "./lesson-bar.js";
import { SAMPLE, resetSample } from "./lesson-sample.js";
import ja from "../locales/ja.js";
import en from "../locales/en.js";

let cat = "all";        // the topic tab that is on

function render() {
  document.title = plain(t("site.name"));
  renderCats();
  renderTopics();
  renderMine();
  renderForms();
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
  // Without class results (reverberation time) the button only hands out the page (URL and QR code).
  const label = x.collect ? t("home.share") : t("home.shareOnly");
  const canShare = x.collect ? x.ready || DEMO : x.ready;
  const share = canShare
    ? el("a", { class: "btn tint", href: `share.html#exp=${x.id}`, text: label })
    : el("span", { class: "btn tint", "aria-disabled": "true", text: label });
  const tryIt = x.ready
    ? el("a", { class: "btn soft", href: pageUrl(x.id), text: t("home.try") })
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
    el("div", { class: "acts" }, share, tryIt));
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


// ---------------------------------------------------------------- links shared from this browser

let allMine = false;      // ［ほか n 件を表示］ was pressed
function renderMine() {
  // The steps of a 授業パック listed here sit inside it (its page opens them).
  const all = mySessions();
  const packs = new Set(all.filter(s => s.exp === PACK).map(s => s.sid));
  const list = all.filter(s => !(s.pack && packs.has(s.pack)));
  const rows = allMine ? list : list.slice(0, 5);
  $("#mine").hidden = !list.length;
  $("#mineHead").hidden = $("#mineList").hidden = !list.length;
  $("#mineMore").hidden = rows.length === list.length;
  $("#mineMore").textContent = t("kept.more", { n: list.length - rows.length });
  renderKept(list.length);
  $("#mineList").replaceChildren(...rows.map(s => {
    const when = `${fmtDate(s.created_at)} ${fmtTime(s.created_at)}`;
    const left = Math.max(0, Math.ceil((s.expires_at - Date.now()) / 86400000));
    const name = s.title || plain(t(`exp.${s.exp}.title`));
    const edit = s.exp === SURVEY ? `share.html#open=${s.sid}&edit=1` : s.exp === PACK ? `share.html#exp=${PACK}&edit=${s.sid}` : "";
    return el("li", {},
      el("div", { class: "stack tight" },
        el("span", { class: "what", text: (s.title ? s.title + " · " : "") + t(`exp.${s.exp}.title`) }),
        el("span", { class: "when", text: `${when} · ${t("home.code")} ${s.sid} · ${t("home.daysLeft", { n: left })}` })),
      el("div", { class: "row" },
        edit ? el("a", { class: "btn tint", href: edit, "aria-label": plain(t("home.editOf", { title: name })), "data-testid": `mine-edit-${s.sid}` }, t("home.edit")) : null,
        el("a", { class: "btn soft", href: `share.html#open=${s.sid}`, "data-testid": `mine-open-${s.sid}` }, t("home.openMine"))));
  }));
}
$("#mineMore").addEventListener("click", () => { allMine = true; renderMine(); });

/** Under them, folded: the copies of earlier handouts, to hand them out again (js/kept-list.js, loaded only when this
 *  browser has handed something out). */
let keptReady = null;
async function renderKept(live) {
  if (!keptReady && (live || store.get("pc.kept"))) {
    keptReady = import("./kept-list.js").then(K => {
      const list = K.keptList({ only: e => !findSession(e.sid), words: () => ({ title: t("kept.title"), lead: t("kept.lead"), again: t("kept.again") }) });
      $("#kept").replaceChildren(list.node);
      K.keepMissing().then(n => { if (n) list.draw(); });
      return list;
    });
  }
  try { if (keptReady && (await keptReady).draw()) $("#mine").hidden = false; } catch { keptReady = null; }
}
// Keep the lists fresh when the teacher comes back to this tab (or to this page with the browser's Back).
document.addEventListener("visibilitychange", () => { if (!document.hidden) { renderMine(); renderForms(); } });
addEventListener("pageshow", e => { if (e.persisted) { renderMine(); renderForms(); } });

// ---------------------------------------------------------------- surveys

/** 作成中・保存したアンケート: the survey in the editor when it is only there, and those saved in this browser, each with the
 *  way back to the editor. What the editor keeps is read only in a browser that has written a survey. */
const FORMS_FIRST = 3;
let allForms = false, formsReady = null;
async function renderForms() {
  const box = $("#forms");
  if (!["pc.survey.draft", "pc.survey.library", "pc.survey.saved"].some(k => store.get(k))) { box.hidden = true; return; }
  let R, L, K;
  try { [R, L, K] = await (formsReady ||= Promise.all([import("../survey/resume.js"), import("../survey/saved.js"), import("./kept.js")])); } catch { formsReady = null; return; }
  let list = [];
  try { list = R.toResume({ draft: store.get("pc.survey.draft"), lib: L.readLibrary().lib, kept: K.readKept() }); } catch { /* blocked storage: nothing to list */ }
  const rows = allForms || list.length <= FORMS_FIRST + 1 ? list : list.slice(0, FORMS_FIRST);
  $("#formsList").replaceChildren(...rows.map(r => {
    const title = r.title || plain(t("home.forms.untitled")), draft = r.kind === "draft";
    const about = [draft ? t("home.forms.draft") : t("home.forms.saved", { date: fmtDate(r.at) }), r.since ? t("home.forms.since." + r.since) : "",
      draft ? t("home.forms.auto", { time: `${fmtDate(r.at)} ${fmtTime(r.at)}` }) : r.subject, t("kept.questions", { n: r.questions })];
    return el("li", { "data-testid": draft ? "form-draft" : `form-saved-${r.id}` },
      el("div", { class: "stack tight" },
        el("span", { class: "what ugc", text: title }),
        el("span", { class: "when", text: about.filter(Boolean).map(plain).join(" · ") })),
      el("a", { class: "btn tint", href: draft ? "survey/edit.html" : `survey/edit.html#saved=${r.id}`,
        "aria-label": plain(t(draft ? "home.forms.continueOf" : "home.editOf", { title })) }, t(draft ? "home.forms.continue" : "home.edit")));
  }));
  $("#formsMore").hidden = rows.length === list.length;
  $("#formsMore").textContent = t("kept.more", { n: list.length - rows.length });
  box.hidden = !list.length;
}
$("#formsMore").addEventListener("click", async () => {
  const n = $("#formsList").children.length;
  allForms = true;
  await renderForms();
  const next = $("#formsList").children[n];
  if (next) next.querySelector("a").focus();
});

/** The student page of a survey (folders do not open their index.html inside the trial viewer). */
/** The student page of a 授業パック (js/lesson.js). */
function packUrl(code) {
  const u = new URL("lesson.html", SITE_ROOT);
  if (DEMO) u.hash = "p=" + code; else u.searchParams.set("p", code);
  return u.href;
}

function surveyUrl(code = "", preview = false) {
  const u = new URL("survey/" + (DEMO ? "index.html" : ""), SITE_ROOT);
  if (preview) u.searchParams.set("preview", "1");
  if (code) { if (DEMO) u.hash = "s=" + code; else u.searchParams.set("s", code); }
  return u.href;
}
$("#surveyTry").href = surveyUrl("", true);
// "Try an example": the student page shows the example survey in preview mode (nothing is sent).
$("#surveyTry").addEventListener("click", () => {
  store.set("pc.survey.preview", sampleForm(document.documentElement.lang === "en" ? "en" : "ja"));
});
// The same for a 授業パック: the example pack from its first step to the reaction paper (nothing is sent), from the start.
$("#packTry").href = lessonUrl(SAMPLE);
$("#packTry").addEventListener("click", resetSample);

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
initThemeButton($("#themeBtn"));
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
render();
addEventListener("langchange", render);
$("#q").addEventListener("input", () => { renderTopics(); toListTop(); });

// A student link (?s=k7m3x9p) goes straight on to the experiment (or survey, or lesson pack).
const linkCode = normalizeCode(param("s") || param("p"));
if (linkCode) openClass(linkCode);
else if (location.hash === "#join") openJoin();

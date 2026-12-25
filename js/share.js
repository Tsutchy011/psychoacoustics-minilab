// The "share & collect" page.
//   #exp=<id>            before handing out: one button makes the student link and its QR code
//                        (&again=<code>: with the settings of an earlier handout, from its copy in js/kept.js)
//   #open=<code>         handing out: QR code (classroom screen) and link (Moodle etc.), responses, the class chart
//   #s=<code>&k=<key>    the teacher URL for another computer or a bookmark (saved, then removed from the address bar)
//   #paste=<id>          no server: paste results gathered in a form or spreadsheet
//   #exp=pack, #open=<pack>, #open=<step>&pack=<pack>   授業パック (js/pack-admin.js, loaded only for packs)
// Surveys (exp "survey", made in survey/edit.html) use the same live view: the chart card gives way to the
// survey's own results (js/survey/panel.js, loaded only for surveys); #exp=survey opens the editor.

import { t, tIn, lang, plain, initLangButtons, fmtDate, fmtTime } from "./i18n.js";
import { $, $$, el, param, store, copyText, copyable, selectText, toast, saveBlob, randomId, sleep } from "./util.js";
import { api, DEMO, HOME, CONFIGURED, SID_RE, normalizeCode, rememberSession, findSession, updateSession, forgetSession, fixHomeLinks } from "./api.js";
import { findKept, keepHandout, fixKept } from "./kept.js";
import { keptDate, daysOf } from "./kept-list.js";
import { initThemeButton } from "./theme.js";
import { byId, loadSpec, pageUrl } from "./experiments.js";
import { resultRegex } from "./formats.js";
import { summarize, collectTable } from "./stats.js";
import { chartSvg, matrixOf, matrixSvg, palette, LIGHT, svgToPng } from "./charts.js";
import { classTable, chartNotes, classWords, classReport } from "./class-report.js";
import { daysText, fileName } from "./report.js";
import { resultWords, sentencesOf } from "./result-words.js";
import { qrSvg } from "./qr.js";
import { SITE_ROOT } from "../config.js";
import { surveyNotice as noticeOf } from "../survey/publish.js";

const S = {
  view: "", exp: null, meta: null, spec: null,
  sid: "", key: "", info: null, items: new Map(), since: 0,
  hidden: false, timer: 0, lastChange: 0, polling: false, recs: [], pasteRecs: null,
  survey: false, form: null, panel: null, formAsked: false, kept: false,
  auto: [], note: "", words: null, wordsUi: { edit: false }, unread: "",   // 結果の説明 of an experiment: drawWords()
};

// Surveys: the "experiment" id of their sessions (js/survey/form.js), the editor, and the results panel.
const SURVEY = "survey";
const surveyEditor = (from = "") => new URL("survey/edit.html" + (from ? "#from=" + from : ""), SITE_ROOT).href;
let panelModule = null;
const loadPanel = () => (panelModule ||= import("./survey/panel.js"));
// 授業パック: making one, its page, and its tabs over a step's results
const PACK = "pack";
let packModule = null;
const loadPack = () => (packModule ||= import("./pack-admin.js"));
const packCtx = () => ({ showOnly, message, errorText, copyFrom, openBig });

// ---------------------------------------------------------------- routing
async function route() {
  stopPolling();
  closeBig();
  closePanel();
  Object.assign(S, { auto: [], note: "", words: null, wordsUi: { edit: false } });
  message("");
  // The teacher's own link: keep the key in this browser, then take it out of the address bar.
  const ls = normalizeCode(param("s")), lk = param("k");
  if (ls && lk && SID_RE.test(ls)) {
    const known = findSession(ls);
    try {
      const r = await api.results(ls, lk, 0);
      const title = r.exp === SURVEY ? r.config.title || (r.form && r.form.title) || "" : r.config.title;
      rememberSession({ sid: ls, key: lk, exp: r.exp, title, expires_at: r.expires_at, created_at: known ? known.created_at : Date.now() });
      // A pack's teacher URL carries its steps' keys too (after #, never sent anywhere)
      if (r.exp === PACK) (await loadPack()).rememberStepKeys(ls, r.config, r.expires_at, param("sk"));
      history.replaceState(null, "", location.pathname + "#open=" + ls);
    } catch (e) {
      history.replaceState(null, "", location.pathname);
      message(e.code === "bad_key" || e.code === "not_found" ? t("share.badAdmin") : t("err.network"));
      return;
    }
  }
  const open = normalizeCode(param("open")), exp = param("exp"), paste = param("paste");
  if (open && SID_RE.test(open) && findSession(open) && findSession(open).exp === PACK) return showPackPage(open);
  if (open && SID_RE.test(open)) {
    await showLive(open);
    return editFromAddress(open);
  }
  if (exp === SURVEY) return location.replace(surveyEditor());
  const again = normalizeCode(param("again"));
  if (exp === PACK) return showPackNew(normalizeCode(param("edit")), again);
  if (paste && byId(paste)) return showPaste(paste);
  if (exp && byId(exp)) return showStart(exp, again);
  location.replace(HOME);
}

function showOnly(id) {
  for (const s of ["start", "live", "paste", "pack"]) $("#" + s).hidden = s !== id;
  S.view = id;
  scrollTo(0, 0);
}

function message(text, kind = "") {
  const m = $("#pageMsg");
  m.hidden = !text;
  m.textContent = text;
  m.className = "banner" + (kind ? " " + kind : "");
}

function tagsFor(x) {
  return [t("home.minutes", { n: x.minutes }), t("needs." + x.needs), t("method." + x.method)]
    .map(s => el("span", { class: "tag", text: s }));
}

// ---------------------------------------------------------------- 1. before handing out
let optLang = lang();

async function showStart(id, again = "") {
  S.meta = byId(id);
  S.exp = id;
  showOnly("start");
  S.spec = S.meta.collect ? await loadSpec(id) : null;
  optLang = lang();
  const kept = again && S.meta.collect ? findKept(again) : null;
  if (kept && kept.exp === id) startFrom(kept);
  $("#plainBox").hidden = true;
  $("#plainQr").setAttribute("aria-expanded", "false");
  // An experiment without class results (reverberation time): hand out the page itself.
  const collect = !!S.meta.collect;
  $("#startCard").hidden = !collect;
  $("#pasteOpen").hidden = !collect;
  $("#offCard").classList.toggle("flat", collect);
  refreshTexts();
  const can = collect && (S.meta.ready || DEMO);
  $("#startBtn").disabled = !can || !CONFIGURED;
  $("#plainQr").disabled = !collect && !S.meta.ready;
  if (!collect && !S.meta.ready) message(t("home.wip"));
  else if (!collect) { if (!$("#plainQr").disabled) $("#plainQr").click(); }
  else if (!CONFIGURED) message(t("share.noServer"));
  else if (!can) message(t("home.wip"));
}

function refreshTexts() {
  if (S.view === "start" && S.meta) {
    $("#expTitle").textContent = t(`exp.${S.exp}.title`);
    $("#expLead").textContent = t(`exp.${S.exp}.lead`);
    $("#expTags").replaceChildren(...tagsFor(S.meta));
    $("#startNote").textContent = t("share.startNote", { n: daysValue() });
    $("#offHead").textContent = S.meta.collect ? t("share.offline") : t("share.plainHead");
    $("#offText").textContent = S.meta.collect ? t("share.offlineText") : t("share.noCollect");
    for (const b of document.querySelectorAll("#optLang button")) b.setAttribute("aria-pressed", String(b.dataset.v === optLang));
    const eyebrow = S.meta.collect ? t("share.eyebrow") : t("home.shareOnly");
    $("#start .eyebrow").textContent = eyebrow;
    document.title = plain(`${eyebrow} | ${t(`exp.${S.exp}.title`)}`);
  }
  if (S.view === "live") fillLive();
  if (S.view === "paste" && S.meta) {
    $("#pasteTitle").textContent = t(`exp.${S.exp}.title`);
    document.title = plain(`${t("share.pasteEyebrow")} | ${t(`exp.${S.exp}.title`)}`);
  }
}

/** もう一度配る: the options of an earlier handout of this experiment, from its copy. */
function startFrom(kept) {
  const link = kept.link || { mode: "none" };
  optLang = kept.lang;
  $("#optTitle").value = kept.title;
  $("#optDays").value = kept.days;
  $("#linkGform").checked = link.mode === "gform";
  $("#linkPage").checked = link.mode === "page";
  $("#linkNone").checked = link.mode === "none";
  $("#gformUrl").value = link.mode === "gform" ? `https://docs.google.com/forms/d/e/${link.form}/viewform?usp=pp_url&entry.${link.entry}=x` : "";
  $("#pageUrl").value = link.mode === "page" ? link.url : "";
  showLinkBox();
  $("#gformUrl").dispatchEvent(new Event("input"));
  $("#opts").open = true;
  message(t("kept.startNote", { date: keptDate(kept) }));
}

const daysValue = () => Math.min(90, Math.max(1, Math.round(Number($("#optDays").value) || 30)));
$("#optDays").addEventListener("input", () => { $("#startNote").textContent = t("share.startNote", { n: daysValue() }); });
for (const b of document.querySelectorAll("#optLang button")) {
  b.addEventListener("click", () => { optLang = b.dataset.v; refreshTexts(); });
}
function showLinkBox() {
  $("#gformBox").hidden = !$("#linkGform").checked;
  $("#pageBox").hidden = !$("#linkPage").checked;
}
for (const r of document.querySelectorAll('input[name="link"]')) r.addEventListener("change", showLinkBox);

/** Read a Google Form "pre-filled link": the form id and the question that holds "x" (or the only one). */
function readGform(raw) {
  const fm = raw.match(/\/forms\/d\/e\/([\w-]+)\/(?:viewform|formResponse)/);
  const ents = [...raw.matchAll(/[?&]entry\.(\d+)=([^&#]*)/g)].map(m => {
    let v = m[2];
    try { v = decodeURIComponent(v.replace(/\+/g, " ")); } catch { /* keep */ }
    return { id: m[1], v };
  });
  if (!fm) return { error: t("share.gformNotForm") };
  if (!ents.length) return { error: t("share.gformNoEntry") };
  const x = ents.find(e => e.v.trim().toLowerCase() === "x") || (ents.length === 1 ? ents[0] : null);
  if (!x) return { error: t("share.gformWhich") };
  return { form: fm[1], entry: x.id };
}
$("#gformUrl").addEventListener("input", () => {
  const raw = $("#gformUrl").value.trim();
  const g = raw ? readGform(raw) : null;
  const m = $("#gformMsg");
  m.className = "hint" + (g && g.error ? " err-text" : g ? " ok-text" : "");
  m.textContent = !g ? "" : g.error || t("share.gformOk");
});

function readOptions() {
  const config = { title: $("#optTitle").value.trim().slice(0, 80), lang: optLang, link: { mode: "none" } };
  if ($("#linkGform").checked) {
    const g = readGform($("#gformUrl").value.trim());
    if (g.error) return { error: g.error, focus: "#gformUrl" };
    config.link = { mode: "gform", form: g.form, entry: g.entry };
  } else if ($("#linkPage").checked) {
    const u = $("#pageUrl").value.trim();
    let ok = false;
    try { ok = /^https:\/\//.test(u) && !!new URL(u); } catch { ok = false; }
    if (!ok) return { error: t("share.pageBad"), focus: "#pageUrl" };
    config.link = { mode: "page", url: u, label: "" };
  }
  return { config, days: daysValue() };
}

$("#startBtn").addEventListener("click", async () => {
  const err = $("#startErr");
  err.hidden = true;
  const o = readOptions();
  if (o.error) {
    $("#opts").open = true;
    err.textContent = o.error;
    err.hidden = false;
    $(o.focus).focus();
    return;
  }
  const btn = $("#startBtn");
  btn.disabled = true;
  btn.textContent = t("share.starting");
  try {
    const r = await api.create(S.exp, o.config, o.days);
    rememberSession({ sid: r.sid, key: r.key, exp: S.exp, title: r.config.title, expires_at: r.expires_at, created_at: Date.now() });
    keepHandout({ sid: r.sid, exp: S.exp, ...r.config, days: o.days, at: Date.now() });
    location.hash = "open=" + r.sid;
  } catch (e) {
    err.textContent = errorText(e);
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t("share.start");
  }
});

$("#pasteOpen").addEventListener("click", () => { location.hash = "paste=" + S.exp; });
// No server: the URL and QR code of the experiment page itself; students copy their result into the class form.
$("#plainQr").addEventListener("click", () => {
  const box = $("#plainBox");
  box.hidden = !box.hidden;
  $("#plainQr").setAttribute("aria-expanded", String(!box.hidden));
  if (box.hidden) return;
  const url = pageUrl(S.exp);
  $("#plainUrl").textContent = url;
  $("#plainQrBox").innerHTML = qrSvg(url, { label: t("share.qrLabel") });
});
$("#plainCopy").addEventListener("click", () => copyFrom($("#plainUrl")));
$("#plainBig").addEventListener("click", () => openBig(pageUrl(S.exp), t(`exp.${S.exp}.title`), "", null));

/** Copy the text of an element; if the browser does not allow it, select the text for copying by hand. */
async function copyFrom(node, text = node.textContent) {
  if (await copyText(text)) { toast(t("share.copied")); return true; }
  if (node.closest("details")) node.closest("details").open = true;
  selectText(node);
  toast(t("share.copyHand"));
  return false;
}

function errorText(e) {
  return {
    network: t("err.network"), timeout: t("err.network"), server: t("err.server"),
    too_fast: t("err.tooFast"), full: t("err.full"), no_server: t("share.noServer"),
  }[e.code] || t("err.other", { code: e.code });
}

// ---------------------------------------------------------------- 授業パック (js/pack-admin.js)
async function showPackPage(p) {
  try { await (await loadPack()).renderPack($("#pack"), p, packCtx()); } catch { packModule = null; message(t("err.network")); showOnly(""); }
}
async function showPackNew(edit, again) {
  const code = v => (SID_RE.test(v) ? v : "");
  try { await (await loadPack()).renderNew($("#pack"), packCtx(), code(edit), code(again)); } catch { packModule = null; message(t("err.network")); showOnly(""); }
}
/** A step of a pack (#open=<step>&pack=<pack>): the pack's tabs above, and no handing out of the step itself. */
async function packTabs(sid) {
  const p = normalizeCode(param("pack"));
  const nav = $("#packTabs");
  let on = false;
  if (SID_RE.test(p) && p !== sid) {
    try { on = await (await loadPack()).mountTabs(nav, p, sid, packCtx()); } catch { on = false; }
  }
  if (!on) nav.hidden = true;
  $("#live .share-grid").hidden = on;
}

// ---------------------------------------------------------------- 2. handing out
async function showLive(sid) {
  const mine = findSession(sid);
  if (!mine) {
    message(t("share.notMine", { code: sid }));
    showOnly("");
    return;
  }
  S.sid = sid;
  S.key = mine.key;
  S.exp = mine.exp;
  S.survey = mine.exp === SURVEY;
  S.meta = S.survey ? null : byId(mine.exp);
  S.items = new Map();
  S.since = 0;
  S.info = { config: { title: mine.title || "" }, open: true, expires_at: mine.expires_at };
  S.hidden = false;
  S.form = null;
  S.formAsked = false;
  S.kept = false;
  if (S.survey) {
    S.spec = null;
    let P;
    try { P = await loadPanel(); } catch {
      panelModule = null;   // try again next time
      if (S.sid === sid) { message(t("err.network")); showOnly(""); }
      return;
    }
    if (S.sid !== sid || S.panel) return;   // another session was opened meanwhile
    S.panel = P.createPanel($("#surveyCard"), { sid, key: S.key, config: () => (S.info && S.info.config) || {}, errorText });
  } else S.spec = await loadSpec(mine.exp);
  pasteLayout(false);
  surveyLayout(S.survey);
  showOnly("live");
  const url = studentLink(sid);
  $("#qrBox").innerHTML = qrSvg(url, { label: t("share.qrLabel") });
  $("#studentUrl").textContent = url;
  $("#liveCode").textContent = sid;
  $("#qrCode").textContent = sid;
  $("#noticeBox").open = false;
  $("#demoTools").hidden = !DEMO;
  $("#demoStudentP").hidden = !DEMO || (!S.survey && !S.meta.ready);
  $("#demoStudent").href = S.survey ? new URL("survey/index.html#s=" + sid, SITE_ROOT).href : pageUrl(S.exp, sid, { hash: true });
  $("#secretBox").hidden = true;
  $("#otherPc").setAttribute("aria-expanded", "false");
  $("#confirmBox").hidden = true;
  fillLive();
  draw();
  packTabs(sid);
  await poll(true);
}

function studentLink(sid) {
  return DEMO ? new URL("index.html#s=" + sid, SITE_ROOT).href : new URL("./?s=" + sid, SITE_ROOT).href;
}
const adminLink = () => new URL(`share.html#s=${S.sid}&k=${S.key}`, SITE_ROOT).href;

// ---- surveys in the live view

/** Words of the page that name the experiment page or "Send result", and their survey versions. */
const SURVEY_WORDS = [["#linkNote", "share.linkNote", "svp.linkNote"], ["#peopleNote", "share.peopleNote", "svp.peopleNote"], ["#bigHow", "share.bigHow", "svp.bigHow"]];

/** The live view for a survey (on) or an experiment (off): the survey panel in place of the chart card. */
function surveyLayout(on) {
  $("#resultsCard").hidden = on;
  $("#surveyCard").hidden = !on;
  $("#editBtn").hidden = !on;
  closeEdit();
  closeWording();
  if (on) $("#copyNew").href = surveyEditor(S.sid);
  for (const sel of ["#liveTitle", "#liveSub", "#bigTitle"]) $(sel).classList.toggle("ugc", on);   // titles typed by the teacher
  for (const [sel, exp, survey] of SURVEY_WORDS) {
    const e = $(sel);
    e.dataset.i18n = on ? survey : exp;
    e.textContent = t(e.dataset.i18n);
  }
}

/** 編集: the two ways to change a survey that was handed out, side by side with what each one keeps. */
function openEdit() {
  if (!S.survey) return;
  closeWording();
  drawEdit();
  $("#editCard").hidden = false;
  $("#editBtn").setAttribute("aria-expanded", "true");
  $("#editHead").focus({ preventScroll: true });
}
function closeEdit() {
  $("#editCard").hidden = true;
  $("#editBtn").setAttribute("aria-expanded", "false");
}
function drawEdit() {
  for (const n of $$("[data-svp]")) n.textContent = t("svp." + n.dataset.svp);
  // A step of a 授業パック: a new survey does not take its place there by itself.
  const mine = findSession(S.sid);
  $("#editPack").hidden = !(mine && mine.pack) && !SID_RE.test(normalizeCode(param("pack")));
}
$("#editBtn").addEventListener("click", () => {
  if (!$("#fixCard").hidden || $("#editCard").hidden) openEdit(); else closeEdit();
});
$("#editClose").addEventListener("click", () => { closeEdit(); $("#editBtn").focus(); });
/** #open=<code>&edit=1 (編集 on the top page) or &edit=words (from the editor): once, so that a reload shows the results. */
function editFromAddress(sid) {
  const how = param("edit");
  if (how == null || S.sid !== sid || S.view !== "live") return;
  history.replaceState(null, "", location.pathname + location.search + location.hash.replace(/&edit=[^&]*/, ""));
  if (!S.survey) return;
  if (how === "words" && S.form) openWording(); else openEdit();
}

/** 文言を直す: the survey's words as fields above its results (js/survey/wording.js). */
function closeWording() {
  const card = $("#fixCard");
  card.hidden = true;
  card.replaceChildren();
  $("#fixWords").setAttribute("aria-expanded", "false");
}
async function openWording() {
  const sid = S.sid;
  if (!S.survey) return;
  if (!S.form) { toast(t("err.network")); return; }          // the questions have not come yet
  let m;
  try { m = await import("./survey/wording.js"); } catch { toast(t("err.network")); return; }
  if (S.sid !== sid || !S.form) return;
  const card = $("#fixCard");
  closeEdit();
  card.hidden = false;
  $("#fixWords").setAttribute("aria-expanded", "true");
  m.wordingEditor(card, {
    form: S.form,
    errorText,
    save: async form => {
      const r = await api.fixForm(sid, S.key, form);
      if (S.sid !== sid) return r.form;
      S.form = r.form;
      fixKept(sid, r.form);
      if (S.panel) S.panel.setForm(r.form);
      fillLive();
      return r.form;
    },
    close: saved => {
      closeWording();
      if (saved) toast(t("svp.fix.done"));
      $("#editBtn").focus();
    },
  });
  card.scrollIntoView({ block: "nearest" });
}
$("#fixWords").addEventListener("click", openWording);

/** Leaving a survey: stop its panel (timers) and give the page back to experiments. */
function closePanel() {
  if (S.panel) S.panel.destroy();
  S.panel = null;
  S.survey = false;
  S.form = null;
  $("#surveyCard").replaceChildren();
  surveyLayout(false);
}

/** The survey's name: its own title, or "Surveys and quizzes". */
const surveyName = () => (S.form && S.form.title) || t("sv.name");

/** The Moodle notice of a survey (no time or equipment lines), in the language of the student page
 *  (survey/publish.js makes it, as for AI agents and the command line). */
function surveyNotice(cfg, l) {
  return noticeOf({
    words: (k, v) => tIn(l, k, v),
    quiz: !!(S.form && S.form.quiz && S.form.quiz.on),
    title: (S.form && S.form.title) || "",
    classTitle: cfg.title || "",
    url: studentLink(S.sid),
    code: S.sid,
  });
}

/** A few lines for Moodle or another LMS, in the language of the student page. */
function noticeText() {
  const cfg = (S.info && S.info.config) || {};
  const l = cfg.lang || lang();
  if (S.survey) return surveyNotice(cfg, l);
  const title = tIn(l, `exp.${S.exp}.title`);
  const lines = [
    cfg.title ? tIn(l, "notice.headClass", { title, cls: cfg.title }) : tIn(l, "notice.head", { title }),
    tIn(l, "notice.url", { url: studentLink(S.sid) }),
    tIn(l, "notice.code", { code: S.sid }),
    tIn(l, "notice.time", { n: S.meta.minutes }),
    tIn(l, "notice.needs", { needs: tIn(l, "needs." + S.meta.needs) }),
    tIn(l, "notice.send"),
  ];
  const mode = cfg.link && cfg.link.mode;
  if (mode === "gform" || mode === "page") lines.push(tIn(l, "notice.form"));
  return lines.join("\n");
}

function fillLive() {
  if (!S.meta && !S.survey) return;
  const cfg = S.info.config || {};
  if (S.survey) {
    const name = surveyName();
    $("#liveTitle").textContent = cfg.title || name;
    $("#liveSub").textContent = cfg.title ? name : S.form && S.form.title ? t("sv.name") : "";
    $("#editBtn").textContent = t("svp.edit");
    if (!$("#editCard").hidden) drawEdit();
    document.title = plain(`${t("share.liveEyebrow")} ${S.sid} | ${cfg.title || name}`);
  } else {
    const title = t(`exp.${S.exp}.title`);
    $("#liveTitle").textContent = cfg.title || title;
    $("#liveSub").textContent = cfg.title ? title : t(`exp.${S.exp}.lead`);
    document.title = plain(`${t("share.liveEyebrow")} ${S.sid} | ${title}`);
  }
  const open = S.info.open !== false;
  const chip = $("#openChip");
  chip.className = "chip " + (open ? "ok" : "mute");
  chip.textContent = open ? t("share.isOpen") : t("share.isClosed");
  $("#toggleOpen").textContent = open ? t("share.stop") : t("share.reopen");
  const n = S.items.size, off = [...S.items.values()].filter(i => i.omit).length;
  $("#countN").textContent = n;
  $("#countLabel").textContent = t("share.countLabel", { n });
  $("#bigCount").textContent = n;
  $("#bigCountLabel").textContent = t("share.countLabel", { n });
  const last = Math.max(0, ...[...S.items.values()].map(i => i.updated_at));
  const part = S.survey && S.panel ? S.panel.parts() : 0;          // answers up to a section that students wait for
  $("#lastAt").textContent = n ? [t("share.lastAt", { time: fmtTime(last) }), part ? t("svp.partCount", { n: part }) : "", off ? t("share.offCount", { n: off }) : ""].filter(Boolean).join(" · ")
    : t(S.survey ? "svp.waiting" : "share.waiting");
  $("#hideChart").textContent = S.hidden ? t("share.showChart") : t("share.hideChart");
  $("#expiry").textContent = t("share.expiry", { date: fmtDate(S.info.expires_at, { year: "numeric", month: "short", day: "numeric" }) });
  $("#peopleBox summary span").textContent = t(S.survey ? "svp.peopleN" : "share.peopleN", { n });
  copyable($("#noticeText"), noticeText());
  renderPeople();
}

function stopPolling() {
  clearTimeout(S.timer);
  S.timer = 0;
}

/** Ask for new results. Every 5 s while results keep coming, every 15 s when quiet, paused in a hidden tab. */
async function poll(now = false) {
  stopPolling();
  if (S.view !== "live" || !S.sid) return;
  if (document.hidden) return;
  if (S.polling) return;
  S.polling = true;
  try {
    // A survey's questions come with the first reply (since 0); if they are missing, ask once more from the start.
    let since = S.since;
    if (S.survey && !S.form && since > 0 && !S.formAsked) { S.formAsked = true; since = 0; }
    const r = await api.results(S.sid, S.key, since);
    $("#connMsg").hidden = true;
    S.info = { config: r.config, open: r.open, expires_at: r.expires_at };
    if (S.survey && r.form && !S.form) S.form = r.form;
    const title = S.survey ? r.config.title || (S.form && S.form.title) || "" : r.config.title;
    updateSession(S.sid, { title, expires_at: r.expires_at, n: r.devices });
    if (!S.kept && (S.form || !S.survey)) {
      // Its copy for another year, once each time the page is opened (js/kept.js)
      const m = findSession(S.sid);
      S.kept = true;
      if (m) keepHandout({ sid: S.sid, exp: S.exp, ...r.config, form: S.form, days: daysOf(m, r.expires_at), at: m.created_at });
    }
    let changed = false;
    for (const it of r.items) {
      const old = S.items.get(it.device);
      if (!old || old.updated_at !== it.updated_at || old.omit !== it.omit) { S.items.set(it.device, it); changed = true; }
    }
    S.since = Math.max(0, r.now - 5000);   // overlap a little, in case a result arrived while we read
    if (changed) S.lastChange = Date.now();
    if (S.survey && S.panel) S.panel.server({ form: S.form, opened: r.opened, pubAt: r.pub_at, items: S.items });
    fillLive();
    if (changed || now) draw();
  } catch (e) {
    if (e.code === "bad_key" || e.code === "not_found") {
      forgetSession(S.sid);
      message(t("share.gone"));
      showOnly("");
      S.polling = false;
      return;
    }
    const m = $("#connMsg");
    m.hidden = false;
    m.textContent = t("share.connLost");
  }
  S.polling = false;
  const quiet = Date.now() - S.lastChange > 60000;
  S.timer = setTimeout(poll, quiet ? 15000 : 5000);
}

function currentRecs() {
  if (S.view === "paste") return S.pasteRecs || [];
  return [...S.items.values()].filter(i => !i.omit).map(i => S.spec.parse(i.value)).filter(Boolean);
}

function draw() {
  // A survey: its panel counts and draws (only when the responses changed).
  if (S.survey) { if (S.view === "live" && S.panel) S.panel.refresh(S.items); return; }
  if (!S.spec || (S.view !== "live" && S.view !== "paste")) return;
  const recs = currentRecs();
  S.recs = recs;
  const has = recs.length > 0;
  // Results the chart cannot use (sent before an experiment changed its measurement): say so, rather than drop them
  const unread = S.view === "live" ? [...S.items.values()].filter(i => !i.omit).length - recs.length : 0;
  S.unread = unread ? t("share.unread", { n: unread }) : "";
  $("#emptyMsg").textContent = S.unread || t("share.empty");
  $("#emptyMsg").hidden = has || S.hidden;
  $("#hiddenMsg").hidden = !S.hidden;
  $("#chartArea").hidden = !has || S.hidden;
  if (!has || S.hidden) return;
  const st = summarize(recs, S.spec, t);
  const w = $("#chart").getBoundingClientRect().width || 700;
  $("#chart").innerHTML = chartSvg(recs, st, S.spec, { width: w, t, pal: palette() });
  $("#chart").setAttribute("aria-label", t("share.chartAria", { n: recs.length }));
  $("#chartNote").textContent = [...chartNotes(S.spec, recs.length, t), S.unread].filter(Boolean).join(t("share.sp"));
  S.auto = classWords(st, S.spec, t);
  drawWords();
  // Presented × answered (sound localization)
  const mxOn = !!S.spec.chart.matrix;
  $("#matrixArea").hidden = !mxOn;
  if (mxOn) {
    const mat = matrixOf(recs, S.spec);
    const any = Object.values(mat).some(d => d.n);
    $("#matrixArea").hidden = !any;
    if (any) $("#matrix").innerHTML = matrixSvg(mat, S.spec, { width: $("#matrix").getBoundingClientRect().width || w, t, pal: palette() });
  }
  renderTable(st);
}

/** 結果の説明: the sentences of the experiment, or what the teacher wrote in their place (for a handout: kept in this browser). */
const noteKey = sid => "pc.report." + sid;
function drawWords() {
  if (!S.words) {
    const key = S.view === "live" ? noteKey(S.sid) : "", kept = key ? store.get(key, null) : null;
    if (kept && typeof kept.note === "string") S.note = kept.note;
    S.words = resultWords({ name: "words", ui: S.wordsUi, auto: () => S.auto, get: () => S.note,
      set: s => { S.note = s; if (key && s) store.set(key, { note: s }); else if (key) store.del(key); } });
    $("#summary").replaceChildren(S.words.node);
  }
  S.words.draw();
}

function renderTable(st) {
  const { head, rows } = classTable(st, S.spec, t);
  $("#tbl thead").replaceChildren(el("tr", {}, head.map(h => el("th", { text: h }))));
  $("#tbl tbody").replaceChildren(...rows.map(r => el("tr", {}, r.map(c => (typeof c === "object"
    ? el("td", {}, c.text, el("span", { class: "stat", text: `(${c.note})` })) : el("td", { text: c }))))));
}

function renderPeople() {
  const list = [...S.items.values()].sort((a, b) => b.updated_at - a.updated_at);
  const survey = S.survey && S.panel;   // a survey response: how many questions were answered; opens to the answers
  $("#people").classList.toggle("sv-people", !!survey);
  $("#people").replaceChildren(...list.map(i => el("li", { class: i.omit ? "off" : "" },
    el("span", { class: "t", text: fmtTime(i.updated_at) }),
    survey ? S.panel.person(i) : el("span", { class: "v", title: i.value, text: i.value }),
    el("button", {
      class: "btn", type: "button", text: i.omit ? t("share.include") : t("share.exclude"),
      onclick: () => setOmit(i.device, !i.omit),
    }))));
}

async function setOmit(device, omit) {
  try {
    await api.exclude(S.sid, S.key, [device], omit);
    const it = S.items.get(device);
    if (it) it.omit = omit;
    fillLive();
    draw();
    poll();
  } catch (e) { toast(errorText(e)); }
}

$("#toggleOpen").addEventListener("click", async () => {
  try {
    const r = await api.update(S.sid, S.key, { open: !(S.info.open !== false) });
    S.info.open = r.open;
    fillLive();
    toast(r.open ? t("share.reopened") : t(S.survey ? "svp.stopped" : "share.stopped"));
  } catch (e) { toast(errorText(e)); }
});

$("#hideChart").addEventListener("click", () => { S.hidden = !S.hidden; fillLive(); draw(); });

$("#copyLink").addEventListener("click", () => copyFrom($("#studentUrl")));
$("#copyNotice").addEventListener("click", () => {
  copyable($("#noticeText"), noticeText());
  copyFrom($("#noticeText"));
});
$("#copyAdmin").addEventListener("click", async () => {
  // Shown in the session box as well, so the teacher can see what was copied.
  $("#adminUrl").textContent = adminLink();
  if (!(await copyText(adminLink()))) {
    $("#aboutBox").open = true;
    $("#secretBox").hidden = false;
    $("#otherPc").setAttribute("aria-expanded", "true");
    selectText($("#adminUrl"));
    toast(t("share.copyHand"));
  } else toast(t("share.copied"));
});

$("#extend").addEventListener("click", async () => {
  try {
    const r = await api.update(S.sid, S.key, { days: 30 });
    S.info.expires_at = r.expires_at;
    updateSession(S.sid, { expires_at: r.expires_at });
    fillLive();
    toast(t("share.extended"));
  } catch (e) { toast(errorText(e)); }
});

// Deleting asks once more, inside the page.
let pendingDelete = "";
function askDelete(what) {
  pendingDelete = what;
  $("#confirmText").textContent = what === "session" ? t("share.askSession") : t("share.askResults", { n: S.items.size });
  $("#confirmYes").textContent = what === "session" ? t("share.delSession") : t("share.delResults");
  $("#confirmBox").hidden = false;
  $("#confirmNo").focus();
}
$("#delResults").addEventListener("click", () => askDelete("results"));
$("#delSession").addEventListener("click", () => askDelete("session"));
$("#confirmNo").addEventListener("click", () => { $("#confirmBox").hidden = true; });
$("#confirmYes").addEventListener("click", async () => {
  const what = pendingDelete;
  $("#confirmBox").hidden = true;
  try {
    await api.remove(S.sid, S.key, what);
    if (what === "session") {
      forgetSession(S.sid);
      store.del(noteKey(S.sid));
      if (S.panel) S.panel.forget();   // a survey: this browser's categories, picks and summaries too
      stopPolling();
      toast(t("share.deletedSession"));
      await sleep(600);
      location.href = HOME;
    } else {
      S.items = new Map();
      S.since = 0;
      fillLive();
      draw();
      toast(t("share.deletedResults"));
    }
  } catch (e) { toast(errorText(e)); }
});

$("#otherPc").addEventListener("click", () => {
  const box = $("#secretBox");
  box.hidden = !box.hidden;
  $("#otherPc").setAttribute("aria-expanded", String(!box.hidden));
  $("#adminUrl").textContent = adminLink();
});
$("#copyAdmin2").addEventListener("click", () => copyFrom($("#adminUrl")));

// Saving
const stamp = () => {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};
/** 結果のまとめ: the chart, the table and the result in words, in one picture to share with the class. */
$("#saveReport").addEventListener("click", async () => {
  const recs = S.recs;
  if (!recs.length) return;
  const cls = (S.view === "live" && S.info && S.info.config && S.info.config.title) || "", title = t(`exp.${S.exp}.title`);
  const times = S.view === "live" ? [...S.items.values()].filter(i => !i.omit).map(i => i.updated_at) : [Date.now()];
  try {
    const png = await svgToPng(classReport(recs, S.spec, t, {
      eyebrow: cls || t("share.results"), title,
      sub: [[daysText(times, lang()), t("rep.people", { n: recs.length })].join(lang() === "ja" ? "　" : " · ")],
      summary: sentencesOf(S.note, S.auto), more: [S.unread].filter(Boolean),
    }));
    saveBlob(png, fileName([cls, title, t("rep.file"), stamp().slice(0, 8)], "png"));
    toast(DEMO ? t("demo.saveNote") : t("share.saved"));
  } catch { toast(t("err.other", { code: "png" })); }
});
$("#savePng").addEventListener("click", async () => {
  const recs = S.recs;
  if (!recs.length) return;
  const st = summarize(recs, S.spec, t);
  try {
    const png = await svgToPng(chartSvg(recs, st, S.spec, { width: 760, t, pal: LIGHT }));
    saveBlob(png, `${S.exp}_class_${stamp()}.png`);
    toast(DEMO ? t("demo.saveNote") : t("share.saved"));
  } catch { toast(t("err.other", { code: "png" })); }
});
$("#saveCsv").addEventListener("click", () => {
  const recs = S.recs;
  if (!recs.length) return;
  const st = summarize(recs, S.spec, t);
  const q = v => { const s = v == null ? "" : plain(String(v)); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [[t("csv.exp"), t(`exp.${S.exp}.title`)], [t("csv.n"), recs.length], [t("csv.when"), new Date().toISOString()], []];
  const ch = S.spec.chart, ans = ch.answers || [];
  if (st.grid) {
    lines.push([t(ch.yLabel), t(ch.xLabel), t("tbl.n"), ...ans.map(a => t(a.label)), ...ans.map(a => t(a.label) + " (%)")]);
    for (const r of st.grid) lines.push([r.y, r.x, r.n, ...r.c, ...r.c.map(v => (r.n ? (v / r.n * 100).toFixed(1) : ""))]);
  } else {
    lines.push([t("tbl.cond"), t("tbl.n"), t("tbl.value"), t("csv.stat"), t("csv.ciLo"), t("csv.ciHi"), t("csv.min"), t("csv.max")]);
    for (const sr of ch.series) for (const r of st[sr.id]) {
      lines.push([sr.single ? t(sr.label) : (sr.label ? t(sr.label) + " · " : "") + r.label, r.n, r.v, t("stat." + (sr.stat || ch.stat)), r.ciLo, r.ciHi, r.min, r.max]);
    }
  }
  // One person per line: the result as sent, and for a grid each answer in words as well
  const cells = st.grid || [];
  const words = v => {
    const rec = cells.length ? S.spec.parse(v) : null;
    return cells.map(r => { const a = rec && ans.find(q => q.id === (rec.grid[r.y] || {})[r.x]); return a ? t(a.label) : ""; });
  };
  lines.push([], [t("csv.each")], [t("csv.no"), t("csv.value"), ...cells.map(r => r.label)]);
  const values = S.view === "paste" ? (S.pasteValues || []) : [...S.items.values()].filter(i => !i.omit).map(i => i.value);
  values.forEach((v, i) => lines.push([i + 1, v, ...words(v)]));
  const csv = "\ufeff" + lines.map(r => r.map(q).join(",")).join("\r\n") + "\r\n";
  saveBlob(new Blob([csv], { type: "text/csv" }), `${S.exp}_class_${stamp()}.csv`);
  toast(DEMO ? t("demo.saveNote") : t("share.saved"));
});

// Pretend students (trial version only)
function rng() {
  return {
    normal(m, sd) { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); },
    chance: p => Math.random() < p,
  };
}
$("#addSamples").addEventListener("click", async () => {
  const b = $("#addSamples");
  b.disabled = true;
  try {
    for (let i = 0; i < 5; i++) {
      // a survey: random answers that pass the survey's own checks (js/survey/panel.js)
      const value = S.survey ? S.panel && S.panel.sample() : S.spec.sample(rng());
      if (value) await api.submit(S.sid, "sample-" + randomId(6), value);
    }
    await poll(true);
  } catch (e) { toast(errorText(e)); }
  b.disabled = false;
});

// ---------------------------------------------------------------- projector view
let bigUrl = "";
function openBig(url, title, code, count) {
  bigUrl = url;
  $("#bigQr").innerHTML = qrSvg(url, { label: t("share.qrLabel") });
  $("#bigTitle").textContent = title;
  $("#bigUrl").textContent = url;
  $("#bigCode").parentElement.hidden = !code;
  $("#bigCode").textContent = code;
  $("#bigCount").parentElement.hidden = count == null;
  $("#overlay").hidden = false;
  $("#bigClose").focus();
  document.documentElement.requestFullscreen?.().catch(() => {});
}
function closeBig() {
  if ($("#overlay").hidden) return;
  $("#overlay").hidden = true;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
$("#bigBtn").addEventListener("click", () => {
  const cfg = (S.info && S.info.config) || {};
  openBig(studentLink(S.sid), cfg.title || (S.survey ? surveyName() : t(`exp.${S.exp}.title`)), S.sid, S.items.size);
});
$("#bigClose").addEventListener("click", closeBig);
addEventListener("keydown", e => { if (e.key === "Escape") closeBig(); });
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && !$("#overlay").hidden && bigUrl) { /* stay open; Esc closes */ } });

// ---------------------------------------------------------------- 3. paste (no server)
async function showPaste(id) {
  S.exp = id;
  S.meta = byId(id);
  S.spec = await loadSpec(id);
  S.pasteRecs = null;
  S.hidden = false;
  showOnly("paste");
  pasteLayout(true);
  refreshTexts();
  draw();
}

/** The paste view reuses the results card of the live view, without the QR code and the count. */
function pasteLayout(on) {
  if (on) { $("#live").hidden = false; $("#packTabs").hidden = true; }
  for (const sel of ["#live .live-head", "#live .share-grid", "#peopleBox", "#aboutBox", "#countCard", "#hideChart"]) $(sel).hidden = on;
}
$("#pasteGo").addEventListener("click", () => {
  const text = $("#pasteIn").value;
  const msg = $("#pasteMsg");
  if (!text.trim()) { msg.textContent = t("share.pasteEmpty"); return; }
  const c = collectTable(text, S.spec, resultRegex(S.exp));
  if (!c.recs.length) { msg.className = "hint err-text"; msg.textContent = t("share.pasteNone"); S.pasteRecs = []; draw(); return; }
  const notes = [];
  if (c.skipped) notes.push(t("share.pasteSkipped", { n: c.skipped }));
  if (c.bad) notes.push(t("share.pasteBad", { n: c.bad }));
  if (c.other) notes.push(t("share.pasteOther", { n: c.other }));
  if (c.dup > 0) notes.push(t("share.pasteDup", { n: c.dup, id: c.idName }));
  msg.className = "hint";
  msg.textContent = t("share.pasteRead", { n: c.recs.length }) + (notes.length ? " " + t("share.pasteUnused", { list: notes.join(t("share.listJoin")) }) : "")
    + (c.hasId ? "" : " " + t("share.pasteNoId"));
  S.pasteRecs = c.recs;
  S.pasteValues = c.values;
  draw();
});

// ---------------------------------------------------------------- start (after every declaration above)
initLangButtons();
initThemeButton($("#themeBtn"));
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
addEventListener("hashchange", route);
addEventListener("langchange", () => {
  refreshTexts();
  S.words = null;   // made anew in this language
  draw();
  if (S.view === "pack" && packModule) packModule.then(m => m.onLang()).catch(() => {});
  if (S.view === "live" && !$("#packTabs").hidden) packTabs(S.sid);
});
let rz = 0;
addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(draw, 150); });
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", draw);
addEventListener("themechange", draw);
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.view === "live") poll(true); });
route();

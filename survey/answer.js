// The student page of a survey or quiz (survey/index.html).
//   survey/?s=<code>   (#s=<code> in the trial version) a class survey; the answers go to the teacher's results page.
//   survey/?preview=1  the teacher's preview of the form in localStorage "pc.survey.preview" (written by the editor):
//                      everything works except sending, which shows the result of the check instead.
//                      &from=<visit>: on a shared PC (js/shared-pc.js). The form comes from the editor's tab, and neither
//                      the form nor the answers are stored
// One page at a time (sections and jumps as in Google Forms), a check before Next and Send, sending that keeps
// trying until the answers arrive (as sendBox in js/exp-client.js), quiz marks, and the class results that the
// teacher lets students see. Those are fetched only while this page is on screen, every 5 s while they change and
// every 15–30 s when quiet, and no longer once the survey is closed: this keeps the server within its free daily
// request limit.
// The answers of a survey reach the teacher while they are given, question by question (live.js); the button at the end
// says that they are whole. Those of a quiz, and of a survey set to be sent all at once (form.send "end"), go with the
// button only.
// Before a section with `wait` (js/survey/form.js) this page waits (「しばらくお待ちください」) until the teacher opens that
// section on the results page. The answers so far are with the teacher then (where they go with the button, it reads
// 送信して次へ).
// Kept in this browser: pc.survey.ans.<code> (answers being written, and which of them the teacher has; .preview for the
// preview),
// pc.survey.sent.<code> ({ value, at, key? }: what was sent, when, and the quiz key if it came back),
// pc.dev.<code> (this device's anonymous id, also the seed of shuffled options) and pc.pending (answers not sent
// yet; the same list as js/exp-client.js). sessionStorage pc.survey.form.<code>: the questions, so that a reload
// on a poor connection still shows them.

import { t, plain, initLangButtons, fmtTime, lang } from "../js/i18n.js";
import { $, el, put, param, store, randomId, sleep } from "../js/util.js";
import { api, DEMO, HOME, retryable } from "../js/api.js";
import { joinClass, hideHomeLink, inSample, sampleStep } from "../js/exp-client.js";
import { addSurveyWords, addPageWords } from "../js/survey/words.js";
import {
  SURVEY, FormError, cleanForm, sectionsOf, pathOf, shownQuestions, checkAnswers, checkPart, checkLive, sendsLive, scoreOf,
  parseValue, questions, isQuestion, itemById, answerKey, previewForm, waitsOf, heldAt, LIMITS,
} from "../js/survey/form.js";
import { liveSender } from "./live.js";
import { keepLooking } from "../js/wait.js";
import { breakJa } from "../js/wrap-ja.js";
import { resultNode, answerText, fmtNum, growOn } from "../js/survey/charts.js";
import { itemNode, setError, focusQuestion, seededOrder, hashText, datePartial, otherBlank } from "./render.js";
import { mediaNode, stopMedia } from "./media.js";
import { startPress } from "./press.js";
import { SITE_ROOT } from "../config.js";
import ja from "./i18n/answer.ja.js";
import en from "./i18n/answer.en.js";

addSurveyWords();
addPageWords("sva.", ja, en);

const PREVIEW = param("preview") === "1";
// A step of the example 授業パック (the top page's 見本を試す: ?preview=1&p=sample, js/lesson-sample.js): a preview of the
// example's own survey that looks as it does for students, sending included; nothing leaves this browser.
const SAMPLE = inSample();
const AS_PREVIEW = PREVIEW && !SAMPLE;      // the editor's preview: its own words after "sending"
const PREVIEW_FORM = "pc.survey.preview";   // written by the editor
const FROM = AS_PREVIEW ? param("from") : null;       // … on a shared PC: the number of the teacher's visit
let given = null, writing = null;           // FROM: the form, and the answers being written
const PENDING = "pc.pending";               // answers not sent yet (shared with js/exp-client.js)
// The server takes at most LIMITS.submitBytes per "send" request (BODY_LIMIT.submit in server/src/index.js).
// Japanese needs 3 bytes a character, so this is checked here as well as the 8,000-character limit.
const SUBMIT_BYTES = LIMITS.submitBytes;
const NO_PUB = 999_999_999_999_999;         // api.view "since": what is open, without the class results
// Problems that checkAnswers names and js/survey/i18n words (sv.err.*) …
const ERR_CODES = new Set(["required", "bad", "too_long", "number", "int", "min", "max", "length_min", "length_max",
  "email", "url", "regex", "contains", "not_contains", "pick_min", "pick_max", "row_required", "col_once"]);
// … and the ones for which the teacher's own message (valid.msg) is shown instead
const VALID_CODES = new Set(["number", "int", "min", "max", "length_min", "length_max", "email", "url", "regex", "contains", "not_contains"]);

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const app = $("#app");

const S = {
  mode: "loading",     // loading | form | done | closed | nocode | gone | offline | notsurvey | badform | nopreview
  sid: "", device: "", seed: "",
  info: null, form: null, fp: "", open: true, offline: false, formErr: "",
  answers: {},         // raw answers, as the controls hold them (render.js)
  page: 0,             // index into sectionsOf(form)
  errors: {},          // { <question id> | "form": code } shown now
  sendState: "idle",   // idle | sending | slow | waiting | closed | gone | locked | bad | large | full
  confirm: false,      // the quiz's "answers cannot be changed after sending" question is on screen
  sent: null,          // { value, at, key? } sent from this device
  opened: {},          // the sections the teacher has opened: { <section id>: 1 } (in the preview: gone past)
  hold: -1,            // the page this student waits for now, or -1
  part: "",            // the answers sent on the way to it: "" | sending | sent | waiting | bad | full
  writing: null,       // { id, before }: the question whose text box is being written in, and its answer before that
  no: 0, there: "",    // the number of the last answers sent while they are given; which the teacher has ("": not known)
  editing: false,      // changing answers that were sent
  checked: null,       // preview: { value, at } after a check that passed
  pub: null, pubAt: 0, gone: false,   // the class results students may see (api.view)
  lesson: null,        // the 授業パック this page was opened in (?p=: js/lesson-bar.js openLesson), or null
};
let nodes = new Map();   // question id → its element on the page now
let refs = {};           // parts painted again without drawing the whole page
let sending = false;
let live = null;         // sends the answers while they are given (live.js), where they go that way

const ansKey = () => "pc.survey.ans." + (SAMPLE ? "sample" : PREVIEW ? "preview" : S.sid);
const sentKey = () => "pc.survey.sent." + S.sid;
const onceQuiz = () => !!(S.form && S.form.quiz && S.form.quiz.on && S.form.quiz.show === "submit");
const fingerprint = form => hashText(JSON.stringify(form)).toString(36);

// ---------------------------------------------------------------- opening

/** This device's anonymous id for one class (the same as js/exp-client.js). */
function deviceFor(sid) {
  const k = "pc.dev." + sid;
  let d = store.get(k);
  if (typeof d !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(d)) { d = randomId(12); store.set(k, d); }
  return d;
}

const cacheKey = () => "pc.survey.form." + S.sid;
function writeCache(info) {
  try { sessionStorage.setItem(cacheKey(), JSON.stringify({ exp: info.exp, config: info.config, open: info.open, form: info.form, opened: info.opened })); } catch { /* full or blocked */ }
}
function readCache() {
  try { return JSON.parse(sessionStorage.getItem(cacheKey()) || "null"); } catch { return null; }
}

/** Answers kept for a form that has changed since (the preview): drop those that no longer fit their question. */
function dropStale(form, a) {
  const out = {};
  for (const q of questions(form)) {
    if (!Object.prototype.hasOwnProperty.call(a, q.id)) continue;
    const one = { v: 1, title: "", quiz: { on: false, show: "teacher" }, items: [q] };
    if (checkAnswers(one, { [q.id]: a[q.id] }).errors[q.id] !== "bad") out[q.id] = a[q.id];
  }
  return out;
}

/** The answers being written, from this browser. true when there were some. */
function restore() {
  const rec = FROM ? writing : store.get(ansKey(), null);
  if (!isObj(rec) || !isObj(rec.a)) return false;
  S.answers = rec.f === S.fp ? { ...rec.a } : dropStale(S.form, rec.a);
  S.page = Number.isInteger(rec.p) && rec.p >= 0 ? rec.p : 0;
  S.no = Number.isInteger(rec.n) && rec.n > 0 ? rec.n : 0;
  S.there = typeof rec.h === "string" ? rec.h : "";
  return true;
}

let saveTimer = 0;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 300); }
function saveNow() {
  clearTimeout(saveTimer);
  if (!S.form || !(PREVIEW || S.sid)) return;
  const rec = { a: S.answers, p: S.page, f: S.fp, at: Date.now(), ...(S.no ? { n: S.no, h: S.there } : {}) };
  if (FROM) writing = rec; else store.set(ansKey(), rec);
}

function loadClass(c) {
  if (!c) { S.mode = "nocode"; return; }
  S.sid = c.sid;
  if (c.problem === "gone") { S.mode = "gone"; return; }
  let info = c.info;
  if (c.problem === "offline" || !info) {
    info = readCache();
    if (!info) { S.mode = "offline"; return; }
    S.offline = true;
  }
  if (info.exp !== SURVEY) { S.mode = "notsurvey"; return; }
  try {
    S.form = cleanForm(info.form);
  } catch (e) {
    S.mode = "badform";
    S.formErr = e instanceof FormError ? e.code : "bad_form";
    return;
  }
  S.info = info;
  S.open = info.open !== false;
  S.opened = isObj(info.opened) ? info.opened : {};
  if (!S.offline) writeCache(info);
  S.device = deviceFor(S.sid);
  S.seed = S.device;
  S.fp = fingerprint(S.form);
  const had = restore();
  const sent = store.get(sentKey(), null);
  S.sent = isObj(sent) && typeof sent.value === "string" && Number.isFinite(sent.at) ? sent : null;
  if (S.sent && !had) S.answers = parseValue(S.sent.value) || {};
  if (S.sent) {
    // Sent before: the confirmation and the results, unless the answers were changed afterwards (and may be sent again)
    const same = checkAnswers(S.form, S.answers).value === S.sent.value;
    S.mode = !S.open || same || onceQuiz() ? "done" : "form";
  } else S.mode = S.open ? "form" : "closed";
  if (S.mode === "form") findPage();
  setupLive();
}

function loadPreview() {
  const raw = SAMPLE ? S.lesson && S.lesson.form() : FROM ? given : store.get(PREVIEW_FORM, null);
  S.form = null;
  if (!raw) { S.mode = "nopreview"; return; }
  try {
    S.form = previewForm(cleanForm(raw));
  } catch (e) {
    S.mode = "badform";
    S.formErr = e instanceof FormError ? e.code : "bad_form";
    return;
  }
  S.open = true;
  // As in Google Forms, the preview shuffles options again on every load.
  S.seed = S.seed || "preview:" + randomId(6);
  S.fp = fingerprint(S.form);
  restore();
  S.mode = "form";
  // The example pack: "sent" before in this tab, as a class survey that was sent
  const sent = SAMPLE ? S.lesson.record() : null;
  if (sent) {
    S.checked = sent;
    S.answers = parseValue(sent.value) || {};
    S.mode = "done";
  } else findPage();
  setupLive();
}

// ---------------------------------------------------------------- drawing

function draw(opts = {}) {
  stopMedia();
  clearTimeout(goingOn);
  nodes = new Map();
  refs = {};
  setTitle();
  paintBanner();
  paintFooter();
  if (S.mode !== "form") pageAt = null;
  if (S.mode === "form") drawForm(opts);
  else if (S.mode === "done") drawDone(opts);
  else drawMessage();
}

function setTitle() {
  const name = S.form ? S.form.title || t("sva.untitled") : t("sva.pageTitle");
  document.title = plain(`${name} | ${t("site.page")}`);
}

/** The orange notice at the top (like classBanner in js/exp-client.js, in survey words). Not inside a 授業パック:
 *  its stepper under the header says which class this is. */
function paintBanner() {
  const b = $("#classBanner");
  const on = !PREVIEW && !!S.form && S.mode === "form" && !S.lesson;
  b.hidden = !on;
  if (!on) return;
  const title = S.info && S.info.config && S.info.config.title, named = title && title !== S.form.title;
  b.textContent = t("sva.cls.banner" + (named ? "Title" : ""), { title }) + (lang() === "ja" ? "" : " ")
    + t(S.sent ? "sva.cls.howSent" : goesLive() ? "sva.cls.howLive" : "sva.cls.how");
}

/** The footer says when answers leave this browser: as they are given, or with the button (with waiting pages, also on
 *  the way into one). */
function paintFooter() {
  const p = $("footer.site p[data-i18n]"), key = goesLive() ? "sva.footerLive" : S.form && waitsOf(S.form).length ? "sva.footerWait" : "sva.footer";
  if (!p || p.dataset.i18n === key) return;
  p.dataset.i18n = key;
  p.textContent = t(key);
}

function setupHeader(c) {
  $("#previewBanner").hidden = !AS_PREVIEW;         // the example pack has its own note (js/lesson-bar.js)
  if (!DEMO) return;
  $("#demoBanner").hidden = false;
  // Inside the trial viewer, folders do not open their index.html by themselves.
  for (const a of document.querySelectorAll('header a[href="../"]')) a.href = HOME;
  const back = $("#demoBack");
  if (c && c.sid && back) {
    back.hidden = false;
    back.replaceChildren(el("a", { href: new URL(`share.html#open=${c.sid}`, SITE_ROOT).href, "data-i18n": "demo.back", text: t("demo.back") }));
  }
}

/** Pages with no questions: loading, problems, closed. */
function drawMessage() {
  const m = S.mode;
  let title = t("sva.pageTitle"), text = "", ugc = false;
  const acts = [];
  if (m === "loading") text = t("sva.loading");
  else if (m === "nocode") {
    text = t("sva.nocode");
    acts.push(el("a", { class: "btn", href: HOME + "#join", text: t("sva.joinCode") }));
  } else if (m === "gone") text = t("sva.cls.gone");
  else if (m === "offline") {
    text = t("sva.cls.offline");
    acts.push(el("button", { class: "btn primary", type: "button", text: t("sva.reload"), onclick: () => location.reload() }));
  } else if (m === "notsurvey") {
    text = t("sva.notSurvey");
    acts.push(el("a", { class: "btn primary", href: HOME + (DEMO ? "#s=" : "?s=") + S.sid, text: t("sva.openExp") }));
  } else if (m === "badform") {
    text = PREVIEW ? t("sva.preview.bad", { why: plain(t("sv.formErr." + S.formErr)) }) : t("sv.formErr.bad_form");
  } else if (m === "nopreview") text = t("sva.preview.none");
  else if (m === "closed") {
    title = S.form.title || t("sva.untitled");
    ugc = !!S.form.title;
    text = t("sva.closed") + (S.there && goesLive() ? (lang() === "ja" ? "" : " ") + t("sva.closedLive") : "");
  }
  put(app, el("section", { class: "card sva-msg" },
    el("h1", { class: ugc ? "ugc" : null, text: title }),
    el("p", { class: m === "loading" ? "status" : null, text }),
    acts.length ? el("div", { class: "row" }, acts) : null),
  // Inside a 授業パック: this step can no longer be answered, so on to the next one.
  S.lesson && (m === "closed" || m === "gone") ? S.lesson.next() : null);
}

/** The title card: the form's title on every page; its description and notes on the first. */
function headCard(first) {
  const f = S.form;
  const card = el("section", { class: "card sva-head" },
    el("h1", { class: f.title ? "ugc" : null, id: "formTitle", tabindex: "-1", text: f.title || t("sva.untitled") }));
  if (!first) return card;
  if (f.desc) card.append(el("p", { class: "sva-desc ugc", text: f.desc }));
  if (questions(f).some(q => q.required)) card.append(el("p", { class: "hint" }, el("span", { class: "sva-req", text: "*" }), " " + t("sva.reqNote")));
  if (f.quiz.on) card.append(el("p", { class: "sva-quiznote", text: t(f.quiz.show === "submit" ? "sva.quiz.noteSubmit" : "sva.quiz.noteTeacher") }));
  // How the answers are sent stands in the notice at the top; where there is none (授業パック, the preview), here.
  if (livePage() && $("#classBanner").hidden) card.append(el("p", { class: "hint", "data-testid": "live-note", text: t("sva.live.note") }));
  return card;
}

/** Notes above the questions: a poor connection, or answers already sent that are being changed. */
function formNotes() {
  const list = [];
  if (S.offline) list.push(el("p", { class: "banner sva-note", text: t("sva.cls.offlineCached") }));
  if (!PREVIEW && S.sent) {
    const time = fmtTime(S.sent.at);
    list.push(el("div", { class: "banner sva-note" },
      el("span", { text: t(S.editing ? "sva.edit.note" : "sva.changed", { time }) }),
      el("button", { class: "btn quiet", type: "button", text: t("sva.edit.cancel"), onclick: cancelEdit })));
  }
  return list.length ? el("div", { class: "sva-notes" }, list) : null;
}

/** The page this student is on: on the way through the answers so far, and not past a section that is not open yet. */
function findPage() {
  const path = currentPath();
  if (!path.includes(S.page)) S.page = path[0];
  S.hold = S.sent ? -1 : heldAt(S.form, path, S.page, S.opened);       // (changing sent answers: this way was open before)
  if (S.hold >= 0) S.page = S.hold;
  return path;
}

let pageAt = null;                                                     // the page on the screen (a waiting page stands before its section)
/** " next" or " back": which way to go to the page that is drawn now; "" for the same page again (css/feel.css). */
function turn(at) {
  const from = pageAt;
  pageAt = at;
  return from == null || from === at ? "" : at > from ? " next" : " back";
}
function drawForm({ focus = "" } = {}) {
  const secs = sectionsOf(S.form);
  const path = findPage();
  if (S.hold >= 0) { drawWait({ focus }); return; }
  const sec = secs[S.page];
  const first = S.page === path[0];
  const ctx = {
    t, lang: lang(),
    get: id => S.answers[id],
    set: onAnswer,
    order: (q, list) => (q.shuffle ? seededOrder(list, `${S.seed}:${q.id}`) : list),
    media: m => mediaNode(m, t),
  };
  const page = el("div", { class: "sva-page" + turn(S.page + 0.5) });
  if (!first && (sec.title || sec.desc)) {
    page.append(el("section", { class: "card sva-sec" },
      sec.title ? el("h2", { class: "ugc", id: "secTitle", tabindex: "-1", text: sec.title }) : null,
      sec.desc ? el("p", { class: "ugc", text: sec.desc }) : null));
  }
  // Kept in the page while empty, so screen readers announce it when a check fills it.
  refs.summary = el("p", { class: "sva-summary", role: "alert" });
  page.append(refs.summary);
  for (const it of sec.items) {
    const node = itemNode(it, ctx);
    if (!node) continue;
    if (isQuestion(it)) nodes.set(it.id, node);
    page.append(node);
  }
  put(app, headCard(first), formNotes(), page, liveLine(), navBar());
  for (const [id, node] of nodes) if (S.errors[id]) setError(node, errorText(id));
  paintSummary();
  paintConfirm();
  paintStatus();
  paintLive();
  if (live) live.change();                                             // (no longer waiting for the section: said, too)
  if (focus === "page") toPageTop();
  else if (focus === "error") toFirstError();
}

/** 「しばらくお待ちください」 before a section that the teacher has not opened yet. */
function drawWait({ focus = "" } = {}) {
  const sec = sectionsOf(S.form)[S.page], name = lang() === "ja" ? breakJa(sec.title) : sec.title;
  const button = (cls, key, testid, onclick) => el("button", { class: "btn " + cls, type: "button", "data-testid": testid, onclick }, t(key));
  refs.part = el("p", { class: "sva-wait-part", role: "status", "aria-live": "polite", "data-testid": "wait-part" });
  refs.waitNext = el("p", { class: "lesson-wait-next", role: "status", "aria-live": "polite", "data-testid": "wait-next" },
    name ? t("sva.wait.next", { name }) : t("sva.wait.nextPage"));
  refs.wait = el("section", { class: "card lesson-wait sva-wait" + turn(S.page), "aria-labelledby": "waitTitle", "data-testid": "survey-wait" },
    S.open ? el("div", { class: "wait-dots", "aria-hidden": "true" }, el("span"), el("span"), el("span")) : null,
    el("h2", { id: "waitTitle", tabindex: "-1", text: t(S.open ? "lesson.wait.title" : "sva.wait.over") }),
    S.open && sec.note ? el("p", { class: "lesson-wait-note ugc", "data-testid": "wait-note", text: sec.note }) : null,
    S.open ? refs.waitNext : null,
    refs.part,
    el("div", { class: "row lesson-wait-acts" },
      AS_PREVIEW ? button("primary", "sva.wait.previewGo", "wait-preview-go", () => { S.opened = { ...S.opened, [sec.id]: 1 }; draw({ focus: "page" }); }) : null,
      S.open ? button("soft", "sva.wait.back", "wait-back", goBack) : null,
      PREVIEW ? null : button("quiet", "lesson.wait.check", "wait-check", () => watch.ask())),
    S.open ? el("p", { class: "hint", text: t(AS_PREVIEW ? "sva.wait.preview" : "lesson.wait.hint") }) : null);
  put(app, headCard(false), formNotes(), refs.wait, S.lesson && !S.open ? S.lesson.next() : null);
  paintPart();
  if (focus === "page") toPageTop();
}

/** Did the answers so far reach the teacher? */
function paintPart() {
  if (!refs.part) return;
  if (livePage()) S.part = AS_PREVIEW ? "" : { going: "sending", ok: "sent", waiting: "waiting", full: "full", off: "off" }[live.state] || "";
  const key = { sending: "sva.wait.sending", sent: "sva.wait.sent", waiting: "sva.wait.retry", bad: "sva.status.bad", full: "sva.status.full", off: "sva.live.off" }[S.part] || "";
  refs.part.className = "sva-wait-part" + (S.part === "sent" ? " ok" : S.part === "waiting" ? " warn" : key && S.part !== "sending" ? " err" : "");
  refs.part.textContent = key ? t(key) : "";
}

function navBar() {
  refs.bar = el("span");
  refs.back = el("button", { class: "btn", type: "button", text: t("sva.back"), onclick: goBack });
  refs.pageNo = el("span", { class: "sva-pageno num" });
  refs.next = el("button", { class: "btn primary big sva-next", type: "button", onclick: () => (refs.next.dataset.act === "send" ? goSend() : goNext()) });
  refs.confirm = el("div", { class: "sva-confirm", hidden: true });
  // Sending news: kept in the page while empty, so that screen readers read it when it changes.
  refs.status = el("div", { class: "sva-status", role: "status", "aria-live": "polite" });
  return el("div", { class: "sva-nav" },
    el("div", { class: "sva-progress", "aria-hidden": "true" }, refs.bar),
    el("div", { class: "sva-nav-row" }, refs.back, refs.pageNo, refs.next),
    refs.confirm,
    refs.status);
}

/** Back, "page n of m" and Next (or Send on the last page). Jumps can change the pages still to come. */
function paintNav() {
  if (S.mode !== "form" || !refs.next) return;
  const several = sectionsOf(S.form).length > 1;
  const path = currentPath();
  const pos = Math.max(0, path.indexOf(S.page));
  const last = pos >= path.length - 1;
  const busy = S.sendState === "sending" || S.sendState === "slow";
  refs.back.hidden = pos === 0;
  refs.back.disabled = busy;
  refs.pageNo.hidden = !several;
  refs.bar.parentElement.hidden = !several;
  if (several) {
    refs.pageNo.textContent = t("sva.pageOf", { n: pos + 1, total: path.length });
    refs.bar.style.width = `${Math.round(((pos + 1) / path.length) * 100)}%`;
  }
  refs.next.dataset.act = last ? "send" : "next";
  refs.next.textContent = !last ? t(sendsPart(path[pos + 1]) ? "sva.nextSend" : "sva.next")
    : busy ? t("send.sending") : !PREVIEW && S.sent ? t("sva.resend") : t(livePage() ? "sva.sendDone" : "sva.send");
  refs.next.disabled = busy;
}

/** The quiz that shows its answers on sending takes one answer: ask once more, inside the page. */
function paintConfirm() {
  const box = refs.confirm;
  if (!box) return;
  box.hidden = !S.confirm;
  if (!S.confirm) { box.replaceChildren(); return; }
  box.replaceChildren(
    el("p", { text: t("sva.confirm.quiz") }),
    el("button", { class: "btn primary", type: "button", text: t("sva.confirm.yes"), onclick: () => { S.confirm = false; paintConfirm(); goSend({ confirmed: true }); } }),
    el("button", { class: "btn", type: "button", text: t("sva.confirm.no"), onclick: () => { S.confirm = false; paintConfirm(); refs.next.focus(); } }));
}

function paintStatus() {
  const box = refs.status;
  if (box) {
    const st = S.sendState;
    const text = {
      sending: t("sva.status.sending"),
      slow: t("sva.status.slow"),
      waiting: t("sva.status.waiting"),
      closed: t("sva.status.closed"),
      gone: t("sva.status.gone"),
      locked: t("sva.status.locked"),
      bad: t("sva.status.bad"),
      large: t("sv.err.form"),
      full: t("sva.status.full"),
    }[st] || "";
    box.className = "sva-status" + (st === "waiting" || st === "slow" ? " warn" : ["closed", "gone", "locked", "bad", "large", "full"].includes(st) ? " err" : "");
    box.replaceChildren(...(text ? [el("p", { text })] : []),
      ...(st === "waiting" ? [el("button", { class: "btn", type: "button", text: t("sva.status.retry"), onclick: retrySend })] : []));
  }
  paintNav();
}

/** keep: the student is answering; when nothing is left to say, the line stays empty so that the page does not move. */
function paintSummary({ keep = false } = {}) {
  if (!refs.summary) return;
  const n = [...nodes.keys()].filter(id => S.errors[id]).length;
  const parts = [];
  if (n) parts.push(t("sv.err.some", { n }));
  if (S.errors.form) parts.push(S.errors.form === "too_long" ? t("sv.err.form") : t("sv.err.bad"));
  if (parts.length) refs.summary.style.height = "";
  else if (keep && refs.summary.textContent) refs.summary.style.height = `${refs.summary.getBoundingClientRect().height}px`;
  refs.summary.classList.toggle("done", keep && !parts.length);
  refs.summary.textContent = parts.join(lang() === "ja" ? "" : " ");   // no space after 。
}

/** The words for a problem, with the numbers of the question; the teacher's own message when there is one. */
function errorText(id) {
  const q = itemById(S.form, id);
  const code = S.errors[id];
  if (!q || !code) return "";
  const v = q.valid || {};
  if (VALID_CODES.has(code) && v.msg) return el("span", { class: "ugc", text: v.msg });
  if (code === "other_text") return t("sva.err.otherText");
  if (code === "bad" && q.type === "date") {
    if (!datePartial(q, S.answers[id])) return t("sva.err.date");
    return t(q.year ? "sva.err.dateTime" : q.time ? "sva.err.mdTime" : "sva.err.md");
  }
  if (code === "bad" && q.type === "time") return t(q.duration ? "sva.err.duration" : "sva.err.time");
  if (!ERR_CODES.has(code)) return t("sv.err.bad");
  return t("sv.err." + code, { min: v.min, max: v.max, n: code === "pick_min" ? q.min : q.max, text: v.text });
}

function toPageTop() {
  window.scrollTo(0, 0);
  const h = $("#waitTitle") || $("#secTitle") || $("#formTitle");
  if (h) h.focus({ preventScroll: true });
}

function toFirstError() {
  for (const [id, node] of nodes) {
    if (S.errors[id]) { focusQuestion(node); return; }
  }
  if (refs.summary && refs.summary.textContent) refs.summary.scrollIntoView({ block: "center" });
}

// ---------------------------------------------------------------- answering

/** The pages this student passes through, following the jumps of the answers so far (as the server does). */
function currentPath() {
  return pathOf(S.form, checkAnswers(S.form, S.answers).answers);
}

function onAnswer(id, value) {
  const none = value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
  // (An iPhone leaves the cursor in a text box when a choice of another question is tapped: that text is done with.)
  if (!inTextBox(document.activeElement, id)) S.writing = null;
  else if (!S.writing || S.writing.id !== id) S.writing = { id, before: S.answers[id] };
  if (none) delete S.answers[id];
  else S.answers[id] = value;
  saveSoon();
  if (S.errors[id] || S.errors.form) {
    delete S.errors[id];
    delete S.errors.form;
    setError(nodes.get(id), "", { keep: true });
    paintSummary({ keep: true });
  }
  if (S.confirm) { S.confirm = false; paintConfirm(); }
  if (S.sendState === "bad" || S.sendState === "large") S.sendState = "idle";
  notWhole();
  paintStatus();
  goLive();
  if (live) live.change();
  paintLive();
}

/** Check some pages (null: every page on the way), with the teacher's own patterns as well. */
function check(pages) {
  const r = checkAnswers(S.form, S.answers, { strict: true, pages });
  const errors = { ...r.errors };
  if (pages) delete errors.form;                // the total length matters only when sending
  // "Other" chosen with nothing written: the server would just drop it, so ask here.
  const secs = sectionsOf(S.form);
  for (const i of pages || pathOf(S.form, r.answers)) {
    for (const q of secs[i].items) {
      if (isQuestion(q) && otherBlank(q, S.answers[q.id]) && !["bad", "too_long"].includes(errors[q.id])) errors[q.id] = "other_text";
    }
  }
  return { ok: !Object.keys(errors).length, errors, value: r.value };
}

/** Show problems: on the first page of the way that has one, under each question, with a short summary. */
function showErrors(errors) {
  S.errors = { ...errors };
  const ids = Object.keys(S.errors).filter(k => k !== "form");
  const secs = sectionsOf(S.form);
  const target = currentPath().find(i => secs[i].items.some(it => ids.includes(it.id)));
  if (target != null && target !== S.page) {
    S.page = target;
    saveNow();
    draw({ focus: "error" });
    return;
  }
  for (const [id, node] of nodes) setError(node, S.errors[id] ? errorText(id) : "");
  paintSummary();
  toFirstError();
}

// iPhone kana input: a tap on a button does not end a conversion that is still underlined. End it first, so the
// answer holds the final text and the keyboard does not fall out of step with the box (see the iOS notes).
let composing = false;
document.addEventListener("compositionstart", () => { composing = true; }, true);
document.addEventListener("compositionend", () => { composing = false; }, true);
function settle() {
  const a = document.activeElement;
  if (!composing || !a || !/^(INPUT|TEXTAREA)$/.test(a.tagName)) return Promise.resolve();
  return new Promise(res => {
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      a.removeEventListener("compositionend", end);
      setTimeout(res, 0);   // the input event that follows compositionend
    };
    const timer = setTimeout(end, 300);
    a.addEventListener("compositionend", end);
    a.blur();
  });
}

async function goNext() {
  await settle();
  const r = check([S.page]);
  if (!r.ok) { showErrors(r.errors); return; }
  const path = currentPath();
  const next = path[path.indexOf(S.page) + 1];
  if (next == null) { goSend(); return; }
  if (sendsPart(next)) {
    // The answers up to here are sent: check them as a whole (the pages before are checked already).
    const p = checkPart(S.form, S.answers, sectionsOf(S.form)[next].id, { strict: true });
    if (p && !p.ok) { showErrors(p.errors); return; }
    if (p && bodyBytes(p.value) > SUBMIT_BYTES) { showErrors({ form: "too_long" }); return; }
  }
  S.page = next;
  S.errors = {};
  S.confirm = false;
  S.writing = null;
  saveNow();
  S.part = "";
  sendPart();
  draw({ focus: "page" });
  if (livePage()) { live.now(); paintPart(); }
  if (S.hold >= 0 && !PREVIEW) startWait();
}

function goBack() {
  const path = currentPath();
  const i = path.indexOf(S.page);
  if (i <= 0) return;
  S.page = path[i - 1];
  S.errors = {};
  S.confirm = false;
  S.writing = null;
  saveNow();
  draw({ focus: "page" });
  if (livePage()) live.change();
}

const bodyBytes = value => new TextEncoder().encode(JSON.stringify({ device: S.device || "x".repeat(16), value })).length;

// ---------------------------------------------------------------- waiting before a section

/** Are the answers so far sent on the way to this page? (Not when they were all sent already: those stay. Nor when they
 *  go to the teacher as they are given.) */
const sendsPart = page => page != null && !S.sent && !goesLive() && sectionsOf(S.form)[page].wait;

let partNo = 0, partGoing = null;       // the newest try, and the request on its way
/** Send the answers up to the page this student goes to. The whole answers at the end take their place. */
async function sendPart() {
  if (PREVIEW || !S.sid || !S.open || !sendsPart(S.page)) return;
  const p = checkPart(S.form, S.answers, sectionsOf(S.form)[S.page].id);
  if (!p || !p.ok) return;
  const no = ++partNo;
  const say = state => { S.part = state; paintPart(); };
  say("sending");
  for (let tries = 0; tries < 3; tries++) {
    try {
      partGoing = api.submit(S.sid, S.device, p.value, { keepalive: true, timeout: 8000 });
      await partGoing;
      if (no === partNo) say("sent");
      return;
    } catch (e) {
      if (no !== partNo) return;
      const code = e && e.code;
      if (code === "closed" || code === "not_found") { say(""); watch.ask(); return; }     // the look says so
      if (!retryable(e)) { say(code === "full" ? "full" : "bad"); return; }
      if (tries < 2) await sleep(code === "too_fast" ? 6500 : [2000, 5000][tries]);
      if (no !== partNo) return;
    }
  }
  say("waiting");                       // again with the next look at the server
}

let arrived = 0, goingOn = 0;
function startWait() {
  arrived = Date.now();
  watch.start();
}

/** One look: has the teacher opened the section (or closed the survey)? */
async function lookOpen() {
  if (S.part === "waiting") { sendPart(); if (live) live.wake(); }
  let r;
  try { r = await api.view(S.sid, NO_PUB); } catch (e) {
    if (e && e.code === "not_found") { S.mode = "gone"; draw(); }
    return;
  }
  if (S.mode !== "form" || S.hold < 0) return;
  const open = r.open !== false, opened = isObj(r.opened) ? r.opened : {}, turned = open !== S.open;
  if (turned || JSON.stringify(opened) !== JSON.stringify(S.opened)) {
    Object.assign(S, { open, opened });
    Object.assign(S.info, { open, opened });
    if (!S.offline) writeCache(S.info);
  }
  if (turned) { draw(); if (open) { sendPart(); if (live) live.wake(); } return; }
  if (!open || heldAt(S.form, currentPath(), S.page, opened) >= 0) return;
  // Open: say so for a moment, then go on (at once for a student who has only just arrived).
  if (Date.now() - arrived < 1500) { draw({ focus: "page" }); return; }
  refs.wait.classList.add("open");
  refs.waitNext.textContent = t("sva.wait.opened");
  clearTimeout(goingOn);
  goingOn = setTimeout(() => draw({ focus: "page" }), 1200);
}
const watch = keepLooking(() => !PREVIEW && S.mode === "form" && S.hold >= 0, lookOpen);

async function goSend({ confirmed = false } = {}) {
  if (sending) return;
  await settle();
  S.writing = null;
  const r = check(null);
  if (!r.ok) { showErrors(r.errors); return; }
  if (bodyBytes(r.value) > SUBMIT_BYTES) { showErrors({ form: "too_long" }); return; }
  if (onceQuiz() && !confirmed) {
    S.confirm = true;
    paintConfirm();
    const yes = refs.confirm && refs.confirm.querySelector(".btn.primary");
    if (yes) yes.focus();
    return;
  }
  S.errors = {};
  paintSummary();
  if (PREVIEW) {
    // The preview shows what students see after sending, but nothing leaves this browser.
    S.checked = { value: r.value, at: Date.now() };
    if (SAMPLE) S.lesson.sentValue(S.checked.value, S.checked.at);
    S.mode = "done";
    saveNow();
    draw({ focus: "done" });
    return;
  }
  send(r.value);
}

// ---------------------------------------------------------------- answers that go while they are given (live.js)

/** Do the answers of this survey reach the teacher question by question? */
const goesLive = () => sendsLive(S.form);
/** … and those on this page now? (Not while answers that were sent are being changed: those stay until they are sent again.) */
const livePage = () => goesLive() && !!live && S.mode === "form" && !(PREVIEW ? S.checked : S.sent);

/** Is something being typed here, in this question? It goes to the teacher when the box is left. (Not a date or a time that
 *  is picked; a year that is typed is 0002, 0020 and 0202 before it is 2026.) */
function inTextBox(e, id) {
  const node = nodes.get(id);
  if (!e || !node || !node.contains(e)) return false;
  return e.tagName === "TEXTAREA" || (e.tagName === "INPUT" && !/^(?:radio|checkbox|range|button|time)$/.test(e.type) && (e.type !== "date" || /^0/.test(e.value)));
}

/** The answers as they go to the teacher now, without the text that is still being written. */
function soFar(no = 1) {
  const a = { ...S.answers }, w = S.writing;
  if (w && w.before === undefined) delete a[w.id];
  else if (w) a[w.id] = w.before;
  return checkLive(S.form, a, { at: S.hold >= 0 ? sectionsOf(S.form)[S.hold].id : "", no, strict: true });
}

function setupLive() {
  if (live) live.stop();
  live = null;
  if (!goesLive()) return;
  let last = "";
  const stands = c => `${c.value.length}:${hashText(c.value).toString(36)}`;
  const none = stands(checkLive(S.form, {}, { no: 1 }));
  live = liveSender({
    // Too long to send: nothing new (the button at the end says it).
    read: () => { const c = soFar(); if (c.ok && bodyBytes(c.value) <= SUBMIT_BYTES) last = stands(c); return last || none; },
    post: async () => {
      const c = soFar(++S.no);
      saveNow();
      if (PREVIEW) { await sleep(350); return null; }
      return api.submit(S.sid, S.device, c.value, { keepalive: true, timeout: 8000 });
    },
    passed: no => { S.no = Math.max(S.no, no); },
    kept: text => { S.there = text || ""; saveSoon(); },
    done: S.there || (S.no ? null : none),                              // (sent before, but no reply came: not known)
    none,
    lost: retryable,
    say: () => { paintLive(); paintPart(); },
  });
  goLive();
}
/** Answers are taken this way from here on (also again, when the whole answers did not arrive and are changed). */
function goLive() { if (livePage() && !sending) live.start(); }
/** Changed while the whole answers wait for the connection: they go as answers so far again, until the button is pressed. */
function notWhole() {
  if (S.sendState !== "waiting" || !livePage() || sending) return;
  unqueue();
  S.sendState = "idle";
}

const LIVE_BAD = new Set(["waiting", "closed", "gone", "full", "off"]);
/** What has become of the answers given so far. It stays at the bottom of the screen while the page is longer. */
function liveLine() {
  if (!livePage()) return null;
  refs.live = el("p", { class: "sva-live", "data-testid": "live-state" }, el("span"));
  // Read out once, and when something is wrong; not after every answer
  refs.liveSay = el("p", { class: "sr-only", role: "status", "aria-live": "polite" });
  return [refs.live, refs.liveSay];
}
let liveSaid = "";
function paintLive() {
  if (!refs.live) return;
  const state = LIVE_BAD.has(live.state) ? live.state : S.writing ? "writing" : live.state || "";
  refs.live.hidden = sending || !livePage() || S.sendState !== "idle";      // (the button's own news stands under it)
  if (refs.live.dataset.state !== state) {
    refs.live.dataset.state = state;
    const text = state ? t("sva.live." + state) : "";                    // (nothing given yet: the notice says it all)
    refs.live.firstChild.textContent = AS_PREVIEW && state ? t("sva.live.preview", { text }) : text;
  }
  if ((state === "ok" || LIVE_BAD.has(state)) && state !== liveSaid) { liveSaid = state; refs.liveSay.textContent = refs.live.textContent; }
}

// Leaving a text box: what is in it goes. (Not on the way to another box of the same question: hours, minutes, seconds.)
app.addEventListener("focusout", e => {
  const w = S.writing;
  if (!w || inTextBox(e.relatedTarget, w.id)) return;
  setTimeout(() => {                                                    // (the last kana arrive after this event)
    if (S.writing !== w) return;
    S.writing = null;
    if (live) live.change();
    paintLive();
  }, 0);
});

// ---------------------------------------------------------------- sending (as sendBox in js/exp-client.js)

function queue(value) {
  const list = (store.get(PENDING, []) || []).filter(x => x && x.sid !== S.sid);
  list.push({ sid: S.sid, device: S.device, value, at: Date.now() });
  store.set(PENDING, list.slice(-20));
}
function unqueue() {
  store.set(PENDING, (store.get(PENDING, []) || []).filter(x => x && x.sid !== S.sid));
}

/** Send, trying again after 2, 5 and 10 s; after that the answers wait in pc.pending for the next chance. */
async function send(value) {
  if (sending || !S.sid) return;
  sending = true;
  if (live) live.stop();                                           // the whole answers replace what went before
  S.sendState = "sending";
  paintStatus();
  paintLive();
  queue(value);
  partNo++;                                                        // no more tries of the answers up to a section,
  if (partGoing) await partGoing.catch(() => { /* its page said so */ });   // and the last one lands first
  let state = "waiting", serverErrors = null;
  try {
    for (let tries = 0; tries < 4; tries++) {
      try {
        const r = await api.submit(S.sid, S.device, value, { keepalive: true, timeout: 8000 });
        unqueue();
        const rec = { value, at: Date.now() };
        if (r && isObj(r.key)) rec.key = r.key;   // a quiz that shows its answers on sending
        store.set(sentKey(), rec);
        S.sent = rec;
        lessonSent();
        state = "sent";
        break;
      } catch (e) {
        const code = e && e.code;
        const final = { closed: "closed", not_found: "gone", locked: "locked", bad_answers: "bad", too_large: "large", full: "full" }[code];
        if (final || !retryable(e)) {
          unqueue();
          state = final || "bad";
          if (code === "bad_answers" && isObj(e.errors)) serverErrors = e.errors;
          break;
        }
        if (tries < 3) {
          // Sending changed answers again within a few seconds is refused (too_fast): wait a little longer.
          S.sendState = code === "too_fast" ? "slow" : "sending";
          paintStatus();
          await sleep(code === "too_fast" ? 6500 : [2000, 5000, 10000][tries]);
        }
      }
    }
  } finally {
    sending = false;
  }

  if (state === "sent") {
    S.sendState = "idle";
    S.editing = false;
    S.errors = {};
    S.confirm = false;
    S.mode = "done";
    saveNow();
    draw({ focus: "done" });
    startPoll();
    return;
  }
  if (state === "closed" || state === "gone") S.open = false;
  if (state === "locked" && S.sent) {
    // Already answered from this device: show what was sent then.
    S.mode = "done";
    draw({ focus: "done" });
    startPoll();
    return;
  }
  S.sendState = state;
  if (checkAnswers(S.form, S.answers).value !== value) { notWhole(); goLive(); }       // changed meanwhile
  paintStatus();
  paintLive();
  if (serverErrors) showErrors(serverErrors);
}

/** Inside a 授業パック: what was sent, in short, for the reaction paper at the end (and the step ticked). */
function lessonSent() {
  if (!S.lesson || !S.sent || !S.form) return;
  S.lesson.sent(S.lesson.surveyText(S.form, parseValue(S.sent.value) || {}, isObj(S.sent.key) ? S.sent.key : null), S.sent.at);
}

function retrySend() {
  const r = check(null);
  if (r.ok) send(r.value);
  else showErrors(r.errors);
}

/** Coming back (to the tab, or online again): send answers that have not arrived yet, if they are still the same. */
function flush() {
  if (PREVIEW || !S.sid || !S.form || sending || S.mode !== "form") return;
  const p = (store.get(PENDING, []) || []).find(x => x && x.sid === S.sid);
  if (!p || typeof p.value !== "string") return;
  const r = check(null);
  if (r.ok && r.value === p.value) send(p.value);
}

function startEdit() {
  stopPoll();
  S.mode = "form";
  S.editing = !PREVIEW;
  S.checked = null;
  S.errors = {};
  S.sendState = "idle";
  S.confirm = false;
  S.page = 0;
  saveNow();
  draw({ focus: "page" });
}

/** Stop changing: back to the answers that were sent. */
function cancelEdit() {
  if (!S.sent) return;
  S.answers = parseValue(S.sent.value) || {};
  S.editing = false;
  S.errors = {};
  S.sendState = "idle";
  S.confirm = false;
  S.mode = "done";
  saveNow();
  draw({ focus: "done" });
  startPoll();
}

// ---------------------------------------------------------------- after sending

function drawDone({ focus = "" } = {}) {
  const sent = PREVIEW ? S.checked : S.sent;
  if (!sent) { S.mode = "form"; drawForm(); return; }
  const mine = parseValue(sent.value) || {};
  const canEdit = PREVIEW || (S.open && !onceQuiz());
  const card = el("section", { class: "card sva-done", "aria-labelledby": "doneTitle" },
    el("h2", { id: "doneTitle", tabindex: "-1" },
      el("span", { class: "sva-check", "aria-hidden": "true", text: "✓" }),
      el("span", { text: AS_PREVIEW ? t("sva.preview.doneTitle") : t("sva.done.title") })),
    el("p", { text: AS_PREVIEW ? t("sva.preview.doneNote") : t("sva.done.at", { time: fmtTime(sent.at) }) }),
    !PREVIEW && !S.open ? el("p", { class: "hint", text: t("sva.done.closed") }) : null,
    !PREVIEW && S.open && onceQuiz() ? el("p", { class: "hint", text: t("sva.done.once") }) : null,
    canEdit ? el("div", { class: "row" }, el("button", { class: "btn", type: "button", text: t(AS_PREVIEW ? "sva.preview.edit" : "sva.done.edit"), onclick: startEdit })) : null,
    canEdit && !AS_PREVIEW ? el("p", { class: "hint", text: t("sva.done.editNote") }) : null,
    mineList(mine),
    AS_PREVIEW ? el("details", { class: "sva-more" },
      el("summary", { text: t("sva.preview.value") }),
      el("pre", { class: "sva-json", text: sent.value })) : null);
  // The quiz marks and class results are painted again when new results arrive (a wrapper without a box).
  refs.results = el("div", { class: "sva-results" });
  // Inside a 授業パック: the way on, right under the confirmation.
  put(app, headCard(false), card, S.lesson ? S.lesson.next() : null, refs.results);
  paintResults();
  if (focus === "done") {
    window.scrollTo(0, 0);
    $("#doneTitle").focus({ preventScroll: true });
  }
}

/** "Show the answers you sent": each question and the answer as text. */
function mineList(mine) {
  const qs = shownQuestions(S.form, mine);
  if (!qs.length) return null;
  return el("details", { class: "sva-more sva-mine" },
    el("summary", { text: t("sva.done.mine") }),
    el("dl", {}, qs.flatMap(q => [
      el("dt", { class: "ugc", text: q.title || t("sva.noTitle") }),
      el("dd", { class: "ugc", text: mine[q.id] == null ? t("sv.res.empty") : answerText(q, mine[q.id], t) }),
    ])));
}

function paintResults() {
  if (S.mode !== "done" || !refs.results) return;
  const sent = PREVIEW ? S.checked : S.sent;
  const mine = parseValue(sent && sent.value) || {};
  const card = classCard(mine);
  if (card) for (const box of refs.results.querySelectorAll(".sva-res")) {
    const next = card.querySelector(`.sva-res[data-qid="${CSS.escape(box.dataset.qid)}"]`);
    if (next) growOn(box, next);
  }
  put(refs.results, quizCard(mine), card);
}

/** The quiz keys this student may see: from the reply to sending, or once the teacher releases them. */
function quizKeys() {
  if (!S.form.quiz.on) return null;
  const k = PREVIEW ? answerKey(S.form) : (S.sent && S.sent.key) || (S.pub && S.pub.keys) || null;
  return isObj(k) && Object.keys(k).length ? k : null;
}

/** The right answer as text (short answers: every accepted answer). */
function keyText(q, k) {
  if (k.answer == null) return "";
  if (q.type === "short") return (Array.isArray(k.answer) ? k.answer : [k.answer]).join(" / ");
  return answerText(q, k.answer, t);
}

function quizCard(mine) {
  if (!S.form.quiz.on) return null;
  const box = el("section", { class: "card sva-quiz", "aria-labelledby": "quizTitle" }, el("h2", { id: "quizTitle", text: t("sva.quiz.title") }));
  const keys = quizKeys();
  if (!keys) { box.append(el("p", { class: "hint", text: t("sva.quiz.wait") })); return box; }
  const sc = scoreOf(S.form, mine, keys);
  if (!sc) { box.append(el("p", { class: "hint", text: t("sva.quiz.none") })); return box; }
  box.append(el("p", { class: "sva-score num", text: t("sv.quiz.your", { got: sc.got, max: sc.max }) }));
  if (PREVIEW && S.form.quiz.show !== "submit") box.append(el("p", { class: "hint", text: t("sva.preview.quizNote") }));
  const list = el("ol", { class: "sva-marks" });
  for (const q of shownQuestions(S.form, mine)) {
    const k = keys[q.id], m = sc.per[q.id];
    if (!k || !m) continue;
    list.append(el("li", { class: "sva-mark " + (m.right ? "right" : "wrong") },
      el("div", { class: "sva-mark-head" },
        el("span", { class: "sva-mark-title ugc", text: q.title || t("sva.noTitle") }),
        el("span", { class: "sv-tag " + (m.right ? "ok" : "warn"), text: (m.right ? "✓ " : "✕ ") + t(m.right ? "sv.quiz.right" : "sv.quiz.wrong") }),
        el("span", { class: "sva-points num", text: t("sva.quiz.pts", { got: m.got, max: m.max }) })),
      el("p", {}, el("span", { class: "sva-lbl", text: t("sva.quiz.mine") }),
        el("span", { class: "ugc", text: mine[q.id] == null ? t("sv.res.empty") : answerText(q, mine[q.id], t) })),
      m.right ? null : el("p", {}, el("span", { class: "sva-lbl", text: t("sva.quiz.key") }), el("span", { class: "ugc", text: keyText(q, k) })),
      k.explain ? el("div", { class: "sva-explain" },
        el("p", { class: "sva-explain-h", text: t("sv.quiz.explain") }),
        el("p", { class: "ugc", text: k.explain })) : null));
  }
  box.append(list);
  return box;
}

/** The class results students may see: questions marked "students too" (now, or when the teacher opens them),
 *  and for a quiz the class mean score once the teacher releases the answers. Only what has been shared is listed:
 *  before anything is, one calm line says it will come here by itself; questions still waiting are one line at the
 *  end, not a title each. (How the results reach this page, through the teacher's open results screen, is the
 *  teacher's to know: js/survey/panel.js says it there.) */
function classCard(mine) {
  const shown = questions(S.form).filter(q => q.vis === "live" || q.vis === "after");
  const quiz = S.form.quiz.on;
  if (!shown.length && !quiz) return null;
  const box = el("section", { class: "card sva-class", "aria-labelledby": "classTitle" }, el("h2", { id: "classTitle", text: t("sva.class.title") }));
  if (PREVIEW) { box.append(el("p", { class: "hint", text: t("sva.preview.class") })); return box; }
  const pub = isObj(S.pub) ? S.pub : null;
  const meta = [];
  if (pub && Number.isFinite(pub.n)) meta.push(t("sv.res.respondents", { n: pub.n }));
  if (S.pubAt) meta.push(t("sva.class.updated", { time: fmtTime(S.pubAt) }));
  if (meta.length) box.append(el("p", { class: "sva-meta num", text: meta.join(" ・ ") }));
  if (S.gone) box.append(el("p", { class: "hint", text: t("sva.class.gone") }));
  else if (poll.stopped) box.append(el("div", { class: "sva-stopped" }, el("p", { class: "hint", text: t("sva.class.stopped") }), refreshButton()));
  const items = pub && isObj(pub.items) ? pub.items : {};
  const ready = shown.filter(q => items[q.id]);
  const waiting = shown.length - ready.length;
  const score = quiz && pub && isObj(pub.score) && pub.score.mean != null ? pub.score : null;
  if (!ready.length && !score) {
    // Nothing shared yet: one line (none once the survey has ended or stopped looking: those lines say it).
    // A question shown at once ("live") arrives within seconds of the teacher's results screen.
    if (!S.gone && !poll.stopped) {
      const key = !waiting ? "sva.class.scoreWait" : shown.some(q => q.vis === "live") ? "sva.class.loading" : "sva.class.wait";
      box.append(el("p", { class: "hint sva-classwait", "data-testid": "class-wait", text: t(key) }));
    }
    return box;
  }
  if (quiz) {
    box.append(score
      ? el("p", { class: "sva-classscore num", text: t("sv.res.scoreMean", { v: fmtNum(score.mean), max: score.max }) })
      : el("p", { class: "hint", text: t("sva.class.scoreWait") }));
  }
  const keys = quizKeys();
  for (const q of ready) {
    box.append(el("div", { class: "sva-res", "data-qid": q.id },
      el("h3", { class: "sva-res-title ugc", text: q.title || t("sva.noTitle") }),
      resultNode(q, items[q.id], { t, mine: mine[q.id], key: keys ? keys[q.id] : null })));
  }
  if (waiting) box.append(el("p", { class: "hint sva-classmore", "data-testid": "class-more", text: t("sva.class.morePending", { n: waiting }) }));
  return box;
}

let lastManual = 0;
function refreshButton() {
  return el("button", {
    class: "btn soft", type: "button", text: t("sva.class.refresh"),
    onclick: () => {
      if (Date.now() - lastManual < 5000) return;   // at most one look every 5 s
      lastManual = Date.now();
      look(false);
    },
  });
}

// ---------------------------------------------------------------- class results: fetched slowly

const poll = { timer: 0, busy: false, on: false, quiet: 0, last: 0, closing: false, stopped: false };

function pollWanted() {
  return !PREVIEW && !!S.sid && !!S.form && S.mode === "done"
    && (S.form.quiz.on || questions(S.form).some(q => q.vis === "live" || q.vis === "after"));
}

function startPoll() {
  stopPoll();
  if (!pollWanted()) return;
  // Every 5 s for the first few looks (the teacher's page publishes this student's answer within seconds).
  Object.assign(poll, { on: true, quiet: -3, closing: false, stopped: S.gone });
  if (!poll.stopped) later(0);
}
function stopPoll() {
  poll.on = false;
  clearTimeout(poll.timer);
}
function later(ms) {
  clearTimeout(poll.timer);
  if (poll.on && !poll.stopped && !document.hidden) poll.timer = setTimeout(() => look(true), ms);
}

/** One look at the class results. `again`: plan the next look (every 5 s while they change, 15 s, then 30 s). */
async function look(again) {
  if (!pollWanted()) return;
  if (poll.busy) {                    // another look is on its way: keep the plan going
    if (again) later(1000);
    return;
  }
  poll.busy = true;
  const wasOpen = S.open, wasStopped = poll.stopped;
  let changed = false;
  try {
    const r = await api.view(S.sid, S.pubAt);
    if (typeof r.open === "boolean") S.open = r.open;
    if (Number.isFinite(r.pub_at)) S.pubAt = r.pub_at;
    if (!r.same) { S.pub = isObj(r.pub) ? r.pub : null; changed = true; }
  } catch (e) {
    if (e && e.code === "not_found") { S.gone = true; S.open = false; poll.stopped = true; changed = true; }
  } finally {
    poll.busy = false;
    poll.last = Date.now();
  }
  if (!pollWanted()) return;
  if (!again && poll.stopped && S.open && !S.gone) {
    // The teacher opened the survey again: look regularly again.
    Object.assign(poll, { stopped: false, closing: false, quiet: 0 });
    later(5000);
  } else if (again && !poll.stopped) {
    if (!S.open) {
      // Closed: one more look a little later (the teacher's page may still publish the final counts), then stop.
      if (poll.closing) poll.stopped = true;
      else { poll.closing = true; later(15000); }
    } else {
      poll.closing = false;
      poll.quiet = changed ? 0 : poll.quiet + 1;
      later(poll.quiet <= 0 ? 5000 : poll.quiet <= 3 ? 15000 : 30000);
    }
  }
  if (S.open !== wasOpen) draw();                         // the "change answers" button comes or goes
  else if (changed || poll.stopped !== wasStopped) paintResults();
}

// ---------------------------------------------------------------- start

initLangButtons();
startPress(app);       // a finger on a choice shows at once what it will choose
hideHomeLink();        // a class link (?s= or ?p=): no 「← 実験一覧」
setupHeader(null);
draw();

const cls = PREVIEW ? null : await joinClass();
S.lesson = SAMPLE ? await sampleStep("survey") : cls && cls.lesson && cls.lesson.index >= 0 ? cls.lesson : null;
setupHeader(cls);
if (FROM) await firstForm();
if (PREVIEW) loadPreview();
else loadClass(cls);
lessonSent();          // sent before (perhaps outside the pack): the pack's record says so too
draw();
if (S.mode === "done") startPoll();
if (!PREVIEW && S.mode === "form" && S.hold >= 0) { sendPart(); startWait(); }     // opened again while waiting
if (!PREVIEW && S.sid) setTimeout(flush, 800);

addEventListener("langchange", () => {
  // The example pack's survey is written in both languages (the same questions and choices).
  if (SAMPLE && S.form) { S.form = cleanForm(S.lesson.form()); S.fp = fingerprint(S.form); }
  draw();
});
/** The page is being left, or another one is looked at: the answers so far go at once, a text that was being written too. */
function leave() {
  saveNow();
  if (!live || !livePage()) return;
  if (!composing) S.writing = null;
  live.leave();
}
addEventListener("online", () => { flush(); if (live) live.wake(); });
addEventListener("pagehide", leave);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(poll.timer);
    leave();
    return;
  }
  flush();
  if (live) live.wake();
  if (!poll.on) return;
  if (poll.stopped) {
    // Stopped after closing: one look on coming back (the teacher may have opened more results since).
    if (!S.gone && Date.now() - poll.last > 15000) look(false);
    return;
  }
  later(Date.now() - poll.last > 5000 ? 0 : 5000);
});
// The preview follows the editor: a new form there is drawn here (answers that still fit are kept).
function follow() {
  S.checked = null;
  S.errors = {};
  S.confirm = false;
  loadPreview();
  draw();
}
addEventListener("storage", e => { if (AS_PREVIEW && !FROM && e.key === PREVIEW_FORM) follow(); });
/** On a shared PC the editor's tab gives the form, now and after each change there; once the teacher has pressed ［終了］,
 *  nothing is shown here any more. → when the first one has come (or none does) */
function firstForm() {
  return new Promise(done => {
    if (typeof BroadcastChannel !== "function") { done(); return; }
    const line = new BroadcastChannel("pc.teacher.shared");
    line.onmessage = ({ data }) => {
      if (!isObj(data) || (data.preview !== FROM && data.end !== FROM)) return;
      given = data.form || null;
      if (!given) { writing = null; S.answers = {}; }
      if (S.mode === "loading") done(); else follow();
    };
    line.postMessage({ ask: FROM });
    setTimeout(done, 2000);
  });
}

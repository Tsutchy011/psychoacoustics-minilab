// Student side of a class: reads the class settings, shows a short notice at the top,
// and gives the result page a "Send to my teacher" box that keeps trying until the result arrives.
// Without a class code the box only offers to copy the result.
// Opened from a class link (?s=, or a 授業パック's ?p=), the page hides 「← 実験一覧」: students stay in the class.
// Inside a pack (?p=), the stepper of js/lesson-bar.js takes the place of the notice, and a "next" link follows
// the send box once the result has arrived. In the example pack (見本を試す: ?preview=1&p=sample) nothing is sent.

import { t, lang, chosen, setLang, fmtTime } from "./i18n.js";
import { $, el, param, store, randomId, copyText, selectText, sleep } from "./util.js";
import { api, DEMO, SID_RE, retryable, normalizeCode } from "./api.js";

const PENDING = "pc.pending";

/** On a class link (?s= or ?p=; not the teacher's preview): no 「← 実験一覧」, so that students stay in the class. */
export function hideHomeLink() {
  if (param("preview") === "1" || !(param("s") || param("p"))) return false;
  document.documentElement.classList.add("class-link");
  for (const a of document.querySelectorAll("header.bar .crumb")) a.hidden = true;
  return true;
}

/** A step of the example 授業パック (the top page's 見本を試す, js/lesson-sample.js): nothing is handed out or sent. */
export const inSample = () => param("preview") === "1" && param("p") === "sample";
/** Its note and stepper on this page ("survey" or "exp"), and what the page needs later (js/lesson-bar.js openSample). */
export async function sampleStep(kind) {
  try { return (await import("./lesson-bar.js")).openSample(kind); } catch { return null; }
}

/** The 授業パック this step page was opened in (?p=), with its stepper shown; null when there is none. */
async function lessonOf(sid) {
  const p = normalizeCode(param("p"));
  if (!SID_RE.test(p)) return null;
  try {
    const m = await import("./lesson-bar.js");
    return await m.openLesson(p, sid);
  } catch {
    return null;
  }
}

/** The class this page was opened for, or null. Never throws. */
export async function joinClass() {
  hideHomeLink();
  if (inSample()) {
    const lesson = await sampleStep("exp");
    return lesson ? { sid: "", info: null, problem: "", lesson, sample: true } : null;
  }
  const sid = normalizeCode(param("s"));
  if (!SID_RE.test(sid)) return null;
  let s = null, problem = "";
  try {
    const c = JSON.parse(sessionStorage.getItem("pc.sess." + sid) || "null");
    if (c && Date.now() - c.at < 120000) s = c.s;
  } catch { /* ignore */ }
  if (!s) {
    try { s = await api.get(sid); } catch (e) { problem = e.code === "not_found" ? "gone" : "offline"; }
  }
  if (s && s.config && s.config.lang && !chosen() && s.config.lang !== lang()) setLang(s.config.lang, { remember: false });
  return { sid, info: s, problem, lesson: await lessonOf(sid) };
}

function deviceFor(sid) {
  const k = "pc.dev." + sid;
  let d = store.get(k);
  if (!d || !/^[A-Za-z0-9_-]{8,40}$/.test(d)) { d = randomId(12); store.set(k, d); }
  return d;
}

/** The notice at the top of an experiment page. */
export function classBanner(node, cls) {
  if (!node) return;
  const paint = () => {
    // Inside a 授業パック the stepper under the header says which class this is.
    if (!cls || cls.lesson) { node.hidden = true; return; }
    node.hidden = false;
    const title = cls.info && cls.info.config && cls.info.config.title;
    node.textContent = cls.problem === "gone" ? t("cls.gone")
      : cls.problem === "offline" ? t("cls.offline")
      : (title ? t("cls.bannerTitle", { title }) : t("cls.banner"));
  };
  paint();
  addEventListener("langchange", paint);
}

/**
 * The send box. `getValue()` returns the result string, or null while the result is not complete.
 * Call box.update() whenever the answers change.
 */
export function sendBox(container, cls, getValue, { expId = "" } = {}) {
  if (cls && cls.sample) return sampleBox(container, cls.lesson, getValue);
  const sid = cls && !cls.problem ? cls.sid : cls && cls.problem === "offline" ? cls.sid : "";
  const link = (cls && cls.info && cls.info.config && cls.info.config.link) || { mode: "none" };
  // Inside a 授業パック: no form of its own here (everything goes to the reaction paper at the end), and a link to
  // the next step once the result has arrived (or when this step can no longer take it).
  const lesson = (cls && cls.lesson && cls.lesson.index >= 0 && cls.lesson) || null;
  const nextBox = lesson ? el("div", { class: "lesson-nextbox", hidden: true }) : null;
  const sentKey = sid ? "pc.sent." + sid : "";
  let state = "idle";          // idle | sending | sent | waiting | closed | gone | bad
  let tries = 0;

  const valueEl = el("p", { class: "value" });
  const status = el("p", { class: "hint", role: "status", "aria-live": "polite" });
  const sendBtn = el("button", { class: "btn primary big wide", type: "button" });
  const retryBtn = el("button", { class: "btn", type: "button", hidden: true });
  const copyBtn = el("button", { class: "btn", type: "button" });
  const formLink = el("a", { class: "btn", target: "_blank", rel: "noopener", hidden: true });
  const teacher = el("p", { class: "hint" });
  const title = el("h3", { style: "font-size: var(--step-1);" });
  container.replaceChildren(el("div", { class: "sendbox" }, title, valueEl,
    sid ? sendBtn : null, status, el("div", { class: "row" }, retryBtn, formLink, copyBtn), sid ? null : teacher), nextBox);

  function paint() {
    const v = getValue();
    const last = sentKey ? store.get(sentKey) : null;
    title.textContent = sid ? t("send.title") : t("send.titleSelf");
    valueEl.textContent = v || t("send.notYet");
    copyBtn.textContent = t("send.copy");
    copyBtn.disabled = !v;
    retryBtn.textContent = t("send.retry");
    teacher.replaceChildren(t("send.teacher") + " ", el("a", { href: new URL(`../../share.html#exp=${expId}`, location.href).href, text: t("send.teacherLink") }));
    if (!sid) { status.textContent = v ? t("send.selfNote") : ""; return; }
    const changed = last && v && last.value !== v;
    sendBtn.textContent = state === "sending" ? t("send.sending") : changed ? t("send.again") : t("send.button");
    sendBtn.disabled = !v || state === "sending" || state === "closed" || state === "gone" || (state === "sent" && !changed);
    retryBtn.hidden = state !== "waiting";
    status.className = "hint" + (state === "sent" ? " ok-text" : state === "waiting" ? " warn-text" : ["closed", "gone", "bad"].includes(state) ? " err-text" : "");
    status.textContent = {
      idle: v ? t("send.ready") : t("send.notYet2"),
      sending: t("send.sendingNote"),
      sent: last ? t(changed ? "send.changed" : "send.sent", { time: fmtTime(last.at) }) : "",
      waiting: t("send.waiting"),
      closed: t("send.closed"),
      gone: t("send.gone"),
      bad: t("send.bad"),
    }[state] || "";
    // After sending: the class form, if the teacher asked for it too (not inside a pack: that is at its end)
    formLink.hidden = !!lesson || !(state === "sent" && v && (link.mode === "gform" || link.mode === "page"));
    if (nextBox) {
      const on = state === "sent" || state === "closed" || state === "gone";
      nextBox.hidden = !on;
      if (on) nextBox.replaceChildren(lesson.next());
    }
    if (link.mode === "gform") {
      formLink.href = `https://docs.google.com/forms/d/e/${encodeURIComponent(link.form)}/viewform?usp=pp_url&entry.${link.entry}=${encodeURIComponent(v || "")}`;
      formLink.textContent = t("send.gform");
    } else if (link.mode === "page") {
      formLink.href = link.url;
      formLink.textContent = t("send.page");
    }
  }

  async function send(value) {
    state = "sending";
    paint();
    const device = deviceFor(sid);
    queue(sid, device, value);
    for (tries = 0; tries < 4; tries++) {
      try {
        await api.submit(sid, device, value, { keepalive: true, timeout: 8000 });
        unqueue(sid, value);
        const rec = { value, at: Date.now() };
        store.set(sentKey, rec);
        if (lesson) lesson.sent(value, rec.at);
        state = "sent";
        paint();
        return;
      } catch (e) {
        if (e.code === "closed") { unqueue(sid); state = "closed"; paint(); return; }
        if (e.code === "not_found") { unqueue(sid); state = "gone"; paint(); return; }
        if (!retryable(e)) { unqueue(sid); state = "bad"; paint(); return; }
        await sleep([2000, 5000, 10000, 0][tries]);
      }
    }
    state = "waiting";
    paint();
  }

  sendBtn.addEventListener("click", () => { const v = getValue(); if (v) send(v); });
  retryBtn.addEventListener("click", () => { const v = getValue(); if (v) send(v); });
  copyBtn.addEventListener("click", async () => {
    const v = getValue();
    if (!v) return;
    if (await copyText(v)) status.textContent = t("send.copied");
    else { selectText(valueEl); status.textContent = t("send.copyHand"); }
  });
  formLink.addEventListener("click", () => { if (link.mode === "page") copyText(getValue() || ""); });

  // Coming back (to the tab, or online again): send what has not arrived yet.
  const flush = () => {
    if (!sid || state === "sending") return;
    const p = (store.get(PENDING, []) || []).find(x => x.sid === sid);
    if (p && p.value === getValue()) send(p.value);
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  addEventListener("online", flush);
  addEventListener("langchange", paint);

  if (sid) {
    const last = store.get(sentKey);
    if (last && last.value === getValue()) state = "sent";
    if (cls.problem === "gone") state = "gone";
    // Sent before (perhaps outside the pack): the pack's record says so too.
    if (lesson && last && typeof last.value === "string" && Number.isFinite(last.at)) lesson.sent(last.value, last.at);
  }
  paint();
  setTimeout(flush, 800);
  return { update: paint };
}

/** The send box in the example 授業パック: as in class, but pressing it only ticks the step in this tab. */
function sampleBox(container, lesson, getValue) {
  const valueEl = el("p", { class: "value" });
  const status = el("p", { class: "hint", role: "status", "aria-live": "polite" });
  const sendBtn = el("button", { class: "btn primary big wide", type: "button", "data-testid": "sample-send" });
  const title = el("h3", { style: "font-size: var(--step-1);" });
  const nextBox = el("div", { class: "lesson-nextbox", hidden: true });
  container.replaceChildren(el("div", { class: "sendbox" }, title, valueEl, sendBtn, status), nextBox);
  const paint = () => {
    const v = getValue(), last = lesson.record();
    const same = !!last && last.value === v;
    title.textContent = t("send.title");
    valueEl.textContent = v || t("send.notYet");
    sendBtn.textContent = last && v && !same ? t("send.again") : t("send.button");
    sendBtn.disabled = !v || same;
    status.className = "hint" + (same ? " ok-text" : "");
    status.textContent = t(same ? "lesson.sample.sent" : v ? "send.ready" : "send.notYet2");
    nextBox.hidden = !last;
    if (last) nextBox.replaceChildren(lesson.next());
  };
  sendBtn.addEventListener("click", () => {
    const v = getValue();
    if (!v) return;
    lesson.sentValue(v);
    paint();
  });
  addEventListener("langchange", paint);
  paint();
  return { update: paint };
}

function queue(sid, device, value) {
  const list = (store.get(PENDING, []) || []).filter(x => x.sid !== sid);
  list.push({ sid, device, value, at: Date.now() });
  store.set(PENDING, list.slice(-20));
}
function unqueue(sid) {
  store.set(PENDING, (store.get(PENDING, []) || []).filter(x => x.sid !== sid));
}

/** For the trial version: a link back to the teacher's screen. */
export function demoBackLink(node, cls) {
  if (!node || !DEMO || !cls || cls.sample) return;
  node.hidden = false;
  node.replaceChildren(el("a", { href: new URL(`../../share.html#open=${cls.sid}`, location.href).href, "data-i18n": "demo.back", text: t("demo.back") }));
  addEventListener("langchange", () => { const a = node.querySelector("a"); if (a) a.textContent = t("demo.back"); });
}

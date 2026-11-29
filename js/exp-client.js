// Student side of a class: reads the class settings, shows a short notice at the top,
// and gives the result page a "Send to my teacher" box that keeps trying until the result arrives.
// Without a class code the box only offers to copy the result.

import { t, lang, chosen, setLang, fmtTime } from "./i18n.js";
import { $, el, param, store, randomId, copyText, selectText, sleep } from "./util.js";
import { api, DEMO, SID_RE, retryable, normalizeCode } from "./api.js";

const PENDING = "pc.pending";

/** The class this page was opened for, or null. Never throws. */
export async function joinClass() {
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
  return { sid, info: s, problem };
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
    if (!cls) { node.hidden = true; return; }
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
  const sid = cls && !cls.problem ? cls.sid : cls && cls.problem === "offline" ? cls.sid : "";
  const link = (cls && cls.info && cls.info.config && cls.info.config.link) || { mode: "none" };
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
    sid ? sendBtn : null, status, el("div", { class: "row" }, retryBtn, formLink, copyBtn), sid ? null : teacher));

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
    // After sending: the class form, if the teacher asked for it too
    formLink.hidden = !(state === "sent" && v && (link.mode === "gform" || link.mode === "page"));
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
        store.set(sentKey, { value, at: Date.now() });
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
  }
  paint();
  setTimeout(flush, 800);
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
  if (!node || !DEMO || !cls) return;
  node.hidden = false;
  node.replaceChildren(el("a", { href: new URL(`../../share.html#open=${cls.sid}`, location.href).href, "data-i18n": "demo.back", text: t("demo.back") }));
  addEventListener("langchange", () => { const a = node.querySelector("a"); if (a) a.textContent = t("demo.back"); });
}

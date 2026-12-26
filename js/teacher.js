// 教員コード (teacher.html): where a teacher gets a code for the list of this browser, types it on another device, and
// manages it. The sync itself: js/sync.js, on the pages js/sync-page.js. What is shown:
//   no code here         はじめて使う (a code is issued) | 教員コードを持っている (typed, or read from the QR code of another device)
//   it was just made     the code, to be kept somewhere, until the teacher says that this is done
//   in use               the code (hidden), another device, what is saved, and the ways to end it
//   on a shared PC       only that, and ［終了］ (js/shared-pc.js)
// A code that comes with the address (#code=…) or was typed into the box for class codes (js/home.js) only fills in the
// field: nothing is asked for before the teacher presses ［開く］.

import { fmtDate, initLangButtons, plain, t } from "./i18n.js";
import { $, copyText, el, put, saveBlob, store, toast } from "./util.js";
import { DEMO, fixHomeLinks } from "./api.js";
import "./teacher-page.js";
import { endShared, isShared, isTeacherKey, keysOf, startShared, teacherStorage } from "./device.js";
import { collect } from "./sync-store.js";
import { PASSES } from "./sync-runner.js";
import { GONE_KEY, UNNOTED_KEY, act, onState, start, state, sync, syncNow, syncSign, w } from "./sync-page.js";
import { canSeal, readCode, showCode } from "./teacher-code.js";
import { initThemeButton } from "./theme.js";
import { sheet } from "./ui.js";
import { qrSvg } from "./qr.js";
import { SITE_ROOT } from "../config.js";

const TYPED = "pc.teacher.typed";       // sessionStorage: typed elsewhere (js/home.js)
const PREVIEW = ["pc.survey.preview", "pc.survey.ans.preview"];      // the survey last previewed, for the students' page (survey/edit.js)
const LIST = "./#my";
const pageUrl = () => new URL("teacher.html", SITE_ROOT).href;
const main = $("#main");

// ---------------------------------------------------------------- what came with the address

const F = { typed: "", came: false, device: "", see: false, note: "", busy: "" };      // the form for a code
function arrived() {
  const m = location.hash.match(/^#code=([^&]+)/);
  if (m) { F.typed = m[1]; F.came = true; }
  try { const s = sessionStorage.getItem(TYPED); if (s) { sessionStorage.removeItem(TYPED); if (!m) F.typed = s; } } catch { /* nothing was handed over */ }
  if (m) history.replaceState(null, "", location.pathname + location.search);          // it does not stay in the address, nor in the history
  const r = F.typed ? readCode(F.typed) : null;
  if (r && r.code) F.typed = showCode(r.code);
  return !!r || location.hash === "#have";
}
let haveFirst = arrived();
addEventListener("hashchange", () => { if (arrived()) { haveFirst = true; draw(); } });

// ---------------------------------------------------------------- words for what went wrong

function whyNot(e) {
  if (e.code === "gone") return w("err." + (e.why === "renewed" ? "renewed" : "deleted"));
  if (e.code === "no_box") return w("err.none");
  if (["network", "timeout", "server", "busy"].includes(e.code)) return w("err.network");
  return w(["too_fast", "full", "too_large", "storage", "newer", "unreadable"].includes(e.code) ? "err." + e.code : "err.other");
}
const notCode = r => w("err." + r.error, { n: r.n, bad: (r.bad || []).join(" ") });

// ---------------------------------------------------------------- how much there is

const KINDS = ["live", "past", "survey", "plan", "week", "set"];
/** Items of js/sync-store.js, counted as the teacher knows them. */
function count(items) {
  const keys = Object.keys(items), of = c => keys.filter(k => k.startsWith(c + ":")), live = new Set(of("h").map(k => k.slice(2)));
  return { live: of("h").filter(k => !items[k].pack).length, past: of("k").filter(k => !live.has(k.slice(2))).length, survey: of("s").length, plan: of("a").length, week: of("w").length, set: of("t").length };
}
function countHere() { try { return count(collect(teacherStorage()).items); } catch { return count({}); } }
const some = n => KINDS.some(k => n[k] > 0);

// ---------------------------------------------------------------- no code here

const field = el("input", { type: "text", class: "tc-code typed", id: "tcCode", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", maxlength: "200", "data-testid": "tc-in" });
field.addEventListener("input", () => { F.typed = field.value; if (F.note) say(""); });
/** The name that a password manager keeps the code under. It is only for those. */
const userField = () => el("input", { type: "text", class: "tc-user", autocomplete: "username", value: plain(w("user")), readonly: true, tabindex: "-1", "aria-hidden": "true" });
const msg = el("p", { class: "tc-msg err-text", role: "alert", id: "tcMsg", "data-testid": "tc-msg" });
function say(text) { F.note = text; msg.textContent = text; field.setAttribute("aria-invalid", String(!!text)); }

/** For a password manager it is a password on the teacher's own device only. Until that is known, and on a shared PC, it is
 *  plain text shown as dots, so that no browser offers to keep it there. */
function dressField() {
  const own = F.device === "own";
  field.type = own && !F.see ? "password" : "text";
  field.classList.toggle("dots", !own && !F.see);
  field.autocomplete = own ? "current-password" : "off";
  if (field.value !== F.typed) field.value = F.typed;
}
// … and there it is not in the field either when somebody comes back with the browser's Back
addEventListener("pagehide", () => { if (F.device !== "own") F.typed = field.value = ""; });

function haveCard() {
  const pick = (value, title, note) => el("label", { class: "choice" },
    el("input", { type: "radio", name: "device", value, checked: F.device === value, "data-testid": `tc-${value}`, onchange: () => { F.device = value; say(""); draw(); } }),
    el("span", {}, el("b", {}, title), el("span", { class: "hint" }, note)));
  dressField();
  const go = el("button", { class: "btn primary wide", type: "submit", disabled: !!F.busy, "data-testid": "tc-open" }, w(F.busy === "open" ? "have.busy" : "have.go"));
  return el("form", { class: "card", novalidate: true, id: "have", "data-testid": "tc-have", onsubmit: e => { e.preventDefault(); open(); } },
    el("h2", {}, w("have.title")),
    F.came && F.typed ? el("p", { class: "hint-band", role: "status" }, w("have.came")) : null,
    el("fieldset", { class: "tc-pick" }, el("legend", {}, w("have.device")),
      pick("own", w("have.own"), w("have.ownNote")), pick("shared", w("have.shared"), w("have.sharedNote"))),
    el("div", { class: "field" },
      el("label", { for: "tcCode" }, el("b", {}, w("have.code"))), F.device === "own" ? userField() : null, field,
      el("label", { class: "tc-see" }, el("input", { type: "checkbox", checked: F.see, "data-testid": "tc-see", onchange: e => { F.see = e.target.checked; dressField(); field.focus(); } }), w("have.see"))),
    msg, go);
}

function newCard() {
  const note = el("p", { class: "tc-msg err-text", role: "alert", "data-testid": "tc-new-msg" });
  const go = el("button", { class: "btn primary wide", type: "button", disabled: !!F.busy, "data-testid": "tc-issue" }, w(F.busy === "issue" ? "new.busy" : "new.go"));
  go.addEventListener("click", async () => {
    F.busy = "issue"; draw();
    store.set(UNNOTED_KEY, "new");
    try {
      await act(s => s.issue());
      store.del(GONE_KEY);
      M.see = true;
      F.busy = ""; draw({ top: true });
    } catch (e) {
      store.del(UNNOTED_KEY);
      F.busy = ""; draw();
      $("[data-testid=tc-new-msg]").textContent = whyNot(e);
      $("[data-testid=tc-issue]").focus();
    }
  });
  return el("section", { class: "card", "aria-labelledby": "newH" }, el("h2", { id: "newH" }, w("new.title")), el("p", {}, w("new.text")), go, note, el("p", { class: "hint" }, w("new.hint")));
}

function whatCard() {
  const list = (title, key, n) => el("div", {}, el("h2", {}, w(title)), el("ul", {}, Array.from({ length: n }, (_, i) => el("li", {}, w(`${key}.${i + 1}`)))));
  return el("section", { class: "card" }, el("div", { class: "lists" }, list("what.title", "what", 5), list("not.title", "not", 2)));
}

/** It was ended on another device. */
function goneBand() {
  const g = store.get(GONE_KEY);
  return g ? el("div", { class: "band warn", "data-testid": "tc-gone" }, el("p", {}, w(g.why === "renewed" ? "gone.renewed" : "gone.deleted")),
    el("button", { class: "btn", type: "button", "data-testid": "tc-gone-close", onclick: () => { store.del(GONE_KEY); draw(); } }, w("close"))) : null;
}

/** ［開く］ */
async function open() {
  if (F.busy) return;
  const r = readCode(field.value);
  if (!r.code) { say(notCode(r)); field.focus(); return; }
  if (!F.device) { say(w("err.device")); $("[data-testid=tc-own]").focus(); return; }
  const end = e => { F.busy = ""; draw(); say(e ? whyNot(e) : ""); if (e) field.focus(); };
  F.busy = "open"; say(""); draw();
  if (F.device === "shared") {
    // This PC's own list, if it has one, is neither read nor changed from here on (js/device.js)
    if (!startShared()) { end({ code: "storage" }); return; }
    try { await act(s => s.link(r.code)); } catch (e) { endShared(); end(e); return; }
    F.typed = field.value = "";
    location.href = LIST;
    return;
  }
  const link = async () => {
    try { await act(s => s.link(r.code)); } catch (e) { end(e); return; }
    for (const key of [GONE_KEY, UNNOTED_KEY]) store.del(key);
    location.href = LIST;                                                // (a page change after the form: now the browser offers to save it)
  };
  const here = countHere();
  if (!some(here)) { await link(); return; }
  let there = null;
  try { const got = await sync.look(r.code); if (!got) throw { code: "no_box" }; there = count(got.items); } catch (e) { end(e); return; }
  let go = false;
  const s = sheet({
    title: w("join.title"), lead: w("join.text"), testid: "tc-join",
    fields: [
      el("dl", { class: "tc-n both" }, el("div", { class: "top" }, el("dt"), el("dd", {}, w("join.here")), el("dd", {}, w("join.there"))),
        KINDS.filter(k => here[k] || there[k]).map(k => el("div", {}, el("dt", {}, w("n." + k)), el("dd", {}, w("n", { n: here[k] })), el("dd", {}, w("n", { n: there[k] }))))),
      el("p", { class: "hint" }, w("join.care")),
    ],
    acts: [{ label: w("stop"), kind: "quiet", testid: "tc-join-no" }, { label: w("join.go"), kind: "primary", testid: "tc-join-go", run: () => { go = true; } }],
  });
  s.node.addEventListener("close", () => { if (go) link(); else end(); });
}

// ---------------------------------------------------------------- the code

const M = { see: false, noted: false };                                  // the code that has just been made
const U = { see: false };                                                // the code in use

/** The code in a field that a password manager can read; hidden as one while see is false. */
const codeField = (code, see) => el("input", { type: see ? "text" : "password", class: "tc-code", readonly: true, value: showCode(code), autocomplete: "new-password", "aria-label": plain(w("use.code")), "data-testid": "tc-code", onfocus: e => e.target.select() });
const copyButton = (code, attrs = {}) => el("button", { class: "btn soft", type: "button", "data-testid": "tc-copy", ...attrs, onclick: async () => { if (await copyText(showCode(code))) toast(plain(w("use.copied"))); else seeCode(); } }, w("use.copy"));
const seeButton = (see, turn) => el("button", { class: "btn soft", type: "button", "aria-pressed": String(see), "data-testid": "tc-show", onclick: turn }, w(see ? "use.hide" : "use.show"));
function seeCode() { M.see = U.see = true; draw(); const f = $("[data-testid=tc-code]"); f.focus(); f.select(); }

function saveFile(code) {
  const text = plain(w("file.text", { code: showCode(code), url: pageUrl(), date: fmtDate(Date.now(), { year: "numeric", month: "long", day: "numeric" }) }));
  saveBlob(new Blob(["\ufeff" + text], { type: "text/plain;charset=utf-8" }), plain(w("file.name")) + ".txt");
  toast(t("share.saved"));
}
/** Safari forgets what a site keeps when nobody has opened it for a week. */
const isSafari = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);

/** 発行しました: the code is kept somewhere before anything else. */
function madeCard(code) {
  const box = codeField(code, M.see), note = el("p", { class: "tc-msg err-text", role: "alert", "data-testid": "tc-made-msg" });
  const save = el("form", { class: "stack tight", action: "teacher.html", method: "get", novalidate: true, "data-testid": "tc-made-form", onsubmit: e => {
    box.type = "password";                                               // what a password manager looks for
    if (!("PasswordCredential" in window)) return;                       // the page changes, and the browser asks. (No field has a name: nothing gets into the address)
    e.preventDefault();
    try { navigator.credentials.store(new window.PasswordCredential({ id: plain(w("user")), name: plain(w("user")), password: showCode(code) })).catch(() => {}); } catch { /* the other two ways are there */ }
  } }, userField(), box, el("button", { class: "btn tint wide", type: "submit", "data-testid": "tc-save" }, w("made.save")));
  return el("section", { class: "card", "aria-labelledby": "madeH", "data-testid": "tc-made" },
    el("h2", { id: "madeH", tabindex: "-1" }, w(store.get(UNNOTED_KEY) === "again" ? "made.again" : "made.title")),
    save,
    el("div", { class: "tc-pair" }, copyButton(code), el("button", { class: "btn soft", type: "button", "data-testid": "tc-file", onclick: () => saveFile(code) }, w("made.file"))),
    M.see ? null : seeButton(false, () => { M.see = true; draw(); }),
    el("p", { class: "hint" }, w("made.saveNote")),
    el("p", {}, w("made.care")),
    el("label", { class: "choice" }, el("input", { type: "checkbox", checked: M.noted, "data-testid": "tc-noted", onchange: e => { M.noted = e.target.checked; note.textContent = ""; } }), el("span", {}, w("made.noted"))),
    note,
    el("button", { class: "btn primary wide", type: "button", "data-testid": "tc-go", onclick: () => {
      if (!M.noted) { note.textContent = w("made.notedFirst"); $("[data-testid=tc-noted]").focus(); return; }
      store.del(UNNOTED_KEY);
      Object.assign(M, { see: false, noted: false });
      draw({ top: true });
    } }, w("made.go")),
    el("p", { class: "hint" }, w("made.hint")),
    isSafari() ? el("p", { class: "hint" }, w("made.safari")) : null);
}

/** ［ほかの端末で使う］: the QR code for a phone, the address for a computer. */
function otherDevice(code) {
  const qr = el("div", { class: "qr", "data-testid": "tc-qr" });
  qr.innerHTML = qrSvg(`${pageUrl()}#code=${code}`, { label: plain(w("other.qr")) });
  sheet({
    title: w("other.title"), testid: "tc-other", acts: [{ label: w("close"), testid: "tc-other-close" }],
    fields: [el("div", { class: "tc-other" },
      el("div", {}, el("h3", {}, w("other.phone")), el("p", { class: "hint" }, w("other.phoneNote")), qr),
      el("p", { class: "hint err-text" }, w("other.care")),
      el("div", { class: "stack tight" }, el("h3", {}, w("other.pc")), el("p", { class: "hint" }, w("other.pcNote")), el("p", { class: "url" }, pageUrl()),
        el("button", { class: "btn soft", type: "button", "data-testid": "tc-other-url", onclick: async () => { if (await copyText(pageUrl())) toast(t("share.copied")); } }, w("other.copyUrl"))))],
  });
}

// ---------------------------------------------------------------- in use

/** The sync does not work, or not at the moment. */
function troubleBand() {
  const s = state();
  if (!s.error || !s.on) return null;
  const passes = PASSES.has(s.error), known = ["full", "too_large", "storage", "newer", "unreadable"].includes(s.error);
  return el("div", { class: "band " + (passes ? "warn" : "bad"), role: "status", "data-testid": "tc-trouble" },
    el("p", {}, w(passes ? (s.sent ? "err.wait" : "err.waitUnsent") : known ? "err." + s.error : "err.other.sync")),
    s.error === "newer" ? el("button", { class: "btn", type: "button", onclick: () => location.reload() }, w("reload")) : null);
}

function useCards(code) {
  const n = countHere();
  return [
    troubleBand(),
    el("section", { class: "card", "aria-labelledby": "codeH" },
      el("h2", { id: "codeH", class: "sr-only" }, w("use.code")),
      codeField(code, U.see),
      el("div", { class: "tc-pair" }, seeButton(U.see, () => { U.see = !U.see; draw(); $("[data-testid=tc-show]").focus(); }), copyButton(code)),
      el("button", { class: "btn tint wide", type: "button", "data-testid": "tc-other-go", onclick: () => otherDevice(code) }, w("use.other")),
      el("p", { class: "hint" }, w("use.otherNote"))),
    el("section", { class: "card", "aria-labelledby": "keptH" }, el("h2", { id: "keptH" }, w("kept.title")),
      el("dl", { class: "tc-n", "data-testid": "tc-counts" }, KINDS.map(k => el("div", { "data-kind": k }, el("dt", {}, w("n." + k)), el("dd", {}, w("n", { n: n[k] }))))),
      el("p", { class: "hint" }, w("kept.note")),
      el("button", { class: "btn soft own", type: "button", "data-testid": "tc-now", onclick: async e => { const b = e.currentTarget; b.disabled = true; await syncNow(); draw(); $("[data-testid=tc-now]").focus(); } }, w("kept.now"))),
    el("section", { class: "card", "aria-labelledby": "endH" }, el("h2", { id: "endH" }, w("end.title")),
      el("button", { class: "btn soft wide", type: "button", "data-testid": "tc-leave", onclick: askLeave }, w("leave.go")),
      el("button", { class: "btn soft wide", type: "button", "data-testid": "tc-renew", onclick: askRenew }, w("renew.go")),
      el("button", { class: "btn danger wide", type: "button", "data-testid": "tc-remove", onclick: askRemove }, w("remove.go"))),
  ];
}

/** Something that takes a moment, from a sheet: its button says so, and the sheet stays when it does not work. */
async function during(node, busy, fn) {
  const acts = [...node.querySelectorAll("button")], main1 = acts.at(-1), label = main1.textContent, note = node.querySelector(".tc-msg");
  note.textContent = "";
  for (const b of acts) b.disabled = true;
  if (busy) main1.textContent = busy;
  try { await fn(); return true; } catch (e) {
    note.textContent = e.say || whyNot(e);
    for (const b of acts) b.disabled = false;
    main1.textContent = label;
    return false;
  }
}
const note = () => el("p", { class: "tc-msg err-text", role: "alert" });
/** The page is drawn anew once the sheet has closed. */
const afterwards = (s, text = "") => s.node.addEventListener("close", () => { draw({ top: true }); if (text) toast(plain(text), 6000); }, { once: true });

function askLeave() {
  let how = "keep";
  const pick = (value, title, more) => el("label", { class: "choice" }, el("input", { type: "radio", name: "leave", value, checked: how === value, "data-testid": `tc-leave-${value}`, onchange: () => { how = value; } }),
    el("span", {}, el("b", {}, title), el("span", { class: "hint" }, more)));
  const s = sheet({
    title: w("leave.title"), lead: w("leave.text"), testid: "tc-leave-ask",
    fields: [el("fieldset", { class: "tc-pick" }, pick("keep", w("leave.keep"), w("leave.keepNote")), pick("clear", w("leave.clear"), w("leave.clearNote"))), note()],
    acts: [{ label: w("cancel"), kind: "quiet" }, { label: w("leave.yes"), kind: "primary", testid: "tc-leave-yes", run: () => during(s.node, "", async () => {
      const all = await syncNow();                                       // the others get what is new here, if they can
      if (how === "clear" && !all) throw { say: w("leave.unsent") };
      await act(x => x.leave());
      if (how === "clear") for (const st = localStorage, keys = keysOf(st).filter(k => isTeacherKey(k) || PREVIEW.includes(k)); keys.length;) st.removeItem(keys.pop());
      U.see = false;
      afterwards(s, w("leave.done"));
    }) }],
  });
}

function askRenew() {
  const s = sheet({
    title: w("renew.title"), lead: w("renew.text"), testid: "tc-renew-ask",
    fields: [el("ul", { class: "tc-points" }, [1, 2, 3].map(i => el("li", {}, w("renew." + i)))), note()],
    acts: [{ label: w("cancel"), kind: "quiet" }, { label: w("renew.yes"), kind: "primary", testid: "tc-renew-yes", run: () => during(s.node, w("renew.busy"), async () => {
      // (The mark goes with the code: should this tab be closed in the middle, the next page says that there is another code to be kept)
      const was = store.get(UNNOTED_KEY), mark = v => (v ? store.set(UNNOTED_KEY, v) : store.del(UNNOTED_KEY));
      try { await act(x => x.renew(() => mark("again"))); } catch (e) { mark(was); throw e; }
      Object.assign(M, { see: true, noted: false });
      U.see = false;
      afterwards(s);
    }) }],
  });
}

function askRemove() {
  const s = sheet({
    title: w("remove.title"), lead: w("remove.text"), testid: "tc-remove-ask", fields: [el("p", {}, el("b", {}, w("remove.care"))), note()],
    acts: [{ label: w("cancel"), kind: "quiet" }, { label: w("remove.yes"), kind: "danger solid", testid: "tc-remove-yes", run: () => during(s.node, "", async () => {
      await act(x => x.remove());
      U.see = false;
      afterwards(s, w("remove.done"));
    }) }],
  });
}

// ---------------------------------------------------------------- the page

function draw({ top = false } = {}) {
  const own = sync.mine(), shared = isShared(), made = own && !shared && store.get(UNNOTED_KEY), at = document.activeElement && document.activeElement.dataset.testid;
  document.title = plain(`${w("title")} | ${t("site.page")}`);
  const head = el("div", { class: "tc-head" }, el("div", { class: "tc-h" }, el("h1", { tabindex: "-1" }, w("title")), own ? syncSign() : null), own ? null : el("p", { class: "lead" }, w("lead")));
  const body = DEMO || (!own && !canSeal()) ? [el("div", { class: "band warn", "data-testid": "tc-cannot" }, el("p", {}, w(DEMO ? "demo" : "cannot"))), whatCard()]
    : shared && own ? [troubleBand(), el("section", { class: "card", "data-testid": "tc-shared-use" }, el("h2", {}, w("shared.title")), el("p", {}, w("shared.text")), el("p", { class: "hint" }, w("shared.no")))]
    : made ? [troubleBand(), madeCard(own.code)]
    : own ? useCards(own.code)
    : [goneBand(), el("div", { class: "tc-two" + (haveFirst ? " have-first" : "") }, newCard(), haveCard()), whatCard()];
  put(main, head, body);
  if (top) { scrollTo(0, 0); (made ? $("#madeH") : $("h1", main)).focus({ preventScroll: true }); }
  else if (at) { const n = $(`[data-testid="${at}"]`, main); if (n && document.activeElement !== n) n.focus({ preventScroll: true }); }
}

initThemeButton($("#themeBtn"));
initLangButtons();
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
draw();
addEventListener("langchange", () => { F.note = ""; msg.textContent = ""; draw(); });
if (!DEMO) {
  start();
  // Another tab, or the sync itself, has changed what is shown here. (Not while a sheet is open or something is typed)
  let was = "";
  onState(s => {
    const is = [s.on, s.error, s.sent && s.error, store.get(UNNOTED_KEY)].join();
    if (is !== was && !F.busy && !$("dialog[open]")) { was = is; draw(); }
  });
  addEventListener("pc:synced", () => { if (sync.mine() && !F.busy && !$("dialog[open]")) draw(); });     // (busy: the new code is shown once its place is there)
}

// 授業パック for teachers, in share.html (js/share.js loads this module only for packs):
//   #exp=pack                  make a pack: its name, its steps (handed out already, or handed out with it), the
//                              reaction paper. What is made is kept by itself as a draft (a plan, js/workspace.js);
//                              &at=<week>: where it goes; &plan=<id>: one that was begun before
//   #exp=pack&edit=<pack>      change one that is handed out (its heading alone: on its page)
//   #exp=pack&again=<pack>     make a new one from the copy of an earlier one (js/kept.js): every step is handed out anew
//                              (&view=qr with these: the last look before it is handed out)
//   #open=<pack>               集計: its steps, how many answered, and the button that opens the next step
//   #open=<pack>&view=qr       配布・QR: one student link and QR code, what students see, how long it is kept, the teacher
//                              URL (with every step's key after #: it never reaches a server)
//   #open=<step>&pack=<pack>   a step's results (js/share.js), under the pack's tabs (mountTabs)
// A pack is a session with exp "pack" (js/lesson-pack.js); its steps keep their own codes, keys and results.
// Between the steps there may be waiting pages (its waits): students see 「しばらくお待ちください」 until the teacher
// presses ［②を開く］, on the pack's page or in the tabs above a step's results.

import { t, tIn, lang, plain, fmtDate } from "./i18n.js";
import { el, put, copyable, toast } from "./util.js";
import { sheet } from "./ui.js";
import { api, DEMO, HOME, NO_ITEMS, SID_RE, mySessions, rememberSession, findSession, updateSession, forgetSession } from "./api.js";
import { EXPERIMENTS, byId, loadSpec } from "./experiments.js";
import { qrSvg } from "./qr.js";
import { SITE_ROOT } from "../config.js";
import { SURVEY, blankForm, cleanForm, FormError } from "./survey/form.js";
import { isBlank } from "../survey/resume.js";
import { LIB_KEY, MORE_KEY } from "../survey/saved.js";
import { readSets } from "../survey/sets.js";
import { PACK, PACK_LIMITS, END, cleanRiape, riapeLink, readPrefill, gformUrl, stepKind, packConfig, line, waitPos, nextWait, readHandout } from "./lesson-pack.js";
import { lessonUrl, markOf, endName } from "./lesson-bar.js";
import { waitMark } from "./wait.js";
import { prefillGuide, typedFor } from "./gform-guide.js";
import { findKept, keepHandout, keptForm, readKept } from "./kept.js";
import { keptList, keptDate, daysOf } from "./kept-list.js";
import { newRow, pagesOf, rowWhere } from "./item-bar.js";
import { madeWords, nameOf, readAll, subjectsOf, w as ws, whyNot } from "./place.js";
import { DRAFT_KEY, PLANS_MAX, WS_KEY, change, fileSlot, findPlan, findTopic, followTitle, formNow, handedOut, keepSurvey, placeAt, putPlan, removePlan, rowsOf } from "./workspace.js";
import { addSurveyWords } from "./survey/words.js";
import { sorted } from "./join.js";
import { idNow, placeWith, syncing, toCode, withKey } from "./teacher-page.js";
import { isShared } from "./device.js";

addSurveyWords();            // "sv." words: a survey's name, and why its questions cannot be handed out

const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const DAYS_MAX = 90;
const svg = d => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  up: svg('<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"/>'),
  down: svg('<path d="M10 4.5v11M5.5 11 10 15.5 14.5 11"/>'),
  x: svg('<path d="M6 6l8 8M14 6l-8 8"/>'),
};
function iconBtn(icon, label, onclick, { disabled = false, testid = null } = {}) {
  const b = el("button", { type: "button", class: "icon-btn pack-icon", "aria-label": label, title: label, disabled, onclick, "data-testid": testid });
  b.innerHTML = ICON[icon];
  return b;
}
const kindWord = exp => t(exp === SURVEY ? "lesson.kind.survey" : "lesson.kind.exp");
const num = n => Number(n).toLocaleString(lang() === "ja" ? "ja-JP" : "en-GB");

/** The teacher URL of a pack: its key, and after it the keys of its steps known in this browser. */
export function packAdminUrl(p, key, steps) {
  const sk = steps.map(s => findSession(s.sid)).filter(m => m && KEY_RE.test(m.key)).map(m => `${m.sid}.${m.key}`).join("~");
  return new URL(`share.html#s=${p}&k=${key}${sk ? "&sk=" + sk : ""}`, SITE_ROOT).href;
}

/** From a pack's teacher URL (#s=…&k=…&sk=…): keep its steps' keys in this browser (share.js route). */
export function rememberStepKeys(p, config, expiresAt, sk) {
  const pack = packConfig(config);
  for (const part of String(sk || "").split("~")) {
    const [sid, key] = part.split(".");
    const step = pack.steps.find(s => s.sid === sid);
    if (!step || !SID_RE.test(sid) || !KEY_RE.test(key || "")) continue;
    const known = findSession(sid);
    rememberSession({ sid, key, exp: step.exp, title: known ? known.title : pack.title, expires_at: known ? known.expires_at : expiresAt,
      created_at: known ? known.created_at : Date.now(), pack: p });
  }
}

/** A step's name in a language: as the teacher wrote it, else the experiment's name, else "ステップ 2". */
function nameIn(l, step, i) {
  if (step.title) return step.title;
  if (stepKind(step) === "exp" && step.exp) return plain(tIn(l, `exp.${step.exp}.title`));
  return plain(tIn(l, "lesson.untitled", { n: i + 1 }));
}
/** The same on the teacher's pages: a survey step without a name is called by its own title, when this browser knows it. */
const nameHere = (s, i) => (!s.title && s.exp === SURVEY && (keptForm(s.sid) || {}).title) || nameIn(lang(), s, i);

/** The notice for Moodle and other course pages, in the pack's language. */
function noticeOf(p, pack) {
  const l = pack.lang, url = lessonUrl(p);
  const names = pack.steps.map((s, i) => `${markOf(i)} ${nameIn(l, s, i)}`);
  names.push(`${markOf(pack.steps.length)} ${plain(tIn(l, pack.riape.mode !== "none" ? "lesson.end.riape" : "lesson.end.plain"))}`);
  return [
    tIn(l, "pack.notice.head", { title: pack.title || plain(tIn(l, "lesson.untitledPack")) }),
    tIn(l, "notice.url", { url }),
    tIn(l, "notice.code", { code: p }),
    tIn(l, "pack.notice.steps", { list: names.join(l === "ja" ? "、" : ", ") }),
    tIn(l, pack.riape.mode !== "none" ? "pack.notice.do" : "pack.notice.doPlain"),
  ].map(plain).join("\n");
}

// ---------------------------------------------------------------- waiting pages

/** What a wait stands before, as its button says it: "②", or the name of the end (「リアペ提出」). */
const waitName = (pack, w) => { const i = waitPos(pack, w); return i < pack.steps.length ? markOf(i) : endName(pack); };

/** Let students go on (or wait there again) → the pack as it is now; null when it did not work (said in a toast). */
async function openWait(p, pack, w, open, ctx) {
  try {
    const now = packConfig((await withKey(p, key => api.update(p, key, { wait: { before: w.before, open } }))).config);
    read.set(p, now);
    toast(t(open ? "pack.wait.opened" : "pack.wait.closed", { name: waitName(pack, w) }), open ? 5000 : 2600);
    return now;
  } catch (e) {
    toast(ctx.errorText(e));
    return null;
  }
}

/** ［②を開く］ for the wait that comes next (null: there is none): above a step's results. */
function goNode(p, pack, ctx, again) {
  const w = nextWait(pack);
  if (!w) return null;
  const name = waitName(pack, w);
  const btn = el("button", { class: "btn primary", type: "button", "data-testid": "pack-tab-open", onclick: async () => {
    btn.disabled = true;
    const now = await openWait(p, pack, w, true, ctx);
    if (now) again(now); else btn.disabled = false;
  } }, t("pack.wait.open", { name }));
  return el("div", { class: "pack-go" }, btn, el("p", { class: "hint", text: t("pack.wait.openNote", { name }) }));
}

// ---------------------------------------------------------------- the tabs above a step's results

// The row stands there at once, with what this page read of the pack before (or, without what waits, with the copy in
// this browser): coming in later it would push down what is just being pressed, and the press would be lost. The reply
// draws it again only when it says something else.
const read = new Map();                          // code → packConfig
let said = "";                                   // what the row says now
const keptPack = p => {
  const e = findKept(p), { waits, ...pack } = e ? packConfig(e.pack) : {};
  return e ? pack : null;
};

/** Over a step's results (#open=<step>&pack=<pack>): the pack's steps as tabs, the button that opens the next step
 *  when students wait for it, and what students get. here(): is it still this step that is looked at? */
export async function mountTabs(nav, p, sid, ctx, here) {
  const mine = findSession(p), known = mine && (read.get(p) || keptPack(p));
  const show = pack => {
    const says = JSON.stringify([p, sid, lang(), pack, pack.steps.map(nameHere)]);
    if (!nav.hidden && says === said) return;
    said = says;
    drawTabs(nav, p, sid, pack, ctx, show);
    nav.hidden = false;
  };
  if (known) show(known); else nav.hidden = true;
  if (!mine) return false;
  try {
    const pack = packConfig((await withKey(p, key => api.results(p, key, NO_ITEMS))).config);
    read.set(p, pack);
    if (here()) show(pack);
    return true;
  } catch (e) { return !!known && e.code !== "not_found" && e.code !== "bad_key"; }
}
function drawTabs(nav, p, sid, pack, ctx, again) {
  put(nav,
    el("div", { class: "pack-tabs-row", role: "list" },
      el("a", { class: "pack-tab home", role: "listitem", href: "#open=" + p, "data-testid": "pack-tab-home" }, t("pack.tabs.home")),
      pack.steps.map((s, i) => el("a", {
        class: "pack-tab" + (s.sid === sid ? " here" : ""), role: "listitem", href: `#open=${s.sid}&pack=${p}`,
        "aria-current": s.sid === sid ? "page" : null, "data-testid": `pack-tab-${i + 1}`,
      }, `${markOf(i)} ${nameHere(s, i)}`))),
    goNode(p, pack, ctx, again),
    el("p", { class: "hint", text: t("pack.tabs.note", { title: pack.title || plain(t("lesson.untitledPack")) }) }));
  nav.setAttribute("aria-label", plain(t("pack.tabs.label")));
}

// ---------------------------------------------------------------- the pack's page

// What is on the page now, so that a change of language draws it again (onLang).
let shown = null;
/** Before something else is drawn: what the page has open closes. */
const leave = () => { if (shown && shown.pics) shown.pics.close(); };
export function onLang() {
  if (!shown) return;
  if (shown.kind === "pack") drawPack(shown.root, shown.p, shown.ctx, shown.at);
  else drawNew(shown.root, shown.ctx);           // the form keeps what was typed (N)
}

const EVERY = 10_000;                            // the numbers on the pack's page: asked for again while it is looked at

/** at: "results" (集計) or "share" (配布・QR); end: with the question whether to delete it. */
export async function renderPack(root, p, ctx, { at = "results", end = false } = {}) {
  if (!root.hidden && shown && shown.turn && shown.p === p && !end) return shown.turn(at);        // the other page of the same pack
  return drawPack(root, p, ctx, at, end);
}

async function drawPack(root, p, ctx, at, end = false) {
  leave();
  const here = shown = { kind: "pack", root, p, ctx, at, turn: null, pics: null };
  const mine = findSession(p);
  if (!mine) { ctx.message(t("share.notMine", { code: p })); ctx.showOnly(""); return; }
  let most = 0;                                  // answers to the step that most have answered
  const drawBar = () => {
    const row = rowWhere(r => r.sid === p && r.state === "live") || newRow({ kind: PACK, exp: PACK, state: "live", sid: p, title: (findSession(p) || {}).title || "" });
    ctx.bar.draw({ row, view: here.at, to: pagesOf(row), ids: { edit: "pack-change" }, n: most, moved: drawBar });
    document.title = plain(`${ws(here.at === "share" ? "share" : "bar.results")} ${p} | ${nameOf(row)} | ${t("site.page")}`);
  };
  here.turn = to => {
    here.at = root.dataset.at = to;
    scrollTo(0, 0);
    drawBar();
  };
  here.draw = () => { drawBar(); if (here.pics) here.pics.update(); };
  ctx.showOnly("pack");
  root.replaceChildren(el("p", { class: "status", text: t("lesson.loading") }));
  here.turn(at);
  let r;
  try { r = await withKey(p, key => api.results(p, key, NO_ITEMS)); } catch (e) {
    if (shown !== here) return;
    if (e.code === "bad_key") { ctx.message(t("share.renewed"), "", toCode()); ctx.showOnly(""); return; }
    if (e.code === "not_found") { forgetSession(p); ctx.message(t("share.gone")); ctx.showOnly(""); return; }
    ctx.message(ctx.errorText(e));
    root.replaceChildren();
    return;
  }
  if (shown !== here) return;                    // another page was opened meanwhile
  let pack = packConfig(r.config);
  read.set(p, pack);
  updateSession(p, { title: pack.title, expires_at: r.expires_at });
  for (const s of pack.steps) if (findSession(s.sid)) updateSession(s.sid, { pack: p });
  const url = lessonUrl(p), title = pack.title || plain(t("lesson.untitledPack"));
  drawBar();

  const urlNode = el("p", { class: "url", "data-testid": "pack-url", text: url });
  const notice = copyable(el("pre", { class: "notice" }), noticeOf(p, pack));
  const adminNode = el("p", { class: "url", hidden: true });
  const counts = new Map(pack.steps.map(s => [s.sid, el("span", { class: "pack-count muted" })]));
  const stepRow = (s, i) => {
    const m = findSession(s.sid), count = counts.get(s.sid);
    return el("li", { class: "pack-row" },
      el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(i) }),
      el("span", { class: "stack tight pack-row-text" },
        el("span", { class: "lesson-step-name ugc", text: nameHere(s, i) }),
        el("span", { class: "muted small pack-row-line" }, el("span", {}, `${kindWord(s.exp)} · ${t("home.code")} ${s.sid}`), count)),
      m ? el("a", { class: "btn tint", href: `#open=${s.sid}&pack=${p}`, "data-testid": `pack-open-${i + 1}` }, t("pack.openResults"))
        : el("span", { class: "hint pack-nokey", text: t("pack.noKey") }));
  };
  // A waiting page, where it stands between the steps: ［②を開く］ lets the class go on
  const waitRow = w => {
    const name = waitName(pack, w), id = w.before === END ? "end" : waitPos(pack, w) + 1;
    const btn = el("button", { class: "btn" + (w.open ? " soft" : w === nextWait(pack) ? " primary" : ""), type: "button", "data-testid": `pack-wait-open-${id}`,
      "aria-label": w.open ? plain(t("pack.wait.closeOf", { name })) : null, onclick: async () => {
        btn.disabled = true;
        const now = await openWait(p, pack, w, !w.open, ctx);
        if (now) { pack = now; drawRows(); } else btn.disabled = false;
      } }, t(w.open ? "pack.wait.close" : "pack.wait.open", { name }));
    return el("li", { class: "pack-wait" + (w.open ? " open" : ""), "data-testid": `pack-wait-${id}` },
      waitMark(),
      el("span", { class: "stack tight pack-row-text" },
        el("span", { class: "row tight-row" }, el("b", { text: t("pack.wait.before", { name }) }),
          el("span", { class: "chip " + (w.open ? "ok" : "mute"), text: t(w.open ? "pack.wait.isOpen" : "pack.wait.isClosed") })),
        w.note ? el("span", { class: "muted small ugc", text: w.note }) : null),
      btn);
  };
  const rowsBox = el("ol", { class: "pack-rows pack-steps-live", "data-testid": "pack-steps" });
  const drawRows = () => {
    const at = i => (pack.waits || []).filter(w => waitPos(pack, w) === i).map(waitRow);
    put(rowsBox, pack.steps.map((s, i) => [at(i), stepRow(s, i)]).flat(2), at(pack.steps.length));
  };
  drawRows();
  const keptNote = el("p", { class: "hint", "data-testid": "pack-kept" });
  /** How many have answered each step; the first time with the questions of the surveys, for the copy. */
  const loadCounts = async forms => {
    let top = 0;
    await Promise.all(pack.steps.map(async s => {
      const m = findSession(s.sid), node = counts.get(s.sid);
      if (!m || !node) return;
      try {
        const x = await withKey(s.sid, key => api.results(s.sid, key, NO_ITEMS, !!forms && s.exp === SURVEY));
        if (forms && x.form) forms.set(s.sid, { form: x.form, seen: x.now });
        top = Math.max(top, x.devices);
        const text = `${t("pack.count", { n: x.devices })} · ${t(x.open ? "share.isOpen" : "share.isClosed")}`;
        if (node.textContent !== text) node.textContent = text;
        updateSession(s.sid, { n: x.devices, expires_at: x.expires_at, closed: x.open ? 0 : 1 });
        if (here.pics) here.pics.counted(s.sid, x.devices);
      } catch (e) {
        if (e.code === "not_found") node.textContent = t("pack.stepGone");
      }
    }));
    if (shown !== here || root.hidden) return;
    most = Math.max(most, top);
    ctx.bar.count(most);
  };
  const keepCopy = async () => {
    const forms = new Map();
    await loadCounts(forms);
    // The copy for another year, with the questions as they are now
    const ok = keepHandout({ sid: p, exp: PACK, title: pack.title, lang: pack.lang, days: daysOf(mine, r.expires_at), at: mine.created_at,
      pack: { ...pack, steps: pack.steps.map(s => ({ ...s, ...forms.get(s.sid) })) } });
    const kept = ok && findKept(p), without = kept ? kept.pack.steps.filter(s => s.exp === SURVEY && !s.form) : [];
    keptNote.textContent = !kept ? t("pack.kept.no")
      : without.length ? t("pack.kept.part", { names: without.map(s => { const i = pack.steps.findIndex(x => x.sid === s.sid); return `${markOf(i)} ${nameIn(lang(), s, i)}`; }).join(t("pack.sep")) })
      : t("pack.kept.yes");
    if (shown === here) drawBar();                                    // with the names of its steps now
  };
  /** The next step may have been opened from another device of the teacher: the phone in the hand, and this page on the screen. */
  const loadWaits = async () => {
    if (!pack.waits || !syncing()) return;
    try {
      const { waits } = packConfig((await withKey(p, key => api.results(p, key, NO_ITEMS))).config);
      if (shown !== here || JSON.stringify(waits) === JSON.stringify(pack.waits)) return;
      pack = { ...pack, waits };
      read.set(p, pack);
      drawRows();
    } catch { /* the next time */ }
  };
  const again = () => setTimeout(async () => {
    if (shown !== here || root.hidden) return;                        // another page is open
    if (!document.hidden) await Promise.all([loadCounts(), loadWaits()]);
    again();
  }, EVERY);
  const riapeText = () => {
    const r = pack.riape;
    if (r.mode === "gform") return t(r.entries.length === 1 && r.entries[0].what === "all" ? "pack.riapeGformAll" : "pack.riapeGformSplit");
    if (r.mode === "page") return t("pack.riapePage", { url: r.url });
    return t("pack.riapeNone");
  };
  const confirmBox = el("div", { class: "confirm", hidden: true },
    el("span", { text: t("pack.askDelete") }),
    el("button", { class: "btn danger solid", type: "button", "data-testid": "pack-delete-yes", onclick: async () => {
      try {
        await withKey(p, key => api.remove(p, key, "session"));
        forgetSession(p);
        for (const s of pack.steps) if (findSession(s.sid)) updateSession(s.sid, { pack: "" });
        toast(t("pack.deleted"));
        location.href = HOME + "#my";
      } catch (e) { toast(ctx.errorText(e)); }
    } }, t("pack.delete")),
    el("button", { class: "btn", type: "button", onclick: () => { confirmBox.hidden = true; } }, t("share.cancel")));

  // The heading of the students' stepper: changed here at any time, without opening the whole form
  const titleBox = el("div", { class: "pack-title-edit", hidden: true });
  const titleBtn = el("button", { class: "btn quiet", type: "button", "aria-expanded": "false", "data-testid": "pack-title-edit", onclick: () => {
    titleBox.hidden = !titleBox.hidden;
    titleBtn.setAttribute("aria-expanded", String(!titleBox.hidden));
    if (titleBox.hidden) return;
    const box = el("input", { type: "text", maxlength: String(PACK_LIMITS.title), value: pack.title, placeholder: t("pack.namePh"), "data-testid": "pack-title-input" });
    const save = el("button", { class: "btn primary", type: "submit", "data-testid": "pack-title-save" }, t("pack.titleSave"));
    put(titleBox, el("form", { class: "stack tight", onsubmit: async ev => {
      ev.preventDefault();
      save.disabled = true;
      try {
        const u = await withKey(p, key => api.update(p, key, { config: { title: line(box.value, PACK_LIMITS.title), lang: pack.lang } }));
        updateSession(p, { title: u.config.title });
        toast(t("pack.titleSaved"));
        drawPack(root, p, ctx, here.at);
      } catch (e) { toast(ctx.errorText(e)); save.disabled = false; }
    } },
      el("label", { class: "field" }, el("span", { text: t("pack.nameLabel") }), box),
      el("p", { class: "hint", text: t("pack.nameNote") }),
      el("div", { class: "row" }, save, el("button", { class: "btn", type: "button", onclick: () => titleBtn.click() }, t("share.cancel")))));
    box.focus();
    box.select();
  } }, t(pack.title ? "pack.titleEdit" : "pack.titleAdd"));

  /** 30 more days: for the pack and for the answers of its steps, as far as their keys are here (never fewer than now). */
  const extend = async () => {
    const until = Date.now() + 30 * 86_400_000;
    try {
      const u = await withKey(p, key => api.update(p, key, { days: 30 }));
      updateSession(p, { expires_at: u.expires_at });
      for (const m of pack.steps.map(s => findSession(s.sid))) {
        if (!m || m.expires_at >= until) continue;
        try { updateSession(m.sid, { expires_at: (await withKey(m.sid, key => api.update(m.sid, key, { days: 30 }))).expires_at }); } catch (e) { if (e.code !== "not_found") throw e; }
      }
      toast(t("share.extended"));
      drawPack(root, p, ctx, here.at);
    } catch (e) { toast(ctx.errorText(e)); }
  };
  // The pictures to hand out after class, of the steps whose answers this browser can read. What draws them is loaded after the page.
  const withPics = pack.steps.map((s, i) => ({ sid: s.sid, exp: s.exp, mark: markOf(i), name: nameHere(s, i) })).filter(s => findSession(s.sid));
  const pics = el("section", { class: "card stack pack-pics v-results", "aria-labelledby": "packPicsHead", "data-testid": "pack-pics", hidden: true });
  const loadPics = async () => {
    try {
      const { packPictures } = await import("./pack-pictures.js");
      if (shown !== here) return;
      here.pics = packPictures(pics, { steps: withPics, pack: p, errorText: ctx.errorText });
      pics.hidden = false;
    } catch { /* no connection: the page says so where it counts */ }
  };
  const qr = el("div", { class: "qr", "data-testid": "pack-qr" });
  qr.innerHTML = qrSvg(url, { label: plain(t("share.qrLabel")) });
  const about = el("details", { class: "more", open: end, "data-testid": "pack-about" },
    el("summary", { text: t("pack.about") }),
    el("div", { class: "stack" },
      el("div", { class: "stack tight" },
        el("p", { class: "hint", text: t("pack.adminNote") }),
        el("div", { class: "row" }, el("button", { class: "btn", type: "button", "data-testid": "pack-copy-admin", onclick: async () => {
          adminNode.textContent = packAdminUrl(p, (findSession(p) || mine).key, pack.steps);
          adminNode.hidden = false;
          await ctx.copyFrom(adminNode);
        } }, t("share.copyAdmin"))),
        adminNode),
      el("div", { class: "stack tight admin-box" },
        el("p", { class: "hint", text: t("pack.again.note") }),
        el("div", { class: "row" }, el("a", { class: "btn", href: `#exp=pack&again=${p}`, "data-testid": "pack-again" }, ws("again"))), keptNote),
      el("div", { class: "stack tight admin-box" },
        el("p", { class: "hint", text: t("pack.deleteNote") }),
        el("div", { class: "row" }, el("button", { class: "btn danger", type: "button", onclick: () => { confirmBox.hidden = false; } }, t("pack.delete"))),
        confirmBox)));

  root.replaceChildren(
    // 配布・QR
    el("section", { class: "card qr-big v-share", "aria-labelledby": "packQrHead" }, qr,
      el("div", { class: "stack qr-ways" },
        el("div", { class: "stack tight" },
          el("h2", { id: "packQrHead", class: "h-sm", text: t("share.qrHead") }),
          el("p", { class: "code-line" }, t("home.code"), " ", el("span", { class: "code", "data-testid": "pack-code", text: p })),
          el("p", { class: "hint", text: t("share.scan") }),
          el("div", { class: "row" }, el("button", { class: "btn primary", type: "button", onclick: e => ctx.openBig(url, title, p, null, e.currentTarget) }, t("share.big")))),
        el("div", { class: "stack tight" },
          el("h2", { class: "h-sm", text: t("share.linkHead") }),
          urlNode,
          el("div", { class: "row" },
            el("button", { class: "btn tint", type: "button", "data-testid": "pack-copy-link", onclick: () => ctx.copyFrom(urlNode) }, t("share.copyLink")),
            el("button", { class: "btn", type: "button", onclick: () => ctx.copyFrom(notice) }, t("share.copyNotice"))),
          el("p", { class: "hint", text: t("pack.linkNote") }),
          el("details", { class: "more" }, el("summary", { text: t("share.noticeShow") }), notice)))),
    el("section", { class: "card v-share", "aria-labelledby": "packStudentHead" },
      el("div", { class: "row between" },
        el("h2", { id: "packStudentHead", class: "h-sm", text: t("pack.studentHead") }),
        el("a", { class: "btn", href: url, target: "_blank", rel: "noopener" }, t("pack.studentView"))),
      el("div", { class: "row pack-title-row" }, el("p", {}, t("pack.headingIs"), el("b", { class: "ugc", text: pack.title || plain(t("pack.headingNone")) })), titleBtn),
      pack.title ? null : el("p", { class: "hint", text: t("pack.titleNone") }),
      titleBox,
      el("p", {}, t("pack.riapeIs"), el("span", { "data-testid": "pack-riape", text: riapeText() })),
      el("p", { class: "muted", text: t("pack.includeIs", { how: plain(t("pack.include." + pack.riape.includeSurvey)) }) })),
    el("section", { class: "card v-share", "aria-labelledby": "packTermHead" },
      el("h2", { id: "packTermHead", class: "h-sm", text: t("share.term") }),
      el("p", { text: t("pack.expiry", { date: fmtDate(r.expires_at, { year: "numeric", month: "short", day: "numeric" }) }) }),
      el("div", { class: "row" }, el("button", { class: "btn", type: "button", onclick: extend }, t("share.extend"))),
      about),
    // 集計
    el("section", { class: "card v-results", "aria-labelledby": "packStepsHead" },
      el("div", { class: "row between" },
        el("h2", { id: "packStepsHead", class: "h-md", text: t("pack.stepsHead") }),
        el("button", { class: "btn", type: "button", onclick: () => loadCounts() }, t("pack.refresh"))),
      pack.waits ? el("p", { class: "hint", text: t("pack.wait.liveNote") }) : null,
      rowsBox),
    pics);
  if (end) { confirmBox.hidden = false; confirmBox.scrollIntoView({ block: "center" }); }
  keepCopy();
  if (withPics.length) loadPics();
  again();
  ctx.sayStored([p, ...pack.steps.map(s => s.sid)], () => packAdminUrl(p, (findSession(p) || mine).key, pack.steps));
}

// ---------------------------------------------------------------- making or changing a pack

const N = {};
const noRiape = () => ({ mode: "none", prefill: "", form: "", entries: [], url: "", includeSurvey: "summary" });
function freshState() {
  Object.assign(N, {
    edit: "", title: "", lang: lang(), days: 30,
    view: "edit",           // or "share": the last look before it is handed out
    plan: "", kept: "",     // the draft it is kept as (js/workspace.js), and what of it was kept last: signature()
    was: "", gone: false,   // the draft as it is stored (asStored); it was deleted, or handed out, on another device of the teacher
    at: "", place: null,    // the week it is for: as the address says, and once it is known
    from: "", done: false, failed: "",          // the earlier pack it was filled in from; handed out; why it is not kept
    again: null,            // made from a copy: { title, date, missing: [names of steps that are not in it] }
    base: null,             // the list of copies to start from (js/kept-list.js)
    steps: [],              // { src: "mine" | "exp" | "survey", sid?, exp, fid?, form?, title, wait?: { note, open } }
                            // fid: the saved survey it is, which may change until the pack is handed out
    endWait: null,          // the waiting page before the end: { note, open }, or null (as a step's wait)
    picking: "",            // the list open under the steps: "" | "mine" | "exp" | "survey" | "paste"
    paste: "", pasteMsg: null,          // what was pasted to add a handout of another browser, and what came of it
    riape: noRiape(),
    guide: { split: false, open: true },      // the drawings of how to make the form's link (js/gform-guide.js)
    busy: false, msg: null,
  });
}

const samples = new Map();   // experiment → an example result string (its spec's sample)
function seeded(seed) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  return {
    normal(m, sd) { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); },
    chance: p => rnd() < p,
  };
}
async function sampleOf(exp) {
  if (!samples.has(exp)) {
    try { samples.set(exp, String((await loadSpec(exp)).sample(seeded(11)) || "")); } catch { samples.set(exp, ""); }
  }
  return samples.get(exp);
}

/** The title a step gets: as typed, else the title of the survey itself. ("": students see the experiment's name, or 「ステップ 2」.) */
const titleOf = s => line(s.title || (s.exp === SURVEY && (s.form || (s.sid && keptForm(s.sid)) || {}).title) || "", PACK_LIMITS.stepTitle);
/** What students call step i of the form, in the language l. */
const shownName = (s, i, l = lang()) => nameIn(l, { exp: s.exp, title: titleOf(s) }, i);
/** A survey made here whose questions are still to be written. */
const isEmpty = s => s.src === "survey" && !!s.form && isBlank(s.form);
/** What this browser has handed out and can be a step. */
const canBeStep = m => m.exp !== PACK && (m.exp === SURVEY || !!(byId(m.exp) && byId(m.exp).collect));

/** The reaction paper as set in the form: { riape } or { error }. */
function riapeOf() {
  const r = N.riape;
  if (r.mode === "gform") {
    if (!r.form) return { error: r.prefill.trim() ? t("pack.gform.notForm") : t("pack.err.riape") };
    const entries = r.entries.filter(e => e.what).map(e => ({ entry: e.entry, what: e.what }));
    if (!entries.length) return { error: t("pack.gform.noneUsed") };
    if (entries.length > 1 && entries.some(e => e.what === "all")) return { error: t("pack.gform.conflict") };
    if (new Set(entries.map(e => e.what)).size !== entries.length) return { error: t("pack.gform.dup") };
    return { riape: { mode: "gform", form: r.form, entries, includeSurvey: r.includeSurvey } };
  }
  if (r.mode === "page") {
    try { return { riape: cleanRiape({ mode: "page", url: r.url, includeSurvey: r.includeSurvey }, true) }; } catch { return { error: t("pack.page.bad") }; }
  }
  return { riape: { mode: "none", includeSurvey: r.includeSurvey } };
}

/** The reaction paper of a pack, into the form; of a draft, its link may not be complete yet ({ prefill } or url). */
function setRiape(rp) {
  if (!rp) return;
  N.riape.mode = rp.mode;
  N.riape.includeSurvey = rp.includeSurvey;
  if (rp.mode === "gform" && rp.form) {
    N.riape.form = rp.form;
    // The link as a teacher makes it, with the words of the guide typed into its fields
    N.riape.entries = rp.entries.map(e => ({ entry: e.entry, value: typedFor(e.what), what: e.what }));
    N.riape.prefill = gformUrl(rp.form, rp.entries.map(e => ({ entry: e.entry, text: typedFor(e.what) })));
    N.guide = { split: !rp.entries.some(e => e.what === "all"), open: false };
  } else if (rp.prefill) typeLink(rp.prefill);
  if (rp.mode === "page") N.riape.url = rp.url || "";
}
/** The form's link as typed: the form and its fields, as far as they can be read. */
function typeLink(text) {
  const g = text.trim() ? readPrefill(text) : null, ok = g && !g.error;
  Object.assign(N.riape, { prefill: text, form: ok ? g.form : "", entries: ok ? g.entries : [] });
}

// ---- a new pack is a draft from its first word on: kept by itself, listed in 授業・マイ教材, and gone when it is handed out

/** All of the form that a draft keeps. */
const setNow = () => ({ lang: N.lang, days: N.days, endWait: N.endWait,
  riape: riapeOf().riape || { mode: N.riape.mode, includeSurvey: N.riape.includeSurvey, prefill: N.riape.prefill, url: N.riape.url },
  steps: N.steps.map(({ src, sid, exp, fid, form, title, wait }) => ({ src, sid, exp, fid, form, title, wait })) });
const signature = () => JSON.stringify([line(N.title, PACK_LIMITS.title), setNow()]);
const isChanged = () => !N.done && signature() !== N.kept;

/** The form filled in from a draft: its saved surveys as they are now. */
function fillPlan({ title, set }, d) {
  const wait = v => (v && typeof v === "object" ? { note: line(v.note, PACK_LIMITS.note), open: !!v.open } : null);
  Object.assign(N, { title, lang: set.lang === "en" || set.lang === "ja" ? set.lang : lang(), days: Number(set.days) || 30, endWait: wait(set.endWait) });
  for (const s of (Array.isArray(set.steps) ? set.steps : []).filter(Boolean)) {
    const x = { src: s.src, exp: s.exp, title: line(s.title, PACK_LIMITS.stepTitle), wait: wait(s.wait) }, form = formNow(d, s.fid) || s.form;
    if (s.src === "mine" ? SID_RE.test(s.sid) : s.src === "survey" ? form : byId(s.exp) && byId(s.exp).collect) {
      N.steps.push({ ...x, ...(s.src === "mine" ? { sid: s.sid } : s.src === "survey" ? { form, fid: formNow(d, s.fid) ? s.fid : "" } : {}) });
    }
  }
  setRiape(set.riape);
}

/** The draft of this form as it is stored. */
const asStored = d => { const p = findPlan(d.ws, N.plan); return p ? JSON.stringify(sorted([p.title, p.set])) : ""; };

let planTimer = 0;
const touched = () => { clearTimeout(planTimer); if (!N.edit) planTimer = setTimeout(keepPlan, 500); };
function keepPlan() {
  clearTimeout(planTimer);
  if (!shown || shown.kind !== "new" || shown.root.hidden || N.edit || N.busy || !isChanged()) return;
  const now = signature(), blank = !line(N.title, PACK_LIMITS.title) && !N.steps.length && !N.endWait && N.riape.mode === "none";
  if (blank && !N.plan) return;
  // Changed elsewhere in this very moment, before takeIn() has heard of it: both stay, this one as a draft of its own
  const is = N.plan && asStored(readAll()), id = is && is !== N.was ? "" : N.plan;
  const r = change(d => {
    if (blank) { removePlan(d.ws, id); return { id: "", place: N.place }; }
    const title = line(N.title, PACK_LIMITS.title), place = findPlan(d.ws, id) ? null : N.place || placeAt(d, N.at, madeWords(), true, title);
    const p = putPlan(d.ws, { id, kind: PACK, exp: PACK, title, set: setNow(), place });
    if (p) followTitle(d.ws, (d.ws.place["p:" + p.id] || {}).topic, title, madeWords(), "p:" + p.id);
    return p ? { id: p.id, place: place || N.place } : { ok: false, code: "full", max: PLANS_MAX };
  });
  N.failed = r.ok ? "" : whyNot(r);
  if (r.ok) Object.assign(N, { plan: r.value.id, place: r.value.place, kept: now, gone: false });
  if (r.ok) N.was = asStored(readAll());
  setAddress();
  if (shown.draw) shown.draw();
}
/** The address of the draft: it opens again after a reload, or from the browser's history. */
function setAddress() {
  const at = N.plan ? `#exp=${PACK}&plan=${N.plan}` : location.hash.replace(/&(plan|view)=[^&]*/g, "");
  history.replaceState(null, "", location.pathname + location.search + at + (N.view === "share" ? "&view=qr" : ""));
}
addEventListener("pagehide", keepPlan);
addEventListener("beforeunload", e => { if (shown && shown.kind === "new" && !shown.root.hidden && N.edit && isChanged()) e.preventDefault(); });

/** What is stored has changed: on another device of the teacher (教員コード, js/sync-page.js), in another tab, or while this page
 *  was away and the browser's Back has brought it back as it was. The form follows, before anything of it is written again. */
function takeIn({ moved = {} } = {}) {
  if (!shown || shown.root.hidden || !shown.draw) return;
  if (shown.kind !== "new" || N.busy || N.done) { shown.draw(); return; }
  const d = readAll(), before = signature();
  Object.assign(N, { at: idNow(moved, "w", N.at), place: placeWith(moved, N.place) });
  if (N.plan) {
    N.plan = idNow(moved, "a", N.plan);
    const is = asStored(d);
    if (!is) Object.assign(N, { plan: "", gone: true });
    else if (is !== N.was) {
      Object.assign(N, { steps: [], riape: noRiape(), guide: { split: false, open: true } });
      fillPlan(findPlan(d.ws, N.plan), d);
    }
    N.was = is;
    setAddress();
  }
  for (const s of N.steps) {
    if (!s.fid) continue;
    s.fid = idNow(moved, "s", s.fid);
    const form = formNow(d, s.fid);
    if (form) s.form = form; else s.fid = "";
  }
  if (!N.edit) N.kept = signature();
  if (signature() === before) { shown.draw(); return; }
  const at = document.activeElement, id = shown.root.contains(at) && at.dataset.testid;
  drawNew(shown.root, shown.ctx);
  const same = id && shown.root.querySelector(`[data-testid="${id}"]`);
  if (same) same.focus({ preventScroll: true });
}
addEventListener("pc:flush", keepPlan);                                        // (what is being typed is kept before a sync)
addEventListener("pc:synced", e => takeIn(e.detail));
addEventListener("storage", e => { if ([WS_KEY, LIB_KEY, MORE_KEY, DRAFT_KEY].includes(e.key)) { keepPlan(); takeIn(); } });
addEventListener("pageshow", e => { if (e.persisted) takeIn(); });

/** What the form is about, as a row of 授業・マイ教材: the pack that is handed out, its draft, or the earlier pack. */
const formRow = () => (N.edit && rowWhere(r => r.sid === N.edit && r.state === "live")) || (N.plan && rowWhere(r => r.plan === N.plan)) || (N.from && rowWhere(r => r.state === "past" && r.keys.includes("s:" + N.from)))
  || newRow({ kind: PACK, exp: PACK, title: line(N.title, PACK_LIMITS.title), ...(N.edit ? { state: "live", sid: N.edit } : {}), ...N.place });

/** The form filled in from the copy of an earlier pack: all its steps are new handouts, its waiting pages closed. */
function fillAgain(kept) {
  const pk = kept.pack, missing = [];
  const waitAt = before => { const w = (pk.waits || []).find(x => x.before === before); return w ? { note: w.note, open: false } : null; };
  let wait = null;                                       // of a step that is left out: it stands before the next one
  pk.steps.forEach((s, i) => {
    wait = waitAt(s.sid) || wait;
    const exp = byId(s.exp);
    if (s.exp === SURVEY ? !s.form : !(exp && exp.collect)) { missing.push(`${markOf(i)} ${nameIn(lang(), s, i)}`); return; }
    N.steps.push(s.exp === SURVEY ? { src: "survey", exp: SURVEY, form: s.form, title: s.title, wait } : { src: "exp", exp: s.exp, title: s.title, wait });
    wait = null;
  });
  Object.assign(N, { title: kept.title, lang: kept.lang, days: kept.days, endWait: waitAt(END) || wait,
    again: { title: kept.title || plain(t("lesson.untitledPack")), date: keptDate(kept), missing } });
  setRiape(pk.riape);
}

export async function renderNew(root, ctx, { edit: editCode = "", again: againCode = "", plan = "", at = "", view = "" } = {}) {
  leave();
  const here = shown = { kind: "new", root, ctx, draw: null };
  freshState();
  ctx.showOnly("pack");
  const d = readAll(), chosen = editCode ? null : findPlan(d.ws, plan), kept = againCode && !editCode && !chosen ? findKept(againCode) : null;
  Object.assign(N, { at, place: placeAt(d, at, madeWords(), false), view: view === "share" && !editCode ? "share" : "edit" });
  if (chosen && chosen.exp === PACK) {
    N.plan = plan;
    N.was = asStored(d);
    fillPlan(chosen, d);
  } else if (kept && kept.pack) {
    const was = rowsOf(d).find(r => r.keys.includes("s:" + againCode));
    fillAgain(kept);
    N.from = againCode;
    N.place ||= was ? { subject: was.subject, topic: was.topic } : null;
  }
  if (editCode) {
    const mine = findSession(editCode);
    if (!mine) { ctx.message(t("share.notMine", { code: editCode })); ctx.showOnly(""); return; }
    root.replaceChildren(el("p", { class: "status", text: t("lesson.loading") }));
    try {
      const r = await withKey(editCode, key => api.results(editCode, key, NO_ITEMS));
      if (shown !== here) return;
      const pack = packConfig(r.config);
      Object.assign(N, { edit: editCode, title: pack.title, lang: pack.lang });
      const waitAt = before => { const w = (pack.waits || []).find(x => x.before === before); return w ? { note: w.note, open: w.open } : null; };
      N.steps = pack.steps.map(s => ({ src: "mine", sid: s.sid, exp: s.exp, title: s.title, wait: waitAt(s.sid) }));
      N.endWait = waitAt(END);
      setRiape(pack.riape);
    } catch (e) {
      if (e.code === "bad_key") ctx.message(t("share.renewed"), "", toCode()); else ctx.message(t(e.code === "not_found" ? "share.gone" : "pack.err.load"));
      root.replaceChildren();
      return;
    }
  }
  N.kept = signature();
  ctx.message(againCode && !editCode && !N.again && !N.plan ? t("pack.again.none") : "");
  drawNew(root, ctx);
}

function drawNew(root, ctx) {
  root.dataset.at = N.view;
  const stepsBox = el("div", { class: "stack" });
  const pickBox = el("div", { class: "pack-pick", hidden: true });
  const riapeBox = el("div", { class: "stack" });
  const preview = el("div", { class: "stack tight" });
  const msg = el("p", { class: "err-text", role: "alert", hidden: true, "data-testid": "pack-msg" });
  const go = el("button", { class: "btn primary big", type: "button", "data-testid": "pack-publish" }, t(N.edit ? "pack.save" : "pack.publish"));

  const say = text => { msg.hidden = !text; msg.textContent = text || ""; if (text) msg.scrollIntoView({ block: "center" }); };

  // ---- the bar above it: 編集 (the form) and 配布・QR (the last look before handing out) are both on this page
  const turn = view => {
    N.view = root.dataset.at = view;
    keepPlan();
    setAddress();
    scrollTo(0, 0);
    drawTop();
  };
  /** To another page of a pack that is handed out: what is not applied yet is asked about first. */
  const leave = to => {
    if (!isChanged()) { location.href = to; return; }
    sheet({ title: t("pack.leave"), lead: t("pack.leaveLead"), testid: "pack-leave", acts: [
      { label: t("pack.leaveStay") },
      { label: t("pack.leaveDrop"), testid: "pack-leave-drop", run: () => { N.done = true; location.href = to; return true; } },
      { label: t("pack.save"), kind: "primary", testid: "pack-leave-save", run: () => { publish(ctx, { go, say }, to); return true; } }] });
  };
  const drawTop = () => {
    const row = formRow(), pages = pagesOf(row);
    ctx.bar.draw({ row, view: N.view, moved: at => { N.place = at; drawTop(); },
      to: N.edit ? { edit: pages.edit, share: () => leave(pages.share), results: () => leave(pages.results) } : { edit: () => turn("edit"), share: () => turn("share"), results: "" } });
    document.title = plain(`${ws(N.view === "share" ? "share" : "edit")} | ${nameOf(row)} | ${t("site.page")}`);
    bandText.replaceChildren(N.failed ? `${N.failed} ${ws("band.notKept")}` : ws(N.edit ? "band.livePack" : N.gone ? "band.gone" : "band.draft"));
    band.classList.toggle("bad", !!N.failed);
    band.classList.toggle("warn", N.gone);
  };
  const bandText = el("p"), band = el("div", { class: "band v-edit" + (N.edit ? " live" : ""), "data-testid": "pack-band" }, bandText,
    el("button", { class: "btn tint", type: "button", "data-testid": N.edit ? "pack-apply" : "pack-forward", onclick: () => (N.edit ? publish(ctx, { go, say }) : turn("share")) }, t(N.edit ? "pack.save" : "pack.forward")));

  // ---- the steps, and the waiting pages between them
  const endWord = () => plain(t(N.riape.mode !== "none" ? "lesson.end.riape" : "lesson.end.plain"));
  /** The place before step i (the number of steps: before the end): its waiting page, or the button that adds one. */
  const gapRow = i => {
    const isEnd = i === N.steps.length, id = isEnd ? "end" : i + 1, name = isEnd ? endWord() : markOf(i);
    const w = isEnd ? N.endWait : N.steps[i].wait;
    const set = (v, focus) => {
      if (isEnd) N.endWait = v; else N.steps[i].wait = v;
      drawSteps();
      touched();
      stepsBox.querySelector(`[data-testid="${focus}-${id}"]`)?.focus();
    };
    if (!w) return el("li", { class: "pack-gap" }, el("button", { type: "button", class: "btn pill", "aria-label": plain(t("pack.wait.addOf", { name })), title: plain(t("pack.wait.addOf", { name })),
      "data-testid": `pack-wait-add-${id}`, onclick: () => set({ note: "", open: false }, "pack-wait-note") }, t("pack.wait.add")));
    const note = el("input", { type: "text", class: "pack-name", maxlength: String(PACK_LIMITS.note), value: w.note, placeholder: t("pack.wait.notePh"),
      "aria-label": plain(t("pack.wait.noteOf", { name })), "data-testid": `pack-wait-note-${id}` });
    note.addEventListener("input", () => { w.note = note.value; touched(); });
    return el("li", { class: "pack-wait", "data-testid": `pack-wait-${id}` },
      waitMark(),
      el("span", { class: "stack tight pack-row-text" }, el("b", { text: t("pack.wait.before", { name }) }), note),
      iconBtn("x", plain(t("pack.wait.removeOf", { name })), () => set(null, "pack-wait-add"), { testid: `pack-wait-${id}-remove` }));
  };
  /** ［質問を編集］ of a survey among the steps: its own page. */
  const questionsOf = (s, i) => {
    const to = s.exp !== SURVEY ? "" : s.src === "mine" ? findSession(s.sid) && `live=${s.sid}` : s.fid && `saved=${s.fid}`;
    return to ? el("a", { class: "btn pill pack-questions" + (isEmpty(s) ? " todo" : ""), href: new URL(`survey/edit.html#${to}`, SITE_ROOT).href, ...(N.edit && !isShared() ? { target: "_blank", rel: "noopener" } : {}),
      "aria-label": plain(t("pack.questionsOf", { n: i + 1 })), "data-testid": `pack-step-${i + 1}-questions` }, t(isEmpty(s) ? "pack.questionsNew" : "pack.questions")) : null;
  };
  const drawSteps = () => {
    const n = N.steps.length;
    stepsBox.replaceChildren(
      n ? el("ol", { class: "pack-rows pack-edit", "data-testid": "pack-edit-steps" }, N.steps.flatMap((s, i) => {
        const name = el("input", { type: "text", class: "pack-name", maxlength: String(PACK_LIMITS.stepTitle), value: s.title,
          placeholder: shownName({ ...s, title: "" }, i), "aria-label": plain(t("pack.stepName", { n: i + 1 })), "data-testid": `pack-step-${i + 1}-name` });
        name.addEventListener("input", () => { s.title = name.value; drawPreview(); });
        return [gapRow(i), el("li", { class: "pack-row" },
          el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(i) }),
          el("span", { class: "stack tight pack-row-text" },
            el("span", { class: "row tight-row" }, el("span", { class: "tag", text: kindWord(s.exp) }),
              el("span", { class: "muted small", text: s.src !== "mine" ? t(isEmpty(s) ? "pack.src.blank" : "pack.src.new") : t(findSession(s.sid) ? "pack.src.mine" : "pack.src.noKey", { code: s.sid }) }),
              questionsOf(s, i)),
            name),
          el("span", { class: "row pack-acts" },
            iconBtn("up", plain(t("pack.up", { n: i + 1 })), () => move(i, -1), { disabled: i === 0 }),
            iconBtn("down", plain(t("pack.down", { n: i + 1 })), () => move(i, 1), { disabled: i === n - 1 }),
            iconBtn("x", plain(t("pack.remove", { n: i + 1 })), () => { N.steps.splice(i, 1); drawSteps(); drawPick(); drawPreview(); }, { testid: `pack-step-${i + 1}-remove` })))];
      }), gapRow(n), el("li", { class: "pack-row pack-end" },
        el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(n) }),
        el("span", { class: "pack-row-text", "data-testid": "pack-edit-end" }, el("b", { text: endWord() }), " ", el("span", { class: "muted small", text: t("pack.endNote") }))))
        : el("p", { text: t("pack.stepsNone") }),
      el("div", { class: "row" },
        ["survey", "exp", ...(mySessions().some(canBeStep) ? ["mine"] : []), "paste"].map(k => el("button", {
          class: "btn" + (N.picking === k ? " tint" : ""), type: "button", "aria-expanded": String(N.picking === k), "data-testid": `pack-add-${k}`,
          disabled: n >= PACK_LIMITS.steps, onclick: () => { N.picking = N.picking === k ? "" : k; drawSteps(); drawPick(); },
        }, t("pack.add." + k)))));
    for (const p of about) p.hidden = !n;                // what they are about is of use once there are some
  };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= N.steps.length) return;
    [N.steps[i], N.steps[j]] = [N.steps[j], N.steps[i]];
    drawSteps();
    drawPreview();
  };
  const add = step => {
    if (N.steps.length >= PACK_LIMITS.steps) return;
    N.steps.push(step);
    drawSteps();
    drawPick();
    drawPreview();
  };

  /** A survey's own title names its step better than the class title kept in this browser. It is asked for when the step
      is in its place: a slow answer must not change the order of the steps. */
  const nameStep = step => {
    step.naming = api.get(step.sid).then(info => {
      const own = line((info.form && info.form.title) || "", PACK_LIMITS.stepTitle);
      if (!own || step.title) return;                    // no title, or one typed meanwhile
      step.title = own;
      const box = root.querySelector(`[data-testid="pack-step-${N.steps.indexOf(step) + 1}-name"]`);
      if (box) box.value = own;
      drawPreview();
    }, () => { /* the step keeps the class title */ });
  };

  // ---- the lists to add from
  const pickRow = (label, sub, onAdd, testid) => el("li", { class: "pack-pick-row" },
    el("span", { class: "stack tight" }, el("span", { class: "ugc", text: label }), sub ? el("span", { class: "muted small", text: sub }) : null),
    el("button", { class: "btn tint", type: "button", "aria-label": plain(t("pack.pick.addOf", { name: label })), "data-testid": testid, onclick: onAdd }, t("pack.pick.add")));
  /** Add what another browser handed out: its code, student link or teacher URL, pasted (js/lesson-pack.js readHandout). */
  const pasteForm = () => {
    const box = el("input", { type: "text", autocapitalize: "none", autocomplete: "off", spellcheck: "false", value: N.paste, placeholder: t("pack.paste.ph"), "data-testid": "pack-paste" });
    const addBtn = el("button", { class: "btn tint", type: "submit", "data-testid": "pack-paste-add" }, t("pack.pick.add"));
    const state = el("p", { class: "hint", role: "status", "data-testid": "pack-paste-msg" });
    const tell = (text, bad = false) => { N.pasteMsg = text ? { text, bad } : null; state.textContent = text || ""; state.className = "hint" + (text ? bad ? " err-text" : " ok-text" : ""); };
    if (N.pasteMsg) tell(N.pasteMsg.text, N.pasteMsg.bad);
    box.addEventListener("input", () => { N.paste = box.value; tell(""); });
    return el("form", { class: "stack tight", onsubmit: async ev => {
      ev.preventDefault();
      const h = readHandout(box.value);
      if (!h) { tell(t("pack.paste.bad"), true); box.focus(); return; }
      if (N.steps.some(s => s.sid === h.sid)) { tell(t("pack.paste.same", { code: h.sid }), true); return; }
      addBtn.disabled = true;
      tell("");
      try {
        const info = await api.get(h.sid);
        if (info.exp === PACK) { tell(t("pack.paste.isPack"), true); return; }
        const own = (info.form && info.form.title) || "", cls = (info.config && info.config.title) || "";
        if (info.exp !== SURVEY && !(byId(info.exp) && byId(info.exp).collect)) { tell(t("pack.paste.bad"), true); return; }
        if (h.key) {
          // The teacher URL: this browser keeps the key, so that the results open here too
          const r = await api.results(h.sid, h.key, NO_ITEMS), known = findSession(h.sid);
          rememberSession({ ...known, sid: h.sid, key: h.key, exp: info.exp, title: cls || own, expires_at: r.expires_at, created_at: known ? known.created_at : Date.now(), n: r.devices });
        }
        if (N.steps.some(s => s.sid === h.sid)) return;
        const name = info.exp === SURVEY ? own || plain(t("sv.name")) : plain(t(`exp.${info.exp}.title`));
        N.paste = "";
        N.pasteMsg = { text: t(findSession(h.sid) ? "pack.paste.done" : "pack.paste.doneNoKey", { name }), bad: false };
        add({ src: "mine", sid: h.sid, exp: info.exp, title: info.exp === SURVEY ? line(own, PACK_LIMITS.stepTitle) : "" });
        pickBox.querySelector("[data-testid=pack-paste]")?.focus();
      } catch (e) {
        tell(e.code === "not_found" ? t("pack.paste.none", { code: h.sid }) : e.code === "bad_key" ? t("pack.paste.badKey") : ctx.errorText(e), true);
      } finally { addBtn.disabled = false; }
    } },
      el("label", { class: "field" }, el("span", { text: t("pack.paste.label") }), el("span", { class: "row pack-paste-row" }, box, addBtn)), state);
  };
  const drawPick = () => {
    pickBox.hidden = !N.picking;
    if (!N.picking) { pickBox.replaceChildren(); return; }
    if (N.picking === "paste") {
      pickBox.replaceChildren(
        el("div", { class: "row between" }, el("p", { class: "hint", text: t("pack.paste.note") }),
          el("button", { class: "btn quiet", type: "button", onclick: () => { N.picking = ""; N.pasteMsg = null; drawSteps(); drawPick(); } }, t("pack.pick.close"))),
        pasteForm());
      return;
    }
    const used = new Set(N.steps.map(s => s.sid).filter(Boolean)), head = text => el("li", { class: "pack-pick-head", text });
    // What is in the same week comes first: it is most likely what the pack is made of
    const d = readAll(), week = formRow().topic, weekName = week ? findTopic(d.ws, week).name : "", inWeek = key => !!week && (d.ws.place[key] || {}).topic === week;
    const sorted = (list, keyOf, row, rest) => {
      const first = list.filter(x => inWeek(keyOf(x))), others = list.filter(x => !inWeek(keyOf(x)));
      return first.length ? [head(t("pack.pick.week", { name: weekName })), ...first.map(row), ...(others.length ? [head(rest)] : []), ...others.map(row)] : list.map(row);
    };
    let note = "", items = [];
    if (N.picking === "mine") {
      note = t("pack.pick.mineNote");
      items = sorted(mySessions().filter(m => canBeStep(m) && !used.has(m.sid)), m => "s:" + m.sid,
        m => pickRow(m.title || plain(t(`exp.${m.exp}.title`)), `${kindWord(m.exp)} · ${t("home.code")} ${m.sid}`, () => {
          const step = { src: "mine", sid: m.sid, exp: m.exp, title: "" };
          add(step);
          if (m.exp === SURVEY) nameStep(step);
        }, `pack-pick-${m.sid}`), t("pack.pick.others"));
      if (!items.length) items = [el("li", { class: "muted", text: t("pack.pick.mineNone") })];
    } else if (N.picking === "exp") {
      note = t("pack.pick.newNote");
      const chosen = new Map(d.ws.plans.filter(p => p.kind === "exp").map(p => [p.exp, p])), key = x => { const p = d.ws.plans.find(q => q.kind === "exp" && q.exp === x.id && inWeek("p:" + q.id)) || chosen.get(x.id); return p ? "p:" + p.id : ""; };
      items = sorted(EXPERIMENTS.filter(x => x.collect && (x.ready || DEMO)), key,
        x => pickRow(plain(t(`exp.${x.id}.title`)), t("home.minutes", { n: x.minutes }), () => add({ src: "exp", exp: x.id, title: "" }), `pack-pick-exp-${x.id}`), t("pack.pick.others"));
    } else {
      note = t("pack.pick.surveyNote");
      let sets = [];
      try { sets = readSets(); } catch { sets = []; }
      const named = (e, form) => e.title || (form && form.title) || "", groups = [], taken = new Set(N.steps.map(s => s.fid).filter(Boolean));
      const saved = d.lib.surveys.filter(e => e.form && !taken.has(e.id)).map(e => { const form = formNow(d, e.id) || e.form; return { fid: e.id, subject: e.subject, title: named(e, form), form, week: inWeek("f:" + e.id) }; });
      // The one that is only in the editor gets an entry of its own when it is added
      const open = rowWhere(r => r.key === "d:"), slot = open ? { fid: "", title: open.title, form: d.draft.form, week: !!week && open.topic === week } : null;
      const first = [...(slot && slot.week ? [slot] : []), ...saved.filter(x => x.week)];
      if (first.length) groups.push([t("pack.pick.week", { name: weekName }), first]);
      if (slot && !slot.week) groups.push([t("pack.pick.open"), [slot]]);
      for (const sub of d.lib.subjects) {
        const list = saved.filter(x => x.subject === sub.id && !x.week);
        if (list.length) groups.push([t("pack.pick.saved", { name: subjectsOf(d.lib).includes(sub) ? sub.name : plain(ws("unfiled")) }), list]);
      }
      for (const set of sets) if (set.templates.length) groups.push([t("pack.pick.set", { name: set.name }), set.templates.map(x => ({ title: x.name || (x.form && x.form.title) || "", form: x.form }))]);
      const addSurvey = x => {
        let fid = x.fid || "";
        if (x === slot) { const r = change(now => fileSlot(now, readAll().draft) || false); fid = r.ok ? r.value : ""; }
        add({ src: "survey", exp: SURVEY, fid, form: x.form, title: line(x.title || (x.form && x.form.title) || "", PACK_LIMITS.stepTitle) });
      };
      items = groups.flatMap(([name, list], g) => [head(name), ...list.map((x, i) => pickRow(x.title || plain(t("sv.name")), "", () => addSurvey(x), `pack-pick-survey-${g + 1}-${i + 1}`))]);
      // A new one: made here, written in the editor, which leads back. (A pack that is handed out has no draft to come back to.)
      if (!N.edit) items.unshift(el("li", { class: "pack-pick-row" },
        el("span", { class: "stack tight" }, el("span", { text: t("pack.pick.new") }), el("span", { class: "muted small", text: t("pack.pick.newOne") })),
        el("button", { class: "btn tint", type: "button", "aria-label": plain(t("pack.pick.new")), "data-testid": "pack-new-survey", onclick: newSurvey }, t("pack.pick.newGo"))));
      else if (!items.length) items = [el("li", { class: "muted", text: t("pack.pick.surveyNone") })];
    }
    pickBox.replaceChildren(
      el("div", { class: "row between" }, el("p", { class: "hint", text: note }),
        el("button", { class: "btn quiet", type: "button", onclick: () => { N.picking = ""; drawSteps(); drawPick(); } }, t("pack.pick.close"))),
      el("ul", { class: "pack-pick-list" }, items));
  };
  /** An empty survey as the next step, in the week of the pack, and its page in the editor. */
  const newSurvey = () => {
    const form = blankForm(lang()), title = line(N.title, PACK_LIMITS.title);
    let place = null;
    const r = change(d => {
      place = (N.plan && d.ws.place["p:" + N.plan]) || N.place || placeAt(d, N.at, madeWords(), true, title);
      return keepSurvey(d, { form, place: { ...place, at: Date.now() + 1000 } });      // in the list after its pack, kept as a draft only now
    });
    if (!r.ok) { say(whyNot(r)); return; }
    N.place ||= place;
    N.picking = "";
    add({ src: "survey", exp: SURVEY, fid: r.value.entry.id, form, title: "" });
    keepPlan();
    if (N.failed) say(N.failed); else location.href = new URL(`survey/edit.html#saved=${r.value.entry.id}`, SITE_ROOT).href;
  };

  // ---- the reaction paper
  const drawRiape = () => {
    const r = N.riape;
    const radio = (name, value, label, on) => {
      const i = el("input", { type: "radio", name, value, checked: on, "data-testid": `pack-${name}-${value}` });
      i.addEventListener("change", () => { if (name === "riape") r.mode = value; else r.includeSurvey = value; drawRiape(); if (name === "riape") drawSteps(); drawPreview(); });
      return el("label", { class: "choice" }, i, el("span", { text: label }));
    };
    const parts = [
      el("fieldset", { class: "field plain" },
        el("legend", { text: t("pack.riape") }),
        ["none", "gform", "page"].map(m => radio("riape", m, t("pack.riape." + m), r.mode === m))),
    ];
    if (r.mode === "gform") {
      const box = el("textarea", { rows: "3", spellcheck: "false", placeholder: t("pack.gform.ph"), "data-testid": "pack-gform-url" });
      box.value = r.prefill;
      const state = el("p", { class: "hint", role: "status" });
      const fields = el("div", { class: "stack tight" });
      const drawFields = () => {
        const g = r.prefill.trim() ? readPrefill(r.prefill) : null;
        state.className = "hint" + (g && g.error ? " err-text" : g ? " ok-text" : "");
        state.textContent = !g ? "" : g.error ? t(g.error === "not_form" ? "pack.gform.notForm" : "pack.gform.noEntry") : t("pack.gform.ok");
        fields.replaceChildren(...r.entries.map(e => {
          const sel = el("select", { "aria-label": plain(t("pack.gform.fieldOf", { value: e.value || "—" })), "data-testid": `pack-entry-${e.entry}` },
            ["all", "exp", "survey", ""].map(w => el("option", { value: w, selected: e.what === w }, t("pack.what." + (w || "none")))));
          sel.addEventListener("change", () => { e.what = sel.value; drawPreview(); });
          return el("label", { class: "pack-field" }, el("span", { class: "small", text: t("pack.gform.field", { value: e.value || "—" }) }), sel);
        }));
      };
      box.addEventListener("input", () => {
        typeLink(box.value);
        drawFields();
        drawPreview();
      });
      drawFields();
      parts.push(el("div", { class: "sub stack pack-gform" },
        prefillGuide(N.guide),
        el("label", { class: "field" }, el("span", { text: t("pack.gform.paste") }), box),
        state, fields));
    } else if (r.mode === "page") {
      const u = el("input", { type: "url", spellcheck: "false", placeholder: "https://", value: r.url, "data-testid": "pack-page-url", "aria-label": plain(t("pack.riape.page")) });
      u.addEventListener("input", () => { r.url = u.value.trim(); drawPreview(); });
      parts.push(el("div", { class: "sub stack tight" }, el("p", { class: "hint", text: t("pack.page.how") }), u));
    }
    parts.push(el("fieldset", { class: "field plain" },
      el("legend", { text: t("pack.include") }),
      ["summary", "status", "none"].map(v => radio("include", v, t("pack.include." + v), r.includeSurvey === v))));
    riapeBox.replaceChildren(...parts);
  };

  // ---- what students will send (an example)
  let previewRun = 0;
  const order = el("p", { class: "pack-order" });
  const drawPreview = async () => {
    const run = ++previewRun;
    touched();
    order.replaceChildren(...(N.steps.length ? [t("pack.order"), ...N.steps.map((s, i) => el("span", { class: "ugc" }, `${markOf(i)} ${shownName(s, i)}`)), el("span", {}, `${markOf(N.steps.length)} ${endWord()}`)] : [t("pack.orderNone")]));
    const l = N.lang;
    const o = riapeOf();
    const riape = o.riape || { mode: "none", includeSurvey: N.riape.includeSurvey };
    const base = new Date();
    base.setHours(10, 31, 0, 0);
    const rows = [];
    for (const [i, s] of N.steps.entries()) {
      const text = s.exp === SURVEY ? plain(tIn(l, "pack.sampleSurvey")) : await sampleOf(s.exp);
      rows.push({ step: { sid: s.sid || "2222222", exp: s.exp, title: shownName(s, i, l) },
        done: { at: base.getTime() + i * 9 * 60000, text } });
    }
    if (run !== previewRun) return;
    const pack = { title: line(N.title, PACK_LIMITS.title), lang: l, steps: rows.map(r => r.step), riape };
    const link = riapeLink(pack, rows);
    put(preview,
      el("h3", { class: "h-sm", text: t("pack.preview") }),
      copyable(el("pre", { class: "lesson-text", "data-testid": "pack-preview" }), rows.length ? link.text : "—"),
      el("p", { class: "hint", text: t("pack.previewNote") }),
      riape.mode === "gform" && link.url ? el("p", { class: "hint" + (link.level ? " warn-text" : ""), "data-testid": "pack-length",
        text: t(link.level ? "pack.lengthOver" : "pack.length", { n: num(link.url.length), max: num(PACK_LIMITS.urlBudget) }) }) : null);
  };

  // ---- name, language, days
  const title = el("input", { id: "packTitle", type: "text", maxlength: String(PACK_LIMITS.title), value: N.title, placeholder: t("pack.namePh"), "data-testid": "pack-title" });
  title.addEventListener("input", () => { N.title = title.value; drawPreview(); });
  const langSeg = el("div", { class: "seg", role: "group", "aria-label": plain(t("share.langLabel")) },
    ["ja", "en"].map(v => el("button", { type: "button", "aria-pressed": String(N.lang === v), "data-testid": `pack-lang-${v}`, onclick: () => {
      N.lang = v;
      for (const b of langSeg.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === v));
      drawPreview();
    }, "data-v": v }, v === "ja" ? "日本語" : "English")));
  const days = el("input", { type: "number", min: "1", max: String(DAYS_MAX), value: String(N.days), style: "width:6rem;", "data-testid": "pack-days" });
  days.addEventListener("input", () => { N.days = Math.min(DAYS_MAX, Math.max(1, Math.round(Number(days.value) || 30))); note.textContent = t("pack.publishNote", { n: N.days }); touched(); });
  const note = el("p", { class: "hint", text: t("pack.publishNote", { n: N.days }) });

  go.addEventListener("click", () => publish(ctx, { go, say }));

  // ---- a pack made before, to start from (or what this form was filled in from)
  let start = null, early = true;
  if (N.again) {
    const a = N.again;
    start = el("div", { class: "banner pack-from", "data-testid": "pack-from" },
      el("p", { text: t("pack.again.from", { title: a.title, date: a.date }) }),
      a.missing.length ? el("p", { class: "warn-text", "data-testid": "pack-from-missing", text: t("pack.again.missing", { names: a.missing.join(t("pack.sep")) }) }) : null,
      N.riape.mode !== "none" ? el("p", { text: t("pack.again.riape") }) : null);
  } else if (!N.edit && !N.steps.length) {
    N.base ||= keptList({ only: e => !!e.pack, testid: "pack-base", more: N.at ? "&at=" + N.at : "",
      words: () => ({ title: t("pack.base.title"), lead: t("pack.base.lead"), again: t("pack.base.use"), none: t("pack.base.none") }) });
    N.base.draw();
    start = el("div", { class: "card pack-base v-edit" }, N.base.node);
    early = readKept().some(e => e.pack);                // none made in this browser: a file of another computer is all there may be
  }
  const about = [el("p", { class: "hint", text: t("pack.stepsNote", { n: PACK_LIMITS.steps }) }), el("p", { class: "hint", text: t("pack.wait.about") })];

  root.replaceChildren(...[
    band,
    N.edit ? null : el("p", { class: "lead v-edit", text: t("pack.lead") }),
    early ? start : null,
    el("div", { class: "card stack pack-form v-edit" },
      el("div", { class: "stack tight" },
        el("label", { class: "field" }, el("span", { text: t("pack.nameLabel") }), title),
        el("p", { class: "hint", text: t("pack.nameNote") }))),
    el("section", { class: "card stack v-edit", "aria-labelledby": "packStepsTitle" },
      el("h2", { id: "packStepsTitle", class: "h-md", text: t("pack.steps") }),
      about, stepsBox, pickBox),
    el("section", { class: "card stack v-edit" }, riapeBox, preview),
    el("section", { class: "card stack pack-form", "aria-labelledby": "packReady" },
      el("h2", { id: "packReady", class: "h-md", text: t(N.edit ? "pack.readyEdit" : "pack.ready") }),
      order,
      el("div", { class: "field" }, el("span", { text: t("share.langLabel") }), langSeg),
      N.edit ? null : el("label", { class: "field" }, el("span", { text: t("share.daysLabel") }), el("span", { class: "row" }, days, el("span", { text: t("share.daysUnit") }))),
      el("div", { class: "row" }, go, N.edit ? el("a", { class: "btn", href: "#open=" + N.edit, onclick: () => { N.done = true; } }, t("pack.cancel")) : null),
      N.edit ? null : note, msg),
    early ? null : start].filter(Boolean));
  shown.draw = drawTop;
  drawTop();
  drawSteps();
  drawPick();
  drawRiape();
  drawPreview();
}

/** Hand out the new steps, then make (or change) the pack, and open it. */
async function publish(ctx, { go, say }, to = "") {
  if (N.busy) return;
  say("");
  if (!N.steps.length) { say(t("pack.err.noSteps")); return; }
  const o = riapeOf();
  if (o.error) { say(o.error); return; }
  // Surveys to hand out: their questions must pass the checks first.
  const now = readAll();
  for (const [i, s] of N.steps.entries()) {
    if (s.src !== "survey" || s.sid) continue;
    s.form = formNow(now, s.fid) || s.form;              // as it is now: it may have been edited in another tab
    if (isEmpty(s)) { say(t("pack.err.blank", { n: i + 1 })); return; }
    try { s.clean = cleanForm(s.form); } catch (e) {
      say(t("pack.err.form", { n: i + 1, why: plain(t("sv.formErr." + (e instanceof FormError ? e.code : "bad_form"))) }));
      return;
    }
  }
  N.busy = true;
  go.disabled = true;
  go.textContent = t(N.edit ? "pack.saving" : "pack.publishing");
  const config = { title: line(N.title, PACK_LIMITS.title), lang: N.lang, link: { mode: "none" } };
  try {
    await Promise.all(N.steps.map(s => s.naming));      // titles still on their way
    for (const s of N.steps) {
      if (s.sid) continue;
      // A step handed out now: made once (a second press after a failure does not make it again).
      const r = s.src === "exp" ? await api.create(s.exp, config, N.days) : await api.create(SURVEY, config, N.days, s.clean);
      rememberSession({ sid: r.sid, key: r.key, exp: r.exp, title: config.title || (s.clean && s.clean.title) || "", expires_at: r.expires_at, created_at: Date.now() });
      s.sid = r.sid;
      s.src = "mine";
    }
    const waits = [...N.steps.map(s => [s.sid, s.wait]), [END, N.endWait]].filter(([, w]) => w)
      .map(([before, w]) => ({ before, note: line(w.note, PACK_LIMITS.note), open: w.open }));
    const pack = { steps: N.steps.map(s => ({ sid: s.sid, title: titleOf(s) })), waits, riape: o.riape };
    let p = N.edit;
    if (N.edit) {
      // Opened (or closed) meanwhile on another page: as it is now
      const now = waits.length ? packConfig((await withKey(N.edit, key => api.results(N.edit, key, NO_ITEMS))).config).waits || [] : [];
      for (const w of waits) { const x = now.find(y => y.before === w.before); if (x) w.open = x.open; }
      const r = await withKey(N.edit, key => api.update(N.edit, key, { config: { title: config.title, lang: config.lang }, pack }));
      updateSession(N.edit, { title: r.config.title, expires_at: r.expires_at });
    } else {
      const r = await api.createPack({ title: config.title, lang: config.lang }, pack, N.days);
      rememberSession({ sid: r.sid, key: r.key, exp: PACK, title: r.config.title, expires_at: r.expires_at, created_at: Date.now() });
      p = r.sid;
    }
    for (const s of N.steps) if (findSession(s.sid)) updateSession(s.sid, { pack: p });
    // Its copy for another year (js/kept.js); its page, opened next, completes it with the questions of the other steps
    keepHandout({ sid: p, exp: PACK, title: config.title, lang: config.lang, days: N.days, at: findSession(p)?.created_at || Date.now(),
      pack: { ...pack, steps: N.steps.map((s, i) => ({ ...pack.steps[i], exp: s.exp, form: s.clean })) } });
    // It stands where it was made, its steps with it; the draft has done its work
    if (!N.edit) change(d => {
      const place = (N.plan && d.ws.place["p:" + N.plan]) || N.place || placeAt(d, N.at, madeWords(), true, config.title);
      handedOut(d, p, { from: N.plan ? "p:" + N.plan : "", place });
      for (const s of N.steps) if (!d.ws.place["s:" + s.sid]) handedOut(d, s.sid, { from: s.fid ? "f:" + s.fid : "", place });
    });
    N.busy = false;
    N.done = true;
    location.replace(to || (N.edit ? "#open=" + p : `#open=${p}&view=qr`));
  } catch (e) {
    N.busy = false;
    keepPlan();                                          // steps that were handed out already are not handed out twice
    go.disabled = false;
    go.textContent = t(N.edit ? "pack.save" : "pack.publish");
    if (e.code === "bad_pack" && e.why === "step_missing" && Number.isInteger(e.at)) say(t("pack.err.step", { n: e.at + 1, code: (N.steps[e.at] || {}).sid || "" }));
    else if (e.code === "bad_pack") say(t("pack.err.riape"));
    else say(ctx.errorText(e));
  }
}

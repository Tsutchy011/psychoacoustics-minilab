// 授業パック for teachers, in share.html (js/share.js loads this module only for packs):
//   #exp=pack                  make a pack: its name, its steps (handed out already, or handed out with it), the
//                              reaction paper
//   #exp=pack&edit=<pack>      change one (its heading alone: on its page)
//   #exp=pack&again=<pack>     make a new one from the copy of an earlier one (js/kept.js): every step is handed out anew
//   #open=<pack>               the pack: one student link and QR code, its steps and how many answered, the
//                              reaction paper, the teacher URL (with every step's key after #: it never reaches a server)
//   #open=<step>&pack=<pack>   a step's results (js/share.js), under the pack's tabs (mountTabs)
// A pack is a session with exp "pack" (js/lesson-pack.js); its steps keep their own codes, keys and results.
// Between the steps there may be waiting pages (its waits): students see 「しばらくお待ちください」 until the teacher
// presses ［②を開く］, on the pack's page or in the tabs above a step's results.

import { t, tIn, lang, plain, fmtDate } from "./i18n.js";
import { el, put, copyable, toast } from "./util.js";
import { api, DEMO, HOME, NO_ITEMS, SID_RE, mySessions, rememberSession, findSession, updateSession, forgetSession } from "./api.js";
import { EXPERIMENTS, byId, loadSpec } from "./experiments.js";
import { qrSvg } from "./qr.js";
import { SITE_ROOT } from "../config.js";
import { SURVEY, cleanForm, FormError } from "./survey/form.js";
import { readLibrary } from "../survey/saved.js";
import { readSets } from "../survey/sets.js";
import { PACK, PACK_LIMITS, END, cleanRiape, riapeLink, readPrefill, gformUrl, stepKind, packConfig, line, waitPos, nextWait, readHandout } from "./lesson-pack.js";
import { lessonUrl, markOf, endName } from "./lesson-bar.js";
import { waitMark } from "./wait.js";
import { prefillGuide, typedFor } from "./gform-guide.js";
import { findKept, keepHandout } from "./kept.js";
import { keptList, keptDate, daysOf } from "./kept-list.js";
import { addSurveyWords } from "./survey/words.js";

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
async function openWait(p, key, pack, w, open, ctx) {
  try {
    const now = packConfig((await api.update(p, key, { wait: { before: w.before, open } })).config);
    toast(t(open ? "pack.wait.opened" : "pack.wait.closed", { name: waitName(pack, w) }), open ? 5000 : 2600);
    return now;
  } catch (e) {
    toast(ctx.errorText(e));
    return null;
  }
}

/** ［②を開く］ for the wait that comes next (null: there is none): above a step's results. */
function goNode(p, key, pack, ctx, again) {
  const w = nextWait(pack);
  if (!w) return null;
  const name = waitName(pack, w);
  const btn = el("button", { class: "btn primary", type: "button", "data-testid": "pack-tab-open", onclick: async () => {
    btn.disabled = true;
    const now = await openWait(p, key, pack, w, true, ctx);
    if (now) again(now); else btn.disabled = false;
  } }, t("pack.wait.open", { name }));
  return el("div", { class: "pack-go" }, btn, el("p", { class: "hint", text: t("pack.wait.openNote", { name }) }));
}

// ---------------------------------------------------------------- the tabs above a step's results

/** Over a step's results (#open=<step>&pack=<pack>): the pack's steps as tabs, the button that opens the next step
 *  when students wait for it, and what students get. */
export async function mountTabs(nav, p, sid, ctx) {
  const mine = findSession(p);
  nav.hidden = true;
  if (!mine) return false;
  let pack = null;
  try { pack = packConfig((await api.results(p, mine.key, NO_ITEMS)).config); } catch { return false; }
  drawTabs(nav, p, mine.key, sid, pack, ctx);
  nav.hidden = false;
  return true;
}
function drawTabs(nav, p, key, sid, pack, ctx) {
  const l = lang();
  put(nav,
    el("div", { class: "pack-tabs-row", role: "list" },
      el("a", { class: "pack-tab home", role: "listitem", href: "#open=" + p, "data-testid": "pack-tab-home" }, t("pack.tabs.home")),
      pack.steps.map((s, i) => el("a", {
        class: "pack-tab" + (s.sid === sid ? " here" : ""), role: "listitem", href: `#open=${s.sid}&pack=${p}`,
        "aria-current": s.sid === sid ? "page" : null, "data-testid": `pack-tab-${i + 1}`,
      }, `${markOf(i)} ${nameIn(l, s, i)}`))),
    goNode(p, key, pack, ctx, now => drawTabs(nav, p, key, sid, now, ctx)),
    el("p", { class: "hint", text: t("pack.tabs.note", { title: pack.title || plain(t("lesson.untitledPack")) }) }));
  nav.setAttribute("aria-label", plain(t("pack.tabs.label")));
}

// ---------------------------------------------------------------- the pack's page

// What is on the page now, so that a change of language draws it again (onLang).
let shown = null;
export function onLang() {
  if (!shown) return;
  if (shown.kind === "pack") renderPack(shown.root, shown.p, shown.ctx);
  else drawNew(shown.root, shown.ctx);           // the form keeps what was typed (N)
}

export async function renderPack(root, p, ctx) {
  shown = { kind: "pack", root, p, ctx };
  const mine = findSession(p);
  if (!mine) { ctx.message(t("share.notMine", { code: p })); ctx.showOnly(""); return; }
  ctx.showOnly("pack");
  root.replaceChildren(el("p", { class: "status", text: t("lesson.loading") }));
  let r;
  try { r = await api.results(p, mine.key, NO_ITEMS); } catch (e) {
    if (e.code === "bad_key" || e.code === "not_found") { forgetSession(p); ctx.message(t("share.gone")); ctx.showOnly(""); return; }
    ctx.message(ctx.errorText(e));
    root.replaceChildren();
    return;
  }
  let pack = packConfig(r.config);
  updateSession(p, { title: pack.title, expires_at: r.expires_at });
  for (const s of pack.steps) if (findSession(s.sid)) updateSession(s.sid, { pack: p });
  const url = lessonUrl(p), title = pack.title || plain(t("lesson.untitledPack"));
  document.title = plain(`${t("pack.eyebrow")} ${p} | ${title}`);

  const urlNode = el("p", { class: "url", "data-testid": "pack-url", text: url });
  const notice = copyable(el("pre", { class: "notice" }), noticeOf(p, pack));
  const adminNode = el("p", { class: "url", hidden: true });
  const counts = new Map(pack.steps.map(s => [s.sid, el("span", { class: "pack-count muted" })]));
  const stepRow = (s, i) => {
    const m = findSession(s.sid), count = counts.get(s.sid);
    return el("li", { class: "pack-row" },
      el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(i) }),
      el("span", { class: "stack tight pack-row-text" },
        el("span", { class: "lesson-step-name ugc", text: nameIn(lang(), s, i) }),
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
        const now = await openWait(p, mine.key, pack, w, !w.open, ctx);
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
  const loadCounts = async () => {
    const forms = new Map();
    await Promise.all(pack.steps.map(async s => {
      const m = findSession(s.sid), node = counts.get(s.sid);
      if (!m || !node) return;
      try {
        const x = await api.results(s.sid, m.key, NO_ITEMS, s.exp === SURVEY);
        if (x.form) forms.set(s.sid, x.form);
        node.textContent = `${t("pack.count", { n: x.devices })} · ${t(x.open ? "share.isOpen" : "share.isClosed")}`;
        updateSession(s.sid, { n: x.devices, expires_at: x.expires_at });
      } catch (e) {
        node.textContent = e.code === "not_found" ? t("pack.stepGone") : "";
      }
    }));
    // The copy for another year, with the questions as they are now
    const ok = keepHandout({ sid: p, exp: PACK, title: pack.title, lang: pack.lang, days: daysOf(mine, r.expires_at), at: mine.created_at,
      pack: { ...pack, steps: pack.steps.map(s => ({ ...s, form: forms.get(s.sid) })) } });
    const kept = ok && findKept(p), without = kept ? kept.pack.steps.filter(s => s.exp === SURVEY && !s.form) : [];
    keptNote.textContent = !kept ? t("pack.kept.no")
      : without.length ? t("pack.kept.part", { names: without.map(s => { const i = pack.steps.findIndex(x => x.sid === s.sid); return `${markOf(i)} ${nameIn(lang(), s, i)}`; }).join(t("pack.sep")) })
      : t("pack.kept.yes");
  };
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
        await api.remove(p, mine.key, "session");
        forgetSession(p);
        for (const s of pack.steps) if (findSession(s.sid)) updateSession(s.sid, { pack: "" });
        toast(t("pack.deleted"));
        location.href = HOME;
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
        const u = await api.update(p, mine.key, { config: { title: line(box.value, PACK_LIMITS.title), lang: pack.lang } });
        updateSession(p, { title: u.config.title });
        toast(t("pack.titleSaved"));
        renderPack(root, p, ctx);
      } catch (e) { toast(ctx.errorText(e)); save.disabled = false; }
    } },
      el("label", { class: "field" }, el("span", { text: t("pack.nameLabel") }), box),
      el("p", { class: "hint", text: t("pack.nameNote") }),
      el("div", { class: "row" }, save, el("button", { class: "btn", type: "button", onclick: () => titleBtn.click() }, t("share.cancel")))));
    box.focus();
    box.select();
  } }, t(pack.title ? "pack.titleEdit" : "pack.titleAdd"));

  root.replaceChildren(
    el("div", { class: "live-head" },
      el("div", { class: "stack tight" },
        el("p", { class: "eyebrow" }, t("pack.liveEyebrow"), " · ", t("home.code"), " ", el("span", { class: "code", "data-testid": "pack-code", text: p })),
        el("div", { class: "row pack-title-row" }, el("h1", { class: "ugc", text: title }), titleBtn),
        pack.title ? null : el("p", { class: "hint", text: t("pack.titleNone") }),
        titleBox),
      el("div", { class: "row" },
        el("a", { class: "btn soft", href: url, target: "_blank", rel: "noopener" }, t("pack.studentView")),
        el("a", { class: "btn soft", href: `#exp=pack&edit=${p}`, "data-testid": "pack-change" }, t("pack.change")))),
    el("div", { class: "share-grid" },
      el("section", { class: "card share-card qr-card", "aria-labelledby": "packQrHead" },
        el("h2", { id: "packQrHead", class: "h-sm", text: t("share.qrHead") }),
        el("div", { class: "qr-row" },
          (() => { const q = el("div", { class: "qr", "data-testid": "pack-qr" }); q.innerHTML = qrSvg(url, { label: plain(t("share.qrLabel")) }); return q; })(),
          el("div", { class: "stack tight" },
            el("p", { class: "hint", text: t("share.scan") }),
            el("p", { class: "code-line" }, t("home.code"), " ", el("span", { class: "code", text: p })),
            el("div", { class: "row" }, el("button", { class: "btn primary", type: "button", onclick: () => ctx.openBig(url, title, p, null) }, t("share.big")))))),
      el("section", { class: "card share-card link-card", "aria-labelledby": "packLinkHead" },
        el("h2", { id: "packLinkHead", class: "h-sm", text: t("share.linkHead") }),
        urlNode,
        el("div", { class: "row" },
          el("button", { class: "btn primary", type: "button", "data-testid": "pack-copy-link", onclick: () => ctx.copyFrom(urlNode) }, t("share.copyLink")),
          el("button", { class: "btn", type: "button", onclick: () => ctx.copyFrom(notice) }, t("share.copyNotice"))),
        el("p", { class: "hint", text: t("pack.linkNote") }),
        el("details", { class: "more" }, el("summary", { text: t("share.noticeShow") }), notice),
        el("div", { class: "admin-box" },
          el("div", { class: "row" }, el("button", { class: "btn", type: "button", "data-testid": "pack-copy-admin", onclick: async () => {
            adminNode.textContent = packAdminUrl(p, mine.key, pack.steps);
            adminNode.hidden = false;
            await ctx.copyFrom(adminNode);
          } }, t("share.copyAdmin"))),
          el("p", { class: "hint", text: t("pack.adminNote") }),
          adminNode))),
    el("section", { class: "card", "aria-labelledby": "packStepsHead" },
      el("div", { class: "row between" },
        el("h2", { id: "packStepsHead", class: "h-md", text: t("pack.stepsHead") }),
        el("button", { class: "btn", type: "button", onclick: loadCounts }, t("pack.refresh"))),
      pack.waits ? el("p", { class: "hint", text: t("pack.wait.liveNote") }) : null,
      rowsBox),
    el("section", { class: "card", "aria-labelledby": "packRiapeHead" },
      el("h2", { id: "packRiapeHead", class: "h-sm", text: t("pack.riapeHead") }),
      el("p", { "data-testid": "pack-riape", text: riapeText() }),
      el("p", { class: "muted", text: t("pack.includeIs", { how: plain(t("pack.include." + pack.riape.includeSurvey)) }) })),
    el("details", { class: "more card" },
      el("summary", { text: t("pack.about") }),
      el("div", { class: "stack" },
        el("p", { text: t("share.expiry", { date: fmtDate(r.expires_at, { year: "numeric", month: "short", day: "numeric" }) }) }),
        el("div", { class: "row" }, el("button", { class: "btn", type: "button", onclick: async () => {
          try {
            const u = await api.update(p, mine.key, { days: 30 });
            updateSession(p, { expires_at: u.expires_at });
            toast(t("share.extended"));
            renderPack(root, p, ctx);
          } catch (e) { toast(ctx.errorText(e)); }
        } }, t("share.extend"))),
        el("div", { class: "stack tight" },
          el("div", { class: "row" }, el("a", { class: "btn", href: `#exp=pack&again=${p}`, "data-testid": "pack-again" }, t("kept.again"))),
          el("p", { class: "hint", text: t("pack.again.note") }), keptNote),
        el("div", { class: "row" }, el("button", { class: "btn danger", type: "button", onclick: () => { confirmBox.hidden = false; } }, t("pack.delete"))),
        el("p", { class: "hint", text: t("pack.deleteNote") }),
        confirmBox)));
  loadCounts();
}

// ---------------------------------------------------------------- making or changing a pack

const N = {};
function freshState() {
  Object.assign(N, {
    edit: "", key: "", title: "", lang: lang(), days: 30,
    again: null,            // made from a copy: { title, date, missing: [names of steps that are not in it] }
    base: null,             // the list of copies to start from (js/kept-list.js)
    steps: [],              // { src: "mine" | "exp" | "survey", sid?, exp, form?, title, label, wait?: { note, open } }
    endWait: null,          // the waiting page before the end: { note, open }, or null (as a step's wait)
    picking: "",            // the list open under the steps: "" | "mine" | "exp" | "survey" | "paste"
    paste: "", pasteMsg: null,          // what was pasted to add a handout of another browser, and what came of it
    riape: { mode: "none", prefill: "", form: "", entries: [], url: "", includeSurvey: "summary" },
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

const defaultName = s => (s.exp === SURVEY ? (s.form && s.form.title) || s.label || "" : plain(t(`exp.${s.exp}.title`)));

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

/** The reaction paper of a pack, into the form. */
function setRiape(rp) {
  N.riape.mode = rp.mode;
  N.riape.includeSurvey = rp.includeSurvey;
  if (rp.mode === "gform") {
    N.riape.form = rp.form;
    // The link as a teacher makes it, with the words of the guide typed into its fields
    N.riape.entries = rp.entries.map(e => ({ entry: e.entry, value: typedFor(e.what), what: e.what }));
    N.riape.prefill = gformUrl(rp.form, rp.entries.map(e => ({ entry: e.entry, text: typedFor(e.what) })));
    N.guide = { split: !rp.entries.some(e => e.what === "all"), open: false };
  }
  if (rp.mode === "page") N.riape.url = rp.url;
}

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

export async function renderNew(root, ctx, editCode = "", againCode = "") {
  shown = { kind: "new", root, ctx };
  freshState();
  ctx.showOnly("pack");
  const kept = againCode && !editCode ? findKept(againCode) : null;
  if (kept && kept.pack) fillAgain(kept);
  if (editCode) {
    const mine = findSession(editCode);
    if (!mine) { ctx.message(t("share.notMine", { code: editCode })); ctx.showOnly(""); return; }
    root.replaceChildren(el("p", { class: "status", text: t("lesson.loading") }));
    try {
      const r = await api.results(editCode, mine.key, NO_ITEMS);
      const pack = packConfig(r.config);
      Object.assign(N, { edit: editCode, key: mine.key, title: pack.title, lang: pack.lang });
      const waitAt = before => { const w = (pack.waits || []).find(x => x.before === before); return w ? { note: w.note, open: w.open } : null; };
      N.steps = pack.steps.map(s => ({ src: "mine", sid: s.sid, exp: s.exp, title: s.title, label: (findSession(s.sid) || {}).title || "", wait: waitAt(s.sid) }));
      N.endWait = waitAt(END);
      setRiape(pack.riape);
    } catch (e) {
      ctx.message(e.code === "bad_key" || e.code === "not_found" ? t("share.gone") : t("pack.err.load"));
      root.replaceChildren();
      return;
    }
  }
  ctx.message(againCode && !N.again ? t("pack.again.none") : "");
  drawNew(root, ctx);
}

function drawNew(root, ctx) {
  document.title = plain(`${t(N.edit ? "pack.editTitle" : "pack.newTitle")} | ${t("site.name")}`);
  const stepsBox = el("div", { class: "stack" });
  const pickBox = el("div", { class: "pack-pick", hidden: true });
  const riapeBox = el("div", { class: "stack" });
  const preview = el("div", { class: "stack tight" });
  const msg = el("p", { class: "err-text", role: "alert", hidden: true, "data-testid": "pack-msg" });
  const go = el("button", { class: "btn primary big", type: "button", "data-testid": "pack-publish" }, t(N.edit ? "pack.save" : "pack.publish"));

  const say = text => { msg.hidden = !text; msg.textContent = text || ""; };

  // ---- the steps, and the waiting pages between them
  const endWord = () => plain(t(N.riape.mode !== "none" ? "lesson.end.riape" : "lesson.end.plain"));
  /** The place before step i (the number of steps: before the end): its waiting page, or the button that adds one. */
  const gapRow = i => {
    const isEnd = i === N.steps.length, id = isEnd ? "end" : i + 1, name = isEnd ? endWord() : markOf(i);
    const w = isEnd ? N.endWait : N.steps[i].wait;
    const set = (v, focus) => {
      if (isEnd) N.endWait = v; else N.steps[i].wait = v;
      drawSteps();
      stepsBox.querySelector(`[data-testid="${focus}-${id}"]`)?.focus();
    };
    if (!w) return el("li", { class: "pack-gap" }, el("button", { type: "button", class: "btn pill", "aria-label": plain(t("pack.wait.addOf", { name })), title: plain(t("pack.wait.addOf", { name })),
      "data-testid": `pack-wait-add-${id}`, onclick: () => set({ note: "", open: false }, "pack-wait-note") }, t("pack.wait.add")));
    const note = el("input", { type: "text", class: "pack-name", maxlength: String(PACK_LIMITS.note), value: w.note, placeholder: t("pack.wait.notePh"),
      "aria-label": plain(t("pack.wait.noteOf", { name })), "data-testid": `pack-wait-note-${id}` });
    note.addEventListener("input", () => { w.note = note.value; });
    return el("li", { class: "pack-wait", "data-testid": `pack-wait-${id}` },
      waitMark(),
      el("span", { class: "stack tight pack-row-text" }, el("b", { text: t("pack.wait.before", { name }) }), note),
      iconBtn("x", plain(t("pack.wait.removeOf", { name })), () => set(null, "pack-wait-add"), { testid: `pack-wait-${id}-remove` }));
  };
  const drawSteps = () => {
    const n = N.steps.length;
    stepsBox.replaceChildren(
      n ? el("ol", { class: "pack-rows pack-edit", "data-testid": "pack-edit-steps" }, N.steps.flatMap((s, i) => {
        const name = el("input", { type: "text", class: "pack-name", maxlength: String(PACK_LIMITS.stepTitle), value: s.title,
          placeholder: defaultName(s), "aria-label": plain(t("pack.stepName", { n: i + 1 })), "data-testid": `pack-step-${i + 1}-name` });
        name.addEventListener("input", () => { s.title = name.value; drawPreview(); });
        return [gapRow(i), el("li", { class: "pack-row" },
          el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(i) }),
          el("span", { class: "stack tight pack-row-text" },
            el("span", { class: "row tight-row" }, el("span", { class: "tag", text: kindWord(s.exp) }),
              el("span", { class: "muted small", text: s.src !== "mine" ? t("pack.src.new") : t(findSession(s.sid) ? "pack.src.mine" : "pack.src.noKey", { code: s.sid }) })),
            name),
          el("span", { class: "row pack-acts" },
            iconBtn("up", plain(t("pack.up", { n: i + 1 })), () => move(i, -1), { disabled: i === 0 }),
            iconBtn("down", plain(t("pack.down", { n: i + 1 })), () => move(i, 1), { disabled: i === n - 1 }),
            iconBtn("x", plain(t("pack.remove", { n: i + 1 })), () => { N.steps.splice(i, 1); drawSteps(); drawPick(); drawPreview(); }, { testid: `pack-step-${i + 1}-remove` })))];
      }), gapRow(n), el("li", { class: "pack-row pack-end" },
        el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(n) }),
        el("span", { class: "pack-row-text", "data-testid": "pack-edit-end" }, el("b", { text: endWord() }), " ", el("span", { class: "muted small", text: t("pack.endNote") }))))
        : el("p", { class: "muted", text: t("pack.stepsNone") }),
      el("div", { class: "row" },
        ["mine", "exp", "survey", "paste"].map(k => el("button", {
          class: "btn" + (N.picking === k ? " tint" : ""), type: "button", "aria-expanded": String(N.picking === k), "data-testid": `pack-add-${k}`,
          disabled: n >= PACK_LIMITS.steps, onclick: () => { N.picking = N.picking === k ? "" : k; drawSteps(); drawPick(); },
        }, t("pack.add." + k)))));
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
        add({ src: "mine", sid: h.sid, exp: info.exp, title: info.exp === SURVEY ? line(own, PACK_LIMITS.stepTitle) : "", label: cls });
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
    const used = new Set(N.steps.map(s => s.sid).filter(Boolean));
    let note = "", items = [];
    if (N.picking === "mine") {
      note = t("pack.pick.mineNote");
      items = mySessions().filter(m => m.exp !== PACK && !used.has(m.sid) && (m.exp === SURVEY || (byId(m.exp) && byId(m.exp).collect)))
        .map(m => pickRow(m.title || plain(t(`exp.${m.exp}.title`)), `${kindWord(m.exp)} · ${t("home.code")} ${m.sid}`, () => {
          const step = { src: "mine", sid: m.sid, exp: m.exp, title: "", label: m.title || "" };
          add(step);
          if (m.exp === SURVEY) nameStep(step);
        }, `pack-pick-${m.sid}`));
      if (!items.length) items = [el("li", { class: "muted", text: t("pack.pick.mineNone") })];
    } else if (N.picking === "exp") {
      note = t("pack.pick.newNote");
      items = EXPERIMENTS.filter(x => x.collect && (x.ready || DEMO))
        .map(x => pickRow(plain(t(`exp.${x.id}.title`)), t("home.minutes", { n: x.minutes }), () => add({ src: "exp", exp: x.id, title: "" }), `pack-pick-exp-${x.id}`));
    } else {
      note = t("pack.pick.newNote");
      let lib = null, sets = [];
      try { lib = readLibrary(localStorage); } catch { lib = null; }
      try { sets = readSets(localStorage); } catch { sets = []; }
      const groups = [];
      for (const sub of lib ? lib.subjects : []) {
        const list = lib.surveys.filter(e => e.subject === sub.id);
        if (list.length) groups.push([t("pack.pick.saved", { name: sub.name }), list.map(e => ({ title: e.title || (e.form && e.form.title) || "", form: e.form }))]);
      }
      for (const set of sets) if (set.templates.length) groups.push([t("pack.pick.set", { name: set.name }), set.templates.map(x => ({ title: x.name || (x.form && x.form.title) || "", form: x.form }))]);
      items = groups.flatMap(([head, list], g) => [el("li", { class: "pack-pick-head", text: head }),
        ...list.map((x, i) => pickRow(x.title || plain(t("sv.name")), "", () => add({ src: "survey", exp: SURVEY, form: x.form, title: line(x.title || (x.form && x.form.title) || "", PACK_LIMITS.stepTitle) }), `pack-pick-survey-${g + 1}-${i + 1}`))]);
      if (!items.length) items = [el("li", { class: "muted", text: t("pack.pick.surveyNone") })];
    }
    pickBox.replaceChildren(
      el("div", { class: "row between" }, el("p", { class: "hint", text: note }),
        el("button", { class: "btn quiet", type: "button", onclick: () => { N.picking = ""; drawSteps(); drawPick(); } }, t("pack.pick.close"))),
      el("ul", { class: "pack-pick-list" }, items));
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
        r.prefill = box.value;
        const g = r.prefill.trim() ? readPrefill(r.prefill) : null;
        r.form = g && !g.error ? g.form : "";
        r.entries = g && !g.error ? g.entries : [];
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
  const drawPreview = async () => {
    const run = ++previewRun;
    const l = N.lang;
    const o = riapeOf();
    const riape = o.riape || { mode: "none", includeSurvey: N.riape.includeSurvey };
    const base = new Date();
    base.setHours(10, 31, 0, 0);
    const rows = [];
    for (const [i, s] of N.steps.entries()) {
      const text = s.exp === SURVEY ? plain(tIn(l, "pack.sampleSurvey")) : await sampleOf(s.exp);
      rows.push({ step: { sid: s.sid || "2222222", exp: s.exp, title: line(s.title, PACK_LIMITS.stepTitle) || (s.exp === SURVEY ? defaultName(s) : plain(tIn(l, `exp.${s.exp}.title`))) },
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
  days.addEventListener("input", () => { N.days = Math.min(DAYS_MAX, Math.max(1, Math.round(Number(days.value) || 30))); note.textContent = t("pack.publishNote", { n: N.days }); });
  const note = el("p", { class: "hint", text: t("pack.publishNote", { n: N.days }) });

  go.addEventListener("click", () => publish(ctx, { go, say }));

  // ---- a pack made before, to start from (or what this form was filled in from)
  let start = null;
  if (N.again) {
    const a = N.again;
    start = el("div", { class: "banner pack-from", "data-testid": "pack-from" },
      el("p", { text: t("pack.again.from", { title: a.title, date: a.date }) }),
      a.missing.length ? el("p", { class: "warn-text", "data-testid": "pack-from-missing", text: t("pack.again.missing", { names: a.missing.join(t("pack.sep")) }) }) : null,
      N.riape.mode !== "none" ? el("p", { text: t("pack.again.riape") }) : null);
  } else if (!N.edit) {
    N.base ||= keptList({ only: e => !!e.pack, testid: "pack-base",
      words: () => ({ title: t("pack.base.title"), lead: t("pack.base.lead"), again: t("pack.base.use"), none: t("pack.base.none") }) });
    N.base.draw();
    start = el("div", { class: "card pack-base" }, N.base.node);
  }

  root.replaceChildren(
    el("div", { class: "stack tight" },
      el("p", { class: "eyebrow", text: t("pack.eyebrow") }),
      el("h1", { text: t(N.edit ? "pack.editTitle" : "pack.newTitle") }),
      el("p", { class: "lead", text: t("pack.lead") })),
    ...(start ? [start] : []),
    el("div", { class: "card stack pack-form" },
      el("div", { class: "stack tight" },
        el("label", { class: "field" }, el("span", { text: t("pack.nameLabel") }), title),
        el("p", { class: "hint", text: t("pack.nameNote") })),
      el("div", { class: "field" }, el("span", { text: t("share.langLabel") }), langSeg),
      N.edit ? null : el("label", { class: "field" }, el("span", { text: t("share.daysLabel") }), el("span", { class: "row" }, days, el("span", { text: t("share.daysUnit") })))),
    el("section", { class: "card stack", "aria-labelledby": "packStepsTitle" },
      el("h2", { id: "packStepsTitle", class: "h-md", text: t("pack.steps") }),
      el("p", { class: "hint", text: t("pack.stepsNote", { n: PACK_LIMITS.steps }) }),
      el("p", { class: "hint", text: t("pack.wait.about") }),
      stepsBox, pickBox),
    el("section", { class: "card stack" }, riapeBox, preview),
    el("div", { class: "card stack" },
      el("div", { class: "row" }, go, N.edit ? el("a", { class: "btn", href: "#open=" + N.edit }, t("pack.cancel")) : null),
      N.edit ? null : note, msg));
  drawSteps();
  drawPick();
  drawRiape();
  drawPreview();
}

/** Hand out the new steps, then make (or change) the pack, and open it. */
async function publish(ctx, { go, say }) {
  if (N.busy) return;
  say("");
  if (!N.steps.length) { say(t("pack.err.noSteps")); return; }
  const o = riapeOf();
  if (o.error) { say(o.error); return; }
  // Surveys to hand out: their questions must pass the checks first.
  for (const [i, s] of N.steps.entries()) {
    if (s.src !== "survey" || s.sid) continue;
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
    const pack = { steps: N.steps.map(s => ({ sid: s.sid, title: line(s.title, PACK_LIMITS.stepTitle) })), waits, riape: o.riape };
    let p = N.edit;
    if (N.edit) {
      // Opened (or closed) meanwhile on another page: as it is now
      const now = waits.length ? packConfig((await api.results(N.edit, N.key, NO_ITEMS)).config).waits || [] : [];
      for (const w of waits) { const x = now.find(y => y.before === w.before); if (x) w.open = x.open; }
      const r = await api.update(N.edit, N.key, { config: { title: config.title, lang: config.lang }, pack });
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
    N.busy = false;
    location.hash = "open=" + p;
  } catch (e) {
    N.busy = false;
    go.disabled = false;
    go.textContent = t(N.edit ? "pack.save" : "pack.publish");
    if (e.code === "bad_pack" && e.why === "step_missing" && Number.isInteger(e.at)) say(t("pack.err.step", { n: e.at + 1, code: (N.steps[e.at] || {}).sid || "" }));
    else if (e.code === "bad_pack") say(t("pack.err.riape"));
    else say(ctx.errorText(e));
  }
}

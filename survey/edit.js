// The survey editor (survey/edit.html): write a survey or quiz, check it, preview it and hand it out.
//
// Kept in this browser (localStorage):
//   pc.survey.draft    the draft being edited, saved shortly after every change:
//                      { v: 1, form, savedId, base, bulk, at }
//                      savedId: the saved copy it belongs to; base: the draft as last opened or saved (JSON),
//                      to tell whether it changed since; bulk: the visibility chosen for all questions.
//   pc.survey.saved    named copies, up to 20: [{ id, title, saved_at, form }]
//   pc.survey.preview  the form that the student page shows with ?preview=1 (nothing is sent anywhere)
// #from=<code>         copies the questions of a survey that this browser handed out into a new draft.
//
// The form format and every check are in js/survey/form.js (cleanForm). This page only builds forms in that
// shape and shows the first problem that cleanForm finds. Words: "sv." (js/survey/i18n/) and "sve." (survey/i18n/).

import { t, plain, lang, initLangButtons, fmtDate, fmtTime } from "../js/i18n.js";
import { $, $$, el, param, store, toast, saveBlob } from "../js/util.js";
import { api, DEMO, CONFIGURED, SID_RE, normalizeCode, rememberSession, findSession, fixHomeLinks } from "../js/api.js";
import { initThemeButton } from "../js/theme.js";
import {
  SURVEY, FORM_V, TYPES, BLOCKS, VIS, TEXT_TYPES, CHOICE_TYPES, GRID_TYPES, GRADABLE, ICONS, LIMITS,
  FormError, cleanForm, formBytes, blankItem, newId, sampleForm, youtubeId, defaultVis,
} from "../js/survey/form.js";
import { addSurveyWords, addPageWords } from "../js/survey/words.js";
import jaWords from "./i18n/edit.ja.js";
import enWords from "./i18n/edit.en.js";

addSurveyWords();
addPageWords("sve.", jaWords, enWords);

const DRAFT = "pc.survey.draft";
const SAVED = "pc.survey.saved";
const PREVIEW = "pc.survey.preview";
const SAVED_MAX = 20;
const FILE_MAX = 1_000_000;                          // bytes: a larger JSON file is not one of these surveys
const ID_RE = /^[a-z0-9]{1,8}$/;
const RESERVED = new Set(["next", "submit", "form"]); // jump targets and the "whole form" of FormError: never item ids
const LIST_MAX = { options: LIMITS.options, rows: LIMITS.rows, cols: LIMITS.cols };
const LIST_WORD = { options: "opt", rows: "row", cols: "col" };   // sve.opt.n, sve.row.n, sve.col.n …
const DEFAULT_LABEL = /^(?:選択肢|行|列|Option|Row|Column) ?\d+$/; // labels that new options get: typing replaces them
const VALID_KINDS = { short: ["number", "length", "email", "url", "contains", "not_contains", "regex"], paragraph: ["length", "regex"] };
const MEDIA_KINDS = ["none", "image", "audio", "video", "tone"];
const NEW_TONE = { f: 1000, ms: 500, db: -20 };
const UNTITLED = { section: "sve.untitledSec", text: "sve.untitledBlock", image: "sve.untitledBlock", video: "sve.untitledBlock" };
// The student page. Inside the trial viewer, folders do not open their index.html by themselves.
const PREVIEW_URL = DEMO ? "index.html?preview=1" : "./?preview=1";

const S = {
  form: null,            // the draft: the shape of js/survey/form.js, possibly with problems still in it
  savedId: "",           // the saved copy this draft belongs to ("" = none)
  base: "",              // the draft as last opened or saved (JSON)
  bulk: "",              // the visibility chosen for all questions; new questions get it too
  savedAt: 0,            // the last autosave
  cur: "",               // the selected item: new items go after it
  folded: new Set(),     // collapsed items
  descOpen: new Set(),   // items whose (empty) description box was opened
  mediaOpen: new Set(),  // items whose media box was opened ("none" chosen so far)
  problem: null,         // the FormError of the last check, or null
  go: null,              // where "go to the problem" leads: an item id, "add", or null
  previewed: false,      // a preview was opened from this page: keep it up to date
  pending: null,         // a start action waiting for the answer to "save the draft first?"
  askFrom: null,         // the button that asked
  undo: null,            // { snap, focusId, timer } behind the undo bar
  optLang: lang(),       // the language of the student page
  optLangSet: false,     // … chosen by the teacher (otherwise it follows this page)
  renaming: "",          // the saved copy whose name is being edited
  deleting: "",          // the saved copy waiting for "delete?" to be answered
  busy: false,           // handing out
};

// ---------------------------------------------------------------- small helpers

const clone = o => JSON.parse(JSON.stringify(o));
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const str = v => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const isQ = it => TYPES.includes(it.type);
const p = (key, vars) => plain(t(key, vars));       // words for attributes, <option>s and input values
const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const idx = id => S.form.items.findIndex(it => it.id === id);
const findItem = id => S.form.items.find(it => it.id === id) || null;
const itemIds = () => new Set(S.form.items.map(it => it.id));
const sectionItems = () => S.form.items.filter(it => it.type === "section");
const hasSections = () => S.form.items.some(it => it.type === "section");
const cardOf = id => (id ? document.getElementById("it-" + id) : null);
const cleanName = s => [...String(s || "").replace(/\s+/g, " ").trim()].slice(0, 80).join("").trim();
const when = ms => (Number(ms) > 0 ? `${fmtDate(Number(ms))} ${fmtTime(Number(ms))}` : "");
const TEXTY = /^(?:text|url|number|search|email|tel|password)$/;
const typingIn = n => !!n && (n.isContentEditable || n.tagName === "TEXTAREA" || (n.tagName === "INPUT" && TEXTY.test(n.type)));
function clampInt(v, lo, hi, dflt) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
}

const svg = d => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  up: svg('<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"/>'),
  down: svg('<path d="M10 4.5v11M5.5 11 10 15.5 14.5 11"/>'),
  copy: svg('<rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7"/>'),
  trash: svg('<path d="M4 6h12M8 6V4.5h4V6M5.8 6l.8 9.5h6.8l.8-9.5"/>'),
  collapse: svg('<path d="M5.5 12.5 10 8l4.5 4.5"/>'),
  expand: svg('<path d="M5.5 8 10 12.5 14.5 8"/>'),
  x: svg('<path d="M6 6l8 8M14 6l-8 8"/>'),
};

/** A small button with an icon only (the label is read out and shown on hover). */
function iconBtn(icon, label, onclick, { disabled = false, cls = "", expanded = null } = {}) {
  const b = el("button", { type: "button", class: "sve-icon " + cls, "aria-label": label, title: label, disabled, onclick });
  if (expanded != null) b.setAttribute("aria-expanded", String(expanded));
  b.innerHTML = ICON[icon];
  return b;
}
/** A check box with its words. */
function check(label, checked, onChange, cls = "") {
  const input = el("input", { type: "checkbox", checked });
  input.addEventListener("change", () => onChange(input.checked));
  return el("label", { class: ("choice " + cls).trim() }, input, el("span", {}, label));
}
const labelled = (text, control, unit = "") => el("label", { class: "sve-inline" }, el("span", {}, text), control, unit ? el("span", {}, unit) : null);
const setFlag = (obj, k, on) => { if (on) obj[k] = true; else delete obj[k]; changed(); };

/** Read out a short message (moving and adding items). */
function say(msg) {
  const sr = $("#sr");
  sr.textContent = "";
  setTimeout(() => { sr.textContent = msg; }, 60);
}

/** Numbers in the editor: Q1, Q2 … for questions; sections count from 2, because the top of the form is
 *  page 1 (as in Google Forms). */
function numbering() {
  const map = new Map();
  let q = 0, s = 1;
  for (const it of S.form.items) map.set(it.id, isQ(it) ? ++q : it.type === "section" ? ++s : 0);
  return { map, questions: q, pages: s };
}

/** What an item is called in headings and messages: "Q3", "Section 2 / 3", "Item 5 (Image)". */
function itemName(it, nums = numbering()) {
  const n = nums.map.get(it.id);
  if (isQ(it)) return t("sve.qNo", { n });
  if (it.type === "section") return t("sve.secNo", { n, total: nums.pages });
  return t("sve.itemNo", { n: idx(it.id) + 1, type: p("sv.type." + it.type) });
}

// ---------------------------------------------------------------- reading forms from anywhere

function fixList(list) {
  const out = [], seen = new Set();
  for (const o of Array.isArray(list) ? list : []) {
    if (!isObj(o)) continue;
    const id = typeof o.id === "string" && ID_RE.test(o.id) && !seen.has(o.id) ? o.id : newId(seen, 3);
    seen.add(id);
    out.push({ id, label: str(o.label) });
  }
  if (!out.length) out.push({ id: newId(seen, 3), label: "" });
  return out;
}

/**
 * Any stored, imported or copied form → a draft this page can show. Ids become valid and unique, every list
 * a type needs is there, and items of unknown kinds are left out (counted in `dropped`). Everything else stays
 * as it is: cleanForm judges it, and the editor shows what it finds.
 */
function normalize(raw) {
  const src = isObj(raw) ? raw : {};
  const quiz = isObj(src.quiz) ? src.quiz : {};
  const form = {
    v: FORM_V, title: str(src.title), desc: str(src.desc),
    quiz: { on: quiz.on === true, show: quiz.show === "submit" ? "submit" : "teacher" }, items: [],
  };
  if (typeof src.next === "string" && src.next) form.next = src.next;
  const taken = new Set();
  let dropped = 0;
  for (const r of Array.isArray(src.items) ? src.items : []) {
    if (!isObj(r) || !(TYPES.includes(r.type) || BLOCKS.includes(r.type))) { dropped++; continue; }
    const it = clone(r);
    if (typeof it.id !== "string" || !ID_RE.test(it.id) || RESERVED.has(it.id) || taken.has(it.id)) it.id = newId(taken);
    taken.add(it.id);
    it.title = str(it.title);
    if ("desc" in it) it.desc = str(it.desc);
    if (isQ(it)) {
      it.required = it.required === true;
      if (!VIS.includes(it.vis)) it.vis = defaultVis(it.type);
      for (const k of ["media", "valid", "key", "goto"]) if (k in it && !isObj(it[k])) delete it[k];
      if (CHOICE_TYPES.includes(it.type)) it.options = fixList(it.options);
      if (GRID_TYPES.includes(it.type)) { it.rows = fixList(it.rows); it.cols = fixList(it.cols); }
      if (it.type === "scale") { it.lo = it.lo === 0 ? 0 : 1; it.hi = clampInt(it.hi, 2, 10, 5); }
      if (it.type === "rating") { it.hi = clampInt(it.hi, 3, 10, 5); if (!ICONS.includes(it.icon)) it.icon = "star"; }
      if (it.type === "date") it.year = it.year !== false;
      if (it.media && it.media.kind === "tone") {
        const m = it.media;
        m.tones = (Array.isArray(m.tones) ? m.tones : []).filter(isObj).slice(0, LIMITS.tones);
        if (!m.tones.length) m.tones = [{ ...NEW_TONE }];
        if (!Array.isArray(m.labels)) delete m.labels;
      }
    } else if (it.type === "image" || it.type === "video") it.src = str(it.src);
    form.items.push(it);
  }
  return { form, dropped };
}

function blankForm() {
  return { v: FORM_V, title: "", desc: "", quiz: { on: false, show: "teacher" }, items: [blankItem("radio", new Set(), lang())] };
}

// ---------------------------------------------------------------- the draft in this browser

function readDraft() {
  const d = store.get(DRAFT, null);
  const raw = isObj(d) ? (isObj(d.form) ? d.form : Array.isArray(d.items) ? d : null) : null;
  if (!raw) return false;
  S.form = normalize(raw).form;
  S.savedId = typeof d.savedId === "string" && savedList().some(e => e.id === d.savedId) ? d.savedId : "";
  S.base = typeof d.base === "string" ? d.base : "";
  S.bulk = VIS.includes(d.bulk) ? d.bulk : "";
  S.savedAt = Number(d.at) || 0;
  return true;
}

let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  S.savedAt = Date.now();
  store.set(DRAFT, { v: 1, form: S.form, savedId: S.savedId, base: S.base, bulk: S.bulk, at: S.savedAt });
  if (S.previewed) writePreview();
  renderDraftState();
}
const flush = () => { if (saveTimer) persist(); };

/** After every change to the draft: save and check it shortly after; the undo bar goes away. */
function changed() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 600);
  scheduleCheck();
  dropUndo();
}

/** Nothing worth keeping: no title or description anywhere. */
const isBlank = f => !f.title.trim() && !str(f.desc).trim()
  && f.items.every(it => !str(it.title).trim() && !str(it.desc).trim() && !it.media && !str(it.src).trim());
/** Changed since it was last opened or saved, so replacing it would lose work. */
const isDirty = () => !isBlank(S.form) && JSON.stringify(S.form) !== S.base;

const snapshot = () => ({ form: clone(S.form), savedId: S.savedId, base: S.base, bulk: S.bulk });

// ---------------------------------------------------------------- undo (deleting, replacing, changing many at once)

function offerUndo(snap, msg, focusId = "") {
  dropUndo();
  $("#undoText").textContent = msg;
  $("#undoBar").hidden = false;
  S.undo = { snap, focusId, timer: 0 };
  hideUndoLater();
  say(msg);
}
function hideUndoLater() {
  clearTimeout(S.undo.timer);
  // Stays while the undo button has the keyboard focus.
  S.undo.timer = setTimeout(() => { if (S.undo && $("#undoBar").contains(document.activeElement)) hideUndoLater(); else dropUndo(); }, 9000);
}
function dropUndo() {
  if (!S.undo) return;
  clearTimeout(S.undo.timer);
  S.undo = null;
  const bar = $("#undoBar");
  if (bar.contains(document.activeElement)) $("#addQ").focus();
  bar.hidden = true;
}
function undo() {
  const u = S.undo;
  if (!u) return;
  dropUndo();
  Object.assign(S, u.snap);
  persist();
  renderAll();
  if (u.focusId && cardOf(u.focusId)) focusCard(u.focusId);
  say(t("sve.undone"));
}

// ---------------------------------------------------------------- the check (the same as the server's)

let checkTimer = 0;
function scheduleCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(runCheck, 350);
}

function runCheck() {
  clearTimeout(checkTimer);
  let clean = null;
  S.problem = null;
  try { clean = cleanForm(S.form); } catch (e) {
    if (!(e instanceof FormError)) console.error(e);
    S.problem = e instanceof FormError ? e : new FormError("bad_form");
  }
  renderCheck(clean);
}

function problemText(e) {
  const it = findItem(e.at);
  // bad_media speaks of addresses; for synthesized tones it is the frequency that is wrong.
  if (e.code === "bad_media" && it && isObj(it.media) && it.media.kind === "tone") return t("sve.err.tone");
  const key = "sv.formErr." + e.code, s = t(key);
  return s === key ? t("err.other", { code: e.code }) : s;
}

/** One line: the first problem (with a button to go there), or that the form is ready; and the size. */
function renderCheck(clean) {
  const e = S.problem, nums = numbering();
  let msg, kind;
  if (e) {
    const it = findItem(e.at);
    msg = it ? t("sve.check.at", { where: plain(itemName(it, nums)), msg: problemText(e) }) : problemText(e);
    kind = "bad";
    S.go = it ? it.id : e.code === "no_questions" ? "add" : null;
  } else {
    const empty = S.form.items.filter(it => isQ(it) && !it.title.trim());
    msg = empty.length ? t("sve.check.okEmpty", { n: empty.length }) : t("sve.check.ok");
    kind = empty.length ? "soft" : "ok";
    S.go = empty.length ? empty[0].id : null;
  }
  $("#check").className = "sve-check " + kind;
  if ($("#checkMsg").textContent !== msg) $("#checkMsg").textContent = msg;
  $("#checkGo").hidden = !S.go;
  const bytes = formBytes(clean || S.form);
  const size = $("#checkSize");
  size.textContent = t("sve.check.size", { kb: (bytes / 1000).toFixed(1), max: LIMITS.formBytes / 1000 });
  size.classList.toggle("over", bytes > LIMITS.formBytes);
  markProblem();
}

/** The card with the problem gets a red edge and the message at its top. */
function markProblem() {
  for (const c of $$(".sve-item.bad")) {
    c.classList.remove("bad");
    const m = c.querySelector(".sve-err");
    if (m) m.remove();
  }
  const card = S.problem && cardOf(S.problem.at);
  if (!card) return;
  card.classList.add("bad");
  card.querySelector(".sve-head").after(el("p", { class: "sve-err" }, problemText(S.problem)));
}

/** Scroll to an item, open it, light it up briefly and put the cursor where the problem is. */
function goToItem(id, code = "") {
  if (id === "add") { $("#addQ").focus(); return; }
  if (!findItem(id)) return;
  if (S.folded.delete(id)) { refreshCard(id); renderListTools(); }
  const card = cardOf(id);
  if (!card) return;
  selectItem(id);
  card.scrollIntoView({ block: "center", behavior: motion() });
  card.classList.remove("flash");
  void card.offsetWidth;                                 // start the highlight again
  card.classList.add("flash");
  setTimeout(() => card.classList.remove("flash"), 1800);
  const target = (code && card.querySelector(`[data-fix~="${code}"]`)) || card.querySelector(".sve-title");
  if (target) target.focus({ preventScroll: true });
}
const goToProblem = () => { if (S.go) goToItem(S.go, S.problem ? S.problem.code : ""); };

// ---------------------------------------------------------------- drawing the page

function renderAll() {
  document.title = plain(`${t("sve.title")} | ${t("site.name")}`);
  renderDraftState();
  renderSavedBtn();
  renderAsk();
  if (!$("#savedBox").hidden) renderSaved();
  renderSettings();
  renderStructure();
  renderDist();
  if (!$("#typeMenu").hidden) fillMenu();
}

/** Everything that depends on which items there are and in what order. */
function renderStructure() {
  renderFormNext();
  renderBulk();
  renderList();
  renderAddBar();
  runCheck();
}

function renderDraftState() {
  const parts = [];
  if (S.savedAt) parts.push(t("sve.draft.auto", { time: fmtTime(S.savedAt) }));
  const e = savedEntry(S.savedId);
  if (e) parts.push(t(JSON.stringify(S.form) === S.base ? "sve.draft.of" : "sve.draft.ofChanged", { title: e.title }));
  $("#draftState").textContent = parts.join(t("sve.sep"));
}

const setValue = (input, v) => { if (input.value !== v) input.value = v; };
function renderSettings() {
  setValue($("#fTitle"), S.form.title);
  setValue($("#fDesc"), S.form.desc);
  $("#quizOn").checked = S.form.quiz.on;
  $("#quizShowBox").hidden = !S.form.quiz.on;
  for (const r of $$('input[name="quizShow"]')) r.checked = r.value === S.form.quiz.show;
}

/** "After the first page": only when the form has sections. */
function renderFormNext() {
  const on = hasSections();
  $("#firstNextBox").hidden = !on;
  $("#firstSec").hidden = !on;
  if (!on) return;
  $("#firstSec").textContent = t("sve.secNo", { n: 1, total: numbering().pages });
  $("#firstNext").replaceChildren(...jumpOptions(S.form.next));
}

/** The menu of jump targets: the next section, each section, or sending the form. */
function jumpOptions(cur) {
  const secs = sectionItems(), nums = numbering();
  const chosen = cur === "submit" || secs.some(s => s.id === cur) ? cur : "next";
  const opt = (value, text, sec = "") => el("option", { value, selected: value === chosen, dataset: sec ? { sec } : null }, text);
  return [
    opt("next", p("sve.jump.next")),
    ...secs.map(s => opt(s.id, secLabel(s, nums.map.get(s.id)), s.id)),
    opt("submit", p("sve.jump.submit")),
  ];
}
function secLabel(sec, n) {
  const title = sec.title.trim();
  const short = [...title].length > 28 ? [...title].slice(0, 27).join("") + "…" : title;
  return short ? p("sve.jump.secNamed", { n, title: short }) : p("sve.jump.sec", { n });
}
/** A section's title appears in every jump menu: keep them in step while it is typed. */
function updateSecLabels(sec) {
  const n = numbering().map.get(sec.id);
  for (const o of $$("option[data-sec]")) if (o.dataset.sec === sec.id) o.textContent = secLabel(sec, n);
}

function renderBulk() {
  const qs = S.form.items.filter(isQ);
  const same = qs.length && qs.every(q => q.vis === qs[0].vis) ? qs[0].vis : "";
  for (const b of $$("#bulkVis button")) b.setAttribute("aria-pressed", String(b.dataset.v === same));
  $("#bulkMixed").hidden = !(qs.length > 1 && !same);
}

function renderList() {
  const nums = numbering();
  $("#items").replaceChildren(...S.form.items.map(it => itemCard(it, nums)));
  $("#emptyList").hidden = S.form.items.length > 0;
  $("#listCount").textContent = t("sve.list.count", { n: S.form.items.length, q: nums.questions, max: LIMITS.items });
  renderListTools();
  renderAddWhere();
}
function renderListTools() {
  $("#foldAll").hidden = !S.form.items.some(it => !S.folded.has(it.id));
  $("#openAll").hidden = !S.form.items.some(it => S.folded.has(it.id));
}

function renderAddBar() {
  const full = S.form.items.length >= LIMITS.items;
  for (const b of [$("#addQ"), ...$$("[data-add]")]) b.disabled = full;
  if (full) closeMenu();
  renderAddWhere();
}
/** New items go after the selected one: say where, when that is not the end. */
function renderAddWhere() {
  const i = idx(S.cur), full = S.form.items.length >= LIMITS.items;
  $("#addWhere").textContent = full ? t("sve.list.full", { n: LIMITS.items })
    : i >= 0 && i < S.form.items.length - 1 ? t("sve.add.after", { what: plain(itemName(S.form.items[i])) }) : "";
}

function selectItem(id) {
  if (S.cur === id) return;
  const old = cardOf(S.cur);
  if (old) old.classList.remove("cur");
  S.cur = id;
  const card = cardOf(id);
  if (card) card.classList.add("cur");
  renderAddWhere();
}

/** Draw one card again (after a change inside it) and put the focus back where it belongs. */
function refreshCard(id, focusSel = "") {
  const old = cardOf(id), it = findItem(id);
  if (!old || !it) return;
  const card = itemCard(it, numbering());
  old.replaceWith(card);
  if (focusSel) {
    const n = card.querySelector(focusSel);
    if (n && !n.disabled) {
      n.focus();
      // Back in a text box: the caret at the end (a new option's default label is selected instead, see optionRow).
      if (n.tagName === "INPUT" && n.type === "text" && !DEFAULT_LABEL.test(n.value)) n.setSelectionRange(n.value.length, n.value.length);
    }
  }
}
function focusCard(id, sel = "") {
  const card = cardOf(id);
  if (!card) return;
  const n = (sel && card.querySelector(sel)) || card.querySelector(".sve-title") || card.querySelector(".sve-sum") || card.querySelector(".sve-type");
  if (n && !n.disabled) n.focus();
}

// ---------------------------------------------------------------- one item card

function itemCard(it, nums) {
  const folded = S.folded.has(it.id);
  // A named group (not a <section>: sixty landmarks would bury the page's own in a screen reader's list).
  const card = el("div", {
    class: `sve-item card t-${it.type}` + (folded ? " folded" : "") + (S.cur === it.id ? " cur" : ""),
    id: "it-" + it.id, role: "group", "aria-labelledby": "h-" + it.id,
  });
  card.addEventListener("focusin", () => selectItem(it.id));
  card.addEventListener("pointerdown", () => selectItem(it.id));
  card.append(cardHead(it, nums, folded));
  if (S.problem && S.problem.at === it.id) {
    card.classList.add("bad");
    card.append(el("p", { class: "sve-err" }, problemText(S.problem)));
  }
  if (folded) return card;
  const q = isQ(it);
  card.append(el("div", { class: "sve-body" },
    ...titleField(it), ...descField(it), addRow(it),
    q ? mediaBox(it) : null,
    ...settingsFor(it),
    q && S.form.quiz.on ? keyBox(it) : null,
    q ? cardFoot(it) : null));
  return card;
}

function cardHead(it, nums, folded) {
  const named = isQ(it) || it.type === "section";
  const head = el("div", { class: "sve-head" },
    el("h3", { class: "sve-no" + (named ? "" : " sr-only"), id: "h-" + it.id }, itemName(it, nums)));
  if (folded) {
    head.append(el("button", { type: "button", class: "sve-sum", "aria-expanded": "false", onclick: () => toggleFold(it.id, ".sve-type") },
      el("span", { class: "sve-sum-type" }, t("sv.type." + it.type)),
      el("span", { class: "sve-sum-title ugc" }, it.title.trim() || t(UNTITLED[it.type] || "sve.untitledQ")),
      isQ(it) && it.required ? el("span", { class: "sv-tag warn" }, t("sve.required")) : null,
      isQ(it) ? el("span", { class: "sv-tag info" }, t("sv.visShort." + it.vis)) : null));
  } else head.append(typeSelect(it));
  head.append(actions(it, folded));
  return head;
}

function actions(it, folded) {
  const i = idx(it.id), last = S.form.items.length - 1;
  return el("div", { class: "sve-acts", role: "group", "aria-label": p("sve.act.group") },
    iconBtn("up", p("sve.act.up"), () => moveItem(it.id, -1), { disabled: i === 0, cls: "mv-up" }),
    iconBtn("down", p("sve.act.down"), () => moveItem(it.id, 1), { disabled: i === last, cls: "mv-down" }),
    iconBtn("copy", p("sve.act.copy"), () => duplicateItem(it.id), { disabled: S.form.items.length >= LIMITS.items, cls: "dup" }),
    iconBtn("trash", p("sve.act.delete"), () => removeItem(it.id), { cls: "del" }),
    iconBtn(folded ? "expand" : "collapse", p(folded ? "sve.act.expand" : "sve.act.collapse"), () => toggleFold(it.id, ".fold"), { cls: "fold", expanded: !folded }));
}

function typeSelect(it) {
  const opts = list => list.map(ty => el("option", { value: ty, selected: ty === it.type }, p("sv.type." + ty)));
  const s = el("select", { class: "sve-type", "aria-label": p("sve.typeLabel") },
    el("optgroup", { label: p("sve.group.questions") }, opts(TYPES)),
    el("optgroup", { label: p("sve.group.blocks") }, opts(BLOCKS)));
  s.addEventListener("change", () => changeType(it.id, s.value));
  return s;
}

function titleField(it) {
  const ph = isQ(it) ? "sve.ph.question" : "sve.ph." + it.type;
  const input = el("input", { type: "text", class: "sve-title", value: it.title, maxlength: LIMITS.title, placeholder: p(ph), "aria-label": p(ph) });
  const soft = isQ(it) ? el("p", { class: "sve-soft", hidden: !!it.title.trim() }, t("sve.soft.noTitle")) : null;
  input.addEventListener("input", () => {
    it.title = input.value;
    if (soft) soft.hidden = !!input.value.trim();
    if (it.type === "section") updateSecLabels(it);
    changed();
  });
  return [input, soft];
}

const descShown = it => !!str(it.desc) || S.descOpen.has(it.id) || it.type === "text";
function descField(it) {
  if (!descShown(it)) return [];
  const ta = el("textarea", { class: "sve-desc", rows: 2, maxlength: LIMITS.desc, placeholder: p("sve.descPh"), "aria-label": p("sve.descLabel") });
  ta.value = str(it.desc);
  ta.addEventListener("input", () => { it.desc = ta.value; changed(); });
  return [ta];
}

/** Quiet buttons for the parts that are shown on demand: the description and a picture or sound. */
function addRow(it) {
  const btns = [];
  if (!descShown(it)) {
    btns.push(el("button", { type: "button", class: "btn quiet sve-adddesc", onclick: () => { S.descOpen.add(it.id); refreshCard(it.id, ".sve-desc"); } }, t("sve.addDesc")));
  }
  if (isQ(it) && !it.media && !S.mediaOpen.has(it.id)) {
    btns.push(el("button", { type: "button", class: "btn quiet sve-addmedia", onclick: () => { S.mediaOpen.add(it.id); refreshCard(it.id, ".sve-media-kind"); } }, t("sve.addMedia")));
  }
  return btns.length ? el("div", { class: "row sve-addrow" }, btns) : null;
}

function settingsFor(it) {
  if (TEXT_TYPES.includes(it.type)) return validBox(it);
  if (CHOICE_TYPES.includes(it.type)) return choiceBox(it);
  if (GRID_TYPES.includes(it.type)) return gridBox(it);
  if (it.type === "scale") return scaleBox(it);
  if (it.type === "rating") return ratingBox(it);
  if (it.type === "date") return [el("div", { class: "sve-settings" },
    check(t("sve.date.year"), it.year !== false, v => { it.year = v; changed(); }),
    check(t("sve.date.time"), !!it.time, v => setFlag(it, "time", v)))];
  if (it.type === "time") return timeBox(it);
  if (it.type === "section") return sectionBox(it);
  if (it.type === "image" || it.type === "video") return urlFields(it, it.type);
  return [];
}

function cardFoot(it) {
  const req = el("input", { type: "checkbox", role: "switch", checked: it.required });
  req.addEventListener("change", () => { it.required = req.checked; changed(); });
  const vis = el("select", { class: "sve-vis-sel" }, VIS.map(v => el("option", { value: v, selected: it.vis === v }, p("sv.vis." + v))));
  vis.addEventListener("change", () => { it.vis = vis.value; changed(); renderBulk(); });
  return el("div", { class: "sve-foot" },
    el("label", { class: "sve-switch" }, req, el("span", {}, t(GRID_TYPES.includes(it.type) ? "sve.requiredRows" : "sve.required"))),
    el("label", { class: "sve-inline sve-vis" }, el("span", {}, t("sve.vis.label")), vis));
}

// ---- options, rows and columns

function choiceBox(it) {
  const jumps = it.type !== "checkbox" && hasSections() && isObj(it.goto);
  const ol = el("ol", { class: `sve-opts mark-${it.type}`, dataset: { list: "options" }, "aria-label": p("sve.opt.list") });
  it.options.forEach((o, i) => ol.append(optionRow(it, "options", o, i, jumps)));
  if (it.other && it.type !== "dropdown") ol.append(otherRow(it, jumps));
  const tools = el("div", { class: "row sve-opt-tools" },
    el("button", { type: "button", class: "btn quiet sve-add-opt", disabled: it.options.length >= LIMITS.options, dataset: { fix: "no_options too_many_options bad_option" }, onclick: () => addListItem(it, "options") }, t("sve.opt.add")),
    it.type !== "dropdown" && !it.other
      ? el("button", { type: "button", class: "btn quiet", onclick: () => { it.other = true; changed(); refreshCard(it.id, ".sve-opt.other .rm"); } }, t("sve.opt.addOther"))
      : null);
  const settings = el("div", { class: "sve-settings" },
    check(t("sve.opt.shuffle"), !!it.shuffle, v => setFlag(it, "shuffle", v)),
    it.type !== "checkbox" && hasSections()
      ? check(t("sve.opt.jumps"), jumps, v => {
        if (v) it.goto = isObj(it.goto) ? it.goto : {};
        else delete it.goto;
        changed();
        refreshCard(it.id, ".sve-jumps input");
      }, "sve-jumps")
      : null,
    it.type === "checkbox" ? pickLimits(it) : null);
  return [ol, tools, settings];
}

function optionRow(it, list, o, i, jumps = false) {
  const n = it[list].length, w = LIST_WORD[list];
  const row = el("li", { class: "sve-opt", dataset: { opt: o.id } });
  const input = el("input", { type: "text", class: "sve-opt-label", value: o.label, maxlength: LIMITS.label, placeholder: p(`sve.${w}.n`, { n: i + 1 }), "aria-label": p(`sve.${w}.n`, { n: i + 1 }) });
  input.addEventListener("input", () => { o.label = input.value; changed(); if (list !== "options") refreshGridKey(it); });
  // A default label ("Option 2") is selected, so typing replaces it. A click's mouseup would undo the selection.
  let keep = false;
  input.addEventListener("focus", () => { keep = DEFAULT_LABEL.test(input.value); if (keep) input.select(); });
  input.addEventListener("mouseup", e => { if (keep) e.preventDefault(); keep = false; });
  input.addEventListener("keydown", e => listKeys(e, it, list, o.id, input));
  input.addEventListener("paste", e => pasteList(e, it, list, o.id, input));
  row.append(el("span", { class: "sve-mark", "aria-hidden": "true" }, list === "options" && it.type === "dropdown" ? `${i + 1}.` : ""), input);
  if (list === "options" && S.form.quiz.on) row.append(keyToggle(it, o, i));
  if (list === "options" && jumps) row.append(gotoSelect(it, o.id, p("sve.jump.for", { n: i + 1 })));
  row.append(
    iconBtn("up", p("sve.act.up"), () => moveListItem(it, list, o.id, -1), { disabled: i === 0, cls: "mv-up" }),
    iconBtn("down", p("sve.act.down"), () => moveListItem(it, list, o.id, 1), { disabled: i === n - 1, cls: "mv-down" }),
    iconBtn("x", p(`sve.${w}.remove`, { n: i + 1 }), () => removeListItem(it, list, o.id), { disabled: n <= 1, cls: "rm" }));
  return row;
}

function otherRow(it, jumps) {
  return el("li", { class: "sve-opt other" },
    el("span", { class: "sve-mark", "aria-hidden": "true" }),
    el("span", { class: "sve-other-label" }, t("sve.opt.other")),
    jumps ? gotoSelect(it, "~", p("sve.jump.forOther")) : null,
    iconBtn("x", p("sve.opt.removeOther"), () => {
      delete it.other;
      if (isObj(it.goto)) delete it.goto["~"];
      changed();
      refreshCard(it.id, ".sve-add-opt");
    }, { cls: "rm" }));
}

/** Enter adds the next option (as in Google Forms); Backspace in an empty one removes it. */
function listKeys(e, it, list, oid, input) {
  if (e.isComposing || e.keyCode === 229) return;       // the IME is still converting: Enter confirms the text
  if (e.key === "Enter") {
    e.preventDefault();
    addListItem(it, list, oid);
  } else if (e.key === "Backspace" && !e.repeat && input.value === "" && it[list].length > 1) {
    e.preventDefault();
    removeListItem(it, list, oid, true);
  }
}

const listIds = it => new Set([...(it.options || []), ...(it.rows || []), ...(it.cols || [])].map(o => o.id));
const listSel = (list, oid) => `[data-list="${list}"] [data-opt="${oid}"]`;

function addListItem(it, list, afterId = "") {
  const arr = it[list], max = LIST_MAX[list];
  if (arr.length >= max) { toast(t("sve.opt.full", { n: max })); return; }
  const o = { id: newId(listIds(it), 3), label: p(`sve.${LIST_WORD[list]}.n`, { n: arr.length + 1 }) };
  const at = afterId ? arr.findIndex(x => x.id === afterId) + 1 : arr.length;
  arr.splice(at, 0, o);
  changed();
  refreshCard(it.id, listSel(list, o.id) + " .sve-opt-label");
}

/** A list pasted into an option (one per line) becomes several options. */
function pasteList(e, it, list, oid, input) {
  const text = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
  const lines = text.split(/\r\n|\r|\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length < 2) return;                          // one line: an ordinary paste
  e.preventDefault();
  const arr = it[list], max = LIST_MAX[list];
  const cur = arr.find(x => x.id === oid);
  if (!cur) return;
  if (input.selectionStart === 0 && input.selectionEnd === input.value.length) cur.label = lines.shift().slice(0, LIMITS.label);
  const ids = listIds(it), room = Math.max(0, max - arr.length);
  const add = lines.slice(0, room).map(label => { const id = newId(ids, 3); ids.add(id); return { id, label: label.slice(0, LIMITS.label) }; });
  arr.splice(arr.indexOf(cur) + 1, 0, ...add);
  changed();
  if (lines.length > room) toast(t("sve.opt.full", { n: max }));
  refreshCard(it.id, listSel(list, (add.length ? add[add.length - 1] : cur).id) + " .sve-opt-label");
}

function removeListItem(it, list, oid, toPrev = false) {
  const arr = it[list];
  if (arr.length <= 1) return;
  const i = arr.findIndex(x => x.id === oid);
  if (i < 0) return;
  arr.splice(i, 1);
  dropFromKey(it, list, oid);
  if (list === "options" && isObj(it.goto)) delete it.goto[oid];
  changed();
  const next = arr[toPrev ? Math.max(0, i - 1) : Math.min(i, arr.length - 1)];
  refreshCard(it.id, listSel(list, next.id) + " .sve-opt-label");
}

function moveListItem(it, list, oid, d) {
  const arr = it[list], i = arr.findIndex(x => x.id === oid), j = i + d;
  if (i < 0 || j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  changed();
  // Keep the focus on the same arrow, so it can be pressed again (the other one at either end).
  const edge = d < 0 ? j === 0 : j === arr.length - 1;
  refreshCard(it.id, `${listSel(list, oid)} ${(d < 0) !== edge ? ".mv-up" : ".mv-down"}`);
  say(t("sve.moved", { n: j + 1, total: arr.length }));
}

/** An option, row or column went away: so does its place in the quiz answer. */
function dropFromKey(it, list, oid) {
  const k = it.key;
  if (!isObj(k) || k.answer == null) return;
  if (list === "options") {
    if (Array.isArray(k.answer)) k.answer = k.answer.filter(x => x !== oid);
    else if (k.answer === oid) delete k.answer;
  } else if (isObj(k.answer)) {
    if (list === "rows") delete k.answer[oid];
    else for (const [r, v] of Object.entries(k.answer)) {
      if (Array.isArray(v)) { k.answer[r] = v.filter(x => x !== oid); if (!k.answer[r].length) delete k.answer[r]; }
      else if (v === oid) delete k.answer[r];
    }
  }
}

function gotoSelect(it, k, label) {
  const s = el("select", { class: "sve-goto", "aria-label": label }, jumpOptions(isObj(it.goto) ? it.goto[k] : null));
  s.addEventListener("change", () => {
    it.goto = isObj(it.goto) ? it.goto : {};
    if (s.value === "next") delete it.goto[k];
    else it.goto[k] = s.value;
    changed();
  });
  return s;
}

/** Checkboxes: how many may be chosen. */
function pickLimits(it) {
  const most = it.options.length + (it.other ? 1 : 0);
  const num = (k, label) => {
    const inp = el("input", { type: "number", class: "sve-num", min: 1, max: most, step: 1, inputmode: "numeric", value: it[k] != null ? it[k] : "", dataset: { fix: "bad_pick" } });
    inp.addEventListener("input", () => {
      const s = inp.value.trim(), n = Number(s);
      if (s === "" || !Number.isFinite(n)) delete it[k];
      else it[k] = Math.round(n);
      changed();
    });
    inp.addEventListener("change", () => {
      if (it[k] == null) return;
      it[k] = clampInt(it[k], 1, most, 1);
      inp.value = it[k];
      changed();
    });
    return labelled(label, inp);
  };
  return el("div", { class: "sve-pick row" },
    el("span", { class: "sve-sub2" }, t("sve.pick.head")),
    num("min", t("sve.pick.min")), num("max", t("sve.pick.max")),
    el("span", { class: "hint" }, t("sve.pick.note")));
}

function gridBox(it) {
  const side = list => {
    const ol = el("ol", { class: `sve-opts mark-${list}`, dataset: { list }, "aria-label": p(list === "rows" ? "sve.grid.rows" : "sve.grid.cols") });
    it[list].forEach((o, i) => ol.append(optionRow(it, list, o, i)));
    return el("div", { class: "sve-gridside" },
      el("p", { class: "sve-sub2", "aria-hidden": "true" }, t(list === "rows" ? "sve.grid.rows" : "sve.grid.cols")),
      ol,
      el("div", { class: "row" }, el("button", {
        type: "button", class: "btn quiet", disabled: it[list].length >= LIST_MAX[list],
        dataset: { fix: "no_options too_many_options bad_option" }, onclick: () => addListItem(it, list),
      }, t(`sve.${LIST_WORD[list]}.add`))));
  };
  return [
    el("div", { class: "sve-grid2" }, side("rows"), side("cols")),
    el("div", { class: "sve-settings" },
      it.type === "grid" ? check(t("sve.grid.perCol"), !!it.perCol, v => setFlag(it, "perCol", v)) : null,
      check(t("sve.grid.shuffle"), !!it.shuffle, v => setFlag(it, "shuffle", v))),
  ];
}

// ---- other question settings

function scaleBox(it) {
  const lo = el("select", { class: "sve-scale-lo", "aria-label": p("sve.scale.lo") }, [0, 1].map(v => el("option", { value: v, selected: it.lo === v }, String(v))));
  const hi = el("select", { class: "sve-scale-hi", "aria-label": p("sve.scale.hi") }, range(2, 10).map(v => el("option", { value: v, selected: it.hi === v }, String(v))));
  lo.addEventListener("change", () => { it.lo = Number(lo.value); changed(); refreshCard(it.id, ".sve-scale-lo"); });
  hi.addEventListener("change", () => { it.hi = Number(hi.value); changed(); refreshCard(it.id, ".sve-scale-hi"); });
  const end = (k, n) => {
    const inp = el("input", { type: "text", maxlength: 60, value: str(it[k]), placeholder: p("sve.scale.labelPh"), "aria-label": p("sve.scale.labelFor", { n }) });
    inp.addEventListener("input", () => { if (inp.value.trim()) it[k] = inp.value; else delete it[k]; changed(); });
    return el("div", { class: "sve-scale-end" }, el("span", { class: "num", "aria-hidden": "true" }, String(n)), inp);
  };
  return [
    el("div", { class: "row sve-scale" }, lo, el("span", { "aria-hidden": "true" }, t("sve.scale.to")), hi),
    end("loLabel", it.lo), end("hiLabel", it.hi),
  ];
}

function ratingBox(it) {
  const hi = el("select", {}, range(3, 10).map(v => el("option", { value: v, selected: it.hi === v }, String(v))));
  hi.addEventListener("change", () => { it.hi = Number(hi.value); changed(); });
  const icon = el("select", {}, ICONS.map(v => el("option", { value: v, selected: it.icon === v }, p("sve.icon." + v))));
  icon.addEventListener("change", () => { it.icon = icon.value; changed(); });
  return [el("div", { class: "row sve-settings" }, labelled(t("sve.rating.hi"), hi), labelled(t("sve.rating.icon"), icon))];
}

function timeBox(it) {
  const name = "dur-" + it.id;
  const opt = (dur, label) => {
    const r = el("input", { type: "radio", name, checked: !!it.duration === dur });
    r.addEventListener("change", () => { if (r.checked) setFlag(it, "duration", dur); });
    return el("label", { class: "choice" }, r, el("span", {}, label));
  };
  return [el("div", { class: "sve-settings", role: "radiogroup", "aria-label": p("sve.time.head") },
    opt(false, t("sve.time.clock")), opt(true, t("sve.time.duration")))];
}

function sectionBox(it) {
  const s = el("select", { class: "sve-next" }, jumpOptions(it.next));
  s.addEventListener("change", () => { if (s.value === "next") delete it.next; else it.next = s.value; changed(); });
  return [labelled(t("sve.sec.after"), s)];
}

/** Short answer and paragraph: response validation (as in Google Forms). */
function validBox(it) {
  const kinds = VALID_KINDS[it.type];
  const v = isObj(it.valid) ? it.valid : null;
  const toggle = check(t("sve.valid.on"), !!v, on => {
    if (on) it.valid = { kind: kinds[0] };
    else delete it.valid;
    changed();
    refreshCard(it.id, on ? ".sve-valid-kind" : ".sve-valid-toggle input");
  }, "sve-valid-toggle");
  if (!v) return [el("div", { class: "sve-settings" }, toggle)];
  if (!kinds.includes(v.kind)) v.kind = kinds[0];
  const kind = el("select", { class: "sve-valid-kind", "aria-label": p("sve.valid.kind") }, kinds.map(k => el("option", { value: k, selected: v.kind === k }, p("sve.valid." + k))));
  kind.addEventListener("change", () => {
    it.valid = v.msg ? { kind: kind.value, msg: v.msg } : { kind: kind.value };
    changed();
    refreshCard(it.id, ".sve-valid-kind");
  });
  const msg = el("input", { type: "text", maxlength: LIMITS.msg, value: str(v.msg), placeholder: p("sve.valid.msgPh"), "aria-label": p("sve.valid.msg") });
  msg.addEventListener("input", () => { if (msg.value.trim()) v.msg = msg.value; else delete v.msg; changed(); });
  return [
    el("div", { class: "sve-settings" }, toggle),
    el("div", { class: "sve-valid" }, el("div", { class: "row" }, kind, ...validFields(it, v)), msg),
  ];
}

function validFields(it, v) {
  const numIn = (k, label, whole, min = null) => {
    const inp = el("input", { type: "number", class: "sve-num", step: whole ? 1 : "any", min, inputmode: whole ? "numeric" : null, value: v[k] != null ? v[k] : "", dataset: { fix: "bad_valid" } });
    inp.addEventListener("input", () => {
      const s = inp.value.trim(), n = Number(s);
      if (s === "" || !Number.isFinite(n)) delete v[k];
      else v[k] = whole ? Math.round(n) : n;
      changed();
    });
    return labelled(label, inp);
  };
  if (v.kind === "number") {
    return [check(t("sve.valid.int"), v.int === true, on => setFlag(v, "int", on)), numIn("min", t("sve.valid.min"), false), numIn("max", t("sve.valid.max"), false)];
  }
  if (v.kind === "length") return [numIn("min", t("sve.valid.minChars"), true, 0), numIn("max", t("sve.valid.maxChars"), true, 1)];
  if (v.kind === "contains" || v.kind === "not_contains") {
    const inp = el("input", { type: "text", class: "sve-valid-text", maxlength: LIMITS.label, value: str(v.text), "aria-label": p("sve.valid.text"), placeholder: p("sve.valid.text") });
    inp.addEventListener("input", () => { v.text = inp.value; changed(); });
    return [inp];
  }
  if (v.kind === "regex") {
    const pat = el("input", { type: "text", class: "sve-pattern", maxlength: LIMITS.pattern, value: str(v.pattern), spellcheck: "false", autocomplete: "off", placeholder: p("sve.valid.pattern"), "aria-label": p("sve.valid.pattern"), dataset: { fix: "bad_regex" } });
    const bad = el("p", { class: "sve-soft" }, t("sve.valid.badPattern"));
    const test = () => {
      let ok = true;
      try { new RegExp(pat.value, (v.flags === "i" ? "i" : "") + "u"); } catch { ok = false; }
      bad.hidden = ok;
    };
    pat.addEventListener("input", () => { v.pattern = pat.value; test(); changed(); });
    const how = el("select", { "aria-label": p("sve.valid.regexHow") },
      el("option", { value: "", selected: v.not !== true }, p("sve.valid.match")),
      el("option", { value: "not", selected: v.not === true }, p("sve.valid.notMatch")));
    how.addEventListener("change", () => setFlag(v, "not", how.value === "not"));
    const icase = check(t("sve.valid.icase"), v.flags === "i", on => { if (on) v.flags = "i"; else delete v.flags; test(); changed(); });
    test();
    return [pat, how, icase, bad];
  }
  return [];                                              // e-mail, URL: nothing more to set
}

// ---- pictures and sounds

/** Questions may show a picture, play a sound file or synthesized tones, or embed a YouTube video. */
function mediaBox(it) {
  const m = isObj(it.media) ? it.media : null;
  if (!m && !S.mediaOpen.has(it.id)) return null;
  const sel = el("select", { class: "sve-media-kind" },
    MEDIA_KINDS.map(k => el("option", { value: k, selected: (m ? m.kind : "none") === k }, p("sve.media." + k))));
  sel.addEventListener("change", () => setMediaKind(it, sel.value));
  const box = el("div", { class: "sve-media" }, labelled(t("sve.media.head"), sel));
  if (m && ["image", "audio", "video"].includes(m.kind)) box.append(...urlFields(m, m.kind));
  if (m && m.kind === "tone") box.append(...toneFields(it, m));
  return box;
}

function setMediaKind(it, kind) {
  const old = isObj(it.media) ? it.media : null;
  if (kind === "none") {
    delete it.media;
    S.mediaOpen.delete(it.id);
    changed();
    refreshCard(it.id, ".sve-addmedia");
    return;
  }
  it.media = kind === "tone" ? { kind, tones: [{ ...NEW_TONE }], gap: 400 } : { kind, src: old && old.src ? old.src : "" };
  S.mediaOpen.add(it.id);
  changed();
  refreshCard(it.id, ".sve-media-kind");
}

/** An address (image, audio file or YouTube video) and a small look at what it points to.
 *  `target` is the question's media, or the image or video item itself. */
function urlFields(target, kind) {
  const url = el("input", {
    type: "url", class: "sve-url", value: str(target.src), maxlength: 500, spellcheck: "false", autocomplete: "off",
    placeholder: kind === "video" ? "https://www.youtube.com/watch?v=…" : "https://…", dataset: { fix: "bad_media" },
  });
  const look = el("div", { class: "sve-look" });
  url.addEventListener("input", () => { target.src = url.value.trim(); changed(); if (kind === "video") fillLook(look, target, kind); });
  url.addEventListener("change", () => fillLook(look, target, kind));
  fillLook(look, target, kind);
  const out = [el("label", { class: "field" }, el("span", {}, t("sve.media.url." + kind)), url), el("p", { class: "hint" }, t("sve.media.note." + kind))];
  if (kind === "image") {
    const alt = el("input", { type: "text", value: str(target.alt), maxlength: LIMITS.label });
    alt.addEventListener("input", () => { if (alt.value.trim()) target.alt = alt.value; else delete target.alt; changed(); });
    out.push(el("label", { class: "field" }, el("span", {}, t("sve.media.alt")), alt));
  }
  out.push(look);
  return out;
}

function fillLook(box, target, kind) {
  const src = str(target.src), https = /^https:\/\/\S+$/i.test(src);
  box.replaceChildren();
  if (kind === "video" && src) {
    const id = youtubeId(src);
    box.append(el("p", { class: "hint " + (id ? "ok-text" : "err-text") }, id ? t("sve.media.videoOk", { id }) : t("sve.media.videoBad")));
  } else if (kind === "image" && https) {
    box.append(el("img", {
      src, alt: "", loading: "lazy", referrerpolicy: "no-referrer",
      onerror: () => box.replaceChildren(el("p", { class: "hint err-text" }, t("sve.media.loadFail"))),
    }));
  } else if (kind === "audio" && https) {
    box.append(el("audio", { src, controls: true, preload: "none" }));
  }
}

function toneFields(it, m) {
  const n = m.tones.length;
  const rows = m.tones.map((x, i) => {
    const f = el("input", { type: "number", class: "sve-num", min: 20, max: 20000, step: "any", inputmode: "decimal", value: x.f != null ? x.f : "", "aria-label": p("sve.tone.fFor", { n: i + 1 }), dataset: { fix: "bad_media" } });
    f.addEventListener("input", () => { const s = f.value.trim(); x.f = s === "" ? null : Number(s); changed(); });
    const label = el("input", { type: "text", class: "sve-tlabel", maxlength: 20, value: Array.isArray(m.labels) ? str(m.labels[i]) : "", placeholder: p("sve.tone.labelPh", { x: String.fromCharCode(65 + i) }), "aria-label": p("sve.tone.labelFor", { n: i + 1 }) });
    label.addEventListener("input", () => setToneLabel(m, i, label.value));
    return el("tr", {},
      el("th", { scope: "row", class: "num" }, String(i + 1)),
      el("td", {}, f),
      el("td", {}, intInput(x, "ms", 20, 5000, 500, p("sve.tone.msFor", { n: i + 1 }), 10, "numeric")),
      el("td", {}, intInput(x, "db", -60, 0, -20, p("sve.tone.dbFor", { n: i + 1 }), 1)),
      el("td", {}, label),
      el("td", {}, iconBtn("x", p("sve.tone.remove", { n: i + 1 }), () => removeTone(it, m, i), { disabled: n <= 1, cls: "rm" })));
  });
  const table = el("table", { class: "sve-tones" },
    el("thead", {}, el("tr", {},
      el("th", { scope: "col" }, "#"), el("th", { scope: "col" }, t("sve.tone.f")), el("th", { scope: "col" }, t("sve.tone.ms")),
      el("th", { scope: "col" }, t("sve.tone.db")), el("th", { scope: "col" }, t("sve.tone.label")),
      el("th", { scope: "col" }, el("span", { class: "sr-only" }, t("sve.act.delete"))))),
    el("tbody", {}, rows));
  const add = el("button", {
    type: "button", class: "btn quiet", disabled: n >= LIMITS.tones,
    onclick: () => {
      m.tones.push({ ...m.tones[n - 1] });
      if (Array.isArray(m.labels)) m.labels.push("");
      changed();
      refreshCard(it.id, `.sve-tones tbody tr:nth-child(${n + 1}) input`);
    },
  }, t("sve.tone.add"));
  const play = el("button", { type: "button", class: "btn sve-play", onclick: e => playTones(m, e.currentTarget) }, t("sv.media.play"));
  return [
    el("div", { class: "tablewrap" }, table),
    el("div", { class: "row" }, add, labelled(t("sve.tone.gap"), intInput(m, "gap", 0, 3000, 400, "", 10, "numeric")), play),
    el("p", { class: "hint" }, t("sve.tone.note")),
    el("p", { class: "hint" }, t("sv.media.volume")),
  ];
}

/** A whole number: kept as typed, then brought into range when the box is left (as the server would). */
function intInput(obj, key, lo, hi, dflt, label, step = 1, mode = null) {
  const inp = el("input", { type: "number", class: "sve-num", min: lo, max: hi, step, inputmode: mode, value: obj[key] != null ? obj[key] : dflt, "aria-label": label || null });
  inp.addEventListener("input", () => {
    const s = inp.value.trim(), n = Number(s);
    if (s !== "" && Number.isFinite(n)) { obj[key] = n; changed(); }
  });
  inp.addEventListener("change", () => { obj[key] = clampInt(inp.value, lo, hi, dflt); inp.value = obj[key]; changed(); });
  return inp;
}

function setToneLabel(m, i, value) {
  const labels = Array.isArray(m.labels) ? m.labels : [];
  while (labels.length < m.tones.length) labels.push("");
  labels[i] = value;
  if (labels.some(s => str(s).trim())) m.labels = labels.slice(0, m.tones.length);
  else delete m.labels;
  changed();
}

function removeTone(it, m, i) {
  if (m.tones.length <= 1) return;
  m.tones.splice(i, 1);
  if (Array.isArray(m.labels)) {
    m.labels.splice(i, 1);
    if (!m.labels.some(s => str(s).trim())) delete m.labels;
  }
  changed();
  refreshCard(it.id, `.sve-tones tbody tr:nth-child(${Math.min(i + 1, m.tones.length)}) input`);
}

// Listening to synthesized tones while writing, made the same way as on the student page (survey/media.js):
// one buffer of sine tones, each at its level in dB re the device's full scale, with 10 ms raised-cosine ramps.
let audio = null;                                         // { ctx, src, gain, btn }
const RAMP_S = 0.01;
function stopTones() {
  if (!audio) return;
  if (audio.src) {
    try {
      audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.008);   // a quick fade instead of a click
      audio.src.stop(audio.ctx.currentTime + 0.06);
    } catch { /* already stopped */ }
  }
  if (audio.btn) audio.btn.textContent = t("sv.media.play");
  audio.src = audio.gain = audio.btn = null;
}
function playTones(m, btn) {
  const again = !!audio && audio.btn === btn;
  stopTones();
  if (again) return;                                      // the button was "Stop"
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audio = audio || { ctx: new AC(), src: null, gain: null, btn: null };
  const c = audio.ctx, fs = c.sampleRate, nr = Math.max(1, Math.round(RAMP_S * fs));
  if (c.state === "suspended") c.resume();
  const tones = m.tones.map(x => ({
    f: Number(x.f), amp: 10 ** (clampInt(x.db, -60, 0, -20) / 20),
    n: Math.max(2 * nr, Math.round((clampInt(x.ms, 20, 5000, 500) / 1000) * fs)),
  })).filter(x => x.f >= 20 && x.f <= 20000);
  if (!tones.length) return;
  const gap = Math.round((clampInt(m.gap, 0, 3000, 400) / 1000) * fs);
  const buf = c.createBuffer(1, tones.reduce((a, x) => a + x.n, 0) + gap * (tones.length - 1), fs);
  const d = buf.getChannelData(0);
  let at = 0;
  for (const x of tones) {
    const w = (2 * Math.PI * x.f) / fs;
    for (let i = 0; i < x.n; i++) {
      const g = i < nr ? 0.5 - 0.5 * Math.cos((Math.PI * i) / nr) : i > x.n - nr ? 0.5 - 0.5 * Math.cos((Math.PI * (x.n - i)) / nr) : 1;
      d[at + i] = x.amp * g * Math.sin(w * i);
    }
    at += x.n + gap;
  }
  const src = c.createBufferSource(), gain = c.createGain();
  src.buffer = buf;
  src.connect(gain).connect(c.destination);
  src.onended = () => { if (audio.src === src) stopTones(); };
  src.start(c.currentTime + 0.06);
  Object.assign(audio, { src, gain, btn });
  btn.textContent = t("sv.media.stop");
}

// ---- quiz answers

const ensureKey = it => (it.key = isObj(it.key) ? it.key : { points: 1 });
function hasAnswer(it) {
  const a = isObj(it.key) ? it.key.answer : undefined;
  if (it.type === "short") return Array.isArray(a) && a.some(s => str(s).trim());
  if (Array.isArray(a)) return a.length > 0;
  if (isObj(a)) return Object.keys(a).length > 0;
  return typeof a === "string" && a !== "";
}
function updateKeyNote(it) {
  const n = cardOf(it.id) && cardOf(it.id).querySelector(".sve-keynote");
  if (n) n.hidden = hasAnswer(it);
}

function keyBox(it) {
  if (!GRADABLE.includes(it.type)) return el("p", { class: "hint sve-keyoff" }, t("sve.key.notGraded"));
  const k = isObj(it.key) ? it.key : {};
  const pts = el("input", { type: "number", class: "sve-num", min: 0, max: 100, step: 1, inputmode: "numeric", value: k.points != null ? k.points : 1 });
  pts.addEventListener("input", () => {
    const s = pts.value.trim(), n = Number(s), key = ensureKey(it);
    if (s === "" || !Number.isFinite(n)) delete key.points;
    else key.points = n;
    changed();
  });
  pts.addEventListener("change", () => { const key = ensureKey(it); key.points = clampInt(key.points, 0, 100, 1); pts.value = key.points; changed(); });
  const explain = el("textarea", { class: "sve-explain", rows: 2, maxlength: LIMITS.explain, placeholder: p("sve.key.explainPh"), "aria-label": p("sve.key.explain") });
  explain.value = str(k.explain);
  explain.addEventListener("input", () => {
    const key = ensureKey(it);
    if (explain.value.trim()) key.explain = explain.value;
    else delete key.explain;
    changed();
  });
  return el("div", { class: "sve-keybox" },
    el("p", { class: "sve-sub" }, t("sve.key.head")),
    labelled(t("sve.key.points"), pts, t("sve.key.pointsUnit")),
    CHOICE_TYPES.includes(it.type) ? el("p", { class: "hint" }, t(it.type === "checkbox" ? "sve.key.howCheckbox" : "sve.key.howChoice")) : null,
    it.type === "short" ? acceptedList(it) : null,
    GRID_TYPES.includes(it.type) ? gridKey(it) : null,
    el("p", { class: "sve-soft sve-keynote", hidden: hasAnswer(it) }, t("sve.key.none")),
    explain);
}

/** "Right" beside each option: one for radio buttons and dropdowns, any number for checkboxes. */
function keyToggle(it, o, i) {
  const multi = it.type === "checkbox";
  const isOn = id => { const a = isObj(it.key) ? it.key.answer : null; return multi ? Array.isArray(a) && a.includes(id) : a === id; };
  const b = el("button", { type: "button", class: "sve-key", "aria-pressed": String(isOn(o.id)), "aria-label": p("sve.key.mark", { n: i + 1 }), dataset: { opt: o.id } }, t("sve.key.right"));
  b.addEventListener("click", () => {
    const k = ensureKey(it);
    if (multi) {
      const set = new Set(Array.isArray(k.answer) ? k.answer : []);
      if (set.has(o.id)) set.delete(o.id);
      else set.add(o.id);
      if (set.size) k.answer = it.options.map(x => x.id).filter(id => set.has(id));
      else delete k.answer;
    } else if (k.answer === o.id) delete k.answer;
    else k.answer = o.id;
    changed();
    for (const x of $$(".sve-key", cardOf(it.id))) x.setAttribute("aria-pressed", String(isOn(x.dataset.opt)));
    updateKeyNote(it);
  });
  return b;
}

/** Short answers: the answers that count as right. */
function acceptedList(it) {
  const a = isObj(it.key) && Array.isArray(it.key.answer) ? it.key.answer : [];
  const shown = a.length ? a : [""];
  const ol = el("ol", { class: "sve-opts sve-accepted", "aria-label": p("sve.key.accepted") });
  shown.forEach((s, i) => {
    const inp = el("input", { type: "text", class: "sve-opt-label", maxlength: LIMITS.short, value: str(s), "aria-label": p("sve.key.acceptedN", { n: i + 1 }) });
    inp.addEventListener("input", () => {
      const key = ensureKey(it);
      if (!Array.isArray(key.answer)) key.answer = shown.slice();
      key.answer[i] = inp.value;
      changed();
      updateKeyNote(it);
    });
    inp.addEventListener("keydown", e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") { e.preventDefault(); addAccepted(it, i); }
    });
    ol.append(el("li", { class: "sve-opt" }, inp,
      iconBtn("x", p("sve.key.removeAccepted", { n: i + 1 }), () => removeAccepted(it, i), { disabled: shown.length <= 1, cls: "rm" })));
  });
  return el("div", { class: "sve-acceptedbox" },
    el("p", { class: "sve-sub2", "aria-hidden": "true" }, t("sve.key.accepted")),
    ol,
    el("div", { class: "row" }, el("button", { type: "button", class: "btn quiet", disabled: shown.length >= LIMITS.accepted, onclick: () => addAccepted(it, shown.length - 1) }, t("sve.key.addAccepted"))),
    el("p", { class: "hint" }, t("sve.key.acceptedNote")));
}
function addAccepted(it, after) {
  const key = ensureKey(it);
  const arr = Array.isArray(key.answer) ? key.answer : [""];
  if (arr.length >= LIMITS.accepted) return;
  arr.splice(after + 1, 0, "");
  key.answer = arr;
  changed();
  refreshCard(it.id, `.sve-accepted li:nth-child(${after + 2}) input`);
}
function removeAccepted(it, i) {
  const key = ensureKey(it);
  const arr = Array.isArray(key.answer) ? key.answer : [];
  arr.splice(i, 1);
  if (arr.length) key.answer = arr;
  else delete key.answer;
  changed();
  refreshCard(it.id, `.sve-accepted li:nth-child(${Math.max(1, Math.min(i + 1, arr.length))}) input`);
}

/** Grids: the right column (or columns) of each row, as a small table of the grid. */
function gridKey(it) {
  const multi = it.type === "checkgrid";
  const a = isObj(it.key) && isObj(it.key.answer) ? it.key.answer : {};
  const name = (o, w, i) => o.label.trim() || p(`sve.${w}.n`, { n: i + 1 });
  const table = el("table", { class: "sve-gridkey" },
    el("thead", {}, el("tr", {}, el("td", {}), it.cols.map((c, j) => el("th", { scope: "col", class: "ugc" }, name(c, "col", j))))),
    el("tbody", {}, it.rows.map((r, i) => el("tr", {},
      el("th", { scope: "row", class: "ugc" }, name(r, "row", i)),
      it.cols.map((c, j) => {
        const on = multi ? Array.isArray(a[r.id]) && a[r.id].includes(c.id) : a[r.id] === c.id;
        const box = el("input", { type: "checkbox", checked: on, "aria-label": p("sve.key.cell", { row: name(r, "row", i), col: name(c, "col", j) }) });
        box.addEventListener("change", () => setGridKey(it, r.id, c.id, box.checked));
        return el("td", {}, box);
      })))));
  return el("div", { class: "sve-gridkeybox", dataset: { gridkey: "1" } },
    el("p", { class: "sve-sub2" }, t(multi ? "sve.key.gridMulti" : "sve.key.grid")),
    el("div", { class: "tablewrap" }, table));
}
function setGridKey(it, rid, cid, on) {
  const key = ensureKey(it);
  const a = isObj(key.answer) ? key.answer : (key.answer = {});
  if (it.type === "checkgrid") {
    const set = new Set(Array.isArray(a[rid]) ? a[rid] : []);
    if (on) set.add(cid);
    else set.delete(cid);
    if (set.size) a[rid] = it.cols.map(c => c.id).filter(id => set.has(id));
    else delete a[rid];
  } else if (on) a[rid] = cid;                            // one column per row: the others in the row go off
  else if (a[rid] === cid) delete a[rid];
  if (!Object.keys(a).length) delete key.answer;
  changed();
  refreshGridKey(it);
  updateKeyNote(it);
}
/** Draw the answer table again (labels or answers changed), keeping the focus on the same cell. */
function refreshGridKey(it) {
  const card = cardOf(it.id), old = card && card.querySelector("[data-gridkey]");
  if (!old) return;
  const act = document.activeElement, td = old.contains(act) && act.closest("td");
  const pos = td ? [td.parentElement.rowIndex, td.cellIndex] : null;
  const box = gridKey(it);
  old.replaceWith(box);
  if (pos) {
    const cell = box.querySelector("table").rows[pos[0]].cells[pos[1]];
    const inp = cell && cell.querySelector("input");
    if (inp) inp.focus();
  }
}

// ---------------------------------------------------------------- changing items

function addItem(type) {
  closeMenu();
  if (S.form.items.length >= LIMITS.items) { toast(t("sve.list.full", { n: LIMITS.items })); return; }
  const it = blankItem(type, itemIds(), lang());
  if (isQ(it) && S.bulk) it.vis = S.bulk;
  const i = idx(S.cur);
  S.form.items.splice(i >= 0 ? i + 1 : S.form.items.length, 0, it);
  S.cur = it.id;
  changed();
  renderStructure();
  const card = cardOf(it.id);
  card.scrollIntoView({ block: "center", behavior: motion() });
  const first = card.querySelector(type === "image" || type === "video" ? ".sve-url" : ".sve-title");
  if (first) first.focus({ preventScroll: true });
  say(t("sve.added", { what: plain(itemName(it)) }));
}

function removeItem(id) {
  const i = idx(id);
  if (i < 0) return;
  const it = S.form.items[i], name = plain(itemName(it)), snap = snapshot();
  S.form.items.splice(i, 1);
  if (it.type === "section") pruneJumps();
  for (const set of [S.folded, S.descOpen, S.mediaOpen]) set.delete(id);
  if (S.cur === id) S.cur = "";
  changed();
  renderStructure();
  // The next card's first control (not a text box, so Ctrl/⌘+Z undoes the deletion straight away).
  const next = S.form.items[i] || S.form.items[i - 1];
  if (next) focusCard(next.id, ".sve-sum, .sve-type");
  else $("#addQ").focus();
  offerUndo(snap, t("sve.deleted", { what: name }), id);
}

/** A copy right below, with new ids for the item and its options, rows and columns. */
function duplicateItem(id) {
  const i = idx(id);
  if (i < 0) return;
  if (S.form.items.length >= LIMITS.items) { toast(t("sve.list.full", { n: LIMITS.items })); return; }
  const it = clone(S.form.items[i]);
  it.id = newId(itemIds());
  const renew = list => {
    const map = new Map(), seen = new Set();
    for (const o of list || []) { const nid = newId(seen, 3); seen.add(nid); map.set(o.id, nid); o.id = nid; }
    return x => map.get(x) || x;
  };
  const opt = renew(it.options), row = renew(it.rows), col = renew(it.cols);
  if (isObj(it.goto)) it.goto = Object.fromEntries(Object.entries(it.goto).map(([k, v]) => [k === "~" ? k : opt(k), v]));
  const a = isObj(it.key) ? it.key.answer : null;
  if (a != null) {
    if (it.type === "radio" || it.type === "dropdown") it.key.answer = opt(a);
    else if (it.type === "checkbox" && Array.isArray(a)) it.key.answer = a.map(opt);
    else if (it.type === "grid" && isObj(a)) it.key.answer = Object.fromEntries(Object.entries(a).map(([r, c]) => [row(r), col(c)]));
    else if (it.type === "checkgrid" && isObj(a)) it.key.answer = Object.fromEntries(Object.entries(a).map(([r, cs]) => [row(r), Array.isArray(cs) ? cs.map(col) : cs]));
  }
  if (S.descOpen.has(id)) S.descOpen.add(it.id);
  if (S.mediaOpen.has(id)) S.mediaOpen.add(it.id);
  S.form.items.splice(i + 1, 0, it);
  S.cur = it.id;
  changed();
  renderStructure();
  const card = cardOf(it.id);
  card.scrollIntoView({ block: "nearest", behavior: motion() });
  focusCard(it.id);
  say(t("sve.copied", { what: plain(itemName(it)) }));
}

function moveItem(id, d) {
  const items = S.form.items, i = idx(id), j = i + d;
  if (i < 0 || j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  changed();
  renderStructure();
  // Keep the focus on the same arrow, so it can be pressed again (the other one at either end).
  const edge = d < 0 ? j === 0 : j === items.length - 1;
  focusCard(id, (d < 0) !== edge ? ".sve-acts .mv-up" : ".sve-acts .mv-down");
  say(t("sve.moved", { n: j + 1, total: items.length }));
}

function toggleFold(id, focusSel) {
  if (S.folded.has(id)) S.folded.delete(id);
  else S.folded.add(id);
  refreshCard(id, focusSel);
  renderListTools();
}
function foldAll(fold) {
  S.folded = new Set(fold ? S.form.items.map(it => it.id) : []);
  renderList();
  $(fold ? "#openAll" : "#foldAll").focus();
}

/** Jumps may only lead to sections that exist; without sections there is nothing to jump to. */
function pruneJumps() {
  const secs = new Set(sectionItems().map(s => s.id));
  if (!secs.size) {
    delete S.form.next;
    for (const it of S.form.items) delete it.goto;
    return;
  }
  const ok = v => v === "submit" || v === "next" || secs.has(v);
  if (S.form.next && !ok(S.form.next)) delete S.form.next;
  for (const it of S.form.items) {
    if (it.type === "section" && it.next && !ok(it.next)) delete it.next;
    if (isObj(it.goto)) for (const k of Object.keys(it.goto)) if (!ok(it.goto[k])) delete it.goto[k];
  }
}

/**
 * Another type for an item, keeping what still fits (as Google Forms does): the title and description,
 * the choices between choice types (grid columns count as the choices), "required" and visibility,
 * the picture or sound, the checks of text answers, jumps and quiz answers where they mean the same.
 */
function changeType(id, type) {
  const i = idx(id), old = S.form.items[i];
  if (!old || old.type === type) return;
  const snap = snapshot();
  const it = blankItem(type, itemIds(), lang());
  it.id = old.id;
  it.title = old.title;
  if (str(old.desc)) it.desc = old.desc;
  const one = x => x === "radio" || x === "dropdown";
  if (isQ(it)) {
    if (isQ(old)) {
      it.required = !!old.required;
      // A visibility the teacher chose stays; the default one follows the new type.
      it.vis = old.vis === defaultVis(old.type) && !S.bulk ? defaultVis(type) : old.vis;
      if (isObj(old.media)) it.media = old.media;
    } else {
      if (S.bulk) it.vis = S.bulk;
      if ((old.type === "image" || old.type === "video") && str(old.src)) {
        it.media = old.type === "image" && old.alt ? { kind: "image", src: old.src, alt: old.alt } : { kind: old.type, src: old.src };
      }
    }
    const choices = old.options || old.cols;
    if (CHOICE_TYPES.includes(type) && choices) it.options = clone(choices.slice(0, LIMITS.options));
    if (GRID_TYPES.includes(type)) {
      if (old.rows) { it.rows = clone(old.rows); it.cols = clone(old.cols); }
      else if (old.options) it.cols = clone(old.options.slice(0, LIMITS.cols));
    }
    if ((type === "radio" || type === "checkbox") && old.other) it.other = true;
    if (old.shuffle && (CHOICE_TYPES.includes(type) || GRID_TYPES.includes(type))) it.shuffle = true;
    if (type === "grid" && old.perCol) it.perCol = true;
    if (TEXT_TYPES.includes(old.type) && TEXT_TYPES.includes(type) && isObj(old.valid) && VALID_KINDS[type].includes(old.valid.kind)) it.valid = old.valid;
    if (one(old.type) && one(type) && isObj(old.goto)) {
      it.goto = old.goto;
      if (!it.other) delete it.goto["~"];
    }
    if (type === "scale" && old.type === "rating") it.hi = old.hi;
    if (type === "rating" && old.type === "scale") it.hi = Math.max(3, old.hi);
    if (isObj(old.key) && GRADABLE.includes(type)) it.key = carryKey(old, type);
  } else if (type === "image" || type === "video") {
    const m = isObj(old.media) ? old.media : null;
    it.src = m && m.kind === type ? str(m.src) : "";
    if (type === "image" && m && m.kind === "image" && m.alt) it.alt = m.alt;
  }
  S.form.items[i] = it;
  if (old.type === "section") pruneJumps();
  S.mediaOpen.delete(id);
  changed();
  if (old.type === "section" || type === "section") renderStructure();
  else { refreshCard(id); renderBulk(); }
  focusCard(id, ".sve-type");
  offerUndo(snap, t("sve.typeChanged", { type: p("sv.type." + type) }), id);
}

/** Points and the explanation always carry over; the answer only where it has the same meaning. */
function carryKey(old, type) {
  const k = { points: old.key.points != null ? old.key.points : 1 };
  if (old.key.explain) k.explain = old.key.explain;
  const a = old.key.answer;
  const one = x => x === "radio" || x === "dropdown";
  if (one(old.type) && one(type) && typeof a === "string") k.answer = a;
  else if (one(old.type) && type === "checkbox" && typeof a === "string") k.answer = [a];
  else if (old.type === "checkbox" && one(type) && Array.isArray(a) && a.length === 1) k.answer = a[0];
  else if (old.type === "grid" && type === "checkgrid" && isObj(a)) k.answer = Object.fromEntries(Object.entries(a).map(([r, c]) => [r, [c]]));
  else if (old.type === "checkgrid" && type === "grid" && isObj(a)) {
    const m = Object.fromEntries(Object.entries(a).filter(([, cs]) => Array.isArray(cs) && cs.length === 1).map(([r, cs]) => [r, cs[0]]));
    if (Object.keys(m).length) k.answer = m;
  }
  return k;
}

/** Results for all questions at once (new questions get the same). */
function applyBulk(v) {
  const qs = S.form.items.filter(isQ), snap = snapshot();
  S.bulk = v;
  for (const q of qs) q.vis = v;
  changed();
  renderBulk();
  renderList();
  const vis = p("sv.vis." + v);
  if (qs.length) offerUndo(snap, t("sve.bulk.done", { n: qs.length, vis }));
  else say(t("sve.bulk.later", { vis }));
}

// ---------------------------------------------------------------- adding items

function fillMenu() {
  $("#typeMenu").replaceChildren(...TYPES.map(type => el("button", { type: "button", class: "sve-menu-item", onclick: () => addItem(type) }, t("sv.type." + type))));
}
function openMenu() {
  fillMenu();
  $("#typeMenu").hidden = false;
  $("#addQ").setAttribute("aria-expanded", "true");
  $("#typeMenu button").focus();
}
function closeMenu(refocus = false) {
  if ($("#typeMenu").hidden) return;
  $("#typeMenu").hidden = true;
  $("#addQ").setAttribute("aria-expanded", "false");
  if (refocus) $("#addQ").focus();
}

// ---------------------------------------------------------------- start points: new, example, saved, JSON, copy

/** Put another form in place of the draft; ask first when the draft has changes that are not saved. */
function replaceDraft(open) {
  if (!isDirty()) { open(); return; }
  S.pending = open;
  S.askFrom = document.activeElement;
  renderAsk();
  $("#askBox").scrollIntoView({ block: "nearest", behavior: motion() });
  $("#askSave").focus({ preventScroll: true });
}
function renderAsk() { $("#askBox").hidden = !S.pending; }
function answerAsk(how) {
  const open = S.pending;
  if (how === "save" && !saveToList()) return;           // the list is full: the message says so, the question stays
  S.pending = null;
  renderAsk();
  if (how === "cancel") {
    if (S.askFrom && S.askFrom.isConnected) S.askFrom.focus();
    return;
  }
  if (open) open();
}

/** The new form takes the draft's place; the old draft can still be brought back with the undo bar. */
function setDraft(form, { savedId = "", msg = "" } = {}) {
  const snap = snapshot();
  Object.assign(S, { form, savedId, base: JSON.stringify(form), bulk: "", cur: "", problem: null });
  for (const set of [S.folded, S.descOpen, S.mediaOpen]) set.clear();
  toolMsg("");
  persist();
  renderAll();
  $("#fTitle").focus();
  if (msg) offerUndo(snap, msg);
}

function toolMsg(text, kind = "") {
  const m = $("#toolMsg");
  m.textContent = text;
  m.className = "hint" + (kind === "err" ? " err-text" : "");
  m.hidden = !text;
}

const startNew = () => replaceDraft(() => setDraft(blankForm(), { msg: t("sve.newDone") }));
const startSample = () => replaceDraft(() => setDraft(normalize(sampleForm(lang())).form, { msg: t("sve.sampleDone") }));

// ---- saved copies

function savedList() {
  const a = store.get(SAVED, []);
  return Array.isArray(a) ? a.filter(e => isObj(e) && typeof e.id === "string" && isObj(e.form)) : [];
}
const savedEntry = id => (id ? savedList().find(e => e.id === id) || null : null);
const renderSavedBtn = () => { $("#savedBtn").textContent = t("sve.savedBtn", { n: savedList().length }); };

/** Save the draft as a named copy (over the copy it belongs to, unless asNew). False when the list is full. */
function saveToList({ asNew = false } = {}) {
  const list = savedList();
  let e = asNew ? null : list.find(x => x.id === S.savedId) || null;
  const over = !!e;
  if (e) {
    e.form = clone(S.form);
    e.saved_at = Date.now();
  } else {
    if (list.length >= SAVED_MAX) {
      toolMsg(t("sve.saved.full", { max: SAVED_MAX }), "err");
      if ($("#savedBox").hidden) toggleSaved(true);
      return false;
    }
    e = { id: newId(new Set(list.map(x => x.id)), 6), title: cleanName(S.form.title) || p("sve.untitled"), saved_at: Date.now(), form: clone(S.form) };
    list.unshift(e);
  }
  store.set(SAVED, list);
  S.savedId = e.id;
  S.base = JSON.stringify(S.form);
  persist();
  renderSavedBtn();
  if (!$("#savedBox").hidden) renderSaved();
  toolMsg("");
  toast(t(over ? "sve.saved.overwritten" : "sve.saved.done", { title: e.title }));
  return true;
}

function toggleSaved(open = $("#savedBox").hidden) {
  $("#savedBox").hidden = !open;
  $("#savedBtn").setAttribute("aria-expanded", String(open));
  S.renaming = S.deleting = "";
  if (open) renderSaved();
}

function renderSaved() {
  const list = savedList(), linked = list.some(e => e.id === S.savedId);
  $("#saveBtn").textContent = t(linked ? "sve.saved.overwrite" : "sve.saved.save");
  $("#saveAsBtn").hidden = !linked;
  $("#savedNote").textContent = t("sve.saved.note", { n: list.length, max: SAVED_MAX });
  $("#savedEmpty").hidden = list.length > 0;
  $("#savedList").replaceChildren(...list.map(savedRow));
}

const savedRowEl = id => $$("#savedList li").find(li => li.dataset.id === id) || null;
function focusSaved(id, sel) {
  const li = savedRowEl(id), n = li && li.querySelector(sel);
  if (n) n.focus();
}

function savedRow(e) {
  const li = el("li", { dataset: { id: e.id } });
  if (S.renaming === e.id) {
    const inp = el("input", { type: "text", value: e.title, maxlength: 80, "aria-label": p("sve.saved.renameLabel") });
    const done = () => renameSaved(e.id, inp.value);
    const stop = () => { S.renaming = ""; renderSaved(); focusSaved(e.id, ".sve-ren"); };
    inp.addEventListener("keydown", ev => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === "Enter") { ev.preventDefault(); done(); }
      else if (ev.key === "Escape") { ev.preventDefault(); stop(); }
    });
    li.append(inp, el("div", { class: "row" },
      el("button", { type: "button", class: "btn tint", onclick: done }, t("sve.saved.renameOk")),
      el("button", { type: "button", class: "btn", onclick: stop }, t("share.cancel"))));
    return li;
  }
  if (S.deleting === e.id) {
    li.append(el("div", { class: "confirm" },
      el("span", {}, t("sve.saved.askDelete", { title: e.title })),
      el("button", { type: "button", class: "btn danger solid", onclick: () => deleteSaved(e.id) }, t("sve.saved.delete")),
      el("button", { type: "button", class: "btn sve-cancel", onclick: () => { S.deleting = ""; renderSaved(); focusSaved(e.id, ".sve-del"); } }, t("share.cancel"))));
    return li;
  }
  const n = Array.isArray(e.form.items) ? e.form.items.filter(x => isObj(x) && TYPES.includes(x.type)).length : 0;
  li.append(
    el("div", { class: "grow" },
      el("span", { class: "what ugc" }, e.title || t("sve.untitled")),
      el("span", { class: "when" }, t("sve.saved.meta", { date: when(e.saved_at), n }),
        e.id === S.savedId ? el("span", { class: "sv-tag info" }, t("sve.saved.current")) : null)),
    el("div", { class: "row" },
      el("button", { type: "button", class: "btn tint sve-open", onclick: () => openSaved(e.id) }, t("sve.saved.open")),
      el("button", {
        type: "button", class: "btn sve-ren",
        onclick: () => {
          S.renaming = e.id;
          S.deleting = "";
          renderSaved();
          const inp = savedRowEl(e.id).querySelector("input");
          inp.focus();
          inp.select();
        },
      }, t("sve.saved.rename")),
      el("button", {
        type: "button", class: "btn danger sve-del",
        onclick: () => { S.deleting = e.id; S.renaming = ""; renderSaved(); focusSaved(e.id, ".sve-cancel"); },
      }, t("sve.saved.delete"))));
  return li;
}

function openSaved(id) {
  const e = savedEntry(id);
  if (!e) return;
  replaceDraft(() => {
    toggleSaved(false);
    setDraft(normalize(e.form).form, { savedId: e.id, msg: t("sve.saved.opened", { title: e.title }) });
  });
}

function renameSaved(id, name) {
  const list = savedList(), e = list.find(x => x.id === id), title = cleanName(name);
  if (e && title) { e.title = title; store.set(SAVED, list); }
  S.renaming = "";
  renderSaved();
  renderDraftState();
  focusSaved(id, ".sve-ren");
}

function deleteSaved(id) {
  store.set(SAVED, savedList().filter(x => x.id !== id));
  if (S.savedId === id) {
    // The draft stays, but its saved copy is gone: replacing it now would lose the work, so ask then.
    S.savedId = "";
    S.base = "";
    persist();
  }
  S.deleting = "";
  renderSaved();
  renderSavedBtn();
  renderDraftState();
  toast(t("sve.saved.deleted"));
  ($("#savedList .sve-open") || $("#saveBtn")).focus();
}

// ---- JSON files

const stamp = () => {
  const d = new Date(), z = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
};
const fileStem = title => plain(String(title || "")).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").trim()
  .replace(/\s+/g, "_").replace(/^[_.]+|[_.]+$/g, "").slice(0, 40) || "survey";

function exportJson() {
  saveBlob(new Blob([JSON.stringify(S.form, null, 2) + "\n"], { type: "application/json" }), `${fileStem(S.form.title)}_${stamp()}.json`);
  toast(DEMO ? t("demo.saveNote") : t("sve.json.saved"));
}

async function importJson(file) {
  if (!file) return;
  toolMsg("");
  if (file.size > FILE_MAX) { toolMsg(t("sve.json.big"), "err"); return; }
  let data;
  try { data = JSON.parse(await file.text()); } catch { toolMsg(t("sve.json.bad"), "err"); return; }
  // A form, or anything that holds one (a saved copy, the draft record).
  const raw = !isObj(data) ? null : Array.isArray(data.items) ? data : isObj(data.form) && Array.isArray(data.form.items) ? data.form : null;
  if (!raw) { toolMsg(t("sve.json.notForm"), "err"); return; }
  const { form, dropped } = normalize(raw);
  replaceDraft(() => {
    setDraft(form, { msg: t("sve.json.loaded") });
    if (dropped) toolMsg(t("sve.json.dropped", { n: dropped }), "err");
  });
}

// ---- a copy of a survey that this browser handed out (#from=<code>)

async function copyFromSession(raw) {
  const sid = normalizeCode(raw);
  if (!SID_RE.test(sid)) return;
  const mine = findSession(sid);
  if (!mine) { toolMsg(t("sve.from.notMine", { code: sid }), "err"); return; }
  toolMsg(t("sve.from.loading"));
  let r;
  try {
    r = await api.results(sid, mine.key, 0);
  } catch (e) {
    toolMsg(e.code === "bad_key" || e.code === "not_found" ? t("sve.from.gone") : errorText(e), "err");
    return;
  }
  if (!r || !isObj(r.form)) { toolMsg(t("sve.from.noForm"), "err"); return; }
  toolMsg("");
  replaceDraft(() => setDraft(normalize(r.form).form, { msg: t("sve.from.done") }));
}

function readHash() {
  const from = param("from");
  if (from == null) return;
  // Once only: a reload must not copy it again.
  const u = new URL(location.href);
  u.searchParams.delete("from");
  history.replaceState(null, "", u.pathname + u.search);
  copyFromSession(from);
}

// ---------------------------------------------------------------- preview and handing out

/** The student page shows pc.survey.preview with ?preview=1. Only a form that passes the checks goes there. */
function writePreview() {
  try { store.set(PREVIEW, cleanForm(S.form)); return true; } catch { return false; }
}
function onPreview(e) {
  runCheck();
  if (S.problem || !writePreview()) {
    e.preventDefault();
    toast(t("sve.previewFix"));
    goToProblem();
    return;
  }
  S.previewed = true;                                     // from now on, every autosave updates the preview too
}

function errorText(e) {
  return {
    network: t("err.network"), timeout: t("err.network"), server: t("err.server"),
    too_fast: t("err.tooFast"), full: t("err.full"), no_server: t("sve.noServer"), too_large: t("sv.formErr.too_large"),
  }[e.code] || t("err.other", { code: e.code });
}

const daysValue = () => Math.min(90, Math.max(1, Math.round(Number($("#optDays").value) || 30)));

function renderDist() {
  $("#startNote").textContent = t("share.startNote", { n: daysValue() });
  for (const b of $$("#optLang button")) b.setAttribute("aria-pressed", String(b.dataset.v === S.optLang));
  $("#distOff").hidden = CONFIGURED;
  $("#distBtn").disabled = !CONFIGURED || S.busy;
  $("#distBtn").textContent = t(S.busy ? "share.starting" : "share.start");
}

function showDistErr(msg, withGo = false) {
  const box = $("#distErr");
  box.replaceChildren();
  box.hidden = !msg;
  if (!msg) return;
  box.append(el("span", {}, msg));
  if (withGo) box.append(el("button", { type: "button", class: "btn quiet", onclick: goToProblem }, t("sve.check.go")));
}

async function distribute() {
  if (S.busy) return;
  showDistErr("");
  runCheck();
  if (S.problem) { showDistErr($("#checkMsg").textContent, !!S.go); return; }
  if (!CONFIGURED) { showDistErr(t("sve.noServer")); return; }
  const form = cleanForm(S.form);
  const config = { title: $("#optTitle").value.trim().slice(0, 80), lang: S.optLang, link: { mode: "none" } };
  S.busy = true;
  renderDist();
  try {
    const r = await api.create(SURVEY, config, daysValue(), form);
    rememberSession({ sid: r.sid, key: r.key, exp: SURVEY, title: config.title || form.title, expires_at: r.expires_at, created_at: Date.now() });
    flush();
    location.href = "../share.html#open=" + r.sid;
    return;                                               // the button stays busy while the page changes
  } catch (e) {
    if (e.code === "bad_form") {
      // The server found a problem that this page did not (an older copy of the checks): show it the same way.
      S.problem = new FormError(e.why || "bad_form", e.at || "form");
      renderCheck(null);
      showDistErr($("#checkMsg").textContent, !!S.go);
    } else showDistErr(errorText(e));
  }
  S.busy = false;
  renderDist();
}

// ---------------------------------------------------------------- start

function start() {
  initLangButtons();
  initThemeButton($("#themeBtn"));
  fixHomeLinks();
  $("#demoBanner").hidden = !DEMO;
  if (!readDraft()) { S.form = blankForm(); S.base = JSON.stringify(S.form); }

  // the draft
  $("#newBtn").addEventListener("click", startNew);
  $("#sampleBtn").addEventListener("click", startSample);
  $("#savedBtn").addEventListener("click", () => toggleSaved());
  $("#saveBtn").addEventListener("click", () => saveToList());
  $("#saveAsBtn").addEventListener("click", () => saveToList({ asNew: true }));
  $("#importBtn").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", () => {
    const f = $("#importFile").files[0];
    $("#importFile").value = "";                         // the same file can be chosen again
    importJson(f);
  });
  $("#exportBtn").addEventListener("click", exportJson);
  $("#askSave").addEventListener("click", () => answerAsk("save"));
  $("#askDiscard").addEventListener("click", () => answerAsk("discard"));
  $("#askCancel").addEventListener("click", () => answerAsk("cancel"));

  // the form
  $("#fTitle").addEventListener("input", () => { S.form.title = $("#fTitle").value; changed(); });
  $("#fDesc").addEventListener("input", () => { S.form.desc = $("#fDesc").value; changed(); });
  $("#quizOn").addEventListener("change", () => {
    S.form.quiz.on = $("#quizOn").checked;
    changed();
    renderSettings();
    renderList();
  });
  for (const r of $$('input[name="quizShow"]')) r.addEventListener("change", () => { if (r.checked) { S.form.quiz.show = r.value; changed(); } });
  $("#firstNext").addEventListener("change", () => {
    const v = $("#firstNext").value;
    if (v === "next") delete S.form.next;
    else S.form.next = v;
    changed();
  });
  for (const b of $$("#bulkVis button")) b.addEventListener("click", () => applyBulk(b.dataset.v));
  $("#foldAll").addEventListener("click", () => foldAll(true));
  $("#openAll").addEventListener("click", () => foldAll(false));

  // adding items, the check, preview
  $("#addQ").addEventListener("click", () => ($("#typeMenu").hidden ? openMenu() : closeMenu()));
  for (const b of $$("[data-add]")) b.addEventListener("click", () => addItem(b.dataset.add));
  $("#typeMenu").addEventListener("keydown", e => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const list = $$("#typeMenu button"), n = list.length, i = list.indexOf(document.activeElement);
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    list[j].focus();
  });
  document.addEventListener("pointerdown", e => { if (!$("#typeMenu").hidden && !e.target.closest(".sve-addq")) closeMenu(); });
  $("#checkGo").addEventListener("click", goToProblem);
  for (const a of $$(".sve-preview")) {
    a.href = PREVIEW_URL;
    a.addEventListener("click", onPreview);
    a.addEventListener("auxclick", onPreview);             // middle click: a new tab too
  }
  $("#undoBtn").addEventListener("click", undo);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("#typeMenu").hidden) { closeMenu(true); return; }
    // Ctrl/⌘+Z outside text boxes: the same as the undo bar (text boxes keep their own undo).
    if (S.undo && !typingIn(e.target) && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === "z") {
      e.preventDefault();
      undo();
    }
  });

  // handing out
  $("#distBtn").addEventListener("click", distribute);
  $("#optDays").addEventListener("input", renderDist);
  for (const b of $$("#optLang button")) b.addEventListener("click", () => { S.optLang = b.dataset.v; S.optLangSet = true; renderDist(); });

  renderAll();
  readHash();
  addEventListener("hashchange", readHash);
  addEventListener("langchange", () => { if (!S.optLangSet) S.optLang = lang(); renderAll(); });
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) { flush(); stopTones(); } });
}

start();

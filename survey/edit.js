// The survey editor (survey/edit.html): write a survey or quiz, check it, preview it and hand it out.
//
// The page: where the survey stands (授業・マイ教材 / 科目 / 第○回), its name and its three pages 編集｜配布・QR｜集計
// (js/item-bar.js); a line that says what it is now (a draft, handed out, or a copy); then a slim bar that follows the page,
// with the toolbar (新規作成 / 構成から作る / 開く・取り込む ▾ / ファイルに保存 / the autosave time and size), two tabs, and the
// one way on (配布へ進む; for a survey that is handed out 変更を反映する, or 新しいQRコードで配布する when more than words changed):
//   質問            the title block, a line of chips with the settings (they lead to 設定), then one card per item;
//                   a floating dock at the bottom adds items and shows short messages with Undo
//   設定            quiz marking, who sees the class results (all questions at once), and the details of handing
//                   out (period, class name, language of the student page)
//   (配布・QR)       the last look before handing out: the check, the student page in a new tab, and the button that
//                   makes the link and QR code. Once it is handed out, 配布・QR and 集計 are pages of share.html
// Dialogs (survey/edit-*.js): 構成から作る (presets and a builder), 過去のアンケートから質問を取り込む, テンプレートセット,
// Google Forms results (CSV, Excel, ZIP), and AI answers. The modules that read those files and AI answers (csv-import.js, xlsx-read.js,
// lenient.js, ai-prompt.js) load when they are needed, so that the editor works without them.
//
// Kept in this browser (localStorage):
//   pc.survey.draft    the draft, saved shortly after every change:
//                      { v: 1, form, savedId, base, out, bulk, created, at, prov, place, dist }
//                      savedId: the saved copy it belongs to; base: the draft as last opened or saved (JSON),
//                      to tell whether it changed since; out: the handout it is, or is a copy of; place: the subject
//                      and week it is made for, until it has a saved copy (js/workspace.js); bulk: the visibility
//                      chosen for all questions;
//                      prov: items whose title is still a provisional one (selected when entered, so typing
//                      replaces it; "form" for the survey title); dist: { days, title, lang } for handing out.
//                      Written in another tab of the site, or on another device of a teacher with a teacher code
//                      (js/sync-page.js), it is taken in here (syncDraft; Undo brings back what this tab had), so
//                      that no tab writes an older copy over it.
//   pc.survey.library  the saved surveys by subject (科目; survey/saved.js; the list of older pages, pc.survey.saved, is
//                      taken into it once). When another survey takes the draft's place, the draft is kept there by
//                      itself (putAway): nothing that was made is lost, and 授業・マイ教材 lists it
//   pc.survey.sets     template sets (survey/sets.js)
//   pc.survey.preview  the form that the student page shows with ?preview=1 (nothing is sent anywhere). Not on a shared
//                      PC (js/shared-pc.js), where the student page asks this one for it
// Files: ファイルに保存 writes one HTML file (survey/keepfile.js) that reads and prints well and carries the draft;
// 開く・取り込む → ファイルを開く (or a file dropped on the page) reads it back, template sets, older JSON files,
// and AI answers saved as JSON too.
// The address opens a survey, once (a reload goes on with what is there):
//   #new&at=<week>   an empty one, for that week (js/workspace.js placeAt)       #saved=<id>   a saved one
//   #live=<code>     one that is handed out, to correct its words                #from=<code>  a copy of one that was
//   &tab=distribute  … at the last look before handing out
//
// The form format and every check are in js/survey/form.js (cleanForm). This page only builds forms in that
// shape. A problem shows once the teacher has typed in the box concerned and left it, or tries to preview or
// hand out (a box just added and still empty is not an error yet).
// For people and for agents that drive the page: icon buttons say what they act on ("Delete Q2"), and the main
// parts carry data-testid (tabs, toolbar, q-card-<n> for question n, item-card-<k> for other items, dialogs …).
// Keyboard shortcuts (the same keys as Google Forms, and ? for their list): survey/keys.js and survey/edit-keys.js.
// Words: "sv." (js/survey/i18n/) and "sve." (survey/i18n/edit.*.js).

import { t, tIn, plain, lang, initLangButtons, fmtDate, fmtTime } from "../js/i18n.js";
import { $, $$, el, put, param, store, saveBlob } from "../js/util.js";
import { api, DEMO, CONFIGURED, NO_ITEMS, SID_RE, normalizeCode, rememberSession, findSession, fixHomeLinks, updateSession } from "../js/api.js";
import { VISIT_KEY, isShared, sharedNote, teacherStorage } from "../js/device.js";
import { KEPT_KEY, findKept, fixKept, keepHandout, keptForm, readKept } from "../js/kept.js";
import { PACK } from "../js/lesson-pack.js";
import { itemBar, newRow, pagesOf, rowWhere } from "../js/item-bar.js";
import { madeWords, nameOf as nameOfRow, readAll, w } from "../js/place.js";
import { WS_KEY, change, findTopic, followTitle, handedOut, keepSurvey, placeAt, planWith, readWs, removeSubjectOf, writeWs } from "../js/workspace.js";
import { keepMissing } from "../js/kept-list.js";
import { join } from "../js/join.js";
import { withKey } from "../js/teacher-page.js";
import { initThemeButton } from "../js/theme.js";
import { waitMark } from "../js/wait.js";
import { SITE_ROOT } from "../config.js";
import {
  SURVEY, FORM_V, TYPES, BLOCKS, VIS, TEXT_TYPES, CHOICE_TYPES, GRID_TYPES, GRADABLE, ICONS, LIMITS,
  FormError, cleanForm, previewForm, formBytes, blankForm, blankItem, newId, youtubeId, defaultVis, shapeChange, sendsLive,
} from "../js/survey/form.js";
import { addSurveyWords, addPageWords } from "../js/survey/words.js";
import { buildKeepFile, buildSetFile, keepFileName, readSurveyFile } from "./keepfile.js";
import { presetForm } from "./presets.js";
import { initBuild } from "./edit-build.js";
import { initSets } from "./edit-sets.js";
import { initPast } from "./edit-past.js";
import { initCsv } from "./edit-csv.js";
import { initAi } from "./edit-ai.js";
import { initAgent, importPayload, importHints } from "./agent.js";
import { initKeys, chips, markKeys, keysLine, menuKeys } from "./edit-keys.js";
import { createHistory, kindOfInput, placeOf } from "./history.js";
import { isBlank, markOf, onlyHere } from "./resume.js";
import { nextLabel, copiedTitle } from "./series.js";
import { closeDialog, setFocusFallback } from "./dialogs.js";
import {
  LIB_KEY, PER_SUBJECT, SUBJECTS_MAX, UNFILED, readLibrary, writeLibrary, removeOld, memoryStorage, countIn, surveysIn,
  findSubject, findSurvey, subjectNamed, addSubject, currentSubject, renameSubject, putSurvey, moveSurvey,
  renameSurvey, removeSurvey,
} from "./saved.js";
import jaWords from "./i18n/edit.ja.js";
import enWords from "./i18n/edit.en.js";

addSurveyWords();
addPageWords("sve.", jaWords, enWords);

const DRAFT = "pc.survey.draft";
const PREVIEW = "pc.survey.preview";
const FILE_MAX = 5_000_000;                          // bytes: a saved file is far smaller (the form twice, < 100 KB)
const ID_RE = /^[a-z0-9]{1,8}$/;
const RESERVED = new Set(["next", "submit", "form"]); // jump targets and the "whole form" of FormError: never item ids
const LIST_MAX = { options: LIMITS.options, rows: LIMITS.rows, cols: LIMITS.cols };
const LIST_WORD = { options: "opt", rows: "row", cols: "col" };   // sve.opt.n, sve.row.n, sve.col.n …
const DEFAULT_LABEL = /^(?:選択肢|行|列|Option|Row|Column) ?\d+$/; // labels that new options get: typing replaces them
const VALID_KINDS = { short: ["number", "length", "email", "url", "contains", "not_contains", "regex"], paragraph: ["length", "regex"] };
const MEDIA_KINDS = ["tone", "image", "video", "audio"];       // what a question may carry
// What ＋ buttons add. Pure tones are not offered (2026-12-18): a class answers together, and sounds come from the
// teacher's speaker. A question that has tones keeps them (files, AI answers, templates), and they can be changed.
const ADD_MEDIA = ["image", "video", "audio"];
const NEW_TONE = { f: 1000, ms: 500, db: -20 };
const UNTITLED = { section: "sve.untitledSec", text: "sve.untitledBlock", image: "sve.untitledBlock", video: "sve.untitledBlock" };
const TABS = ["q", "s"], PANELS = [...TABS, "d"];     // d: the last look before handing out (配布・QR in the bar above)
const DAYS = { lo: 1, hi: 90, dflt: 30 };
const SAVED_FIRST = 4;                               // saved surveys shown at first in 開く・取り込む
// The student page. Inside the trial viewer, folders do not open their index.html by themselves.
const VISIT = isShared() ? sharedNote(VISIT_KEY) : "";      // on a shared PC (js/shared-pc.js)
const PREVIEW_URL = (DEMO ? "index.html?preview=1" : "./?preview=1") + (VISIT && "&from=" + VISIT);
const previewLine = VISIT && typeof BroadcastChannel === "function" ? new BroadcastChannel("pc.teacher.shared") : null;
// Text areas that grow with their text: CSS does it where field-sizing is known, this page elsewhere.
const SIZES = typeof CSS !== "undefined" && !!CSS.supports && CSS.supports("field-sizing", "content");

const S = {
  form: null,            // the draft: the shape of js/survey/form.js, possibly with problems still in it
  savedId: "",           // the saved copy this draft belongs to ("" = none)
  base: "",              // the draft as last opened or saved (JSON)
  out: null,             // handed out from here: { sid, at, mark (survey/resume.js), copy: a copy of that survey }
  gone: false,           // deleted on another device of the teacher: it is on this page only, until something is changed
  place: null,           // the subject and week it is made for: { subject, topic, at }, while it is only in the draft
  first: false,          // … it goes into the first week, which is made with the first words written (#new&at=first)
  bulk: "",              // the visibility chosen for all questions; new questions get it too
  created: 0,            // when this draft was started (kept in saved files)
  savedAt: 0,            // the last autosave
  prov: new Set(),       // items whose title is provisional ("form": the survey title)
  days: DAYS.dflt,       // handing out: how long the survey stays open
  optTitle: "",          // … the class name shown with it
  optLang: lang(),       // … the language of the student page
  optLangSet: false,     // … chosen by the teacher (otherwise it follows this page)
  tab: "q",              // q (questions) | s (settings) | d (the last look before handing out)
  scroll: {},            // the scroll position of each tab when it was left
  cur: "",               // the selected item: new items go after it
  folded: new Set(),     // collapsed items
  descOpen: new Set(),   // items whose (empty) description box was opened
  tellOpen: new Set(),   // questions whose (empty) box for what was played was opened
  problems: [],          // [{ at, code }] from the last check: at is an item id or "form"
  clean: null,           // the form as cleanForm returns it, when it passes
  goNext: 0,             // the problem the status button goes to next
  fresh: new Set(),      // "<id>:<code>": problems not shown yet (a box just added and not typed in)
  titleSeen: new Set(),  // questions whose title box was visited (an empty one then gets a quiet note)
  previewed: false,      // a preview was opened from this page: keep it up to date
  pending: null,         // a start action waiting for an answer, as the draft cannot be kept in this browser
  askFrom: null,         // the button that asked
  undo: false,           // the message in the dock offers 元に戻す
  doc: 0,                // which draft this is: another survey in its place gets the next number (undo and redo)
  msgTimer: 0,
  menu: "",              // the open add menu: "type" | "more" | ""
  panel: "",             // the open toolbar panel: "open" | ""
  renaming: "",          // the saved copy whose name is being edited
  deleting: "",          // the saved copy waiting for "delete?" to be answered
  moving: "",            // the saved copy whose new subject is being chosen
  rowMore: "",           // the saved copy whose other actions (rename, move, delete) are shown
  subjView: "",          // the subject shown in the panel (new copies go there)
  subjMode: "",          // what is being done to that subject: "add" (a new one) | "rename" | "delete" | ""
  subjMore: false,       // the buttons for the subjects (add, rename, delete) are shown
  allSaved: false,       // the panel shows every saved copy of the subject, not only the first few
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
  more: svg('<path d="M4.5 10h.01M10 10h.01M15.5 10h.01" stroke-width="2.6"/>'),
};

/** A small button with an icon only (the label is read out and shown on hover, with its keys if it has any). */
function iconBtn(icon, label, onclick, { disabled = false, cls = "", expanded = null, testid = null, keys = "" } = {}) {
  const b = el("button", { type: "button", class: "sve-icon " + cls, "aria-label": label, title: label, disabled, onclick, "data-testid": testid });
  if (keys) markKeys(b, label, keys);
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

/** Read out a short message (moving and adding items, messages in the dock). */
function say(msg) {
  const sr = $("#sr");
  sr.textContent = "";
  setTimeout(() => { sr.textContent = msg; }, 60);
}

/** Numbers in the editor: Q1, Q2 … for questions; sections count from 2, because the top of the form is
 *  page 1 (as in Google Forms). `page` gives each item's page (0 = the top of the form). */
function numbering() {
  const map = new Map(), page = new Map();
  let q = 0, s = 1;
  for (const it of S.form.items) {
    if (it.type === "section") s++;
    map.set(it.id, isQ(it) ? ++q : it.type === "section" ? s : 0);
    page.set(it.id, s - 1);
  }
  return { map, page, questions: q, pages: s };
}

/** What an item is called in headings and messages: "Q3", "Section 2 / 3", "Item 5 (Image)". */
function itemName(it, nums = numbering()) {
  const n = nums.map.get(it.id);
  if (isQ(it)) return t("sve.qNo", { n });
  if (it.type === "section") return t("sve.secNo", { n, total: nums.pages });
  return t("sve.itemNo", { n: idx(it.id) + 1, type: p("sv.type." + it.type) });
}
/** The same, for labels of buttons and boxes ("Delete Q2"): sections without the page count. */
function nameOf(it, nums = numbering()) {
  if (it.type === "section") return p("sve.secName", { n: nums.map.get(it.id) });
  return plain(itemName(it, nums));
}
/** One option, row or column of an item, for labels: "Q2の選択肢 3" / "option 3 of Q2". */
const partName = (it, list, i) => p(`sve.${LIST_WORD[list]}.nOf`, { what: nameOf(it), n: i + 1 });

// ---------------------------------------------------------------- reading forms from anywhere

function fixList(list) {
  const out = [], seen = new Set();
  for (const o of Array.isArray(list) ? list : []) {
    if (!isObj(o)) continue;
    const id = typeof o.id === "string" && ID_RE.test(o.id) && !seen.has(o.id) ? o.id : newId(seen, 3);
    seen.add(id);
    out.push({ id, label: str(o.label), ...(str(o.stimulus) ? { stimulus: o.stimulus } : {}) });       // (a row's: what was played)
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
  if (src.send === "end") form.send = "end";
  const taken = new Set();
  let dropped = 0;
  for (const r of Array.isArray(src.items) ? src.items : []) {
    if (!isObj(r) || !(TYPES.includes(r.type) || BLOCKS.includes(r.type))) { dropped++; continue; }
    const it = clone(r);
    if (typeof it.id !== "string" || !ID_RE.test(it.id) || RESERVED.has(it.id) || taken.has(it.id)) it.id = newId(taken);
    taken.add(it.id);
    it.title = str(it.title);
    for (const k of ["desc", "stimulus"]) if (k in it) it[k] = str(it[k]);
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

// ---------------------------------------------------------------- the draft in this browser

function readDraft() {
  const d = store.get(DRAFT, null);
  const raw = isObj(d) ? (isObj(d.form) ? d.form : Array.isArray(d.items) ? d : null) : null;
  if (!raw) return false;
  S.form = normalize(raw).form;
  S.savedId = typeof d.savedId === "string" && findSurvey(readLib(), d.savedId) ? d.savedId : "";
  S.base = typeof d.base === "string" ? d.base : "";
  S.out = readOut(d.out);
  S.place = isObj(d.place) ? { subject: str(d.place.subject), topic: str(d.place.topic), at: Number(d.place.at) || 0 } : null;
  S.bulk = VIS.includes(d.bulk) ? d.bulk : "";
  S.savedAt = Number(d.at) || 0;
  S.created = Number(d.created) || S.savedAt || Date.now();
  S.prov = new Set(Array.isArray(d.prov) ? d.prov.filter(x => typeof x === "string") : []);
  const dist = isObj(d.dist) ? d.dist : {};
  S.days = clampInt(dist.days, DAYS.lo, DAYS.hi, DAYS.dflt);
  S.optTitle = str(dist.title).slice(0, 80);
  if (dist.lang === "ja" || dist.lang === "en") { S.optLang = dist.lang; S.optLangSet = true; }
  return true;
}

/** The handout that the draft is, or (copy) was made from. mark: of the form that students have; form: that form, as far as this
 *  page knows. What is corrected here starts from it (studentsHave). */
const readOut = o => (isObj(o) && SID_RE.test(str(o.sid)) ? { sid: o.sid, at: Number(o.at) || 0, mark: str(o.mark), copy: o.copy === true,
  ...(o.copy !== true && isObj(o.form) && Array.isArray(o.form.items) ? { form: o.form } : {}) } : null);

let saveTimer = 0, stored = true;                        // stored: this browser took the draft (it may refuse to store anything)
function persist() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  S.gone = false;
  S.savedAt = Date.now();
  if (S.first && !isBlank(S.form)) {
    // The first words for a class that has no weeks yet: now it gets its first subject and week
    const r = change(d => placeAt(d, "first", madeWords(), true, S.form.title));
    forgetLib();
    S.first = false;
    if (r.ok) S.place = { ...r.value, at: S.savedAt };
  } else weekByTitle();
  stored = store.set(DRAFT, {
    v: 1, form: S.form, savedId: S.savedId, base: S.base, out: S.out, bulk: S.bulk, created: S.created, at: S.savedAt,
    place: S.place, prov: [...S.prov], dist: { days: S.days, title: S.optTitle, lang: S.optLangSet ? S.optLang : "" },
  });
  hist.note({ savedId: S.savedId, base: S.base, out: S.out, created: S.created, place: S.place });
  if (S.previewed) writePreview();
  renderDraftState();
  renderOut();
  drawBar();
}
const flush = () => { if (saveTimer) persist(); };
/** That first week goes by the number in the title, also when it is written later (js/workspace.js followTitle). */
function weekByTitle() {
  const ws = readWs(), key = S.savedId ? "f:" + S.savedId : "", { topic } = (key && ws.place[key]) || S.place || {};
  if (!topic || !(findTopic(ws, topic) || {}).auto || !followTitle(ws, topic, S.form.title, madeWords(), key) || !writeWs(ws)) return;
  forgetLib();
  barShown = "";
}

/**
 * The draft was written in another tab of this site (the teacher's other window, or an AI agent's tab): take it in,
 * so that this tab never writes its older copy over it (on the next change, on leaving, or with 保存). A different
 * survey says so, and Undo brings back what this tab had (with what was typed here in the last moment); when only
 * the bookkeeping changed (saved over there, the time), it follows quietly. word: what is said.
 */
function syncDraft(word = "sve.draft.synced") {
  const d = store.get(DRAFT, null);
  if (!isObj(d) || !(isObj(d.form) || Array.isArray(d.items))) return;      // removed or unreadable: keep this one
  const mine = JSON.stringify(S.form);
  clearTimeout(saveTimer);
  saveTimer = 0;
  forgetLib();                                           // the saved copy it names may have been written just now
  if (!readDraft()) return;
  S.doc = ++docs;
  if (S.cur && !findItem(S.cur)) S.cur = "";
  if (JSON.stringify(S.form) === mine) { hist.note(step()); renderDraftState(); renderOut(); drawBar(); return; }
  commit();
  S.problems = [];
  if (S.previewed) writePreview();
  renderAll();
  scheduleCheck();
  notify(t(word), { undo: true });
}

/** Something came from the teacher's other devices (教員コード, js/sync-page.js): this survey, or what is around it. */
function fromElsewhere({ detail: { keys } }) {
  const was = liveOut();
  if (keys.includes(DRAFT) && store.get(DRAFT, null)) syncDraft("sve.draft.elsewhere");
  else {
    // Deleted there, and not changed here: it is on this page only, and becomes a new draft when something is changed
    if (keys.includes(DRAFT)) { Object.assign(S, { gone: true, savedId: "", out: null, created: Date.now(), savedAt: 0 }); hist.note(step()); }
    aroundChanged();
  }
  const o = liveOut();
  if (o && !was) {                                       // handed out there
    if (S.tab === "d") setTab("q");
    notify(t("sve.draft.outThere", { code: o.sid }));
  } else if (o && keys.includes(KEPT_KEY)) checkLive();  // its words may have been corrected there
}
/** The saved surveys, the weeks, or what is handed out: this survey is as it was. */
function aroundChanged() {
  forgetLib();
  if (S.panel === "open") renderSaved();
  renderDraftState();
  renderOut();
  drawBar();
}

/** After every change to the draft: one more step for Undo; save and check it shortly after. */
function changed() {
  commit();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 600);
  scheduleCheck();
}

/** A question that was added and not written in yet: it gives way to questions that come from elsewhere. */
const isEmptyQ = it => isQ(it) && !it.title.trim() && !str(it.desc).trim() && !it.media
  && ["options", "rows", "cols"].every(k => (it[k] || []).every(o => !o.label.trim() || DEFAULT_LABEL.test(o.label)));
/** Nothing to keep among the items: questions from elsewhere take their place. */
const isBare = f => isBlank(f) || (f.items.length === 1 && isEmptyQ(f.items[0]));
/** Changed since it was last opened or saved, so replacing it would lose work. */
const isDirty = () => !isBlank(S.form) && JSON.stringify(S.form) !== S.base;

// ---------------------------------------------------------------- undo and redo (survey/history.js)

let hist = null;                                         // the steps, from the draft as this page read it (start)
let docs = 0;                                            // the drafts this page has had (S.doc)
let typed = null;                                        // while an input event runs: the text box it is about
let ime = 0, imes = 0;                                   // the IME's conversion under way (0: none)

/** What Undo and Redo go between: the survey (and which of its texts are provisional) with its settings for handing
 *  out. The saved copy that the draft belongs to goes with it: saving is not undone. */
const step = () => ({
  json: JSON.stringify({ form: S.form, prov: [...S.prov], bulk: S.bulk, days: S.days, cls: S.optTitle, lang: S.optLangSet ? S.optLang : "" }),
  doc: S.doc, savedId: S.savedId, base: S.base, out: S.out, created: S.created, place: S.place,
});
/** If the draft is not as it was at the last step: remember that one, so that Undo brings it back. An offer to undo
 *  an earlier change then goes away. */
function commit() {
  if (!hist.commit(step(), typed)) return;
  dropUndo();
  renderHist();
}

/** The buttons ↶ ↷ (beside the tabs; on phones in the dock): off when there is nowhere to go. */
function renderHist() {
  const can = { undo: hist.canUndo(), redo: hist.canRedo() };
  const all = $$("[data-hist]");
  for (const b of all) if (can[b.dataset.hist]) b.disabled = false;
  for (const b of all) {
    if (can[b.dataset.hist]) continue;
    // A button with the focus that goes off hands it to the other one.
    if (document.activeElement === b) for (const x of all) if (x !== b && x.parentElement === b.parentElement && !x.disabled) x.focus();
    b.disabled = true;
  }
}

/** Where a changed setting is, for showing it (survey/history.js placeOf). */
const SETTING_AT = { quiz: "#quizOn", show: "#quizShowBox input:checked", send: "#sendBox input:checked", bulk: '#bulkVis button[aria-pressed="true"], #bulkVis button', days: "#optDays", cls: "#optTitle", lang: '#optLang button[aria-pressed="true"]' };
const PART_AT = {
  title: ".sve-title", desc: ".sve-desc", explain: ".sve-explain", type: ".sve-type", required: "[data-testid=item-required]", vis: "[data-testid=item-vis]",
  src: ".sve-url", media: ".sve-media .sve-url, .sve-media input, .sve-addmedia", valid: ".sve-valid-kind, .sve-valid-toggle input", other: ".sve-opt.other .rm, .sve-add-opt",
};
const CONTROLS = "input, textarea, select, button";

/** Show where the change was: open its tab and its card, scroll there and light it up. focus: the cursor goes there
 *  too (it was asked for on the keyboard); at: the control that had the focus, by its place in its card. */
function showPlace(pl, { focus = false, was = null } = {}) {
  setTab(pl.tab);
  let node = null, box = null;
  const it = pl.item && findItem(pl.item);
  if (it) {
    selectItem(it.id);
    box = cardOf(it.id);
    const gap = /^wait/.test(pl.part) && box.previousElementSibling;       // a section's waiting page: set above its card
    if (gap) { box = gap; node = gap.querySelector(pl.part === "waitNote" ? ".sve-wait input" : ".sve-switch input"); }
    else if (pl.opt) node = box.querySelector(listSel(pl.part, pl.opt) + " .sve-opt-label");
    else if (PART_AT[pl.part]) node = box.querySelector(PART_AT[pl.part]);
    else if (pl.part && was && was.id === it.id) node = box.querySelectorAll(CONTROLS)[was.at] || null;
    if (!node && pl.part && !gap) node = box.querySelector(".sve-type, .sve-sum");
  } else {
    if (S.cur && !findItem(S.cur)) selectItem("");
    node = pl.tab === "s" ? $(SETTING_AT[pl.part] || "#quizOn") : pl.part === "next" ? $(".sve-flow-sel") : $(pl.part === "desc" ? "#fDesc" : "#fTitle");
    box = node && node.closest(".card, .sve-flow");
  }
  if (!box) return;
  (node || box).scrollIntoView({ block: "nearest", behavior: motion() });
  if (!focus || !was || was.id !== pl.item) light(box);
  if (!focus) return;
  const n = node || box.querySelector(".sve-type, .sve-sum");
  if (!n || n.disabled) return;
  n.focus({ preventScroll: true });
  // The cursor where the change ends (a label that typing replaces stays selected).
  if (pl.at != null && typingIn(n) && n.selectionStart === n.selectionEnd) try { n.setSelectionRange(pl.at, pl.at); } catch { /* a box without a cursor to set */ }
}

/** 元に戻す (d < 0) and やり直す: to the step before or after. byKey: on the keyboard, so the cursor goes along. */
function travel(d, { byKey = false } = {}) {
  const r = d < 0 ? hist.undo() : hist.redo();
  if (!r) return false;
  closePanels();
  closeMenus();
  dropUndo();
  const a = document.activeElement, card = a && a.closest ? a.closest(".sve-item") : null;
  const was = card ? { id: card.id.slice(3), at: [...card.querySelectorAll(CONTROLS)].indexOf(a) } : a && a.closest && a.closest("#formCard") ? { id: "form", at: 0 } : null;
  const { from, to } = r, next = JSON.parse(to.json);
  const place = to.doc === from.doc || to.created === from.created ? placeOf(JSON.parse(from.json), next) : { tab: "q", item: "form", part: "title", opt: "", at: null };
  Object.assign(S, {
    form: next.form, prov: new Set(next.prov), bulk: next.bulk, days: next.days, optTitle: next.cls,
    optLang: next.lang || lang(), optLangSet: !!next.lang, problems: [],
  });
  if (to.doc !== from.doc) {
    // Another draft was in its place: this one belongs to its own saved copy again (if that is still there; it may have
    // been changed in another tab or on another device since then).
    const e = to.savedId ? findSurvey(readLib(), to.savedId) : null;
    Object.assign(S, { doc: to.doc, created: to.created, savedId: e ? e.id : "", base: e ? JSON.stringify(normalize(e.form).form) : "", out: to.out, place: to.place || null });
  }
  S.folded.delete(place.item);
  persist();
  renderAll();
  scheduleCheck();
  showPlace(place, { focus: byKey, was });
  renderHist();
  say(t(d < 0 ? "sve.undone" : "sve.redone"));
  return true;
}

/** ⌘/Ctrl + Z and ⌘/Ctrl + Shift + Z: in the editor's own text boxes too, since the browser forgets what was typed
 *  in a box whenever its card is drawn again. Boxes elsewhere (names of saved copies) keep the browser's undo. */
function travelByKey(d) {
  const a = document.activeElement;
  if (typingIn(a) && !a.closest("#main")) return false;
  travel(d, { byKey: true });
  return true;
}

/** What is typed in the editor's text boxes becomes one step at a time (survey/history.js): say which box an input
 *  event is about while it runs, and which word the IME is converting. */
function wireTyping() {
  const inMain = n => typingIn(n) && !!n.closest("#main");
  document.addEventListener("compositionstart", () => { ime = ++imes; }, true);
  document.addEventListener("compositionend", () => { const c = ime; setTimeout(() => { if (ime === c) ime = 0; }, 0); }, true);
  document.addEventListener("input", e => { typed = inMain(e.target) ? { box: e.target, kind: kindOfInput(e.inputType), ime } : null; }, true);
  document.addEventListener("change", e => { typed = inMain(e.target) ? { box: e.target, settle: true } : null; }, true);
  for (const type of ["input", "change"]) document.addEventListener(type, () => { typed = null; });
}
/** No word is being converted (any more): drawing its box again would break that off. */
const wordDone = () => new Promise(done => (ime ? document.addEventListener("compositionend", () => setTimeout(done, 0), { once: true }) : done()));

// ---------------------------------------------------------------- messages (in the dock at the bottom)

/** A handout that this browser cannot open: it is not there any more, or its key was made anew with the teacher code. */
const isGone = e => e.code === "not_found" || e.code === "bad_key";
const goneText = e => t(e.code === "bad_key" ? "share.renewed" : "sve.from.gone");
const goneLink = e => (e.code === "bad_key" ? { href: "../teacher.html", text: t("share.renewed.go") } : null);

/** A short message in the dock (never over the page): with `undo`, a button that takes back what it is about. */
function notify(msg, { undo = false, error = false, link = null } = {}) {
  clearTimeout(S.msgTimer);
  const box = $("#dockMsg");
  S.undo = !!undo;
  box.className = "sve-msg" + (error ? " err" : "");
  box.replaceChildren(el("span", { class: "sve-msg-text" }, msg));
  if (undo) box.append(el("button", { type: "button", class: "btn sve-undo", "aria-keyshortcuts": "Control+Z Meta+Z", "data-testid": "msg-undo", onclick: undoFromMsg }, el("span", {}, t("sve.undo")), chips("undo")));
  if (link) box.append(el("a", { class: "btn sve-undo", href: link.href, ...(VISIT ? {} : { target: "_blank", rel: "noopener" }), "data-testid": "msg-link" }, link.text));
  box.hidden = false;
  renderDock();
  say(msg);
  const later = () => {
    S.msgTimer = setTimeout(() => (box.contains(document.activeElement) ? later() : clearMsg()), link ? 20000 : undo || error ? 9000 : 4500);
  };
  later();
}
function clearMsg() {
  clearTimeout(S.msgTimer);
  const box = $("#dockMsg");
  const hadFocus = box.contains(document.activeElement);
  S.undo = false;
  box.hidden = true;
  box.replaceChildren();
  renderDock();
  if (hadFocus) $({ q: "#addQ", s: "#tabS", d: "#distBtn" }[S.tab]).focus();
}
const dropUndo = () => { if (S.undo) clearMsg(); };
/** 元に戻す in a message. The button goes away with it, so the focus goes to what came back (not on phones and tablets,
 *  where that would open the keyboard). */
function undoFromMsg() {
  if (travel(-1, { byKey: !matchMedia("(pointer: coarse)").matches })) notify(t("sve.undone"));
}
/** Light up a card for a moment. */
function light(card) {
  card.classList.remove("flash");
  void card.offsetWidth;                                 // start the highlight again
  card.classList.add("flash");
  setTimeout(() => card.classList.remove("flash"), 1800);
}

/** The dock: the add buttons on the Questions tab, and messages on every tab (it shows only for them elsewhere). */
function renderDock() {
  const msg = !$("#dockMsg").hidden;
  $("#dock").hidden = S.tab !== "q" && !msg;
  $("#dockAdd").hidden = S.tab !== "q";
  $("#addWhere").hidden = msg || S.tab !== "q";
  $("#dock").classList.toggle("has-msg", msg);
}

// ---------------------------------------------------------------- the check (the same as the server's)

let checkTimer = 0;
function scheduleCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(runCheck, 350);
}

/** The first problem of one item, checked on its own ("" when there is none). */
function itemCode(it) {
  const probe = { id: it.id === "l0" ? "l1" : "l0", type: "short", title: "" };   // ids the editor never makes
  try {
    cleanForm({ title: "", quiz: { on: S.form.quiz.on }, items: isQ(it) ? [it] : [it, probe] });
    return "";
  } catch (e) {
    return e instanceof FormError ? e.code : "bad_item";
  }
}

/** Every problem: each item's own, then those of the whole form (cleanForm, as the server runs it). */
function runCheck() {
  clearTimeout(checkTimer);
  const out = [];
  for (const it of S.form.items) {
    const code = itemCode(it);
    if (code) out.push({ at: it.id, code });
  }
  S.clean = null;
  try { S.clean = cleanForm(S.form); } catch (e) {
    if (!(e instanceof FormError)) console.error(e);
    const fe = e instanceof FormError ? e : new FormError("bad_form");
    const it = findItem(fe.at);
    if (!it) out.push({ at: "form", code: fe.code });
    else if (!out.some(x => x.at === it.id)) out.push({ at: it.id, code: fe.code });
  }
  S.problems = out;
  renderCheck();
}

function problemText(pr) {
  const it = findItem(pr.at);
  if (pr.code === "bad_media" && it) {
    // The shared message speaks of addresses in general: say plainly what is wrong here.
    const m = isQ(it) ? (isObj(it.media) ? it.media : null) : it;
    if (m && m.kind === "tone") return t("sve.err.tone");
    if (m && !str(m.src).trim()) return t("sve.err.noUrl");
  }
  const key = "sv.formErr." + pr.code, s = t(key);
  return s === key ? t("err.other", { code: pr.code }) : s;
}
const problemLine = pr => {
  const it = findItem(pr.at);
  return it ? t("sve.check.at", { where: plain(itemName(it)), msg: problemText(pr) }) : problemText(pr);
};

/** Shown now? Not while the box concerned is fresh (added, not typed in), nor while it is being typed in
 *  (it shows when the box is left). A box the cursor was just taken to still shows its problem. */
function shown(pr) {
  if (pr.at === "form") return true;
  if (S.fresh.has(pr.at + ":" + pr.code)) return false;
  const a = document.activeElement, card = cardOf(pr.at);
  return !(card && a && card.contains(a) && a.dataset && a.dataset.typing && str(a.dataset.fix).split(" ").includes(pr.code));
}

/** The state in the tab bar, the marks on the cards, and the list on the page 配布・QR.
 *  A survey with nothing typed in yet is "being written", neither ready nor wrong. */
function renderCheck() {
  const all = S.problems, vis = all.filter(shown);
  const state = vis.length ? "bad" : all.length ? "pending" : isBlank(S.form) ? "blank" : "ok";
  const long = state === "bad" ? t("sve.status.bad", { n: vis.length }) : state === "pending" ? t("sve.status.pending", { n: all.length })
    : state === "blank" ? t("sve.status.blank") : t("sve.status.ok");
  const chip = $("#statusChip");
  chip.className = "sve-chip " + state;
  chip.title = p(state === "ok" ? "sve.status.okTip" : state === "blank" ? "sve.status.blankTip" : "sve.status.goTip");
  if ($("#statusLong").textContent !== long) $("#statusLong").textContent = long;
  $("#statusShort").textContent = state === "bad" ? "⚠ " + vis.length : state === "pending" ? "… " + all.length : state === "blank" ? "…" : "✓";
  markCards(vis);
  renderCheckList();
}

/** Cards with a problem shown: a red edge and the message at the top. */
function markCards(vis) {
  for (const c of $$(".sve-item.bad")) {
    c.classList.remove("bad");
    for (const m of c.querySelectorAll(".sve-err")) m.remove();
  }
  for (const pr of vis) {
    const card = cardOf(pr.at);
    if (!card) continue;
    card.classList.add("bad");
    card.querySelector(".sve-head").after(el("p", { class: "sve-err" }, problemText(pr)));
  }
}

function renderCheckList() {
  const all = S.problems, rows = [];
  const go = (pr, what) => el("button", { type: "button", class: "btn quiet", "aria-label": p("sve.check.goTo", { what }), onclick: () => goTo(pr) }, t("sve.check.go"));
  if (all.length) {
    rows.push(el("p", { class: "err-text" }, t("sve.check.fix", { n: all.length })));
    rows.push(el("ul", { class: "sve-checks" }, all.map(pr => {
      const it = findItem(pr.at);
      return el("li", {}, el("span", {}, problemLine(pr)), go(pr, it ? plain(itemName(it)) : p("sve.check.whole")));
    })));
  } else if (isBlank(S.form)) rows.push(el("p", { class: "hint" }, t("sve.check.blank")));
  else rows.push(el("p", { class: "ok-text" }, t("sve.check.ok")));
  // Allowed, but seldom meant: a quiet note at this last look
  const note = (key, list) => {
    if (list.length && !isBlank(S.form)) rows.push(el("p", { class: "hint sve-checknote" }, el("span", {}, t(key, { n: list.length })), go({ at: list[0].id, code: "" }, plain(itemName(list[0])))));
  };
  note("sve.check.titleNote", S.form.items.filter(it => isQ(it) && !it.title.trim()));
  note("sve.check.oneNote", S.form.items.filter(it => (it.type === "radio" || it.type === "dropdown") && !it.other && it.options.length === 1));
  $("#checkList").replaceChildren(...rows);
  const bytes = formBytes(S.clean || S.form), over = bytes > LIMITS.formBytes;
  const kb = (bytes / 1000).toFixed(1), max = LIMITS.formBytes / 1000;
  $("#checkSize").textContent = t("sve.check.size", { kb, max });
  $("#checkSize").classList.toggle("over", over);
  $("#checkSize").hidden = bytes < LIMITS.formBytes / 2;            // far from the limit it is of no interest here
  $("#sizeState").textContent = t("sve.sizeNow", { kb, max });
  $("#sizeState").classList.toggle("over", over);
  $("#sizeState").title = p("sve.sizeTip", { max: LIMITS.formBytes / 1000 });
}

/** Go to a problem: the item on the Questions tab (or the add button / the check list for the whole form). */
function goTo(pr) {
  if (pr.at === "form") {
    if (pr.code === "no_questions") { setTab("q"); $("#addQ").focus(); }
    else { setTab("d"); $("#checkHead").focus(); }
    return;
  }
  S.fresh.delete(pr.at + ":" + pr.code);
  setTab("q");
  goToItem(pr.at, pr.code);
  renderCheck();
}
/** The status button: the next problem each time it is pressed (or 配布・QR when all is well; the title box while nothing is typed). */
function goNextProblem() {
  const vis = S.problems.filter(shown), list = vis.length ? vis : S.problems;
  if (!list.length) {
    if (isBlank(S.form)) { setTab("q"); $("#fTitle").focus(); }
    else goDistribute();
    return;
  }
  goTo(list[S.goNext++ % list.length]);
}

/** Preview or handing out was tried: every problem shows now, and empty question titles get their note. */
function markAttempt() {
  S.fresh.clear();
  for (const it of S.form.items) if (isQ(it) && !it.title.trim()) S.titleSeen.add(it.id);
  for (const n of $$(".sve-titlenote")) {
    const it = findItem(n.dataset.id);
    n.hidden = !it || !!it.title.trim();
  }
  runCheck();
}

/** Scroll to an item, open it, light it up briefly and put the cursor where the problem is. */
function goToItem(id, code = "") {
  if (!findItem(id)) return;
  if (S.folded.delete(id)) { refreshCard(id); renderListTools(); }
  const card = cardOf(id);
  if (!card) return;
  selectItem(id);
  card.scrollIntoView({ block: "center", behavior: motion() });
  light(card);
  const target = (code && card.querySelector(`[data-fix~="${code}"]`)) || card.querySelector(".sve-title");
  if (target) target.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- tabs

function setTab(tab, { focus = false } = {}) {
  if (!PANELS.includes(tab)) return;
  if (tab !== S.tab) {
    S.scroll[S.tab] = scrollY;
    S.tab = tab;
    for (const k of PANELS) $("#panel" + k.toUpperCase()).hidden = k !== tab;
    for (const k of TABS) {
      const on = k === tab, b = $("#tab" + k.toUpperCase());
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on || (tab === "d" && k === "q") ? 0 : -1;
    }
    $("#top").hidden = tab === "d";                    // all of it is for editing
    renderOut();
    drawBar();
    closeMenus();
    closePanels();
    renderDock();
    // 配布・QR is a page of its own, read from its top. The others: back where this tab was left; a tab seen for the first
    // time starts at its top, just below the bar that follows the page (on phones only the tabs follow it).
    const bar = matchMedia("(max-width: 40rem)").matches ? $("#tabbar") : $("#top");
    const top = $("#main").getBoundingClientRect().top + scrollY - bar.offsetHeight - 8;
    const y = tab === "d" ? 0 : S.scroll[tab] != null ? S.scroll[tab] : Math.min(scrollY, Math.max(0, top));
    if (Number.isFinite(y)) scrollTo(0, y);
    if (tab === "q") growAll($("#panelQ"));
  }
  if (focus && TABS.includes(tab)) $("#tab" + tab.toUpperCase()).focus();
}

// ---------------------------------------------------------------- drawing the page

function renderAll() {
  renderDraftState();
  renderOut();
  drawBar();
  renderAsk();
  if (S.panel === "open") renderSaved();
  renderSettings();
  renderStructure();
  renderDist();
  if (S.menu) fillMenu(S.menu);
  renderDock();
}

/** Everything that depends on which items there are and in what order. */
function renderStructure() {
  renderBulk();
  renderList();
  renderAddBar();
  renderSummary();
  runCheck();
}

function renderDraftState() {
  const box = $("#draftState");
  box.textContent = S.savedAt && stored ? t("sve.draft.auto", { time: fmtTime(S.savedAt) }) : "";      // (else the band says so)
  const lib = readLib(), e = findSurvey(lib, S.savedId), sub = e && findSubject(lib, e.subject);
  box.title = e ? p(JSON.stringify(S.form) === S.base ? "sve.draft.of" : "sve.draft.ofChanged", { title: e.title, subject: sub ? subjName(sub) : "" }) : "";
}

// ---------------------------------------------------------------- what the survey is: a draft, handed out, or a copy

/** The handout that this survey is; null for a draft, a copy, or when the handout is gone (deleted, or its period over). */
const liveOut = () => (S.out && !S.out.copy && findSession(S.out.sid) ? S.out : null);
/** The form as the students have it, as far as this page knows. */
function liveForm() {
  const o = liveOut(), kept = o && !o.form ? keptForm(o.sid) : null;           // (a draft of an earlier version of this page does not say)
  if (kept) o.form = tidy(kept) || kept;
  return (o && o.form) || null;
}
const tidy = form => { try { return cleanForm(form); } catch { return null; } };
const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The saved copy of a survey that is handed out is what students have. */
function saveAsOut(form) {
  const e = savedEntry(S.savedId);
  if (e && change(d => keepSurvey(d, { id: e.id, form: clone(form) })).ok) S.base = JSON.stringify(form);
  forgetLib();
}
/**
 * The server says that the students have this form (at: the time there). Words that were corrected elsewhere meanwhile (on another device of the
 * teacher) come in here, beside those that were corrected here and are not applied yet; of the same text, the one here stays.
 * → true when words of both are here now
 */
function studentsHave(sid, now, at) {
  const was = liveForm(), untouched = nextStep() === "same", is = tidy(now) || now, of = f => normalize(f).form;
  fixKept(sid, now, LS, at);
  if (was && alike(tidy(was) || was, is)) return false;
  const form = !was ? S.form : untouched ? of(is) : of(join(of(was), S.form, of(is))), came = !alike(form, S.form);
  const saved = untouched && savedEntry(S.savedId), follows = saved && JSON.stringify(saved.form) === S.base;
  S.out = { ...S.out, mark: markOf(now), form: is };
  if (came) takeIn(form);
  if (came && follows) saveAsOut(form);
  if (came && untouched) freshHistory(); else commit();
  persist();
  return came && !untouched;
}
/** The same questions with other words: only the cards that changed are drawn again, so that nobody loses the box they are
 *  writing in. */
function takeIn(form) {
  const had = new Map(S.form.items.map(it => [it.id, it])), order = f => f.items.map(it => it.id).join(), steady = order(form) === order(S.form);
  const items = form.items.map(it => (alike(it, had.get(it.id)) ? had.get(it.id) : it));
  S.form = { ...form, items };
  S.problems = [];
  if (!steady) { renderAll(); scheduleCheck(); return; }
  withCaret(() => { for (const it of items) if (it !== had.get(it.id)) refreshCard(it.id); });
  renderSettings();
  renderDist();
  scheduleCheck();
}

/** What comes next: "go" (to hand it out), or for a survey that is handed out "same" (nothing to do), "apply" (only words
 *  changed: they go to the students under the same QR code) or "new" (more than words: it needs a new one). */
let next = { sid: "", kind: "go" };
function nextStep() {
  const o = liveOut();
  if (!o) return (next = { sid: "", kind: packDraft() ? "pack" : "go" }).kind;
  const was = liveForm(), now = tidy(S.form);
  if (!was || !now) return next.sid === o.sid && now ? "apply" : next.sid === o.sid ? next.kind : "apply";       // being written: as it was
  next = { sid: o.sid, kind: JSON.stringify(was) === JSON.stringify(now) ? "same" : shapeChange(was, now) ? "new" : "apply" };
  return next.kind;
}
const GO = { go: "go", pack: "goPack", new: "goNew", same: "apply", apply: "apply" };
let packSeen = { raw: "", id: "", pack: null };
/** The 授業パック, not handed out yet, that this survey is a step of: { title, href }, or null. */
function packDraft() {
  const raw = LS.getItem(WS_KEY) || "", id = S.savedId;    // read again only when something has changed
  if (packSeen.raw !== raw || packSeen.id !== id) {
    const p = planWith(readWs(LS), id), row = p && newRow({ kind: PACK, exp: PACK, title: p.title, plan: p.id });
    packSeen = { raw, id, pack: row && { title: nameOfRow(row), href: pagesOf(row).edit } };
  }
  return packSeen.pack;
}
/** The one solid button of the page, always in sight in the bar. */
function renderGo() {
  const kind = nextStep(), b = $("#distGo"), word = kind === "apply" && S.busy ? "applying" : GO[kind];
  b.dataset.testid = GO[kind] === "apply" ? "out-apply" : kind === "pack" ? "to-pack" : "tb-distribute";
  b.hidden = S.tab === "d" && GO[kind] !== "apply";      // there it is the button of the page itself
  b.disabled = S.busy;
  b.setAttribute("aria-disabled", String(kind === "same"));
  $("#distGoText").replaceChildren(el("span", { class: "sve-long" }, w("band." + word)), el("span", { class: "sve-short" }, w(`band.${word}Short`)));
  markKeys(b, plain(w("band." + word)), "distribute");
}
function goOn() {
  const kind = nextStep();
  if (kind === "apply") applyWords();
  else if (kind === "same") notify(w("band.same"));
  else if (kind === "pack") location.href = packDraft().href;
  else goDistribute();
}

/** The line under the name: what it means to change something here, now. */
let outShown = "";
function renderOut() {
  renderGo();
  const o = S.out && findSession(S.out.sid) ? S.out : null, box = $("#outNote"), { pack } = (o && findSession(o.sid)) || {};
  const within = pack && !o.copy ? findSession(pack) : null;
  const inPack = !liveOut() && packDraft();
  const state = !stored ? "notKept" : S.gone ? "goneSurvey" : inPack ? "step" : !o ? "draft" : o.copy ? "copy" : nextStep() === "new" ? "shape" : "live";
  const key = [state, o && o.sid, o && o.at, within && within.title, inPack && inPack.href + inPack.title, S.tab === "d", lang()].join();
  box.hidden = state === "draft" && S.tab === "d";       // what handing out does stands there
  if (key === outShown) return;                          // a button that has the focus keeps it
  outShown = key;
  box.className = "band" + ({ live: " live", shape: " warn", goneSurvey: " warn", notKept: " bad" }[state] || "");
  box.dataset.testid = o ? "out-note" : "draft-note";
  put(box,
    el("p", {}, state === "notKept" ? [t("sve.saved.noRoom"), " ", w("band.notKept")] : state === "step" ? w(S.tab === "d" ? "band.stepAlone" : "band.step", { title: inPack.title }) : w("band." + state, o ? { date: fmtDate(o.at), code: o.sid } : {}),
      within ? el("span", { id: "editPack" }, " ", w("band.inPack", { title: within.title || plain(w("untitledPack")) })) : null),
    state === "live" || state === "shape" ? el("button", { type: "button", class: "btn", "data-testid": "edit-copy", title: plain(w("band.copyNote")), onclick: makeCopy }, w("band.copyGo"))
      : state === "step" && S.tab === "d" ? el("a", { class: "btn tint", href: inPack.href, "data-testid": "to-pack" }, w("band.goPack")) : null);
}

/** 変更を反映する: the corrected words go to the students' pages, under the same QR code; the answers stay. */
async function applyWords() {
  if (S.busy) return;
  runCheck();
  if (S.problems.length) {
    markAttempt();
    notify(t("sve.dist.fixFirst", { msg: plain(problemLine(S.problems[0])) }), { error: true });
    goTo(S.problems[0]);
    return;
  }
  const { sid } = liveOut(), here = () => !!liveOut() && S.out.sid === sid;
  let both = false, sent = null;
  /** Corrected on another device as well, meanwhile: the words of both go to the students. */
  const send = async (tries = 3) => {
    sent = clone(S.form);
    const form = cleanForm(sent), was = liveForm();
    try { return await withKey(sid, key => api.fixForm(sid, key, form, was)); } catch (e) {
      if (e.code !== "changed" || !tries) throw e;
      await wordDone();
      if (!here()) throw e;
      if (studentsHave(sid, e.body.form, e.body.now)) both = true;
      return send(tries - 1);
    }
  };
  S.busy = true;
  asked++;
  renderGo();
  try {
    const { form, now } = await send();
    fixKept(sid, form, LS, now);
    if (here()) {
      S.out = { ...S.out, mark: markOf(form), form };
      saveAsOut(sent);
      persist();
    }
    notify(w(both ? "band.appliedBoth" : "band.applied"));
  } catch (e) {
    S.busy = false;
    if (e.code === "bad_form") await checkLive();         // it is not what this page took it for
    notify(e.code === "bad_form" ? w(nextStep() === "new" ? "band.shape" : "band.again") : e.code === "changed" ? w("band.again") : isGone(e) ? goneText(e) : errorText(e), { error: true, link: goneLink(e) });
  }
  S.busy = false;
  renderOut();
  renderDist();
}

/** The survey as the server has it: its words may have been corrected on another device. */
let asked = 0;                                           // which question to the server was the last one: an older reply does not count
async function checkLive() {
  const o = liveOut(), mine = o && findSession(o.sid);
  if (!mine || !CONFIGURED || S.busy) return;
  const n = ++asked;
  let r;
  try { r = await withKey(o.sid, key => api.results(o.sid, key, NO_ITEMS, true)); } catch { return; }          // offline: the copy here will do
  updateSession(o.sid, { n: r.devices, expires_at: r.expires_at, closed: r.open ? 0 : 1 });
  await wordDone();
  if (!isObj(r.form) || !liveOut() || S.out.sid !== o.sid || n !== asked) return;
  if (studentsHave(o.sid, r.form, r.now)) notify(t("sve.draft.words"), { undo: true });
  renderOut();
  drawBar();
}

/** コピーを作る: what is on the page, as a draft of its own beside the one that is handed out. */
function makeCopy() {
  const o = S.out, form = clone(S.form), place = placeNow();
  const r = change(d => keepSurvey(d, { form: clone(form), place, copy: true }));
  forgetLib();
  setDraft(form, { savedId: r.ok ? r.value.entry.id : "", out: { sid: o.sid, at: o.at, mark: o.mark, copy: true }, place, prov: [...S.prov], bulk: S.bulk, msg: w("band.copied") });
}

// ---- the bar above (js/item-bar.js)

const bar = itemBar($("#itemBar"), { ids: { share: "tab-distribute" } });
/** This survey as a row of 授業・マイ教材 (for a step of a pack: the pack's). */
function rowNow() {
  const o = liveOut();
  return (o && (rowWhere(r => r.state === "live" && r.kind === PACK && r.steps.some(s => s.sid === o.sid)) || rowWhere(r => r.state === "live" && r.sid === o.sid)))
    || rowWhere(r => (S.savedId ? r.fid === S.savedId : r.key === "d:")) || newRow({ kind: SURVEY, exp: SURVEY, ...S.place });
}
const placeNow = () => { const { subject, topic } = rowNow(); return subject || topic ? { subject, topic, at: Date.now() } : null; };
let barShown = "";
function drawBar() {
  const row = rowNow(), o = liveOut(), mine = o && findSession(o.sid), pack = o && row.kind === PACK ? row : null, d = S.tab === "d";
  const as = newRow({ kind: S.form.quiz.on ? "quiz" : SURVEY, exp: SURVEY, title: S.form.title.replace(/\s+/g, " ").trim(), state: o ? "live" : "draft", sid: o ? o.sid : "", closed: !!(mine && mine.closed) });
  const inPack = o ? null : packDraft();
  const n = (mine && mine.n) || 0, key = JSON.stringify([row.key, row.subject, row.topic, pack && pack.title, inPack, as, n, d, lang()]);
  if (key === barShown) return;
  barShown = key;
  const pages = o ? pagesOf(pack || { ...as, key: "s:" + o.sid }) : null, stay = () => setTab("q");
  bar.draw({
    row, as, n, view: d ? "share" : "edit",
    to: { edit: stay, share: o && !d ? pages.share : goDistribute, results: !o ? "" : pack ? `${new URL("share.html", SITE_ROOT)}#open=${o.sid}&pack=${pack.sid}` : pages.results },
    within: pack ? { title: nameOfRow(pack), href: pages.edit } : inPack,
    moved: at => {
      if (row.key === "d:" || !row.key) {
        // Not among the saved ones: the place goes with the draft. It is stored a little later, so that the move can be undone
        S.place = { ...at, at: Date.now() };
        S.first = false;
        hist.note({ place: S.place });
        clearTimeout(saveTimer);
        saveTimer = setTimeout(persist, 9000);
      }
      forgetLib();
      drawBar();
    },
  });
  document.title = plain(`${w(d ? "share" : "edit")} | ${nameOfRow(as)} | ${t("site.page")}`);
}

const setValue = (input, v) => { if (input.value !== v) input.value = v; };
function renderSettings() {
  setValue($("#fTitle"), S.form.title);
  $("#fTitle").classList.toggle("is-prov", S.prov.has("form"));
  setValue($("#fDesc"), S.form.desc);
  $("#quizOn").checked = S.form.quiz.on;
  $("#quizShowBox").hidden = !S.form.quiz.on;
  for (const r of $$('input[name="quizShow"]')) r.checked = r.value === S.form.quiz.show;
  // A quiz is always sent whole, whatever was chosen for a survey
  $("#sendBox").hidden = S.form.quiz.on;
  $("#sendQuiz").hidden = !S.form.quiz.on;
  for (const r of $$('input[name="sendWay"]')) r.checked = r.value === (S.form.send === "end" ? "end" : "each");
  const on = hasSections();
  $("#firstSec").hidden = !on;
  if (on) $("#firstSec").textContent = t("sve.secNo", { n: 1, total: numbering().pages });
  if (document.activeElement !== $("#optDays")) setValue($("#optDays"), String(S.days));
  setValue($("#optTitle"), S.optTitle);
  growAll($("#formCard"));
  renderSummary();
}

/** The Questions tab shows the settings as small chips; each one opens the Settings tab at its place. */
function renderSummary() {
  const qs = S.form.items.filter(isQ);
  const same = qs.length && qs.every(q => q.vis === qs[0].vis) ? qs[0].vis : qs.length ? "" : S.bulk || "teacher";
  // Short words on the chips (one line on a PC); the full ones in their names
  const vis = same ? [p("sve.sum.vis." + same), p("sve.visBadge." + same)] : [p("sve.sum.visMixed"), p("sve.bulk.mixedShort")];
  const quiz = S.form.quiz.on ? [p("sve.sum.on"), p(S.form.quiz.show === "submit" ? "sve.sum.quizSubmit" : "sve.sum.quizTeacher")] : [p("sve.sum.off"), p("sve.sum.off")];
  const send = p(sendsLive(S.form) ? "sve.sum.send.each" : "sve.sum.send.end");
  const days = p("sve.sum.daysV", { n: S.days });
  const go = target => {
    setTab("s");
    const n = $(target);
    if (n) { n.scrollIntoView({ block: "center", behavior: motion() }); n.focus({ preventScroll: true }); }
  };
  const chip = (cls, key, [value, long], target, testid) => el("button", {
    type: "button", class: ("sve-sum-chip " + cls).trim(), "data-testid": testid, title: p("sve.sum.aria", { what: p(key + "Long"), value: long }),
    "aria-label": p("sve.sum.aria", { what: p(key + "Long"), value: long }), onclick: () => go(target),
  }, el("span", { class: "sve-sum-k" }, t(key)), el("span", { class: "sve-sum-v" }, value));
  $("#sumChips").replaceChildren(
    chip(S.form.quiz.on ? "on" : "", "sve.sum.quiz", quiz, "#quizOn", "sum-quiz"),
    chip("", "sve.sum.vis", vis, "#bulkVis button", "sum-vis"),
    chip("", "sve.sum.send", [send, send], S.form.quiz.on ? "#quizOn" : "#sendBox input:checked", "sum-send"),
    chip("", "sve.sum.days", [days, days], "#optDays", "sum-days"));
}

/** The menu of jump targets: the next section, each section, or sending the form.
 *  On the last page "next" is the end of the form, so it reads "submit" there. */
function jumpOptions(cur, last = false) {
  const secs = sectionItems(), nums = numbering();
  let chosen = cur === "submit" || secs.some(s => s.id === cur) ? cur : "next";
  if (last && chosen === "submit") chosen = "next";
  const opt = (value, text, sec = "") => el("option", { value, selected: value === chosen, dataset: sec ? { sec } : null }, text);
  const out = [opt("next", p(last ? "sve.jump.submit" : "sve.jump.next"))];
  out.push(...secs.map(s => opt(s.id, secLabel(s, nums.map.get(s.id)), s.id)));
  if (!last) out.push(opt("submit", p("sve.jump.submit")));
  return out;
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

/** Between the pages: a waiting page before the next one (on or off, with a line for the students), and where this page
 *  leads (as in Google Forms: "After section 1"). */
function flowRow(page, nums) {
  const last = page === nums.pages - 1, to = last ? null : sectionItems()[page], n = page + 2;
  const owner = () => (page === 0 ? S.form : sectionItems()[page - 1]);
  const sel = el("select", { class: "sve-flow-sel" }, jumpOptions(owner().next, last));
  sel.addEventListener("change", () => {
    const o = owner();
    if (sel.value === "next") delete o.next;
    else o.next = sel.value;
    changed();
  });
  const leads = el("label", { class: "sve-inline" }, el("span", {}, t("sve.flow.after", { n: page + 1 })), sel);
  if (!to) return el("div", { class: "sve-flow" }, leads);
  const on = el("input", { type: "checkbox", role: "switch", checked: to.wait === true, "data-testid": `sec-wait-${n}` });
  on.addEventListener("change", () => {
    if (on.checked) to.wait = true;
    else { delete to.wait; delete to.waitNote; }
    changed();
    const again = flowRow(page, numbering());
    row.replaceWith(again);
    again.querySelector(".sve-switch input").focus();
  });
  const row = el("div", { class: "sve-flow" + (to.wait ? " waits" : "") },
    el("label", { class: "sve-switch" }, on, el("span", {}, t("sve.wait.on", { n }))),
    leads,
    to.wait ? waitBox(to, n) : null);
  return row;
}
/** What the students see on the waiting page before section n, and how they get on. */
function waitBox(sec, n) {
  const note = el("input", { type: "text", maxlength: LIMITS.waitNote, value: str(sec.waitNote), placeholder: p("pack.wait.notePh"),
    "aria-label": p("sve.wait.noteOf", { n }), "data-testid": `sec-wait-note-${n}` });
  note.addEventListener("input", () => {
    if (note.value) sec.waitNote = note.value;
    else delete sec.waitNote;
    changed();
  });
  return el("div", { class: "sve-wait" },
    el("p", { class: "sve-wait-head" }, waitMark(), el("b", {}, t("lesson.wait.title"))),
    note,
    el("p", { class: "hint", text: t("sve.wait.how", { n }) }));
}

function renderBulk() {
  const qs = S.form.items.filter(isQ);
  const same = qs.length && qs.every(q => q.vis === qs[0].vis) ? qs[0].vis : "";
  // Questions that differ: no button is "on" (each question's own setting shows on its card).
  for (const b of $$("#bulkVis button")) b.setAttribute("aria-pressed", String(!!same && b.dataset.v === same));
  $("#bulkMixed").hidden = !(qs.length > 1 && !same);
}

function renderList() {
  const nums = numbering(), nodes = [];
  let page = 0;
  for (const it of S.form.items) {
    if (it.type === "section") nodes.push(flowRow(page++, nums));
    nodes.push(itemCard(it, nums));
  }
  if (page) nodes.push(flowRow(page, nums));
  $("#items").replaceChildren(...nodes);
  $("#emptyList").hidden = S.form.items.length > 0;
  // The limit is named once it is near
  $("#listCount").textContent = t(S.form.items.length >= LIMITS.items - 10 ? "sve.list.countMax" : "sve.list.count", { n: S.form.items.length, q: nums.questions, max: LIMITS.items });
  renderListTools();
  renderAddWhere();
  growAll($("#items"));
}
/** One control: "collapse all" while any card is open, else "expand all". */
function renderListTools() {
  const b = $("#foldToggle"), anyOpen = S.form.items.some(it => !S.folded.has(it.id));
  b.hidden = !S.form.items.length;
  b.dataset.fold = anyOpen ? "1" : "";
  b.textContent = t(anyOpen ? "sve.list.foldAll" : "sve.list.openAll");
}

function renderAddBar() {
  const full = S.form.items.length >= LIMITS.items;
  for (const b of [$("#addQ"), $("#addMore"), ...$$("[data-add]")]) b.disabled = full;
  if (full) closeMenus();
  renderAddWhere();
}
/** New items go after the selected one: say where, when that is not the end. */
function renderAddWhere() {
  const i = idx(S.cur), full = S.form.items.length >= LIMITS.items, box = $("#addWhere");
  box.replaceChildren();
  if (full) { box.textContent = t("sve.list.full", { n: LIMITS.items }); return; }
  if (i < 0 || i >= S.form.items.length - 1) return;
  // Phones have room only for the short form ("Q2 の後へ"); the long one is for wider screens
  const what = plain(itemName(S.form.items[i]));
  box.append(el("span", { class: "sve-where-long", text: t("sve.add.after", { what }) }),
    el("span", { class: "sve-where-short", text: t("sve.add.afterShort", { what }) }));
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

/** Draw one card again (after a change inside it) and put the focus back where it belongs. select: the whole text of
 *  that box is a guess, so typing replaces it. */
function refreshCard(id, focusSel = "", { select = false } = {}) {
  const old = cardOf(id), it = findItem(id);
  if (!old || !it) return;
  const card = itemCard(it, numbering());
  old.replaceWith(card);
  growAll(card);
  markCards(S.problems.filter(shown));
  if (focusSel) {
    const n = card.querySelector(focusSel);
    if (n && !n.disabled) {
      n.focus();
      // Back in a text box: the caret at the end (a new option's default label is selected instead, see optionRow).
      if (n.tagName === "INPUT" && n.type === "text" && !DEFAULT_LABEL.test(n.value)) n.setSelectionRange(select ? 0 : n.value.length, n.value.length);
    }
  }
}
/** fn draws cards again: the text box with the focus keeps it, and its caret. */
function withCaret(fn) {
  const a = document.activeElement, card = typingIn(a) ? a.closest(".sve-item") : null;
  const at = card ? [...card.querySelectorAll("input, textarea")].indexOf(a) : -1, sel = card && [a.selectionStart, a.selectionEnd];
  fn();
  const now = card && !card.isConnected ? document.getElementById(card.id) : null, again = now && now.querySelectorAll("input, textarea")[at];
  if (!again) return;
  again.focus({ preventScroll: true });
  try { again.setSelectionRange(sel[0], sel[1]); } catch { /* not a box with a caret */ }
}
function focusCard(id, sel = "") {
  const card = cardOf(id);
  if (!card) return;
  const n = (sel && card.querySelector(sel)) || card.querySelector(".sve-title") || card.querySelector(".sve-sum") || card.querySelector(".sve-type");
  if (n && !n.disabled) n.focus();
}

/** Text areas that hold one line of data (titles) or a few: they grow with the text where CSS cannot. */
function grow(ta) {
  if (SIZES || !ta.isConnected) return;
  ta.style.height = "auto";
  if (ta.scrollHeight) ta.style.height = ta.scrollHeight + 3 + "px";
}
const growAll = root => { if (!SIZES && root) for (const ta of root.querySelectorAll("textarea.sve-grow")) grow(ta); };

/** A text area that keeps one line (the form stores titles on one line): it wraps long text, but Enter
 *  adds no line break and pasted line breaks become spaces. */
function oneLine(ta, onText) {
  ta.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) e.preventDefault();
  });
  ta.addEventListener("input", () => {
    if (/[\r\n]/.test(ta.value)) {
      const at = ta.selectionStart;
      ta.value = ta.value.replace(/\r\n?|\n/g, " ");
      ta.setSelectionRange(at, at);
    }
    grow(ta);
    onText(ta.value);
  });
}

// ---------------------------------------------------------------- one item card

function itemCard(it, nums) {
  const folded = S.folded.has(it.id), q = isQ(it);
  const kind = q ? "kind-q" : it.type === "section" ? "kind-sec" : it.type === "text" ? "kind-text" : "kind-media";
  // A named group (not a <section>: sixty landmarks would bury the page's own in a screen reader's list).
  const card = el("div", {
    class: `sve-item card ${kind} t-${it.type}` + (folded ? " folded" : "") + (S.cur === it.id ? " cur" : ""),
    id: "it-" + it.id, role: "group", "aria-labelledby": "h-" + it.id,
    "data-testid": q ? "q-card-" + nums.map.get(it.id) : "item-card-" + (idx(it.id) + 1),
  });
  card.addEventListener("focusin", () => selectItem(it.id));
  card.addEventListener("pointerdown", () => selectItem(it.id));
  // A box typed in and then left: its problems may show now (see shown()).
  card.addEventListener("focusin", e => { if (e.target && e.target.dataset) delete e.target.dataset.typing; });
  card.addEventListener("input", e => { if (e.target && e.target.dataset) Object.assign(e.target.dataset, { edited: "1", typing: "1" }); });
  card.addEventListener("focusout", e => {
    const n = e.target;
    if (n && n.dataset && n.dataset.fix && n.dataset.edited) for (const code of n.dataset.fix.split(" ")) S.fresh.delete(it.id + ":" + code);
    setTimeout(renderCheck, 0);                         // after the focus has moved on
  });
  card.append(cardHead(it, nums, folded));
  if (folded) return card;
  card.append(el("div", { class: "sve-body" },
    ...titleField(it, nums), ...descField(it), addRow(it),
    q ? mediaBox(it) : null,
    ...settingsFor(it),
    q && S.form.quiz.on ? keyBox(it) : null,
    q && tellShown(it) ? tellBox(it) : null,
    q ? cardFoot(it) : null));
  return card;
}

function cardHead(it, nums, folded) {
  const named = isQ(it) || it.type === "section";
  const head = el("div", { class: "sve-head" },
    el("h3", { class: "sve-no" + (named ? "" : " sr-only"), id: "h-" + it.id }, itemName(it, nums)));
  if (folded) {
    head.append(el("button", { type: "button", class: "sve-sum", "aria-expanded": "false", "data-testid": "item-open", onclick: () => toggleFold(it.id, ".sve-type") },
      el("span", { class: "sve-sum-type" }, t("sv.type." + it.type)),
      el("span", { class: "sve-sum-title ugc" }, it.title.trim() || t(UNTITLED[it.type] || "sve.untitledQ")),
      isQ(it) && it.required ? el("span", { class: "sv-tag warn" }, t("sve.required")) : null,
      isQ(it) ? el("span", { class: "sv-tag info sve-visbadge" }, t("sve.visBadge." + it.vis)) : null));
  } else head.append(typeSelect(it, nums));
  head.append(actions(it, folded, nums));
  return head;
}

function actions(it, folded, nums) {
  const i = idx(it.id), last = S.form.items.length - 1, what = nameOf(it, nums);
  return el("div", { class: "sve-acts", role: "group", "aria-label": p("sve.act.groupOf", { what }) },
    iconBtn("up", p("sve.act.upOf", { what }), () => moveItem(it.id, -1), { disabled: i === 0, cls: "mv-up", testid: "item-up", keys: "moveUp" }),
    iconBtn("down", p("sve.act.downOf", { what }), () => moveItem(it.id, 1), { disabled: i === last, cls: "mv-down", testid: "item-down", keys: "moveDown" }),
    iconBtn("copy", p("sve.act.copyOf", { what }), () => duplicateItem(it.id), { disabled: S.form.items.length >= LIMITS.items, cls: "dup", testid: "item-copy", keys: "copy" }),
    iconBtn("trash", p("sve.act.deleteOf", { what }), () => removeItem(it.id), { cls: "del", testid: "item-delete", keys: "remove" }),
    iconBtn(folded ? "expand" : "collapse", p(folded ? "sve.act.expandOf" : "sve.act.collapseOf", { what }), () => toggleFold(it.id, ".fold"), { cls: "fold", expanded: !folded, testid: "item-fold" }));
}

function typeSelect(it, nums) {
  const opts = list => list.map(ty => el("option", { value: ty, selected: ty === it.type }, p("sv.type." + ty)));
  const s = el("select", { class: "sve-type", "aria-label": p("sve.typeOf", { what: nameOf(it, nums) }), "data-testid": "item-type" },
    el("optgroup", { label: p("sve.group.questions") }, opts(TYPES)),
    el("optgroup", { label: p("sve.group.blocks") }, opts(BLOCKS)));
  s.addEventListener("change", () => changeType(it.id, s.value));
  return s;
}

/** A box whose text is provisional (made by 構成から作る) is selected when entered, so typing replaces it.
 *  A click's mouseup would undo the selection. */
function selectProvisional(box, key) {
  let keep = false;
  box.addEventListener("focus", () => { keep = S.prov.has(key) && box.value !== ""; if (keep) box.select(); });
  box.addEventListener("mouseup", e => { if (keep) e.preventDefault(); keep = false; });
}

function titleField(it, nums = numbering()) {
  const ph = isQ(it) ? "sve.ph.question" : "sve.ph." + it.type;
  const ta = el("textarea", {
    class: "sve-title sve-grow" + (S.prov.has(it.id) ? " is-prov" : ""), rows: 1, maxlength: LIMITS.title, placeholder: p(ph),
    "aria-label": p(isQ(it) ? "sve.titleOfQ" : "sve.titleOfB", { what: nameOf(it, nums) }), "data-testid": "item-title",
  });
  ta.value = it.title;
  selectProvisional(ta, it.id);
  // An empty question title is allowed: a quiet note once the box has been visited (never on opening).
  const note = isQ(it) ? el("p", { class: "sve-soft sve-titlenote", dataset: { id: it.id }, hidden: !(S.titleSeen.has(it.id) && !it.title.trim()) }, t("sve.soft.noTitle")) : null;
  oneLine(ta, v => {
    it.title = v;
    S.prov.delete(it.id);
    ta.classList.remove("is-prov");
    if (note && v.trim()) note.hidden = true;
    if (it.type === "section") updateSecLabels(it);
    changed();
  });
  if (note) ta.addEventListener("blur", () => { S.titleSeen.add(it.id); note.hidden = !!it.title.trim(); });
  return [ta, note];
}

const descShown = it => !!str(it.desc) || S.descOpen.has(it.id) || it.type === "text";
function descField(it) {
  if (!descShown(it)) return [];
  const ta = el("textarea", { class: "sve-desc sve-grow", rows: 2, maxlength: LIMITS.desc, placeholder: p("sve.descPh"), "aria-label": p("sve.descOf", { what: nameOf(it) }), "data-testid": "item-desc" });
  ta.value = str(it.desc);
  ta.addEventListener("input", () => { it.desc = ta.value; grow(ta); changed(); });
  return [ta];
}

/** Small buttons for what is added on demand: the description, and a sound, picture or video (one kind). */
function addRow(it) {
  const what = nameOf(it);
  const pill = (key, label, cls, testid, onclick) => el("button", { type: "button", class: "sve-pill " + cls, "aria-label": label, "data-testid": testid, onclick }, t(key));
  const btns = [];
  if (!descShown(it)) btns.push(pill("sve.addDesc", p("sve.addDescOf", { what }), "sve-adddesc", "add-desc", () => { S.descOpen.add(it.id); refreshCard(it.id, ".sve-desc"); }));
  if (isQ(it) && !isObj(it.media)) {
    for (const kind of ADD_MEDIA) btns.push(pill("sve.media.add." + kind, p("sve.media.addOf." + kind, { what }), "sve-addmedia m-" + kind, "add-media-" + kind, () => addMedia(it, kind)));
  }
  return btns.length ? el("div", { class: "sve-addrow" }, btns) : null;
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
  if (it.type === "image" || it.type === "video") return urlFields(it, it.type);
  return [];                                              // sections: where they lead is set between the pages
}

function cardFoot(it) {
  const what = nameOf(it);
  const req = el("input", { type: "checkbox", role: "switch", checked: it.required, "aria-label": p(GRID_TYPES.includes(it.type) ? "sve.requiredRowsOf" : "sve.requiredOf", { what }), "data-testid": "item-required" });
  req.addEventListener("change", () => { it.required = req.checked; changed(); });
  const vis = el("select", { class: "sve-vis-sel", "aria-label": p("sve.visOf", { what }), "data-testid": "item-vis" }, VIS.map(v => el("option", { value: v, selected: it.vis === v }, p("sv.vis." + v))));
  vis.addEventListener("change", () => { it.vis = vis.value; changed(); renderBulk(); renderSummary(); });
  return el("div", { class: "sve-foot" },
    tellShown(it) ? null : el("button", { type: "button", class: "btn quiet sve-tell-add", "aria-label": p("sve.tell.addOf", { what }), "data-testid": "add-played", onclick: () => { S.tellOpen.add(it.id); refreshCard(it.id, ".sve-tell textarea"); } }, t("sve.tell.add")),
    el("label", { class: "sve-switch" }, req, el("span", {}, t(GRID_TYPES.includes(it.type) ? "sve.requiredRows" : "sve.required"))),
    el("label", { class: "sve-inline sve-vis" }, el("span", {}, t("sve.vis.label")), vis));
}

// ---- どんな音だったか: what the teacher plays in this question, for the figures of the results and the pictures to hand out.
// Students never get it (studentForm in js/survey/form.js). It is asked for near 結果の公開, away from what students read.

const rowName = (r, i) => str(r.label).trim() || p("sve.row.n", { n: i + 1 });
const tellShown = it => !!str(it.stimulus) || (it.rows || []).some(r => str(r.stimulus)) || S.tellOpen.has(it.id);
function tellBox(it) {
  const what = nameOf(it), rows = GRID_TYPES.includes(it.type) ? it.rows : [];
  const area = (o, name, testid, ph) => {
    const ta = el("textarea", { class: "sve-tell-text sve-grow", rows: 1, maxlength: LIMITS.stimulus, placeholder: ph, "aria-label": name, "data-testid": testid });
    ta.value = str(o.stimulus);
    ta.addEventListener("input", () => { if (ta.value.trim()) o.stimulus = ta.value; else delete o.stimulus; grow(ta); changed(); });
    return ta;
  };
  return el("div", { class: "sve-tell", role: "group", "aria-label": p("sve.tell.of", { what }) },
    el("p", { class: "sve-sub2" }, t("sve.tell.head")),
    el("p", { class: "hint" }, t("sve.tell.note")),
    area(it, p("sve.tell.of", { what }), "played", p(rows.length ? "sve.tell.whole" : "sve.tell.ph")),
    rows.length ? el("ol", { class: "sve-tell-rows" }, rows.map((r, i) => el("li", { dataset: { tell: r.id } },
      el("span", { class: "ugc" }, rowName(r, i)), area(r, p("sve.tell.of", { what: partName(it, "rows", i) }), "played-" + (i + 1), i ? "" : p("sve.tell.ph"))))) : null);
}

// ---- options, rows and columns

function choiceBox(it) {
  const jumps = it.type !== "checkbox" && hasSections() && isObj(it.goto);
  const what = nameOf(it);
  const ol = el("ol", { class: `sve-opts mark-${it.type}`, dataset: { list: "options" }, "aria-label": p("sve.opt.listOf", { what }) });
  it.options.forEach((o, i) => ol.append(optionRow(it, "options", o, i, jumps)));
  if (it.other && it.type !== "dropdown") ol.append(otherRow(it, jumps));
  const tools = el("div", { class: "row sve-opt-tools" },
    el("button", {
      type: "button", class: "btn quiet sve-add-opt", disabled: it.options.length >= LIMITS.options, "aria-label": p("sve.opt.addOf", { what }),
      "data-testid": "opt-add", dataset: { fix: "no_options too_many_options bad_option" }, onclick: () => addListItem(it, "options"),
    }, t("sve.opt.add")),
    it.type !== "dropdown" && !it.other
      ? el("button", { type: "button", class: "btn quiet", "aria-label": p("sve.opt.addOtherOf", { what }), "data-testid": "opt-add-other", onclick: () => { it.other = true; changed(); refreshCard(it.id, ".sve-opt.other .rm"); } }, t("sve.opt.addOther"))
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

/** One option (or row, or column): the mark, the label, then its quiz answer and jump, then ↑ ↓ ×.
 *  The arrows and × stay at the end of the label's line; on phones the answer and jump go below it. */
function optionRow(it, list, o, i, jumps = false) {
  const n = it[list].length, w = LIST_WORD[list], what = partName(it, list, i);
  const input = el("input", { type: "text", class: "sve-opt-label", value: o.label, maxlength: LIMITS.label, placeholder: p(`sve.${w}.n`, { n: i + 1 }), "aria-label": what, "data-testid": `${w}-${i + 1}` });
  input.addEventListener("input", () => {
    o.label = input.value;
    changed();
    if (list === "options") return;
    refreshGridKey(it);
    const told = list === "rows" && cardOf(it.id).querySelector(`[data-tell="${o.id}"] > span`);
    if (told) told.textContent = rowName(o, i);
  });
  // A default label ("Option 2") is selected, so typing replaces it. A click's mouseup would undo the selection.
  let keep = false;
  input.addEventListener("focus", () => { keep = DEFAULT_LABEL.test(input.value); if (keep) input.select(); });
  input.addEventListener("mouseup", e => { if (keep) e.preventDefault(); keep = false; });
  input.addEventListener("keydown", e => listKeys(e, it, list, o.id, input));
  input.addEventListener("paste", e => pasteList(e, it, list, o.id, input));
  const extra = el("span", { class: "sve-opt-x" },
    list === "options" && S.form.quiz.on ? keyToggle(it, o, i) : null,
    list === "options" && jumps ? gotoSelect(it, o.id, p("sve.jump.forOf", { what })) : null);
  // ↑ ↓ × only when there is something to move or remove; an arrow at either end keeps its place, unseen.
  const acts = n > 1 ? el("span", { class: "sve-opt-acts" },
    iconBtn("up", p("sve.act.upOf", { what }), () => moveListItem(it, list, o.id, -1), { disabled: i === 0, cls: "mv-up" + (i === 0 ? " is-end" : "") }),
    iconBtn("down", p("sve.act.downOf", { what }), () => moveListItem(it, list, o.id, 1), { disabled: i === n - 1, cls: "mv-down" + (i === n - 1 ? " is-end" : "") }),
    iconBtn("x", p("sve.act.deleteOf", { what }), () => removeListItem(it, list, o.id), { cls: "rm", testid: `${w}-${i + 1}-delete` })) : null;
  // (Built with el(), which leaves out the missing parts: append() would write "null" for them.)
  return el("li", { class: "sve-opt", dataset: { opt: o.id } },
    el("span", { class: "sve-mark", "aria-hidden": "true" }, list === "options" && it.type === "dropdown" ? `${i + 1}.` : ""),
    input,
    extra.childNodes.length ? extra : null,
    acts);
}

function otherRow(it, jumps) {
  const what = p("sve.opt.otherOf", { what: nameOf(it) });
  const extra = jumps ? el("span", { class: "sve-opt-x" }, gotoSelect(it, "~", p("sve.jump.forOf", { what }))) : null;
  return el("li", { class: "sve-opt other" },
    el("span", { class: "sve-mark", "aria-hidden": "true" }),
    el("span", { class: "sve-other-label" }, t("sve.opt.other")),
    extra,
    el("span", { class: "sve-opt-acts" }, iconBtn("x", p("sve.act.deleteOf", { what }), () => {
      delete it.other;
      if (isObj(it.goto)) delete it.goto["~"];
      changed();
      refreshCard(it.id, ".sve-add-opt");
    }, { cls: "rm" })));
}

/** Enter goes on to the next option, a new one if need be (as in Google Forms); Backspace in an empty one removes it. */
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

/**
 * An option, row or column after this one (afterId), or at the end. It starts with the label that comes next where those
 * before it make that clear (1番, 2番 → 3番; survey/series.js), else with 「選択肢 3」; typing replaces either. The one
 * below is used first while it still has the label it was made with (a grid starts with two rows).
 */
function addListItem(it, list, afterId = "") {
  const arr = it[list], max = LIST_MAX[list];
  const at = afterId ? arr.findIndex(x => x.id === afterId) + 1 : arr.length;
  const below = afterId && arr[at] && DEFAULT_LABEL.test(arr[at].label) ? arr[at] : null;
  if (!below && arr.length >= max) { notify(t("sve.opt.full", { n: max })); return; }
  const o = below || { id: newId(listIds(it), 3), label: p(`sve.${LIST_WORD[list]}.n`, { n: arr.length + 1 }) };
  const g = nextLabel(arr.slice(0, at).map(x => x.label));
  const guess = g && g.text.length <= LIMITS.label && !arr.some(x => x.label.trim() === g.text.trim()) ? g : null;
  if (guess) o.label = guess.text;
  if (!below) arr.splice(at, 0, o);
  if (guess || !below) changed();
  refreshCard(it.id, listSel(list, o.id) + " .sve-opt-label", { select: !!guess && !guess.open });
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
  if (lines.length > room) notify(t("sve.opt.full", { n: max }));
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
  const nums = numbering(), last = nums.page.get(it.id) === nums.pages - 1;
  const s = el("select", { class: "sve-goto", "aria-label": label }, jumpOptions(isObj(it.goto) ? it.goto[k] : null, last));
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
    const what = nameOf(it);
    const ol = el("ol", { class: `sve-opts mark-${list}`, dataset: { list }, "aria-label": p(list === "rows" ? "sve.grid.rowsOf" : "sve.grid.colsOf", { what }) });
    it[list].forEach((o, i) => ol.append(optionRow(it, list, o, i)));
    return el("div", { class: "sve-gridside" },
      el("p", { class: "sve-sub2", "aria-hidden": "true" }, t(list === "rows" ? "sve.grid.rows" : "sve.grid.cols")),
      ol,
      el("div", { class: "row" }, el("button", {
        type: "button", class: "btn quiet", disabled: it[list].length >= LIST_MAX[list], "aria-label": p(`sve.${LIST_WORD[list]}.addOf`, { what }),
        "data-testid": `${LIST_WORD[list]}-add`, dataset: { fix: "no_options too_many_options bad_option" }, onclick: () => addListItem(it, list),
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

/** A question may show a picture, play pure tones or a sound file, or embed a YouTube video (one of them). */
function addMedia(it, kind) {
  it.media = kind === "tone" ? { kind, tones: [{ ...NEW_TONE }], gap: 400 } : { kind, src: "" };
  if (kind !== "tone") S.fresh.add(it.id + ":bad_media");    // an empty address is not an error yet
  changed();
  refreshCard(it.id, kind === "tone" ? ".sve-tone input" : ".sve-url");
}
function removeMedia(it) {
  delete it.media;
  S.fresh.delete(it.id + ":bad_media");
  changed();
  refreshCard(it.id, ".sve-addmedia");
  notify(t("sve.media.removed"), { undo: true });
}

function mediaBox(it) {
  const m = isObj(it.media) ? it.media : null;
  if (!m) return null;
  const known = MEDIA_KINDS.includes(m.kind);
  const box = el("div", { class: "sve-media m-" + m.kind },
    el("div", { class: "sve-media-head" },
      el("span", { class: "sve-sub2" }, known ? t("sve.media." + m.kind) : m.kind),
      iconBtn("x", p("sve.media.removeOf", { what: nameOf(it) }), () => removeMedia(it), { cls: "rm", testid: "media-remove" })));
  if (["image", "audio", "video"].includes(m.kind)) box.append(...urlFields(m, m.kind));
  if (m.kind === "tone") box.append(...toneFields(it, m));
  return box;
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

/** Pure tones: one row per tone on a PC (with the column names above), one small card per tone on phones. */
function toneFields(it, m) {
  const n = m.tones.length;
  const head = el("div", { class: "sve-tone-head", "aria-hidden": "true" },
    el("span", {}), ...["f", "ms", "db", "label"].map(k => el("span", {}, t("sve.tone." + k))), el("span", {}));
  const rows = m.tones.map((x, i) => {
    const no = `tone-${it.id}-${i}`;
    const f = el("input", { type: "number", class: "sve-num", min: 20, max: 20000, step: "any", inputmode: "decimal", value: x.f != null ? x.f : "", dataset: { fix: "bad_media" } });
    f.addEventListener("input", () => { const s = f.value.trim(); x.f = s === "" ? null : Number(s); changed(); });
    const label = el("input", { type: "text", class: "sve-tlabel", maxlength: 20, value: Array.isArray(m.labels) ? str(m.labels[i]) : "", placeholder: p("sve.tone.labelPh", { x: String.fromCharCode(65 + i) }), "data-testid": `tone-${i + 1}-label` });
    label.addEventListener("input", () => setToneLabel(m, i, label.value));
    const field = (k, control) => el("label", { class: "sve-tf" }, el("span", { class: "sve-tl" }, t("sve.tone." + k)), control);
    return el("div", { class: "sve-tone", role: "group", "aria-labelledby": no },
      el("span", { class: "sve-tone-no", id: no }, t("sve.tone.n", { n: i + 1 })),
      field("f", f),
      field("ms", intInput(x, "ms", 20, 5000, 500, "", 10, "numeric")),
      field("db", intInput(x, "db", -60, 0, -20, "", 1)),
      field("label", label),
      n > 1 ? iconBtn("x", p("sve.act.deleteOf", { what: p("sve.tone.nOf", { what: nameOf(it), n: i + 1 }) }), () => removeTone(it, m, i), { cls: "rm", testid: `tone-${i + 1}-delete` }) : el("span", { class: "sve-icon-gap", "aria-hidden": "true" }));
  });
  const add = el("button", {
    type: "button", class: "btn quiet sve-addtone", disabled: n >= LIMITS.tones, "data-testid": "tone-add", "aria-label": p("sve.tone.addOf", { what: nameOf(it) }),
    onclick: () => {
      m.tones.push({ ...m.tones[n - 1] });
      if (Array.isArray(m.labels)) m.labels.push("");
      changed();
      refreshCard(it.id, `.sve-tone:nth-child(${n + 2}) input`);
    },
  }, t("sve.tone.add"));
  const play = el("button", { type: "button", class: "btn sve-play", "data-testid": "tone-play", onclick: e => playTones(m, e.currentTarget) }, t("sv.media.play"));
  return [
    el("div", { class: "sve-tones" }, head, rows),
    el("div", { class: "row sve-tone-tools" }, add, labelled(t("sve.tone.gap"), intInput(m, "gap", 0, 3000, 400, "", 10, "numeric")), play),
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
  refreshCard(it.id, `.sve-tone:nth-child(${Math.min(i + 1, m.tones.length) + 1}) input`);
}

// Listening to tones while writing, made the same way as on the student page (survey/media.js):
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
  const pts = el("input", { type: "number", class: "sve-num", min: 0, max: 100, step: 1, inputmode: "numeric", value: k.points != null ? k.points : 1, "aria-label": p("sve.key.pointsOf", { what: nameOf(it) }), "data-testid": "key-points" });
  pts.addEventListener("input", () => {
    const s = pts.value.trim(), n = Number(s), key = ensureKey(it);
    if (s === "" || !Number.isFinite(n)) delete key.points;
    else key.points = n;
    changed();
  });
  pts.addEventListener("change", () => { const key = ensureKey(it); key.points = clampInt(key.points, 0, 100, 1); pts.value = key.points; changed(); });
  const explain = el("textarea", { class: "sve-explain sve-grow", rows: 2, maxlength: LIMITS.explain, placeholder: p("sve.key.explainPh"), "aria-label": p("sve.key.explainOf", { what: nameOf(it) }), "data-testid": "key-explain" });
  explain.value = str(k.explain);
  explain.addEventListener("input", () => {
    const key = ensureKey(it);
    if (explain.value.trim()) key.explain = explain.value;
    else delete key.explain;
    grow(explain);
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

/** "Right" beside each option: one for radio buttons and dropdowns, any number for checkboxes.
 *  Its width does not change when it is on (the check mark has its place either way). */
function keyToggle(it, o, i) {
  const multi = it.type === "checkbox";
  const isOn = id => { const a = isObj(it.key) ? it.key.answer : null; return multi ? Array.isArray(a) && a.includes(id) : a === id; };
  const b = el("button", { type: "button", class: "sve-key", "aria-pressed": String(isOn(o.id)), "aria-label": p("sve.key.markOf", { what: partName(it, "options", i) }), "data-testid": `key-${i + 1}`, dataset: { opt: o.id } }, t("sve.key.right"));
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
    const name = p("sve.key.acceptedOf", { what: nameOf(it), n: i + 1 });
    const inp = el("input", { type: "text", class: "sve-opt-label", maxlength: LIMITS.short, value: str(s), "aria-label": name, "data-testid": `accepted-${i + 1}` });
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
      shown.length > 1 ? el("span", { class: "sve-opt-acts" }, iconBtn("x", p("sve.act.deleteOf", { what: name }), () => removeAccepted(it, i), { cls: "rm" })) : null));
  });
  return el("div", { class: "sve-acceptedbox" },
    el("p", { class: "sve-sub2", "aria-hidden": "true" }, t("sve.key.accepted")),
    ol,
    el("div", { class: "row" }, el("button", { type: "button", class: "btn quiet", disabled: shown.length >= LIMITS.accepted, "data-testid": "accepted-add", onclick: () => addAccepted(it, shown.length - 1) }, t("sve.key.addAccepted"))),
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
        const box = el("input", { type: "checkbox", checked: on, "aria-label": p("sve.key.cellOf", { what: nameOf(it), row: name(r, "row", i), col: name(c, "col", j) }) });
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
  closeMenus();
  if (S.form.items.length >= LIMITS.items) { notify(t("sve.list.full", { n: LIMITS.items })); return; }
  const it = blankItem(type, itemIds(), lang());
  if (isQ(it) && S.bulk) it.vis = S.bulk;
  if (type === "image" || type === "video") S.fresh.add(it.id + ":bad_media");   // not an error until typed in
  const i = idx(S.cur), at = i >= 0 ? i + 1 : S.form.items.length, guess = titleAfter(it, at);
  if (guess) it.title = guess.text;
  S.form.items.splice(at, 0, it);
  S.cur = it.id;
  changed();
  setTab("q");
  renderStructure();
  const card = cardOf(it.id);
  card.scrollIntoView({ block: "center", behavior: motion() });
  const first = card.querySelector(type === "image" || type === "video" ? ".sve-url" : ".sve-title");
  if (first) first.focus({ preventScroll: true });
  if (first && guess) first.setSelectionRange(guess.open ? guess.text.length : 0, guess.text.length);
  say(t("sve.added", { what: plain(itemName(it)) }));
}
/** The title of a new question or section, where the titles before it make it clear (survey/series.js): a number in front
 *  (② …), or a short title like those of the same kind (1番, 2番 → 3番). As with new options, typing replaces it. */
function titleAfter(it, at) {
  if (!isQ(it) && it.type !== "section") return null;
  const before = S.form.items.slice(0, at).filter(x => (isQ(it) ? isQ(x) : x.type === it.type)).slice(-3);
  const g = nextLabel(before.map(x => x.title), { alone: false });
  if (!g || g.text.length > LIMITS.title || titled(g.text)) return null;
  return g.open || (g.text.length <= 12 && before.slice(-2).every(x => x.type === it.type)) ? g : null;
}
const titled = s => S.form.items.some(x => x.title.trim() === s.trim());

function removeItem(id) {
  const i = idx(id);
  if (i < 0) return;
  const it = S.form.items[i], name = plain(itemName(it));
  S.form.items.splice(i, 1);
  if (it.type === "section") pruneJumps();
  for (const set of [S.folded, S.descOpen, S.tellOpen]) set.delete(id);
  if (S.cur === id) S.cur = "";
  changed();
  renderStructure();
  // The next card's first control
  const next = S.form.items[i] || S.form.items[i - 1];
  if (next) focusCard(next.id, ".sve-sum, .sve-type");
  else $("#addQ").focus();
  notify(t("sve.deleted", { what: name }), { undo: true });
}

/** A copy right below, with new ids for the item and its options, rows and columns. */
function duplicateItem(id) {
  const i = idx(id);
  if (i < 0) return;
  if (S.form.items.length >= LIMITS.items) { notify(t("sve.list.full", { n: LIMITS.items })); return; }
  const it = clone(S.form.items[i]);
  it.id = newId(itemIds());
  if (tellShown(S.form.items[i])) S.tellOpen.add(it.id);
  // 「1番の音は…」 copied asks about 2番の音, unless there is such a question already (survey/series.js)
  const title = copiedTitle(S.form.items.slice(0, i + 1).filter(x => (isQ(it) ? isQ(x) : x.type === it.type)).map(x => x.title));
  if (title && title.length <= LIMITS.title && !titled(title)) {
    it.title = title;
    // … and what was played is another sound: the note of the first one would be wrong in the results
    for (const x of [it, ...(it.rows || [])]) delete x.stimulus;
  }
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
  // A grid's order of results (resRows, js/survey/form.js) names its rows too: without this the copy would lose it.
  if (Array.isArray(it.resRows)) it.resRows = it.resRows.map(o => (isObj(o) ? { ...o, id: row(o.id) } : o));
  if (S.descOpen.has(id)) S.descOpen.add(it.id);
  for (const k of [...S.fresh]) if (k.startsWith(id + ":")) S.fresh.add(it.id + k.slice(id.length));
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
function foldToggle() {
  const fold = !!$("#foldToggle").dataset.fold;
  S.folded = new Set(fold ? S.form.items.map(it => it.id) : []);
  renderList();
  runCheck();
  $("#foldToggle").focus();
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
      if (str(old.stimulus)) it.stimulus = old.stimulus;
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
    if (!it.src) S.fresh.add(id + ":bad_media");
  }
  S.form.items[i] = it;
  if (old.type === "section") pruneJumps();
  changed();
  if (old.type === "section" || type === "section" || isQ(old) !== isQ(it)) renderStructure();
  else { refreshCard(id); renderBulk(); renderSummary(); runCheck(); }
  focusCard(id, ".sve-type");
  notify(t("sve.typeChanged", { type: p("sv.type." + type) }), { undo: true });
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
  const qs = S.form.items.filter(isQ);
  S.bulk = v;
  for (const q of qs) q.vis = v;
  changed();
  renderBulk();
  renderList();
  renderSummary();
  runCheck();
  const vis = p("sv.vis." + v);
  if (qs.length) notify(t("sve.bulk.done", { n: qs.length, vis }), { undo: true });
  else notify(t("sve.bulk.later", { vis }));
}

// ---------------------------------------------------------------- the add menus (in the dock)

const MENU = { type: ["#addQ", "#typeMenu", TYPES], more: ["#addMore", "#moreMenu", BLOCKS] };
const CHORD_TYPES = ["section", "text", "image", "video"];   // added with ⌘/Ctrl + I and a second key (survey/keys.js)
function fillMenu(name) {
  const [, box, list] = MENU[name];
  $(box).replaceChildren(...list.map(type => {
    const b = el("button", { type: "button", class: "sve-menu-item", "data-testid": "add-type-" + type, onclick: () => addItem(type) },
      el("span", {}, t("sv.type." + type)), CHORD_TYPES.includes(type) ? chips("add:" + type) : null);
    if (CHORD_TYPES.includes(type)) markKeys(b, p("sv.type." + type), "add:" + type);
    return b;
  }));
  if (name === "type") $(box).append(el("button", { type: "button", class: "sve-menu-item sve-menu-past", "aria-haspopup": "dialog", "data-testid": "add-from-past", onclick: () => { closeMenus(); past.open({ from: $("#addQ") }); } },
    el("span", {}, t("sve.past.menu"))));
  $(box).append(menuKeys());
}
function openMenu(name) {
  closeMenus();
  closePanels();
  const [btn, box] = MENU[name];
  fillMenu(name);
  $(box).hidden = false;
  // Between the tabs and the button: on a low screen it scrolls
  $(box).style.maxHeight = `${Math.max(140, $(btn).getBoundingClientRect().top - Math.max(0, $(".sve-tabbar").getBoundingClientRect().bottom) - 14)}px`;
  $(btn).setAttribute("aria-expanded", "true");
  S.menu = name;
  $(box + " button").focus();
}
function closeMenus(refocus = false) {
  if (!S.menu) return;
  const [btn, box] = MENU[S.menu];
  $(box).hidden = true;
  $(btn).setAttribute("aria-expanded", "false");
  S.menu = "";
  if (refocus) $(btn).focus();
}

// ---------------------------------------------------------------- the toolbar panel (開く・取り込む ▾)

const PANEL = { open: ["#openBtn", "#openPanel"] };
function togglePanel(name) {
  const was = S.panel === name;
  closePanels();
  closeMenus();
  if (was) return;
  const [btn, box] = PANEL[name];
  S.panel = name;
  S.renaming = S.deleting = S.moving = S.rowMore = S.subjMode = "";
  S.subjView = viewSubject();
  S.allSaved = S.subjMore = false;
  renderSaved();
  $(box).hidden = false;
  $(box).scrollTop = 0;
  // Low on a small screen: the page goes up first, so that there is room for it
  const low = $(btn).getBoundingClientRect().bottom + Math.min(460, innerHeight - 80) - innerHeight;
  if (low > 0) scrollBy(0, Math.min(low, Math.max(0, $(btn).getBoundingClientRect().top - 12)));
  placePanel($(box));
  $(btn).setAttribute("aria-expanded", "true");
  ($("#savedList .sve-open") || $("#fileOpenBtn")).focus({ preventScroll: true });
}
/** The panel hangs from its button; where the button is far to the right (phones, English words), it moves left
 *  so that it stays on the screen (16 px from each side at most). It ends above the lower edge of the window: what
 *  does not fit is scrolled to inside it. */
function placePanel(box) {
  box.style.left = "";
  const r = box.getBoundingClientRect(), room = document.documentElement.clientWidth - 16;
  const over = r.left + box.offsetWidth - room;            // (its own width: it is still growing, css/feel.css)
  if (over > 0) box.style.left = `${-Math.min(over, Math.max(0, r.left - 16))}px`;
  box.style.maxHeight = `${Math.max(260, Math.floor(innerHeight - r.top - 12))}px`;
}
function closePanels(refocus = false) {
  if (!S.panel) return;
  const [btn, box] = PANEL[S.panel];
  $(box).hidden = true;
  $(btn).setAttribute("aria-expanded", "false");
  S.panel = "";
  if (refocus) $(btn).focus();
}

// ---------------------------------------------------------------- start points: presets, saved copies, files, imports, copies

/**
 * Something else takes the draft's place: what is written here is kept among the saved surveys first, so that nothing that
 * was made is lost. → "kept" | "there" (nothing to keep: empty, deleted, saved or handed out as it is) | "" (it cannot be kept).
 */
function putAway() {
  const lib = readLib(), e = findSurvey(lib, S.savedId);
  if (S.gone || isBlank(S.form) || (e ? JSON.stringify(e.form) === JSON.stringify(S.form) : !onlyHere(S, { lib, kept: readKept() }))) return "there";
  const r = change(d => keepSurvey(d, { id: e ? e.id : "", form: clone(S.form), place: S.place, copy: !!(S.out && S.out.copy) }));
  forgetLib();
  if (!r.ok) return "";
  S.savedId = r.value.entry.id;
  S.base = JSON.stringify(S.form);
  hist.note(step());                                     // Undo brings it back as what it is now: one of the saved ones
  return "kept";
}

/** Put another form in place of the draft. open(kept): what putAway says. It asks only when the draft cannot be kept. */
function replaceDraft(open) {
  const kept = putAway();
  if (kept) { open(kept); return; }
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
    if (S.askFrom && S.askFrom.isConnected && S.askFrom !== document.body) S.askFrom.focus();
    return;
  }
  if (open) open("there");
}

/** The new form takes the draft's place; the old draft can still be brought back with Undo.
 *  prov: ids of items whose title is provisional ("form" for the survey title); out: the handout it is, or is a copy of;
 *  place: the subject and week it is for (without it: those of the draft before, as something new for the same class). */
function setDraft(form, { savedId = "", msg = "", bulk = "", created = 0, prov = [], out = null, place = savedId ? null : placeNow() } = {}) {
  const ids = itemIdsOf(form);
  Object.assign(S, {
    doc: ++docs, form, savedId, base: JSON.stringify(form), out, place, first: false, bulk: VIS.includes(bulk) ? bulk : "", created: created || Date.now(), cur: "", problems: [],
    prov: new Set((Array.isArray(prov) ? prov : []).filter(x => x === "form" || ids.has(x))),
  });
  for (const set of [S.folded, S.descOpen, S.tellOpen, S.fresh, S.titleSeen]) set.clear();
  commit();
  persist();
  setTab("q");
  renderAll();
  scrollTo(0, 0);
  $("#fTitle").focus();
  if (msg) notify(msg, { undo: true });
}
const itemIdsOf = form => new Set((isObj(form) && Array.isArray(form.items) ? form.items : []).map(it => it && it.id));

/**
 * The draft's own survey edited elsewhere (an AI agent's update): the form changes in place, and the rest stays —
 * the saved copy it belongs to (so 保存 saves over that copy and the state reads 「保存後に変更あり」), its settings
 * for handing out, the tab and the selected item when it is still there. Undo brings back what was there.
 * A provisional text (構成から作る) stays provisional only where the agent left it as it was.
 */
function updateDraft(form, msg) {
  const before = new Map(S.form.items.map(it => [it.id, it.title]));
  const titleOf = new Map(form.items.map(it => [it.id, it.title]));
  const titleKept = S.form.title === form.title;
  S.prov = new Set([...S.prov].filter(k => (k === "form" ? titleKept : titleOf.has(k) && titleOf.get(k) === before.get(k))));
  S.form = form;
  if (S.cur && !titleOf.has(S.cur)) S.cur = "";
  S.problems = [];
  commit();
  persist();
  renderAll();
  scheduleCheck();
  notify(msg, { undo: true });
}

/** 新規作成: an empty survey in place of the draft, with the usual settings for handing out, for the same week (or for `at`:
 *  js/workspace.js placeAt). Undo brings the draft back, its settings for handing out included. */
function startNew({ at = "" } = {}) {
  closePanels();
  closeMenus();
  const place = at ? placeAt(readAll(), at, madeWords(), false) : placeNow(), title = cleanName(S.form.title) || p("sve.untitled"), blank = isBlank(S.form);
  replaceDraft(kept => {
    Object.assign(S, { days: DAYS.dflt, optTitle: "", optLang: lang(), optLangSet: false });
    setDraft(blankForm(lang()), { msg: blank ? "" : kept === "kept" ? t("sve.new.kept", { title }) : t("sve.new.done"), place: place && { ...place, at: Date.now() } });
    S.first = at === "first" && !place;
  });
}

/** A preset of 構成から作る (survey/presets.js), or a form made there, in place of the draft. */
function startForm(form, prov, msg) {
  const { form: f } = normalize(form);
  // normalize keeps valid ids, so the provisional ones still point at their items
  replaceDraft(() => setDraft(f, { msg, prov }));
}
const startPreset = (id, name) => {
  const r = presetForm(id, lang());
  startForm(r.form, r.prov, t("sve.build.done", { name }));
};

/**
 * Questions from elsewhere (a CSV file, an AI answer, a past survey) after the draft's items, or after the selected
 * one (after). Ids that the draft uses already get new ones (and the jumps among the added items follow them); what
 * does not fit (LIMITS.items) is left out. quiz: turn quiz marking on (the added items have answers). Undo takes it
 * all back. Returns how many items were added.
 */
function appendItems(raw, { quiz = false, msg = "", title = "", after = false } = {}) {
  const { form: tmp } = normalize({ items: Array.isArray(raw) ? raw : [] });
  // A draft with nothing typed in yet gives way to what comes in; under a title, its empty first question does.
  const blank = isBlank(S.form), bare = isBare(S.form);
  const taken = bare ? new Set() : itemIds(), ren = new Map();
  for (const it of tmp.items) {
    if (taken.has(it.id)) { const nid = newId(taken); ren.set(it.id, nid); it.id = nid; }
    taken.add(it.id);
  }
  const map = v => (ren.has(v) ? ren.get(v) : v);
  for (const it of tmp.items) {
    if (typeof it.next === "string") it.next = map(it.next);
    if (isObj(it.goto)) for (const k of Object.keys(it.goto)) it.goto[k] = map(it.goto[k]);
  }
  const room = Math.max(0, LIMITS.items - (bare ? 0 : S.form.items.length));
  const add = tmp.items.slice(0, room);
  if (!add.length) { notify(t(tmp.items.length ? "sve.list.full" : "sve.imp.none", { n: LIMITS.items }), { error: true }); return 0; }
  if (S.bulk) for (const it of add) if (isQ(it)) it.vis = S.bulk;
  for (const it of add) if (!isQ(it) && (it.type === "image" || it.type === "video") && !str(it.src).trim()) S.fresh.add(it.id + ":bad_media");
  const at = after ? idx(S.cur) : -1;
  if (bare) {
    S.form.items = add;
    S.folded.clear();
    S.prov = new Set([...S.prov].filter(k => k === "form" && !blank));
    if (str(title).trim() && !S.form.title.trim()) S.form.title = [...str(title).replace(/\s+/g, " ").trim()].slice(0, LIMITS.title).join("");
  } else S.form.items.splice(at >= 0 ? at + 1 : S.form.items.length, 0, ...add);
  if (quiz) S.form.quiz.on = true;
  pruneJumps();
  S.cur = add[add.length - 1].id;
  changed();
  setTab("q");
  renderAll();
  const first = cardOf(add[0].id);
  if (first) { first.scrollIntoView({ block: "start", behavior: motion() }); focusCard(add[0].id); }
  const left = tmp.items.length - add.length;
  notify(msg || (left ? t("sve.imp.addedSome", { n: add.length, left }) : t("sve.imp.added", { n: add.length })), { undo: true });
  return add.length;
}

// ---- saved copies (this browser), by subject (survey/saved.js)

// The browser's storage (js/device.js), or one that forgets on reload where the browser blocks it
const LS = (() => {
  try { const s = teacherStorage(); s.getItem(LIB_KEY); return s; } catch { return memoryStorage(); }
})();
let libCache = null;
let saveWhy = "";      // why the last saveToList failed: "subjects_full" | "subject_full" | "no_room"
/** The library: read once (the list of older pages taken in), then kept until it is written or another tab
 *  changes it. Callers may change it in place and then write it; whatever is not written is read again. */
function readLib() {
  if (libCache) return libCache;
  const { lib, migrated } = readLibrary(LS, { firstName: p("sve.subj.first") });
  if (migrated && writeLibrary(lib, LS)) removeOld(LS);
  return (libCache = lib);
}
/** Store the library; false when the browser refuses (it is read again then, as it was). */
function writeLib(lib) {
  const ok = writeLibrary(lib, LS);
  libCache = null;
  return ok;
}
const forgetLib = () => { libCache = null; };
const savedEntry = id => findSurvey(readLib(), id);
/** The subject shown when the panel opens: the one of the draft's saved copy, else the one chosen last. */
function viewSubject() {
  const lib = readLib(), e = findSurvey(lib, S.savedId);
  return (e && e.subject) || (findSubject(lib, S.place && S.place.subject) || findSubject(lib, lib.current) || lib.subjects[0] || {}).id || "";
}
const subjName = sub => (sub.id === UNFILED ? plain(w("unfiled")) : sub.name);

/**
 * Save the draft as a named copy: over the copy it belongs to (unless asNew), else into `subject` (an id),
 * the subject shown in the panel, or the one chosen last (「科目 1」 is made when there is none yet).
 * False when it could not be saved: the message says why.
 */
function saveToList({ asNew = false, subject = "" } = {}) {
  const lib = readLib();
  const e = asNew ? null : findSurvey(lib, S.savedId);
  let sid = "";
  if (!e) {
    const pick = findSubject(lib, subject) || findSubject(lib, S.subjView);
    const r = pick ? { ok: true, subject: pick } : currentSubject(lib, p("sve.subj.first"));
    if (!r.ok) { forgetLib(); saveWhy = "subjects_full"; notify(t("sve.subj.full", { max: SUBJECTS_MAX }), { error: true }); return false; }
    sid = r.subject.id;
  }
  // A saved one keeps its name in step with its title (js/workspace.js keepSurvey)
  const r = e ? keepSurvey({ ws: readAll().ws, lib }, { id: e.id, form: clone(S.form) })
    : putSurvey(lib, { subject: sid, title: cleanName(S.form.title) || p("sve.untitled"), form: clone(S.form) });
  if (!r.ok) {
    forgetLib();
    saveWhy = r.code;
    if (r.code === "subject_full") notify(t("sve.saved.full", { subject: r.subject.name, max: r.max }), { error: true });
    if (S.panel !== "open") togglePanel("open");
    return false;
  }
  const { id, title, subject: inSid } = r.entry;
  if (!writeLib(lib)) { saveWhy = "no_room"; notify(t("sve.saved.noRoom"), { error: true }); return false; }
  const sub = findSubject(readLib(), inSid);
  if (!r.over) {
    // It stays in its week, when that is one of the subject it was saved in
    const spot = placeNow(), here = spot && spot.subject === inSid;
    change(d => { d.ws.place["f:" + id] = { subject: inSid === UNFILED ? "" : inSid, topic: here ? spot.topic : "", at: Date.now(), ...(S.out && S.out.copy ? { own: 1 } : {}) }; });
    forgetLib();
  }
  S.savedId = id;
  S.subjView = inSid;
  S.base = JSON.stringify(S.form);
  persist();
  if (S.panel === "open") renderSaved();
  notify(t(r.over ? "sve.saved.overwritten" : "sve.saved.done", { title, subject: sub ? subjName(sub) : "" }));
  return true;
}

function renderSaved() {
  const lib = readLib();
  if (!findSubject(lib, S.subjView)) S.subjView = viewSubject();
  const sub = findSubject(lib, S.subjView), e = findSurvey(lib, S.savedId);
  $("#savedHead").textContent = t("sve.saved.head");
  renderSubjects(lib, sub);
  $("#saveBtn").replaceChildren(el("span", {}, e ? t("sve.saved.overwrite", { title: e.title })
    : sub ? t("sve.saved.saveTo", { subject: subjName(sub) }) : t("sve.saved.save")), chips("save"));
  markKeys($("#saveBtn"), p("sve.saved.save"), "save");
  $("#saveAsBtn").hidden = !e;
  const list = sub ? surveysIn(lib, sub.id) : [];
  // The first few, so that the ways to import below them stay near; a row being renamed, moved or deleted stays in sight.
  const rows = S.allSaved || list.length <= SAVED_FIRST + 1 ? list : list.filter((x, i) => i < SAVED_FIRST || [S.renaming, S.deleting, S.moving].includes(x.id));
  $("#savedEmpty").textContent = t(lib.subjects.length ? "sve.saved.emptySubj" : "sve.saved.empty");
  $("#savedEmpty").hidden = list.length > 0;
  $("#savedList").replaceChildren(...rows.map(x => savedRow(x, lib)));
  $("#savedMore").hidden = rows.length === list.length;
  $("#savedMore").textContent = t("kept.more", { n: list.length - rows.length });
}

const focusIn = (box, sel) => { const n = $(`${box} ${sel}`) || $(`${box} button`); if (n) n.focus(); };

/** The line with the subjects: a choice of subject with its count, and (behind ⋯) add / rename / delete. */
function renderSubjects(lib, sub) {
  const bar = $("#subjBar");
  const mode = S.subjMode;
  if (mode === "add" || (mode === "rename" && sub)) {
    const inp = el("input", {
      type: "text", maxlength: 80, value: mode === "rename" ? sub.name : "", placeholder: p("sve.subj.addPh"),
      "aria-label": p(mode === "add" ? "sve.subj.addLabel" : "sve.subj.renameLabel"), "data-testid": "subject-name",
    });
    const ok = () => (mode === "add" ? addSubjectNamed(inp.value) : renameSubjectTo(sub.id, inp.value));
    const stop = () => { S.subjMode = ""; renderSaved(); focusIn("#subjBar", `[data-testid=subject-${mode}]`); };
    inp.addEventListener("keydown", ev => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === "Enter") { ev.preventDefault(); ok(); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); stop(); }
    });
    bar.replaceChildren(el("div", { class: "sve-subj-edit" }, inp,
      el("button", { type: "button", class: "btn tint", "data-testid": "subject-ok", onclick: ok }, t(mode === "add" ? "sve.subj.addOk" : "sve.subj.renameOk")),
      el("button", { type: "button", class: "btn", onclick: stop }, t("share.cancel"))));
    return;
  }
  if (mode === "delete" && sub) {
    const n = countIn(lib, sub.id);
    bar.replaceChildren(el("div", { class: "confirm" },
      el("span", {}, n ? t("sve.subj.askDelete", { name: sub.name, n }) : t("sve.subj.askDeleteEmpty", { name: sub.name })),
      el("button", { type: "button", class: "btn danger solid", "data-testid": "subject-delete-ok", onclick: () => removeSubjectNow(sub.id) }, t("sve.saved.delete")),
      el("button", { type: "button", class: "btn sve-cancel", onclick: () => { S.subjMode = ""; renderSaved(); focusIn("#subjBar", "[data-testid=subject-delete]"); } }, t("share.cancel"))));
    return;
  }
  S.subjMode = "";
  let pick, more = null;
  if (lib.subjects.length) {
    const sel = el("select", { id: "subjSel", "data-testid": "subject-select" },
      lib.subjects.map(s => el("option", { value: s.id, selected: !!sub && s.id === sub.id }, p("sve.subj.option", { name: subjName(s), n: countIn(lib, s.id), max: PER_SUBJECT }))));
    sel.addEventListener("change", () => {
      S.subjView = sel.value;
      S.renaming = S.deleting = S.moving = "";
      S.allSaved = false;
      const l = readLib();
      if (findSubject(l, sel.value)) { l.current = sel.value; writeLib(l); }   // the choice is kept for next time
      renderSaved();
      focusIn("#subjBar", "[data-testid=subject-select]");
    });
    pick = el("label", { class: "sve-subj-pick" }, el("span", { class: "sve-subj-l" }, t("sve.subj.label")), sel);
    more = iconBtn("more", p("sve.subj.acts"), () => { S.subjMore = !S.subjMore; renderSaved(); focusIn("#subjBar", "[data-testid=subject-more]"); },
      { expanded: S.subjMore, testid: "subject-more" });
  } else {
    pick = el("p", { class: "hint sve-subj-none" }, t("sve.subj.none", { name: p("sve.subj.first") }));
  }
  put(bar, pick, more, more && !S.subjMore ? null : el("div", { class: "row sve-subj-acts" },
    el("button", {
      type: "button", class: "btn quiet", "data-testid": "subject-add", disabled: lib.subjects.length >= SUBJECTS_MAX,
      title: lib.subjects.length >= SUBJECTS_MAX ? p("sve.subj.full", { max: SUBJECTS_MAX }) : null,
      onclick: () => { S.subjMode = "add"; renderSaved(); focusIn("#subjBar", "input"); },
    }, t("sve.subj.add")),
    sub && sub.id !== UNFILED ? el("button", {
      type: "button", class: "btn quiet", "data-testid": "subject-rename", "aria-label": p("sve.subj.renameOf", { name: sub.name }),
      onclick: () => { S.subjMode = "rename"; renderSaved(); const i = $("#subjBar input"); if (i) { i.focus(); i.select(); } },
    }, t("sve.subj.rename")) : null,
    sub && sub.id !== UNFILED ? el("button", {
      type: "button", class: "btn quiet danger", "data-testid": "subject-delete", "aria-label": p("sve.subj.deleteOf", { name: sub.name }),
      onclick: () => { S.subjMode = "delete"; renderSaved(); focusIn("#subjBar", ".sve-cancel"); },
    }, t("sve.subj.delete")) : null));
}

function addSubjectNamed(name) {
  const lib = readLib();
  const r = addSubject(lib, name);
  if (!r.ok && r.code === "exists") {
    // That subject is there already: show it
    Object.assign(S, { subjMode: "", subjView: r.subject.id, renaming: "", deleting: "", moving: "" });
    lib.current = r.subject.id;
    writeLib(lib);
    renderSaved();
    notify(t("sve.subj.exists", { name: r.subject.name }));
    focusIn("#subjBar", "[data-testid=subject-select]");
    return;
  }
  if (!r.ok) {
    forgetLib();
    notify(t(r.code === "empty" ? "sve.subj.empty" : "sve.subj.full", { max: SUBJECTS_MAX }), { error: true });
    focusIn("#subjBar", "input");
    return;
  }
  const { id, name: made } = r.subject;
  if (!writeLib(lib)) { notify(t("sve.saved.noRoom"), { error: true }); return; }
  Object.assign(S, { subjMode: "", subjView: id, renaming: "", deleting: "", moving: "" });
  renderSaved();
  notify(t("sve.subj.added", { name: made }));
  focusIn("#subjBar", "[data-testid=subject-select]");
}

function renameSubjectTo(sid, name) {
  const lib = readLib();
  const r = renameSubject(lib, sid, name);
  if (!r.ok) {
    forgetLib();
    if (r.code === "empty") { notify(t("sve.subj.empty"), { error: true }); focusIn("#subjBar", "input"); }
    return;
  }
  if (!writeLib(lib)) { notify(t("sve.saved.noRoom"), { error: true }); return; }
  S.subjMode = "";
  renderSaved();
  renderDraftState();
  focusIn("#subjBar", "[data-testid=subject-rename]");
}

/** A subject (asked first): what is in it is kept, without a subject. */
function removeSubjectNow(sid) {
  const sub = findSubject(readLib(), sid);
  if (!sub) return;
  const r = change(d => removeSubjectOf(d, sid));
  forgetLib();
  if (!r.ok) { notify(t("sve.saved.noRoom"), { error: true }); return; }
  S.subjMode = "";
  S.subjView = viewSubject();
  renderSaved();
  renderDraftState();
  drawBar();
  notify(t("sve.subj.deleted", { name: sub.name }));
  focusIn("#subjBar", "[data-testid=subject-select]");
}

const savedRowEl = id => $$("#savedList li").find(li => li.dataset.id === id) || null;
function focusSaved(id, sel) {
  const li = savedRowEl(id), n = li && li.querySelector(sel);
  if (n) n.focus();
}

function savedRow(e, lib) {
  const li = el("li", { dataset: { id: e.id } });
  if (S.renaming === e.id) {
    const inp = el("input", { type: "text", value: e.title, maxlength: 80, "aria-label": p("sve.saved.renameLabel") });
    const done = () => renameSaved(e.id, inp.value);
    const stop = () => { S.renaming = ""; renderSaved(); focusSaved(e.id, ".sve-ren"); };
    inp.addEventListener("keydown", ev => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === "Enter") { ev.preventDefault(); done(); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); stop(); }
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
  if (S.moving === e.id) {
    const others = lib.subjects.filter(s => s.id !== e.subject);
    const room = s => countIn(lib, s.id) < PER_SUBJECT;
    const sel = el("select", { "aria-label": p("sve.saved.moveTo"), "data-testid": "saved-move-to" },
      others.map(s => el("option", { value: s.id, disabled: !room(s) }, p("sve.subj.option", { name: subjName(s), n: countIn(lib, s.id), max: PER_SUBJECT }))));
    const first = others.find(room);
    if (first) sel.value = first.id;
    const stop = () => { S.moving = ""; renderSaved(); focusSaved(e.id, ".sve-move"); };
    sel.addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); stop(); } });
    li.append(el("div", { class: "confirm sve-moverow" },
      el("span", {}, t("sve.saved.moveTo")), sel,
      el("button", { type: "button", class: "btn tint", "data-testid": "saved-move-ok", disabled: !first, onclick: () => moveSaved(e.id, sel.value) }, t("sve.saved.moveOk")),
      el("button", { type: "button", class: "btn sve-cancel", onclick: stop }, t("share.cancel"))));
    return li;
  }
  const n = Array.isArray(e.form.items) ? e.form.items.filter(x => isObj(x) && TYPES.includes(x.type)).length : 0;
  const what = e.title || p("sve.untitled"), more = S.rowMore === e.id;
  return put(li,
    el("div", { class: "grow" },
      el("span", { class: "what ugc" }, e.title || t("sve.untitled")),
      el("span", { class: "when" }, t("sve.saved.meta", { date: when(e.saved_at), n }),
        e.id === S.savedId ? el("span", { class: "sv-tag info" }, t("sve.saved.current")) : null)),
    el("div", { class: "row" },
      el("button", { type: "button", class: "btn sve-open", "aria-label": p("sve.saved.openOf", { title: what }), onclick: () => openSaved(e.id) }, t("sve.saved.open")),
      iconBtn("more", p("sve.saved.actsOf", { title: what }), () => { S.rowMore = more ? "" : e.id; renderSaved(); focusSaved(e.id, ".sve-acts"); },
        { cls: "sve-acts", expanded: more, testid: "saved-acts" })),
    more ? el("div", { class: "row sve-rowacts" },
      el("button", {
        type: "button", class: "btn sve-ren", "aria-label": p("sve.saved.renameOf", { title: what }),
        onclick: () => {
          Object.assign(S, { renaming: e.id, deleting: "", moving: "" });
          renderSaved();
          const inp = savedRowEl(e.id).querySelector("input");
          inp.focus();
          inp.select();
        },
      }, t("sve.saved.rename")),
      lib.subjects.length > 1 ? el("button", {
        type: "button", class: "btn sve-move", "aria-label": p("sve.saved.moveOf", { title: what }), "data-testid": "saved-move",
        onclick: () => { Object.assign(S, { moving: e.id, renaming: "", deleting: "" }); renderSaved(); focusSaved(e.id, "select"); },
      }, t("sve.saved.move")) : null,
      el("button", {
        type: "button", class: "btn danger sve-del", "aria-label": p("sve.saved.deleteOf", { title: what }),
        onclick: () => { Object.assign(S, { deleting: e.id, renaming: "", moving: "" }); renderSaved(); focusSaved(e.id, ".sve-cancel"); },
      }, t("sve.saved.delete"))) : null);
}

/** A saved survey in place of the draft. fromList: opened from 授業・マイ教材, so there is nothing to say and nothing to undo. */
function openSaved(id, { fromList = false, then = null } = {}) {
  if (!savedEntry(id)) { notify(t("sve.saved.gone"), { error: true }); return; }
  closePanels();
  if (fromList && S.savedId === id) { if (then) then(); return; }                  // it is here, with the latest changes
  replaceDraft(() => {
    const e = savedEntry(id), form = normalize(clone(e.form)).form;                // a copy: the draft never shares the stored form
    setDraft(form, { savedId: id, msg: fromList ? "" : t("sve.saved.opened", { title: e.title }) });
    if (fromList) freshHistory();
    if (then) then();
  });
}
/** Undo starts here: it does not lead back to another survey. */
function freshHistory() { hist = createHistory(step()); renderHist(); }

/** A survey that is handed out, to correct its words (or to change more, for a new QR code). */
async function openLive(raw) {
  const sid = normalizeCode(raw), mine = SID_RE.test(sid) ? findSession(sid) : null;
  if (!mine) { notify(t("sve.from.notMine", { code: sid }), { error: true }); return; }
  if (S.out && S.out.sid === sid && !S.out.copy) { checkLive(); return; }           // it is here, with what was changed and not applied yet
  let form = keptForm(sid);
  if (!form) {
    notify(t("sve.from.loading"));
    try { form = (await withKey(sid, key => api.results(sid, key, NO_ITEMS, true))).form; } catch (e) {
      notify(isGone(e) ? goneText(e) : errorText(e), { error: true, link: goneLink(e) });
      return;
    }
    if (!isObj(form)) { notify(t("sve.from.noForm"), { error: true }); return; }
    clearMsg();
  }
  replaceDraft(() => {
    const f = normalize(form).form, mark = markOf(f), was = findKept(sid), row = rowWhere(r => r.state === "live" && r.sid === sid);
    const same = readLib().surveys.find(e => (row && row.fid ? e.id === row.fid : markOf(e.form) === mark));    // the saved survey it was made from
    if (was) Object.assign(S, { days: was.days, optTitle: was.title, optLang: was.lang, optLangSet: true });
    setDraft(f, { savedId: same ? same.id : "", out: { sid, at: mine.created_at, mark, copy: false, form: tidy(form) || form }, place: null });
    freshHistory();
    checkLive();
  });
}

function renameSaved(id, name) {
  const lib = readLib();
  if (!renameSurvey(lib, id, name)) forgetLib();
  else if (!writeLib(lib)) notify(t("sve.saved.noRoom"), { error: true });
  S.renaming = "";
  renderSaved();
  renderDraftState();
  focusSaved(id, ".sve-ren");
}

function moveSaved(id, sid) {
  const lib = readLib();
  const r = moveSurvey(lib, id, sid);
  if (!r.ok) {
    forgetLib();
    if (r.code === "subject_full") notify(t("sve.saved.moveFull", { subject: r.subject.name, max: r.max }), { error: true });
    return;
  }
  const title = r.entry.title, name = r.subject.name;
  if (!writeLib(lib)) { notify(t("sve.saved.noRoom"), { error: true }); return; }
  S.moving = "";
  renderSaved();
  renderDraftState();
  notify(t("sve.saved.moved", { title, subject: name }));
  ($("#savedList .sve-open") || $("#subjSel") || $("#saveBtn")).focus();
}

function deleteSaved(id) {
  const lib = readLib();
  if (removeSurvey(lib, id)) writeLib(lib); else forgetLib();
  if (S.savedId === id) {
    // The draft stays, but its saved copy is gone: replacing it now would lose the work, so ask then.
    S.savedId = "";
    S.base = "";
    persist();
  }
  S.deleting = "";
  renderSaved();
  renderDraftState();
  notify(t("sve.saved.deleted"));
  ($("#savedList .sve-open") || $("#fileOpenBtn")).focus();
}

// ---- files: a printable copy that also opens here again (survey/keepfile.js), and older JSON files

const editorUrl = () => new URL("survey/edit.html", SITE_ROOT).href;

function saveFile() {
  closePanels();
  const at = Date.now();
  const html = buildKeepFile({
    form: S.form, bulk: S.bulk, createdAt: S.created || at, savedAt: at, lang: lang(),
    w: (k, v) => t(k, v), editorUrl: editorUrl(),
  });
  const name = keepFileName(S.form.title, at, p("sve.file.defaultName"));
  saveBlob(new Blob([html], { type: "text/html;charset=utf-8" }), name);
  notify(DEMO ? t("demo.saveNote") : t("sve.file.saved"));
  return name;
}

/** A template set as one printable HTML file (survey/keepfile.js), which 開く・取り込む reads back. */
function saveSetFile(set) {
  const at = Date.now();
  const html = buildSetFile({ set, savedAt: at, lang: lang(), w: (k, v) => t(k, v), editorUrl: editorUrl() });
  saveBlob(new Blob([html], { type: "text/html;charset=utf-8" }), keepFileName(set.name, at, p("sve.sets.defaultName")));
  return true;
}

/** Text that is not one of this site's files may still be an AI answer saved as JSON (survey/lenient.js). */
async function readLenient(text) {
  let mod;
  try { mod = await import("./lenient.js"); } catch { return null; }
  try {
    let value = mod.extractJson(text);
    if (typeof value === "string") value = JSON.parse(value);
    return mod.normalizeImport(value, { lang: lang() });
  } catch {
    return null;
  }
}

const closeDialogs = (keep = null) => { for (const d of $$("dialog[open]")) if (d !== keep) closeDialog(d, { restore: false }); };

async function openFile(file) {
  closePanels();
  if (!file) return;
  // Results files of Google Forms (CSV, the ZIP it downloads them in, an Excel workbook) go to their dialog.
  if (/\.(?:csv|xlsx|zip)$/i.test(String(file.name || "")) || /^(?:text\/csv|application\/(?:zip|x-zip-compressed|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet))$/.test(file.type)) {
    closeDialogs($("#dlgCsv"));
    csv.open({ files: [file] });
    return;
  }
  if (file.size > FILE_MAX) { fileError(t("sve.file.big")); return; }
  let text;
  try { text = await file.text(); } catch { fileError(t("sve.file.read")); return; }
  let got;
  try { got = readSurveyFile(text); } catch (e) {
    const code = e && e.code;
    const other = code === "bad" || (code === "broken" && /\.json$/i.test(String(file.name || ""))) ? await readLenient(text) : null;
    if (other && other.kind === "set") { closeDialogs($("#dlgSets")); sets.open({ pending: { set: other.set, from: "file", notes: other.notes } }); return; }
    if (other && other.kind === "form") got = { kind: "form", form: other.form, bulk: "", created: 0 };
    else { fileError(t(code === "broken" ? "sve.file.broken" : "sve.file.bad")); return; }
  }
  if (got.kind === "set") { closeDialogs($("#dlgSets")); sets.open({ pending: { set: got.set, from: "file" } }); return; }
  closeDialogs();
  const { form, dropped } = normalize(got.form);
  replaceDraft(() => setDraft(form, {
    bulk: got.bulk, created: got.created,
    msg: dropped ? t("sve.file.openedDropped", { n: dropped }) : t("sve.file.opened"),
  }));
}

/** A file that cannot be opened: said in the dialog that asked for it (the dock sits behind dialogs). */
function fileError(msg) {
  const d = $("dialog[open]");
  if (d) {
    const line = d.querySelector(".sve-dlg-msg");
    if (line) { line.className = "sve-dlg-msg err"; line.setAttribute("role", "alert"); line.hidden = false; line.textContent = msg; return; }
  }
  notify(msg, { error: true });
}

/** A file dragged over the page: a frame says it can be dropped; dropping opens it. */
function wireDrop() {
  let depth = 0;
  const files = e => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
  const show = on => { $("#dropZone").hidden = !on; };
  document.addEventListener("dragenter", e => { if (files(e)) { depth++; show(true); } });
  document.addEventListener("dragleave", e => { if (files(e)) { depth = Math.max(0, depth - 1); if (!depth) show(false); } });
  document.addEventListener("dragover", e => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
  document.addEventListener("drop", e => {
    if (!files(e)) return;
    e.preventDefault();
    depth = 0;
    show(false);
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!past.drop(f)) openFile(f);
  });
}

// ---- a copy of a survey that this browser handed out (#from=<code>): as it is on the server, or, when its period is
//      over, as this browser kept it (js/kept.js; もう一度配布)

async function copyFromSession(raw, then = null) {
  const sid = normalizeCode(raw);
  if (!SID_RE.test(sid)) return;
  const mine = findSession(sid), was = findKept(sid);     // was: as handed out (none for a step of a pack)
  let form = null, why = t("sve.from.notMine", { code: sid });
  if (mine) {
    notify(t("sve.from.loading"));
    try {
      const r = await withKey(sid, key => api.results(sid, key, NO_ITEMS, true));
      form = isObj(r.form) ? r.form : null;
      why = t("sve.from.noForm");
    } catch (e) {
      why = isGone(e) ? goneText(e) : errorText(e);
    }
  }
  const kept = form ? null : keptForm(sid);
  if (!form && !kept) { notify(why, { error: true }); return; }
  clearMsg();
  const row = rowWhere(r => r.keys.includes("s:" + sid)), place = row ? { subject: row.subject, topic: row.topic, at: Date.now() } : null;
  replaceDraft(() => {
    if (kept && was) Object.assign(S, { days: was.days, optTitle: was.title, optLang: was.lang, optLangSet: true });
    const f = normalize(form || kept).form;
    const out = { sid, at: (mine && mine.created_at) || (was && was.at) || 0, mark: markOf(f), copy: true };
    setDraft(f, { msg: t(kept ? "sve.from.kept" : "sve.from.done"), out, place });
    if (then) then();
  });
}

function readHash() {
  // A survey in the address (#import=…, survey/agent.js): into the AI dialog, where the teacher checks it.
  const payload = importPayload(location.hash);
  if (payload) {
    const hints = importHints(location.hash);                              // for a set: templates and how to combine
    history.replaceState(null, "", location.pathname + location.search);   // once only; the address lets it go
    agent.fromLink(payload, hints);
    return;
  }
  const isNew = /^#new(?:&|$)/.test(location.hash), at = param("at"), saved = param("saved"), sid = param("live"), from = param("from");
  const then = param("tab") === "distribute" ? goDistribute : null;
  if (!isNew && !then && [saved, sid, from].every(x => x == null)) return;
  // Once only: a reload goes on with what is there, it does not open or copy it again.
  const u = new URL(location.href);
  for (const k of ["from", "saved", "live", "tab", "at"]) u.searchParams.delete(k);
  history.replaceState(null, "", u.pathname + u.search);
  if (isNew) startNew({ at: at || "" });
  else if (sid != null) openLive(sid);
  else if (from != null) copyFromSession(from, then);
  else if (saved != null) openSaved(saved, { fromList: true, then });
  else then();
}

// ---------------------------------------------------------------- preview and handing out

/** The student page shows pc.survey.preview with ?preview=1. Only a form that passes the checks goes there. On a shared PC
 *  nothing is stored for it: it gets the form when it asks, and after each change, as long as this page is open. */
function writePreview() {
  try {
    const form = previewForm(cleanForm(S.form));
    if (!VISIT) store.set(PREVIEW, form);
    else if (previewLine) previewLine.postMessage({ preview: VISIT, form });
    return true;
  } catch { return false; }
}
if (previewLine) previewLine.onmessage = ({ data }) => { if (isObj(data) && data.ask === VISIT) writePreview(); };
function onPreview(e) {
  runCheck();
  if (S.problems.length || !writePreview()) {
    e.preventDefault();
    markAttempt();
    notify(t("sve.previewFix"), { error: true });
    goTo(S.problems[0]);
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

const daysValue = () => clampInt($("#optDays").value, DAYS.lo, DAYS.hi, DAYS.dflt);

/** The notes about the period (Settings, and under the button) and the line with what is chosen. */
function renderDist() {
  const n = S.days;
  $("#startNote").textContent = t("share.startNote", { n });
  $("#daysNote").textContent = t("sve.adv.daysNote", { n });
  $("#distNow").textContent = t("sve.dist.now", { n, lang: p("sve.lang." + S.optLang), cls: S.optTitle.trim() || p("sve.dist.noClass") });
  for (const b of $$("#optLang button")) b.setAttribute("aria-pressed", String(b.dataset.v === S.optLang));
  $("#distOff").hidden = CONFIGURED;
  $("#distBtn").disabled = !CONFIGURED || S.busy;
  $("#distBtn").textContent = t(S.busy ? "share.starting" : "share.start");
}

/** 配布へ進む: the last look before handing out, with every problem shown (or the button ready). */
function goDistribute() {
  closePanels();
  closeMenus();
  setTab("d");
  if (isBlank(S.form)) runCheck(); else markAttempt();
  // Enter goes on from here (no server: the check says so). On a phone the page is read from its top instead
  const to = S.problems.length ? $("#checkList .btn") || $("#checkHead") : $("#distBtn").disabled ? $("#checkHead") : $("#distBtn");
  to.focus({ preventScroll: true });
  if (!matchMedia("(pointer: coarse)").matches) to.scrollIntoView({ block: "nearest" });
}

function showDistErr(msg, pr = null) {
  const box = $("#distErr");
  box.replaceChildren();
  box.hidden = !msg;
  if (!msg) return;
  box.append(el("span", {}, msg));
  if (pr) box.append(el("button", { type: "button", class: "btn quiet", onclick: () => goTo(pr) }, t("sve.check.go")));
}

/** The draft was handed out: its saved copy is what students have, and the handout stands in the same week. */
function isOut(sid, form) {
  const place = placeNow();
  change(d => {
    const e = findSurvey(d.lib, S.savedId);
    if (e) keepSurvey(d, { id: e.id, form: clone(S.form) });
    handedOut(d, sid, e ? { from: "f:" + e.id } : { place: place || { subject: "", topic: "", at: Date.now() } });
  });
  forgetLib();
  Object.assign(S, { out: { sid, at: Date.now(), mark: markOf(form), copy: false, form }, base: S.savedId ? JSON.stringify(S.form) : S.base });
  persist();
}

/** The page with the QR code of what was handed out just now. (stored: false: this browser had no room for its key, so that
 *  goes along, and that page says what to do: js/share.js sayStored) */
const outUrl = ({ sid, key }, stored) => `../share.html#${stored ? `open=${sid}&view=qr` : `s=${sid}&k=${key}`}`;

async function distribute() {
  if (S.busy) return;
  showDistErr("");
  runCheck();
  if (S.problems.length) {
    markAttempt();
    const pr = S.problems[0];
    showDistErr(t("sve.dist.fixFirst", { msg: plain(problemLine(pr)) }), pr);
    return;
  }
  if (!CONFIGURED) { showDistErr(t("sve.noServer")); return; }
  const form = cleanForm(S.form);
  const config = { title: S.optTitle.trim().slice(0, 80), lang: S.optLang, link: { mode: "none" } };
  S.busy = true;
  renderDist();
  try {
    const r = await api.create(SURVEY, config, S.days, form);
    const stored = rememberSession({ sid: r.sid, key: r.key, exp: SURVEY, title: config.title || form.title, expires_at: r.expires_at, created_at: Date.now() });
    keepHandout({ sid: r.sid, exp: SURVEY, title: config.title, lang: config.lang, days: S.days, at: Date.now(), form });
    isOut(r.sid, form);
    location.href = outUrl(r, stored);
    return;                                               // the button stays busy while the page changes
  } catch (e) {
    if (e.code === "bad_form") {
      // The server found a problem that this page did not (an older copy of the checks): show it the same way.
      const it = findItem(e.at);
      const pr = { at: it ? it.id : "form", code: e.why || "bad_form" };
      S.problems = [pr, ...S.problems];
      renderCheck();
      showDistErr(t("sve.dist.fixFirst", { msg: plain(problemLine(pr)) }), pr);
    } else showDistErr(errorText(e));
  }
  S.busy = false;
  renderDist();
}

// ---------------------------------------------------------------- the dialogs (survey/edit-*.js)

/** What the dialogs may do with the draft. */
const ctx = {
  notify, say, isDirty, replaceDraft, setDraft, normalize, appendItems, saveSetFile, startForm, startPreset, openFile,
  isBlankDraft: () => isBlank(S.form),
  draft: () => S.form,
  draftProv: () => [...S.prov],
  itemsLeft: () => Math.max(0, LIMITS.items - (isBare(S.form) ? 0 : S.form.items.length)),
  library: () => readLib(),
  keepMissing: async () => (CONFIGURED ? keepMissing() : 0),
  /** The item that added questions go after, by name ("" at the end). */
  afterName: () => { const i = idx(S.cur); return i >= 0 && i < S.form.items.length - 1 ? plain(itemName(S.form.items[i])) : ""; },
};
const sets = initSets(ctx);
const past = initPast(ctx);
const build = initBuild(ctx, sets);
const csv = initCsv(ctx, sets);
const ai = initAi(ctx, sets);
const fromPanel = open => () => { closePanels(); closeMenus(); open(); };

// ---------------------------------------------------------------- AI agents (survey/agent.js)

function savedInfo() {
  const lib = readLib(), e = findSurvey(lib, S.savedId), sub = e && findSubject(lib, e.subject);
  return e ? { id: e.id, title: e.title, subject: sub ? sub.name : "" } : null;
}
const questionCount = form => (Array.isArray(form && form.items) ? form.items.filter(x => isObj(x) && isQ(x)).length : 0);
function libraryForAgent() {
  const lib = readLib();
  return {
    perSubject: PER_SUBJECT, subjectsMax: SUBJECTS_MAX,
    subjects: lib.subjects.map(s => ({
      id: s.id, name: s.name, current: s.id === lib.current, count: countIn(lib, s.id),
      surveys: surveysIn(lib, s.id).map(e => ({ id: e.id, title: e.title, savedAt: new Date(e.saved_at).toISOString(), questions: questionCount(e.form), open: e.id === S.savedId })),
    })),
  };
}
/** Save for an agent: under the subject of that name (made when there is none), as saveToList does. */
function saveForAgent({ subject = "", asNew = false } = {}) {
  let sid = "";
  if (subject.trim()) {
    const lib = readLib(), named = subjectNamed(lib, subject);
    if (named) sid = named.id;
    else {
      const r = addSubject(lib, subject);
      if (!r.ok) { forgetLib(); return { ok: false, code: r.code, message: plain(t(r.code === "empty" ? "sve.subj.empty" : "sve.subj.full", { max: SUBJECTS_MAX })) }; }
      sid = r.subject.id;
      if (!writeLib(lib)) return { ok: false, code: "no_room", message: plain(t("sve.saved.noRoom")) };
    }
    const mine = findSurvey(readLib(), S.savedId);
    if (mine && mine.subject !== sid) asNew = true;     // a copy goes to the subject asked for
  }
  saveWhy = "";
  if (!saveToList({ asNew, subject: sid })) {
    const msg = { subject_full: "sve.saved.full", subjects_full: "sve.subj.full", no_room: "sve.saved.noRoom" }[saveWhy];
    const lib = readLib(), sub = findSubject(lib, sid) || findSubject(lib, S.subjView);
    return { ok: false, code: saveWhy || "not_saved", message: msg ? plain(t(msg, { subject: sub ? sub.name : "", max: saveWhy === "subjects_full" ? SUBJECTS_MAX : PER_SUBJECT })) : "" };
  }
  const lib = readLib(), e = findSurvey(lib, S.savedId);
  return { ok: true, ...savedInfo(), count: e ? countIn(lib, e.subject) : 0, max: PER_SUBJECT };
}
function openForAgent(id, { force = false } = {}) {
  const e = savedEntry(id);
  if (!e) return { ok: false, code: "not_found" };
  if (isDirty() && !force) return { ok: false, code: "unsaved_changes", message: plain(t("sve.agent.unsaved")) };
  const form = normalize(clone(e.form)).form, title = e.title;
  closePanels();
  setDraft(form, { savedId: id, msg: t("sve.saved.opened", { title }) });
  return { ok: true, id, title };
}
/** Hand out for an AI agent (agent.js distribute, which has checked the form and the teacher's confirm): as the
 *  配布する button does, kept in this browser's list, but the page stays (it says so, with a link to the results). */
async function publishForAgent(form, s) {
  if (!CONFIGURED) throw Object.assign(new Error("no_server"), { code: "no_server" });
  const config = { title: s.classTitle, lang: s.lang, link: { mode: "none" } };
  const r = await api.create(SURVEY, config, s.days, form);
  const stored = rememberSession({ sid: r.sid, key: r.key, exp: SURVEY, title: config.title || form.title, expires_at: r.expires_at, created_at: Date.now() });
  keepHandout({ sid: r.sid, exp: SURVEY, title: config.title, lang: config.lang, days: s.days, at: Date.now(), form });
  if (markOf(S.form) === markOf(form)) isOut(r.sid, form);  // the draft itself, not a survey given with the call
  notify(t("sve.agent.distributed", { title: form.title || p("sve.untitled"), code: r.sid }), { link: { href: outUrl(r, stored), text: t("sve.agent.openShare") } });
  return r;
}
/** The words of the notice for the class (survey/publish.js surveyNotice): the share page's ("svp." is not in this page). */
let noticeReady = null;
async function noticeWords(l) {
  if (!noticeReady) {
    noticeReady = Promise.all([import("../js/survey/i18n/panel.ja.js"), import("../js/survey/i18n/panel.en.js")])
      .then(([ja, en]) => addPageWords("svp.", ja.default, en.default));
  }
  await noticeReady;
  return (k, v) => plain(tIn(l, k, v));
}
const TAB_OF = { questions: "q", settings: "s", preview: "d" };
const agent = initAgent({
  lang: () => lang(),
  words: (k, v) => plain(t(k, v)),
  guideUrl: new URL("ai-guide.md", import.meta.url).href,
  editorUrl: () => location.href.split("#")[0],
  isQuestion: isQ,
  draft: () => S.form,
  dirty: () => isDirty(),
  problems: () => { runCheck(); return S.problems.map(pr => ({ item: pr.at, code: pr.code, message: plain(problemLine(pr)) })); },
  bytes: () => formBytes(S.form),
  maxBytes: LIMITS.formBytes,
  itemsMax: LIMITS.items,
  itemsLeft: () => Math.max(0, LIMITS.items - S.form.items.length),
  savedInfo,
  replaceForm: (form, msg) => { closePanels(); closeMenus(); setDraft(normalize(form).form, { msg }); },
  updateForm: (form, msg) => { closePanels(); closeMenus(); updateDraft(normalize(form).form, msg); },
  appendItems: (items, o) => { closePanels(); closeMenus(); return appendItems(items, o); },
  addSet: (name, templates) => sets.addSet(name, templates),
  library: libraryForAgent,
  saveToBrowser: saveForAgent,
  openSaved: openForAgent,
  saveFile: () => saveFile(),
  showTab: name => {
    const k = TAB_OF[name];
    if (!k) return false;
    closePanels();
    closeMenus();
    setTab(k);
    return true;
  },
  openAi: (text, hints) => { closePanels(); closeMenus(); closeDialogs($("#dlgAi")); ai.open({ text, link: true, hints }); },
  notify,
  siteRoot: SITE_ROOT,
  demo: DEMO,
  distSettings: () => ({ days: S.days, classTitle: S.optTitle, lang: S.optLang }),
  publish: publishForAgent,
  errorText: e => plain(errorText(e)),
  noticeWords,
});
setFocusFallback(() => $("#openBtn"));                   // a dialog opened from the panel gives the focus back here

// ---------------------------------------------------------------- keyboard shortcuts (survey/keys.js, survey/edit-keys.js)

/** The item the keys act on: the card with the focus, else the selected one ("" for none). */
function keyTarget() {
  const a = document.activeElement, card = a && a.closest ? a.closest(".sve-item") : null;
  const id = card ? card.id.slice(3) : S.cur;
  return findItem(id) ? id : "";
}
/** Where the keys stand in the list: -1 above the first item (in the survey title, or nothing selected). */
function keyIndex() {
  const a = document.activeElement;
  if (a && a.closest && a.closest("#formCard")) return -1;
  return idx(keyTarget());
}
const noItem = () => notify(t("sve.keys.noItem", { next: keysLine("next"), prev: keysLine("prev") }));

/** ⌘/Ctrl + J / K: the next or previous item; above the first one, the survey title. */
function stepItem(d) {
  closePanels();
  closeMenus();
  setTab("q");
  const items = S.form.items, i = keyIndex();
  const j = i < 0 ? (d > 0 ? 0 : -1) : Math.min(items.length - 1, i + d);
  if (j < 0 || !items.length) {
    selectItem("");
    $("#formCard").scrollIntoView({ block: "nearest", behavior: motion() });
    $("#fTitle").focus({ preventScroll: true });
    return;
  }
  const id = items[j].id, card = cardOf(id);
  selectItem(id);
  if (card) card.scrollIntoView({ block: "nearest", behavior: motion() });
  focusCard(id);
}

/** ⌘/Ctrl + Shift + K / J: move the item; a text box with the focus keeps it (and its caret). */
function moveByKey(d) {
  const id = keyTarget();
  if (!id) { noItem(); return; }
  const i = idx(id), j = i + d;
  if (j < 0 || j >= S.form.items.length) return;
  withCaret(() => moveItem(id, d));
  cardOf(id).scrollIntoView({ block: "nearest", behavior: motion() });
}

/** ⌘/Ctrl + Shift + Enter (or ⌘/Ctrl + I, then I): a question of the selected item's type, after it (as the dock's
 *  button adds it); after ⌘/Ctrl + I, another kind by name. */
function addByKey(kind) {
  const id = keyTarget(), cur = findItem(id);
  if (id) selectItem(id);
  addItem(kind || (cur && isQ(cur) ? cur.type : "radio"));
}

let keyHint = "";
const keys = initKeys({
  typing: n => typingIn(n),
  // Another dialog is open: its keys are its own.
  blocked: () => $$("dialog[open]").some(d => d.id !== "dlgKeys"),
  hint: text => { keyHint = text; notify(text); },
  endHint: () => {
    const shown = $("#dockMsg .sve-msg-text");
    if (keyHint && shown && !$("#dockMsg").hidden && shown.textContent === keyHint) clearMsg();
    keyHint = "";
  },
  run(a) {
    const byItem = fn => { const id = keyTarget(); if (id) fn(id); else noItem(); };
    switch (a) {
      case "save": closePanels(); saveToList(); return true;
      case "saveFile": closeMenus(); saveFile(); return true;
      case "open": closePanels(); closeMenus(); $("#fileInput").click(); return true;
      case "settings": closePanels(); closeMenus(); setTab("s", { focus: true }); return true;
      case "distribute": goOn(); return true;
      case "preview": closePanels(); closeMenus(); $("#pvTop").click(); return true;
      case "next": stepItem(1); return true;
      case "prev": stepItem(-1); return true;
      case "moveUp": moveByKey(-1); return true;
      case "moveDown": moveByKey(1); return true;
      case "copy": closeMenus(); byItem(duplicateItem); return true;
      case "remove": closeMenus(); byItem(removeItem); return true;
      case "undo": return travelByKey(-1);
      case "redo": return travelByKey(1);
      case "add": closeMenus(); addByKey(""); return true;
      default:
        if (a.startsWith("add:")) { closeMenus(); addByKey(a.slice(4)); return true; }
        return false;
    }
  },
});
/** The keys in the tooltips of the toolbar, the tabs and the dock (their words change with the language). */
function markStaticKeys() {
  markKeys($("#fileSaveBtn"), p("sve.file.saveTip"), "saveFile");
  markKeys($("#fileOpenBtn"), p("sve.file.open"), "open");
  markKeys($("#tabS"), p("sve.tab.s"), "settings");
  markKeys($("#previewBtn"), p("sve.preview"), "preview");
  markKeys($("#pvTop"), p("sve.preview"), "preview");
  for (const b of $$("[data-hist]")) markKeys(b, p("sve." + b.dataset.hist), b.dataset.hist);
  markKeys($("#addQ"), p("sve.add.question").replace(/^[＋+]\s*/, ""), "add");
  for (const b of $$(".sve-addblock[data-add]")) markKeys(b, p("sve.add." + b.dataset.add).replace(/^[＋+]\s*/, ""), "add:" + b.dataset.add);
  for (const [id, action] of [["fileOpenKeys", "open"], ["distGoKeys", "distribute"], ["previewKeys", "preview"]]) {
    const box = document.getElementById(id);
    if (box) box.replaceChildren(...chips(action).childNodes);
  }
}

// ---------------------------------------------------------------- start

function start() {
  initLangButtons();
  initThemeButton($("#themeBtn"));
  fixHomeLinks();
  $("#demoBanner").hidden = !DEMO;
  if (!readDraft()) { S.form = blankForm(lang()); S.base = JSON.stringify(S.form); S.created = Date.now(); }
  hist = createHistory(step());
  wireTyping();
  for (const b of $$("[data-hist]")) b.addEventListener("click", () => travel(b.dataset.hist === "undo" ? -1 : 1));

  // the toolbar
  $("#newBtn").addEventListener("click", () => startNew());
  $("#buildBtn").addEventListener("click", fromPanel(() => build.open({ from: $("#buildBtn") })));
  $("#openBtn").addEventListener("click", () => togglePanel("open"));
  $("#fileOpenBtn").addEventListener("click", () => { closePanels(); $("#fileInput").click(); });
  $("#pastBtn").addEventListener("click", fromPanel(() => past.open({ from: $("#openBtn") })));
  $("#setsBtn").addEventListener("click", fromPanel(() => sets.open({ from: $("#openBtn") })));
  $("#csvBtn").addEventListener("click", fromPanel(() => csv.open({ from: $("#openBtn") })));
  $("#aiBtn").addEventListener("click", fromPanel(() => ai.open({ from: $("#openBtn") })));
  $("#fileInput").addEventListener("change", () => {
    const f = $("#fileInput").files[0];
    $("#fileInput").value = "";                         // the same file can be chosen again
    openFile(f);
  });
  $("#fileSaveBtn").addEventListener("click", saveFile);
  $("#distGo").addEventListener("click", goOn);
  $("#saveBtn").addEventListener("click", () => { closePanels(true); saveToList(); });
  $("#saveAsBtn").addEventListener("click", () => { closePanels(true); saveToList({ asNew: true }); });
  $("#savedMore").addEventListener("click", () => {
    const n = $$("#savedList li").length;
    S.allSaved = true;
    renderSaved();
    const next = $$("#savedList .sve-open")[n];
    if (next) next.focus();
  });
  $("#askSave").addEventListener("click", () => answerAsk("save"));
  $("#askDiscard").addEventListener("click", () => answerAsk("discard"));
  $("#askCancel").addEventListener("click", () => answerAsk("cancel"));
  wireDrop();

  // the tabs
  for (const b of $$('[role="tab"]')) b.addEventListener("click", () => setTab(b.dataset.tab));
  $(".sve-tabs").addEventListener("keydown", e => {
    const i = Math.max(0, TABS.indexOf(S.tab)), n = TABS.length;
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (j == null) return;
    e.preventDefault();
    setTab(TABS[j % n], { focus: true });
  });
  $("#statusChip").addEventListener("click", goNextProblem);

  // the title block (a provisional title is selected when entered)
  selectProvisional($("#fTitle"), "form");
  oneLine($("#fTitle"), v => { S.form.title = v; S.prov.delete("form"); $("#fTitle").classList.remove("is-prov"); changed(); });
  $("#fDesc").addEventListener("input", () => { S.form.desc = $("#fDesc").value; grow($("#fDesc")); changed(); });
  $("#foldToggle").addEventListener("click", foldToggle);

  // settings
  $("#quizOn").addEventListener("change", () => {
    S.form.quiz.on = $("#quizOn").checked;
    changed();
    renderSettings();
    renderList();
    runCheck();
  });
  for (const r of $$('input[name="quizShow"]')) r.addEventListener("change", () => { if (r.checked) { S.form.quiz.show = r.value; changed(); renderSummary(); } });
  for (const r of $$('input[name="sendWay"]')) r.addEventListener("change", () => {
    if (!r.checked) return;
    if (r.value === "end") S.form.send = "end"; else delete S.form.send;
    changed();
    renderSummary();
  });
  for (const b of $$("#bulkVis button")) b.addEventListener("click", () => applyBulk(b.dataset.v));
  // … the details of handing out (kept with the draft)
  const distChanged = () => { commit(); persist(); renderDist(); renderSummary(); };
  $("#optDays").addEventListener("input", () => {
    const s2 = $("#optDays").value.trim();
    if (s2 !== "" && Number.isFinite(Number(s2))) { S.days = daysValue(); distChanged(); }
  });
  $("#optDays").addEventListener("change", () => { S.days = daysValue(); $("#optDays").value = S.days; distChanged(); });
  $("#optTitle").addEventListener("input", () => { S.optTitle = $("#optTitle").value; distChanged(); });
  for (const b of $$("#optLang button")) b.addEventListener("click", () => { S.optLang = b.dataset.v; S.optLangSet = true; distChanged(); });
  $("#distOpts").addEventListener("click", () => { setTab("s"); $("#optDays").focus(); });

  // the dock: adding items
  $("#addQ").addEventListener("click", () => (S.menu === "type" ? closeMenus() : openMenu("type")));
  $("#addMore").addEventListener("click", () => (S.menu === "more" ? closeMenus() : openMenu("more")));
  for (const b of $$("[data-add]")) b.addEventListener("click", () => addItem(b.dataset.add));
  for (const box of $$(".sve-menu")) {
    box.addEventListener("keydown", e => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const list = $$("button", box), n = list.length, i = list.indexOf(document.activeElement);
      const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
      list[j].focus();
    });
  }
  document.addEventListener("pointerdown", e => {
    const tgt = e.target && e.target.closest ? e.target : null;
    if (S.menu && !(tgt && tgt.closest(".sve-addq"))) closeMenus();
    if (S.panel && !(tgt && tgt.closest(".sve-pop"))) closePanels();
  });
  for (const a of $$(".sve-preview")) {
    a.href = PREVIEW_URL;
    if (VISIT) a.rel = "noopener";                         // (else the browser gives the new tab a copy of what this one keeps)
    a.addEventListener("click", onPreview);
    a.addEventListener("auxclick", onPreview);             // middle click: a new tab too
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && S.menu) { closeMenus(true); return; }
    if (e.key === "Escape" && S.panel) closePanels(true);
  });

  // handing out
  $("#distBtn").addEventListener("click", distribute);

  renderAll();
  markStaticKeys();
  checkLive();
  readHash();
  addEventListener("hashchange", readHash);
  addEventListener("langchange", () => {
    if (!S.optLangSet) S.optLang = lang();
    $("#sr").textContent = "";  // the last announcement was in the other language
    outShown = barShown = "";
    renderAll();
    markStaticKeys();
    for (const d of [build, past, sets, csv, ai, keys]) d.render();
  });
  let rz = 0;
  addEventListener("resize", () => {
    clearTimeout(rz);
    rz = setTimeout(() => { growAll(document); if (S.panel) placePanel($(PANEL[S.panel][1])); }, 150);
  });
  addEventListener("pagehide", flush);
  // Back from the results page (the browser may show this page as it was left): it can hand out again.
  addEventListener("pageshow", e => { if (e.persisted) { S.busy = false; renderDist(); syncDraft(); renderOut(); checkLive(); } });
  // Written in another tab of this site: the draft is taken in (syncDraft), the library read again.
  addEventListener("storage", e => {
    if (e.key === DRAFT) syncDraft(); else aroundChanged();
  });
  // From another device of the teacher. What is being typed here is written down just before
  addEventListener("pc:flush", flush);
  addEventListener("pc:synced", fromElsewhere);
  document.addEventListener("visibilitychange", () => { if (document.hidden) { flush(); stopTones(); } });
}

start();

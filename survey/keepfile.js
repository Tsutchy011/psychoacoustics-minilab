// The "keep copy" of a survey (survey/edit.html: ファイルに保存): one HTML file that reads and prints well on its
// own, offline, and also carries the draft, so that the editor (開く・取り込む → ファイルを開く) restores it
// exactly. A template set is saved the same way: one printable file listing every template, with the set inside.
// Older JSON files from the editor open too.
//   buildKeepFile(opts)        → the text of the HTML file of one survey
//   buildSetFile(opts)         → the text of the HTML file of a template set
//   keepFileName(title, ms)    → "{title}_{YYYY-MM-DD}.html"
//   readSurveyFile(text)       → { kind: "form", form, bulk, created } or { kind: "set", set: { name, templates }, created }
//                                (throws an Error with .code "bad" or "broken")
// The data sits in <script type="application/json" id="psychoacoustics-survey-data">, written with two spaces
// of indentation so that it can be read and edited by hand (and by AI agents):
//   { "schemaVersion": 1, "format": "psychoacoustics-minilab/survey", "kind": "form", "lang", "created_at",
//     "saved_at", "bulk", "form": { … } }
//   { "schemaVersion": 1, "format": …, "kind": "set", "lang", "saved_at", "set": { "name", "templates": [{ "name", "form" }] } }
// It is written so that no text in it can end the script: "<", ">" and "&" (and the two Unicode line separators)
// become \u escapes. Everything shown on the page is HTML-escaped. Building needs no DOM (the tests run it in
// Node); reading an HTML file uses DOMParser.

import { GRADABLE, CHOICE_TYPES, GRID_TYPES, VIS, LIMITS } from "../js/survey/form.js";
import { breakJa, plain } from "../js/wrap-ja.js";

export const KEEP_ID = "psychoacoustics-survey-data";
export const KEEP_FORMAT = "psychoacoustics-minilab/survey";
export const KEEP_SCHEMA = 1;
const SET_TEMPLATES_MAX = 200;            // more than any set this site keeps: a file with more is not one of ours

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const str = v => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const z = n => String(n).padStart(2, "0");

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Text for HTML (also inside attribute values). */
export const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ESC[c]);

// "<", ">", "&" and U+2028/U+2029, built from their codes so that this file holds no such raw characters.
const UNSAFE = new RegExp("[<>&" + String.fromCharCode(0x2028, 0x2029) + "]", "g");
/** JSON that can sit inside <script> (two spaces of indentation): still valid JSON, but with no "</script>" or
 *  "<!--" possible. */
export const scriptJson = v => JSON.stringify(v, null, 2).replace(UNSAFE, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

/** 2026-12-12 10:30 (local time; the same in both languages) */
export const stampText = ms => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
};

/** "{survey title}_{YYYY-MM-DD}.html". Characters that file systems refuse become spaces; an empty title uses `fallback`. */
export function keepFileName(title, ms, fallback = "survey") {
  const d = new Date(ms);
  const bad = c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || '\\/:*?"<>|'.includes(c);
  let stem = [...plain(String(title || ""))].map(c => (bad(c) ? " " : c)).join("")
    .replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "");
  stem = [...stem].slice(0, 60).join("").trim() || fallback;
  return `${stem}_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.html`;
}

/** Only real https addresses become links; anything else is shown as text. */
function link(src) {
  const s = str(src).trim();
  let ok = /^https:\/\/[^\s<>"']+$/i.test(s);
  if (ok) { try { ok = new URL(s).protocol === "https:"; } catch { ok = false; } }
  return ok ? `<a href="${esc(s)}">${esc(s)}</a>` : esc(s);
}

function hasAnswer(it) {
  const a = isObj(it.key) ? it.key.answer : undefined;
  if (it.type === "short") return Array.isArray(a) && a.some(s => str(s).trim());
  if (Array.isArray(a)) return a.length > 0;
  if (isObj(a)) return Object.keys(a).length > 0;
  return typeof a === "string" && a !== "";
}
const pointsOf = k => {
  const n = Number(k && k.points);
  return Number.isFinite(n) && String(k.points).trim() !== "" ? Math.min(100, Math.max(0, Math.round(n))) : 1;
};

/**
 * One survey on a sheet: its header and items, in order (sections as bands, with where each page leads).
 * c: { W, bare, U } (the words; see buildKeepFile), lv: the heading level of the survey's title (1, or 2 in a set),
 * eyebrow: the small line above the title, meta: extra parts of the line below it.
 */
function sheet(f, c, { lv = 1, eyebrow = "", meta = [], id = "" } = {}) {
  const { W, bare, U } = c;
  const h = (n, cls, inner) => `<h${Math.min(6, lv + n)} class="${cls}">${inner}</h${Math.min(6, lv + n)}>`;
  const items = Array.isArray(f.items) ? f.items.filter(isObj) : [];
  const quiz = !!(isObj(f.quiz) && f.quiz.on);
  const secs = items.filter(it => it.type === "section");
  const pages = secs.length + 1;
  const secNo = new Map(secs.map((s, i) => [s.id, i + 2]));
  const isQ = it => !["section", "text", "image", "video"].includes(it.type);
  const questions = items.filter(isQ);

  const secLabel = id => {
    const s = secs.find(x => x.id === id), title = s ? plain(str(s.title)).trim() : "";
    return title ? bare("sve.kf.secNamed", { n: secNo.get(id), title }) : bare("sve.kf.sec", { n: secNo.get(id) });
  };
  const jumpText = v => (v === "submit" ? bare("sve.jump.submit") : secNo.has(v) ? secLabel(v) : bare("sve.jump.next"));
  const info = text => `<p class="info">${text}</p>`;

  // ---- one question
  function media(m) {
    if (!isObj(m)) return "";
    if (m.kind === "tone") {
      const tones = Array.isArray(m.tones) ? m.tones.filter(isObj) : [];
      const labels = Array.isArray(m.labels) ? m.labels : [];
      const rows = tones.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(str(x.f))}</td><td>${esc(str(x.ms))}</td><td>${esc(str(x.db))}</td><td>${U(labels[i])}</td></tr>`).join("");
      return `<div class="media"><p class="mlabel">${W("sve.media.tone")}</p>
<table class="tones"><thead><tr><th>#</th><th>${W("sve.tone.f")}</th><th>${W("sve.tone.ms")}</th><th>${W("sve.tone.db")}</th><th>${W("sve.kf.toneLabel")}</th></tr></thead><tbody>${rows}</tbody></table>
<p class="note">${W("sve.kf.gap", { n: str(m.gap) || "400" })}</p></div>`;
    }
    if (["image", "audio", "video"].includes(m.kind)) {
      const alt = m.kind === "image" && str(m.alt).trim() ? `<br><span class="note">${W("sve.kf.alt")}：${U(m.alt)}</span>` : "";
      return `<p class="media"><span class="mlabel">${W("sve.media." + m.kind)}</span> ${link(m.src) || `<span class="note">${W("sve.kf.noUrl")}</span>`}${alt}</p>`;
    }
    return "";
  }

  function answerArea(it, k) {
    const rightSet = k && hasAnswer(it) ? new Set(Array.isArray(k.answer) ? k.answer : [k.answer]) : new Set();
    if (it.type === "short") return `<div class="ans line"></div>`;
    if (it.type === "paragraph") return `<div class="ans box"></div>`;
    if (CHOICE_TYPES.includes(it.type)) {
      const opts = Array.isArray(it.options) ? it.options.filter(isObj) : [];
      const mk = it.type === "checkbox" ? "□" : "○";
      const lis = opts.map((o, i) => {
        const right = rightSet.has(o.id);
        return `<li${right ? ' class="right"' : ""}><span class="mk">${it.type === "dropdown" ? `${i + 1}.` : mk}</span><span class="lb">${U(o.label) || "—"}</span>${right ? `<span class="tag ok key">✓ ${W("sve.key.right")}</span>` : ""}</li>`;
      });
      if (it.other && it.type !== "dropdown") lis.push(`<li><span class="mk">${mk}</span><span class="lb">${W("sve.kf.other")}</span><span class="blank wide"></span></li>`);
      return `${it.type === "dropdown" ? `<p class="note">${W("sve.kf.dropdown")}</p>` : ""}<ul class="opts">${lis.join("")}</ul>`;
    }
    if (it.type === "scale") {
      const lo = it.lo === 0 ? 0 : 1, hi = Math.min(10, Math.max(2, Math.round(Number(it.hi)) || 5));
      const pts = [];
      for (let v = lo; v <= hi; v++) pts.push(`<span class="pt"><span class="mk">○</span>${v}</span>`);
      return `<p class="scale">${it.loLabel ? `<span class="end">${U(it.loLabel)}</span>` : ""}${pts.join("")}${it.hiLabel ? `<span class="end">${U(it.hiLabel)}</span>` : ""}</p>`;
    }
    if (it.type === "rating") {
      const hi = Math.min(10, Math.max(3, Math.round(Number(it.hi)) || 5));
      const icon = { heart: "♡", thumb: "👍" }[it.icon] || "☆";
      return `<p class="rating" aria-label="${esc(bare("sve.kf.levels", { n: hi }))}">${Array(hi).fill(icon).join(" ")}</p>`;
    }
    if (GRID_TYPES.includes(it.type)) {
      const rows = Array.isArray(it.rows) ? it.rows.filter(isObj) : [], cols = Array.isArray(it.cols) ? it.cols.filter(isObj) : [];
      const a = k && isObj(k.answer) ? k.answer : {};
      const mk = it.type === "checkgrid" ? "□" : "○";
      const right = (r, c) => (Array.isArray(a[r.id]) ? a[r.id].includes(c.id) : a[r.id] === c.id);
      return `<table class="grid"><thead><tr><th></th>${cols.map(c => `<th>${U(c.label)}</th>`).join("")}</tr></thead><tbody>${
        rows.map(r => `<tr><th>${U(r.label)}</th>${cols.map(c => `<td${right(r, c) ? ' class="right"' : ""}>${mk}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    }
    if (it.type === "date") {
      const parts = [];
      if (it.year !== false) parts.push(`<span class="blank"></span>${W("sve.kf.y")}`);
      parts.push(`<span class="blank s"></span>${W("sve.kf.m")}`, `<span class="blank s"></span>${W("sve.kf.d")}`);
      if (it.time) parts.push(`<span class="blank s"></span>${W("sve.kf.h")}`, `<span class="blank s"></span>${W("sve.kf.min")}`);
      return `<p class="ans dt">${parts.join(" ")}</p>`;
    }
    if (it.type === "time") {
      const parts = it.duration
        ? [`<span class="blank s"></span>${W("sve.kf.hours")}`, `<span class="blank s"></span>${W("sve.kf.min")}`, `<span class="blank s"></span>${W("sve.kf.s")}`]
        : [`<span class="blank s"></span>${W("sve.kf.h")}`, `<span class="blank s"></span>${W("sve.kf.min")}`];
      return `<p class="ans dt">${parts.join(" ")}</p>`;
    }
    return "";
  }

  function settings(it) {
    const out = [info(W("sve.kf.vis", { vis: bare("sve.visBadge." + (VIS.includes(it.vis) ? it.vis : "teacher")) }))];
    const v = isObj(it.valid) ? it.valid : null;
    if (v && (it.type === "short" || it.type === "paragraph")) {
      const bits = [bare("sve.valid." + v.kind)];
      if (v.kind === "number" && v.int === true) bits.push(bare("sve.valid.int"));
      if (v.min != null && v.min !== "") bits.push(bare(v.kind === "length" ? "sve.valid.minChars" : "sve.valid.min") + " " + str(v.min));
      if (v.max != null && v.max !== "") bits.push(bare(v.kind === "length" ? "sve.valid.maxChars" : "sve.valid.max") + " " + str(v.max));
      if ((v.kind === "contains" || v.kind === "not_contains") && str(v.text)) bits.push("「" + str(v.text) + "」");
      if (v.kind === "regex" && str(v.pattern)) bits.push(str(v.pattern), bare(v.not === true ? "sve.valid.notMatch" : "sve.valid.match"));
      if (v.kind === "regex" && v.flags === "i") bits.push(bare("sve.valid.icase"));
      if (str(v.msg).trim()) bits.push(bare("sve.kf.msg", { msg: str(v.msg) }));
      out.push(info(W("sve.kf.valid", { v: bits.join(bare("sve.kf.sep")) })));
    }
    if (it.type === "checkbox" && (it.min != null || it.max != null)) {
      const bits = [];
      if (it.min != null && it.min !== "") bits.push(bare("sve.pick.min") + " " + str(it.min));
      if (it.max != null && it.max !== "") bits.push(bare("sve.pick.max") + " " + str(it.max));
      if (bits.length) out.push(info(W("sve.kf.pick", { v: bits.join(bare("sve.kf.sep")) })));
    }
    if (it.shuffle) out.push(info(W(GRID_TYPES.includes(it.type) ? "sve.grid.shuffle" : "sve.opt.shuffle")));
    if (it.type === "grid" && it.perCol) out.push(info(W("sve.grid.perCol")));
    // What was played: for the teacher, like the settings (the sheet for students is printed without them)
    if (str(it.stimulus).trim()) out.push(info(W("sve.kf.tell", { v: str(it.stimulus).trim() })));
    for (const r of GRID_TYPES.includes(it.type) && Array.isArray(it.rows) ? it.rows.filter(isObj) : []) {
      if (str(r.stimulus).trim()) out.push(info(W("sve.kf.tellRow", { row: str(r.label), v: str(r.stimulus).trim() })));
    }
    if ((it.type === "radio" || it.type === "dropdown") && isObj(it.goto) && secs.length) {
      const opts = Array.isArray(it.options) ? it.options : [];
      const bits = Object.entries(it.goto).filter(([, v]) => v && v !== "next").map(([k, v]) => {
        const o = opts.find(x => x.id === k);
        const name = k === "~" ? bare("sve.kf.otherName") : o ? "「" + str(o.label) + "」" : "";
        return name ? `${name} → ${jumpText(v)}` : "";
      }).filter(Boolean);
      if (bits.length) out.push(info(W("sve.kf.jumps", { v: bits.join(bare("sve.kf.sep")) })));
    }
    return out.join("");
  }

  function key(it, k) {
    if (!quiz || !GRADABLE.includes(it.type)) return "";
    if (!k || !hasAnswer(it)) return `<p class="key none">${W("sve.key.none")}</p>`;
    const out = [];
    if (it.type === "short") {
      const list = k.answer.map(s => str(s).trim()).filter(Boolean).map(s => "「" + s + "」");
      out.push(`<p class="key">${W("sve.kf.accepted", { v: list.join(bare("sve.kf.sep")) })}</p>`);
    }
    if (str(k.explain).trim()) out.push(`<p class="key explain"><b>${W("sv.quiz.explain")}</b> ${U(k.explain)}</p>`);
    return out.join("");
  }

  let qn = 0;
  function question(it) {
    const n = ++qn;
    const k = quiz && GRADABLE.includes(it.type) && isObj(it.key) ? it.key : null;
    const tags = [`<span class="tag">${W("sv.type." + it.type)}</span>`];
    if (it.required) tags.push(`<span class="tag req">${W("sve.required")}</span>`);
    if (k && hasAnswer(it)) tags.push(`<span class="tag key">${W("sve.kf.points", { n: pointsOf(k) })}</span>`);
    return `<article class="item q">
<p class="qhead"><span class="qno">${W("sve.qNo", { n })}</span>${tags.join("")}</p>
${h(2, "qtitle", str(it.title).trim() ? U(it.title) : `<span class="muted">${W("sve.untitledQ")}</span>`)}
${str(it.desc).trim() ? `<p class="desc">${U(it.desc)}</p>` : ""}${media(it.media)}${answerArea(it, k)}${settings(it)}${key(it, k)}
</article>`;
  }

  const body = [];
  for (const it of items) {
    if (it.type === "section") {
      // Where the first page leads: at its end, right before the first section (as in the editor)
      if (it === secs[0] && f.next) body.push(info(W("sve.kf.firstNext", { v: jumpText(f.next) })));
      if (it.wait) body.push(info(str(it.waitNote).trim() ? W("sve.kf.waitNote", { v: str(it.waitNote) }) : W("sve.kf.wait")));
      body.push(`<section class="sec">
<p class="secno">${W("sve.secNo", { n: secNo.get(it.id), total: pages })}</p>
${h(1, "sectitle", str(it.title).trim() ? U(it.title) : `<span class="muted">${W("sve.untitledSec")}</span>`)}
${str(it.desc).trim() ? `<p class="desc">${U(it.desc)}</p>` : ""}${it.next ? info(W("sve.kf.secNext", { v: jumpText(it.next) })) : ""}
</section>`);
    } else if (it.type === "text") {
      body.push(`<div class="item text">${str(it.title).trim() ? h(2, "ttl", U(it.title)) : ""}${str(it.desc).trim() ? `<p class="desc">${U(it.desc)}</p>` : ""}</div>`);
    } else if (it.type === "image" || it.type === "video") {
      body.push(`<div class="item block">${str(it.title).trim() ? h(2, "ttl", U(it.title)) : ""}${str(it.desc).trim() ? `<p class="desc">${U(it.desc)}</p>` : ""}${
        media({ kind: it.type, src: it.src, alt: it.alt })}</div>`);
    } else body.push(question(it));
  }

  const total = quiz ? questions.reduce((a, it) => a + (GRADABLE.includes(it.type) && isObj(it.key) && hasAnswer(it) ? pointsOf(it.key) : 0), 0) : 0;
  const title = str(f.title).trim();
  const metaLine = [...meta, W("sve.kf.count", { n: questions.length })];
  if (quiz) metaLine.push(W("sve.kf.total", { n: total }));
  const html = `<header class="head">
<p class="kind">${eyebrow || W(quiz ? "sve.kf.kindQuiz" : "sve.kf.kindSurvey")}</p>
${h(0, "title", title ? U(title) : `<span class="muted">${W("sve.untitled")}</span>`)}
${str(f.desc).trim() ? `<p class="desc">${U(f.desc)}</p>` : ""}
<p class="meta">${metaLine.join(`<span class="dot"> · </span>`)}</p>
</header>
${body.join("\n")}`;
  return { html, quiz, title, questions: questions.length };
}

/** The words of a file: w is the site's t() (Japanese words carry phrase-break marks). */
function wordsFor(w, ja) {
  return {
    W: (k, v) => esc(w(k, v)),                                    // the site's words
    bare: (k, v) => plain(w(k, v)),                               // … to put inside other words
    U: s => esc(ja ? breakJa(str(s)) : str(s)),                   // typed text (phrase breaks in Japanese)
  };
}

/** The whole page around the sheets (the bar with the toggle and Print, and the data for the editor). */
function page({ ja, title, sheets, data, c, quiz, editorUrl, noteKey }) {
  const { W } = c;
  return `<!doctype html>
<html lang="${ja ? "ja" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="MiniLab (Psychoacoustics Minilab) survey editor">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<div class="bar no-print">
<p>${W(noteKey)}${editorUrl ? ` <a href="${esc(editorUrl)}">${W("sve.kf.link")}</a>` : ""}</p>
<p class="tools"><label><input type="checkbox" id="showKey" checked> ${W(quiz ? "sve.kf.showKey" : "sve.kf.showInfo")}</label><span class="hint">${W(quiz ? "sve.kf.keyNote" : "sve.kf.infoNote")}</span><button type="button" id="printBtn">${W("sve.kf.print")}</button></p>
</div>
<main class="sheets">
${sheets}
</main>
<p class="foot no-print">${W("sve.kf.foot")}</p>
</div>
<script type="application/json" id="${KEEP_ID}">${scriptJson(data)}</script>
<script>${TOGGLE_JS}</script>
</body>
</html>
`;
}

/**
 * The HTML file of one survey. opts:
 *   form       the draft (as edited; it may still have problems)
 *   bulk       the visibility chosen for all questions ("" when none)
 *   createdAt, savedAt   times in ms
 *   lang       "ja" | "en": the words of the page
 *   w(key, vars)         the site's words (js/i18n.js t; Japanese ones carry phrase-break marks)
 *   editorUrl  the address of survey/edit.html (a link at the top)
 */
export function buildKeepFile({ form, bulk = "", createdAt = Date.now(), savedAt = Date.now(), lang = "ja", w, editorUrl = "" }) {
  const ja = lang === "ja", c = wordsFor(w, ja);
  const f = isObj(form) ? form : { items: [] };
  const s = sheet(f, c, { meta: [c.W("sve.kf.created", { time: stampText(createdAt) }), c.W("sve.kf.saved", { time: stampText(savedAt) })] });
  const data = {
    schemaVersion: KEEP_SCHEMA, format: KEEP_FORMAT, kind: "form", lang: ja ? "ja" : "en",
    created_at: new Date(createdAt).toISOString(), saved_at: new Date(savedAt).toISOString(),
    bulk: VIS.includes(bulk) ? bulk : "", form: f,
  };
  return page({
    ja, c, quiz: s.quiz, editorUrl, noteKey: "sve.kf.note", data,
    title: s.title || c.bare("sve.untitled"),
    sheets: `<article class="sheet">\n${s.html}\n</article>`,
  });
}

/**
 * The HTML file of a template set: a contents list, then every template on its own sheet (a new page in print).
 * opts: set { name, templates: [{ name, form }] }, savedAt, lang, w, editorUrl (as buildKeepFile).
 */
export function buildSetFile({ set, savedAt = Date.now(), lang = "ja", w, editorUrl = "" }) {
  const ja = lang === "ja", c = wordsFor(w, ja), { W, U } = c;
  const name = str(set && set.name).trim();
  const templates = (set && Array.isArray(set.templates) ? set.templates : []).filter(t => isObj(t) && isObj(t.form));
  let quiz = false;
  const sheets = templates.map((t, i) => {
    const s = sheet(t.form, c, { lv: 2, eyebrow: `${W("sve.kf.tplNo", { n: i + 1, total: templates.length })}${str(t.name).trim() ? ` · ${U(t.name)}` : ""}` });
    quiz = quiz || s.quiz;
    return `<article class="sheet tpl" id="t${i + 1}">\n${s.html}\n</article>`;
  });
  const toc = templates.map((t, i) => `<li><a href="#t${i + 1}">${U(str(t.name).trim() || str(t.form.title).trim()) || W("sve.untitled")}</a></li>`).join("");
  const head = `<article class="sheet cover">
<header class="head">
<p class="kind">${W("sve.kf.kindSet")}</p>
<h1 class="title">${name ? U(name) : `<span class="muted">${W("sve.sets.untitled")}</span>`}</h1>
<p class="meta">${W("sve.kf.tplCount", { n: templates.length })}<span class="dot"> · </span>${W("sve.kf.saved", { time: stampText(savedAt) })}</p>
</header>
<ol class="toc">${toc}</ol>
</article>`;
  const data = {
    schemaVersion: KEEP_SCHEMA, format: KEEP_FORMAT, kind: "set", lang: ja ? "ja" : "en",
    saved_at: new Date(savedAt).toISOString(),
    set: { name, templates: templates.map(t => (Array.isArray(t.prov) && t.prov.length ? { name: str(t.name), form: t.form, prov: t.prov } : { name: str(t.name), form: t.form })) },
  };
  return page({
    ja, c, quiz, editorUrl, noteKey: "sve.kf.setNote", data,
    title: name || c.bare("sve.sets.untitled"),
    sheets: [head, ...sheets].join("\n"),
  });
}

// ---- reading a file back

const fail = code => Object.assign(new Error(code), { code });

/** What a file holds: an HTML file saved by the editor (a survey or a template set), or JSON (a form, the
 *  editor's draft record, a saved copy, the data of an HTML file, or a set). `parseHtml` turns text into a
 *  document (DOMParser by default). */
export function readSurveyFile(text, parseHtml = s => new DOMParser().parseFromString(s, "text/html")) {
  let s = String(text == null ? "" : text);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);          // a byte order mark from some editors
  const head = s.trimStart();
  if (head.startsWith("{")) {
    let d;
    try { d = JSON.parse(head); } catch { throw fail("broken"); }
    return fromData(d, "bad");
  }
  if (!/^<[!a-z]/i.test(head)) throw fail("bad");
  const node = parseHtml(s).getElementById(KEEP_ID);
  if (!node) throw fail("bad");
  let d;
  try { d = JSON.parse(node.textContent); } catch { throw fail("broken"); }
  return fromData(d, "broken");
}

const isForm = f => isObj(f) && Array.isArray(f.items) && f.items.length <= LIMITS.items * 4;
const timeOf = d => (isObj(d) ? Date.parse(d.created_at) || Number(d.created) || 0 : 0);

function fromData(d, why) {
  // A set: { kind: "set", set: { name, templates } } (this site's files), or { set: "name", templates } / { name, templates }
  const setBox = !isObj(d) ? null
    : isObj(d.set) && Array.isArray(d.set.templates) ? d.set
      : Array.isArray(d.templates) ? { name: typeof d.set === "string" ? d.set : d.name, templates: d.templates } : null;
  if (setBox) {
    const templates = setBox.templates.filter(t => isObj(t) && isForm(t.form)).slice(0, SET_TEMPLATES_MAX)
      .map(t => (Array.isArray(t.prov) ? { name: str(t.name), form: t.form, prov: t.prov.filter(x => typeof x === "string") } : { name: str(t.name), form: t.form }));
    if (!templates.length) throw fail(why);
    const created = timeOf(d) || Date.parse(isObj(d) ? d.saved_at : "") || 0;
    return { kind: "set", set: { name: str(setBox.name), templates }, created: created > 0 ? created : 0 };
  }
  const form = !isObj(d) ? null : Array.isArray(d.items) ? d : isObj(d.form) && Array.isArray(d.form.items) ? d.form : null;
  if (!form || !isForm(form)) throw fail(why);
  const created = timeOf(d);
  return { kind: "form", form, bulk: isObj(d) && VIS.includes(d.bulk) ? d.bulk : "", created: created > 0 ? created : 0 };
}

// ---- the page's own style and script (fixed text: nothing typed by a teacher goes in here)

const TOGGLE_JS = `(function () {
  var box = document.getElementById("showKey"), body = document.body;
  function apply() { body.classList.toggle("hide-key", !box.checked); }
  box.addEventListener("change", apply);
  apply();
  var p = document.getElementById("printBtn");
  if (p) p.addEventListener("click", function () { window.print(); });
  // Japanese text carries invisible phrase-break marks (no breaks inside words): copied text leaves them out.
  var ZW = String.fromCharCode(8203), WJ = String.fromCharCode(8288);
  var marks = new RegExp("[" + ZW + WJ + "]", "g");
  document.addEventListener("copy", function (e) {
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/plain", String(window.getSelection()).replace(marks, ""));
    e.preventDefault();
  });
  // Safari (and every browser on iPhone) ignores the word joiners (U+2060) between a bracket and its word: there,
  // each joined run goes into a span that does not break (as js/wrap-ja.js does on the site's pages).
  var probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:0;top:0;width:0;visibility:hidden;font-size:20px;line-height:20px;word-break:keep-all;line-break:strict;overflow-wrap:normal;white-space:normal";
  probe.textContent = String.fromCharCode(0xff08) + WJ + String.fromCharCode(0x3042);
  body.appendChild(probe);
  var ignored = probe.getBoundingClientRect().height > 30;
  body.removeChild(probe);
  if (!ignored) return;
  var free = "[^ " + String.fromCharCode(9, 10, 12, 13, 160) + ZW + WJ + "]";   // not a space or a mark
  var run = new RegExp(free + "(?:" + WJ + free + ")+", "g");
  var walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), list = [], t;
  while ((t = walk.nextNode())) if (t.data.indexOf(WJ) >= 0 && t.parentNode && !/^(SCRIPT|STYLE|TEXTAREA)$/.test(t.parentNode.nodeName)) list.push(t);
  list.forEach(function (node) {
    var text = node.data, last = 0, frag = document.createDocumentFragment(), m;
    run.lastIndex = 0;
    while ((m = run.exec(text))) {
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      var span = document.createElement("span");
      span.className = "jg";
      span.textContent = m[0];
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    if (!last) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    // the pieces stay one box, as the text was (in a flex or grid row, each piece would be laid out on its own)
    var one = frag;
    if (frag.childNodes.length > 1) {
      one = document.createElement("span");
      one.className = "jgw";
      one.appendChild(frag);
    }
    node.parentNode.replaceChild(one, node);
  });
})();`;

const CSS = `
:root { color-scheme: light; --ink: #1A2230; --muted: #556070; --line: #CBD5E1; --hair: #E4E9F0; --navy: #1E3A8A; --soft: #EDF1F6; --ok: #15803D; --ok-soft: #E3F4E8; --warn: #A15C07; }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: #EEF2F7; color: var(--ink); font-family: "Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Yu Gothic", Meiryo, system-ui, sans-serif; font-size: 15px; line-height: 1.75; word-break: keep-all; line-break: strict; overflow-wrap: anywhere; }
a { color: var(--navy); }
.jg { white-space: nowrap; }
.wrap { max-width: 46rem; margin: 0 auto; padding: 1.2rem 1rem 3rem; display: flex; flex-direction: column; gap: 1rem; }
.bar { background: #E6ECFA; border-radius: 10px; padding: .7rem 1rem; font-size: 14px; display: flex; flex-direction: column; gap: .4rem; }
.bar p { margin: 0; }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem 1rem; }
.tools label { font-weight: 700; cursor: pointer; }
.hint { color: var(--muted); font-size: 13px; }
.tools button { font: inherit; font-size: 14px; padding: .25rem .9rem; border-radius: 7px; border: 1.5px solid var(--line); background: #fff; cursor: pointer; }
.sheets { display: flex; flex-direction: column; gap: 1rem; }
.sheet { background: #fff; border-radius: 12px; padding: 1.6rem 1.8rem; box-shadow: 0 1px 2px rgba(15,23,42,.05), 0 2px 6px rgba(15,23,42,.05); }
.head { border-bottom: 3px solid var(--navy); padding-bottom: .8rem; margin-bottom: .4rem; }
.kind { margin: 0; color: var(--muted); font-size: 13px; font-weight: 700; letter-spacing: .06em; }
h1, h2, h3, h4, h5, h6 { margin: 0; line-height: 1.45; font-size: 1rem; }
.title { margin: .1rem 0 .3rem; color: var(--navy); font-size: 1.6rem; line-height: 1.35; }
.tpl .title { font-size: 1.4rem; }
.toc { margin: .6rem 0 0; padding-left: 1.6em; display: flex; flex-direction: column; gap: .2rem; }
.desc { margin: .2rem 0; white-space: pre-line; }
.meta { margin: .3rem 0 0; color: var(--muted); font-size: 13px; }
.muted { color: var(--muted); font-weight: 400; }
.item { padding: .9rem 0; border-bottom: 1px solid var(--hair); break-inside: avoid; }
.qhead { margin: 0 0 .15rem; display: flex; flex-wrap: wrap; align-items: center; gap: .3rem .5rem; }
.qno { font-weight: 700; color: var(--navy); }
.tag { display: inline-block; padding: 0 .5rem; border-radius: 999px; background: var(--soft); color: var(--muted); font-size: 12px; line-height: 1.7; white-space: nowrap; }
.tag.req { color: #B91C1C; background: #FBE4E4; }
.tag.key, .tag.ok { color: var(--ok); background: var(--ok-soft); font-weight: 700; }
.qtitle { font-size: 1.05rem; }
.text .ttl, .block .ttl { font-size: 1.15rem; }
.text { border-left: 4px solid var(--line); padding-left: .9rem; }
.sec { margin: 1.4rem 0 .2rem; padding: .7rem 1rem; border-radius: 8px; background: var(--navy); color: #fff; break-inside: avoid; break-after: avoid; }
.sec .secno { margin: 0; font-size: 12px; opacity: .85; font-weight: 700; }
.sec .sectitle { font-size: 1.15rem; color: #fff; }
.sec .muted, .sec .info { color: #DCE4F7; }
.opts { list-style: none; margin: .4rem 0; padding: 0; display: flex; flex-direction: column; gap: .2rem; }
.opts li { display: flex; align-items: baseline; gap: .5rem; }
.mk { color: var(--muted); min-width: 1.2em; }
.blank { display: inline-block; min-width: 4.5em; border-bottom: 1px solid var(--ink); }
.blank.s { min-width: 2.6em; }
.blank.wide { flex: 1; min-width: 8em; }
.ans.line { margin: .7rem 0 .3rem; height: 1.6rem; border-bottom: 1px solid var(--ink); }
.ans.box { margin: .6rem 0 .2rem; height: 6.5rem; border: 1px solid var(--ink); border-radius: 4px; }
.ans.dt { margin: .5rem 0; }
.scale { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .9rem; margin: .5rem 0; }
.scale .end { color: var(--muted); font-size: 13px; }
.scale .pt { display: inline-flex; gap: .2rem; }
.rating { margin: .5rem 0; font-size: 1.3rem; letter-spacing: .15em; color: var(--muted); }
table { border-collapse: collapse; margin: .5rem 0; font-size: 14px; }
th, td { border: 1px solid var(--line); padding: .25rem .6rem; text-align: center; }
.grid tbody th { text-align: left; font-weight: 400; }
@media screen and (max-width: 40rem) { .grid { display: block; overflow-x: auto; } .grid th { overflow-wrap: break-word; } }   /* no word is broken: a wide table moves sideways */
.tones td, .tones th { text-align: right; } .tones td:last-child, .tones th:last-child { text-align: left; }
.media { margin: .4rem 0; overflow-wrap: anywhere; }
.mlabel { font-weight: 700; font-size: 13px; color: var(--muted); }
.note { color: var(--muted); font-size: 13px; margin: .2rem 0; }
.info { margin: .2rem 0 0; color: var(--muted); font-size: 13px; }
.key { margin: .35rem 0 0; color: var(--ok); }
.key.none { color: var(--warn); }
.explain { color: var(--ink); background: var(--ok-soft); border-radius: 6px; padding: .35rem .6rem; }
.explain b { color: var(--ok); margin-right: .4rem; }
body:not(.hide-key) li.right .lb { font-weight: 700; color: var(--ok); }
body:not(.hide-key) td.right { background: var(--ok-soft); color: var(--ok); font-weight: 700; }
body:not(.hide-key) td.right::after { content: " ✓"; }
body.hide-key .key, body.hide-key .info { display: none !important; }
.foot { color: var(--muted); font-size: 12px; text-align: center; margin: 0; }
@media print {
  body { background: #fff; font-size: 11pt; }
  .wrap { max-width: none; padding: 0; }
  .no-print { display: none !important; }
  .sheet { box-shadow: none; padding: 0; border-radius: 0; }
  .sheet.tpl { break-before: page; }
  a { color: inherit; text-decoration: none; }
  .sec { background: #fff; color: var(--ink); border: 2px solid var(--navy); }
  .sec .sectitle { color: var(--navy); } .sec .muted, .sec .info { color: var(--muted); }
  .item, table, .scale { break-inside: avoid; }
}
`;

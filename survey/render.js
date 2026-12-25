// Survey questions as form controls, for the student page (survey/answer.js).
// No i18n import (the page passes its t()), so the small helpers at the top also run in Node.
//
// itemNode(item, ctx) → the element of one item of a page: a question, or a text, image or video block.
//   ctx.t(key, vars)    the page's t()
//   ctx.lang            "ja" | "en" (month names)
//   ctx.get(id)         a question's answer as it is now (raw; checkAnswers in js/survey/form.js tidies it)
//   ctx.set(id, value)  a new answer from the controls (undefined: no answer)
//   ctx.order(q, list)  the options (or grid rows) in the order this device shows them
//   ctx.media(m)        the element of a picture, video or sound (survey/media.js)
// A question is .sva-q[data-qid]: a fieldset with a legend when it has several controls, otherwise a div with
// a label. setError(node, message) shows a problem under it; focusQuestion(node) moves there.
// Raw answers have the shapes of form.js (option id or "~text"; [ids…, "~text"]; integer; { row: col };
// { row: [cols] }; "YYYY-MM-DD" or "MM-DD", + "THH:MM"; "HH:MM" or "H:MM:SS"). A date or duration that is only
// partly filled is kept as a string that the check refuses, so the page can ask for the rest.
// Styles: css/survey-answer.css (.sva-*).

import { el, pad2 } from "../js/util.js";
import { plain, breakJa } from "../js/wrap-ja.js";
import { OTHER_MARK, LIMITS, isOther } from "../js/survey/form.js";

// ---------------------------------------------------------------- helpers without the DOM (tested in Node)

/** A 32-bit hash of a text (FNV-1a). */
export function hashText(s) {
  const str = String(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Numbers in [0, 1) that depend only on the seed (mulberry32). */
function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** A shuffled copy of the list (Fisher–Yates) whose order depends only on `seed`:
 *  one device sees the same order after a reload, other devices see other orders. */
export function seededOrder(list, seed) {
  const out = list.slice();
  const next = randomFrom(hashText(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];   // the year is not asked: 29 February is fine
/** Days of a month (1–12) when the year is not asked; 31 while no month is chosen. */
export const daysIn = month => DAYS[month - 1] || 31;

/** The answer of a date question from its controls ({ date: "YYYY-MM-DD" } or { month, day }, and { time }).
 *  "" when nothing is filled. When only some parts are filled, a string that the check refuses
 *  ("12-", "-05", "2026-12-11T", "T09:30"), so the page can ask for the rest and a reload keeps what was there. */
export function dateValue(q, p = {}) {
  let day = "";
  if (q.year) day = String(p.date || "");
  else {
    const mo = p.month ? pad2(p.month) : "", d = p.day ? pad2(p.day) : "";
    day = mo || d ? `${mo}-${d}` : "";
  }
  const time = q.time ? String(p.time || "").slice(0, 5) : "";
  if (!day && !time) return "";
  return q.time ? `${day}T${time}` : day;
}

/** The controls of a date question from its answer (the reverse of dateValue). */
export function dateParts(q, v) {
  const out = { date: "", month: "", day: "", time: "" };
  if (typeof v !== "string" || !v) return out;
  const [d = "", tm = ""] = v.split("T");
  if (q.time && /^\d{2}:\d{2}$/.test(tm)) out.time = tm;
  if (q.year) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out.date = d;
  } else {
    const m = d.match(/^(\d{0,2})-(\d{0,2})$/);
    if (m) {
      if (m[1] && +m[1] >= 1 && +m[1] <= 12) out.month = String(+m[1]);
      if (m[2] && +m[2] >= 1 && +m[2] <= 31) out.day = String(+m[2]);
    }
  }
  return out;
}

/** Some parts of a date are filled, but not all of them. */
export function datePartial(q, v) {
  const p = dateParts(q, v);
  const parts = q.year ? [p.date] : [p.month, p.day];
  if (q.time) parts.push(p.time);
  return parts.some(Boolean) && !parts.every(Boolean);
}

/** A time of day from <input type="time"> ("HH:MM"; some browsers add seconds). */
export const timeValue = v => {
  const s = String(v == null ? "" : v);
  return /^\d{2}:\d{2}/.test(s) ? s.slice(0, 5) : s;
};

/** A duration from three boxes (hours, minutes, seconds) as "H:MM:SS". Empty boxes count as 0, and all three
 *  empty is no answer (""). A box that is not a whole number is kept as typed, so the check refuses it. */
export function durationValue(h, m, s) {
  const parts = [h, m, s].map(x => String(x == null ? "" : x).normalize("NFKC").trim());
  if (parts.every(x => x === "")) return "";
  const [H, M, S] = parts.map(x => (x === "" ? "0" : x));
  if (![H, M, S].every(x => /^\d+$/.test(x))) return `${H}:${M}:${S}`;
  return `${Number(H)}:${pad2(Number(M))}:${pad2(Number(S))}`;
}

/** The three boxes of a duration from its answer. */
export function durationParts(v) {
  if (typeof v !== "string" || !v) return ["", "", ""];
  const p = v.split(":");
  if (p.length !== 3) return ["", "", ""];
  return p.map(x => (/^\d+$/.test(x) ? String(Number(x)) : x));
}

/** A grid answer with one row set to a column. With "one per column" (q.perCol), another row that had the
 *  same column loses it, as in Google Forms. undefined when no row is left. */
export function setGridCell(q, a, row, col) {
  const out = {};
  for (const r of q.rows) if (a && typeof a[r.id] === "string") out[r.id] = a[r.id];
  if (col == null) delete out[row];
  else out[row] = col;
  if (q.perCol && col != null) for (const r of q.rows) if (r.id !== row && out[r.id] === col) delete out[r.id];
  return Object.keys(out).length ? out : undefined;
}

/** "Other" is chosen, but nothing is written in it. */
export function otherBlank(q, a) {
  if (!q.other) return false;
  const blank = x => isOther(x) && !x.slice(OTHER_MARK.length).trim();
  if (q.type === "radio") return blank(a);
  if (q.type === "checkbox") return Array.isArray(a) && a.some(blank);
  return false;
}

/** About how wide a text is, in em (Latin letters are a little over half as wide as Japanese ones). */
const ems = s => [...plain(s)].reduce((w, c) => w + (c.charCodeAt(0) < 0x250 ? 0.58 : 1), 0);
/** The widest piece of a text that stays on one line, in em (js/wrap-ja.js marks where Japanese may break). */
const widestPiece = s => Math.max(0, ...String(s).split(/[\u200b\s]+/).map(ems));

/**
 * How a grid fits a width (px inside the card), so that its buttons always stand in columns:
 *   "table"  row names at the left, column names above, as in Google Forms (also on phones when it fits)
 *   "caps"   each row's name on a line of its own, the buttons under it in columns, each with its name below
 *   "list"   each row's name, then one choice a line (long or many column names)
 * row, col: the least widths (px) of the table's row names and of one of its columns.
 */
export function gridLayout(q, width) {
  const n = q.cols.length, S1 = 14, S0 = 16;                      // px: column names (small, bold), row names
  const names = q.cols.map(c => breakJa(c.label || "—"));
  const piece = Math.max(44, Math.max(...names.map(widestPiece)) * S1 + 8);     // a column's name, broken where it may
  const line = Math.max(44, Math.max(...names.map(ems)) * S1 + 8);              // … and on one line
  const rows = Math.max(...q.rows.map(r => ems(r.label || "—"))) * S0 + 18;
  const row = Math.min(Math.max(52, rows), 112);
  // Row names that would need more than about four lines beside the buttons go above them instead.
  if (n * piece + row <= width && rows <= 4 * (width - n * piece)) {
    return { layout: "table", row: Math.floor(row), col: Math.floor(Math.min(line, (width - row) / n)) };
  }
  return { layout: n * piece <= width ? "caps" : "list", row: 0, col: 0 };
}

// ---------------------------------------------------------------- one item of a page

const idsOf = id => ({ box: `q-${id}`, title: `q-${id}-t`, desc: `q-${id}-d`, hint: `q-${id}-h`, err: `q-${id}-e`, ctl: `q-${id}-c` });

/** Questions drawn as a group of controls (fieldset and legend); the others have one control and a label. */
function grouped(q) {
  if (q.type === "date") return !(q.year && !q.time);
  if (q.type === "time") return !!q.duration;
  return !["short", "paragraph", "dropdown"].includes(q.type);
}
/** Questions whose fieldset is itself a group of radio buttons. */
const RADIO_GROUP = new Set(["radio", "scale", "rating"]);
/** Optional questions that get a "Clear selection" button (the others clear by unticking or deleting). */
const CLEARABLE = new Set(["radio", "scale", "rating", "grid", "date", "time"]);

/** The element of one item, or null for a section break (the page draws sections itself). */
export function itemNode(it, ctx) {
  switch (it.type) {
    case "section": return null;
    case "text": return blockNode(it, null, ctx);
    case "image": return blockNode(it, { kind: "image", src: it.src, alt: it.alt || it.title || "" }, ctx);
    case "video": return blockNode(it, { kind: "video", src: it.src }, ctx);
    default: return BUILD[it.type] ? questionNode(it, ctx) : null;
  }
}

/**
 * A title-and-description, image or video block. Only questions are white cards (what students answer); a block
 * says by its class what it is (css/survey-answer.css):
 *   sva-block-head   a title alone: a small heading on the page, over the questions that follow it
 *   sva-block-note   a title with a description (the part of a survey made from a set …): read-only text on a tint
 *   sva-block-media  a picture or a video, in a plain frame
 */
function blockKind(it, media) {
  if (media) return "sva-block-media";
  return it.desc ? "sva-block-note" : "sva-block-head";
}
function blockNode(it, media, ctx) {
  return el("section", { class: "sva-block " + blockKind(it, media), "data-block": it.type },
    it.title ? el("h2", { class: "sva-btitle ugc", text: it.title }) : null,
    media ? ctx.media(media) : null,
    it.desc ? el("p", { class: "sva-bdesc ugc", text: it.desc }) : null);
}

/** A short line under the title that says what the answer should look like. */
function hintOf(q, t) {
  if (q.type === "checkbox" && (q.min != null || q.max != null)) {
    if (q.min != null && q.max != null) return q.min === q.max ? t("sva.pick.exact", { n: q.min }) : t("sva.pick.range", { min: q.min, max: q.max });
    return q.min != null ? t("sva.pick.min", { n: q.min }) : t("sva.pick.max", { n: q.max });
  }
  if (q.type === "grid" && q.perCol) return t("sv.err.col_once");
  const v = q.valid;
  if (!v) return "";
  if (v.kind === "number") {
    const kind = t(v.int ? "sva.hint.int" : "sva.hint.num");
    const range = v.min != null && v.max != null ? t("sva.hint.range", { min: v.min, max: v.max })
      : v.min != null ? t("sva.hint.min", { min: v.min })
      : v.max != null ? t("sva.hint.max", { max: v.max }) : "";
    return range ? t("sva.hint.withRange", { kind: plain(kind), range: plain(range) }) : kind;
  }
  if (v.kind === "length") {
    if (v.min != null && v.max != null) return t("sva.hint.lenRange", { min: v.min, max: v.max });
    if (v.min != null) return t("sva.hint.lenMin", { min: v.min });
    if (v.max != null) return t("sva.hint.lenMax", { max: v.max });
  }
  return "";
}

function questionNode(q, ctx) {
  const t = ctx.t, id = idsOf(q.id), group = grouped(q), radios = RADIO_GROUP.has(q.type);
  const hint = hintOf(q, t);
  const described = [q.desc ? id.desc : "", hint ? id.hint : "", id.err].filter(Boolean).join(" ");
  const title = [
    el("span", { class: "ugc", text: q.title || t("sva.noTitle") }),
    // A red asterisk right after the title, as in Google Forms (the note at the top says what it means); the space
    // before it does not break. Screen readers get the word.
    q.required ? el("span", { class: "sva-req", title: plain(t("sva.required")) }, el("span", { "aria-hidden": "true", text: "\u00a0*" }), el("span", { class: "sr-only", text: t("sva.required") })) : null,
  ];
  let clearBtn = null;
  const env = {
    t, ctx, id,
    described: group ? null : described,     // single controls carry the description themselves
    get: () => ctx.get(q.id),
    set: v => { ctx.set(q.id, v); paintClear(); },
  };
  const part = BUILD[q.type](q, env);
  if (!q.required && CLEARABLE.has(q.type) && part.clear) {
    clearBtn = el("button", { class: "btn quiet sva-clear", type: "button", text: t(q.type === "date" || q.type === "time" ? "sva.clearInput" : "sva.clear") });
    clearBtn.addEventListener("click", () => {
      part.clear();
      env.set(undefined);
      focusQuestion(box, { scroll: false });
    });
  }
  function paintClear() { if (clearBtn) clearBtn.hidden = ctx.get(q.id) == null; }
  paintClear();

  const box = el(group ? "fieldset" : "div", {
    class: `sva-q sva-t-${q.type}${clearBtn ? " can-clear" : ""}`, id: id.box, "data-qid": q.id,
    role: radios ? "radiogroup" : null,
    "aria-labelledby": radios ? id.title : null,
    "aria-describedby": group ? described : null,
    "aria-required": radios && q.required ? "true" : null,
    "data-inv": radios ? "" : null,
  },
    group
      ? el("legend", { class: "sva-qtitle", id: id.title }, title)
      : el("label", { class: "sva-qtitle", id: id.title, for: id.ctl }, title),
    q.desc ? el("p", { class: "sva-qdesc ugc", id: id.desc, text: q.desc }) : null,
    q.media ? ctx.media(q.media) : null,
    hint ? el("p", { class: "sva-hint", id: id.hint, text: hint }) : null,
    part.node,
    el("p", { class: "sva-err", id: id.err, hidden: true }),
    clearBtn);
  return box;
}

/**
 * Show a problem under a question (a string, or an element for the teacher's own words), or clear it with "".
 * keep: its line stays, empty, so that the questions below do not move while the student goes on answering.
 */
export function setError(node, msg, { keep = false } = {}) {
  const box = node && node.querySelector(".sva-err");
  if (!box) return;
  const still = keep && !msg && !box.hidden;
  if (still) box.style.minHeight = `${box.getBoundingClientRect().height}px`;       // (not rounded: nothing moves at all)
  else box.style.minHeight = "";
  box.replaceChildren(...(msg ? [msg] : []));
  box.hidden = !msg && !still;
  node.classList.toggle("invalid", !!msg);
  const marked = [...node.querySelectorAll("[data-inv]")];
  if (node.hasAttribute("data-inv")) marked.push(node);
  for (const c of marked) {
    if (msg) c.setAttribute("aria-invalid", "true");
    else c.removeAttribute("aria-invalid");
  }
}

/** Move to a question: its chosen option, or its first control. */
export function focusQuestion(node, { scroll = true } = {}) {
  if (!node) return;
  const c = node.querySelector("input[type=radio]:checked") || node.querySelector("input, select, textarea");
  if (scroll) node.scrollIntoView({ block: "center" });
  if (!c) return;
  try { c.focus({ preventScroll: true }); } catch { c.focus(); }
}

// ---------------------------------------------------------------- the controls of each question type

const textOf = v => (v == null ? "" : String(v));

/** "12 / 300 characters" under a text box (red when over). always: from the start (the teacher set a length); else
 *  only once the text comes near the limit. */
function counter(field, max, t, always = true) {
  const node = el("p", { class: "sva-count num" });
  const paint = () => {
    const n = [...field.value].length;
    node.hidden = !always && n < max * 0.8;
    node.textContent = t("sva.count", { n, max });
    node.classList.toggle("over", n > max);
  };
  paint();
  return { node, paint };
}

/** A small label above one control of a group. */
const mini = (label, control) => el("label", { class: "sva-mini" }, el("span", { class: "sva-mini-l", text: label }), control);
/** A box with its unit after it ("[ 5 ] 分"). */
const unit = (control, label) => el("label", { class: "sva-unit" }, control, el("span", { text: label }));

// Icons of the rating question (stroked; filled when chosen).
const ICONS = {
  star: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.7l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.55l-5.8 3.05 1.1-6.47-4.7-4.58 6.5-.95z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.3l-1.3-1.2C5.9 14.8 2.8 12 2.8 8.5c0-2.8 2.2-4.9 4.9-4.9 1.6 0 3.1.7 4.3 1.9 1.2-1.2 2.7-1.9 4.3-1.9 2.7 0 4.9 2.1 4.9 4.9 0 3.5-3.1 6.3-7.9 10.6z"/></svg>',
  thumb: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.5 10.2v9.6H3.6v-9.6zM9.5 19.8V10.3l3.7-6.4c.3-.6 1-.8 1.6-.6.9.4 1.4 1.3 1.2 2.3l-.8 3.6h4.3c1.3 0 2.3 1.2 2 2.5L20 18.2c-.2.9-1 1.6-2 1.6z"/></svg>',
};

const BUILD = {
  short(q, env) {
    const v = q.valid || {};
    // The number pad on phones has no minus sign on iPhones: use it only when negative numbers are not allowed.
    const mode = v.kind === "number" ? (v.min != null && v.min >= 0 ? "decimal" : null)
      : v.kind === "email" ? "email" : v.kind === "url" ? "url" : null;
    const inp = el("input", {
      type: "text", id: env.id.ctl, class: "sva-text", autocomplete: "off", enterkeyhint: "done",
      inputmode: mode, autocapitalize: mode === "email" || mode === "url" ? "none" : null, spellcheck: mode ? "false" : null,
      "aria-describedby": env.described, "aria-required": q.required ? "true" : null, "data-inv": "",
      placeholder: plain(env.t("sva.ph")),
    });
    inp.value = textOf(env.get());
    const count = v.kind === "length" && v.max != null ? counter(inp, v.max, env.t) : null;
    inp.addEventListener("input", () => { env.set(inp.value); if (count) count.paint(); });
    return { node: el("div", { class: "sva-field" }, inp, count && count.node) };
  },

  paragraph(q, env) {
    const v = q.valid || {};
    const max = v.kind === "length" && v.max != null ? v.max : LIMITS.paragraph;
    const ta = el("textarea", {
      id: env.id.ctl, class: "sva-area", rows: "2", placeholder: plain(env.t("sva.ph")),
      "aria-describedby": env.described, "aria-required": q.required ? "true" : null, "data-inv": "",
    });
    ta.value = textOf(env.get());
    const count = counter(ta, max, env.t, v.kind === "length");
    // The box grows with the text (no inner scroll bar on phones).
    const grow = () => {
      if (!ta.isConnected) return;
      ta.style.height = "auto";
      ta.style.height = `${ta.scrollHeight + (ta.offsetHeight - ta.clientHeight)}px`;   // + the borders
    };
    ta.addEventListener("input", () => { env.set(ta.value); grow(); count.paint(); });
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(grow);
    return { node: el("div", { class: "sva-field" }, ta, count.node) };
  },

  radio: (q, env) => choices(q, env, "radio"),
  checkbox: (q, env) => choices(q, env, "checkbox"),

  dropdown(q, env) {
    const cur = env.get();
    const sel = el("select", {
      id: env.id.ctl, class: "sva-select",
      "aria-describedby": env.described, "aria-required": q.required ? "true" : null, "data-inv": "",
    },
      el("option", { value: "", text: plain(env.t("sva.choose")) }),
      env.ctx.order(q, q.options).map(o => el("option", { value: o.id, text: o.label || "—" })));
    sel.value = typeof cur === "string" && q.options.some(o => o.id === cur) ? cur : "";
    sel.addEventListener("change", () => env.set(sel.value || undefined));
    return { node: el("div", { class: "sva-field" }, sel) };
  },

  scale(q, env) {
    const cur = Number(env.get());
    const radios = [], tiles = [];
    for (let v = q.lo; v <= q.hi; v++) {
      const end = v === q.lo ? q.loLabel : v === q.hi ? q.hiLabel : "";
      const r = el("input", { type: "radio", name: env.id.box, value: String(v), "aria-label": end ? `${v} ${end}` : String(v) });
      r.checked = cur === v;
      r.addEventListener("change", () => { if (r.checked) env.set(v); });
      radios.push(r);
      tiles.push(el("label", { class: "sva-pt" }, r, el("span", { class: "sva-pt-n num", "aria-hidden": "true", text: String(v) })));
    }
    // The end labels (read out with the end tiles, so hidden from screen readers here)
    const ends = q.loLabel || q.hiLabel
      ? el("div", { class: "sva-ends", "aria-hidden": "true" },
        el("span", { class: "lo" }, q.loLabel ? [el("b", { class: "num", text: String(q.lo) }), " ", el("span", { class: "ugc", text: q.loLabel })] : null),
        el("span", { class: "hi" }, q.hiLabel ? [el("span", { class: "ugc", text: q.hiLabel }), " ", el("b", { class: "num", text: String(q.hi) })] : null))
      : null;
    return {
      node: el("div", { class: "sva-scale" }, ends, el("div", { class: "sva-pts" + (tiles.length > 7 ? " many" : ""), style: `--n: ${tiles.length}` }, tiles)),
      clear: () => { for (const r of radios) r.checked = false; },
    };
  },

  rating(q, env) {
    const t = env.t, cur = Number(env.get());
    const labs = [], radios = [];
    for (let v = 1; v <= q.hi; v++) {
      const r = el("input", { type: "radio", name: env.id.box, value: String(v), "aria-label": plain(t("sva.rating.n", { n: v, hi: q.hi })) });
      r.checked = cur === v;
      const ico = el("span", { class: "sva-ico" });
      ico.innerHTML = ICONS[q.icon] || ICONS.star;   // our own fixed SVG, no user text
      labs.push(el("label", { class: "sva-star" }, r, ico));
      radios.push(r);
    }
    const val = el("span", { class: "sva-rate-val num", "aria-hidden": "true" });
    const paint = n => {
      labs.forEach((l, i) => l.classList.toggle("on", i < n));
      val.textContent = n ? t("sva.rating.of", { n, hi: q.hi }) : "";
    };
    radios.forEach((r, i) => r.addEventListener("change", () => { if (r.checked) { paint(i + 1); env.set(i + 1); } }));
    paint(Number.isInteger(cur) ? cur : 0);
    return {
      node: el("div", { class: "sva-rating" }, el("div", { class: "sva-stars" }, labs), val),
      clear: () => { for (const r of radios) r.checked = false; paint(0); },
    };
  },

  grid: (q, env) => grid(q, env, false),
  checkgrid: (q, env) => grid(q, env, true),

  date(q, env) {
    const t = env.t, p = dateParts(q, env.get());
    let dateIn = null, monthSel = null, daySel = null, timeIn = null;
    const read = () => env.set(dateValue(q, {
      date: dateIn && dateIn.value, month: monthSel && monthSel.value, day: daySel && daySel.value, time: timeIn && timeIn.value,
    }) || undefined);
    const parts = [];
    if (q.year) {
      // max keeps the year at four digits (the stored form is YYYY-MM-DD)
      dateIn = el("input", { type: "date", class: "sva-date-in", max: "9999-12-31", "data-inv": "" });
      dateIn.value = p.date;
      if (q.time) parts.push(mini(t("sva.date.date"), dateIn));
      else {
        dateIn.id = env.id.ctl;   // the only control: labelled by the question title
        if (env.described) dateIn.setAttribute("aria-describedby", env.described);
        if (q.required) dateIn.setAttribute("aria-required", "true");
        parts.push(dateIn);
      }
      dateIn.addEventListener("input", read);
      dateIn.addEventListener("change", read);
    } else {
      const months = new Intl.DateTimeFormat(env.ctx.lang === "en" ? "en-GB" : "ja-JP", { month: "long", timeZone: "UTC" });
      monthSel = el("select", { class: "sva-select sva-month", "data-inv": "" },
        el("option", { value: "", text: "—" }),
        Array.from({ length: 12 }, (_, i) => el("option", { value: String(i + 1), text: months.format(Date.UTC(2000, i, 1)) })));
      monthSel.value = p.month;
      daySel = el("select", { class: "sva-select sva-day", "data-inv": "" });
      // Only the days of the chosen month (29 February is allowed: the year is not asked).
      const fillDays = keep => {
        const max = daysIn(Number(monthSel.value));
        daySel.replaceChildren(el("option", { value: "", text: "—" }),
          ...Array.from({ length: max }, (_, i) => el("option", { value: String(i + 1), text: plain(t("sva.date.dayN", { n: i + 1 })) })));
        daySel.value = keep && Number(keep) <= max ? String(Number(keep)) : "";
      };
      fillDays(p.day);
      monthSel.addEventListener("change", () => { fillDays(daySel.value); read(); });
      daySel.addEventListener("change", read);
      parts.push(mini(t("sva.date.month"), monthSel), mini(t("sva.date.day"), daySel));
    }
    if (q.time) {
      timeIn = el("input", { type: "time", class: "sva-time-in", "data-inv": "" });
      timeIn.value = p.time;
      timeIn.addEventListener("input", read);
      timeIn.addEventListener("change", read);
      parts.push(mini(t("sva.date.time"), timeIn));
    }
    return {
      node: el("div", { class: "sva-parts" }, parts),
      clear: () => {
        if (dateIn) dateIn.value = "";
        if (monthSel) { monthSel.value = ""; daySel.value = ""; }
        if (timeIn) timeIn.value = "";
      },
    };
  },

  time(q, env) {
    const t = env.t;
    if (q.duration) {
      const [h, m, s] = durationParts(env.get());
      const box = (value, size) => {
        const inp = el("input", { type: "text", inputmode: "numeric", class: "sva-dur-in num", autocomplete: "off", maxlength: String(size), "data-inv": "" });
        inp.value = value;
        return inp;
      };
      const H = box(h, 3), M = box(m, 2), S = box(s, 2);
      const read = () => env.set(durationValue(H.value, M.value, S.value) || undefined);
      for (const x of [H, M, S]) x.addEventListener("input", read);
      return {
        node: el("div", { class: "sva-parts" }, unit(H, t("sva.time.h")), unit(M, t("sva.time.m")), unit(S, t("sva.time.s"))),
        clear: () => { H.value = ""; M.value = ""; S.value = ""; },
      };
    }
    const cur = env.get();
    const inp = el("input", {
      type: "time", id: env.id.ctl, class: "sva-time-in",
      "aria-describedby": env.described, "aria-required": q.required ? "true" : null, "data-inv": "",
    });
    inp.value = typeof cur === "string" && /^\d{2}:\d{2}$/.test(cur) ? cur : "";
    const read = () => env.set(timeValue(inp.value) || undefined);
    inp.addEventListener("input", read);
    inp.addEventListener("change", read);
    return { node: el("div", { class: "sva-field" }, inp), clear: () => { inp.value = ""; } };
  },
};

/** Radio buttons or checkboxes, with "Other" and its text box last. */
function choices(q, env, kind) {
  const t = env.t, name = env.id.box, cur = env.get();
  const multi = kind === "checkbox";
  const has = id => (multi ? Array.isArray(cur) && cur.includes(id) : cur === id);
  const inputs = [];
  const rows = env.ctx.order(q, q.options).map(o => {
    const inp = el("input", { type: kind, name, value: o.id, "data-inv": multi ? "" : null });
    inp.checked = has(o.id);
    inputs.push(inp);
    return el("label", { class: "sva-opt" }, inp, el("span", { class: "sva-opt-text ugc", text: o.label || "—" }));
  });

  let otherIn = null, otherText = null, otherRow = null;
  const read = () => {
    if (!multi) {
      const on = inputs.find(x => x.checked);
      env.set(on ? on.value : otherIn && otherIn.checked ? OTHER_MARK + otherText.value : undefined);
      return;
    }
    const list = inputs.filter(x => x.checked).map(x => x.value);
    if (otherIn && otherIn.checked) list.push(OTHER_MARK + otherText.value);
    env.set(list.length ? list : undefined);
  };
  if (q.other) {
    const mine = multi ? (Array.isArray(cur) ? cur.find(isOther) : undefined) : (isOther(cur) ? cur : undefined);
    otherIn = el("input", { type: kind, name, value: OTHER_MARK, "data-inv": multi ? "" : null });
    otherIn.checked = mine !== undefined;
    otherText = el("input", { type: "text", class: "sva-other-text", autocomplete: "off", enterkeyhint: "done", "aria-label": plain(t("sva.otherText")) });
    otherText.value = mine !== undefined ? mine.slice(OTHER_MARK.length) : "";
    const lab = el("label", { class: "sva-other-label" }, otherIn, el("span", { text: t("sva.other") }));
    otherRow = el("div", { class: "sva-opt sva-other" }, lab, otherText);
    // A click or tap on "Other" goes on to its text box; the arrow keys (clicks with detail 0) do not.
    let byPointer = false;
    lab.addEventListener("click", e => {
      if (e.detail > 0) { byPointer = true; setTimeout(() => { byPointer = false; }, 0); }
    }, true);
    otherIn.addEventListener("change", () => { if (byPointer && otherIn.checked) otherText.focus(); });
    otherIn.addEventListener("change", read);
    // Writing in the box chooses "Other".
    otherText.addEventListener("input", () => {
      if (!otherIn.checked) otherIn.checked = true;
      read();
    });
  }
  for (const x of inputs) x.addEventListener("change", read);
  return {
    node: el("div", { class: "sva-opts" }, rows, otherRow),
    clear: () => {
      for (const x of inputs) x.checked = false;
      if (otherIn) otherIn.checked = false;
    },
  };
}

/** A grid: one radio button (or several checkboxes) per row, laid out to fit its card (gridLayout above). */
function grid(q, env, multi) {
  const cur = env.get();
  const cols = q.cols;
  const byRow = new Map();   // row id → its inputs
  const head = el("div", { class: "sva-grid-head", "aria-hidden": "true" },
    el("span"), cols.map(c => el("span", { class: "sva-grid-col ugc", text: c.label || "—" })));
  const rows = env.ctx.order(q, q.rows).map(r => {
    const rid = `${env.id.box}-r-${r.id}`;
    const inputs = cols.map(c => {
      const inp = el("input", { type: multi ? "checkbox" : "radio", name: `${env.id.box}-${r.id}`, value: c.id, "data-inv": multi ? "" : null });
      inp.checked = multi ? !!(cur && Array.isArray(cur[r.id]) && cur[r.id].includes(c.id)) : !!(cur && cur[r.id] === c.id);
      inp.addEventListener("change", () => read(r.id, inp));
      return inp;
    });
    byRow.set(r.id, inputs);
    return el("div", {
      class: "sva-grid-row", role: multi ? "group" : "radiogroup", "aria-labelledby": rid,
      "aria-required": !multi && q.required ? "true" : null, "data-inv": multi ? null : "",
    },
      el("span", { class: "sva-grid-rlabel ugc", id: rid, text: r.label || "—" }),
      el("div", { class: "sva-cells" }, inputs.map((inp, k) =>
        el("label", { class: "sva-cell" }, inp, el("span", { class: "sva-cell-name ugc", text: cols[k].label || "—" })))));
  });

  function read(rowId, inp) {
    if (multi) {
      const out = {};
      for (const [id, inputs] of byRow) {
        const on = inputs.filter(x => x.checked).map(x => x.value);
        if (on.length) out[id] = on;
      }
      env.set(Object.keys(out).length ? out : undefined);
      return;
    }
    if (!inp.checked) return;
    // "One per column": the row that had this column loses it, on the screen too.
    if (q.perCol) {
      for (const [id, inputs] of byRow) if (id !== rowId) for (const x of inputs) if (x.checked && x.value === inp.value) x.checked = false;
    }
    env.set(setGridCell(q, env.get(), rowId, inp.value));
  }

  const box = el("div", { class: "sva-grid", style: `--cols: ${cols.length}` }, head, rows);
  const node = el("div", { class: "sva-grid-wrap" }, box);
  const fit = width => {
    if (!width) return;
    const g = gridLayout(q, width);
    box.dataset.layout = g.layout;
    box.style.setProperty("--row", g.row + "px");
    box.style.setProperty("--col", g.col + "px");
  };
  fit(Math.min(document.documentElement.clientWidth || 390, 736) - 64);     // about the card's inside, until it is measured
  if (typeof ResizeObserver === "function") new ResizeObserver(es => fit(es[0].contentRect.width)).observe(node);
  return {
    node,
    clear: () => { for (const inputs of byRow.values()) for (const x of inputs) x.checked = false; },
  };
}

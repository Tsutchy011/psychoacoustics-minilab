// セクションごとに画像で保存: the pictures to hand out after class, one for each section of a survey (js/survey/section-report.js).
// They are chosen and looked at in a dialog, or saved at one press. Used by 統計の図 (js/survey/figure-card.js) and by the
// results of a 授業パック (js/pack-admin.js). Everything is drawn and saved in this browser.
//   A source, src, says what there is: { form, data(), defs(), about(), get(), set(options), hold? }
//     data(): { rows, ctx, made }: the answers that count, what figureOf needs, and whether they are made up (before class);
//     defs(): the figures that the teacher has made; about(): { title, survey, day } for the pictures and their names;
//     get(), set(): the choices of the dialog, kept by the page; hold(): a press has begun, nothing may be replaced until its end
//   sheetsNow(src) → the sheets as the choices say, with the written questions that the teacher can add (more; there may be
//     nothing else); ready: there are answers in it, so that it can be saved
//   inIt(sheet, options) → 「図8個」; canPick(sheet) → is there something to choose from?
//   saveSheets(src, sheets, { svg, step }) → how many were saved; step(i, n): the i-th of n is next (false: stop here)
//   openSheets(src, { id, closed }) → { update(), close() }; id: the sheet that is open at first
// Styles: .sv-sheet-* in css/survey-panel.css.

import { t, lang } from "../i18n.js";
import { el, put, saveBlob, sleep } from "../util.js";
import { DEMO } from "../api.js";
import { breakJa } from "../wrap-ja.js";
import { svgToPng } from "../charts.js";
import { daysText, fileName } from "../report.js";
import { sheet } from "../ui.js";
import { cleanSheet, figsIn, sheetScale, sheetsOf, sheetSvg, SHEET_PARTS } from "./section-report.js";
import { titleOf } from "./figure-text.js";
import { w, p, field, fill, flag, seg, without } from "./figure-set.js";

export function sheetsNow(src) {
  const { ctx, made } = src.data(), options = cleanSheet(src.get());
  return sheetsOf(src.form, src.defs(), ctx, { split: options.split, take: options.take, offer: true }).map(s => ({ ...s, ready: !made && figsIn(s, options).length > 0 }));
}
const drawn = f => !!f.R.kind && f.R.people > 0, allOf = s => [...s.figs, ...s.more], answered = s => allOf(s).some(f => f.R.people || f.R.answered);
export const canPick = s => allOf(s).some(drawn);
export function inIt(s, options) {
  const n = figsIn(s, options).length;
  return w(n ? "c.sheet.n" : answered(s) ? "c.sheet.none" : "c.sheet.noAnswer", { n });
}

function pictureOf(src, s) {
  const { rows, ctx, made } = src.data(), a = src.about();
  return sheetSvg(src.form, s, t, {
    ctx, options: cleanSheet(src.get()), eyebrow: [...new Set([a.title, a.survey])].filter(x => x && x !== s.title).join(p("gap")),
    day: made ? "" : daysText(rows.map(x => x.at), lang()), made: made ? p("c.madeMark") : "",
  });
}

export async function saveSheets(src, sheets, { svg = false, step = () => true } = {}) {
  const a = src.about(), names = new Set();
  let n = 0;
  for (const s of sheets) {
    if (step(n + 1, sheets.length) === false) break;
    if (n) await sleep(700);                                // a browser may drop files that come all at once
    const pic = pictureOf(src, s), blob = svg ? new Blob([pic], { type: "image/svg+xml" }) : await svgToPng(pic, sheetScale(pic));
    let name = "";
    for (let i = 1; !name || names.has(name); i++) name = fileName([a.title, s.title, i > 1 ? i : "", a.day], svg ? "svg" : "png");
    names.add(name);
    saveBlob(blob, name);
    n++;
  }
  return n;
}

/** The headings in as few letters as they are told apart by: ①・②, or nothing where that takes too long. */
function headNames(sheets) {
  const heads = [...new Set(sheets.flatMap(s => s.heads).filter(Boolean))], marks = heads.map(h => (h.match(/^[\u2460-\u2473]/) || [h])[0]);
  return marks.join("").length <= 12 ? marks.join(p("dot")) : "";
}

export function openSheets(src, { id = null, closed = () => {} } = {}) {
  let list = [], at = id, seen = "", wasMade = false, busy = false, open = true;
  const options = () => cleanSheet(src.get()), change = next => { src.set(cleanSheet({ ...options(), ...next })); draw(); };
  const now = () => list.find(s => s.id === at) || (at == null ? null : list.find(s => s.section.id === String(at).split("/")[0])) || list.find(s => s.ready) || list[0];

  const secs = el("div", { class: "sv-sheet-secs" }), opts = el("div", { class: "sv-sheet-opts" });
  const pre = el("div", { class: "sv-sheet-pre", "data-testid": "sheet-picture" });
  const say = el("p", { class: "sv-sheet-say", role: "status", "data-testid": "sheet-status" });
  const one = el("button", { type: "submit", class: "btn primary", "data-testid": "sheet-save" });
  const every = el("button", { type: "button", class: "btn", "data-testid": "sheet-all", onclick: () => save(list.filter(s => s.ready)) });
  const many = el("p", { class: "hint" });
  const svg = el("button", { type: "button", class: "btn quiet", "data-testid": "sheet-svg", onclick: () => save([now()], true) }, w("c.sheet.svg"));
  const shut = el("button", { type: "button", class: "btn", "data-testid": "sheet-close", onclick: () => dlg.close() }, w("c.big.close"));

  function buttons() {
    const s = now(), ready = list.filter(x => x.ready), parts = new Set(ready.map(x => x.section.id)).size;
    put(one, w(list.length > 1 ? "c.sheet.one" : "c.sheet.save"));
    one.disabled = svg.disabled = busy || !s || !s.ready;
    put(every, w(parts > 1 ? "c.sheet.all" : "c.sheet.allOf", { s: parts, n: ready.length }));
    every.disabled = busy;
    every.hidden = many.hidden = ready.length < 2;
    put(many, w("c.sheet.many", { n: ready.length }));
  }
  function draw(live = false) {
    const o = options(), { made } = src.data();
    list = sheetsNow(src);
    const s = now(), canSplit = list.some(x => x.heads.length), heads = canSplit ? headNames(list) : "";
    fill(secs, () => (list.length < 2 ? [] : [field(w("c.sheet.secs"), el("div", { class: "sv-sheet-list", role: "radiogroup", "aria-label": p("c.sheet.secs"), "data-top": "secs", "data-testid": "sheet-sections" }, list.map(x =>
      el("label", { class: "sv-sheet-row" + (x === s ? " on" : "") },
        el("input", { type: "radio", name: "sheet-section", checked: x === s, "data-fk": "s:" + x.id, onchange: () => { at = x.id; put(say); draw(); } }),
        el("span", { class: "ugc", text: breakJa(x.title) }), el("small", {}, inIt(x, o))))))]), live);
    fill(opts, () => [
      field(w("c.sheet.cols"), seg("sheet-cols", ["0", "1", "2"].map(x => ({ id: x, label: w("c.sheet.cols." + x) })), String(o.cols), x => change({ cols: Number(x) }), p("c.sheet.cols")),
        el("p", { class: "hint" }, w("c.sheet.cols.note")),
        canSplit ? flag("sheet-split", o.split, x => { at = s ? s.section.id : at; change({ split: x }); }, heads ? w("c.sheet.splitOf", { names: heads }) : w("c.sheet.split")) : null,
        canSplit ? el("p", { class: "hint" }, w("c.sheet.split.note")) : null),
      field(w("c.sheet.parts"), el("div", { class: "stack tight" },
        SHEET_PARTS.map(k => flag("sheet-" + k, o.parts[k], x => change({ parts: { ...o.parts, [k]: x } }), w("c.sheet." + k))),
        flag("sheet-less", !o.every, x => change({ every: !x }), w("c.sheet.less")))),
      s ? figuresOf(s, o) : null,
    ], live);
    picture(s, made);
    buttons();
  }
  /** Which figures of the sheet are in it: folded, for those who want to leave some out, or to add what students wrote. */
  function figuresOf(s, o) {
    const all = allOf(s).sort((a, b) => (a.no || Infinity) - (b.no || Infinity)), n = figsIn(s, o).length;
    // What is in by itself can be left out; what students wrote is only in when it has been chosen
    const pick = (f, yes) => { const key = f.written ? "take" : "skip"; change({ [key]: yes === f.written ? [...o[key], f.key] : without(o[key], [f.key]) }); };
    const noteOn = f => (!drawn(f) ? w(f.written && f.R.answered ? "c.sheet.noWords" : "c.sheet.noAnswer") : f.written ? w(f.def.of[0].endsWith("#") ? "c.of.cats" : "c.of.words") : f.made ? w("c.no", { n: src.defs().indexOf(f.def) + 1 }) : null);
    const box = el("details", { class: "more sv-sheet-figs", "data-testid": "sheet-figs" },
      el("summary", { onclick: () => { figsOpen = !box.open; } }, w("c.sheet.figs", { n, all: all.length })),
      el("div", { class: "stack tight", "data-top": "figs" }, all.map(f => {
        const note = noteOn(f);
        return el("label", { class: "choice" },
          el("input", { type: "checkbox", checked: drawn(f) && !s.more.includes(f) && !o.skip.includes(f.key), disabled: !drawn(f), "data-fk": "f:" + f.key, "data-testid": "sheet-fig", onchange: e => pick(f, e.target.checked) }),
          el("span", {}, f.no ? el("span", { class: "sv-qno", text: p("q", { n: f.no }) }) : null, el("span", { class: "ugc", text: breakJa(titleOf(f.R, f.def, t)) }), note ? el("small", {}, note) : null));
      })));
    box.open = figsOpen || (!n && canPick(s));              // nothing is in the picture: the list is what comes next
    return el("div", { class: "stack tight" }, box, s.more.some(drawn) ? el("p", { class: "hint", "data-testid": "sheet-written" }, w("c.sheet.written")) : null);
  }
  let figsOpen = false;
  function picture(s, made) {
    const has = !!s && figsIn(s, options()).length > 0, key = has ? pictureOf(src, s) : "";
    if (made !== wasMade) put(say, made ? w("c.sheet.made") : "");
    wasMade = made;
    if (has && key === seen) return;
    if (has) { pre.innerHTML = key; pre.setAttribute("role", "img"); pre.setAttribute("aria-label", p("c.sheet.pic", { title: s.title })); }
    else { put(pre, el("p", { class: "hint" }, w(!s || !answered(s) ? "c.sheet.empty" : canPick(s) ? "c.sheet.pickOne" : "c.sheet.nothing"))); pre.removeAttribute("role"); pre.removeAttribute("aria-label"); }
    seen = key;
  }
  async function save(sheets, asSvg = false) {
    if (busy || !sheets.length || !sheets.every(s => s && s.ready)) return;
    busy = true;
    buttons();
    try {
      const n = await saveSheets(src, sheets, { svg: asSvg, step: (i, all) => { if (open) put(say, w("c.sheet.step", { i, n: all })); return open; } });
      put(say, DEMO ? t("demo.saveNote") : n > 1 ? w("c.sheet.saved", { n }) : t("share.saved"));
    } catch { put(say, t("err.other", { code: "png" })); }
    busy = false;
    if (open) buttons();
  }

  draw();
  const dlg = sheet({
    title: w(list.length > 1 ? "c.give.sheets" : "c.give.sheet"), testid: "sheet-dialog", cls: "wide sv-sheet", submit: () => save([now()]),
    fields: [el("div", { class: "sv-sheet-side" }, secs, opts, el("div", { class: "sv-sheet-acts" }, say, el("div", { class: "row" }, shut, one)), el("div", { class: "sv-sheet-more" }, every, many, el("div", { class: "row" }, svg, el("span", { class: "hint" }, w("c.save.svgNote"))))), pre],
  });
  dlg.node.addEventListener("pointerdown", () => { if (src.hold) src.hold(); });
  dlg.node.addEventListener("close", () => { open = false; closed(); });
  return { update: () => draw(true), close: dlg.close };
}

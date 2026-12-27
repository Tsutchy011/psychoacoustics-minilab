// セクションごとに画像で保存: the pictures to hand out after class, one for each section of a survey (js/survey/section-report.js).
// They are chosen and looked at in a dialog, or saved at one press. Used by 統計の図 (js/survey/figure-card.js) and by the
// results of a 授業パック (js/pack-admin.js). Everything is drawn and saved in this browser.
//   A source, src, says what there is: { form, data(), defs(), about(), get(), set(options), hold?, rightButton? }
//     data(): { rows, ctx, made }: the answers that count, what figureOf needs, and whether they are made up (before class);
//     defs(): the figures that the teacher has made; about(): { title, survey, day } for the pictures and their names;
//     get(), set(): the choices of the dialog, kept by the page; hold(): a press has begun, nothing may be replaced until its end;
//     rightButton(R, attrs, at): 正解を入れる for the grid of this figure; at: what openSheets gets when it opens again after it
//   sheetsNow(src) → the sheets as the choices say, with the written questions that the teacher can add (more; there may be
//     nothing else); ready: there are answers in it, so that it can be saved
//   inIt(sheet, options) → 「図8個」; canPick(sheet) → is there something to choose from?
//   saveSheets(src, sheets, { svg, step }) → how many were saved; step(i, n): the i-th of n is next (false: stop here)
//   openSheets(src, { id, about, said, closed }) → { update(), close() }; id: the sheet that is open at first; about: a question
//     whose figure is chosen in it; said: { text, act: { label, testid, run } }, what has been done just before, with the way back
// 図のスタイル in the dialog changes how the figures look in these pictures, and only there (looks, js/survey/figure.js): all of a
// sheet at once, those that go together, or one, which can also be chosen by a press on it in the picture.
// Styles: .sv-sheet-* in css/survey-panel.css.

import { t, lang, plain } from "../i18n.js";
import { el, put, saveBlob, sleep } from "../util.js";
import { DEMO } from "../api.js";
import { breakJa } from "../wrap-ja.js";
import { svgToPng } from "../charts.js";
import { daysText, fileName } from "../report.js";
import { sheet } from "../ui.js";
import { cleanSheet, figsIn, sheetScale, sheetsOf, sheetSvg, SHEET_PARTS } from "./section-report.js";
import { LOOK, figureOf, gridIn, lookBeside, lookOf, seriesOf } from "./figure.js";
import { titleOf } from "./figure-text.js";
import { w, p, field, fill, flag, seg, styleParts, without } from "./figure-set.js";

export function sheetsNow(src) {
  const { ctx, made } = src.data(), options = cleanSheet(src.get());
  return sheetsOf(src.form, src.defs(), ctx, { split: options.split, take: options.take, looks: options.looks, offer: true }).map(s => ({ ...s, ready: !made && figsIn(s, options).length > 0 }));
}
const drawn = f => !!f.R.kind && f.R.people > 0, allOf = s => [...s.figs, ...s.more], answered = s => allOf(s).some(f => f.R.people || f.R.answered);
/** A written question of which no two people wrote the same word: it can be drawn if the teacher says so. */
const lone = f => f.written && !drawn(f) && f.R.answered > 0;
export const canPick = s => allOf(s).some(f => drawn(f) || lone(f));
export function inIt(s, options) {
  const n = figsIn(s, options).length;
  return w(n ? "c.sheet.n" : answered(s) ? "c.sheet.none" : "c.sheet.noAnswer", { n });
}

function pictureOf(src, s, keyed = false) {
  const { rows, ctx, made } = src.data(), a = src.about();
  return sheetSvg(src.form, s, t, {
    ctx, options: cleanSheet(src.get()), eyebrow: [...new Set([a.title, a.survey])].filter(x => x && x !== s.title).join(p("gap")),
    day: made ? "" : daysText(rows.map(x => x.at), lang()), made: made ? p("c.madeMark") : "", keyed,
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

export function openSheets(src, { id = null, about = "", said = null, closed = () => {} } = {}) {
  let list = [], at = id, aim = "", seen = "", wasMade = false, busy = false, open = true, figsOpen = false, styleOpen = false;
  let aimed = [];                                           // what 図のスタイル is for: the figures that aim, its choice, stands for
  const options = () => cleanSheet(src.get()), change = next => { src.set(cleanSheet({ ...options(), ...next })); draw(); };
  const now = () => list.find(s => s.id === at) || (at == null ? null : list.find(s => s.section.id === String(at).split("/")[0])) || list.find(s => s.ready) || list[0];

  const secs = el("div", { class: "sv-sheet-secs" }), opts = el("div", { class: "sv-sheet-opts" });
  const pre = el("div", { class: "sv-sheet-pre", "data-testid": "sheet-picture", onclick: e => aimAt(e.target.closest("[data-key]")) });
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
        el("input", { type: "radio", name: "sheet-section", checked: x === s, "data-fk": "s:" + x.id, onchange: () => { at = x.id; aim = ""; put(say); draw(); } }),
        el("span", { class: "ugc", text: breakJa(x.title) }), el("small", {}, inIt(x, o))))))]), live);
    fill(opts, () => [
      s ? styleField(s, o) : null,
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
    for (const r of pre.querySelectorAll("[data-key]")) r.classList.toggle("on", !!aim && aimed.some(f => f.key === r.dataset.key));
    buttons();
  }
  /** What a style can be for: all figures of the sheet, those under one heading, those with the same choices, or one of them. */
  function aimsOf(s, figs) {
    const sets = [{ id: "", figs, name: p("c.sheet.look.all", { n: figs.length }) }], parts = [];
    const add = (id1, some, name) => { if (some.length > 1 && !sets.some(x => x.figs.length === some.length && some.every(f => x.figs.includes(f)))) sets.push({ id: id1, figs: some, name }); };
    for (const f of s.figs) { if (f.head || !parts.length) parts.push({ head: f.head, figs: [] }); if (figs.includes(f)) parts[parts.length - 1].figs.push(f); }
    parts.forEach((x, i) => { if (x.head) add("h" + i, x.figs, p("c.sheet.look.head", { head: x.head, n: x.figs.length })); });
    seriesOf(src.form).forEach((x, i) => { const some = figs.filter(f => f.own.of.length === 1 && x.ids.includes(f.own.of[0])); add("a" + i, some, p("c.sheet.look.alike", { n: some.length, nos: some.map(f => f.no).join(p("dot")) })); });
    return { sets, each: figs.map(f => ({ id: f.key, figs: [f], name: [f.no ? p("q", { n: f.no }) : "", plain(titleOf(f.R, f.def, t))].filter(Boolean).join(p("gap")) })) };
  }
  /** 図のスタイル: the kinds that fit as small pictures, the other settings folded below them. */
  function styleField(s, o) {
    const figs = figsIn(s, o), { sets, each } = aimsOf(s, figs), all = [...sets, ...each], first = about && each.find(x => x.figs[0].own.of.join() === about);
    const { id: id1, figs: some } = first || all.find(x => x.id === aim) || sets[0], work = def => { const { ctx } = src.data(); return figureOf(src.form, def, ctx.rows, ctx); };
    [aim, aimed, about] = [id1, some, ""];
    if (!figs.length) return null;
    const restyle = next => {
      const looks = { ...options().looks }, given = next.parts ? { values: next.parts.values } : next;
      for (const f of some) {
        if (given.kind && !f.R.kinds.includes(given.kind)) continue;         // it cannot be drawn so: it stays as it is
        const look = lookBeside(f.own, { ...looks[f.key], ...given }, looks[f.key] && looks[f.key].kind ? work(f.own).kind : f.R.kind);
        if (Object.keys(look).length) looks[f.key] = look; else delete looks[f.key];
      }
      change({ looks });
    };
    const parts = styleParts({ now: () => some[0], work, change: restyle, type: restyle, mixed: k => new Set(some.map(f => lookOf(f.def, k))).size > 1 });
    const option = x => el("option", { value: x.id, selected: x.id === aim }, x.name + (x.figs.length === 1 && o.looks[x.id] ? p("c.sheet.look.changed") : ""));
    const menu1 = figs.length < 2 ? null : el("select", { "aria-label": p("c.sheet.look.of"), "data-fk": "look-of", "data-testid": "sheet-look-of", onchange: e => { aim = e.target.value; draw(); } },
      el("optgroup", { label: p("c.sheet.look.some") }, sets.map(option)), el("optgroup", { label: p("c.sheet.look.each") }, each.map(option)));
    const more = el("details", { class: "more", "data-testid": "sheet-look-more" }, el("summary", { onclick: () => { styleOpen = !more.open; } }, w("c.style.more")), el("div", { class: "sv-fig-in" }, parts.how(k => LOOK.includes(k)), parts.color()));
    more.open = styleOpen;
    const back = () => { change({ looks: Object.fromEntries(Object.entries(options().looks).filter(([k]) => !some.some(f => f.key === k))) }); toStyle(); };
    return el("div", { class: "field sv-an-field sv-sheet-look", role: "group", "aria-label": p("c.sheet.look"), "data-testid": "sheet-look" }, el("span", {}, w("c.sheet.look")),
      menu1, menu1 ? el("p", { class: "hint" }, w("c.sheet.look.press")) : null, parts.kind(some), some.map(f => rightHint(s, f, some.length > 1)).find(Boolean) || null, more,
      some.some(f => o.looks[f.key]) ? el("div", { class: "sv-sheet-own", "data-testid": "sheet-look-changed" }, el("p", { class: "hint" }, w("c.sheet.look.only")), el("button", { type: "button", class: "btn pill", "data-testid": "sheet-look-own", onclick: back }, w("c.sheet.look.own"))) : null);
  }
  /** Of a grid without right answers: with them there is one more kind, how many were right. Of one that has them: the way to
   *  change them. named: it is one of several figures. */
  function rightHint(s, f, named) {
    const { made, ctx } = src.data(), g = made || f.R.vars.length < 2 ? null : gridIn(src.form, f.R), known = !!g && f.R.all.some(v => ctx.right && ctx.right(v.id).length);
    if (!g || (known ? named : f.R.kinds.includes("rate"))) return null;
    const b = src.rightButton ? src.rightButton(f.R, { class: "btn pill", "data-fk": "right-add", "data-testid": "sheet-right-add" }, { id: s.id, about: g.key }) : null;
    if (known) return b ? el("div", {}, b) : null;
    return el("p", { class: "hint sv-fig-ratehint" }, el("span", {}, named ? w("c.right.hintOf", { q: p("q", { n: g.no }) }) : w("c.right.hint"), b ? null : [p("sp"), w("c.right.there")]), b ? [" ", b] : null);
  }
  /** A button is gone after its press: the focus goes to the first field. */
  const toStyle = () => { const a = opts.querySelector("[data-fk]"); if (a) a.focus({ preventScroll: true }); };
  /** A press on a figure in the picture: the style is for this one; once more: for all again. */
  function aimAt(place) {
    if (!place) return;
    aim = aim === place.dataset.key ? "" : place.dataset.key;
    draw();
    const here = opts.querySelector('[data-testid="sheet-look"]');
    if (here) here.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  /** Which figures of the sheet are in it: folded, for those who want to leave some out, or to add what students wrote. */
  function figuresOf(s, o) {
    const all = allOf(s).sort((a, b) => (a.no || Infinity) - (b.no || Infinity)), n = figsIn(s, o).length, rest = s.more.filter(drawn);
    // What is in by itself can be left out; what students wrote is only in when it has been chosen
    const pick = (f, yes) => { const key = f.written ? "take" : "skip"; change({ [key]: yes === f.written ? [...o[key], f.key] : without(o[key], [f.key]) }); };
    const noteOn = f => (!drawn(f) ? w(lone(f) ? "c.sheet.noWords" : "c.sheet.noAnswer") : f.written ? w(f.def.of[0].endsWith("#") ? "c.of.cats" : "c.of.words") : f.made ? w("c.no", { n: src.defs().indexOf(f.own) + 1 }) : null);
    const box = el("details", { class: "more sv-sheet-figs", "data-testid": "sheet-figs" },
      el("summary", { onclick: () => { figsOpen = !box.open; } }, w("c.sheet.figs", { n, all: all.length })),
      rest.length > 1 ? el("button", { type: "button", class: "btn pill", "data-testid": "sheet-take-all", onclick: () => change({ take: [...o.take, ...rest.map(f => f.key)] }) }, w("c.sheet.takeAll", { n: rest.length })) : null,
      el("div", { class: "stack tight" }, all.map(f => {
        const note = noteOn(f);
        return el("div", { class: "sv-sheet-fig" }, el("label", { class: "choice" },
          el("input", { type: "checkbox", checked: drawn(f) && !s.more.includes(f) && !o.skip.includes(f.key), disabled: !drawn(f), "data-fk": "f:" + f.key, "data-testid": "sheet-fig", onchange: e => pick(f, e.target.checked) }),
          el("span", {}, f.no ? el("span", { class: "sv-qno", text: p("q", { n: f.no }) }) : null, el("span", { class: "ugc", text: breakJa(titleOf(f.R, f.def, t)) }), note ? el("small", {}, note) : null)),
          lone(f) ? el("button", { type: "button", class: "btn pill", "data-testid": "sheet-rare", "aria-label": `${p("q", { n: f.no })} ${p("c.rare")}`, onclick: () => change({ take: [...o.take, f.key], looks: { ...o.looks, [f.key]: { ...o.looks[f.key], rare: "on" } } }) }, w("c.rare")) : null);
      })));
    if (!n && canPick(s)) figsOpen = true;                  // nothing is in the picture: the list is what comes next, for one question after the other
    box.open = figsOpen;
    return el("div", { class: "stack tight" }, box, s.more.some(drawn) ? el("p", { class: "hint", "data-testid": "sheet-written" }, w("c.sheet.written")) : null);
  }
  function picture(s, made) {
    const n = s ? figsIn(s, options()).length : 0, has = n > 0, key = has ? pictureOf(src, s, n > 1) : "";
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
  if (said) put(say, el("span", {}, said.text), " ", el("button", { type: "button", class: "btn pill", "data-testid": said.act.testid, onclick: () => { said.act.run(); put(say); draw(); toStyle(); } }, said.act.label));
  const dlg = sheet({
    title: w(list.length > 1 ? "c.give.sheets" : "c.give.sheet"), testid: "sheet-dialog", cls: "wide sv-sheet", submit: () => save([now()]),
    fields: [el("div", { class: "sv-sheet-side" }, secs, opts, el("div", { class: "sv-sheet-acts" }, say, el("div", { class: "row" }, shut, one)), el("div", { class: "sv-sheet-more" }, every, many, el("div", { class: "row" }, svg, el("span", { class: "hint" }, w("c.save.svgNote"))))), pre],
  });
  dlg.node.addEventListener("pointerdown", () => { if (src.hold) src.hold(); });
  dlg.node.addEventListener("close", () => { open = false; closed(); });
  return { update: () => draw(true), close: dlg.close };
}

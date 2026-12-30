// 結果を画像にして配る on the page of a 授業パック (集計, js/pack-admin.js): the pictures to hand out after class, of all its steps in
// one place. They stand in two groups, being made in two ways: アンケートの結果, one for each section of a survey
// (js/survey/section-card.js), and ミニ実験の結果, one for each experiment, the same as 結果のまとめ on its own page
// (js/class-report.js). One press saves a picture of the answers of that moment; before anybody has answered there is only a
// sentence. What the teacher has set on the results page of a step (figures, categories, what was played; an experiment's
// result in other words) counts here as well: it is read from this browser (js/survey/answers.js). The layout that is chosen
// here counts there. Everything is drawn and saved in this browser.
//   packPictures(node, { steps, pack, errorText }) → { counted(sid, n), update(), close() }
//     node: the card, empty; steps: [{ sid, exp, mark, name }], those of the pack whose keys this browser has; pack: its code
//     counted(): so many have answered a step; update(): something that this browser keeps has changed
// Styles: .pack-pic… in css/lesson.css.

import { t, lang, plain } from "./i18n.js";
import { el, put, pad2, saveBlob, store, toast } from "./util.js";
import { api, DEMO } from "./api.js";
import { loadSpec } from "./experiments.js";
import { svgToPng } from "./charts.js";
import { breakJa } from "./wrap-ja.js";
import { classPicture, readClass } from "./class-report.js";
import { noteOf, sentencesOf } from "./result-words.js";
import { keptAn, keptFigs } from "./kept.js";
import { withKey } from "./teacher-page.js";
import { SURVEY } from "./survey/form.js";
import { PANEL_KEY, resultsOf, stateOf } from "./survey/answers.js";
import { notesNow } from "./survey/figure.js";
import { sourceWords } from "./survey/figure-text.js";
import { cleanSheet } from "./survey/section-report.js";
import { fill, w } from "./survey/figure-set.js";
import { canPick, inIt, openSheets, saveSheets, sheetsNow } from "./survey/section-card.js";

const FRESH = 30_000;                   // while answers keep coming, those of a step are read again at most so often
const today = () => { const d = new Date(); return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`; };

export function packPictures(node, { steps, pack, errorText }) {
  // items: the answers, null until they are here; n: how many had answered then; data: what the figures are made from
  const list = steps.map((s, i) => ({ ...s, no: i + 1, items: null, n: -1, at: 0, config: {}, form: null, spec: null, data: null, src: null, why: "", gone: false, reading: null }));
  let dlg = null, held = false, stale = false, closed = false, freeing = 0;
  // No button is replaced between press and release; the end of the press before does not end this one
  const hold = () => { clearTimeout(freeing); held = true; };

  // ---------------------------------------------------------------- the answers

  /** Everything that has been answered in a step until now. */
  function read(x) {
    return (x.reading ||= (async () => {
      try {
        const r = await withKey(x.sid, key => api.results(x.sid, key, 0));
        if (x.exp !== SURVEY) x.spec = await loadSpec(x.exp);
        Object.assign(x, { items: r.items, n: r.devices, at: Date.now(), config: r.config || {}, form: r.form || null, data: null, why: "" });
      } catch (e) {
        x.gone = e.code === "not_found";
        x.why = x.gone ? t("pack.stepGone") : errorText(e);
        throw e;
      } finally { x.reading = null; }
    })());
  }
  const again = x => read(x).then(redraw, redraw);
  const answered = x => !!x.items && x.items.some(i => !i.omit);

  /** The answers to a survey with what its results page has kept until now. */
  function look(x) {
    if (!x.data) {
      const state = stateOf(store.get(PANEL_KEY + x.sid, null));
      x.data = { state, ...resultsOf(x.form, x.items, state, { sid: x.sid, kept: keptFigs(), keptAn: keptAn(), lang: lang(), words: sourceWords(t) }) };
    }
    return x.data;
  }
  const srcOf = x => (x.src ||= {
    get form() { return x.form; },
    data: () => ({ rows: look(x).rows, ctx: look(x).ctx, made: false }),
    defs: () => look(x).defs,
    about: () => ({ title: x.config.title || "", survey: x.form.title || "", day: today() }),
    get: () => look(x).state.sheet,
    set: sheet => { look(x).state = keep(x, { sheet }); },
    hold,
  });
  /** Among what its results page keeps. */
  function keep(x, more) {
    const state = { ...stateOf(store.get(PANEL_KEY + x.sid, null)), ...more };
    store.set(PANEL_KEY + x.sid, state);
    return state;
  }

  // ---------------------------------------------------------------- saving

  const waiting = new Set();                                // the buttons whose pictures are not saved yet
  let last = Promise.resolve(), saved = 0, trouble = "";
  /**
   * One press: the answers are read once more, then make() draws and saves, and says how many pictures (0: nothing to draw).
   * Presses on other buttons meanwhile are done one after the other (a second one on the same is the same), and there is one
   * message at the end for all of them.
   */
  function save(x, id, make) {
    const key = `${x.no}:${id}`;
    if (waiting.has(key)) return;
    waiting.add(key);
    node.setAttribute("aria-busy", "true");
    toast(t("pack.pics.busy"), 60_000);
    last = last.then(async () => {
      try { await read(x); saved += await make(); } catch { trouble = x.why || t("err.other", { code: "png" }); }
      waiting.delete(key);
      if (waiting.size) toast(t("pack.pics.busy"), 60_000);
      else {
        toast(trouble || (!saved ? t("share.empty") : DEMO ? t("demo.saveNote") : saved > 1 ? w("c.sheet.saved", { n: saved }) : t("share.saved")));
        [saved, trouble] = [0, ""];
        node.removeAttribute("aria-busy");
      }
      redraw();
    });
  }
  /** id: one of the sheets; else all of them. */
  const saveSurvey = (x, id = null) => save(x, id == null ? "all" : "s:" + id, () => saveSheets(srcOf(x), sheetsNow(srcOf(x)).filter(s => s.ready && (id == null || s.id === id)), {
    step: (i, n) => { if (n > 1) toast(w("c.sheet.step", { i, n }), 60_000); return true; },
  }));
  const saveClass = x => save(x, "", async () => {
    const { recs, times, unread } = readClass(x.items, x.spec);
    if (!recs.length) return 0;
    const { svg, name } = classPicture(recs, x.spec, t, { exp: x.exp, lang: lang(), cls: x.config.title || "", times, unread, day: today(), summary: sentencesOf(noteOf(x.sid), null) });
    saveBlob(await svgToPng(svg), name);
    return 1;
  });

  const shut = () => { if (dlg) dlg.close(); };
  function choose(x) {
    if (dlg) return;
    x.data = null;
    dlg = openSheets(srcOf(x), { closed: () => { dlg = null; removeEventListener("hashchange", shut); redraw(); } });
    addEventListener("hashchange", shut);
    again(x);
  }

  // ---------------------------------------------------------------- the card

  const body = el("div", { class: "stack" });
  put(node, el("h2", { class: "h-md", id: "packPicsHead" }, w("c.give")), body);

  const full = x => `${x.mark} ${plain(x.name)}`;
  const called = (mark, name) => [mark ? el("span", { text: mark }) : null, el("span", { class: "ugc", text: breakJa(plain(name)) })];
  /** One picture: its name, a word on what is in it, its button. id: of the button; mark: ①, where it is a step of its own. */
  const row = (mark, name, note, id, button, cls = "") => el("li", { class: "pack-pic" + cls }, el("span", { class: "pack-pic-name" }, called(mark, name)), el("small", { text: note }),
    el("button", { type: "button", "data-fk": id, "data-testid": id, ...button }));
  const saves = (mark, name, note, id, ready, onclick) => row(mark, name, note, id, { class: "btn tint", disabled: !ready, text: t("pack.pics.save"), onclick,
    "aria-label": plain(t("pack.pics.saveOf", { name: [mark, plain(name)].filter(Boolean).join(" ") })) });
  const failed = x => row(x.mark, x.name, x.why, "pack-pic-again-" + x.no, { class: "btn", text: t("lesson.reload"), onclick: () => again(x) }, " fail");
  const other = (x, what, tag, given) => el(tag, { "data-fk": what + x.no, "data-testid": `pack-pic-${x.no}-${what}`, ...given });

  function survey(x) {
    if (!x.items || !x.form) return el("ul", { class: "pack-pic-list" }, failed(x));
    // Those with written questions alone are not in the list; what is in them can be chosen
    const src = srcOf(x), options = cleanSheet(src.get()), all = sheetsNow(src), sheets = all.filter(s => s.figs.length), n = sheets.filter(s => s.ready).length, can = all.some(canPick), alone = sheets.length === 1, name = plain(x.name);
    const told = [...notesNow(x.form, src.defs()).values()];
    return el("div", { class: "pack-pic-step", role: "group", "aria-label": full(x) },
      alone ? null : el("p", { class: "pack-pic-name" }, called(x.mark, x.name)),
      !sheets.length ? el("p", { class: "hint", text: t(can ? "pack.pics.written" : "pack.pics.noFigs") }) : el("ul", { class: "pack-pic-list" }, sheets.map((s, i) =>
        saves(alone ? x.mark : "", alone ? x.name : s.title, inIt(s, options), `pack-pic-${x.no}-${i + 1}`, s.ready, () => saveSurvey(x, s.id)))),
      can ? el("div", { class: "row pack-pic-more" },
        n > 1 ? other(x, "all", "button", { type: "button", class: "btn", "aria-label": plain(t("pack.pics.allOf", { name, n })), text: t("pack.pics.all", { n }), onclick: () => saveSurvey(x) }) : null,
        other(x, "choose", "button", { type: "button", class: "btn quiet", "aria-label": plain(t("pack.pics.chooseOf", { name })), text: t("pack.pics.choose"), onclick: () => choose(x) }),
        // Nothing is said of the sounds yet: on its results page, 統計の図 has the button for it at the top
        n && told.length && !told.some(o => o.text) ? other(x, "tell", "a", { class: "btn quiet", href: `#open=${x.sid}&pack=${pack}`, "aria-label": plain(t("pack.pics.tellOf", { name })), text: t("pack.pics.tell"), onclick: () => { keep(x, { tab: "figs" }); } }) : null) : null);
  }
  function experiment(x) {
    if (!x.items || !x.spec) return failed(x);
    const n = readClass(x.items, x.spec).recs.length;
    return saves(x.mark, x.name, n ? t("pack.pics.n", { n }) : w("c.sheet.noAnswer"), "pack-pic-" + x.no, n > 0, () => saveClass(x));
  }
  const group = (key, kids) => el("section", { class: "pack-pic-group", "aria-labelledby": "packPics-" + key, "data-testid": "pack-pics-" + key }, el("h3", { class: "h-sm", id: "packPics-" + key, text: t("pack.pics." + key) }), kids);

  function redraw() {
    if (closed) return;
    if (held) { stale = true; return; }
    stale = false;
    if (dlg) { dlg.update(); return; }                      // (the card behind it follows when it closes)
    const here = list.filter(x => !x.gone), surveys = here.filter(x => x.exp === SURVEY), others = here.filter(x => x.exp !== SURVEY);
    fill(body, () => (!here.some(answered) ? [el("p", { class: "hint", role: "status" }, here.some(x => !x.items && !x.why) ? t("lesson.loading") : (here.find(x => x.why) || {}).why || t("pack.pics.before"))] : [
      el("p", { class: "hint" }, t("pack.pics.lead")),
      surveys.length ? group("survey", surveys.map(survey)) : null,
      others.length ? group("exp", el("ul", { class: "pack-pic-list" }, others.map(experiment))) : null,
    ]));
  }
  node.addEventListener("pointerdown", hold);
  const letGo = () => { if (!held) return; clearTimeout(freeing); freeing = setTimeout(() => { held = false; if (stale) redraw(); }, 80); };
  addEventListener("pointerup", letGo, true);
  addEventListener("pointercancel", letGo, true);

  redraw();
  Promise.allSettled(list.map(read)).then(redraw);
  return {
    counted(sid, n) {
      const x = list.find(s => s.sid === sid);
      if (x && !x.reading && n !== x.n && (!answered(x) || Date.now() - x.at > FRESH)) again(x);
    },
    update() { for (const x of list) x.data = null; redraw(); },
    close() {
      closed = true;
      shut();
      removeEventListener("pointerup", letGo, true);
      removeEventListener("pointercancel", letGo, true);
    },
  };
}

// Where a material is: its subject (科目) and class week (第○回). The fields to choose or make one, the sheet that moves
// a material, and the words that all pages of the teacher share ("ws."). Used by 授業・マイ教材 (js/workspace-view.js), the
// catalogue (js/home.js) and the bar above a material (js/item-bar.js). What it changes is in js/workspace.js.

import ja from "../locales/workspace.ja.js";
import en from "../locales/workspace.en.js";
import { add, plain, t } from "./i18n.js";
import { el, store, toast } from "./util.js";
import { breakJa } from "./wrap-ja.js";
import { mySessions } from "./api.js";
import { readKept } from "./kept.js";
import { UNFILED, readLibrary, removeOld, writeLibrary } from "../survey/saved.js";
import { DRAFT_KEY, PLANS_MAX, change, nextNo, placeAt, placeRow, putPlan, readWs, settle, topicsOf } from "./workspace.js";
import { byId } from "./experiments.js";
import { PACK } from "./lesson-pack.js";
import { icon, sheet } from "./ui.js";

add("ja", ja, "ws.");
add("en", en, "ws.");
export const w = (key, vars) => t("ws." + key, vars);

/** The names of what is made by itself: the first subject, and a week by its number. */
export const madeWords = () => ({ subject: plain(w("firstSubject")), week: n => plain(w("week", { n })) });

/** Everything of the teacher in this browser, as js/workspace.js takes it (the list of very old pages taken in). */
export function readAll() {
  const { lib, migrated } = readLibrary(undefined, { firstName: madeWords().subject });
  if (migrated && writeLibrary(lib)) removeOld();
  return { ws: readWs(), lib, sessions: mySessions(), kept: readKept(), draft: store.get(DRAFT_KEY) };
}

export const subjectsOf = lib => lib.subjects.filter(s => s.id !== UNFILED);

// What a material (a row of js/workspace.js rowsOf) is called, and the two badges that every page shows for it
const DRAWN = { survey: "survey", quiz: "survey", pack: "pack", exp: "exp" };
export const nameOf = r => (r.kind === "exp" ? plain(t(`exp.${r.exp}.title`)) : r.title || plain(w(r.kind === PACK ? "untitledPack" : "untitled")));
/** An experiment without class results: its page is always open, whether it is handed out or not. */
export const always = r => r.kind === "exp" && r.state === "draft" && !(byId(r.exp) || {}).collect;
export const stateOf = r => (always(r) ? "always" : r.state === "live" && r.closed ? "closed" : r.state);
export const kindBadge = r => el("span", { class: "kind" }, icon(DRAWN[r.kind]), w("kind." + r.kind));
export const stateBadge = r => el("span", { class: "state " + stateOf(r) }, w("state." + stateOf(r)));

/** 「聴覚心理学 / 第13回 音声の知覚」 as its parts: { subject, topic } (names; "" for none). */
export function placeNames({ ws, lib }, { subject = "", topic = "" }) {
  const s = subjectsOf(lib).find(x => x.id === subject), wk = ws.topics.find(x => x.id === topic);
  return { subject: s ? s.name : "", topic: wk ? wk.name : "" };
}

/** The same for a place in an address (…&at=<this>), in one line; "" when it names nothing that is here. */
export function placeNamesAt(at) {
  const d = readAll(), to = placeAt(d, at, madeWords(), false), n = to ? placeNames(d, to) : null;
  return n ? n.topic || n.subject : "";
}

/** What went wrong, in words. */
export function whyNot(r) {
  const key = { subjects_full: "subject.full", subject_full: "subject.itemsFull", topics_full: "week.full", full: "plansFull", none: "copyNone" }[r.code];
  return w(key || "storage", { max: r.max || "" });
}

/** Tell what was done, with a way back. r: what change() gave; draw: called after taking it back. */
export function told(message, r, draw) {
  toast(message, 0, { label: w("undo"), testid: "undo", run: () => { toast(w(r.undo() ? "undone" : "undoLate")); draw(); } });
}

const option = (value, name, on) => el("option", { value, selected: on }, breakJa(name));
const field = (label, node) => el("label", { class: "field" }, el("span", {}, label), node);

/** The fields of a new week: its subject (or a new one) and its name, the next number filled in. */
export function weekFields({ ws, lib }, subject = "") {
  const subjects = subjectsOf(lib), on = (subjects.find(s => s.id === subject) || subjects.find(s => s.id === lib.current) || subjects[0] || {}).id || "+";
  const pick = el("select", { "data-testid": "week-subject" }, subjects.map(s => option(s.id, s.name, s.id === on)), option("+", w("subject.new"), on === "+"));
  const fresh = el("input", { type: "text", maxlength: "80", placeholder: plain(w("subject.ph")), "data-testid": "week-subject-name" });
  const name = el("input", { type: "text", maxlength: "80", "data-testid": "week-name" });
  const freshBox = field(w("subject.name"), fresh);
  let filled = "";
  const fill = () => {
    freshBox.hidden = pick.value !== "+";
    const next = madeWords().week(pick.value === "+" ? 1 : nextNo(ws, pick.value)) + " ";
    if (name.value === filled) name.value = next;            // not when a name was typed already
    filled = next;
  };
  pick.addEventListener("change", fill);
  fill();
  return {
    nodes: [subjects.length ? field(w("week.subject"), pick) : null, freshBox, field(w("week.name"), name)],
    name,
    value: () => ({ ...(pick.value === "+" ? { newSubject: fresh.value } : { subject: pick.value }), week: name.value }),
  };
}

/** One field to choose a place: every week, 未分類, or a new week (then with its fields). at: { subject, topic }. */
export function placeField(d, at = {}, label, testid = "place") {
  const subjects = subjectsOf(d.lib), pick = el("select", { "data-testid": testid });
  const rowsIn = s => {
    const weeks = topicsOf(d.ws, s.id);
    if (d.ws.order !== "old") weeks.reverse();
    return [...weeks.map(x => option("t:" + x.id, x.name, x.id === at.topic)), option("u:" + s.id, w("unfiled"), !at.topic && s.id === at.subject)];
  };
  if (subjects.length === 1) pick.append(...rowsIn(subjects[0]));
  else for (const s of subjects) pick.append(el("optgroup", { label: s.name }, rowsIn(s)));
  if (!subjects.length || !at.subject) pick.append(option("u:", w("unfiled"), !at.topic && !at.subject));
  pick.append(option("new", w("place.new"), false));
  const fresh = weekFields(d, at.subject), box = el("div", { class: "stack place-new", hidden: true }, fresh.nodes);
  pick.addEventListener("change", () => {
    box.hidden = pick.value !== "new";
    if (!box.hidden) { fresh.name.focus(); fresh.name.setSelectionRange(fresh.name.value.length, fresh.name.value.length); }
  });
  return {
    nodes: [field(label, pick), box],
    value: () => {
      if (pick.value === "new") return fresh.value();
      const [kind, id] = [pick.value[0], pick.value.slice(2)];
      return kind === "t" ? { subject: d.ws.topics.find(x => x.id === id).subject, topic: id } : { subject: id, topic: "" };
    },
  };
}

/** The sheet that moves a material. row: one of rowsOf() (js/workspace.js); draw(place): after moving, and after undo (then
 *  without a place). */
export function askPlace(row, name, draw) {
  const d = readAll(), to = placeField(d, row, w("place.label", { name }));
  sheet({ title: w("place.head"), testid: "place-sheet", fields: to.nodes, acts: [{ label: w("cancel") }, { label: w("place.go"), kind: "primary", testid: "place-go", run: () => {
    let at = null;
    const r = change(now => { at = settle(now, to.value(), madeWords()); return at.ok ? placeRow(now, row, at) : at; });
    if (!r.ok) { toast(whyNot(r), 6000); return false; }
    const { subject, topic } = placeNames(readAll(), at);
    told(topic || subject ? w("place.moved", { place: topic || subject }) : w("place.movedNone"), r, () => draw(null));
    draw(at);
    return true;
  } }] });
}

/**
 * ［授業で使う］ in the catalogue: which week, and whether to hand it out at once or to keep it as a draft.
 * x: the experiment; at: the week it was asked for from (else the latest one); go(at): to the page that hands it out;
 * kept(key): it is a draft now, with this key; stay: the teacher goes on in the catalogue (then a message says it).
 */
export function askUse(x, title, at, { go, kept, stay }) {
  const d = readAll(), last = subjectsOf(d.lib).length ? topicsOf(d.ws, (subjectsOf(d.lib).find(s => s.id === d.lib.current) || subjectsOf(d.lib)[0]).id) : [];
  const from = placeAt(d, at, madeWords(), false) || (last.length ? { subject: last[0].subject, topic: last[d.ws.order === "old" ? 0 : last.length - 1].id } : { subject: d.lib.current, topic: "" });
  const to = placeField(d, from, w("use.label"), "use-place");
  const say = r => { toast(whyNot({ max: PLANS_MAX, ...r }), 6000); return false; };
  sheet({ title: w("use.head", { name: title }), testid: "use-sheet", fields: to.nodes, acts: [
    { label: w("use.keep"), testid: "use-keep", run: () => {
      let key = "", place = null;
      const r = change(now => {
        place = settle(now, to.value(), madeWords());
        if (!place.ok) return place;
        const p = putPlan(now.ws, { kind: "exp", exp: x.id, title: "", place });
        if (!p) return { ok: false, code: "full" };
        key = "p:" + p.id;
        return true;
      });
      if (!r.ok) return say(r);
      if (!stay) { kept(key); return true; }
      const n = placeNames(readAll(), place), name = n.topic || n.subject;
      toast(name ? w("use.kept", { place: name }) : w("use.keptNone"), 0, { label: w("use.show"), testid: "use-show", run: () => kept(key) });
      return true;
    } },
    { label: w("use.go"), kind: "primary", testid: "use-go", run: () => {
      let place = null;
      const v = to.value(), r = v.week == null ? { ok: true } : change(now => (place = settle(now, v, madeWords())));
      if (!r.ok) return say(r);
      const p = place || v;
      go(p.topic || (p.subject ? "s-" + p.subject : ""));
      return true;
    } }] });
}

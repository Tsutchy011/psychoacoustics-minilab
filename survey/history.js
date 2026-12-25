// 元に戻す・やり直す (undo and redo) of the survey editor (survey/edit.js): the steps they move between, and where two
// versions of a survey differ, so that the page can show what came back. Pure: no DOM, no storage.
//
// A step is { json, … }: json is everything that can be undone, as one string; what else a step carries (the saved copy
// that the draft belongs to) goes with it but is no step of its own. Typing in one box is one step until it pauses,
// turns from writing to deleting, or has gone on for a while; a word that the IME is converting is never cut in two.
// Tests: server/test/history.test.mjs

export const STEPS_MAX = 100;     // steps kept
export const PAUSE_MS = 1000;     // typing after a pause this long is a new step …
export const RUN_MS = 5000;       // … and so is typing that has gone on for this long

/**
 * What an input event does to the text of a box: "in" (writing, also through an IME), "out" (deleting), or "one", a
 * step of its own (pasting, cutting, dropping, a correction chosen from a menu, the browser's own undo).
 */
export function kindOfInput(type) {
  if (!type || /^insert(?:Text|CompositionText|FromComposition|LineBreak|Paragraph)$/.test(type) || type === "deleteCompositionText") return "in";
  return /^delete(?:Content|Word|SoftLine|HardLine|EntireSoftLine)/.test(type) ? "out" : "one";
}

/**
 * The steps so far. first: the state to begin with.
 *   commit(step, typed)  the state now; true when it differs from the last one. typed: null, or for a text box
 *                        { box, kind, ime, settle }: which box (compared with ===), what kindOfInput says, the number
 *                        of the IME's conversion under way (0: none), and settle: true for the value a box takes when
 *                        it is left (a number brought into its range belongs to the typing before it)
 *   note(more)           what goes with the present state has changed (the draft was saved): not a step
 *   undo(), redo()       { from, to }, or null when there is nothing to go to
 */
export function createHistory(first, { max = STEPS_MAX, now = Date.now } = {}) {
  let cur = first, past = [], future = [];
  let run = null;                                        // the typing under way: { box, kind, ime, from, at }
  const travel = (out, back) => {
    if (!out.length) return null;
    const from = cur;
    back.push(cur);
    cur = out.pop();
    run = null;
    return { from, to: cur };
  };
  return {
    current: () => cur,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    note(more) { Object.assign(cur, more); },
    commit(step, typed = null) {
      if (step.json === cur.json) { cur = step; return false; }
      const at = now();
      const on = !!run && !!typed && typed.box === run.box && past.length > 0 && (!!typed.settle
        || (!!typed.ime && typed.ime === run.ime)
        || (typed.kind === run.kind && typed.kind !== "one" && at - run.at <= PAUSE_MS && at - run.from <= RUN_MS));
      if (!on) {
        past.push(cur);
        if (past.length > max) past.shift();
      }
      cur = step;
      future = [];
      run = typed ? { box: typed.box, kind: typed.settle ? "one" : typed.kind, ime: typed.ime || 0, from: on ? run.from : at, at } : null;
      // Written and deleted again within one step: there is nothing left to undo.
      if (on && past[past.length - 1].json === cur.json) { cur = { ...past.pop(), ...step }; run = null; }
      return true;
    },
    undo: () => travel(past, future),
    redo: () => travel(future, past),
  };
}

const str = v => (typeof v === "string" ? v : "");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Where the part of a text that differs from an earlier text ends: the place for the cursor. */
export function changeEnd(was, is) {
  const a = str(was), b = str(is);
  const most = Math.min(a.length, b.length);
  let head = 0, tail = 0;
  while (head < most && a[head] === b[head]) head++;
  while (tail < most - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return b.length - tail;
}

/** Within one item: { part, opt, at } (see placeOf). */
function partOf(was, it) {
  if (was.type !== it.type) return { part: "type" };
  for (const k of ["title", "desc"]) if (str(was[k]) !== str(it[k])) return { part: k, at: changeEnd(was[k], it[k]) };
  for (const list of ["options", "rows", "cols"]) {
    const x = Array.isArray(was[list]) ? was[list] : [], y = Array.isArray(it[list]) ? it[list] : [];
    if (same(x, y)) continue;
    const had = new Map(x.map(o => [o.id, o]));
    const hit = y.find(o => !had.has(o.id)) || (x.length === y.length ? y.find(o => str(had.get(o.id).label) !== str(o.label)) : null);
    if (hit) return { part: list, opt: hit.id, at: changeEnd(had.has(hit.id) ? had.get(hit.id).label : "", hit.label) };
    // One is gone, or the order changed: the one that stands there now.
    const i = x.findIndex((o, j) => !y[j] || y[j].id !== o.id), near = y[Math.min(Math.max(i, 0), y.length - 1)];
    return { part: list, opt: near ? near.id : "", at: near ? str(near.label).length : null };
  }
  const kw = was.key || {}, ki = it.key || {};
  if (str(kw.explain) !== str(ki.explain)) return { part: "explain", at: changeEnd(kw.explain, ki.explain) };
  return { part: Object.keys({ ...was, ...it }).find(k => !same(was[k], it[k])) || "" };
}

/**
 * Where version b of the draft differs from version a: what to show after going from a to b.
 * a, b: { form, prov, bulk, days, cls, lang }.
 * → { tab, item, part, opt, at }
 *   tab   "q" (the questions) or "s" (the settings)
 *   item  an item's id, or "form" for the title block ("" on the settings tab)
 *   part  of an item: "type", "title", "desc", "options" | "rows" | "cols" (opt: which one), "explain", or the name of
 *         what changed ("required", "vis", "media" …), "" for the item as a whole; of the title block: "title", "desc",
 *         "next" (where the first page leads); on the settings tab: "bulk", "quiz", "show", "send", "days", "cls",
 *         "lang"
 *   at    in a text: where the change ends, else null
 */
export function placeOf(a, b) {
  const q = (item, more = {}) => ({ tab: "q", item, part: "", opt: "", at: null, ...more });
  const s = part => ({ tab: "s", item: "", part, opt: "", at: null });
  const A = a.form, B = b.form;
  const ina = new Map(A.items.map(it => [it.id, it])), inb = new Set(B.items.map(it => it.id));
  const came = B.items.find(it => !ina.has(it.id));
  if (came) return q(came.id);
  const gone = A.items.findIndex(it => !inb.has(it.id));
  if (gone >= 0) {
    const near = B.items[Math.min(gone, B.items.length - 1)];
    return near ? q(near.id) : q("form", { part: "title" });
  }
  const k = B.items.findIndex((it, i) => it.id !== A.items[i].id);
  if (k >= 0) {
    // One item moved: the one without which both orders are the same.
    const rest = (list, id) => list.map(it => it.id).filter(x => x !== id).join();
    const id = B.items[k].id;
    return q(rest(A.items, id) === rest(B.items, id) ? id : A.items[k].id);
  }
  if (a.bulk !== b.bulk) return s("bulk");
  for (const key of ["title", "desc"]) if (str(A[key]) !== str(B[key])) return q("form", { part: key, at: changeEnd(A[key], B[key]) });
  const it = B.items.find(x => !same(ina.get(x.id), x));
  if (it) return q(it.id, partOf(ina.get(it.id), it));
  if (str(A.next) !== str(B.next)) return q("form", { part: "next" });
  if (A.quiz.on !== B.quiz.on) return s("quiz");
  if (A.quiz.show !== B.quiz.show) return s("show");
  if (str(A.send) !== str(B.send)) return s("send");
  for (const key of ["days", "cls", "lang"]) if (a[key] !== b[key]) return s(key);
  return q("form", { part: "title" });
}

// One survey from the templates of a set (テンプレートセットから選んでアンケートを作る): the templates chosen, one after
// another, in one form of js/survey/form.js. Used by the editor (survey/edit-pick.js), the calls for AI agents
// (survey/agent.js) and the command line (scripts/survey-cli.mjs), so it has no DOM code.
//
//   combineTemplates(templates, { mode, title, name }) → { form, notes, stats }
//     templates  [{ name, form }]: a set's templates, in the order they are to come
//     mode       "section" (the default): a section (a new page) before each template after the first
//                "single": a text block (a heading) there instead, so the templates follow on without page breaks
//                (sections inside a template stay)
//     title      the survey's title, when one is asked for; name: the set's name, used when there is no title
//   One template comes back as it is (with `title` when one is given).
//   The survey's title is `title`, else `name`, else the first template's title. The first template's title and
//   description go into a text block at the top (into the survey's description when its title is the survey's),
//   the others' into their section or text block.
//   Item ids that are taken already get new ones, and the jumps of that template (an option's goto, a section's
//   next, the first page's next) follow them; a jump to what is not in that template is dropped. Option, row and
//   column ids belong to their question only, so they stay: quiz answers (key) and resRows keep working, and so
//   do vis, media and valid.
//   Marking is on when it is on in any template; answers are shown when a student sends ("submit") only when every
//   marked template does so, else when the teacher opens them ("teacher").
//   notes: [{ code, template, name }] — quiz_mixed, quiz_show_mixed, send_mixed, jumps_dropped, next_dropped
//   stats: { questions, items, pages, bytes, maxItems, maxBytes, fits, over: ["items" | "bytes"] }
//
//   combineSet(set, { select, mode, title }): templates picked by index (0 = the first; all when select is
//   left out), in the order of the set.
//   Errors have a .code: bad_combine (mode), no_templates, bad_select.

import { LIMITS, FORM_V, TYPES, newId, formBytes, cleanLine, cleanBlock } from "../js/survey/form.js";

export const MODES = Object.freeze(["section", "single"]);

const ID_RE = /^[a-z0-9]{1,8}$/;
const RESERVED = ["next", "submit", "form"];          // jump targets and "the whole form": never item ids
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const isForm = f => isObj(f) && Array.isArray(f.items);
const clone = o => JSON.parse(JSON.stringify(o));
const fail = code => Object.assign(new Error(code), { code });

/** The title a template is shown under: its survey's title, else its name in the set ("" when neither). */
export const templateTitle = tpl =>
  cleanLine(isObj(tpl) && isForm(tpl.form) ? tpl.form.title : "", LIMITS.title) || cleanLine(isObj(tpl) ? tpl.name : "", LIMITS.title);

/** How big a form is, against the limits of js/survey/form.js. */
export function formStats(form) {
  const list = isForm(form) ? form.items : [];
  const items = list.length;
  const questions = list.filter(it => isObj(it) && TYPES.includes(it.type)).length;
  const pages = 1 + list.filter(it => isObj(it) && it.type === "section").length;
  const bytes = formBytes(form);
  const over = [];
  if (items > LIMITS.items) over.push("items");
  if (bytes > LIMITS.formBytes) over.push("bytes");
  return { questions, items, pages, bytes, maxItems: LIMITS.items, maxBytes: LIMITS.formBytes, fits: !over.length, over };
}

/** Indexes picked from n templates: all when select is null; else integers 0…n-1 (an array, or "0,2"), each once,
 *  in order. Throws bad_select. */
export function pickIndexes(n, select = null) {
  if (select == null) {
    if (!n) throw fail("no_templates");
    return [...Array(n).keys()];
  }
  const list = Array.isArray(select) ? select : String(select).split(",");
  const out = new Set();
  for (const x of list) {
    const v = typeof x === "number" ? x : String(x).trim() === "" ? NaN : Number(String(x).trim());
    if (!Number.isInteger(v) || v < 0 || v >= n) throw fail("bad_select");
    out.add(v);
  }
  if (!out.size) throw fail("bad_select");
  return [...out].sort((a, b) => a - b);
}

export function combineTemplates(templates, { mode = "section", title = "", name = "" } = {}) {
  if (!MODES.includes(mode)) throw fail("bad_combine");
  const list = (Array.isArray(templates) ? templates : []).filter(t => isObj(t) && isForm(t.form));
  if (!list.length) throw fail("no_templates");
  const asked = cleanLine(title, LIMITS.title);
  if (list.length === 1) {
    const form = clone(list[0].form);
    if (asked) form.title = asked;
    return { form, notes: [], stats: formStats(form) };
  }

  const notes = [];
  const marked = list.filter(t => isObj(t.form.quiz) && t.form.quiz.on === true);
  const form = {
    v: FORM_V,
    title: asked || cleanLine(name, LIMITS.title) || templateTitle(list[0]),
    desc: "",
    quiz: { on: marked.length > 0, show: marked.length && marked.every(t => t.form.quiz.show === "submit") ? "submit" : "teacher" },
    items: [],
  };
  if (marked.length && marked.length < list.length) notes.push({ code: "quiz_mixed" });
  if (new Set(marked.map(t => t.form.quiz.show === "submit")).size > 1) notes.push({ code: "quiz_show_mixed" });
  // How answers arrive matters to surveys only: a quiz is sent whole (sendsLive in js/survey/form.js)
  const ends = list.filter(t => t.form.send === "end").length;
  if (ends === list.length) form.send = "end";
  else if (ends && !marked.length) notes.push({ code: "send_mixed" });

  const taken = new Set(RESERVED);
  const heading = (type, text, desc) => {
    const id = newId(taken);
    taken.add(id);
    const it = { id, type, title: text };
    if (desc) it.desc = desc;
    return it;
  };

  list.forEach((tpl, k) => {
    const src = tpl.form;
    const label = templateTitle(tpl);
    const desc = cleanBlock(src.desc, LIMITS.desc);
    const items = clone(src.items).filter(isObj);

    // Ids taken already (by an earlier template or a heading) get new ones; `ren` says which, for the jumps.
    const ren = new Map(), mine = new Set();
    for (const it of items) {
      const old = it.id;
      if (typeof old !== "string" || !ID_RE.test(old) || taken.has(old)) it.id = newId(taken);
      if (typeof old === "string" && old !== it.id && !mine.has(old) && !ren.has(old)) ren.set(old, it.id);
      taken.add(it.id);
      mine.add(it.id);
    }
    // A jump may name only a section of the same template (or "next" / "submit").
    const sections = new Set(items.filter(it => it.type === "section").map(it => it.id));
    const target = v => {
      if (v === "next" || v === "submit") return v;
      if (typeof v !== "string") return null;
      const id = ren.has(v) ? ren.get(v) : v;
      return sections.has(id) ? id : null;
    };
    let dropped = 0;
    for (const it of items) {
      if (it.type === "section" && it.next != null) {
        const v = target(it.next);
        if (v) it.next = v; else { delete it.next; dropped++; }
      }
      if (isObj(it.goto)) {
        for (const key of Object.keys(it.goto)) {
          const v = target(it.goto[key]);
          if (v) it.goto[key] = v; else { delete it.goto[key]; dropped++; }
        }
        if (!Object.keys(it.goto).length) delete it.goto;
      }
    }
    const firstNext = src.next == null || src.next === "" ? null : target(src.next);
    if (src.next != null && src.next !== "" && !firstNext) dropped++;
    if (dropped) notes.push({ code: "jumps_dropped", template: k, name: label });

    if (k === 0) {
      if (label && label !== form.title) form.items.push(heading("text", label, desc));
      else if (desc) form.desc = desc;
      if (firstNext) form.next = firstNext;
    } else if (mode === "section") {
      const sec = heading("section", label, desc);
      if (firstNext) sec.next = firstNext;
      form.items.push(sec);
    } else {
      form.items.push(heading("text", label, desc));
      if (firstNext) notes.push({ code: "next_dropped", template: k, name: label });
    }
    form.items.push(...items);
  });
  return { form, notes, stats: formStats(form) };
}

/** Templates of a set picked by index, made into one survey (the set's name as its title, unless one is given). */
export function combineSet(set, { select = null, mode = "section", title = "" } = {}) {
  const templates = isObj(set) && Array.isArray(set.templates) ? set.templates : [];
  const picked = pickIndexes(templates.length, select);
  const r = combineTemplates(picked.map(i => templates[i]), { mode, title, name: isObj(set) ? set.name : "" });
  return { ...r, picked };
}

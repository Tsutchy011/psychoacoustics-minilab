// Surveys made before, for 過去のアンケートから質問を取り込む (survey/edit-past.js): where they are in this browser, finding
// one by its name or by the words of a question, and taking questions out of one. Pure: no DOM, no storage.
//   "handed"  copies of what this browser handed out (js/kept.js), the surveys in a 授業パック included
//   "saved"   surveys saved in this browser, by subject (survey/saved.js)
//   "sets"    the templates of this browser's sets (survey/sets.js)
// Tests: server/test/past.test.mjs

import { TYPES } from "../js/survey/form.js";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const str = v => (typeof v === "string" ? v : "");
const isForm = f => isObj(f) && Array.isArray(f.items);
const isQ = it => isObj(it) && TYPES.includes(it.type);

/**
 * Every survey made before: [{ key, group, name, where, at, form, questions }], group by group, the newest first in
 * each (the templates of a set in their own order). where: the class or pack it was handed out in, its subject or its
 * set; "" when that says nothing more than the name. A survey without questions is left out.
 */
export function pastSources({ kept = [], lib = null, sets = [] } = {}) {
  const out = [];
  const put = (group, key, name, where, at, form) => {
    if (!isForm(form)) return;
    const n = form.items.filter(isQ).length;
    if (n) out.push({ key: `${group}:${key}`, group, name: str(name).trim(), where: str(where).trim() === str(name).trim() ? "" : str(where).trim(), at, form, questions: n });
  };
  for (const e of [...kept].sort((a, b) => b.at - a.at)) {
    if (e.form) put("handed", e.sid, e.form.title || e.title, e.title, e.at, e.form);
    for (const s of (e.pack && e.pack.steps) || []) if (s.form) put("handed", s.sid, s.form.title || s.title, e.title, e.at, s.form);
  }
  if (lib) {
    const subject = new Map(lib.subjects.map(s => [s.id, s.name]));
    for (const e of [...lib.surveys].sort((a, b) => b.saved_at - a.saved_at)) put("saved", e.id, e.title || (e.form && e.form.title), subject.get(e.subject), e.saved_at, e.form);
  }
  for (const s of sets) for (const x of s.templates || []) put("sets", `${s.id}/${x.id}`, x.name || (x.form && x.form.title), s.name, s.updated_at, x.form);
  return out;
}

const plainKey = s => str(s).normalize("NFKC").toLowerCase();
const labels = list => (Array.isArray(list) ? list.map(o => str(o && o.label)) : []);
const wordsIn = it => plainKey([it.title, it.desc, ...labels(it.options), ...labels(it.rows), ...labels(it.cols)].join("\n"));

/**
 * Does a survey fit what was typed in the search box? Every word must be in its name (or class, subject, set) or, all
 * the rest of them together, in one of its questions. → { ok, items }: items are the ids of the questions that fit
 * ([] when the name alone does). Letter case and full or half width make no difference.
 */
export function findIn(src, query) {
  const words = plainKey(query).split(/\s+/).filter(Boolean);
  const about = plainKey(`${src.name}\n${src.where}`);
  const rest = words.filter(w => !about.includes(w));
  if (!rest.length) return { ok: true, items: [] };
  const items = src.form.items.filter(it => isObj(it) && rest.every(w => wordsIn(it).includes(w))).map(it => it.id);
  return { ok: items.length > 0, items };
}

/** The items under each section, the section first: [[ids of the first page], [section, …], …]. */
export function pagesOf(form) {
  const pages = [[]];
  for (const it of form.items) {
    if (it.type === "section") pages.push([]);
    pages[pages.length - 1].push(it.id);
  }
  return pages;
}

/**
 * The chosen items, in their order in the form, ready for another survey: { items, graded }. A jump (「1番」 → section 3)
 * stays only when the section it leads to comes along; 「次へ」 and 「送信」 stay with it. The right answers come along
 * from a quiz (graded: there are some), and are left behind when marking was off there.
 */
export function takeItems(form, ids) {
  const want = new Set(ids), items = JSON.parse(JSON.stringify(form.items.filter(it => want.has(it.id))));
  const secs = new Set(items.filter(it => it.type === "section").map(it => it.id));
  const quiz = isObj(form.quiz) && form.quiz.on === true;
  let graded = false;
  for (const it of items) {
    if (typeof it.next === "string" && it.next !== "submit" && !secs.has(it.next)) delete it.next;
    if (isObj(it.goto)) {
      const to = Object.entries(it.goto).filter(([, v]) => secs.has(v) || v === "next" || v === "submit");
      if (to.some(([, v]) => secs.has(v))) it.goto = Object.fromEntries(to); else delete it.goto;
    }
    if (!quiz) delete it.key;
    else if (isObj(it.key) && it.key.answer !== undefined) graded = true;
  }
  return { items, graded };
}

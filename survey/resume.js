// What this browser has to go on with: 作成中・保存したアンケート on the top page (js/home.js), and whether the editor's
// draft holds something that is nowhere else (survey/edit.js, before another survey takes its place). Pure: no DOM,
// no storage.
// Tests: server/test/resume.test.mjs

import { TYPES, cleanForm } from "../js/survey/form.js";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const str = v => (typeof v === "string" ? v : "");
const isForm = f => isObj(f) && Array.isArray(f.items);

/** Nothing worth keeping: no title, description, picture or sound anywhere. */
export const isBlank = f => !str(f.title).trim() && !str(f.desc).trim()
  && f.items.every(it => !isObj(it) || (!str(it.title).trim() && !str(it.desc).trim() && !it.media && !str(it.src).trim()));

/** The form as it is handed out, as one string; "" while it has a problem. */
const asSent = form => { try { return JSON.stringify(cleanForm(form)); } catch { return ""; } };

/** A mark of the form as it was handed out (FNV-1a, 32 bits, and the length): the same questions give the same mark. */
export function markOf(form) {
  const s = asSent(form);
  if (!s) return "";
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${h.toString(36)}.${s.length.toString(36)}`;
}

/**
 * Handed out just as it is: by the draft's own mark (out: { sid, at, mark, copy, form }, survey/edit.js), or by a copy of what
 * this browser handed out (js/kept.js), the surveys in a 授業パック included.
 */
export function isHandedOut(form, { out = null, kept = [] } = {}) {
  const s = asSent(form);
  if (!s) return false;
  if (isObj(out) && out.mark && out.mark === markOf(form)) return true;
  return kept.some(e => [e.form, ...((e.pack && e.pack.steps) || []).map(x => x.form)].some(f => f && JSON.stringify(f) === s));
}

/** Is the draft just as its saved copy in this browser? (base: the draft as last opened or saved) */
const isSaved = (d, lib) => !!d.savedId && JSON.stringify(d.form) === d.base && !!lib && lib.surveys.some(e => e.id === d.savedId);

/**
 * Would the draft be lost if another survey took its place? Not when it is empty, saved in this browser as it is, or
 * handed out as it is. draft: { form, savedId, base, out }, as the editor keeps it (pc.survey.draft).
 */
export const onlyHere = (draft, { lib = null, kept = [] } = {}) =>
  !isBlank(draft.form) && !isSaved(draft, lib) && !isHandedOut(draft.form, { out: draft.out, kept });

/**
 * The surveys to go on with: [{ kind, id, title, at, questions, subject, since }].
 *   "draft"  comes first: the survey in the editor, when it is only there (onlyHere). since: "saved" when it has changed
 *            since it was saved (the older saved copy is then left out, so that every survey is listed once), "handed"
 *            when it has changed since it was handed out, else ""
 *   "saved"  the surveys saved in this browser, the newest first. subject: its 科目, "" when there is only one
 */
export function toResume({ draft = null, lib = null, kept = [] } = {}) {
  const rows = [], n = f => f.items.filter(it => isObj(it) && TYPES.includes(it.type)).length;
  let mine = "";
  if (isObj(draft) && isForm(draft.form) && onlyHere(draft, { lib, kept })) {
    mine = lib && lib.surveys.some(e => e.id === draft.savedId) ? draft.savedId : "";
    const since = mine ? "saved" : isObj(draft.out) && draft.out.mark && !draft.out.copy ? "handed" : "";
    rows.push({ kind: "draft", id: mine, title: str(draft.form.title).trim(), at: Number(draft.at) || 0, questions: n(draft.form), subject: "", since });
  }
  if (lib) {
    const names = new Map(lib.subjects.length > 1 ? lib.subjects.map(s => [s.id, s.name]) : []);
    for (const e of [...lib.surveys].sort((a, b) => b.saved_at - a.saved_at)) {
      if (e.id === mine || !isForm(e.form)) continue;
      rows.push({ kind: "saved", id: e.id, title: str(e.title).trim() || str(e.form.title).trim(), at: e.saved_at, questions: n(e.form), subject: names.get(e.subject) || "", since: "" });
    }
  }
  return rows;
}

// Correcting the wording of a survey that has been handed out (share.html: the survey's results, 文言を直す).
// Only words change: titles, descriptions, the words of choices, rows, columns and scale ends, alternative texts,
// tone names, the lines of waiting pages, check messages and quiz explanations. Questions, choices, their order and
// every setting stay as they are (js/survey/form.js shapeChange), so the answers already sent keep their meaning; the
// server checks the same (POST /v1/sessions/{sid}/form). Students' pages get the new words the next time they load
// the survey.

import { t, plain } from "../i18n.js";
import { el } from "../util.js";
import { LIMITS, FormError, cleanForm, shapeChange, isQuestion } from "./form.js";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Draw the form's words as fields in `box`.
 *   form        the survey as handed out (cleanForm's shape)
 *   save(form)  sends the corrected form (a promise: the stored form, or throws an ApiError)
 *   close()     the teacher is done (after saving, or without)
 *   errorText(e) the page's words for a failed request
 */
export function wordingEditor(box, { form, save, close, errorText }) {
  const draft = structuredClone(form);
  const status = el("p", { class: "hint", role: "status", "aria-live": "polite", "data-testid": "fix-status" });
  const say = (text, kind = "") => { status.className = "hint" + (kind ? " " + kind : ""); status.textContent = text || ""; };

  // One field per word: what it is, the box, kept in the draft as it is typed. area: several lines (descriptions);
  // "line": a long one-line text (a question) in a box that wraps, where Enter adds no line break.
  const field = (label, obj, key, max, testid, { area = false } = {}) => {
    const input = area
      ? el("textarea", { rows: "2", maxlength: String(max), "data-testid": testid, "aria-label": plain(label) })
      : el("input", { type: "text", maxlength: String(max), "data-testid": testid, "aria-label": plain(label) });
    input.value = obj[key] || "";
    if (area === "line") input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) e.preventDefault(); });
    input.addEventListener("input", () => {
      if (area === "line" && /[\r\n]/.test(input.value)) input.value = input.value.replace(/[\r\n]+/g, " ");
      obj[key] = input.value;
      say("");
    });
    return el("label", { class: "field sv-fix-field" }, el("span", { class: "small muted", text: label }), input);
  };
  const list = (label, arr, key, max, testid) => arr.map((o, i) => field(t(label, { n: i + 1 }), o, key, max, `${testid}-${i + 1}`));

  let qn = 0;
  const items = draft.items.map(it => {
    const q = isQuestion(it);
    if (q) qn++;
    const id = it.id;
    const fields = [
      field(t(q ? "svp.fix.qTitle" : "svp.fix.bTitle"), it, "title", LIMITS.title, `fix-${id}-title`, { area: "line" }),
      field(t("svp.fix.desc"), it, "desc", LIMITS.desc, `fix-${id}-desc`, { area: true }),
    ];
    if (it.type === "image") fields.push(field(t("svp.fix.alt"), it, "alt", LIMITS.label, `fix-${id}-alt`));
    if (it.wait) fields.push(field(t("svp.fix.waitNote"), it, "waitNote", LIMITS.waitNote, `fix-${id}-wait`));
    if (Array.isArray(it.options)) fields.push(...list("svp.fix.option", it.options, "label", LIMITS.label, `fix-${id}-o`));
    if (Array.isArray(it.rows)) fields.push(...list("svp.fix.row", it.rows, "label", LIMITS.label, `fix-${id}-r`));
    if (Array.isArray(it.cols)) fields.push(...list("svp.fix.col", it.cols, "label", LIMITS.label, `fix-${id}-c`));
    if (Array.isArray(it.resRows)) fields.push(...list("svp.fix.resRow", it.resRows, "label", LIMITS.label, `fix-${id}-rr`));
    if (it.type === "scale") {
      fields.push(field(t("svp.fix.lo"), it, "loLabel", 60, `fix-${id}-lo`), field(t("svp.fix.hi"), it, "hiLabel", 60, `fix-${id}-hi`));
    }
    const m = it.media;
    if (isObj(m) && m.kind === "image") fields.push(field(t("svp.fix.alt"), m, "alt", LIMITS.label, `fix-${id}-malt`));
    if (isObj(m) && m.kind === "tone" && Array.isArray(m.labels)) {
      m.labels.forEach((_, i) => fields.push(field(t("svp.fix.tone", { n: i + 1 }), m.labels, i, 20, `fix-${id}-tone-${i + 1}`)));
    }
    if (isObj(it.valid)) fields.push(field(t("svp.fix.msg"), it.valid, "msg", LIMITS.msg, `fix-${id}-msg`));
    if (isObj(it.key) && draft.quiz && draft.quiz.on) fields.push(field(t("svp.fix.explain"), it.key, "explain", LIMITS.explain, `fix-${id}-explain`, { area: true }));
    return el("fieldset", { class: "sv-fix-item" },
      el("legend", {}, q ? `Q${qn} · ` : "", t("sv.type." + it.type)),
      fields);
  });

  const saveBtn = el("button", { class: "btn primary", type: "button", "data-testid": "fix-save" }, t("svp.fix.save"));
  const cancel = el("button", { class: "btn", type: "button", "data-testid": "fix-cancel", onclick: () => close() }, t("svp.fix.cancel"));
  saveBtn.addEventListener("click", async () => {
    // Empty words are left out (as when making a survey): an empty description simply goes away.
    let clean;
    try { clean = cleanForm(draft); } catch (e) {
      say(t("svp.fix.bad", { why: plain(t("sv.formErr." + (e instanceof FormError ? e.code : "bad_form"))) }), "err-text");
      return;
    }
    let was = form;
    try { was = cleanForm(form); } catch { /* as handed out */ }
    if (shapeChange(was, clean)) { say(t("svp.fix.shape"), "err-text"); return; }
    if (JSON.stringify(clean) === JSON.stringify(was)) { say(t("svp.fix.same")); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = t("svp.fix.saving");
    try {
      await save(clean);
      close(true);
    } catch (e) {
      say(e && e.code === "bad_form" && e.why === "shape" ? t("svp.fix.shape") : errorText(e), "err-text");
      saveBtn.disabled = false;
      saveBtn.textContent = t("svp.fix.save");
    }
  });

  box.replaceChildren(
    el("div", { class: "stack tight" },
      el("h2", { id: "fixHead", class: "h-md", text: t("svp.fix.title") }),
      el("p", { class: "hint", text: t("svp.fix.note") })),
    el("fieldset", { class: "sv-fix-item" },
      el("legend", { text: t("svp.fix.form") }),
      field(t("svp.fix.formTitle"), draft, "title", LIMITS.title, "fix-form-title"),
      field(t("svp.fix.desc"), draft, "desc", LIMITS.desc, "fix-form-desc", { area: true })),
    ...items,
    el("div", { class: "row sv-fix-acts" }, saveBtn, cancel),
    status);
  const first = box.querySelector("input, textarea");
  if (first) first.focus({ preventScroll: true });
}

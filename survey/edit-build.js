// 構成から作る (survey/edit.html): one-click presets for lessons, and a builder that makes a survey from rows of
// question kinds (how many of each, in order, with section breaks). Provisional titles and placeholders say what
// goes where (survey/presets.js); the editor selects them when they are entered, so typing replaces them.
// The result takes the draft's place (the page asks first when the draft has unsaved changes, and Undo brings
// it back) or goes into a template set (survey/edit-sets.js saveBox).

import { el } from "../js/util.js";
import { t, plain, lang } from "../js/i18n.js";
import { LIMITS } from "../js/survey/form.js";
import { PRESETS, PART_KINDS, PART_MAX, PARTS_MAX, DEFAULT_PARTS, GRADED_KINDS, buildForm, presetForm, partsCount, quizByDefault } from "./presets.js";
import { frame, openDialog, closeDialog, wireDialog } from "./dialogs.js";

const p = (k, v) => plain(t(k, v));
const clampInt = (v, lo, hi, dflt) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};
const svg = d => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  up: svg('<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"/>'),
  down: svg('<path d="M10 4.5v11M5.5 11 10 15.5 14.5 11"/>'),
  x: svg('<path d="M6 6l8 8M14 6l-8 8"/>'),
};
function iconBtn(icon, label, onclick, { disabled = false, cls = "", testid = null } = {}) {
  const b = el("button", { type: "button", class: "sve-icon " + cls, "aria-label": label, title: label, disabled, onclick, "data-testid": testid });
  b.innerHTML = ICON[icon];
  return b;
}

export function initBuild(ctx, sets) {
  const dlg = document.getElementById("dlgBuild");
  const B = {
    parts: DEFAULT_PARTS.map(x => ({ ...x })),
    quiz: null,          // null: follows the rows (on with multiple-choice questions); else the teacher's choice
    saving: false,       // the form that saves into a template set is open
    save: { target: "", name: "", tname: "" },
    msg: null,
    focus: null,
  };
  wireDialog(dlg, () => { B.saving = false; B.msg = null; });

  const quizOn = () => (B.quiz == null ? quizByDefault(B.parts) : B.quiz);
  /** "選択式4＋記述式1＋自由リアクション1" */
  const partsLabel = () => B.parts.filter(x => clampInt(x.n, 0, PART_MAX, 0) > 0)
    .map(x => p("sve.build.short." + x.kind, { n: clampInt(x.n, 0, PART_MAX, 0) })).join(p("sve.build.plus")) || p("sve.build.nothing");
  const made = () => buildForm(B.parts, { lang: lang(), quiz: quizOn() });

  // ---- actions

  function usePreset(id) {
    closeDialog(dlg, { restore: false });
    ctx.startPreset(id, p(`sve.preset.${id}.name`));
  }

  function create() {
    const { questions } = partsCount(B.parts);
    if (!questions) { B.msg = { text: t("sve.build.none"), error: true }; render(); return; }
    const r = made();
    closeDialog(dlg, { restore: false });
    ctx.startForm(r.form, r.prov, t("sve.build.made", { what: partsLabel() }));
  }

  function setPart(i, patch, focus) {
    Object.assign(B.parts[i], patch);
    B.focus = focus;
    B.msg = null;
    render();
  }
  function movePart(i, d) {
    const j = i + d;
    if (j < 0 || j >= B.parts.length) return;
    [B.parts[i], B.parts[j]] = [B.parts[j], B.parts[i]];
    const edge = d < 0 ? j === 0 : j === B.parts.length - 1;
    B.focus = `[data-part="${j}"] ${(d < 0) !== edge ? ".mv-up" : ".mv-down"}`;
    render();
  }
  function removePart(i) {
    B.parts.splice(i, 1);
    B.focus = B.parts.length ? `[data-part="${Math.min(i, B.parts.length - 1)}"] .sve-part-kind` : "[data-testid=part-add]";
    render();
  }
  function addPart() {
    if (B.parts.length >= PARTS_MAX) return;
    B.parts.push({ kind: "choice", n: 1, sec: false });
    B.focus = `[data-part="${B.parts.length - 1}"] .sve-part-kind`;
    render();
  }

  // ---- drawing

  function presetButton(id) {
    return el("button", { type: "button", class: "sve-preset" + (id === "quiz" ? " main" : ""), "data-testid": "preset-" + id, onclick: () => usePreset(id) },
      el("b", {}, t(`sve.preset.${id}.name`)),
      el("span", { class: "hint" }, t(`sve.preset.${id}.desc`)));
  }

  function partRow(part, i) {
    const n = B.parts.length, row = i + 1;
    const kind = el("select", { class: "sve-part-kind", "aria-label": p("sve.build.kindOf", { n: row }), "data-testid": `part-${row}-kind` },
      PART_KINDS.map(k => el("option", { value: k, selected: part.kind === k }, p("sve.build.kind." + k))));
    kind.addEventListener("change", () => setPart(i, { kind: kind.value }, `[data-part="${i}"] .sve-part-kind`));
    const count = el("input", {
      type: "number", class: "sve-num", min: 0, max: PART_MAX, step: 1, inputmode: "numeric", value: clampInt(part.n, 0, PART_MAX, 1),
      "aria-label": p("sve.build.countOf", { n: row }), "data-testid": `part-${row}-count`,
    });
    count.addEventListener("input", () => {
      const s = count.value.trim();
      if (s !== "" && Number.isFinite(Number(s))) { part.n = clampInt(s, 0, PART_MAX, 1); renderSum(); }
    });
    count.addEventListener("change", () => setPart(i, { n: clampInt(count.value, 0, PART_MAX, 1) }, `[data-part="${i}"] [data-testid=part-${row}-count]`));
    const step = (d, label, testid) => el("button", {
      type: "button", class: "sve-step", "aria-label": label, "data-testid": testid,
      disabled: d < 0 ? clampInt(part.n, 0, PART_MAX, 1) <= 0 : clampInt(part.n, 0, PART_MAX, 1) >= PART_MAX,
      onclick: () => setPart(i, { n: clampInt(clampInt(part.n, 0, PART_MAX, 1) + d, 0, PART_MAX, 1) }, `[data-part="${i}"] [data-testid=part-${row}-${d < 0 ? "less" : "more"}]`),
    }, d < 0 ? "−" : "+");
    const sec = el("input", { type: "checkbox", checked: !!part.sec, "data-testid": `part-${row}-sec` });
    sec.addEventListener("change", () => setPart(i, { sec: sec.checked }, `[data-part="${i}"] [data-testid=part-${row}-sec]`));
    return el("li", { class: "sve-part", "data-part": String(i) },
      el("span", { class: "sve-part-no num", "aria-hidden": "true" }, String(row)),
      kind,
      el("span", { class: "sve-stepper" }, step(-1, p("sve.build.lessOf", { n: row }), `part-${row}-less`), count, step(1, p("sve.build.moreOf", { n: row }), `part-${row}-more`),
        el("span", { class: "sve-unit" }, t("sve.build.unit"))),
      // A section before the first row would leave the first page empty: that row starts the form.
      i > 0 ? el("label", { class: "choice sve-part-sec" }, sec, el("span", {}, t("sve.build.sec"))) : el("span", { class: "hint sve-part-sec" }, t("sve.build.first")),
      el("span", { class: "sve-part-acts" },
        iconBtn("up", p("sve.build.upOf", { n: row }), () => movePart(i, -1), { disabled: i === 0, cls: "mv-up" }),
        iconBtn("down", p("sve.build.downOf", { n: row }), () => movePart(i, 1), { disabled: i === n - 1, cls: "mv-down" }),
        iconBtn("x", p("sve.build.removeOf", { n: row }), () => removePart(i), { cls: "rm", testid: `part-${row}-delete` })));
  }

  function sumText() {
    const c = partsCount(B.parts);
    const pages = 1 + B.parts.filter((x, i) => i > 0 && x.sec && clampInt(x.n, 0, PART_MAX, 0) > 0 && B.parts.slice(0, i).some(y => clampInt(y.n, 0, PART_MAX, 0) > 0)).length;
    if (!c.questions) return { text: t("sve.build.none"), over: false };
    const over = c.items > LIMITS.items;
    return { text: t(over ? "sve.build.sumOver" : "sve.build.sum", { q: c.questions, pages, items: c.items, max: LIMITS.items, what: partsLabel() }), over };
  }
  function renderSum() {
    const box = dlg.querySelector(".sve-bsum");
    if (!box) return;
    const s = sumText();
    box.textContent = s.text;
    box.classList.toggle("over", s.over);
  }

  function render() {
    if (!dlg.open && !dlg.hasAttribute("open")) return;
    const quiz = el("input", { type: "checkbox", role: "switch", checked: quizOn(), "data-testid": "build-quiz" });
    quiz.addEventListener("change", () => { B.quiz = quiz.checked; B.focus = "[data-testid=build-quiz]"; render(); });
    const graded = B.parts.some(x => GRADED_KINDS.includes(x.kind));
    const s = sumText();
    const body = [
      el("section", { class: "sve-bsec", "aria-labelledby": "buildPresetsH" },
        el("h3", { id: "buildPresetsH", class: "sve-dlg-h3" }, t("sve.build.presets")),
        el("p", { class: "hint" }, t("sve.build.presetsNote")),
        el("div", { class: "sve-presets" }, PRESETS.map(presetButton))),
      el("section", { class: "sve-bsec", "aria-labelledby": "buildPartsH" },
        el("h3", { id: "buildPartsH", class: "sve-dlg-h3" }, t("sve.build.parts")),
        el("p", { class: "hint" }, t("sve.build.partsNote")),
        el("ol", { class: "sve-parts", "data-testid": "build-parts", "aria-labelledby": "buildPartsH" }, B.parts.map(partRow)),
        el("div", { class: "row" }, el("button", { type: "button", class: "btn quiet", "data-testid": "part-add", disabled: B.parts.length >= PARTS_MAX, onclick: addPart }, t("sve.build.addPart"))),
        el("label", { class: "sve-switch" }, quiz, el("span", {}, t("sve.build.quiz"))),
        el("p", { class: "hint sve-indent" }, t(graded ? "sve.build.quizNote" : "sve.build.quizNone")),
        el("p", { class: "sve-bsum num" + (s.over ? " over" : ""), "aria-live": "polite", "data-testid": "build-summary" }, s.text)),
      B.saving ? sets.saveBox({
        state: B.save, single: true,
        templates: () => { const r = made(); return [{ name: partsLabel(), form: r.form, prov: r.prov }]; },
        onDone: r => { B.msg = { text: r.msg, error: !r.ok }; if (r.ok) B.saving = false; B.focus = r.ok ? "[data-testid=build-save]" : null; render(); },
        onCancel: () => { B.saving = false; B.focus = "[data-testid=build-save]"; render(); },
      }) : null,
    ];
    frame(dlg, {
      title: t("sve.build.title"), closeLabel: p("sve.dlg.close"), body, msg: B.msg,
      foot: [
        el("button", { type: "button", class: "btn", "data-testid": "build-save", "aria-expanded": String(B.saving), onclick: () => {
          B.saving = !B.saving;
          if (B.saving) { B.save.tname = partsLabel(); B.save.name = B.save.name || p("sve.sets.defaultSetName"); B.focus = "[data-testid=saveset-target]"; }
          render();
        } }, t("sve.build.saveSet")),
        el("button", { type: "button", class: "btn primary", "data-testid": "build-create", disabled: s.over || !partsCount(B.parts).questions, onclick: create }, t("sve.build.create")),
      ],
    });
    const f = B.focus;
    B.focus = null;
    if (f) { const n = dlg.querySelector(f); if (n && !n.disabled) n.focus(); }
  }

  function open({ from = null } = {}) {
    const was = dlg.open || dlg.hasAttribute("open");
    if (!was) { openDialog(dlg, { from }); B.msg = null; }
    render();
    if (!was) openDialog(dlg, { focus: "[data-testid=preset-quiz]" });
  }

  return { open, render };
}

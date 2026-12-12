// Google フォームの回答（CSV・Excel）から取り込む (survey/edit.html: 開く・取り込む): one or more results files of
// Google Forms → questions. The files may be CSV (Google Forms: 回答をダウンロード), the ZIP file that Google Forms
// downloads them in (the CSV files inside are read), or Excel workbooks (.xlsx, from the responses spreadsheet:
// one table per sheet, with a choice of sheet). survey/xlsx-read.js reads ZIP and Excel files; survey/csv-import.js
// guesses each column's question; a table per file shows the guesses, and the teacher chooses the columns to use,
// their types and option candidates. Columns such as the timestamp, e-mail addresses, student numbers and names
// are left out unless chosen. The questions go after the draft's items, or into a template set (one template per
// file, named after it).
// Nothing is sent anywhere, and nothing of the answers is kept: the text and the tables of a file are dropped as
// soon as the columns are known (a column holds its header, counts and option candidates only).

import { el } from "../js/util.js";
import { t, plain, lang } from "../js/i18n.js";
import { FORM_V, LIMITS, newId } from "../js/survey/form.js";
import { frame, openDialog, closeDialog, wireDialog } from "./dialogs.js";

const p = (k, v) => plain(t(k, v));
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const TYPES_CSV = ["radio", "checkbox", "scale", "short", "paragraph", "grid", "checkgrid"];
const WITH_OPTIONS = ["radio", "checkbox", "grid", "checkgrid"];
const FILES_MAX = 20;

const lines = s => String(s || "").split(/\r\n|\r|\n/).map(x => x.trim()).filter(Boolean);
/** Whether a column becomes a question: `use` is the one switch (record columns start with use: false and,
 *  when chosen, give their header only; csv-import.js columnsToItems follows the same rule). */
const isUsed = c => (c.meta ? c.use === true : c.use !== false);
const labelOf = o => (typeof o === "string" ? o : isObj(o) && typeof o.label === "string" ? o.label : typeof o === "number" ? String(o) : "");
const textOf = list => (Array.isArray(list) ? list.map(labelOf).filter(Boolean).join("\n") : "");

export function initCsv(ctx, sets) {
  const dlg = document.getElementById("dlgCsv");
  const C = {
    files: [],          // [{ key, name, zip, tname, encoding, sheets: [{ name, hidden, rows, columns }], sheet, rows, columns }]
                        // rows and columns: those of the chosen sheet (a CSV file has one)
    mod: null,          // survey/csv-import.js, once loaded
    xmod: null,         // survey/xlsx-read.js, once an Excel or ZIP file comes
    busy: false,
    saving: false,
    save: { target: "", name: "", tname: "" },
    msg: null,
    focus: null,
    seq: 0,
  };
  wireDialog(dlg, () => {
    // Nothing of the files stays once the dialog is closed (dialogs.js empties the dialog too).
    Object.assign(C, { files: [], saving: false, msg: null, busy: false });
  });

  async function load() {
    if (!C.mod) C.mod = await import("./csv-import.js");
    return C.mod;
  }

  async function loadX() {
    if (!C.xmod) {
      try { C.xmod = await import("./xlsx-read.js"); } catch { throw Object.assign(new Error("no_module"), { code: "no_module" }); }
    }
    return C.xmod;
  }

  /** What the first bytes say: a ZIP file (an Excel workbook is one too), an old Excel file (or one with a
   *  password), or text. */
  function headKind(b) {
    if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5)) return "zip";
    if (b.length >= 4 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return "ole";
    return "text";
  }

  /** One results table → what the dialog keeps of it: headers, counts and option candidates (not the rows). */
  function sheetOf(mod, table, name = "", hidden = false) {
    const { columns, rows } = mod.inferColumns(table, { lang: lang() });
    return { name, hidden, rows: typeof rows === "number" ? rows : Array.isArray(rows) ? rows.length : 0, columns: columns.map(c => ({ ...c })) };
  }
  function fromCsvBytes(mod, bytes) {
    const r = mod.decodeCsvBytes(bytes);
    return { encoding: r.encoding, sheets: [sheetOf(mod, mod.parseCsv(r.text))] };
  }

  /**
   * A chosen file → its sources: [{ name, encoding, zip?, sheets: [{ name, hidden, rows, columns }] }].
   * A CSV file is one source with one table; an Excel workbook is one source with a table per sheet; a ZIP file
   * (Google Forms downloads its responses so) gives a source for each CSV file in it.
   */
  async function sourcesOf(mod, file) {
    if (Number(file.size) > mod.CSV_MAX) throw Object.assign(new Error("too_big"), { code: "too_big" });
    const name = typeof file.name === "string" ? file.name : "";
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = headKind(bytes);
    if (kind === "ole") throw Object.assign(new Error("ole"), { code: "ole" });
    if (kind === "text") return [{ name, ...fromCsvBytes(mod, bytes) }];
    const X = await loadX();
    if (X.isXlsx(X.listZip(bytes))) {
      const { sheets } = await X.readXlsx(bytes);
      return [{ name, encoding: "xlsx", sheets: sheets.map(s => sheetOf(mod, s.table, s.name, s.hidden)) }];
    }
    const csvs = await X.csvInZip(bytes, { max: mod.CSV_MAX, limit: FILES_MAX });
    return csvs.map(f => ({ name: f.name, zip: name, ...fromCsvBytes(mod, f.bytes) }));
  }

  /** The sheet shown first: a visible one with the timestamp column of Google Forms, else the first visible one. */
  function firstSheet(sheets) {
    const i = sheets.findIndex(s => !s.hidden && s.columns.some(c => c.metaKind === "time"));
    if (i >= 0) return i;
    const j = sheets.findIndex(s => !s.hidden);
    return j >= 0 ? j : 0;
  }

  function readError(e, name) {
    const code = e && e.code;
    if (code === "too_big") return t("sve.csv.big", { name });
    if (code === "ole") return t("sve.csv.xls", { name });
    if (code === "encrypted") return t("sve.csv.locked", { name });
    if (code === "no_inflate") return t("sve.csv.noInflate", { name });
    if (code === "no_module") return t("sve.csv.noModule");
    if (["bad_zip", "zip64", "method", "not_xlsx"].includes(code)) return t("sve.csv.badFile", { name });
    return t("sve.csv.bad", { name });
  }

  /** Read files and add their columns (each file: read, parsed, columns guessed, then its text let go). */
  async function addFiles(list) {
    const files = [...(list || [])].filter(Boolean);
    if (!files.length) return;
    let mod;
    try { mod = await load(); } catch { C.msg = { text: t("sve.csv.noModule"), error: true }; render(); return; }
    C.busy = true;
    C.msg = { text: t("sve.csv.reading") };
    render();
    const bad = [];
    let full = false;
    for (const file of files) {
      if (full) break;
      let got;
      try { got = await sourcesOf(mod, file); } catch (e) { bad.push(readError(e, file.name || "")); continue; }
      if (!got.length) { bad.push(t("sve.csv.zipEmpty", { name: file.name || "" })); continue; }
      for (const src of got) {
        if (C.files.length >= FILES_MAX) { bad.push(t("sve.csv.tooMany", { max: FILES_MAX })); full = true; break; }
        const sheets = src.sheets.filter(s => s.columns.length);
        if (!sheets.length) { bad.push(t("sve.csv.empty", { name: src.name || file.name || "" })); continue; }
        const k = firstSheet(sheets);
        const tname = (typeof mod.nameFromFile === "function" ? mod.nameFromFile(src.name) : src.name.replace(/\.[a-z]+$/i, "")) || p("sve.csv.untitled");
        C.files.push({
          key: "f" + ++C.seq, name: src.name, zip: src.zip || "", tname, encoding: src.encoding,
          sheets, sheet: k, rows: sheets[k].rows, columns: sheets[k].columns,
        });
      }
    }
    C.busy = false;
    C.msg = bad.length ? { text: bad.join(" "), error: true } : C.files.length ? { text: t("sve.csv.read", { n: C.files.length }) } : null;
    C.focus = C.files.length ? `[data-testid=csv-table-${C.files.length}] input` : "[data-testid=csv-pick]";
    render();
  }

  const used = f => f.columns.filter(isUsed);
  const toItems = (f, taken) => C.mod.columnsToItems(f.columns, { lang: lang(), taken });

  /** The questions after the draft's items (a section per file when there are several). */
  function importDraft() {
    const files = C.files.filter(f => used(f).length);
    if (!files.length) { C.msg = { text: t("sve.csv.nothing"), error: true }; render(); return; }
    const taken = new Set(ctx.draft().items.map(it => it.id));
    const blank = ctx.isBlankDraft();
    const items = [];
    files.forEach((f, i) => {
      if (files.length > 1 && (i > 0 || !blank)) {
        const sid = newId(taken);
        taken.add(sid);
        items.push({ id: sid, type: "section", title: f.tname });
      }
      const got = toItems(f, taken);
      for (const it of got) taken.add(it.id);
      items.push(...got);
    });
    closeDialog(dlg, { restore: false });
    ctx.appendItems(items, { title: files.length === 1 ? files[0].tname : "", msg: t("sve.csv.imported", { n: items.filter(it => it.type !== "section").length }) });
  }

  /** One template per file into a set. */
  const templates = () => C.files.filter(f => used(f).length).map(f => ({
    name: f.tname,
    form: { v: FORM_V, title: f.tname, desc: "", quiz: { on: false, show: "teacher" }, items: toItems(f, new Set()) },
  }));

  // ---- drawing

  function setCol(f, k, patch, focus = null) {
    Object.assign(f.columns[k], patch);
    if (focus) { C.focus = focus; render(); }
  }

  function optionsCell(f, c, k, sel) {
    const ta = (key, label, testid) => {
      const box = el("textarea", { class: "sve-csvopts", rows: 3, "aria-label": label, placeholder: p("sve.csv.optsPh"), "data-testid": testid });
      box.value = textOf(c[key]);
      box.addEventListener("input", () => { c[key] = lines(box.value); });
      return box;
    };
    const head = c.title || c.header || p("sve.csv.colN", { n: k + 1 });
    if (c.type === "radio" || c.type === "checkbox") {
      const other = el("input", { type: "checkbox", checked: c.other === true, "data-testid": "csv-other" });
      other.addEventListener("change", () => { c.other = other.checked; });
      return [ta("options", p("sve.csv.optsOf", { what: head }), "csv-options"),
        el("label", { class: "choice sve-csvother" }, other, el("span", {}, t("sve.csv.other")))];
    }
    if (c.type === "grid" || c.type === "checkgrid") {
      return [
        el("span", { class: "sve-csvsub" }, t("sve.grid.rows")), ta("gridRows", p("sve.csv.rowsOf", { what: head }), "csv-rows"),
        el("span", { class: "sve-csvsub" }, t("sve.grid.cols")), ta("options", p("sve.csv.colsOf", { what: head }), "csv-cols"),
      ];
    }
    if (c.type === "scale") {
      const lo = el("select", { "aria-label": p("sve.scale.lo"), "data-testid": "csv-lo" }, [0, 1].map(v => el("option", { value: v, selected: (c.lo === 0 ? 0 : 1) === v }, String(v))));
      const hi = el("select", { "aria-label": p("sve.scale.hi"), "data-testid": "csv-hi" }, [2, 3, 4, 5, 6, 7, 8, 9, 10].map(v => el("option", { value: v, selected: (Number(c.hi) || 5) === v }, String(v))));
      lo.addEventListener("change", () => { c.lo = Number(lo.value); });
      hi.addEventListener("change", () => { c.hi = Number(hi.value); });
      return [el("span", { class: "row sve-csvscale" }, lo, el("span", { "aria-hidden": "true" }, t("sve.scale.to")), hi)];
    }
    return [el("span", { class: "hint" }, t("sve.csv.noOpts"))];
  }

  function colRow(f, c, k, fi) {
    const sel = `[data-testid=csv-table-${fi + 1}] [data-col="${k}"]`;
    const head = c.title || c.header || p("sve.csv.colN", { n: k + 1 });
    const on = isUsed(c);
    const use = el("input", { type: "checkbox", checked: on, "aria-label": p("sve.csv.useOf", { what: head }), "data-testid": "csv-use" });
    use.addEventListener("change", () => setCol(f, k, { use: use.checked }, `${sel} [data-testid=csv-use]`));
    const title = el("input", { type: "text", value: c.title != null ? c.title : c.header || "", maxlength: LIMITS.title, "aria-label": p("sve.csv.titleOf", { n: k + 1 }), "data-testid": "csv-title" });
    title.addEventListener("input", () => { c.title = title.value; });
    const type = el("select", { "aria-label": p("sve.csv.typeOf", { what: head }), "data-testid": "csv-type" },
      TYPES_CSV.map(ty => el("option", { value: ty, selected: c.type === ty }, p("sv.type." + ty))));
    type.addEventListener("change", () => setCol(f, k, { type: type.value }, `${sel} [data-testid=csv-type]`));
    const counts = c.meta ? "—" : t("sve.csv.counts", { n: Number(c.answered) || 0, d: Number(c.distinct) || 0 });
    const quiet = c.meta && !on;                              // a record column left out: nothing to set
    return el("tr", { class: ((on ? "" : "off ") + (c.meta ? "meta" : "")).trim() || null, "data-col": String(k), "data-testid": `csv-col-${k + 1}` },
      el("td", { class: "sve-csvuse", "data-label": p("sve.csv.th.use") }, use),
      el("td", { class: "sve-csvq", "data-label": p("sve.csv.th.q") }, title,
        c.meta ? el("span", { class: "sv-tag warn" }, t("sve.csv.meta", { kind: metaWord(c.metaKind) })) : null,
        c.indexes && c.indexes.length > 1 ? el("span", { class: "hint" }, t("sve.csv.gridCols", { n: c.indexes.length })) : null),
      el("td", { class: "sve-csvtype", "data-label": p("sve.csv.th.type") }, quiet ? el("span", { class: "hint" }, "—") : type),
      el("td", { class: "sve-csvopt", "data-label": p("sve.csv.th.opts") }, quiet ? el("span", { class: "hint" }, "—") : optionsCell(f, c, k, sel)),
      el("td", { class: "sve-csvn num", "data-label": p("sve.csv.th.n") }, counts));
  }

  function metaWord(kind) {
    const key = "sve.csv.metaKind." + (kind || "other"), s = t(key);
    return s === key ? p("sve.csv.metaKind.other") : plain(s);
  }

  /** What kind of file it was: the text encoding of a CSV file, or Excel (with the sheet, when there is one). */
  function encText(f) {
    if (f.encoding === "xlsx") {
      const enc = p("sve.csv.encXlsx");
      return f.sheets.length === 1 && f.sheets[0].name ? p("sve.csv.encSheet", { enc, sheet: f.sheets[0].name }) : enc;
    }
    const enc = { "utf-8": "UTF-8", "utf-8-bom": p("sve.csv.bom"), shift_jis: "Shift_JIS" }[f.encoding] || String(f.encoding || "");
    return f.zip ? p("sve.csv.inZip", { enc }) : enc;
  }

  /** The sheet of an Excel file with several (each keeps its own choices). */
  function sheetPick(f, fi) {
    if (!f.sheets || f.sheets.length < 2) return null;
    const testid = `csv-sheet-${fi + 1}`;
    const sel = el("select", { "data-testid": testid },
      f.sheets.map((s, i) => el("option", { value: String(i), selected: i === f.sheet }, (s.name || p("sve.csv.sheetN", { n: i + 1 })) + (s.hidden ? p("sve.csv.hiddenSheet") : ""))));
    sel.addEventListener("change", () => {
      const i = Number(sel.value);
      Object.assign(f, { sheet: i, rows: f.sheets[i].rows, columns: f.sheets[i].columns });
      C.focus = `[data-testid=${testid}]`;
      render();
    });
    return el("label", { class: "field sve-csvsheet" }, el("span", {}, t("sve.csv.sheet")), sel);
  }

  function fileBox(f, fi) {
    const name = el("input", { type: "text", value: f.tname, maxlength: 80, "data-testid": `csv-name-${fi + 1}` });
    name.addEventListener("input", () => { f.tname = name.value.trim() || p("sve.csv.untitled"); });
    const enc = encText(f);
    const metas = f.columns.filter(c => c.meta).length;
    return el("section", { class: "sve-csvfile", "aria-labelledby": `csvh-${f.key}`, "data-testid": `csv-file-${fi + 1}` },
      el("div", { class: "sve-csvhead" },
        el("h3", { id: `csvh-${f.key}`, class: "sve-dlg-h3 ugc" }, f.name || p("sve.csv.untitled")),
        el("span", { class: "hint num" }, t("sve.csv.fileMeta", { enc, rows: f.rows, cols: f.columns.length })),
        el("button", { type: "button", class: "btn quiet", "aria-label": p("sve.csv.removeOf", { name: f.name }), "data-testid": `csv-remove-${fi + 1}`, onclick: () => {
          C.files.splice(fi, 1);
          C.focus = "[data-testid=csv-pick]";
          render();
        } }, t("sve.csv.remove"))),
      sheetPick(f, fi),
      el("label", { class: "field sve-csvname" }, el("span", {}, t("sve.csv.tname")), name),
      metas ? el("p", { class: "hint" }, t("sve.csv.metaNote", { n: metas })) : null,
      el("div", { class: "tablewrap" }, el("table", { class: "sve-csvtable", "data-testid": `csv-table-${fi + 1}` },
        el("caption", { class: "sr-only" }, t("sve.csv.caption", { name: f.name })),
        el("thead", {}, el("tr", {}, ["use", "q", "type", "opts", "n"].map(k => el("th", { scope: "col" }, t("sve.csv.th." + k))))),
        // the questions first (in the file's order), then the record columns
        el("tbody", {}, [...f.columns.keys()].sort((a, b) => Number(!!f.columns[a].meta) - Number(!!f.columns[b].meta) || a - b).map(k => colRow(f, f.columns[k], k, fi))))));
  }

  function render() {
    if (!dlg.open && !dlg.hasAttribute("open")) return;
    const input = el("input", {
      type: "file", multiple: true, hidden: true, "data-testid": "csv-input",
      accept: ".csv,.xlsx,.zip,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/zip",
    });
    input.addEventListener("change", () => {
      const list = [...(input.files || [])];
      input.value = "";
      addFiles(list);
    });
    const n = C.files.reduce((a, f) => a + used(f).length, 0);
    const body = [
      el("p", { class: "sve-privacy", role: "note", "data-testid": "csv-privacy" }, t("sve.csv.privacy")),
      el("p", { class: "hint" }, t("sve.csv.how")),
      el("div", { class: "row" },
        el("button", { type: "button", class: "btn", "data-testid": "csv-pick", disabled: C.busy, onclick: () => input.click() }, t(C.files.length ? "sve.csv.pickMore" : "sve.csv.pick")),
        input),
      ...C.files.map(fileBox),
      C.saving ? sets.saveBox({
        state: C.save, templates,
        onDone: r => { C.msg = { text: r.msg, error: !r.ok }; if (r.ok) C.saving = false; C.focus = r.ok ? "[data-testid=csv-save-set]" : null; render(); },
        onCancel: () => { C.saving = false; C.focus = "[data-testid=csv-save-set]"; render(); },
      }) : null,
    ];
    frame(dlg, {
      title: t("sve.csv.title"), closeLabel: p("sve.dlg.close"), body, msg: C.msg,
      foot: [
        el("button", { type: "button", class: "btn", "data-testid": "csv-save-set", "aria-expanded": String(C.saving), disabled: !n || C.busy, onclick: () => {
          C.saving = !C.saving;
          if (C.saving) { C.save.name = C.save.name || (C.files[0] ? C.files[0].tname : p("sve.sets.defaultSetName")); C.focus = "[data-testid=saveset-target]"; }
          render();
        } }, t("sve.csv.saveSet")),
        el("button", { type: "button", class: "btn primary", "data-testid": "csv-import-draft", disabled: !n || C.busy, onclick: importDraft }, t("sve.csv.toDraft", { n })),
      ],
    });
    const f = C.focus;
    C.focus = null;
    if (f) { const node = dlg.querySelector(f); if (node) node.focus(); }
  }

  /** Open the dialog (files: some already chosen, e.g. dropped on the page). */
  function open({ files = null, from = null } = {}) {
    const was = dlg.open || dlg.hasAttribute("open");
    if (!was) { openDialog(dlg, { from }); C.msg = null; }
    render();
    if (!was) openDialog(dlg, { focus: "[data-testid=csv-pick]" });
    if (files && files.length) addFiles(files);
  }

  return { open, render };
}

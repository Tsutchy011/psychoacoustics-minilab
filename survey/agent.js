// For AI agents that work with this page (survey/edit.html), besides the buttons and the copied prompt:
//   window.psychoacousticsSurvey  calls in the page, for agents that run scripts in it (browser extensions that
//                                 drive a browser, Playwright, the developer console …)
//   WebMCP tools                  the same calls as tools, where the browser offers document.modelContext
//                                 (Chrome, 2026: an origin trial, or behind a flag; older previews used
//                                 navigator.modelContext)
//   edit.html#import=…            a survey in the page's address. It opens in the AI dialog
//                                 (AI・テキストから一括取り込み), where the teacher checks it and chooses what to do.
//                                 For a template set, #combine=section&select=0,2&import=… chooses templates and
//                                 the way to combine them there already (the teacher still presses the button)
// The calls take the format of survey/ai-guide.md (what the copied prompt asks for, survey/ai-prompt.js) as well
// as the editor's own form (js/survey/form.js), and return plain objects (WebMCP tools: the same as JSON text).
// Templates of a set become one survey with survey/combine.js (combine: "section" | "single", select: indexes).
// Handing out (distribute: the link and QR code) is for when the teacher has explicitly asked the agent for it: it
// needs confirm: true, and the same call again within 2 minutes gives back the same session instead of a second
// one. It returns the management link (teacherUrl), which is for the teacher only.
// What stays the teacher's: deleting, and replacing a draft that has unsaved changes (force: true only after the
// teacher agreed; Undo in the page brings the draft back too).
// Editing the draft itself (getDraft → change the form → update) keeps it the copy of what it was saved as, with
// its settings for handing out; load replaces it with another survey, which is no longer that saved copy. getDraft
// gives a rev (a fingerprint of the form): update with that rev stops (draft_changed) when the draft has changed
// since it was read, in this tab or another (survey/edit.js takes in a draft changed in another tab of the site).
// The link format (encodeImport / decodeImport / importHints) has no DOM code (the tests run it in Node).

export const API_NAME = "psychoacousticsSurvey";
export const API_VERSION = 3;
export const LINK_MAX = 400_000;        // characters after #import=
export const TEXT_MAX = 2_000_000;      // bytes of a survey once unpacked (a form is at most 64 KB; sets are larger)
export const SAME_MS = 120_000;         // the same handing out again within this long: the same session
export const COMBINE = Object.freeze(["set", "section", "single"]);
export const MODES = Object.freeze(["replace", "append", "update"]);

const fail = code => Object.assign(new Error(code), { code });

/** A fingerprint of a form (FNV-1a over its JSON): the same form gives the same text, any change another. */
export function formRev(form) {
  const s = JSON.stringify(form === undefined ? null : form);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return "r" + s.length.toString(36) + "-" + h.toString(36);
}
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

// ---------------------------------------------------------------- the link format: #import=z.… | j.… | text

function b64url(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s) {
  const t = String(s).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*$/.test(t)) throw fail("bad_link");
  const bin = atob(t + "===".slice((t.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Bytes through a (de)compression stream, stopping past `max` bytes. */
async function through(bytes, stream, max) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { reader.cancel().catch(() => {}); throw fail("too_long"); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/**
 * A survey (a value, or text that holds one) → what follows #import= in the editor's address:
 * "z." + base64url of the UTF-8 JSON compressed with raw DEFLATE (RFC 1951), or "j." + base64url of the JSON.
 */
export async function encodeImport(value, { compress = true } = {}) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const bytes = new TextEncoder().encode(text);
  if (!compress) return "j." + b64url(bytes);
  return "z." + b64url(await through(bytes, new CompressionStream("deflate-raw"), Infinity));
}

/** What follows #import= → the text of the survey (JSON, or an AI answer that holds it). Error .code "bad_link"
 *  or "too_long". Text that is neither z. nor j. is taken as written (percent-encoded or not). */
export async function decodeImport(payload) {
  const s = String(payload == null ? "" : payload).trim();
  if (!s) throw fail("bad_link");
  if (s.length > LINK_MAX) throw fail("too_long");
  if (/^[zj]\./.test(s)) {
    let bytes;
    try { bytes = unb64url(s.slice(2)); } catch { throw fail("bad_link"); }
    if (s[0] === "z") {
      try { bytes = await through(bytes, new DecompressionStream("deflate-raw"), TEXT_MAX); } catch (e) { throw fail(e && e.code === "too_long" ? "too_long" : "bad_link"); }
    } else if (bytes.length > TEXT_MAX) throw fail("too_long");
    return new TextDecoder("utf-8").decode(bytes);
  }
  try { return decodeURIComponent(s); } catch { return s; }
}

/** The text after #import= in an address's hash ("" when there is none). #import= comes last in the hash. */
export function importPayload(hash) {
  const h = String(hash || "");
  const m = h.match(/^#(?:[^#]*?&)?import=/);
  return m ? h.slice(m[0].length) : "";
}

/** What comes before #import= for a template set: { combine?, select? } (what cannot be read is left out). */
export function importHints(hash) {
  const m = String(hash || "").match(/^#((?:[^#]*?&)?)import=/);
  if (!m) return {};
  const p = new URLSearchParams(m[1]);
  const out = {};
  const c = p.get("combine");
  if (COMBINE.includes(c)) out.combine = c;
  const s = p.get("select");
  if (s != null) {
    const list = s.split(",").map(x => x.trim()).filter(Boolean).map(Number);
    if (list.length && list.every(n => Number.isInteger(n) && n >= 0)) out.select = [...new Set(list)].sort((a, b) => a - b);
  }
  return out;
}

/** "combine=…&select=…&" for the front of a link's hash ("" when there is nothing to say). */
export function hintsPrefix({ combine = null, select = null } = {}) {
  const parts = [];
  if (COMBINE.includes(combine)) parts.push("combine=" + combine);
  if (Array.isArray(select) && select.length) parts.push("select=" + select.join(","));
  return parts.length ? parts.join("&") + "&" : "";
}

// ---------------------------------------------------------------- the calls

/**
 * host: what the editor lets the calls do (survey/edit.js):
 *   lang(), words(key, vars) → plain text, guideUrl, editorUrl(), siteRoot, demo
 *   draft(), dirty(), problems() → [{ item, code, message }], bytes(), maxBytes, itemsMax, itemsLeft()
 *   savedInfo() → { id, title, subject } | null
 *   replaceForm(form, msg): another survey in place of the draft (no longer the copy of a saved one)
 *   updateForm(form, msg): the draft edited in place (still the copy of what it was saved as; Undo brings it back)
 *   appendItems(items, { quiz, title, msg }) → n, addSet(name, templates) → { ok, msg }
 *   library() → { subjects: […] }, saveToBrowser({ subject, asNew }) → { ok, … }, openSaved(id, { force }) → { ok, … }
 *   saveFile() → file name, showTab("questions" | "settings" | "preview"), openAi(text, hints), notify(msg, o)
 *   distSettings() → { days, classTitle, lang }: the draft's settings for handing out
 *   publish(form, { days, classTitle, lang }) → Promise<{ sid, key, expires_at }>: POST /v1/sessions as the
 *     配布する button does, kept in this browser's list of sessions and said in the page; throws { code, … }
 *   errorText(error) → the words for a failed publish; noticeWords(lang) → Promise<words(key, vars)> for the notice
 */
export function initAgent(host) {
  let mods = null;
  const load = async () => {
    if (!mods) {
      const [lenient, prompt, form, combine, publish] = await Promise.all([
        import("./lenient.js"), import("./ai-prompt.js"), import("../js/survey/form.js"), import("./combine.js"), import("./publish.js"),
      ]);
      mods = { lenient, prompt, form, combine, publish };
    }
    return mods;
  };
  const w = (k, v) => host.words(k, v);
  const questionsIn = f => (isObj(f) && Array.isArray(f.items) ? f.items.filter(it => isObj(it) && host.isQuestion(it)).length : 0);
  const failure = (code, vars) => ({ ok: false, code, message: w("sve.agent.err." + code, vars) });
  const noteWords = n => ({ ...n, message: w("sve.pick.note." + n.code, { name: n.name || "" }) });
  let recent = null;            // the last handing out: { key, at, result }

  /** A survey given to a call → { ok, kind, form | set, notes } or { ok: false, code, message, report }. */
  async function read(survey) {
    const { lenient } = await load();
    const lang = host.lang();
    try {
      let v = survey;
      if (typeof v === "string") v = lenient.extractJson(v);
      if (typeof v === "string") v = JSON.parse(v);
      const r = lenient.normalizeImport(v, { lang });
      return { ok: true, ...r };
    } catch (e) {
      const out = { ok: false, code: (e && e.code) || "bad_json" };
      try { out.message = lenient.errorMessage(e, lang); out.report = lenient.errorReport(e, lang); } catch { out.message = String(e && e.message || e); }
      return out;
    }
  }
  const summary = r => (r.kind === "set"
    ? { kind: "set", name: r.set.name, templates: r.set.templates.map(t => ({ name: t.name, questions: questionsIn(t.form) })) }
    : { kind: "form", title: r.form.title, questions: questionsIn(r.form), items: r.form.items.length, quiz: !!(r.form.quiz && r.form.quiz.on) });

  /** Templates of a set made into one survey (survey/combine.js): { ok, form, notes, stats, picked } or a failure. */
  async function combined(set, { combine = "section", select = null, title = "" } = {}) {
    const { combine: C } = await load();
    let r;
    try { r = C.combineSet(set, { mode: combine, select, title: typeof title === "string" ? title : "" }); } catch (e) {
      return failure((e && e.code) || "bad_select", { n: set.templates.length });
    }
    if (!r.stats.fits) {
      const items = r.stats.over[0] === "items";
      return { ...failure(items ? "too_many_items" : "too_large", { max: r.stats.maxItems, kb: Math.round(r.stats.maxBytes / 1000) }), stats: r.stats };
    }
    return { ok: true, ...r, notes: r.notes.map(noteWords) };
  }
  const badCombine = c => c != null && !COMBINE.includes(c);

  const calls = {
    /** What the calls are, the rules, and where the format is described. */
    async help() {
      return {
        api: API_NAME, version: API_VERSION, guide: host.guideUrl, editor: host.editorUrl(),
        methods: {
          format: "format({ kind: 'form' | 'set', lang: 'ja' | 'en' }) → { prompt }: how to write a survey (the same text as the prompt the teacher copies)",
          getDraft: "getDraft() → the survey being edited now (form), its rev, its problems, whether it has unsaved changes and the saved copy it belongs to (saved)",
          validate: "validate(survey) → what would be imported, or the problem found (nothing changes)",
          update: "update(form, { rev }) → the draft edited in place: pass the form from getDraft with your changes and its rev. It stays the copy of what it was saved as (save it with saveToBrowser), keeps its settings, and Undo in the page brings back what was there. Stops with draft_changed when the draft changed after getDraft",
          load: "load(survey, { mode: 'replace' | 'append' | 'update', force, combine: 'set' | 'section' | 'single', select: [0, 2], title }) → put a survey into the editor. replace: another survey in place of the draft (no longer the saved copy it was; to edit the draft, use update). A template set is saved among the template sets; with combine 'section' (a page for each template) or 'single' (one page, a heading for each) the templates picked by select (0 = the first; all when left out) become one survey",
          check: "check() → the problems that keep the draft from being handed out",
          listSaved: "listSaved() → the surveys saved in this browser, by subject",
          saveToBrowser: "saveToBrowser({ subject, asNew }) → save the draft in this browser under a subject (up to 20 in each)",
          openSaved: "openSaved(id, { force }) → open a saved survey as the draft",
          saveFile: "saveFile() → download the printable keep-copy file (HTML) of the draft",
          showTab: "showTab('questions' | 'settings' | 'preview')",
          makeLink: "makeLink(survey, { combine, select }) → { url }: an address that opens the survey in this editor for the teacher to check (for a set, with the templates and the way to combine them chosen there)",
          distribute: "distribute({ survey, combine, select, title, days, classTitle, lang, confirm: true }) → { sid, studentUrl, teacherUrl, teacherUrlHere, importUrl, expiresAt, shareText }: hand out the survey (or the draft when survey is left out; a set is combined first, 'section' when combine is left out)",
        },
        rules: [
          "to change the survey being edited, read it with getDraft and write it back with update (and its rev); load replaces it with another survey",
          "distribute only when the teacher has explicitly asked you to make the distribution link, and pass confirm: true",
          "teacherUrl is the management link (it holds the key): give it to the teacher only, never to students or anywhere public",
          "the same distribute call again within 2 minutes gives back the same session",
        ],
        teacherOnly: ["deleting", "replacing a draft with unsaved changes without force: true"],
      };
    },
    async format({ kind = "form", lang = host.lang() } = {}) {
      const { prompt } = await load();
      return { prompt: prompt.aiPrompt(lang === "en" ? "en" : "ja", { kind: kind === "set" ? "set" : "form" }), guide: host.guideUrl };
    },
    async getDraft() {
      const form = JSON.parse(JSON.stringify(host.draft()));
      const problems = host.problems();
      return {
        form, rev: formRev(host.draft()), questions: questionsIn(form), problems, ready: !problems.length,
        unsaved: host.dirty(), saved: host.savedInfo(), bytes: host.bytes(), maxBytes: host.maxBytes,
        itemsLeft: host.itemsLeft(), itemsMax: host.itemsMax,
      };
    },
    async validate(survey) {
      const r = await read(survey);
      return r.ok ? { ok: true, ...summary(r), notes: r.notes } : r;
    },
    async load(survey, { mode = "replace", force = false, combine = null, select = null, title = "", rev = null } = {}) {
      if (mode == null) mode = "replace";
      if (!MODES.includes(mode)) return failure("bad_mode");
      if (badCombine(combine)) return failure("bad_combine");
      const stale = () => mode === "update" && rev != null && rev !== formRev(host.draft());
      if (stale()) return failure("draft_changed");
      let r = await read(survey);
      if (!r.ok) return r;
      let made = null;
      if (r.kind === "set" && (combine === "section" || combine === "single")) {
        const c = await combined(r.set, { combine, select, title });
        if (!c.ok) return c;
        made = { mode: combine, picked: c.picked };
        r = { ok: true, kind: "form", form: c.form, notes: [...r.notes, ...c.notes] };
      } else if (r.kind === "set") {
        if (mode === "update") return failure("update_needs_form");
        const res = host.addSet(r.set.name, r.set.templates);
        return res && res.ok ? { ok: true, ...summary(r), savedAs: "template set", notes: r.notes } : { ok: false, code: "set_not_saved", message: String(res && res.msg || "") };
      }
      const f = r.form;
      if (mode === "append") {
        const n = host.appendItems(f.items, { quiz: !!(f.quiz && f.quiz.on), title: f.title, msg: w("sve.agent.added", { n: questionsIn(f) }) });
        return n ? { ok: true, mode, added: n, ...(made ? { combined: made } : {}), notes: r.notes, problems: host.problems() } : { ok: false, code: "no_room", message: w("sve.list.full", { n: host.itemsMax }) };
      }
      if (mode === "update") {
        // The draft's own survey, edited: no force (nothing is lost; Undo brings it back), and the link to its
        // saved copy stays, so saving goes over that copy. The rev again: the draft may have changed while reading.
        if (stale()) return failure("draft_changed");
        host.updateForm(f, w("sve.agent.updated"));
        return {
          ok: true, mode, ...summary(r), rev: formRev(host.draft()), saved: host.savedInfo(), unsaved: host.dirty(),
          notes: r.notes, problems: host.problems(),
        };
      }
      if (host.dirty() && !force) return { ok: false, code: "unsaved_changes", message: w("sve.agent.unsaved") };
      const was = host.savedInfo();
      host.replaceForm(f, made ? w("sve.agent.combined", { n: made.picked.length }) : w("sve.agent.replaced"));
      return {
        ok: true, mode: "replace", ...summary(r), ...(made ? { combined: made } : {}),
        // The draft is another survey now: saving it makes a new copy, and the one it was stays as it was.
        ...(was ? { unlinked: { ...was, message: w("sve.agent.unlinked", { title: was.title }) } } : {}),
        notes: r.notes, problems: host.problems(),
      };
    },
    /** The draft edited in place: load(form, { mode: "update", rev }). */
    async update(survey, { rev = null } = {}) {
      return calls.load(survey, { mode: "update", rev });
    },
    async check() {
      const problems = host.problems();
      return { ok: !problems.length, problems };
    },
    async listSaved() { return host.library(); },
    async saveToBrowser({ subject = "", asNew = false } = {}) { return host.saveToBrowser({ subject: String(subject || ""), asNew: !!asNew }); },
    async openSaved(id, { force = false } = {}) { return host.openSaved(String(id || ""), { force: !!force }); },
    async saveFile() { return { ok: true, fileName: host.saveFile() }; },
    async showTab(tab = "questions") {
      const ok = host.showTab(String(tab));
      return ok ? { ok: true, tab } : { ok: false, code: "bad_tab", message: "questions | settings | preview" };
    },
    async makeLink(survey, { compress = true, combine = null, select = null } = {}) {
      if (badCombine(combine)) return failure("bad_combine");
      let prefix = "";
      if (combine != null || select != null) {
        const r = await read(survey);
        if (!r.ok) return r;
        if (r.kind === "set") {
          let picked = null;
          if (select != null) {
            const { combine: C } = await load();
            try { picked = C.pickIndexes(r.set.templates.length, select); } catch { return failure("bad_select", { n: r.set.templates.length }); }
          }
          prefix = hintsPrefix({ combine, select: picked });
        }
      }
      const payload = await encodeImport(survey, { compress });
      if (payload.length > LINK_MAX) return { ok: false, code: "too_long" };
      return { ok: true, url: host.editorUrl() + "#" + prefix + "import=" + payload };
    },
    /** Hand out (the link and QR code): only when the teacher has explicitly asked for it (confirm: true). */
    async distribute({ survey = null, combine = null, select = null, title = "", days = null, classTitle = null, lang = null, confirm = false } = {}) {
      if (confirm !== true) return failure("confirm_required");
      if (badCombine(combine)) return failure("bad_combine");
      const M = await load();
      let form, notes = [];
      if (survey != null) {
        const r = await read(survey);
        if (!r.ok) return r;
        if (r.kind === "set") {
          if (combine === "set") return failure("combine_required");
          const c = await combined(r.set, { combine: combine || "section", select, title });
          if (!c.ok) return c;
          form = c.form;
          notes = [...r.notes, ...c.notes];
        } else {
          form = r.form;
          notes = r.notes;
        }
      } else {
        const problems = host.problems();
        if (problems.length) return { ...failure("not_ready", { n: problems.length }), problems };
        form = host.draft();
      }
      let clean;
      try { clean = M.form.cleanForm(form); } catch (e) {
        const code = (e && e.code) || "bad_form";
        return { ...failure("not_ready", { n: 1 }), problems: [{ item: (e && e.at) || "form", code, message: w("sv.formErr." + code) }] };
      }
      let settings;
      try { settings = M.publish.sessionSettings({ days, classTitle, lang }, host.distSettings()); } catch (e) { return failure((e && e.code) || "bad_days"); }
      // The same call again: a survey given (whose new ids differ at every reading) is told by what was asked;
      // the draft by its form.
      const asked = survey != null ? [survey, combine || null, select == null ? null : select, title || ""] : clean;
      const key = JSON.stringify([asked, settings]);
      if (recent && recent.key === key && Date.now() - recent.at < SAME_MS) return { ...recent.result, repeated: true };
      let r;
      try { r = await host.publish(clean, settings); } catch (e) {
        return { ok: false, code: (e && e.code) || "server", message: host.errorText(e) };
      }
      let payload = "";
      try { payload = await encodeImport(clean); } catch { payload = ""; }
      const urls = M.publish.sessionUrls({
        site: host.siteRoot, sid: r.sid, key: r.key, importPayload: payload.length <= LINK_MAX ? payload : "", editor: host.editorUrl(), demo: !!host.demo,
      });
      let shareText = "";
      try {
        const words = await host.noticeWords(settings.lang);
        shareText = M.publish.surveyNotice({ words, quiz: !!(clean.quiz && clean.quiz.on), live: M.form.sendsLive(clean), title: clean.title, classTitle: settings.classTitle, url: urls.studentUrl, code: r.sid });
      } catch { /* the rest is still of use */ }
      const result = {
        ok: true, sid: r.sid, ...urls, expiresAt: new Date(r.expires_at).toISOString(),
        days: settings.days, classTitle: settings.classTitle, lang: settings.lang, title: clean.title, questions: questionsIn(clean),
        shareText, notes, teacherUrlNote: w("sve.agent.teacherUrlNote"),
      };
      recent = { key, at: Date.now(), result };
      return result;
    },
  };

  try {
    Object.defineProperty(globalThis, API_NAME, { value: Object.freeze({ ...calls, version: API_VERSION, guide: host.guideUrl }), configurable: true });
  } catch { /* the page works without it */ }
  registerTools(calls);

  /** A survey from the address (#import=…): into the AI dialog, where the teacher checks it. hints: importHints(). */
  async function fromLink(payload, hints = {}) {
    let text;
    try { text = await decodeImport(payload); } catch (e) {
      host.notify(w(e && e.code === "too_long" ? "sve.agent.linkLong" : "sve.agent.linkBad"), { error: true });
      return;
    }
    host.openAi(text, hints);
  }
  return { calls, fromLink };
}

// ---------------------------------------------------------------- WebMCP

const json = v => JSON.stringify(v, null, 1);
const SURVEY_ARGS = {
  survey: { type: "object", description: "The survey (or template set) as a JSON object in the format of get_survey_format, or the editor's own form from get_draft." },
  text: { type: "string", description: "Instead of survey: text that holds the JSON (an AI answer with a ```json block is fine)." },
};
const SET_ARGS = {
  select: { type: "array", items: { type: "integer", minimum: 0 }, description: "For a template set: the templates to use, by index (0 = the first), kept in the set's order. All when left out." },
  title: { type: "string", description: "For a template set made into one survey: its title (the set's name when left out)." },
};
const combineArg = (list, what) => ({ type: "string", enum: list, description: what });
const surveyOf = a => (a && a.survey != null ? a.survey : a && typeof a.text === "string" ? a.text : null);

/** Register the calls as WebMCP tools where the browser offers them (nothing happens elsewhere). */
function registerTools(calls) {
  const mc = (typeof document !== "undefined" && document.modelContext) || (typeof navigator !== "undefined" && navigator.modelContext) || null;
  if (!mc || typeof mc.registerTool !== "function") return false;
  const tools = [
    {
      name: "get_survey_format",
      description: "How to write a survey, quiz or template set for this editor (the same text as the prompt the teacher copies). Read it before writing one.",
      inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["form", "set"] }, lang: { type: "string", enum: ["ja", "en"] } } },
      annotations: { readOnlyHint: true },
      execute: async a => (await calls.format(a || {})).prompt,
    },
    {
      name: "get_draft",
      description: "The survey being edited now (the editor's own format) with its rev (pass it to update_draft), the problems that keep it from being handed out, whether it has unsaved changes, and the copy saved in this browser that it belongs to.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async () => json(await calls.getDraft()),
    },
    {
      name: "check_survey",
      description: "Check a survey or template set without changing anything: what would be imported, or the first problem (with a report to fix it).",
      inputSchema: { type: "object", properties: SURVEY_ARGS },
      annotations: { readOnlyHint: true },
      execute: async a => json(await calls.validate(surveyOf(a))),
    },
    {
      name: "update_draft",
      description: "Edit the survey being edited, in place: pass the form from get_draft with your changes, and its rev. The draft stays the copy of the survey it was saved as (save_to_browser then saves over that copy) and keeps its settings; the teacher can undo it in the page. Fails with draft_changed when the draft changed after get_draft (read it again first).",
      inputSchema: {
        type: "object",
        properties: { ...SURVEY_ARGS, rev: { type: "string", description: "The rev that get_draft gave with the form." } },
      },
      execute: async a => json(await calls.update(surveyOf(a), { rev: a && typeof a.rev === "string" ? a.rev : null })),
    },
    {
      name: "load_survey",
      description: "Put a survey into the editor for the teacher to review: mode replace (default: another survey in place of the draft, which is then no longer the copy saved in this browser) or append (its questions after the draft's). To edit the survey being edited, use update_draft instead. A template set is saved among the template sets, or with combine section / single made into one survey from the templates picked by select. Fails with unsaved_changes when the draft has unsaved changes, unless force is true; pass force only after the teacher agreed.",
      inputSchema: {
        type: "object",
        properties: {
          ...SURVEY_ARGS, mode: { type: "string", enum: ["replace", "append", "update"] }, force: { type: "boolean" },
          rev: { type: "string", description: "With mode update: the rev that get_draft gave." },
          combine: combineArg(["set", "section", "single"], "For a template set: set (keep it as a template set, the default), section (one survey, a new page for each template) or single (one survey, the templates one after another on a page, a heading for each)."),
          ...SET_ARGS,
        },
      },
      execute: async a => json(await calls.load(surveyOf(a), {
        mode: a && a.mode, force: !!(a && a.force), combine: a && a.combine, select: a && a.select, title: a && a.title,
        rev: a && typeof a.rev === "string" ? a.rev : null,
      })),
    },
    {
      name: "make_import_link",
      description: "An address that opens a survey or template set in this editor for the teacher to check and take in (nothing changes now). For a set, combine and select choose the templates and the way to combine them there.",
      inputSchema: {
        type: "object",
        properties: { ...SURVEY_ARGS, combine: combineArg(["set", "section", "single"], "For a template set: how the dialog offers it (set: save as a set; section / single: make one survey)."), select: SET_ARGS.select },
      },
      annotations: { readOnlyHint: true },
      execute: async a => json(await calls.makeLink(surveyOf(a), { combine: a && a.combine, select: a && a.select })),
    },
    {
      name: "distribute_survey",
      description: "Hand out a survey to students: makes the student link and QR code on the server. Call this ONLY when the teacher has explicitly asked you to make the distribution link (for example 「配布リンクまで作って」), and pass confirm: true. Without survey, the draft being edited is handed out after the same check as the 配布する button; a template set is made into one survey first (combine section when left out). Returns studentUrl (for students: Classroom, Moodle), teacherUrl (the management link, which holds the key: give it to the teacher only, never to students or anywhere public), importUrl (to edit it again), expiresAt and shareText (a notice to post for students). The same call again within 2 minutes gives back the same session.",
      inputSchema: {
        type: "object",
        properties: {
          ...SURVEY_ARGS,
          combine: combineArg(["section", "single"], "For a template set: section (a new page for each template, the default) or single (one page, a heading for each)."),
          ...SET_ARGS,
          days: { type: "integer", minimum: 1, maximum: 90, description: "How many days students can answer (the draft's setting when left out; 30 by default)." },
          classTitle: { type: "string", description: "The class name shown with the survey (at most 80 characters)." },
          lang: { type: "string", enum: ["ja", "en"], description: "The language of the student page." },
          confirm: { type: "boolean", description: "Must be true: the teacher explicitly asked for the distribution link." },
        },
        required: ["confirm"],
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      execute: async a => json(await calls.distribute({
        survey: surveyOf(a), combine: a && a.combine, select: a && a.select, title: a && a.title,
        days: a && a.days, classTitle: a && a.classTitle, lang: a && a.lang, confirm: !!(a && a.confirm === true),
      })),
    },
    {
      name: "list_saved_surveys",
      description: "The surveys saved in this browser, by subject (up to 20 in each subject).",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async () => json(await calls.listSaved()),
    },
    {
      name: "save_to_browser",
      description: "Save the draft in this browser under a subject (made when there is none of that name). Saves over the copy the draft came from unless asNew is true.",
      inputSchema: { type: "object", properties: { subject: { type: "string" }, asNew: { type: "boolean" } } },
      execute: async a => json(await calls.saveToBrowser(a || {})),
    },
    {
      name: "open_saved_survey",
      description: "Open a survey saved in this browser as the draft (ids from list_saved_surveys). Fails with unsaved_changes unless force is true.",
      inputSchema: { type: "object", properties: { id: { type: "string" }, force: { type: "boolean" } }, required: ["id"] },
      execute: async a => json(await calls.openSaved(a && a.id, { force: !!(a && a.force) })),
    },
    {
      name: "save_keep_file",
      description: "Download the printable keep-copy file (HTML) of the draft; it opens in this editor again.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => json(await calls.saveFile()),
    },
    {
      name: "show_tab",
      description: "Show a tab of the editor: questions, settings, or preview (the check before handing out).",
      inputSchema: { type: "object", properties: { tab: { type: "string", enum: ["questions", "settings", "preview"] } }, required: ["tab"] },
      execute: async a => json(await calls.showTab(a && a.tab)),
    },
  ];
  for (const tool of tools) {
    try {
      const r = mc.registerTool(tool);
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch { /* a browser with another shape of the API: the page works without the tools */ }
  }
  return true;
}

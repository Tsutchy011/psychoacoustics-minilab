// For AI agents that work with this page (survey/edit.html), besides the buttons and the copied prompt:
//   window.psychoacousticsSurvey  calls in the page, for agents that run scripts in it (browser extensions that
//                                 drive a browser, Playwright, the developer console …)
//   WebMCP tools                  the same calls as tools, where the browser offers document.modelContext
//                                 (Chrome, 2026: an origin trial, or behind a flag; older previews used
//                                 navigator.modelContext)
//   edit.html#import=…            a survey in the page's address. It opens in the AI dialog
//                                 (AI・テキストから一括取り込み), where the teacher checks it and chooses what to do
// The calls take the format of survey/ai-guide.md (what the copied prompt asks for, survey/ai-prompt.js) as well
// as the editor's own form (js/survey/form.js), and return plain objects (WebMCP tools: the same as JSON text).
// What stays the teacher's: handing out (the link and QR code), deleting, and replacing a draft that has unsaved
// changes (force: true only after the teacher agreed; Undo in the page brings the draft back too).
// The link format (encodeImport / decodeImport) has no DOM code (the tests run it in Node).

export const API_NAME = "psychoacousticsSurvey";
export const API_VERSION = 1;
export const LINK_MAX = 400_000;        // characters after #import=
export const TEXT_MAX = 2_000_000;      // bytes of a survey once unpacked (a form is at most 32 KB; sets are larger)

const fail = code => Object.assign(new Error(code), { code });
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

// ---------------------------------------------------------------- the calls

/**
 * host: what the editor lets the calls do (survey/edit.js):
 *   lang(), words(key, vars) → plain text, guideUrl, editorUrl()
 *   draft(), dirty(), problems() → [{ item, code, message }], bytes(), maxBytes, itemsMax, itemsLeft()
 *   savedInfo() → { id, title, subject } | null
 *   replaceForm(form, msg), appendItems(items, { quiz, title, msg }) → n, addSet(name, templates) → { ok, msg }
 *   library() → { subjects: […] }, saveToBrowser({ subject, asNew }) → { ok, … }, openSaved(id, { force }) → { ok, … }
 *   saveFile() → file name, showTab("questions" | "settings" | "preview"), openAi(text)
 */
export function initAgent(host) {
  let mods = null;
  const load = async () => {
    if (!mods) {
      const [lenient, prompt] = await Promise.all([import("./lenient.js"), import("./ai-prompt.js")]);
      mods = { lenient, prompt };
    }
    return mods;
  };
  const w = (k, v) => host.words(k, v);
  const questionsIn = f => (isObj(f) && Array.isArray(f.items) ? f.items.filter(it => isObj(it) && host.isQuestion(it)).length : 0);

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

  const calls = {
    /** What the calls are, and where the format is described. */
    async help() {
      return {
        api: API_NAME, version: API_VERSION, guide: host.guideUrl, editor: host.editorUrl(),
        methods: {
          format: "format({ kind: 'form' | 'set', lang: 'ja' | 'en' }) → { prompt }: how to write a survey (the same text as the prompt the teacher copies)",
          getDraft: "getDraft() → the survey being edited now, its problems and whether it has unsaved changes",
          validate: "validate(survey) → what would be imported, or the problem found (nothing changes)",
          load: "load(survey, { mode: 'replace' | 'append', force }) → put a survey into the editor (a template set is saved among the template sets)",
          check: "check() → the problems that keep the draft from being handed out",
          listSaved: "listSaved() → the surveys saved in this browser, by subject",
          saveToBrowser: "saveToBrowser({ subject, asNew }) → save the draft in this browser under a subject (up to 20 in each)",
          openSaved: "openSaved(id, { force }) → open a saved survey as the draft",
          saveFile: "saveFile() → download the printable keep-copy file (HTML) of the draft",
          showTab: "showTab('questions' | 'settings' | 'preview')",
          makeLink: "makeLink(survey) → { url }: an address that opens the survey in this editor for the teacher to check",
        },
        teacherOnly: ["handing out (link and QR code)", "deleting", "replacing a draft with unsaved changes without force: true"],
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
        form, questions: questionsIn(form), problems, ready: !problems.length,
        unsaved: host.dirty(), saved: host.savedInfo(), bytes: host.bytes(), maxBytes: host.maxBytes,
        itemsLeft: host.itemsLeft(), itemsMax: host.itemsMax,
      };
    },
    async validate(survey) {
      const r = await read(survey);
      return r.ok ? { ok: true, ...summary(r), notes: r.notes } : r;
    },
    async load(survey, { mode = "replace", force = false } = {}) {
      const r = await read(survey);
      if (!r.ok) return r;
      if (r.kind === "set") {
        const res = host.addSet(r.set.name, r.set.templates);
        return res && res.ok ? { ok: true, ...summary(r), savedAs: "template set", notes: r.notes } : { ok: false, code: "set_not_saved", message: String(res && res.msg || "") };
      }
      const f = r.form;
      if (mode === "append") {
        const n = host.appendItems(f.items, { quiz: !!(f.quiz && f.quiz.on), title: f.title, msg: w("sve.agent.added", { n: questionsIn(f) }) });
        return n ? { ok: true, mode, added: n, notes: r.notes, problems: host.problems() } : { ok: false, code: "no_room", message: w("sve.list.full", { n: host.itemsMax }) };
      }
      if (host.dirty() && !force) return { ok: false, code: "unsaved_changes", message: w("sve.agent.unsaved") };
      host.replaceForm(f, w("sve.agent.replaced"));
      return { ok: true, mode: "replace", ...summary(r), notes: r.notes, problems: host.problems() };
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
    async makeLink(survey, { compress = true } = {}) {
      const payload = await encodeImport(survey, { compress });
      if (payload.length > LINK_MAX) return { ok: false, code: "too_long" };
      return { ok: true, url: host.editorUrl() + "#import=" + payload };
    },
  };

  try {
    Object.defineProperty(globalThis, API_NAME, { value: Object.freeze({ ...calls, version: API_VERSION, guide: host.guideUrl }), configurable: true });
  } catch { /* the page works without it */ }
  registerTools(calls);

  /** A survey from the address (#import=…): into the AI dialog, where the teacher checks it. */
  async function fromLink(payload) {
    let text;
    try { text = await decodeImport(payload); } catch (e) {
      host.notify(w(e && e.code === "too_long" ? "sve.agent.linkLong" : "sve.agent.linkBad"), { error: true });
      return;
    }
    host.openAi(text);
  }
  return { calls, fromLink };
}

// ---------------------------------------------------------------- WebMCP

const json = v => JSON.stringify(v, null, 1);
const SURVEY_ARGS = {
  survey: { type: "object", description: "The survey (or template set) as a JSON object in the format of get_survey_format, or the editor's own form from get_draft." },
  text: { type: "string", description: "Instead of survey: text that holds the JSON (an AI answer with a ```json block is fine)." },
};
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
      description: "The survey being edited now (the editor's own format), the problems that keep it from being handed out, and whether it has unsaved changes.",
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
      name: "load_survey",
      description: "Put a survey into the editor for the teacher to review: mode replace (default) or append. A template set is saved among the template sets. Fails with unsaved_changes when the draft has unsaved changes, unless force is true; pass force only after the teacher agreed. Handing out stays with the teacher.",
      inputSchema: { type: "object", properties: { ...SURVEY_ARGS, mode: { type: "string", enum: ["replace", "append"] }, force: { type: "boolean" } } },
      execute: async a => json(await calls.load(surveyOf(a), { mode: a && a.mode, force: !!(a && a.force) })),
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

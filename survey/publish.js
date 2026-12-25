// Handing out a survey (配布): what the server is sent, the addresses that come back, and the notice for the class
// (Classroom, Moodle). Used by the editor's calls for AI agents (survey/agent.js, through survey/edit.js), the share
// page (js/share.js: the notice) and the command line (scripts/survey-cli.mjs), so it has no DOM code.
//
// The server (server/src/index.js) takes POST /v1/sessions with
//   { exp: "survey", config: { title, lang, link: { mode: "none" } }, days, form }      (form: js/survey/form.js)
// sent as text/plain (no CORS preflight), and answers { sid, key, expires_at, … }. The server makes the management
// key and keeps only its hash; whoever has the key can see the answers and close or delete the session.
//   for students   <site>?s=<sid>                      (the QR code holds the same address)
//   for the teacher <site>share.html#s=<sid>&k=<key>   (the management link: opens in any browser, which then keeps
//                                                       it in its list and drops the key from the address. Never
//                                                       give it to students)
//                  <site>share.html#open=<sid>         (only in a browser that has the key in its list)
//   to edit again  <site>survey/edit.html#import=…     (survey/agent.js encodeImport)

export const PUBLIC_SITE = "https://tsutchy011.github.io/psychoacoustics-minilab/";
export const PUBLIC_API = "https://psychoacoustics-minilab.tsutchy011.workers.dev";
export const DAYS = Object.freeze({ min: 1, max: 90, dflt: 30 });
export const CLASS_TITLE_MAX = 80;
export const LANGS = Object.freeze(["ja", "en"]);
export const TIMEOUT_MS = 20_000;

const fail = (code, more = {}) => Object.assign(new Error(code), { code, ...more });

/** Days, class title and language for handing out, checked; what is left out comes from `dflt` (the draft's
 *  settings), else 30 days, no class title, Japanese. Throws bad_days or bad_lang. */
export function sessionSettings(o = {}, dflt = {}) {
  const pick = k => (o && o[k] != null && o[k] !== "" ? o[k] : dflt && dflt[k] != null && dflt[k] !== "" ? dflt[k] : null);
  let days = pick("days");
  if (days == null) days = DAYS.dflt;
  if (typeof days === "string" && /^\s*\d+\s*$/.test(days)) days = Number(days);
  if (!Number.isInteger(days) || days < DAYS.min || days > DAYS.max) throw fail("bad_days");
  const lang = pick("lang") || "ja";
  if (!LANGS.includes(lang)) throw fail("bad_lang");
  const classTitle = String(pick("classTitle") || "").replace(/\s+/g, " ").trim().slice(0, CLASS_TITLE_MAX);
  return { days, lang, classTitle };
}

/** The body of POST /v1/sessions for a survey (the form as cleanForm gives it). */
export function sessionRequest(form, settings = {}) {
  const s = sessionSettings(settings);
  return { exp: "survey", config: { title: s.classTitle, lang: s.lang, link: { mode: "none" } }, days: s.days, form };
}

/** The addresses of a session. demo: the trial server inside the browser (config.js API_BASE "demo"). */
export function sessionUrls({ site = PUBLIC_SITE, sid, key, importPayload = "", editor = "", demo = false } = {}) {
  const root = new URL(String(site).endsWith("/") ? site : site + "/");
  const s = encodeURIComponent(String(sid)), k = encodeURIComponent(String(key));
  const out = {
    studentUrl: new URL(demo ? "index.html#s=" + s : "./?s=" + s, root).href,
    teacherUrl: new URL(`share.html#s=${s}&k=${k}`, root).href,
    teacherUrlHere: new URL("share.html#open=" + s, root).href,
  };
  if (importPayload) out.importUrl = (editor || new URL("survey/edit.html", root).href) + "#import=" + importPayload;
  return out;
}

/** The notice for the class (the share page's 案内文をコピー): what it is, the link and the code, and what to do.
 *  live: answers arrive while they are given (sendsLive in js/survey/form.js), and the button at the end reads so.
 *  words(key, vars) gives the words of "svp.notice.*" (js/survey/i18n/panel.*.js) and "notice.*" (locales/*.js). */
export function surveyNotice({ words, quiz = false, live = false, title = "", classTitle = "", url = "", code = "" }) {
  const kind = words(quiz ? "svp.notice.quiz" : "svp.notice.survey");
  const own = title || "", cls = classTitle || "";
  const head = !(own || cls) ? words("svp.notice.headOnly", { kind })
    : own && cls ? words("svp.notice.headClass", { kind, title: own, cls })
      : words("svp.notice.head", { kind, title: own || cls });
  return [
    head,
    words("notice.url", { url }),
    words("notice.code", { code }),
    words(quiz ? "svp.notice.sendQuiz" : live ? "svp.notice.sendLive" : "svp.notice.send"),
  ].join("\n");
}

/** words() for surveyNotice from the word lists themselves (where js/i18n.js is not loaded: the command line). */
export function noticeWords(panel, locale) {
  return (key, vars = {}) => {
    const s = key.startsWith("svp.") ? panel[key.slice(4)] : locale[key];
    return String(s == null ? key : s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
  };
}

/**
 * POST /v1/sessions without a browser (the command line). api: the server's address. Returns the server's answer
 * ({ sid, key, expires_at, … }). Errors have .code: the server's (bad_form with .why and .at, too_fast, full, …),
 * or timeout, network, bad_answer.
 */
export async function postSession(api, body, { fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const base = String(api || PUBLIC_API).replace(/\/+$/, "");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res, data = null;
  try {
    res = await fetchImpl(base + "/v1/sessions", {
      method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(body), signal: ctl.signal,
    });
    try { data = await res.json(); } catch { data = null; }
  } catch (e) {
    throw fail(e && e.name === "AbortError" ? "timeout" : "network", { cause: e });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || !data || data.ok === false || typeof data.sid !== "string" || typeof data.key !== "string") {
    const code = (data && typeof data.error === "string" && data.error) || (res.ok ? "bad_answer" : "http_" + res.status);
    const err = fail(code, { status: res.status });
    if (data) for (const k of ["why", "at", "errors", "per"]) if (k in data) err[k] = data[k];
    throw err;
  }
  return data;
}

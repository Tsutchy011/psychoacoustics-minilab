#!/usr/bin/env node
// survey-cli: check a survey for this site, make one survey from templates of a set, make the link that opens it in
// the editor, and hand it out (the student link and the teacher's management link), without a browser.
// For AI agents (Claude Code, Codex, scripts) and teachers. It uses the site's own code, so nothing is converted by
// hand: survey/lenient.js (reading the format of survey/ai-guide.md), js/survey/form.js (cleanForm, the server's
// checks), survey/combine.js (sets), survey/agent.js (links) and survey/publish.js (handing out).
//
//   node scripts/survey-cli.mjs <file | -> [options]        (- reads standard input)
//     (no option)              check only: the format and the limits
//     --select 0,2             the templates of a set to use (0 = the first; all when left out)
//     --combine section|single make one survey of the set's templates (a page each / one page); set: keep the set
//     --title "…"              the title of that survey (the set's name when left out)
//     --out file.json          write the survey (or the set) in the editor's format
//     --link                   print the editor's link (#import=…); for a set with --combine / --select chosen there
//     --publish --confirm      hand it out: prints the student link, the management link, the link to edit it again,
//                              the end date and the notice for the class. Without --confirm nothing is handed out
//     --days 30  --class-title "…"  --lang ja|en   (the student page's language)
//     --api URL  --site URL    the server and the site (the public ones when left out)
//     --json                   the result as JSON (for agents)
//     --ui ja|en               the language of these messages (ja)
//   Exit: 0 done, 1 a problem in the survey or from the server, 2 a wrong option, 3 --publish without --confirm.
// Hand out only when the teacher has explicitly asked for it. The management link holds the key: give it to the
// teacher only, never to students or anywhere public.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { extractJson, normalizeImport, errorMessage, errorReport } from "../survey/lenient.js";
import { cleanForm, sendsLive } from "../js/survey/form.js";
import { combineSet, formStats, MODES } from "../survey/combine.js";
import { encodeImport, hintsPrefix, LINK_MAX } from "../survey/agent.js";
import {
  PUBLIC_API, PUBLIC_SITE, sessionSettings, sessionRequest, sessionUrls, surveyNotice, noticeWords, postSession,
} from "../survey/publish.js";
import panelJa from "../js/survey/i18n/panel.ja.js";
import panelEn from "../js/survey/i18n/panel.en.js";
import localeJa from "../locales/ja.js";
import localeEn from "../locales/en.js";
import editJa from "../survey/i18n/edit.ja.js";
import editEn from "../survey/i18n/edit.en.js";

const MSG = {
  ja: {
    usage: "使い方：node scripts/survey-cli.mjs <ファイル | -> [--select 0,2] [--combine section|single] [--title …] [--out ファイル] [--link] [--publish --confirm] [--days 30] [--class-title …] [--lang ja|en] [--api URL] [--site URL] [--json] [--ui ja|en]",
    badOption: "オプションが正しくありません：{what}",
    noInput: "読み込むファイルを指定してください（標準入力は -）。",
    cannotRead: "ファイルを読めませんでした：{what}",
    form: "アンケート「{title}」：質問 {q}・項目 {items} / {max}・{pages}ページ・{kb} KB / {maxKb} KB{quiz}",
    quiz: "・採点あり",
    set: "テンプレートセット「{name}」（{n}件）",
    tpl: "  {k}. {name}（質問 {q}）",
    combined: "{n}件をまとめました（{mode}）",
    mode: { section: "セクションで分ける", single: "1ページに続ける" },
    notes: "注意：",
    over: "上限を超えています（{what}）。--select で選ぶテンプレートを減らしてください。",
    wrote: "書き出しました：{file}",
    link: "作成ページで開くリンク：",
    linkLong: "リンクが長すぎます（{n} 文字）。--out でファイルにして、作成ページの［開く・取り込む］から読み込んでください。",
    needForm: "テンプレートセットは、--combine section か single で1つのアンケートにまとめてから発行します。",
    dry: "まだ発行していません。発行するのは、教員から配布リンクの作成を明示的に頼まれたときだけです。そのときは --confirm を付けてください。",
    wouldPublish: "発行する内容：「{title}」（質問 {q}）・期間 {days}日・{cls}・学生ページ {lang}・送り先 {api}",
    noClass: "授業名なし",
    published: "発行しました（参加コード {sid}、{date} まで）",
    student: "学生用 URL：{url}",
    teacher: "教員用の管理リンク（鍵を含みます。教員だけが使い、学生に渡したり公開の場所に書いたりしないでください）：\n{url}",
    again: "再編集用のリンク：{url}",
    notice: "案内文（Classroom・Moodle に貼れます）：",
    server: "サーバーで発行できませんでした（{code}）{why}",
  },
  en: {
    usage: "Usage: node scripts/survey-cli.mjs <file | -> [--select 0,2] [--combine section|single] [--title …] [--out file] [--link] [--publish --confirm] [--days 30] [--class-title …] [--lang ja|en] [--api URL] [--site URL] [--json] [--ui ja|en]",
    badOption: "A wrong option: {what}",
    noInput: "Name the file to read (- for standard input).",
    cannotRead: "The file could not be read: {what}",
    form: "Survey “{title}”: {q} questions, {items} of {max} items, {pages} pages, {kb} of {maxKb} KB{quiz}",
    quiz: ", marked",
    set: "Template set “{name}” ({n} templates)",
    tpl: "  {k}. {name} ({q} questions)",
    combined: "Put {n} templates together ({mode})",
    mode: { section: "a section for each", single: "on one page" },
    notes: "Notes:",
    over: "Over the limits ({what}). Choose fewer templates with --select.",
    wrote: "Written: {file}",
    link: "The link that opens it in the editor:",
    linkLong: "The link would be too long ({n} characters). Write a file with --out and open it in the editor (Open / import).",
    needForm: "A template set is handed out as one survey: add --combine section or single.",
    dry: "Nothing has been handed out. Hand out only when the teacher has explicitly asked for the distribution link; then add --confirm.",
    wouldPublish: "To be handed out: “{title}” ({q} questions), {days} days, {cls}, student page in {lang}, to {api}",
    noClass: "no class name",
    published: "Handed out (code {sid}, until {date})",
    student: "For students: {url}",
    teacher: "The management link (it holds the key: for the teacher only; never give it to students or post it anywhere public):\n{url}",
    again: "To edit it again: {url}",
    notice: "Notice (for Classroom or Moodle):",
    server: "The server did not hand it out ({code}){why}",
  },
};

const fill = (s, v = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
const kb = bytes => (Math.ceil(bytes / 100) / 10).toFixed(1);

function main(argv) {
  let args;
  try {
    args = parseArgs({
      args: argv, allowPositionals: true, strict: true,
      options: {
        select: { type: "string" }, combine: { type: "string" }, title: { type: "string" }, out: { type: "string" },
        link: { type: "boolean" }, publish: { type: "boolean" }, confirm: { type: "boolean" },
        days: { type: "string" }, "class-title": { type: "string" }, lang: { type: "string" },
        api: { type: "string" }, site: { type: "string" }, json: { type: "boolean" }, ui: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    return finish({ ui: "ja", json: argv.includes("--json") }, 2, { code: "bad_option", message: fill(MSG.ja.badOption, { what: e.message }) });
  }
  const o = args.values;
  const ui = o.ui === "en" ? "en" : "ja";
  const M = MSG[ui];
  const ctx = { ui, json: !!o.json, lines: [] };
  if (o.help) { console.log(M.usage); return 0; }
  if (args.positionals.length !== 1) return finish(ctx, 2, { code: "no_input", message: M.noInput + "\n" + M.usage });
  if (o.combine != null && ![...MODES, "set"].includes(o.combine)) return finish(ctx, 2, { code: "bad_option", message: fill(M.badOption, { what: "--combine " + o.combine }) });
  if (o.lang != null && !["ja", "en"].includes(o.lang)) return finish(ctx, 2, { code: "bad_option", message: fill(M.badOption, { what: "--lang " + o.lang }) });
  return run(ctx, o, args.positionals[0]);
}

/** Words of the editor (survey/i18n/edit.*.js: "sve." without its prefix), as plain text. */
function sve(ui, key, vars = {}) {
  const v = (ui === "en" ? editEn : editJa)[key];
  return typeof v === "function" ? v(vars) : fill(v == null ? key : v, vars);
}

async function run(ctx, o, file) {
  const { ui } = ctx;
  const M = MSG[ui];
  let text;
  try { text = file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8"); } catch (e) {
    return finish(ctx, 1, { code: "cannot_read", message: fill(M.cannotRead, { what: e.message }) });
  }
  // 1. Read it as the editor does (an AI answer with prose and fences around the JSON is fine).
  let r;
  try {
    let v = extractJson(text);
    if (typeof v === "string") v = JSON.parse(v);
    r = normalizeImport(v, { lang: ui });
  } catch (e) {
    let message = String(e && e.message || e), report = "";
    try { message = errorMessage(e, ui); report = errorReport(e, ui); } catch { /* as it is */ }
    return finish(ctx, 1, { code: (e && e.code) || "bad_json", message, report });
  }
  const out = { ok: true, kind: r.kind, notes: (r.notes || []).map(n => (typeof n === "string" ? n : n && (n.message || n.text || n.code))).filter(Boolean) };
  let form = r.kind === "form" ? r.form : null;
  let picked = null;

  // 2. A set: its templates made into one survey, when asked (and always before handing out).
  const combine = o.combine || (r.kind === "set" && o.publish && !o.link ? "section" : null);
  if (r.kind === "set") {
    out.set = { name: r.set.name, templates: r.set.templates.map((t, k) => ({ index: k, name: t.name, questions: formStats(t.form).questions })) };
    if ((combine && combine !== "set") || (o.select != null && combine !== "set" && !o.link)) {
      let c;
      try { c = combineSet(r.set, { select: o.select == null ? null : o.select, mode: combine && combine !== "set" ? combine : "section", title: o.title || "" }); } catch (e) {
        return finish(ctx, 1, { code: e.code, message: sve(ui, "agent.err." + e.code, { n: r.set.templates.length }) });
      }
      picked = c.picked;
      form = c.form;
      out.combined = { mode: combine && combine !== "set" ? combine : "section", picked };
      out.notes.push(...c.notes.map(n => sve(ui, "pick.note." + n.code, { name: n.name || "" })));
    }
  } else if (o.title) form = { ...form, title: o.title };

  // 3. The survey as the server takes it: the same checks (and limits) as handing out.
  if (form) {
    const s = formStats(form);
    if (!s.fits) {
      return finish(ctx, 1, { ...out, ok: false, code: s.over[0] === "items" ? "too_many_items" : "too_large", stats: s,
        message: fill(M.over, { what: s.over.map(k => (k === "items" ? `${s.items} / ${s.maxItems}` : `${kb(s.bytes)} / ${Math.round(s.maxBytes / 1000)} KB`)).join(", ") }) });
    }
    try { form = cleanForm(form); } catch (e) {
      return finish(ctx, 1, { ...out, ok: false, code: e.code || "bad_form", item: e.at, message: sve(ui, "agent.err.not_ready", { n: 1 }) + " " + (e.code || "") });
    }
    const st = formStats(form);
    out.form = { title: form.title, questions: st.questions, items: st.items, pages: st.pages, bytes: st.bytes, quiz: !!form.quiz.on };
    ctx.lines.push(fill(M.form, { title: form.title, q: st.questions, items: st.items, max: st.maxItems, pages: st.pages, kb: kb(st.bytes), maxKb: Math.round(st.maxBytes / 1000), quiz: form.quiz.on ? M.quiz : "" }));
  }
  if (r.kind === "set") {
    ctx.lines.unshift(fill(M.set, { name: r.set.name, n: r.set.templates.length }),
      ...out.set.templates.map(t => fill(M.tpl, { k: t.index, name: t.name, q: t.questions })));
    if (out.combined) ctx.lines.push(fill(M.combined, { n: picked.length, mode: M.mode[out.combined.mode] }));
  }
  if (out.notes.length) ctx.lines.push(M.notes, ...out.notes.map(n => "  - " + n));

  // 4. Written out, and the editor's link.
  const site = o.site || PUBLIC_SITE;
  const editor = new URL("survey/edit.html", site.endsWith("/") ? site : site + "/").href;
  const setValue = r.kind === "set" ? { set: { name: r.set.name, templates: r.set.templates.map(t => ({ name: t.name, form: t.form })) } } : null;
  const portable = form || setValue;
  if (o.out) {
    writeFileSync(o.out, JSON.stringify(portable, null, 2) + "\n");
    out.wrote = o.out;
    ctx.lines.push(fill(M.wrote, { file: o.out }));
  }
  if (o.link) {
    // A set keeps its templates, with the choice for the editor's dialog; a survey goes as it is.
    let select = null;
    if (r.kind === "set" && o.select != null) {
      try { select = combineSet(r.set, { select: o.select }).picked; } catch (e) { return finish(ctx, 1, { code: e.code, message: sve(ui, "agent.err." + e.code, { n: r.set.templates.length }) }); }
    }
    const payload = await encodeImport(setValue || form);
    if (payload.length > LINK_MAX) return finish(ctx, 1, { ...out, ok: false, code: "too_long", message: fill(M.linkLong, { n: payload.length }) });
    out.link = editor + "#" + (r.kind === "set" ? hintsPrefix({ combine: o.combine || null, select }) : "") + "import=" + payload;
    ctx.lines.push(M.link, out.link);
  }

  // 5. Handing out: only with --confirm (the teacher asked for it).
  if (o.publish) {
    if (!form) return finish(ctx, 1, { ...out, ok: false, code: "combine_required", message: M.needForm });
    let settings;
    try { settings = sessionSettings({ days: o.days, classTitle: o["class-title"], lang: o.lang }); } catch (e) {
      return finish(ctx, 2, { code: e.code, message: sve(ui, "agent.err." + e.code) });
    }
    const api = o.api || PUBLIC_API;
    if (!o.confirm) {
      ctx.lines.push(fill(M.wouldPublish, { title: form.title, q: out.form.questions, days: settings.days, cls: settings.classTitle || M.noClass, lang: settings.lang, api }), M.dry);
      return finish(ctx, 3, { ...out, ok: false, code: "confirm_required", message: M.dry, wouldPublish: { ...settings, api } });
    }
    let res;
    try { res = await postSession(api, sessionRequest(form, settings)); } catch (e) {
      const why = e.why ? ` ${e.why}${e.at ? " (" + e.at + ")" : ""}` : "";
      return finish(ctx, 1, { ...out, ok: false, code: e.code, why: e.why, at: e.at, message: fill(M.server, { code: e.code, why }) });
    }
    const payload = await encodeImport(form);
    const urls = sessionUrls({ site, sid: res.sid, key: res.key, importPayload: payload.length <= LINK_MAX ? payload : "", editor });
    const words = settings.lang === "en" ? noticeWords(panelEn, localeEn) : noticeWords(panelJa, localeJa);
    const shareText = surveyNotice({ words, quiz: !!form.quiz.on, live: sendsLive(form), title: form.title, classTitle: settings.classTitle, url: urls.studentUrl, code: res.sid });
    const expiresAt = new Date(res.expires_at).toISOString();
    Object.assign(out, {
      sid: res.sid, studentUrl: urls.studentUrl, teacherUrl: urls.teacherUrl, importUrl: urls.importUrl || "", expiresAt,
      days: settings.days, classTitle: settings.classTitle, lang: settings.lang, title: form.title, shareText,
      teacherUrlNote: sve(ui, "agent.teacherUrlNote"),
    });
    ctx.lines.push(fill(M.published, { sid: res.sid, date: expiresAt.slice(0, 16).replace("T", " ") + " UTC" }),
      fill(M.student, { url: urls.studentUrl }), fill(M.teacher, { url: urls.teacherUrl }));
    if (urls.importUrl) ctx.lines.push(fill(M.again, { url: urls.importUrl }));
    ctx.lines.push(M.notice, shareText);
  }
  return finish(ctx, 0, out);
}

/** Print the result: lines for people, or one JSON object (--json). */
function finish(ctx, code, result) {
  if (ctx.json) {
    console.log(JSON.stringify(code === 0 ? { ok: true, ...result } : { ok: false, ...result }, null, 2));
  } else {
    if (ctx.lines && ctx.lines.length) console.log(ctx.lines.join("\n"));
    if (code !== 0 && result.message && code !== 3) console.error(result.message);
    if (result.report) console.error("\n" + result.report);
  }
  return code;
}

Promise.resolve(main(process.argv.slice(2))).then(code => { process.exitCode = code; }, e => {
  console.error(e && e.stack || e);
  process.exitCode = 1;
});

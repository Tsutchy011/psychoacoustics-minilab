// The copies of what this browser handed out (過去の配布・控え, js/kept.js), as a folded list with ［もう一度配布］: on the
// page that makes a 授業パック (packs only; 授業・マイ教材 lists all copies among the materials, js/workspace-view.js). All
// copies can be saved to one file and read from it again (another computer, or a browser that has cleared its storage).
// keepMissing fills in copies of handouts made before copies were kept, or opened from another computer's teacher URL.

import { t, plain, fmtDate } from "./i18n.js";
import { el, put, toast, saveBlob, pad2 } from "./util.js";
import { api, NO_ITEMS, mySessions, findSession } from "./api.js";
import { PACK, packConfig } from "./lesson-pack.js";
import { SURVEY, questions } from "./survey/form.js";
import { readKept, keepHandout, forgetKept, keptFile, readKeptFile, addKept } from "./kept.js";

const FIRST = 6;                       // rows shown at first
const FILE_BYTES = 8_000_000;          // a larger file is not one of these

/** The page that hands a copy out again, filled in with it. */
const againUrl = e => (e.exp === SURVEY ? `survey/edit.html#from=${e.sid}` : `share.html#exp=${e.exp}&again=${e.sid}`);
const kindOf = e => plain(t(`exp.${e.exp}.title`));
export const keptName = e => [...new Set([e.title, e.form && e.form.title].filter(Boolean))].join(" · ");
export const keptDate = e => plain(fmtDate(e.at, { year: "numeric", month: "short", day: "numeric" }));

/** How long a handout was made for (days), from what this browser knows of it. */
export const daysOf = (s, expiresAt) => Math.min(90, Math.max(1, Math.round((expiresAt - s.created_at) / 86_400_000) || 30));

/** The two buttons for the file with all copies: ［控えをファイルに保存］ (only when there are any) and ［ファイルから読み込む］.
 *  draw: called when copies came in. */
export function keptFiles(draw, testid = "kept") {
  const file = el("input", { type: "file", accept: ".json,application/json", hidden: true, "data-testid": `${testid}-file` });
  const save = el("button", { class: "btn", type: "button", "data-testid": `${testid}-save`, onclick: () => {
    const d = new Date(), day = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
    saveBlob(new Blob([keptFile(readKept())], { type: "application/json" }), `${plain(t("kept.fileName"))}_${day}.json`);
    toast(t("share.saved"));
  } }, t("kept.save"));
  const load = el("button", { class: "btn", type: "button", "data-testid": `${testid}-load`, onclick: () => file.click() }, t("kept.load"));
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (!f) return;
    const got = f.size <= FILE_BYTES ? readKeptFile(await f.text().catch(() => "")) : null;
    if (!got || !got.items.length) { toast(t("kept.badFile"), 6000); return; }
    const n = addKept(got.items);
    toast(n < 0 ? t("kept.noRoom") : n ? t("kept.loaded", { n }) : t("kept.loadedNone"), 5000);
    draw();
  });
  save.hidden = !readKept().length;
  return el("div", { class: "row" }, save, load, file);
}

/**
 * The folded list. only: which copies it shows; words(): { title, lead, again, none } in the page's language now (none:
 * said when there are none; without it an empty list is hidden); more: added to the address of ［もう一度配布］.
 * → { node, draw }: draw() brings it up to date and returns how many copies it shows.
 */
export function keptList({ only, words, testid = "kept", more: extra = "" }) {
  let all = false, asking = "", W = words();
  const title = el("span"), count = el("span", { class: "summary-note" });
  const lead = el("p", { class: "hint" }), note = el("p", { class: "hint" });
  const list = el("ul", { class: "mine" });
  const more = el("button", { class: "btn quiet", type: "button", onclick: () => { all = true; draw(); } });
  const files = el("div");
  const node = el("details", { class: "more", "data-testid": testid },
    el("summary", {}, title, count),
    el("div", { class: "stack" }, lead, list, more,
      el("div", { class: "stack tight kept-file" }, note, files)));

  const row = e => {
    const name = keptName(e), about = name ? [kindOf(e)] : [];
    about.push(t("kept.at", { date: keptDate(e) }));
    if (e.pack) about.push(t("kept.steps", { n: e.pack.steps.length }));
    if (e.form) about.push(t("kept.questions", { n: questions(e.form).length }));
    const acts = asking === e.sid
      ? el("div", { class: "confirm" }, el("span", { text: t("kept.ask") }),
        el("button", { class: "btn danger solid", type: "button", "data-testid": "kept-remove-yes", onclick: () => { forgetKept(e.sid); asking = ""; draw(); } }, t("kept.remove")),
        el("button", { class: "btn", type: "button", onclick: () => { asking = ""; draw(); } }, t("share.cancel")))
      : el("div", { class: "row" },
        el("a", { class: "btn tint", href: againUrl(e) + extra, "aria-label": plain(t("kept.of", { what: W.again, name: name || kindOf(e) })), "data-testid": `kept-again-${e.sid}` }, W.again),
        el("button", { class: "btn quiet", type: "button", "aria-label": plain(t("kept.of", { what: t("kept.remove"), name: name || kindOf(e) })),
          "data-testid": `kept-remove-${e.sid}`, onclick: () => { asking = e.sid; draw(); } }, t("kept.remove")));
    return el("li", { "data-testid": `kept-${e.sid}` },
      el("div", { class: "stack tight" }, el("span", { class: "what ugc", text: name || kindOf(e) }), el("span", { class: "when", text: about.map(plain).join(" · ") })), acts);
  };
  function draw() {
    const items = readKept(), mine = items.filter(only), rows = all ? mine : mine.slice(0, FIRST);
    W = words();
    node.hidden = !mine.length && !W.none;
    title.textContent = W.title;
    count.textContent = mine.length ? t("kept.count", { n: mine.length }) : "";
    lead.textContent = mine.length ? W.lead : W.none || "";
    note.textContent = t("kept.fileNote");
    put(files, keptFiles(draw, testid));
    put(list, rows.map(row));
    list.hidden = !rows.length;
    more.hidden = rows.length === mine.length;
    more.textContent = t("kept.more", { n: mine.length - rows.length });
    note.hidden = !items.length;
    return mine.length;
  }
  return { node, draw };
}

/** Copies of this browser's live handouts that have none yet, read from the server (a few at a time). → how many now have one. */
export async function keepMissing(max = 8) {
  const has = sid => readKept().some(e => e.sid === sid || (e.pack && e.pack.steps.some(s => s.sid === sid)));
  // Packs first: they bring the questions of their steps.
  const todo = mySessions().filter(s => !has(s.sid)).sort((a, b) => (b.exp === PACK) - (a.exp === PACK));
  let asked = 0, done = 0;
  for (const s of todo) {
    if (asked >= max || has(s.sid)) continue;
    asked++;
    try {
      const r = await api.results(s.sid, s.key, NO_ITEMS, true);
      const x = { sid: s.sid, exp: r.exp, title: r.config.title, lang: r.config.lang, days: daysOf(s, r.expires_at), at: s.created_at };
      if (r.exp === PACK) x.pack = await withForms(packConfig(r.config));
      else Object.assign(x, { link: r.config.link, form: r.form, seen: r.now });
      if (keepHandout(x)) done++;
    } catch { /* another time */ }
  }
  return done;
}

/** A pack with the questions of its survey steps, as far as this browser has their keys. */
async function withForms(pack) {
  const steps = [];
  for (const s of pack.steps) {
    const m = s.exp === SURVEY ? findSession(s.sid) : null;
    let r = null;
    if (m) try { r = await api.results(s.sid, m.key, NO_ITEMS, true); } catch { /* its copy, if there is one */ }
    steps.push(r && r.form ? { ...s, form: r.form, seen: r.now } : s);
  }
  return { ...pack, steps };
}

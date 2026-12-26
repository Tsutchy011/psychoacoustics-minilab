// 授業・マイ教材 (index.html#my): everything this browser has for teaching, by subject and class week. js/workspace.js puts
// it together; here it is drawn, found, moved, copied and deleted. Nothing is written until the teacher changes something.

import { fmtDate, lang, plain, t } from "./i18n.js";
import { $, $$, el, put, store, toast } from "./util.js";
import { breakJa } from "./wrap-ja.js";
import { api, DEMO, NO_ITEMS, findSession, forgetSession, updateSession } from "./api.js";
import { pageUrl } from "./experiments.js";
import { cleanName, PER_SUBJECT, SUBJECTS_MAX, addSubject, renameSubject } from "../survey/saved.js";
import {
  DRAFT_KEY, PLANS_MAX, TOPICS_MAX, arrange, bucketOf, change, copyRow, fillTopics, guesses, hasAny, linksOf, moveTopic, removeRow, removeSubjectOf, removeTopic,
  renameTopic, rowsOf, search, sortIn, topicsOf, settle,
} from "./workspace.js";
import { always, askPlace, kindBadge, madeWords, nameOf, readAll, stateBadge, stateOf, subjectsOf, told, w, weekFields, whyNot } from "./place.js";
import { closeMenu, icon, menuButton, sheet } from "./ui.js";
import { keepMissing, keptFiles } from "./kept-list.js";
import { syncing, withKey } from "./teacher-page.js";

const DAY = 86_400_000, SOON = 7;         // days before the answers are deleted: said clearly from then on
const FIRST = 12;                         // rows of a week shown at first
const AHEAD = 4;                          // so many weeks to come, still empty, stand in one line above the week in use
const AGAIN_MS = 30_000, AT_ONCE = 3;     // how often the number of answers is asked for, and for how many at a time
const VIEW = "pc.workspace.view";         // sessionStorage: what is open, for coming back from another page
const MARKS = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";

/** The page in `root`. to: { survey, pack } (the pages with the examples), tried(kind): before one opens. → { show, draw } */
export function workspaceView(root, { examples, tried }) {
  let d = null, rows = [], wide = null;
  const S = { sub: "all", state: "all", q: "", folds: {}, ...saved() }, more = new Set(), counts = new Map();

  function saved() { try { return JSON.parse(sessionStorage.getItem(VIEW)) || {}; } catch { return {}; } }
  const keep = () => { try { sessionStorage.setItem(VIEW, JSON.stringify({ sub: S.sub, folds: S.folds })); } catch { /* only this page then */ } };

  // ---------------------------------------------------------------- words of a material

  const stepName = s => s.title || plain(t(s.exp === "survey" ? "ws.kind.survey" : `exp.${s.exp}.title`));
  const topicName = id => (d.ws.topics.find(x => x.id === id) || {}).name || "";
  const subjectName = id => (d.lib.subjects.find(x => x.id === id) || {}).name || "";
  const textOf = r => [nameOf(r), plain(w("kind." + r.kind)), plain(w("state." + stateOf(r))), topicName(r.topic), subjectName(r.subject), ...r.steps.map(stepName)].join(" ");
  const dated = ms => { const now = new Date(), x = new Date(ms); return fmtDate(ms, { ...(x.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }), month: "short", day: "numeric" }); };

  // ---------------------------------------------------------------- one material

  const quiet = text => el("span", {}, text);
  function answered(r) {
    const n = counts.has(r.sid) ? counts.get(r.sid) : (findSession(r.sid) || {}).n || null;
    return el("span", { class: "cnt", "data-n": r.sid }, countText(n));
  }
  function countText(n) {
    if (n == null) return el("span", { class: "none" }, w("answeredWait"));
    if (!n) return el("span", { class: "none" }, w("answered0"));
    // The number stands out: the sentence around it is the language's own
    return w("answered", { n: "\u0001" }).split("\u0001").flatMap((s, i) => (i ? [el("b", {}, String(n)), s] : [s]));
  }

  function facts(r) {
    const out = [];
    if (r.state === "live") out.push(answered(r), r.pack ? null : el("span", {}, w("code"), " ", el("span", { class: "code" }, r.sid)));
    if (r.cls) out.push(el("span", { class: "ugc" }, breakJa(r.cls)));
    if (r.questions) out.push(quiet(w("questions", { n: r.questions })));
    if (r.pack) out.push(quiet(w("inPack")));
    if (r.since) out.push(quiet(w("since." + r.since)));
    if (r.dev) out.push(quiet(w("ofDevice", { device: r.dev })));
    if (r.pending) out.push(el("span", { class: "pend" }, w("pending")));
    if (r.state === "draft") out.push(quiet(w(r.plan ? "added" : "edited", { date: dated(r.at) })));
    if (r.state === "past") out.push(quiet(w("handed", { date: dated(r.at) })));
    if (r.state === "live" && left(r) > SOON) out.push(quiet(w("until", { date: dated(r.expires_at) })));
    return out;
  }
  const left = r => Math.floor((r.expires_at - Date.now()) / DAY);

  function item(r) {
    const name = nameOf(r), to = linksOf(r), st = stateOf(r), live = r.state === "live", id = r.sid || r.fid || r.plan || "editor";
    const of = key => plain(w(key, { name }));
    // The same buttons in the same places for every material; only the one that matters now stands out
    const main = live ? ["results", "primary", to.results, `mine-open-${id}`]
      : st === "always" ? ["share", "tint", to.share, `item-share-${id}`]
      : r.state === "past" ? ["again", "soft", to.share, `kept-again-${id}`] : ["hand", "tint", to.share, `item-hand-${id}`];
    return el("div", { class: "item", role: "listitem", "data-key": r.key, "data-state": st, "data-testid": `item-${id}` },
      el("div", { class: "what" },
        el("div", { class: "badges" }, kindBadge(r), stateBadge(r)),
        el("div", { class: "t ugc" }, breakJa(name)),
        r.steps.length ? el("div", { class: "steps ugc" }, r.steps.map((s, i) => el("span", {}, `${MARKS[i] || i + 1}\u00a0${breakJa(stepName(s))}`))) : null,
        el("div", { class: "m" }, facts(r)),
        live && left(r) <= SOON ? el("p", { class: "soon" }, left(r) < 1 ? w("today") : w("soon", { n: left(r), date: dated(r.expires_at) })) : null),
      el("div", { class: "acts" },
        to.edit ? el("a", { class: "btn " + (live ? "a1" : "two"), href: to.edit, "aria-label": of("editOf"), "data-testid": live ? `mine-edit-${r.sid}` : `item-edit-${id}` }, w("edit")) : null,
        live ? el("a", { class: "btn " + (to.edit ? "a2" : "two"), href: to.share, "aria-label": of("shareOf"), "data-testid": `mine-share-${r.sid}` }, w("share")) : null,
        el("a", { class: `btn ${main[1]} a3`, href: main[2], "aria-label": of(main[0] + "Of"), "data-testid": main[3] }, w(main[0])),
        menuButton({ class: "icon-btn a4", "aria-label": of("moreOf"), "data-testid": `item-more-${id}` }, icon("more"), () => [
          { label: w("move"), testid: "item-move", run: () => askPlace(r, name, place => { if (place) opened(place); draw({ arrived: place && r.key }); }) },
          { label: w("copy"), testid: "item-copy", run: () => copied(r, name) },
          r.kind === "exp" ? { label: w("tryStudent"), href: pageUrl(r.exp), testid: "item-try" } : null,
          { line: true },
          live && !r.pack ? { label: w(r.kind === "pack" ? "removePack" : "removeLive"), href: `${to.share}&end=1`, danger: true, testid: "item-end" } : { label: w("remove"), danger: true, testid: "item-remove", run: () => removed(r, name) },
        ])));
  }

  function copied(r, name) {
    let key = "";
    const res = change(x => { const c = copyRow(x, r, plain(w("copyTitle", { name })), { draft: store.get(DRAFT_KEY) }); key = c.key; return c; });
    if (!res.ok) { toast(whyNot({ max: res.code === "full" ? PLANS_MAX : PER_SUBJECT, ...res }), 6000); return; }
    told(w("copied"), res, draw);
    opened(r);
    draw({ arrived: key });
  }
  function removed(r, name) {
    const res = change(x => removeRow(x, r));
    if (!res.ok) { toast(whyNot(res), 6000); return; }
    told(w(r.state === "live" ? "removedStep" : "removed", { name }), res, draw);
    draw();
  }

  // ---------------------------------------------------------------- a week

  const foldKey = (subject, topic) => (topic ? topic.id : "-" + (subject ? subject.id : ""));
  /** Open by itself: a week in use, and 未分類 while there is something to do in it (or nothing else to see). */
  const isOpen = (key, topic, list, alone) => (key in S.folds ? S.folds[key] : list.some(r => bucketOf(r) !== "past") || (!topic && alone));
  function opened(place) { S.folds[place.topic || "-" + (place.subject || "")] = true; keep(); }

  /** What can be made: a survey, a pack, or an experiment chosen in the catalogue. at: the week it goes to ("": none said). */
  function newItems(at, id) {
    const to = at ? `&at=${at}` : "";
    return [
      { icon: "survey", label: w("new.survey"), note: w("new.surveyNote"), href: `survey/edit.html#new${to}`, testid: `${id}-survey` },
      { icon: "pack", label: w("new.pack"), note: w("new.packNote"), href: `share.html#exp=pack${to}`, testid: `${id}-pack` },
      { icon: "exp", label: w("new.exp"), note: w("new.expNote"), href: `#catalog${to}`, testid: `${id}-exp` },
    ];
  }

  function week(subject, { topic, rows: list }, all, alone, filtering) {
    const key = foldKey(subject, topic), open = filtering || isOpen(key, topic, all, alone), name = topic ? topic.name : plain(w("unfiled"));
    const live = all.filter(r => bucketOf(r) === "live").length, n = all.length;
    const body = `week-${key}`, shown = more.has(key) || list.length <= FIRST + 2 ? list : list.slice(0, FIRST);
    const box = el("section", { class: "lec" + (open ? " open" : "") + (topic ? "" : " loose"), "data-topic": key, "data-testid": topic ? `week-${topic.id}` : "week-none" });
    const fold = el("button", { class: "fold", type: "button", "aria-expanded": String(open), "aria-controls": body, "data-testid": `${topic ? `week-${topic.id}` : "week-none"}-fold`, onclick: () => {
      const now = !box.classList.contains("open");
      box.classList.toggle("open", now);
      fold.setAttribute("aria-expanded", String(now));
      S.folds[key] = now;
      keep();
      look();
    } }, icon("chev"), el("b", { class: "ugc" }, breakJa(name)), el("span", { class: "sum" }, !n ? w("week.sumNone") : list.length < n ? w("week.sumShown", { n, k: list.length }) : w(live ? "week.sumLive" : "week.sum", { n, live })));
    box.append(
      el("div", { class: "lec-head" }, el("h3", { class: "lec-h" }, fold),
        topic ? menuButton({ class: "btn pill add-here", "aria-label": plain(w("week.addTo", { name })), "data-testid": `week-${topic.id}-add` }, [el("span", { "aria-hidden": "true" }, "＋"), el("span", { class: "lb" }, w("week.addHere"))], () => newItems(topic.id, "week-new")) : null,
        topic ? menuButton({ class: "icon-btn bare", "aria-label": plain(w("moreOf", { name })), "data-testid": `week-${topic.id}-more` }, icon("more"), () => weekMenu(subject, topic)) : null),
      el("div", { class: "lec-body", id: body }, el("div", {},
        topic ? null : hint(list),
        list.length ? el("div", { role: "list" }, shown.map(item)) : el("p", { class: "none-here" }, w("week.none")),
        shown.length < list.length ? el("button", { class: "btn quiet more-here", type: "button", "data-testid": "week-rest", onclick: () => { more.add(key); draw({ focus: `item-${idOf(list[shown.length])}` }); } }, w("more", { n: list.length - shown.length })) : null)));
    return box;
  }
  const idOf = r => r.sid || r.fid || r.plan || "editor";

  /** Weeks to come, prepared and still empty: a button each, that adds to the week. The week in use stays near the top. */
  function weeksAhead(subject, list) {
    return el("div", { class: "ahead", role: "group", "aria-label": plain(w("week.ahead")), "data-testid": "weeks-ahead" }, el("span", { class: "hint", "aria-hidden": "true" }, w("week.ahead")),
      list.map(({ topic }) => menuButton({ class: "btn pill", "aria-label": plain(w("week.addTo", { name: topic.name })), "data-topic": topic.id, "data-testid": `week-${topic.id}-add` },
        [el("span", { "aria-hidden": "true" }, "＋"), el("span", { class: "ugc" }, breakJa(topic.name))],
        () => [...newItems(topic.id, `week-${topic.id}-new`), { line: true }, ...weekMenu(subject, topic).filter(x => x && ["week-rename", "week-remove"].includes(x.testid))])));
  }

  function weekMenu(subject, topic) {
    const mine = topicsOf(d.ws, subject.id), i = mine.findIndex(x => x.id === topic.id), up = d.ws.order === "old" ? -1 : 1;
    const go = dir => () => { change(x => moveTopic(x.ws, topic.id, dir)); draw({ focus: `week-${topic.id}-more` }); };
    return [
      { label: w("week.rename"), testid: "week-rename", run: () => askName(w("week.rename"), w("week.name"), topic.name, name => change(x => renameTopic(x.ws, topic.id, name))) },
      mine[i + up] ? { label: w("week.up"), testid: "week-up", run: go(up) } : null,
      mine[i - up] ? { label: w("week.down"), testid: "week-down", run: go(-up) } : null,
      { line: true },
      { label: w("week.remove"), danger: true, testid: "week-remove", run: () => {
        const n = rows.filter(r => r.topic === topic.id).length, res = change(x => removeTopic(x.ws, topic.id));
        if (!res.ok) { toast(whyNot(res), 6000); return; }
        told(w(n ? "week.removedKept" : "week.removed", { name: topic.name, n }), res, draw);
        if (n) opened({ subject: subject.id });
        draw();
      } },
    ];
  }

  /** In 未分類: the materials whose title says which week they belong to can be sorted in one go. */
  function hint(list) {
    const found = guesses({ ws: d.ws, lib: d.lib, rows: list });
    if (!found.length) return null;
    const one = found.every(g => g.topic && g.topic.id === (found[0].topic || {}).id) ? found[0] : null;
    return el("div", { class: "hint-band", "data-testid": "sort-hint" },
      el("span", {}, one ? w("sort.one", { n: found.length, week: madeWords().week(one.no) }) : w("sort.many", { n: found.length })),
      el("button", { class: "btn pill", type: "button", "data-testid": "sort-go", onclick: () => {
        const res = change(x => sortIn(x, guesses({ ...x, rows: rowsOf({ ...d, ...x }).filter(r => list.some(y => y.key === r.key)) }), madeWords()));
        if (!res.ok) { toast(whyNot(res), 6000); return; }
        told(w("sort.done", { n: res.value }), res, draw);
        draw();
      } }, one ? w("sort.oneGo", { place: one.topic.name }) : w("sort.manyGo")));
  }

  // ---------------------------------------------------------------- subjects and weeks: adding and renaming

  function askName(title, label, value, set, ph = "") {
    const box = el("input", { type: "text", maxlength: "80", value, placeholder: ph, "data-testid": "name-in" });
    sheet({ title, testid: "name-sheet", fields: [el("label", { class: "field" }, el("span", {}, label), box)], acts: [
      { label: w("cancel") },
      { label: value ? w("rename") : w("week.addGo"), kind: "primary", testid: "name-go", run: () => {
        if (!cleanName(box.value)) { box.focus(); return false; }
        const r = set(box.value);
        if (!r.ok) { toast(whyNot(r), 6000); return false; }
        draw();
        return true;
      } }] });
  }
  const addSubjectHere = () => askName(w("subject.addHead"), w("subject.name"), "", name => {
    let id = "";
    const r = change(x => { const a = addSubject(x.lib, name); id = (a.subject || {}).id; return a.code === "exists" ? { ok: true } : { max: SUBJECTS_MAX, ...a }; });
    if (r.ok) { S.sub = id; keep(); }
    return r;
  }, plain(w("subject.ph")));

  function addWeek() {
    const f = weekFields(d, S.sub === "all" ? "" : S.sub);
    const act = (fn, message) => () => {
      const r = change(fn);
      if (!r.ok) { toast(whyNot({ max: TOPICS_MAX, ...r }), 6000); return false; }
      message(r);
      return true;
    };
    sheet({ title: w("week.addHead"), testid: "week-sheet", fields: [...f.nodes, el("p", { class: "hint" }, w("week.hint"))], acts: [
      { label: w("week.fill"), kind: "quiet", testid: "week-fill", run: act(x => {
        // Made all at once, they read like a syllabus: the first week on top
        const v = f.value(), to = settle(x, { subject: v.subject, newSubject: v.newSubject }, madeWords());
        if (!to.ok) return to;
        const empty = !topicsOf(x.ws, to.subject).length, n = fillTopics(x.ws, to.subject, 15, madeWords().week);
        if (empty && n) x.ws.order = "old";
        return { ok: true, n };
      }, r => { told(r.value.n ? w("week.filled", { n: r.value.n }) : w("week.filledNone"), r, draw); draw(); }) },
      { label: w("cancel") },
      { label: w("week.addGo"), kind: "primary", testid: "week-go", run: act(x => settle(x, f.value(), madeWords()), r => {
        const { subject, topic } = r.value;
        if (S.sub !== "all") S.sub = subject;
        opened({ subject, topic });
        draw({ arrived: topic });
        told(w("week.added", { name: topicName(topic) }), r, draw);
      }) }] });
  }

  function subjectMenu(s) {
    const old = d.ws.order === "old";
    return [
      { label: w("subject.rename"), testid: "subject-rename", run: () => renameHere(s) },
      topicsOf(d.ws, s.id).length > 1 ? { label: w(old ? "subject.order.new" : "subject.order.old"), testid: "subject-order", run: () => { change(x => { x.ws.order = old ? "new" : "old"; }); draw(); } } : null,
      { line: true },
      { label: w("subject.remove"), danger: true, testid: "subject-remove", run: () => {
        const n = rows.filter(r => r.subject === s.id).length, res = change(x => removeSubjectOf(x, s.id));
        if (!res.ok) { toast(whyNot(res), 6000); return; }
        S.sub = "all";
        told(w(n ? "subject.removedKept" : "subject.removed", { name: s.name, n }), res, draw);
        draw();
      } },
    ];
  }
  const renameHere = s => askName(w("subject.rename"), w("subject.name"), s.name, name => change(x => renameSubject(x.lib, s.id, name)), plain(w("subject.ph")));

  // ---------------------------------------------------------------- the page

  const inSub = r => S.sub === "all" || r.subject === S.sub;
  const q = el("input", { type: "search", autocomplete: "off", spellcheck: "false", "data-testid": "ws-q" });
  let typing = 0;
  const typed = () => { clearTimeout(typing); typing = setTimeout(() => { S.q = q.value; pills(); list(); }, 120); };
  q.addEventListener("input", e => { if (!e.isComposing) typed(); });
  q.addEventListener("compositionend", typed);

  const box = { side: el("nav", { class: "ws-side" }), pills: el("div", { class: "ws-pills", role: "group" }), list: el("div", { class: "ws-list", "data-testid": "ws-list" }),
    sync: el("span", { class: "sync-line", hidden: true }), gone: el("div", { class: "band warn", hidden: true, "data-testid": "tc-gone" }) };

  function side() {
    const button = (id, name, n) => el("button", { class: "subj", type: "button", "aria-pressed": String(S.sub === id), "data-testid": `subject-${id || "none"}`, onclick: () => {
      S.sub = id;
      keep();
      draw({ focus: `subject-${id || "none"}` });
      const on = $('[aria-pressed="true"]', box.side);
      if (on) on.scrollIntoView({ block: "nearest", inline: "center" });
    } }, el("span", { class: "ugc" }, breakJa(name)), el("span", { class: "n" }, String(n)));
    const subjects = subjectsOf(d.lib), none = rows.filter(r => !r.subject).length;
    box.side.setAttribute("aria-label", plain(w("subjects")));
    put(box.side, el("h2", {}, w("subjects")), button("all", plain(w("subjects.all")), rows.length), subjects.map(s => button(s.id, s.name, rows.filter(r => r.subject === s.id).length)),
      none && subjects.length ? button("", plain(w("unfiled")), none) : null,
      el("button", { class: "subj add", type: "button", "data-testid": "subject-add", onclick: addSubjectHere }, w("subject.add")));
  }

  function pills() {
    const here = search(rows.filter(inSub), S.q, textOf), n = k => here.filter(r => k === "all" || (!always(r) && bucketOf(r) === k)).length;
    box.pills.setAttribute("aria-label", plain(w("filter.label")));
    put(box.pills, ["all", "live", "draft", "past"].map(k => el("button", { type: "button", "aria-pressed": String(S.state === k), "data-testid": `state-${k}`, onclick: () => { S.state = k; pills(); list(); $(`[data-testid=state-${k}]`, box.pills).focus(); } },
      w("filter." + k), el("span", { class: "n" }, String(n(k))))));
  }

  function list() {
    const mine = rows.filter(inSub), filtering = S.state !== "all" || !!S.q.trim();
    const shown = search(mine, S.q, textOf).filter(r => S.state === "all" || (!always(r) && bucketOf(r) === S.state));
    const groups = arrange({ ws: d.ws, lib: d.lib, rows: shown }), out = [];
    for (const g of groups) {
      if (S.sub !== "all" && (g.subject ? g.subject.id : "") !== S.sub) continue;
      const of = tp => mine.filter(r => (tp ? r.topic === tp.id : !r.topic && r.subject === (g.subject ? g.subject.id : "")));
      const weeks = g.topics.filter(x => !filtering || x.rows.length);
      if (!weeks.length && filtering) continue;
      const head = g.subject ? el("div", { class: "subj-head" }, el("h2", { class: "ugc" }, breakJa(g.subject.name)),
        menuButton({ class: "icon-btn bare", "aria-label": plain(w("moreOf", { name: g.subject.name })), "data-testid": `subject-${g.subject.id}-more` }, icon("more"), () => subjectMenu(g.subject))) : null;
      const alone = g.topics.length === 1 && groups.length === 1;
      // The newest week is on top: the ones before the first with materials are still to come
      const first = filtering || d.ws.order === "old" ? 0 : weeks.findIndex(x => x.rows.length), ahead = first >= AHEAD ? weeks.splice(0, first).reverse() : [];
      out.push(el("section", { class: "subj-part", "data-subject": g.subject ? g.subject.id : "" }, head, named(g.subject),
        ahead.length ? weeksAhead(g.subject, ahead) : null,
        weeks.map(x => week(g.subject, x, of(x.topic), alone, filtering)),
        weeks.length ? null : el("p", { class: "muted" }, w("week.none"))));
    }
    if (!out.length) out.push(el("div", { class: "stack tight" }, el("p", { class: "muted", "data-testid": "ws-none" }, w("noMatch")),
      el("div", { class: "row" }, el("button", { class: "btn", type: "button", onclick: () => { Object.assign(S, { state: "all", q: "" }); q.value = ""; draw(); q.focus(); } }, w("clear")))));
    closeMenu();
    put(box.list, out);
    look();
  }
  /** 科目 1, made by itself: said once, where its name is */
  const named = s => (s && s.name === madeWords().subject && subjectsOf(d.lib).length === 1
    ? el("div", { class: "hint-band name-it" }, el("span", {}, w("subject.hint", { name: s.name })), el("button", { class: "btn pill", type: "button", "data-testid": "subject-name", onclick: () => renameHere(s) }, w("subject.hintGo"))) : null);

  /** Nothing made yet: one sentence and three ways to begin. */
  function start() {
    const card = (kind, main, tryIt) => el("section", { class: "card" }, el("div", { class: "stack tight" }, icon(kind), el("h2", { class: "h-sm" }, w("empty." + kind)), el("p", { class: "muted" }, w(`empty.${kind}Note`))),
      el("div", { class: "row" }, main, tryIt));
    const tried1 = kind => el("a", { class: "btn quiet", href: examples[kind], "data-testid": `start-try-${kind}`, onclick: () => tried(kind) }, w("empty.try"));
    return [
      el("section", { class: "hero" }, el("h1", {}, w("title")), el("p", { class: "lead" }, w("empty.lead"))),
      el("div", { class: "start3", "data-testid": "ws-start" },
        card("survey", el("a", { class: "btn primary", href: "survey/edit.html#new&at=first", "data-testid": "start-survey" }, w("empty.make")), tried1("survey")),
        card("pack", el("a", { class: "btn tint", href: "share.html#exp=pack&at=first", "data-testid": "start-pack" }, w("empty.make")), tried1("pack")),
        card("exp", el("a", { class: "btn tint", href: "#catalog", "data-testid": "start-exp" }, w("empty.pick")), null)),
      box.gone, box.sync,
      el("p", { class: "hint" }, w("empty.keep")),
      el("div", { class: "ws-foot" },
        DEMO ? null : el("p", { class: "hint only", "data-testid": "tc-only" }, w("empty.have"), " ", el("a", { href: "teacher.html#have", "data-testid": "tc-enter" }, w("empty.haveGo"))),
        el("p", { class: "hint" }, w("file.empty")), keptFiles(draw)),
    ];
  }

  function page() {
    wide = el("div", { class: "ws-grid" }, box.side, el("div", { class: "ws-main" },
      el("div", { class: "ws-filter" }, box.pills, el("label", { class: "search" }, el("span", { class: "sr-only" }, w("q")), icon("find"), q)),
      box.list,
      el("div", { class: "ws-foot" },
        DEMO ? null : el("p", { class: "only", "data-testid": "tc-only" }, el("span", {}, w("only")), el("a", { href: "teacher.html", "data-testid": "tc-enter" }, w("onlyGo"))),
        el("p", { class: "hint" }, w("file.note")), keptFiles(draw))));
    q.placeholder = plain(w("qPh"));
    return [
      box.gone,
      el("div", { class: "ws-title" }, el("div", { class: "ws-h" }, el("h1", {}, w("title")), box.sync), el("div", { class: "row" },
        el("button", { class: "btn", type: "button", "data-testid": "week-add", onclick: addWeek }, w("week.add")),
        menuButton({ class: "btn primary", "data-testid": "ws-new" }, [w("new"), icon("chev", "dn")], () => [
          ...newItems(S.sub !== "all" && S.sub ? "s-" + S.sub : subjectsOf(d.lib).length ? "" : "first", "new"), { line: true },
          { label: w("try.survey"), href: examples.survey, quiet: true, testid: "new-try-survey", run: () => tried("survey") },
          { label: w("try.pack"), href: examples.pack, quiet: true, testid: "new-try-pack", run: () => tried("pack") }]))),
      wide,
    ];
  }

  /** Read everything again and draw it. focus: the testid to give the focus to (else it stays where it was); arrived: the
   *  key of a material (or the id of a week) that has just come to its place; hold: what is on the screen stays there. */
  let look1 = "";
  function draw({ focus = "", arrived = "", hold = false } = {}) {
    const first = hold && scrollY > 0 && $$(".item[data-key]", box.list).find(e => e.getBoundingClientRect().bottom > 0), top = first && first.getBoundingClientRect().top;
    const at = focus || (root.contains(document.activeElement) && document.activeElement.dataset.testid) || "";
    d = readAll();
    rows = rowsOf(d);
    if (S.sub !== "all" && !(S.sub ? subjectsOf(d.lib).some(s => s.id === S.sub) : rows.some(r => !r.subject))) S.sub = "all";
    const any = hasAny(d), kind = `${any ? "list" : "start"} ${lang()}`;
    if (kind !== look1) { look1 = kind; put(root, any ? page() : start()); }
    if (any) { side(); pills(); list(); }
    synced();
    if (at && !(document.activeElement && document.activeElement.dataset.testid === at)) {
      const back = $(`[data-testid="${CSS.escape(at)}"]`, root);
      if (back) (back.matches("a, button, input") ? back : $("a, button", back) || back).focus({ preventScroll: !focus });
    }
    if (first) {
      const now = $$(".item[data-key]", box.list).find(e => e.dataset.key === first.dataset.key);
      if (now) scrollBy({ top: now.getBoundingClientRect().top - top, behavior: "instant" });
    }
    if (arrived) arrive(arrived);
  }
  // ---------------------------------------------------------------- the same list on the teacher's other devices (教員コード)

  let hears = false;
  /** Beside the heading: how the sync stands. Above it: that it was ended on another device. */
  function synced() {
    const p = syncing(), show = (sync, gone) => { box.sync.hidden = !sync; box.gone.hidden = !gone; root.classList.toggle("in-sync", !!sync); };
    if (!p) { show(false, false); return; }
    p.then(m => {
      if (!m) return;
      const s = m.state(), g = !s.on && store.get(m.GONE_KEY);
      if (!hears) { hears = true; m.onState(x => { if (x.on === box.sync.hidden) synced(); }); }
      if (s.on) put(box.sync, m.syncSign(), el("a", { href: "teacher.html", "data-testid": "tc-page" }, m.w(store.get(m.UNNOTED_KEY) ? "nameUnnoted" : "name")));
      if (g) put(box.gone, el("p", {}, m.w(g.why === "renewed" ? "gone.renewed" : "gone.deleted")), el("div", { class: "row" },
        g.why === "renewed" ? el("a", { class: "btn", href: "teacher.html#have", "data-testid": "tc-gone-go" }, m.w("gone.enter")) : null,
        el("button", { class: "btn", type: "button", "data-testid": "tc-gone-close", onclick: () => { store.del(m.GONE_KEY); synced(); } }, m.w("close"))));
      show(s.on, !!g);
    });
  }

  function arrive(key) {
    const e = $$("[data-key], [data-topic]", root).find(x => x.dataset.key === key || x.dataset.topic === key);
    if (!e) return;
    e.classList.add("arrived");
    setTimeout(() => e.classList.remove("arrived"), 2400);              // (as long as it lasts in css/workspace.css)
    const b = e.getBoundingClientRect();
    if (b.top < 60 || b.bottom > innerHeight - 20) e.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  // ---------------------------------------------------------------- how many have answered: for what is on screen, a few at a time

  const asked = new Map(), queue = [];                 // sid → when
  let busy = 0;
  const eye = typeof IntersectionObserver === "function" ? new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) ask(e.target.dataset.n); }) : null;
  const inView = e => { const b = e.getBoundingClientRect(); return b.height > 0 && b.bottom > 0 && b.top < innerHeight; };
  function look() {
    for (const e of $$("[data-n]", box.list)) {
      if (eye) { eye.unobserve(e); eye.observe(e); } else ask(e.dataset.n);
    }
  }
  function ask(sid, now = Date.now()) {
    if (now - (asked.get(sid) || 0) < AGAIN_MS - 1000 || document.hidden) return;
    asked.set(sid, now);
    queue.push(sid);
    next();
  }
  function next() {
    while (busy < AT_ONCE && queue.length) { busy++; count(queue.shift()).finally(() => { busy--; next(); }); }
  }
  function counted(sid, n) {
    counts.set(sid, n);
    updateSession(sid, { n });
    for (const e of $$(`[data-n="${sid}"]`, box.list)) put(e, countText(n));
  }
  async function count(sid) {
    const r = rows.find(x => x.sid === sid && x.state === "live"), m = findSession(sid);
    if (!r || !m) return;
    try {
      const res = await withKey(sid, key => api.results(sid, key, NO_ITEMS));
      let n = res.devices;
      // A pack: the step that most students have answered
      for (const s of r.steps) {
        const k = findSession(s.sid);
        if (!k) continue;
        asked.set(s.sid, Date.now());                    // it may have a row of its own: the same answer for both
        const one = (await withKey(s.sid, key => api.results(s.sid, key, NO_ITEMS))).devices;
        n = Math.max(n, one);
        counted(s.sid, one);
      }
      const closed = res.open ? 0 : 1, turned = !!closed !== !!m.closed;
      updateSession(sid, { closed });
      counted(sid, n);
      if (turned) draw();
    } catch (e) {
      // Deleted from another computer: only its copy is left
      if (e.code === "not_found") { forgetSession(sid); draw(); }
      else if (!counts.has(sid)) for (const x of $$(`[data-n="${sid}"]`, box.list)) if (!m.n) x.replaceChildren();
    }
  }
  setInterval(() => { if (!root.hidden && !document.hidden) for (const e of $$("[data-n]", box.list)) if (inView(e)) ask(e.dataset.n); }, AGAIN_MS);

  // ---------------------------------------------------------------- opening the page

  /** at: { topic, subject, key } from the address: what to show first. */
  function show(at = {}) {
    if (at.topic || at.subject) { S.sub = at.subject && at.subject !== "all" ? at.subject : "all"; if (at.topic) S.folds[at.topic] = true; Object.assign(S, { state: "all", q: "" }); q.value = ""; }
    draw({ arrived: at.key || at.topic || "" });
  }
  // Copies of handouts that have none yet (made before copies were kept, or opened from another computer's teacher link)
  let filled = false;
  function fill() {
    if (filled) return;
    filled = true;
    keepMissing().then(n => { if (n && !root.hidden) draw(); }).catch(() => {});
  }
  return { show: at => { show(at); fill(); }, draw, any: () => hasAny(readAll()) };
}

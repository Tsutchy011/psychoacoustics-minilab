// 音の説明と正解をまとめて入れる: what was played in many questions at once, and what was right, for 統計の図 (js/survey/figure-card.js).
// The teacher pastes the notes of the class (「① 1番 水を注ぐ、2番 缶を開ける …」); an AI puts them into their places, that of this
// server or any other one by copy and paste. Notes with the numbers of the questions, and lists in their order (「正答：上 上 下 …」),
// are put there at once, without an AI. All of this is only a proposal: a table shows it for each question, where it can be
// rewritten, and nothing changes before すべて反映. Words that the teacher has written, here or under a figure, are never replaced:
// what the AI says instead is offered under them.
// With `only`, the id of a grid, it is a smaller one: the right answers of its rows (正解を入れる), without the AI. A list that is
// pasted there takes the place of the right answers that were known.
// The requests and the replies: js/survey/stimulus.js. No answer of a student is in any of it, and the notes are not kept.
//   openPlayed(src, { kept, only, stay, applied, closed }) → { update(), close() }
//     src: { form, defs(), right(id), tellAll(list, { make, stay }), hold(), ai } of the page. ai: { ask(memo) → { items, unknown },
//     error(e) → { text, off }, left() (requests of today, or null), lang() (of the notes: that of the students' page) };
//     kept: an object that lives as long as the page, with what has been typed here; applied(): right before 反映 changes
//     the figures; stay: the page does not go to them
// Styles: .sv-tell-* in css/survey-panel.css.

import { t, plain } from "../i18n.js";
import { el, put, copyText } from "../util.js";
import { breakJa } from "../wrap-ja.js";
import { sheet } from "../ui.js";
import { LIMITS, cleanStimulus } from "./form.js";
import { drawnIn, notesNow } from "./figure.js";
import { MEMO_MAX, answerSaid, askText, cleanMemo, isAsk, readReply, targetsOf } from "./stimulus.js";
import { notesSay } from "./analysis.js";
import { w, p, flag } from "./figure-set.js";

const GROWS = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
/** A field as high as its text, also where the browser does not do it by itself. */
const grow = area => { if (GROWS || !area.isConnected) return; area.style.height = "auto"; area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`; };
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const flat = s => plain(s || "").replace(/\s+/g, "");
/** Few short answers stand side by side, others in a menu. (letters: how many have room, with two for the space of each) */
const sideBySide = (x, letters) => !!x.row && x.opts.length < 7 && x.opts.reduce((a, o) => a + [...plain(o.label)].length + 2, 0) <= letters;

export function openPlayed(src, { kept, only = "", stay = false, applied = () => {}, closed = () => {} }) {
  const { form, ai } = src, all = targetsOf(form).filter(x => !only || (x.qid === only && x.row)), at = new Map(all.map(x => [x.id, x])), sections = new Set(all.map(x => x.sec.id)).size > 1;
  const count = list => (only ? list.length : new Set(list.map(x => x.qid)).size);      // questions, to which the rows of a grid belong; of one grid its rows
  // rows: id → { text, answer, byText, byAnswer, fresh, offer }; by…: "" (what holds now) | "draft" (from the numbers) | "ai" |
  // "hand"; byAnswer also "typed" (what the text says that was typed next to it)
  const rows = kept.rows || (kept.rows = new Map()), nodes = new Map();
  if (kept.make == null) kept.make = true;
  let now = new Map(), busy = false, open = true, turn = 0, timer = 0, lenient = null;

  function read() {
    now = notesNow(form, src.defs(), src.right);
    for (const x of all) {
      const r = rows.get(x.id) || { byText: "", byAnswer: "", fresh: [], offer: null };
      if (!r.byText) r.text = now.get(x.id).text;
      if (!r.byAnswer) r.answer = now.get(x.id).right;
      rows.set(x.id, r);
    }
  }
  const back = r => { if (r.byText === "draft") r.byText = ""; if (r.byAnswer === "draft") r.byAnswer = ""; if (r.offer && r.offer.by === "draft") r.offer = null; };

  // ---------------------------------------------------------------- what is to change

  const drawn = x => src.defs().some(d => drawnIn(d, x.id)), alone = x => (x.row ? drawn(x) : src.defs().some(d => d.of.length === 1 && d.of[0] === x.id));
  const newText = x => cleanStimulus(rows.get(x.id).text) !== now.get(x.id).text, newAnswer = x => !same(rows.get(x.id).answer, now.get(x.id).right);
  /** What すべて反映 does: a text goes into the figures of its question, and so does the right answer of a row; that of a question
   *  into the figure of it alone. */
  function changes() {
    const make = x => kept.make && !drawn(x);
    return all.map(x => ({ x, text: newText(x) && (make(x) || drawn(x)), answer: newAnswer(x) && (make(x) || alone(x)) })).filter(c => c.text || c.answer);
  }

  // ---------------------------------------------------------------- proposals

  /** The levels of a condition (大, 中, 大 …), which the notes give for every row of this grid. */
  function isLevel(x) {
    const of = all.filter(y => y.row && y.qid === x.qid).map(y => rows.get(y.id)), words = new Set(of.map(r => flat(r.text))).size;
    return !!x.row && of.every(r => r.text && r.byText === "draft") && words > 1 && words <= of.length / 2;
  }
  /** Put proposals into the rows that have no words of the teacher; → the questions that got one, and those that kept theirs
   *  (offers: with the proposal under them). What an AI says does not replace a right answer that the notes give by the number
   *  or the place in a list, as an AI may count wrong; levels: nor the levels of a condition, which are not even offered. */
  function take(items, by, { offers = true, levels = false } = {}) {
    const got = [], stay = [];
    for (const i of items) {
      const x = at.get(i.id), r = x && rows.get(i.id);
      if (!r || (by === "draft" && r.byText === "ai")) continue;
      const free = (value, how) => ["draft", "ai", "typed"].includes(how) || (!how && (!value || (!!only && offers))), offer = { by, fresh: i.fresh || [] };
      let filled = false;
      if (i.stimulus && !(levels && isLevel(x))) {
        if (free(r.text, r.byText)) { Object.assign(r, { text: i.stimulus, byText: by, fresh: i.fresh || [] }); filled = true; } else if (offers && flat(i.stimulus) !== flat(r.text)) offer.text = i.stimulus;
      }
      const answer = i.answer && i.answer.length ? i.answer : i.stimulus ? answerSaid(x, i.stimulus) : [];
      if (answer.length && x.opts.length && !x.known.length) {
        const noted = by === "ai" && r.byAnswer === "draft" && r.answer.length > 0;
        if (!noted && free(r.answer.length, r.byAnswer)) { Object.assign(r, { answer, byAnswer: by }); filled = true; } else if (offers && !same(answer, r.answer)) offer.answer = answer;
      }
      r.offer = offer.text || offer.answer ? offer : null;
      if (r.offer) stay.push(x); else if (filled) got.push(x);
    }
    return { got, stay, all: items.length };
  }
  /** Notes that have been used already only fill what is still empty. */
  let read1 = null;                                         // the notes that were read last, and whether there was anything in them: { text, some }
  function draft(whole = false) {
    for (const r of rows.values()) back(r);
    read();
    const r = take(notesSay(form, memo.value, only), "draft", { offers: memo.value !== kept.used });
    read1 = { text: memo.value, some: r.got.length + r.stay.length > 0 };
    if (read1.some) tell("draft", r); else if (said === "draft") say("");
    if (whole) unread();
    draw();
  }
  /** Of one grid: a list that says nothing about its rows. Not while it is still being typed. */
  function unread() { if (only && !read1.some && memo.value.trim()) say(w("c.right.none", examples()), { as: "draft" }); }

  // ---------------------------------------------------------------- what is said about it

  let said = "";
  const status = el("p", { class: "sv-tell-say", role: "status", "data-testid": "tell-status" });
  function say(text, { bad = false, as = "" } = {}) {
    said = as;
    put(status, text);
    status.classList.toggle("err-text", bad);
  }
  function tell(as, { got, stay, all: n, unknown = [] }) {
    if (only) {
      const news = got.filter(x => newText(x) || newAnswer(x)), some = new Set(all.flatMap(x => rows.get(x.id).answer)), open = all.filter(x => x.opts.length && !rows.get(x.id).answer.length);
      // 「上がったのは1、2、4番」, and nothing on the others: how to go on, in words that can be read here
      const rest = some.size && open.length ? open[0].opts.filter(o => plain(o.label).trim() && !/[、,，。;；／/|｜]/.test(plain(o.label))).sort((a, b) => some.has(a.id) - some.has(b.id))[0] : null;
      say([news.length ? w("c.right.got", { n: news.length }) : !stay.length ? w("c.right.same") : "", stay.length ? w("c.right.stay", { n: stay.length }) : "",
        rest ? w("c.right.left", { n: open.length, a: plain(rest.label) }) : ""].filter(Boolean).join(plain(t("svf.sp"))), { as });
      return;
    }
    const some = [...rows.values()].some(r => r.byText === "draft");
    say([got.length ? w("c.tell.got." + as, { n: count(got) }) : !stay.length ? w(n ? "c.tell.got.same" : some ? "c.tell.got.left" : "c.tell.got.none") : "", stay.length ? w("c.tell.stay", { n: count(stay) }) : "",
      unknown.length ? w("c.tell.unknown", { list: unknown.slice(0, 5).join(p("dot")) }) : ""].filter(Boolean).join(plain(t("svf.sp"))), { as });
  }

  // ---------------------------------------------------------------- the notes, and the AI of this server

  /** How the right answers of this grid can be written, in its own words: 「1番 上がった、2番 下がった」, 「上がった 下がった 上がった …」. */
  const examples = () => {
    const word = i => plain((all[i].opts[i % all[i].opts.length] || {}).label || ""), few = all.slice(0, 3).filter(x => x.opts.length);
    return { a: few.slice(0, 2).map((x, i) => `${plain(x.row)} ${word(i)}`).join(p("comma")), b: few.map((x, i) => word(i)).join(" ") + (all.length > 3 ? " …" : "") };
  };
  const memo = el("textarea", { id: "tellMemo", class: "sv-tell-memo", rows: only ? "2" : "4", maxlength: String(MEMO_MAX), placeholder: only ? p("c.right.ph", examples()) : p("c.tell.ph"), "data-testid": "tell-memo", oninput: e => {
    const pasted = e.inputType === "insertFromPaste";
    kept.memo = memo.value;
    clearTimeout(timer);
    timer = setTimeout(() => { if (open) draft(pasted); }, 200);
  }, onchange: () => {
    if (!only || !open) return;
    clearTimeout(timer);
    // Nothing is drawn anew without need: the field loses the focus as 反映 is pressed (Safari: no click when the text under the pointer changes)
    if (read1 && read1.text === memo.value) unread(); else draft(true);
  } });
  memo.value = kept.memo || "";
  const askBtn = el("button", { type: "button", class: "btn primary", "data-testid": "tell-ai", onclick: ask });
  const otherBtn = el("button", { type: "button", class: "btn", "data-testid": "tell-other", onclick: other }, w("c.tell.other"));
  const note = el("p", { class: "hint", "data-testid": "tell-note" });

  async function ask() {
    if (busy) return;
    const text = cleanMemo(memo.value), mine = ++turn;
    if (!text) { say(w("c.tell.noMemo"), { bad: true }); memo.focus(); return; }
    clearTimeout(timer);
    draft();
    busy = true;
    say(w("c.tell.busy"));
    draw();
    try {
      const r = await ai.ask(text);
      if (mine !== turn) return;                            // やめる was pressed meanwhile
      const found = take(r.items, "ai", { levels: true });  // what the AI leaves out keeps the proposal from its number
      tell("ai", { ...found, unknown: r.unknown });
      busy = false;
      draw();
      if (open) look(found.got[0] || found.stay[0]);
    } catch (e) {
      if (mine !== turn) return;
      const { text: why, off } = ai.error(e);
      say(why, { bad: !off });
      if (off) kept.other = true;
      busy = false;
      draw();
    }
  }

  // ---------------------------------------------------------------- another AI: copy the request, paste the reply

  const reply = el("textarea", { id: "tellReply", class: "sv-tell-reply", rows: "3", placeholder: p("c.tell.replyPh"), "data-testid": "tell-reply", oninput: paste });
  const request = el("textarea", { class: "sv-tell-reply", rows: "5", readonly: true, "aria-label": p("c.tell.request"), "data-testid": "tell-request" });
  const copied = el("p", { role: "status", "data-testid": "tell-copied" }), again = el("button", { type: "button", class: "btn pill", "data-testid": "tell-again", onclick: other });
  const way = el("section", { class: "sv-tell-way", "data-testid": "tell-way" }, copied, request,
    el("label", { class: "field", for: "tellReply" }, el("span", {}, w("c.tell.reply")), reply),
    el("div", { class: "row" }, again, el("span", { class: "hint" }, w("c.tell.slides"))));
  request.hidden = true;
  /** done: the request has been copied (true), could not be copied (false), or was not asked for (null). */
  function steps(done) {
    put(copied, done == null ? null : el("b", {}, w(done ? "c.tell.copied" : "c.tell.copyNo")), w(done == null ? "c.tell.stepsFirst" : "c.tell.steps"));
    put(again, w(done ? "c.tell.again" : "c.tell.copy"));
    request.hidden = done !== false;
  }
  steps(null);
  const load = () => (lenient ||= import("../../survey/lenient.js"));
  /** The copying starts within the press: some browsers allow it only then. */
  function other() {
    const text = askText(form, memo.value, ai.lang());
    copyText(text).then(ok => {
      if (!open) return;
      steps(ok);
      if (!ok) { request.value = text; request.focus(); request.select(); }
    });
    kept.other = true;
    load().catch(() => {});
    draw();
  }
  async function paste() {
    const text = reply.value.trim();
    if (!text) { say(""); return; }
    if (isAsk(text)) { say(w("c.tell.isAsk"), { bad: true }); return; }
    let r = null;
    try {
      const { extractJson } = await load(), value = extractJson(text);
      r = readReply(form, typeof value === "string" ? JSON.parse(value) : value, { memo: cleanMemo(memo.value) });
    } catch { /* below */ }
    if (reply.value.trim() !== text || !open) return;       // more has been pasted since
    if (!r) { say(w("c.tell.unread"), { bad: true }); return; }
    const found = take(r.items, "ai");
    tell("reply", { ...found, unknown: r.unknown });
    draw();
    look(found.got[0] || found.stay[0]);
  }

  // ---------------------------------------------------------------- the table

  const table = el("div", { class: "sv-tell-table", "data-testid": "tell-table" });
  const every = el("button", { type: "button", class: "btn quiet", "data-testid": "tell-every", onclick: () => { kept.all = !kept.all; draw(); } });
  const nameOf = x => (x.row ? [x.row, ...x.names.map(n => p("c.tell.also", { n }))].join("") : x.title || p("c.of.untitled"));
  const has = x => { const r = rows.get(x.id); return !!(r.text || r.answer.length || r.offer || r.byText || r.byAnswer); };
  /** Of one grid, what was played has its place in the table where there is something in it, or when it is asked for. */
  const texts = () => !only || kept.texts || (kept.texts = all.some(x => rows.get(x.id).text));
  /** The rows of the table: those with something in them, or all; a row of a grid under the line of its question. */
  const listed = () => all.filter(x => only || kept.all || has(x) || (!x.row && all.some(y => y.qid === x.qid && y.row && has(y))));

  function rowOf(x) {
    const r = () => rows.get(x.id), full = [p("q", { n: x.no }), x.row ? `${x.title} ${x.row}` : x.title].join(" ");
    const area = el("textarea", { class: "ugc", rows: "1", maxlength: String(LIMITS.stimulus), placeholder: !x.row && all.some(y => y.qid === x.qid && y.row) ? p("c.tell.whole") : "", "aria-label": p("c.tell.whatOf", { q: full }), "data-testid": "tell-text-" + x.id, oninput: () => {
      const o = r();
      Object.assign(o, { text: area.value, byText: "hand", fresh: [] });
      // 「大・上がる」 says what was right, too, as long as nobody has said it otherwise
      if (x.row && ["", "typed"].includes(o.byAnswer) && !now.get(x.id).right.length) { const answer = answerSaid(x, area.value); Object.assign(o, { answer, byAnswer: answer.length ? "typed" : "" }); }
      grow(area);
      refresh();
    } });
    const choose = answer => { Object.assign(r(), { answer, byAnswer: "hand" }); refresh(); }, label = p("c.tell.rightOf", { q: full }), press = o => el("button", { type: "button", "data-id": o.id, onclick: () => choose(r().answer.includes(o.id) ? r().answer.filter(y => y !== o.id) : x.many ? [...r().answer, o.id] : [o.id]) }, el("span", { class: "ugc", text: breakJa(plain(o.label) || "—") }));
    let right = null, marks = [];
    if (x.known.length) right = el("span", { class: "sv-tell-known ugc", text: breakJa(x.opts.filter(o => x.known.includes(o.id)).map(o => plain(o.label)).join(p("dot"))) });
    else if (x.many || sideBySide(x, only ? 22 : 14)) {
      marks = x.opts.map(press);
      right = el("div", { class: x.many ? "sv-fig-chips" : "seg sv-an-seg", role: "group", "aria-label": label, "data-testid": "tell-right-" + x.id }, marks);
    } else if (x.opts.length) {
      right = el("select", { "aria-label": label, "data-testid": "tell-right-" + x.id, onchange: () => choose(right.value ? [right.value] : []) }, el("option", { value: "" }, p("c.tell.noRight")), x.opts.map(o => el("option", { value: o.id }, plain(o.label) || "—")));
    }
    const more = el("div", { class: "sv-tell-more" }), cell = el("div", { class: "sv-tell-right" }, right);
    const node = el("div", { class: "sv-tell-row" + (x.row && !only ? " in" : "") + (x.many ? " many" : ""), "data-testid": "tell-row-" + x.id },
      el("div", { class: "sv-tell-q" }, x.row ? null : el("b", {}, p("q", { n: x.no })), el("span", { class: "ugc", text: breakJa(nameOf(x)) })), only ? [cell, area] : [area, cell], more);
    let was = "";
    function show() {
      const o = r();
      node.classList.toggle("off", (newText(x) || newAnswer(x)) && !kept.make && !drawn(x));
      area.hidden = !texts();
      if (document.activeElement !== area && area.value !== o.text) { area.value = o.text; grow(area); }
      if (marks.length) for (const b of marks) b.setAttribute("aria-pressed", String(o.answer.includes(b.dataset.id)));
      else if (right && right.nodeName === "SELECT") right.value = o.answer[0] || "";
      const lines = [o.fresh.length && o.byText === "ai" ? "fresh:" + o.fresh.join() : "", o.offer ? `offer:${o.offer.text || ""}:${(o.offer.answer || []).join()}` : "", newAnswer(x) && o.answer.length && drawn(x) && !alone(x) ? "lost" : ""].filter(Boolean);
      if (lines.join() === was) return;
      was = lines.join();
      put(more, lines.map(l => (l === "lost" ? el("p", {}, w("c.tell.lost")) : l.startsWith("fresh:") ? el("p", { class: "sv-tell-fresh" }, w("c.tell.fresh", { words: o.fresh.join(p("dot")) })) : offerOf(x, o.offer))));
    }
    return { node, show, grow: () => grow(area) };
  }
  /** What the AI says about a question that has words of the teacher already. */
  function offerOf(x, o) {
    const right = (o.answer || []).map(id => plain((x.opts.find(y => y.id === id) || {}).label || "")).filter(Boolean).join(p("dot"));
    return el("p", { class: "sv-tell-offer" }, el("span", { class: "ugc", text: breakJa([o.text ? p("c.tell.offer", { text: o.text }) : "", right ? p("c.tell.offerRight", { a: right }) : ""].filter(Boolean).join(p("gap"))) }),
      el("button", { type: "button", class: "btn pill", "aria-label": p("c.tell.useOf", { q: `${p("q", { n: x.no })} ${nameOf(x)}` }), "data-testid": "tell-use-" + x.id, onclick: () => {
        const r = rows.get(x.id);
        if (o.text) Object.assign(r, { text: o.text, byText: "ai", fresh: o.fresh });
        if (o.answer) Object.assign(r, { answer: o.answer, byAnswer: "ai" });
        r.offer = null;
        const { node } = nodes.get(x.id), area = node.querySelector("textarea");
        if (o.text) kept.texts = true;
        area.value = r.text;
        refresh();
        (area.hidden ? node.querySelector(".sv-tell-right button, .sv-tell-right select") : area).focus({ preventScroll: true });
      } }, w("c.tell.use")));
  }
  const heads = () => (only ? [w("c.right.row"), w("c.right.is"), texts() ? w("c.right.what") : ""] : [w("c.tell.q"), w("c.tell.what"), all.some(x => x.opts.length) ? w("c.tell.right") : ""]);
  function drawTable() {
    const some = listed(), kids = [];
    let sec = null, head = null;
    for (const x of some) {
      if (!x.row && (x.sec.id !== sec || x.head !== head)) {
        const words = [sections && x.sec.id !== sec ? x.sec.title : "", x.head !== head ? x.head : ""].filter(Boolean);
        sec = x.sec.id;
        head = x.head;
        if (words.length) kids.push(el("p", { class: "sv-tell-head ugc", text: breakJa(words.join(p("gap"))) }));
      }
      if (!nodes.has(x.id)) nodes.set(x.id, rowOf(x));
      kids.push(nodes.get(x.id).node);
    }
    const key = some.map(x => x.id).join() + (texts() ? "" : "-");
    if (table.dataset.of !== key || !table.childNodes.length) {
      table.dataset.of = key;
      put(table, some.length ? el("div", { class: "sv-tell-top", "aria-hidden": "true" }, heads().map(s => el("span", {}, s))) : null, kids);
    }
    table.hidden = !some.length;
    for (const x of some) nodes.get(x.id).show();
    textsBtn.hidden = texts();
    if (only) return;
    const rest = all.filter(x => !x.row).length - some.filter(x => !x.row).length;
    every.hidden = !rest && !kept.all;
    put(every, kept.all ? w("c.tell.less") : some.length ? w("c.tell.rest", { n: rest }) : w("c.tell.byHand"));
  }
  const textsBtn = el("button", { type: "button", class: "btn quiet", "data-testid": "tell-texts", onclick: () => {
    kept.texts = true;
    draw();
    for (const x of nodes.values()) x.grow();
    const first = table.querySelector("textarea");
    if (first) first.focus({ preventScroll: true });
  } }, w("c.right.texts"));
  if (only) {
    table.classList.add("rights");
    const long = Math.max(...all.map(x => (sideBySide(x, 22) ? x.opts.reduce((a, o) => a + [...plain(o.label)].length * 0.9 + 1.6, 0.6) : 13)));       // in rem: every row with the same, so that they stand in columns
    table.style.setProperty("--right", `${long.toFixed(1)}rem`);
    table.style.setProperty("--name", `${Math.min(14, Math.max(4, ...all.map(x => [...nameOf(x)].length + 1.5)))}rem`);
  }
  /** The first of the rows that were filled comes into sight. */
  function look(x) { if (x && nodes.has(x.id)) nodes.get(x.id).node.scrollIntoView({ block: "center", behavior: "auto" }); }

  // ---------------------------------------------------------------- the end

  const makeBox = flag("tell-make", kept.make, on => { kept.make = on; refresh(); }, w("c.tell.make"));
  const go = el("button", { type: "submit", class: "btn primary", "data-testid": "tell-apply" });
  function refresh() {
    for (const x of nodes.values()) if (x.node.isConnected) x.show();
    const list = changes(), n = count(list.map(c => c.x));
    makeBox.hidden = !!only || !all.some(x => (newText(x) || newAnswer(x)) && !drawn(x));
    const name = only ? w(n ? "c.right.apply" : "c.right.apply0", { n }) : n ? w("c.tell.apply", { n }) : w("c.tell.apply0");
    if (go.textContent !== el("span", {}, name).textContent) put(go, name);
    go.disabled = !n || busy;
  }
  function draw() {
    if (only) { drawTable(); refresh(); return; }
    const left = ai.left();
    askBtn.disabled = busy;
    put(askBtn, w(busy ? "c.tell.busyShort" : "c.tell.ai"));
    put(note, [w("c.tell.note"), left == null ? "" : t("svp.ai.left", { n: left })].filter(Boolean).join(plain(t("svf.sp"))));
    way.hidden = !kept.other;
    drawTable();
    refresh();
  }
  function apply() {
    const list = changes().map(({ x, text, answer }) => ({ id: x.id, ...(text ? { stimulus: cleanStimulus(rows.get(x.id).text) } : {}), ...(answer ? { answer: rows.get(x.id).answer } : {}) }));
    if (!list.length || busy) return;
    rows.clear();
    if (only) kept.memo = ""; else kept.used = memo.value;     // the table of one grid shows what holds now; a list is pasted once
    applied();
    src.tellAll(list, { make: kept.make, stay });
    dlg.close();
  }

  read();
  if (memo.value) draft(); else draw();
  const dlg = sheet({
    title: only ? w("c.right.head", { q: p("q", { n: all[0].no }) }) : w("c.tell.head"), lead: w(only ? "c.right.lead" : "c.played.note"), testid: "tell-dialog", cls: "wide sv-tell", submit: apply,
    fields: [
      el("div", { class: "sv-tell-in" }, el("label", { class: "field", for: "tellMemo" }, el("span", {}, w(only ? "c.right.memo" : "c.tell.memo")), memo), only ? null : [el("div", { class: "row" }, askBtn, otherBtn), note, way], status),
      table, el("div", { class: "row" }, only ? textsBtn : every),
      el("div", { class: "row between sv-style-acts" }, makeBox, el("span", { class: "row end" }, el("button", { type: "button", class: "btn", "data-testid": "tell-cancel", onclick: () => { turn++; rows.clear(); dlg.close(); } }, w("c.style.cancel")), go)),
    ],
  });
  for (const x of nodes.values()) x.grow();
  dlg.node.addEventListener("pointerdown", () => src.hold());
  dlg.node.addEventListener("close", () => { open = false; clearTimeout(timer); closed(); });
  return { update: () => { read(); draw(); }, close: dlg.close };
}

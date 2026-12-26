// 音の説明をまとめて入れる: what was played in many questions at once, for 統計の図 (js/survey/figure-card.js). The teacher pastes
// the notes of the class (「① 1番 水を注ぐ、2番 缶を開ける …」); an AI puts them into their places, that of this server or any other
// one by copy and paste. Notes with the numbers of the questions are put there at once, without an AI. All of this is only a
// proposal: a table shows it for each question, where it can be rewritten, and nothing changes before すべて反映. Words that the
// teacher has written, here or under a figure, are never replaced: what the AI says instead is offered under them.
// The requests and the replies: js/survey/stimulus.js. No answer of a student is in any of it, and the notes are not kept.
//   openPlayed(src, { kept, closed }) → { update(), close() }
//     src: { form, defs(), tellAll(list, { make }), hold(), ai } of the page. ai: { ask(memo) → { items, unknown }, error(e) →
//     { text, off }, left() (requests of today, or null), lang() (of the notes: that of the students' page) };
//     kept: an object that lives as long as the page, with what has been typed here
// Styles: .sv-tell-* in css/survey-panel.css.

import { t, plain } from "../i18n.js";
import { el, put, copyText } from "../util.js";
import { breakJa } from "../wrap-ja.js";
import { sheet } from "../ui.js";
import { LIMITS, cleanStimulus } from "./form.js";
import { drawnIn, notesNow } from "./figure.js";
import { MEMO_MAX, askText, cleanMemo, draftFrom, isAsk, readReply, targetsOf } from "./stimulus.js";
import { w, p, flag } from "./figure-set.js";

const GROWS = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
/** A field as high as its text, also where the browser does not do it by itself. */
const grow = area => { if (GROWS || !area.isConnected) return; area.style.height = "auto"; area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`; };
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const flat = s => plain(s || "").replace(/\s+/g, "");
const count = list => new Set(list.map(x => x.qid)).size;            // questions; the rows of a grid belong to one

export function openPlayed(src, { kept, closed = () => {} }) {
  const { form, ai } = src, all = targetsOf(form), at = new Map(all.map(x => [x.id, x])), sections = new Set(all.map(x => x.sec.id)).size > 1;
  // rows: id → { text, answer, byText, byAnswer, fresh, offer }; by…: "" (what holds now) | "draft" (from the numbers) | "ai" | "hand"
  const rows = kept.rows || (kept.rows = new Map()), nodes = new Map();
  if (kept.make == null) kept.make = true;
  let now = new Map(), busy = false, open = true, turn = 0, timer = 0, lenient = null;

  function read() {
    now = notesNow(form, src.defs());
    for (const x of all) {
      const r = rows.get(x.id) || { byText: "", byAnswer: "", fresh: [], offer: null };
      if (!r.byText) r.text = now.get(x.id).text;
      if (!r.byAnswer) r.answer = now.get(x.id).right;
      rows.set(x.id, r);
    }
  }
  const back = r => { if (r.byText === "draft") r.byText = ""; if (r.byAnswer === "draft") r.byAnswer = ""; if (r.offer && r.offer.by === "draft") r.offer = null; };

  // ---------------------------------------------------------------- what is to change

  const drawn = x => src.defs().some(d => drawnIn(d, x.id)), alone = x => src.defs().some(d => d.of.length === 1 && d.of[0] === x.id);
  const newText = x => cleanStimulus(rows.get(x.id).text) !== now.get(x.id).text, newAnswer = x => !same(rows.get(x.id).answer, now.get(x.id).right);
  /** What すべて反映 does: a text goes into the figures of its question, a right answer into the one of this question alone. */
  function changes() {
    const make = x => kept.make && !drawn(x);
    return all.map(x => ({ x, text: newText(x) && (make(x) || drawn(x)), answer: newAnswer(x) && (make(x) || alone(x)) })).filter(c => c.text || c.answer);
  }

  // ---------------------------------------------------------------- proposals

  /** Put proposals into the rows that have no words of the teacher; → the questions that got one, and those that kept theirs
   *  (offers: with the proposal under them). */
  function take(items, by, offers = true) {
    const got = [], stay = [];
    for (const i of items) {
      const x = at.get(i.id), r = x && rows.get(i.id);
      if (!r || (by === "draft" && r.byText === "ai")) continue;
      const free = (value, how) => how === "draft" || how === "ai" || (!how && !value), offer = { by, fresh: i.fresh || [] };
      let filled = false;
      if (i.stimulus) {
        if (free(r.text, r.byText)) { Object.assign(r, { text: i.stimulus, byText: by, fresh: i.fresh || [] }); filled = true; } else if (offers && flat(i.stimulus) !== flat(r.text)) offer.text = i.stimulus;
      }
      if (i.answer && i.answer.length && x.opts.length) {
        if (free(r.answer.length, r.byAnswer)) { Object.assign(r, { answer: i.answer, byAnswer: by }); filled = true; } else if (offers && !same(i.answer, r.answer)) offer.answer = i.answer;
      }
      r.offer = offer.text || offer.answer ? offer : null;
      if (r.offer) stay.push(x); else if (filled) got.push(x);
    }
    return { got, stay, all: items.length };
  }
  /** What the numbers in the notes say. Notes that have been used already only fill what is still empty. */
  function draft() {
    for (const r of rows.values()) back(r);
    read();
    const r = take(draftFrom(form, memo.value), "draft", memo.value !== kept.used);
    if (r.got.length + r.stay.length) tell("draft", r); else if (said === "draft") say("");
    draw();
  }

  // ---------------------------------------------------------------- what is said about it

  let said = "";
  const status = el("p", { class: "sv-tell-say", role: "status", "data-testid": "tell-status" });
  function say(text, { bad = false, as = "" } = {}) {
    said = as;
    put(status, text);
    status.classList.toggle("err-text", bad);
  }
  function tell(as, { got, stay, all: n, unknown = [] }) {
    const some = [...rows.values()].some(r => r.byText === "draft");
    say([got.length ? w("c.tell.got." + as, { n: count(got) }) : !stay.length ? w(n ? "c.tell.got.same" : some ? "c.tell.got.left" : "c.tell.got.none") : "", stay.length ? w("c.tell.stay", { n: count(stay) }) : "",
      unknown.length ? w("c.tell.unknown", { list: unknown.slice(0, 5).join(p("dot")) }) : ""].filter(Boolean).join(plain(t("svf.sp"))), { as });
  }

  // ---------------------------------------------------------------- the notes, and the AI of this server

  const memo = el("textarea", { id: "tellMemo", class: "sv-tell-memo", rows: "4", maxlength: String(MEMO_MAX), placeholder: p("c.tell.ph"), "data-testid": "tell-memo", oninput: () => {
    kept.memo = memo.value;
    clearTimeout(timer);
    timer = setTimeout(() => { if (open) draft(); }, 200);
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
      const found = take(r.items, "ai");                    // what the AI leaves out keeps the proposal from its number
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
  /** The rows of the table: those with something in them, or all; a row of a grid under the line of its question. */
  const listed = () => all.filter(x => kept.all || has(x) || (!x.row && all.some(y => y.qid === x.qid && y.row && has(y))));

  function rowOf(x) {
    const r = () => rows.get(x.id), full = [p("q", { n: x.no }), x.row ? `${x.title} ${x.row}` : x.title].join(" ");
    const area = el("textarea", { class: "ugc", rows: "1", maxlength: String(LIMITS.stimulus), placeholder: !x.row && all.some(y => y.qid === x.qid && y.row) ? p("c.tell.whole") : "", "aria-label": p("c.tell.whatOf", { q: full }), "data-testid": "tell-text-" + x.id, oninput: () => { Object.assign(r(), { text: area.value, byText: "hand", fresh: [] }); grow(area); refresh(); } });
    const choose = answer => { Object.assign(r(), { answer, byAnswer: "hand" }); refresh(); }, label = p("c.tell.rightOf", { q: full });
    let right = null, marks = [];
    if (x.known.length) right = el("span", { class: "sv-tell-known ugc", text: breakJa(x.opts.filter(o => x.known.includes(o.id)).map(o => plain(o.label)).join(p("dot"))) });
    else if (x.many) {
      marks = x.opts.map(o => el("button", { type: "button", "data-id": o.id, onclick: () => choose(r().answer.includes(o.id) ? r().answer.filter(y => y !== o.id) : [...r().answer, o.id]) }, el("span", { class: "ugc", text: breakJa(plain(o.label)) })));
      right = el("div", { class: "sv-fig-chips", role: "group", "aria-label": label, "data-testid": "tell-right-" + x.id }, marks);
    } else if (x.opts.length) {
      right = el("select", { "aria-label": label, "data-testid": "tell-right-" + x.id, onchange: () => choose(right.value ? [right.value] : []) }, el("option", { value: "" }, p("c.tell.noRight")), x.opts.map(o => el("option", { value: o.id }, plain(o.label) || "—")));
    }
    const more = el("div", { class: "sv-tell-more" });
    const node = el("div", { class: "sv-tell-row" + (x.row ? " in" : "") + (x.many ? " many" : ""), "data-testid": "tell-row-" + x.id },
      el("div", { class: "sv-tell-q" }, x.row ? null : el("b", {}, p("q", { n: x.no })), el("span", { class: "ugc", text: breakJa(nameOf(x)) })), area, el("div", { class: "sv-tell-right" }, right), more);
    let was = "";
    function show() {
      const o = r();
      node.classList.toggle("off", (newText(x) || newAnswer(x)) && !kept.make && !drawn(x));
      if (document.activeElement !== area && area.value !== o.text) { area.value = o.text; grow(area); }
      if (x.many) for (const b of marks) b.setAttribute("aria-pressed", String(o.answer.includes(b.dataset.id)));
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
        nodes.get(x.id).node.querySelector("textarea").focus({ preventScroll: true });
        nodes.get(x.id).node.querySelector("textarea").value = r.text;
        refresh();
      } }, w("c.tell.use")));
  }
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
    const key = some.map(x => x.id).join();
    if (table.dataset.of !== key || !table.childNodes.length) {
      table.dataset.of = key;
      put(table, some.length ? el("div", { class: "sv-tell-top", "aria-hidden": "true" }, el("span", {}, w("c.tell.q")), el("span", {}, w("c.tell.what")), el("span", {}, all.some(x => x.opts.length) ? w("c.tell.right") : "")) : null, kids);
    }
    table.hidden = !some.length;
    for (const x of some) nodes.get(x.id).show();
    const rest = all.filter(x => !x.row).length - some.filter(x => !x.row).length;
    every.hidden = !rest && !kept.all;
    put(every, kept.all ? w("c.tell.less") : some.length ? w("c.tell.rest", { n: rest }) : w("c.tell.byHand"));
  }
  /** The first of the rows that were filled comes into sight. */
  function look(x) { if (x && nodes.has(x.id)) nodes.get(x.id).node.scrollIntoView({ block: "center", behavior: "auto" }); }

  // ---------------------------------------------------------------- the end

  const makeBox = flag("tell-make", kept.make, on => { kept.make = on; refresh(); }, w("c.tell.make"));
  const go = el("button", { type: "submit", class: "btn primary", "data-testid": "tell-apply" });
  function refresh() {
    for (const x of nodes.values()) if (x.node.isConnected) x.show();
    const list = changes(), n = count(list.map(c => c.x));
    makeBox.hidden = !all.some(x => (newText(x) || newAnswer(x)) && !drawn(x));
    put(go, n ? w("c.tell.apply", { n }) : w("c.tell.apply0"));
    go.disabled = !n || busy;
  }
  function draw() {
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
    kept.used = memo.value;
    src.tellAll(list, { make: kept.make });
    dlg.close();
  }

  read();
  if (memo.value) draft(); else draw();
  const dlg = sheet({
    title: w("c.tell.head"), lead: w("c.played.note"), testid: "tell-dialog", cls: "wide sv-tell", submit: apply,
    fields: [
      el("div", { class: "sv-tell-in" }, el("label", { class: "field", for: "tellMemo" }, el("span", {}, w("c.tell.memo")), memo), el("div", { class: "row" }, askBtn, otherBtn), note, way, status),
      table, el("div", { class: "row" }, every),
      el("div", { class: "row between sv-style-acts" }, makeBox, el("span", { class: "row end" }, el("button", { type: "button", class: "btn", "data-testid": "tell-cancel", onclick: () => { turn++; rows.clear(); dlg.close(); } }, w("c.style.cancel")), go)),
    ],
  });
  for (const x of nodes.values()) x.grow();
  dlg.node.addEventListener("pointerdown", () => src.hold());
  dlg.node.addEventListener("close", () => { open = false; clearTimeout(timer); closed(); });
  return { update: () => { read(); draw(); }, close: dlg.close };
}

// 授業パック for students: the stepper under the header, the "next" button after sending, and what this device
// keeps about the pack's steps. lesson.html (js/lesson.js) uses it, and so do the survey page (survey/answer.js) and
// every experiment page (js/exp-client.js) when they are opened with ?p=<pack> (and ?s=<step>): those load this
// module only then.
//
// Kept in this browser:
//   pc.pack.<pack>    { at, pack, expires_at }: the pack as last received (a reload on a poor connection still works)
//   pc.lesson.<pack>  { v: 1, done: { <step code>: { at, text } } }: the steps sent from this device, with the text for
//                     the reaction paper (a survey's answers in short, an experiment's result string)
// The pages' own records of what was sent (pc.sent.<code>, pc.survey.sent.<code>) count as done too.
//
// Where the teacher holds the class back (the pack's waits, js/lesson-pack.js holdAt), a step cannot be opened yet:
// its page sends students to the waiting page of lesson.html, and watchPack asks until the teacher opens it.

import { t, plain, lang } from "./i18n.js";
import { el, store } from "./util.js";
import { api, DEMO, SID_RE } from "./api.js";
import { pageUrl } from "./experiments.js";
import { breakJa } from "./wrap-ja.js";
import { SITE_ROOT } from "../config.js";
import { PACK, packConfig, stepKind, surveySummary, holdAt } from "./lesson-pack.js";
import { SAMPLE, samplePack, sampleSurvey, sampleValue, sampleDone, sampleRecord, recordSample, resetSample } from "./lesson-sample.js";

const PACK_KEY = "pc.pack.";
const DONE_KEY = "pc.lesson.";
const FRESH_MS = 120_000;            // a pack read less than 2 minutes ago is not asked for again
const MARKS = "①②③④⑤⑥⑦⑧⑨⑩";
export const markOf = i => MARKS[i] || `(${i + 1})`;

/**
 * The pack with this code: { pack, expires_at, stale? } or { problem }: "bad" (not a code), "gone" (no such pack, or
 * it has ended), "offline" (no answer and nothing kept), "notPack" (a class code of a survey or experiment: info).
 */
export async function fetchPack(p, { fresh = false } = {}) {
  if (!SID_RE.test(p)) return { problem: "bad" };
  const c = store.get(PACK_KEY + p, null);
  const kept = c && c.pack && Number.isFinite(c.at) && (!c.expires_at || c.expires_at > Date.now()) ? c : null;
  if (!fresh && kept && Date.now() - kept.at < FRESH_MS) return { pack: packConfig(kept.pack), expires_at: kept.expires_at };
  try {
    const s = await api.get(p);
    if (s.exp !== PACK) return { problem: "notPack", info: s };
    const pack = packConfig(s.config);
    store.set(PACK_KEY + p, { at: Date.now(), pack, expires_at: s.expires_at });
    return { pack, expires_at: s.expires_at };
  } catch (e) {
    if (e.code === "not_found") { store.del(PACK_KEY + p); return { problem: "gone" }; }
    if (kept) return { pack: packConfig(kept.pack), expires_at: kept.expires_at, stale: true };
    return { problem: "offline" };
  }
}

// ---------------------------------------------------------------- addresses

const withCodes = (u, codes) => {
  if (DEMO) u.hash = new URLSearchParams(codes).toString();      // the trial viewer keeps only the hash
  else for (const [k, v] of Object.entries(codes)) u.searchParams.set(k, v);
  return u.href;
};

/** lesson.html for this pack; end: the summary and the reaction paper; to: on to step i as soon as it is open (the
 *  waiting page until then). */
export function lessonUrl(p, { end = false, to = null } = {}) {
  const v = end ? { v: "end" } : Number.isInteger(to) ? { v: String(to + 1) } : {};
  return withCodes(new URL("lesson.html", SITE_ROOT), { ...(p === SAMPLE ? { preview: "1" } : { p }), ...v });
}

/** The page of step i, inside the pack. */
export function stepUrl(p, pack, i) {
  const s = pack.steps[i];
  if (!s) return lessonUrl(p, { end: true });
  const base = stepKind(s) === "survey" ? new URL("survey/" + (DEMO ? "index.html" : ""), SITE_ROOT) : new URL(pageUrl(s.exp));
  return withCodes(base, p === SAMPLE ? { preview: "1", p } : { s: s.sid, p });
}

/** A step's name: as the teacher wrote it, else the experiment's name, else "ステップ 2". */
export function stepName(pack, i) {
  const s = pack.steps[i];
  if (!s) return "";
  if (s.title) return s.title;
  if (stepKind(s) === "exp" && s.exp) return plain(t(`exp.${s.exp}.title`));
  return plain(t("lesson.untitled", { n: i + 1 }));
}

/** The name of the last stop: the reaction paper, or (without one) the summary. */
export const endName = pack => plain(t(pack.riape && pack.riape.mode !== "none" ? "lesson.end.riape" : "lesson.end.plain"));

// ---------------------------------------------------------------- what was sent from this device

/** { <step code>: { at, text, value?, key? } } for the steps sent from this device. text null: a survey sent outside
 *  the pack, whose summary needs its questions (js/lesson.js reads them). */
export function doneOf(p, pack) {
  if (p === SAMPLE) return sampleDone(pack);
  const rec = store.get(DONE_KEY + p, null);
  const mine = rec && rec.done && typeof rec.done === "object" ? rec.done : {};
  const out = {};
  for (const s of pack.steps) {
    const d = mine[s.sid];
    if (d && Number.isFinite(d.at) && typeof d.text === "string") { out[s.sid] = { at: d.at, text: d.text }; continue; }
    const survey = stepKind(s) === "survey";
    const x = store.get((survey ? "pc.survey.sent." : "pc.sent.") + s.sid, null);
    if (x && typeof x.value === "string" && Number.isFinite(x.at)) out[s.sid] = { at: x.at, text: survey ? null : x.value, value: x.value, key: x.key || null };
  }
  return out;
}

export function markDone(p, sid, text, at = Date.now()) {
  const rec = store.get(DONE_KEY + p, null);
  const done = rec && rec.done && typeof rec.done === "object" ? rec.done : {};
  done[sid] = { at, text: String(text == null ? "" : text) };
  store.set(DONE_KEY + p, { v: 1, done });
}

// ---------------------------------------------------------------- waiting for the teacher

const MIN = 60_000;
/** How long until the pack is asked for again: often at first, then less often (a class shares one connection). */
const gapOf = waited => (waited < 3 * MIN ? 6_000 : waited < 10 * MIN ? 12_000 : 20_000) * (0.85 + 0.3 * Math.random());

/**
 * Read the pack again and again while held() says that this page waits for the teacher: only while the page is on
 * the screen, and at once when the student comes back to it. got(r) receives each answer (as fetchPack gives it).
 * → { ask } to ask now.
 */
export function watchPack(p, held, got) {
  let timer = 0, from = Date.now(), busy = false;
  const plan = () => {
    clearTimeout(timer);
    if (!document.hidden && held()) timer = setTimeout(ask, gapOf(Date.now() - from));
  };
  const ask = async () => {
    clearTimeout(timer);
    if (busy) return;
    busy = true;
    try { got(await fetchPack(p, { fresh: true })); } finally { busy = false; }
    plan();
  };
  const back = () => {
    if (document.hidden || !held()) return;
    from = Date.now();
    ask();
  };
  document.addEventListener("visibilitychange", back);
  addEventListener("online", back);
  addEventListener("pageshow", e => { if (e.persisted) back(); });
  plan();
  return { ask, plan };
}

// ---------------------------------------------------------------- the stepper

/** A teacher's name for something, inside a sentence of the page: no line break inside a word. */
export const jaText = s => (lang() === "ja" ? breakJa(s) : s);

/**
 * The stepper under the header. here: the index of this step, "end" (the summary), or null (the overview).
 * On a phone it is one line (this step, and a button that opens the list of steps).
 */
export function barNode(p, pack, here) {
  const steps = pack.steps, n = steps.length + 1;
  const done = doneOf(p, pack);
  const doneCount = steps.filter(s => done[s.sid]).length;
  const pos = here === "end" ? n : Number.isInteger(here) && here >= 0 ? here + 1 : 0;
  const nameOf = i => (i < steps.length ? stepName(pack, i) : endName(pack));

  const chip = i => {
    const isEnd = i === steps.length, sid = isEnd ? "" : steps[i].sid;
    const isDone = !isEnd && !!done[sid];
    const isHere = isEnd ? here === "end" : here === i;
    const isHeld = !isHere && !isDone && !!holdAt(pack, i);          // not open yet: no link
    const state = [isHere ? "here" : "", isDone ? "done" : "", isHeld ? "held" : isHere || isDone ? "" : "todo"].filter(Boolean).join(" ");
    const href = isHeld ? null : isEnd ? lessonUrl(p, { end: true }) : stepUrl(p, pack, i);
    return el("li", {},
      el(isHeld ? "span" : "a", { class: `lb-chip ${state}`, href, "aria-current": isHere ? "step" : null, "data-testid": `lesson-chip-${i + 1}` },
        el("span", { class: "lb-icon", "aria-hidden": "true", text: isDone ? "✓" : isHere ? "●" : markOf(i) }),
        el("span", { class: "lb-name" }, (isHere || isDone ? markOf(i) + " " : "") + jaText(nameOf(i))),
        isHeld ? el("span", { class: "lb-held", text: t("lesson.state.held") }) : null,
        isDone ? el("span", { class: "sr-only", text: plain(t("lesson.bar.done")) }) : null,
        isHere ? el("span", { class: "sr-only", text: plain(t("lesson.bar.here")) }) : null));
  };

  const list = el("ol", { class: "lb-steps", id: "lessonSteps" }, Array.from({ length: n }, (_, i) => chip(i)));
  const toggle = el("button", { type: "button", class: "lb-toggle", "aria-expanded": "false", "aria-controls": "lessonSteps", "data-testid": "lesson-toc" },
    el("span", { text: t("lesson.bar.toc") }), el("span", { class: "lb-caret", "aria-hidden": "true", text: "▾" }));
  const nav = el("nav", { id: "lessonBar", class: "lesson-bar", "aria-label": plain(t("lesson.bar.label")), "data-testid": "lesson-bar" },
    el("div", { class: "lb-head" },
      el("p", { class: "lb-title" }, jaText(pack.title || plain(t("lesson.untitledPack")))),
      el("p", { class: "lb-pos num", "data-testid": "lesson-pos" }, pos ? t("lesson.bar.pos", { i: pos, n }) : t("lesson.bar.all", { n }))),
    el("div", { class: "lb-progress", role: "progressbar", "aria-label": plain(t("lesson.bar.progress")),
      "aria-valuemin": "0", "aria-valuemax": String(steps.length), "aria-valuenow": String(doneCount) },
    el("span", { style: `width: ${Math.round((100 * doneCount) / Math.max(1, steps.length))}%` })),
    el("div", { class: "lb-now" },
      el("p", { class: "lb-current" }, pos ? [el("span", { class: "lb-dot", "aria-hidden": "true", text: "● " }), jaText(nameOf(pos - 1))]
        : t("lesson.bar.doneOf", { k: doneCount, n: steps.length })),
      toggle),
    list);
  toggle.addEventListener("click", () => {
    const open = !nav.hasAttribute("data-open");
    nav.toggleAttribute("data-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
  return nav;
}

/** Put the stepper under the header (or replace the one there), keeping the list open if it was. */
export function mountBar(p, pack, here) {
  const old = document.getElementById("lessonBar");
  const bar = barNode(p, pack, here);
  if (old) {
    if (old.hasAttribute("data-open")) { bar.setAttribute("data-open", ""); bar.querySelector(".lb-toggle").setAttribute("aria-expanded", "true"); }
    old.replaceWith(bar);
  } else {
    const head = document.getElementById("sampleNote") || document.querySelector("header.bar");
    if (head) head.after(bar); else document.body.prepend(bar);
  }
  return bar;
}

/** The big link to what comes after step i (after sending it): the next step, or the waiting page before it. */
export function nextNode(p, pack, i) {
  const last = i >= pack.steps.length - 1;
  if (holdAt(pack, i + 1)) {
    const what = last ? endName(pack) : `${markOf(i + 1)} ${stepName(pack, i + 1)}`;
    return el("div", { class: "lesson-next held" },
      el("a", { class: "btn primary big wide", href: lessonUrl(p, last ? { end: true } : { to: i + 1 }), "data-testid": "lesson-next" },
        t("lesson.next.wait"), el("span", { "aria-hidden": "true", text: " →" })),
      el("p", { class: "hint", "data-testid": "lesson-next-note" }, t("lesson.next.waitNote", { name: jaText(what) })));
  }
  const href = last ? lessonUrl(p, { end: true }) : stepUrl(p, pack, i + 1);
  const label = last
    ? t(pack.riape && pack.riape.mode !== "none" ? "lesson.next.riape" : "lesson.next.end")
    : t("lesson.next.step", { mark: markOf(i + 1), name: stepName(pack, i + 1) });
  return el("div", { class: "lesson-next" },
    el("a", { class: "btn primary big wide", href, "data-testid": "lesson-next" }, label, el("span", { "aria-hidden": "true", text: " →" })));
}

/**
 * For a step page (?s=<step>&p=<pack>): the stepper now, and what the page needs later.
 * null when there is no pack, or it cannot be read (the page then works as a plain class page). A step that the
 * teacher has not opened yet goes to the waiting page instead (this never returns then).
 *   index           this step's place in the pack (-1: not one of its steps)
 *   next()          the "next" link for after sending; it changes by itself when the teacher opens the next step
 *   sent(text, at)  after a successful send (at: when): keep the text for the reaction paper, and tick the step
 *   surveyText(form, answers, keys)   a survey's answers in short, in the pack's language
 */
export async function openLesson(p, sid) {
  const r = await fetchPack(p);
  if (!r.pack) return null;
  let pack = r.pack;
  const index = pack.steps.findIndex(s => s.sid === sid);
  const isDone = () => index >= 0 && !!doneOf(p, pack)[sid];
  if (index >= 0 && holdAt(pack, index) && !isDone()) {
    // Perhaps it was opened just now: ask once more before sending the student to wait.
    const x = await fetchPack(p, { fresh: true });
    if (x.pack) pack = x.pack;
    if (holdAt(pack, index)) {
      location.replace(lessonUrl(p, { to: index }));
      await new Promise(() => {});
    }
  }
  let nextLink = null;                         // the "next" link on the page now
  const paint = () => mountBar(p, pack, index >= 0 ? index : null);
  paint();
  addEventListener("langchange", paint);
  // Sent in another tab (or a step changed there): show it when coming back.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) paint(); });
  // This step is sent and the next one is not open yet: show it when the teacher opens it.
  const waits = () => isDone() && !!holdAt(pack, index + 1);
  const watch = watchPack(p, waits, x => {
    if (!x.pack || JSON.stringify(x.pack) === JSON.stringify(pack)) return;
    if (x.pack.steps[index]?.sid !== sid) return;            // the steps were changed: as it was until a reload
    pack = x.pack;
    paint();
    if (nextLink && nextLink.isConnected) { const n = nextNode(p, pack, index); nextLink.replaceWith(n); nextLink = n; }
  });
  return {
    p, pack, index,
    next: () => (index >= 0 ? (nextLink = nextNode(p, pack, index)) : null),
    sent(text, at = Date.now()) {
      if (index < 0) return;
      markDone(p, sid, text, at);
      paint();
      if (waits()) watch.ask();                              // is the next step open by now?
    },
    surveyText: (form, answers, keys = null) => surveySummary(form, answers, { lang: pack.lang, keys }),
  };
}

// ---------------------------------------------------------------- the example pack (js/lesson-sample.js)

/**
 * On every page of the example, above the stepper: that nothing is sent, a way on with an example answer (on the page
 * of a step not done yet: kind "survey" or "exp"), from the start again (once a step is done), and making one's own.
 */
export function mountSampleNote(kind = "") {
  const pack = samplePack(lang()), i = pack.steps.findIndex(s => stepKind(s) === kind), done = sampleRecord();
  const go = url => (url === location.href ? location.reload() : location.assign(url));
  const note = el("div", { id: "sampleNote", class: "banner sample", role: "note", "data-testid": "sample-note" },
    el("p", { text: t("lesson.sample.note") }),
    el("div", { class: "row" },
      i < 0 || done[pack.steps[i].sid] ? null : el("button", { type: "button", class: "btn pill solid", "data-testid": "sample-skip", onclick: () => {
        recordSample(pack.steps[i].sid, sampleValue(kind, pack.lang));
        go(stepUrl(SAMPLE, pack, i + 1));
      } }, t(kind === "survey" ? "lesson.sample.skipSurvey" : "lesson.sample.skipExp")),
      Object.keys(done).length ? el("button", { type: "button", class: "btn pill", "data-testid": "sample-again", onclick: () => {
        resetSample();
        go(lessonUrl(SAMPLE));
      } }, t("lesson.sample.again")) : null,
      el("a", { class: "btn pill", href: new URL("share.html#exp=pack", SITE_ROOT).href, "data-testid": "sample-make" }, t("lesson.sample.make"))));
  const old = document.getElementById("sampleNote"), head = document.querySelector("header.bar");
  if (old) old.replaceWith(note);
  else if (head) head.after(note);
  else document.body.prepend(note);
  return note;
}

/**
 * For a step page of the example (?preview=1&p=sample): the note, the stepper, and what the page needs later.
 *   next()                the "next" link for after "sending"
 *   record()              what was "sent" here in this tab: { at, value }, or null
 *   sentValue(value, at)  keep it (in this tab only) and tick the step
 *   form()                the example's survey, in the page's language
 */
export function openSample(kind) {
  let pack = samplePack(lang());
  const index = pack.steps.findIndex(s => stepKind(s) === kind);
  const paint = () => {
    pack = samplePack(lang());
    mountSampleNote(kind);
    mountBar(SAMPLE, pack, index);
  };
  paint();
  addEventListener("langchange", paint);
  return {
    p: SAMPLE, index,
    next: () => nextNode(SAMPLE, pack, index),
    record: () => sampleRecord()[pack.steps[index].sid] || null,
    sentValue(value, at = Date.now()) {
      recordSample(pack.steps[index].sid, value, at);
      paint();
    },
    form: () => sampleSurvey(lang()),
  };
}

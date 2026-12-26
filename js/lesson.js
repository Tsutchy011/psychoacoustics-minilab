// lesson.html: a 授業パック for students.
//   lesson.html?p=<pack>        how the class goes: its steps (sent or not on this device) and where to go on
//   lesson.html?p=<pack>&v=end  the summary: every step's result, and the class's reaction paper with all of it
//                               (also shown when every step is done). #p=…&v=end in the trial version.
//   lesson.html?p=<pack>&v=2    on to step 2
// Where the teacher holds the class back (the pack's waits), each of them shows 「しばらくお待ちください」 until the teacher
// opens the step; then the page goes on by itself.
//   lesson.html?preview=1       the example pack (the top page's 見本を試す, js/lesson-sample.js): nothing is sent
// The steps themselves are the survey and experiment pages (js/lesson-bar.js puts the same stepper on them).

import { t, tIn, plain, lang, initLangButtons, fmtTime } from "./i18n.js";
import { $, el, put, param, copyText, copyable, selectText } from "./util.js";
import { api, DEMO, HOME, normalizeCode } from "./api.js";
import { byId, pageUrl } from "./experiments.js";
import { SITE_ROOT } from "../config.js";
import { SURVEY, cleanForm, parseValue } from "./survey/form.js";
import { stepKind, riapeLink, surveySummary, holdAt, nextWait } from "./lesson-pack.js";
import { fetchPack, watchPack, mountBar, mountSampleNote, doneOf, markDone, stepUrl, lessonUrl, stepName, endName, markOf, jaText } from "./lesson-bar.js";
import { SAMPLE, samplePack } from "./lesson-sample.js";
import { startUgc } from "./survey/ugc.js";

const app = $("#app");
const TRYING = param("preview") === "1";       // the example pack
const P = TRYING ? SAMPLE : normalizeCode(param("p"));
const S = { pack: null, stale: false, done: {}, reading: false, note: "", waiting: null, leaving: false };

/** The first step not sent yet (the number of steps: all are sent). */
const firstLeft = () => { const i = S.pack.steps.findIndex(s => !S.done[s.sid]); return i < 0 ? S.pack.steps.length : i; };
/** Where the address wants to go: a step, the end (the number of steps), or null (how the class goes). */
function wanted() {
  const v = param("v"), n = S.pack.steps.length, i = Number(v) - 1;
  return v === "end" ? n : v && Number.isInteger(i) && i >= 0 && i < n ? i : null;
}
const hasRiape = () => S.pack.riape.mode !== "none";

function setTitle() {
  const name = (S.pack && S.pack.title) || plain(t("lesson.pageTitle"));
  document.title = plain(`${name} | ${t("site.page")}`);
}

/** Pages without a pack: loading, a wrong code, an ended pack, no connection. */
function drawMessage(kind) {
  const acts = [];
  if (kind === "offline") acts.push(el("button", { class: "btn primary", type: "button", text: t("lesson.reload"), onclick: () => location.reload() }));
  if (kind === "bad" || kind === "gone") acts.push(el("a", { class: "btn", href: HOME + "#join", text: t("lesson.joinCode") }));
  app.replaceChildren(el("section", { class: "card lesson-msg", "data-testid": "lesson-message" },
    el("p", { class: kind === "loading" ? "status" : null, text: t("lesson." + kind) }),
    acts.length ? el("div", { class: "row" }, acts) : null));
}

const staleNote = () => (S.stale ? el("p", { class: "banner", role: "status", text: t("lesson.stale") }) : null);

/** A step's line: its mark, name, what it is, and whether it was sent from this device. */
function stepMeta(s) {
  const bits = [t(stepKind(s) === "survey" ? "lesson.kind.survey" : "lesson.kind.exp")];
  const meta = stepKind(s) === "exp" ? byId(s.exp) : null;
  if (meta && meta.minutes) bits.push(t("home.minutes", { n: meta.minutes }));
  if (meta && meta.needs === "earphones") bits.push(t("lesson.needs.earphones"));
  return bits.join(" · ");
}

function stateNode(s) {
  const d = S.done[s.sid], held = !d && holdAt(S.pack, S.pack.steps.indexOf(s));
  return el("span", { class: "lesson-state " + (d ? "ok-text" : "muted"), text: d ? t("lesson.state.sent", { time: fmtTime(d.at) }) : t(held ? "lesson.state.held" : "lesson.state.todo") });
}

// ---------------------------------------------------------------- how the class goes

function drawIntro() {
  mountBar(P, S.pack, null);
  const steps = S.pack.steps;
  const first = steps.findIndex(s => !S.done[s.sid]);
  const any = steps.some(s => S.done[s.sid]);
  // To read, not to press: the button below goes on with the class, and the stepper above opens any step.
  const rows = steps.map((s, i) => el("li", { class: "lesson-step" + (S.done[s.sid] ? " done" : ""), "data-testid": `lesson-step-${i + 1}` },
    el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(i) }),
    el("span", { class: "stack tight lesson-step-text" },
      el("span", { class: "lesson-step-name ugc", text: stepName(S.pack, i) }),
      el("span", { class: "lesson-step-line" }, el("span", { class: "lesson-step-meta muted", text: stepMeta(s) }), stateNode(s)))));
  rows.push(el("li", { class: "lesson-step", "data-testid": `lesson-step-${steps.length + 1}` },
    el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(steps.length) }),
    el("span", { class: "stack tight lesson-step-text" }, el("span", { class: "lesson-step-name", text: endName(S.pack) }))));
  const go = first < 0
    ? el("a", { class: "btn primary big wide", href: lessonUrl(P, { end: true }), "data-testid": "lesson-go" }, t(hasRiape() ? "lesson.intro.toRiape" : "lesson.intro.toEnd"), el("span", { "aria-hidden": "true", text: " →" }))
    : el("a", { class: "btn primary big wide", href: stepUrl(P, S.pack, first), "data-testid": "lesson-go" },
      t(any ? "lesson.intro.resume" : "lesson.intro.start", { mark: markOf(first), name: stepName(S.pack, first) }), el("span", { "aria-hidden": "true", text: " →" }));
  put(app, staleNote(), el("section", { class: "card lesson-intro", "aria-labelledby": "introTitle" },
    el("h1", { id: "introTitle", text: t("lesson.intro.title") }),
    el("p", { text: first < 0 ? t("lesson.intro.allDone") : t("lesson.intro.lead", { n: steps.length + 1 }) }),
    el("ol", { class: "lesson-steps", "data-testid": "lesson-steps" }, rows),
    go));
}

// ---------------------------------------------------------------- waiting for the teacher

/** 「しばらくお待ちください」 before step i (the number of steps: before the end), with the teacher's line. */
function drawWait(i) {
  const n = S.pack.steps.length, first = firstLeft();
  mountBar(P, S.pack, null);
  S.waiting = i;
  document.title = plain(`${t("lesson.wait.title")} | ${S.pack.title || t("lesson.pageTitle")} | ${t("site.page")}`);
  const note = holdAt(S.pack, i).note;
  const name = i < n ? `${markOf(i)} ${stepName(S.pack, i)}` : endName(S.pack);
  // A step before this one is still open to answer: the time to do it is now.
  const left = first < i && !holdAt(S.pack, first) ? first : -1;
  const back = i > 0 && S.done[S.pack.steps[i - 1].sid] ? i - 1 : -1;
  put(app, staleNote(), el("section", { class: "card lesson-wait", "aria-labelledby": "waitTitle", "data-testid": "lesson-wait" },
    el("div", { class: "wait-dots", "aria-hidden": "true" }, el("span"), el("span"), el("span")),
    el("h1", { id: "waitTitle", text: t("lesson.wait.title") }),
    note ? el("p", { class: "lesson-wait-note ugc", "data-testid": "lesson-wait-note", text: note }) : null,
    el("p", { class: "lesson-wait-next", role: "status", "aria-live": "polite", "data-testid": "lesson-wait-next" }, t("lesson.wait.next", { name: jaText(name) })),
    left >= 0 ? el("a", { class: "btn tint", href: stepUrl(P, S.pack, left), "data-testid": "lesson-wait-left" }, t("lesson.intro.resume", { mark: markOf(left), name: jaText(stepName(S.pack, left)) })) : null,
    el("div", { class: "row lesson-wait-acts" },
      back >= 0 ? el("a", { class: "btn soft", href: stepUrl(P, S.pack, back), "data-testid": "lesson-wait-back" }, t("lesson.wait.back", { mark: markOf(back) })) : null,
      el("button", { class: "btn quiet", type: "button", "data-testid": "lesson-wait-check", onclick: () => watch.ask() }, t("lesson.wait.check"))),
    el("p", { class: "hint", text: t("lesson.wait.hint") })));
}

/** The teacher opened what this page waited for: say so for a moment, then go there. */
function goOn(i) {
  if (S.leaving) return;
  S.leaving = true;
  const n = S.pack.steps.length, name = i < n ? `${markOf(i)} ${stepName(S.pack, i)}` : endName(S.pack);
  const say = $(".lesson-wait-next"), card = $(".lesson-wait");
  if (card) card.classList.add("open");
  if (say) say.textContent = t("lesson.wait.opened", { name: jaText(name) });
  setTimeout(() => location.replace(i < n ? stepUrl(P, S.pack, i) : lessonUrl(P, { end: true })), 1200);
}

/** The pack read again while something is held back (js/lesson-bar.js watchPack). */
function gotPack(r) {
  if (S.leaving) return;
  if (r.problem) { if (r.problem === "gone") { S.pack = null; S.waiting = null; $("#lessonBar")?.remove(); drawMessage("gone"); } return; }
  const same = JSON.stringify(r.pack) === JSON.stringify(S.pack) && !!r.stale === S.stale;
  const was = S.waiting, sid = was == null ? "" : (S.pack.steps[was] || {}).sid || "end";
  S.pack = r.pack;
  S.stale = !!r.stale;
  if (same) return;
  // Still the place this page waited for, and open now: on to it.
  const now = sid === "end" ? S.pack.steps.length : S.pack.steps.findIndex(s => s.sid === sid);
  if (was != null && now >= 0 && !holdAt(S.pack, now)) { S.done = doneOf(P, S.pack); mountBar(P, S.pack, null); goOn(now); return; }
  draw();
}

// ---------------------------------------------------------------- the summary and the reaction paper

/** Surveys sent outside the pack have no short text yet: read their questions and make it (once). */
async function fillSurveys() {
  const missing = S.pack.steps.filter(s => S.done[s.sid] && S.done[s.sid].text == null);
  if (!missing.length || S.reading) return;
  S.reading = true;
  for (const s of missing) {
    const d = S.done[s.sid];
    let text = "";
    try {
      const info = await api.get(s.sid);
      if (info.exp === SURVEY) text = surveySummary(cleanForm(info.form), parseValue(d.value) || {}, { lang: S.pack.lang, keys: d.key || null });
    } catch { text = ""; }
    markDone(P, s.sid, text, d.at);
  }
  S.reading = false;
  S.done = doneOf(P, S.pack);
  draw();
}

/** The steps as the reaction paper's text needs them: names in the pack's language. */
function riapeRows() {
  const l = S.pack.lang;
  return S.pack.steps.map((s, i) => {
    const title = s.title || (stepKind(s) === "exp" && s.exp ? plain(tIn(l, `exp.${s.exp}.title`)) : plain(tIn(l, "lesson.untitled", { n: i + 1 })));
    const d = S.done[s.sid];
    return { step: { ...s, title }, done: d && d.text != null ? { at: d.at, text: d.text } : d ? { at: d.at, text: "" } : null };
  });
}

function drawEnd() {
  mountBar(P, S.pack, "end");
  const steps = S.pack.steps, riape = S.pack.riape;
  const missing = steps.map((s, i) => [s, i]).filter(([s]) => !S.done[s.sid]);
  const link = riapeLink(S.pack, riapeRows());
  const status = el("p", { class: "hint", role: "status", "aria-live": "polite", "data-testid": "lesson-copy-status" });
  const textBox = copyable(el("pre", { class: "lesson-text", "data-testid": "lesson-text", tabindex: "0" }), link.text);
  const copy = async () => {
    if (await copyText(link.text)) { status.textContent = t("lesson.end.copied"); return true; }
    selectText(textBox);
    status.textContent = t("lesson.end.copyHand");
    return false;
  };
  const acts = [];
  if (TRYING) {
    // The example has no form to open: say what the button does in class.
    acts.push(el("button", { class: "btn primary big wide", type: "button", "data-testid": "lesson-riape", onclick: () => { status.textContent = t("lesson.sample.riape"); } },
      t("lesson.end.gform"), el("span", { "aria-hidden": "true", text: " ↗" })));
  } else if (riape.mode === "gform") {
    const a = el("a", { class: "btn primary big wide", href: link.url, target: "_blank", rel: "noopener", "data-testid": "lesson-riape" },
      t("lesson.end.gform"), el("span", { "aria-hidden": "true", text: " ↗" }));
    if (link.over) a.addEventListener("click", copy);
    acts.push(a);
  } else if (riape.mode === "page") {
    const a = el("a", { class: "btn primary big wide", href: riape.url, target: "_blank", rel: "noopener", "data-testid": "lesson-riape" },
      t("lesson.end.page"), el("span", { "aria-hidden": "true", text: " ↗" }));
    a.addEventListener("click", copy);
    acts.push(a);
  }
  acts.push(el("button", { class: "btn" + (riape.mode === "none" ? " primary" : ""), type: "button", "data-testid": "lesson-copy", onclick: copy }, t("lesson.end.copy")));
  const notes = [];
  if (riape.mode === "gform" && link.level === 1) notes.push(t("lesson.end.shorter"));
  if (riape.mode === "gform" && link.level === 2) notes.push(t("lesson.end.statusOnly"));
  if (riape.mode === "gform" && link.over) notes.push(t("lesson.end.tooLong"));
  if (riape.mode !== "none") notes.push(t("lesson.end.nameNote"));

  put(app, staleNote(), el("section", { class: "card lesson-end", "aria-labelledby": "endTitle" },
    el("h1", { id: "endTitle", text: t(hasRiape() ? "lesson.end.titleRiape" : "lesson.end.titlePlain") }),
    el("p", { text: t(hasRiape() ? "lesson.end.lead" : "lesson.end.leadPlain") }),
    el("ol", { class: "lesson-done", "data-testid": "lesson-done" }, steps.map((s, i) => el("li", { class: S.done[s.sid] ? "done" : "todo" },
      el("span", { class: "lesson-mark", "aria-hidden": "true", text: markOf(i) }),
      el("span", { class: "stack tight lesson-step-text" },
        el("span", { class: "lesson-step-name ugc", text: stepName(S.pack, i) }),
        el("span", { class: "lesson-step-meta muted", text: t(stepKind(s) === "survey" ? "lesson.kind.survey" : "lesson.kind.exp") })),
      S.done[s.sid] ? stateNode(s)
        : el("a", { class: "btn soft lesson-back", href: stepUrl(P, S.pack, i) }, t("lesson.end.back"), el("span", { "aria-hidden": "true", text: " →" }))))),
    missing.length ? el("p", { class: "lesson-warn", role: "note", "data-testid": "lesson-missing", text: t("lesson.end.missing") }) : null,
    S.reading ? el("p", { class: "status", text: t("lesson.end.reading") }) : null,
    el("h2", { class: "h-sm", text: t(hasRiape() ? "lesson.end.text" : "lesson.end.textPlain") }),
    textBox,
    el("div", { class: "stack lesson-acts" }, acts),
    status,
    notes.map(n => el("p", { class: "hint", text: n }))));
}

function draw() {
  if (TRYING) {
    S.pack = samplePack(lang());               // written in both languages
    mountSampleNote();
  }
  setTitle();
  if (!S.pack || S.leaving) return;
  S.done = doneOf(P, S.pack);
  S.waiting = null;
  const n = S.pack.steps.length, want = wanted(), first = firstLeft();
  if (want != null && want < n && !holdAt(S.pack, want)) { S.leaving = true; location.replace(stepUrl(P, S.pack, want)); return; }
  const stop = want != null && holdAt(S.pack, want) ? want : first;
  if (holdAt(S.pack, stop)) drawWait(stop);
  else if (want === n || first === n) {
    drawEnd();
    fillSurveys();
  } else drawIntro();
}

// ---------------------------------------------------------------- start

if (TRYING) {
  // A teacher trying the example can go back to the list (students' links leave this out: js/exp-client.js).
  document.documentElement.classList.remove("class-link");
  $("header.bar").prepend(el("a", { class: "crumb", href: HOME, "data-i18n": "nav.list" }));
}
initLangButtons();
startUgc();            // teachers' names of steps: no line break inside a word (js/wrap-ja.js)
$("#demoBanner").hidden = !DEMO;
drawMessage("loading");
const r = TRYING ? { pack: samplePack(lang()) } : await fetchPack(P, { fresh: true });
if (r.problem === "notPack") {
  // The code of a survey or an experiment: open its page.
  const s = r.info, u = s.exp === SURVEY ? new URL("survey/" + (DEMO ? "index.html" : ""), SITE_ROOT) : new URL(pageUrl(s.exp));
  if (DEMO) u.hash = "s=" + P; else u.searchParams.set("s", P);
  location.replace(u.href);
} else if (r.problem) {
  drawMessage(r.problem);
} else {
  S.pack = r.pack;
  S.stale = !!r.stale;
  draw();
}
const watch = watchPack(P, () => !TRYING && !!S.pack && !S.leaving && !!nextWait(S.pack), gotPack);
addEventListener("langchange", () => (S.pack ? draw() : null));
addEventListener("hashchange", () => (S.pack ? draw() : null));      // the trial version keeps &v=end in the hash
// Back from a step in another tab: what was sent there shows here.
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.pack) draw(); });
addEventListener("pageshow", e => { if (e.persisted && S.pack) { S.leaving = false; draw(); } });

// For AI agents on the page with the results of a survey (share.html), besides the buttons of 音の説明と正解をまとめて入れる:
//   window.psychoacousticsSurvey, and the same calls as WebMCP tools (js/agent-calls.js)
//     getQuestions() → the questions, with どんな音だったか and the right answers as the figures of this page show them now
//     setStimuli(stimuli, { make, replace }) → into the figures, all at once; the page offers 元に戻す
// No call gives an answer of a student, or a count of them: what an agent reads here may go to the server of its AI.
//   offerResults({ form(), title(), notes(), drawn(id), tellAll(list, { make }), words(key, vars) }) → a function that takes them away
// The panel (js/survey/panel.js) offers them for as long as the results are open. Described in survey/ai-guide.md.

import { offerCalls, offerTools } from "../agent-calls.js";
import { readReply, targetsOf } from "./stimulus.js";

const GUIDE = new URL("../../survey/ai-guide.md", import.meta.url).href;

const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const nameOf = x => `Q${x.no}${x.row ? " " + x.row : ""}`;
let now = null, offered = false;                 // the results that are open (one page may show several, one after the other)

const calls = {
  /** What the calls are, and the rules. */
  async help() {
    return {
      page: "results", guide: GUIDE,
      methods: {
        getQuestions: "getQuestions() → the questions of this survey (q: \"Q4\"), their choices (of a grid its columns) and rows, what was played (stimulus) and the right answer, also of each row, as this page has them now",
        setStimuli: "setStimuli([{ q: \"Q4\", row: \"\", stimulus: \"rain\", answer: \"Rain\" }], { make: true, replace: false }) → what was played, and the right answers, into the figures. make: a new figure for questions that have none; replace: over what the teacher has written before",
      },
      rules: [
        "use only what the teacher's slides or notes say; do not guess what was played or which answer is right",
        "stimulus is read by students: one or two short lines, in the language of the survey",
        "replace: true only when the teacher has asked you to change what is there",
      ],
      notHere: ["answers of students (no call gives them)", "the survey itself: these notes stand in the figures and in the pictures to hand out only"],
    };
  },
  async getQuestions() {
    if (!ready()) return closed();
    const form = now.form(), notes = now.notes(), all = targetsOf(form), typeOf = new Map(form.items.map(it => [it.id, it.type]));
    const label = (x, id) => (x.opts.find(o => o.id === id) || {}).label || "";
    return {
      ok: true, title: now.title(),
      questions: all.filter(x => !x.row).map(x => {
        const rows = all.filter(r => r.qid === x.qid && r !== x), rightOf = y => { const l = (y.known.length ? y.known : notes.get(y.id).right).map(id => label(y, id)).filter(Boolean); return y.many ? l : l[0] || ""; };
        return {
          q: nameOf(x), id: x.id, section: x.sec.title, heading: x.head, title: x.title, type: typeOf.get(x.id),
          ...(x.opts.length ? { options: x.opts.map(o => o.label), answer: rightOf(x) } : {}),
          ...(rows.length ? { columns: rows[0].opts.map(o => o.label), rows: rows.map(r => ({ row: r.row, ...(r.names.length ? { inResults: r.names[0] } : {}), stimulus: notes.get(r.id).text, answer: rightOf(r) })) } : {}),
          stimulus: notes.get(x.id).text, inFigure: now.drawn(x.id),
        };
      }),
    };
  },
  async setStimuli(stimuli, { make = true, replace = false } = {}) {
    if (!ready()) return closed();
    const form = now.form(), all = targetsOf(form), at = id => all.find(x => x.id === id);
    let value = stimuli;
    if (typeof value === "string") {
      try { value = (await import("../../survey/lenient.js")).extractJson(value); if (typeof value === "string") value = JSON.parse(value); } catch { value = null; }
      if (!ready()) return closed();
    }
    const r = value && typeof value === "object" ? readReply(form, value) : null;
    if (!r) return { ok: false, code: "bad_stimuli", message: now.words("svf.agent.bad") };
    const notes = now.notes(), kept = [];
    const list = r.items.map(i => {
      const was = notes.get(i.id), text = i.stimulus && i.stimulus !== was.text ? i.stimulus : null, answer = i.answer.length && !same(i.answer, was.right) ? i.answer : null;
      const holds = !replace && ((text && was.text) || (answer && was.right.length));
      if (holds) kept.push(nameOf(at(i.id)));
      return { id: i.id, ...(text && (replace || !was.text) ? { stimulus: text } : {}), ...(answer && (replace || !was.right.length) ? { answer } : {}) };
    }).filter(i => i.stimulus || i.answer);
    const done = list.length ? now.tellAll(list, { make: make !== false }) : { told: 0, made: 0 };
    const none = list.filter(i => !now.drawn(i.id)).map(i => nameOf(at(i.id)));
    return {
      ok: true, set: done.told, figuresMade: done.made,
      ...(kept.length ? { kept, keptNote: now.words("svf.agent.kept") } : {}),
      ...(none.length ? { withoutFigure: none, withoutFigureNote: now.words(make === false ? "svf.agent.noFigure" : "svf.agent.noRoom") } : {}),
      ...(r.unknown.length ? { unknown: r.unknown } : {}),
    };
  },
};
const ready = () => !!now && !!now.form();        // the questions arrive a moment after the page
const closed = () => ({ ok: false, code: "no_results", message: "The results of a survey are not open on this page." });

const json = v => JSON.stringify(v, null, 1);
const TOOLS = [
  {
    name: "get_questions",
    description: "The questions of the survey whose results are open on this page, with what was played in each (stimulus) and the right answers as the figures show them now. No answers of students.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async () => json(await calls.getQuestions()),
  },
  {
    name: "set_stimuli",
    description: "Write what was played in each question, and the right answers, under the figures of this page and into the pictures to hand out. Use only what the teacher's slides or notes say. The teacher can undo it in the page.",
    inputSchema: {
      type: "object",
      properties: {
        stimuli: {
          type: "array", description: "One entry for each question, or for each row of a grid.",
          items: {
            type: "object",
            properties: {
              q: { type: "string", description: "The question as get_questions names it, such as Q4." },
              row: { type: "string", description: "For a grid whose rows had sounds or right answers of their own: the row." },
              stimulus: { type: "string", description: "What was played, for students: one or two short lines (300 characters at most)." },
              answer: { type: "string", description: "The right answer in the words of the choices (for a row of a grid: of its columns), if the teacher's notes tell it. With those of its rows, the figure of a grid shows how many were right." },
            },
            required: ["q"],
          },
        },
        make: { type: "boolean", description: "Make a figure for questions that have none (true when left out)." },
        replace: { type: "boolean", description: "Write over what is there already: only when the teacher has asked for it." },
      },
      required: ["stimuli"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    execute: async a => json(await calls.setStimuli(a && a.stimuli, { make: !(a && a.make === false), replace: !!(a && a.replace === true) })),
  },
];

export function offerResults(host) {
  now = host;
  const off = offerCalls({ ...calls, page: "results", version: 1, guide: GUIDE });
  if (!offered) offered = offerTools(TOOLS);
  return () => { off(); if (now === host) now = null; };
}

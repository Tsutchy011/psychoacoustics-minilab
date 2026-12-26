// どんな音だったか, for many questions at once: what was played in each of them, taken from a teacher's notes on the slides or
// on the right answers (「1番 水を注ぐ、2番 缶を開ける …」). The notes are read by the AI of this server (server/src/index.js),
// by any other AI (the teacher copies a request and pastes the reply), by an agent on the page (js/survey/results-agent.js),
// and, where they are numbered like the questions, without one. What comes back is only a proposal: it is checked here against
// the questions and the notes, and the teacher sees it in a table before anything changes (js/survey/stimulus-card.js).
// No answers of students are in anything here.
//   targetsOf(form) → what can have a note: every question, and every row of a grid
//   aiMessages(form, memo, lang), REPLY → the request to the model of this server, and the form of its reply
//   askText(form, memo, lang) → the same request, to be copied into another AI; isAsk(text): is it this one?
//   readReply(form, value, { memo }) → { items: [{ id, stimulus, answer: [option id, …], fresh: [word, …] }], unknown } or null
//   draftFrom(form, memo) → items of the same shape, from the numbers in the notes
// No DOM code: the Worker, the trial server, the page and the tests use it.

import { cleanBlock, cleanStimulus, normAnswer, questions, sectionsOf } from "./form.js";

export const MEMO_MAX = 4000;                               // characters of the notes in one request

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const clean = s => String(s == null ? "" : s).replace(/[\u200b\u2060\ufeff]/g, "").replace(/\s+/g, " ").trim();
/** For comparing: width and case of letters, kana, spaces and quotation marks do not matter. */
const norm = s => normAnswer(clean(s)).replace(/[\s「」『』“”"'’]/g, "");
export const cleanMemo = v => cleanBlock(typeof v === "string" ? v : "", MEMO_MAX);

/**
 * Everything that can have a note, in the order of the questionnaire:
 *   { id: "q1" | "q6.r1", qid, no (of the question), title, row (its label; "" for the question), names (what the row is also
 *     called in the results), said (its note in the questionnaire), opts, many, known, sec: { id, title }, head }
 *   opts: the choices of which one (many: several) can be right; known: the right ones, where a quiz has them already;
 *   head: the heading (a text item) that it stands under
 */
export function targetsOf(form) {
  const nos = new Map(questions(form).map((q, i) => [q.id, i + 1])), quiz = !!(form.quiz && form.quiz.on), out = [];
  for (const s of sectionsOf(form)) {
    let head = "";
    for (const q of s.items) {
      if (q.type === "text") { head = clean(q.title) || head; continue; }
      if (!nos.has(q.id)) continue;
      const pick = ["radio", "dropdown", "checkbox"].includes(q.type), at = { qid: q.id, no: nos.get(q.id), title: clean(q.title), sec: { id: s.id, title: clean(s.title) }, head };
      out.push({ ...at, id: q.id, row: "", names: [], said: q.stimulus || "", opts: pick ? q.options : [], many: q.type === "checkbox", known: pick && quiz && q.key && q.key.answer != null ? [].concat(q.key.answer) : [] });
      for (const r of q.rows || []) {
        const other = clean(((q.resRows || []).find(x => x.id === r.id) || {}).label);
        out.push({ ...at, id: `${q.id}.${r.id}`, row: clean(r.label), names: other && other !== clean(r.label) ? [other] : [], said: r.stimulus || "", opts: [], many: false, known: [] });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- the request

const W = {
  ja: {
    role: "あなたは、大学の授業で使ったアンケートの結果を学生に配る教員を手伝います。教員のメモをもとに、各設問でどんな音を流したかの説明を作ります。",
    ask: "教員のメモをもとに、アンケートの各設問でどんな音を流したか（または何を見せたか）の説明を作ってください。説明は、結果の図に添えて学生に配ります。",
    memo: "■ 教員のメモ", none: "（ここにメモを書いてください）", list: "■ 設問の一覧", rules: "■ きまり", shape: "■ 返事の形",
    sec: s => `【${s}】`, head: s => `見出し：${s}`, q: (n, s) => `Q${n}：${s || "（無題）"}`, set: k => `選択肢${k}`, opts: (s, l) => `${s}：${l}`, row: l => `　行：${l}`, also: (a, b) => `${a}（${b}）`, sep: " ／ ", in: s => `［${s}］`,
    lines: [
      "メモに書かれていることだけを使ってください。書かれていないことは付け加えないでください。",
      "stimulus：その設問で流した音の説明です。学生向けに短く、日本語で書いてください（長くても80字）。例：「雨の音」「電話のベル（雑音を重ねたもの）」",
      "いくつかの設問に共通する説明（「②はすべて合成音」など）は、あてはまる設問すべての stimulus に入れてください。",
      "answer：その設問の正解です。メモから分かる場合だけ、選択肢の言葉をそのまま書いてください。分からない場合や、選択肢がない設問では \"\" にしてください。",
      "q：設問の番号（\"Q1\" など）です。行のある設問で、行ごとに音が違う場合は、row に行の名前を書き、1行ずつ分けてください。それ以外では row を \"\" にしてください。",
      "メモに出てこない設問は、入れないでください。",
      "人の名前など、個人が分かる内容は書かないでください。",
    ],
    json: "次の形の JSON だけを返してください。", block: "次の形の JSON だけを、1つのコードブロックで返してください。", unsure: "どの設問のことか分からない部分がある場合は、JSON を作る前に質問してください。",
    sample: [{ q: "Q3", row: "", stimulus: "雨の音", answer: "雨" }, { q: "Q5", row: "1番", stimulus: "純音（1000 Hz）", answer: "" }],
  },
  en: {
    role: "You help a university teacher to hand out the results of a survey that was used in class. From the teacher's notes you write what was played in each question.",
    ask: "From the teacher's notes, write what was played (or shown) in each question of this survey. The texts will stand under the figures of the results that students get.",
    memo: "## The teacher's notes", none: "(Write your notes here.)", list: "## The questions", rules: "## Rules", shape: "## Form of the reply",
    sec: s => `[${s}]`, head: s => `Heading: ${s}`, q: (n, s) => `Q${n}: ${s || "(untitled)"}`, set: k => `choices ${k}`, opts: (s, l) => `${s}: ${l}`, row: l => `  rows: ${l}`, also: (a, b) => `${a} (${b})`, sep: " / ", in: s => ` [${s}]`,
    lines: [
      "Use only what the notes say. Do not add anything that is not in them.",
      "stimulus: what was played in that question, for students, short and in English (120 characters at most). Examples: \"rain\", \"a telephone ringing, with noise added\"",
      "What the notes say about several questions together (\"all of B were synthetic sounds\") belongs into the stimulus of each of them.",
      "answer: the right answer to that question, only if the notes tell it, in the exact words of its choices. Otherwise, and for questions without choices, \"\".",
      "q: the number of the question (\"Q1\"). Where a question has rows and each row had its own sound, write the name of the row in row, one entry for each row; otherwise row is \"\".",
      "Leave out the questions that the notes do not mention.",
      "Never write names of people or anything that could identify a person.",
    ],
    json: "Reply with JSON of this form only.", block: "Reply with JSON of this form only, in one code block.", unsure: "If you cannot tell which question a part of the notes belongs to, ask me before writing the JSON.",
    sample: [{ q: "Q3", row: "", stimulus: "rain", answer: "Rain" }, { q: "Q5", row: "No. 1", stimulus: "a pure tone (1000 Hz)", answer: "" }],
  },
};
const words = lang => W[lang === "en" ? "en" : "ja"];
const cut = (s, n) => { const x = [...clean(s)]; return x.length > n ? x.slice(0, n - 1).join("") + "…" : x.join(""); };

/** The questions as they stand on the results page (Q1, Q2 …), with their rows and choices. Choices that several questions share are written once. */
function listText(form, w) {
  const all = targetsOf(form), labels = x => x.opts.map(o => cut(o.label, 40)).join(w.sep), sets = new Map(), out = [], shared = [];
  for (const x of all) if (x.opts.length) sets.set(labels(x), (sets.get(labels(x)) || 0) + 1);
  const names = new Map([...sets].filter(([, n]) => n > 1).map(([l], i) => [l, w.set(i < 26 ? String.fromCharCode(65 + i) : String(i + 1))]));
  let sec = null, head = null;
  for (const x of all) {
    if (x.row) continue;
    if (x.sec.id !== sec) { sec = x.sec.id; head = null; if (x.sec.id && x.sec.title) out.push(w.sec(cut(x.sec.title, 60))); }
    if (x.head !== head) { head = x.head; if (head) out.push(w.head(cut(head, 60))); }
    const l = labels(x), rows = all.filter(y => y.qid === x.qid && y !== x);
    out.push(w.q(x.no, cut(x.title, 80)) + (!l ? "" : w.in(names.get(l) || w.opts(w.set("").trim(), l))));
    if (rows.length) out.push(w.row(rows.map(r => (r.names.length ? w.also(cut(r.row, 40), cut(r.names[0], 40)) : cut(r.row, 40))).join(w.sep)));
  }
  for (const [l, name] of names) shared.push(w.opts(name, l));
  return [...out, ...(shared.length ? ["", ...shared] : [])].join("\n");
}
const shapeText = w => `{\n  "stimuli": [\n${w.sample.map(x => "    " + JSON.stringify(x).replace(/":/g, "\": ").replace(/,"/g, ", \"").replace(/^\{/, "{ ").replace(/\}$/, " }")).join(",\n")}\n  ]\n}`;
const request = (form, memo, w, ...end) => [w.list, listText(form, w), "", w.memo, cleanMemo(memo) || w.none, "", w.rules, ...w.lines.map(l => "- " + l), "", w.shape, ...end].join("\n");

/** For the model of this server: messages, and the form of the reply (response_format). */
export function aiMessages(form, memo, lang) {
  const w = words(lang);
  return [{ role: "system", content: w.role }, { role: "user", content: request(form, memo, w, w.json, shapeText(w)) }];
}
export const REPLY = {
  type: "json_schema",
  json_schema: {
    type: "object",
    properties: {
      stimuli: {
        type: "array",
        items: { type: "object", properties: { q: { type: "string" }, row: { type: "string" }, stimulus: { type: "string" }, answer: { type: "string" } }, required: ["q", "row", "stimulus", "answer"] },
      },
    },
    required: ["stimuli"],
  },
};
/** For any other AI: the text that the teacher copies. */
export function askText(form, memo, lang) {
  const w = words(lang);
  return [w.ask, "", request(form, memo, w, w.block, "", "```json", shapeText(w), "```", "", w.unsure)].join("\n");
}
/** Has the request itself been pasted, in place of the reply? (It has an example in the form of a reply.) */
export const isAsk = text => Object.values(W).some(w => [w.list, w.rules, w.shape].every(s => String(text).includes(s)));

// ---------------------------------------------------------------- the reply

const NAMES = { q: ["q", "question", "no", "number", "設問", "質問"], row: ["row", "行"], stimulus: ["stimulus", "sound", "played", "description", "text", "音の説明", "説明"], answer: ["answer", "correct", "right", "正解"] };
const take = (o, k) => { const f = NAMES[k].find(x => own(o, x) && o[x] != null); return f ? o[f] : null; };
const textOf = v => (typeof v === "string" || (typeof v === "number" && Number.isFinite(v)) ? String(v) : "");
const only = l => (l.length === 1 ? l[0] : null);
/** The one of these names that is meant by s: the same, else the only one that it is a part of (「1番」 for 「① 1番」, not for 「11番」). */
function named(list, namesOf, s) {
  const k = norm(s);
  if (!k) return null;
  return list.find(x => namesOf(x).some(n => norm(n) === k)) || only(list.filter(x => k.length > 1 && namesOf(x).some(n => { const i = norm(n).indexOf(k); return i >= 0 && !(/^\d/.test(k) && /\d$/.test(norm(n).slice(0, i))); })));
}
const rowNames = r => [r.row, ...r.names, ...r.names.map(n => r.row + n), ...r.names.map(n => `${r.row}（${n}）`)];

/** The right answers that are meant, by the words of the choices (or their ids). 「わからない」 is not one: an AI writes it when it does not know. */
const UNSURE = /^(わからない|分からない|わかりません|分かりません|不明|(i)?(don'?t|donot)know|notsure|unsure)$/;
const sure = opts => opts.filter(o => norm(o.label) && !UNSURE.test(norm(o.label)));
/** The choices that are named within a text; not 「鐘」 where it only stands in 「教会の鐘」, another one of them. */
function insideOf(opts, s) {
  const k = norm(s), some = sure(opts).filter(o => norm(o.label).length > 1 && k.includes(norm(o.label)));
  return some.filter(o => !some.some(p => norm(p.label).length > norm(o.label).length && norm(p.label).includes(norm(o.label))));
}
function choiceIn(opts, s) {
  const k = norm(s), some = sure(opts);
  if (!k) return null;
  const same = some.find(o => norm(o.label) === k) || some.find(o => o.id === String(s).trim()), inside = insideOf(opts, s);
  if (same) return same.id;
  if (inside.length) return inside.length === 1 ? inside[0].id : null;                   // not two different ones
  const part = k.length > 1 || /^[一-龯]$/.test(k) ? only(some.filter(o => norm(o.label).includes(k))) : null;
  return part ? part.id : null;
}
function answersIn(x, v) {
  if (!x.opts.length || x.known.length) return [];
  const list = (Array.isArray(v) ? v : [v]).map(textOf).filter(Boolean);
  if (!x.many) return list.slice(0, 1).map(s => choiceIn(x.opts, s)).filter(Boolean);
  const parts = list.flatMap(s => (x.opts.some(o => norm(o.label) === norm(s)) ? [s] : s.split(/[、,，;；/／]/)));
  return [...new Set(parts.flatMap(s => { const one = choiceIn(x.opts, s); return one ? [one] : insideOf(x.opts, s).map(o => o.id); }))];           // 「ピアノとフルート」: both
}

/** Words of a text that stand neither in the notes nor in the question: the teacher should look at them. */
const PLAIN_KANJI = "音声鳴", PLAIN = new Set(["the", "and", "with", "sound", "sounds", "played", "playing", "from", "that", "this", "then"]);
function freshIn(text, known) {
  const have = known.normalize("NFKC").toLowerCase(), numbers = new Set(have.match(/\d+(?:\.\d+)?/g) || []), out = [];
  for (const [word] of text.normalize("NFKC").matchAll(/[ァ-ヴー]{2,}|[一-龯々]+|[a-z]{3,}|\d+(?:\.\d+)?/gi)) {
    const w = word.toLowerCase();
    if (/^\d/.test(w) ? numbers.has(w) : have.includes(w)) continue;
    if (/^[一-龯々]/.test(w) && [...w].every(c => PLAIN_KANJI.includes(c) || have.includes(c))) continue;
    if (/^[a-z]/.test(w) && (PLAIN.has(w) || have.includes(w.slice(0, 4)))) continue;
    if (!out.includes(word)) out.push(word);
  }
  return out.slice(0, 3);
}
const knownOf = (x, memo) => [memo, x.title, x.row, ...x.names, x.head, x.sec.title, ...x.opts.map(o => o.label)].join("\n");

/**
 * A reply as proposals for this questionnaire; null when it has no list of them. What it says about a question that is not
 * here is left out and named in `unknown`; an answer that is not among the choices is left out.
 * memo: the notes it was made from; then fresh has the words that are not in them.
 */
export function readReply(form, value, { memo = "" } = {}) {
  const all = targetsOf(form), whole = all.filter(x => !x.id.includes(".")), rowsOf = x => all.filter(r => r.qid === x.qid && r !== x);
  const questionOf = v => {
    const s = textOf(v), m = norm(s).match(/^(?:q|問|設問|質問|no\.?|#)?(\d{1,3})[.:]?$/);
    return (m && whole.find(x => x.no === Number(m[1]))) || whole.find(x => x.id === s.trim()) || named(whole, x => [x.title], s);
  };
  let list = Array.isArray(value) ? value : null;
  if (!list && isObj(value)) {
    const inner = ["stimuli", "items", "questions", "results"].map(k => value[k]).find(v => v && typeof v === "object") || value;
    // { "Q4": "水を注ぐ音", … } says the same
    list = Array.isArray(inner) ? inner : Object.keys(inner).some(questionOf) ? Object.entries(inner).map(([q, x]) => (isObj(x) && NAMES.stimulus.some(k => own(x, k)) ? { q, ...x } : { q, stimulus: x })) : null;
  }
  if (!list) return null;
  const found = new Map(), unknown = [];
  const add = (x, text, answer) => {
    const was = found.get(x.id), next = { id: x.id, stimulus: cleanStimulus(textOf(text)), answer: answersIn(x, answer) };
    if (!next.stimulus && !next.answer.length) return;
    found.set(x.id, was ? { ...was, stimulus: was.stimulus || next.stimulus, answer: was.answer.length ? was.answer : next.answer } : next);
  };
  for (const e of list) {
    if (!isObj(e)) continue;
    const direct = all.find(x => x.id === textOf(e.id).trim()), x = direct ? whole.find(y => y.qid === direct.qid) : questionOf(take(e, "q") ?? e.id), rows = x ? rowsOf(x) : [];
    const name = [textOf(take(e, "q") ?? e.id), textOf(take(e, "row"))].filter(Boolean).join(" ").slice(0, 60), text = take(e, "stimulus"), row = textOf(take(e, "row")).trim();
    const rowOf = s => rows.find(r => r.id === `${x.qid}.${String(s).trim()}`) || named(rows, rowNames, s) || (/^\d{1,2}$/.test(norm(s)) ? rows[Number(norm(s)) - 1] : null) || null;
    if (!x) { if (name) unknown.push(name); continue; }
    if (direct && direct !== x) add(direct, text, null);
    else if (rows.length && Array.isArray(text)) text.slice(0, rows.length).forEach((s, i) => add(rows[i], s, null));
    else if (rows.length && isObj(text)) for (const [k, s] of Object.entries(text)) { const r = rowOf(k); if (r) add(r, s, null); else unknown.push(`${name} ${k}`.slice(0, 60)); }
    else if (rows.length && row) { const r = rowOf(row); if (r) add(r, text, null); else unknown.push(name); }
    else add(x, text, take(e, "answer"));
  }
  const at = new Map(all.map((x, i) => [x.id, i]));
  return {
    items: [...found.values()].sort((a, b) => at.get(a.id) - at.get(b.id)).map(i => ({ ...i, fresh: memo ? freshIn(i.stimulus, knownOf(all[at.get(i.id)], memo)) : [] })),
    unknown: [...new Set(unknown)],
  };
}

// ---------------------------------------------------------------- notes with numbers, without an AI

const RING = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const digits = s => Number(s.normalize("NFKC"));
/** The numbers in a line: [{ from, to, kind: "q" (Q4, 問4) | "no" (4番, No. 4, or 4. at its start) | "ring" (④), n }] */
function marksIn(line) {
  const out = [], first = line.match(/^[\s・*–-]*[(（]?([0-9０-９]{1,3})\s*[)）.．:：、](?![0-9０-９])/);
  if (first) out.push({ from: 0, to: first[0].length, kind: "no", n: digits(first[1]) });
  for (const m of line.matchAll(/(?:\bQ|[Ｑ問])\s*([0-9０-９]{1,3})(?![0-9０-９]|\s*番)|([0-9０-９]{1,3})\s*番目?|(?:\b(?:No\.?|Sound|Trial|Item)|[#＃])\s*([0-9０-９]{1,3})(?![0-9０-９]|\s*番)|([①-⑳])/gi)) {
    if (first && m.index < first[0].length) continue;
    out.push({ from: m.index, to: m.index + m[0].length, kind: m[1] ? "q" : m[4] ? "ring" : "no", n: m[4] ? RING.indexOf(m[4]) + 1 : digits(m[1] || m[2] || m[3]) });
  }
  return out;
}
/** What stands after a number, without what joins them. A bracket that opens or closes outside is not part of it. */
function bare(s) {
  let x = s.replace(/^[\s:：=＝→・、,，.．)）–-]+/, "").replace(/[\s、,，;；/／。・|｜….]+$/, "").replace(/^「([^「」]*)」$/, "$1");
  const n = c => x.split(c).length - 1;
  if (n("（") + n("(") > n("）") + n(")")) x = x.replace(/[（(][^（(]*$/, m => (m.length > 1 ? m : ""));
  if (n("（") + n("(") < n("）") + n(")")) x = x.replace(/[）)]$/, "");
  return x.trim();
}
/** The number in its name: 「① 1番」 → { no: 1, ring: 1 }. group: the ring of its name or of the heading above it */
function numberOf(x) {
  const name = x.row || x.title, nos = [...name.matchAll(/([0-9０-９]{1,3})\s*番/g)].pop(), other = name.match(/^\s*[(（]?([0-9０-９]{1,3})\s*[)）.．:：]/) || name.match(/([0-9０-９]{1,3})\s*$/);
  const ring = s => { const m = s.match(/[①-⑳]/); return m ? RING.indexOf(m[0]) + 1 : 0; };
  return { no: nos || other ? digits((nos || other)[1]) : 0, ring: ring(name), group: ring(name) || ring(x.head) };
}

/**
 * Proposals from notes whose lines or parts are numbered like the questions (「① 1番 水を注ぐ、2番 缶を開ける」). Only what can
 * belong to one question alone: with the same number in two places, the one whose choices (or section) the notes name.
 * A remark on a group (「②は雑音駆動音声」) goes to each of its questions.
 */
export function draftFrom(form, memo) {
  const all = targetsOf(form).map(x => ({ ...x, by: numberOf(x) })), secs = [...new Map(all.filter(x => norm(x.sec.title).length > 1).map(x => [x.sec.id, x.sec])).values()];
  const found = new Map(), remarks = new Map();
  let sec = null, group = 0, last = null;                   // last: a number at the end of a line, with its text on the next one
  function take1(m, rest) {
    const text = bare(rest.replace(/^\s*[はが](?=\s)/, "").replace(/^は(?=.{2})/, s => (all.some(x => x.opts.some(o => norm(o.label) === norm(bare(rest)))) ? s : "")));       // 「1番はニワトリ」, but 「1番 はと」
    if (m.kind === "ring") {
      group = m.n;
      if (!all.some(x => x.by.ring === m.n && !x.by.no)) {   // the name of a group: 「① 1番 …」, or a remark on it
        if (text && /^\s*(は|[:：=＝])/.test(rest) && all.some(x => x.by.group === m.n)) remarks.set(m.n, text);
        return;
      }
    }
    if (!text) return;
    let some = all.filter(x => (m.kind === "q" ? x.no === m.n && !x.row : m.kind === "ring" ? x.by.ring === m.n && !x.by.no : x.by.no === m.n));
    const fits = x => !!choiceIn(x.opts, text) || x.names.some(n => norm(n) === norm(text));
    if (!some.length && m.kind === "no") some = all.filter(x => x.no === m.n && !x.row && fits(x));
    for (const ok of [x => x.sec.id === sec, fits, x => !!group && x.by.group === group]) if (some.length > 1 && some.some(ok)) some = some.filter(ok);
    const x = only(some);
    if (x && !found.has(x.id)) found.set(x.id, text);
  }
  for (const line of cleanMemo(memo).split("\n")) {
    const marks = marksIn(line), before = norm(marks.length ? line.slice(0, marks[0].from) : line), here = secs.find(s => before.includes(norm(s.title)));
    if (here) { sec = here.id; group = 0; }
    if (last && !marks.length && line.trim() && !here) take1(last, line);
    if (line.trim()) last = null;
    marks.forEach((m, i) => {
      const rest = line.slice(m.to, i + 1 < marks.length ? marks[i + 1].from : undefined);
      take1(m, rest);
      if (i === marks.length - 1 && !bare(rest)) last = m;
    });
  }
  return all.filter(x => found.has(x.id)).map(x => {
    const text = found.get(x.id), more = remarks.get(x.by.group);
    return { id: x.id, stimulus: cleanStimulus(more && !norm(text).includes(norm(more)) ? `${text}（${more}）` : text), answer: answersIn(x, text), fresh: [] };
  }).filter(i => i.stimulus);
}

// どんな音だったか, for many questions at once: what was played in each of them, taken from a teacher's notes on the slides or
// on the right answers (「1番 水を注ぐ、2番 缶を開ける …」). The notes are read by the AI of this server (server/src/index.js),
// by any other AI (the teacher copies a request and pastes the reply), by an agent on the page (js/survey/results-agent.js),
// and, where they are numbered like the questions, without one. What comes back is only a proposal: it is checked here against
// the questions and the notes, and the teacher sees it in a table before anything changes (js/survey/stimulus-card.js).
// No answers of students are in anything here.
//   targetsOf(form) → what can have a note, and a right answer: every question, and every row of a grid
//   aiMessages(form, memo, lang), REPLY → the request to the model of this server, and the form of its reply
//   askText(form, memo, lang) → the same request, to be copied into another AI; isAsk(text): is it this one?
//   readReply(form, value, { memo, strict }) → { items: [{ id, stimulus, answer: [option id, …], fresh: [word, …] }], unknown } or null
//   draftFrom(form, memo, about) → items of the same shape, from the numbers in the notes; about: the only question they speak of
// No DOM code: the Worker, the trial server, the page and the tests use it.

import { cleanBlock, cleanStimulus, namedPages, normAnswer, questions } from "./form.js";
import { choiceSaid, onlySays, withoutArrows } from "./rights.js";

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
 *     called in the results), said (its note in the questionnaire), opts, many, known, sec: { id, title, own }, head }
 *   opts: the choices of which one (many: several) can be right, of a row those of its grid; known: the right ones, where a
 *   quiz has them already;
 *   sec: its page; own: it has a name of its own (else title is that of the survey);
 *   head: the heading (a text item) that it stands under
 */
export function targetsOf(form) {
  const nos = new Map(questions(form).map((q, i) => [q.id, i + 1])), quiz = !!(form.quiz && form.quiz.on), out = [];
  for (const s of namedPages(form)) {
    const sec = { id: s.id, title: clean(s.title), own: s.own };
    let head = "";
    for (const q of s.items) {
      if (q.type === "text") { head = clean(q.title) || head; continue; }
      if (!nos.has(q.id)) continue;
      const pick = ["radio", "dropdown", "checkbox"].includes(q.type), at = { qid: q.id, no: nos.get(q.id), title: clean(q.title), sec, head };
      out.push({ ...at, id: q.id, row: "", names: [], said: q.stimulus || "", opts: pick ? q.options : [], many: q.type === "checkbox", known: pick && quiz && q.key && q.key.answer != null ? [].concat(q.key.answer) : [] });
      const keys = quiz && q.key && isObj(q.key.answer) ? q.key.answer : {};
      for (const r of q.rows || []) {
        const other = clean(((q.resRows || []).find(x => x.id === r.id) || {}).label);
        out.push({ ...at, id: `${q.id}.${r.id}`, row: clean(r.label), names: other && other !== clean(r.label) ? [other] : [], said: r.stimulus || "", opts: q.cols || [], many: q.type === "checkgrid", known: keys[r.id] != null ? [].concat(keys[r.id]) : [] });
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
      "stimulus：その設問で流した音の説明です。学生向けに短く、日本語で書いてください（長くても80字）。設問の番号は入れないでください。例：「雨の音」「電話のベル（左耳だけ）」",
      "いくつかの設問に共通する説明は、周波数などの条件も省かずに、あてはまる設問すべての stimulus に入れてください。例：メモに「1番と2番は女性の声」「2番は逆再生」とあれば、2番は「女性の声（逆再生）」です。",
      "answer：その設問の正解です。メモから分かる場合だけ、選択肢の言葉を、訳さずにそのまま書いてください。分からない場合や、選択肢がない設問では \"\" にしてください。",
      "q：設問の番号（\"Q1\" など）です。行のある設問で、行ごとに音が違う場合は、row に行の名前を書き、1行ずつ分けてください。それ以外では row を \"\" にしてください。",
      "メモの「3番」は、Q3 ではなく、名前に「3番」とある設問や行のことです（名前に番号がない場合は、順番で考えてください）。",
      "メモに出てこない設問は、入れないでください。設問の文や選択肢から推測して埋めないでください。",
      "人の名前など、個人が分かる内容は書かないでください。",
    ],
    rowAnswer: "行のある設問の answer は、その行の正解です。聞こえ方だけをたずねるなど、正解が決まっていない設問では \"\" にしてください。",
    from: "from：根拠にしたメモの部分を、メモの言葉のまま短く書き写してください（番号があれば、番号も）。書き写せる部分がない設問は、入れないでください。",
    json: "次の形の JSON だけを返してください。", block: "次の形の JSON だけを、1つのコードブロックで返してください。", unsure: "どの設問のことか分からない部分がある場合は、JSON を作る前に質問してください。",
    sample: [{ q: "Q3", row: "", from: "3番 雨", stimulus: "雨の音", answer: "雨" }, { q: "Q5", row: "1番", from: "1番は1000 Hzの純音", stimulus: "純音（1000 Hz）", answer: "" }],
  },
  en: {
    role: "You help a university teacher to hand out the results of a survey that was used in class. From the teacher's notes you write what was played in each question.",
    ask: "From the teacher's notes, write what was played (or shown) in each question of this survey. The texts will stand under the figures of the results that students get.",
    memo: "## The teacher's notes", none: "(Write your notes here.)", list: "## The questions", rules: "## Rules", shape: "## Form of the reply",
    sec: s => `[${s}]`, head: s => `Heading: ${s}`, q: (n, s) => `Q${n}: ${s || "(untitled)"}`, set: k => `choices ${k}`, opts: (s, l) => `${s}: ${l}`, row: l => `  rows: ${l}`, also: (a, b) => `${a} (${b})`, sep: " / ", in: s => ` [${s}]`,
    lines: [
      "Use only what the notes say. Do not add anything that is not in them.",
      "stimulus: what was played in that question, for students, short and in English (120 characters at most), without the number of the question. Examples: \"rain\", \"a telephone ringing (left ear only)\"",
      "What the notes say about several questions together belongs into the stimulus of each of them, with details such as frequencies. Example: with \"1 and 2 were a woman's voice\" and \"2 was played backwards\" in the notes, 2 is \"a woman's voice, played backwards\".",
      "answer: the right answer to that question, only if the notes tell it, in the exact words of its choices (not translated). Otherwise, and for questions without choices, \"\".",
      "q: the number of the question (\"Q1\"). Where a question has rows and each row had its own sound, write the name of the row in row, one entry for each row; otherwise row is \"\".",
      "\"No. 3\" in the notes means the question or the row with this number in its name, not Q3. (Where the names have no numbers, go by the order.)",
      "Leave out the questions that the notes do not mention. Do not guess from the questions or their choices.",
      "Never write names of people or anything that could identify a person.",
    ],
    rowAnswer: "Where a question has rows, answer is the right answer of that row. A question that has none, such as one that only asks how something sounded, gets \"\".",
    from: "from: the part of the notes that this rests on, copied word by word, short, with its number if there is one. Leave out a question for which there is nothing to copy.",
    json: "Reply with JSON of this form only.", block: "Reply with JSON of this form only, in one code block.", unsure: "If you cannot tell which question a part of the notes belongs to, ask me before writing the JSON.",
    sample: [{ q: "Q3", row: "", from: "3 rain", stimulus: "rain", answer: "Rain" }, { q: "Q5", row: "No. 1", from: "no. 1 was a 1000 Hz pure tone", stimulus: "a pure tone (1000 Hz)", answer: "" }],
  },
};
const words = lang => W[lang === "en" ? "en" : "ja"];
const cut = (s, n) => { const x = [...clean(s)]; return x.length > n ? x.slice(0, n - 1).join("") + "…" : x.join(""); };

/** The questions as they stand on the results page (Q1, Q2 …), with their rows and choices. Choices that several questions share are written once.
 *  cols: the columns of the grids, too, one of which may be the right answer of a row. */
function listText(form, w, cols) {
  const all = targetsOf(form), under = x => all.filter(y => y.qid === x.qid && y !== x), sets = new Map(), out = [], shared = [];
  const labels = x => ((cols && under(x)[0]) || x).opts.map(o => cut(o.label, 40)).join(w.sep);
  for (const x of all) if (!x.row && labels(x)) sets.set(labels(x), (sets.get(labels(x)) || 0) + 1);
  const names = new Map([...sets].filter(([, n]) => n > 1).map(([l], i) => [l, w.set(i < 26 ? String.fromCharCode(65 + i) : String(i + 1))]));
  let sec = null, head = null;
  for (const x of all) {
    if (x.row) continue;
    if (x.sec.id !== sec) { sec = x.sec.id; head = null; if (x.sec.own) out.push(w.sec(cut(x.sec.title, 60))); }
    if (x.head !== head) { head = x.head; if (head) out.push(w.head(cut(head, 60))); }
    const l = labels(x), rows = under(x);
    out.push(w.q(x.no, cut(x.title, 80)) + (!l ? "" : w.in(names.get(l) || w.opts(w.set("").trim(), l))));
    if (rows.length) out.push(w.row(rows.map(r => (r.names.length ? w.also(cut(r.row, 40), cut(r.names[0], 40)) : cut(r.row, 40))).join(w.sep)));
  }
  for (const [l, name] of names) shared.push(w.opts(name, l));
  return [...out, ...(shared.length ? ["", ...shared] : [])].join("\n");
}
/** quote: with the part of the notes that each proposal rests on. Asked of the model of this server, which tends to fill what it finds nothing about. */
const shapeText = (w, quote) => `{\n  "stimuli": [\n${w.sample.map(({ from, ...x }) => (quote ? { q: x.q, row: x.row, from, ...x } : x)).map(x => "    " + JSON.stringify(x).replace(/":/g, "\": ").replace(/,"/g, ", \"").replace(/^\{/, "{ ").replace(/\}$/, " }")).join(",\n")}\n  ]\n}`;
const request = (list, memo, w, lines, ...end) => [w.list, list, "", w.memo, cleanMemo(memo) || w.none, "", w.rules, ...lines.map(l => "- " + l), "", w.shape, ...end].join("\n");

/** For the model of this server: messages, and the form of the reply (response_format). It is not asked for the right answers of
 *  rows, and gets no columns of grids: with them it made some up where the notes have none (「短い純音」: 途切れて聞こえた), and
 *  took less from the notes. Rows get theirs from the notes themselves (draftFrom), or where a text names one (answerSaid). */
export function aiMessages(form, memo, lang) {
  const w = words(lang);
  return [{ role: "system", content: w.role }, { role: "user", content: request(listText(form, w), memo, w, [w.lines[0], w.from, ...w.lines.slice(1)], w.json, shapeText(w, true)) }];
}
export const REPLY = {
  type: "json_schema",
  json_schema: {
    type: "object",
    properties: {
      stimuli: {
        type: "array",
        items: { type: "object", properties: { q: { type: "string" }, row: { type: "string" }, from: { type: "string" }, stimulus: { type: "string" }, answer: { type: "string" } }, required: ["q", "row", "from", "stimulus", "answer"] },
      },
    },
    required: ["stimuli"],
  },
};
/** For any other AI: the text that the teacher copies. */
export function askText(form, memo, lang) {
  const w = words(lang), rows = targetsOf(form).some(x => x.row && x.opts.length), lines = rows ? [...w.lines.slice(0, 4), w.rowAnswer, ...w.lines.slice(4)] : w.lines;
  return [w.ask, "", request(listText(form, w, true), memo, w, lines, w.block, "", "```json", shapeText(w), "```", "", w.unsure)].join("\n");
}
/** Has the request itself been pasted, in place of the reply? (It has an example in the form of a reply.) */
export const isAsk = text => Object.values(W).some(w => [w.list, w.rules, w.shape].every(s => String(text).includes(s)));

// ---------------------------------------------------------------- the reply

const NAMES = { q: ["q", "question", "no", "number", "設問", "質問"], row: ["row", "行"], stimulus: ["stimulus", "sound", "played", "description", "text", "音の説明", "説明"], answer: ["answer", "correct", "right", "正解"], from: ["from"] };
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
  const part = (k.length > 1 || /^[一-龯]$/.test(k)) && !plainWord(k) ? only(some.filter(o => norm(o.label).includes(k))) : null;
  return part ? part.id : null;
}
/** 「大　上」, 「中（下）」: the start of only one of the choices, as a word of its own. */
function shortOf(opts, s) {
  const some = sure(opts), begins = p => ((p.length > 1 || /^[一-龯]$/.test(p)) && !plainWord(p) ? some.filter(o => norm(o.label) !== p && norm(o.label).startsWith(p)) : []);
  const hits = s.split(/[\s・、,，/／（）()]+/).map(p => begins(norm(p))).filter(h => h.length);
  return hits.length && hits.every(h => h.length === 1 && h[0] === hits[0][0]) ? hits[0][0].id : null;
}
function answersIn(x, v) {
  if (!x.opts.length || x.known.length) return [];
  const list = (Array.isArray(v) ? v : [v]).map(textOf).filter(Boolean);
  if (!x.many) return list.slice(0, 1).map(s => choiceIn(x.opts, s) || choiceSaid(s, sure(x.opts)) || (x.row ? shortOf(x.opts, s) : null)).filter(Boolean);
  const parts = list.flatMap(s => (x.opts.some(o => norm(o.label) === norm(s)) ? [s] : s.split(/[、,，;；/／]/)));
  return [...new Set(parts.flatMap(s => { const one = choiceIn(x.opts, s); return one ? [one] : insideOf(x.opts, s).map(o => o.id); }))];           // 「ピアノとフルート」: both
}
/** The same, for an answer that a reply gives beside a text; said in other words, or in another language, it is the choice that the text names. */
function answersBy(x, v, text) {
  const list = (Array.isArray(v) ? v : [v]).map(textOf).filter(s => norm(s)), found = answersIn(x, v);
  if (found.length || !list.length || x.known.length || list.some(s => UNSURE.test(norm(s)) || insideOf(x.opts, s).length > 1)) return found;
  const inText = insideOf(x.opts, text);
  return x.many || inText.length === 1 ? inText.map(o => o.id) : [];
}
/** The right answer to a row of a grid as its text tells it: 「大・上がる」 is 上がった. For a proposal that has only the text. */
export const answerSaid = (x, text) => (x.row && !x.known.length ? answersIn(x, text) : []);

/** The words that carry a text: runs of kanji or katakana, words of letters, numbers. */
const wordsIn = s => [...new Set([...s.normalize("NFKC").matchAll(/[ァ-ヴー]{2,}|[一-龯々]+|[a-z]{3,}|\d+(?:\.\d+)?/gi)].map(m => m[0]))];
const PLAIN_KANJI = "音声鳴", PLAIN = new Set(["the", "and", "with", "sound", "sounds", "played", "playing", "from", "that", "this", "then", "being", "are", "was", "were", "into"]);
const plainWord = w => PLAIN.has(w.toLowerCase()) || [...w].every(c => PLAIN_KANJI.includes(c));
/** Is this word in the text? 「水音」 is where 「水の音」 is, "poured" where "pouring" is. */
function wordsOf(text) {
  const have = text.normalize("NFKC").toLowerCase(), numbers = new Set(have.match(/\d+(?:\.\d+)?/g) || []);
  return word => {
    const w = word.toLowerCase();
    if (/^\d/.test(w)) return numbers.has(w);
    return have.includes(w) || (/^[一-龯々]/.test(w) ? [...w].every(c => PLAIN_KANJI.includes(c) || have.includes(c)) : /^[a-z]/.test(w) && have.includes(w.slice(0, 4)));
  };
}
/** Words of a text that stand neither in the notes nor in the question: the teacher should look at them. */
const freshIn = (text, known) => { const has = wordsOf(known); return wordsIn(text).filter(w => !has(w) && !plainWord(w)).slice(0, 3); };
/** For comparing word by word: words of letters, numbers, and pairs of kana and kanji that stand side by side. */
const piecesOf = s => (s.normalize("NFKC").toLowerCase().match(/[a-z]+|\d+|[ぁ-ヶー一-龯々]+/g) || []).flatMap(r => (/^[a-z\d]|^.$/.test(r) ? [r] : [...r].slice(1).map((c, i) => r[i] + c)));
/**
 * Does a proposal rest on the notes? A model that finds nothing about a question may fill it from its choices, and even mark
 * a right answer; and it may take 「②の1番」 for 「① 1番」. So these must hold:
 *   - half of its words, at least, are in the notes (where these are written in the same script);
 *   - what it says it has copied from there (from) is there, and a number or a ring in it is that of this question;
 *   - by the numbers in the notes (said: numbered()), what it has copied does not belong to another question;
 *   - and it says more than the name of the section (「音韻修復の音」).
 */
function restsOn(memo, { all, said }, x, text, from) {
  const share = (l, ok, least) => l.filter(ok).length >= l.length * least, there = new Set(piecesOf(memo));
  if ([x.sec.title, x.head].flatMap(calledIn).includes(norm(text).replace(/の?(?:音声?|刺激|sounds?)$/, ""))) return false;
  const notes = memo.normalize("NFKC").replace(/\d+\s*番目?|第\s*\d+\s*回|問\s*\d+/g, " "), script = w => (/^[a-z]/i.test(w) ? /[a-z]{3}/i : /[ぁ-ヴ一-龯]/);
  if (!share(wordsIn(text).filter(w => !plainWord(w) && !/^\d/.test(w) && script(w).test(notes)), wordsOf(memo), 0.5) || !share(piecesOf(from), p => there.has(p), 0.7)) return false;

  const by = numberOf(x), marks = saidIn(from), rings = marks.filter(m => m.kind === "ring"), numbers = marks.filter(m => m.kind !== "ring");
  const nos = by.no && (x.row || !all.some(y => y.row && y.qid === x.qid)) ? [by.no, groupOf(all, x).findIndex(y => y.id === x.id) + 1] : [];       // (of a question with rows: any)
  if (rings.length && by.group && !rings.some(m => m.ns[0] === by.group)) return false;
  if (numbers.length && !numbers.some(m => (m.kind === "q" ? m.ns.includes(x.no) : !nos.length || m.ns.some(n => nos.includes(n))))) return false;

  const alike = (a, b) => !!a && !!b && (a.includes(b) || b.includes(a));
  const at = numbers.flatMap(m => said.filter(s => s.at && s.kind === m.kind && m.ns.includes(s.n) && alike(norm(s.text), norm(bare(m.rest)))).map(s => s.at));
  return !at.length || at.some(y => y.id === x.id || (!x.row && y.qid === x.qid));
}
const knownOf = (x, memo) => [memo, x.title, x.row, ...x.names, x.head, x.sec.title, ...x.opts.map(o => o.label)].join("\n");

/**
 * A reply as proposals for this questionnaire; null when it has no list of them. What it says about a question that is not
 * here is left out and named in `unknown`; an answer that is not among the choices is left out.
 * memo: the notes it was made from; then fresh has the words that are not in them.
 * strict: they were all that it had, and what does not rest on them is left out (for the model of this server; another AI
 * may have had the slides, too).
 */
export function readReply(form, value, { memo = "", strict = false } = {}) {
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
  const found = new Map(), unknown = [], quotes = list.some(e => isObj(e) && textOf(take(e, "from")).trim()), notes = strict ? numbered(form, memo) : null;
  const add = (x, text, answer, from = "") => {
    if (text == null && answer == null) return;
    if (notes && ((quotes && !from.trim()) || !restsOn(memo, notes, x, textOf(text), from))) return;                  // (nothing copied, where others have: a guess)
    const was = found.get(x.id), next = { id: x.id, stimulus: cleanStimulus(textOf(text)), answer: answersBy(x, answer, textOf(text)) };
    if (!next.answer.length) next.answer = answerSaid(x, next.stimulus);
    if (!next.stimulus && !next.answer.length) return;
    found.set(x.id, was ? { ...was, stimulus: was.stimulus || next.stimulus, answer: was.answer.length ? was.answer : next.answer } : next);
  };
  for (const e of list) {
    if (!isObj(e)) continue;
    const direct = all.find(x => x.id === textOf(e.id).trim()), x = direct ? whole.find(y => y.qid === direct.qid) : questionOf(take(e, "q") ?? e.id), rows = x ? rowsOf(x) : [];
    const name = [textOf(take(e, "q") ?? e.id), textOf(take(e, "row"))].filter(Boolean).join(" ").slice(0, 60), text = take(e, "stimulus"), row = textOf(take(e, "row")).trim(), from = textOf(take(e, "from")), answer = take(e, "answer");
    const rowOf = s => rows.find(r => r.id === `${x.qid}.${String(s).trim()}`) || named(rows, rowNames, s) || (/^\d{1,2}$/.test(norm(s)) ? rows[Number(norm(s)) - 1] : null) || null;
    if (!x) { if (name) unknown.push(name); continue; }
    if (direct && direct !== x) add(direct, text, answer, from);
    else if (rows.length && !row && [text, answer].some(v => Array.isArray(v) || isObj(v))) {
      // The rows of a question all at once: a list of them in their order, or by their names
      for (const [v, put] of [[text, (r, s) => add(r, s, null, from)], [answer, (r, s) => add(r, null, s, from)]]) {
        if (Array.isArray(v)) v.slice(0, rows.length).forEach((s, i) => put(rows[i], s));
        else if (isObj(v)) for (const [k, s] of Object.entries(v)) { const r = rowOf(k); if (r) put(r, s); else unknown.push(`${name} ${k}`.slice(0, 60)); }
        else if (v === text) add(x, v, null, from);
      }
    } else if (rows.length && row) { const r = rowOf(row); if (r) add(r, text, answer, from); else unknown.push(name); }
    else add(x, text, answer, from);
  }
  const at = new Map(all.map((x, i) => [x.id, i]));
  return {
    items: [...found.values()].sort((a, b) => at.get(a.id) - at.get(b.id)).map(i => ({ ...i, fresh: memo ? freshIn(i.stimulus, knownOf(all[at.get(i.id)], memo)) : [] })),
    unknown: [...new Set(unknown)],
  };
}

// ---------------------------------------------------------------- notes with numbers, without an AI

const RING = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const ringIn = s => { const m = String(s || "").match(/[①-⑳]/); return m ? RING.indexOf(m[0]) + 1 : 0; };
const digits = s => Number(s.normalize("NFKC"));
const wordIn = s => (s || "").toLowerCase().replace(/s?\.?$/, "");      // "Sounds" like "sound", "No." like "no"
/** From a to b (「5〜8番」), or b alone. */
function upTo(a, b) {
  const to = digits(b), from = a ? digits(a) : to;
  return from < to && to - from < 40 ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [to];
}
const N = "([0-9０-９]{1,3})", TO = "(?:[〜～~–‐－−-]|から|to)";
const START = new RegExp(`^[\\s・*–-]*[(（]?(?:${N}\\s*[〜～~–]\\s*)?${N}\\s*[)）.．:：、](?![0-9０-９])`);
const MARK = new RegExp([
  `(?:\\bQ|[Ｑ問])\\s*(?:${N}\\s*${TO}\\s*(?:Q|[Ｑ問])?\\s*)?${N}(?![0-9０-９]|\\s*番)`,
  `(?:${N}\\s*番?\\s*${TO}\\s*)?${N}\\s*番目?`,
  `(?:\\b(No\\.?|Sounds?|Trials?|Items?)|[#＃])\\s*(?:${N}\\s*${TO}\\s*)?${N}(?![0-9０-９]|\\s*番)`,
  "([①-⑳])",
].join("|"), "gi");
/** The end of a sentence, with what comes after it. */
const ENDS = /(?:。\s*|\.\s+(?=[A-Z]))(\S.*)$/;
/**
 * What a line says of its numbers: [{ from, kind: "q" (Q4, 問4) | "no" (4番, Sound 4, or 4. at its start) | "ring" (④),
 * ns: which ones (「5〜8番」, 「Q8 to Q11」, 「1番と2番」: several), with: the word beside the number, hyphen: 「5-8番」, rest: what follows }]
 */
function saidIn(line) {
  const first = line.match(START), marks = first ? [{ from: 0, to: first[0].length, kind: "no", ns: upTo(first[1], first[2]), with: "" }] : [], out = [];
  for (const m of line.matchAll(MARK)) {
    if (first && m.index < first[0].length) continue;
    const [all, q0, q, a, b, word, c, d, ring] = m;
    marks.push({ from: m.index, to: m.index + all.length, kind: q ? "q" : ring ? "ring" : "no", ns: ring ? [ringIn(ring)] : upTo(q0 || a || c, q || b || d), with: b ? "番" : wordIn(word), hyphen: /[‐－−-]/.test(all) });
  }
  const after = i => line.slice(marks[i].to, marks[i + 1] ? marks[i + 1].from : undefined), alike = i => !!marks[i + 1] && marks[i + 1].kind === marks[i].kind && marks[i].kind !== "ring";
  const JOIN = /^\s*(?:と|や|・|&|＆|and|および|及び)\s*$/i, COMMA = /^\s*[、,，]\s*(?:(?:と|and\s)\s*)?$/i;
  /** 「1番、2番は…」: joined by a comma, too, if something is said of the last one as of its subject. Not in 「1番、2番 缶」. */
  const all = i => { while (alike(i) && (JOIN.test(after(i)) || COMMA.test(after(i)))) i++; return OF.test(after(i)); };
  let also = null;                                          // 「1番と」: what follows the next number is said of this one, too
  marks.forEach((m, i) => {
    const next = marks[i + 1], here = also ? { ...m, from: also.from, ns: [...also.ns, ...m.ns] } : m;
    const both = alike(i) && (JOIN.test(after(i)) || (COMMA.test(after(i)) && all(i)));
    let rest = after(i);
    // 「3番 雑音、後半：5番 鐘」: the words with a colon right before a number are the heading of what comes, and not about the 3番
    if (next && m.kind !== "ring") rest = rest.replace(/(^|[、,，。;；／/|｜\s])[^、,，。;；／/|｜\s]*[:：=＝→]\s*$/, (s, before, i) => (i || !OF.test(rest) ? "" : s));
    also = both ? here : null;
    if (!both) out.push({ ...here, rest });
  });
  return out;
}
/** Something is said of the number before it: 「は純音」, 「：純音」, "was a tone". */
const OF = /^\s*[)）]?\s*(?:[はがも：:=＝→]|(?:is|are|was|were|went|had|has|have)\b)/i;

// Lists of numbers, with or without 番: 「1、2、4番」, 「1番・2番と5〜7番」, "1, 2, 4 and 8"
const ONE = "(?:(?:\\bQ|[Ｑ問]|\\bNo\\.?|\\bSounds?|\\bTrials?|\\bItems?|[#＃])\\s*)?[0-9]{1,3}(?:\\s*番目?)?", SPAN = `${ONE}(?:\\s*(?:[〜～~–‐－-]|から|\\bto\\b)\\s*${ONE})?`;
const SPANS = new RegExp(SPAN, "gi"), RUNS = new RegExp(`${SPAN}(?:(?:\\s*[、,，・&＆]\\s*(?:(?:と|and\\s)\\s*)?|\\s*(?:と|や|および|及び|\\band\\b)\\s*|\\s+)${SPAN})*`, "gi");
/** Digits of the full width as the others; every place in the text stays where it was. */
const half = s => s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
/** Numbers that say how much, and not which one: 2半音, 1/4, 4分の1, 440 Hz, 第12回. The same text, with something else in their place. */
const HOW_MUCH = /第\s*[0-9]+|[0-9]+\s*分の\s*[0-9]+|[0-9]+\s*\/\s*[0-9]+|[0-9]{4,}|(?:[0-9.]+\s*[、,，・〜～~–-]\s*)*(?:[0-9]*\.[0-9]+|[0-9]+(?=\s?(?:k?hz|dbs?|ms|sec|min|ch|cents?|semitones?|octaves?|bits?)\b|[%％°つ]|(?!番)[\p{sc=Han}\p{sc=Katakana}]))/giu;
const masked = s => half(s).replace(HOW_MUCH, m => "＊".repeat(m.length));
/** 「上がったのは」, 「大：」, "went up in trials": words that wait for numbers. */
const WAITS = /\s*(?:[:：=＝→]|は|[（(]|\b(?:in|on|for|are|were|is|was)(?:\s+(?:trials?|items?|sounds?|tones?|rows?|numbers?))?)\s*$/i;
const PART = /[、,，。;；／/|｜]|\.(?=\s+[A-Z]|\s*$)/g, IS = /^\s*[)）]?\s*(?:でした|です|で|だった|だ|である)?\s*$/;
/** 「ほかは下がる音」, 「下がったのは残り」, "and down in the others": what is said of all that have not been named. */
const REST = "(?:その)?(?:(?:それ)?(?:ほか|他|以外)|残り|のこり)(?:の(?:音|番号|もの|行|設問|試行)|すべて|全て|全部)*", OTHERS = [
  new RegExp(`^\\s*(?:${REST}|あと)\\s*(?:[はがも：:=＝→]|\\s)\\s*(?:すべて|全て|全部|みな)?\\s*(\\S.*)$`), new RegExp(`^\\s*(\\S.*?)(?:の|もの|ほう|方)?\\s*[はが：:=＝→]\\s*${REST}\\s*(?:です|でした)?\\s*$`),
  /^\s*(?:and\s+)?(?:all\s+)?(?:the\s+)?(?:others?|rest)\b\s*(?:[:=]|\b(?:are|were|is|was)\b)?\s*(\S.*)$/i, /^\s*(?:and\s+)?(\S.*?)\s+(?:in|for|on)\s+(?:all\s+)?(?:the\s+)?(?:others?|rest)[\s.]*$/i,
];
/** … and what says nothing about them. */
const LATER = /^(?:以下)?(?:省略|略|同じ|同様|同上|未定|不明|なし|無し|後日|次回|あとで|the same|omitted|unknown|tba)$/i;
/** Before them, where only a space stands (「上がった：1、2　下がった：その他」), and between numbers without one (「1番2番4番」). */
const APART = new RegExp(`(番目?)(?=[0-9０-９]{1,3}\\s*番)|(番目?|[0-9０-９])\\s+(?=(?:[^\\s0-9０-９、,，。;；／/|｜]+\\s*[はが：:=＝→]\\s*)?${REST})`, "g");
/** What is said of the class, and not of what was played: 「上がったと答えた人が多かった」, 「間違えやすい」. */
const OF_CLASS = /と(?:答え|回答|感じ)|(?:人|学生|間違い|誤答|正答)[がはも]|(?:正答|誤答)率|間違え|難し|迷[いっう]|\b(?:people|students?|answered|said|chose|wrong(?:ly)?|mistakes?|errors?|hard|difficult|confus\w*)\b/i;
/** Words that say that answers follow, and name none. */
const ANSWER = /^(?:の)?(?:正解|正答|答え?|こたえ|解答|正しい答え|(?:right|correct)?\s*answers?|key)$/i;

/** 「1、2、4番」, "Trials 1, 2 and 4", 「Q4、5、6は」: the word that says what the numbers are beside each of them (「1番、2番、4番」). */
const LIST_NO = "[0-9０-９]{1,3}(?:\\s*(?:to|[〜～~–-])\\s*[0-9０-９]{1,3})?", BESIDE = new RegExp(`(\\b(?:Trial|Sound|Item)s?\\s+|\\bQ|[Ｑ問])((?:${LIST_NO}\\s*(?:[、,，・&＆]\\s*(?:and\\s+)?|and\\s+))+${LIST_NO})(?=\\s*(?:[はがも：:=＝→]|(?:is|are|was|were|went|had|has|have)\\b))`, "gi");
const spelled = line => line.replace(/(?:[0-9０-９]{1,3}\s*[、,，・]\s*)+(?=[0-9０-９]{1,3}\s*番)/g, m => m.replace(/[0-9０-９]+/g, "$&番"))
  .replace(BESIDE, (_, word, list) => list.replace(new RegExp(LIST_NO, "gi"), n => word.replace(/s?\s+$/, " ") + n));
const NO = "[0-9]{1,3}(?:\\s*[〜～~–-]\\s*[0-9]{1,3})?", TURNS = new RegExp(`(?:[(（]?(${NO}(?:\\s*[・、,，&＆]\\s*${NO})*)\\s*[)）.．:：=＝→-]?|([①-⑳]))\\s*([^0-9①-⑳、,，;；／/]{1,20}?)\\s*(?:[、,，;；／/。]+\\s*|\\s(?=[(（]?[0-9①-⑳])|$)`, "g");
const rising = ns => ns.every((n, i) => !i || n > ns[i - 1]);
/** 「1.上 2.上 3.下」, 「①上 ②上」, 「正答 1〜2 上、3 下」: numbers and answers in turn, and nothing else → 「1番：上、2番：上、3番：下」, or "".
 *  Counts (「7 上がった、5 下がった」) are not in the order of the rows. */
function inTurn(line, { names, there, rings }) {
  const text = half(line).replace(/^\s*(?:正解|正答|答え?|こたえ|解答|(?:right|correct)?\s*answers?|key)(?:\s*[は：:=＝]\s*|\s+)[、,，]?\s*/i, "").trim();
  const pairs = [...text.matchAll(TURNS)].map(m => ({ all: m[0], ns: m[1] ? m[1].split(/[・、,，&＆]/).flatMap(numbersOf) : [rings ? ringIn(m[2]) : 0], word: m[3] })), ns = pairs.flatMap(p => p.ns);
  if (/番/.test(text) || ns.length < (pairs.length > 1 ? 3 : 2) || pairs.map(p => p.all).join("") !== text || !ns.every(there)) return "";
  return (rising(ns) || (pairs.some(p => p.ns.length > 1) && pairs.every(p => rising(p.ns)) && new Set(ns).size === ns.length)) && pairs.every(p => names(p.word)) ? pairs.map(p => `${p.ns.map(n => n + "番").join("・")}：${p.word}`).join("、") : "";
}
/** The words of a line that have their numbers after them: [{ from, to: their place in the line, words, ns, spans }] */
function wordsFirst(line) {
  const flat = masked(line), runs = [...flat.matchAll(RUNS)].map(m => ({ from: m.index, to: m.index + m[0].length, spans: m[0].match(SPANS) }));
  return runs.flatMap((r, i) => {
    const start = i ? runs[i - 1].to : 0, next = runs[i + 1], ns = r.spans.flatMap(numbersOf), plain = r.spans.every(s => /^[0-9\s〜～~–‐－-]+$/.test(s));
    const alone = plain && ns.length > 1 && /\S/.test(flat.slice(0, runs[0].from)), waits = s => s.match(WAITS) || (alone ? s.match(/\s+$/) : null);           // alone: 「上がった 1 2 4」
    const wait = waits(flat.slice(start, r.from)), after = flat.slice(r.to, next ? next.from : undefined), first = after.split(PART)[0];
    // Nothing may be said of the numbers after them: 「上がった：1番 水の音」. (What stands before the next numbers may be the words of those.)
    // 「上がった：12、7、1、7」: how many it were in each row, and not which rows
    if (!wait || (plain && !rising(ns)) || !(IS.test(first) || (first === after && next && waits(after)))) return [];
    const end = start + wait.index, from = Math.max(start, ...[...flat.slice(start, end).matchAll(/[、,，。;；／/|｜:：=＝→()（）]/g)].map(m => start + m.index + 1));
    const all = line.slice(from, end), words = all.trim().replace(/(.)(?:の|もの)$/, "$1").replace(/^.*[ぁ-ヶー一-龯々]\s+(?=[ぁ-ヶー一-龯々])/, "");           // 「音程のずれ 大：」: 大
    return words ? [{ from: from + all.length - all.trimStart().length, to: r.to + after.match(/^\s*[)）]?\s*(?:でした|です|だった|だ|である|で(?=\s*(?:$|[、,，。])))?/)[0].length, words, spans: r.spans, ns, alone: !WAITS.test(flat.slice(start, r.from)) }] : [];
  });
}
/** 「5〜8番」 → [5, 6, 7, 8] */
const numbersOf = span => { const n = span.match(/[0-9]{1,3}/g); return upTo(n[1] ? n[0] : "", n[1] || n[0]); };
/** Each with the word that says what they are: 「Q4、5」 → Q4, Q5; 「1、2」 → 1番, 2番. */
function withWord(spans) {
  const [first] = spans[0].match(/^(?:Q|[Ｑ問]|No\.?|Sounds?|Trials?|Items?|[#＃])\s*|^/i);
  return spans.map(s => (/[^0-9\s]/.test(s.replace(/[〜～~–‐－-]|から|to/gi, "")) ? s : first ? first + s : s + "番"));
}
/**
 * Notes may have the words first and their numbers after them: 「上がった：1、2、4　下がった：3、5」, 「純音は1番と3番、雑音は2番」. Here such
 * lines are turned round, 「1番・2番・4番：上がった　3番・5番：下がった」, and the rest of them stays as it is. Words that name a choice (names)
 * are enough; others, which are not headings (skip), only beside such words or where two of them have their numbers this way.
 * there: is it a number of the questionnaire? rings: ①, ② … are such numbers, too.
 * → [{ text: the line, others: [what it says of all the others] }]
 */
function turnedRound(lines, is) {
  const out = lines.map(l => { const line = l.replace(APART, "$1$2、"); return { text: inTurn(line, is) || line, others: [] }; });
  const found = out.flatMap((l, at) => wordsFirst(l.text).filter(f => !is.skip(f.words) && f.ns.every(is.there) && (!f.alone || is.names(f.words))).map(f => ({ ...f, at, choice: is.names(f.words), sure: f.ns.length > 1 || f.spans.some(s => /[^0-9\s]/.test(s)) })));
  // Counts look the same (「上がった：7、下がった：5」): a list, or 番, has to be among them
  const picks = found.filter(f => f.choice), other = found.filter(f => !f.choice), ns = other.flatMap(f => f.ns), sure = l => l.filter(f => f.sure);
  const turn = [...(sure(picks).length ? picks : []), ...(new Set(ns).size < ns.length ? [] : sure(other).length > 1 ? other : sure(other).filter(f => sure(picks).some(p => p.at === f.at)))];
  for (const f of turn.sort((a, b) => b.from - a.from)) { const l = out[f.at]; l.text = `${l.text.slice(0, f.from)} ${withWord(f.spans).join("・")}：${f.words} ${l.text.slice(f.to)}`; }
  for (const l of out) {
    const ends = [...masked(l.text).matchAll(PART)].map(m => m.index + 1), parts = [0, ...ends].map((from, i) => l.text.slice(from, ends[i]));
    l.text = parts.filter(s => {
      const m = !/[0-9０-９①-⑳]\s*番/.test(s) && OTHERS.map(re => s.replace(/[、,，。;；／/|｜]$/, "").match(re)).find(Boolean), text = m ? bare(m[1]).replace(/(?:でした|です|だった|だ|である|で)$/, "").trim() : "";
      if (!text || (/^\s*あと/.test(s) && !is.names(text))) return true;
      if (!LATER.test(text)) l.others.push(text);
      return false;
    }).join("");
  }
  return out;
}
/** What stands after a number, without what joins them. A bracket that opens or closes outside is not part of it. */
function bare(s) {
  let x = s.replace(/^[\s:：=＝→・、,，.．)）／/|｜–-]+/, "").replace(/[\s、,，;；/／。・|｜….：:=＝→]+$/, "").replace(/^「([^「」]*)」$/, "$1");
  const n = c => x.split(c).length - 1;
  if (n("（") + n("(") > n("）") + n(")")) x = x.replace(/[（(][^（(]*$/, m => (m.length > 1 ? m : ""));
  if (n("（") + n("(") < n("）") + n(")")) x = x.replace(/[）)]$/, "");
  return x.trim();
}
/**
 * As many things one after the other as there are numbers (「5〜8番：鐘、足音、ニワトリ、時計」): { list: [what of each], lead: what is
 * said of all of them before it (「雑音駆動音声：…」, 「雑音駆動音声で、…」) }; null: no such list. Each of them has to name a choice
 * (named); without choices three at least, and no part of a sentence or a measure (「純音、1000 Hz、60 dB」 is one thing).
 */
function listIn(s, n, named) {
  if (n < 2) return null;
  const over = s.match(/^([^：:]{2,40})[：:]\s*(.+)$/), text = (over ? over[2] : s).replace(/の順(?:番|に|です)?$/, "");
  for (const mark of [/\s*[、，,]\s*/, /\s*[・／/→]\s*/, /\s+/, ""]) for (const t of [text, text.replace(/,?\s+and\s+(?=[^,]*$)/i, ", ")]) {
    const parts = t.split(mark).map(bare), first = !over && parts.length === n + 1 && /.で$/.test(parts[0]) ? parts.shift().slice(0, -1) : "";
    if (parts.length !== n || parts.some(p => !p || p.length > 30 || /^[0-9]/.test(masked(p)))) continue;          // 「1番と2番は上、3 下」: the 3 is another number
    if (parts.every(named) || (n > 2 && mark && !mark.test(" ") && !parts.some(p => /[0-9０-９]|[をにがはでへもて]$/.test(p)))) return { list: parts, lead: over ? bare(over[1]) : first };
  }
  return null;
}
/** The number in its name: 「① 1番」 → { no: 1, with: "番", ring: 1 }. group: the ring of its name or of the heading above it */
function numberOf(x) {
  const name = x.row || x.title, one = re => only([...name.matchAll(re)]), first = name.match(/^\s*[(（]?([0-9０-９]{1,3})\s*[)）.．:：]/);
  const ban = one(/([0-9０-９]{1,3})\s*番/g), word = one(/\b(No\.?|Sound|Trial|Item)\s*([0-9０-９]{1,3})(?![0-9０-９])/gi), last = name.match(/([0-9０-９]{1,3})\s*$/);
  const [no, beside] = ban ? [ban[1], "番"] : word ? [word[2], wordIn(word[1])] : first || last ? [(first || last)[1], ""] : ["0", ""];
  return { no: digits(no), with: beside, ring: ringIn(name), group: ringIn(name) || ringIn(x.head) };
}
/** The questions (or rows) under the same ring as this one: notes may count them from one again (「②の1番」 for 「② 5番」). */
function groupOf(all, x) {
  const { group } = numberOf(x);
  return group ? all.filter(y => !!y.row === !!x.row && y.sec.id === x.sec.id && numberOf(y).group === group) : [];
}
/** What notes may call a page or a heading: its title, and the title without what stands in brackets or says which class it was
 *  (「環境音クイズ（第11回）」). */
const calledIn = s => [s, s.replace(/[（(][^（()）]*[)）]/g, " ").replace(/第\s*[0-9０-９]+\s*回/g, " ")].map(norm).filter(k => k.length > 1 && !/^[\d.]+$/.test(k));
const withRemark = (s, more) => (/[\u3040-\u9fff]/.test(s + more) ? `${s}（${more.replace(/[（(]([^（()）]*)[)）]$/, "、$1")}）` : `${s} (${more.replace(/\s*[（(]([^（()）]*)[)）]$/, ", $1")})`);

/**
 * Notes whose lines or parts are numbered like the questions (「① 1番 水を注ぐ、2番 缶を開ける」):
 *   { all: the questions, said: [{ kind, n, text, several, at, … }], remarks: ring → what is said of all under it }
 *   at: the question that it belongs to, if this is clear. With the same number in two places it is the one whose section,
 *   heading or choices the notes name, whose number is written in the same way, or beside which the other numbers of that
 *   list stand. several: said of more than one (「5〜8番は雑音駆動音声」); lead: said of all in a list (listIn), this one too.
 */
function numbered(form, memo, about = "") {
  const all = targetsOf(form).filter(x => !about || x.qid === about).map(x => ({ ...x, by: numberOf(x) })), places = new Map(), beside = new Map(), said = [];
  const setOf = x => (x.row ? x.qid : "|" + x.sec.id);      // the rows of one question, or the questions of one page
  for (const x of all) {
    if (x.sec.own) places.set(x.sec.id, { sec: x.sec.id, head: null, names: calledIn(x.sec.title) });
    if (x.head) places.set(`${x.sec.id}|${x.head}`, { sec: x.sec.id, head: x.head, names: calledIn(x.head) });
    beside.set(setOf(x), (beside.get(setOf(x)) || new Set()).add(x.by.no));
  }
  const isChoice = s => all.some(x => x.opts.some(o => norm(o.label) === norm(s))), named = s => all.some(x => choiceIn(x.opts, s));
  const remarks = new Map(), rests = [];                    // rests: 「ほかは…」, { text, but: what was said before it }
  let sec = null, head = null, group = 0, nos = new Set(), last = null, list = [];      // where we are in the questionnaire; nos: the numbers of this list; list: what was said in it
  /** The part of it that these words name (whole: and nothing else), by the longest of its names; with the same name, the one we are in. */
  function placeOf(s, whole) {
    const k = norm(s);
    let best = null, n = 0;
    for (const p of places.values()) for (const name of p.names) if (whole ? k === name : k.includes(name)) if (name.length > n || (name.length === n && p.sec === sec && best.sec !== sec)) { best = p; n = name.length; }
    return best;
  }
  const go = p => { sec = p.sec; head = p.head; group = ringIn(p.head); nos = new Set(); list = []; };
  /** 「は純音です」, 「の音は純音」 → 「純音」; but 「1番 はと」 is a pigeon. 「1番だけ…」, 「1番の…を」: a sentence, and nothing to take over. */
  function textIn(rest, several) {
    let s = rest.replace(/^\s*[)）]/, "").replace(/^の(?:音|音声|刺激|正解|答え)?(?=[は:：])/, "");
    if (/^\s*(?:。|(?:and|or)\b)|^(?:だけ|以外|の|で|に|を|と|も|へ|から|まで|より)/i.test(s) && !isChoice(bare(s))) return "";
    s = bare(s.replace(/^\s*[はが](?=\s)/, "").replace(/^[はが](?=[^\p{sc=Hiragana}\s])|^は(?=.{2})/u, m => (isChoice(bare(s)) ? m : "")).replace(/^\s*(?:is|are|was|were)\s+/i, "")).replace(/(?:です|でした)$/, "");
    if (/を$|^[はが]?$/.test(s) || OF_CLASS.test(s)) return "";
    return several ? s.replace(/^(?:すべて|全て|全部|どちらも|どれも|いずれも|両方とも|all|both)\s*/i, "") : s;
  }
  function hear(m, rest = m.rest) {
    const several = m.ns.length > 1, text = textIn(rest, several || m.kind === "ring"), of = OF.test(rest);
    if (m.kind === "ring") {
      group = m.ns[0];
      if (!all.some(x => x.by.ring === group && !x.by.no)) {                            // the name of a group: 「① 1番 …」, or a remark on it
        const under = all.filter(x => x.by.group === group && (sec == null || x.sec.id === sec)), sets = [...new Set(under.map(setOf))].map(k => under.filter(x => setOf(x) === k));
        const hit = only(sets.map(xs => ({ xs, ...listIn(text, xs.length, named) })).filter(h => h.list));      // 「②：鐘、足音、ニワトリ、時計」
        if (hit) hit.xs.forEach((at, i) => said.push({ kind: "ring", n: group, text: hit.list[i], lead: hit.lead, at }));
        else if (text && of && under.length) remarks.set(group, text);
        return;
      }
    }
    const set = several ? listIn(text, m.ns.length, named) : null;
    if (!text || (several && m.hyphen && !of && !set)) return;                          // (「1-2番」: the second one of the first set?)
    if (m.kind === "no" && !several) nos = nos.has(m.ns[0]) ? new Set(m.ns) : nos.add(m.ns[0]);        // the same number again: another list
    m.ns.forEach((n, i) => said.push({ kind: m.kind, n, with: m.with, text: set ? set.list[i] : text, lead: set ? set.lead : "", several: several && !set, sec, head, group, nos: several ? new Set(m.ns) : nos }));
  }
  const lines = withoutArrows(cleanMemo(typeof memo === "string" ? memo.replace(/^([ \u3000]*[0-9０-９]{1,3})\t/gm, "$1. ") : ""), all.map(x => x.opts)).split("\n")          // (from a table)
    .map(spelled);
  const names = w => all.some(x => answersIn({ ...x, known: [] }, w).length);
  for (const { text: line, others } of turnedRound(lines, {
    names, skip: w => ANSWER.test(w) || OF_CLASS.test(w) || !!placeOf(w, true) || all.some(x => norm(x.title) === norm(w)),
    there: n => n > 0 && all.some(x => x.by.no === n || (x.no === n && !x.row)), rings: !all.some(x => x.by.group),
  })) {
    const start = said.length;
    const parts = saidIn(line), end = parts[parts.length - 1], over = parts.length > 1 && !parts.some(m => m !== end && ENDS.test(m.rest)) ? end.rest.match(ENDS) : null;
    if (over) end.rest = end.rest.slice(0, over.index);     // 「… 4番 時計。すべて合成音です。」: a new sentence, about more than the last one
    const here = placeOf(parts.length ? line.slice(0, parts[0].from) : line, !!last && !parts.length);
    if (here) go(here);
    if (last && !parts.length && line.trim() && !here) hear(last, line);
    if (line.trim()) last = null;
    for (const m of parts) {
      const text = bare(m.rest), name = parts.length === 1 && !isChoice(text) ? placeOf(text, true) : null;
      if (name) go(name); else hear(m);                     // 「1. まず聴いてみる」: a heading that has a number itself
      if (m === end && !text) last = m;                     // its text is on the next line
    }
    if (over && end.kind !== "ring" && /^(?:すべて|全て|全部|どれも|いずれも|all\b)/i.test(over[1])) hear({ ...end, ns: [...new Set(parts.filter(m => m.kind === end.kind).flatMap(m => m.ns))], hyphen: false, rest: over[1] });
    list = line.trim() || others.length ? [...list, ...said.slice(start)] : [];             // (an empty line: something else begins)
    for (const text of others) {
      // 「大：1、3　ほかは小」 after 「上がった：1、2　ほかは下がった」: the others of its kind
      const kind = list.filter(m => names(m.text) === names(text));
      rests.push({ text, but: kind.length ? kind : list });
      list = list.filter(m => !kind.includes(m));
    }
  }
  for (const m of said.filter(x => !x.at)) {
    const fits = x => !!choiceIn(x.opts, m.text) || x.names.some(n => norm(n) === norm(m.text));
    let some = all.filter(x => (m.kind === "q" ? x.no === m.n && !x.row : m.kind === "ring" ? x.by.ring === m.n && !x.by.no : x.by.no === m.n));
    const first = m.kind === "no" && m.group ? all.find(x => x.by.group === m.group && (m.sec == null || x.sec.id === m.sec)) : null, group = first ? groupOf(all, first) : [];
    if (group.length && !group.some(x => m.nos.has(x.by.no)) && [...m.nos].every(n => n <= group.length)) some = [group[m.n - 1]];       // 「② 1番」, where there is only a 5番
    if (!some.length && m.kind === "no") some = all.filter(x => x.no === m.n && !x.row && fits(x));
    for (const ok of [
      x => m.head != null && x.sec.id === m.sec && x.head === m.head, x => x.sec.id === m.sec, fits, x => !!m.group && x.by.group === m.group,
      x => !!m.with && x.by.with === m.with, x => m.kind === "no" && [...m.nos].every(n => beside.get(setOf(x)).has(n)),
    ]) if (some.length > 1 && some.some(ok)) some = some.filter(ok);
    m.at = only(some);
  }
  // All others: those of the same grid, or the questions with the same choices of the same page (under the same ring, if one was named)
  for (const { text, but } of rests) {
    const at = new Set(but.map(m => m.at)), [one] = at, like = x => x.opts.map(o => norm(o.label)).join("|"), rings = new Set(but.map(m => m.group || 0)), [ring] = rings;
    if (!one || at.has(null) || at.has(undefined) || new Set([...at].map(setOf)).size > 1 || rings.size > 1) continue;
    const some = all.filter(x => setOf(x) === setOf(one) && !!x.row === !!one.row && !at.has(x) && !!x.by.no && (!ring || x.by.group === ring) && (one.row || (one.opts.length && like(x) === like(one))));
    for (const x of some) said.push({ kind: "no", n: x.by.no, with: x.by.with, text, lead: "", several: true, at: x });
  }
  return { all, said, remarks };
}
/** Proposals from such notes, without an AI. Only what can belong to one question alone; what is said of several goes to each,
 *  unless it names more than one of the choices (「1〜4番は、水を注ぐ音や缶を開ける音」). */
export function draftFrom(form, memo, about = "") {
  const { all, said, remarks } = numbered(form, memo, about), own = new Map(), shared = new Map();
  const share = (x, s) => shared.set(x.id, [...(shared.get(x.id) || []), s]);
  /** 「1番 上がった」, 「1番は上がる音」, 「1〜4番：上、下、下、上」: only which answer to this row was right, and nothing on what was played. */
  const onlyRight = (x, s) => { const a = x.row ? answersIn(x, s) : []; return a.length === 1 && onlySays(s, x.opts.find(o => o.id === a[0]).label); };
  for (const { at, text, several, lead } of said) {
    if (!at || (several && !at.many && insideOf(at.opts, text).length > 1)) continue;
    if (several || onlyRight(at, text)) share(at, text);
    else if (own.has(at.id)) continue;
    else own.set(at.id, text);
    if (lead) share(at, lead);
  }
  return all.map(x => {
    const both = shared.get(x.id) || [], said1 = [own.get(x.id) || both[0] || ""], text = said1[0];
    if (text) for (const s of [...both, remarks.get(x.by.group)]) if (s && !said1.some(t => norm(t).includes(norm(s)))) said1.push(s);
    const answers = said1.map(s => answersIn(x, s)), told = answers.filter(a => a.length);
    const answer = !x.row ? answers[0] : told.length && told.every(a => a.join() === told[0].join()) ? told[0] : [];              // (not where the notes say both)
    const played = said1.filter(s => !onlyRight(x, s));
    return { id: x.id, stimulus: cleanStimulus(played.length ? played.reduce((a, s) => withRemark(a, s)) : ""), answer, fresh: [] };
  }).filter(i => i.stimulus || i.answer.length);
}

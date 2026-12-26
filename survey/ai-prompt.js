// The instructions a teacher copies into an AI chat to have a survey, a quiz or a template set written in the
// format that survey/lenient.js reads (survey/edit.html: 開く・取り込む → AI・テキストから一括取り込み).
// The same specification is in survey/ai-guide.md for AI agents that read a URL; a test checks that both name
// every field of AI_FORMAT and that the guide's examples are these and import without errors.
//
//   aiPrompt(lang = "ja", { kind = "form" | "set" })  → the text to copy
//   AI_EXAMPLES[lang].quiz | .survey | .set           → the examples (objects)
//   formatJson(value)                                 → JSON with two-space indents; short parts on one line

import { LIMITS } from "../js/survey/form.js";
import { TONE, SET_TEMPLATES_MAX, SET_NAME_MAX, SCALE_LABEL_MAX, GUIDE_URL } from "./lenient.js";

const FENCE = "```";
export const EDITOR_URL = "https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html";

// ---------------------------------------------------------------- examples

const QUIZ_JA = {
  schemaVersion: 1,
  title: "第3回 小テスト：音の物理",
  description: "全4問です。教科書やノートを見ずに答えてください。",
  quiz: true,
  questions: [
    { type: "radio", title: "1 kHz の純音の周期はどれですか。", required: true,
      options: ["0.1 ms", "1 ms", "10 ms", "100 ms"], answer: "1 ms", points: 1,
      explain: "周期は周波数の逆数です。1 / 1000 Hz = 0.001 s = 1 ms。" },
    { type: "checkbox", title: "水平面の音源定位の手がかりを、すべて選んでください。",
      options: ["両耳間時間差（ITD）", "両耳間レベル差（ILD）", "音の高さ", "音の長さ"],
      answer: ["両耳間時間差（ITD）", "両耳間レベル差（ILD）"], points: 2,
      explain: "水平面の定位には、主に ITD と ILD が使われます。" },
    { type: "short", title: "音圧レベルの単位を答えてください。", answer: ["dB", "デシベル"],
      explain: "音圧レベルなどのレベルは、デシベル（dB）で表します。" },
    { type: "radio", title: "2つの音を続けて再生します。高く聞こえたのはどちらですか。",
      description: "音量を下げてから再生してください。",
      tones: [{ freq: 1000, ms: 500, db: -20, label: "A" }, { freq: 1050, ms: 500, db: -20, label: "B" }], gap: 500,
      options: ["A", "B", "同じ"], answer: "B", visibility: "after", stimulus: "純音 A（1000 Hz）と B（1050 Hz）",
      explain: "B は 1050 Hz で、A（1000 Hz）より周波数の高い音です。" },
  ],
};

const SURVEY_JA = {
  schemaVersion: 1,
  title: "第3回 授業のふりかえり",
  description: "名前は書かないでください。1分ほどで終わります。",
  quiz: false,
  questions: [
    { type: "scale", title: "今日の内容は、どのくらい理解できましたか。", required: true,
      min: 1, max: 5, minLabel: "まったく理解できなかった", maxLabel: "よく理解できた" },
    { type: "checkbox", title: "難しかったところを選んでください（いくつでも）。",
      options: ["用語", "グラフの読み方", "実験の手順"], other: true },
    { type: "radio", title: "次回の実験で、自分の結果は教科書の値と比べてどうなると思いますか。",
      options: ["ほぼ同じ", "大きくなる", "小さくなる"], visibility: "after" },
    { type: "paragraph", title: "質問や感想があれば書いてください。", validation: { length: { max: 400 } } },
  ],
};

const SET_JA = {
  schemaVersion: 1,
  set: "聴覚心理学のリアペセット",
  templates: [
    { name: "第1回", title: "第1回 授業のふりかえり",
      questions: [
        { type: "scale", title: "今日の内容は、どのくらい理解できましたか。", min: 1, max: 5, minLabel: "まったく", maxLabel: "よく理解できた" },
        { type: "paragraph", title: "質問や感想があれば書いてください。" },
      ] },
    { name: "第2回 小テスト", title: "第2回 小テスト", quiz: { show: "submit" },
      questions: [
        { type: "radio", title: "音の大きさ（ラウドネス）の単位はどれですか。", options: ["sone", "mel", "Hz"], answer: "sone",
          explain: "ラウドネスの単位はソーン（sone）です。mel は音の高さ、Hz は周波数の単位です。" },
      ] },
  ],
};

const QUIZ_EN = {
  schemaVersion: 1,
  title: "Week 3 quiz: the physics of sound",
  description: "Four questions. Please answer without your notes.",
  quiz: true,
  questions: [
    { type: "radio", title: "What is the period of a 1 kHz pure tone?", required: true,
      options: ["0.1 ms", "1 ms", "10 ms", "100 ms"], answer: "1 ms", points: 1,
      explain: "The period is the inverse of the frequency: 1 / 1000 Hz = 0.001 s = 1 ms." },
    { type: "checkbox", title: "Choose all cues for locating sounds in the horizontal plane.",
      options: ["Interaural time difference (ITD)", "Interaural level difference (ILD)", "Pitch", "Duration"],
      answer: ["Interaural time difference (ITD)", "Interaural level difference (ILD)"], points: 2,
      explain: "Localization in the horizontal plane relies mainly on ITD and ILD." },
    { type: "short", title: "What is the unit of sound pressure level?", answer: ["dB", "decibel", "decibels"],
      explain: "Levels such as the sound pressure level are given in decibels (dB)." },
    { type: "radio", title: "Two tones play one after the other. Which one sounded higher?",
      description: "Turn the volume down before you play them.",
      tones: [{ freq: 1000, ms: 500, db: -20, label: "A" }, { freq: 1050, ms: 500, db: -20, label: "B" }], gap: 500,
      options: ["A", "B", "Same"], answer: "B", visibility: "after", stimulus: "pure tones: A (1000 Hz), then B (1050 Hz)",
      explain: "B is 1050 Hz, a higher frequency than A (1000 Hz)." },
  ],
};

const SURVEY_EN = {
  schemaVersion: 1,
  title: "Week 3: looking back",
  description: "Please do not write your name. It takes about a minute.",
  quiz: false,
  questions: [
    { type: "scale", title: "How well did you understand today's topic?", required: true,
      min: 1, max: 5, minLabel: "Not at all", maxLabel: "Very well" },
    { type: "checkbox", title: "Which parts were hard? (choose any)",
      options: ["The terms", "Reading the graphs", "The procedure"], other: true },
    { type: "radio", title: "In next week's experiment, how will your result compare with the textbook value?",
      options: ["About the same", "Larger", "Smaller"], visibility: "after" },
    { type: "paragraph", title: "Any questions or comments?", validation: { length: { max: 400 } } },
  ],
};

const SET_EN = {
  schemaVersion: 1,
  set: "Psychoacoustics reflection set",
  templates: [
    { name: "Week 1", title: "Week 1: looking back",
      questions: [
        { type: "scale", title: "How well did you understand today's topic?", min: 1, max: 5, minLabel: "Not at all", maxLabel: "Very well" },
        { type: "paragraph", title: "Any questions or comments?" },
      ] },
    { name: "Week 2 quiz", title: "Week 2 quiz", quiz: { show: "submit" },
      questions: [
        { type: "radio", title: "Which is the unit of loudness?", options: ["sone", "mel", "Hz"], answer: "sone",
          explain: "Loudness is measured in sones; the mel is a unit of pitch and the hertz of frequency." },
      ] },
  ],
};

export const AI_EXAMPLES = Object.freeze({
  ja: { quiz: QUIZ_JA, survey: SURVEY_JA, set: SET_JA },
  en: { quiz: QUIZ_EN, survey: SURVEY_EN, set: SET_EN },
});

// ---------------------------------------------------------------- JSON for people to read

const inline = v => (Array.isArray(v) ? `[${v.map(inline).join(", ")}]`
  : v && typeof v === "object" ? `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")} }`
    : JSON.stringify(v));

/** JSON with two-space indents; arrays and objects that fit in about 100 characters stay on one line. */
export function formatJson(v, indent = "") {
  if (!v || typeof v !== "object") return JSON.stringify(v);
  const one = inline(v);
  if (indent.length + one.length <= 100) return one;
  const next = indent + "  ";
  if (Array.isArray(v)) return `[\n${v.map(x => next + formatJson(x, next)).join(",\n")}\n${indent}]`;
  return `{\n${Object.entries(v).map(([k, x]) => `${next}${JSON.stringify(k)}: ${formatJson(x, next)}`).join(",\n")}\n${indent}}`;
}

const block = v => `${FENCE}json\n${formatJson(v)}\n${FENCE}`;

// ---------------------------------------------------------------- the prompt

const KB = Math.round(LIMITS.formBytes / 1000);
const R = ([lo, hi]) => `${lo}〜${hi}`;
const RE = ([lo, hi]) => `${lo}–${hi}`;

function promptJa(kind) {
  const L = LIMITS;
  const set = kind === "set";
  const parts = [
    `# ${set ? "アンケート・小テストのテンプレートセット" : "アンケート・小テスト"}の JSON の作成`,
    "",
    `あなたは、大学の授業で使う${set ? "アンケート・小テストを、複数回分まとめて" : "アンケートまたは小テストを"}作成します。作成したものは、聴覚心理学の授業用サイト「MiniLab（聴覚心理学 ミニ実験サイト）」のアンケート作成ページ（${EDITOR_URL}）に JSON として取り込みます。質問の形式は Google フォームと同じで、さらに、ページ上で合成する純音を質問に付けられます。`,
    "",
    "この指示の後に、教員の依頼が続きます。依頼が書かれていない場合や、対象・問数・難易度などが分からない場合は、作成する前に教員に確認してください。",
    "",
    "## 返答の規則",
    `- 返答は JSON のみとし、1つの ${FENCE}json ブロックに入れてください。JSON の前後に説明を書かないでください。`,
    "- 項目名（キー）は下の形式のとおり英語で書き、質問文・選択肢などの本文は依頼と同じ言語で書いてください。",
    "- 下の形式にない項目は使わないでください。既定値でよい項目は省略できます。",
    "- 画像・音声・動画の URL は、実在が確実な公開 URL だけを使ってください。URL を推測で作らないでください。",
    "",
  ];
  if (set) {
    parts.push(
      "## テンプレートセットの形",
      `{ "schemaVersion": 1, "set": "セットの名前", "templates": [ { "name": "第1回", "title": "…", "questions": [ … ] }, … ] }`,
      "- schemaVersion：常に 1。",
      `- set：セットの名前（${SET_NAME_MAX}字まで）。例：「音響音声学のリアペセット」。`,
      `- templates：テンプレートの配列（${SET_TEMPLATES_MAX}個まで）。各テンプレートは、name（テンプレートの名前、${SET_NAME_MAX}字まで）と、下の「各テンプレート（アンケート）の形」にある title・description・quiz・questions からなります。`,
      "",
    );
  }
  parts.push(
    `## ${set ? "各テンプレート（アンケート）の形" : "アンケートの形"}`,
    set ? `{ "name": "第1回", "title": "タイトル", "description": "説明", "quiz": false, "questions": [ … ] }`
      : `{ "schemaVersion": 1, "title": "タイトル", "description": "説明", "quiz": false, "questions": [ … ] }`,
    ...(set ? [] : ["- schemaVersion：常に 1。"]),
    `- title：タイトル（${L.title}字まで）。description：説明（任意、${L.desc}字まで、改行可）。`,
    `- quiz：アンケートは false（既定）。採点する小テストは true で、正答・得点は教員が集計画面で公開したときに学生に表示されます。送信直後に表示する場合は {"show": "submit"} とします（{"show": "teacher"} は true と同じ）。`,
    `- send：回答の届き方。"each"＝学生が1問答えるたびに教員の集計画面へ届く（既定）、"end"＝学生が最後に［回答を送信］を押したときにまとめて届く。小テストは常にまとめて届くため、指定は不要です。`,
    `- questions：質問と、質問以外の項目（セクションなど）を表示順に並べた配列（合わせて${L.items}個まで）。`,
    "",
    "## 質問に共通の項目",
    "- type（必須）：質問の形式（下の一覧）。",
    `- title：質問文（${L.title}字まで）。description：補足（任意、${L.desc}字まで、改行可）。`,
    "- required：回答を必須にする場合は true（既定 false）。",
    `- visibility：クラスの集計結果を誰が見るか。"teacher"＝教員のみ、"live"＝学生も回答の送信後すぐに見られる、"after"＝教員が集計画面で公開したときに学生も見られる。既定は short・paragraph が "teacher"、ほかは "live"。予想を尋ねる質問には "after" が適しています。記述式の回答そのものは学生に表示されません。`,
    `- stimulus：どんな音だったか（任意、${L.stimulus}字まで、1〜2行）。その質問で学生に聴かせる音の説明です。授業後に学生へ配る結果の図と画像に入ります。回答中の学生には表示されないので、正答にあたる内容を書いてかまいません。依頼に音の内容が書かれているときだけ書き、推測で補わないでください。例："水を注ぐ音（雑音駆動音声）"。行ごとに違う音を流すグリッドでは、{"行の文字列": "説明", …} とします。`,
    "",
    "## 質問の形式（type）と、形式ごとの項目",
    `- "radio"（ラジオボタン：1つ選ぶ）・"dropdown"（プルダウン）：options（選択肢の文字列の配列。${L.options}個まで、各${L.label}字まで）。shuffle: true で選択肢の順序をシャッフルします。radio は other: true で「その他（記述）」を追加できます。`,
    `- "checkbox"（チェックボックス：いくつでも選ぶ）：options、other、shuffle、min・max（選べる数の下限・上限。任意）。`,
    `- "short"（記述式・短い回答、${L.short}字まで）・"paragraph"（段落、${L.paragraph}字まで）：validation（任意、下記）。`,
    `- "scale"（均等目盛）：min（0 か 1、既定 1）、max（2〜10、既定 5）、minLabel・maxLabel（両端のラベル、任意、${SCALE_LABEL_MAX}字まで）。`,
    `- "rating"（評価）：levels（段階、3〜10、既定 5）、icon（"star"・"heart"・"thumb"、既定 "star"）。`,
    `- "grid"（選択式グリッド：各行で1つ選ぶ）・"checkgrid"（チェックボックスグリッド）：rows（行の文字列、${L.rows}個まで）、columns（列の文字列、${L.cols}個まで）、shuffle（行の順序をシャッフル）。grid は oncePerColumn: true で、各列を1回だけ選べるようにします。集計だけ別の順に並べるときは、resultOrder（rows の各行が集計で何番めに来るか。1〜行の数を1回ずつ）と、resultLabels（集計での行の名前。1番めから順に、行と同じ数）を書きます（学生は rows の順に答えます）。`,
    `- "date"（日付）：includeYear（年を含める、既定 true）、includeTime（時刻を含める、既定 false）。`,
    `- "time"（時刻）：duration: true で経過時間（時間：分：秒）の回答になります。`,
    `- 質問以外の項目：type が "section"（セクション：ここで改ページ。title・description）、"text"（タイトルと説明）、"image"（image に画像の https URL、alt に代替テキスト）、"video"（video に YouTube の URL）。`,
    `- "section" に wait: true を付けると、そのセクションの前に待機画面が入ります（学生は、教員が集計画面で次のセクションを開くまで待ちます。授業でスライドの説明などをはさむとき用）。waitNote は待機画面に表示するひとこと（任意、${L.waitNote}字まで）。`,
    "min と max は、checkbox では選べる数、scale では目盛の両端の値です。",
    "",
    "## 回答の検証（validation：short・paragraph のみ、任意）",
    `- {"number": {"min": 0, "max": 100, "integer": true}}：数値（short のみ。min・max・integer はどれも任意）`,
    `- {"length": {"min": 10, "max": 200}}：文字数`,
    `- "email"・"url"：メールアドレス・URL の形式（short のみ）`,
    `- {"regex": "^[0-9]{7}$"}：正規表現（JavaScript、${L.pattern}字まで）`,
    `- message：条件に合わないときに表示する文（任意、${L.msg}字まで）。例：{"length": {"max": 200}, "message": "200字以内で書いてください"}`,
    "",
    "## 採点（quiz が true のとき）",
    "採点できる形式は radio・dropdown・checkbox・short・grid・checkgrid です。",
    "- answer：正答。選択肢は番号ではなく、options に書いた文字列のとおりに書きます。",
    `  - radio・dropdown："選択肢の文字列"。checkbox：["正解の選択肢", …]（選択がすべて一致した場合のみ正解）。`,
    `  - short："正答" または ["認める回答", …]（${L.accepted}個まで。全角・半角、大文字・小文字、ひらがな・カタカナ、前後の空白は区別しません）。`,
    `  - grid：{"行の文字列": "列の文字列", …}。checkgrid：{"行の文字列": ["列の文字列", …], …}。`,
    "- points：配点（0〜100 の整数、既定 1）。",
    `- explain：解説（任意、${L.explain}字まで）。正答とあわせて学生に表示されます。`,
    "",
    "## 純音（tones：どの質問にも付けられます）",
    "ページ上で合成する純音を、質問文の下に置けます。学生は再生ボタンで聞きます。",
    `- tones：[{"freq": 1000, "ms": ${TONE.msDefault}, "db": ${TONE.dbDefault}, "label": "A"}, …]（${L.tones}音まで、順に再生）`,
    `  - freq：周波数（Hz、${R(TONE.freq)}、必須）。ms：長さ（ms、${R(TONE.ms)}、既定 ${TONE.msDefault}）。`,
    `  - db：レベル（dB。端末の最大出力を 0 dB とした値、${R(TONE.db)}、既定 ${TONE.dbDefault}）。label：音の名前（任意、${TONE.label}字まで）。`,
    `- gap：音と音の間隔（ms、${R(TONE.gap)}、既定 ${TONE.gapDefault}）。`,
    "1つの質問に付けられるのは、tones・image（画像の https URL。alt に代替テキスト）・audio（音声ファイルの https URL）・video（YouTube の URL）のうち1つです。",
    "",
    "## 上限",
    `質問と項目は合わせて${L.items}個まで、アンケート全体で約${KB} KB（UTF-8）まで。選択肢は${L.options}個、グリッドは行${L.rows}・列${L.cols}まで。`,
    "",
  );
  if (set) {
    parts.push("## 例：2回分のテンプレートセット", block(SET_JA), "");
  }
  parts.push(
    "## 例1：小テスト（解説つき、純音の質問を含む）", block(QUIZ_JA), "",
    "## 例2：授業のふりかえり（アンケート）", block(SURVEY_JA), "",
    `形式の詳しい説明：${GUIDE_URL}`,
    "",
    `JSON を返すときは、JSON のみを1つの ${FENCE}json ブロックで返してください。`,
  );
  return parts.join("\n");
}

function promptEn(kind) {
  const L = LIMITS;
  const set = kind === "set";
  const parts = [
    `# Writing ${set ? "a template set of surveys and quizzes" : "a survey or quiz"} as JSON`,
    "",
    `You are writing ${set ? "surveys or quizzes for several class sessions at once" : "a survey or a quiz"} for a university class. The result is imported as JSON into the survey editor of "MiniLab" (Psychoacoustics Minilab), a website for psychoacoustics classes (${EDITOR_URL}). The question types are those of Google Forms; questions may also carry pure tones that the page synthesizes.`,
    "",
    "The teacher's request follows these instructions. If there is no request, or if the audience, the number of questions or the level is unclear, ask the teacher before writing.",
    "",
    "## Rules for your reply",
    `- Reply with the JSON only, in one ${FENCE}json block. Write nothing before or after it.`,
    "- Write the field names (keys) in English exactly as below; write questions and options in the language of the request.",
    "- Use only the fields below. Fields whose default is fine may be left out.",
    "- Use only image, audio and video addresses that certainly exist and are public. Never make up an address.",
    "",
  ];
  if (set) {
    parts.push(
      "## A template set",
      `{ "schemaVersion": 1, "set": "Name of the set", "templates": [ { "name": "Week 1", "title": "…", "questions": [ … ] }, … ] }`,
      "- schemaVersion: always 1.",
      `- set: the name of the set (at most ${SET_NAME_MAX} characters), e.g. "Phonetics reflection set".`,
      `- templates: an array of templates (at most ${SET_TEMPLATES_MAX}). Each template has a name (at most ${SET_NAME_MAX} characters) and the title, description, quiz and questions of a survey, as below.`,
      "",
    );
  }
  parts.push(
    `## ${set ? "Each template (a survey)" : "A survey"}`,
    set ? `{ "name": "Week 1", "title": "Title", "description": "Description", "quiz": false, "questions": [ … ] }`
      : `{ "schemaVersion": 1, "title": "Title", "description": "Description", "quiz": false, "questions": [ … ] }`,
    ...(set ? [] : ["- schemaVersion: always 1."]),
    `- title: at most ${L.title} characters. description: optional, at most ${L.desc} characters, line breaks allowed.`,
    `- quiz: false for a survey (the default). true for a marked quiz: students see the right answers and their score when the teacher releases them on the results screen. {"show": "submit"} shows them right after sending ({"show": "teacher"} is the same as true).`,
    `- send: how answers arrive. "each" = each answer reaches the teacher's results screen as students give it (the default); "end" = all at once, when students press Send answers. Leave it out for a quiz, which is always sent whole.`,
    `- questions: questions and other items (sections and so on) in the order shown (at most ${L.items} in all).`,
    "",
    "## Fields of every question",
    "- type (required): the question type (see the list).",
    `- title: the question (at most ${L.title} characters). description: optional, at most ${L.desc} characters, line breaks allowed.`,
    "- required: true when an answer is required (default false).",
    `- visibility: who sees the class results. "teacher" = the teacher only; "live" = students too, right after they send; "after" = students too, once the teacher releases them on the results screen. Default: "teacher" for short and paragraph, "live" for the others. "after" suits questions that ask for a prediction. Written answers themselves are never shown to students.`,
    `- stimulus: what students hear in this question (optional, at most ${L.stimulus} characters, one or two short lines). It goes into the figures and pictures of the results that students get after class. They do not see it while they answer, so it may give the right answer away. Write it only when the request says what they hear; never guess. Example: "water being poured (noise-vocoded)". In a grid with another sound for each row: {"row text": "…", …}.`,
    "",
    "## Question types (type) and their fields",
    `- "radio" (choose one) and "dropdown": options (an array of strings; at most ${L.options}, each at most ${L.label} characters). shuffle: true shows the options in random order. radio: other: true adds "Other" with a text box.`,
    `- "checkbox" (choose any): options, other, shuffle, and min / max (how many may be chosen; optional).`,
    `- "short" (short answer, at most ${L.short} characters) and "paragraph" (at most ${L.paragraph} characters): validation (optional, below).`,
    `- "scale" (linear scale): min (0 or 1, default 1), max (2–10, default 5), minLabel / maxLabel (labels of the ends, optional, at most ${SCALE_LABEL_MAX} characters).`,
    `- "rating": levels (3–10, default 5), icon ("star", "heart" or "thumb"; default "star").`,
    `- "grid" (one choice per row) and "checkgrid" (check boxes per row): rows (strings, at most ${L.rows}), columns (strings, at most ${L.cols}), shuffle (rows in random order). grid: oncePerColumn: true allows each column only once. To show the results in another order, add resultOrder (where each row of rows goes in the results: 1 to the number of rows, each once) and resultLabels (the names of the rows in the results, from the first place on, as many as the rows); students still answer in the order of rows.`,
    `- "date": includeYear (default true), includeTime (default false).`,
    `- "time": duration: true asks for a duration (hours:minutes:seconds).`,
    `- Items that are not questions: type "section" (a page break; title, description), "text" (a title and description), "image" (image: the https address of a picture; alt: alternative text), "video" (video: a YouTube address).`,
    `- wait: true on a "section" puts a waiting page before it: students wait there until the teacher opens the section on the results screen (for explaining slides in between). waitNote: a line for students on that page (optional, at most ${L.waitNote} characters).`,
    "min and max mean the number of choices for checkbox, and the two ends for scale.",
    "",
    "## Answer checks (validation: short and paragraph only, optional)",
    `- {"number": {"min": 0, "max": 100, "integer": true}}: a number (short only; min, max and integer are each optional)`,
    `- {"length": {"min": 10, "max": 200}}: the number of characters`,
    `- "email" or "url": an e-mail address or a web address (short only)`,
    `- {"regex": "^[0-9]{7}$"}: a regular expression (JavaScript, at most ${L.pattern} characters)`,
    `- message: the text shown when an answer does not pass (optional, at most ${L.msg} characters), e.g. {"length": {"max": 200}, "message": "Please write at most 200 characters."}`,
    "",
    "## Quizzes (when quiz is true)",
    "Types that are marked: radio, dropdown, checkbox, short, grid, checkgrid.",
    "- answer: the right answer. Name options by their text exactly as written in options, never by number.",
    `  - radio, dropdown: "option text". checkbox: ["right option", …] (right only when the choice matches exactly).`,
    `  - short: "answer" or ["accepted answer", …] (at most ${L.accepted}; width, case, hiragana/katakana and outer spaces do not matter).`,
    `  - grid: {"row text": "column text", …}. checkgrid: {"row text": ["column text", …], …}.`,
    "- points: whole number 0–100 (default 1).",
    `- explain: an explanation (optional, at most ${L.explain} characters), shown to students with the right answer.`,
    "",
    "## Pure tones (tones: on any question)",
    "Tones synthesized by the page, placed under the question; students play them with a button.",
    `- tones: [{"freq": 1000, "ms": ${TONE.msDefault}, "db": ${TONE.dbDefault}, "label": "A"}, …] (at most ${L.tones}, played in order)`,
    `  - freq: frequency in Hz (${RE(TONE.freq)}, required). ms: length in ms (${RE(TONE.ms)}, default ${TONE.msDefault}).`,
    `  - db: level in dB re the device's full output (0 dB = the loudest; ${RE(TONE.db)}, default ${TONE.dbDefault}). label: a name for the tone (optional, at most ${TONE.label} characters).`,
    `- gap: the silence between tones in ms (${RE(TONE.gap)}, default ${TONE.gapDefault}).`,
    "A question carries one of: tones, image (an https address; alt for alternative text), audio (the https address of a sound file) or video (a YouTube address).",
    "",
    "## Limits",
    `At most ${L.items} questions and items, about ${KB} KB (UTF-8) for the whole survey, ${L.options} options, and ${L.rows} rows × ${L.cols} columns in a grid.`,
    "",
  );
  if (set) parts.push("## Example: a template set for two sessions", block(SET_EN), "");
  parts.push(
    "## Example 1: a quiz with explanations and a question with tones", block(QUIZ_EN), "",
    "## Example 2: a reflection survey", block(SURVEY_EN), "",
    `The full description of the format: ${GUIDE_URL}`,
    "",
    `When you reply with the JSON, reply with the JSON only, in one ${FENCE}json block.`,
  );
  return parts.join("\n");
}

/** The text a teacher copies into an AI chat. kind: "form" (one survey or quiz) or "set" (a template set). */
export function aiPrompt(lang = "ja", { kind = "form" } = {}) {
  const k = kind === "set" ? "set" : "form";
  return lang === "ja" ? promptJa(k) : promptEn(k);
}

/**
 * What a teacher gives an AI agent (Claude Code, Codex, an agent that drives a browser): read the guide, make the
 * survey, and go as far as the distribution link; the management link is for the teacher only. The teacher fills in
 * the part in 〈 〉 (⟨ ⟩) before giving it.
 */
export function agentBrief(lang = "ja") {
  return lang === "ja"
    ? [
      "次のガイドを読んで、〈作りたいアンケートの内容。例：第10回の授業のふりかえり〉のアンケートを作り、配布リンク（学生用の URL と、教員用の管理リンク）まで作ってください。",
      "教員用の管理リンクは、わたしにだけ伝えてください。",
      `ガイド：${GUIDE_URL}`,
    ].join("\n")
    : [
      "Read the guide below, then make a survey about ⟨what the survey is about, e.g. a reflection on week 10⟩ and go as far as the distribution link (the link for students and the teacher's management link).",
      "Tell the management link to me only.",
      `Guide: ${GUIDE_URL}`,
    ].join("\n");
}

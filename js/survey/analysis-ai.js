// AIに頼む: the text a teacher copies into an AI chat (ChatGPT, Gemini, Claude …) to have the conditions of
// 条件別の集計 set up in words. It holds the questions with their choices, what the teacher would like to see, and the
// format of the reply (readJson in js/survey/analysis.js); no answers of students. The same format is described in
// survey/ai-guide.md, and a test checks that both name every field.
//   aiRequest(form, def, wish, "ja" | "en") → the text
// No DOM code (the tests run it in Node).

import { AN_LIMITS, trialsOf, vocabulary, groupings, candidates, rightOf, answerName, toJson } from "./analysis.js";

const FENCE = "```";
const q = s => JSON.stringify(String(s));
const list = a => a.map(q).join(", ");

/** The JSON of a definition, one field per line. */
const lines = o => "{\n" + Object.entries(o).filter(([k]) => k !== "format").map(([k, v]) => `  ${q(k)}: ` + (k === "conditions" && v.length
  ? "[\n" + v.map(c => "    " + JSON.stringify(c)).join(",\n") + "\n  ]" : JSON.stringify(v))).join(",\n") + "\n}";

const WORDS = {
  ja: {
    head: "アンケートで行った実験の結果を、条件別に集計するための設定を作ってください。",
    wishH: "■ 作りたい集計", noWish: "（ここに、作りたい集計を書いてください）",
    askH: "■ 質問と選択肢", of: "集計する質問：", trials: n => `問題（この順に${n}問）`, answers: "選択肢", range: "回答は数値", right: "登録済みの正答（問題の順）",
    groupH: "回答者を分けられる質問：",
    nowH: "■ いまの設定",
    formH: "■ 返事の形", only: "次の形の JSON だけを、1つのコードブロックで返してください。",
    name: "条件の名前", level: k => `水準${k}`,
    ruleH: "■ きまり",
    rules: (n, max) => [
      `questions：集計する質問の id です。`,
      `conditions：条件（要因）の一覧で、${max.conds}つまでです。trials は、各問題の水準を問題の順に並べた配列で、必ず${n}個にします。集計に含めない問題は "" にします。levels は水準をグラフに並べる順に書きます（${max.levels}個まで）。`,
      `right：各問題の正答を問題の順に並べた配列（${n}個）です。選択肢の言葉をそのまま使います。正答がない場合は [] にします。`,
      `value：集計する値です。"right" は正答率、"answer" は回答の割合（answer に選択肢を1つ書きます。"" にすると、すべての選択肢の割合になります）、"number" は数値の平均です。`,
      `x：横軸、color：色分け（使わない場合は ""）です。条件の名前、"trial"（問題ごと）、または回答者を分ける質問の id を書きます。`,
      `error：エラーバーです。"sd"、"se"、"ci"（95%信頼区間）、"none" のどれかにします。`,
      `chart："bar"（棒）、"line"（折れ線）、"table"（表）のどれかにします。`,
      `dots は一人ひとりの値を点で示すかどうか、chance はチャンスレベルの線を示すかどうかです（true または false）。`,
      `title：見出しです。"" にすると自動で付きます。`,
      `平均と SD は、回答者ごとに条件別の値を求めてから、回答者の間で計算されます。`,
      `集計を2つ以上作る場合は、この形のオブジェクトを配列 [ … ] に並べます。`,
      `どの問題がどの条件にあたるか分からない場合は、JSON を作る前に質問してください。`,
    ],
  },
  en: {
    head: "Please set up an analysis by condition for the results of an experiment that was run as a survey.",
    wishH: "## What I would like to see", noWish: "(Write here what you would like to see.)",
    askH: "## Questions and choices", of: "Questions to average:", trials: n => `Trials (${n}, in this order)`, answers: "Choices", range: "Answers are numbers", right: "Right answers so far (in the order of the trials)",
    groupH: "Questions that can group the respondents:",
    nowH: "## The settings now",
    formH: "## Form of the reply", only: "Reply with JSON of this form only, in one code block.",
    name: "Name of the condition", level: k => `level ${k}`,
    ruleH: "## Rules",
    rules: (n, max) => [
      `questions: the ids of the questions to average.`,
      `conditions: the conditions (factors), ${max.conds} at most. trials lists the level of each trial in the order of the trials: exactly ${n} entries, "" for a trial to leave out. levels lists the levels in the order they appear in the chart (${max.levels} at most).`,
      `right: the right answer of each trial in the order of the trials (${n} entries), in the words of the choices; [] when there are none.`,
      `value: "right" is the proportion correct, "answer" the share of an answer (name the choice in answer; "" shows all choices), "number" the mean of numbers.`,
      `x: the horizontal axis; color: the colours ("" for none). Write the name of a condition, "trial" (each trial), or the id of a question that groups the respondents.`,
      `error: the error bars, one of "sd", "se", "ci" (95% confidence interval), "none".`,
      `chart: one of "bar", "line", "table".`,
      `dots: show each respondent's value as a dot; chance: show the chance level as a line (true or false).`,
      `title: the title; "" makes one automatically.`,
      `Means and SDs are taken over the respondents, after averaging within each respondent and condition.`,
      `For two or more analyses, put objects of this form into an array [ … ].`,
      `If you cannot tell which trial belongs to which condition, ask me before writing the JSON.`,
    ],
  },
};

export function aiRequest(form, def, wish = "", L = "ja") {
  const w = WORDS[L] || WORDS.ja, colon = L === "en" ? ": " : "：", trials = trialsOf(form, def.of), n = trials.length;
  const about = def.of.map(id => {
    const c = candidates(form).find(x => x.q.id === id), mine = trials.filter(tr => tr.qid === id), right = mine.map(tr => answerName(tr, rightOf(def, tr)));
    return [`- id ${q(id)} (Q${c.no}) ${q(c.q.title)}`,
      mine.length > 1 ? `  ${w.trials(mine.length)}${colon}${list(mine.map(tr => (tr.row == null ? tr.label : c.q.rows.find(r => r.id === tr.row).label || tr.label)))}` : "",
      mine[0].opts.length ? `  ${w.answers}${colon}${list(vocabulary(mine).map(v => v.label))}` : `  ${w.range}`,
      right.some(Boolean) ? `  ${w.right}${colon}${list(right)}` : ""].filter(Boolean).join("\n");
  });
  const groups = groupings(form, def.of).map(g => `- id ${q(g.q.id)} (Q${g.no}) ${q(g.q.title)}`);
  const set = def.conds.some(c => Object.keys(c.at).length);
  const shape = {
    title: "", questions: def.of, conditions: [{ name: w.name, levels: [w.level(1), w.level(2)], trials: [w.level(1), w.level(2), "…"] }], right: ["…"],
    value: def.value, answer: "", x: w.name, color: "", error: "sd", chart: "bar", dots: true, chance: true,
  };
  return [
    w.head, "", w.wishH, String(wish).trim() || w.noWish, "",
    w.askH, w.of, ...about, ...(groups.length ? [w.groupH, ...groups] : []), "",
    ...(set ? [w.nowH, FENCE + "json", lines(toJson(form, def)), FENCE, ""] : []),
    w.formH, w.only, FENCE + "json", lines(shape), FENCE, "",
    w.ruleH, ...w.rules(n, AN_LIMITS).map(s => "- " + s), "",
  ].join("\n");
}

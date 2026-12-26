// Stream segregation: how a galloping rhythm sounds (one sequence, two streams, or either) at four frequency
// differences and five tempos. The class chart is a grid of the 20 conditions, laid out as the figure in textbooks:
// faster to the left, larger differences on top; each cell shows the most common answer, deeper the more people gave it.
import { topRows } from "../../js/stats.js";
import { SEMIS, STEPS, ANSWERS, answerAt, readResult, resultString } from "./logic.js";

const LOOK = { 1: "blue", 3: "dot", 2: "accent" };

export default {
  id: "streaming",
  legacy: ["exp_streaming"],
  parse(c) {
    const ans = readResult(c);
    return ans && { grid: Object.fromEntries(SEMIS.map(sm => [sm, Object.fromEntries(STEPS.map(ms => [ms, answerAt(ans, sm, ms)]))])) };
  },
  chart: {
    type: "grid", series: [], xs: [...STEPS].reverse(), ys: [...SEMIS].reverse(),
    xLabel: "streaming.chart.x", yLabel: "streaming.chart.y", xEnds: ["streaming.chart.fast", "streaming.chart.slow"],
    condName: (y, x, t) => t("streaming.chart.cond", { y, x }),
    answers: ANSWERS.map(a => ({ id: a.id, label: `streaming.ans.${a.name}`, color: LOOK[a.id] })),
  },
  /** The share of 「2つ」 at the smallest and the largest difference, at the slowest and the fastest tempo; where 「どちらにも」 is most common. */
  summary(st, t) {
    const got = st.grid.filter(r => r.n), at = id => ANSWERS.findIndex(a => a.id === id);
    if (got.length < st.grid.length) return "";
    const share = (rows, i) => Math.round(rows.reduce((a, r) => a + r.c[i] / r.n, 0) / rows.length * 100);
    const by = (key, v) => share(got.filter(r => r[key] === v), at("2")), ends = list => [list[0], list[list.length - 1]];
    const [y1, y2] = ends(SEMIS), [x1, x2] = ends(STEPS), either = at("3");
    const top = topRows(got, r => r.c[either] / r.n);
    return [
      t("streaming.summary", { y1, p1: by("y", y1), y2, p2: by("y", y2), n: STEPS.length }),
      t("streaming.summaryTempo", { x1, p1: by("x", x1), x2, p2: by("x", x2), n: SEMIS.length }),
      top.length ? t("streaming.summaryEither", { cond: top.map(r => r.label).join(t("share.and")), p: share(top, either) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  /**
   * One made-up student (sample data): two boundaries near those in textbooks, moved a little for each person.
   * Above the first the tones always split, below the second they never do.
   */
  sample(r) {
    const mine = r.normal(0, 1.2), low = r.normal(3, 0.7), ans = {};
    const split = ms => 4.2 + Math.max(0, ms - 80) * 0.1 + mine;
    for (const sm of SEMIS) {
      ans[sm] = STEPS.map(ms => (sm > split(ms) + r.normal(0, 0.5) ? "2" : sm < low + r.normal(0, 0.4) ? "1" : "3")).join("");
    }
    return resultString(ans);
  },
};

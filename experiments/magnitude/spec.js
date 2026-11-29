// Magnitude estimation: 10 answers, the standard tone counts as 10.
import { signed, slope } from "../../js/stats.js";

export const ORDER = [10, -20, 0, 20, -10, 10, -20, 20, 0, -10];   // presentation order (dB re the standard)
export const LEVELS = [-20, -10, 0, 10, 20];

export default {
  id: "magnitude",
  legacy: ["exp_magnitude"],
  parse(c) {
    const v = c.split(/[,\s]+/).filter(Boolean).map(Number);
    if (v.length !== 10 || v.some(x => !(x > 0))) return null;
    const main = {};
    for (const d of LEVELS) {
      const vs = v.filter((x, i) => ORDER[i] === d);
      main[d] = Math.exp(vs.reduce((s, x) => s + Math.log(x), 0) / vs.length);
    }
    // Each person's exponent: slope of log10(answer) on dB, times 10
    return { main, exp: { all: 10 * slope(ORDER, v.map(Math.log10)) } };
  },
  chart: {
    type: "xy", stat: "geo", xs: LEVELS, xScale: "lin", xRange: [-25, 25], yScale: "log",
    xTick: signed, xLabel: "magnitude.chart.x", yLabel: "magnitude.chart.y",
    series: [
      { id: "main", label: "", color: "accent" },
      { id: "exp", label: "magnitude.chart.exponent", color: "ink", plot: false, stat: "median", single: true, unit: "" },
    ],
    ref: { f: d => 10 * Math.pow(2, d / 10), label: "magnitude.chart.ref" },
    condName: (d, t) => t("magnitude.chart.cond", { d: signed(d) }),
  },
  summary(st, t) {
    const p = st.main.filter(r => r.n);
    if (p.length < 3) return "";
    const b = slope(p.map(r => r.x), p.map(r => Math.log10(r.v)));
    const ind = st.exp[0];
    return t(ind.n ? "magnitude.summaryMedian" : "magnitude.summary", {
      ratio: Math.pow(10, 10 * b).toFixed(2), exponent: (10 * b).toFixed(2), median: ind.n ? ind.v.toFixed(2) : "",
    });
  },
  /** Made-up answers for trying the share page. */
  sample(r) {
    const e = Math.min(0.6, Math.max(0.12, r.normal(0.3, 0.08)));
    return ORDER.map(d => Math.max(1, Math.round(10 * Math.pow(10, e * d / 10) * Math.pow(10, r.normal(0, 0.08))))).join(",");
  },
};

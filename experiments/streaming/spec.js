// Stream segregation: the tone rate at which A-B-A splits into two streams when it gets faster ("split") and at which
// it joins again when it gets slower ("fuse"), for four frequency differences. Values are tone intervals in ms; the
// chart shows tones per second.
import { SEMIS, SERIES, stepsOf, noneOf, msAt, akey, resultString } from "./logic.js";

export default {
  id: "streaming",
  legacy: ["exp_streaming"],
  parse(c) {
    const o = { split: {}, fuse: {} };
    for (const m of c.matchAll(/(split|fuse)(\d+):(\d+)/g)) if (+m[3] > 0) o[m[1]][+m[2]] = 1000 / +m[3];
    return Object.keys(o.split).length || Object.keys(o.fuse).length ? o : null;
  },
  chart: {
    // The measured value (rate) across, the chosen condition (semitones) up, as on the experiment page.
    type: "xy", swap: true, stat: "geo", xs: SEMIS, xScale: "lin", xRange: [0, 14], yScale: "log", yRange: [1000 / 300, 1000 / 42],
    xTick: v => v, xLabel: "streaming.chart.x", yLabel: "streaming.chart.y",
    series: [
      { id: "split", label: "streaming.series.split", color: "accent" },
      { id: "fuse", label: "streaming.series.fuse", color: "blue" },
    ],
    condName: (v, t) => t("streaming.chart.cond", { v }),
  },
  /** One made-up student (sample data): boundaries near those in textbooks, each percept lasting a little longer. */
  sample(r) {
    const base = { 2: 42, 4: 68, 8: 125, 12: 165 }, person = r.normal(0, 0.06), ans = {};
    for (const sm of SEMIS) {
      for (const sr of SERIES) {
        const faster = sr.id === "split", b = base[sm] * Math.pow(10, person + (faster ? -0.04 : 0.04) + r.normal(0, 0.05));
        const steps = stepsOf(sr), i = steps.findIndex(k => (msAt(k) > b) !== faster);   // the first step that sounds different
        ans[akey(sr.id, sm)] = i < 0 ? sr.to : i === 0 ? noneOf(sr) : steps[i - 1];
      }
    }
    return resultString(ans);
  },
};

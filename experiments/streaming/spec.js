// Stream segregation: the tone rate at which A-B-A splits into two streams ("split") and fuses back ("fuse"),
// for four frequency differences. Values are tone intervals in ms; the chart shows tones per second.
const STEPS = [2, 4, 8, 12];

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
    type: "xy", swap: true, stat: "geo", xs: STEPS, xScale: "lin", xRange: [0, 14], yScale: "log", yRange: [1000 / 260, 1000 / 18],
    xTick: v => v, xLabel: "streaming.chart.x", yLabel: "streaming.chart.y",
    series: [
      { id: "split", label: "streaming.series.split", color: "accent" },
      { id: "fuse", label: "streaming.series.fuse", color: "blue" },
    ],
    condName: (v, t) => t("streaming.chart.cond", { v }),
  },
  sample(r) {
    const base = { 2: 70, 4: 105, 8: 150, 12: 190 };
    const out = [];
    for (const s of STEPS) out.push(`split${s}:${Math.round(base[s] * Math.pow(10, r.normal(0, 0.08)))}`);
    for (const s of STEPS) out.push(`fuse${s}:${Math.round(base[s] * 1.35 * Math.pow(10, r.normal(0, 0.08)))}`);
    return out.join(", ");
  },
};

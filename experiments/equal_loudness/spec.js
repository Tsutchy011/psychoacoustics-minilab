// Equal loudness: level (dB re the 1 kHz standard) that sounds as loud, per frequency.
import { pairs } from "../../js/stats.js";

export const FREQS = [125, 250, 500, 2000, 4000, 8000];   // comparison frequencies (the student page uses the same list)
const hz = f => (f >= 1000 ? f / 1000 + " kHz" : f + " Hz");

export default {
  id: "equal_loudness",
  legacy: ["exp_equal_loudness"],
  parse(c) { const o = pairs(c, FREQS); return o && { main: o }; },
  chart: {
    type: "xy", stat: "mean", xs: FREQS, xScale: "log", xRange: [90, 11000], yScale: "lin",
    fixed: { 1000: 0 }, xTicks: [125, 250, 500, 1000, 2000, 4000, 8000], xTick: f => (f >= 1000 ? f / 1000 + "k" : f),
    xLabel: "equal_loudness.chart.x", yLabel: "equal_loudness.chart.y",
    series: [{ id: "main", label: "", color: "accent" }],
    mark: { x: 1000, label: "equal_loudness.chart.mark" },
    condName: f => hz(f),
  },
  sample(r) {
    const f = [[125, 14, 6], [500, 3, 4], [4000, -5, 4]];
    return f.map(([x, m, sd]) => `${x}:${Math.round(r.normal(m, sd))}`).join(", ");
  },
};

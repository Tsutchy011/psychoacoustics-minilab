// Masking pattern: amount of masking (dB) around a 1 kHz noise, on an ERB-number axis.
import { pairs, erbN } from "../../js/stats.js";

export const FREQS = [570, 760, 1000, 1300, 1660];   // signal frequencies (Hz); the page uses them too (logic.js)

export default {
  id: "masking_pattern",
  legacy: ["exp_masking_pattern"],
  parse(c) { const o = pairs(c, FREQS); return o && { main: o }; },
  chart: {
    type: "xy", stat: "mean", xs: FREQS, xScale: "erb", xRange: [erbN(1000) - 5, erbN(1000) + 5], yScale: "lin",
    xTick: f => String(f / 1000), xLabel: "masking_pattern.chart.x", yLabel: "masking_pattern.chart.y",
    series: [{ id: "main", label: "", color: "accent" }],
    mark: { x: 1000, label: "masking_pattern.chart.mark" },
    condName: f => f + " Hz",
  },
  sample(r) {
    const m = [[570, 4], [760, 16], [1000, 30], [1300, 20], [1660, 9]];
    return m.map(([f, v]) => `${f}:${Math.round(r.normal(v, 5) / 5) * 5}`).join(", ");
  },
};

// Equal loudness: level (dB re the 1 kHz standard) that sounds as loud, per frequency.
import { pairs, signed, topRows } from "../../js/stats.js";

export const FREQS = [125, 250, 500, 2000, 4000, 8000];   // comparison frequencies (the student page uses the same list)
const hz = f => (f >= 1000 ? f / 1000 + " kHz" : f + " Hz");

export default {
  id: "equal_loudness",
  legacy: ["exp_equal_loudness"],
  parse(c) { const o = pairs(c, FREQS); return o && { main: o }; },
  chart: {
    type: "xy", stat: "mean", xs: FREQS, xScale: "log", xRange: [90, 11000], yScale: "lin", unit: " dB",
    fixed: { 1000: 0 }, xTicks: [125, 250, 500, 1000, 2000, 4000, 8000], xTick: f => (f >= 1000 ? f / 1000 + "k" : f),
    xLabel: "equal_loudness.chart.x", yLabel: "equal_loudness.chart.y",
    series: [{ id: "main", label: "", color: "accent" }],
    mark: { x: 1000, label: "equal_loudness.chart.mark" },
    condName: f => hz(f),
  },
  summary(st, t) {
    const got = st.main.filter(r => r.n);
    if (!got.length) return "";
    const most = topRows(got), least = topRows(got, r => r.v, -1), names = rows => rows.map(r => r.label).join(t("share.and"));
    return [
      t("equal_loudness.summary", { list: got.map(r => t("equal_loudness.summaryItem", { label: r.label, v: signed(Math.round(r.v)) })).join(t("equal_loudness.join")) }),
      most.length && least.length ? t("equal_loudness.summaryMost", { most: names(most), least: names(least) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  sample(r) {
    const f = [[125, 14, 6], [500, 3, 4], [4000, -5, 4]];
    return f.map(([x, m, sd]) => `${x}:${Math.round(r.normal(m, sd))}`).join(", ");
  },
};

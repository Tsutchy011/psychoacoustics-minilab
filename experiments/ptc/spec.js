// Psychophysical tuning curve: threshold rise (dB) of a 1 kHz probe per masker frequency.
import { pairs, topRows } from "../../js/stats.js";

export const FREQS = [600, 800, 900, 1000, 1100, 1200, 1400];   // masker centre frequencies (Hz); the page uses them too (logic.js)

export default {
  id: "ptc",
  legacy: ["exp_ptc"],
  parse(c) { const o = pairs(c, FREQS); return o && { main: o }; },
  chart: {
    type: "xy", stat: "mean", xs: FREQS, xScale: "lin", xRange: [500, 1500], yScale: "lin", unit: " dB",
    xTick: f => String(f / 1000), xLabel: "ptc.chart.x", yLabel: "ptc.chart.y",
    series: [{ id: "main", label: "", color: "accent" }],
    mark: { x: 1000, label: "ptc.chart.mark" },
    condName: f => f + " Hz",
  },
  summary(st, t) {
    const got = st.main.filter(r => r.n), at = f => got.find(r => r.x === f);
    if (!got.length) return "";
    const top = topRows(got), low = at(600), high = at(1400);
    return [
      top.length ? t("ptc.summary", { label: top.map(r => r.label).join(t("share.and")), v: Math.round(top[0].v) }) : "",
      low && high ? t("ptc.summarySides", { lo: Math.round(low.v), hi: Math.round(high.v) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  sample(r) {
    const peak = r.normal(35, 5), w = Math.max(80, r.normal(160, 30));
    return FREQS.map(f => `${f}:${Math.max(0, Math.round((peak * Math.exp(-Math.abs(f - 1000) / w) + r.normal(0, 3)) / 5) * 5)}`).join(", ");
  },
};

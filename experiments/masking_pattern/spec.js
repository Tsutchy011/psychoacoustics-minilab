// Masking pattern: amount of masking (dB) around a 1 kHz noise, on an ERB-number axis.
import { pairs, erbN, topRows } from "../../js/stats.js";

export const FREQS = [570, 760, 1000, 1300, 1660];   // signal frequencies (Hz); the page uses them too (logic.js)

export default {
  id: "masking_pattern",
  legacy: ["exp_masking_pattern"],
  parse(c) { const o = pairs(c, FREQS); return o && { main: o }; },
  chart: {
    type: "xy", stat: "mean", xs: FREQS, xScale: "erb", xRange: [erbN(1000) - 5, erbN(1000) + 5], yScale: "lin", unit: " dB",
    xTick: f => String(f / 1000), xLabel: "masking_pattern.chart.x", yLabel: "masking_pattern.chart.y",
    series: [{ id: "main", label: "", color: "accent" }],
    mark: { x: 1000, label: "masking_pattern.chart.mark" },
    condName: f => f + " Hz",
  },
  summary(st, t) {
    const got = st.main.filter(r => r.n);
    if (!got.length) return "";
    const top = topRows(got);
    const side = rows => ({ f: rows.map(r => r.x).join(t("masking_pattern.and")), v: rows.reduce((a, r) => a + r.v, 0) / rows.length });
    const low = got.filter(r => r.x < 1000), high = got.filter(r => r.x > 1000);
    return [
      top.length ? t("masking_pattern.summary", { label: top.map(r => r.label).join(t("share.and")), v: Math.round(top[0].v) }) : "",
      low.length === 2 && high.length === 2 ? t("masking_pattern.summarySides", { fl: side(low).f, lo: Math.round(side(low).v), fh: side(high).f, hi: Math.round(side(high).v) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  sample(r) {
    const m = [[570, 4], [760, 16], [1000, 30], [1300, 20], [1660, 9]];
    return m.map(([f, v]) => `${f}:${Math.round(r.normal(v, 5) / 5) * 5}`).join(", ");
  },
};

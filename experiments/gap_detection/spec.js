// Gap detection: shortest gap heard (ms), broadband noise ("wide") and a band at 500 Hz ("nb500").
import { fmt } from "../../js/stats.js";

export default {
  id: "gap_detection",
  legacy: ["exp_gap_detection"],
  parse(c) {
    const o = {};
    for (const m of c.matchAll(/(wide|nb500):\s*([\d.]+)ms/g)) o[m[1]] = +m[2];
    return Object.keys(o).length ? { main: o } : null;
  },
  chart: {
    type: "cat", stat: "median", yScale: "log", yLabel: "gap_detection.chart.y", unit: " ms",
    cats: [{ id: "wide", label: "gap_detection.cat.wide" }, { id: "nb500", label: "gap_detection.cat.nb500" }],
    series: [{ id: "main", label: "", color: "accent" }],
  },
  summary(st, t) {
    const got = st.main.filter(r => r.n), at = id => got.find(r => r.x === id);
    if (!got.length) return "";
    const wide = at("wide"), band = at("nb500"), ratio = wide && band ? band.v / wide.v : 0;
    return [
      t("gap_detection.summary", { list: got.map(r => t("gap_detection.summaryItem", { label: r.label, v: fmt(r.v) })).join(t("gap_detection.join")) }),
      ratio >= 1.15 ? t("gap_detection.summaryRatio", { r: fmt(ratio) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  sample(r) {
    const w = 3 * Math.pow(10, r.normal(0, 0.15)), n = 12 * Math.pow(10, r.normal(0, 0.18));
    return `wide: ${w.toFixed(1)}ms, nb500: ${n.toFixed(1)}ms`;
  },
};

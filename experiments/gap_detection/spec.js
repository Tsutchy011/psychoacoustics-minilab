// Gap detection: shortest gap heard (ms), broadband noise ("wide") and a band at 500 Hz ("nb500").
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
  sample(r) {
    const w = 3 * Math.pow(10, r.normal(0, 0.15)), n = 12 * Math.pow(10, r.normal(0, 0.18));
    return `wide: ${w.toFixed(1)}ms, nb500: ${n.toFixed(1)}ms`;
  },
};

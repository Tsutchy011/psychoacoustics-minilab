// Frequency discrimination: Δf/f (%) at 1 kHz and 4 kHz (2-down 1-up).
export default {
  id: "freq_dl",
  legacy: ["exp_freq_dl"],
  parse(c) {
    const o = {};
    for (const m of c.matchAll(/(\d+)Hz:\s*df=([\d.]+)Hz\s*\(([\d.]+)%\)/g)) if (+m[1] === 1000 || +m[1] === 4000) o[+m[1]] = +m[3];
    return Object.keys(o).length ? { main: o } : null;
  },
  chart: {
    type: "cat", stat: "median", yScale: "log", yLabel: "freq_dl.chart.y", unit: "%",
    cats: [{ id: 1000, text: "1 kHz" }, { id: 4000, text: "4 kHz" }],
    series: [{ id: "main", label: "", color: "accent" }],
  },
  summary(st, t) {
    const items = st.main.filter(r => r.n).map(r => t("freq_dl.summaryItem", { label: r.label, hz: (r.v * r.x / 100).toPrecision(2), pct: r.v.toPrecision(2) }));
    return items.length ? t("freq_dl.summary", { list: items.join(t("freq_dl.join")) }) : "";
  },
  sample(r) {
    return [[1000, 0.3], [4000, 0.5]].map(([f, p]) => {
      const pct = p * Math.pow(10, r.normal(0, 0.25));
      return `${f}Hz: df=${(f * pct / 100).toFixed(1)}Hz (${pct.toFixed(2)}%)`;
    }).join(", ");
  },
};

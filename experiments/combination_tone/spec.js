// Combination tone: the pitch heard (Hz) for four tone pairs, against 2f1−f2. "-" = not heard.
export const PAIRS = [[1000, 1200], [1200, 1440], [1600, 1920], [1400, 1960]];   // [f1, f2] (the student page uses the same list)

export default {
  id: "combination_tone",
  legacy: ["exp_combination_tone"],
  parse(c) {
    const o = {}, miss = {};
    for (const m of c.matchAll(/(\d+)\/(\d+):([\d.]+|-)/g)) {
      const k = m[1] + "/" + m[2];
      if (m[3] === "-") miss[k] = 1; else o[k] = +m[3];
    }
    return Object.keys(o).length || Object.keys(miss).length ? { main: o, _miss: miss } : null;
  },
  chart: {
    type: "cat", stat: "median", yScale: "lin", zero: false, unit: " Hz",
    xLabel: "combination_tone.chart.x", yLabel: "combination_tone.chart.y",
    cats: PAIRS.map(([a, b]) => ({ id: a + "/" + b, text: `${a}/${b}`, ref: 2 * a - b })),
    series: [{ id: "main", label: "", color: "accent" }],
    refLabel: "combination_tone.chart.ref", missLabel: "combination_tone.chart.miss",
  },
  sample(r) {
    return PAIRS.map(([a, b]) => `${a}/${b}:${r.chance(0.15) ? "-" : Math.round(r.normal(2 * a - b, 25))}`).join(", ");
  },
};

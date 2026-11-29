// Spatial release from masking: words correct (%) at three SNRs, noise from the front or from the right.
import { signed } from "../../js/stats.js";

export const SNRS = [-6, -3, 0];

export default {
  id: "srm",
  legacy: ["exp_srm"],
  parse(c) {
    const o = { az0: {}, az90: {} }, srm = {};
    for (const m of c.matchAll(/az(0|90)([+-]?\d+):(\d+)/g)) o["az" + m[1]][+m[2]] = +m[3];
    const s = c.match(/SRM:(-?[\d.]+)/);
    if (s) srm.all = +s[1];
    return Object.keys(o.az0).length || Object.keys(o.az90).length ? { az0: o.az0, az90: o.az90, srm } : null;
  },
  chart: {
    type: "xy", stat: "mean", xs: SNRS, xScale: "lin", xRange: [-7, 1], yScale: "lin", yRange: [0, 100],
    xTick: signed, xLabel: "srm.chart.x", yLabel: "srm.chart.y",
    series: [
      { id: "az0", label: "srm.series.same", color: "gray" },
      { id: "az90", label: "srm.series.apart", color: "accent" },
      { id: "srm", label: "srm.series.srm", color: "ink", plot: false, stat: "median", single: true, unit: " dB" },
    ],
    condName: (v, t) => t("srm.chart.cond", { v: signed(v) }),
  },
  sample(r) {
    const q = v => Math.round(Math.min(100, Math.max(0, v)) / 25) * 25;
    const a0 = SNRS.map((s, i) => `az0${s < 0 ? s : "+" + s}:${q(r.normal([30, 50, 70][i], 18))}`);
    const a9 = SNRS.map((s, i) => `az90${s < 0 ? s : "+" + s}:${q(r.normal([55, 75, 90][i], 15))}`);
    return [...a0, ...a9, `SRM:${r.normal(3.5, 1.5).toFixed(1)}`].join(", ");
  },
};

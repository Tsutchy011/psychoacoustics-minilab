// Gaps in noise and reverberation: words correct (%) in steady noise, gappy noise, gappy noise + reverberation.
import { signed } from "../../js/stats.js";

export const CONDS = ["steady_dry", "mod_dry", "mod_rev"];

export default {
  id: "reverb",
  legacy: ["exp_reverb"],
  parse(c) {
    const o = {};
    for (const m of c.matchAll(/(steady_dry|mod_dry|mod_rev):(\d+)/g)) o[m[1]] = +m[2];
    return Object.keys(o).length ? { main: o } : null;
  },
  chart: {
    type: "cat", stat: "mean", yScale: "lin", yRange: [0, 100], yLabel: "reverb.chart.y", unit: "%", bars: true,
    cats: CONDS.map(id => ({ id, label: "reverb.cat." + id })),
    series: [{ id: "main", label: "", color: "accent" }],
  },
  summary(st, t) {
    const got = st.main.filter(r => r.n);
    if (!got.length) return "";
    const [steady, mod, rev] = CONDS.map(id => got.find(r => r.x === id));
    return [
      t("reverb.summary", { list: got.map(r => t("reverb.summaryItem", { label: r.label.replace(/\n/g, t("share.sp")), v: Math.round(r.v) })).join(t("reverb.join")) }),
      steady && mod && rev ? t("reverb.summaryDiff", { mod: signed(Math.round(mod.v) - Math.round(steady.v)), rev: signed(Math.round(rev.v) - Math.round(mod.v)) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  sample(r) {
    const m = { steady_dry: 40, mod_dry: 75, mod_rev: 45 };
    return CONDS.map(k => `${k}:${Math.round(Math.min(100, Math.max(0, r.normal(m[k], 14))) / 12.5) * 12.5 | 0}`).join(", ");
  },
};

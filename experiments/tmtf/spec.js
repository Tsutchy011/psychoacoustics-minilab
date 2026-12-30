// TMTF: modulation detection thresholds (20 log m, dB) at four modulation rates. The chart lies like the student's own one:
// shallow on top, so that the line falls where hearing passes on less of the modulation.
import { fmt, signed } from "../../js/stats.js";
import { RATES, HIGHEST, LOWEST, percent, typical, readResult, resultText } from "./logic.js";

export default {
  id: "tmtf",
  parse(c) {
    const main = readResult(c);
    return main && { main };
  },
  chart: {
    // The median: a threshold beyond the range of the task is sent as its end
    type: "xy", stat: "median", xs: RATES, xScale: "log", xRange: [2.6, 640], yScale: "lin", unit: " dB",
    yRange: [LOWEST, HIGHEST], yStep: 6, flip: true,
    condName: (f, t) => t("tmtf.chart.cond", { f }),
    xLabel: "tmtf.chart.x", yLabel: "tmtf.chart.y",
    series: [{ id: "main", label: "", color: "accent" }],
    ref: { f: typical, label: "tmtf.chart.ref" },
  },
  summary(st, t) {
    const got = st.main.filter(r => r.n), at = f => got.find(r => r.x === f);
    if (!got.length) return "";
    const lo = at(RATES[0]), hi = at(RATES.at(-1)), ratio = lo && hi ? Math.pow(10, (hi.v - lo.v) / 20) : 0;
    return [
      t("tmtf.summary", { list: got.map(r => t("tmtf.summaryItem", { f: r.x, db: signed(Math.round(r.v)), p: percent(r.v) })).join(t("tmtf.join")) }),
      ratio >= 1.5 ? t("tmtf.summaryRatio", { hi: hi.x, lo: lo.x, r: fmt(ratio) }) : "",
    ].filter(Boolean).join(t("share.sp"));
  },
  /** Made-up answers for trying the share page: one person hears better or worse at every rate. */
  sample(r) {
    const own = r.normal(0, 2.5);
    return resultText(Object.fromEntries(RATES.map(f => [f, typical(f) + own + r.normal(0, 2)])));
  },
};

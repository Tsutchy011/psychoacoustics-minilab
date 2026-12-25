// Sound localization over earphones: six directions, broadband noise.
// Value: "wide:" hit % / left-right error (deg) / front-back confusions (%) [/ 18 answer digits].
// The 18 digits: for the presented directions L90, L45, front, R45, R90, back (in that order),
// the three answers given (1–6, same numbering), sorted within each group of three.
// The class version also measured low- and high-pass noise ("low:…", "high:…"). parse() still reads those parts,
// so pasted class results work, but this version measures and shows only "wide".
export const CONDS = ["wide"];
export const AZ = [-90, -45, 0, 45, 90, 180];
const lateral = i => (AZ[i] === 180 ? 0 : AZ[i]);

export default {
  id: "localization",
  legacy: ["exp_localization"],
  parse(c) {
    const hit = {}, lat = {}, fb = {}, ans = {};
    for (const m of c.matchAll(/(wide|low|high):(\d+)\/(\d+)\/(\d+)(?:\/([1-6]{18}))?/g)) {
      hit[m[1]] = +m[2]; lat[m[1]] = +m[3]; fb[m[1]] = +m[4];
      if (m[5]) ans[m[1]] = m[5];
    }
    return Object.keys(hit).length ? { fb, lat, hit, _ans: ans } : null;
  },
  chart: {
    type: "cat", stat: "mean", yScale: "lin", yRange: [0, 100], yLabel: "localization.chart.y", unit: "%", bars: true,
    cats: CONDS.map(id => ({ id, label: "localization.cat." + id })),          // "wide" only (the matrix follows)
    series: [
      { id: "fb", label: "localization.series.fb", color: "accent" },
      { id: "lat", label: "localization.series.lat", color: "gray", plot: false, unit: "°" },
      { id: "hit", label: "localization.series.hit", color: "gray", plot: false, unit: "%" },
    ],
    hline: { v: 50, label: "localization.chart.chance" },
    matrix: {
      rep: 3, fb: [2, 5],
      dirs: ["L90", "L45", "F", "R45", "R90", "B"].map(d => "localization.dir." + d),
    },
  },
  summary(st, t) {
    const [fb, lat, hit] = [st.fb[0], st.lat[0], st.hit[0]];
    return fb.n && lat.n && hit.n ? t("localization.summary", { hit: Math.round(hit.v), lat: Math.round(lat.v), fb: Math.round(fb.v) }) : "";
  },
  sample(r) {
    const pc = 0.78, pfb = 0.2;                     // made-up answers: mostly right, some front–back confusions
    const groups = [];
    let hits = 0, latErr = 0, fbN = 0, fbT = 0;
    for (let d = 0; d < 6; d++) {
      const g = [];
      for (let k = 0; k < 3; k++) {
        let a = d;
        if ((d === 2 || d === 5) && r.chance(pfb)) a = d === 2 ? 5 : 2;
        else if (!r.chance(pc)) a = Math.min(4, Math.max(0, d === 5 ? 2 + (r.chance(0.5) ? 1 : -1) : d + (r.chance(0.5) ? 1 : -1)));
        if (a === d) hits++;
        if (d === 2 || d === 5) { fbT++; if ((d === 2 && a === 5) || (d === 5 && a === 2)) fbN++; }
        latErr += Math.abs(lateral(d) - lateral(a));
        g.push(a + 1);
      }
      groups.push(g.sort((x, y) => x - y).join(""));
    }
    return `wide:${Math.round(hits / 18 * 100)}/${Math.round(latErr / 18)}/${Math.round(fbN / fbT * 100)}/${groups.join("")}`;
  },
};

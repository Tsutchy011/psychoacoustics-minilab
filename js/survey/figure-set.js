// The controls of 統計の図, and the settings that make the style of a figure: its kind, how the numbers are shown, colours and
// sizes. They stand in the card of a figure (js/survey/figure-card.js) and in スタイルをまとめて設定 (js/survey/style-card.js),
// where they are for several figures at once. The words of the tab are added to the site's here (svf.).
//   styleParts({ now, work, change, type, mixed }) → { kind(figs), how(only), names(), color(), shape() }: each gives the nodes of one part
//     now(): { def, R }, the figure and its numbers (figureOf); work(def): the numbers of another definition, for the small
//     pictures; change(values): some of the settings are to be others; type(values): the same while a text is being typed;
//     only(key): which of the ways to show the numbers (unit, sort, top …). For several figures at once: figs, all of them, and
//     mixed(key): they differ in this setting, so that none of its choices is the one of now
// Styles: .sv-fig-* in css/survey-panel.css.

import { t, plain } from "../i18n.js";
import { el, put } from "../util.js";
import { breakJa } from "../wrap-ja.js";
import { palette } from "../charts.js";
import { addPageWords } from "./words.js";
import { FIG_LIMITS, FAMILY, wordsAtFirst, rareIn } from "./figure.js";
import { figSvg } from "./figure-chart.js";
import { valueText, titleOf, figWords } from "./figure-text.js";
import ja from "./i18n/figure.ja.js";
import en from "./i18n/figure.en.js";

addPageWords("svf.", ja, en);

export const w = (key, vars) => t("svf." + key, vars);
/** The same for places that draw no line breaks themselves: labels, placeholders, options, files, pictures. */
export const p = (key, vars) => plain(w(key, vars));

const TOPS = [3, 5, 8, 10, 15, 20, 30, 40];
const COLORS = ["", "1", "2", "3", "4", "5", "6", "mono"];
/** What each kind of figure lets one choose, and in which order. */
const USES = {
  bar: ["unit", "sort", "top", "line", "values", "share"], column: ["unit", "sort", "top", "line", "values", "share"],
  donut: ["unit", "sort", "values"], stack: ["unit", "sort", "values"], likert: ["sort", "values"], heat: ["unit", "sort", "values"], cloud: ["top", "rare"], rate: ["unit", "sort", "flip", "line", "values", "share"],
  hist: ["unit", "stat", "bins", "line"], dots: ["sort", "stat", "line"], box: ["sort", "flip", "stat", "dots", "line"], violin: ["sort", "flip", "dots", "line"],
  mean: ["shape", "err", "sort", "flip", "dots", "line", "join", "values"], pair: ["stat", "line", "values"], scatter: ["fit"], corr: [],
};
const AXES = { bar: ["xName"], rate: ["xName"], stack: ["xName"], heat: ["xName"], donut: [], cloud: [], corr: [] };        // the others: both

export const copyOf = x => JSON.parse(JSON.stringify(x));
export const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const without = (list, some) => list.filter(k => !some.includes(k));
export const same = (a, b) => a.length === b.length && a.every(k => b.includes(k));
/** A number as it is typed: 48.2, ４８, −1, or 23:30 where the answers are times. Nothing, or something else: null. */
function toNum(s, unit) {
  const x = String(s).normalize("NFKC").replace(/[−ー–]/g, "-").trim(), m = unit ? x.match(/^(-?\d{1,3}):(\d{2})$/) : null;
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return x === "" || !Number.isFinite(Number(x)) ? null : Number(x) * (unit === "clock" ? 60 : 1);
}

// ---------------------------------------------------------------- controls

export const typing = a => !!a && a.matches('textarea, input:not([type="checkbox"], [type="radio"])');
/**
 * Fill a part of the settings anew. The focus stays on the same control (data-fk), and a list stays where it was scrolled
 * to (data-top). A field that is being typed in is left alone; so is an open menu while only the answers have changed.
 */
export function fill(node, build, live = false) {
  const a = document.activeElement, inside = !!a && node.contains(a);
  if (inside && (typing(a) || (live && a.matches("select")))) return;
  const fk = inside ? a.dataset.fk : "", tops = [...node.querySelectorAll("[data-top]")].map(n => [n.dataset.top, n.scrollTop]);
  put(node, build());
  for (const [k, y] of tops) { const n = node.querySelector(`[data-top="${k}"]`); if (n) n.scrollTop = y; }
  let b = fk ? node.querySelector(`[data-fk="${CSS.escape(fk)}"]`) : null;
  if (b && b.disabled) b = b.parentNode.querySelector("button:not(:disabled)");
  if (b) b.focus({ preventScroll: true });
}

export const field = (label, ...kids) => el("div", { class: "field sv-an-field" }, el("span", {}, label), ...kids);
/** One of a few: buttons side by side. */
export const seg = (key, options, value, onPick, label) => el("div", { class: "seg sv-an-seg", role: "group", "aria-label": label, "data-testid": "fig-" + key },
  options.map(o => el("button", { type: "button", "aria-pressed": String(o.id === value), "data-value": o.id, "data-fk": `${key}:${o.id}`, onclick: () => { if (o.id !== value) onPick(o.id); } }, o.label)));
/** One of many: a menu. */
export const menu = (key, options, value, onPick, label) => {
  const node = el("select", { "aria-label": label, "data-fk": key, "data-testid": "fig-" + key, onchange: () => onPick(node.value) }, options.map(o => el("option", { value: o.id, selected: o.id === value }, plain(o.label))));
  return node;
};
export const flag = (key, on, onPick, label) => el("label", { class: "choice" }, el("input", { type: "checkbox", checked: on, "data-fk": key, "data-testid": "fig-" + key, onchange: e => onPick(e.target.checked) }), el("span", {}, label));
export const number = (key, value, unit, onSet, label, ph = "") => {
  const node = el("input", { type: "text", inputmode: unit ? "text" : "decimal", class: "sv-fig-num", autocomplete: "off", "aria-label": label, placeholder: ph, "data-fk": key, "data-testid": "fig-" + key, oninput: () => onSet(toNum(node.value, unit)) });
  node.value = value == null ? "" : valueText(value, unit);
  return node;
};
/** A figure as a small picture without words, to choose from. */
export const thumb = (R, def, width) => { const s = el("span", { class: "sv-fig-thumb", "aria-hidden": "true" }); s.innerHTML = figSvg(R, def, { width, small: true, pal: palette(), words: figWords(R, def, t) }).replace(/ role="img"/, ""); return s; };

// ---------------------------------------------------------------- the settings that make the style

export function styleParts({ now, work, change, type, mixed = () => false }) {
  /** The kinds that fit. figs: several figures, [{ def, R }], for which one is chosen together: also those that only some can be. */
  function kind(figs = [now()]) {
    const all = [...new Set(figs.flatMap(f => f.R.kinds))];
    if (!all.length) return [el("p", { class: "hint" }, figs[0].def.of.length ? w("none.kind") : w("c.kind.note"))];
    // The one with the most bars shows best what a kind looks like
    const bars = f => Math.max(0, ...(f.R.bands || []).map(b => b.cells.filter(c => c.k).length)), order = figs.length > 1 ? [...figs].sort((a, b) => bars(b) - bars(a)) : figs;
    return [el("div", { class: "sv-fig-kinds", role: "group", "aria-label": p("c.kind"), "data-testid": "fig-kinds" }, all.map((k, i) => {
      const can = order.filter(f => f.R.kinds.includes(k)), on = can.every(f => f.R.kind === k), [{ def, R }] = can, d = { ...def, kind: k };
      return el("button", { type: "button", "aria-pressed": String(on), "data-fk": "k:" + k, "data-testid": "fig-kind-" + k, onclick: () => { if (!on || can.some(f => f.def.kind !== k)) change({ kind: k }); } },
        thumb(on ? R : work(d), d, 104), el("span", {}, w("kind." + k)),
        can.length < figs.length ? el("small", {}, w("c.kind.some", { n: can.length })) : i === 0 && all.length > 1 ? el("small", {}, w("c.kind.best")) : null);
    }))];
  }

  /** What this kind of figure can show in more than one way. */
  function how(only = () => true) {
    const { def, R } = now();
    const uses = USES[R.kind] || [], fam = FAMILY[R.kind], unit = R.axis ? R.axis.unit : "", bands = R.xs ? R.xs.length : 0;
    const one = (key, ids, picked = def[key] || ids[0], word = x => x || "auto") => field(w("c." + key), seg(key, ids.map(x => ({ id: x, label: w(`c.${key}.${word(x)}`) })), mixed(key) ? null : picked, x => change({ [key]: x }), p("c." + key)));
    const some = (key, on, onPick) => { const node = flag(key, on && !mixed(key), onPick, w("c." + key)); node.querySelector("input").indeterminate = mixed(key); return node; };
    const yes = key => some(key, def[key], x => change({ [key]: x }));
    const draw1 = {
      unit: () => (R.kind !== "hist" || R.group ? one("unit", ["p", "n"], def.unit) : null),
      sort: () => {
        const rows1 = ["stack", "likert", "heat"].includes(R.kind), auto = R.multi && !rows1 ? "desc" : "form", number2 = fam !== "count" || rows1;
        if (fam === "count" ? (rows1 ? R.vars.length < 2 : (R.cats || []).length < 3) : bands < 2) return null;
        return one("sort", ["form", "desc", "asc"], def.sort || auto, x => (x === "form" ? (def.order.length ? "own" : "form") : number2 ? (x === "desc" ? "high" : "low") : x));
      },
      top: () => {
        const v = R.vars[0], n = v.opts ? v.opts.length : 0, first = v.text ? Math.min(wordsAtFirst(R.kind), n) : 0;
        if (n < 6 || R.yes) return null;
        return field(w("c.top"), menu("top", [...(v.text ? [] : [{ id: "0", label: p("c.top.all") }]), ...[...new Set([...TOPS, first, def.top])].filter(x => x > 0 && (x < n || x === def.top || x === first)).sort((a, b) => a - b).map(x => ({ id: String(x), label: p("c.top.n", { n: x }) }))], String(def.top || first), x => change({ top: Number(x) }), p("c.top")));
      },
      shape: () => one("shape", ["dot", "bar"]),
      err: () => one("err", ["sd", "se", "ci", "none"]),
      stat: () => one("stat", R.kind === "box" ? ["mean", "none"] : ["mean", "med", "none"], R.kind === "box" && def.stat === "med" ? "mean" : def.stat),
      dots: () => (R.several && R.kind !== "mean" && R.group ? null : one("dots", ["", "on", "off"], def.dots)),
      flip: () => one("flip", ["", "h", "v"], def.flip),
      bins: () => (R.axis && !R.axis.scale ? field(w("c.bins"), number("bins", def.bins || null, unit, x => type({ bins: x || 0 }), p("c.bins"), p("c.bins.auto"))) : null),
      line: () => field(w("c.line"), number("line", def.line, fam === "count" ? "" : unit, x => type({ line: x }), p("c.line"), p("c.line.none"))),
      values: () => some("values", def.parts.values, x => change({ parts: { ...def.parts, values: x } })),
      share: () => (def.unit === "p" ? yes("share") : null), join: () => (bands > 1 ? yes("join") : null), fit: () => yes("fit"),
      rare: () => some("rare", rareIn(def, R.vars[0]), x => change({ rare: x ? "on" : "off" })),
    };
    const picks = uses.filter(only).map(k => [k, draw1[k]()]).filter(x => x[1]), isFlag = k => ["values", "share", "join", "fit", "rare"].includes(k);
    const worded = R.all.some(v => v.worded && v.opts.filter(o => !o.other).length > 2);
    const flags = [...picks.filter(x => isFlag(x[0])).map(x => x[1]), R.test && only("test") ? yes("test") : null].filter(Boolean);
    return [...picks.filter(x => !isFlag(x[0])).map(x => x[1]), flags.length ? el("div", { class: "stack tight" }, flags) : null,
      worded && only("score") ? field(w("c.score"), seg("score", ["", "up", "down", "off"].map(x => ({ id: x, label: w("c.score." + (x || "auto")) })), def.score, x => change({ score: x }), p("c.score")), el("p", { class: "hint" }, w("c.score.note"))) : null].filter(Boolean);
  }

  /** The heading and the names of the axes: they belong to one figure. */
  function names() {
    const { def, R } = now();
    const line1 = (key, max, ph) => {
      const input = el("input", { type: "text", class: "ugc", maxlength: String(max), "aria-label": p("c." + key), placeholder: ph, "data-fk": key, "data-testid": "fig-" + key, oninput: () => type({ [key]: input.value }) });
      input.value = def[key];
      return field(w("c." + key), input);
    };
    return [line1("title", FIG_LIMITS.title, titleOf(R, { ...def, title: "" }, t)), ...((R.kind === "rate" && def.flip === "v" ? null : AXES[R.kind]) || ["xName", "yName"]).map(k => line1(k, FIG_LIMITS.axis, p("c.axis.auto")))];
  }

  function color() {
    const { def, R } = now(), cs = palette().cats;
    const swatch = x => el("button", { type: "button", class: "sv-fig-color", "aria-pressed": String(def.color === x && !mixed("color")), "aria-label": p("c.color." + (x || "auto")), title: p("c.color." + (x || "auto")), "data-value": x, "data-fk": "color:" + x, onclick: () => change({ color: x }) },
      el("span", { style: x === "" ? `background:conic-gradient(${[0, 1, 2, 3].map(i => `${cs[i]} ${i * 90}deg ${i * 90 + 90}deg`).join(",")})` : x === "mono" ? "background:var(--muted)" : `background:${cs[Number(x) - 1]}` }));
    return [field(w("c.color"), el("div", { class: "sv-fig-colors", role: "group", "aria-label": p("c.color"), "data-testid": "fig-color" }, COLORS.filter(x => R.kind !== "corr" || !Number(x)).map(swatch)))];
  }

  /** How large the letters are, how wide the picture is, and what stands in it. */
  function shape() {
    const { def } = now();
    const part1 = key => flag("part-" + key, def.parts[key], x => change({ parts: { ...def.parts, [key]: x } }), w("c.parts." + key));
    return [
      field(w("c.size"), seg("size", ["m", "l", "xl"].map(x => ({ id: x, label: w("c.size." + x) })), def.size, x => change({ size: x }), p("c.size"))),
      field(w("c.ratio"), seg("ratio", ["", "16:9", "4:3", "1:1"].map(x => ({ id: x, label: x || w("c.ratio.auto") })), def.ratio, x => change({ ratio: x }), p("c.ratio"))),
      field(w("c.parts"), el("div", { class: "stack tight" }, part1("title"), part1("stimulus"), part1("note"))),
    ];
  }

  return { kind, how, names, color, shape };
}

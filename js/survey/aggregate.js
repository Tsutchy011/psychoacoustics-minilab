// Class results of a survey: counts per question (teacher's page), and the part that students may see.
// No DOM code: the trial server and the tests use it too.

import { questions, isOther, otherText, isRight, scoreOf, isWhole, LIMITS } from "./form.js";

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

function stats(values) {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b);
  const n = v.length;
  if (!n) return { n: 0, mean: null, median: null, sd: null, min: null, max: null };
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  return { n, mean, median, sd, min: v[0], max: v[n - 1] };
}

/** Numbers written in a short answer with number checking ("1,000" and full-width digits are fine). */
export function toNumber(s) {
  const t = String(s).normalize("NFKC").replace(/,/g, "").trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const isNumeric = q => q.type === "short" && q.valid && q.valid.kind === "number";
/** Free-text questions (results are lists of sentences). */
export const isTextual = q => (q.type === "short" && !isNumeric(q)) || q.type === "paragraph";

function zeroCounts(list) {
  const o = {};
  for (const x of list) o[x.id] = 0;
  return o;
}

/**
 * Count the answers of every question.
 * `rows`: [{ answers, device?, at? }] (answers already parsed; the server checked their shape).
 * Returns { n, per: { <id>: result }, score? }.
 */
export function aggregate(form, rows) {
  const per = {};
  for (const q of questions(form)) {
    const base = { type: q.type, n: 0 };
    if (q.type === "radio" || q.type === "dropdown" || q.type === "checkbox") Object.assign(base, { counts: zeroCounts(q.options), other: [], otherN: 0 });
    else if (q.type === "scale") Object.assign(base, { counts: Object.fromEntries(Array.from({ length: q.hi - q.lo + 1 }, (_, i) => [q.lo + i, 0])) });
    else if (q.type === "rating") Object.assign(base, { counts: Object.fromEntries(Array.from({ length: q.hi }, (_, i) => [i + 1, 0])) });
    else if (q.type === "grid" || q.type === "checkgrid") {
      const counts = {};
      for (const r of q.rows) counts[r.id] = zeroCounts(q.cols);
      Object.assign(base, { counts, rowsN: zeroCounts(q.rows) });
    } else if (isNumeric(q)) Object.assign(base, { values: [] });
    else if (isTextual(q)) Object.assign(base, { texts: [] });
    else Object.assign(base, { counts: {} });   // date, time
    if (q.key && q.key.answer != null) Object.assign(base, { right: 0 });
    per[q.id] = base;
  }

  const scores = [];
  let n = 0;
  for (const row of rows) {
    const a = row && isObj(row.answers) ? row.answers : null;
    if (!a) continue;
    n++;
    for (const q of questions(form)) {
      const v = a[q.id];
      if (v == null) continue;
      const r = per[q.id];
      r.n++;
      switch (q.type) {
        case "radio":
        case "dropdown":
          if (isOther(v)) { r.otherN++; r.other.push(otherText(v)); } else if (v in r.counts) r.counts[v]++;
          break;
        case "checkbox":
          for (const x of Array.isArray(v) ? v : []) {
            if (isOther(x)) { r.otherN++; r.other.push(otherText(x)); } else if (x in r.counts) r.counts[x]++;
          }
          break;
        case "scale":
        case "rating":
          if (v in r.counts) r.counts[v]++;
          break;
        case "grid":
          if (isObj(v)) for (const [rid, cid] of Object.entries(v)) if (r.counts[rid] && cid in r.counts[rid]) { r.counts[rid][cid]++; r.rowsN[rid]++; }
          break;
        case "checkgrid":
          if (isObj(v)) for (const [rid, cs] of Object.entries(v)) {
            if (!r.counts[rid] || !Array.isArray(cs)) continue;
            r.rowsN[rid]++;
            for (const cid of cs) if (cid in r.counts[rid]) r.counts[rid][cid]++;
          }
          break;
        default:
          if (r.values) { const x = toNumber(v); if (x != null) r.values.push(x); }
          else if (r.texts) r.texts.push(String(v));
          else r.counts[v] = (r.counts[v] || 0) + 1;
      }
      if (r.right != null && isRight(q, v)) r.right++;
    }
    if (form.quiz && form.quiz.on && isWhole(a)) {        // a score only once the whole quiz is sent
      const s = scoreOf(form, a);
      if (s) scores.push(s.got);
    }
  }

  for (const q of questions(form)) {
    const r = per[q.id];
    if (q.type === "scale" || q.type === "rating") {
      const vals = [];
      for (const [k, c] of Object.entries(r.counts)) for (let i = 0; i < c; i++) vals.push(Number(k));
      Object.assign(r, pick(stats(vals), ["mean", "median", "sd"]));
    }
    if (r.values) Object.assign(r, pick(stats(r.values), ["mean", "median", "sd", "min", "max"]));
    if (r.counts && (q.type === "date" || q.type === "time")) {
      r.counts = Object.fromEntries(Object.entries(r.counts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
  }

  const out = { n, per };
  if (scores.length) {
    const max = Object.values(per).length ? questions(form).reduce((a, q) => a + (q.key && q.key.answer != null ? (q.key.points == null ? 1 : q.key.points) : 0), 0) : 0;
    const dist = {};
    for (const s of scores) dist[s] = (dist[s] || 0) + 1;
    out.score = { max, dist, ...pick(stats(scores), ["mean", "median", "sd"]) };
  }
  return out;
}

const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));

// ---------------------------------------------------------------- what students see

export const PUB_MAX = 48000;   // characters of JSON the teacher's page may publish

/** May students see the class results of this question now? */
export function studentSees(q, opened = {}) {
  return q.vis === "live" || (q.vis === "after" && !!opened[q.id]);
}

/**
 * The class results that students may see, made on the teacher's page and stored by the server.
 *   opened: { <id>: 1 } questions the teacher has opened (vis "after"), and keys: 1 for quiz answers
 *   shown:  { <id>: { picks?: [text], cats?: [{ name, n }], words?: [{ w, n }], summary?: text } }
 *           what the teacher chose to show for a free-text question (raw answers are never sent)
 * Result: { v: 1, n, items: { <id>: … }, keys?: { <id>: key }, score? }
 */
export function studentView(form, agg, { opened = {}, shown = {} } = {}) {
  const items = {};
  for (const q of questions(form)) {
    if (!studentSees(q, opened)) continue;
    const r = agg.per[q.id];
    if (!r) continue;
    if (isTextual(q)) {
      const s = isObj(shown[q.id]) ? shown[q.id] : {};
      const o = { type: q.type, n: r.n };
      if (Array.isArray(s.picks) && s.picks.length) o.picks = s.picks.slice(0, 30).map(x => String(x).slice(0, LIMITS.paragraph));
      if (Array.isArray(s.cats) && s.cats.length) o.cats = s.cats.slice(0, 20).map(c => ({ name: String(c.name || "").slice(0, 80), n: Math.max(0, Math.round(Number(c.n) || 0)) }));
      if (Array.isArray(s.words) && s.words.length) o.words = s.words.slice(0, 40).map(w => ({ w: String(w.w || "").slice(0, 40), n: Math.max(0, Math.round(Number(w.n) || 0)) }));
      if (typeof s.summary === "string" && s.summary.trim()) o.summary = s.summary.slice(0, 2000);
      items[q.id] = o;
      continue;
    }
    // Everything else is counts. "Other" answers are free text: only their number is shown.
    const o = { ...r };
    delete o.other;
    if (o.values) o.values = o.values.slice(0, 500);
    delete o.right;
    items[q.id] = o;
  }
  const view = { v: 1, n: agg.n, items };
  if (form.quiz && form.quiz.on && opened.keys) {
    const keys = {};
    for (const q of questions(form)) if (q.key && q.key.answer != null) keys[q.id] = q.key;
    view.keys = keys;
    if (agg.score) view.score = agg.score;
  }
  return view;
}

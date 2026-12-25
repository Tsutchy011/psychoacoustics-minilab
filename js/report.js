// 結果のまとめ: one picture to share with the class. From top to bottom: what it is, when and how many people; the chart;
// the numbers as a table; the result in words; how to read the chart. It is made as one SVG string with the colours of
// saved images, for the experiments (js/class-report.js), for 条件別の集計 and the figures of a survey
// (js/survey/analysis-card.js, js/survey/figure-card.js);
// svgToPng (js/charts.js) turns it into the file.
//   reportSvg({
//     eyebrow, title, sub: [line],              eyebrow: a small line over the title
//     charts: [{ title?, svg, text? }],         SVG strings that begin with <svg viewBox="0 0 w h"; text: [paragraph] under it
//     table: { head: [text], rows: [[cell]] },  cell: a text, or { text, note } (note: small, after it)
//     summary: [paragraph], notes: [paragraph], heads: { summary, notes }, foot      heads: the small headings over them
//   }) → "<svg …>"
// No DOM code (the tests run it in Node).

import { FONT, LIGHT, esc } from "./charts.js";
import { widthOf, linesOf, text } from "./svg-text.js";
import { plain } from "./wrap-ja.js";

const M = 48;                            // the margin around everything
const WIDTH = [760, 1100];               // of what is inside it: wider only for a wide chart or table
const HEAD = "#EDF1F6", STRIPE = "#F8FAFC", FAINT = "#7A8596";
const GAP = 26;

const sum = list => list.reduce((a, b) => a + b, 0);
const cellOf = c => (c && typeof c === "object" ? { text: String(c.text ?? ""), note: c.note || "" } : { text: String(c ?? ""), note: "" });
const oneLine = s => plain(String(s)).replace(/\s*\n\s*/g, " ");

/** A chart inside the picture: as wide as it is, or as wide as there is room. */
function nested(svg, room) {
  const m = svg.match(/^<svg viewBox="0 0 ([\d.]+) ([\d.]+)"([^>]*)>/);
  if (!m) return null;
  const W = Number(m[1]), H = Number(m[2]), w = Math.min(room, W), h = (H * w) / W;
  const rest = m[3].replace(/ (?:width|height|role|xmlns)="[^"]*"/g, "");
  return { w, h, at: (x, y) => `<svg x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="0 0 ${W} ${H}"${rest}>${svg.slice(m[0].length)}` };
}

const T = { head: 14, body: 15, note: 12, pad: 12, first: 340 };
const cellWidth = c => widthOf(oneLine(c.text), T.body) + (c.note ? widthOf(oneLine(c.note), T.note) + 3 : 0);

/** How wide each column has to be; the head may take two lines. */
function columnsOf({ head, rows }) {
  return head.map((h, i) => {
    const words = Math.max(widthOf(oneLine(h), T.head) / 2 + 10, ...linesOf(oneLine(h), 120, T.head, 2).map(l => widthOf(l, T.head)));
    const need = Math.max(words, ...rows.map(r => cellWidth(cellOf(r[i])))) + 2 * T.pad;
    return Math.ceil(i ? Math.max(66, need) : Math.min(T.first, Math.max(120, need)));
  });
}

/** The table's columns in `room` px: the numbers on the right get some air, the names take the rest. */
function fitColumns(need, room) {
  const others = need.slice(1), spare = room - sum(need);
  if (spare < 0) {
    const first = Math.max(130, need[0] + spare), left = room - first, k = left / sum(others);
    return [first, ...others.map(w => (k < 1 ? w * k : w))];
  }
  const each = others.map(w => Math.max(w, Math.min(170, w + (spare * 0.7) / Math.max(1, others.length))));
  return [room - sum(each), ...each];
}

function drawTable(table, room, x0, y0, pal) {
  const cols = fitColumns(columnsOf(table), room), at = cols.map((_, i) => x0 + sum(cols.slice(0, i)));
  let s = "", y = y0;
  const row = (cells, { head = false, fill = "" }) => {
    const size = head ? T.head : T.body, lead = size + 5;
    const lines = cells.map((c, i) => (head || i === 0 ? linesOf(oneLine(c.text), cols[i] - 2 * T.pad + 2, size, 2) : linesOf(oneLine(c.text), Math.max(20, cols[i] - 2 * T.pad + 6), size, 1)));
    const n = Math.max(1, ...lines.map(l => l.length)), h = n * lead + 14;
    if (fill) s += `<rect x="${x0}" y="${y.toFixed(1)}" width="${room}" height="${h}" fill="${fill}"/>`;
    cells.forEach((c, i) => {
      const x = i ? at[i] + cols[i] - T.pad : x0 + T.pad, own = lines[i], top = y + h / 2 - ((own.length - 1) * lead) / 2 + size * 0.36;
      own.forEach((l, k) => {
        if (c.note && k === own.length - 1) {
          s += `<text x="${x.toFixed(1)}" y="${(top + k * lead).toFixed(1)}" font-size="${size}" text-anchor="${i ? "end" : "start"}" fill="${pal.ink}">${esc(l)}<tspan font-size="${T.note}" fill="${pal.muted}" dx="3">${esc(oneLine(c.note))}</tspan></text>`;
        } else s += text(x, top + k * lead, l, { size, fill: head ? pal.muted : pal.ink, anchor: i ? "end" : "start", bold: head });
      });
    });
    y += h;
    s += `<line x1="${x0}" x2="${x0 + room}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${pal.grid}"/>`;
  };
  row(table.head.map(cellOf), { head: true, fill: HEAD });
  table.rows.forEach((r, i) => row(table.head.map((_, k) => cellOf(r[k])), { fill: i % 2 ? STRIPE : "" }));
  return { s, h: y - y0 };
}

/** The day (or the days) of these times, as a date is written in this language: 2026年12月25日, 2026年12月18日〜25日. */
export function daysText(times, L = "ja") {
  const list = times.filter(Number.isFinite);
  if (!list.length) return "";
  const day = new Intl.DateTimeFormat(L === "ja" ? "ja-JP" : "en-GB", { year: "numeric", month: "long", day: "numeric" });
  const a = day.format(new Date(Math.min(...list))), b = day.format(new Date(Math.max(...list)));
  if (a === b) return a;
  if (L !== "ja") return `${a} – ${b}`;
  const [year, month] = [a.match(/^.*年/), a.match(/^.*月/)].map(m => (m ? m[0] : "\n"));
  return `${a}〜${b.startsWith(month) ? b.slice(month.length) : b.startsWith(year) ? b.slice(year.length) : b}`;
}

/** A file name from these parts: no characters that a computer refuses, no spaces (a hyphen between Latin words). */
export function fileName(parts, ext) {
  const s = parts.map(p => plain(String(p ?? "")).replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, "").trim()
    .replace(/([\x21-\x7e])\s+(?=[\x21-\x7e])/g, "$1-").replace(/\s+/g, "").replace(/^\.+/, "")).filter(Boolean).map(p => [...p].slice(0, 60).join("")).join("_");
  return `${s || "result"}.${ext}`;
}

export function reportSvg({ eyebrow = "", title = "", sub = [], charts = [], table = null, summary = [], notes = [], heads = {}, foot = "" }, { pal = LIGHT } = {}) {
  const widths = charts.map(c => Number((c.svg.match(/^<svg viewBox="0 0 ([\d.]+)/) || [])[1]) || 0);
  const room = Math.round(Math.min(WIDTH[1], Math.max(WIDTH[0], ...widths, table ? sum(columnsOf(table)) : 0)));
  let s = "", y = M;
  const paragraph = (p, { size, lead, fill, bold = false, x = M, max = room, most = 99 }) => {
    const lines = String(p).split("\n").flatMap(l => (plain(l).trim() ? linesOf(plain(l), max, size, most) : []));
    lines.forEach((l, k) => { s += text(x, y + k * lead + size, l, { size, fill, anchor: "start", bold }); });
    y += lines.length * lead;
  };

  // What it is, when, how many people: beside an orange bar
  const top = y;
  if (eyebrow) { paragraph(eyebrow, { size: 17, lead: 26, fill: pal.accent, bold: true, x: M + 20, max: room - 20, most: 1 }); }
  paragraph(title, { size: 27, lead: 37, fill: pal.ink, bold: true, x: M + 20, max: room - 20, most: 3 });
  y += 5;
  for (const l of sub) if (l) paragraph(l, { size: 15, lead: 24, fill: pal.muted, x: M + 20, max: room - 20, most: 3 });
  s += `<rect x="${M}" y="${top + 1}" width="6" height="${(y - top - 3).toFixed(1)}" fill="${pal.accent}"/>`;
  y += GAP - 6;

  for (const c of charts) {
    if (c.title) { paragraph(c.title, { size: 17, lead: 25, fill: pal.ink, bold: true }); y += 5; }
    const n = nested(c.svg, room);
    if (!n) continue;
    s += n.at(M + (room - n.w) / 2, y);
    y += n.h + GAP;
    const said = (c.text || []).filter(Boolean);
    if (!said.length) continue;
    y -= GAP - 12;
    for (const p of said) { paragraph(p, { size: 15, lead: 25, fill: pal.ink }); y += 4; }
    y += GAP;
  }

  if (table && table.rows.length) {
    const d = drawTable(table, room, M, y, pal);
    s += d.s;
    y += d.h + GAP;
  }

  // The result in words, then how to read the chart
  const part = (head, list, headLook, look, gap) => {
    const texts = list.filter(Boolean);
    if (!texts.length) return;
    if (head) { paragraph(head, headLook); y += 4; }
    for (const p of texts) { paragraph(p, look); y += gap; }
    y += 12;
  };
  part(heads.summary, summary, { size: 17, lead: 27, fill: pal.accent, bold: true }, { size: 17, lead: 28, fill: pal.ink }, 5);
  part(heads.notes, notes, { size: 14, lead: 22, fill: pal.muted, bold: true }, { size: 14, lead: 23, fill: pal.muted }, 3);
  if (foot) { y += 2; paragraph(foot, { size: 12, lead: 18, fill: FAINT }); }
  const W = room + 2 * M, H = Math.ceil(y + M - 8);
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" font-family="${FONT}"><rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>${s}</svg>`;
}

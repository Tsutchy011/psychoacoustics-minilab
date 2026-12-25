// Numbers that go on by themselves in the survey editor: after 1番 comes 2番, after ① 高い comes ②, a copy of
// 「1番の音は…」 asks about 2番の音. A guess is made only where the labels leave little doubt, and never one that has to
// be looked for: the caller selects it, so that typing replaces it. Pure; the examples are in server/test/series.test.mjs.
//
// What counts as clear:
//   two labels alike but for a number that goes up or down by one (第1回, 第2回; 音A, 音B; ア, イ; 20代, 30代)
//   three with the same steps or the same ratio (10 dB, 20 dB, 30 dB; 250 Hz, 500 Hz, 1000 Hz); measured quantities
//   always need three, since 1 kHz, 2 kHz goes on to 3 in one survey and to 4 in another
//   numbers in front of different texts (① 高い, ② 低い): only the number goes on, and the text is left to write
//   the first of a kind by itself (1番, 1, ①, A, 音1), but not 1つも聞こえない or 1番好き

const range = (from, n) => Array.from({ length: n }, (_, i) => String.fromCodePoint(from + i)).join("");
const KANA = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワ";
const SETS = {
  "①": range(0x2460, 20) + range(0x3251, 15) + range(0x32b1, 15), "Ⅰ": range(0x2160, 12), "ⅰ": range(0x2170, 12),
  A: range(65, 26), a: range(97, 26), "Ａ": range(0xff21, 26), "ａ": range(0xff41, 26),
  "ア": KANA, "あ": [...KANA].map(c => String.fromCodePoint(c.codePointAt(0) - 0x60)).join(""),
  "一": "一二三四五六七八九十", "月": "月火水木金土日",
};
const PLACE = new Map();                                 // a character → [its set, its place in it]
for (const [kind, s] of Object.entries(SETS)) [...s].forEach((c, i) => PLACE.set(c, [kind, i + 1]));

const LATIN = /[A-Za-zＡ-Ｚａ-ｚ'’]/;
const edge = c => c === undefined || /[\s.．、。,，:：;；()（）[\]［］【】〔〕「」『』<>＜＞〈〉・/／\-－–―]/.test(c);
const MARK = "[)）\\]］】〕」.．]?";                      // what may close a number: 1. (1) 【1】
const COUNT = "番目?|回目?|問目?|つ目?|個目?|人目?|名|年[生次目]?|月|週目?|日目?|時間?目?|分|秒|限目?|組目?|対目?|班|曲目?|枚目?|本目?|台目?|冊目?|試行目?|行目?|列目?|段目?|章|節|課|部|話|巻|号|位|級|点|倍|歳|案|群|型|期|類|種|さん";
const UNIT = /^\s?(?:[kKmM]?Hz|dB|[mμ]?s(?:ec)?(?![a-z])|min(?![a-z])|[kcmμ]?[mg](?![a-z])|phon|sone|Bark|ERB|cents?(?![a-z])|oct|bit|[%％°℃])/;
/** The number names one of several things: 1番の音, 3問目, 音2は, sound 1 … (第11回 does not: that is the class). */
const NAMES = /^(?:番目?|問目?|回目|つ目|個目|曲目|枚目|組目|対目|試行目)(?=$|[のはがをとに、。:：\s)）】」・]|から|まで|より)/;
const NAMED = /(?:問題?|設問|質問|音|刺激|条件|試行|課題|サンプル|ペア|[QＱ]\.?|[Nn]o\.?|№|[#＃]|(?:sound|tone|trial|question|item|sample|stimulus|condition|pair|interval)\s)\s?$/i;
/** The last value that makes sense before this text (12月, 31日, 100% …). */
const LAST = [[/^月(?!目)/, 12], [/^日(?![目間])/, 31], [/^時(?!間)/, 24], [/^[%％]/, 100], [/^(?:°|度)/, 359], [/^年[生次]/, 6]];

const half = s => s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
const full = s => s.replace(/[0-9]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

/** Whether a letter or kana stands for a number here, or belongs to a word. */
function counts(kind, before, after) {
  if ("①Ⅰⅰ".includes(kind)) return true;
  if ("AaＡａ".includes(kind)) return !(before && LATIN.test(before)) && !(after && LATIN.test(after));
  if (kind === "一") return (edge(before) || "第問".includes(before)) && (edge(after) || new RegExp(`^(?:${COUNT})`).test(after));
  return edge(before) && (edge(after) || (kind === "月" && after === "曜"));
}

/** A label in parts: { text } and numbers { kind, v, s } (kind "1": digits). */
function parse(label) {
  const cs = [...String(label).trim()], out = [];
  const text = c => { const p = out[out.length - 1]; if (p && p.kind === undefined) p.text += c; else out.push({ text: c }); };
  for (let i = 0; i < cs.length; i++) {
    let j = i;
    while (j < cs.length && (/[0-9]/.test(cs[i]) ? /[0-9]/ : /[０-９]/).test(cs[j])) j++;
    if (j > i) {
      const s = cs.slice(i, j).join("");
      if (s.length <= 7) out.push({ kind: "1", v: Number(half(s)), s }); else text(s);
      i = j - 1;
      continue;
    }
    const at = PLACE.get(cs[i]);
    if (at && counts(at[0], cs[i - 1], cs[i + 1])) out.push({ kind: at[0], v: at[1], s: cs[i] });
    else text(cs[i]);
  }
  return out;
}
const textAt = (parts, i) => (parts[i] && parts[i].text) || "";
const alike = (a, b) => a.length === b.length && a.every((p, i) => p.kind === b[i].kind && p.text === b[i].text);
const write = parts => parts.map(p => (p.kind === undefined ? p.text : p.s)).join("");

/** The number at place i written as v, or null where there is no such number. */
function count(parts, i, v, low = 1) {
  const { kind, s } = parts[i], after = textAt(parts, i + 1);
  if (!Number.isInteger(v) || v < low) return null;
  if (kind !== "1") return [...SETS[kind]][v - 1] || null;
  if (LAST.some(([re, max]) => re.test(after) && v > max)) return null;
  const was = half(s);
  let n = String(v);
  if (was[0] === "0" && was.length > 1) n = n.padStart(was.length, "0");
  if (/^[.．]$/.test(textAt(parts, i - 1)) && parts[i - 2] && parts[i - 2].kind === "1" && n.length !== was.length) return null;   // 0.9 → 0.10
  return s === was ? n : full(n);
}
const replaced = (parts, i, s) => parts.map((p, j) => (j === i ? { ...p, s } : p));

/** The next label after labels that are alike but for their numbers (the last two or three of them), or null. */
function goOn(rows) {
  const last = rows[rows.length - 1], a = rows[rows.length - 2], b = rows[rows.length - 3];
  if (!a || !alike(a, last)) return null;
  const at = last.map((p, i) => i).filter(i => last[i].kind !== undefined);
  const d = at.map(i => last[i].v - a[i].v), moved = d.filter(Boolean);
  if (!moved.length) return null;
  const decade = i => textAt(last, i + 1).startsWith("代");
  const plain = at.every((i, k) => !d[k] || (Math.abs(d[k]) === (decade(i) ? 10 : 1) && !(last[i].kind === "1" && UNIT.test(textAt(last, i + 1)))));
  let next = null;
  if (plain && moved.every(x => x === moved[0])) next = at.map((i, k) => last[i].v + d[k]);
  else if (b && alike(b, last)) {
    if (at.every((i, k) => a[i].v - b[i].v === d[k])) next = at.map((i, k) => last[i].v + d[k]);
    else if (at.every((i, k) => !d[k] ? a[i].v === b[i].v : b[i].v > 0 && a[i].v * a[i].v === b[i].v * last[i].v)) next = at.map((i, k) => (d[k] ? (last[i].v * last[i].v) / a[i].v : last[i].v));
  }
  if (!next) return null;
  let out = last;
  for (let k = 0; k < at.length; k++) {
    if (!d[k]) continue;
    const s = count(last, at[k], next[k], Math.abs(d[k]) > 1 ? 0 : 1);
    if (s === null) return null;
    out = replaced(out, at[k], s);
  }
  return write(out);
}

const HEAD = /^(?:第|問題?|設問|質問|[QＱ]|[Nn]o\.?|[#＃]|[(（[［【〔「])?\s?$/;
const SEP = new RegExp(`^((?:${COUNT})?(?:[)）\\]］】〕」.．:：、]\\s*|\\s+))(.*)$`, "s");
/** A number in front of a text: { i, head, sep, sure } for 「① 高い」「1. 高い」「問1：…」, or null. */
function lead(parts) {
  const i = parts[0] && parts[0].kind === undefined ? 1 : 0, n = parts[i];
  if (!n || (i && !HEAD.test(parts[0].text))) return null;
  const tail = write(parts.slice(i + 1));
  let m = SEP.exec(tail);
  if (!m && n.kind === "①") m = [tail, "", tail];
  if (!m || !m[2]) return null;
  if (n.kind === "1" && (/^[.．:：]$/.test(m[1]) ? /^[0-9０-９]/.test(m[2]) : /^\s+$/.test(m[1]) && (UNIT.test(m[2]) || /^[/／×〜~–-]/.test(m[2])))) return null;   // 1.5, 1:2, 1 kHz, 1 / 2
  if ("Aa".includes(n.kind) && /^\s+$/.test(m[1]) && LATIN.test(m[2][0])) return null;                                                                              // A louder sound
  // 「1 time」 by itself may be an amount as well as a number in front of a text
  return { i, head: i ? parts[0].text : "", sep: m[1], sure: !(n.kind === "1" && /^\s+$/.test(m[1]) && LATIN.test(m[2][0])) };
}
const headOf = (parts, l, v) => { const s = count(parts, l.i, v); return s === null ? null : l.head + s + l.sep; };

/** The one number in a label that names a thing (1番の音, 音2, Aのほうが), or -1. */
function nameAt(parts) {
  const hits = parts.map((p, i) => i).filter(i => {
    const p = parts[i], before = textAt(parts, i - 1), after = textAt(parts, i + 1);
    if (p.kind === "1") return NAMES.test(after) || (NAMED.test(before) && !UNIT.test(after) && !/^[.．,，]?[0-9０-９]/.test(after));
    return "AＡ".includes(p.kind || " ") && /^(?:の|が|は|より)/.test(after);
  });
  return hits.length === 1 ? hits[0] : -1;
}
/** The number of a label that is little else (1, 1番, 音1, (ア), A案), or -1. In 「① 1番」 it is the second one. */
function bareAt(parts) {
  if (parts.length > 3 && parts[0].kind === "①" && /^\s*$/.test(textAt(parts, 1))) { const i = bareAt(parts.slice(2)); return i < 0 ? -1 : i + 2; }
  const at = parts.map((p, i) => i).filter(i => parts[i].kind !== undefined);
  if (at.length !== 1 || "一月".includes(parts[at[0]].kind)) return -1;
  const i = at[0], before = textAt(parts, i - 1), k = parts[i].kind;
  if (!new RegExp(`^(?:${COUNT})?${MARK}$`).test(textAt(parts, i + 1))) return -1;
  return ("aａ".includes(k) ? /^[(（[［【]?$/ : /^.{0,10}$/s).test(before) ? i : -1;
}

/**
 * What the label after these is likely to be: { text, open } or null. open: the text goes on after it (② …), so the
 * cursor belongs at its end; otherwise the whole of it is a guess. alone: one label is enough when it is clearly the
 * first of its kind.
 */
export function nextLabel(labels, { alone = true } = {}) {
  const rows = labels.slice(-3).map(parse), last = rows[rows.length - 1];
  if (!last || !last.length) return null;
  const whole = goOn(rows);
  if (whole) return { text: whole, open: false };
  const l = lead(last), a = rows[rows.length - 2], before = a && lead(a);
  if (l && before && before.head === l.head && before.sep === l.sep && a[before.i].kind === last[l.i].kind) {
    const d = last[l.i].v - a[before.i].v, text = Math.abs(d) === 1 ? headOf(last, l, last[l.i].v + d) : null;
    return text ? { text, open: true } : null;
  }
  if (!alone || (a && alike(a, last))) return null;
  if (l && bareAt(last) < 0) return l.sure && last[l.i].v === 1 ? { text: headOf(last, l, 2), open: true } : null;
  const i = nameAt(last) >= 0 ? nameAt(last) : bareAt(last);
  return i >= 0 && last[i].v === 1 ? { text: write(replaced(last, i, count(last, i, 2))), open: false } : null;
}

/** The title for a copy of a question: titles are those of the questions up to it, its own last. null: the same title. */
export function copiedTitle(titles) {
  const rows = titles.slice(-3).map(parse), last = rows[rows.length - 1];
  if (!last || !last.length) return null;
  const whole = goOn(rows);
  if (whole) return whole;
  const l = lead(last);
  const bare = bareAt(last), name = nameAt(last), i = l && bare < 0 ? l.i : bare >= 0 ? bare : name;
  // 第11回 and 2026年 say when the survey is, not which of its questions this is
  if (i < 0 || last[i].v > 99 || (name !== i && /^(?:回|年|月|日|週|時|限)/.test(textAt(last, i + 1)))) return null;
  const s = count(last, i, last[i].v + 1);
  return s === null ? null : write(replaced(last, i, s));
}

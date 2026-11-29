// Japanese line breaks between phrases only, never inside a word, in every browser.
// The page CSS uses `word-break: keep-all`, which forbids breaks between Japanese characters;
// this inserts zero-width spaces (U+200B) where a line may break instead:
//   after 、。・： etc.;  after a closing bracket unless a particle follows (「体験可」の|…);
//   before an opening bracket;  where hiragana (a particle or verb ending) is followed by
//   kanji, katakana, a letter or a digit (端末の|音量を|調整して…).
// No break: after the prefixes お/ご; after a verb stem in a compound word (聞き分ける, 絞り込む,
// 読み込み, 使い方, べき指数 — hiragana ending in い, き, り, み, し, …); after ・ when a word of one or two
// characters follows (配布・集計, スマホ・PC); inside ［…］ (button names such as ［コードで参加］). Katakana and kanji compounds (マグニチュード推定,
// 残響時間測定) and numbers with units (約15分) stay whole. HTML tags in the string are left alone.
// Copying strips the marks again (js/util.js).

export const ZW = "\u200b";
const STOP = "、。，．！？：；・／…‥";
const OPEN = "（「『【〔［｛〈《";      // ASCII brackets are left to the browser (English references)
const CLOSE = "）」』】〕］｝〉》";

function kind(c) {
  if (STOP.includes(c)) return "P";
  if (OPEN.includes(c)) return "O";
  if (CLOSE.includes(c)) return "E";
  const u = c.codePointAt(0);
  if (u >= 0x3041 && u <= 0x309f) return "H";                                   // hiragana
  if (u === 0x3005 || u === 0x3006 || u === 0x30f6 || (u >= 0x3400 && u <= 0x4dbf) || (u >= 0x4e00 && u <= 0x9fff) || (u >= 0xf900 && u <= 0xfaff)) return "C";   // kanji, 々, 〆, ヶ
  if ((u >= 0x30a0 && u <= 0x30ff) || (u >= 0x31f0 && u <= 0x31ff) || (u >= 0xff66 && u <= 0xff9f)) return "K";   // katakana, ー
  if (/\s/.test(c) || c === ZW) return "S";
  if (",.;:!?".includes(c)) return "Q";                                       // ASCII punctuation
  return "A";                                                                   // letters, digits, symbols
}

// Hiragana that end a verb stem inside compound words (連用形): no break after them.
const STEM = "いきぎしじちぢひびぴみりえけげせぜべめ";   // い too: 使い方 (短い聴覚… then stays together)

/** Number of characters of the same kind from position i on. */
function runLength(cs, i) {
  const k = kind(cs[i]);
  let n = 0;
  while (i + n < cs.length && kind(cs[i + n]) === k) n++;
  return n;
}

/** May a line break before cs[i]? (a = cs[i - 1], a0 = the character before a, across tags) */
function breakBefore(cs, i, a0, a) {
  const b = cs[i], ka = kind(a), kb = kind(b);
  if (kb === "S" || ka === "S" || kb === "Q" || ka === "Q") return false;
  if (ka === "P") {
    if (kb === "P" || kb === "E") return false;
    if ((a === "・" || a === "／") && runLength(cs, i) <= 2) return false;     // 配布・集計, スマホ・PC, f₁／f₂
    return true;
  }
  if (ka === "E") return kb !== "H" && kb !== "P" && kb !== "E";
  if (kb === "O") return ka !== "O";
  if (ka === "H" && (kb === "C" || kb === "K" || kb === "A")) {
    if ((a === "お" || a === "ご") && (!a0 || kind(a0) !== "H")) return false;   // お知らせ, ご確認
    if (STEM.includes(a)) return false;                                          // 聞き分ける, 絞り込む
    return true;
  }
  return false;
}

const cache = new Map();
/** The string with break marks between Japanese phrases. */
export function breakJa(s) {
  if (typeof s !== "string" || !s || !/[\u3041-\u30ff\u4e00-\u9fff]/.test(s)) return s;
  if (cache.has(s)) return cache.get(s);
  let out = "", a0 = "", a = "", inBtn = false;
  for (const part of s.split(/(<[^>]*>)/)) {
    if (part.startsWith("<") && part.endsWith(">")) { out += part; continue; }   // tags stay as they are
    const cs = [...part];
    for (let i = 0; i < cs.length; i++) {
      if (a && !inBtn && breakBefore(cs, i, a0, a)) out += ZW;
      out += cs[i];
      if (cs[i] === "［") inBtn = true;
      else if (cs[i] === "］") inBtn = false;
      a0 = a;
      a = cs[i];
    }
  }
  // Set phrases that read as one word: take back any mark inside them.
  for (const re of KEEP) out = out.replace(re, m => m.replace(/\u200b/g, ""));
  if (cache.size > 2000) cache.clear();
  cache.set(s, out);
  return out;
}

const KEEP = ["もう一度", "もう一方", "もう少し", "もう1回", "もう一つ"]
  .map(w => new RegExp([...w].join("\u200b?"), "g"));

/** Remove the marks (for copying, file names, attributes and page titles). */
export const plain = s => (typeof s === "string" ? s.replace(/\u200b/g, "") : s);

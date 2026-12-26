// Japanese line breaks between phrases only, never inside a word, in every browser.
// The page CSS uses `word-break: keep-all`, which forbids breaks between Japanese characters;
// this inserts zero-width spaces (U+200B) where a line may break instead:
//   after 、。・： etc.;  after a closing bracket unless a particle follows (「体験可」の|…);
//   before an opening bracket;  where hiragana (a particle or verb ending) is followed by
//   kanji, katakana, a letter or a digit (端末の|音量を|調整して…);  and inside a run of hiragana, only at
//   a few sure places: after を, before どうか, after だけ and もう一度, and before ください / います after
//   a long piece (周波数を|もう一度選択してください, 聞き取れるか|どうか, 聞き取りやすくなって|います).
// No break: after the prefixes お/ご (after a particle the line may break before them: 案内を|お願いします,
// 開くまで|お待ちください); after a verb stem in a compound word (聞き分ける, 絞り込む,
// 読み込み, 使い方, べき指数 — hiragana ending in い, き, り, み, し, …); after ・ when a word of one or two
// characters follows (配布・集計, スマホ・PC, 正面・右45°…); inside a short ［…］ (button names such as
// ［コードで参加］); after a closing bracket before a particle while the piece is short (（ギャップ）を; a longer
// one may break: （localStorage）|にだけ). Katakana and kanji compounds (マグニチュード推定,
// 残響時間測定) and numbers with units (約15分) stay whole. HTML tags in the string are left alone.
//
// Next to brackets and other marks, browsers also break where no break mark was put: Chrome after a closing
// bracket (（ギャップ）|を求めます), and Safari after every bracket and punctuation mark, even an opening one
// (発行できます（|登録不要）). Safari's engine (WebKit) is also the one inside every browser on iPhone.
// So wherever a mark meets a character and no break mark was put between them, a word joiner (U+2060)
// goes in: Chrome and Firefox keep the two on one line. WebKit ignores word joiners under keep-all, so in
// WebKit startGlue() puts each run joined this way into a small <span class="jg"> (white-space: nowrap,
// css/base.css), also for text that pages add later. A text node cut this way goes into one <span class="jgw">
// as a whole, so that it stays one box: in a flex or grid container (buttons such as ［配布・集計］ are
// inline-flex with a gap) each child is laid out on its own, and the pieces would stand apart (配布 ・集 計).
// Copying strips the marks again (js/util.js).

export const ZW = "\u200b";   // a line may break here
export const WJ = "\u2060";   // the two characters around it stay on one line
const STOP = "、。，．！？：；・／…‥";
const OPEN = "（「『【〔［｛〈《";      // ASCII brackets are left to the browser (English references)
const CLOSE = "）」』】〕］｝〉》";

function kind(c) {
  if (STOP.includes(c)) return "P";
  if (OPEN.includes(c)) return "O";
  if (CLOSE.includes(c) || c === "”") return "E";                             // (“水を注ぐ” in an English sentence; ’ is mostly an apostrophe)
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

/** Length of the word that starts at position i: kanji, katakana, letters and digits, up to a particle or mark. */
function wordLength(cs, i) {
  let n = 0;
  while (i + n < cs.length && "CKA".includes(kind(cs[i + n]))) n++;
  return n;
}

// Width of text in full-width characters (ASCII counts as about half).
const widthOf = c => (c.charCodeAt(0) < 0x80 ? 0.55 : 1);
const SHORT = 8;   // pieces up to this width may keep a particle after a bracket
const BUTTON = 10; // a ［button name］ up to this width stays whole (［回答を送信（完了）］)

const SET = ["もう一度", "もう一方", "もう少し", "もう1回", "もう一つ", "その他"];   // set phrases kept whole (see KEEP)
const ahead = (cs, i, n) => cs.slice(i, i + n).join("");

const PARTICLE = "をにがはでともてのかやへ";   // お or ご after one of these is a prefix (not the end of いちご, たまご, なお)

/** Between two hiragana: the few places where a phrase surely ends (piece = width since the last break). */
function hiraganaBreak(cs, i, a, piece) {
  if (a === "を") return true;                                                     // 周波数を|もう一度
  if ("おご".includes(cs[i]) && PARTICLE.includes(a) && i + 1 < cs.length && kind(cs[i + 1]) === "C") return true;   // 開くまで|お待ちください
  if ((a === "て" || a === "で") && piece >= 6
      && (ahead(cs, i, 4) === "ください" || /^い(ます|る|ない|た)/.test(ahead(cs, i, 3)))) return true;   // 聞き取りやすくなって|います
  if (a === "か" && ahead(cs, i, 3) === "どうか") return true;                      // 聞き取れるか|どうか
  if (a === "に" && /^よ[りるっ]/.test(ahead(cs, i, 2)) && i >= 2 && "CK".includes(kind(cs[i - 2]))) return true;   // ポリシーに|よります
  return false;
}

/** May a line break before cs[i]? (a = cs[i - 1], a0 = the character before a, across tags;
 *  piece = width of the text since the last break mark) */
function breakBefore(cs, i, a0, a, piece) {
  const b = cs[i], ka = kind(a), kb = kind(b);
  if (kb === "S" || ka === "S" || kb === "Q" || ka === "Q") return false;
  if (ka === "P") {
    if (kb === "P" || kb === "E") return false;
    if ((a === "・" || a === "／") && wordLength(cs, i) <= 2) return false;    // 配布・集計, スマホ・PC, f₁／f₂
    return true;
  }
  if (ka === "E") return kb === "H" ? piece > SHORT : kb !== "P" && kb !== "E";   // （ギャップ）を, but （localStorage）|にだけ
  if (kb === "O") return ka !== "O";
  if (ka === "H" && (kb === "C" || kb === "K" || kb === "A")) {
    if ((a === "お" || a === "ご") && (!a0 || kind(a0) !== "H" || PARTICLE.includes(a0))) return false;   // お知らせ, ご確認, 案内をお願い
    if (a === "け" && a0 === "だ") return true;                                  // どれだけ|変わるか
    if (STEM.includes(a)) return false;                                          // 聞き分ける, 絞り込む
    return true;
  }
  if (ka === "H" && kb === "H") return hiraganaBreak(cs, i, a, piece);
  if ((kb === "C" || kb === "K" || kb === "A") && SET.includes(cs.slice(Math.max(0, i - 4), i).join(""))) return true;   // もう一度|測定します
  return false;
}

const MARK = /[\p{P}\p{S}]/u;   // punctuation and symbols: brackets, 、。・／, %, ＝, → …
// Marks that no browser puts at the start of a line, so nothing needs joining in front of them.
const NO_START = CLOSE + "、。，．！？：；・…‥〜)]}%％°′″℃,.:;!?";

/** Where no break mark goes between a and b: must a joiner keep them on one line? */
function joinBefore(a, b) {
  if (/\s/.test(a) || /\s/.test(b)) return false;
  if (a.charCodeAt(0) < 0x80 && b.charCodeAt(0) < 0x80) return false;          // English inside the text: left to the browser
  return MARK.test(a) || (MARK.test(b) && !NO_START.includes(b));
}

/** Width of a ［button name］ that starts at position i (Infinity when it does not close in this piece of text). */
function buttonWidth(cs, i) {
  let w = 0;
  for (let j = i + 1; j < cs.length; j++) {
    if (cs[j] === "］") return w;
    w += widthOf(cs[j]);
  }
  return Infinity;
}

const cache = new Map();
/** The string with break marks between Japanese phrases and joiners next to brackets and punctuation. */
export function breakJa(s) {
  if (typeof s !== "string" || !s || !/[\u3041-\u30ff\u4e00-\u9fff]/.test(s)) return s;
  if (cache.has(s)) return cache.get(s);
  let out = "", a0 = "", a = "", inBtn = false, piece = 0;
  for (const part of s.split(/(<[^>]*>)/)) {
    if (part.startsWith("<") && part.endsWith(">")) {                          // tags stay as they are
      out += part;
      if (/^<br\b/i.test(part)) { a0 = a = ""; piece = 0; }                     // a new line starts there anyway
      continue;
    }
    const cs = [...part];
    for (let i = 0; i < cs.length; i++) {
      if (a) {
        if (!inBtn && breakBefore(cs, i, a0, a, piece)) { out += ZW; piece = 0; }
        else if (joinBefore(a, cs[i])) out += WJ;
      }
      out += cs[i];
      piece = /\s/.test(cs[i]) ? 0 : piece + widthOf(cs[i]);
      if (cs[i] === "［") inBtn = buttonWidth(cs, i) <= BUTTON;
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

const KEEP = SET.map(w => new RegExp([...w].join("\u200b?"), "g"));

/** Remove the marks (for copying, file names, attributes and page titles). */
export const plain = s => (typeof s === "string" ? s.replace(/[\u200b\u2060]/g, "") : s);

// ---- WebKit: joined runs in nowrap spans ------------------------------------------------------------

const SKIP = "script,style,textarea,select,option,svg,.jg";
const RUN = /[^\s\u200b\u2060](?:\u2060[^\s\u200b\u2060])+/g;   // characters joined by U+2060
const INLINE = /^(B|I|EM|STRONG|SUB|SUP|SMALL|MARK|U|S|SPAN)$/;
const free = c => !!c && !/[\s\u200b\u2060]/.test(c);
const lastChar = s => { const a = Array.from(s); return a[a.length - 1] || ""; };

function jgSpan(...kids) {
  const span = document.createElement("span");
  span.className = "jg";
  span.append(...kids);
  return span;
}

/** A text node that begins with a joiner continues a run from the element next to it:
 *  <b>…（ギャップ）</b>\u2060が or 「…」（<i>\u2060日本音響学会誌</i>. Copy that element around its one character
 *  and put both characters into one span; the rest of the element stays as it is. */
function glueAcross(t) {
  const s = t.data, x = s.length > 1 ? String.fromCodePoint(s.codePointAt(1)) : "";
  if (s[0] !== WJ || !free(x)) return;
  const prev = t.previousSibling, up = t.parentElement;
  const plainEl = e => INLINE.test(e.tagName) && !e.id && !e.classList.contains("jg");
  if (prev && prev.nodeType === 1 && plainEl(prev) && prev.lastChild && prev.lastChild.nodeType === 3) {
    const inner = prev.lastChild, c = lastChar(inner.data);            // <b>…）</b>\u2060が
    if (!free(c)) return;
    const copy = prev.cloneNode(false);
    copy.textContent = c;
    inner.data = inner.data.slice(0, -c.length);
    prev.after(jgSpan(copy, WJ + x));
  } else if (!prev && up && plainEl(up) && up.previousSibling && up.previousSibling.nodeType === 3) {
    const before = up.previousSibling, c = lastChar(before.data);      // （<i>\u2060日本…</i>
    if (!free(c)) return;
    const copy = up.cloneNode(false);
    copy.textContent = WJ + x;
    before.data = before.data.slice(0, -c.length);
    up.before(jgSpan(c, copy));
  } else return;
  t.data = s.slice(1 + x.length);
}

/** Put each joined run in this text node into <span class="jg">. The text itself stays the same, and it stays
 *  one node: several pieces go into one <span class="jgw"> (one flex or grid item, as the text node was). */
function glueText(t) {
  if (!t.data.includes(WJ) || !t.parentElement || t.parentElement.closest(SKIP)) return;
  if (t.data[0] === WJ) glueAcross(t);
  const s = t.data;
  let parts = null, last = 0;
  for (const m of s.matchAll(RUN)) {
    parts ||= [];
    if (m.index > last) parts.push(s.slice(last, m.index));
    parts.push(jgSpan(m[0]));
    last = m.index + m[0].length;
  }
  if (!parts) return;
  if (last < s.length) parts.push(s.slice(last));
  if (parts.length === 1) return t.replaceWith(parts[0]);
  const whole = document.createElement("span");
  whole.className = "jgw";
  whole.append(...parts);
  t.replaceWith(whole);
}

function glueTree(n) {
  if (n.nodeType === 3) return glueText(n);
  if (n.nodeType !== 1 || n.closest(SKIP) || !n.textContent.includes(WJ)) return;
  const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), list = [];
  for (let t; (t = walk.nextNode()); ) if (t.data.includes(WJ)) list.push(t);
  list.forEach(glueText);
}

/** Does this browser break after an opening bracket despite a word joiner? (WebKit with keep-all) */
function joinerIgnored() {
  const d = document.createElement("div");
  d.style.cssText = "position:absolute;left:0;top:0;width:0;visibility:hidden;font-size:20px;line-height:20px;"
    + "word-break:keep-all;line-break:strict;overflow-wrap:normal;white-space:normal";
  d.textContent = "（" + WJ + "あ";
  document.body.append(d);
  const twoLines = d.getBoundingClientRect().height > 30;
  d.remove();
  return twoLines;
}

let started = false;
/** Once per page (js/i18n.js): in WebKit, glue joined runs now and in everything added later. */
export function startGlue() {
  if (started || typeof document === "undefined" || !document.body) return;
  started = true;
  if (!joinerIgnored()) return;
  document.documentElement.classList.add("glue-spans");
  glueTree(document.body);
  new MutationObserver(records => {
    for (const r of records) {
      if (r.type === "characterData") glueText(r.target);
      else for (const n of r.addedNodes) if (n.isConnected) glueTree(n);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
}

// Reading free-text answers without AI, inside the teacher's browser (js/survey/panel.js):
//   normText                 text for comparing answers
//   groupSame                the same answers counted together
//   groupSimilar             similar answers in groups (character bigrams, Jaccard similarity)
//   wordsOf / keywords       frequent words (Intl.Segmenter when the browser has it)
//   splitKeywords / categorize   the teacher's own categories, by keyword
// Pure functions without DOM code, so the tests run them in Node (server/test/text-tools.test.mjs).

// ---------------------------------------------------------------- comparing answers

/** Text for comparing answers: full/half width (NFKC), case, katakana/hiragana, punctuation and spaces do not matter. */
export function normText(s) {
  return String(s == null ? "" : s).normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\p{P}\p{S}\p{Z}\s]/gu, "");
}

/** The way an answer was written most often (ties: the first one). */
function mostCommon(forms) {
  let best = "", n = 0;
  for (const [f, k] of forms) if (k > n) { best = f; n = k; }
  return best;
}

/**
 * The same answers counted together (after normText), most frequent first.
 * Returns [{ text, n, idx }]: text as it was written most often, n answers, idx their indexes in `texts`.
 */
export function groupSame(texts) {
  const map = new Map();
  (texts || []).forEach((raw, i) => {
    const s = String(raw == null ? "" : raw).trim();
    const k = normText(s);
    let g = map.get(k);
    if (!g) map.set(k, (g = { key: k, idx: [], forms: new Map(), first: i }));
    g.idx.push(i);
    g.forms.set(s, (g.forms.get(s) || 0) + 1);
  });
  return [...map.values()]
    .sort((a, b) => b.idx.length - a.idx.length || a.first - b.first)
    .map(g => ({ text: mostCommon(g.forms), n: g.idx.length, idx: g.idx }));
}

/** Character pairs of a normalized text (a text of one character: that character). */
function bigrams(k) {
  const cs = [...k];
  if (cs.length < 2) return new Set(cs);
  const out = new Set();
  for (let i = 0; i < cs.length - 1; i++) out.add(cs[i] + cs[i + 1]);
  return out;
}

function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both / (a.size + b.size - both);
}

/** How alike two answers are, from 0 to 1 (character bigrams of normText, Jaccard). */
export function similarity(a, b) {
  return jaccard(bigrams(normText(a)), bigrams(normText(b)));
}

/**
 * Similar answers in groups, largest first: [{ rep, n, idx }].
 * Greedy: answers are taken from the most frequent (identical ones together); each joins the group whose
 * first answer (rep) is most similar to it, if that similarity reaches `threshold`; otherwise it starts a group.
 */
export function groupSimilar(texts, { threshold = 0.4 } = {}) {
  const groups = [];
  for (const g of groupSame(texts)) {
    const grams = bigrams(normText(g.text));
    let best = null, top = threshold;
    for (const lead of groups) {
      const s = jaccard(grams, lead.grams);
      if (s >= top && (!best || s > top)) { best = lead; top = s; }
    }
    if (best) { best.idx.push(...g.idx); best.n += g.n; }
    else groups.push({ rep: g.text, n: g.n, idx: [...g.idx], grams, first: Math.min(...g.idx) });
  }
  return groups
    .sort((a, b) => b.n - a.n || a.first - b.first)
    .map(g => ({ rep: g.rep, n: g.n, idx: g.idx.sort((x, y) => x - y) }));
}

// ---------------------------------------------------------------- frequent words

// Common words that say little about the content (Japanese, then English).
const STOP = new Set([
  "する", "した", "して", "します", "しました", "しない", "しなかった", "できる", "できた", "できました", "できない",
  "いる", "いた", "います", "いました", "ある", "あった", "あり", "あります", "ありました", "ない", "なかった",
  "なく", "なる", "なった", "なり", "なります", "なりました", "こと", "もの", "よう", "ため", "ところ", "ところが", "ところで", "とき",
  "そして", "それで", "それから", "それと", "しかも", "ただし", "つまり", "たとえば", "例えば",
  "これ", "それ", "あれ", "どれ", "この", "その", "あの", "どの", "ここ", "そこ", "あそこ", "です", "でした",
  "ます", "ました", "でしょう", "だった", "である", "ください", "とても", "すごく", "すごい", "ちょっと", "かなり",
  "よく", "もっと", "あまり", "ほとんど", "やはり", "やっぱり", "まだ", "もう", "また", "さらに", "特に", "とくに", "少し", "ほうが", "いるか", "何",
  "一番", "本当", "全然", "結構", "思う", "思った", "思い", "思います", "思いました", "感じ", "感じた", "感じる",
  "感じました", "考え", "分", "方", "人", "時", "中", "的", "等", "回", "点", "上", "下", "前", "後", "今", "特",
  "今回", "今日", "前回", "次回", "自分", "私", "僕", "皆", "みんな", "自身", "場合", "部分", "感想", "にくい",
  "やすい", "もう一度", "みたい", "分かり", "わかり", "られる", "られた", "れる", "れた", "せる", "させる", "という", "といった", "について", "によって",
  "として", "ような", "ように", "そう", "こう", "どう", "なんか", "なんて", "けれど", "けれども", "しかし", "でも",
  "だから", "なので", "ので", "から", "まで", "より", "など", "ほど", "くらい", "ぐらい", "だけ", "しか", "ばかり",
  "a", "about", "above", "after", "again", "against", "all", "also", "am", "an", "and", "any", "are", "as", "at",
  "be", "because", "been", "before", "being", "below", "between", "both", "but", "by", "can", "could", "did", "do",
  "does", "doing", "done", "down", "during", "each", "few", "for", "from", "further", "get", "got", "had", "has",
  "have", "having", "he", "her", "here", "hers", "him", "his", "how", "i", "if", "in", "into", "is", "it", "its",
  "itself", "just", "know", "like", "lot", "me", "more", "most", "much", "my", "no", "nor", "not", "now", "of",
  "off", "on", "once", "only", "or", "other", "our", "out", "over", "own", "really", "same", "she", "should", "so",
  "some", "such", "than", "that", "the", "their", "them", "then", "there", "these", "they", "this", "those",
  "through", "to", "too", "under", "until", "up", "us", "very", "was", "we", "were", "what", "when", "where",
  "which", "while", "who", "whom", "why", "will", "with", "would", "yes", "you", "your", "yours", "it's", "i'm",
  "i've", "don't", "didn't", "doesn't", "isn't", "wasn't", "can't", "couldn't", "won't", "wouldn't", "that's",
  "there's", "think", "thought", "feel", "felt", "seem", "seemed", "make", "made", "thing", "things", "way", "one",
  "ones", "bit", "quite", "maybe",
]);

const KANJI = /^\p{sc=Han}+$/u;
const KATAKANA = /^[\p{sc=Katakana}ー]+$/u;
const HIRAGANA = /^[\p{sc=Hiragana}ー]+$/u;
// Particles and endings that close a word: the okurigana after a kanji stops before them.
const CLOSE = new Set(["が", "を", "に", "の", "は", "へ", "と", "で", "も", "や", "ね", "よ", "わ", "だ", "な",
  "から", "まで", "より", "ので", "のに", "けど", "けれど", "です", "ます", "でした", "ました", "って"]);
const APART = new Set([...CLOSE, "だけ", "など"]);           // 音|だけ
// Kanji read with か before った in a verb (分かった ← 分かる), not an adjective (高かった ← 高い).
const VERB_KA = "分助掛預授懸架浸";
// An adjective with its okurigana split off: 大|きかった, 楽|しかった, 面白|かった, 小|さくて, 高|くて.
// A piece that starts with a particle is never okurigana (周波数|によって, 音|について).
const PARTICLE_START = /^[がをにのはへとでもや]/u;
const BY_LENGTH = [...CLOSE].sort((a, b) => b.length - a.length);
/** A kana piece without the particle at its end (きさの → きさ), or "" when it has none. */
function withoutParticle(p) {
  for (const c of BY_LENGTH) if (p.length > c.length && p.endsWith(c)) return p.slice(0, -c.length);
  return "";
}
const ADJ_END = /^(\p{sc=Hiragana}{0,2}?)(かった|かっ|くて)$/u;
const ADJ_START = /^(\p{sc=Hiragana}{0,2}?)(かった|かっ|くて)/u;
// The kana at the end of a verb stem (聞き, 分け), before the second half of a compound.
const STEM_END = /[いきぎしじちにひびぴみりえけげせぜてでねへべぺめれ]$/u;

/** The plain form of an adjective (大きかった → 大きい), or "" when kana `h` after kanji `k` is not one. */
function adjective(k, h, start = false) {
  const m = h.match(start ? ADJ_START : ADJ_END);
  if (!m) return "";
  if (!m[1] && k.length === 1 && m[2][0] === "か" && VERB_KA.includes(k)) return "";
  return k + m[1] + "い";
}

// Verbs of one kanji that stand before って or った without their ending, with the one they have in a dictionary (知|って → 知る)
const VERB_END = Object.fromEntries(["う言補違使習笑歌迷疑扱", "つ持待立打", "る知残鳴入取困走切変終始"].flatMap(s => [...s.slice(1)].map(k => [k, s[0]])));

const segmenters = new Map();
function segmenterFor(lang) {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
  const l = lang === "en" ? "en" : "ja";
  if (!segmenters.has(l)) {
    try { segmenters.set(l, new Intl.Segmenter(l, { granularity: "word" })); } catch { segmenters.set(l, null); }
  }
  return segmenters.get(l);
}

/** Words from the browser's word breaker, with katakana words and short kanji pieces joined again
 *  (ICU splits ラウ|ド|ネス and 純|音) and split adjectives read back (大|き|か|っ|た → 大きい). */
function segmentWords(s, seg) {
  const parts = [...seg.segment(s)].map(x => ({ w: x.segment, word: !!x.isWordLike }));
  const out = [];
  let first = "";                                            // 聞き, of 聞き取れない
  for (let i = 0; i < parts.length; i++) {
    let w = parts[i].w;
    if (!parts[i].word) continue;
    const next = () => (i + 1 < parts.length && parts[i + 1].word ? parts[i + 1].w : "");
    if (KATAKANA.test(w)) {
      while (KATAKANA.test(next())) w += parts[++i].w;
      out.push(w);
      continue;
    }
    if (KANJI.test(w)) {
      while (KANJI.test(next()) && (w.length === 1 || next().length === 1)) w += parts[++i].w;
      if (VERB_END[w] && next().startsWith("っ")) { out.push(first + w + VERB_END[w]); first = ""; i++; continue; }
      // 途|切れ, 気|付き, 音|漏れ
      if (w.length === 1 && /^\p{sc=Han}+\p{sc=Hiragana}*[きぎしじちびみりえけげせてねべめれ]$/u.test(next())) { out.push(first + w + parts[++i].w); first = ""; continue; }
      // The kana pieces that follow (up to 4 characters), and those at their start that fit in 2 characters.
      // A piece that ends in a particle (ICU: 大|きさの, 思|っ|たより) is cut there, and the word ends.
      let h = "", j = i + 1, h1 = "", j1 = i + 1, short = true;
      while (j < parts.length && parts[j].word && HIRAGANA.test(parts[j].w) && !APART.has(parts[j].w) && !PARTICLE_START.test(parts[j].w)) {
        const cut = withoutParticle(parts[j].w);
        const p = cut || parts[j].w;
        if (h.length + p.length > 4) break;
        h += p;
        if (short && h1.length + p.length <= 2) { h1 += p; j1 = j + 1; } else short = false;
        j++;
        if (cut) break;
      }
      const adj = adjective(w, h);
      if (adj) { out.push(first + adj); first = ""; i = j - 1; continue; }
      if (h1.endsWith("っ")) { h1 = h1.slice(0, -1); j1--; }   // a word never ends on a small っ (分か|っ|た)
      // a verb or noun with one or two kana (聞|く, 高|さ, 大|き|さ, 聞|こ|え); longer kana stay apart
      if (h1 && h1 !== "か") {
        w += h1;
        i = j1 - 1;
        // a compound verb or noun: 聞き|取り, 聞き|分け
        const n = next(), after = i + 2 < parts.length && parts[i + 2].word ? parts[i + 2].w : "";
        if (STEM_END.test(h1) && /^\p{sc=Han}/u.test(n) && !KANJI.test(n) && n.length <= 3) w += parts[++i].w;
        // the second half in pieces: 聞|き|取|れ|なか|っ|た
        else if (/[きぎしちりみび]$/u.test(h1) && KANJI.test(n) && n.length === 1 && HIRAGANA.test(after) && !CLOSE.has(after) && !PARTICLE_START.test(after)) { first += w; continue; }
        out.push(first + w);
        first = "";
        continue;
      }
      out.push(first + w);
      first = "";
      continue;
    }
    out.push(w);
  }
  return out;
}

/** Without Intl.Segmenter: runs of kanji (with an adjective's okurigana), katakana, and letters or digits. */
function runWords(s) {
  const out = [];
  const re = /(\p{sc=Han}+)(\p{sc=Hiragana}*)|[\p{sc=Katakana}ー]+|[\p{sc=Latin}0-9][\p{sc=Latin}0-9'’]*/gu;
  for (const m of s.matchAll(re)) {
    if (m[1]) out.push(adjective(m[1], m[2] || "", true) || m[1]);
    else out.push(m[0]);
  }
  return out;
}

/** Is this word worth counting? */
function worth(w, k) {
  if (!w || STOP.has(k)) return false;
  if (/^[0-9.,]+$/.test(w)) return false;                   // numbers alone
  if (HIRAGANA.test(w)) return w.length >= 3;                // short kana: particles and endings
  if ([...w].length === 1) return KANJI.test(w);              // one character: only a kanji (音, 声, 耳)
  return true;
}

/** An answer that only says that there is nothing more to say. */
const NOTHING = /^(?:とくに|特に|なにも|何も)(?:なし|無し|ない|無い|なかった|ありません|ございません)(?:です|でした)?$/;
// What browsers cut in the wrong place. The polite end of a verb (ありま|した, 知|りま|した) is set apart before they come to it …
const POLITE = /ま(?=した|せん|しょう|す(?![くまい]))/gu;
// … and these adjectives in kana (おもし|ろか|っ|た, む|ず|か|しか|っ|た) are taken out as they stand in a dictionary
const KANA_ADJ = /(おもしろ|むずかし|たのし|うれし|やさし|くるし|くわし|めずらし|あたらし|ちいさ|おおき|みじか|(?:わかり|ききとり|きき|きこえ)(?:やす|にく))(?:かった|くて|く|い)/gu;

/** The words of a text by the rules for sentences, as written. */
function wordsIn(s, seg) {
  const adjs = [], rest = s.replace(KANA_ADJ, (_, a) => { adjs.push(a + "い"); return " "; }).replace(POLITE, " ま");
  return [...adjs, ...(seg ? segmentWords(rest, seg) : runWords(rest))].map(w => w.replace(/^['’]+|['’]+$/g, "").replace(/['’]s$/i, "")).filter(w => worth(w, w.toLowerCase()));
}

const BETWEEN = /[」』"]\s*[とかや]\s*[「『"]|[^\p{L}\p{N}\s.,/'’-]+|[,/](?!\d)/u;
/** What a short answer lists: 「みかん、じかん」, 「みかん じかん」, or the one thing that it is; [] where it is a sentence. */
function itemsOf(s) {
  const apart = p => p.split(/\s+/).filter(x => (x.length > 1 || KANJI.test(x)) && !/[\p{sc=Latin}\p{N}]/u.test(x) && !STOP.has(x));
  const items = s.split(BETWEEN).map(p => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean).flatMap(p => (/\s/.test(p) ? apart(p) : [p]));
  return items.length === 1 || items.every(x => x.length <= 6) ? items.filter(x => /^[\p{L}\p{N}]{1,12}$/u.test(x)) : [];
}

// ---- what an answer comes to, where a few words are asked for: 「何の音？」

const hiragana = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
// Words that nearly every such answer has, and that say nothing beside another one: 水の音, 雨に聞こえた
const GIVEN = new Set(["音", "聞こえ", "聞こえる", "sound", "sounds", "sounded", "hear", "heard"]);
// Those who could not tell, in one form
const UNKNOWN = { ja: /^(?:よく|全然|全く|まったく)?(?:分か|解か|判か|わか)(?:らない|らん|んない|りません|らなかった|りませんでした)(?:です|でした)?$/u, en: /^(?:i )?(?:do not|don't|dont|did not|didn't) know$|^(?:i )?(?:have )?no idea$|^(?:i am |i'm )?not sure$|^idk$/ };
// The ending of a verb whose stem browsers leave before った or って (洗|って), where it is not る; the verbs in いだ (注いだ) and
// んだ (飛んだ, not 読んだ), and those of one syllable before た (見た)
const BEFORE_TT = { う: "言買使習笑歌迷疑扱洗拾吸縫払違追舞争酔狂奪襲補占", つ: "待持立打勝育保放絶撃断", く: "行" };
const VERB_GU = "注泳騒防脱急嗅継塞繋漕", VERB_BU = "飛呼遊叫並転運喜学結選", VERB_1 = "見出着寝似煮得経";
const endingOf = k => (Object.entries(BEFORE_TT).find(([, list]) => list.includes(k)) || ["る"])[0];
/** A verb as it stands in a dictionary, so that 割れた, 割れて and 割れる count as one: w is a word of this text as browsers cut
 *  it (割れ|た, 開けた, 歩いて|いる, 閉ま|った), after: what follows it there. Other words stay as they are. */
function verbOf(w, after) {
  const [, head, kana0] = w.match(/^(.*\p{sc=Han})(\p{sc=Hiragana}*)$/u) || [], k = (head || "").slice(-1);
  if (!head) return w;
  if (kana0 === "か" && /^っ[たて]/.test(after) && !VERB_KA.includes(k)) return head + "い";       // 多か|った
  const lasts = /[てで]い$/.test(kana0), kana = lasts ? kana0.slice(0, -1) : kana0;              // 似てい|た
  if (kana.endsWith("た") && /^[いくけ]/.test(after)) return w + (after.startsWith("い") ? "い" : "");          // 聞きた|い
  const next = lasts ? null : after.match(/^(?:[ただ](?![いくけっ])|[てで])/), cut = !next && /[ただてで]$/.test(kana);
  const end = next ? next[0] : cut ? kana.slice(-1) : "", stem = cut ? kana.slice(0, -1) : kana, last = stem.slice(-1), but = head + stem.slice(0, -1);
  if (end === "た" || end === "て") {
    if (!stem) return VERB_1.includes(k) ? head + "る" : w;                                      // 寝て, not 全て
    if (stem === "っ") return head + endingOf(k);                                                // 破った
    if (last === "い") return /[用老報強]/.test(k) ? w : but + "く";                             // 歩いて, not 強いて
    if (last === "し") return stem === "し" && /\p{sc=Han}{2}$/u.test(head) ? head : but + "す";   // 流した; 電話した
    if (/[きぎちじびみりえけげせぜてでねべめれ]/.test(last)) return w.startsWith("初め") ? w : head + stem + "る";  // 落ちた, 割れた
  } else if (end && last === "い" && VERB_GU.includes(k)) return but + "ぐ";                      // 注いだ, not 違いだ
  else if (end && last === "ん" && !/[さくゃ]ん$/.test(stem)) return but + (VERB_BU.includes(k) ? "ぶ" : "む");   // 飛んだ, 楽しんで; not 皆さんで
  if (/^っ[たて]/.test(after)) return kana ? (/[かがさたなばまらわ]$/.test(kana) ? w + "る" : w) : head + endingOf(k);   // 閉ま|った, 洗|って
  if (/^し[たて]/.test(after) && /[かがさなまらわ]$/.test(kana)) return w + "す";                 // 鳴ら|した
  return w;
}
// 上がった and 下がる, which browsers cut before がっ: taken out as they stand in a dictionary
const VERB_GA = /(上|下|広|曲|繋|転|塞|挙)が(?:っ[たて]|る|り(?=ま))/gu;

/**
 * The words of one answer as { k: key for counting (lower case), w: as written, was: the key of the word as it is cut out of the
 * sentence }, each once.
 * short: it answers a question that asks for a few words. What it lists counts as it stands where there is no word in it by
 * the rules for sentences, or where it is numbered: 「じかん」 (browsers cut it into じ and かん), 「かね」, 「前」, "A", 「3番」.
 * base: verbs have one form (verbOf). gist: also, only what tells one answer from another: 水の音 is 水, and にわとり is ニワトリ.
 */
function terms(text, lang = "ja", { segmenter = true, short = false, gist = false, base = gist } = {}) {
  const s = String(text == null ? "" : text).normalize("NFKC"), seg = segmenter ? segmenterFor(lang) : null, out = new Map();
  const bare = s.replace(/[^\p{L}\p{N}]+/gu, "");
  if (NOTHING.test(bare)) return [];
  if (gist && (UNKNOWN.ja.test(bare) || UNKNOWN.en.test(s.toLowerCase().replace(/[^a-z' ]+/g, "").trim()))) { const w = /\p{sc=Han}|\p{sc=Hiragana}/u.test(bare) ? "わからない" : "not sure"; return [{ k: w, w, was: w }]; }
  const add = (was, from) => {
    const w = base ? verbOf(was, from.slice(from.indexOf(was) + was.length)) : was, k = wordKey(w, { gist });
    if (!out.has(k)) out.set(k, { k, w, was: was.toLowerCase() });
  };
  const read = x => { const up = [], rest = base ? x.replace(VERB_GA, (_, a) => { up.push(a + "がる"); return " "; }) : x; return [...wordsIn(rest, seg), ...up]; };
  const items = short ? itemsOf(s) : [];
  for (const x of items) { const words = read(x); (words.length && !/\p{N}/u.test(x) ? words : [x]).forEach(w => add(w, x)); }
  if (!items.length) read(s).forEach(w => add(w, s));
  if (gist && [...out.keys()].some(k => !GIVEN.has(k))) for (const k of GIVEN) out.delete(k);
  return [...out.values()];
}

/** How the words of a question are counted on the results page and in its figures. brief: it asks for a few words. */
export const counting = brief => ({ short: brief, gist: brief, base: true });
/** The key of a word that keywords() gave, among those of wordsOf(), with the same counting. */
export const wordKey = (w, { gist = false } = {}) => (gist ? hiragana(w.toLowerCase()) : w.toLowerCase());

/** The words of one answer (keys in lower case, each once), as keywords() counts them. */
export function wordsOf(text, lang = "ja", opts = {}) {
  return terms(text, lang, opts).map(x => x.k);
}

/**
 * Frequent words: [{ w, n }], n = how many answers use the word (each answer counts once), most first.
 * w is the word as written most often; compare it with wordsOf() in lower case. With base or gist also k, its key in wordsOf(),
 * and was: the keys that its forms have without them.
 * opts: top (how many, default 30), segmenter (false: runs of kanji, katakana and letters only), short, base, gist (terms()).
 */
export function keywords(texts, lang = "ja", { top = 30, segmenter = true, short = false, gist = false, base = gist } = {}) {
  const map = new Map();
  let order = 0;
  for (const text of texts || []) {
    for (const { k, w, was } of terms(text, lang, { segmenter, short, gist, base })) {
      let e = map.get(k);
      if (!e) map.set(k, (e = { k, n: 0, forms: new Map(), was: new Set(), first: order++ }));
      e.n++;
      e.was.add(was);
      e.forms.set(w, (e.forms.get(w) || 0) + 1);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.n - a.n || a.first - b.first)
    .slice(0, Math.max(0, top))
    .map(e => ({ w: mostCommon(e.forms), n: e.n, ...(base ? { k: e.k, was: [...e.was] } : {}) }));
}

/** Is a word of keywords() one of these (list: words as they were written, in lower case; those that a teacher took out)? → a
 *  function that says it. Of a word with several forms, one of them is enough. */
export function among(list) {
  const low = new Set((list || []).map(x => String(x).toLowerCase())), plain1 = new Set([...low].map(hiragana));
  return x => low.has(x.w.toLowerCase()) || (x.k != null && [x.k, ...(x.was || []).map(hiragana)].some(k => plain1.has(k)));
}

// ---------------------------------------------------------------- the teacher's categories

/** Keywords as the teacher typed them: separated by commas, 、 or spaces. */
export function splitKeywords(s) {
  return String(s == null ? "" : s).normalize("NFKC").split(/[,、，;；/／\s]+/u).map(x => x.trim()).filter(Boolean);
}

/**
 * The category of each answer by keyword: an array of indexes into `cats` (−1: none).
 * cats: [{ name, kw }], kw an array or a string as typed (splitKeywords). A category matches when one of its
 * keywords appears in the answer (normText on both); with several, the one with the most matching keywords
 * wins, then the first.
 */
export function categorize(texts, cats) {
  const keys = (cats || []).map(c => {
    const list = Array.isArray(c && c.kw) ? c.kw : splitKeywords(c && c.kw);
    return [...new Set(list.map(normText).filter(Boolean))];
  });
  return (texts || []).map(text => {
    const s = normText(text);
    let best = -1, hits = 0;
    keys.forEach((list, i) => {
      let h = 0;
      for (const k of list) if (s.includes(k)) h++;
      if (h > hits) { hits = h; best = i; }
    });
    return best;
  });
}

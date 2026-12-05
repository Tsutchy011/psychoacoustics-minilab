// Spatial release from masking (SRM): everything except sound output and the screen, so that it can be tested in Node.
// The procedure and the numbers are those of the class version (exp_srm.html, 2026-11-17: answers typed in hiragana):
//   24 words, always from the front, in speech-shaped noise from the front (az0, co-located) or from 90° to the right
//   (az90, separated). 6 blocks (2 noise directions × SNR −6, −3, 0 dB) of 4 words. Which words go into which block is
//   drawn once on each device (a random order of the 24 words, kept with the saved answers), so that across a class the
//   difficulty of the words does not follow the condition; within a block the words come in that order. (Until
//   2026-12-06 one seeded order was used on every device, which tied each word to one condition for everybody; answers
//   saved then keep that order.) The order of the blocks is random, and the 6 blocks run one after another without
//   saying which condition is playing.
//   One trial: the noise starts at a random place in its 8 s file (looping) at NOISE_DB and lasts LEAD + word + TAIL;
//   the word starts LEAD after the noise, at NOISE_DB + SNR. The answer box opens ANSWER_AFTER after the word ends;
//   the next trial starts NEXT_MS after the answer, and the next block BLOCK_GAP_MS after a block ends.
//   Japanese scoring (as in the class version): the answer is normalized (NFKC; katakana → hiragana; spaces and
//   、。・，．,.!?！？「」『』（）()-－‐~〜 removed; ー → the vowel of the kana before it). Word correct: the normalized
//   answer is the word in hiragana. Morae correct: the longest common subsequence of the morae (small ぁぃぅぇぉゃゅょゎ
//   join the kana before them) as a part of the word's morae.
// New on this site: English. 24 spondees; the answer is normalized (NFKC, lower case; spaces, hyphens, punctuation and
//   symbols removed). Word correct: the same letters, or one slip away (one letter missing, added or changed, or two
//   neighbouring letters swapped: iceburg) from the word or another form of it (the plural: sunsets, snowmen; the
//   British spelling: aeroplane); such answers are marked `near`. In place of morae correct, letters correct (the
//   longest common subsequence of the letters as a part of the word's letters). The result string keeps the class format
//   (word correct %), so both languages give the same kind of result.
// The sounds (assets/speech/<lang>/srm/, see the README there) replace the class files one for one, with the same
// processing and levels; only the directions differ (SADIE II HRIRs instead of those of Kayser et al. 2009).

import { SNRS } from "./spec.js";

export { SNRS };
export const LANGS = ["ja", "en"];

// The same lists as assets/speech/words.json ("words"), in the order of the sound files w01 … w24.
export const WORDS = {
  // Chosen from the FW07 word list (4 morae); the FW07 recordings are not used.
  ja: ["アオジソ", "アシバヤ", "イキギレ", "クラヤミ", "ザツダン", "ザンコク",
    "スイハン", "ソノママ", "ダビング", "チョクバイ", "ツワモノ", "ドクヘビ",
    "ドンブリ", "ナカナカ", "ニュウヨク", "ノドモト", "バイパス", "パチンコ",
    "ヒトゴミ", "フデバコ", "マンプク", "モリソバ", "リモコン", "ワリコミ"],
  // Spondees: two-syllable compound words read with equal stress on both syllables.
  en: ["airplane", "armchair", "baseball", "bathtub", "birthday", "blackboard",
    "cowboy", "cupcake", "doorbell", "earthquake", "football", "iceberg",
    "mailbox", "mushroom", "pancake", "playground", "popcorn", "railroad",
    "raincoat", "sailboat", "sidewalk", "snowman", "sunset", "toothbrush"],
};
export const N_WORDS = 24;

export const DIRS = [
  { id: "az0", file: "noise_front" },        // noise from the front: the same direction as the word
  { id: "az90", file: "noise_right90" },     // noise from 90° to the right
];
export const PER = 4;                         // words per block (24 words ÷ 6 blocks)
export const N_TRIALS = DIRS.length * SNRS.length * PER;
export const NOISE_DB = -22;                  // dB, the noise; the word at NOISE_DB + SNR
export const LEAD = 1.0, TAIL = 0.6;          // s of noise before and after the word
export const ANSWER_AFTER = 0.15;             // s after the word ends until the answer box opens
export const NEXT_MS = 400;                   // ms from an answer to the next trial
export const BLOCK_GAP_MS = 1600;             // ms from the end of a block to the next block
export const TEST_SEC = 2.5;                  // s, the left–right check noise
export const SEED = 20260917;                 // the old word-to-block order (the same on every device; see readPerm)

export const gain = db => Math.pow(10, db / 20);
export const bkey = (d, s) => d + ":" + s;
export const BLOCKS = DIRS.flatMap(d => SNRS.map(s => ({ d: d.id, s, key: bkey(d.id, s) })));

/** The old order of the 24 words (a seeded shuffle, the same on every device), as in the class version's legacyPerm(). */
export function legacyPerm(seed = SEED) {
  let x = seed;
  // The same expression as the class version (floating-point product, then the low 31 bits), so the same order.
  const rnd = () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const idx = Array.from({ length: N_WORDS }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}
/** A new order of the 24 words for this device (a random shuffle). */
export function newPerm(rnd = Math.random) {
  const idx = Array.from({ length: N_WORDS }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}
/** Whether p is an order of the 24 words (each index 0–23 once). */
export const okPerm = p => Array.isArray(p) && p.length === N_WORDS && p.every(Number.isInteger)
  && [...p].sort((a, b) => a - b).every((v, i) => v === i);
/** Words (indices into WORDS) of each block for an order of the words: 4 words per block, in the order of BLOCKS. */
export function planOf(perm) {
  const map = {};
  let k = 0;
  for (const b of BLOCKS) { map[b.key] = perm.slice(k, k + PER); k += PER; }
  return map;
}
/** The old plan, as in the class version's assign() before 2026-12-06. */
export const assign = (seed = SEED) => planOf(legacyPerm(seed));
export const PLAN = assign();                 // the old plan (the same on every device)

/**
 * The order of the words on this device, from what is saved: the saved order; for answers saved before 2026-12-06
 * (no order saved), the old order, so that their blocks still match; otherwise a new random order.
 */
export function readPerm(raw, rnd = Math.random) {
  if (!raw || typeof raw !== "object") return newPerm(rnd);
  if (okPerm(raw.perm)) return raw.perm.slice();
  const ans = raw.ans && typeof raw.ans === "object" ? Object.values(raw.ans) : [];
  return ans.some(r => Array.isArray(r) && r.length) ? legacyPerm() : newPerm(rnd);
}

export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---- answers ----

/** Katakana → hiragana (ァ … ヶ). */
export const toHira = s => String(s).replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

const VOWEL = {};
[["あ", "あかさたなはまやらわがざだばぱぁゃ"], ["い", "いきしちにひみりぎじぢびぴぃ"], ["う", "うくすつぬふむゆるぐずづぶぷぅゅ"],
  ["え", "えけせてねへめれげぜでべぺぇ"], ["お", "おこそとのほもよろをごぞどぼぽぉょ"]]
  .forEach(([v, cs]) => [...cs].forEach(c => { VOWEL[c] = v; }));

/** A typed Japanese answer as it is compared (the class version's normalize()). */
export function normalizeJa(raw) {
  const s = String(raw || "").normalize("NFKC")
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s、。・，．,.!?！？「」『』（）()\-－‐~〜]/g, "");
  let out = "";
  for (const c of s) out += (c === "ー" && out) ? (VOWEL[out[out.length - 1]] || c) : c;
  return out;
}

const SMALL = "ぁぃぅぇぉゃゅょゎ";
/** Morae of a hiragana string: a small kana joins the one before it (っ and ん are morae of their own). */
export function morae(s) {
  const m = [];
  for (const c of s) {
    if (SMALL.includes(c) && m.length) m[m.length - 1] += c;
    else m.push(c);
  }
  return m;
}

/** A typed English answer as it is compared: lower case, without spaces, hyphens, punctuation or symbols. */
export const normalizeEn = raw => String(raw || "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}\p{Cf}]/gu, "");

// Other forms of a word that also count: the plural, and the few words with another spelling or plural.
const EN_FORMS = { airplane: ["aeroplane", "aeroplanes"], snowman: ["snowmen"] };
/** The forms of an English word that count as the word. */
export const enForms = w => [w, w + "s", w + "es", ...(EN_FORMS[w] || [])];

/** Edit distance with swaps of two neighbouring letters (optimal string alignment). */
export function editDistance(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}
/** Whether a normalized English answer counts as the word: one of its forms, or one slip away from one. */
export const okEn = (a, w) => !!a && enForms(w).some(f => editDistance(a, f) <= 1);

/** Length of the longest common subsequence of two arrays (or strings). */
export function lcs(a, b) {
  const dp = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

export const normalize = (lang, raw) => (lang === "ja" ? normalizeJa(raw) : normalizeEn(raw));
/** The word as answers are compared with it: hiragana (Japanese) or lower-case letters (English). */
export const target = (lang, i) => (lang === "ja" ? toHira(WORDS.ja[i]) : WORDS.en[i]);
/** The units of the partial score: morae (Japanese) or letters (English). */
export const units = (lang, s) => (lang === "ja" ? morae(s) : [...s]);

/**
 * Score an answer already normalized: { w: the word, a: the answer, ok: word correct, m: morae or letters correct (%) },
 * with near: true for an English answer that counts although its letters differ.
 */
export function scoreOf(lang, i, a) {
  const w = target(lang, i), tu = units(lang, w);
  const ok = lang === "en" ? okEn(a, w) : a === w;
  const r = { w, a, ok, m: Math.round(100 * lcs(units(lang, a), tu) / tu.length) };
  if (ok && a !== w) r.near = true;
  return r;
}
/** Score one typed answer (the class version's scoring). */
export const score = (lang, i, raw) => scoreOf(lang, i, normalize(lang, raw));

// ---- progress and results. st = { lang, ans: { "az0:-6": [4 answers], … } } holds finished blocks only. ----

export const blockDone = (st, key) => Array.isArray(st.ans[key]) && st.ans[key].length >= PER;
export const allDone = st => BLOCKS.every(b => blockDone(st, b.key));
export const hasProgress = st => BLOCKS.some(b => (st.ans[b.key] || []).length > 0);
/** Answers saved so far (the trial number of a run is this + the trials of the block in progress). */
export const doneCount = st => BLOCKS.reduce((n, b) => n + (st.ans[b.key] || []).length, 0);
/** The blocks not yet done, in random order (the class version's queue). */
export const blockQueue = (st, rnd = Math.random) => shuffle(BLOCKS.filter(b => !blockDone(st, b.key)), rnd);
/** The language of the words a run uses: that of the saved answers, else the page's. */
export const runLanguage = (st, pageLang) => (hasProgress(st) && LANGS.includes(st.lang) ? st.lang : pageLang);

/** Word correct (%) of a block, or null. */
export function pc(st, d, s) {
  const r = st.ans[bkey(d, s)] || [];
  return r.length ? 100 * r.filter(x => x.ok).length / r.length : null;
}
/** Morae (or letters) correct (%) of a block, or null. */
export function pm(st, d, s) {
  const r = st.ans[bkey(d, s)] || [];
  return r.length ? r.reduce((n, x) => n + (x.m || 0), 0) / r.length : null;
}

/** SNR at 50% word correct of one direction, from a straight line through its points (class version), or null. */
export function threshold(st, d) {
  const xs = SNRS.filter(s => pc(st, d, s) != null);
  if (xs.length < 2) return null;
  const n = xs.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  xs.forEach(s => { const y = pc(st, d, s); sx += s; sy += y; sxx += s * s; sxy += s * y; });
  const a = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const b = (sy - a * sx) / n;
  return a !== 0 ? (50 - b) / a : null;
}
/** Release from masking (dB): the 50% point with the noise in front minus that with the noise at 90°, or null. */
export function srmDb(st) {
  const a = threshold(st, "az0"), b = threshold(st, "az90");
  return a == null || b == null ? null : a - b;
}

/**
 * The result string of the class version, e.g. "az0-6:25, az0-3:50, az00:75, az90-6:50, az90-3:75, az900:100, SRM:3.0"
 * (word correct % per block; 0 dB is written without a sign, as in the class version), or null until all 24 are done.
 */
export function resultString(st) {
  if (!allDone(st)) return null;
  const parts = [];
  for (const d of DIRS) for (const v of SNRS) {
    const p = pc(st, d.id, v);
    if (p != null) parts.push(d.id + (v > 0 ? "+" : "") + v + ":" + Math.round(p));
  }
  const x = srmDb(st);
  if (x != null) parts.push("SRM:" + x.toFixed(1));
  return parts.join(", ");
}

/**
 * Saved answers as read from storage: only finished blocks whose words match the plan (of this device: planOf(readPerm(raw))).
 * The saved answer (already normalized) is kept as it is; whether it is correct is worked out again from it.
 */
export function readSaved(raw, plan = PLAN) {
  const st = { lang: null, ans: {} };
  if (!raw || typeof raw !== "object" || !LANGS.includes(raw.lang) || !raw.ans || typeof raw.ans !== "object") return st;
  const lang = raw.lang;
  for (const b of BLOCKS) {
    const r = raw.ans[b.key];
    if (!Array.isArray(r) || r.length !== PER) continue;
    const words = plan[b.key].map(i => target(lang, i));
    if (!r.every((x, k) => x && typeof x === "object" && x.w === words[k] && (x.a == null || typeof x.a === "string"))) continue;
    st.ans[b.key] = r.map((x, k) => scoreOf(lang, plan[b.key][k], x.a || ""));
  }
  if (hasProgress(st)) st.lang = lang;
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

// ---- sounds ----

/** Where in the looping noise file to start (s), as in the class version. */
export const noiseOffset = (fileSec, dur, rnd = Math.random) => rnd() * Math.max(0.1, fileSec - dur - 0.2);

const pad2 = n => String(n).padStart(2, "0");
/** The sound files of one language: [{ name, path }], paths relative to this folder. */
export function soundFiles(lang) {
  const dir = `../../assets/speech/${lang}/srm/`;
  return [
    ...WORDS[lang].map((_, i) => ({ name: "w" + i, path: `${dir}w${pad2(i + 1)}.wav` })),
    ...DIRS.map(d => ({ name: d.id, path: `${dir}${d.file}.wav` })),
  ];
}

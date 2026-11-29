// Words in modulated noise and reverberation: everything except sound output and the screen, so that it can be
// tested in Node. The procedure and the numbers are those of the class version (exp_reverb.html, 2026-11-14):
//   3 conditions × 8 words: steady noise (steady_dry), noise modulated at 8 Hz (mod_dry: it has gaps), and the same
//   modulated noise with reverberation (mod_rev: the gaps fill in). Which words go with which condition is fixed
//   (assets/speech/words.json "reverb_plan"). The 24 trials come in one random order, the conditions mixed.
//   One trial: the noise starts at a random place in its 6 s file (looping) at LEVEL and lasts LEAD + word + TAIL;
//   the word starts LEAD after the noise, at LEVEL + SNR. Words and noises were written at the same reference level,
//   so the gain difference is the signal-to-noise ratio (before reverberation). The SNR is one of 5 steps, chosen
//   before the run and fixed during it.
//   Answers: 4 candidates, the word and 3 others drawn from all 24 words, in random order; guessing gives 25%.
// New on this site: the same in English (24 spondees, assets/speech/en/reverb/).
// Also new: the sample (step 1) plays a word of its own (SAMPLE), not one of the 24. The class version played the
//   first steady word (フデバコ), which then came again in the run, easier to hear for having been heard in the sample.

import { CONDS } from "./spec.js";

export { CONDS };
export const LANGS = ["ja", "en"];

// The same lists as assets/speech/words.json ("words", "reverb_plan"); a word's number in WORDS (1–24) names its files.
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
export const PLAN = {
  ja: {
    steady_dry: ["フデバコ", "ドンブリ", "マンプク", "チョクバイ", "クラヤミ", "ノドモト", "バイパス", "アオジソ"],
    mod_dry: ["リモコン", "ドクヘビ", "ナカナカ", "アシバヤ", "スイハン", "イキギレ", "ニュウヨク", "ヒトゴミ"],
    mod_rev: ["パチンコ", "ダビング", "モリソバ", "ザンコク", "ワリコミ", "ソノママ", "ザツダン", "ツワモノ"],
  },
  en: {
    steady_dry: ["sailboat", "mailbox", "sidewalk", "earthquake", "bathtub", "playground", "popcorn", "airplane"],
    mod_dry: ["sunset", "iceberg", "mushroom", "armchair", "cowboy", "baseball", "pancake", "raincoat"],
    mod_rev: ["railroad", "doorbell", "snowman", "blackboard", "toothbrush", "cupcake", "birthday", "football"],
  },
};
/** The word of the sample (step 1): not one of the 24, so the run has no word heard beforehand. */
export const SAMPLE = { ja: "テブクロ", en: "horseshoe" };
export const SAMPLE_NAME = "sample";
/** The number of a word (1–24) in its language's list: the number in its file name. */
export const wordNo = (lang, w) => WORDS[lang].indexOf(w) + 1;

export const PER = 8;                          // words per condition
export const N_TRIALS = CONDS.length * PER;    // 24
export const N_CHOICES = 4;
export const CHANCE = 100 / N_CHOICES;         // %: guessing
export const LEVEL = -4;                       // dB: the noise; the word at LEVEL + SNR
export const SNRS = [-14, -11, -8, -5, -2];    // dB: the 5 steps of "ease of listening"
export const SNR_DEFAULT = -8;
export const LEAD = 1.0, TAIL = 0.7;           // s of noise before and after the word
export const START_DELAY = 0.05;               // s from the press (or the timer) to the noise
export const ANSWER_AFTER = 100;               // ms after the sound ends until the candidates can be pressed
export const ITI = 700;                        // ms from an answer to the next trial

export const gain = db => Math.pow(10, db / 20);
/** dB as the class version shows it: "−8", "+2", "0". */
export const dbText = v => (v > 0 ? "+" + v : (v < 0 ? "−" + Math.abs(v) : "0"));
/** The step nearest to a saved value (the class version keeps the last choice). */
export const nearestSnr = v => SNRS.reduce((a, x) => (Math.abs(x - v) < Math.abs(a - v) ? x : a), SNRS[0]);

export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The 24 trials [{ cond, word }] in one random order (conditions mixed, as in the class version). */
export function trialOrder(lang, rnd = Math.random) {
  const list = [];
  for (const c of CONDS) for (const word of PLAN[lang][c]) list.push({ cond: c, word });
  return shuffle(list, rnd);
}

/** The 4 candidates of a trial: the word and 3 others from all 24 words, in random order. */
export function choicesFor(lang, word, rnd = Math.random) {
  const others = shuffle(WORDS[lang].filter(w => w !== word), rnd).slice(0, N_CHOICES - 1);
  return shuffle([word, ...others], rnd);
}

/** Where in the looping noise file to start (s), as in the class version. */
export const noiseOffset = (fileSec, dur, rnd = Math.random) => rnd() * Math.max(0, fileSec - dur);

// ---- results. st = { lang, snr, usedSnr, ans: [{ cond, word, pick, ok }] } keeps only a finished run. ----

export const allDone = st => Array.isArray(st.ans) && st.ans.length >= N_TRIALS;
/** Correct answers and trials of one condition. */
export function condStats(st, c) {
  const r = (st.ans || []).filter(a => a.cond === c);
  const ok = r.filter(a => a.ok).length;
  return { ok, n: r.length, pc: r.length ? 100 * ok / r.length : null };
}

/** The result string of the class version, "steady_dry:50, mod_dry:88, mod_rev:38", or null until all 24 are done. */
export function resultString(st) {
  if (!allDone(st)) return null;
  return CONDS.map(c => `${c}:${Math.round(condStats(st, c).pc)}`).join(", ");
}

/** Saved state as read from storage: the SNR setting, and a finished run whose words and answers make sense. */
export function readSaved(raw) {
  const st = { lang: null, snr: SNR_DEFAULT, usedSnr: null, ans: [] };
  if (!raw || typeof raw !== "object") return st;
  if (typeof raw.snr === "number" && isFinite(raw.snr)) st.snr = nearestSnr(raw.snr);
  const lang = raw.lang, ans = raw.ans;
  if (LANGS.includes(lang) && SNRS.includes(raw.usedSnr) && Array.isArray(ans) && ans.length === N_TRIALS) {
    const clean = ans.map(a => (a && typeof a === "object" && CONDS.includes(a.cond) && PLAN[lang][a.cond].includes(a.word)
      && WORDS[lang].includes(a.pick) ? { cond: a.cond, word: a.word, pick: a.pick, ok: a.pick === a.word } : null));
    const each = CONDS.every(c => PLAN[lang][c].every(w => clean.filter(a => a && a.cond === c && a.word === w).length === 1));
    if (clean.every(Boolean) && each) {
      st.lang = lang;
      st.usedSnr = raw.usedSnr;
      st.ans = clean;
    }
  }
  if (typeof raw.updated === "string") st.updated = raw.updated;
  return st;
}

// ---- sounds ----

const pad2 = n => String(n).padStart(2, "0");
export const wordName = (cond, word) => cond + ":" + word;
export const noiseName = cond => "noise:" + cond;
/** The sound files of one language: [{ name, path }], paths relative to this folder (the class files, renamed). */
export function soundFiles(lang) {
  const dir = `../../assets/speech/${lang}/reverb/`;
  const out = [];
  for (const c of CONDS) {
    for (const w of PLAN[lang][c]) out.push({ name: wordName(c, w), path: `${dir}${c}_w${pad2(wordNo(lang, w))}.wav` });
    out.push({ name: noiseName(c), path: `${dir}noise_${c}.wav` });
  }
  out.push({ name: SAMPLE_NAME, path: `${dir}sample.wav` });
  return out;
}

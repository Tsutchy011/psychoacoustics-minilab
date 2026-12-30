// The shape of each experiment's result string (a regular expression body).
// The experiment pages (before sending), the share page (when reading) and the
// server (when receiving) all use these same definitions.
// Copied from the class version (exp_class.html, 2026-11-27) so that results
// collected there can be read here unchanged.

const NUM = String.raw`\d+(?:\.\d+)?`;

export const FORMATS = {
  magnitude: String.raw`${NUM}(?:\s*,\s*${NUM}){9}`,
  equal_loudness: String.raw`\d+:-?\d+(?:\s*,\s*\d+:-?\d+){2,5}`,
  freq_dl: String.raw`\d+Hz:\s*df=${NUM}Hz\s*\(${NUM}%\)(?:\s*,\s*\d+Hz:\s*df=${NUM}Hz\s*\(${NUM}%\))?`,
  masking_pattern: String.raw`\d+:-?\d+(?:\s*,\s*\d+:-?\d+){4}`,
  ptc: String.raw`\d+:-?\d+(?:\s*,\s*\d+:-?\d+){6}`,
  combination_tone: String.raw`\d+/\d+:(?:${NUM}|-)(?:\s*,\s*\d+/\d+:(?:${NUM}|-)){3}`,
  gap_detection: String.raw`\w+:\s*${NUM}ms(?:\s*,\s*\w+:\s*${NUM}ms)?`,
  // rate: 20 log m (100% = 0 dB); one to four rates
  tmtf: String.raw`\d+Hz:(?:-${NUM}|0)dB(?:\s*,\s*\d+Hz:(?:-${NUM}|0)dB){0,3}`,
  // wide/low/high: hit% / left-right error (deg) / front-back confusions (%) [/ 18 answer digits]
  localization: String.raw`\w+:\d+/\d+/\d+(?:/[1-6]{18})?(?:\s*,\s*\w+:\d+/\d+/\d+(?:/[1-6]{18})?){0,2}`,
  srm: String.raw`az\d+[+-]?\d+:\d+(?:\s*,\s*az\d+[+-]?\d+:\d+)*(?:\s*,\s*SRM:-?${NUM})?`,
  reverb: String.raw`steady_dry:\d+\s*,\s*mod_dry:\d+\s*,\s*mod_rev:\d+`,
  streaming: String.raw`(?:split|fuse)\d+:\d+(?:\s*,\s*(?:split|fuse)\d+:\d+)*`,
};

// "Not done" answers that a class form may contain. Accepted by form validation
// patterns, never stored by the server.
export const NOT_DONE = String.raw`未実施|N/A`;

// Longest result string anyone may send.
export const MAX_VALUE = 600;

export const COLLECT_IDS = Object.keys(FORMATS);

const cache = new Map();
/** The whole-string regular expression for one experiment (no "not done"). */
export function resultRegex(id) {
  if (!FORMATS[id]) return null;
  if (!cache.has(id)) cache.set(id, new RegExp(String.raw`^\s*(?:${FORMATS[id]})\s*$`));
  return cache.get(id);
}

/** True when `value` is a result string of experiment `id`. */
export function isResult(id, value) {
  const re = resultRegex(id);
  return !!re && typeof value === "string" && value.length <= MAX_VALUE && re.test(value);
}

/** The pattern to paste into a Google Form's "regular expression" check (also accepts "not done"). */
export function formPattern(id) {
  return String.raw`^\s*(?:${FORMATS[id]})\s*$|^\s*(?:${NOT_DONE})\s*$`;
}

// For the tests: t() of js/i18n.js without a page. The shared words, those of the surveys ("sv.", "svp.", "svf.") and those of
// one experiment, in one language. A word that is missing, or a {name} that is not filled in, comes out with "??".
const load = async p => (await import(new URL("../../" + p, import.meta.url))).default;

export async function wordsOf(lang, { exp = "" } = {}) {
  const dict = { ...(await load(`locales/${lang}.js`)) };
  const add = (prefix, words) => { for (const [k, v] of Object.entries(words)) dict[prefix + k] = v; };
  add("sv.", await load(`js/survey/i18n/${lang}.js`));
  add("svp.", await load(`js/survey/i18n/panel.${lang}.js`));
  add("svf.", await load(`js/survey/i18n/figure.${lang}.js`));
  if (exp) add(exp + ".", await load(`experiments/${exp}/i18n/${lang}.js`));
  return (key, vars = {}) => {
    if (!key) return "";
    const w = dict[key];
    if (w == null) return "??" + key;
    return typeof w === "function" ? w(vars) : String(w).replace(/\{(\w+)\}/g, (m, n) => (vars[n] == null ? "??" + n : vars[n]));
  };
}

/** What must never reach a page or a picture. */
export const ODD = /\?\?|undefined|NaN|Infinity|\[object|\bnull\b/;

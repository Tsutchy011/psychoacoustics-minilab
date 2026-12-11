// Adds the survey words (js/survey/i18n/*.js) to the site's dictionary under "sv.".
// Pages call addSurveyWords() once before drawing; t("sv.type.radio") etc. then work.

import { add } from "../i18n.js";
import ja from "./i18n/ja.js";
import en from "./i18n/en.js";
import { startUgc } from "./ugc.js";

let done = false;
export function addSurveyWords() {
  if (done) return;
  done = true;
  add("ja", ja, "sv.");
  add("en", en, "sv.");
  // Typed text (class "ugc") gets phrase breaks too; started after the page has a body.
  if (typeof document !== "undefined") {
    if (document.body) startUgc();
    else addEventListener("DOMContentLoaded", startUgc, { once: true });
  }
}

/** Add a page's own words under a prefix (e.g. "sve." for the editor). */
export function addPageWords(prefix, jaDict, enDict) {
  add("ja", jaDict, prefix);
  add("en", enDict, prefix);
}

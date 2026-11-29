// The page on how data is handled. The words are in locales/*.js ("privacy.*");
// who runs this copy of the site comes from config.js (OPERATOR).

import { t, plain, initLangButtons, lang } from "./i18n.js";
import { $, el } from "./util.js";
import { DEMO, fixHomeLinks } from "./api.js";
import { OPERATOR } from "../config.js";
import { initThemeButton } from "./theme.js";

function fill() {
  document.title = plain(`${t("privacy.title")} | ${t("site.name")}`);
  // A value may differ by language: { ja: "…", en: "…" }.
  const pick = v => (v && typeof v === "object" ? v[lang()] || v.en || v.ja || "" : v || "");
  const who = pick(OPERATOR && OPERATOR.name);
  const how = pick(OPERATOR && OPERATOR.contact);
  const box = $("#operator");
  if (!who && !how) { box.textContent = t("privacy.contact.none"); return; }
  const link = /^https?:\/\//.test(how) ? el("a", { href: how, rel: "noopener", text: how })
    : /^[^@\s]+@[^@\s]+$/.test(how) ? el("a", { href: "mailto:" + how, text: how }) : how;
  const sp = lang() === "ja" ? "" : " ";      // Japanese needs no space after 。 or ：
  box.replaceChildren(...(who ? [t("privacy.contact.by", { name: who })] : []), ...(link ? [who ? sp : "", t("privacy.contact.ask"), sp, link] : []));
}

initLangButtons();
initThemeButton($("#themeBtn"));
fixHomeLinks();
$("#demoBanner").hidden = !DEMO;
fill();
addEventListener("langchange", fill);

// Text that teachers and students typed (question titles, options, answers) is shown in elements with
// class "ugc". It gets the same phrase-break marks as the site's own Japanese strings (js/wrap-ja.js),
// so that a line never breaks inside a word, also in text that changes later. Inputs keep their own text.

import { breakJa } from "../wrap-ja.js";

const SKIP = "input, textarea, select, option, script, style";
const MARKED = /[\u200b\u2060]/;

function markText(n) {
  const v = n.nodeValue;
  if (!v || MARKED.test(v)) return;                 // already marked (or our own change coming back)
  const p = n.parentElement;
  if (!p || p.closest(SKIP)) return;
  const b = breakJa(v);
  if (b !== v) n.nodeValue = b;
}

function markTree(root) {
  if (!root || root.nodeType !== 1) {
    if (root && root.nodeType === 3 && root.parentElement && root.parentElement.closest(".ugc")) markText(root);
    return;
  }
  const boxes = root.matches(".ugc") ? [root] : [];
  boxes.push(...root.querySelectorAll(".ugc"));
  if (!boxes.length && root.closest && root.closest(".ugc")) boxes.push(root);
  for (const box of boxes) {
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) markText(n);
  }
}

let started = false;
/** Once per page: mark what is there now and everything added later. */
export function startUgc() {
  if (started || typeof document === "undefined" || !document.body || typeof MutationObserver === "undefined") return;
  started = true;
  markTree(document.body);
  new MutationObserver(records => {
    for (const r of records) {
      if (r.type === "characterData") {
        if (r.target.parentElement && r.target.parentElement.closest(".ugc")) markText(r.target);
      } else for (const n of r.addedNodes) if (n.isConnected) markTree(n);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
}

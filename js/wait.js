// Waiting for the teacher (「しばらくお待ちください」): shared by 授業パック, whose waiting pages stand between the steps
// (js/lesson-bar.js, js/lesson.js, js/pack-admin.js), and by surveys, where they stand before a section
// (survey/answer.js, js/survey/panel.js, survey/edit.js). The look is in css/pages.css (.lesson-wait) and css/lesson.css
// (.pack-wait).

import { el } from "./util.js";

const MIN = 60_000;
/** How long until the next look: often at first, then less often (a class shares one connection), never all at once. */
const gapOf = waited => (waited < 3 * MIN ? 6_000 : waited < 10 * MIN ? 12_000 : 20_000) * (0.85 + 0.3 * Math.random());

/**
 * Call look() (a promise) again and again while held() says that this page waits for the teacher: only while the page
 * is on the screen, and at once when the student comes back to it.
 * → { ask: look now, start: a new wait begins (look now, and often again) }
 */
export function keepLooking(held, look) {
  let timer = 0, from = Date.now(), busy = false;
  const plan = () => {
    clearTimeout(timer);
    if (!document.hidden && held()) timer = setTimeout(ask, gapOf(Date.now() - from));
  };
  const ask = async () => {
    clearTimeout(timer);
    if (busy) return;
    busy = true;
    try { await look(); } finally { busy = false; }
    plan();
  };
  const start = () => { from = Date.now(); return ask(); };
  const back = () => { if (!document.hidden && held()) start(); };
  document.addEventListener("visibilitychange", back);
  addEventListener("online", back);
  addEventListener("pageshow", e => { if (e.persisted) back(); });
  plan();
  return { ask, start };
}

/** The mark of a waiting page in the teacher's lists: two bars in a circle. */
export function waitMark() {
  const m = el("span", { class: "pack-wait-mark", "aria-hidden": "true" });
  m.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M7.5 5.5v9M12.5 5.5v9"/></svg>';
  return m;
}

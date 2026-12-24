// A finger on a choice of the student page: what it is about to choose shows at once, before the finger is lifted.
// The answer itself changes as always, when the browser reports the tap (the input's change event). So a touch that
// turns into scrolling, or slips off, chooses nothing: the marks are only taken away again.
//
// Classes, for css/survey-answer.css:
//   .press  the line under the finger, from the first moment
//   .pre    the choice that the finger will turn on (stars: every star up to it)
//   .off    what will go out for it: the choice before, or a ticked box
// A mouse and the keyboard need none of this: their click comes at once.

const CHOICE = ".sva-opt:not(.sva-other), .sva-other-label, .sva-pt, .sva-cell, .sva-star";
const SLOP = 10;        // px: a finger that moves further is scrolling
const REST_MS = 40;     // the finger rests this long before the choice shows: a flick to scroll has moved on by then
const KEEP_MS = 500;    // after lifting, until the click arrives (or nothing came of the touch)

export function startPress(root = document) {
  let on = null;        // { id, x, y, label, input, marks: [[element, class]], timer, shown }

  const mark = (node, name) => {
    node.classList.add(name);
    on.marks.push([node, name]);
  };
  const clear = () => {
    if (!on) return;
    clearTimeout(on.timer);
    for (const [node, name] of on.marks) node.classList.remove(name);
    on = null;
  };
  const show = () => {
    if (!on || on.shown) return;
    on.shown = true;
    const { label, input } = on;
    if (input.type === "checkbox") return mark(label, input.checked ? "off" : "pre");
    if (label.matches(".sva-star")) {
      const stars = [...label.parentElement.children], upTo = stars.indexOf(label);
      stars.forEach((s, i) => mark(s, i <= upTo ? "pre" : "off"));
      return;
    }
    if (input.checked) return;
    mark(label, "pre");
    const before = root.querySelector(`input[type="radio"][name="${CSS.escape(input.name)}"]:checked`);
    if (before) mark(before.closest(CHOICE), "off");
  };

  root.addEventListener("pointerdown", e => {
    clear();
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    const label = e.target.closest && e.target.closest(CHOICE);
    const input = label && label.querySelector("input[type=radio], input[type=checkbox]");
    if (!input || input.matches(":disabled")) return;
    on = { id: e.pointerId, x: e.clientX, y: e.clientY, label, input, marks: [], shown: false, timer: setTimeout(show, REST_MS) };
    mark(label, "press");
  }, { passive: true });
  root.addEventListener("pointermove", e => {
    if (on && e.pointerId === on.id && Math.hypot(e.clientX - on.x, e.clientY - on.y) > SLOP) clear();
  }, { passive: true });
  root.addEventListener("pointerup", e => {
    if (!on || e.pointerId !== on.id) return;
    clearTimeout(on.timer);
    show();                                    // a tap shorter than REST_MS
    on.timer = setTimeout(clear, KEEP_MS);
  }, { passive: true });
  root.addEventListener("pointercancel", clear, { passive: true });
  // The click chooses (after this handler); from then on the input's own state is what shows. The timer may run a
  // little later, when the finger is on the next choice already: that one keeps its marks.
  root.addEventListener("click", () => {
    const done = on;
    if (done) setTimeout(() => { if (on === done) clear(); }, 0);
  });
}

// Answers that reach the teacher while they are given (survey/answer.js). This decides when to send them; the page knows
// the answers and shows what is said here. What the server does with them: js/survey/form.js receive. No DOM in here.
//   - One request at a time: 1.2 s after the last change, 4 s at the latest while changes go on, 2 s apart.
//   - At once with now() (次へ) and with leave() (the page is being left: beside a request that is on its way).
//   - What did not arrive is not sent again as it was. The newest answers go instead, after 2, 5, 10, 20, 20 … s, and
//     as soon as the connection is back (wake()).
// Each request carries a number, so that the server keeps the newest however they arrive.

export const WAIT = 1200, LATEST = 4000, APART = 2000;
export const AGAIN = [2000, 5000, 10000, 20000];

const real = { now: () => Date.now(), set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id) };

/**
 *   read()      a short text that stands for the answers as they are now (the same text: the same answers)
 *   post(opts)  sends them as they are now; a promise of the server's reply, or of its error ({ code })
 *   passed(no)  the server has answers with this number from another tab of this browser: count on from there
 *   say(state)  what to tell the student, when it changes:
 *               ""        nothing given yet
 *               "going"   given, not at the teacher's page yet
 *               "ok"      everything given is there
 *               "waiting" no connection: sent when it is back
 *               "closed" | "gone" | "full" | "off"  not taken (off: only with the button at the end)
 *   kept(text)  these are there now; null: something is on its way, and what is there is not known until its reply (the
 *               page remembers it, for the next time it is opened)
 *   done        what is there already (from kept, before the page was opened), and `none`: read() without answers
 *   lost(error) is it worth trying again?
 */
export function liveSender({ read, post, passed, say, kept = () => {}, done = "", none = "", lost, clock = real, chance = Math.random }) {
  let on = false, timer = 0, busy = false, going = "", refused = null;
  let firstAt = 0;             // the first change that has not been sent
  let lastAt = -Infinity;      // when the last request left
  let notBefore = 0, tries = 0, soon = false, count = 0, landed = 0, state = null;

  const tell = s => { if (s !== state) { state = s; say(s); } };
  /** Are these there? Only when the last request has come back: one whose reply was lost may have changed what is there. */
  const there = text => text === done && landed === count;

  /** Plan the next request, if there is something to send. */
  function plan() {
    clock.clear(timer);
    timer = 0;
    if (!on) return;
    const text = read(), t = clock.now();
    if (there(text)) { firstAt = 0; soon = false; tell(done === none ? "" : "ok"); return; }
    if (text === refused) return;                                 // not taken as they are: wait for another change
    tell(tries ? "waiting" : "going");
    if (busy) return;                                             // (its reply plans the next one)
    firstAt ||= t;
    const at = soon ? t : Math.max(Math.min(t + WAIT, firstAt + LATEST), lastAt + APART, notBefore);
    timer = clock.set(go, Math.max(0, at - t));
  }

  async function go() {
    timer = 0;
    if (!on || busy) return;
    if (there(read())) { plan(); return; }
    busy = true;
    await send();
    busy = false;
    plan();
  }

  async function send(opts = {}) {
    const text = read(), id = ++count;
    going = text;
    soon = false;
    firstAt = 0;
    lastAt = clock.now();
    refused = null;
    kept(null);
    try {
      const r = await post(opts);
      tries = notBefore = 0;
      if (r && r.no) { passed(r.no); soon = true; return; }       // another tab was further: these again, with a higher number
      if (id > landed) { landed = id; done = text; kept(text); }
    } catch (e) {
      const code = e && e.code;
      if (lost(e)) {
        notBefore = clock.now() + AGAIN[Math.min(AGAIN.length - 1, tries++)] * (0.7 + 0.6 * chance());
        if (on) tell("waiting");
      } else {
        if (landed === id - 1) { landed = id; kept(done); }       // refused: what is there has not changed
        if (!on) return;
        refused = text;                                           // tried again with the next change: it may be open again
        if (code === "not_found" || code === "too_many") on = false;
        tell({ closed: "closed", not_found: "gone", full: "full" }[code] || "off");
      }
    } finally {
      if (going === text) going = "";
    }
  }

  return {
    get state() { return state; },
    /** Answers are taken this way from now on (again). */
    start() { if (!on) { on = true; plan(); } },
    /** No more of it (the whole answers are on their way). */
    stop() { on = false; soon = false; clock.clear(timer); timer = 0; },
    change: plan,
    /** Without waiting (次へ). */
    now() { soon = true; plan(); },
    /** Back on this page, or the connection is back. */
    wake() { tries = notBefore = 0; refused = null; soon = true; plan(); },
    /** The page is being left: what is not there yet goes now, beside a request on its way. */
    leave() {
      if (!on) return;
      const text = read();
      if (there(text) || text === going || text === refused) return;
      clock.clear(timer);
      timer = 0;
      send({ last: true }).then(plan);
    },
  };
}

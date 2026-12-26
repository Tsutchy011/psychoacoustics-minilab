// 教員コード: when a round of the sync (js/sync.js) is due. js/sync-page.js tells it what happens on the page, and hears how it
// stands. One round at a time.
//   the page opens, or somebody comes back to it     what is new there is asked for, unless that was done just now
//   the teacher changes something                    sent a few seconds after the first change (delay)
//   the page is left                                 what is not sent yet goes at once; what does not get out in time is sent
//                                                    by the next page that opens
//   it did not work                                  again after 30 s, 1 min, 2 min … 10 min while somebody looks at the page,
//                                                    and as soon as the connection is back
// A page that just stays open asks for nothing. No DOM code (tests: server/test/sync-runner.test.mjs).

import { DRAFT_KEY } from "./workspace.js";

export const OPEN_MS = 10_000, BACK_MS = 30_000;        // asked for so long ago: once more
export const RETRY_MS = 30_000, RETRY_MAX = 600_000;
/** How long after a change it is sent: a survey that is being written changes all the time. */
export const delayFor = key => (key === DRAFT_KEY ? 15_000 : 3000);

/** What may be over the next time: it is tried again by itself. */
export const PASSES = new Set(["network", "timeout", "server", "too_fast", "busy"]);

/**
 * sync        teacherSync() of js/sync.js. Its before() has to call reading()
 * alone(fn)   runs fn while no other tab of this browser does the same
 * tell(state) how it stands, whenever that changes: { on, at, sent, busy, error, why }
 *               on: this browser has a teacher code   at: when all was the same last   sent: nothing waits to be sent
 *               busy: a round is running   error: why the last one failed (.code of the error; "": it did not), why: its .why
 * hidden()    nobody looks at the page
 * full()      the page has something that this browser has not taken, as there is no room: it is not sent, so all is not the same
 */
export function syncRunner({ sync, alone = fn => fn(), tell = () => {}, hidden = () => false, full = () => false, delay = delayFor, clock = () => Date.now() }) {
  let n = 1, read = 0, done = 0;                        // the changes so far; those that were there when the stores were read; those sent
  let ask = false, more = false, running = null, timer = 0, due = 0;       // ask: what is new there is still to be asked for
  let error = "", why = "", fails = 0;

  const on = () => !!sync.mine();
  const lastAt = () => (sync.base() || {}).at || 0;
  const state = () => ({ on: on(), at: lastAt(), sent: n === done && !full(), busy: !!running, error, why });
  const say = () => tell(state());
  const stale = ms => { const at = lastAt(), now = clock(); return !at || now < at || now - at > ms; };

  const unplan = () => { clearTimeout(timer); timer = 0; };
  function plan(ms) {
    const at = clock() + ms;
    if (timer && due <= at) return;                     // (further changes do not put it off)
    unplan();
    due = at;
    timer = setTimeout(() => { timer = 0; go(); }, ms);
  }

  function failed(e) {
    error = e.code || "other";
    why = e.why || "";
    if (on() && PASSES.has(error) && !hidden()) plan(Math.min(RETRY_MS * 2 ** fails++, RETRY_MAX));
  }
  function worked() {
    done = read;
    error = why = "";
    fails = 0;
    if (n === done) unplan();
  }

  async function once() {
    const wanted = ask;
    try {
      await alone(async () => {
        if (!on() || !(await sync.round({ read: wanted }))) return;
        // The code was made anew, here or on another device, and something of that is still to be done
        if (sync.due()) { await sync.catchUp(); await sync.round({ read: false }); }
      });
      if (wanted) ask = false;
      worked();
      if (on() && full()) failed({ code: "storage" });
    } catch (e) { failed(e); }
  }

  /** A round now (or one more after the one that is running). → true: all is the same here and there */
  function go() {
    if (!on()) { ask = false; return Promise.resolve(false); }
    more = true;
    running ||= (async () => {
      unplan();
      while (more && on()) { more = false; await once(); if (error) break; }
      running = null;
      say();
      return on() && !error;
    })();
    say();
    return running;
  }

  return {
    state,
    /** The page has opened. */
    open() { ask = stale(OPEN_MS); return go(); },
    /** Somebody comes back to the page. */
    back() { ask ||= stale(BACK_MS); return go(); },
    /** The connection is back. */
    online() { if (on() && (error || n !== done)) { ask = true; go(); } },
    /** The teacher's things have changed in this tab. */
    changed(key) {
      n++;
      if (!on()) return;
      plan(hidden() ? 0 : delay(key));
      say();
    },
    /** The page is left: what is not sent yet goes at once. → true: everything has been sent */
    leave() { unplan(); return on() && (n !== done || full()) ? go() : Promise.resolve(true); },
    /** The stores are read now: every change so far is in this round. */
    reading() { read = n; },
    /** Now, with everything that is new there. → true: all is the same */
    now() { ask = true; return go(); },
    /** Something else with the code (js/sync.js issue, link, renew …), while no round runs. Its error goes to the caller. */
    async act(fn) {
      while (running) await running;
      unplan();
      let ok = false;
      const job = (async () => alone(fn))();
      running = job.then(() => { ok = true; }, () => {}).then(() => { running = null; if (ok) worked(); if (ok && sync.due()) ask = more = true; say(); return ok; });
      say();
      try { return await job; } finally { await running; if (more) go(); }
    },
    /** Another tab has synced, or has taken the code or put it away. */
    refresh() { if (on() && n !== done && !running && !timer) go(); else say(); },
  };
}

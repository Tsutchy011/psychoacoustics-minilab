// 教員コード: the browsers that know the same teacher code (js/teacher-code.js) keep the same list of handouts and materials.
// One round: ask the server what is new (server/src/box.js), open it, join it with what is here (js/sync-merge.js), put the
// result into the stores of this browser (js/sync-store.js), and send what is new here. What the server gets is encrypted.
//   pc.teacher.code = { v: 1, code, at, old? }       this browser takes part. old: { id, key } of the place before, when the code was
//                     made anew and nobody knows yet whether the new place is there. (The handouts' new keys: js/sessions.js next)
//   pc.teacher.base = { v: 1, born, rev, by, skew, at, items, gone, sent? }     what this browser and the server had in common
//                     last: hashes only (js/sync-merge.js). born, rev, by: which state of the server that is; skew: its clock
//                     less the one here; at: when all was the same; sent: a write whose answer has not come (yet)
// Safe to interrupt anywhere: the base is written after the stores and names what the server has, so a round that is
// repeated finds the same again. Safe with several tabs: the server takes a write only from somebody who has seen the one
// before, and nothing is awaited between reading the stores and writing them.
// No DOM (js/sync-page.js runs it on the pages; tests: server/test/sync.test.mjs).

import { newCode, placeOf } from "./teacher-code.js";
import { mySessions, writeSessions } from "./sessions.js";
import { baseOf, baseWith, merge, news } from "./sync-merge.js";
import { changedKeys, collect, prepare, settle, stored } from "./sync-store.js";

export const CODE_KEY = "pc.teacher.code", BASE_KEY = "pc.teacher.base";
export const PART_V = 1;                                // of what is sent. A page that meets a higher one has to be loaded again
const TRIES = 8;
const UNSURE = new Set(["network", "timeout", "server"]);               // errors after which nobody knows whether the request has arrived
const EMPTY = { items: {}, gone: {} };
/** The base for a place that is not there yet. gone: what had been deleted, as far as this browser knows. */
const fresh = (skew = 0, gone = {}) => ({ v: 1, born: 0, rev: 0, by: "", skew, at: 0, items: {}, gone });

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const coded = (code, more) => Object.assign(new Error(code), { code, ...more });
const randomName = (n = 12) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Is the base a state that this place has really had? (The server may have lost it, or been put back to an earlier day.) */
function fits(base, r) {
  if (!base || base.born !== r.born || base.rev > r.rev) return false;
  const i = r.rev - base.rev;
  return i >= r.by.length || r.by[i] === base.by;
}

/**
 * storage()   where the teacher's things are (js/device.js)
 * server      { box(action, body), rekey(sid, key, next) }, both throw errors with a .code (js/api.js)
 * words()     { device: "Mac", version: title → its name for a second version }
 * before()    called just before the stores are read: pages write down what is still being typed
 * after({ keys, moved, twice })   the stores have changed (keys: those of the storage): at once, before anything else runs
 * quiet(fn)   runs fn, whose writing is no change of the teacher's
 */
export function teacherSync({ storage, server, words = () => ({ device: "", version: s => s }), before = () => {}, after = () => {}, quiet = fn => fn(), clock = () => Date.now() }) {
  const get = key => { try { const v = JSON.parse(storage().getItem(key) || "null"); return isObj(v) ? v : null; } catch { return null; } };
  const set = (key, v) => { try { if (v == null) storage().removeItem(key); else storage().setItem(key, JSON.stringify(v)); return true; } catch { return false; } };
  const box = { get: (key, d) => { try { return JSON.parse(storage().getItem(key) || "null") ?? d; } catch { return d; } }, set: (key, v) => { storage().setItem(key, JSON.stringify(v)); } };

  const mine = () => { const c = get(CODE_KEY); return c && typeof c.code === "string" ? c : null; };
  const base = () => { const b = get(BASE_KEY); return b && isObj(b.items) && isObj(b.gone) ? b : null; };
  let place = null;                                     // of the code used last
  const placeFor = async code => { if (!place || place.code !== code) place = { code, ...(await placeOf(code)) }; return place; };

  const ask = async (p, since) => {
    try { return await server.box("read", { id: p.id, key: p.key, since }); } catch (e) { if (e.code === "no_box") return null; throw e; }
  };
  /** The parts that came, opened. */
  async function opened(p, r) {
    const out = {};
    for (const [name, text] of Object.entries(r.parts)) {
      const v = await p.open(name, text);
      if (!isObj(v) || !isObj(v.items) || !isObj(v.gone)) throw coded("unreadable");
      if (v.v > PART_V) throw coded("newer");
      out[name] = { items: v.items, gone: v.gone };
    }
    return out;
  }

  /**
   * One round. read: also ask what is new when nothing is new here. make: a place that is not there is made (else the error
   * "no_box"). first: nobody can have made it yet, so nothing is asked before. Throws an Error with a .code when it could
   * not be done: of the server or the connection (js/api.js), or
   *   "storage" this browser takes nothing more   "newer" the page is too old   "unreadable"   "differs" (js/sync-store.js)
   *   "busy" too much is going on   "gone" (.why): the place was deleted (this browser is not linked any more, its list stays)
   */
  async function round({ read = true, make = true, first = false } = {}) {
    const own = mine();
    if (!own) return false;
    const p = await placeFor(own.code);
    let b = base(), all = false, r = null;               // r: what the server said last; all: ask for all of it
    if (!read && b && b.rev && !b.sent) r = { rev: b.rev, born: b.born, by: [b.by], from: b.rev, now: clock() + b.skew, guess: true, parts: {} };

    for (let i = 0; i < TRIES; i++) {
      if (!r) {
        try { r = first && !i ? null : await ask(p, b && !all ? b.rev : 0); } catch (e) { throw ended(e); }
        if (!r && !make) throw coded("no_box");
        if (!r) { b = b && fresh(b.skew, b.gone); r = { rev: 0, born: 0, by: [], from: 0, now: clock() + (b ? b.skew : 0), guess: true, parts: {} }; }
      }
      // A write whose answer got lost: had it arrived?
      const j = b && b.sent ? r.by.indexOf(b.sent.by) : -1;
      if (j >= 0) b = { ...b, ...b.sent, born: r.born, rev: r.rev - j, sent: undefined };
      if (!fits(b, r)) { b = null; if (r.from > 0) { r = null; continue; } }
      const theirs = await opened(p, r), skew = r.now - clock();

      // From here on nothing is awaited until the stores and the base are written
      const { ok, m, there } = joined(b, r, theirs, skew);
      if (ok === "again") { all = true; r = null; continue; }
      if (ok === "busy") continue;
      const parts = news(m, r.rev ? there : EMPTY), names = Object.keys(parts);
      if (!names.length) return true;

      const by = randomName(), hashes = baseOf(m), now = base();
      const texts = Object.fromEntries(await Promise.all(names.map(async name => [name, await p.seal(name, { v: PART_V, ...parts[name] })])));
      if (!mine() || mine().code !== own.code) return false;             // left meanwhile
      quiet(() => set(BASE_KEY, { ...now, sent: { by, ...hashes } }));
      let w = null;
      try {
        w = r.rev ? await server.box("write", { id: p.id, key: p.key, seen: r.rev, by, parts: texts })
          : await server.box("create", { id: p.id, key: p.key, by, parts: texts, ...(own.old ? { old: own.old } : {}) });
      } catch (e) {
        // Refused: it has not arrived. (After any other error nobody knows, and the base says so until the next round)
        if (e.code === "changed" && isObj(e.body)) { b = now; r = e.body; continue; }                    // somebody else was faster
        if (e.code === "exists" || e.code === "no_box") { b = now; r = null; continue; }
        throw ended(e);
      }
      if (!mine() || mine().code !== own.code) return false;
      quiet(() => set(BASE_KEY, { v: 1, born: w.born || r.born, rev: w.rev, by, skew: w.now - clock(), at: clock(), ...hashes }));
      return true;
    }
    throw coded("busy");
  }

  /** What came and what is here become one, here. → { ok: true | "busy" | "again", m, there } */
  function joined(b, r, theirs, skew) {
    before();
    const st = storage(), now = clock(), was = stored(st);
    let res = null, done = { moved: {}, twice: [] };
    try { quiet(() => {
      if (!prepare(st, { base: b, now })) throw coded("storage");
      const { items, lost } = collect(st, { base: b, now }), w = words();
      const m = merge({ base: b, mine: items, lost, theirs, named: w.version, device: w.device, now: now + skew, clock: now, over: r.guess ? 0 : now + skew });
      if (m.again && r.from > 0) { res = { ok: "again" }; return; }
      const s = settle(st, m, { base: b, now });
      if (!s.ok) { if (s.code === "busy") { res = { ok: "busy" }; return; } throw coded(s.code, { keys: s.keys }); }
      const there = baseWith(b || EMPTY, theirs), same = r.rev > 0 && !Object.keys(news(m, there)).length;
      if (!set(BASE_KEY, { ...fresh(skew), born: r.born, rev: r.rev, by: r.by[0] || "", at: same && !r.guess ? now : b ? b.at : 0, ...there })) throw coded("storage");
      res = { ok: true, m, there };
      done = { moved: m.moved, twice: m.twice };
    }); } finally {
      // (Also what prepare() has written, when it did not get further than that: the editor's survey has a saved copy now)
      const keys = changedKeys(was, stored(st));
      if (keys.length || Object.keys(done.moved).length) after({ keys, ...done });
    }
    return res;
  }

  /** The place is gone: this browser is not linked any more. */
  function ended(e) {
    if (e.code === "gone") quiet(() => { set(CODE_KEY, null); set(BASE_KEY, null); });
    return e;
  }

  // ---------------------------------------------------------------- the code

  /** A new place with the list of this browser. (Did the answer get lost? Then the second round finds the place.) */
  async function make() {
    try { await round({ first: true }); } catch (e) { const b = base(); if (!b || !b.sent) throw e; await round(); }
  }

  /** A code of one's own, and a place for the list of this browser. → the code */
  async function issue() {
    const code = newCode();
    if (!quiet(() => set(CODE_KEY, { v: 1, code, at: clock() }))) throw coded("storage");
    try { await make(); } catch (e) { leave(); throw e; }                 // (nobody has seen that code: the next one is another)
    return code;
  }

  /** How much there is under a code, before this browser takes part: { items, now }; null: there is no such place. */
  async function look(code) {
    const p = await placeFor(code), r = await ask(p, 0);
    if (!r) return null;
    const parts = await opened(p, r);
    return { items: Object.assign({}, ...Object.values(parts).map(x => x.items)), now: r.now };
  }

  /** This browser takes part from now on: its list and the one of the code become one. → false: that is so here, and what this
   *  browser had is not on the server yet (the next round sends it) */
  async function link(code) {
    if (!quiet(() => set(BASE_KEY, null) && set(CODE_KEY, { v: 1, code, at: clock() }))) throw coded("storage");
    try { return await round({ make: false }); } catch (e) { if (base()) return false; leave(); throw e; }
  }

  /** This browser does not take part any more. Its list stays as it is. */
  const leave = () => quiet(() => { set(CODE_KEY, null); set(BASE_KEY, null); });

  /** The place on the server is deleted, for all devices. Their lists stay with them. */
  async function remove() {
    const own = mine();
    if (!own) return;
    const p = await placeFor(own.code);
    try { await server.box("delete", { id: p.id, key: p.key }); } catch (e) { if (e.code !== "no_box" && e.code !== "gone") throw e; }
    leave();
  }

  /**
   * Another code instead of this one, which somebody else may have seen: a new place with everything, instead of the old one
   * (the server takes that away in the same moment), and new keys for what is handed out. → the new code. The keys are in the new
   * place from its first write on, each beside the one that still counts; so whatever stops this browser now, any device with
   * the new code can do the rest (catchUp).
   * stored()   the new code is in this browser now, before anything of it is sent. An error after that: it is the old one again
   */
  async function renew(stored = () => {}) {
    await round();                                                      // everything of the other devices is here now
    await catchUp();                                                    // (of the last time)
    const was = mine(), { id, key } = await placeFor(was.code), had = base(), code = newCode();
    const keys = fn => { try { writeSessions(mySessions(box, clock()).map(fn), box); return true; } catch { return false; } };
    const back = () => quiet(() => { keys(({ next, ...s }) => s); set(CODE_KEY, was); set(BASE_KEY, had); });
    if (!quiet(() => keys(s => ({ ...s, next: randomName(16) })) && set(CODE_KEY, { v: 1, code, at: clock(), old: { id, key } }) && set(BASE_KEY, fresh(had.skew, had.gone)))) { back(); throw coded("storage"); }
    stored();
    try { await make(); } catch (e) {
      // Nobody knows whether it has arrived: the new code stays, and the next round finds out, or makes the place
      if (UNSURE.has(e.code) && (base() || {}).sent) return code;
      if (e.code !== "gone") back();                                    // the old code goes on. (gone: another device has made it anew)
      throw e;
    }
    try { await catchUp(); await round({ read: false }); } catch { /* later */ }
    return code;
  }

  /** Is something of renew() still to be done here? */
  const due = () => { const own = mine(); return !!own && (!!own.old || mySessions(box, clock()).some(s => s.next)); };

  /** What is left to do of renew(), once the new place is there: the handouts get their new keys, from whichever device comes
   *  first (the server takes the same key twice). They go to the other devices with the next round. */
  async function catchUp() {
    const own = mine(), b = base();
    if (!own || !b || !b.rev) return;
    if (own.old) quiet(() => { const { old, ...c } = own; set(CODE_KEY, c); });
    for (const { sid, key, next } of mySessions(box, clock()).filter(s => s.next)) {
      let taken = true;
      try { await server.rekey(sid, key, next); } catch (e) { if (!["bad_key", "not_found"].includes(e.code)) throw e; taken = false; }
      writeSessions(mySessions(box, clock()).map(({ next: n, ...s }) => (s.sid !== sid || n !== next ? { ...s, ...(n ? { next: n } : {}) } : taken ? { ...s, key: next, kv: (s.kv || 0) + 1 } : s)), box);
    }
  }

  return { round, issue, look, link, leave, remove, renew, catchUp, due, mine, base };
}

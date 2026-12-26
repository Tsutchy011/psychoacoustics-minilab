// Random histories on several devices that share one teacher code: what happens on the pages is done with the same modules,
// on a storage per device; the network loses requests and answers, tabs are closed in the middle, browsers forget. Used by
// sync.test.mjs. More of them:  HISTORIES=20000 SEED=7 node server/test/sync-histories.mjs
// Some acts more often than the others:  OFTEN=handout,correct,look …
import { cleanForm, newId } from "../../js/survey/form.js";
import { addKept, fixKept, keepAn, keepHandout, keptFile, keptForm, readKept, readKeptFile } from "../../js/kept.js";
import { join } from "../../js/join.js";
import { findSession, forgetSession, mySessions, rememberSession, updateSession } from "../../js/sessions.js";
import { addSubject, memoryStorage, readLibrary, renameSubject, renameSurvey } from "../../survey/saved.js";
import { addTemplates, makeSet, readSets, writeSets } from "../../survey/sets.js";
import { DRAFT_KEY, addTopic, arrange, change, copyRow, fileSlot, fillTopics, handedOut, keepSurvey, moveTopic, placeRow, putPlan, readWs, removeRow, removeSubjectOf, removeTopic, renameTopic, rowsOf, topicsOf, writeWs } from "../../js/workspace.js";
import { PANEL_KEY, NOTE_KEY, collect } from "../../js/sync-store.js";
import { hashOf, tidy } from "../../js/sync-merge.js";
import { teacherSync } from "../../js/sync.js";
import { placeOf } from "../../js/teacher-code.js";

const DAY = 86_400_000, START = Date.UTC(2026, 11, 26, 3, 0);
export const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const err = (code, body) => Object.assign(new Error(code), { code, body });

/** What server/src/box.js does, without a database. */
export function memoryServer(now) {
  const places = new Map(), keys = new Map(), forms = new Map();          // forms: the words of the surveys, as students have them
  const news = (b, since) => { const from = since > b.rev ? 0 : since; return { rev: b.rev, by: [...b.last], from, born: b.born, now: now(), parts: Object.fromEntries([...b.parts].filter(([, p]) => p.rev > from).map(([n, p]) => [n, p.data])) }; };
  const of = ({ id }) => { const b = places.get(id); if (!b) throw err("no_box"); if (b.why) throw Object.assign(err("gone"), { why: b.why }); return b; };
  const put = (b, by, parts) => { b.rev++; b.last = [by, ...b.last].slice(0, 10); for (const [n, data] of Object.entries(parts)) b.parts.set(n, { rev: b.rev, data }); };
  let born = 0;
  const act = {
    create(q) { if (places.has(q.id)) { of(q); throw err("exists"); } if (q.old && places.has(q.old.id)) { const o = of(q.old); o.why = "renewed"; o.parts.clear(); } const b = { rev: 0, last: [], born: now() + (++born), parts: new Map() }; put(b, q.by, q.parts); places.set(q.id, b); return { rev: 1, born: b.born, now: now() }; },
    read(q) { return news(of(q), q.since); },
    write(q) { const b = of(q); if (b.rev !== q.seen) throw err("changed", news(b, q.seen)); put(b, q.by, q.parts); return { rev: b.rev, now: now() }; },
    delete(q) { const b = of(q); b.why = "deleted"; b.parts.clear(); return {}; },
  };
  return {
    places, keys, forms, asked: 0, sent: 0,
    box(action, q) { this.asked++; if (action === "write" || action === "create") this.sent++; return act[action](structuredClone(q)); },
    rekey(sid, key, next) { if (!keys.has(sid)) throw err("not_found"); const k = keys.get(sid); if (k !== next) { if (k !== key) throw err("bad_key"); keys.set(sid, next); } return {}; },
  };
}

const SIDS = "23456789abcdefghjkmnpqrstuvwxyz";
const words = { subject: "音響学", week: n => `第${n}回` };

/** One history. often: names of `acts` below that are to happen more often. → { bad: [what went wrong], stat } */
export async function history(seed, { steps = 0, devices = 0, trace = null, often = [] } = {}) {
  const R = rng(seed), pick = a => a[Math.floor(R() * a.length)], chance = p => R() < p;
  let time = START, serial = 0;
  const realNow = Date.now;
  const tick = (ms = 1000) => (time += ms);
  const tok = p => p + (++serial).toString(36);
  const server = memoryServer(() => time), bad = [], stat = { rounds: 0, sent: 0, twice: 0, lost: 0, acts: 0, renewed: 0, cut: 0, corrected: 0 };
  let net = 0, busy = false;                              // net: how often the network fails
  const say = (...a) => { if (trace) trace(...a); };

  // ---- what the teacher made, and what may be gone: a token of a survey may go only with a version that had it
  const made = new Map(), gone = new Set();
  const newTok = (what, sid = "") => { const x = tok("t"); made.set(x, { what, sid }); return x; };
  const ends = new Map(), over = sid => !(ends.get(sid) > time);        // until when a handout is open
  const tokensIn = s => String(s).match(/⟨t[0-9a-z]+⟩/g)?.map(x => x.slice(1, -1)) || [];
  const wrap = x => `⟨${x}⟩`;
  const drop = s => { for (const x of tokensIn(typeof s === "string" ? s : JSON.stringify(s))) gone.add(x); };
  const formWith = (title, toks) => cleanForm({ title, items: toks.map((x, i) => ({ id: "q" + (i + 1), type: "short", title: wrap(x) })) });
  const SAME = cleanForm({ title: "テンプレートのまま", items: [{ id: "q1", type: "short", title: "感想" }] });
  const more = (form, x) => cleanForm({ ...form, items: [...form.items, { id: "q" + (form.items.length + 1), type: "short", title: wrap(x) }] });

  const devs = Array.from({ length: devices || 2 + Math.floor(R() * 3) }, (_, i) => {
    // ahead: some devices have a wrong clock, by days or weeks
    const d = { name: "D" + i, st: memoryStorage(), linked: false, ahead: chance(0.12) ? Math.round((R() - 0.5) * 120 * DAY) : 0 };
    d.sync = teacherSync({
      storage: () => globalThis.localStorage, clock: () => ++time + d.ahead,
      server: {
        box: async (a, q) => {
          if (busy === false && between) { const f = between; between = null; busy = true; await f(); busy = false; use(d); }
          return wire(() => server.box(a, q));
        },
        rekey: (...a) => wire(() => server.rekey(...a)),
      },
      words: () => ({ device: d.name, version: s => `${String(s).replace(/（D\d の版）$/, "").slice(0, 60)}（${d.name} の版）` }),
      after: x => { stat.twice += x.twice.length; for (const [a, b] of Object.entries(x.moved)) say("   moved", a, b); },
    });
    return d;
  });
  let between = null, code = "", at = devs[0];           // at: the device in use
  let shut = null;                                        // { n, there, now }: the tab is closed at its n-th request from now, before or after that has got there
  async function wire(fn) {
    if (chance(net)) throw err("network");
    const end = shut && !shut.n-- ? shut : null;
    if (end && !end.there) return end.now();
    const r = fn();
    if (end) return end.now();
    if (chance(net)) throw err("timeout");
    return r;
  }
  const early = new Set(), seen = new Set();             // handed out on a device whose clock is ahead (its list drops them too early); known to the server
  if (trace) Object.assign(globalThis, { __devs: devs, __server: server });
  const use = d => { globalThis.localStorage = d.st; at = d; return d; };
  const slotOf = () => JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
  const readAll = () => ({ ws: readWs(), lib: readLibrary().lib, sessions: mySessions(), kept: readKept(), draft: slotOf() });
  const must = (r, what) => { if (!r || r.ok === false) say("   (refused:", what + ")"); return r; };

  // ---- what a teacher does, one thing at a time
  const spot = d => { const s = pick([...d.lib.subjects.filter(x => x.id !== "none"), null]); if (!s) return { subject: "", topic: "" }; const w = pick([...topicsOf(d.ws, s.id), null]); return { subject: s.id, topic: w ? w.id : "" }; };
  const newSid = exp => {
    const sid = Array.from({ length: 7 }, () => SIDS[Math.floor(R() * 31)]).join("");
    server.keys.set(sid, tok("KEYKEYKEYKEYKEY"));
    ends.set(sid, time + pick([2, 30, 90]) * DAY);
    if (at.ahead > 0) early.add(sid);
    rememberSession({ sid, key: server.keys.get(sid), exp, title: exp === "survey" ? "" : "クラス", expires_at: ends.get(sid), created_at: Date.now() });
    return sid;
  };
  const cut = f => { drop(f); };
  const refused = s => server.keys.has(s.sid) && server.keys.get(s.sid) !== s.key;        // it has got another key elsewhere
  const acts = {
    subject() { const r = change(({ lib }) => addSubject(lib, pick(["音響学", "音響学２", "聴覚心理学", "言語聴覚", "Acoustics", "ACOUSTICS"]) + pick(["", "", " B"]))); return r.ok; },
    renameSubject() { const { lib } = readLibrary(), s = pick(lib.subjects); return !!s && change(x => renameSubject(x.lib, s.id, pick(["音響学", "聴覚心理学", "科目 1", "音響学２"]))).ok; },
    dropSubject() { const { lib } = readLibrary(), s = pick(lib.subjects.filter(x => x.id !== "none")); return !!s && change(x => removeSubjectOf(x, s.id)).ok; },
    week() { const { lib } = readLibrary(), s = pick(lib.subjects.filter(x => x.id !== "none")); return !!s && change(({ ws }) => (chance(0.2) ? fillTopics(ws, s.id, 1 + Math.floor(R() * 5), words.week) : !!addTopic(ws, s.id, pick(["第1回", "第2回", "第3回", "第2回 音の大きさ", "第２回　音の高さ", "期末試験", "Week 4"])))).ok; },
    renameWeek() { const w = pick(readWs().topics); return !!w && change(({ ws }) => renameTopic(ws, w.id, pick(["第1回", "第5回", "第5回 マスキング", "まとめ"]))).ok; },
    moveWeek() { const w = pick(readWs().topics); return !!w && change(({ ws }) => moveTopic(ws, w.id, pick([-1, 1]))).ok; },
    removeWeek() { const w = pick(readWs().topics); return !!w && change(({ ws }) => removeTopic(ws, w.id)).ok; },
    order() { const ws = readWs(); ws.order = ws.order === "old" ? "new" : "old"; return writeWs(ws); },
    save() { return change(d => keepSurvey(d, { form: formWith(pick(["ふりかえり", "第2回 ふりかえり", "予習", ""]), [newTok("survey")]), place: spot(d) })).ok; },
    sameSurvey() { return change(d => keepSurvey(d, { form: SAME, place: spot(d) })).ok; },
    edit() { const { lib } = readLibrary(), slot = slotOf(), e = pick(lib.surveys); if (!e || (slot && slot.savedId === e.id)) return false; const x = newTok("survey"); return change(d => keepSurvey(d, { id: e.id, form: more(e.form, x) })).ok; },
    title() { const { lib } = readLibrary(), e = pick(lib.surveys); return !!e && change(d => renameSurvey(d.lib, e.id, pick(["小テスト", "感想", "名前"]))).ok; },
    place() { const d = readAll(), r = pick(rowsOf(d)); return !!r && change(x => placeRow(x, r, spot(x))).ok; },
    copy() { const d = readAll(), r = pick(rowsOf(d)); return !!r && change(x => copyRow(x, r, "コピー", { draft: d.draft })).ok; },
    remove() {
      const d = readAll(), r = pick(rowsOf(d).filter(x => x.state !== "live"));
      if (!r) return false;
      for (const k of r.keys) { const id = k.slice(2); if (k[0] === "f") { const e = d.lib.surveys.find(x => x.id === id); cut(e.form); if (d.draft && d.draft.savedId === id) cut(d.draft.form); } if (k[0] === "s") cut(d.kept.find(x => x.sid === id)); if (k[0] === "p") cut(d.ws.plans.find(p => p.id === id)); if (k[0] === "d") cut(d.draft.form); }
      return change(x => removeRow(x, r)).ok;
    },
    // the editor: something new, a saved one opened, typing, 保存
    begin() { const s = slotOf(); if (s && !s.savedId) { cut(s.form); } else if (s) leaveSlot(s); const form = formWith(pick(["書きかけ", ""]), [newTok("survey")]); localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form, savedId: "", base: "", out: null, bulk: "", created: Date.now(), at: Date.now(), place: chance(0.5) ? spot(readAll()) : null, prov: [] })); return true; },
    open() { const s = slotOf(); if (s && !s.savedId) { const r = change(d => fileSlot(d, s) || false); if (!r.ok) return false; } else if (s) leaveSlot(s); const e = pick(readLibrary().lib.surveys); if (!e) return false; localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: e.form, savedId: e.id, base: JSON.stringify(e.form), out: null, bulk: "", created: Date.now(), at: Date.now(), place: null, prov: [] })); return true; },
    type() { const s = slotOf(); if (!s) return false; localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...s, form: more(s.form, newTok("survey")), at: Date.now() })); return true; },
    keep() { const s = slotOf(); if (!s) return false; const r = change(d => keepSurvey(d, { id: s.savedId, form: s.form, place: s.place })); if (!r.ok) return false; localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...s, savedId: r.value.entry.id, base: JSON.stringify(s.form) })); return true; },
    // handing out
    handout() { const { lib } = readLibrary(), e = pick(lib.surveys); if (!e || !e.form.items.length) return false; const sid = newSid("survey"); server.forms.set(sid, e.form); keepHandout({ sid, exp: "survey", title: "", lang: "ja", days: 30, at: Date.now(), form: e.form }); return change(d => { handedOut(d, sid, { from: "f:" + e.id }); }).ok; },
    exp() { const sid = newSid("srm"); keepHandout({ sid, exp: "srm", title: "", lang: "ja", days: 30, at: Date.now() }); return change(d => { handedOut(d, sid, { place: spot(d) }); }).ok; },
    pack() {
      const { ws, lib } = readAll(), p = pick(ws.plans.filter(x => x.kind === "pack" && (x.set.steps || []).length));
      if (!p) return false;
      const steps = p.set.steps.map(s => { const sid = newSid(s.exp); return { sid, exp: s.exp, title: s.title, ...(s.exp === "survey" ? { form: (lib.surveys.find(e => e.id === s.fid) || {}).form || s.form } : {}) }; });
      if (steps.some(s => s.exp === "survey" && !s.form)) return false;
      for (const s of steps) if (s.form) server.forms.set(s.sid, s.form);
      cut(p);                                             // the plan has done its work: what it holds goes on in the pack
      const sid = newSid("pack");
      for (const s of steps) updateSession(s.sid, { pack: sid });
      keepHandout({ sid, exp: "pack", title: p.title, lang: "ja", days: 30, at: Date.now(), pack: { steps, riape: { mode: "none", includeSurvey: "summary" } } });
      return change(d => { handedOut(d, sid, { from: "p:" + p.id }); }).ok;
    },
    fix() { const s = pick(mySessions().filter(x => x.exp === "survey")); if (!s || refused(s)) return false; updateSession(s.sid, { title: pick(["直した題", "別の題"]) }); return true; },
    // its words are corrected (変更を反映する); on a device that does not know yet what another one has corrected, the words of both go to the students
    correct() {
      const s = pick(mySessions().filter(x => server.forms.has(x.sid))), was = s && keptForm(s.sid), text = JSON.stringify;
      if (!was || refused(s) || over(s.sid)) return false;
      const e = readLibrary().lib.surveys.find(x => text(x.form) === text(was)), slot = slotOf(), there = server.forms.get(s.sid);
      if (e && slot && slot.savedId === e.id) return false;
      const x = newTok("survey"), i = Math.floor(R() * was.items.length), mine = cleanForm({ ...was, items: was.items.map((it, n) => (n === i ? { ...it, title: it.title + wrap(x) } : it)) });
      const form = cleanForm(join(was, mine, there)), has = new Set(tokensIn(text(form)));
      for (const y of [...tokensIn(text(there)), ...tokensIn(text(mine))]) if (!has.has(y)) gone.add(y);           // the same text was corrected on both
      server.forms.set(s.sid, form);
      fixKept(s.sid, form, localStorage, ++time);
      if (e) change(d => keepSurvey(d, { id: e.id, form }));
      stat.corrected++;
      return true;
    },
    // the results page brings the words as they are now
    look() { const s = pick(mySessions().filter(x => server.forms.has(x.sid))); if (!s || refused(s) || over(s.sid)) return false; keepHandout({ sid: s.sid, exp: "survey", title: "", lang: "ja", days: 30, at: s.created_at, form: server.forms.get(s.sid), seen: ++time }); return true; },
    close() { const s = pick(mySessions()); if (!s || refused(s)) return false; if (chance(0.5)) ends.set(s.sid, ends.get(s.sid) + DAY); updateSession(s.sid, { closed: 1, expires_at: ends.get(s.sid) }); return true; },
    answers() { const s = pick(mySessions()); if (!s) return false; updateSession(s.sid, { n: (s.n || 0) + 1 }); return true; },
    endHandout() { const s = pick(mySessions()); if (!s || refused(s)) return false; for (const x of [localStorage.getItem(PANEL_KEY + s.sid), localStorage.getItem(NOTE_KEY + s.sid)]) if (x) drop(x); server.keys.delete(s.sid); forgetSession(s.sid); localStorage.removeItem(PANEL_KEY + s.sid); localStorage.removeItem(NOTE_KEY + s.sid); return true; },
    // plans
    plan() { return change(d => { const e = pick([...d.lib.surveys, null]), x = newTok("plan"); return !!putPlan(d.ws, { kind: "pack", exp: "pack", title: "パック", place: spot(d), set: { lang: "ja", days: 30, note: wrap(x), steps: [{ src: "exp", exp: "srm", title: "" }, ...(e ? [{ src: "survey", exp: "survey", title: "", fid: e.id, form: e.form }] : [])] } }); }).ok; },
    replan() { const p = pick(readWs().plans); return !!p && change(d => !!putPlan(d.ws, { id: p.id, title: p.title, set: { ...p.set, note: p.set.note + wrap(newTok("plan")) } })).ok; },
    // template sets
    set() { const sets = readSets(); sets.unshift(makeSet(pick(["リアペ", "リアペ", "国試", ""]), [{ name: "1", form: formWith("一", [newTok("template")]) }], new Set(sets.map(s => s.id)))); return writeSets(sets); },
    template() { const sets = readSets(), s = pick(sets); return !!s && addTemplates(s, [{ name: "追加", form: formWith("二", [newTok("template")]) }]) > 0 && writeSets(sets); },
    renameSet() { const sets = readSets(), s = pick(sets); if (!s) return false; s.name = pick(["リアペ", "改名"]); s.updated_at = Date.now(); return writeSets(sets); },
    dropTemplate() { const sets = readSets(), s = pick(sets.filter(x => x.templates.length)); if (!s) return false; const x = pick(s.templates); cut(x.form); s.templates = s.templates.filter(y => y !== x); return writeSets(sets); },
    dropSet() { const sets = readSets(), s = pick(sets); if (!s) return false; cut(s); return writeSets(sets.filter(x => x !== s)); },
    // the results page of a survey
    results() {
      const s = pick(mySessions().filter(x => x.exp === "survey"));
      if (!s) return false;
      const key = PANEL_KEY + s.sid, st = JSON.parse(localStorage.getItem(key) || "null") || { v: 1, q: {} }, x = R();
      const free = (list, p) => { for (let i = 1; ; i++) if (!list.some(y => y.id === p + i)) return p + i; };
      if (x < 0.3) { const q = (st.q.q1 ||= { view: "cats", cats: [] }), id = "c" + newId(); q.cats.push({ id, name: wrap(newTok("category", s.sid)), kw: "" }); if (chance(0.5)) (q.man ||= {})["device-" + tok("x")] = [id, "geheim-" + tok("x")]; } else if (x < 0.4 && st.q.q1 && st.q.q1.cats.length) { const c = pick(st.q.q1.cats); c.name += wrap(newTok("category", s.sid)); } else if (x < 0.5 && st.q.q1 && st.q.q1.cats.length) { const c = pick(st.q.q1.cats); cut(c.name); st.q.q1.cats = st.q.q1.cats.filter(y => y !== c); } else if (x < 0.7) { (st.an ||= []).push({ id: free(st.an, "a"), title: wrap(newTok("analysis", s.sid)), conds: [], note: "" }); } else if (x < 0.8 && st.an && st.an.length) { const a = pick(st.an); if (chance(0.5)) a.title += wrap(newTok("analysis", s.sid)); else { cut(a); st.an = st.an.filter(y => y !== a); } } else if (x < 0.9) { (st.figs ||= []).push({ id: free(st.figs, "g"), of: ["q1"], by: "", kind: "bar", names: { "q1=geheimwort": "x" }, hide: [], order: [], mark: [], where: [], title: wrap(newTok("figure", s.sid)), note: "" }); } else if (st.figs && st.figs.length) { const g = pick(st.figs); if (chance(0.6)) g.title += wrap(newTok("figure", s.sid)); else { cut(g); st.figs = st.figs.filter(y => y !== g); } } else return false;
      localStorage.setItem(key, JSON.stringify(st));
      if (st.an) keepAn(s.sid, st.an);
      return true;
    },
    note() { const s = pick(mySessions()); if (!s) return false; const was = (JSON.parse(localStorage.getItem(NOTE_KEY + s.sid) || "null") || { note: "" }).note, x = chance(0.8) ? was + wrap(newTok("note", s.sid)) : ""; if (!x) cut(was); localStorage.setItem(NOTE_KEY + s.sid, JSON.stringify({ note: x })); return true; },
    // copies
    file() { const k = readKept(); if (!k.length) return false; return addKept(readKeptFile(keptFile(k)).items) >= 0; },
    // time, and a browser that forgets
    wait() { tick(pick([0.1, 1, 5]) * DAY); return true; },
  };
  function leaveSlot(s) { if (JSON.stringify(s.form) !== s.base) { const r = change(d => keepSurvey(d, { id: s.savedId, form: s.form })); if (!r.ok) cut(s.form); } }
  /** The browser loses everything (then the teacher types the code in again), or, which should not happen, one store. What
   *  was not sent yet is gone. */
  async function forget(d) {
    const all = chance(0.5), keys = Array.from({ length: d.st.length }, (_, i) => d.st.key(i)).filter(k => (all ? true : !k.startsWith("pc.teacher.")));
    const lose = all ? keys : keys.length ? [pick(keys)] : [];
    stat.lost++;
    const sids = mySessions().map(s => s.sid), own = codeIn(d), sentAll = d.dirty === false && !!own && own.code === code && !own.old;     // (to a place that is there, and known to be)
    // (Without what the editor holds, its survey is as it was saved last: as if the changes had been thrown away)
    for (const k of lose) { if (!sentAll || k === DRAFT_KEY) { drop(d.st.getItem(k)); lostKeys(d); } d.st.removeItem(k); }
    if (all) {
      // Lost with it: a new code that the teacher has not seen (then they get another one), or whose place was not made (then the one before goes on)
      if (d.linked && (d.fresh || d.was)) { const there = server.places.has((await placeOf(own.code)).id); if (d.fresh && there) { code = ""; for (const x of sids) shutOut.add(x); } if (!d.fresh && !there) code = d.was; }
      Object.assign(d, { linked: false, fresh: false, was: "" });
    }
    say(d.name, "forgets", all ? "everything" : lose.join());
    return !all;
  }
  const lostSids = new Set(), lostCopies = new Set(), shutOut = new Set();                       // shutOut: their new keys were with a code that nobody has seen
  function lostKeys() { for (const s of mySessions()) lostSids.add(s.sid); for (const e of readKept()) for (const x of [e, ...(e.pack ? e.pack.steps : [])]) lostCopies.add(x.sid); }

  async function link(d) {
    use(d);
    const typed = code;
    try {
      let sent = true;
      if (!code) code = await d.sync.issue(); else sent = await d.sync.link(code);
      d.linked = true;
      d.dirty = !sent;
    } catch (e) { if (!["network", "timeout"].includes(e.code) && !(e.code === "no_box" && devs.some(x => x.was && !x.fresh)) && !(e.code === "gone" && (typed !== code || devs.some(x => x.fresh)))) bad.push(`${d.name} link: ${e.code || e.stack} ${(e.keys || []).slice(0, 5)}`); }
  }
  const codeIn = d => JSON.parse(d.st.getItem("pc.teacher.code") || "null");
  /** The code is made anew. The tab may be closed in the middle of it (fresh: the teacher has not seen the new code then); the next
   *  page on that device goes on with the code it finds. was: the code before, as long as the new place may not be there. */
  async function renew(d) {
    use(d);
    if (!d.linked) return;
    const was = codeIn(d).code;
    stat.renewed++;
    let closed = false;
    const end = new Promise(r => { if (chance(0.5)) shut = { n: Math.floor(R() * 8), there: chance(0.5), now: () => { closed = true; r(); return new Promise(() => {}); } }; });
    try { await Promise.race([d.sync.renew(), end]); if (!closed) { d.dirty = false; use(d); for (const s of mySessions()) seen.add(s.sid); } } catch (e) {
      if (!["network", "timeout", "gone"].includes(e.code)) bad.push(`${d.name} renew: ${e.code || e.stack}`);
    }
    shut = null;
    use(d);
    const own = codeIn(d);
    if (!own) { Object.assign(d, { linked: false, fresh: false, was: "" }); return; }               // (somebody else had made it anew)
    if (closed) { stat.cut++; d.dirty = true; }
    if (own.code === was) return;
    Object.assign(d, { fresh: closed, was: own.old ? d.was || was : "" });
    if (!closed) { code = own.code; if (own.old) d.dirty = true; }
  }
  async function sync(d, read = true) {
    if (!d.linked) return link(d);
    use(d);
    stat.rounds++;
    try {
      await d.sync.round({ read });
      if (d.fresh) code = codeIn(d).code;                                                         // the page shows it
      Object.assign(d, { dirty: false, fresh: false, was: "" });
      use(d);
      for (const s of mySessions()) seen.add(s.sid);
      if (d.sync.due()) { await d.sync.catchUp(); await d.sync.round({ read: false }); }          // (as js/sync-runner.js does)
    } catch (e) {
      if (e.code === "gone" && e.why === "renewed") Object.assign(d, { linked: false, fresh: false, was: "" });     // its list stays, and it takes the new code next
      else if (!["network", "timeout"].includes(e.code)) bad.push(`${d.name} round: ${e.code || e.stack} ${(e.keys || []).slice(0, 5)}`);
    }
    use(d);
  }

  // The same number gives the same history: the clock, and the ids, too
  Date.now = () => ++time + at.ahead;
  const luck = rng(seed + 1);
  crypto.getRandomValues = a => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(luck() * 256); return a; };
  const wasStorage = globalThis.localStorage;
  try {
    const names = [...Object.keys(acts), ...often.flatMap(x => Array(8).fill(x))], n = steps || 20 + Math.floor(R() * 70);
    for (let i = 0; i < n && !bad.length; i++) {
      const d = use(pick(devs));
      tick(1000 + Math.floor(R() * 60_000));
      const x = R();
      if (x < 0.68) { const a = pick(names); const did = acts[a](); if (did) { stat.acts++; d.dirty = true; } say(i, d.name, a, did ? "" : "-"); } else if (x < 0.70) { if (await forget(d)) await sync(d); }
      else if (x < 0.715) { net = chance(0.3) ? 0.25 : 0; say(i, d.name, "renew"); await renew(d); net = 0; }
      else if (x < 0.76) { net = 0.35; say(i, d.name, "sync, bad network"); await sync(d, chance(0.5)); net = 0; } else if (x < 0.82) {
        // somebody else changes things and syncs while this round is under way
        const e = pick(devs);
        say(i, d.name, "sync, meanwhile", e.name);
        if (e !== d) between = async () => { use(e); for (let k = 0; k < 2; k++) { const a = pick(names); if (acts[a]()) e.dirty = true; say("   ", e.name, a); } if (e.linked) await sync(e); };
        await sync(d);
        between = null;
      } else { say(i, d.name, "sync"); await sync(d, chance(0.5)); }
    }
    // in the end every clock is right, everybody is online, and everything has gone round
    for (const d of devs) if (chance(0.5)) d.ahead = 0; else { tick(); await sync(d, false); d.ahead = 0; }
    for (let k = 0; k < 3 && !bad.length; k++) for (const d of devs) { tick(); await sync(d); }
    const sent = server.sent;
    for (const d of devs) if (!bad.length) { tick(); await sync(d); }
    if (server.sent !== sent) bad.push("still sending when nothing changes");
    stat.sent = server.sent;
    if (!bad.length) check();
  } finally { Date.now = realNow; delete crypto.getRandomValues; globalThis.localStorage = wasStorage; }

  function check() {
    const views = devs.map(d => { use(d); const items = tidy(collect(d.st, { now: time }).items); return { d, items, hashes: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, hashOf(k, v)])) }; });
    const [a, ...rest] = views;
    for (const b of rest) {
      const diff = Object.keys({ ...a.hashes, ...b.hashes }).filter(k => a.hashes[k] !== b.hashes[k]);
      if (diff.length) bad.push(`${b.d.name} differs from ${a.d.name}: ${diff.slice(0, 6).join(" ")}`);
    }
    // what the pages show is the same, too
    const shown = views.map(({ d }) => { use(d); const all = readAll(), rows = rowsOf(all); return JSON.stringify(arrange({ ...all, rows }).map(g => [g.subject && [g.subject.id, g.subject.name], g.topics.map(t => [t.topic && [t.topic.id, t.topic.name], t.rows.map(r => [r.key, r.title, r.cls, r.state, r.kind, r.pack])])])); });
    for (let i = 1; i < shown.length; i++) if (shown[i] !== shown[0]) { const j = [...shown[0]].findIndex((c, n) => c !== shown[i][n]); bad.push(`the page of ${devs[i].name} shows something else than that of ${devs[0].name}: …${shown[0].slice(Math.max(0, j - 90), j + 90)} | …${shown[i].slice(Math.max(0, j - 90), j + 90)}`); }
    // nothing lost
    const text = JSON.stringify(a.items), alive = new Set(tokensIn(text));
    for (const [x, { what, sid }] of made) if (!alive.has(x) && !gone.has(x) && !(sid && (over(sid) || !server.keys.has(sid) || lostSids.has(sid) || (early.has(sid) && !seen.has(sid))))) bad.push(`lost: ${what} ${x}${sid && " of " + sid}`);
    if (/geheim/.test(text)) bad.push("words of students in what is shared");
    // the copy of a handout has the words that students have
    for (const [sid, form] of server.forms) { const k = !lostCopies.has(sid) && use(devs[0]) && keptForm(sid); if (k && JSON.stringify(k) !== JSON.stringify(form)) bad.push(`the copy of ${sid} has other words than the students`); }
    for (const [sid, key] of server.keys) { if (shutOut.has(sid)) continue; const s = use(devs[0]) && findSession(sid); if (s ? s.key !== key || s.next : !over(sid) && !lostSids.has(sid) && (seen.has(sid) || !early.has(sid))) bad.push(`handout ${sid}: ${s ? "another key" : "not in the list"}`); }
    for (const [k, v] of Object.entries(a.items)) if (k.startsWith("p:") && v.topic && !(("w:" + v.topic) in a.items)) bad.push(`${k} is in a week that is not there`);
  }
  return { bad, stat, devs, server };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("sync-histories.mjs")) {
  const N = Number(process.env.HISTORIES || 500), SEED = Number(process.env.SEED || 1), often = (process.env.OFTEN || "").split(",").filter(Boolean), t0 = performance.now();
  const sum = {};
  let failed = 0;
  for (let i = 0; i < N; i++) {
    const s = SEED * 1_000_003 + i, r = await history(s, { often });
    for (const [k, v] of Object.entries(r.stat)) sum[k] = (sum[k] || 0) + v;
    if (r.bad.length && failed++ < 12) console.log("seed", s, r.bad.slice(0, 3).join("; "));
  }
  console.log(JSON.stringify({ histories: N, failed, ...sum, seconds: Math.round((performance.now() - t0) / 100) / 10 }));
}

// Tests for the sync of a teacher's browsers (js/sync.js, 教員コード): random histories on several devices, and the real server
// (server/src/box.js on SQLite) through the same request code as on the pages (js/api.js), with the real encryption.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1 } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import { newCode, placeOf, showCode } from "../../js/teacher-code.js";
import { LIST_KEY, TWICE_KEY, mySessions } from "../../js/sessions.js";
import { memoryStorage, readLibrary } from "../../survey/saved.js";
import { DRAFT_KEY, change, keepSurvey, removeRow, rowsOf, readWs } from "../../js/workspace.js";
import { findKept, keepAn, keepFigs, readKept } from "../../js/kept.js";
import { SETS_KEY, readSets } from "../../survey/sets.js";
import { NOTE_KEY, collect } from "../../js/sync-store.js";
import { baseOf, tidy } from "../../js/sync-merge.js";
import { BASE_KEY, CODE_KEY, PART_V, teacherSync } from "../../js/sync.js";
import { DAY, NOW, SECRET, surveyForm, teacherBrowser } from "./fixtures/teacher-browser.mjs";
import { history } from "./sync-histories.mjs";

globalThis.location = { hostname: "127.0.0.1", href: "http://127.0.0.1/" };
const { api } = await import("../../js/api.js");

// ---------------------------------------------------------------- random histories

test("random histories on two to four devices: they end up with the same, and nothing is lost", async () => {
  const sum = {};
  for (let i = 0; i < 200; i++) {
    const seed = 26_1226_000 + i, { bad, stat } = await history(seed, { often: i < 160 ? [] : ["handout", "correct", "look"] });
    assert.deepEqual(bad, [], `seed ${seed}: node server/test/sync-histories.mjs has the tools to look into it`);
    for (const [k, v] of Object.entries(stat)) sum[k] = (sum[k] || 0) + v;
  }
  for (const k of ["rounds", "sent", "twice", "lost", "acts", "renewed", "cut", "corrected"]) assert.ok(sum[k] > 0, k);
});

// ---------------------------------------------------------------- the real server

const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
let env, seen = [], time = NOW, wire = null;             // seen: every request; wire(path, go): what the connection does with it
const realNow = Date.now, dbs = [];
beforeEach(async () => {
  const DB = await openD1(":memory:");
  await DB.exec(SCHEMA);
  dbs.push(DB);
  env = { DB, ALLOW_LOCALHOST: "1" };
  seen = []; wire = null; time = NOW;
  Date.now = () => ++time;
});
after(async () => { Date.now = realNow; for (const db of dbs) await db.close(); });
globalThis.fetch = async (path, { method, headers, body }) => {
  seen.push({ path, body });
  const go = () => worker.fetch(new Request("https://api.example.test" + path, { method, headers, body }), env);
  return wire ? wire(path, go) : go();
};

const all = st => Object.fromEntries(Array.from({ length: st.length }, (_, i) => st.key(i)).sort().map(k => [k, st.getItem(k)]));
const own = st => Object.fromEntries(Object.entries(all(st)).filter(([k]) => !k.startsWith("pc.teacher.")));
const boxOf = st => ({ get: (k, d) => JSON.parse(st.getItem(k) || "null") ?? d, set: (k, v) => st.setItem(k, JSON.stringify(v)) });
const items = st => baseOf({ items: tidy(collect(st, { now: time }).items), gone: {} }).items;
const row = (st, title) => { const lib = readLibrary(st).lib, d = { ws: readWs(st), lib, sessions: mySessions(boxOf(st), time), kept: readKept(st) }; return rowsOf(d).find(r => r.title === title); };
/** A browser of the teacher. */
function device(name, st = memoryStorage(), more = {}) {
  const d = { name, st, done: [] };
  d.sync = teacherSync({ storage: () => st, server: { box: api.box, rekey: api.rekey }, words: () => ({ device: name, version: s => `${s}（${name} の版）` }), after: x => d.done.push(x), ...more });
  return d;
}
const code = async p => { try { await p; } catch (e) { return e.code; } return "no error"; };
const say = (st, sid, note) => st.setItem(NOTE_KEY + sid, JSON.stringify({ note }));
const noteOf = (st, sid) => JSON.parse(st.getItem(NOTE_KEY + sid) || "null")?.note;
const save = (st, title, n = 1) => change(d => keepSurvey(d, { form: surveyForm(title, n) }), st).value.entry.id;
const refuse = (e, status = 500) => new Response(JSON.stringify({ ok: false, error: e }), { status });

test("a code on one computer, the same list on the phone, changes in both directions, and nothing sent when nothing changes", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  const c = await mac.sync.issue();
  assert.deepEqual(seen.map(x => x.path), ["/v1/box/create"], "a new code: nothing to ask for first");
  assert.equal(JSON.parse(mac.st.getItem(CODE_KEY)).code, c);
  // How much there is, before the phone takes part: nothing is stored on it by asking
  const there = await phone.sync.look(c);
  assert.deepEqual([Object.keys(there.items).filter(k => k[0] === "s").length, all(phone.st)], [4, {}]);
  assert.equal(await phone.sync.link(c), true);
  assert.deepEqual(items(phone.st), items(mac.st));
  assert.ok(phone.done[0].keys.includes(LIST_KEY), "the page is told what changed");

  save(phone.st, "iPhone で作成");
  say(mac.st, "sv22222", "Mac で書いた説明");
  await phone.sync.round();
  await mac.sync.round();
  await phone.sync.round();
  assert.ok(row(mac.st, "iPhone で作成"));
  assert.equal(noteOf(phone.st, "sv22222"), "Mac で書いた説明");
  change(d => removeRow(d, row(mac.st, "第11回 ふりかえり"), mac.st), mac.st);
  await mac.sync.round({ read: false });
  await phone.sync.round();
  assert.equal(row(phone.st, "第11回 ふりかえり"), undefined);
  assert.deepEqual(items(phone.st), items(mac.st));

  // Nothing new: one question to the server, or none at all
  const n = seen.length, was = [all(mac.st), all(phone.st)], told = phone.done.length;
  await mac.sync.round({ read: false });
  assert.equal(seen.length, n);
  time += 60_000;
  await phone.sync.round();
  assert.equal(phone.done.length, told, "the page is not told of nothing");
  assert.ok(phone.sync.base().at > time - 1000, "when all was the same: just now");
  assert.deepEqual([seen.length, seen.at(-1).path], [n + 1, "/v1/box/read"]);
  assert.deepEqual([own(mac.st), own(phone.st)], was.map(x => Object.fromEntries(Object.entries(x).filter(([k]) => !k.startsWith("pc.teacher.")))));
  // Only the part that changed goes over the network
  say(mac.st, "sv22222", "もう一度");
  await mac.sync.round({ read: false });
  assert.deepEqual(Object.keys(JSON.parse(seen.at(-1).body).parts), ["lists"]);
});

test("what the server gets: neither the code, nor the key of the encryption, nor a word that can be read, nor anything of the students", async () => {
  // (names long enough not to turn up by chance in what is encrypted: three letters do so in one run of 35)
  const mac = device("MacBook", teacherBrowser().st), phone = device("iPhone", teacherBrowser().st);
  const c = await mac.sync.issue();
  await phone.sync.look(c);
  await phone.sync.link(c);
  save(mac.st, "あとから");
  await mac.sync.round();
  await phone.sync.round();
  // The key of the encryption, made here once more by the same rule
  const utf8 = s => new TextEncoder().encode(s), base = await crypto.subtle.importKey("raw", utf8(c), "HKDF", false, ["deriveBits"]);
  const secret = Buffer.from(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: utf8("psychoacoustics-minilab/teacher-code/1"), info: utf8("content") }, base, 256));
  const p = await placeOf(c), sent = seen.map(x => x.path + "\n" + x.body).join("\n");
  assert.ok(seen.length >= 5);
  for (const no of [c, showCode(c), c.toUpperCase(), Buffer.from(c).toString("base64").replace(/=+$/, ""), Buffer.from(c).toString("hex"), secret.toString("base64").slice(0, 40), secret.toString("base64url").slice(0, 40), secret.toString("hex")]) assert.ok(!sent.includes(no));
  for (const no of [SECRET, "聴覚心理学", "ふりかえり", "KEY-OF-", "sv22222", "MacBook", "iPhone"]) assert.ok(!sent.includes(no), no);
  // Every request has these fields and no others; and what is in the parts holds nothing of the students
  let opened = 0;
  for (const { path, body } of seen) {
    const q = JSON.parse(body);
    assert.deepEqual(Object.keys(q).sort(), { "/v1/box/create": ["by", "id", "key", "parts"], "/v1/box/read": ["id", "key", "since"], "/v1/box/write": ["by", "id", "key", "parts", "seen"] }[path], path);
    assert.deepEqual([q.id, q.key], [p.id, p.key]);
    for (const [name, text] of Object.entries(q.parts || {})) {
      const v = await p.open(name, text), s = JSON.stringify(v);
      opened++;
      assert.deepEqual([Object.keys(v), v.v], [["v", "items", "gone"], PART_V]);
      for (const no of [SECRET, "device-1", "dev-1", c]) assert.ok(!s.includes(no), no);
    }
  }
  assert.ok(opened >= 5);
  // The replies, and what the browsers hold: the code is in its own place only
  for (const st of [mac.st, phone.st]) assert.deepEqual(Object.entries(all(st)).filter(([, v]) => v.includes(c)).map(([k]) => k), [CODE_KEY]);
});

test("analyses and figures of one copy, made on two devices, more than it has room for: both have the same, and all else goes on", async () => {
  for (const [n, size, an, figs] of [[12, 0, 24, 24], [20, 4000, 29, 29], [50, 0, 60, 90]]) {
    const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
    await phone.sync.link(await mac.sync.issue());
    for (const [d, who] of [[mac, "m"], [phone, "p"]]) {
      const some = Array.from({ length: n }, (_, i) => ({ id: who + i, title: `${who} ${i}`, of: ["q1"], text: "x".repeat(size) }));
      assert.ok(keepAn("sv22222", some, d.st) && keepFigs("sv22222", some, d.st));
    }
    for (const d of [phone, mac, phone, mac]) assert.equal(await d.sync.round(), true);
    assert.deepEqual(items(phone.st), items(mac.st));
    const e = findKept("sv22222", mac.st);
    assert.deepEqual([e.an.length, e.figs.length], [an, figs]);
    save(mac.st, "そのあとの変更");
    await mac.sync.round();
    await phone.sync.round();
    assert.ok(row(phone.st, "そのあとの変更"));
  }
});

test("a code that nobody has issued: nothing is linked, and the list here stays as it was", async () => {
  const phone = device("iPhone", teacherBrowser().st), was = all(phone.st), other = newCode();
  assert.equal(await phone.sync.look(other), null);
  assert.equal(await code(phone.sync.link(other)), "no_box");
  assert.deepEqual([phone.sync.mine(), phone.st.getItem(BASE_KEY)], [null, null]);
  assert.deepEqual([phone.st.getItem(LIST_KEY)], [was[LIST_KEY]]);
  assert.equal(await phone.sync.round(), false, "without a code there is nothing to do");
  assert.equal(seen.filter(x => x.path !== "/v1/box/read").length, 0, "nothing was sent");
});

test("the connection fails while a code is made: no code, unless the place is there already", async () => {
  const mac = device("Mac", teacherBrowser().st);
  wire = () => { throw new TypeError("Failed to fetch"); };
  assert.equal(await code(mac.sync.issue()), "network");
  assert.equal(mac.sync.mine(), null);
  // Only the reply is lost: it is asked once more, and it is there
  let first = true;
  wire = async (path, go) => { const r = await go(); if (path.endsWith("/create") && first) { first = false; throw new TypeError("Failed to fetch"); } return r; };
  const c = await mac.sync.issue();
  wire = null;
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM boxes").first()).n, 1, "one place, not two");
  assert.ok((await device("iPhone").sync.look(c)).items);
  assert.equal(mac.sync.base().sent, undefined);
});

test("a reply that got lost, and changes meanwhile: the next round finds out that the write had arrived", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  await phone.sync.link(await mac.sync.issue());
  save(mac.st, "一つめ");
  wire = async (path, go) => { const r = await go(); if (path.endsWith("/write")) throw new TypeError("Failed to fetch"); return r; };
  assert.equal(await code(mac.sync.round()), "network");
  wire = null;
  assert.ok(mac.sync.base().sent);
  // The phone has it, and deletes it; the computer must not bring it back
  await phone.sync.round();
  change(d => removeRow(d, row(phone.st, "一つめ"), phone.st), phone.st);
  await phone.sync.round();
  save(mac.st, "二つめ");
  await mac.sync.round();
  await phone.sync.round();
  assert.deepEqual([row(mac.st, "一つめ"), !!row(mac.st, "二つめ"), !!row(phone.st, "二つめ")], [undefined, true, true]);
  assert.deepEqual(items(phone.st), items(mac.st));
  // One's own write is no change by somebody else: writing on after a lost reply does not make a second version
  const id = readLibrary(mac.st).lib.surveys.find(e => e.title === "二つめ").id;
  change(d => keepSurvey(d, { id, form: surveyForm("二つめ", 2) }), mac.st);
  wire = async (path, go) => { const r = await go(); if (path.endsWith("/write")) throw new TypeError("Failed to fetch"); return r; };
  assert.equal(await code(mac.sync.round()), "network");
  wire = null;
  change(d => keepSurvey(d, { id, form: surveyForm("二つめ", 3) }), mac.st);
  await mac.sync.round({ read: false });
  assert.equal(readLibrary(mac.st).lib.surveys.filter(e => e.title.startsWith("二つめ")).length, 1);
});

test("two devices write at the same moment: the later one gets the other's changes with the refusal, and sends both", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  await phone.sync.link(await mac.sync.issue());
  save(mac.st, "Mac 側");
  save(phone.st, "iPhone 側");
  const from = seen.length;
  wire = async (path, go) => { if (path.endsWith("/write") && wire) { wire = null; await phone.sync.round({ read: false }); } return go(); };
  await mac.sync.round({ read: false });
  assert.deepEqual(seen.slice(from).map(x => x.path.split("/").at(-1)), ["write", "write", "write"], "no question of its own: the refusal said what is new");
  await phone.sync.round();
  for (const d of [mac, phone]) assert.ok(row(d.st, "Mac 側") && row(d.st, "iPhone 側"));
  // The same survey changed on both: two, with the name of the device
  const id = readLibrary(mac.st).lib.surveys.find(e => e.title === "Mac 側").id;
  for (const [d, n] of [[mac, 3], [phone, 4]]) change(x => keepSurvey(x, { id, form: surveyForm("Mac 側", n) }), d.st);
  await phone.sync.round();
  await mac.sync.round();
  await phone.sync.round();
  assert.deepEqual(readLibrary(phone.st).lib.surveys.map(e => e.title).filter(t => t.startsWith("Mac 側")).sort(), ["Mac 側", "Mac 側（Mac の版）"]);
  assert.deepEqual(mac.done.at(-1).twice.length, 1);
});

test("two windows of one browser: neither of them undoes what the other has just written", async () => {
  const { st } = teacherBrowser(), one = device("Mac", st), two = device("Mac", st);
  await one.sync.issue();
  save(st, "窓 1");
  wire = async (path, go) => { if (path.endsWith("/write") && wire) { wire = null; save(st, "窓 2"); await two.sync.round(); } return go(); };
  await one.sync.round();
  await two.sync.round();
  const phone = device("iPhone");
  await phone.sync.link(one.sync.mine().code);
  assert.ok(row(phone.st, "窓 1") && row(phone.st, "窓 2"));
  assert.deepEqual(items(phone.st), items(st));
});

test("the place is deleted from one device: every device keeps its list, and is told so", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  await phone.sync.link(await mac.sync.issue());
  const was = own(phone.st);
  await mac.sync.remove();
  assert.equal(mac.sync.mine(), null);
  let e = null;
  try { await phone.sync.round(); } catch (x) { e = x; }
  assert.deepEqual([e.code, e.why, phone.sync.mine(), phone.st.getItem(BASE_KEY)], ["gone", "deleted", null, null]);
  assert.deepEqual(own(phone.st), was);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS c FROM box_parts").first("c")), 0);
  // Deleting what is not there any more is no error
  const two = device("Mac", teacherBrowser().st);
  await two.sync.issue();
  await env.DB.exec("DELETE FROM box_parts; DELETE FROM boxes;");
  await two.sync.remove();
  assert.equal(two.sync.mine(), null);
});

test("this browser stops: its list stays, and the others go on", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  const c = await mac.sync.issue();
  await phone.sync.link(c);
  const was = own(phone.st);
  phone.sync.leave();
  assert.deepEqual([own(phone.st), phone.sync.mine()], [was, null]);
  // Stopped while a round is under way: the round does not write its base back
  await phone.sync.link(c);
  save(phone.st, "途中");
  wire = async (path, go) => { if (path.endsWith("/write")) phone.sync.leave(); return go(); };
  assert.equal(await phone.sync.round(), false);
  wire = null;
  assert.deepEqual([phone.st.getItem(CODE_KEY), phone.st.getItem(BASE_KEY)], [null, null]);
  await mac.sync.round();
  assert.ok(row(mac.st, "途中"), "it had been sent, though");
  // …or before anything is sent: then nothing is
  const pad = device("iPad", memoryStorage(), { after: () => { if (pad.stop) pad.sync.leave(); } });
  await pad.sync.link(c);
  save(mac.st, "Mac から");
  await mac.sync.round();
  save(pad.st, "iPad から");
  pad.stop = true;
  const n = seen.length;
  assert.equal(await pad.sync.round(), false);
  assert.deepEqual([seen.slice(n).map(x => x.path), pad.st.getItem(BASE_KEY)], [["/v1/box/read"], null]);
});

async function withHandouts(st) {
  const list = [];
  for (const title of ["金3", "月2"]) {
    const s = await api.create("magnitude", { title, lang: "ja" }, 30);
    await api.submit(s.sid, "device-0001", "8,12,16,20,14,10,8,22,15,11");
    list.push({ sid: s.sid, key: s.key, exp: "magnitude", title, created_at: time, expires_at: s.expires_at, n: 0 });
  }
  const was = JSON.parse(st.getItem(LIST_KEY) || "[]");
  for (const k of [LIST_KEY, TWICE_KEY]) st.setItem(k, JSON.stringify([...list, ...was]));
  return list;
}
const opens = async (sid, key) => code(api.results(sid, key, 0));
const keyOn = (st, sid) => mySessions(boxOf(st), time).find(s => s.sid === sid).key;

test("the code is made anew: the old one stops, the management keys are new, and the other device goes on with the new code", async () => {
  const mac = device("Mac", memoryStorage()), phone = device("iPhone"), list = await withHandouts(mac.st);
  const c = await mac.sync.issue();
  await phone.sync.link(c);
  save(phone.st, "まだ送っていない");
  await phone.sync.round();
  const next = await mac.sync.renew();
  assert.notEqual(next, c);
  assert.deepEqual([mac.sync.mine().code, mac.sync.due()], [next, false]);
  assert.deepEqual(mySessions(boxOf(mac.st), time).map(s => s.kv), [1, 1], "numbered, so that the newer key counts wherever the two meet");
  assert.ok(row(mac.st, "まだ送っていない"), "what the other device had sent is in the new place");
  for (const { sid, key } of list) assert.deepEqual([await opens(sid, key), await opens(sid, keyOn(mac.st, sid))], ["bad_key", "no error"], "the old management link stops, the new one shows the answers");
  // Whoever has the old code finds nothing with it
  assert.equal(await code(device("someone").sync.look(c)), "gone");
  let e = null;
  try { await phone.sync.round(); } catch (x) { e = x; }
  assert.deepEqual([e.code, e.why, phone.sync.mine()], ["gone", "renewed", null]);
  // The phone with the new code: its list has the old keys, and the newer ones count
  await phone.sync.link(next);
  for (const { sid } of list) assert.equal(keyOn(phone.st, sid), keyOn(mac.st, sid));
  await mac.sync.round();
  assert.deepEqual(items(phone.st), items(mac.st));
});

test("the code is made anew with a bad connection: nothing changes, or the rest is done later", async () => {
  const mac = device("Mac", memoryStorage()), list = await withHandouts(mac.st), c = await mac.sync.issue(), was = items(mac.st);
  // No connection at all
  wire = async () => { throw new TypeError("Failed to fetch"); };
  assert.equal(await code(mac.sync.renew()), "network");
  wire = null;
  assert.deepEqual([mac.sync.mine().code, items(mac.st)], [c, was]);
  await mac.sync.round();
  // It breaks when the new place is to be made, before or after the request got there: nobody knows. The new code stays, and
  // the next round finds out. Until then the old one works, or is gone already
  let last = c;
  for (const arrives of [false, true]) {
    wire = async (path, go) => { if (path.endsWith("/create")) { if (arrives) await go(); wire = async () => { throw new TypeError("Failed to fetch"); }; throw new TypeError("Failed to fetch"); } return go(); };
    const next = await mac.sync.renew();
    wire = null;
    assert.deepEqual([mac.sync.mine().code, !!mac.sync.mine().old, mac.sync.due()], [next, true, true]);
    assert.equal(await code(device("someone").sync.look(last)), arrives ? "gone" : "no error");
    await mac.sync.round(); await mac.sync.catchUp(); await mac.sync.round({ read: false });
    assert.deepEqual([mac.sync.mine().old, mac.sync.due(), await code(device("someone").sync.look(last))], [undefined, false, "gone"]);
    last = next;
  }
  assert.deepEqual(mySessions(boxOf(mac.st), time).map(s => s.kv), [2, 2]);
  for (const s of list) s.key = keyOn(mac.st, s.sid);
  // The new place is there, but the keys could not be changed
  wire = async (path, go) => { if (path.endsWith("/rekey")) throw new TypeError("Failed to fetch"); return go(); };
  const next = await mac.sync.renew();
  wire = null;
  assert.equal(mac.sync.mine().old, undefined);
  assert.ok(mac.sync.due());
  for (const { sid, key } of list) assert.deepEqual([keyOn(mac.st, sid), await opens(sid, key)], [key, "no error"], "the key of before counts until the server has the new one");
  // Later: the reply to one of the new keys gets lost, and it is asked again
  let lost = 0;
  wire = async (path, go) => { const r = await go(); if (path.endsWith("/rekey") && !lost++) throw new TypeError("Failed to fetch"); return r; };
  assert.equal(await code(mac.sync.catchUp()), "network");
  await mac.sync.catchUp();
  wire = null;
  assert.equal(mac.sync.due(), false);
  await mac.sync.round();
  for (const { sid, key } of list) assert.deepEqual([await opens(sid, key), await opens(sid, keyOn(mac.st, sid))], ["bad_key", "no error"]);
  assert.equal(await code(device("someone").sync.look(last)), "gone");
  // A device that takes part later gets the new keys
  const phone = device("iPhone");
  await phone.sync.link(next);
  assert.equal(await opens(list[1].sid, keyOn(phone.st, list[1].sid)), "no error");
});

test("the tab is closed while the code is made anew: the next page goes on where it stopped, and the old place goes last", async () => {
  const { st } = device("Mac", memoryStorage()), list = await withHandouts(st), first = device("Mac", st), c = await first.sync.issue();
  let stop = null;
  const closed = new Promise(r => { stop = r; });
  device("Mac", st, { server: { rekey: api.rekey, box: (action, q) => { if (action !== "create") return api.box(action, q); stop(); return new Promise(() => {}); } } }).sync.renew();
  await closed;
  const next = device("Mac", st), n = seen.length;
  assert.notEqual(next.sync.mine().code, c);
  await next.sync.catchUp();
  assert.equal(seen.length, n, "as long as the new place is not there, nothing of the old one is touched");
  assert.ok(await device("someone").sync.look(c));
  await next.sync.round();
  await next.sync.catchUp();
  await next.sync.round();
  assert.equal(await code(device("someone").sync.look(c)), "gone");
  for (const { sid, key } of list) assert.deepEqual([await opens(sid, key), await opens(sid, keyOn(st, sid))], ["bad_key", "no error"]);
});

test("the tab is closed once the new place is there: whichever device opens it next with the new code can go on, and does the rest", async () => {
  // reached: how many of the handouts have got their new keys on the server before; heard: has this browser heard of the last one?
  for (const [reached, heard] of [[0, true], [1, true], [1, false], [2, false]]) {
    const mac = device("Mac", memoryStorage()), list = await withHandouts(mac.st), c = await mac.sync.issue();
    let n = 0, stop = null, marked = "";
    const never = new Promise(() => {}), closed = new Promise(r => { stop = r; }), end = () => { stop(); return never; };
    device("Mac", mac.st, { server: { box: api.box, rekey: async (...a) => {
      if (n === reached) return end();
      const r = await api.rekey(...a);
      return ++n === reached && !heard ? end() : r;
    } } }).sync.renew(() => { marked = JSON.parse(mac.st.getItem("pc.teacher.code")).code; });
    await closed;
    const next = device("Mac", mac.st).sync.mine().code, what = `${reached} on the server, ${heard ? "all" : "one not"} heard of`;
    assert.notEqual(next, c);
    assert.equal(marked, next, "the page hears of the new code when it is stored: the teacher has to keep it");
    // The phone. It has only what is in the new place
    const phone = device("iPhone");
    await phone.sync.link(next);
    assert.equal(phone.sync.due(), true, what);
    await phone.sync.catchUp();
    await phone.sync.round({ read: false });
    assert.equal(phone.sync.due(), false);
    for (const { sid, key } of list) assert.deepEqual([await opens(sid, key), await opens(sid, keyOn(phone.st, sid))], ["bad_key", "no error"], what);
    // The first browser again: the same keys, and the old place goes
    const again = device("Mac", mac.st);
    await again.sync.round(); await again.sync.catchUp(); await again.sync.round({ read: false });
    await phone.sync.round();
    assert.equal(await code(device("someone").sync.look(c)), "gone");
    assert.deepEqual([items(phone.st), again.sync.due(), phone.sync.due()], [items(mac.st), false, false], what);
    for (const { sid } of list) assert.equal(await opens(sid, keyOn(mac.st, sid)), "no error", what);
    assert.deepEqual(mySessions(boxOf(mac.st), time).map(s => [s.kv, s.next]), [[1, undefined], [1, undefined]]);
  }
});

test("the code could not be made anew: the old one goes on, and no key that was never used stays in the list", async () => {
  const mac = device("Mac", memoryStorage()), list = await withHandouts(mac.st), c = await mac.sync.issue(), was = items(mac.st);
  let told = 0;
  env.BOX_PER_MIN = "1";
  assert.equal(await code(mac.sync.renew(() => { told++; })), "too_fast");
  delete env.BOX_PER_MIN;
  assert.deepEqual([mac.sync.mine().code, mac.sync.due(), items(mac.st), told], [c, false, was, 1]);
  await mac.sync.round();
  for (const { sid, key } of list) assert.equal(await opens(sid, key), "no error");
});

test("the code is made anew twice, the first time without finishing: neither of the old ones is left", async () => {
  const mac = device("Mac", memoryStorage()), list = await withHandouts(mac.st), one = await mac.sync.issue();
  wire = async (path, go) => { if (path.endsWith("/delete") || path.endsWith("/rekey")) throw new TypeError("Failed to fetch"); return go(); };
  const two = await mac.sync.renew();
  wire = null;
  await mac.sync.renew();
  for (const c of [one, two]) assert.equal(await code(device("someone").sync.look(c)), "gone");
  assert.equal(await opens(list[0].sid, keyOn(mac.st, list[0].sid)), "no error");
  assert.equal(mySessions(boxOf(mac.st), time)[0].kv, 2);
});

test("the server has lost everything, or was put back to an earlier day: the devices bring it back, and nothing is lost", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  await phone.sync.link(await mac.sync.issue());
  save(phone.st, "あとで");
  await phone.sync.round();
  await mac.sync.round();
  await env.DB.exec("DELETE FROM box_parts; DELETE FROM boxes;");
  save(mac.st, "消えた後");
  await mac.sync.round();
  await phone.sync.round();
  assert.ok(row(phone.st, "消えた後") && row(phone.st, "あとで"));
  assert.deepEqual(items(phone.st), items(mac.st));

  const rows = async t => (await env.DB.prepare("SELECT * FROM " + t).all()).results, then = [await rows("boxes"), await rows("box_parts")];
  save(mac.st, "戻される前");
  await mac.sync.round();
  change(d => removeRow(d, row(mac.st, "消えた後"), mac.st), mac.st);
  await mac.sync.round();
  // (Time Travel of the database, to before these two)
  await env.DB.exec("DELETE FROM box_parts; DELETE FROM boxes;");
  for (const [t, list] of [["boxes", then[0]], ["box_parts", then[1]]]) for (const x of list) await env.DB.prepare(`INSERT INTO ${t} (${Object.keys(x)}) VALUES (${Object.keys(x).map(() => "?")})`).bind(...Object.values(x)).run();
  await phone.sync.round();
  // (More writes than were taken back: the numbers alone would not tell)
  for (const t of ["その間に", "その後に", "さらに後に"]) { save(phone.st, t); await phone.sync.round(); }
  assert.ok((await rows("boxes"))[0].rev > mac.sync.base().rev);
  await mac.sync.round();
  await phone.sync.round();
  for (const d of [mac, phone]) for (const t of ["戻される前", "その間に", "さらに後に"]) assert.ok(row(d.st, t), d.name + " " + t);
  assert.deepEqual(items(phone.st), items(mac.st));

  // Made anew by another device, and used so much since that the last writes do not say it either
  const pad = device("iPad");
  await pad.sync.link(mac.sync.mine().code);
  save(pad.st, "iPad にだけ");
  await pad.sync.round();
  await env.DB.exec("DELETE FROM box_parts; DELETE FROM boxes;");
  for (let i = 0; i < pad.sync.base().rev + 12; i++) { say(phone.st, "sv22222", "書き直し " + i); await phone.sync.round(); }
  assert.ok((await rows("boxes"))[0].rev > pad.sync.base().rev + 10);
  await pad.sync.round();
  await phone.sync.round();
  assert.ok(row(pad.st, "iPad にだけ") && row(phone.st, "iPad にだけ"), "nobody has deleted it: that place has never had it");
});

test("the place is made anew after the server lost it: what had been deleted is known there as well", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone"), pad = device("iPad"), c = await mac.sync.issue();
  await phone.sync.link(c);
  await pad.sync.link(c);
  mac.st.setItem(SETS_KEY, JSON.stringify({ v: 1, sets: [] }));
  await mac.sync.round();
  assert.ok(Object.keys(mac.sync.base().gone).some(k => k[0] === "t"));
  await env.DB.exec("DELETE FROM box_parts; DELETE FROM boxes;");
  await mac.sync.round();
  assert.ok(Object.keys(JSON.parse(seen.at(-1).body).parts).includes("sets"));
  await pad.sync.round();
  assert.equal(readSets(pad.st).length, 0, "the iPad had not heard of it before");
});

test("what cannot be opened, or is of a later version of the site: said so, and nothing here changes", async () => {
  const mac = device("Mac", teacherBrowser().st), c = await mac.sync.issue(), p = await placeOf(c), was = all(mac.st);
  const put = async text => { const r = await api.box("read", { id: p.id, key: p.key, since: 0 }); await api.box("write", { id: p.id, key: p.key, seen: r.rev, by: "somebody-else", parts: { lists: text } }); };
  await put(await p.seal("lists", { v: PART_V + 1, items: {}, gone: {} }));
  assert.equal(await code(mac.sync.round()), "newer");
  await put(await p.seal("surveys", { v: PART_V, items: {}, gone: {} }));
  assert.equal(await code(mac.sync.round()), "unreadable", "a part under another name does not open");
  assert.deepEqual(all(mac.st), was);
  assert.equal(await code(device("iPhone").sync.link(c)), "unreadable");
});

test("the server says no: the browser keeps its list, and what was not sent is sent later", async () => {
  const mac = device("Mac", teacherBrowser().st), phone = device("iPhone");
  const c = await mac.sync.issue();
  await phone.sync.link(c);
  for (const [e, status] of [["too_large", 413], ["full", 503], ["too_fast", 429], ["server", 500]]) {
    save(mac.st, e);
    wire = async (path, go) => (path.endsWith("/write") ? refuse(e, status) : go());
    const { at } = mac.sync.base();
    assert.equal(await code(mac.sync.round()), e);
    assert.ok(row(mac.st, e) && mac.sync.mine());
    assert.equal(mac.sync.base().at, at, "the time of the last sync stays, as this is not sent yet");
  }
  wire = null;
  await mac.sync.round();
  await phone.sync.round();
  assert.ok(row(phone.st, "too_large") && row(phone.st, "server"));
  // Linked, though what was here could not be sent yet
  const two = device("iPad", teacherBrowser().st);
  save(two.st, "iPad だけ");
  wire = async (path, go) => (path.endsWith("/write") ? refuse("server", 500) : go());
  assert.equal(await two.sync.link(c), false);
  wire = null;
  assert.ok(two.sync.mine() && row(two.st, "too_large") && row(two.st, "iPad だけ"));
  await two.sync.round();
  await mac.sync.round();
  assert.ok(row(mac.st, "iPad だけ"));
});

test("a clock that is wrong does not end what is handed out; the time of the server counts", async () => {
  const mac = device("Mac", teacherBrowser().st), ahead = device("iPad", memoryStorage(), { clock: () => time + 40 * DAY });
  await ahead.sync.link(await mac.sync.issue());
  assert.ok(Math.abs(ahead.sync.base().skew + 40 * DAY) < 5000);
  say(ahead.st, "x", "");
  save(ahead.st, "未来の iPad");
  await ahead.sync.round();
  assert.ok(Math.abs(ahead.sync.base().skew + 40 * DAY) < 5000, "after a write, too");
  await ahead.sync.round({ read: false });
  await mac.sync.round();
  assert.ok(row(mac.st, "未来の iPad"));
  assert.equal(mySessions(boxOf(mac.st), time).length, 5);
});

test("a page can have the last word before the stores are read, and hears of the change at once", async () => {
  const { st } = teacherBrowser(), order = [];
  const mac = device("Mac", st, { before: () => { if (!order.includes("before")) save(st, "入力中だった"); order.push("before"); }, after: () => order.push("after"), quiet: fn => { order.push("quiet"); try { return fn(); } finally { order.push("loud"); } } });
  const c = await mac.sync.issue();
  assert.ok(Object.values((await device("iPhone").sync.look(c)).items).some(v => v.title === "入力中だった"));
  let deep = 0;
  for (const x of order) { if (x === "quiet") deep++; if (x === "loud") deep--; if (x === "before" || x === "after") assert.equal(deep, 0, x + " runs outside: what the page writes then is the teacher's"); }
  assert.equal(deep, 0);
});

test("the survey that is only in the editor gets a saved copy: the editor hears of it, even when the round fails after that", async () => {
  const { st } = teacherBrowser(), mac = device("Mac", st), draft = title => st.setItem(DRAFT_KEY, JSON.stringify({ v: 1, form: surveyForm(title, 2), savedId: "", base: "", created: NOW, at: NOW }));
  await mac.sync.issue();
  mac.done.length = 0;
  draft("書きかけの質問");
  await mac.sync.round({ read: false });
  const d = JSON.parse(st.getItem(DRAFT_KEY));
  assert.ok(d.savedId, "it is among the saved ones");
  assert.ok(mac.done.some(x => x.keys.includes(DRAFT_KEY)), "else the editor would go on without knowing, and make a second copy");
  assert.equal(items(st)["s:" + d.savedId] !== undefined, true);

  // The stores take the copy, but not what comes after it
  mac.done.length = 0;
  st.removeItem(DRAFT_KEY);
  draft("もう1つの質問");
  const put = st.setItem;
  st.setItem = (k, v) => { if (k === BASE_KEY) throw new Error("full"); return put.call(st, k, v); };
  assert.equal(await code(mac.sync.round({ read: false })), "storage");
  st.setItem = put;
  assert.ok(JSON.parse(st.getItem(DRAFT_KEY)).savedId);
  assert.ok(mac.done.some(x => x.keys.includes(DRAFT_KEY)));
});

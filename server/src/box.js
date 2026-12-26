// 教員コード: a place where a teacher's list is kept, so that their other computers and phones show the same (js/sync.js).
//   POST /v1/box/create { id, key, by, parts, old? }  → { rev: 1, size, born, now }     old: { id, key } of the place that this one
//                                                       comes instead of (the code was made anew). That one goes in the same moment,
//                                                       and this one is refused when that one is gone already (410 "gone", why)
//   POST /v1/box/read   { id, key, since }            → { rev, by, from, size, born, now, parts }   the parts written after `since`
//   POST /v1/box/write  { id, key, seen, by, parts }  → { rev, size, now }, or 409 "changed" with what read gives for `seen`:
//                                                       somebody else has written meanwhile (nothing was stored)
//   POST /v1/box/delete { id, key }                   → {}: the content goes; the other devices are told so (410 "gone", why)
// The code itself never comes here. The browser makes three things from it (js/teacher-code.js): the name of the place (id),
// a key for writing (stored as its hash) and a key it encrypts everything with, which it keeps to itself. So nobody can read
// here what is stored, or tell whose it is.
//   parts  { <name>: "<encrypted text>" }: whole parts, each replaced at once (what they are for is up to the page)
//   rev    goes up by one with every write       by  a random name that the page gives to a write. The last ones are sent back,
//          the newest first: a page whose reply got lost finds out that its write had arrived
//   born   when the place was made (one that was made anew counts from 1 again)      now   the time here
// Each write is one transaction: all its parts or none.
// Anybody can make a place, also for nothing. So the new ones, to which nobody has come back on another day yet, have a room of
// their own (NEW_MAX): whoever fills it takes nothing from the teachers who use theirs, and it becomes free by itself.

import { BAD, DAY_MS, KEY_RE, fail, limitOf, ok, readBody, sameText, sha256hex } from "./http.js";

const ID_RE = /^[A-Za-z0-9_-]{22}$/, BY_RE = /^[A-Za-z0-9_-]{8,40}$/, PART_RE = /^[a-z]{1,12}$/, DATA_RE = /^[A-Za-z0-9_-]+$/;
const PARTS = 8;                                        // parts of one place
const PART_MAX = 1_900_000;                             // characters (a row of D1 takes 2 MB)
const BOX_MAX = 3_000_000;                              // characters of one place, all parts together
const ALL_MAX = 200_000_000;                            // … of all places together (a D1 database takes 500 MB on the free plan)
const NEW_MAX = 50_000_000;                             // … of the new ones among them
const STEP = 32_768;                                    // room is set aside in such steps: only a new step asks how much is taken in all
const PER_MIN = 20;                                     // new places a minute, everybody together
const KEEP_DAYS = 730;                                  // a place that nobody has used for so long is deleted
const NEW_DAYS = 30;                                    // … a new one after so long, when the new ones take more than half of their room
const LAST = 10;                                        // names of the last writes
const BODY = BOX_MAX + 60_000;                          // bytes

export async function box(action, request, env) {
  if (!Object.hasOwn(ACTIONS, action)) fail(404, "not_found");
  const body = await readBody(request, action === "create" || action === "write" ? BODY : undefined);
  if (!isPlace(body)) BAD();
  return ACTIONS[action](body, env, Date.now(), request);
}
const ACTIONS = { create, read, write, delete: remove };
const isPlace = x => !!x && typeof x.id === "string" && ID_RE.test(x.id) && typeof x.key === "string" && KEY_RE.test(x.key);

// ---------------------------------------------------------------- helpers

/** A new place: nobody has come back to it a day after it was made, or later. (NEW: the same for a row, in SQL) */
const isNew = (b, now) => Math.max(b.used_at, now) < b.created_at + DAY_MS;
const NEW = `used_at < created_at + ${DAY_MS}`;

async function load(env, { id, key }) {
  const b = await env.DB.prepare("SELECT id, write_hash, rev, last, room, created_at, used_at, gone_at, why FROM boxes WHERE id = ?").bind(id).first();
  if (!b) fail(404, "no_box");
  if (!sameText(await sha256hex(key), b.write_hash)) fail(403, "bad_key");
  if (b.gone_at) fail(410, "gone", { why: b.why });
  return b;
}

/** What a page needs that has seen everything up to `since` (one that has seen more than there is, gets everything). */
async function news(env, b, since, now) {
  const from = since > b.rev ? 0 : since;
  const [sizes, changed] = await env.DB.batch([
    env.DB.prepare("SELECT COALESCE(SUM(size), 0) AS size FROM box_parts WHERE id = ?").bind(b.id),
    env.DB.prepare("SELECT part, data FROM box_parts WHERE id = ? AND rev > ? AND rev <= ?").bind(b.id, from, b.rev),
  ]);
  return { rev: b.rev, by: JSON.parse(b.last), from, size: sizes.results[0].size, born: b.created_at, now, parts: Object.fromEntries(changed.results.map(p => [p.part, p.data])) };
}

function sent({ by, parts }) {
  if (typeof by !== "string" || !BY_RE.test(by) || !parts || typeof parts !== "object" || Array.isArray(parts)) BAD();
  const list = Object.entries(parts);
  if (!list.length || list.length > PARTS) BAD();
  for (const [name, data] of list) {
    if (!PART_RE.test(name) || typeof data !== "string") BAD();
    if (data.length > PART_MAX) fail(413, "box_full");
    if (!DATA_RE.test(data)) BAD();
  }
  return list;
}

/** The room for `size` characters, once it is clear that there is some. had: what this place has set aside already.
 *  fresh: it is a new one. */
async function roomFor(env, size, had, fresh) {
  if (size > limitOf(env, "BOX_MAX", BOX_MAX)) fail(413, "box_full");
  const room = Math.max(had, Math.ceil(size / STEP) * STEP);
  if (room > had) {
    const taken = await env.DB.prepare(`SELECT COALESCE(SUM(room), 0) AS all_, COALESCE(SUM(CASE WHEN ${NEW} THEN room END), 0) AS new_ FROM boxes`).first();
    if (taken.all_ - had + room > limitOf(env, "BOX_ALL_MAX", ALL_MAX) || (fresh && taken.new_ - had + room > limitOf(env, "BOX_NEW_MAX", NEW_MAX))) fail(507, "full");
  }
  return room;
}

/** Puts the parts down, but only if this very write (rev, last) has got its place in the row of `boxes` just before. */
const put = (env, id, rev, last, list) => list.map(([part, data]) => env.DB
  .prepare("INSERT INTO box_parts (id, part, rev, size, data) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM boxes WHERE id = ? AND rev = ? AND last = ?)"
    + " ON CONFLICT(id, part) DO UPDATE SET rev = excluded.rev, size = excluded.size, data = excluded.data")
  .bind(id, part, rev, data.length, data, id, rev, last));

/** Takes a place away (the content; the row stays, for the other devices). also: a condition, with its values. */
const drop = (env, id, now, why, also = "", ...values) => [
  env.DB.prepare("DELETE FROM box_parts WHERE id = ?" + also).bind(id, ...values),
  env.DB.prepare("UPDATE boxes SET rev = rev + 1, last = '[]', room = 0, used_at = ?, gone_at = ?, why = ? WHERE id = ? AND gone_at = 0" + also).bind(now, now, why, id, ...values),
];

// ---------------------------------------------------------------- the four requests

async function create(body, env, now, request) {
  const list = sent(body);
  const here = await env.DB.prepare("SELECT gone_at FROM boxes WHERE id = ?").bind(body.id).first();
  if (here) { await load(env, body); fail(409, "exists"); }                        // (gone: load() says so)
  if (body.old !== undefined && (!isPlace(body.old) || body.old.id === body.id)) BAD();
  // (One that is not there at all does not matter: it was lost, or nobody has used it for two years)
  const old = body.old ? await load(env, body.old).catch(e => { if (e.code === "no_box") return null; throw e; }) : null;

  if (env.CREATE_LIMITER && typeof env.CREATE_LIMITER.limit === "function") {
    // Counted per address by Cloudflare; the address is not stored anywhere.
    const { success } = await env.CREATE_LIMITER.limit({ key: "box:" + (request.headers.get("cf-connecting-ip") || "unknown") });
    if (!success) fail(429, "too_fast");
  }
  const recent = await env.DB.prepare("SELECT COUNT(*) AS c FROM boxes WHERE created_at > ?").bind(now - 60_000).first("c");
  if (recent >= limitOf(env, "BOX_PER_MIN", PER_MIN)) fail(429, "too_fast");

  const inUse = !!old && !isNew(old, now);                                         // it comes instead of one that is in use: so is this one
  const size = list.reduce((a, [, d]) => a + d.length, 0), room = await roomFor(env, size, old ? old.room : 0, !inUse), last = JSON.stringify([body.by]);
  const [made] = await env.DB.batch([
    env.DB.prepare("INSERT INTO boxes (id, write_hash, rev, last, room, created_at, used_at) SELECT ?, ?, 1, ?, ?, ?, ? WHERE ? = '' OR EXISTS (SELECT 1 FROM boxes WHERE id = ? AND gone_at = 0)"
      + " ON CONFLICT(id) DO NOTHING").bind(body.id, await sha256hex(body.key), last, room, now, inUse ? now + DAY_MS : now, old ? old.id : "", old ? old.id : ""),
    ...put(env, body.id, 1, last, list),
    ...(old ? drop(env, old.id, now, "renewed", " AND EXISTS (SELECT 1 FROM boxes WHERE id = ? AND rev = 1 AND last = ?)", body.id, last) : []),
  ]);
  if (made.meta.changes !== 1) {                                                   // another device was faster, a moment ago
    if (old) await load(env, body.old);
    fail(409, "exists");
  }
  return ok({ rev: 1, size, born: now, now }, 201);
}

const revOf = v => (Number.isSafeInteger(v) && v >= 0 ? v : BAD());

async function read(body, env, now) {
  const since = revOf(body.since), b = await load(env, body), out = await news(env, b, since, now);
  // (written once a day at most: reading alone also keeps a place in use, and says that somebody has come back)
  if (now - b.used_at > DAY_MS || (b.used_at < b.created_at + DAY_MS && !isNew(b, now))) await env.DB.prepare("UPDATE boxes SET used_at = ? WHERE id = ?").bind(now, b.id).run();
  return ok(out);
}

async function write(body, env, now) {
  const seen = revOf(body.seen), list = sent(body), b = await load(env, body);
  if (b.rev !== seen) fail(409, "changed", await news(env, b, seen, now));

  const sizes = new Map((await env.DB.prepare("SELECT part, size FROM box_parts WHERE id = ?").bind(b.id).all()).results.map(p => [p.part, p.size]));
  for (const [part, data] of list) sizes.set(part, data.length);
  if (sizes.size > PARTS) BAD();
  const size = [...sizes.values()].reduce((a, n) => a + n, 0), room = await roomFor(env, size, b.room, isNew(b, now));
  const rev = seen + 1, last = JSON.stringify([body.by, ...JSON.parse(b.last)].slice(0, LAST));
  const [won] = await env.DB.batch([
    env.DB.prepare("UPDATE boxes SET rev = ?, last = ?, room = ?, used_at = MAX(used_at, ?) WHERE id = ? AND rev = ? AND gone_at = 0").bind(rev, last, room, now, b.id, seen),
    ...put(env, b.id, rev, last, list),
  ]);
  if (won.meta.changes !== 1) fail(409, "changed", await news(env, await load(env, body), seen, now));      // another write was faster
  return ok({ rev, size, now });
}

async function remove(body, env, now) {
  const b = await load(env, body);
  await env.DB.batch(drop(env, b.id, now, "deleted"));
  return ok();
}

/** Daily: places that nobody has used for two years, and what is left of the deleted ones. Of the new ones, when they take
 *  much room, those to which nobody has come back for a month. (A browser that still has the code puts its list back.) → how many */
export async function cleanBoxes(env, now) {
  const old = now - limitOf(env, "BOX_DAYS", KEEP_DAYS) * DAY_MS;
  const many = (await env.DB.prepare(`SELECT COALESCE(SUM(room), 0) AS s FROM boxes WHERE ${NEW}`).first("s")) > limitOf(env, "BOX_NEW_MAX", NEW_MAX) / 2;
  const over = `used_at <= ? OR (gone_at = 0 AND ${NEW} AND created_at <= ?)`, days = [old, many ? now - NEW_DAYS * DAY_MS : old];
  const [, gone] = await env.DB.batch([
    env.DB.prepare(`DELETE FROM box_parts WHERE id IN (SELECT id FROM boxes WHERE ${over})`).bind(...days),
    env.DB.prepare(`DELETE FROM boxes WHERE ${over}`).bind(...days),
  ]);
  return gone.meta.changes;
}

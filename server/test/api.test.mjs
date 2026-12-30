// Tests for the Worker (server/src/index.js) against real SQLite through tools/d1-local.
// Run from the repository root:  node --test server/test/   (or: npm test)
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker, * as entry from "../src/index.js";
import { VERSION } from "../src/version.js";

ensureWebCrypto();
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const SID_RE = /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/;
const DAY = 86_400_000;
const ORIGIN = "https://teacher.example.github.io";

// The clock only moves forward: travel(ms) adds to it.
const realNow = Date.now.bind(Date);
let shift = 0;
Date.now = () => realNow() + shift;
const travel = ms => { shift += ms; };

const envs = [];
after(async () => { for (const e of envs) await e.DB.close(); });
async function makeEnv(extra = {}) {
  const DB = await openD1(":memory:");
  await DB.exec(SCHEMA);
  const env = { DB, ALLOWED_ORIGINS: ORIGIN, ALLOW_LOCALHOST: "1", ...extra };
  envs.push(env);
  return env;
}

const ctx = { waitUntil() {}, passThroughOnException() {} };
async function call(env, method, path, body, headers = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    if (!("Content-Type" in init.headers)) init.headers["Content-Type"] = "text/plain;charset=UTF-8";
  }
  const res = await worker.fetch(new Request("https://api.example.test" + path, init), env, ctx);
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}
const post = (env, path, body, headers) => call(env, "POST", path, body, headers);
const get = (env, path, headers) => call(env, "GET", path, undefined, headers);

async function newSession(env, extra = {}) {
  const r = await post(env, "/v1/sessions", { exp: "magnitude", ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json;
}
const MAG = "8,12,16,20,14,10,8,22,15,11";
const MAG2 = "9, 12, 16, 20, 14, 10, 8, 22, 15, 11";
const dev = i => "device-" + String(i).padStart(4, "0");
const sha256hex = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
  .map(b => b.toString(16).padStart(2, "0")).join("");

// ------------------------------------------------------------------ basics

test("health, unknown routes, JSON and no-store on every reply", async () => {
  const env = await makeEnv();
  const h = await get(env, "/v1/health");
  assert.equal(h.status, 200);
  assert.deepEqual(h.json, { ok: true, version: VERSION });
  assert.deepEqual(Object.entries(entry).filter(([k, v]) => k !== "default" && typeof v !== "function"), [], "wrangler dev does not start with a text or a number among the exports of the entry module");
  assert.equal(h.headers.get("cache-control"), "no-store");
  assert.match(h.headers.get("content-type"), /^application\/json/);
  for (const [m, p] of [["GET", "/"], ["GET", "/v1/sessions"], ["POST", "/v1/health"], ["POST", "/v1/sessions/abcdefg/nope"], ["DELETE", "/v1/sessions/abcdefg"]]) {
    const r = await call(env, m, p, m === "POST" ? {} : undefined);
    assert.equal(r.status, 404, `${m} ${p}`);
    assert.deepEqual(r.json, { ok: false, error: "not_found" });
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
});

test("create: sid, key, defaults; only the key's hash is stored", async () => {
  const env = await makeEnv();
  const before = Date.now();
  const s = await newSession(env, { config: { title: "Week 8", lang: "en" } });
  assert.match(s.sid, SID_RE);
  assert.match(s.key, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(s.exp, "magnitude");
  assert.equal(s.open, true);
  assert.deepEqual(s.config, { title: "Week 8", lang: "en", link: { mode: "none" } });
  assert.ok(s.expires_at >= before + 30 * DAY && s.expires_at <= Date.now() + 30 * DAY);
  const row = await env.DB.prepare("SELECT * FROM sessions WHERE sid = ?").bind(s.sid).first();
  assert.equal(row.admin_hash, await sha256hex(s.key));
  assert.ok(!Object.values(row).some(v => String(v).includes(s.key)), "the key itself must not be stored");
  assert.equal(row.devices, 0);
  assert.equal(row.open, 1);
});

test("create: rejects unknown experiments and bad days; days sets the expiry", async () => {
  const env = await makeEnv();
  for (const body of [{}, { exp: "reverb_time" }, { exp: "nope" }, { exp: 3 },
    { exp: "magnitude", days: 0 }, { exp: "magnitude", days: 91 }, { exp: "magnitude", days: 2.5 }, { exp: "magnitude", days: "30" }]) {
    const r = await post(env, "/v1/sessions", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error, "bad_request");
  }
  const t0 = Date.now();
  const s = await newSession(env, { exp: "gap_detection", days: 7 });
  assert.ok(Math.abs(s.expires_at - (t0 + 7 * DAY)) < 5000);
  const s90 = await newSession(env, { days: 90 });
  assert.ok(s90.expires_at - Date.now() > 89 * DAY);
});

test("create: sid uses the 31-letter alphabet, 7 characters, all different", async () => {
  const env = await makeEnv({ CREATE_PER_MIN: "1000" });
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const { sid } = await newSession(env);
    assert.match(sid, SID_RE);
    assert.ok(!/[01ilo]/.test(sid));
    seen.add(sid);
  }
  assert.equal(seen.size, 60);
});

test("get: shows only what students may see; malformed or unknown sid is 404", async () => {
  const env = await makeEnv();
  const s = await newSession(env, { config: { title: "第8回", link: { mode: "page", url: "https://moodle.example.ac.jp/mod/assign/view.php?id=12", label: "課題" } } });
  const r = await get(env, "/v1/sessions/" + s.sid);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ["config", "exp", "expires_at", "ok", "open", "sid"]);
  assert.equal(r.json.config.link.mode, "page");
  for (const bad of ["abcdefgh", "ABCDEFG", "abc0efg", "abcdef", "zzzzzzz"]) {
    const x = await get(env, "/v1/sessions/" + bad);
    assert.equal(x.status, 404, bad);
  }
  // Codes typed in capitals still find the session (students copy them from the screen by hand).
  const up = await get(env, "/v1/sessions/" + s.sid.toUpperCase());
  assert.equal(up.status, 200);
  assert.equal(up.json.sid, s.sid);
  const sent = await post(env, "/v1/sessions/" + s.sid.toUpperCase() + "/submit", { device: dev(1), value: MAG });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
});

// ------------------------------------------------------------------ submit

test("submit: new, same again (no write), changed too soon (429), changed later", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const url = `/v1/sessions/${s.sid}/submit`;
  let r = await post(env, url, { device: dev(1), value: MAG });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, n: 1 });
  const t1 = (await env.DB.prepare("SELECT updated_at FROM submissions").first("updated_at"));

  travel(1000);
  r = await post(env, url, { device: dev(1), value: MAG });
  assert.deepEqual(r.json, { ok: true, n: 1, same: true });
  assert.equal(await env.DB.prepare("SELECT updated_at FROM submissions").first("updated_at"), t1);

  r = await post(env, url, { device: dev(1), value: MAG2 });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, "too_fast");

  travel(6000);
  r = await post(env, url, { device: dev(1), value: MAG2 });
  assert.deepEqual(r.json, { ok: true, n: 2 });
  const row = await env.DB.prepare("SELECT value, n FROM submissions").first();
  assert.deepEqual(row, { value: MAG2, n: 2 });
  assert.equal(await env.DB.prepare("SELECT devices FROM sessions").first("devices"), 1);
});

test("submit: application/json bodies are accepted too", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: MAG }, { "Content-Type": "application/json" });
  assert.equal(r.status, 200);
});

test("submit: wrong shapes are 400 for several experiments", async () => {
  const env = await makeEnv();
  const cases = {
    magnitude: ["8,12,16,20,14,10,8,22,15", "a,b,c", "8,12,16,20,14,10,8,22,15,11,3", "未実施"],
    gap_detection: [MAG, "wide: 3.5 ms", "wide:3.5"],
    tmtf: [MAG, "4Hz:-25.1", "4Hz:3dB", "4Hz:-25.1dB 16Hz:-24.8dB"],
    localization: ["wide:72/12/2/123456123456123457", "wide:72/12", "front:1"],
    reverb: ["steady_dry:40, mod_dry:80", "mod_rev:45, steady_dry:40, mod_dry:80"],
    equal_loudness: ["125:12"],
  };
  for (const [exp, values] of Object.entries(cases)) {
    const s = await newSession(env, { exp });
    for (const value of values) {
      const r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value });
      assert.equal(r.status, 400, `${exp}: ${value}`);
    }
  }
  const ok = { gap_detection: "wide: 3.5ms, nb500: 12.0ms", tmtf: "4Hz:-25.1dB, 16Hz:-24.8dB, 64Hz:-20.2dB, 256Hz:0dB", localization: "wide:72/12/2/112233445566111222,low:50/18/40", reverb: "steady_dry:40, mod_dry:80, mod_rev:45" };
  for (const [exp, value] of Object.entries(ok)) {
    const s = await newSession(env, { exp });
    const r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(2), value });
    assert.equal(r.status, 200, `${exp}: ${value}`);
  }
  const s = await newSession(env);
  const url = `/v1/sessions/${s.sid}/submit`;
  const long = Array(301).fill("1").join(",");   // 601 characters, body still < 2 KB
  for (const body of [{ device: dev(1), value: long }, { device: "short", value: MAG }, { device: "bad id!!x", value: MAG },
    { device: dev(1) }, { device: dev(1), value: 8 }, { value: MAG }]) {
    const r = await post(env, url, body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal((await post(env, "/v1/sessions/zzzzzzz/submit", { device: dev(1), value: MAG })).status, 404);
});

test("submit: the device cap answers 507; devices already in may still change their value", async () => {
  const env = await makeEnv({ MAX_DEVICES: "2" });
  const s = await newSession(env);
  const url = `/v1/sessions/${s.sid}/submit`;
  assert.equal((await post(env, url, { device: dev(1), value: MAG })).status, 200);
  assert.equal((await post(env, url, { device: dev(2), value: MAG })).status, 200);
  const r = await post(env, url, { device: dev(3), value: MAG });
  assert.equal(r.status, 507);
  assert.equal(r.json.error, "full");
  travel(6001);
  assert.equal((await post(env, url, { device: dev(1), value: MAG2 })).status, 200);
});

test("submit: a closed session answers 409, but an identical resend still succeeds", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const url = `/v1/sessions/${s.sid}/submit`;
  await post(env, url, { device: dev(1), value: MAG });
  const u = await post(env, `/v1/sessions/${s.sid}/update`, { key: s.key, open: false });
  assert.equal(u.json.open, false);
  assert.equal((await get(env, "/v1/sessions/" + s.sid)).json.open, false);
  let r = await post(env, url, { device: dev(2), value: MAG });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "closed");
  r = await post(env, url, { device: dev(1), value: MAG });
  assert.deepEqual(r.json, { ok: true, n: 1, same: true });
  travel(6001);
  assert.equal((await post(env, url, { device: dev(1), value: MAG2 })).status, 409);
  await post(env, `/v1/sessions/${s.sid}/update`, { key: s.key, open: true });
  assert.equal((await post(env, url, { device: dev(2), value: MAG })).status, 200);
});

// ------------------------------------------------------------------ teacher side

test("teacher calls need the right key (403)", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const other = await newSession(env);
  for (const action of ["results", "update", "exclude", "delete"]) {
    for (const key of [undefined, "", "x", other.key, s.key.slice(0, -1) + (s.key.endsWith("A") ? "B" : "A"), 42]) {
      const r = await post(env, `/v1/sessions/${s.sid}/${action}`, { key, devices: [dev(1)], omit: true, what: "results" });
      assert.equal(r.status, 403, `${action} ${key}`);
      assert.equal(r.json.error, "bad_key");
    }
  }
  assert.equal((await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key })).status, 200);
});

test("results: all, then only what changed since a time", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const sub = (d, v) => post(env, `/v1/sessions/${s.sid}/submit`, { device: d, value: v });
  await sub(dev(1), MAG);
  await sub(dev(2), MAG);
  let r = await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key });
  assert.equal(r.status, 200);
  assert.equal(r.json.devices, 2);
  assert.equal(r.json.items.length, 2);
  assert.deepEqual(Object.keys(r.json.items[0]).sort(), ["device", "n", "omit", "updated_at", "value"]);
  assert.equal(r.json.items[0].omit, false);
  assert.equal(r.json.exp, "magnitude");
  assert.equal(r.json.open, true);
  assert.deepEqual(r.json.config, { title: "", lang: "ja", link: { mode: "none" } });
  const since = r.json.now;
  travel(10);
  r = await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key, since });
  assert.equal(r.json.items.length, 0);
  assert.equal(r.json.devices, 2);
  travel(10);
  await sub(dev(3), MAG);
  r = await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key, since });
  assert.deepEqual(r.json.items.map(i => i.device), [dev(3)]);
  assert.equal(r.json.devices, 3);
  for (const bad of [-1, "0", {}]) {
    assert.equal((await post(env, `/v1/sessions/${s.sid}/results`, { key: s.key, since: bad })).status, 400);
  }
});

test("exclude: marks rows, shows up in polling, and stays when the device resends", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const base = `/v1/sessions/${s.sid}`;
  await post(env, base + "/submit", { device: dev(1), value: MAG });
  await post(env, base + "/submit", { device: dev(2), value: MAG });
  const since = (await post(env, base + "/results", { key: s.key })).json.now;
  travel(10);
  let r = await post(env, base + "/exclude", { key: s.key, devices: [dev(1), dev(1), dev(9)], omit: true });
  assert.deepEqual(r.json, { ok: true, changed: 1 });
  r = await post(env, base + "/results", { key: s.key, since });
  assert.deepEqual(r.json.items.map(i => [i.device, i.omit]), [[dev(1), true]]);
  travel(6001);
  await post(env, base + "/submit", { device: dev(1), value: MAG2 });
  r = await post(env, base + "/results", { key: s.key });
  assert.deepEqual(r.json.items.find(i => i.device === dev(1)), { ...r.json.items.find(i => i.device === dev(1)), value: MAG2, omit: true, n: 2 });
  r = await post(env, base + "/exclude", { key: s.key, devices: [dev(1)], omit: false });
  assert.equal(r.json.changed, 1);
  r = await post(env, base + "/results", { key: s.key });
  assert.ok(r.json.items.every(i => i.omit === false));
  const many = Array.from({ length: 120 }, (_, i) => dev(i));   // more than one SQL chunk
  const big = await post(env, base + "/exclude", { key: s.key, devices: many.slice(0, 90), omit: true });
  assert.equal(big.status, 200);
  assert.equal(big.json.changed, 2);
  for (const body of [{ devices: [], omit: true }, { devices: "x", omit: true }, { devices: ["bad id"], omit: true }, { devices: [dev(1)], omit: 1 }, { devices: [dev(1)] }]) {
    assert.equal((await post(env, base + "/exclude", { key: s.key, ...body })).status, 400, JSON.stringify(body));
  }
});

test("update: config is cleaned again, days extends, bad values are 400", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const t0 = Date.now();
  const r = await post(env, `/v1/sessions/${s.sid}/update`, { key: s.key, days: 90, config: { title: " 3限 ", lang: "en", link: { mode: "gform", form: "1FAIpQLSe_abcdefghij", entry: "123456789" }, extra: 1 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.config, { title: "3限", lang: "en", link: { mode: "gform", form: "1FAIpQLSe_abcdefghij", entry: "123456789" } });
  assert.equal(r.json.open, true);
  assert.ok(Math.abs(r.json.expires_at - (t0 + 90 * DAY)) < 5000);
  const g = await get(env, "/v1/sessions/" + s.sid);
  assert.deepEqual(g.json.config, r.json.config);
  for (const body of [{ days: 91 }, { days: 0 }, { open: "no" }, { open: 0 }]) {
    assert.equal((await post(env, `/v1/sessions/${s.sid}/update`, { key: s.key, ...body })).status, 400, JSON.stringify(body));
  }
});

test("delete: results only (session stays, counter resets) or the whole session", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  const base = `/v1/sessions/${s.sid}`;
  await post(env, base + "/submit", { device: dev(1), value: MAG });
  await post(env, base + "/submit", { device: dev(2), value: MAG });
  let r = await post(env, base + "/delete", { key: s.key, what: "results" });
  assert.deepEqual(r.json, { ok: true, deleted: 2 });
  r = await post(env, base + "/results", { key: s.key });
  assert.equal(r.json.items.length, 0);
  assert.equal(r.json.devices, 0);
  assert.equal((await get(env, base)).status, 200);
  assert.equal((await post(env, base + "/submit", { device: dev(1), value: MAG })).json.n, 1);
  assert.equal((await post(env, base + "/delete", { key: s.key, what: "everything" })).status, 400);
  r = await post(env, base + "/delete", { key: s.key, what: "session" });
  assert.deepEqual(r.json, { ok: true, deleted: 1 });
  assert.equal((await get(env, base)).status, 404);
  assert.equal((await post(env, base + "/results", { key: s.key })).status, 404);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS c FROM submissions").first("c"), 0);
});

test("expiry: an expired session reads as 404, and the daily job deletes it", async () => {
  const env = await makeEnv();
  const old = await newSession(env, { days: 1 });
  const keep = await newSession(env, { days: 30 });
  await post(env, `/v1/sessions/${old.sid}/submit`, { device: dev(1), value: MAG });
  await post(env, `/v1/sessions/${keep.sid}/submit`, { device: dev(1), value: MAG });
  travel(DAY + 1000);
  assert.equal((await get(env, "/v1/sessions/" + old.sid)).status, 404);
  assert.equal((await post(env, `/v1/sessions/${old.sid}/submit`, { device: dev(2), value: MAG })).status, 404);
  assert.equal((await post(env, `/v1/sessions/${old.sid}/results`, { key: old.key })).status, 404);
  await worker.scheduled({ scheduledTime: Date.now(), cron: "17 3 * * *" }, env, ctx);
  assert.deepEqual((await env.DB.prepare("SELECT sid FROM sessions").all()).results.map(r => r.sid), [keep.sid]);
  assert.deepEqual((await env.DB.prepare("SELECT sid FROM submissions").all()).results.map(r => r.sid), [keep.sid]);
  assert.equal((await get(env, "/v1/sessions/" + keep.sid)).status, 200);
});

// ------------------------------------------------------------------ CORS and limits

test("CORS: allowed origin, localhost, others; preflight", async () => {
  const env = await makeEnv();
  let r = await get(env, "/v1/health", { Origin: ORIGIN });
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  assert.match(r.headers.get("vary"), /Origin/);
  r = await get(env, "/v1/health", { Origin: "http://localhost:8790" });
  assert.equal(r.headers.get("access-control-allow-origin"), "http://localhost:8790");
  r = await get(env, "/v1/health", { Origin: "http://127.0.0.1:5500" });
  assert.equal(r.headers.get("access-control-allow-origin"), "http://127.0.0.1:5500");
  for (const o of ["https://evil.example", "http://localhost.evil.example", "https://localhost:8790", ORIGIN + ".evil.example"]) {
    r = await get(env, "/v1/health", { Origin: o });
    assert.equal(r.status, 200, o);   // answered, but the browser will not let the page read it
    assert.equal(r.headers.get("access-control-allow-origin"), null, o);
  }
  r = await get(env, "/v1/health");
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  const noLocal = await makeEnv({ ALLOW_LOCALHOST: "0" });
  r = await get(noLocal, "/v1/health", { Origin: "http://localhost:8790" });
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  r = await call(env, "OPTIONS", "/v1/sessions/abcdefg/submit", undefined, { Origin: ORIGIN, "Access-Control-Request-Method": "POST" });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  assert.match(r.headers.get("access-control-allow-methods"), /POST/);
  assert.equal(r.headers.get("access-control-allow-headers"), "Content-Type");
  assert.equal(r.headers.get("access-control-max-age"), "86400");
  const multi = await makeEnv({ ALLOWED_ORIGINS: "https://a.example, https://b.example/" });
  r = await get(multi, "/v1/health", { Origin: "https://b.example" });
  assert.equal(r.headers.get("access-control-allow-origin"), "https://b.example");
});

test("bodies: over the size limit is 413; not JSON or not an object is 400", async () => {
  const env = await makeEnv();
  const s = await newSession(env);
  // submit takes up to 32 KB (survey answers), create up to 80 KB (survey questions), the others 2 KB
  const big = JSON.stringify({ device: dev(1), value: "1".repeat(32_100) });
  let r = await post(env, `/v1/sessions/${s.sid}/submit`, big);
  assert.equal(r.status, 413);
  assert.equal(r.json.error, "too_large");
  const huge = JSON.stringify({ exp: "magnitude", pad: "x".repeat(80_100) });
  r = await post(env, "/v1/sessions", huge, { "Content-Length": String(huge.length) });
  assert.equal(r.status, 413);
  r = await post(env, `/v1/sessions/${s.sid}/update`, JSON.stringify({ key: s.key, pad: "x".repeat(2100) }));
  assert.equal(r.status, 413);
  // an experiment result longer than 600 characters is refused even though the body fits
  r = await post(env, `/v1/sessions/${s.sid}/submit`, { device: dev(1), value: "8,".repeat(400) + "1" });
  assert.equal(r.status, 400);
  for (const body of ["", "not json", "[1,2]", "null", "42"]) {
    r = await post(env, `/v1/sessions/${s.sid}/submit`, body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test("config cleaning: titles, languages, links", async () => {
  const env = await makeEnv({ CREATE_PER_MIN: "1000" });
  const make = async config => (await newSession(env, { config })).config;
  assert.deepEqual(await make(undefined), { title: "", lang: "ja", link: { mode: "none" } });
  assert.deepEqual(await make("text"), { title: "", lang: "ja", link: { mode: "none" } });
  const long = await make({ title: "あ".repeat(100) });
  assert.equal([...long.title].length, 80);
  assert.equal((await make({ title: "🎧".repeat(81) })).title, "🎧".repeat(80));
  assert.equal((await make({ title: "  a\n\tb\u0000c   d  " })).title, "a b c d");
  assert.equal((await make({ title: "第8回　音源定位" })).title, "第8回　音源定位");
  assert.equal((await make({ title: 5 })).title, "");
  assert.equal((await make({ lang: "fr" })).lang, "ja");
  assert.equal((await make({ lang: "en" })).lang, "en");
  const none = { mode: "none" };
  for (const link of [
    { mode: "page", url: "javascript:alert(1)" },
    { mode: "page", url: "http://moodle.example.ac.jp/" },
    { mode: "page", url: "https://user:pw@moodle.example.ac.jp/" },
    { mode: "page", url: "https://" },
    { mode: "page", url: "https://x.example/" + "a".repeat(500) },
    { mode: "page" },
    { mode: "gform", form: "short", entry: "123456789" },
    { mode: "gform", form: "1FAIpQLSe_abcdefghij", entry: "12ab" },
    { mode: "gform", form: "1FAIpQLSe_abcdefghij<script>", entry: "123456789" },
    { mode: "lms", url: "https://moodle.example.ac.jp/" },
    "https://moodle.example.ac.jp/",
  ]) {
    assert.deepEqual((await make({ link })).link, none, JSON.stringify(link).slice(0, 60));
  }
  assert.deepEqual((await make({ link: { mode: "page", url: " https://Moodle.example.ac.jp/mod/assign/view.php?id=7 ", label: "Moodle の課題".repeat(5), x: 1 } })).link,
    { mode: "page", url: "https://moodle.example.ac.jp/mod/assign/view.php?id=7", label: [..."Moodle の課題".repeat(5)].slice(0, 40).join("").trim() });
  assert.deepEqual((await make({ link: { mode: "gform", form: "1FAIpQLSe_abcdefghij", entry: 123456789 } })).link,
    { mode: "gform", form: "1FAIpQLSe_abcdefghij", entry: "123456789" });
  assert.equal((await make({ title: "x", evil: "<b>", open: false })).evil, undefined);
});

test("creation limits: fallback per minute (429), live-session cap (507), rate limiting binding", async () => {
  const env = await makeEnv({ CREATE_PER_MIN: "3" });
  for (let i = 0; i < 3; i++) await newSession(env);
  let r = await post(env, "/v1/sessions", { exp: "magnitude" });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, "too_fast");
  travel(60_001);
  await newSession(env);

  const capped = await makeEnv({ MAX_SESSIONS: "2" });
  await newSession(capped);
  await newSession(capped);
  r = await post(capped, "/v1/sessions", { exp: "magnitude" });
  assert.equal(r.status, 507);
  assert.equal(r.json.error, "full");

  const keys = [];
  const limited = await makeEnv({
    CREATE_PER_MIN: "1",   // ignored when the binding exists
    CREATE_LIMITER: { async limit({ key }) { keys.push(key); return { success: keys.filter(k => k === key).length <= 2 }; } },
  });
  const ip = { "cf-connecting-ip": "203.0.113.7" };
  assert.equal((await post(limited, "/v1/sessions", { exp: "magnitude" }, ip)).status, 201);
  assert.equal((await post(limited, "/v1/sessions", { exp: "magnitude" }, ip)).status, 201);
  assert.equal((await post(limited, "/v1/sessions", { exp: "magnitude" }, ip)).status, 429);
  assert.equal((await post(limited, "/v1/sessions", { exp: "magnitude" }, { "cf-connecting-ip": "198.51.100.1" })).status, 201);
  assert.ok(keys.every(k => k.startsWith("create:")));
  const rows = (await limited.DB.prepare("SELECT * FROM sessions").all()).results;
  assert.ok(!JSON.stringify(rows).includes("203.0.113.7"), "addresses must not be stored");
});

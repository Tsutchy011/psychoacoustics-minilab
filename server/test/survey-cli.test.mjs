// Tests for the command line (scripts/survey-cli.mjs), run as a program: checking, putting a set's templates
// together, the editor's link, and handing out against the real Worker (SQLite through tools/d1-local) behind a
// local HTTP server. Run from the repository root:  npm test
import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openD1, ensureWebCrypto } from "../../tools/d1-local/d1.mjs";
import worker from "../src/index.js";
import { cleanForm, sectionsOf } from "../../js/survey/form.js";
import { AI_EXAMPLES } from "../../survey/ai-prompt.js";
import { GUIDE_URL } from "../../survey/lenient.js";
import { decodeImport, importPayload, importHints } from "../../survey/agent.js";

ensureWebCrypto();
const CLI = fileURLToPath(new URL("../../scripts/survey-cli.mjs", import.meta.url));
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const QUIZ = AI_EXAMPLES.ja.quiz, SET = AI_EXAMPLES.ja.set;
const dir = mkdtempSync(join(tmpdir(), "survey-cli-"));
const file = (name, v) => { const p = join(dir, name); writeFileSync(p, typeof v === "string" ? v : JSON.stringify(v)); return p; };

/** Run the command line: { code, out (JSON when --json), stdout, stderr }. */
function cli(args, input = null) {
  return new Promise(resolve => {
    const child = execFile(process.execPath, [CLI, ...args], { timeout: 30000 }, (err, stdout, stderr) => {
      let out = null;
      try { out = JSON.parse(stdout); } catch { /* not JSON */ }
      resolve({ code: err ? err.code : 0, out, stdout, stderr });
    });
    if (input != null) child.stdin.end(input);
  });
}

// The Worker with an in-memory database, behind a local HTTP server (the command line sends real requests).
let env, server, api, hits = 0;
const ctx = { waitUntil() {}, passThroughOnException() {} };
before(async () => {
  const DB = await openD1(":memory:");
  await DB.exec(SCHEMA);
  env = { DB, ALLOWED_ORIGINS: "https://x.example", ALLOW_LOCALHOST: "1", CREATE_PER_MIN: "1000" };
  server = createServer(async (req, res) => {
    hits++;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await worker.fetch(new Request(api + req.url, { method: req.method, headers: req.headers, body }), env, ctx);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  api = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(ok => server.close(ok));
  await env.DB.close();
  rmSync(dir, { recursive: true, force: true });
});

test("check: a set and an AI answer with prose around the JSON; a problem comes with the report for the AI", async () => {
  const s = await cli([file("set.json", SET), "--json"]);
  assert.equal(s.code, 0);
  assert.deepEqual([s.out.ok, s.out.kind, s.out.set.name, s.out.set.templates.length], [true, "set", SET.set, SET.templates.length]);
  const q = await cli([file("answer.txt", "こちらです。\n```json\n" + JSON.stringify(QUIZ) + "\n```\n"), "--json"]);
  assert.deepEqual([q.code, q.out.kind, q.out.form.title, q.out.form.quiz], [0, "form", QUIZ.title, true]);
  const bad = structuredClone(QUIZ);
  bad.questions[0].answer = "C";
  const b = await cli([file("bad.json", bad), "--json"]);
  assert.equal(b.code, 1);
  assert.equal(b.out.ok, false);
  assert.match(b.out.message, /"C"/);
  assert.ok(b.out.report.includes(GUIDE_URL));
  const fromStdin = await cli(["-", "--json"], JSON.stringify(QUIZ));
  assert.deepEqual([fromStdin.code, fromStdin.out.form.questions], [0, QUIZ.questions.length]);
  assert.equal((await cli([file("set2.json", SET), "--combine", "pages"])).code, 2);
  assert.equal((await cli([])).code, 2);
});

test("combine: the set's templates as one survey, written in the editor's format", async () => {
  const outFile = join(dir, "combined.json");
  const r = await cli([file("set3.json", SET), "--combine", "section", "--title", "第1・2回", "--out", outFile, "--json"]);
  assert.equal(r.code, 0);
  assert.deepEqual(r.out.combined, { mode: "section", picked: [0, 1] });
  const form = JSON.parse(readFileSync(outFile, "utf8"));
  assert.equal(form.title, "第1・2回");
  assert.deepEqual(sectionsOf(cleanForm(form)).map(s => s.title), ["第1・2回", "第2回 小テスト"]);
  const one = await cli([file("set4.json", SET), "--select", "1", "--json"]);
  assert.deepEqual([one.out.form.title, one.out.combined.picked], ["第2回 小テスト", [1]]);
  const bad = await cli([file("set5.json", SET), "--combine", "single", "--select", "0,7", "--json"]);
  assert.deepEqual([bad.code, bad.out.code], [1, "bad_select"]);
});

test("link: a set keeps its templates, with the choice for the editor's dialog", async () => {
  const r = await cli([file("set6.json", SET), "--link", "--combine", "single", "--select", "1", "--site", "https://example.org/minilab/", "--json"]);
  assert.equal(r.code, 0);
  assert.ok(r.out.link.startsWith("https://example.org/minilab/survey/edit.html#combine=single&select=1&import=z."));
  const hash = r.out.link.slice(r.out.link.indexOf("#"));
  assert.deepEqual(importHints(hash), { combine: "single", select: [1] });
  const back = JSON.parse(await decodeImport(importPayload(hash)));
  assert.equal(back.set.templates.length, SET.templates.length);
  const f = await cli([file("quiz.json", QUIZ), "--link", "--json"]);
  assert.ok(f.out.link.includes("/survey/edit.html#import=z."));
});

test("publish: nothing without --confirm; with it, the links, the notice, and a session the key opens", async () => {
  const before = hits;
  const dry = await cli([file("quiz2.json", QUIZ), "--publish", "--api", api, "--json"]);
  assert.deepEqual([dry.code, dry.out.code, hits], [3, "confirm_required", before]);
  assert.match(dry.out.message, /--confirm/);

  const site = "https://example.org/minilab/";
  const r = await cli([file("quiz3.json", QUIZ), "--publish", "--confirm", "--days", "7", "--class-title", "1年A組", "--api", api, "--site", site, "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const o = r.out;
  assert.match(o.sid, /^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/);
  assert.equal(o.studentUrl, site + "?s=" + o.sid);
  assert.match(o.teacherUrl, new RegExp("^" + site + "share\\.html#s=" + o.sid + "&k=[A-Za-z0-9_-]{22}$"));
  assert.ok(o.importUrl.startsWith(site + "survey/edit.html#import=z."));
  assert.deepEqual([o.days, o.classTitle, o.lang, o.title], [7, "1年A組", "ja", QUIZ.title]);
  assert.ok(Date.parse(o.expiresAt) > Date.now() + 6.9 * 86400e3);
  assert.ok(o.shareText.startsWith("【小テスト】" + QUIZ.title + "（1年A組）"));
  assert.ok(o.shareText.includes(o.studentUrl) && !o.shareText.includes("share.html"), "the notice never holds the management link");
  assert.ok(o.teacherUrlNote.length > 10);
  // The key in the management link opens the results.
  const key = o.teacherUrl.split("&k=")[1];
  const res = await worker.fetch(new Request(`${api}/v1/sessions/${o.sid}/results`, { method: "POST", body: JSON.stringify({ key, since: 0 }) }), env, ctx);
  assert.equal(res.status, 200);
  // A set is put together (section) before it goes out; as text, the lines for people.
  const s = await cli([file("set7.json", SET), "--publish", "--confirm", "--api", api, "--ui", "en"]);
  assert.equal(s.code, 0, s.stderr);
  assert.match(s.stdout, /Handed out \(code [a-z0-9]{7}/);
  assert.match(s.stdout, /The management link \(it holds the key/);
  assert.equal((await cli([file("set8.json", SET), "--publish", "--confirm", "--combine", "set", "--api", api, "--json"])).out.code, "combine_required");
  assert.equal((await cli([file("quiz4.json", QUIZ), "--publish", "--confirm", "--days", "120", "--api", api, "--json"])).code, 2);
});

// A local stand-in for Cloudflare D1, for tests and tools/dev-server.mjs.
// It runs real SQLite (the engine D1 uses) in a Python child process, so nothing has to be
// installed: Python 3 and its standard library are enough. Only what the Worker uses is here:
//   db.prepare(sql).bind(...values).first(column?) / .all() / .run() / .raw()
//   db.batch([statements])   (one transaction; all or nothing)
//   db.exec(sql)             (several statements, e.g. schema.sql)
//   db.close()
// Set the environment variable PYTHON to use another Python (default "python3").

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { webcrypto } from "node:crypto";

const BRIDGE = fileURLToPath(new URL("./bridge.py", import.meta.url));

// Node 18 has Web Crypto only as require("node:crypto").webcrypto; the Worker expects globalThis.crypto.
export function ensureWebCrypto() {
  if (!globalThis.crypto) globalThis.crypto = webcrypto;
}

// JSON with every non-ASCII character escaped, so the pipe is plain ASCII.
const asciiJSON = v => JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

function toParam(v) {
  if (v === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number" && !Number.isFinite(v)) throw new TypeError("D1_TYPE_ERROR: non-finite number");
  if (v !== null && typeof v === "object") throw new TypeError("D1_TYPE_ERROR: objects must be passed as text");
  return v;
}

const asResult = r => ({ success: true, results: r.results, meta: r.meta });

class Statement {
  constructor(send, sql, params = []) {
    this.sql = sql;
    this.params = params;
    this._send = send;
  }
  bind(...values) {
    return new Statement(this._send, this.sql, values.map(toParam));
  }
  async all() {
    return asResult(await this._send({ op: "query", sql: this.sql, params: this.params }));
  }
  async run() {
    return this.all();
  }
  async first(column) {
    const { results } = await this.all();
    const row = results[0];
    if (!row) return null;
    if (column === undefined) return row;
    if (!(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`);
    return row[column];
  }
  async raw() {
    const { results } = await this.all();
    return results.map(r => Object.values(r));
  }
}

/** Opens a database file (created if missing) or ":memory:". */
export async function openD1(file = ":memory:", { python = process.env.PYTHON || "python3" } = {}) {
  ensureWebCrypto();
  const child = spawn(python, ["-I", BRIDGE, file], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map();
  let nextId = 1;
  let closed = false;
  let startError = null;

  const failAll = err => {
    closed = true;
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  child.on("error", err => { startError = err; failAll(new Error(`D1 bridge could not start (${python}): ${err.message}`)); });
  child.on("exit", code => failAll(new Error(`D1 bridge stopped (exit ${code})`)));
  child.stdin.on("error", () => { /* reported through "exit" */ });

  createInterface({ input: child.stdout }).on("line", line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error("D1_ERROR: " + msg.error));
  });

  // Keep Node running only while a reply is awaited, so a program that forgets close() can still end
  // (Python then sees its input close and stops by itself).
  const hold = on => {
    for (const h of [child, child.stdin, child.stdout]) {
      if (on) h.ref?.();
      else h.unref?.();
    }
  };
  const settle = (fn, id) => value => {
    pending.delete(id);
    if (!pending.size) hold(false);
    fn(value);
  };

  const send = msg => new Promise((resolve, reject) => {
    if (closed) return reject(startError || new Error("D1 bridge is closed"));
    const id = nextId++;
    if (!pending.size) hold(true);
    pending.set(id, { resolve: settle(resolve, id), reject: settle(reject, id) });
    child.stdin.write(asciiJSON({ id, ...msg }) + "\n");
  });

  const db = {
    prepare: sql => new Statement(send, sql),
    async batch(statements) {
      const items = statements.map(s => ({ sql: s.sql, params: s.params }));
      return (await send({ op: "batch", items })).map(asResult);
    },
    exec: sql => send({ op: "exec", sql }),
    async close() {
      if (closed) return;
      const done = new Promise(r => child.once("exit", r));
      await send({ op: "close" }).catch(() => {});
      child.stdin.end();
      await done;
    },
  };
  await db.prepare("SELECT 1 AS ready").first();   // wait until Python is up (or throw)
  return db;
}

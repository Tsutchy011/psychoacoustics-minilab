"""Local stand-in for Cloudflare D1: runs real SQLite for tools/d1-local/d1.mjs.

Started by d1.mjs as `python3 -I bridge.py <database file or :memory:>`.
Protocol: one JSON object per line on stdin, one JSON reply per line on stdout
(both ASCII-only JSON, so the terminal's language settings do not matter).

  {"id": 1, "op": "query", "sql": "...", "params": [...]}
  {"id": 2, "op": "batch", "items": [{"sql": "...", "params": [...]}, ...]}   one transaction
  {"id": 3, "op": "exec",  "sql": "...several statements..."}
  {"id": 4, "op": "close"}

Reply: {"id": 1, "ok": true, "result": ...} or {"id": 1, "ok": false, "error": "..."}.
Only the Python standard library is used.
"""

import json
import sqlite3
import sys
import time


def ms_since(t0):
    return round((time.perf_counter() - t0) * 1000, 3)


def blob_safe(value):
    # BLOB values come back as lists of byte values (D1 returns them as arrays too).
    if isinstance(value, (bytes, bytearray, memoryview)):
        return list(bytes(value))
    raise TypeError(f"cannot encode {type(value).__name__}")


def run_one(con, sql, params):
    t0 = time.perf_counter()
    cur = con.execute(sql, params)
    rows = [dict(r) for r in cur.fetchall()] if cur.description else []
    # rowcount is -1 for a SELECT, otherwise the rows inserted, updated or deleted.
    changes = cur.rowcount if cur.rowcount is not None and cur.rowcount >= 0 else 0
    return {
        "results": rows,
        "meta": {
            "changes": changes,
            "last_row_id": cur.lastrowid or 0,
            "duration": ms_since(t0),
            "rows_read": len(rows),
            "rows_written": changes,
        },
    }


def run_batch(con, items):
    out = []
    con.execute("BEGIN")
    try:
        for item in items:
            out.append(run_one(con, item["sql"], item.get("params") or []))
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise
    return out


def count_statements(sql):
    return sum(1 for part in sql.split(";") if part.strip() and not part.strip().startswith("--"))


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else ":memory:"
    con = sqlite3.connect(path, isolation_level=None)  # autocommit; batch uses BEGIN/COMMIT
    con.row_factory = sqlite3.Row
    out = sys.stdout.buffer

    def reply(obj):
        out.write((json.dumps(obj, ensure_ascii=True, default=blob_safe) + "\n").encode("ascii"))
        out.flush()

    for raw in sys.stdin.buffer:
        line = raw.decode("utf-8").strip()
        if not line:
            continue
        rid = None
        try:
            msg = json.loads(line)
            rid = msg.get("id")
            op = msg.get("op")
            if op == "query":
                result = run_one(con, msg["sql"], msg.get("params") or [])
            elif op == "batch":
                result = run_batch(con, msg["items"])
            elif op == "exec":
                t0 = time.perf_counter()
                con.executescript(msg["sql"])
                result = {"count": count_statements(msg["sql"]), "duration": ms_since(t0)}
            elif op == "close":
                reply({"id": rid, "ok": True, "result": None})
                break
            else:
                raise ValueError(f"unknown op {op!r}")
            reply({"id": rid, "ok": True, "result": result})
        except Exception as e:  # report every SQL error back to JavaScript
            reply({"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}"})
    con.close()


if __name__ == "__main__":
    main()

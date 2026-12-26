-- psychoacoustics-minilab: everything the server keeps (Cloudflare D1 = SQLite).
-- Apply once:  npx wrangler d1 execute minilab --remote --file schema.sql
-- Safe to run again (IF NOT EXISTS). Times are UNIX milliseconds.

-- One row per "class handout" (a teacher shared one experiment with a class).
CREATE TABLE IF NOT EXISTS sessions (
  sid         TEXT PRIMARY KEY,            -- 7 characters from 23456789abcdefghjkmnpqrstuvwxyz
  admin_hash  TEXT NOT NULL,               -- SHA-256 (hex) of the teacher's key; the key itself is never stored
  exp         TEXT NOT NULL,               -- experiment id, e.g. "magnitude"
  config      TEXT NOT NULL,               -- JSON that students may see: {"title","lang","link"}
  open        INTEGER NOT NULL DEFAULT 1,  -- 1 = accepting results, 0 = closed by the teacher
  devices     INTEGER NOT NULL DEFAULT 0,  -- how many devices have sent a result (for the 500 cap)
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL             -- after this the session reads as "not found"; a daily job deletes it
);
CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS sessions_by_created ON sessions (created_at);

-- One row per device per session. Sending again from the same device replaces the value.
CREATE TABLE IF NOT EXISTS submissions (
  sid         TEXT NOT NULL,
  device      TEXT NOT NULL,               -- random id the browser made for this session only (no names)
  value       TEXT NOT NULL,               -- the result string, checked against js/formats.js (≤ 600 characters)
  omit        INTEGER NOT NULL DEFAULT 0,  -- 1 = the teacher left it out of the chart (kept when the device resends)
  n           INTEGER NOT NULL DEFAULT 1,  -- how many different values this device has sent
  updated_at  INTEGER NOT NULL,            -- last change (new value or omit switch); the teacher's page polls by this
  PRIMARY KEY (sid, device)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS submissions_by_time ON submissions (sid, updated_at);

-- Surveys (sessions with exp = "survey"): the questions, and the class results students may see.
-- Students' answers are rows of `submissions` like experiment results (value = the answers as JSON).
CREATE TABLE IF NOT EXISTS surveys (
  sid         TEXT PRIMARY KEY,            -- sessions.sid
  form        TEXT NOT NULL,               -- the questions as JSON (checked by js/survey/form.js), at most 32 KB
  pub         TEXT NOT NULL DEFAULT '',    -- class results for students, made and sent by the teacher's page (JSON)
  pub_at      INTEGER NOT NULL DEFAULT 0,  -- when `pub` last changed (students' pages ask "anything newer?")
  opened      TEXT NOT NULL DEFAULT '{}'   -- questions (and quiz answers) the teacher has opened to students
) WITHOUT ROWID;

-- How many AI summaries were made per day and survey (to stay inside the free daily allowance).
CREATE TABLE IF NOT EXISTS ai_uses (
  day         TEXT NOT NULL,               -- UTC date, e.g. "2026-12-11"
  sid         TEXT NOT NULL,
  n           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, sid)
) WITHOUT ROWID;

-- 教員コード (server/src/box.js): the lists of teachers who use one on several devices. The browser encrypts them with a key that
-- never comes here, so nobody can read them here, and nothing says whose they are. No students' answers are in them.
CREATE TABLE IF NOT EXISTS boxes (
  id          TEXT PRIMARY KEY,            -- 22 characters, made from the code (the code itself never comes here)
  write_hash  TEXT NOT NULL,               -- SHA-256 (hex) of the key for writing, also made from the code
  rev         INTEGER NOT NULL,            -- goes up by one with every write
  last        TEXT NOT NULL DEFAULT '[]',  -- random names of the last writes (JSON), the newest first
  room        INTEGER NOT NULL DEFAULT 0,  -- characters set aside for it, in steps of 32,768
  created_at  INTEGER NOT NULL,
  used_at     INTEGER NOT NULL,            -- last use, to within a day; after 2 years without use a daily job deletes it.
                                           -- Less than a day after created_at: a new one (server/src/box.js NEW_MAX)
  gone_at     INTEGER NOT NULL DEFAULT 0,  -- deleted by the teacher: the content is gone, this row tells the other devices
  why         TEXT NOT NULL DEFAULT ''     -- then "deleted", or "renewed" (there is a new code)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS boxes_by_use ON boxes (used_at);
CREATE INDEX IF NOT EXISTS boxes_by_created ON boxes (created_at);

CREATE TABLE IF NOT EXISTS box_parts (
  id          TEXT NOT NULL,               -- boxes.id
  part        TEXT NOT NULL,               -- "lists", "surveys", … (js/sync-store.js)
  rev         INTEGER NOT NULL,            -- the write that it comes from
  size        INTEGER NOT NULL,            -- characters of data
  data        TEXT NOT NULL,               -- encrypted (AES-GCM 256), as base64url
  PRIMARY KEY (id, part)
);

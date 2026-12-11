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

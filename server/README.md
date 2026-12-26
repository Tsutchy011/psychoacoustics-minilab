# The results server (Cloudflare Worker + D1)

日本語の説明は [README.ja.md](README.ja.md) にあります。

This small program only passes anonymous result strings (such as `8,12,16,20,14,10,8,22,15,11`)
from students' phones to the teacher's page. It runs on Cloudflare Workers with a D1 (SQLite)
database. The site itself (GitHub Pages) works without it; only the live class results need it.
For teachers who use a teacher code (教員コード), it also keeps their list, encrypted, so that their other computers
and phones show the same.

## What it keeps, and what it does not

| Kept | Not kept |
| --- | --- |
| For each class handout: the experiment, the title and language the teacher typed, an optional link to the class form, open or closed, when it expires | Names, student numbers, email addresses |
| The SHA-256 hash of the teacher's key (never the key itself) | IP addresses, browser details, locations |
| For each device: a random ID the browser made for that class only, the result string, when it arrived | Sound or recordings (the reverberation-time page never sends audio) |
| For each teacher code in use: the teacher's list (handouts with their keys, saved surveys, copies, settings), encrypted in the browser; the hash of a key for writing; the day of last use | The code, and the key the list is encrypted with: nobody can read the list here. Whose it is |

- Everything is deleted 30 days after the class handout is made (the teacher can choose 1–90 days),
  or at once when the teacher deletes it. A daily job removes expired data.
- The list of a teacher code is deleted when the teacher deletes it, or after 2 years without use. One that nobody has
  used since the day it was made goes after 30 days when such lists take much room. (D1's Time Travel can bring a
  deleted state back for 7 days on the free plan, 30 days on the paid one; the lists are encrypted there too.)
- Request logs are switched off in `wrangler.toml`, and the code never logs bodies, keys, values or addresses.

## Cost

It is made to fit Cloudflare's free plan. The free daily limits (checked November 2026) are
100,000 Worker requests, 5 million D1 rows read and 100,000 rows written, with 5 GB of storage.
One class of 40 students uses about 300 requests, 120 rows written and 10,000 rows read,
so roughly 300 classes a day fit. When a limit is reached, the server stops answering until the
daily limits reset (00:00 UTC).

Survey answers arrive question by question: 40 students with 10 questions make about 600 requests and
1,200 rows written, so roughly 80 such classes a day fit (a survey that is set to send everything at
the end writes about 120 rows).

A teacher code costs one request and about 5 rows read each time one of the teacher's pages is opened, and one request and
2–4 rows written after changes.

## Try it on your computer first (no account needed)

From the repository root:

```bash
node tools/dev-server.mjs
```

Open http://127.0.0.1:8790/. It serves the site and runs this same Worker on a local SQLite file
(`tools/.dev/minilab.sqlite`). It needs Node.js 18 or later and Python 3, and installs nothing.
If your Python is not called `python3` (for example on Windows), set `PYTHON=python` first.

- `http://127.0.0.1:8790/__dev/fail?n=3` makes the next 3 requests fail (to see the pages retry).
- `http://127.0.0.1:8790/__dev/delay?ms=3000` slows every answer by 3 seconds; `ms=0` turns it off.
- `http://127.0.0.1:8790/__dev/reset` empties the local database.

Tests: `npm test` (the same as `node --test server/test/`).

## Put it on the internet (about 15 minutes)

You need: Node.js (the LTS version from https://nodejs.org/; wrangler needs 22.12 or later as of November 2026, while trying things on your own computer works with 18 or later), and the address of your GitHub Pages site.
Run every command below in a terminal, inside this `server` folder.

1. **Make a free Cloudflare account** at https://dash.cloudflare.com/sign-up (do this yourself).
2. **Go to this folder:** `cd psychoacoustics-minilab/server`
3. **Log in:** `npx wrangler login`
   The first time, `npx` asks to download `wrangler` (Cloudflare's official tool). Answer `y`.
   A browser window opens; allow access.
4. **Make the database:** `npx wrangler d1 create minilab`
   Copy the `database_id` it prints into `wrangler.toml` (the value there now is the author's server's).
5. **Make the tables:** `npx wrangler d1 execute minilab --remote --file schema.sql`
6. **Allow your site:** in `wrangler.toml`, set `ALLOWED_ORIGINS` to your site's address (it now holds the author's),
   for example `https://your-name.github.io` (no path, no slash at the end).
7. **Start it:** `npx wrangler deploy`
   It prints an address like `https://psychoacoustics-minilab.your-subdomain.workers.dev`.
8. **Check it:** open `https://…workers.dev/v1/health` in a browser. You should see `{"ok":true,"version":"0.2.0"}`.
9. **Connect the site:** put that address into `config.js` (`API_BASE`) at the repository root. In `index.html`, put the
   address of your site into `og:url` and `og:image` (the card that shows where the site is shared). Then commit and push.
   GitHub Pages updates within a few minutes.

After changing `wrangler.toml` or the code, run `npx wrangler deploy` again.

**Updating a server that runs already:** first `npx wrangler d1 execute minilab --remote --file schema.sql` (it only adds
tables that are missing: `boxes` and `box_parts` since version 0.7.0), then `npx wrangler deploy`, then the pages.

### Limits you can change

In `wrangler.toml` under `[vars]`: `MAX_DEVICES` (devices per class, 500), `CREATE_PER_MIN`
(new classes per minute for everyone together, 60) and `MAX_SESSIONS` (classes at the same time, 20,000).
For teacher codes: `BOX_MAX` (characters of one teacher's encrypted list, 3,000,000), `BOX_ALL_MAX` (of all lists
together, 200,000,000), `BOX_NEW_MAX` (of the new ones among them, 50,000,000), `BOX_PER_MIN` (new codes per minute, 20)
and `BOX_DAYS` (days without use before deletion, 730).

**When somebody makes teacher codes for nothing.** Anybody can, as with classes. New lists (nobody has used them a day after
they were made, or later) share a room of their own, so the teachers who use theirs go on as before; only new codes are
refused (507 `full`) once that room is taken. This shows how much there is:

```bash
npx wrangler d1 execute minilab --remote --command "SELECT COUNT(*) AS lists, SUM(room) AS characters, SUM(used_at < created_at + 86400000) AS new_lists, SUM(CASE WHEN used_at < created_at + 86400000 THEN room ELSE 0 END) AS new_characters FROM boxes WHERE gone_at = 0"
```

The daily job removes them after 30 days when they take more than half of their room. To make room at once, delete the big
ones among them (a real one is put back by the teacher's browser the next time it is used):

```bash
npx wrangler d1 execute minilab --remote --command "DELETE FROM box_parts WHERE id IN (SELECT id FROM boxes WHERE gone_at = 0 AND used_at < created_at + 86400000 AND room > 1000000); DELETE FROM boxes WHERE gone_at = 0 AND used_at < created_at + 86400000 AND room > 1000000"
```

The commented `[[ratelimits]]` block switches to Cloudflare's rate limiting binding
(10 new classes per minute per address). It is optional; whether it is offered on your plan
is shown in the Cloudflare dashboard.

## Delete everything

```bash
npx wrangler delete
```

```bash
npx wrangler d1 delete minilab
```

The first removes the Worker, the second removes the database with every result in it.

## When something does not work

- The page says it cannot reach the server, and the browser console mentions CORS:
  `ALLOWED_ORIGINS` does not match the page's address exactly. Fix it and deploy again.
- `npx: command not found`: Node.js is not installed yet.
- `Wrangler requires at least Node.js v22.12.0`: your Node.js is too old. Install the LTS from https://nodejs.org/, or with Homebrew run `brew install node@24` and put `PATH="/opt/homebrew/opt/node@24/bin:$PATH"` before each wrangler command (e.g. `PATH="/opt/homebrew/opt/node@24/bin:$PATH" npx wrangler login`).
- `D1_ERROR: no such table`: step 5 was skipped.

## API (for developers)

Base path `/v1`. POST bodies are JSON sent as `text/plain` (a CORS "simple request", so no preflight);
`application/json` is accepted too. Replies are JSON with `Cache-Control: no-store`.
Success: `{"ok":true,…}`. Failure: `{"ok":false,"error":"<code>"}`. Times are UNIX milliseconds.

| Call | Who | Body | Reply |
| --- | --- | --- | --- |
| `POST /v1/sessions` | teacher | `{exp, config?, days?}` | 201 `{sid, key, exp, config, open, expires_at}` |
| `GET /v1/sessions/{sid}` | student | – | `{sid, exp, config, open, expires_at}` |
| `POST /v1/sessions/{sid}/submit` | student | `{device, value}` | `{n, same?, no?}` |
| `POST /v1/sessions/{sid}/results` | teacher | `{key, since?}` | `{now, exp, config, open, expires_at, devices, items:[{device, value, omit, n, updated_at}]}` |
| `POST /v1/sessions/{sid}/update` | teacher | `{key, config?, open?, days?, pack?, wait?}` | `{config, open, expires_at}` |
| `POST /v1/sessions/{sid}/exclude` | teacher | `{key, devices:[…], omit}` | `{changed}` |
| `POST /v1/sessions/{sid}/delete` | teacher | `{key, what: "results" \| "session"}` | `{deleted}` (results removed) |
| `POST /v1/sessions/{sid}/publish` | teacher (surveys) | `{key, pub?, opened?}` | `{pub_at, opened}` |
| `GET /v1/sessions/{sid}/view?since=` | student (surveys) | – | `{same: true, pub_at, open, opened}` or `{pub_at, open, opened, pub}` |
| `POST /v1/sessions/{sid}/form` | teacher (surveys) | `{key, form, was?}` | `{now, form}`: the same questions with corrected wording only (else 400 `bad_form`, `why: "shape"`, `at`: the item) |
| `POST /v1/sessions/{sid}/summarize` | teacher (surveys) | `{key, qid, task: "summary" \| "groups", texts:[…], lang?}` | `{summary}` or `{groups:[{name, items}]}`, with `model`, `count`, `left` |
| `POST /v1/sessions/{sid}/stimuli` | teacher (surveys) | `{key, memo, lang?}` | `{items:[{id, stimulus, answer:[…], fresh:[…]}], unknown, model, left}` |
| `POST /v1/sessions/{sid}/rekey` | teacher | `{key, next}` | `{}`: `next` is the teacher's key from now on, `key` stops working |
| `POST /v1/box/create` | teacher code | `{id, key, by, parts, old?}` | 201 `{rev: 1, size, born, now}` |
| `POST /v1/box/read` | teacher code | `{id, key, since}` | `{rev, by:[…], from, size, born, now, parts}` |
| `POST /v1/box/write` | teacher code | `{id, key, seen, by, parts}` | `{rev, size, now}` |
| `POST /v1/box/delete` | teacher code | `{id, key}` | `{}` |
| `GET /v1/health` | anyone | – | `{version}` |

- `exp` is one of the ids in `js/formats.js`; `value` must match that experiment's pattern (at most 600 characters).
- `exp: "pack"` (a lesson pack, `js/lesson-pack.js`) also takes `pack: {steps: [{sid, title?}], waits?, riape?}`: the
  codes of surveys and experiments that exist (the server writes each step's `exp`), and the reaction paper (`mode`
  `none`, `gform` with `form` and `entries: [{entry, what: "all" | "exp" | "survey"}]`, or `page` with `url`;
  `includeSurvey`). `waits: [{before, note?, open?}]` are its waiting pages: `before` is the code of the step that
  follows, or `"end"` (the reaction paper). Its `config` holds `{title, lang, steps, waits?, riape}`; `update` takes
  `pack` too, and `wait: {before, open}` lets students go on from one waiting page (and from those before it), or
  closes it again. A pack takes no results.
  Errors: 400 `bad_pack` with `why` (`no_steps`, `bad_step`, `step_missing`, `step_pack`, `bad_wait`, `no_wait`,
  `riape_*` …) and `at`.
- `config` is cleaned by the server: `title` (≤ 80 characters), `lang` (`ja` or `en`),
  `link` `{mode: "none"}`, `{mode: "gform", form, entry}` or `{mode: "page", url (https only), label?}`.
- `sid`: 7 characters from `23456789abcdefghjkmnpqrstuvwxyz`. `key`: 22 characters (128 random bits).
- Sending the same value again is accepted without writing. A device may change its value every 6 seconds at most
  (survey answers that are still being given: see below).
- Bodies are limited to 2 KB (an `update` that carries a `pack`: 16 KB), so one `exclude` call carries up to about
  100 device ids.
- Errors: 400 `bad_request`, 403 `bad_key`, 404 `not_found` (also expired), 409 `closed`,
  413 `too_large`, 429 `too_fast`, 507 `full`.

### Teacher codes

A teacher code (20 characters, `js/teacher-code.js`) stays in the teacher's browsers. Three things are made from it with
HKDF: `id` (22 characters, the name of the place), `key` (43 characters, stored as its SHA-256 hash) and the key for
AES-GCM 256, which is never sent. What the parts hold and how two devices are brought together is up to the pages
(`js/sync-store.js`, `js/sync-merge.js`, `js/sync.js`).

- `parts`: `{<name>: "<encrypted text>"}`, names of 1–12 lower-case letters, at most 8 parts, base64url text of at most
  1,900,000 characters each and 3,000,000 together (else 413 `box_full`).
- `rev` goes up by one with every write. `write` says with `seen` which one the page has seen; when another device has
  written meanwhile, nothing is stored and 409 `changed` carries what `read` would give for `since: seen`. All parts of
  a write are stored or none.
- `by` is a random name (8–40 characters) for the write. `read` gives the names of the last ten, the newest first, so that
  a page whose reply got lost can tell that its write had arrived. `from` is 0 when `since` was beyond `rev` (the
  database was put back to an earlier state): then all parts come.
- Errors: 404 `no_box`, 403 `bad_key`, 409 `exists` (`create`), 410 `gone` with `why` (deleted by the teacher; the row stays
  for two years so that the teacher's other devices are told), 429 `too_fast`, 507 `full`.
- `old` (`{id, key}`, with `create`) is the place that the new one comes instead of, when a teacher makes the code anew. It
  is taken away in the same transaction (its devices get 410 `gone` with `why: "renewed"`), and its room counts for the new
  one. When it is gone already, nothing is made: 410 as well. So a page that is closed in the middle leaves one of the two
  places, never both.
- `rekey` may be sent again with the same `key` and `next` when its reply was lost. (The handouts' new keys are in the
  teacher's list before they are sent, so any of the teacher's devices can finish what one has begun.)

### Surveys

- `POST /v1/sessions` with `exp: "survey"` also takes `form`: the questions, checked and tidied by `cleanForm`
  in `js/survey/form.js` (at most 64 KB as JSON). A bad form answers 400 `bad_form` with `why` and `at` (the item id).
  The reply carries the tidied `form`.
- `GET /v1/sessions/{sid}` adds `form` without quiz answers, `pub_at`, and `opened` (below).
- `submit`: `value` is the answers as the JSON string that `checkAnswers(form, answers).value` makes
  (at most 8,000 characters). The server checks shapes, lengths, numbers and required questions
  (not the teacher's text patterns), and answers 400 `bad_answers` with `errors` (`{<id>: code}`).
  A quiz with `quiz.show: "submit"` takes one answer per device (a different one: 409 `locked`)
  and returns its answers as `key`.
- A survey's answers also arrive while they are given: `value` is then what `checkLive(form, answers, {at, no}).value`
  makes, `{">": "<section waited for, or nothing>~<number>", …}` with the questions answered so far (nothing is required
  yet; an answer that does not fit its question is left out). The server keeps the snapshot with the highest number: an
  older one that arrives late changes nothing (`same: true`, with `no`, the number of the one kept). There is no
  6-second gap for these, and at most 300 are stored per device (then 429 `too_many`). Whole answers take their place at
  once and stay. Quizzes, and forms with `send: "end"`, take whole answers only (400 `bad_answers`, `{"form":
  "no_partial"}`). All of these rules are `receive` in `js/survey/form.js`; the students' page sends with
  `survey/live.js` (one request at a time, 2 seconds apart).
- A section with `wait` in the form is one that students wait for. On the way into it their page sends the answers so
  far: `value` is then what `checkPart(form, answers, <section id>).value` makes, `{">": "<section id>", …}` with only
  the pages before that section. Whole answers take the place of such a part at once (without the 6 seconds, and also
  in a quiz that takes one answer); a part that arrives after them changes nothing (`same: true`). A part never gets
  the `key` of a quiz.
- `results` adds `opened` and `pub_at`, and `form` (with quiz answers) when `since` is 0.
- `form`: `was` is the form that was corrected, as the page knew it. When another page of the teacher has corrected it since
  then, nothing is stored, and 409 `changed` carries `{now, form}` as it is now; the page puts both together and sends that
  (`survey/edit.js`). Without `was`, the last one to send wins, as with the pages before version 0.7.
- `publish`: the class results students may see, made on the teacher's page by `studentView` in
  `js/survey/aggregate.js` (at most 48,000 characters as JSON; a new one at most every 2 seconds, else 429 `too_fast`).
  `opened`: the questions and the waiting sections the teacher opened (`{<id>: 1}`), and `keys: 1` for quiz answers.
- `view`: one database row per call; the results come only when they are newer than `since`. `opened` comes with every
  reply, so the page of a student who waits before a section asks with a very large `since` and gets only that.
- `summarize`: needs the `[ai]` binding (else 501 `no_ai`). Up to 300 answers of 500 characters,
  12,000 characters in all. 20 a day per survey and 100 a day for the server (429 `ai_limit` with `per`);
  a used-up daily allowance is 429 `ai_quota`; 502 `ai_failed` when no model answered usefully.
  Models are tried in order: `AI_MODEL` (if set), `@cf/mistralai/mistral-small-3.1-24b-instruct`, `@cf/openai/gpt-oss-20b`,
  `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, `@cf/meta/llama-3.1-8b-instruct-fast` (a model the account cannot use,
  or a retired one, is skipped). Workers AI retires models from time to time; check the catalog if summaries stop.
- `stimuli`: what was played in each question, and the right answers, from the teacher's notes (`memo`, 4,000 characters).
  The model gets the notes and the questions of the survey as it was handed out, never an answer of a student; nothing is
  stored. What it says is checked against the questions and the notes (`readReply` in `js/survey/stimulus.js`): the model
  has to copy the part of the notes that each text rests on, and a text that rests on nothing there, or on a part that is
  about another question, is left out. `fresh` has the words that are not in the notes, `unknown` the questions that are
  not in the survey. Same models, limits and errors as `summarize`.
- Body limits (bytes): `create` 80,000, `form` 160,000, `submit` 32,000, `publish` 160,000, `summarize` 64,000, `stimuli` 16,000, others 2,048
  (teacher codes: `create` and `write` 3,060,000).

# AGENTS.md — for AI agents working on this repository

This file is for agents that change the code (Claude Code, Codex, Copilot …). Agents that drive the survey editor
in a browser, or make surveys from the command line, read [survey/ai-guide.md](survey/ai-guide.md) instead.

## What this is

- MiniLab (聴覚心理学 ミニ実験サイト / Psychoacoustics Minilab): a static site (plain ES modules: no build step, no
  runtime dependencies) and a small Cloudflare Worker with D1
  (`server/`). The site is served by GitHub Pages: https://tsutchy011.github.io/psychoacoustics-minilab/ ; the
  Worker's address is in `config.js`.
- It is used in real classes: students answer on their phones, teachers hand out links. A push to `main` reaches the
  classes within a minute.
- Layout: see the README. Words for both languages are in `locales/`, `js/survey/i18n/` and `survey/i18n/`.

## Run and check

| Command | What |
|---|---|
| `npm test` | Unit tests (Node 18+, nothing to install): server, survey format, agent API, the Japanese and English words |
| `npm ci && npx playwright install chromium webkit` | Once: the tools for the browser tests (Playwright) |
| `npm run test:e2e` | Browser tests in Chromium and WebKit (the engine of Safari) in `tests/e2e/`, against the local server. `PW_CHANNEL=chrome npm run test:e2e` uses an installed Google Chrome |
| `npm run dev` or `node tools/dev-server.mjs [port] [--fake-ai]` | The pages and the Worker on this computer: http://127.0.0.1:8790/ (Python 3 runs the D1 stand-in; data in `tools/.dev/`, never the public server) |
| `node scripts/survey-cli.mjs …` | Check, combine, link and hand out surveys without a browser |

GitHub runs both test suites on every push and pull request ([.github/workflows/test.yml](.github/workflows/test.yml));
the result shows next to each commit. Deploying the Worker needs Node 22.12+ (`server/README.md`).

## Before you call a change done

1. `npm test` and `npm run test:e2e` pass. Never weaken, skip or delete a test to make it pass.
2. Open the pages you changed on the local server and look at them: Japanese and English, light and dark, and at
   phone width (375 px). Japanese must not break inside a word (below).
3. Behaviour that a browser shows gets a browser test (`tests/e2e/`); logic gets a unit test (`server/test/`).
   What you could only check by hand goes into the commit message, under "Test:".

## Conventions

- **Words:** every text people see is in both languages, with the same keys and the same `{names}`
  (`server/test/i18n.test.mjs` checks it). Japanese: the calm wording of a university lecture, technical terms as
  they are, no casual style. English: plain and short.
- **Japanese line breaks:** no word may break in the middle in any browser, Safari and iPhone included. Use
  `js/wrap-ja.js` (it joins phrases; WebKit gets `nowrap` spans) rather than breaks made by hand, and check at
  phone width.
- **Pages:** every HTML page has the icon, `theme-color` and a title that ends in the name of the site (`site.page` in
  `locales/`, also where a script writes the title); `server/test/pages.test.mjs` checks it.
- **Colours:** only those of `css/tokens.css`. What is filled and has words on it takes a pair made for it
  (`--navy-fill` with `--on-navy`, `--accent-fill` with `--on-accent`); `--navy` and `--accent` are for words, lines
  and marks. `server/test/colours.test.mjs` and `tests/e2e/colours.spec.mjs` check this, and that every word stands
  out in light and in dark.
- **No new runtime dependencies or build steps:** the pages are plain files that work as they are. Development
  tools (`devDependencies`) only where tests need them.
- **Agent-facing UI:** buttons and fields say what they act on (`aria-label`) and carry `data-testid`; keep both
  when you change a page. The page APIs for agents (`survey/agent.js` in the editor, `js/survey/results-agent.js`
  on the results page) are described in `survey/ai-guide.md`, in Japanese and English: change the guide with the
  code, and add tests to `server/test/agent.test.mjs`. To change the survey a teacher is editing, an agent uses
  `getDraft` → `update` (with `rev`); `load` replaces it with another survey.
- **What a browser keeps:** everything of a teacher is stored by way of `js/device.js` (`store` in `js/util.js` does it),
  so that nothing of it stays on a shared computer; its keys are in the pattern there. What should be the same on the
  teacher's other devices also needs a kind of item in `js/sync-store.js` and `js/sync-merge.js`; what students wrote
  is never shared. New keys go into the table of `privacy.html`.
- **Commits:** one topic each. Subject in snake_case (`added_…`, `fixed_…`); the body, in English, says what changed
  and why, and ends with "Test:" (what was run or checked).

## Data and privacy (change only with the maintainer)

- Students' names are not collected, and results are deleted after 30 days (`privacy.html`).
- The teacher's management link (`share.html#s=…&k=…`) holds a key. Never print it in logs, tests, issues or
  commits; it goes to the teacher only.
- A teacher code (教員コード, `teacher.html`) opens everything of that teacher: treat it like a management link. The
  server never gets the code, the key made from it for the encryption, or a readable word of the list
  (`js/teacher-code.js`; `tests/e2e/teacher-code.spec.mjs` checks it).
- Handing out (`distribute`, `survey-cli.mjs --publish`) makes real sessions on the public server: only when a
  teacher has explicitly asked for it.
- Secrets (`.dev.vars`, Cloudflare tokens) never go into the repository.

## Pushing and deploying

- A push to `main` publishes the site at once. Push, and deploy the Worker (`npx wrangler deploy`), only when the
  maintainer has said so; otherwise leave the work on a branch or in a pull request.
- People and agents may work in the same checkout at the same time: commit only the files of your change
  (`git add <paths>`, never `git add -A`), and leave other people's uncommitted files alone.

# MiniLab — Psychoacoustics Minilab

[![tests](https://github.com/Tsutchy011/psychoacoustics-minilab/actions/workflows/test.yml/badge.svg)](https://github.com/Tsutchy011/psychoacoustics-minilab/actions/workflows/test.yml)

Short hearing experiments for class. Students use their own phones; the class results appear on the teacher's screen as they arrive.

**Site:** https://tsutchy011.github.io/psychoacoustics-minilab/ (Japanese and English)

- **Two pages for teachers:** *Experiments* is the catalogue: try an experiment on the page your students will see, then use it in class. *My classes* keeps everything you made, by subject and week: drafts, what is open now, and past handouts of surveys, quizzes, lesson packs and experiments, each with the same buttons in the same places. A new browser starts with the catalogue; once something is there, *My classes* comes first (`#my` and `#catalog` open one of them directly). All the weeks of a term can be made at once; the empty ones to come stand in one line.
- **Hand out an experiment in two presses:** *Use in class* → *Make the QR code and hand out*. No sign-up. You get a QR code for the classroom screen and a link (with a ready-made notice) for Moodle or another LMS. One bar above every material goes between editing it, its QR code and its results.
- **No names collected.** Results are anonymous strings of numbers, deleted after 30 days (1–90, the teacher chooses).
- **Japanese and English** throughout.
- **Static site** (GitHub Pages) plus a **small Cloudflare Worker + D1** that holds class results ([server/README.md](server/README.md)).
- Works without the server too: students hand in their result text through your own form, and you paste what you collect to get the same chart.
- **Surveys and quizzes** (`survey/`): write questions in the same formats as Google Forms (short answer, paragraph, multiple choice, checkboxes, dropdown, linear scale, rating, grids, date, time, sections with jumps, quizzes), hand them out the same way and see the results counted live. Each answer reaches the results page as students give it, section by section or in the middle of one; the page tells how many have finished and how many are still answering. (A survey can also be set to send everything at the end, and quizzes are always sent and marked once, at the end.) Between two sections you can put a waiting page: students wait there, and their screens go on by themselves when you open the next section on the results page. The editor undoes one step at a time (⌘Z / Ctrl+Z), takes in questions from earlier surveys, and continues numbered labels ("No. 1", "No. 2" …). After handing out, *Edit* on the results page offers two ways: correct the wording (question texts, choices and so on) in place, or change the questions in a copy that gets a link of its own. For each question you choose "teacher only" or "students too"; written answers can be sorted with groups, frequent words, picked answers and an optional AI summary (Cloudflare Workers AI). Questions may carry synthesized tones, audio files, images or YouTube videos. AI agents can write a survey (or make one from templates of a set) and, when the teacher explicitly asks, hand it out: the editor's page API and WebMCP tools, or `scripts/survey-cli.mjs` without a browser ([survey/ai-guide.md](survey/ai-guide.md)).
- **Figures from the answers:** press *Make a figure* at a question, or choose questions on the *Figures* tab. The page offers the kinds that suit the answers: bars, columns, pie, stacked and centred stacked bars, heat map, histogram, dot plot, box and violin plots, means with SD, SE or 95% CI, change in each person, scatter plot, correlation table, word cloud. Then compare groups, count only some of the people, rename, reorder or mark items, and set headings, colours and the size of the letters; a statistical test can be added. Each figure comes with its result in sentences and a table of its numbers, moves with the answers that arrive, fills the window for the projector, and can be copied or saved (PNG, SVG, CSV). Before class it shows made-up numbers, marked as such, so that it can be set up in advance.
- **Results as a picture with words:** *Save summary (PNG)* on the results page puts the chart, the table, the result in sentences and how to read the chart into one picture. The sentences are made from the numbers; copy them, or rewrite them.
- **Pictures to hand out after class:** a survey is saved as one picture (PNG, SVG) for each section, in one or two columns, with what you choose under each figure; no figure has to be made before. Written answers stay out until you choose the question; then the words that two or more people wrote are drawn, or your categories. The results page of a lesson pack lists the pictures of its surveys and of its mini experiments apart from each other. Questions in a row with the same choices (eight sounds to name, say) get their figures at one press, and one style for all of them. Under each figure can stand what was played, in a line or two: paste the notes of the class and they are assigned to the questions, also with an AI (Cloudflare Workers AI, or any other to which you give the copied request), or write it while you make the survey. Students never see it on their answer pages (the format is in [survey/ai-guide.md](survey/ai-guide.md)).
- **Analyses by condition:** when an experiment was run as a survey, choose the condition (a large, medium or small pitch difference, say) and the right answer of each trial, and the results page shows the mean and SD per condition as a chart, a table and sentences. The settings can be pasted all at once, or written by an AI (copy the request, paste the reply; the format is in [survey/ai-guide.md](survey/ai-guide.md)).
- **Lesson packs** (`share.html#exp=pack`, `lesson.html`): one QR code (link) for a class's surveys and mini experiments. A new survey can be made on the spot, from the page of the pack. Students go through the steps under a stepper (with the heading you give it), each step's results reach its results page at once, and at the end everything goes to the class's reaction paper (a Google Form filled in in advance, or another page). Between two steps you can put a waiting page: students wait there while you explain, and their screens go on by themselves when you open the next step. Handouts of another browser are added by pasting their code or teacher URL. Class links hide the link back to the list of experiments. The catalogue has an example to try from the first step to the last (`lesson.html?preview=1`); it sends nothing.
- **Hand out again next year:** the teacher's browser keeps a copy of what was handed out (questions, the settings of figures and analyses by condition, the steps of lesson packs; no answers, no keys). *Hand out again* on *My classes* fills in the form as last time and makes new class codes. All copies can be saved to one file and read on another computer.
- **The same list on your other computers and phones** (teacher code, `teacher.html`): make a code of 20 characters, type it once on another device, and *My classes* (what you handed out, saved surveys, copies, settings of the results pages) is the same on all of them. No sign-up and no email address. The list is encrypted in the browser before it is stored; the code is never sent to the server. Everything goes on without a connection and is joined when there is one again; a survey that was changed on two devices stays in both versions. On a shared classroom computer the list is in one tab only, and is gone when you press *Finish*, close the tab, or do not use it for 2 hours. Nobody can restore a lost code, so write it down.

All 12 experiments are ready. Sound localization uses SADIE II HRIRs; SRM and the reverberation experiment have Japanese and English words.

## Try it on your computer

Needs Node.js 18+ and Python 3. Nothing to install (only the browser tests need Playwright, below).

```
node tools/dev-server.mjs      # pages + server at http://127.0.0.1:8790/
npm test                       # unit tests: server, survey format, agent API, words
node tools/dev-server.mjs 8790 --fake-ai   # try the AI summary buttons with stand-in replies
node scripts/survey-cli.mjs survey.json     # check a survey; --combine, --link, --publish --confirm (survey/ai-guide.md)
npm ci && npx playwright install chromium webkit   # once, for the browser tests (Playwright)
npm run test:e2e               # browser tests in Chromium and WebKit (PW_CHANNEL=chrome: your Google Chrome)
```

GitHub runs the tests for every push (the badge above). AI agents that change this code: see [AGENTS.md](AGENTS.md).

## Layout

| Path | What |
|---|---|
| `index.html` | *My classes* (`js/workspace-view.js`; what is kept and how it is sorted: `js/workspace.js`) and the catalogue of experiments (`js/home.js`); `?s=<code>` sends a student to the class experiment |
| `share.html` | Share & collect: QR code and link, responses, class chart, paste results; the results of surveys too; lesson packs (`js/pack-admin.js`). The bar above a material, here and in the survey editor: `js/item-bar.js`, `js/place.js` |
| `lesson.html` | A lesson pack for students: its steps, and the summary for the reaction paper (`js/lesson.js`, `js/lesson-bar.js`, `js/lesson-pack.js`); `?preview=1` is the example (`js/lesson-sample.js`) |
| `survey/` | Surveys and quizzes: `edit.html` (write and hand out), `index.html` (students answer, `answer.js`; how answers are sent while they are given: `live.js`; `?preview=1` shows a draft) |
| `js/survey/` | Survey format and checks (`form.js`), counting (`aggregate.js`), result drawing (`charts.js`), the teacher's panel and text tools; figures (`figure.js` settings and data, `figure-stats.js`, `figure-chart.js`, `figure-text.js`, `figure-card.js`, `figure-set.js`), one style for the questions with the same choices (`style-card.js`), pictures to hand out (`section-report.js`, `section-card.js`), what was played (`stimulus.js`, `stimulus-card.js`; for agents `results-agent.js`); analyses by condition (`analysis.js`, `analysis-*.js`) |
| `teacher.html` | The teacher code (`js/teacher.js`): make one, type it on another device, show, renew or delete it |
| `privacy.html` | How data is handled (operator from `config.js`) |
| `assets/icon.svg` | The icon (`favicon.svg` is a copy). `node tools/brand-images.mjs` makes the picture for home screens (`apple-touch-icon.png`) and the card for shared links (`ogp.png`) from it; the card's address is written out in `index.html`, so a copy of the site puts its own there |
| `assets/hrir/` | HRIRs of 24 horizontal directions (every 15°) from the SADIE II database (KU100), Apache-2.0 — see its README |
| `assets/speech/` | Word recordings for SRM and the reverberation experiment (Gemini TTS, Japanese and English), CC BY 4.0 — see its README |
| `experiments/<id>/` | One folder per experiment (`spec.js` reads results and defines the chart) |
| `js/` | Shared code: `i18n.js`, `stats.js`, `charts.js`, `qr.js`, `api.js`, `exp-client.js`; the results in words and as one picture (`class-report.js`, `report.js`, `result-words.js`), and those of a lesson pack (`pack-pictures.js`); icons, menus and small dialogs (`ui.js`). Where a browser keeps the teacher's things: `device.js`. The teacher code and the sync between devices: `teacher-code.js` (the code, encryption), `sync-store.js` (what is shared), `sync-merge.js` (how two devices are joined), `sync.js`, `sync-runner.js` (when), `sync-page.js`, `teacher-page.js` (on each page of the teacher), `shared-pc.js` |
| `css/` | `tokens.css` (colours, light and dark), `base.css`, one file per kind of page; `feel.css`: presses, opening and closing, movement (the experiments themselves do not load it) |
| `locales/` | Shared words (`ja.js`, `en.js`), *My classes* (`workspace.*.js`), the teacher code (`teacher.*.js`) |
| `config.js` | The results server address (`API_BASE`) |
| `server/` | Cloudflare Worker, D1 schema, tests, deploy guide |
| `tools/` | Local server and a D1 stand-in (Python SQLite) |
| `scripts/` | `survey-cli.mjs`: check, combine, link and hand out surveys from the command line (for AI agents and teachers) |
| `tests/e2e/` | Browser tests (Playwright): My classes; the survey editor, also with AI agents and open in two tabs; students' pages; results and figures; lesson packs; how the pages feel; a teacher code on two devices and on a shared computer |
| `AGENTS.md` | For AI agents that change the code: how to test, conventions, what needs the maintainer |

Licences: code MIT ([LICENSE](LICENSE)), text CC BY 4.0. Most sounds are made in the page as it runs; the files in `assets/` carry their own licence in their folder: `assets/speech/` (word recordings, CC BY 4.0) and `assets/hrir/` (SADIE II, © University of York, Apache-2.0).

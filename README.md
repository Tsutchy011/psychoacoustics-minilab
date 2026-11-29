# psychoacoustics-minilab

Short hearing experiments for class. Students use their own phones; the class results appear on the teacher's screen as they arrive.

**Site:** https://tsutchy011.github.io/psychoacoustics-minilab/ (Japanese and English)

- **Hand out an experiment in two presses:** *Share & collect* → *Create the link and QR code*. No sign-up. You get a QR code for the classroom screen and a link (with a ready-made notice) for Moodle or another LMS.
- **No names collected.** Results are anonymous strings of numbers, deleted after 30 days (1–90, the teacher chooses).
- **Japanese and English** throughout.
- **Static site** (GitHub Pages) plus a **small Cloudflare Worker + D1** that holds class results ([server/README.md](server/README.md)).
- Works without the server too: students hand in their result text through your own form, and you paste what you collect to get the same chart.

Status (2026-11-29): server done and tested; the share & collect screens work, and the class summaries match the class version (exp_class.html) number for number. All 12 experiment pages are moved (sound localization uses SADIE II HRIRs; SRM and the reverberation experiment have Japanese and English words).

## Try it on your computer

Needs Node.js 18+ and Python 3. Nothing to install.

```
node tools/dev-server.mjs      # pages + server at http://127.0.0.1:8790/
npm test                       # server tests
```

## Layout

| Path | What |
|---|---|
| `index.html` | Experiment list; `?s=<code>` sends a student to the class experiment |
| `share.html` | Share & collect: QR code and link, responses, class chart, paste results |
| `privacy.html` | How data is handled (operator from `config.js`) |
| `assets/hrir/` | HRIRs of 24 horizontal directions (every 15°) from the SADIE II database (KU100), Apache-2.0 — see its README |
| `assets/speech/` | Word recordings for SRM and the reverberation experiment (Gemini TTS, Japanese and English), CC BY 4.0 — see its README |
| `experiments/<id>/` | One folder per experiment (`spec.js` reads results and defines the chart) |
| `js/` | Shared code: `i18n.js`, `stats.js`, `charts.js`, `qr.js`, `api.js`, `exp-client.js` |
| `locales/` | Shared words (`ja.js`, `en.js`) |
| `config.js` | The results server address (`API_BASE`) |
| `server/` | Cloudflare Worker, D1 schema, tests, deploy guide |
| `tools/` | Local server and a D1 stand-in (Python SQLite) |

Licences: code MIT ([LICENSE](LICENSE)), text CC BY 4.0. Most sounds are made in the page as it runs; the files in `assets/` carry their own licence in their folder: `assets/speech/` (word recordings, CC BY 4.0) and `assets/hrir/` (SADIE II, © University of York, Apache-2.0).

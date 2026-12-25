# psychoacoustics-minilab（聴覚心理学ミニ実験）

[![tests](https://github.com/Tsutchy011/psychoacoustics-minilab/actions/workflows/test.yml/badge.svg)](https://github.com/Tsutchy011/psychoacoustics-minilab/actions/workflows/test.yml)

授業用の短い聴覚の実験です。学生が自分のスマホで実験をして、クラスの結果がその場で先生の画面に出ます。

**サイト：** https://tsutchy011.github.io/psychoacoustics-minilab/ （日本語・英語）

- **2回押すだけで配れる**：［配布・集計］→［配布用リンク・QRコードを発行］。登録はいりません。教室に映す QR コードと、Moodle などに貼るリンク（案内文ごとコピーできる）を同時に出します。
- **名前は集めない**：結果は匿名の数字だけで、30日（先生が1〜90日から選ぶ）たつと消えます。
- **日本語と英語**に対応。
- **静的なサイト**（GitHub Pages）と、結果を置く**小さなサーバー**（Cloudflare Workers ＋ D1、[server/README.ja.md](server/README.ja.md)）。
- サーバーなしでも使えます：学生が結果の文字列をリアペ等で提出し、集めたものを貼り付けると同じグラフになります。
- **アンケート・小テスト**（`survey/`）：Google フォームと同じ形式の質問（記述式・段落・ラジオボタン・チェックボックス・プルダウン・均等目盛・評価・グリッド・日付・時刻、セクションと分岐、採点）を作って同じように配り、結果をその場で集計します。セクションの間には待機画面を入れられます。学生はそこまでの回答を送信して待ち、教員が集計画面で次のセクションを開くと、学生の画面が自動で進みます。配布した後も、質問の構成は変えずに、文言（質問文・選択肢の文など）だけを集計画面から直せます。質問ごとに「教員のみ」「学生にも公開」を選べ、記述式は分類・よく使われた語・選んだ回答・AI 要約（Cloudflare Workers AI、任意）で整理できます。質問に合成音・音声ファイル・画像・YouTube 動画を付けられます。AI エージェントに、アンケートの作成（テンプレートセットからまとめることも）と、教員が明示的に頼んだときは配布まで任せられます（作成ページの API・WebMCP、ブラウザなしでは `scripts/survey-cli.mjs`。[survey/ai-guide.md](survey/ai-guide.md)）。
- **授業パック**（`share.html#exp=pack`・`lesson.html`）：この回のアンケートとミニ実験を、学生用リンク1本にまとめて配ります。学生はステッパー（見出しは自由に決められます）に沿ってステップを進め、各ステップの結果はすぐに集計画面へ反映されます。最後に、すべての結果をまとめて授業のリアペ（事前入力した Google フォーム、またはほかの提出ページ）に送ります。ステップの間には待機ページを入れられます。説明のあいだ学生はそこで待ち、教員が次のステップを開くと、学生の画面が自動で進みます。別のブラウザで配布したものは、参加コードか管理URLを貼り付けて追加できます。授業用のリンクで開いた学生画面には「← 実験一覧」を出しません。トップページの［見本を試す］（`lesson.html?preview=1`）で、最初のステップからリアペまでの学生の画面を、何も送信せずに試せます。
- **翌年も使い回せる**：配布したもの（アンケートの質問、授業パックの構成、設定）の控えを、教員のブラウザに自動で残します（学生の回答と管理キーは含みません）。トップページの［もう一度配る］で、前回の内容が入った作成画面から、新しい参加コードで配布できます。控えは1つのファイルに保存して、ほかのPCで読み込めます。

いまの状態（2026-11-29）：サーバーはでき、テストも通っています。配布・集計の画面は動き、クラスの集計は今のページ（exp_class.html）と数値が一致することを確かめました。実験ページは12すべてを移しました（音源定位は SADIE II の頭部伝達関数、SRM と語音了解度は日英の単語音声で動きます）。

## 手元で試す

Node.js 18 以上と Python 3 があれば、何も入れずに動きます（ブラウザの自動テストだけは Playwright を入れます。下を参照）。

```
node tools/dev-server.mjs      # ページとサーバー：http://127.0.0.1:8790/
npm test                       # 自動テスト：サーバー・アンケートの形式・エージェント用 API・日英の文言
node tools/dev-server.mjs 8790 --fake-ai   # AI 要約のボタンを試験用の返事で試す
node scripts/survey-cli.mjs survey.json     # アンケートの検証。--combine・--link・--publish --confirm も（survey/ai-guide.md）
npm ci && npx playwright install chromium webkit   # 初回だけ：ブラウザの自動テストの道具（Playwright）
npm run test:e2e               # ブラウザの自動テスト（Chromium と WebKit。PW_CHANNEL=chrome で手元の Google Chrome）
```

テストは push のたびに GitHub でも自動で走ります（上のバッジ）。このコードを直す AI エージェント向けの説明は [AGENTS.md](AGENTS.md) にあります。

ライセンス：プログラムは MIT（[LICENSE](LICENSE)）、説明文は CC BY 4.0。音の多くはページの中でその場で合成します。`assets/` の中の音とデータは、フォルダごとにライセンスを置いています：`assets/speech/`（単語の音声、CC BY 4.0）と `assets/hrir/`（SADIE II の水平面24方向、© University of York、Apache 2.0）。データの扱いは privacy.html に書いています。

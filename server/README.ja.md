# 結果を集めるサーバー（Cloudflare）

English: [README.md](README.md)

学生のスマホから届いた実験の結果（「8,12,16,20,14,10,8,22,15,11」のような数字の並び）を、
先生の画面にわたすだけの小さなプログラムです。Cloudflare（クラウドフレア）の Workers と
D1 というしくみの上で動きます。

実験のページ（GitHub Pages）は、このサーバーがなくても使えます。
サーバーが要るのは、授業中にクラスの結果をその場で集めるときだけです。

## 保存するもの・しないもの

| 保存するもの | 保存しないもの |
| --- | --- |
| 配った回ごとに：実験の種類、先生が入れた題名と言葉（日本語か英語）、授業のフォームへのリンク（入れたときだけ）、受付中かどうか、消える日 | 名前、学籍番号、メールアドレス |
| 先生用の鍵を変換した値（SHA-256）。鍵そのものは置きません | IP アドレス、ブラウザの種類、位置 |
| スマホごとに：その回のためだけにブラウザが作った番号、結果の数字の並び、届いた時刻 | 音や録音（残響時間のページの録音は、スマホの外に出ません） |
| アンケート・小テストでは：先生が作った質問、学生の回答（選択・数値・記述）、先生の集計画面が作った「学生に見せる集計」 | |
| AI 要約を使った回数（日ごと・アンケートごと。上限の確認用） | AI に送った回答そのもの（その場で処理するだけです） |

- 配ってから30日たつと消えます（先生が1〜90日から選べます）。先生が消せば、その場で消えます。
  期限が来たものは、毎日1回の自動の処理で消します。
- 通信の記録（ログ）は `wrangler.toml` で切ってあります。プログラムも、届いた中身や鍵、IP アドレスを書き残しません。

## 費用

Cloudflare の無料プランの範囲で動くように作っています。無料プランの1日の上限（2026年11月に確認）は、
リクエスト10万回、D1 の読み出し500万行、書き込み10万行、保存は合わせて5 GB です。
40人のクラス1回で、リクエスト約300回、書き込み約120行、読み出し約1万行なので、1日に300クラスほどまで使えます。
上限に届くと、その日（日本時間の朝9時まで）はサーバーが答えなくなります。

アンケートで「学生にも公開」の質問があると、回答した学生の画面が数秒から30秒ごとに集計を取りに来ます。
40人で10分ほど開いていると、リクエストは1クラスあたり1,000〜2,000回ほど増えます。
AI 要約（Workers AI）は無料プランで1日 10,000 Neurons までで、このサーバーは1日100回、1つのアンケートにつき20回までに抑えています。
無料プランのままなら、使い切ってもその日は AI のボタンが使えなくなるだけで、料金はかかりません。

## まず自分のパソコンで試す（アカウントは要りません）

ターミナルで、このリポジトリのいちばん上のフォルダに移って、次のコマンドを打ちます。

```bash
node tools/dev-server.mjs
```

ブラウザで http://127.0.0.1:8790/ を開きます。サイトと、このサーバーと同じプログラムが、
パソコンの中だけで動きます（結果は `tools/.dev/minilab.sqlite` に入ります）。
要るのは Node.js（18 以上）と Python 3 だけで、ほかに何も入れません。
Windows などで Python の名前が `python3` でないときは、先に `PYTHON=python` を設定してください。

- `http://127.0.0.1:8790/__dev/fail?n=3` … 次の3回の送信をわざと失敗させます（送り直しの確かめ用）
- `http://127.0.0.1:8790/__dev/delay?ms=3000` … 返事を3秒遅らせます（`ms=0` で元に戻ります）
- `http://127.0.0.1:8790/__dev/reset` … パソコンの中の結果を全部消します

プログラムの確かめ（テスト）は `npm test` です。
アンケートの［AIで要約］［AIで分類］を手元で試すときは `node tools/dev-server.mjs 8790 --fake-ai` で起動します（中身のない試験用の返事が返ります）。

## インターネットに出す（15分ほど）

用意するもの：Node.js（https://nodejs.org/ の「LTS」と書かれたもの。wrangler には 22.12 以上が要ります（2026年11月の時点）。手元で試すだけなら 18 以上で動きます）と、GitHub Pages のサイトのアドレス。
ターミナル（Mac は「ターミナル」、Windows は「PowerShell」）を開き、次の順に進めます。
コマンドは、どれもこの `server` フォルダの中で打ちます。

1. **Cloudflare のアカウントを作る**（ご自身で）：https://dash.cloudflare.com/sign-up
2. **このフォルダに移る**：`cd psychoacoustics-minilab/server`
3. **ログインする**：`npx wrangler login`
   はじめてのときは、Cloudflare の公式の道具（wrangler）を入れてよいか聞かれるので、`y` を押します。
   ブラウザが開いたら、許可のボタンを押します。
4. **保管庫（データベース）を作る**：`npx wrangler d1 create minilab`
   表示された `database_id` の値を、`wrangler.toml` の `database_id` に入れます（このリポジトリには、作者のサーバーの値が入っています）。
5. **表を作る**：`npx wrangler d1 execute minilab --remote --file schema.sql`
6. **自分のサイトを登録する**：`wrangler.toml` の `ALLOWED_ORIGINS` を、自分の GitHub Pages のアドレスにします（今は作者のサイトのアドレスです）。
   例：`https://your-name.github.io`（後ろにフォルダ名や `/` はつけません）
7. **動かす**：`npx wrangler deploy`
   `https://psychoacoustics-minilab.（あなたの名前）.workers.dev` のようなアドレスが表示されます。
8. **動いているか確かめる**：ブラウザで `https://…workers.dev/v1/health` を開きます。
   `{"ok":true,"version":"0.2.0"}` と出れば動いています。
9. **サイトとつなぐ**：リポジトリのいちばん上にある `config.js` の `API_BASE` に、7 のアドレスを書きます。
   GitHub に push すると、数分で GitHub Pages に反映されます。

`wrangler.toml` やプログラムを書きかえたときは、もう一度 `npx wrangler deploy` を打ちます。

### アンケート機能を足したときの更新（すでに動かしている場合）

1. `npx wrangler d1 execute minilab --remote --file schema.sql`（新しい表 `surveys` と `ai_uses` を作ります。今ある表と結果はそのままです）
2. `npx wrangler deploy`（`wrangler.toml` の `[ai]` で AI 要約が使えるようになります。使わないときは、その2行を消してから deploy します）

### 上限を変えるとき

`wrangler.toml` の `[vars]` で変えられます：`MAX_DEVICES`（1回に送れるスマホの数、500）、
`CREATE_PER_MIN`（全員あわせて1分間に配れる回数、60）、`MAX_SESSIONS`（同時に残せる回の数、2万）、
`AI_PER_SURVEY`（1つのアンケートで1日に使える AI 要約の回数、20）、`AI_PER_DAY`（サーバー全体で1日に使える回数、100）。
コメントにしてある `[[ratelimits]]` を生かすと、Cloudflare の回数制限のしくみ（同じ接続元から1分に10回まで）に切りかわります。
なくても動きます。使えるかどうかは、Cloudflare の管理画面で確かめてください。

## 全部を消すとき

```bash
npx wrangler delete
```

```bash
npx wrangler d1 delete minilab
```

1つめでプログラムが、2つめで保管庫と中の結果が、すべて消えます。

## うまくいかないとき

- ページに「サーバーにつながりません」と出て、ブラウザの開発ツールに CORS と出る：
  `ALLOWED_ORIGINS` がページのアドレスと1文字でも違っています。直してから `npx wrangler deploy` を打ちます。
- `npx: command not found` と出る：Node.js がまだ入っていません。
- `Wrangler requires at least Node.js v22.12.0` と出る：Node.js が古いままです。https://nodejs.org/ の LTS を入れ直すか、Homebrew なら `brew install node@24` のあと、wrangler のコマンドの前に `PATH="/opt/homebrew/opt/node@24/bin:$PATH"` をつけて打ちます（例：`PATH="/opt/homebrew/opt/node@24/bin:$PATH" npx wrangler login`）。
- `D1_ERROR: no such table` と出る：5 の「表を作る」がまだです。

呼び口（API）の細かい決まりは、[README.md](README.md) の「API」の節にあります。

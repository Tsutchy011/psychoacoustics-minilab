# アンケート・小テストの JSON 形式（AI 向けガイド）

聴覚心理学の授業用サイト「MiniLab（聴覚心理学 ミニ実験サイト）」のアンケート作成ページに取り込む、アンケート・小テスト・テンプレートセットの JSON 形式です。AI（チャットまたはエージェント）がこのガイドを読んで JSON を作成し、教員がそれを作成ページに取り込みます。

- 作成ページ：https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html
- このガイド：https://tsutchy011.github.io/psychoacoustics-minilab/survey/ai-guide.md
- English version: [English](#english)

## 目的

授業のリアクションペーパー（リアペ）・アンケート・小テストを、AI に下書きしてもらうための形式です。質問の形式は Google フォームと同じ（ラジオボタン、チェックボックス、均等目盛、グリッドなど）で、さらに、ページ上で合成する純音を質問に付けられます。学生はスマートフォンなどで回答し、結果は教員の集計画面にリアルタイムで表示されます。

## 取り込み方

1. AI に作成を依頼し、返答をコピーします。```json ブロックの前後に文章があっても、そのまま貼り付けて構いません。
2. 作成ページで［開く・取り込む］→［AI・テキストから一括取り込み］を開き、返答を貼り付けます。
3. アンケート1つは下書きとして、テンプレートセットはテンプレートセットとして取り込まれます。問題がある場合は、問題の箇所（例：「3問目（音の高さ）：answer の "C" が options にありません。」）と、AI に修正を依頼するための文が表示されます。

## 出力の規則

- 返答は JSON のみとし、1つの ```json ブロックに入れてください。JSON の前後に説明を書かないでください。
- 項目名（キー）は下の表のとおり英語で書き、質問文・選択肢などの本文は依頼と同じ言語で書いてください。
- 下の表にない項目は使わないでください（取り込み時に無視されます）。既定値でよい項目は省略できます。
- 選択肢・行・列は文字列の配列で書き、採点する質問の正答は、その文字列のとおりに書いてください（番号は使いません）。
- 画像・音声・動画の URL は、実在が確実な公開 URL だけを使ってください。URL を推測で作らないでください。

## アンケートの形

```
{ "schemaVersion": 1, "title": "タイトル", "description": "説明", "quiz": false, "questions": [ … ] }
```

| 項目 | 値 | 既定 | 説明 |
|---|---|---|---|
| `schemaVersion` | 1 | 1 | 形式の版。常に 1。 |
| `title` | 文字列 | "" | アンケートのタイトル（200字まで）。 |
| `description` | 文字列 | "" | 説明（1500字まで、改行可）。 |
| `quiz` | `false` / `true` / `{"show": "submit"}` / `{"show": "teacher"}` | `false` | 採点する小テストにする場合は `true`。正答・得点は、教員が集計画面で公開したときに学生に表示されます。`{"show": "submit"}` は送信直後に表示します（`{"show": "teacher"}` は `true` と同じ）。 |
| `send` | `"each"` / `"end"` | `"each"` | 回答の届き方。`"each"` は、学生が1問答えるたびに教員の集計画面へ届きます。`"end"` は、学生が最後に［回答を送信］を押したときにまとめて届きます。小テストは常にまとめて届くため、指定は不要です。 |
| `questions` | 配列 | （必須） | 質問と、質問以外の項目を表示順に並べます（合わせて60個まで）。 |

## 質問に共通の項目

| 項目 | 値 | 既定 | 説明 |
|---|---|---|---|
| `type` | 下の一覧 | （必須） | 質問の形式。 |
| `title` | 文字列 | "" | 質問文（200字まで）。 |
| `description` | 文字列 | "" | 補足（1500字まで、改行可）。 |
| `required` | `true` / `false` | `false` | 回答を必須にする。 |
| `visibility` | `"teacher"` / `"live"` / `"after"` | short・paragraph は `"teacher"`、ほかは `"live"` | クラスの集計結果を誰が見るか（下の「結果の公開」）。 |
| `stimulus` | 文字列（グリッドは `{"行の文字列": "説明", …}` も可） | なし | どんな音だったか（300字まで、1〜2行）。下の「音の説明」。 |
| `tones`・`gap` | 下の「純音」 | なし | ページ上で合成する純音。 |
| `image`・`alt` | https の URL・文字列 | なし | 質問に添える画像と、その代替テキスト（200字まで）。 |
| `audio` | https の URL | なし | 質問に添える音声ファイル（mp3・m4a・wav など）。 |
| `video` | YouTube の URL | なし | 質問に添える動画。 |
| `answer`・`points`・`explain` | 下の「採点」 | なし | 正答・配点・解説（`quiz` が `true` のとき）。 |

1つの質問に添えられるのは、`tones`・`image`・`audio`・`video` のうち1つです。

### 音の説明（stimulus）

その質問で学生に聴かせる音（教員が教室で流す音や、`tones`・`audio` の音）を、1〜2行で説明します。授業後に、結果の図と、学生に配る画像の中に「どんな音だったか」として入ります。

- **回答中の学生には表示されません。** 正答にあたる内容（「水を注ぐ音」など）を書いてかまいません。
- 教員の依頼やメモに、音の内容が書かれているときだけ書いてください。推測で補わないでください。
- 行ごとに違う音を流すグリッドでは、`"stimulus": {"1番": "純音（1000 Hz）", "2番": "純音の途中に雑音を重ねたもの"}` のように、行の文字列ごとに書きます。
- 質問の `description` は学生が回答中に読む文です。流す音の中身は、`description` ではなく `stimulus` に書いてください。
- 配布した後は、結果の画面でも入力・修正できます（後の「音の説明と正解の入力（結果の画面）」）。

## 質問の形式（type）

| type | 名称 | 形式ごとの項目 |
|---|---|---|
| `"radio"` | ラジオボタン（1つ選ぶ） | `options`、`other`、`shuffle` |
| `"dropdown"` | プルダウン | `options`、`shuffle` |
| `"checkbox"` | チェックボックス（いくつでも選ぶ） | `options`、`other`、`shuffle`、`min`、`max` |
| `"short"` | 記述式（短い回答、300字まで） | `validation` |
| `"paragraph"` | 段落（2000字まで） | `validation` |
| `"scale"` | 均等目盛 | `min`、`max`、`minLabel`、`maxLabel` |
| `"rating"` | 評価（星など） | `levels`、`icon` |
| `"grid"` | 選択式（グリッド：各行で1つ選ぶ） | `rows`、`columns`、`shuffle`、`oncePerColumn`、`resultOrder`、`resultLabels` |
| `"checkgrid"` | チェックボックス（グリッド） | `rows`、`columns`、`shuffle`、`resultOrder`、`resultLabels` |
| `"date"` | 日付 | `includeYear`、`includeTime` |
| `"time"` | 時刻 | `duration` |
| `"section"` | セクション（ここで改ページ） | `title`、`description`、`wait`、`waitNote` |
| `"text"` | タイトルと説明 | `title`、`description` のみ |
| `"image"` | 画像 | `image`（https の URL）、`alt`、`title`、`description` |
| `"video"` | 動画 | `video`（YouTube の URL）、`title`、`description` |

`section`・`text`・`image`・`video` は質問ではない項目で、`required`・`visibility`・採点の項目は使いません。

## 形式ごとの項目

| 項目 | 使う形式 | 値 | 既定 | 説明 |
|---|---|---|---|---|
| `options` | radio・dropdown・checkbox | 文字列の配列 | （必須） | 選択肢（40個まで、各200字まで）。同じ文字列は1つにまとめられます。 |
| `other` | radio・checkbox | `true` / `false` | `false` | 「その他（記述）」を追加する。 |
| `shuffle` | radio・dropdown・checkbox・grid・checkgrid | `true` / `false` | `false` | 選択肢（グリッドは行）の順序をシャッフルする。 |
| `min`・`max` | checkbox | 整数 | なし | 選べる数の下限・上限（1〜選択肢の数。「その他」も1つと数えます）。 |
| `min`・`max` | scale | `min`：0 か 1、`max`：2〜10 | 1・5 | 目盛の両端の値。 |
| `minLabel`・`maxLabel` | scale | 文字列 | なし | 両端のラベル（60字まで）。 |
| `levels` | rating | 3〜10 | 5 | 段階の数。 |
| `icon` | rating | `"star"` / `"heart"` / `"thumb"` | `"star"` | アイコン。 |
| `rows`・`columns` | grid・checkgrid | 文字列の配列 | （必須） | 行（20個まで）と列（10個まで）。 |
| `oncePerColumn` | grid | `true` / `false` | `false` | 各列を1回だけ選べるようにする。 |
| `resultOrder` | grid・checkgrid | 整数の配列 | なし | 集計だけ別の順に並べる：`rows` の各行が、集計で何番めに来るか（1〜行の数を1回ずつ、行と同じ数）。学生は `rows` の順に答えます。例：教室で番号を1番から順に読み上げ、中身（刺激の段階）はばらばらの順に流すとき、集計を段階の順に並べる。 |
| `resultLabels` | grid・checkgrid | 文字列の配列 | なし | 集計での行の名前（1番めから順に、行と同じ数）。集計には、学生が答えた行の名前も（　）で添えます。 |
| `includeYear`・`includeTime` | date | `true` / `false` | `true`・`false` | 年を含める・時刻を含める。 |
| `duration` | time | `true` / `false` | `false` | 経過時間（時間：分：秒）の回答にする。 |
| `wait` | section | `true` / `false` | `false` | このセクションの前に待機画面を入れる。学生は［送信して次へ］を押して待ち（ここまでの回答は、このとき集計画面に届きます）、教員が集計画面で［セクション n を開く］を押すと、学生の画面が自動で進みます。授業でスライドの説明などをはさむとき用。 |
| `waitNote` | section | 文字列 | なし | 待機画面に表示する、学生へのひとこと（120字まで。`wait` が `true` のときのみ）。 |
| `validation` | short・paragraph | 下の「回答の検証」 | なし | 回答の条件。 |

`min` と `max` は、checkbox では選べる数、scale では目盛の両端の値です。

## 回答の検証（validation）

| 書き方 | 使う形式 | 意味 |
|---|---|---|
| `{"number": {"min": 0, "max": 100, "integer": true}}` | short | 数値（`min`・`max`・`integer` はどれも任意）。 |
| `{"length": {"min": 10, "max": 200}}` | short・paragraph | 文字数（`min`・`max` のどちらか、または両方）。 |
| `"email"` | short | メールアドレスの形式。 |
| `"url"` | short | URL の形式。 |
| `{"regex": "^[0-9]{7}$"}` | short・paragraph | 正規表現（JavaScript、200字まで）。 |
| `"message"` | 上のどれにも追加可 | 条件に合わないときに表示する文（200字まで）。例：`{"length": {"max": 200}, "message": "200字以内で書いてください"}` |

## 採点（quiz が true のとき）

採点できる形式は radio・dropdown・checkbox・short・grid・checkgrid です。paragraph・scale などに `answer` を書いても採点されません。

| 項目 | 値 | 既定 | 説明 |
|---|---|---|---|
| `answer` | 下の表 | なし | 正答。選択肢・行・列は、`options`・`rows`・`columns` に書いた文字列のとおりに書きます。 |
| `points` | 0〜100 の整数 | 1 | 配点。 |
| `explain` | 文字列 | なし | 解説（1000字まで）。正答とあわせて学生に表示されます。 |

| type | answer の書き方 |
|---|---|
| radio・dropdown | `"選択肢の文字列"` |
| checkbox | `["正解の選択肢", "正解の選択肢"]`（選択がすべて一致した場合のみ正解） |
| short | `"正答"` または `["認める回答", …]`（20個まで。全角・半角、大文字・小文字、ひらがな・カタカナ、前後の空白は区別しません） |
| grid | `{"行の文字列": "列の文字列", …}` |
| checkgrid | `{"行の文字列": ["列の文字列", …], …}` |

## 純音（tones）

ページ上で合成する純音（サイン波）を質問文の下に置き、学生は再生ボタンで聞きます。どの形式の質問にも付けられます。

| 項目 | 値 | 既定 | 説明 |
|---|---|---|---|
| `tones` | 音の配列（6音まで） | なし | 順に再生します。 |
| `freq` | 20〜20000 | （必須） | 周波数（Hz）。 |
| `ms` | 20〜5000 | 500 | 長さ（ms）。 |
| `db` | −60〜0 | −20 | レベル（dB）。端末の最大出力を 0 dB とした値です。 |
| `label` | 文字列 | なし | 音の名前（20字まで。例："A"）。再生中の音を示します。 |
| `gap` | 0〜3000 | 400 | 音と音の間隔（ms）。`tones` と同じ階層（質問）に書きます。 |

例：`"tones": [{"freq": 1000, "ms": 500, "db": -20, "label": "A"}, {"freq": 1050, "ms": 500, "db": -20, "label": "B"}], "gap": 500`

## 結果の公開（visibility）

| 値 | 意味 |
|---|---|
| `"teacher"` | 教員のみ（記述式の既定）。 |
| `"live"` | 学生も、回答を送信した直後にクラスの集計を見られる（選択式などの既定）。 |
| `"after"` | 教員が集計画面で公開したときに、学生も見られる。予想を尋ねる質問に適しています。 |

記述式の回答そのものは、どの設定でも学生には表示されません。

## 上限

- 質問と項目は、合わせて60個まで。アンケート全体（取り込み後の形）で約64 KB（UTF-8）まで。
- 選択肢は40個まで、グリッドは行20個・列10個まで、純音は6音まで、short の正答は20個まで。
- 文字数：title 200字、description 1500字、選択肢・行・列 200字、explain 1000字、minLabel・maxLabel 60字、純音の label 20字。長すぎる文字列は切り詰められます。

## テンプレートセット

複数回分のアンケート（たとえば、講義の各回のリアペ）を1つの JSON にまとめる形です。

```
{ "schemaVersion": 1, "set": "セットの名前", "templates": [ { "name": "第1回", "title": "…", "questions": [ … ] }, … ] }
```

| 項目 | 値 | 説明 |
|---|---|---|
| `schemaVersion` | 1 | 常に 1。 |
| `set` | 文字列 | セットの名前（80字まで）。例：「音響音声学のリアペセット」。 |
| `templates` | 配列 | テンプレート（40個まで）。 |
| `name` | 文字列 | 各テンプレートの名前（80字まで）。そのほかは「アンケートの形」と同じ `title`・`description`・`quiz`・`send`・`questions` です。 |

## 例

### 例1：小テスト（解説つき、純音の質問を含む）

```json
{
  "schemaVersion": 1,
  "title": "第3回 小テスト：音の物理",
  "description": "全4問です。教科書やノートを見ずに答えてください。",
  "quiz": true,
  "questions": [
    {
      "type": "radio",
      "title": "1 kHz の純音の周期はどれですか。",
      "required": true,
      "options": ["0.1 ms", "1 ms", "10 ms", "100 ms"],
      "answer": "1 ms",
      "points": 1,
      "explain": "周期は周波数の逆数です。1 / 1000 Hz = 0.001 s = 1 ms。"
    },
    {
      "type": "checkbox",
      "title": "水平面の音源定位の手がかりを、すべて選んでください。",
      "options": ["両耳間時間差（ITD）", "両耳間レベル差（ILD）", "音の高さ", "音の長さ"],
      "answer": ["両耳間時間差（ITD）", "両耳間レベル差（ILD）"],
      "points": 2,
      "explain": "水平面の定位には、主に ITD と ILD が使われます。"
    },
    {
      "type": "short",
      "title": "音圧レベルの単位を答えてください。",
      "answer": ["dB", "デシベル"],
      "explain": "音圧レベルなどのレベルは、デシベル（dB）で表します。"
    },
    {
      "type": "radio",
      "title": "2つの音を続けて再生します。高く聞こえたのはどちらですか。",
      "description": "音量を下げてから再生してください。",
      "tones": [
        { "freq": 1000, "ms": 500, "db": -20, "label": "A" },
        { "freq": 1050, "ms": 500, "db": -20, "label": "B" }
      ],
      "gap": 500,
      "options": ["A", "B", "同じ"],
      "answer": "B",
      "visibility": "after",
      "stimulus": "純音 A（1000 Hz）と B（1050 Hz）",
      "explain": "B は 1050 Hz で、A（1000 Hz）より周波数の高い音です。"
    }
  ]
}
```

### 例2：授業のふりかえり（アンケート）

```json
{
  "schemaVersion": 1,
  "title": "第3回 授業のふりかえり",
  "description": "名前は書かないでください。1分ほどで終わります。",
  "quiz": false,
  "questions": [
    {
      "type": "scale",
      "title": "今日の内容は、どのくらい理解できましたか。",
      "required": true,
      "min": 1,
      "max": 5,
      "minLabel": "まったく理解できなかった",
      "maxLabel": "よく理解できた"
    },
    {
      "type": "checkbox",
      "title": "難しかったところを選んでください（いくつでも）。",
      "options": ["用語", "グラフの読み方", "実験の手順"],
      "other": true
    },
    {
      "type": "radio",
      "title": "次回の実験で、自分の結果は教科書の値と比べてどうなると思いますか。",
      "options": ["ほぼ同じ", "大きくなる", "小さくなる"],
      "visibility": "after"
    },
    {
      "type": "paragraph",
      "title": "質問や感想があれば書いてください。",
      "validation": { "length": { "max": 400 } }
    }
  ]
}
```

### 例3：テンプレートセット（2回分）

```json
{
  "schemaVersion": 1,
  "set": "聴覚心理学のリアペセット",
  "templates": [
    {
      "name": "第1回",
      "title": "第1回 授業のふりかえり",
      "questions": [
        {
          "type": "scale",
          "title": "今日の内容は、どのくらい理解できましたか。",
          "min": 1,
          "max": 5,
          "minLabel": "まったく",
          "maxLabel": "よく理解できた"
        },
        { "type": "paragraph", "title": "質問や感想があれば書いてください。" }
      ]
    },
    {
      "name": "第2回 小テスト",
      "title": "第2回 小テスト",
      "quiz": { "show": "submit" },
      "questions": [
        {
          "type": "radio",
          "title": "音の大きさ（ラウドネス）の単位はどれですか。",
          "options": ["sone", "mel", "Hz"],
          "answer": "sone",
          "explain": "ラウドネスの単位はソーン（sone）です。mel は音の高さ、Hz は周波数の単位です。"
        }
      ]
    }
  ]
}
```

## 取り込み時の扱い（参考）

- JSON の前後の文章、```json の囲み、配列やオブジェクトの最後の余分なコンマ、“ ” のような引用符は、取り込み時に補正されます。
- `multiple_choice`（→ `radio`）や `choices`（→ `options`）のような別名も読み取りますが、上の名前を使ってください。
- 表にない項目は無視され、取り込み時にその旨が表示されます。
- この形式のほか、作成ページで保存したファイルのデータ（`items` を持つ形式）も取り込めます。

## AI エージェントから直接操作する

ブラウザを操作できる AI エージェントは、上の JSON を作成ページに直接取り込み、教員から頼まれた場合は配布リンクまで作れます。ブラウザを使わないエージェントは、次の節の CLI か、サーバーへの送信で同じことができます。

守ること：

- **配布（学生用のリンクと QR コードの作成）は、教員から「配布リンクまで作って」のように明示的に頼まれたときだけ**行います。呼ぶときは `confirm: true` を付けます。
- **教員用の管理リンク（`teacherUrl`）は鍵を含みます。教員にだけ伝え**、学生向けの投稿・公開の場所・リポジトリのファイルには書きません。学生に渡すのは `studentUrl` と参加コード（`shareText`）だけです。
- **編集中のアンケートを直すときは `getDraft()` → `update()`** を使います。`load` は別のアンケートへの入れ替えです。
- 削除は教員が行います。保存していない変更がある下書きは、教員の了承を得て `force: true` を指定したときだけ置き換わります（置き換えた後も、ページの［元に戻す］で戻せます）。

### 1. ページの API（`window.psychoacousticsSurvey`）

作成ページを開いたブラウザでスクリプトを実行できるエージェント（ブラウザ拡張、Playwright、開発者ツールなど）は、次の関数を呼べます。どれも Promise を返します。

| 関数 | 内容 |
|---|---|
| `help()` | 関数の一覧、守ること、ガイドの URL |
| `format({ kind, lang })` | 書き方の説明（［AI用プロンプトをコピー］と同じ文）。`kind`: `"form"` または `"set"` |
| `getDraft()` | 編集中のアンケート（作成ページの形式、`form`）、その版を表す `rev`、配布できない理由（`problems`）、未保存の変更があるか（`unsaved`）、保存したアンケート（`saved`） |
| `update(form, { rev })` | 編集中の下書きを、その場で直します。`getDraft()` の `form` を直して、`rev` といっしょに渡します。保存したアンケートとのつながり・配布の設定はそのままです（下の「編集中のアンケートを直す」） |
| `validate(survey)` | 取り込んだ場合の内容、または問題の箇所（下書きは変わりません） |
| `load(survey, { mode, force, combine, select, title })` | 下書きに取り込みます。`mode`: `"replace"`（既定。別のアンケートに入れ替えます）、`"append"`（後ろに追加）、`"update"`（`update` と同じ）。テンプレートセットはテンプレートセットとして保存されます。`combine` に `"section"` か `"single"` を付けると、選んだテンプレートを1つのアンケートにまとめて取り込みます（下の「テンプレートセットを1つにまとめる」） |
| `check()` | 配布の前のチェック |
| `listSaved()` | このブラウザに保存したアンケート（科目ごと） |
| `saveToBrowser({ subject, asNew })` | 下書きをこのブラウザの科目に保存します（科目がなければ作られます。1科目100件まで） |
| `openSaved(id, { force })` | 保存したアンケートを下書きとして開きます |
| `saveFile()` | 控えのファイル（HTML）をダウンロードします |
| `showTab(tab)` | `"questions"`・`"settings"`・`"preview"` のタブを表示します |
| `makeLink(survey, { combine, select })` | 下の 3. のリンクを作ります |
| `distribute({ survey, combine, select, title, days, classTitle, lang, confirm: true })` | 配布します（下の「配布」）。教員から明示的に頼まれたときだけ |

`survey` は JSON のオブジェクトか、JSON を含む文字列です。失敗すると `{ ok: false, code, message }` が返り、形式の問題では `report`（AI に修正を依頼するための文）も付きます。

```js
const api = window.psychoacousticsSurvey;
const check = await api.validate(survey);      // 問題があれば check.message と check.report
if (check.ok) await api.load(survey);           // 未保存の変更があると code: "unsaved_changes"
await api.saveToBrowser({ subject: "聴覚心理学" });
// 教員から「配布リンクまで作って」と頼まれたときだけ：
const out = await api.distribute({ survey, days: 7, classTitle: "1年A組", confirm: true });
// out.studentUrl と out.shareText は学生向け。out.teacherUrl は教員にだけ伝える
```

**編集中のアンケートを直す**（`getDraft` → `update`）

`load` は、下書きを別のアンケートに入れ替えます（保存したアンケートとのつながりは外れ、そのまま保存すると同じ題のアンケートがもう1つできます。結果の `unlinked` で分かります）。教員が編集中のアンケートを直すときは、`getDraft()` で読み、直した `form` を `rev` といっしょに `update` で戻します。

```js
const d = await api.getDraft();                  // d.form（作成ページの形式）、d.rev、d.saved（保存したアンケート）
const form = structuredClone(d.form);
for (const it of form.items) {                   // 例：プルダウンの質問を記述式に
  if (it.type === "dropdown") { it.type = "short"; delete it.options; }
}
const r = await api.update(form, { rev: d.rev }); // 読み取った後に下書きが変わっていれば code: "draft_changed"（読み直してから、もう一度）
if (r.ok) await api.saveToBrowser();             // 保存したアンケート（d.saved）に上書き
```

- `update` では、項目の `id` をそのまま残してください（分岐の行き先や結果の公開の設定が、`id` で結び付いています）。
- 未保存の変更があっても `force` は要りません（ページの［元に戻す］で、直す前に戻せます）。
- 作成ページを複数のタブで開いているときは、どのタブで下書きを変更しても、ほかのタブはその内容を読み込み直します（古い内容で上書きすることはありません。そのタブの［元に戻す］で、読み込み直す前の内容に戻せます）。

**テンプレートセットを1つにまとめる**（`load`・`makeLink`・`distribute` の `combine`・`select`・`title`）

- `combine: "section"`：2件目以降の前にセクション（改ページ）を入れ、各テンプレートの題と説明をその見出しにします（おすすめ）。
- `combine: "single"`：改ページは入れず、見出し（タイトルと説明のブロック）だけを入れて、1ページに続けます。
- `select`：使うテンプレートの番号の配列（0 始まり。セットの順に並びます）。省略するとすべて。
- `title`：まとめたアンケートの題（省略するとセット名）。1件だけ選んだときは、そのテンプレートがそのままの題で使われます。
- 質問の ID が重なるときは自動で振り直し、分岐の行き先もそれに合わせます。正答・配点・解説、結果の公開（`visibility`）、グリッドの結果の並べ方（`resultOrder`・`resultLabels`）はそのままです。1件でも採点ありなら、まとめたアンケートも採点ありになります。
- 上限（項目 60・64 KB）を超えると、`too_many_items` か `too_large` で止まります。`select` で減らしてください。

**配布**（`distribute`）

1. `confirm: true` がなければ、何もせず `code: "confirm_required"` を返します。
2. `survey` を渡すと、それを検証して配布します（下書きは変わりません）。テンプレートセットは `combine`（省略すると `"section"`）でまとめてから配布します。`survey` を省略すると、編集中の下書きを、［配布する］と同じチェックの後に配布します。
3. 問題があれば配布せず、`{ ok: false, code, message }` に `problems`（下書きの問題）か `report`（形式の問題）を付けて返します。
4. `days`（回答できる日数、1〜90。省略すると下書きの設定）、`classTitle`（授業名、80 字まで）、`lang`（学生ページの言語、`"ja"` か `"en"`）を指定できます。
5. 同じ内容・同じ設定で2分以内にもう一度呼ぶと、新しく発行せず、前の結果を `repeated: true` を付けて返します。
6. 配布したアンケートは、このブラウザの［授業・マイ教材］（トップページ）に並び、作成ページにも表示されます。質問の控えもこのブラウザに残り、回答期間が終わった後も、［授業・マイ教材］の［もう一度配布］から新しい参加コードで配布できます（学生の回答と鍵は控えに含みません）。

戻り値：

| 項目 | 内容 |
|---|---|
| `sid` | 参加コード |
| `studentUrl` | 学生用の URL（Classroom・Moodle・QR コード） |
| `teacherUrl` | 教員用の管理リンク（鍵を含みます）。どの端末でも集計画面が開き、開いたブラウザの配布履歴に入ります。教員にだけ伝えます |
| `teacherUrlHere` | このブラウザで集計画面を開く URL |
| `importUrl` | 配布した内容を作成ページで開くリンク（再編集・再利用） |
| `expiresAt` | 回答できる期限（ISO 8601） |
| `shareText` | 学生向けの案内文（そのまま Classroom・Moodle に貼れます。管理リンクは含みません） |

### 2. WebMCP のツール

ブラウザが WebMCP（`document.modelContext`）に対応している場合、同じ操作がツールとして登録されます：`get_survey_format`・`get_draft`・`check_survey`・`update_draft`・`load_survey`・`make_import_link`・`distribute_survey`・`list_saved_surveys`・`save_to_browser`・`open_saved_survey`・`save_keep_file`・`show_tab`。`distribute_survey` は `confirm: true` が必須です。2026年12月の時点では、Chrome の試験提供（オリジントライアル、またはフラグ）の機能です。

### 3. リンク（`#import=`）

作成ページの URL の後ろに `#import=` とアンケートを付けたリンクを開くと、「リンクで届いたアンケート」の画面に内容が表示され、教員が確認してから取り込みます（URL のこの部分はサーバーに送信されません）。`#import=` の後ろは次のいずれかです。

- `z.` ＋ JSON（UTF-8）を raw DEFLATE（RFC 1951）で圧縮し、base64url（末尾の `=` なし）にしたもの
- `j.` ＋ JSON（UTF-8）を base64url にしたもの
- JSON をパーセントエンコードしたもの

```python
import base64, json, zlib
raw = json.dumps(survey, ensure_ascii=False).encode("utf-8")
z = zlib.compressobj(9, zlib.DEFLATED, -15)
data = z.compress(raw) + z.flush()
url = "https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html#import=z." + base64.urlsafe_b64encode(data).decode().rstrip("=")
```

テンプレートセットのリンクでは、`#import=` の前に `combine` と `select` を付けると、画面でそのテンプレートとまとめ方が選ばれた状態になります（作るボタンは教員が押します）。`#import=` は最後に置きます。

```text
https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html#combine=section&select=0,2&import=z.…
```

### 4. 画面の操作

ボタンや入力欄には役割の分かる名前（例：「Q2を削除」）と `data-testid` が付いています。主なもの：`tb-build`・`tb-open`・`open-ai`・`ai-paste`・`ai-read`・`ai-replace`・`ai-add`・`ai-copy-brief`・`pick-<番号>`（セットのテンプレートの選択）・`pick-make`（選んだテンプレートでアンケートを作る）・`tab-questions`・`tab-settings`・`tab-distribute`・`saved-save`・`subject-select`・`q-card-<番号>`。

## ブラウザを使わないエージェント（Claude Code・Codex・Python など）

### CLI（おすすめ）

リポジトリ（https://github.com/Tsutchy011/psychoacoustics-minilab）を取得し、Node.js 18 以上で実行します。読み取り・検証・まとめ方・リンク・配布を作成ページと同じプログラムで行うので、変換を自分で書く必要はありません。

```text
node scripts/survey-cli.mjs survey.json                          # 検証だけ（問題があれば理由と、AI に返す修正の依頼）
node scripts/survey-cli.mjs set.json --combine section --select 0,2 --out form.json
node scripts/survey-cli.mjs set.json --link --combine section     # 作成ページで開くリンク
node scripts/survey-cli.mjs survey.json --publish --confirm --days 7 --class-title "1年A組" --json
```

- `--publish` は、教員から明示的に頼まれたときだけ `--confirm` を付けて実行します。`--confirm` がなければ何も発行せず、発行する内容だけを表示して終了コード 3 で止まります。
- `--json` の結果は `distribute` と同じ項目（`sid`・`studentUrl`・`teacherUrl`・`importUrl`・`expiresAt`・`shareText`）です。`teacherUrl` は教員にだけ伝えます。
- そのほかのオプション：`--title`（まとめたアンケートの題）、`--lang ja|en`（学生ページの言語）、`--api`・`--site`（送り先。省略すると公開中のサーバーとサイト）、`--ui en`（表示を英語に）。
- 終了コード：0 成功、1 アンケートの問題またはサーバーのエラー、2 オプションの誤り、3 `--confirm` のない `--publish`。

### サーバーに直接送る

CLI を使えない場合は、次の手順で送ります。

1. アンケートを作成ページの形（`js/survey/form.js` の `cleanForm` を通る形：`{ v, title, desc, quiz, send, items }`、項目ごとに `id`）にします。上の AI 向けの形からの変換は、CLI の `--out` か、`survey/lenient.js` の `normalizeImport` を使ってください。
2. `POST https://psychoacoustics-minilab.tsutchy011.workers.dev/v1/sessions` に、次の JSON を `Content-Type: text/plain;charset=UTF-8` で送ります。`days` は 1〜90 の整数（省略すると 30）、`config.title` は授業名（80 字まで）、`config.lang` は学生ページの言語です。サーバーは `form` を `cleanForm` で検証し、問題があれば 400 と `{ "error": "bad_form", "why", "at" }` を返します。

   ```text
   { "exp": "survey", "days": 7, "config": { "title": "1年A組", "lang": "ja", "link": { "mode": "none" } }, "form": { … } }
   ```

3. 成功すると 201 と `{ "sid", "key", "expires_at", … }` が返ります。管理用の鍵（`key`）はサーバーが作ります（クライアントが鍵を作る決まりはなく、サーバーには鍵のハッシュだけが残ります）。
4. URL を組み立てます（サイトは `https://tsutchy011.github.io/psychoacoustics-minilab/`）。
   - 学生用：`<サイト>?s=<sid>`
   - 教員用の管理リンク：`<サイト>share.html#s=<sid>&k=<key>`（教員にだけ伝える）
   - 再編集用：`<サイト>survey/edit.html#import=z.…`（上の 3. の形）

```python
import base64, json, urllib.request, zlib
SITE = "https://tsutchy011.github.io/psychoacoustics-minilab/"
API = "https://psychoacoustics-minilab.tsutchy011.workers.dev"
form = json.load(open("form.json", encoding="utf-8"))   # 作成ページの形（CLI の --out など）
body = {"exp": "survey", "days": 7, "config": {"title": "1年A組", "lang": "ja", "link": {"mode": "none"}}, "form": form}
req = urllib.request.Request(API + "/v1/sessions", data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                             headers={"Content-Type": "text/plain;charset=UTF-8"}, method="POST")
r = json.load(urllib.request.urlopen(req))
z = zlib.compressobj(9, zlib.DEFLATED, -15)
packed = z.compress(json.dumps(form, ensure_ascii=False).encode("utf-8")) + z.flush()
print("学生用：", SITE + "?s=" + r["sid"])
print("教員用（教員にだけ伝える）：", SITE + "share.html#s=" + r["sid"] + "&k=" + r["key"])
print("再編集用：", SITE + "survey/edit.html#import=z." + base64.urlsafe_b64encode(packed).decode().rstrip("="))
```

```js
// Node.js 18 以上（.mjs として実行）
import { readFile } from "node:fs/promises";
const SITE = "https://tsutchy011.github.io/psychoacoustics-minilab/";
const API = "https://psychoacoustics-minilab.tsutchy011.workers.dev";
const form = JSON.parse(await readFile("form.json", "utf8"));
const res = await fetch(API + "/v1/sessions", {
  method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
  body: JSON.stringify({ exp: "survey", days: 7, config: { title: "1年A組", lang: "ja", link: { mode: "none" } }, form }),
});
const r = await res.json();
if (!res.ok) throw new Error(`${r.error} ${r.why || ""}`);
console.log("学生用：", SITE + "?s=" + r.sid);
console.log("教員用（教員にだけ伝える）：", SITE + "share.html#s=" + r.sid + "&k=" + r.key);
```

## 音の説明と正解の入力（結果の画面）

アンケートを作るときに `stimulus` を書いていない場合や、書き直したい場合の手順です。結果の図には、「どんな音だったか」を設問ごとに1〜2行で添えられます。配布用の画像を見た学生が、どの音についての設問だったかを思い出せるようにするための説明です。図と配布用の画像にだけ出て、学生の回答画面には出ません。教員のスライドやメモをもとに、AI がまとめて入れられます。

1. 教員が結果の画面の［統計の図］で、［音の説明と正解をまとめて入れる］を押します。
2. メモを貼り付け、［ほかのAIに頼む（依頼文をコピー）］を押します。設問の一覧・メモ・下の形式が入った依頼文がコピーされるので、AI に渡します（学生の回答は入りません）。
3. 返答を貼り付けると、設問ごとの表に入ります。教員が確かめてから、［すべて反映］を押します。

### 返答の形式

```text
{
  "stimuli": [
    { "q": "Q1", "row": "1番", "stimulus": "純音（1000 Hz）", "answer": "" },
    { "q": "Q1", "row": "2番", "stimulus": "純音（1000 Hz）の途中に、雑音を重ねたもの", "answer": "" },
    { "q": "Q2", "row": "", "stimulus": "水を注ぐ音", "answer": "水を注ぐ" },
    { "q": "Q3", "row": "1番", "stimulus": "半音上がる2音", "answer": "上がった" }
  ]
}
```

| 項目 | 説明 |
|---|---|
| `q` | 設問の番号。結果の画面に出る番号（`"Q1"` など）です。 |
| `row` | グリッドで、行ごとに音や正解が違うときの行の名前。それ以外では `""` にします。 |
| `stimulus` | その設問で流した音の説明。学生が読むので、1〜2行に収めます（300字まで）。 |
| `answer` | 正解。選択肢の文字列のとおりに書くと、図で正解に色がつきます。グリッドでは、行ごとの正解を列の文字列のとおりに書くと、正答率の図になります。分からないとき、選択肢がない設問、聞こえ方だけをたずねるなど正解が決まっていない設問では `""` にします。 |

- スライドやメモに書かれていることだけを使い、推測で補わないでください。
- 人の名前など、個人が分かる内容は書かないでください。

グリッドの行ごとの正解だけを入れるときは、AI を使わない方法もあります。［設問ごと］のカードの［正解を入れる］で、行ごとに選ぶか、次のように書いて貼り付けます。正解の行は、`正答：` のあとに行の順番どおりに並べます。ほかの名前の行（`音程のずれ：`）は、音の説明として読み取ります。行の番号を使った文（`上がったのは1、2、4番。ほかは下がった。`）や、表計算ソフトからコピーした列も読み取ります。メモから分からない行は空けておくので、表で選んでください。

```text
音程のずれ：大 中 大 小
正答：上がった 上がった 下がった 上がった
```

### エージェントから直接入れる

結果の画面でスクリプトを実行できるエージェントは、`window.psychoacousticsSurvey` の次の関数を呼べます（作成ページの関数とは別のもので、`page` が `"results"` です）。

| 関数 | 内容 |
|---|---|
| `help()` | 関数の一覧と、守ること |
| `getQuestions()` | 設問の一覧（`q`・`title`・`options`、グリッドでは `columns`・`rows` など）、今の音の説明（`stimulus`）と正解（`answer`。グリッドでは行ごと）、図があるか（`inFigure`） |
| `setStimuli(stimuli, { make, replace })` | 音の説明と正解を、図にまとめて入れます。`stimuli` は上の形式の配列です。`make`（既定は `true`）：まだ図がない設問は、図も作ります。`replace`（既定は `false`）：すでに説明や正解がある設問も書き直します |

```js
const api = window.psychoacousticsSurvey;
const { questions } = await api.getQuestions();
const r = await api.setStimuli([{ q: "Q2", stimulus: "水を注ぐ音", answer: "水を注ぐ" }]);
// r.set：入れた設問の数、r.figuresMade：作った図の数、r.kept：すでに説明があり、そのままにした設問、r.unknown：見つからなかった設問
```

- `replace: true` は、教員から書き直しを頼まれたときだけ使ってください。反映した後は、ページの［元に戻す］で戻せます。
- 学生の回答や、その人数を返す関数はありません。
- WebMCP に対応したブラウザでは、`get_questions` と `set_stimuli` がツールとして登録されます。

## 条件別の集計の設定（結果の画面）

アンケートとして行った実験では、教員の結果の画面で、試行（グリッドの各行、または同じ選択肢の各質問）を条件ごとにまとめ、正答率・回答の割合・数値の平均を、SD などとあわせて図・表・文章にできます。その設定を AI が作ることもできます。

1. 教員が結果の画面で、質問の下の［条件別に集計］を押します。
2. ［AIに頼む］→［依頼文をコピー］で、質問・選択肢・試行の並びと下の形式が入った依頼文をコピーし、AI に渡します（学生の回答は入りません）。
3. 返答を［まとめて入力］に貼り付け、［反映する］を押します。合わない箇所があれば、理由が表示されます。

設定は結果の画面を開いたブラウザに残り、サーバーには送信されません。同じ質問を翌年また配布すると、前回の設定が引き継がれます。

### 文で書く

1行に1つの条件を、問題の順に並べます。`正答：` の行は正答です。水準ごとに問題の番号を並べる書き方と、表計算ソフトから貼り付けた表（1行が1問、1行目が見出し）も読み取ります。

```text
音程のずれ：大 中 大 小 中 小
正答：上がった 上がった 下がった 上がった 下がった 下がった
```

```text
音程のずれ
大：1, 3
中：2, 5
小：4, 6
```

### JSON で書く

```text
{
  "title": "",
  "questions": ["q1"],
  "conditions": [
    { "name": "音程のずれ", "levels": ["大", "中", "小"], "trials": ["大", "中", "大", "小", "中", "小"] }
  ],
  "right": ["上がった", "上がった", "下がった", "上がった", "下がった", "下がった"],
  "value": "right", "answer": "",
  "x": "音程のずれ", "color": "",
  "error": "sd", "chart": "bar", "dots": true, "chance": true
}
```

| 項目 | 値 | 既定 | 説明 |
|---|---|---|---|
| `title` | 文字列 | "" | 見出し（100字まで）。"" にすると自動で付きます。 |
| `questions` | id の配列 | 開いている集計の質問 | 試行として集計する質問。 |
| `conditions` | 配列 | [] | 条件（要因）。4つまで。1つの条件は `name`（名前）、`levels`（水準。グラフに並べる順、12個まで）、`trials`（各問題の水準を問題の順に並べた配列。問題と同じ数にし、集計に含めない問題は ""）です。 |
| `right` | 配列 | [] | 各問題の正答を、選択肢の言葉のまま問題の順に。採点するアンケートでは、省略すると登録済みの正答を使います。 |
| `value` | `"right"` / `"answer"` / `"number"` | `"right"` | 集計する値：正答率、回答の割合、数値の平均。 |
| `answer` | 選択肢の言葉 | "" | `value` が `"answer"` のとき、割合を求める選択肢。"" はすべての選択肢。 |
| `x`・`color` | 条件の名前 / `"trial"` / 質問の id | `x` は1つ目の条件、`color` は "" | 横軸と色分け。`"trial"` は問題ごと、質問の id はその質問への回答で回答者を分けます。 |
| `error` | `"sd"` / `"se"` / `"ci"` / `"none"` | `"sd"` | エラーバー：回答者間の標準偏差、標準誤差、平均の95%信頼区間、なし。 |
| `chart` | `"bar"` / `"line"` / `"table"` | `"bar"` | 棒グラフ、折れ線グラフ、濃淡のある表。 |
| `dots`・`chance` | `true` / `false` | `true` | 一人ひとりの値の点と、チャンスレベルの線を示すかどうか。 |

- 平均と SD は、回答者ごとに条件別の値を求めてから、回答者の間で計算します。
- 集計を2つ以上作る場合は、この形のオブジェクトを配列に並べます（1つのアンケートに20件まで）。
- どの問題がどの条件にあたるかは、JSON を作る前に教員に確かめてください。推測で割り当てないでください。

画面のボタンと入力欄の `data-testid`：`an-make-<質問の id>`・`an-ai-open`・`an-copy-request`・`an-paste-open`・`an-paste`・`an-apply`・`an-msg`（反映の結果）・`an-undo`。集計1件ごと（`<n>` は a1、a2 …）：`an-card-<n>`・`an-table-<n>`・`an-text-<n>`（結果の説明）・`an-report-<n>`（結果のまとめを保存）・`an-csv-<n>`。

---

## English

The JSON format for surveys, quizzes and template sets that the survey editor of "MiniLab" (Psychoacoustics Minilab, a website for psychoacoustics classes) imports. An AI chat or agent reads this guide and writes the JSON; the teacher imports it in the editor.

- Editor: https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html
- This guide: https://tsutchy011.github.io/psychoacoustics-minilab/survey/ai-guide.md

### How to import

1. Ask the AI for a survey and copy its reply. Text around the ```json block is fine.
2. In the editor, open 開く・取り込む (Open / import) → AI・テキストから一括取り込み (Import from AI or text) and paste the reply.
3. One survey becomes the draft; a template set is imported as a template set. If something is wrong, the editor names the place (for example `Question 3 ("Pitch"): The answer "C" is not one of the "options".`) and gives a text to send back to the AI.

### Rules

- Reply with the JSON only, in one ```json block. Write nothing before or after it.
- Write the field names (keys) in English exactly as below; write questions and options in the language of the request.
- Use only the fields below (others are ignored). Fields whose default is fine may be left out.
- Options, rows and columns are arrays of strings; quiz answers repeat those strings exactly (never numbers).
- Use only image, audio and video addresses that certainly exist and are public. Never make up an address.

### A survey

```
{ "schemaVersion": 1, "title": "Title", "description": "Description", "quiz": false, "questions": [ … ] }
```

| Field | Value | Default | Meaning |
|---|---|---|---|
| `schemaVersion` | 1 | 1 | Always 1. |
| `title` | string | "" | At most 200 characters. |
| `description` | string | "" | At most 1500 characters; line breaks allowed. |
| `quiz` | `false` / `true` / `{"show": "submit"}` / `{"show": "teacher"}` | `false` | `true` makes a marked quiz: students see the right answers and their score when the teacher releases them. `{"show": "submit"}` shows them right after sending (`{"show": "teacher"}` is the same as `true`). |
| `send` | `"each"` / `"end"` | `"each"` | How answers arrive. `"each"`: each answer reaches the teacher's results screen as students give it. `"end"`: all at once, when students press Send answers. Leave it out for a quiz, which is always sent whole. |
| `questions` | array | (required) | Questions and other items in the order shown (at most 60 in all). |

### Fields of a question

| Field | For | Value | Default | Meaning |
|---|---|---|---|---|
| `type` | all | see the types | (required) | The question type. |
| `title` | all | string | "" | The question (at most 200 characters). |
| `description` | all | string | "" | More text (at most 1500 characters). |
| `required` | questions | `true` / `false` | `false` | An answer is required. |
| `visibility` | questions | `"teacher"` / `"live"` / `"after"` | `"teacher"` for short and paragraph, else `"live"` | Who sees the class results: the teacher only; students too, right after they send; students too, once the teacher releases them. Written answers themselves are never shown to students. |
| `stimulus` | questions | string; for a grid also `{"row text": "…", …}` | none | What was played, in one or two short lines (at most 300 characters); see below. |
| `options` | radio, dropdown, checkbox | array of strings | (required) | At most 40, each at most 200 characters. |
| `other` | radio, checkbox | `true` / `false` | `false` | Adds "Other" with a text box. |
| `shuffle` | radio, dropdown, checkbox, grid, checkgrid | `true` / `false` | `false` | Options (rows of a grid) in random order. |
| `min`, `max` | checkbox | whole numbers | none | How many may be chosen (1 to the number of options). |
| `min`, `max` | scale | `min`: 0 or 1; `max`: 2–10 | 1, 5 | The ends of the scale. |
| `minLabel`, `maxLabel` | scale | string | none | Labels of the ends (at most 60 characters). |
| `levels` | rating | 3–10 | 5 | The number of levels. |
| `icon` | rating | `"star"` / `"heart"` / `"thumb"` | `"star"` | The icon. |
| `rows`, `columns` | grid, checkgrid | arrays of strings | (required) | At most 20 rows and 10 columns. |
| `oncePerColumn` | grid | `true` / `false` | `false` | Each column may be chosen once only. |
| `resultOrder` | grid, checkgrid | array of integers | none | Show the results in another order: where each row of `rows` goes in the results (1 to the number of rows, each once, as many as the rows). Students still answer in the order of `rows`. E.g. numbers read out in order in class while the stimuli (steps) play in random order: the results come out by step. |
| `resultLabels` | grid, checkgrid | array of strings | none | The names of the rows in the results, from the first place on (as many as the rows). The results add the row the students answered in brackets. |
| `includeYear`, `includeTime` | date | `true` / `false` | `true`, `false` | Ask for the year; ask for the time too. |
| `duration` | time | `true` / `false` | `false` | Ask for a duration (hours:minutes:seconds). |
| `wait` | section | `true` / `false` | `false` | A waiting page before this section. Students press *Send and continue* and wait (their answers so far reach the results page then); when the teacher presses *Open section n* on the results page, their pages go on by themselves. For explaining slides in between. |
| `waitNote` | section | string | none | A line for students on the waiting page (at most 120 characters; only with `wait`). |
| `validation` | short, paragraph | see below | none | A check of the answer. |
| `tones`, `gap` | questions | see below | none | Pure tones synthesized by the page. |
| `image`, `alt` | questions; the `image` item | https address, string | none | A picture and its alternative text. |
| `audio` | questions | https address | none | A sound file (mp3, m4a, wav …). |
| `video` | questions; the `video` item | YouTube address | none | A video. |
| `answer`, `points`, `explain` | marked types | see below | none | The right answer, points (whole number 0–100, default 1) and an explanation (at most 1000 characters). |

A question carries at most one of `tones`, `image`, `audio` and `video`. `min` and `max` mean the number of choices for checkbox, and the ends for scale.

Types: `"radio"` (choose one), `"dropdown"`, `"checkbox"` (choose any), `"short"` (short answer, at most 300 characters), `"paragraph"` (at most 2000 characters), `"scale"` (linear scale), `"rating"`, `"grid"` (one choice per row), `"checkgrid"` (check boxes per row), `"date"`, `"time"`, and the items that are not questions: `"section"` (a page break; also `wait`, `waitNote`), `"text"` (a title and description), `"image"` (field `image`) and `"video"` (field `video`).

### What was played (stimulus)

What students hear in this question (played by the teacher in class, or by the page with `tones` or `audio`), in one or two short lines. After class it stands in the figures of the results and in the pictures handed out to students, as "What was played".

- **Students do not see it while they answer.** It may give the right answer away ("water being poured").
- Write it only when the teacher's request or notes say what is played. Never guess.
- In a grid with another sound for each row, write it for each row by its text: `"stimulus": {"No. 1": "a pure tone (1000 Hz)", "No. 2": "a pure tone with a noise burst in the middle"}`.
- `description` is read by students while they answer: say what is played in `stimulus`, never there.
- Once the survey is handed out, it can still be filled in or changed on the results page ("What was played and what was right (the results page)" below).

### Answer checks (validation)

- `{"number": {"min": 0, "max": 100, "integer": true}}`: a number (short only; each part optional)
- `{"length": {"min": 10, "max": 200}}`: the number of characters
- `"email"` or `"url"`: an e-mail address or a web address (short only)
- `{"regex": "^[0-9]{7}$"}`: a regular expression (JavaScript, at most 200 characters)
- `"message"`: the text shown when an answer does not pass, added to any of the above, e.g. `{"length": {"max": 200}, "message": "Please write at most 200 characters."}`

### Quizzes (when quiz is true)

Marked types: radio, dropdown, checkbox, short, grid, checkgrid. Write `answer` with the strings of `options`, `rows` and `columns`:

| type | answer |
|---|---|
| radio, dropdown | `"option text"` |
| checkbox | `["right option", "right option"]` (right only when the choice matches exactly) |
| short | `"answer"` or `["accepted answer", …]` (at most 20; width, case, hiragana/katakana and outer spaces do not matter) |
| grid | `{"row text": "column text", …}` |
| checkgrid | `{"row text": ["column text", …], …}` |

### Pure tones (tones)

| Field | Value | Default | Meaning |
|---|---|---|---|
| `tones` | array of tones (at most 6) | none | Played in order. |
| `freq` | 20–20000 | (required) | Frequency in Hz. |
| `ms` | 20–5000 | 500 | Length in ms. |
| `db` | −60–0 | −20 | Level in dB re the device's full output (0 dB = the loudest). |
| `label` | string | none | A name for the tone (at most 20 characters), shown while it plays. |
| `gap` | 0–3000 | 400 | The silence between tones in ms (a field of the question, next to `tones`). |

### Limits

At most 60 questions and items and about 64 KB (UTF-8) for the whole survey; 40 options; 20 rows and 10 columns in a grid; 6 tones; 20 accepted answers. Longer text is shortened: title 200, description 1500, options 200, explain 1000, minLabel / maxLabel 60, tone label 20 characters.

### A template set

```
{ "schemaVersion": 1, "set": "Name of the set", "templates": [ { "name": "Week 1", "title": "…", "questions": [ … ] }, … ] }
```

`set` is the name of the set (at most 80 characters); `templates` holds at most 40 templates; each has a `name` (at most 80 characters) and the `title`, `description`, `quiz`, `send` and `questions` of a survey.

### Examples

Example 1: a quiz with explanations and a question with tones

```json
{
  "schemaVersion": 1,
  "title": "Week 3 quiz: the physics of sound",
  "description": "Four questions. Please answer without your notes.",
  "quiz": true,
  "questions": [
    {
      "type": "radio",
      "title": "What is the period of a 1 kHz pure tone?",
      "required": true,
      "options": ["0.1 ms", "1 ms", "10 ms", "100 ms"],
      "answer": "1 ms",
      "points": 1,
      "explain": "The period is the inverse of the frequency: 1 / 1000 Hz = 0.001 s = 1 ms."
    },
    {
      "type": "checkbox",
      "title": "Choose all cues for locating sounds in the horizontal plane.",
      "options": ["Interaural time difference (ITD)", "Interaural level difference (ILD)", "Pitch", "Duration"],
      "answer": ["Interaural time difference (ITD)", "Interaural level difference (ILD)"],
      "points": 2,
      "explain": "Localization in the horizontal plane relies mainly on ITD and ILD."
    },
    {
      "type": "short",
      "title": "What is the unit of sound pressure level?",
      "answer": ["dB", "decibel", "decibels"],
      "explain": "Levels such as the sound pressure level are given in decibels (dB)."
    },
    {
      "type": "radio",
      "title": "Two tones play one after the other. Which one sounded higher?",
      "description": "Turn the volume down before you play them.",
      "tones": [
        { "freq": 1000, "ms": 500, "db": -20, "label": "A" },
        { "freq": 1050, "ms": 500, "db": -20, "label": "B" }
      ],
      "gap": 500,
      "options": ["A", "B", "Same"],
      "answer": "B",
      "visibility": "after",
      "stimulus": "pure tones: A (1000 Hz), then B (1050 Hz)",
      "explain": "B is 1050 Hz, a higher frequency than A (1000 Hz)."
    }
  ]
}
```

Example 2: a reflection survey

```json
{
  "schemaVersion": 1,
  "title": "Week 3: looking back",
  "description": "Please do not write your name. It takes about a minute.",
  "quiz": false,
  "questions": [
    {
      "type": "scale",
      "title": "How well did you understand today's topic?",
      "required": true,
      "min": 1,
      "max": 5,
      "minLabel": "Not at all",
      "maxLabel": "Very well"
    },
    {
      "type": "checkbox",
      "title": "Which parts were hard? (choose any)",
      "options": ["The terms", "Reading the graphs", "The procedure"],
      "other": true
    },
    {
      "type": "radio",
      "title": "In next week's experiment, how will your result compare with the textbook value?",
      "options": ["About the same", "Larger", "Smaller"],
      "visibility": "after"
    },
    {
      "type": "paragraph",
      "title": "Any questions or comments?",
      "validation": { "length": { "max": 400 } }
    }
  ]
}
```

Example 3: a template set for two sessions

```json
{
  "schemaVersion": 1,
  "set": "Psychoacoustics reflection set",
  "templates": [
    {
      "name": "Week 1",
      "title": "Week 1: looking back",
      "questions": [
        {
          "type": "scale",
          "title": "How well did you understand today's topic?",
          "min": 1,
          "max": 5,
          "minLabel": "Not at all",
          "maxLabel": "Very well"
        },
        { "type": "paragraph", "title": "Any questions or comments?" }
      ]
    },
    {
      "name": "Week 2 quiz",
      "title": "Week 2 quiz",
      "quiz": { "show": "submit" },
      "questions": [
        {
          "type": "radio",
          "title": "Which is the unit of loudness?",
          "options": ["sone", "mel", "Hz"],
          "answer": "sone",
          "explain": "Loudness is measured in sones; the mel is a unit of pitch and the hertz of frequency."
        }
      ]
    }
  ]
}
```

### When importing

Text around the JSON, the ```json fence, a comma before a closing bracket and “smart quotes” are corrected. Other names such as `multiple_choice` (→ `radio`) or `choices` (→ `options`) are read too, but please use the names above. Unknown fields are ignored and listed. The data of files saved by the editor (with `items`) can be imported as well.

### Driving the editor directly (AI agents)

AI agents that can drive a browser can bring the JSON above into the editor directly and, when the teacher asks for it, go as far as the distribution link. Agents without a browser can do the same with the command line or by sending to the server (next section).

Rules:

- **Hand out (make the student link and QR code) only when the teacher has explicitly asked for the distribution link** ("make the survey and its distribution link"). Pass `confirm: true`.
- **The teacher's management link (`teacherUrl`) holds the key: give it to the teacher only.** Never post it where students can see it, anywhere public, or in a repository's files. Students get `studentUrl` and the code (`shareText`) only.
- **To change the survey being edited, use `getDraft()` → `update()`.** `load` puts another survey in its place.
- Deleting stays with the teacher. A draft with unsaved changes is replaced only with `force: true`, which an agent passes after the teacher agreed (Undo in the page still brings the draft back).

**1. The page API (`window.psychoacousticsSurvey`).** Agents that run scripts in the editor's page (browser extensions, Playwright, the developer console) can call these functions; each returns a Promise.

| Function | What it does |
|---|---|
| `help()` | The list of functions, the rules, and the guide's address |
| `format({ kind, lang })` | How to write a survey (the same text as the copied prompt). `kind`: `"form"` or `"set"` |
| `getDraft()` | The survey being edited (the editor's format, `form`), its `rev`, what keeps it from being handed out (`problems`), unsaved changes (`unsaved`), the saved copy it belongs to (`saved`) |
| `update(form, { rev })` | Edit the draft in place: the `form` from `getDraft()` with your changes, and its `rev`. It stays the saved copy it was, with its settings (see "Editing the survey being edited" below) |
| `validate(survey)` | What would be imported, or where the problem is (the draft does not change) |
| `load(survey, { mode, force, combine, select, title })` | Into the draft: `mode` `"replace"` (default: another survey in its place), `"append"` (added after it) or `"update"` (the same as `update`). A template set is saved as a template set; with `combine` `"section"` or `"single"` the templates chosen become one survey (see "Putting a set's templates together" below) |
| `check()` | The check before handing out |
| `listSaved()` | The surveys saved in this browser, by subject |
| `saveToBrowser({ subject, asNew })` | Save the draft in this browser under a subject (made when missing; up to 100 per subject) |
| `openSaved(id, { force })` | Open a saved survey as the draft |
| `saveFile()` | Download the keep-copy file (HTML) |
| `showTab(tab)` | Show `"questions"`, `"settings"` or `"preview"` |
| `makeLink(survey, { combine, select })` | Make a link as in 3. below |
| `distribute({ survey, combine, select, title, days, classTitle, lang, confirm: true })` | Hand out (see "Handing out" below), only when the teacher has explicitly asked for it |

`survey` is a JSON object, or text that holds the JSON. A failure returns `{ ok: false, code, message }`; problems with the format add `report`, a text to send back to the AI.

```js
const api = window.psychoacousticsSurvey;
const check = await api.validate(survey);      // check.message and check.report on a problem
if (check.ok) await api.load(survey);           // code "unsaved_changes" when the draft has unsaved changes
await api.saveToBrowser({ subject: "Hearing Science" });
// Only when the teacher asked for the distribution link:
const out = await api.distribute({ survey, days: 7, classTitle: "Year 1 A", confirm: true });
// out.studentUrl and out.shareText are for students; out.teacherUrl is for the teacher only
```

**Editing the survey being edited** (`getDraft` → `update`)

`load` replaces the draft with another survey: it is no longer the copy saved in this browser, so saving it makes a second survey of the same title (the answer's `unlinked` says so). To change the survey the teacher is editing, read it with `getDraft()` and give the changed `form` back to `update`, with its `rev`.

```js
const d = await api.getDraft();                  // d.form (the editor's format), d.rev, d.saved (the saved copy)
const form = structuredClone(d.form);
for (const it of form.items) {                   // for example: dropdown questions become short answers
  if (it.type === "dropdown") { it.type = "short"; delete it.options; }
}
const r = await api.update(form, { rev: d.rev }); // code "draft_changed" when the draft changed after it was read (read it again)
if (r.ok) await api.saveToBrowser();             // saves over the saved copy (d.saved)
```

- Keep the items' `id`s in `update` (jumps and the settings for results are tied to them).
- No `force` is needed for unsaved changes (Undo in the page brings back what was there).
- When the editor is open in more than one tab, a change of the draft in any tab is taken in by the others (an older copy is never written over it; Undo in a tab brings back what it had before).

**Putting a set's templates together** (`combine`, `select` and `title` of `load`, `makeLink` and `distribute`)

- `combine: "section"`: a section (a new page) before each template after the first, headed by that template's title and description (recommended).
- `combine: "single"`: no new pages; a heading (a title-and-description block) before each, all on one page.
- `select`: the templates to use, by index (0 = the first; they keep the set's order). All when left out.
- `title`: the title of the survey made (the set's name when left out). With one template chosen, that template is used as it is.
- Question ids that clash get new ones, and jumps follow them. Answers, points and explanations, `visibility`, and the order and names of a grid's results (`resultOrder`, `resultLabels`) stay as they are. If any template is marked, the survey made is marked.
- Over the limits (60 items, 64 KB) it stops with `too_many_items` or `too_large`: choose fewer with `select`.

**Handing out** (`distribute`)

1. Without `confirm: true` nothing happens; it returns `code: "confirm_required"`.
2. With `survey`, that survey is checked and handed out (the draft does not change). A template set is put together first (`combine`, `"section"` when left out). Without `survey`, the draft is handed out after the same check as the Hand out button.
3. On a problem nothing is handed out: `{ ok: false, code, message }` with `problems` (the draft's) or `report` (the format's).
4. `days` (how many days students can answer, 1–90; the draft's setting when left out), `classTitle` (the class name, up to 80 characters) and `lang` (the student page's language, `"ja"` or `"en"`) may be given.
5. The same survey with the same settings again within 2 minutes gives back the earlier result, with `repeated: true`, instead of a second session.
6. The survey is listed under *My classes* in this browser (the home page), and the editor says so. The browser also keeps a copy of the questions, without answers or keys: after the period is over, *Hand out again* under *My classes* makes a new session from it.

It returns:

| Field | What it is |
|---|---|
| `sid` | The code students enter |
| `studentUrl` | The link for students (Classroom, Moodle, the QR code) |
| `teacherUrl` | The teacher's management link (it holds the key): opens the results in any browser, which then keeps it in its list. For the teacher only |
| `teacherUrlHere` | Opens the results in this browser |
| `importUrl` | Opens what was handed out in the editor (to edit or reuse it) |
| `expiresAt` | When answering ends (ISO 8601) |
| `shareText` | A notice for students, ready for Classroom or Moodle (without the management link) |

**2. WebMCP tools.** Where the browser offers WebMCP (`document.modelContext`), the same actions are registered as tools: `get_survey_format`, `get_draft`, `check_survey`, `update_draft`, `load_survey`, `make_import_link`, `distribute_survey`, `list_saved_surveys`, `save_to_browser`, `open_saved_survey`, `save_keep_file`, `show_tab`. `distribute_survey` needs `confirm: true`. As of December 2026 this is a Chrome trial feature (origin trial, or a flag).

**3. Links (`#import=`).** Opening the editor's address followed by `#import=` and a survey shows the survey in the "Survey from a link" dialog, where the teacher checks it before taking it in (this part of an address is not sent to the server). After `#import=` comes one of:

- `z.` + the JSON (UTF-8) compressed with raw DEFLATE (RFC 1951), in base64url without trailing `=`
- `j.` + the JSON (UTF-8) in base64url
- the JSON, percent-encoded

```python
import base64, json, zlib
raw = json.dumps(survey, ensure_ascii=False).encode("utf-8")
z = zlib.compressobj(9, zlib.DEFLATED, -15)
data = z.compress(raw) + z.flush()
url = "https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html#import=z." + base64.urlsafe_b64encode(data).decode().rstrip("=")
```

For a template set, `combine` and `select` before `#import=` choose the templates and the way to put them together in the dialog (the teacher still presses the button). `#import=` comes last.

```text
https://tsutchy011.github.io/psychoacoustics-minilab/survey/edit.html#combine=section&select=0,2&import=z.…
```

**4. The page itself.** Buttons and boxes carry names that say what they act on ("Delete Q2") and `data-testid`s, among them: `tb-build`, `tb-open`, `open-ai`, `ai-paste`, `ai-read`, `ai-replace`, `ai-add`, `ai-copy-brief`, `pick-<n>` (choosing a set's template), `pick-make` (making a survey of those chosen), `tab-questions`, `tab-settings`, `tab-distribute`, `saved-save`, `subject-select`, `q-card-<n>`.

### Agents without a browser (Claude Code, Codex, Python …)

**The command line (recommended).** Get the repository (https://github.com/Tsutchy011/psychoacoustics-minilab) and run it with Node.js 18 or later. Reading, checking, putting sets together, links and handing out use the editor's own code, so nothing has to be converted by hand.

```text
node scripts/survey-cli.mjs survey.json                          # check only (on a problem: why, and a report for the AI)
node scripts/survey-cli.mjs set.json --combine section --select 0,2 --out form.json
node scripts/survey-cli.mjs set.json --link --combine section     # the link that opens it in the editor
node scripts/survey-cli.mjs survey.json --publish --confirm --days 7 --class-title "Year 1 A" --json --ui en
```

- Run `--publish` with `--confirm` only when the teacher has explicitly asked for it. Without `--confirm` nothing is handed out: it shows what would be and stops with exit code 3.
- With `--json` the result has the fields of `distribute` (`sid`, `studentUrl`, `teacherUrl`, `importUrl`, `expiresAt`, `shareText`). Give `teacherUrl` to the teacher only.
- Other options: `--title` (the title of the survey made from a set), `--lang ja|en` (the student page's language), `--api`, `--site` (where to send; the public server and site when left out), `--ui en` (messages in English).
- Exit codes: 0 done, 1 a problem in the survey or from the server, 2 a wrong option, 3 `--publish` without `--confirm`.

**Sending to the server yourself.** Without the command line:

1. Make the survey the editor's format (what `cleanForm` in `js/survey/form.js` takes: `{ v, title, desc, quiz, send, items }`, each item with an `id`). To get it from the AI format above, use the command line's `--out` or `normalizeImport` in `survey/lenient.js`.
2. Send this JSON as `Content-Type: text/plain;charset=UTF-8` to `POST https://psychoacoustics-minilab.tsutchy011.workers.dev/v1/sessions`. `days` is a whole number from 1 to 90 (30 when left out), `config.title` the class name (up to 80 characters), `config.lang` the student page's language. The server checks `form` with `cleanForm`; on a problem it answers 400 with `{ "error": "bad_form", "why", "at" }`.

   ```text
   { "exp": "survey", "days": 7, "config": { "title": "Year 1 A", "lang": "en", "link": { "mode": "none" } }, "form": { … } }
   ```

3. It answers 201 with `{ "sid", "key", "expires_at", … }`. The server makes the management key (`key`); there is no rule for a client to make one, and the server keeps only its hash.
4. Make the links (the site is `https://tsutchy011.github.io/psychoacoustics-minilab/`):
   - for students: `<site>?s=<sid>`
   - the teacher's management link: `<site>share.html#s=<sid>&k=<key>` (for the teacher only)
   - to edit it again: `<site>survey/edit.html#import=z.…` (as in 3. above)

```python
import base64, json, urllib.request, zlib
SITE = "https://tsutchy011.github.io/psychoacoustics-minilab/"
API = "https://psychoacoustics-minilab.tsutchy011.workers.dev"
form = json.load(open("form.json", encoding="utf-8"))   # the editor's format (from --out, for example)
body = {"exp": "survey", "days": 7, "config": {"title": "Year 1 A", "lang": "en", "link": {"mode": "none"}}, "form": form}
req = urllib.request.Request(API + "/v1/sessions", data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                             headers={"Content-Type": "text/plain;charset=UTF-8"}, method="POST")
r = json.load(urllib.request.urlopen(req))
z = zlib.compressobj(9, zlib.DEFLATED, -15)
packed = z.compress(json.dumps(form, ensure_ascii=False).encode("utf-8")) + z.flush()
print("For students:", SITE + "?s=" + r["sid"])
print("For the teacher only:", SITE + "share.html#s=" + r["sid"] + "&k=" + r["key"])
print("To edit again:", SITE + "survey/edit.html#import=z." + base64.urlsafe_b64encode(packed).decode().rstrip("="))
```

```js
// Node.js 18 or later (run as .mjs)
import { readFile } from "node:fs/promises";
const SITE = "https://tsutchy011.github.io/psychoacoustics-minilab/";
const API = "https://psychoacoustics-minilab.tsutchy011.workers.dev";
const form = JSON.parse(await readFile("form.json", "utf8"));
const res = await fetch(API + "/v1/sessions", {
  method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
  body: JSON.stringify({ exp: "survey", days: 7, config: { title: "Year 1 A", lang: "en", link: { mode: "none" } }, form }),
});
const r = await res.json();
if (!res.ok) throw new Error(`${r.error} ${r.why || ""}`);
console.log("For students:", SITE + "?s=" + r.sid);
console.log("For the teacher only:", SITE + "share.html#s=" + r.sid + "&k=" + r.key);
```

### What was played and what was right (the results page)

This is for surveys made without `stimulus`, and for changing it later. Under each figure of the results stands what was played in that question, in one or two short lines, so that students who get the picture remember which sound it was about. It appears in the figures and in the pictures to hand out only, never on the students' answer page. An AI can fill it in for all questions at once from the teacher's slides or notes.

1. On the results page, tab "Figures", the teacher presses "Enter what was played and the right answers".
2. The teacher pastes the notes and presses "Ask another AI (copy the request)". The copied request has the questions, the notes and the form below (no answers of students); it goes to the AI.
3. The reply, pasted back, goes into a table with one row for each question. The teacher checks it and presses "Apply all".

```text
{
  "stimuli": [
    { "q": "Q1", "row": "No. 1", "stimulus": "a pure tone (1000 Hz)", "answer": "" },
    { "q": "Q1", "row": "No. 2", "stimulus": "a pure tone (1000 Hz) with a noise burst added in the middle", "answer": "" },
    { "q": "Q2", "row": "", "stimulus": "water being poured", "answer": "Pouring water" },
    { "q": "Q3", "row": "No. 1", "stimulus": "two tones, a semitone up", "answer": "Up" }
  ]
}
```

| Field | What it is |
|---|---|
| `q` | The number of the question as the results page shows it (`"Q1"`) |
| `row` | For a grid whose rows had sounds or right answers of their own: the name of the row. Otherwise `""` |
| `stimulus` | What was played, for students: one or two short lines (300 characters at most) |
| `answer` | The right answer in the exact words of the choices; the figure shows it in colour. For the rows of a grid, the words of its column: the figure then shows how many were right. `""` when the notes do not tell it, for questions without choices, and for those that have no right answer, such as one that only asks how something sounded |

- Use only what the slides or notes say. Do not guess.
- Never write names of people or anything that could identify a person.

The right answers of the rows of a grid can also be entered without an AI: "Enter the right answers" on the card of the question (tab "Questions"), by choosing one for each row or by pasting lines such as these. The line of right answers begins with `Answers:` and has one for each row, in their order; a line with another name (`Step:`) is taken as what was played. Sentences with the numbers of the rows (`Up in 1, 2 and 4, down in the others.`) and a column copied from a spreadsheet are read, too. Rows that the notes leave open stay open, to be chosen in the table.

```text
Step: large medium large small
Answers: Up Up Down Up
```

**Directly, for agents.** An agent that runs scripts on the results page can call these functions of `window.psychoacousticsSurvey` (not those of the editor: here `page` is `"results"`).

| Function | What it does |
|---|---|
| `help()` | The list of functions, and the rules |
| `getQuestions()` | The questions (`q`, `title`, `options`, of a grid `columns` and `rows` …), what was played (`stimulus`) and the right answer (`answer`, of a grid for each row) as they are now, and whether there is a figure (`inFigure`) |
| `setStimuli(stimuli, { make, replace })` | What was played, and the right answers, into the figures at once. `stimuli`: a list in the form above. `make` (default `true`): also makes a figure for questions that have none. `replace` (default `false`): also writes over what is there already |

```js
const api = window.psychoacousticsSurvey;
const { questions } = await api.getQuestions();
const r = await api.setStimuli([{ q: "Q2", stimulus: "water being poured", answer: "Pouring water" }]);
// r.set: questions that got something, r.figuresMade: new figures, r.kept: left as they were (there was a text already), r.unknown: not in this survey
```

- Pass `replace: true` only when the teacher has asked you to change what is there. The teacher can undo it in the page.
- No function gives answers of students, or how many there are.
- Where the browser offers WebMCP, `get_questions` and `set_stimuli` are registered as tools.

### Analyses by condition (the results page)

When an experiment was run as a survey, the teacher's results page can group its trials (the rows of a grid, or several questions with the same choices) by condition and show the proportion correct, the share of an answer or the mean of numbers with its SD as a chart, a table and sentences. An AI can write the settings.

1. On the results page the teacher presses 条件別に集計 (Average by condition) under the question.
2. AIに頼む (Ask an AI) → 依頼文をコピー (Copy the request) copies a request with the questions, the choices, the order of the trials and the format below (no students' answers). The teacher gives it to the AI.
3. The teacher pastes the reply under まとめて入力 (Type or paste all at once) and presses 反映する (Apply). Anything that does not fit is named with its reason.

The settings stay in the browser in which the results page is open; nothing is sent to the server. When the same questions are handed out again another year, the settings of the last time come along.

**As text.** One line per condition, its levels in the order of the trials; the line `Answer:` holds the right answers. The numbers of the trials of each level, and a table pasted from a spreadsheet (one row per trial, the names in the first row), are read too.

```text
Pitch difference: large, medium, large, small, medium, small
Answer: up, up, down, up, down, down
```

```text
Pitch difference
large: 1, 3
medium: 2, 5
small: 4, 6
```

**As JSON.**

```text
{
  "title": "",
  "questions": ["q1"],
  "conditions": [
    { "name": "Pitch difference", "levels": ["large", "medium", "small"], "trials": ["large", "medium", "large", "small", "medium", "small"] }
  ],
  "right": ["up", "up", "down", "up", "down", "down"],
  "value": "right", "answer": "",
  "x": "Pitch difference", "color": "",
  "error": "sd", "chart": "bar", "dots": true, "chance": true
}
```

| Field | Value | Default | Meaning |
|---|---|---|---|
| `title` | text | "" | The title (up to 100 characters); "" makes one automatically. |
| `questions` | array of ids | the questions of the open analysis | The questions whose answers are the trials. |
| `conditions` | array | [] | The conditions (factors), 4 at most. Each has a `name`, its `levels` (in the order of the chart, 12 at most) and `trials`: the level of every trial in the order of the trials, exactly as many as there are trials, "" for a trial to leave out. |
| `right` | array | [] | The right answer of every trial in the order of the trials, in the words of the choices. In a quiz the answers registered there are used when it is left out. |
| `value` | `"right"` / `"answer"` / `"number"` | `"right"` | What is averaged: the proportion correct, the share of an answer, numbers. |
| `answer` | the words of a choice | "" | The choice to count when `value` is `"answer"`; "" shows all choices. |
| `x`, `color` | name of a condition / `"trial"` / id of a question | `x`: the first condition, `color`: "" | The horizontal axis and the colours. `"trial"` is each trial; the id of a question groups the respondents by their answer to it. |
| `error` | `"sd"` / `"se"` / `"ci"` / `"none"` | `"sd"` | The error bars: standard deviation between respondents, standard error, 95% confidence interval of the mean, none. |
| `chart` | `"bar"` / `"line"` / `"table"` | `"bar"` | Bars, lines, or a shaded table. |
| `dots`, `chance` | `true` / `false` | `true` | Each respondent's value as a dot; the chance level as a line. |

- Means and SDs are taken over the respondents, after averaging within each respondent and condition.
- For two or more analyses, put objects of this form into an array (20 at most per survey).
- Ask the teacher which trial belongs to which condition before writing the JSON. Do not guess.

`data-testid`s on the page: `an-make-<question id>`, `an-ai-open`, `an-copy-request`, `an-paste-open`, `an-paste`, `an-apply`, `an-msg` (what came in), `an-undo`; for each analysis (`<n>` is a1, a2 …) `an-card-<n>`, `an-table-<n>`, `an-text-<n>` (the result in words), `an-report-<n>` (saves the summary), `an-csv-<n>`.

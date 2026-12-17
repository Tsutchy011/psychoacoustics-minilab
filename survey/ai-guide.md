# アンケート・小テストの JSON 形式（AI 向けガイド）

聴覚心理学の授業用サイト「Psychoacoustics Minilab」のアンケート作成ページに取り込む、アンケート・小テスト（クイズ）・テンプレートセットの JSON 形式です。AI（チャットまたはエージェント）がこのガイドを読んで JSON を作成し、教員がそれを作成ページに取り込みます。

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
- 選択肢・行・列は文字列の配列で書き、クイズの正答は、その文字列のとおりに書いてください（番号は使いません）。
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
| `questions` | 配列 | （必須） | 質問と、質問以外の項目を表示順に並べます（合わせて60個まで）。 |

## 質問に共通の項目

| 項目 | 値 | 既定 | 説明 |
|---|---|---|---|
| `type` | 下の一覧 | （必須） | 質問の形式。 |
| `title` | 文字列 | "" | 質問文（200字まで）。 |
| `description` | 文字列 | "" | 補足（1500字まで、改行可）。 |
| `required` | `true` / `false` | `false` | 回答を必須にする。 |
| `visibility` | `"teacher"` / `"live"` / `"after"` | short・paragraph は `"teacher"`、ほかは `"live"` | クラスの集計結果を誰が見るか（下の「結果の公開」）。 |
| `tones`・`gap` | 下の「純音」 | なし | ページ上で合成する純音。 |
| `image`・`alt` | https の URL・文字列 | なし | 質問に添える画像と、その代替テキスト（200字まで）。 |
| `audio` | https の URL | なし | 質問に添える音声ファイル（mp3・m4a・wav など）。 |
| `video` | YouTube の URL | なし | 質問に添える動画。 |
| `answer`・`points`・`explain` | 下の「クイズ」 | なし | 正答・配点・解説（`quiz` が `true` のとき）。 |

1つの質問に添えられるのは、`tones`・`image`・`audio`・`video` のうち1つです。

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
| `"section"` | セクション（ここで改ページ） | `title`、`description` のみ |
| `"text"` | タイトルと説明 | `title`、`description` のみ |
| `"image"` | 画像 | `image`（https の URL）、`alt`、`title`、`description` |
| `"video"` | 動画 | `video`（YouTube の URL）、`title`、`description` |

`section`・`text`・`image`・`video` は質問ではない項目で、`required`・`visibility`・クイズの項目は使いません。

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

## クイズ（quiz が true のとき）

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

- 質問と項目は、合わせて60個まで。アンケート全体（取り込み後の形）で約32 KB（UTF-8）まで。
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
| `name` | 文字列 | 各テンプレートの名前（80字まで）。そのほかは「アンケートの形」と同じ `title`・`description`・`quiz`・`questions` です。 |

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

ブラウザを操作できる AI エージェントは、上の JSON を作成ページに直接取り込めます。どの方法でも、配布（リンクと QR コードの作成）と削除は教員がボタンで行います。保存していない変更がある下書きは、教員の了承を得て `force: true` を指定したときだけ置き換わります（置き換えた後も、ページの［元に戻す］で戻せます）。

### 1. ページの API（`window.psychoacousticsSurvey`）

作成ページを開いたブラウザでスクリプトを実行できるエージェント（ブラウザ拡張、Playwright、開発者ツールなど）は、次の関数を呼べます。どれも Promise を返します。

| 関数 | 内容 |
|---|---|
| `help()` | 関数の一覧とガイドの URL |
| `format({ kind, lang })` | 書き方の説明（［AI用プロンプトをコピー］と同じ文）。`kind`: `"form"` または `"set"` |
| `getDraft()` | 編集中のアンケート（作成ページの形式）、配布できない理由（`problems`）、未保存の変更があるか（`unsaved`） |
| `validate(survey)` | 取り込んだ場合の内容、または問題の箇所（下書きは変わりません） |
| `load(survey, { mode, force })` | 下書きに取り込みます。`mode`: `"replace"`（既定）または `"append"`。テンプレートセットはテンプレートセットとして保存されます |
| `check()` | 配布の前のチェック |
| `listSaved()` | このブラウザに保存したアンケート（科目ごと） |
| `saveToBrowser({ subject, asNew })` | 下書きをこのブラウザの科目に保存します（科目がなければ作られます。1科目20件まで） |
| `openSaved(id, { force })` | 保存したアンケートを下書きとして開きます |
| `saveFile()` | 控えのファイル（HTML）をダウンロードします |
| `showTab(tab)` | `"questions"`・`"settings"`・`"preview"` のタブを表示します |
| `makeLink(survey)` | 下の 3. のリンクを作ります |

`survey` は JSON のオブジェクトか、JSON を含む文字列です。失敗すると `{ ok: false, code, message }` が返り、形式の問題では `report`（AI に修正を依頼するための文）も付きます。

```js
const api = window.psychoacousticsSurvey;
const check = await api.validate(survey);      // 問題があれば check.message と check.report
if (check.ok) await api.load(survey);           // 未保存の変更があると code: "unsaved_changes"
await api.saveToBrowser({ subject: "聴覚心理学" });
```

### 2. WebMCP のツール

ブラウザが WebMCP（`document.modelContext`）に対応している場合、同じ操作がツールとして登録されます：`get_survey_format`・`get_draft`・`check_survey`・`load_survey`・`list_saved_surveys`・`save_to_browser`・`open_saved_survey`・`save_keep_file`・`show_tab`。2026年12月の時点では、Chrome の試験提供（オリジントライアル、またはフラグ）の機能です。

### 3. リンク（`#import=`）

作成ページの URL の後ろに `#import=` とアンケートを付けたリンクを開くと、［AI・テキストから一括取り込み］の画面に内容が表示され、教員が確認してから取り込みます（URL のこの部分はサーバーに送信されません）。`#import=` の後ろは次のいずれかです。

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

### 4. 画面の操作

ボタンや入力欄には役割の分かる名前（例：「Q2を削除」）と `data-testid` が付いています。主なもの：`tb-build`・`tb-open`・`open-ai`・`ai-paste`・`ai-read`・`ai-replace`・`ai-add`・`tab-questions`・`tab-settings`・`tab-distribute`・`saved-save`・`subject-select`・`q-card-<番号>`。

---

## English

The JSON format for surveys, quizzes and template sets that the survey editor of "Psychoacoustics Minilab" (a website for psychoacoustics classes) imports. An AI chat or agent reads this guide and writes the JSON; the teacher imports it in the editor.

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
| `questions` | array | (required) | Questions and other items in the order shown (at most 60 in all). |

### Fields of a question

| Field | For | Value | Default | Meaning |
|---|---|---|---|---|
| `type` | all | see the types | (required) | The question type. |
| `title` | all | string | "" | The question (at most 200 characters). |
| `description` | all | string | "" | More text (at most 1500 characters). |
| `required` | questions | `true` / `false` | `false` | An answer is required. |
| `visibility` | questions | `"teacher"` / `"live"` / `"after"` | `"teacher"` for short and paragraph, else `"live"` | Who sees the class results: the teacher only; students too, right after they send; students too, once the teacher releases them. Written answers themselves are never shown to students. |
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
| `validation` | short, paragraph | see below | none | A check of the answer. |
| `tones`, `gap` | questions | see below | none | Pure tones synthesized by the page. |
| `image`, `alt` | questions; the `image` item | https address, string | none | A picture and its alternative text. |
| `audio` | questions | https address | none | A sound file (mp3, m4a, wav …). |
| `video` | questions; the `video` item | YouTube address | none | A video. |
| `answer`, `points`, `explain` | marked types | see below | none | The right answer, points (whole number 0–100, default 1) and an explanation (at most 1000 characters). |

A question carries at most one of `tones`, `image`, `audio` and `video`. `min` and `max` mean the number of choices for checkbox, and the ends for scale.

Types: `"radio"` (choose one), `"dropdown"`, `"checkbox"` (choose any), `"short"` (short answer, at most 300 characters), `"paragraph"` (at most 2000 characters), `"scale"` (linear scale), `"rating"`, `"grid"` (one choice per row), `"checkgrid"` (check boxes per row), `"date"`, `"time"`, and the items that are not questions: `"section"` (a page break), `"text"` (a title and description), `"image"` (field `image`) and `"video"` (field `video`).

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

At most 60 questions and items and about 32 KB (UTF-8) for the whole survey; 40 options; 20 rows and 10 columns in a grid; 6 tones; 20 accepted answers. Longer text is shortened: title 200, description 1500, options 200, explain 1000, minLabel / maxLabel 60, tone label 20 characters.

### A template set

```
{ "schemaVersion": 1, "set": "Name of the set", "templates": [ { "name": "Week 1", "title": "…", "questions": [ … ] }, … ] }
```

`set` is the name of the set (at most 80 characters); `templates` holds at most 40 templates; each has a `name` (at most 80 characters) and the `title`, `description`, `quiz` and `questions` of a survey.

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

AI agents that can drive a browser can bring the JSON above into the editor directly. In every way, handing out (making the link and QR code) and deleting stay with the teacher's buttons. A draft with unsaved changes is replaced only with `force: true`, which an agent passes after the teacher agreed (Undo in the page still brings the draft back).

**1. The page API (`window.psychoacousticsSurvey`).** Agents that run scripts in the editor's page (browser extensions, Playwright, the developer console) can call these functions; each returns a Promise.

| Function | What it does |
|---|---|
| `help()` | The list of functions and the guide's address |
| `format({ kind, lang })` | How to write a survey (the same text as the copied prompt). `kind`: `"form"` or `"set"` |
| `getDraft()` | The survey being edited (the editor's format), what keeps it from being handed out (`problems`), unsaved changes (`unsaved`) |
| `validate(survey)` | What would be imported, or where the problem is (the draft does not change) |
| `load(survey, { mode, force })` | Into the draft: `mode` `"replace"` (default) or `"append"`. A template set is saved as a template set |
| `check()` | The check before handing out |
| `listSaved()` | The surveys saved in this browser, by subject |
| `saveToBrowser({ subject, asNew })` | Save the draft in this browser under a subject (made when missing; up to 20 per subject) |
| `openSaved(id, { force })` | Open a saved survey as the draft |
| `saveFile()` | Download the keep-copy file (HTML) |
| `showTab(tab)` | Show `"questions"`, `"settings"` or `"preview"` |
| `makeLink(survey)` | Make a link as in 3. below |

`survey` is a JSON object, or text that holds the JSON. A failure returns `{ ok: false, code, message }`; problems with the format add `report`, a text to send back to the AI.

```js
const api = window.psychoacousticsSurvey;
const check = await api.validate(survey);      // check.message and check.report on a problem
if (check.ok) await api.load(survey);           // code "unsaved_changes" when the draft has unsaved changes
await api.saveToBrowser({ subject: "Hearing Science" });
```

**2. WebMCP tools.** Where the browser offers WebMCP (`document.modelContext`), the same actions are registered as tools: `get_survey_format`, `get_draft`, `check_survey`, `load_survey`, `list_saved_surveys`, `save_to_browser`, `open_saved_survey`, `save_keep_file`, `show_tab`. As of December 2026 this is a Chrome trial feature (origin trial, or a flag).

**3. Links (`#import=`).** Opening the editor's address followed by `#import=` and a survey shows the survey in the AI import dialog, where the teacher checks it before importing (this part of an address is not sent to the server). After `#import=` comes one of:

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

**4. The page itself.** Buttons and boxes carry names that say what they act on ("Delete Q2") and `data-testid`s, among them: `tb-build`, `tb-open`, `open-ai`, `ai-paste`, `ai-read`, `ai-replace`, `ai-add`, `tab-questions`, `tab-settings`, `tab-distribute`, `saved-save`, `subject-select`, `q-card-<n>`.

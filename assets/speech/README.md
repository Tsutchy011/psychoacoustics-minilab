# Word recordings (speech)

Words for the spatial-release-from-masking experiment (`*/srm/`) and the experiment on speech in
modulated noise and reverberation (`*/reverb/`), in Japanese (`ja/`) and English (`en/`).
`words.json` lists the words, the voices and which words belong to each reverberation condition.

- **Voices:** synthesized with Gemini TTS (Google, model `gemini-3.8-flash-tts`) using two designed
  voices: a Japanese male voice in his 20s (`ja_male_20s`) and an American English male voice in his
  20s (`en_male_20s`); the prompts are in `words.json`. Google does not claim ownership of content
  generated with the Gemini API. The audio was generated once and is kept as files, because each
  generation sounds slightly different.
- **Japanese words:** 24 four-mora words chosen from the FW07 word list (familiarity rank 4, speech
  reception threshold near the average). Only the list was used; no FW07 recordings are included.
- **English words:** 24 spondees (two-syllable compound words read with equal stress) chosen from
  common words.
- **Processing:** the same as the class version (Musashino University, 2026): silences trimmed and
  50 ms added before and after, levels matched on the voiced part, speech-shaped noise made from the
  long-term spectrum of the words with random phase, 24 kHz, 16 bit.
  - `srm/`: words from the front; noise from the front (`noise_front.wav`) or 90° to the right
    (`noise_right90.wav`), made with the SADIE II HRIRs in `../hrir/`
    (© University of York, Apache-2.0; see `../hrir/README.md`).
  - `reverb/`: the same sound to both ears. Steady noise, noise modulated at 8 Hz, and modulated
    noise with reverberation from an impulse response measured by the author in a large hall
    (T60 = 1.49 s). The impulse response itself is not included. Words and noises are written at
    the same reference level, so the page sets any signal-to-noise ratio with two gains.
    `sample.wav` is the word of the page's sample button (テブクロ / horseshoe), made the same way; it is not one of
    the 24 test words, so no test word is heard beforehand.
- **Licence:** CC BY 4.0 (Shinya Tsuji), except that the `srm/` files also contain the SADIE II
  HRIRs under Apache-2.0 (attribution in `../hrir/README.md`).

---

# 単語の音声

SRM（方向性マスキング解除）の実験（`*/srm/`）と、変調雑音・残響下の語音了解度の実験（`*/reverb/`）で使う単語の音です。日本語（`ja/`）と英語（`en/`）があります。`words.json` に、単語、声、残響の条件ごとの単語の割り当てを書いています。

- **声：** Gemini TTS（Google、`gemini-3.8-flash-tts`）で、設計した2つの声で合成しました。日本語は20代の男性（`ja_male_20s`）、英語は20代の米国英語の男性（`en_male_20s`）です。声の設計に使った文は `words.json` にあります。Gemini API で生成した内容について、Google は所有権を主張しません。生成するたびに少しずつ違う音になるので、一度作った音をファイルとして固定しています。
- **日本語の単語：** FW07 の語彙表から、親密度ランク4・4モーラ・SRT が平均近傍の24語を選びました（語の選定にだけ使い、FW07 の音声は含みません）。
- **英語の単語：** よく知られた語から、2音節の複合語で2つの音節を同じ強さで読む語（スポンディー）を24語選びました。
- **処理：** 授業版（武蔵野大学、2026年）と同じです。前後の無音を切って 50 ms ずつ足し、声の出ている区間で大きさをそろえ、単語の長時間スペクトルから位相だけ無作為にした雑音を作りました（24 kHz、16 bit）。
  - `srm/`：単語は正面、雑音は正面（`noise_front.wav`）または右90°（`noise_right90.wav`）。方向は `../hrir/` の SADIE II の HRIR でつけました（© University of York、Apache 2.0）。
  - `reverb/`：両耳に同じ音。定常雑音、8 Hz で変調した雑音、変調雑音＋残響（作成者が大ホールで測ったインパルス応答、T60 = 1.49 秒。インパルス応答そのものは含みません）。単語と雑音は同じ基準の大きさで書き出してあるので、ページ側の2つの利得で任意の SN 比にできます。`sample.wav` は［見本を再生］の単語（テブクロ／horseshoe）で、同じ処理で作りました。本番の24語とは別の語なので、本番の語を前もって聞くことはありません。
- **ライセンス：** CC BY 4.0（辻 慎也）。ただし `srm/` の音には SADIE II の HRIR（Apache 2.0、出典は `../hrir/README.md`）も含まれます。

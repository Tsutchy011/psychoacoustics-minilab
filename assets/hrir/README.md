# Head-related impulse responses (HRIRs)

`sadie2-d1-48k.json` holds the HRIRs of 24 horizontal-plane directions (every 15°) for the
sound-localization experiment: its six answer directions (front, 45° and 90° left and right, back)
and the draggable reference panel. The front and right-90° responses were also used to make the
word and noise sounds of the SRM experiment (`../speech/*/srm/`).

- **Source:** SADIE II database, subject D1 (Neumann KU100 dummy head),
  file `D1_48K_24bit_256tap_FIR_SOFA.sofa` in `D1_HRIR_SOFA.zip`,
  https://doi.org/10.5281/zenodo.12092466
- **Copyright and licence:** Copyright 2018, University of York. Licensed under the Apache License,
  Version 2.0 (see `LICENSE-Apache-2.0.txt` in this folder). This folder is not covered by the
  repository's MIT licence.
- **Reference:** Armstrong C, Thresh L, Murphy D, Kearney G (2018) A perceptual evaluation of
  individual and non-individual HRTFs: a case study of the SADIE II database.
  *Applied Sciences* 8(11), 2029. https://doi.org/10.3390/app8112029
- **Changes:** the 24 directions were copied from the SOFA file without other changes
  (values rounded to 6 significant digits). `itd` (the low-frequency interaural time difference of
  each direction, in samples) was computed from them. `tools/build-hrir.py` makes the file again from
  the original SOFA file, which is not included here.

Format: `hrir["<deg>"] = [left ear, right ear]`, 256 taps at 48 kHz, and `itd["<deg>"]` in samples
(+ = left ear later), where `<deg>` runs from −165 to 180 in 15° steps (0 = front, + = right, 180 = back).

---

# 頭部インパルス応答（HRIR）

`sadie2-d1-48k.json` は、音源定位の実験で使う水平面の24方向（15°おき）の頭部インパルス応答です。回答の6方向（正面、左右45°・90°、後方）と、ドラッグで動かす見本に使います。正面と右90°は、SRM の実験の単語と雑音の音（`../speech/*/srm/`）を作るのにも使いました。

- **出典：** SADIE II データベースの D1（ダミーヘッド Neumann KU100）、`D1_HRIR_SOFA.zip` の
  `D1_48K_24bit_256tap_FIR_SOFA.sofa`（https://doi.org/10.5281/zenodo.12092466）
- **著作権とライセンス：** Copyright 2018, University of York。Apache License 2.0（このフォルダの
  `LICENSE-Apache-2.0.txt`）。このフォルダには、リポジトリの MIT ライセンスは適用されません。
- **変更：** 24方向をそのまま取り出しただけです（有効数字6けたに丸め）。`itd`（方向ごとの低い音の両耳間時間差、標本数）は
  そこから計算した値です。元の SOFA ファイルから `tools/build-hrir.py` で作り直せます（SOFA ファイルは含めていません）。

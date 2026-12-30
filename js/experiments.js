// The list of experiments. Adding one = a folder in experiments/ and one line here.
// Titles and one-line descriptions live in locales/*.js under "exp.<id>.title" and "exp.<id>.lead";
// chart words live in experiments/<id>/i18n/*.js.
//   minutes: class time;  needs: what each student needs;  collect: class results on the share page;
//   ready: the student page has been moved to this site (the others are still in the class version);
//   kw: extra search words for the list on the top page (any language).

import { add } from "./i18n.js";
import { SITE_ROOT, API_BASE } from "../config.js";

export const TOPICS = ["loudness", "frequency", "time", "space", "speech", "scene", "room"];

export const EXPERIMENTS = [
  { id: "magnitude", topic: "loudness", minutes: 15, needs: "earphones", method: "magnitude", collect: true, ready: true,
    kw: "ラウドネス マグニチュード推定 べき法則 べき指数 スティーヴンス Stevens power law sone ソーン" },
  { id: "equal_loudness", topic: "loudness", minutes: 15, needs: "earphones", method: "adjust", collect: true, ready: true,
    kw: "等ラウドネス曲線 ラウドネス フォン phon 調整法 ISO 226 equal-loudness" },
  { id: "freq_dl", topic: "frequency", minutes: 15, needs: "earphones", method: "afc2", collect: true, ready: true,
    kw: "周波数弁別閾 弁別閾 DL JND ピッチ 音の高さ 上下法 2AFC 強制選択 frequency discrimination" },
  { id: "masking_pattern", topic: "frequency", minutes: 20, needs: "earphones", method: "limits", collect: true, ready: true,
    kw: "マスキング マスキングパターン 帯域雑音 マスカー 閾値 上方への広がり upward spread of masking" },
  { id: "ptc", topic: "frequency", minutes: 20, needs: "earphones", method: "limits", collect: true, ready: true,
    kw: "PTC 心理物理的同調曲線 聴覚フィルタ 臨界帯域 ERB マスキング tuning curve auditory filter" },
  { id: "combination_tone", topic: "frequency", minutes: 15, needs: "earphones", method: "adjust", collect: true, ready: true,
    kw: "結合音 歪み 差音 2f1-f2 2f₁−f₂ 非線形 耳音響放射 DPOAE distortion product" },
  { id: "gap_detection", topic: "time", minutes: 15, needs: "earphones", method: "afc2", collect: true, ready: true,
    kw: "ギャップ検知 時間分解能 無音区間 2AFC 上下法 gap detection temporal resolution" },
  { id: "tmtf", topic: "time", minutes: 15, needs: "earphones", method: "afc3", collect: true, ready: true,
    kw: "TMTF 時間変調伝達関数 振幅変調 AM 変調検知閾 変調周波数 変調深度 時間分解能 3AFC 上下法 強制選択 temporal modulation transfer function amplitude modulation detection Viemeister" },
  { id: "localization", topic: "space", minutes: 20, needs: "earphones", method: "afc6", collect: true, ready: true,
    kw: "音源定位 方向 前後誤判定 前後の混同 ITD ILD HRTF 頭部伝達関数 ダミーヘッド KU100 SADIE 両耳 front-back confusion" },
  { id: "srm", topic: "space", minutes: 20, needs: "earphones", method: "speech", collect: true, ready: true,
    kw: "SRM マスキング解除 空間的マスキング解除 両耳 カクテルパーティー効果 単語 SN比 HRTF spatial release" },
  { id: "reverb", topic: "speech", minutes: 20, needs: "earphones", method: "speech", collect: true, ready: true,
    kw: "残響 変調雑音 ディップ聴取 語音 了解度 単語 マスキング解除 glimpsing reverberation intelligibility" },
  { id: "streaming", topic: "scene", minutes: 10, needs: "earphones", method: "limits", collect: true, ready: true,
    kw: "音脈分凝 ストリーミング 聴覚情景分析 ASA 交替音 テンポ van Noorden stream segregation" },
  { id: "reverb_time", topic: "room", minutes: 10, needs: "group", method: "schroeder", collect: false, ready: true,
    kw: "残響時間 RT60 T20 シュレーダー 室内音響 手拍子 録音 減衰曲線 reverberation time Schroeder" },
];

export const byId = id => EXPERIMENTS.find(e => e.id === id) || null;

/** The page a student opens for one experiment (optionally in a class). */
export function pageUrl(id, sid = "", { hash = false } = {}) {
  const u = new URL(`experiments/${id}/` + (API_BASE === "demo" ? "index.html" : ""), SITE_ROOT);
  if (sid) {
    if (hash) u.hash = "s=" + sid;
    else u.searchParams.set("s", sid);
  }
  return u.href;
}

const loaded = new Map();
/** Load an experiment's result reader and chart (spec.js) with its words. */
export function loadSpec(id) {
  if (!loaded.has(id)) {
    loaded.set(id, Promise.all([
      import(`../experiments/${id}/spec.js`),
      import(`../experiments/${id}/i18n/ja.js`),
      import(`../experiments/${id}/i18n/en.js`),
    ]).then(([spec, ja, en]) => {
      add("ja", ja.default, id + ".");
      add("en", en.default, id + ".");
      return spec.default;
    }));
  }
  return loaded.get(id);
}

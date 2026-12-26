// The pictures made from the icon (assets/icon.svg): the one for the home screen of an iPhone, and the card that shows when
// the address of the top page is shared. Run it again after a change of the icon or of the words below; the icon of the
// browser's tab is favicon.svg, a copy of assets/icon.svg.
//
//   node tools/brand-images.mjs          (needs the tools for the browser tests: npm ci && npx playwright install chromium;
//   PW_CHANNEL=chrome node tools/…        or the Google Chrome installed on this computer)
//
//   assets/apple-touch-icon.png  180 × 180
//   assets/ogp.png              1200 × 630
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const at = p => new URL("../" + p, import.meta.url);
const icon = await readFile(at("assets/icon.svg"), "utf8");
await copyFile(at("assets/icon.svg"), at("favicon.svg"));

// iPhones cut the corners themselves: here the colour goes to the edge (what is transparent would turn black)
const TOUCH = `<style>body { margin: 0; background: #1E3A8A; } svg { display: block; width: 180px; height: 180px; }</style>${icon}`;

const CARD = `<!doctype html><html lang="ja"><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body {
    display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 68px; width: 1200px; height: 630px; padding: 0 76px 0 84px;
    background: linear-gradient(128deg, #172E6E 0%, #1E3A8A 48%, #162447 100%); color: #fff;
    font-family: "Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif;
  }
  .icon svg { display: block; width: 268px; height: 268px; border-radius: 63px; box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.22), 0 26px 60px rgba(4, 10, 30, 0.45); }
  .name { display: flex; align-items: center; gap: 30px; }
  .name b { font-size: 98px; font-weight: 800; line-height: 1; letter-spacing: -0.015em; }
  .name i { width: 3px; height: 98px; border-radius: 2px; background: rgba(255, 255, 255, 0.42); }
  .name span { font-size: 40px; font-weight: 700; line-height: 1.32; white-space: nowrap; }
  .en { margin-top: 40px; color: #BBD3FF; font-size: 27px; font-weight: 600; line-height: 1.45; }
  .ja { margin-top: 20px; color: rgba(255, 255, 255, 0.92); font-size: 27px; font-weight: 500; line-height: 1.6; }
</style>
<div class="icon">${icon}</div>
<div>
  <p class="name"><b>MiniLab</b><i></i><span>聴覚心理学<br>ミニ実験サイト</span></p>
  <p class="en">Psychoacoustics MiniLab —<br>Interactive Classroom Experiments &amp; Live Results</p>
  <p class="ja">スマホで短い聴覚の実験に参加し、<br>クラスの結果をその場で共有できます。</p>
</div></html>`;

const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
for (const [file, html, width, height] of [["assets/apple-touch-icon.png", TOUCH, 180, 180], ["assets/ogp.png", CARD, 1200, 630]]) {
  // Drawn four times as large, then halved twice: the edge of the curve comes out smoother than drawn at its own size
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 4 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const large = (await page.screenshot()).toString("base64");
  const small = await page.evaluate(async ([data, w]) => {
    let from = new Image();
    from.src = "data:image/png;base64," + data;
    await from.decode();
    for (let to = from.width / 2; to >= w; to /= 2) {
      const c = Object.assign(document.createElement("canvas"), { width: to, height: (from.height * to) / from.width });
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(from, 0, 0, c.width, c.height);
      from = c;
    }
    return from.toDataURL("image/png").split(",")[1];
  }, [large, width]);
  await writeFile(at(file), Buffer.from(small, "base64"));
  console.log(`${file}  ${width} × ${height}`);
}
await browser.close();

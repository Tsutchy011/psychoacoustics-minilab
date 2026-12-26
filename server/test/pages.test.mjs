// What every page of the site has in its <head>: its title with the name of the site, the icon, the colour of the browser's
// bar; and the card that shows where the address of the top page is shared.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ja from "../../locales/ja.js";
import en from "../../locales/en.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => readFileSync(path.join(ROOT, p), "utf8");
const inFolder = d => readdirSync(path.join(ROOT, d)).filter(f => f.endsWith(".html")).map(f => path.join(d, f));
const PAGES = [...inFolder("."), ...inFolder("survey"), ...readdirSync(path.join(ROOT, "experiments")).map(x => `experiments/${x}/index.html`).filter(p => existsSync(path.join(ROOT, p)))];
/** The one value of a tag in the head. */
const one = (page, re) => {
  const hits = [...read(page).matchAll(re)];
  assert.equal(hits.length, 1, `${page}: ${re} is there ${hits.length} times`);
  return hits[0][1];
};
/** Width and height of a PNG file. */
const sizeOf = p => { const b = readFileSync(path.join(ROOT, p)); assert.equal(b.toString("latin1", 1, 4), "PNG", p); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test("every page: its own name and the site's in the title, the icon, and the colour of the browser's bar", () => {
  assert.ok(PAGES.length >= 19, `only ${PAGES.length} pages were found`);
  for (const page of PAGES) {
    const title = one(page, /<title>(.*)<\/title>/g);
    if (page === "index.html") assert.equal(title, ja["site.full"]);
    else assert.match(title, /^[^|]+ \| MiniLab（聴覚心理学 ミニ実験サイト）$/, page);
    for (const [re, file] of [[/<link rel="icon" type="image\/svg\+xml" href="([^"]+)">/g, "favicon.svg"], [/<link rel="apple-touch-icon" href="([^"]+)">/g, "assets/apple-touch-icon.png"]])
      assert.equal(path.join(path.dirname(page), one(page, re)), path.normalize(file), page);
    assert.equal(one(page, /<meta name="theme-color" content="([^"]+)">/g), "#1E3A8A", page);
  }
});

test("the name of the site in both languages", () => {
  assert.equal(ja["site.full"], "MiniLab｜聴覚心理学 ミニ実験サイト");
  assert.equal(ja["site.page"], "MiniLab（聴覚心理学 ミニ実験サイト）");
  assert.equal(en["site.full"], "MiniLab — Psychoacoustics Minilab");
  for (const w of [ja, en]) for (const k of ["site.full", "site.page"]) assert.ok(w[k].includes(w["site.name"]) && w[k].includes(w["site.sub"]), k);
});

test("the icon is one drawing, and the pictures made from it have the size they need", () => {
  assert.equal(read("favicon.svg"), read("assets/icon.svg"));
  assert.deepEqual(sizeOf("assets/apple-touch-icon.png"), [180, 180]);
  assert.deepEqual(sizeOf("assets/ogp.png"), [1200, 630]);
});

test("the top page has the card for sharing, with whole addresses; the pages of a teacher's materials stay out of searches", () => {
  const og = Object.fromEntries([...read("index.html").matchAll(/<meta (?:property|name)="((?:og|twitter):[a-z:_]+)" content="([^"]*)">/g)].map(m => [m[1], m[2]]));
  assert.equal(og["og:title"], ja["site.full"]);
  assert.equal(og["og:site_name"], ja["site.name"]);
  assert.equal(og["og:type"], "website");
  assert.equal(og["twitter:card"], "summary_large_image");
  assert.ok(og["og:description"].length > 20);
  const image = new URL(og["og:image"]);
  assert.equal(image.protocol, "https:");
  assert.ok(image.href.startsWith(og["og:url"]) && existsSync(path.join(ROOT, image.href.slice(og["og:url"].length))), image.href);
  for (const page of ["share.html", "survey/edit.html"]) assert.equal(one(page, /<meta name="robots" content="([^"]+)">/g), "noindex", page);
});

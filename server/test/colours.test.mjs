// The colours of css/tokens.css. What is filled and has words on it uses the pairs made for it (--navy-fill with --on-navy
// …), never the colour of words and lines (--navy): on a dark ground that one is bright, and white words on it are lost.
// How the pages look with them: tests/e2e/colours.spec.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LIGHT as SAVED, DEEPEST } from "../../js/charts.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => readFileSync(path.join(ROOT, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = read("css/tokens.css");
const block = start => { const i = tokens.indexOf(start + " {"); assert.ok(i >= 0, start); return Object.fromEntries([...tokens.slice(i, tokens.indexOf("}", i)).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()])); };
const LIGHT = block(":root"), DARK = { ...LIGHT, ...block(':root[data-theme="dark"]') };

const light = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("the words on every filled colour are white, and stand out from it", () => {
  for (const [name, T] of [["light", LIGHT], ["dark", DARK]]) {
    for (const [on, fill, least] of [["on-navy", "navy-fill", 4.5], ["on-navy", "navy-fill-hover", 4.5], ["on-accent", "accent-fill", name === "light" ? 4 : 4.5], ["on-blue", "blue-fill", 4.5], ["on-err", "err-fill", 4.5]]) {
      assert.equal(T[on], "#FFFFFF", `${name}: --${on}`);
      assert.ok(ratio(T[on], T[fill]) >= least, `${name}: --${on} on --${fill} is ${ratio(T[on], T[fill]).toFixed(2)} : 1`);
    }
    assert.ok(ratio(T["on-tab"], T.tab) >= 4.5, `${name}: the chosen tab`);
  }
});

test("words in every colour stand out from the ground, from a card and from what is set off on it", () => {
  for (const [name, T] of [["light", LIGHT], ["dark", DARK]]) {
    for (const words of ["ink", "muted", "navy", "navy-hover", "accent", "blue", "ok", "warn", "err"]) {
      for (const ground of ["bg", "paper", "soft"]) {
        const least = name === "light" && words === "accent" ? 3.5 : 4.5;      // the orange of the maintainer's slides
        assert.ok(ratio(T[words], T[ground]) >= least, `${name}: --${words} on --${ground} is ${ratio(T[words], T[ground]).toFixed(2)} : 1`);
      }
    }
    for (const kind of ["ok", "warn", "err"]) assert.ok(ratio(T[kind], T[kind + "-soft"]) >= 4.5, `${name}: --${kind} on --${kind}-soft`);
  }
});

test("the words on a tile of a chart stand out from it, also where the colour is deepest", () => {
  const over = (fill, ground, part) => "#" + [1, 3, 5].map(i => Math.round(parseInt(fill.slice(i, i + 2), 16) * part + parseInt(ground.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, "0")).join("");
  for (const [name, T, deep] of [["light", LIGHT, DEEPEST.light], ["dark", DARK, DEEPEST.dark], ["a saved picture", { ...SAVED, "chart-bg": SAVED.chartBg }, DEEPEST.light]]) {
    for (const c of ["blue", "dot", "accent"]) {
      const tile = over(T[c], T["chart-bg"], deep);
      assert.ok(ratio(T.ink, tile) >= 4.5, `${name}: --ink on --${c} is ${ratio(T.ink, tile).toFixed(2)} : 1`);
    }
  }
});

test("a rule never puts words made for a fill on the colour of words and lines, nor the other way round", () => {
  const files = [...readdirSync(path.join(ROOT, "css")).map(f => "css/" + f), ...readdirSync(path.join(ROOT, "experiments")).map(x => `experiments/${x}/style.css`).filter(p => existsSync(path.join(ROOT, p)))];
  let fills = 0;
  for (const file of files) {
    for (const [, sel, body] of read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const at = `${file}: ${sel.trim()}`, back = (body.match(/(?:^|[;\s])background(?:-color)?:\s*([^;]+)/) || [])[1] || "", words = (body.match(/(?:^|[;\s])color:\s*([^;]+)/) || [])[1] || "";
      const fill = (back.match(/^var\(--(navy|accent|blue|err)-fill/) || [])[1], on = (words.match(/^var\(--on-(navy|accent|blue|err)\)/) || [])[1];
      if (fill) fills++;
      if (/^var\(--(navy|accent|blue|err)(-hover)?\)/.test(back)) assert.equal(words && !/\.sva-err::before/.test(sel) ? words : "", "", `${at}: words on the colour of words and lines`);
      if (fill && words) assert.equal(on, fill, at);
      if (on && back) assert.equal(fill, on, at);
      assert.ok(!/(^|\s)(color|border-color|stroke):[^;]*var\(--(accent|blue|err)-fill/.test(body) || fill, `${at}: a fill as the colour of words or lines`);
    }
  }
  assert.ok(fills >= 15, `only ${fills} filled rules were found`);
});

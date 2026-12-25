// css/feel.css (how the pages feel under the hand) is for the pages of teachers and students only: the measuring screens
// must not load it, so that no transition can touch their timing. And it names only parts that exist.
//   node --test server/test/feel.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = file => readFileSync(path.join(root, file), "utf8");
const styles = html => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1].split("/").pop());

test("the measuring screens do not load css/feel.css", () => {
  const screens = readdirSync(path.join(root, "experiments"), { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(path.join(root, "experiments", d.name, "index.html")));
  assert.ok(screens.length >= 10, `${screens.length} screens found`);
  for (const d of screens) {
    assert.doesNotMatch(read(`experiments/${d.name}/index.html`), /feel\.css/, d.name);
    for (const file of readdirSync(path.join(root, "experiments", d.name)).filter(f => /\.(css|m?js)$/.test(f))) assert.doesNotMatch(read(`experiments/${d.name}/${file}`), /feel\.css/, `${d.name}/${file}`);
  }
});

test("the other pages load it last, over the styles of their parts", () => {
  for (const page of ["index.html", "lesson.html", "privacy.html", "share.html", "survey/index.html", "survey/edit.html"]) assert.equal(styles(read(page)).at(-1), "feel.css", page);
});

test("css/feel.css names only parts that exist, and stops every movement for 「動きを減らす」", () => {
  const css = read("css/feel.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const files = ["index.html", "lesson.html", "privacy.html", "share.html", "survey/index.html", "survey/edit.html", ...["js", "js/survey", "survey"].flatMap(dir => readdirSync(path.join(root, dir)).filter(f => f.endsWith(".js")).map(f => `${dir}/${f}`))];
  const pages = files.map(read).join("\n"), known = new Set(pages.match(/[a-z][a-z0-9-]*/g));
  const named = new Set([...css.matchAll(/\.([a-z][a-z0-9-]*)(?=[\s.,:)[>{])/g)].map(m => m[1]));
  assert.ok(named.size > 40, `${named.size} names found`);
  assert.deepEqual([...named].filter(n => !known.has(n)), []);
  const still = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  *"));
  assert.match(still, /\*, \*::before, \*::after \{ transition: none !important; animation: none !important; \}/);
});

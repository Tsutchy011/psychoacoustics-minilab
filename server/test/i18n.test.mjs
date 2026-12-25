// Tests that the Japanese and English words match: every word list in ja has its en twin with the same keys, the
// same {names} filled in, and English words written as functions (for plurals) take what the Japanese fill in. No key
// stands twice in a list (the second would silently win).
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const at = p => new URL(p, root);

/** Every pair of word lists: [ja path, en path] (relative to the repository). */
function pairs() {
  const out = [];
  for (const dir of ["locales/", "js/survey/i18n/", "survey/i18n/"]) {
    for (const f of readdirSync(at(dir))) {
      const m = f.match(/^(?:(.+)\.)?ja\.js$/);
      if (m) out.push([dir + f, dir + (m[1] ? m[1] + "." : "") + "en.js"]);
    }
  }
  for (const id of readdirSync(at("experiments/"))) {
    if (existsSync(at(`experiments/${id}/i18n/ja.js`))) out.push([`experiments/${id}/i18n/ja.js`, `experiments/${id}/i18n/en.js`]);
  }
  return out;
}
const names = s => [...new Set([...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort();

test("ja and en: the same keys, the same {names}, and English functions that take the Japanese names", async () => {
  const list = pairs();
  assert.ok(list.length >= 18, "the word lists are found");
  for (const p of ["locales/ja.js", "locales/workspace.ja.js"]) assert.ok(list.some(([ja]) => ja === p), p);
  assert.ok(list.some(([ja]) => ja === "survey/i18n/edit.ja.js"));
  for (const [jaPath, enPath] of list) {
    assert.ok(existsSync(at(enPath)), `${enPath} is there`);
    const ja = (await import(at(jaPath))).default, en = (await import(at(enPath))).default;
    const onlyJa = Object.keys(ja).filter(k => !(k in en)), onlyEn = Object.keys(en).filter(k => !(k in ja));
    assert.deepEqual([onlyJa, onlyEn], [[], []], `${jaPath}: keys in one language only`);
    for (const k of Object.keys(ja)) {
      const a = ja[k], b = en[k];
      if (typeof a === "string" && typeof b === "string") {
        assert.deepEqual(names(b), names(a), `${enPath} "${k}": the same {names} as in Japanese`);
      } else if (typeof a === "string" && typeof b === "function") {
        const vars = Object.fromEntries(names(a).map(n => [n, 7]));
        const s = b(vars);
        assert.equal(typeof s, "string", `${enPath} "${k}" gives words`);
        assert.ok(!/undefined|NaN/.test(s), `${enPath} "${k}": ${s}`);
        if (names(a).length) assert.ok(s.includes("7"), `${enPath} "${k}" uses what is filled in: ${s}`);
      } else {
        assert.equal(typeof a, typeof b, `${jaPath} "${k}": the same kind of value in both languages`);
      }
    }
  }
});

test("no key is written twice in a word list", () => {
  for (const path of pairs().flat()) {
    const seen = new Set(), twice = [];
    for (const [, k] of readFileSync(at(path), "utf8").matchAll(/^\s*"([\w.:-]+)"\s*:/gm)) { if (seen.has(k)) twice.push(k); seen.add(k); }
    assert.ok(seen.size, `${path}: the keys are found`);
    assert.deepEqual(twice, [], path);
  }
});

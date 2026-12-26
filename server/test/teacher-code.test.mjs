// Tests for the teacher code (js/teacher-code.js): the code as it is typed, its last character, and what is encrypted.
// Run from the repository root:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { CODE_LEN, canSeal, newCode, placeOf, readCode, showCode } from "../../js/teacher-code.js";
import { b64url, unb64url, through } from "../../js/bytes.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const ABC = "23456789abcdefghjkmnpqrstuvwxyz";
const older = !canSeal() && "this Node has no Web Crypto or no compression streams";

test("a new code: 20 characters without the ones that are easy to misread, never the same, all characters in use", () => {
  const codes = Array.from({ length: 400 }, newCode), seen = new Set(codes.join(""));
  for (const c of codes) {
    assert.match(c, /^[23456789abcdefghjkmnpqrstuvwxyz]{20}$/);
    assert.deepEqual(readCode(c), { code: c });
  }
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(seen.size, ABC.length);
  assert.match(showCode(codes[0]), /^.{5}-.{5}-.{5}-.{5}$/);
});

test("every single wrong character and every two that changed places are found before anything is sent", () => {
  for (let round = 0; round < 4; round++) {
    const code = newCode();
    for (let i = 0; i < CODE_LEN; i++) {
      for (const c of ABC) if (c !== code[i]) assert.equal(readCode(code.slice(0, i) + c + code.slice(i + 1)).error, "typo", `character ${i + 1}`);
      for (let j = i + 1; j < CODE_LEN; j++) {
        if (code[i] === code[j]) continue;
        const s = [...code];
        [s[i], s[j]] = [s[j], s[i]];
        assert.equal(readCode(s.join("")).error, "typo", `${i + 1} and ${j + 1} changed places`);
      }
    }
  }
});

test("a code is read however it was written down: groups, capitals, full-width characters, other hyphens, the whole link", () => {
  const code = newCode(), shown = showCode(code), wide = [...shown].map(c => (c === "-" ? "－" : String.fromCharCode(c.charCodeAt(0) + 0xfee0))).join("");
  for (const s of [shown, shown.toUpperCase(), ` ${shown}\n`, shown.replaceAll("-", " "), shown.replaceAll("-", "ー"), shown.replaceAll("-", "‐"), shown.replaceAll("-", "\u200b"), wide,
    `https://example.test/minilab/teacher.html#code=${code}`, `https://example.test/teacher.html?lang=en#x=1&code=${shown}`]) assert.deepEqual(readCode(s), { code }, s);
});

test("what cannot be a teacher code is said for what it is", () => {
  const code = newCode();
  assert.equal(readCode("").error, "empty");
  assert.equal(readCode(null).error, "empty");
  assert.equal(readCode(" - ").error, "empty");
  assert.equal(readCode("k7m3x9p").error, "class", "a class code is for students");
  assert.deepEqual({ ...readCode(code.slice(0, 17)) }, { code: "", error: "length", n: 17 });
  assert.deepEqual({ ...readCode(code + "22") }, { code: "", error: "length", n: 22 });
  const o = readCode("o0" + code.slice(2));
  assert.equal(o.error, "letters");
  assert.deepEqual(o.bad, ["o", "0"]);
  assert.equal(readCode("教員コード").error, "letters");
});

test("a code gives the same place and keys every time; another code gives others; none of them shows the code", { skip: older }, async () => {
  const code = newCode(), a = await placeOf(code), b = await placeOf(code), c = await placeOf(newCode());
  assert.match(a.id, /^[A-Za-z0-9_-]{22}$/);
  assert.match(a.key, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual([a.id, a.key], [b.id, b.key]);
  assert.notEqual(a.id, c.id);
  assert.notEqual(a.key, c.key);
  assert.ok(!a.key.includes(a.id) && !JSON.stringify([a.id, a.key]).includes(code));
});

// (Made with node:crypto: hkdfSync and createCipheriv. The code is no real one: its last character does not fit.)
test("the place and keys stay what they are: a change here would lock every teacher out", { skip: older }, async () => {
  const p = await placeOf("23456789abcdefghjkmn");
  assert.equal(p.id, "D50VGIqjZhcr1aLu3iosGg");
  assert.equal(p.key, "iqNMg6UJSvbQYhztXUfPeJ2SijGhaxW51Xz2Inl6fys");
  assert.deepEqual(await p.open("lists", "BwcHBwcHBwcHBwcH_V28oIfV9S-J_H4SUOaFx5oNxNkdip2Tkl_KmhYqFOOHO5UP2lmq5STL96l23jp5F13-DMNOYWnDuCI"), { v: 1, note: "授業" });
});

test("sealed: the same browser code opens it again, every time as another text, small, and with nothing readable in it", { skip: older }, async () => {
  const code = newCode(), here = await placeOf(code), there = await placeOf(code);
  const value = { v: 1, items: Object.fromEntries(Array.from({ length: 200 }, (_, i) => ["s:" + i, { title: `第${i}回 ふりかえり`, form: { items: [{ title: "今日の講義で分からなかったこと" }] } }])) };
  const one = await here.seal("lists", value), two = await here.seal("lists", value);
  assert.notEqual(one, two);
  assert.match(one, /^[A-Za-z0-9_-]+$/);
  assert.ok(one.length < JSON.stringify(value).length / 3, "compressed before it is encrypted");
  assert.deepEqual(await there.open("lists", one), value);
  assert.deepEqual(await there.open("lists", two), value);
  const raw = Buffer.from(unb64url(one)).toString("utf8");
  for (const word of ["ふりかえり", "items", code]) assert.ok(!raw.includes(word));
});

test("a wrong code, another name, a changed or cut text: unreadable, and never something else", { skip: older }, async () => {
  const p = await placeOf(newCode()), q = await placeOf(newCode()), text = await p.seal("lists", { a: 1 });
  const flip = text.slice(0, 40) + (text[40] === "A" ? "B" : "A") + text.slice(41);
  for (const [who, name, s] of [[q, "lists", text], [p, "kept", text], [p, "lists", flip], [p, "lists", text.slice(0, -6)], [p, "lists", ""], [p, "lists", "%%%"]]) {
    await assert.rejects(who.open(name, s), e => e.code === "unreadable");
  }
});

test("bytes as text and back, long ones too, and a limit when they are unpacked", { skip: older }, async () => {
  const b = crypto.getRandomValues(new Uint8Array(60_000));
  assert.deepEqual(unb64url(b64url(b)), b);
  for (const n of [0, 1, 2, 3, 4, 5]) assert.deepEqual(unb64url(b64url(b.subarray(0, n))), b.slice(0, n));
  assert.throws(() => unb64url("a%b"));
  const small = await through(new Uint8Array(100_000), new CompressionStream("gzip"));
  assert.ok(small.length < 1000);
  assert.equal((await through(small, new DecompressionStream("gzip"))).length, 100_000);
  await assert.rejects(through(small, new DecompressionStream("gzip"), 50_000), e => e.code === "too_long");
});

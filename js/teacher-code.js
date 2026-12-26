// The teacher code (教員コード): 20 characters that only the teacher has. A browser that knows it keeps the same list of
// handouts and saved surveys as the teacher's other browsers (js/sync.js), without an account.
//   the code      19 random characters of the 31 that class codes are made of (about 2 × 10^28 possibilities) and one
//                 more, which shows a mistake in typing before anything is sent. Shown as k7m3x-9pq4r-t8wz2-hc6vb
//   made from it  (HKDF-SHA-256) the name of a place on the server, the key that opens that place, and the key that the
//                 content is encrypted with (AES-GCM, 256 bits). The server is told the first two, and stores only a hash
//                 of the second. The code and the third never leave the browser, so nobody else can read the content,
//                 and nobody can bring back a code that is lost.
// Only the browser's own Web Crypto and compression are used. No DOM and no network code (tests: Node,
// server/test/teacher-code.test.mjs).

import { b64url, unb64url, through } from "./bytes.js";

const ABC = "23456789abcdefghjkmnpqrstuvwxyz";          // no 0, 1, i, l, o: they are easy to misread
export const CODE_LEN = 20;
const CLASS_LEN = 7;                                    // a class code (参加コード, for students) is shorter
const UNPACKED_MAX = 20_000_000;                        // bytes of one part once unpacked

// ---------------------------------------------------------------- the code itself

/** The last character: every single wrong character, and any two that changed places, give another one (31 is prime). */
const lastOf = s => ABC[[...s].reduce((sum, c, i) => sum + (i + 1) * ABC.indexOf(c), 0) % ABC.length];

export function newCode() {
  const most = 256 - (256 % ABC.length);                // every character equally likely
  let s = "";
  while (s.length < CODE_LEN - 1) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < most && s.length < CODE_LEN - 1) s += ABC[b % ABC.length];
  return s + lastOf(s);
}

/** As it is shown and written down: k7m3x-9pq4r-t8wz2-hc6vb */
export const showCode = code => String(code).match(/.{1,5}/g).join("-");

/**
 * A code as typed, pasted or read from a QR code: any case, full-width characters, spaces and hyphens, or the whole link
 * (…#code=…). → { code } when it can be one, else { code: "", error, n, bad }:
 *   "empty" | "class" (a class code, for students) | "letters" (bad: the characters that no code has) | "length" (n: how
 *   many characters there are) | "typo" (the last character does not fit the others)
 */
export function readCode(typed) {
  let s = String(typed == null ? "" : typed).normalize("NFKC").trim();
  const link = s.match(/[#&?]code=([^&#\s]+)/);
  if (link) s = link[1];
  s = s.toLowerCase().replace(/[\s\u200b-\u200d\u2060\ufeff\u00ad_.‐-―−ーｰ-]/g, "");
  const n = [...s].length, no = (error, more) => ({ code: "", error, n, ...more });
  if (!n) return no("empty");
  const bad = [...new Set(s)].filter(c => !ABC.includes(c));
  if (n === CLASS_LEN && !bad.length) return no("class");
  if (bad.length) return no("letters", { bad });
  if (n !== CODE_LEN) return no("length");
  return lastOf(s.slice(0, -1)) === s.at(-1) ? { code: s } : no("typo");
}

// ---------------------------------------------------------------- the keys, and what is sealed with them

/** Can this browser do it? (Not without https, and not before Safari 16.4, Chrome 80 or Firefox 113.) */
export const canSeal = () => !!(globalThis.crypto && crypto.subtle && globalThis.CompressionStream && globalThis.DecompressionStream);

const utf8 = s => new TextEncoder().encode(s);
const SALT = utf8("psychoacoustics-minilab/teacher-code/1");

/**
 * What a code opens: { id, key, seal(name, value) → text, open(name, text) → value }.
 *   id, key   for the server: the place, and what proves the right to it
 *   seal      a value as compressed and encrypted text; open: the other way (Error .code "unreadable" when the text is not
 *             of this code and this name)
 */
export async function placeOf(code) {
  const base = await crypto.subtle.importKey("raw", utf8(code), "HKDF", false, ["deriveBits", "deriveKey"]);
  const made = what => ({ name: "HKDF", hash: "SHA-256", salt: SALT, info: utf8(what) });
  const [place, proof, secret] = await Promise.all([
    crypto.subtle.deriveBits(made("place"), base, 128),
    crypto.subtle.deriveBits(made("key"), base, 256),
    crypto.subtle.deriveKey(made("content"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
  ]);
  const id = b64url(new Uint8Array(place));
  const lock = (name, iv) => ({ name: "AES-GCM", iv, additionalData: utf8(`1/${id}/${name}`) });        // it fits no other place or name
  return {
    id, key: b64url(new Uint8Array(proof)),
    async seal(name, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12)), small = await through(utf8(JSON.stringify(value)), new CompressionStream("gzip"));
      const body = new Uint8Array(await crypto.subtle.encrypt(lock(name, iv), secret, small)), all = new Uint8Array(iv.length + body.length);
      all.set(iv);
      all.set(body, iv.length);
      return b64url(all);
    },
    async open(name, text) {
      try {
        const all = unb64url(text), small = new Uint8Array(await crypto.subtle.decrypt(lock(name, all.subarray(0, 12)), secret, all.subarray(12)));
        return JSON.parse(new TextDecoder().decode(await through(small, new DecompressionStream("gzip"), UNPACKED_MAX)));
      } catch { throw Object.assign(new Error("unreadable"), { code: "unreadable" }); }
    },
  };
}

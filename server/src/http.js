// What every part of the server needs: refusing a request, reading its body, keys. (server/src/index.js, server/src/box.js)

export const DAY_MS = 86_400_000;
export const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_BODY = 2048;                                  // bytes (most requests)

export class HttpError extends Error {
  constructor(status, code, extra = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const fail = (status, code, extra = null) => { throw new HttpError(status, code, extra); };
export const BAD = () => fail(400, "bad_request");
export const ok = (extra = {}, status = 200) => ({ status, body: { ok: true, ...extra } });

/** A number from [vars] in wrangler.toml, or its default. */
export const limitOf = (env, name, dflt) => {
  const v = Number(env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};

/** The body as an object. packLimit: how large it may be when it carries a pack; anything else keeps to `limit`. */
export async function readBody(request, limit = MAX_BODY, packLimit = 0) {
  const most = Math.max(limit, packLimit);
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > most) fail(413, "too_large");
  let text = "", size = 0;
  if (request.body) {
    // Content-Length may be missing (chunked) or wrong, so count the bytes as they arrive.
    const reader = request.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > most) {
        try { await reader.cancel(); } catch { /* ignore */ }
        fail(413, "too_large");
      }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.byteLength; }
    text = new TextDecoder().decode(all);
  }
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON: refused below */ }
  if (size > limit && !(data && data.pack)) fail(413, "too_large");
  if (!data || typeof data !== "object" || Array.isArray(data)) BAD();
  return data;
}

export async function sha256hex(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Compares two strings without stopping at the first difference. */
export function sameText(a, b) {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) | 0) ^ (b.charCodeAt(i) | 0);
  return diff === 0;
}

// Settings for this copy of the site. A school that runs its own copy changes API_BASE and OPERATOR.
//
// API_BASE: the address of the server that collects class results (see server/README.md).
//   ""      → the same place as this site (tools/dev-server.mjs on your own computer)
//   "demo"  → a pretend server inside this browser, for trying the pages (results never leave the browser)
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
// (This is the author's server for tsutchy011.github.io; it answers only that site. Use your own server's address.)
export const API_BASE = LOCAL ? "" : "https://psychoacoustics-minilab.tsutchy011.workers.dev";

// The folder this file is in is the top of the site (used to build the links students open).
export const SITE_ROOT = new URL("./", import.meta.url).href;

// Who runs this copy (shown on the privacy page): a name, and a web page or e-mail address for questions.
// A value may differ by language: { ja: "…", en: "…" }. Leave both empty to say "ask the teacher who uses this site".
export const OPERATOR = {
  name: { ja: "辻 慎也", en: "Shinya Tsuji" },
  contact: "https://github.com/Tsutchy011/psychoacoustics-minilab/issues",
};

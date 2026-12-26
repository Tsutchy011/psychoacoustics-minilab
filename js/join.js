// Two versions of the same settings in one: what a page has in its memory, and what is stored by now, because another tab of
// this browser has written meanwhile (its own changes, or what came from another device: js/sync-page.js). A page that writes
// all of its settings at once (js/survey/panel.js) puts them through this first, so that it takes nothing back.
// Plain values as JSON has them. No DOM code (tests: server/test/join.test.mjs).

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isThings = v => Array.isArray(v) && v.every(x => isObj(x) && typeof x.id === "string");
const idsOf = list => list.map(x => x.id);
/** Nothing in it: what a page fills in by itself where nothing was. */
const isEmpty = v => v == null || v === "" || (typeof v === "object" && !Object.keys(v).length);

/** With the keys of its objects in order: two that hold the same are the same text then. */
export const sorted = v => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);

/** Both orders in one: the first one's, and what only the second one has, after the same neighbour as there. */
export const weave = (a, b) => {
  const out = [...a];
  b.forEach((x, i) => { if (!out.includes(x)) out.splice(i ? out.indexOf(b[i - 1]) + 1 : 0, 0, x); });
  return out;
};

/**
 * mine and theirs, both made from `was`: what only one of them has changed is as that one has it. What both have changed is put
 * together further inside (an object key by key, a list of things with an id thing by thing); a value is as in `mine`.
 * Something taken away on one side and changed on the other stays.
 */
export function join(was, mine, theirs) {
  if (same(mine, was) || same(mine, theirs)) return theirs;
  if (same(theirs, was)) return mine;
  if (mine === undefined || (was === undefined && isEmpty(mine) && theirs !== undefined)) return theirs;
  if (theirs === undefined) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const from = isObj(was) ? was : {}, out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = join(from[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (isThings(mine) && isThings(theirs)) {
    const from = isThings(was) ? was : [], at = (list, id) => list.find(x => x.id === id), both = (a, b) => idsOf(a).filter(id => at(b, id));
    // Whose order: the one from here, when things that were there before stand differently here
    const [first, second] = same(both(mine, from), both(from, mine)) ? [theirs, mine] : [mine, theirs];
    return weave(idsOf(first), idsOf(second)).map(id => join(at(from, id), at(mine, id), at(theirs, id))).filter(x => x !== undefined);
  }
  return mine;
}

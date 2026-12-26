// How well the words of a page can be read: every piece of text that shows, against the ground it stands on.

/** The words below 4.5 : 1 (3 : 1 for large ones), once per look: [{ ratio, front, back, size, name, words }]. */
export const faintWords = page => page.evaluate(() => {
  const NONE = { r: 0, g: 0, b: 0, a: 0 };
  const parse = s => {
    const rgb = s.match(/^rgba?\(([^)]+)\)$/), mix = s.match(/^color\(srgb ([^)]+)\)$/);
    if (!rgb && !mix) return NONE;
    const v = (rgb || mix)[1].split(/[\s,/]+/).map(Number), k = mix ? 255 : 1;
    return { r: v[0] * k, g: v[1] * k, b: v[2] * k, a: v[3] ?? 1 };
  };
  const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
  const part = x => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4);
  const light = c => 0.2126 * part(c.r) + 0.7152 * part(c.g) + 0.0722 * part(c.b);
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const hex = c => "#" + [c.r, c.g, c.b].map(x => Math.round(x).toString(16).padStart(2, "0")).join("");
  const ground = el => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      // the chosen tab lies on a pill that its row draws
      const c = parse(n.matches(":is(.ws-tabs, .ws-views) [aria-current]") ? getComputedStyle(n.parentElement, "::before").backgroundColor : getComputedStyle(n).backgroundColor);
      if (c.a > 0) layers.push(c);
      if (c.a > 0.999) break;
    }
    return layers.reverse().reduce((under, c) => over(c, under), { r: 255, g: 255, b: 255, a: 1 });
  };
  const seen = new Map(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const words = n.nodeValue.replace(/[\u200b\u2060]/g, "").trim(), el = n.parentElement;
    // left out: pictures, what cannot be used now, and what only a screen reader says
    if (!words || !el || el.closest("svg, script, style, option, :disabled, [aria-disabled='true'], .sr-only, .sr-only-text") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const at = document.createRange(); at.selectNodeContents(n);
    const box = at.getBoundingClientRect(), look = getComputedStyle(el);
    if (box.width < 3 || box.height < 3 || look.clip === "rect(0px, 0px, 0px, 0px)") continue;
    let shown = 1; for (let k = el; k; k = k.parentElement) shown *= Number(getComputedStyle(k).opacity);
    const back = ground(el), ink = parse(look.color), front = over({ ...ink, a: ink.a * shown }, back), r = ratio(front, back), size = parseFloat(look.fontSize);
    if (r >= (size >= 24 || (size >= 18.66 && Number(look.fontWeight) >= 700) ? 3 : 4.5)) continue;
    const name = [el.tagName.toLowerCase(), ...el.classList].join("."), key = [name, hex(front), hex(back)].join(" ");
    if (!seen.has(key)) seen.set(key, { ratio: Math.round(r * 100) / 100, front: hex(front), back: hex(back), size, name, words: words.slice(0, 24) });
  }
  return [...seen.values()];
});

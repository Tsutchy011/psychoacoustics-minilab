// The top of every page about one material (share.html, survey/edit.html): where it stands (授業・マイ教材 / 科目 / 第○回),
// its name and its state, and its three pages 編集｜配布・QR｜集計, always in the same place and with the same words, so that
// each of them is one press away from the others. Styles: css/workspace.css.

import { SITE_ROOT } from "../config.js";
import { HOME } from "./api.js";
import { plain } from "./i18n.js";
import { el, put, toast } from "./util.js";
import { breakJa } from "./wrap-ja.js";
import { always, askPlace, kindBadge, nameOf, placeNames, readAll, stateBadge, w } from "./place.js";
import { linksOf, rowsOf } from "./workspace.js";

const VIEWS = [["edit", "edit"], ["share", "share"], ["results", "bar.results"]];

/** The row (js/workspace.js rowsOf) that a page is about: the first one that fits, or null. */
export const rowWhere = fits => rowsOf(readAll()).find(fits) || null;
/** A row for something that is not stored anywhere yet: a new pack, an experiment just chosen. */
export const newRow = x => ({ key: "", keys: [], state: "draft", title: "", cls: "", subject: "", topic: "", sid: "", fid: "", plan: "", steps: [], ...x });

/** The addresses of the three pages of a material, from any folder of the site. null: there is no such page (an experiment
 *  has nothing to edit); "": not yet (the results, before it is handed out). */
export function pagesOf(row) {
  const to = linksOf(row), abs = a => (a ? new URL(a, SITE_ROOT).href : a);
  return { edit: abs(to.edit) || null, share: abs(to.share), results: always(row) ? null : abs(to.results) };
}

/**
 * The bar in `root`. ids: the data-testid of a page's button, where it is not view-<name>; titleId: the id of the heading;
 * stick: the name and the three pages stay in sight on wide screens.
 * → draw({ row, view, to, n, sub, within, ids, moved }):
 *     row     what the page is about; where it stands is changed from here
 *     view    "edit" | "share" | "results": the page that is open
 *     to      { edit, share, results }: an address, a function (it is on this page), "" (not yet) or null (none)
 *     as      what the name, kind and state are of, when it is not the row itself (a survey inside a pack)
 *     sub     more about it, in one line      within   { title, href } of the pack it is a step of
 *     moved(at)   it was put into { subject, topic } (also when that was taken back)
 *   count(n): how many have answered, beside 集計
 */
export function itemBar(root, { ids = {}, titleId = null, stick = false } = {}) {
  let shown = null;
  const place = el("nav", { class: "place" }), title = el("h1", { class: "ugc", id: titleId, tabindex: "-1" }), badges = el("div", { class: "badges" }), views = el("nav", { class: "ws-views" });
  const number = el("span", { class: "n", "data-testid": "bar-n" });
  const change = el("button", { class: "btn pill", type: "button", "data-testid": "place-change", onclick: () => {
    const { row, moved } = shown, was = { subject: row.subject, topic: row.topic };
    askPlace(row, nameOf(row), at => moved(at ? { subject: at.subject, topic: at.topic } : was));
  } });
  root.classList.add("item-bar");
  root.classList.toggle("stick", stick);
  put(root, place, el("div", { class: "one" }, el("div", { class: "one-t" }, title, badges), views));

  function draw(x) {
    shown = x;
    const { row } = x, as = x.as || row, at = placeNames(readAll(), row), my = `${HOME}#my`;
    const crumbs = [
      el("a", { class: "far", href: my }, w("title")),
      at.subject ? el("a", { class: "ugc", href: `${my}&sub=${row.subject}` }, breakJa(at.subject)) : null,
      at.topic ? el("a", { class: "ugc", href: `${my}&sub=${row.subject}&at=${row.topic}` }, breakJa(at.topic)) : el("span", {}, w("unfiled")),
      x.within ? el("a", { class: "ugc", href: x.within.href, "data-testid": "place-pack" }, breakJa(x.within.title)) : null,
    ].filter(Boolean);
    place.setAttribute("aria-label", plain(w("bar.place")));
    change.replaceChildren(w(at.topic ? "bar.change" : "bar.choose"));
    put(place, crumbs.flatMap((c, i) => (i ? [el("span", { class: i === 1 ? "far" : null, "aria-hidden": "true" }, "/"), c] : [c])), change);

    title.replaceChildren(breakJa(nameOf(as)));
    put(badges, kindBadge(as), stateBadge(as), as.state === "live" && as.sid ? el("span", {}, w("code"), " ", el("span", { class: "code" }, as.sid)) : null, x.sub ? el("span", { class: "ugc sub" }, breakJa(x.sub)) : null);

    const list = VIEWS.filter(([k]) => x.to[k] !== null), had = views.contains(document.activeElement) ? document.activeElement.dataset.view : "";
    views.hidden = list.length < 2;
    views.setAttribute("aria-label", plain(w("bar.views")));
    views.style.setProperty("--n", list.length);
    views.style.setProperty("--i", Math.max(0, list.findIndex(([k]) => k === x.view)));
    put(views, list.map(([k, word]) => {
      const to = x.to[k], attrs = { "data-view": k, "data-testid": (x.ids || ids)[k] || `view-${k}`, "aria-current": k === x.view ? "page" : null };
      const kids = [w(word), k === "results" ? number : null];
      if (!to) return el("button", { type: "button", ...attrs, "aria-disabled": "true", title: plain(w("bar.wait")), onclick: () => toast(w("bar.wait")) }, kids);
      return typeof to === "function" ? el("button", { type: "button", ...attrs, onclick: to }, kids) : el("a", { ...attrs, href: to }, kids);
    }));
    if (had) (views.querySelector(`[data-view="${had}"]`) || views.firstChild).focus({ preventScroll: true });
    count(x.n);
  }
  function count(n) {
    const s = n ? w("bar.n", { n }) : "";
    if (number.textContent !== s) number.textContent = s;
  }
  return { draw, count };
}

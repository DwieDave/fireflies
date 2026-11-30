// The files pane's right-click menu: its entries for a row or the empty space
// (the root), run by key or enter. A right click draws it at the pointer
// (flipped left or up near the pane's edges), m under the selected row (above
// it near the foot), the root's by m in the middle: menu-place.ts.

import { Array as Arr, Option, String as Str } from "effect";
import { div } from "gpui-kit";
import type { Context, Element, KeyEvent } from "gpui-kit";
import type { Theme } from "herdr";
import { window as appWindow } from "herdr";
import { h_flex, v_flex } from "gpui-base";
import type { Row, TreeRow, Act } from "./logic.ts";
import { ROW_H, keyColumn, menuItems, revealLabel, setMenuItems, treeTop } from "./logic.ts";
import type { Menu } from "./state.ts";
import type { Anchor, Rect } from "@fireflies/menu-place";
import { placeMenu } from "@fireflies/menu-place";
import { viewerFor, tilde, MENU_ROW } from "./state.ts";
import { hoverTone, stop } from "./paint.ts";
import { toggleLook } from "./look.ts";
import { openWeb, reveal } from "./search.ts";
import { closePane, copyPath, copySet, nvim, openPane, openViewer, revealRow, terminalEdit } from "./opening.ts";
import type { default as Files } from "./main.ts";
import { askDelete, clipNow, cutRow, paste, startDraft, startRename } from "./file-ops.ts";
import { scrolled, setOf, treeBox } from "./drag.ts";
import { openInDatabases } from "@fireflies/viewer";
import { dithered, lit, menuBox as popover, pick, textWidth } from "@fireflies/look";

/** The empty space's row: the root. */
export function rootRow(v: Files): TreeRow {
  return { path: "", name: v.root, dir: true, depth: 0, ignored: false };
}

/** A listed row's rectangle in the pane (layout px) while it's drawn in the tree: what a key's
 *  menu stands at; null for the root (the empty space) or a row out of sight. */
export function rowRect(v: Files, row: Row): Rect | null {
  const i = row.path !== "" ? Option.getOrElse(Arr.findFirstIndex(v.listed, (r) => r.path === row.path), () => -1) : -1;

  if (i < 0) return null;

  const box = treeBox(v);
  const y = treeTop(v.lensRows) - scrolled(v) + i * ROW_H;

  return y + ROW_H <= box.top || y >= box.bottom ? null : { x: 0, y, w: box.right, h: ROW_H };
}

/** Opens a row's menu at `at` (a press, pane px), else (a key) at the row: rowRect. */
export function openMenu(v: Files, row: Row, cx: Context | null, at: Anchor = rowRect(v, row)): void {
  // On a marked row (with others marked): the set's entries first.
  const set = row.path !== "" && v.marked.has(row.path) ? setOf(v, row) : [];
  const clip = Boolean(clipNow(v));
  // Another machine's files have no file manager here.
  const reveal = v.on !== null && v.on !== "" ? null : revealLabel(appWindow().platform);

  const all = set.length > 1 ? setMenuItems(row, set.length, { pane: v.alone, clip, look: v.lookState.on, reveal })
    : menuItems(row, { pane: v.alone, clip, look: v.lookState.on, web: v.on === null || v.on === "", viewer: !row.dir && Boolean(viewerFor(row.path)), databases: (v.on === null || v.on === "") && v.dbMod, reveal });

  const items = row.head === true ? Arr.filter(all, (x) => x.act !== "root") : all;

  v.sel = row.path || v.sel;
  v.menu = { row, items, at, n: 0 };
  v.focus();
  cx?.notify();
}

export function runAct(v: Files, act: Act, row: Row, cx: Context): void {
  const p = row.path;

  switch (act) {
    case "toggle":
      if (row.head === true) reveal(v, p, cx);
      else v.toggle(p, cx);

      break;
    case "pane": openPane(v, p); break;
    case "root": v.go(p !== "" ? `${v.root}/${p}` : v.root, cx); break;
    case "edit": v.edit(p); break;
    case "nvim": nvim(v, row); break;
    case "open": v.openFile(p); break;
    case "viewer": openViewer(v, p); break;
    case "other":
      if (viewerFor(p)?.other === "system") v.openFile(p, true);
      else v.edit(p);

      break;
    case "terminal": terminalEdit(v, p); break;
    case "web": openWeb(v, p); break;
    case "databases": openInDatabases(`${v.root}/${p}`, "the files pane"); break;
    case "copy": copyPath(v, p, cx); break;
    case "copy-rel": copyPath(v, p, cx, true); break;
    case "reveal": revealRow(v, row); break;
    case "close": closePane(v); break;
    case "new-file": startDraft(v, "file", row, cx); break;
    case "new-folder": startDraft(v, "folder", row, cx); break;
    case "rename": startRename(v, row, cx); break;
    case "cut": cutRow(v, row); break;
    case "paste": paste(v, row); break;
    case "delete": askDelete(v, row); break;
    case "look": toggleLook(v, cx); break;
    case "delete-set": askDelete(v, row); break;
    case "cut-set": cutRow(v, row); break;
    case "copy-set": copySet(v, cx); break;
    case "unmark": v.unmark(); break;
  }
}

export function menuKey(v: Files, e: KeyEvent, cx: Context): void {
  const m = v.menu;

  if (m === null) return;

  const k = e.key;
  const char = e.modifiers.shift && /^[a-z]$/.test(k) ? Str.toUpperCase(k) : k;

  if (k === "escape" || k === "m") v.menu = null;
  else if (k === "j" || k === "down") m.n = Math.min(m.items.length - 1, m.n + 1);
  else if (k === "k" || k === "up") m.n = Math.max(0, m.n - 1);
  else if (k === "enter") {
    v.menu = null;

    const it = m.items[m.n];

    if (it !== undefined) v.act(it.act, m.row, cx);
  } else {
    const it = Option.getOrUndefined(Arr.findFirst(m.items, (x) => x.key === char && x.key !== "enter"));

    if (it === undefined) return;

    v.menu = null;
    v.act(it.act, m.row, cx);
  }

  cx.stop_propagation();
  cx.notify();
}

export function menuBox(v: Files, t: Theme, m: Menu): Element {
  const w = Math.min(240, v.size.width - 16);
  const h = m.items.length * MENU_ROW + 20;
  // The key column fits its widest key on one line (7 px a character at size 11, as git's menus;
  // a plain layout's keys measured in its own font).
  const keyW = pick(keyColumn(m.items), Math.ceil(Math.max(0, ...Arr.map(m.items, (it) => textWidth(it.key, 11.5)))) + 14);
  const name = m.row.path !== "" ? Str.split(m.row.name, "/").pop() ?? "" : tilde(v.root);
  const { x, y } = placeMenu({ width: w, height: h }, v.size, m.at);

  const edge = (where: "top" | "bottom"): Element => h_flex().absolute().left(0).right(0).h(13).items_center().text_size(11)
    .when(where === "top", (el) => el.top(-6)).when(where === "bottom", (el) => el.bottom(-6))
    .child(div().h(1).w(8).flex_none().bg(t.accent))
    .when(where === "top", (el) => el.child(div().flex_shrink(1).min_w(0).px(4).truncate().text_color(t.foreground).child(name)))
    .child(div().h(1).flex_1().min_w(8).bg(t.accent));

  const rows = Arr.map(m.items, (it, i) => h_flex().id(`nf-mi-${i}`).relative().h(MENU_ROW).px(10).gap(10).items_center().text_size(pick(11, 12))
    .hover((s) => s.bg(hoverTone(t, "66")))
    .on_mouse_move((_e, cx) => {
      if (m.n !== i) {
        m.n = i;
        cx.notify();
      }
    })
    .on_click((_e, cx) => {
      cx.stop_propagation();
      v.menu = null;
      v.act(it.act, m.row, cx);
      cx.notify();
    })
    .when(i === m.n, (el) => lit(t, el, true))
    .child(div().relative().w(keyW).min_w(keyW).flex_none().overflow_hidden().text_color(t.accent).child(it.key))
    .child(div().relative().flex_1().min_w(0).truncate().text_color(i === m.n ? t.foreground : t.muted).child(it.label)));

  return div().id("nf-menu-layer").absolute().inset_0()
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      v.menu = null;
      cx.notify();
    })
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      v.menu = null;
      cx.notify();
    })
    // Nocturne: a frame of accent sides, the row's name cut into its top edge; plain: upstream's popover, the name its first line.
    .child(dithered()
      ? v_flex().id("nf-menu").absolute().left(x).top(y).w(w).pt(10).pb(6).bg(t.background).border_l(1).border_r(1).border_color(t.accent)
        .on_mouse_down("left", stop)
        .children(rows)
        .child(edge("top")).child(edge("bottom"))
      : popover(t, v_flex().id("nf-menu").absolute().left(x).top(y).w(w).p(4).overflow_hidden()
        .on_mouse_down("left", stop)
        .child(div().h(16).px(10).flex_none().truncate().text_size(11.5).text_color(t.dim).child(name))
        .children(rows)));
}

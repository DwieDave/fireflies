// The editor pane's tab menu (a right-click on a tab: at the pointer; space b m:
// under the shown tab, under the bar when there's no strip; menu-place.ts) and
// dragging a tab along the strip (tabs.ts says where it lands).

import type EditorPane from "./main.ts";
import { basename } from "./logic.ts";
import type { Gap, MenuAct, MenuItem } from "./tabs.ts";
import { DRAG_START, dropIndex, tabMenuItems, tabMenuKey } from "./tabs.ts";
import { h_flex, v_flex } from "gpui-base";
import type { Context, Element, KeyEvent, MouseMoveEvent } from "gpui-kit";
import { div } from "gpui-kit";
import type { Theme } from "herdr";
import type { Doc } from "./pane-kit.ts";
import type { Pt, Rect } from "@fireflies/menu-place";
import { placeMenu } from "@fireflies/menu-place";
import { BAR, focusOn, stop, zoom } from "./pane-kit.ts";
import { boxed, dithered, fill, lit, menuBox } from "@fireflies/look";
import { closeCard } from "./card.ts";
import { focusText } from "./md-pane.ts";
import { closeTab, moveTab, otherEditor, popIn, popOut, select } from "./pane-tabs.ts";
import { copyDocPath } from "./scratch-bar.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Effect } from "effect";
import { afterThis } from "./fx.ts";

/** Opens the menu of tab `index` (the shown one by default): a right-click
 *  on it (at the press `near`, pane px), space b m, the tab-menu command. */
export function openTabMenu(ed: EditorPane, cx: Context, index = ed.docs.indexOf(ed.shown()), near: Pt | null = null): void {
  const d = ed.docs[index];

  if (d === undefined) return;

  const items = tabMenuItems({ count: ed.docs.length, index, others: Boolean(otherEditor(ed)), scratch: d.scratch });

  ed.tabMenu = { index, at: 0, items, near };
  closeCard(ed, cx);
  ed.fx?.run(Effect.andThen(afterThis, Effect.sync(() => ed.menuHandle?.focus())), { key: "focus", redraw: false });
  cx.notify();
}

export function closeTabMenu(ed: EditorPane, cx: Context, refocus = true): void {
  if (ed.tabMenu === null) return;

  ed.tabMenu = null;

  if (refocus) focusText(ed);

  cx.notify();
}

/** Runs a tab menu entry on its tab. */
export function tabMenuAct(ed: EditorPane, act: MenuAct, cx: Context): void {
  const m = ed.tabMenu;
  const d = ed.docs[m?.index ?? ed.docs.indexOf(ed.shown())];

  closeTabMenu(ed, cx, act === "move-left" || act === "move-right");

  if (d === undefined) return;

  const i = ed.docs.indexOf(d);

  if (act === "pop-out") popOut(ed, cx, d, "beside");
  else if (act === "pop-out-tab") popOut(ed, cx, d, "tab");
  else if (act === "pop-in") popIn(ed, cx, d);
  else if (act === "move-left") moveTab(ed, i, i - 1, cx);
  else if (act === "move-right") moveTab(ed, i, i + 1, cx);
  else if (act === "copy-path") copyDocPath(ed, d, cx);
  else if (act === "close") closeTab(ed, cx, d);
  else closeOthers(ed, cx, d);

  cx.notify();
}

/** Every tab but `d` closes; those with unsaved changes stay (and say so). */
export function closeOthers(ed: EditorPane, cx: Context, d: Doc = ed.shown()): void {
  const kept = Arr.filter(ed.docs, (x) => x !== d && x.dirty);

  for (const x of Arr.filter(ed.docs, (x) => x !== d && !x.dirty)) closeTab(ed, cx, x, true);

  if (ed.cur !== d) select(ed, d, cx);

  if (kept.length > 0) ed.say(`${kept.length} kept: unsaved changes (${Arr.join(Arr.map(kept, (x) => basename(x.path)), ", ")})`);
}

export function tabMenuKeyDown(ed: EditorPane, e: KeyEvent, cx: Context): void {
  const m = ed.tabMenu;

  if (m === null) return;

  const r = tabMenuKey(m.items, m.at, e);

  if (!r.taken) return;

  cx.stop_propagation();
  m.at = r.at;

  if (r.act !== null) return tabMenuAct(ed, r.act, cx);

  if (r.close) return closeTabMenu(ed, cx);

  cx.notify();
}

/** What a key's tab menu stands under (pane px): its tab on the strip, else (one tab, no strip,
 *  or the tab folded away) the bar over the text. */
export function tabRect(ed: EditorPane, index: number): Rect {
  const w = ed.tabW?.(index) ?? 0;

  return ed.stripH() > 0 && w > 0 ? { x: ed.tabX?.(index) ?? 0, y: 0, w, h: ed.stripH() } : { x: 0, y: 0, w: ed.size.width / zoom(), h: ed.stripH() + BAR };
}

/** The menu's width, and a row's height. */
const MENU_W = 228;
const MENU_ROW = 22;

/** The menu: at the press, else under its tab (menu-place.ts), whole inside the pane. */
export function tabMenuView(ed: EditorPane, t: Theme): Element {
  const m = ed.tabMenu;

  if (m === null) return div();

  const z = zoom();
  const room = { width: ed.size.width / z, height: ed.size.height / z };
  const { x, y } = placeMenu({ width: MENU_W, height: m.items.length * MENU_ROW + 8 }, room, m.near ?? tabRect(ed, m.index));

  const row = (it: MenuItem, i: number): Element =>
    h_flex()
      .id(`editor-tab-menu-${it.act}`)
      .relative()
      .h(MENU_ROW)
      .px(10)
      .gap(10)
      .items_center()
      .text_color(i === m.at ? t.foreground : t.muted)
      .when(i === m.at, (el) => (dithered() ? el.child(div().absolute().inset_0().opacity(0.6).child(fill(edge(t), 1))).child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.accent)) : lit(t, el, true)))
      .hover((s) => s.text_color(t.foreground))
      .on_mouse_move(() => {
        if (m.at !== i) m.at = i;
      })
      .on_click((_e, cx) => {
        tabMenuAct(ed, it.act, cx);
        cx.notify();
      })
      .child(div().relative().w(14).flex_none().text_color(t.accent).child(it.key))
      .child(div().relative().flex_1().child(it.label));

  return focusOn(menuBox(t, div().id("editor-tab-menu").absolute().top(y).left(x).w(MENU_W).py(4)), ed.menuHandle)
    .on_key_down((e, cx) => tabMenuKeyDown(ed, e, cx))
    .on_mouse_down("left", stop)
    // Nocturne's dithered drop shadow under the box (its ground covers the shadow's inner part); a plain layout's popover shadow.
    .when(dithered(), (el) => el.child(div().absolute().left(4).right(-4).top(4).bottom(-4).child(fill(edge(t), 1))).child(div().absolute().inset_0().bg(t.background)))
    .when(!dithered(), (el) => el.shadow_lg())
    .children(Arr.map(m.items, row));
}

/** The pointer moved over a gap with a press down: past DRAG_START it's a
 *  drag, and the gap it's over is where the stake stands. */
export function dragOver(ed: EditorPane, gap: Gap, e: MouseMoveEvent, cx: Context): void {
  const p = ed.tabPress;

  if (p === null) return;

  if (ed.tabDrag === null) {
    if (Math.abs(e.position.x - p.x) < DRAG_START) return;

    ed.tabDrag = { from: p.index, gap: null, out: false };
  }

  const g = ed.tabDrag.gap;

  if (g !== null && g.index === gap.index && g.after === gap.after && !ed.tabDrag.out) return;

  ed.tabDrag.gap = gap;
  ed.tabDrag.out = false;
  cx.notify();
}

/** The press let go on the strip: a drag drops where its stake stands. */
export function dropTab(ed: EditorPane, cx: Context): void {
  const d = ed.tabDrag;

  ed.tabDrag = null;
  ed.tabPress = null;

  if (d === null) return;

  moveTab(ed, d.from, dropIndex(ed.docs.length, d.from, d.gap), cx);
  cx.notify();
}

/** The pointer left the strip with a tab dragged: over the pane it's
 *  dropped out (popped into a pane of its own); off the pane it ends. */
export function leaveStrip(ed: EditorPane, cx: Context): void {
  if (ed.tabDrag === null) {
    ed.tabPress = null;

    return;
  }

  ed.tabDrag.out = true;
  ed.tabDrag.gap = null;
  cx.notify();
}

/** A tab dragged off the strip, let go over the pane: popped out beside. */
export function dropOut(ed: EditorPane, cx: Context): void {
  const d = ed.tabDrag !== null ? ed.docs[ed.tabDrag.from] : undefined;

  ed.tabDrag = null;
  ed.tabPress = null;

  if (d !== undefined) popOut(ed, cx, d, "beside");

  cx.notify();
}

/** Over the pane while a tab is dragged off the strip: where it goes. */
export function dropZone(ed: EditorPane, t: Theme): Element {
  const drag = ed.tabDrag;

  if (drag === null) return div();

  const d = ed.docs[drag.from];

  return div()
    .id("editor-drop-out")
    .absolute()
    .left(8)
    .right(8)
    .top(ed.stripH() + 6)
    .bottom(8)
    .map((el) => boxed(t, el, t.accent))
    .child(div().absolute().inset_0().opacity(0.18).child(fill(t.accent, 1)))
    .child(
      v_flex()
        .absolute()
        .inset_0()
        .items_center()
        .justify_center()
        .gap(4)
        .child(div().text_color(t.foreground).child(`let go: ${basename(d?.path ?? "")} into its own pane`))
        .child(div().text_color(t.dim).child("back on the strip: moves it there · off the pane: nothing")),
    );
}

/** The pointer left the pane: the drag ends where it started. */
export function cancelDrag(ed: EditorPane, cx: Context): void {
  const dragging = Boolean(ed.tabDrag);

  ed.tabDrag = null;
  ed.tabPress = null;

  if (dragging) cx.notify();
}

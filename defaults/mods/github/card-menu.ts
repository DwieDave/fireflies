// A Projects card's menu: its actions (the same as its keys: enter, e, space,
// i, o, x) in the window's picker (window-chrome.ts pickerPanel, placed by
// @fireflies/menu-place). A right-click selects the card and opens it at the
// press; m opens it beside the selected card (`cardAnchor`), in the middle
// when that card isn't drawn.

import { Array as Arr, Number as Num, Option, String as Str } from "effect";
import type { Context } from "gpui-kit";
import type { Anchor, Pt, Rect } from "@fireflies/menu-place";
import type { PickRow } from "./host.ts";
import type { Board, Item } from "./board.ts";
import type { Layout } from "./board-layout.ts";
import { boardKey } from "./projects-keys.ts";
import { label } from "./board-cards.ts";
import { cardH, columnRows, rowHeight } from "./projects-draw.ts";
import { unzoom } from "./kit.ts";
import type { default as Projects } from "./projects.ts";

/** A card's actions in its menu: the words, and the key that does it. */
const ACTIONS: readonly (readonly [string, string])[] = [
  ["Open its detail", "enter"], ["Edit its fields…", "e"], ["Carry it", "space"], ["Make it an issue…", "i"], ["Open it on GitHub", "o"], ["Archive it…", "x"],
];

/** A column as projects-draw.ts column() draws it: its border, its head, the draft row while one
 *  is typed there (26 high, 4 above), the list's top padding. */
const BORDER = 1;
const HEAD = 22;
const DRAFT_ROW = 30;
const LIST_TOP = 2;

/**
 * The selected card's place in the body (layout px, the picker's), from its
 * column as drawn (projects-draw.ts records each column's bounds) and the
 * rows above it in the column's list, less the list's scroll; clipped to the
 * list. Null where it isn't drawn: its column not shown yet, or the card
 * scrolled out of sight.
 */
export function cardAnchor(proj: Projects, lay: Layout): Rect | null {
  const a = proj.at(lay);
  const item = proj.current(lay);
  const box = proj.colBox.get(a.col);

  if (item === null || box === undefined) return null;

  const corner = proj.app.pressAt({ position: { x: box.x, y: box.y } });

  if (corner === null) return null;

  const rows = columnRows(proj, lay, a.col);
  const at = Option.getOrUndefined(Arr.findFirstIndex(rows, (r) => "item" in r && r.item.id === item.id));

  if (at === undefined) return null;

  const above = Num.sumAll(Arr.map(Arr.take(rows, at), (r) => rowHeight(proj, r, proj.chars, proj.fields)));
  const drafting = proj.typing === "draft" ? DRAFT_ROW : 0;
  const listTop = corner.y + BORDER + HEAD + drafting + LIST_TOP;
  const listBottom = corner.y + unzoom(box.height) - BORDER;
  const scrolled = unzoom(proj.handles[a.col]?.offset().y ?? 0);
  const top = listTop + above + scrolled;
  const bottom = top + cardH(proj, item, proj.chars, proj.fields);

  if (bottom <= listTop || top >= listBottom) return null;

  const y = Math.max(top, listTop);

  return { x: corner.x + BORDER, y, w: unzoom(box.width) - 2 * BORDER, h: Math.min(bottom, listBottom) - y };
}

/** The card `item`'s menu, standing at `near` (a press, the card, or null: the middle). */
export function openCardMenu(proj: Projects, b: Board, lay: Layout, item: Item, near: Anchor): void {
  // A draft can be made an issue; the others can't.
  const actions = Arr.filter(ACTIONS, ([, k]) => k !== "i" || item.content.kind === "draft");

  const rows: PickRow[] = Arr.map(actions, ([words, k]) => ({ label: words, sub: k, go: (cx2: Context) => {
    boardKey(proj, b, lay, k, cx2);
  } }));

  proj.app.picker = { title: `CARD · ${label(item)}`, at: 0, rows, near };
  proj.app.focusSelf();
}

/** A right press on the card `key` in column `ci`: it's selected, its menu at the press `e`. */
export function cardMenu(proj: Projects, lay: Layout, ci: number, key: string, e: { readonly position: Pt }, cx: Context): void {
  cx.stop_propagation();

  const b = proj.board();

  if (b === null || proj.carrying !== null || Str.startsWith("pad-")(key) || Str.startsWith("lane-")(key)) return;

  const item = Option.getOrUndefined(Arr.findFirst(b.items, (i) => i.id === key));

  if (item === undefined) return;

  proj.sel = key;
  proj.selCol = ci;
  proj.focus = "board";
  openCardMenu(proj, b, lay, item, proj.app.pressAt(e));
  cx.notify();
}

/** m on the board: the selected card's menu beside it (in the middle when it isn't drawn); false with no card selected. */
export function keyedCardMenu(proj: Projects, b: Board, lay: Layout): boolean {
  const item = proj.current(lay);

  if (item === null) return false;

  openCardMenu(proj, b, lay, item, cardAnchor(proj, lay));

  return true;
}

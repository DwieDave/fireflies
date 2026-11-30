// What a finger reaches on a phone (docs/touch-mods.md): every action of
// the key table (keys.ts) is in one of four places. A row's hold menu is
// the desktop's own menu for that row (menus.ts: a connection's, a table's,
// a structure row's, a log line's; a card's row menu, a value's cell menu and
// through it its column's), with the phone's few extras (a pinned
// connection's move up and down); the head's ⋯ menu has the window's own
// acts (MORE); the action bar the screen's main ones (BAR: + connection, the
// find, the WHERE line and run, the query and run, save and discard); and
// what a finger does without a control (scroll, a tap, the chips, ‹) is
// FINGER, each with the words that say how. A popup's keys are its sheet's
// buttons. scripts/databases-touch.test.ts walks the table: no action is
// left without a place, and each place really draws what it claims.

import { Array as Arr } from "effect";
import type { Place } from "./keys.ts";

/** A table with a row per place of the key table. */
export type ByPlace<A> = { readonly [P in Place]: A };

/** An action's words, by its name. */
export type Words = Readonly<Record<string, string>>;

/** Words for an action a finger does without a control of its own (by place; "*" for every place). */
const SCROLL = { down: "scroll the list", up: "scroll the list" } as const;

const CARDS = {
  left: "a card shows every column", right: "a card shows every column", down: "scroll the cards", up: "scroll the cards",
  first: "scroll the cards", last: "scroll the cards",
  "select-left": "cells are selected on the desktop (or rotate: the grid)", "select-right": "cells are selected on the desktop (or rotate: the grid)",
  "select-down": "cells are selected on the desktop (or rotate: the grid)", "select-up": "cells are selected on the desktop (or rotate: the grid)",
  unselect: "cells are selected on the desktop (or rotate: the grid)",
  "cell-edit": "tap a card, then a value", sort: "the sort ▾ chip", "tab-prev": "the query chips", "tab-next": "the query chips",
} as const;

export const FINGER: ByPlace<Words> = {
  window: {
    "panel-conns": "the chips", "panel-tables": "the chips", "panel-structure": "the chips", "panel-main": "the chips", "panel-log": "the chips",
    "panel-next": "the chips", "panel-prev": "the chips", move: "panes are the desktop's", grow: "one column on a phone", shrink: "one column on a phone",
    close: "the app's sheet: swipe down", help: "no keys to list",
  },
  conns: { ...SCROLL, connect: "tap a row", menu: "hold a row", "conn-save": "hold: Pin it (a found or sent one)" },
  tables: { ...SCROLL, open: "tap a row", menu: "hold a row", "subtab-prev": "the chips under the head", "subtab-next": "the chips under the head" },
  structure: { ...SCROLL, open: "tap a row", menu: "hold a row", "subtab-prev": "the chips under the head", "subtab-next": "the chips under the head" },
  rows: { ...CARDS, "page-next": "the pager after the cards", "page-prev": "the pager after the cards", menu: "hold a value in a card" },
  results: { ...CARDS, edit: "the editor is in the bar", "result-next": "the result chips", "result-prev": "the result chips", menu: "hold a value in a card" },
  editor: { results: "the result shows over the editor" },
  log: { ...SCROLL, open: "tap a row", menu: "hold a row" },
};

/** The hold menus' acts, by place: what the desktop's menus for that place's rows list (and the phone's extras). */
export const HELD: ByPlace<readonly string[]> = {
  window: [],
  conns: ["disconnect", "conn-new", "conn-edit", "conn-duplicate", "conn-remove", "conn-pin", "conn-test", "copy", "conn-down", "conn-up"],
  tables: ["table-query", "insert", "copy", "export", "count"],
  structure: ["insert", "copy"],
  rows: ["select-row", "select-all", "value", "copy", "copy-row", "export", "wider", "narrower", "hide", "column-menu", "cell-null", "cell-undo"],
  results: ["select-row", "select-all", "value", "copy", "copy-row", "export", "wider", "narrower", "hide", "column-menu"],
  editor: [],
  log: ["copy"],
};

/** The phone's own entries of a pinned connection's hold menu (the desktop drags it, or J / K). */
export const CONN_EXTRAS: readonly (readonly [action: string, label: string])[] = [["conn-up", "Move up"], ["conn-down", "Move down"]];

/** The head's ⋯ menu: the window's acts (each its place's: [place, action]); a query tab's on the query chip. */
export const MORE: readonly (readonly [Place, string])[] = [
  ["window", "refresh"], ["window", "conn-menu"], ["window", "databases"], ["window", "query-new"], ["window", "history"],
  ["window", "save"], ["window", "discard"], ["rows", "tab-menu"], ["results", "tab-menu"], ["results", "query-close"], ["editor", "history"],
  ["editor", "query-new"],
];

/** The bar's acts, by place (the window's save and discard show over any bar while changes are staged). */
export const BAR: ByPlace<readonly string[]> = {
  window: ["save", "discard"],
  conns: ["conn-new"],
  tables: ["table-find"],
  structure: [],
  rows: ["filter"],
  results: [],
  editor: ["run", "run-all"],
  log: [],
};

/** Where a finger reaches `action` of `place`: its bar, a row's hold menu, the head's ⋯, its own way; null: nowhere. */
export function placeOf(place: Place, action: string): "bar" | "hold" | "more" | "finger" | null {
  if (BAR[place].includes(action)) return "bar";

  if (HELD[place].includes(action)) return "hold";

  if (Arr.some(MORE, ([p, a]) => p === place && a === action)) return "more";

  return FINGER[place][action] !== undefined ? "finger" : null;
}

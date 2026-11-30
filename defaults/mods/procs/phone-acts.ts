// What a finger reaches on a phone (docs/touch-mods.md): every key of the
// deck (state.ts deckKeys, what ? lists) is in one of the four places. A
// row's hold menu is the desktop's row menu (menu.ts: go to, folder, copy,
// fold, end, kill, end the tree; a port's open and Databases); the head's ⋯
// the deck's own (whose processes, the sort, tree or flat, read again); the
// action bar the selected row's main acts and the find field; and what a
// finger does without a control (scroll, the chips, a tap) is said in
// words. scripts/procs-touch.test.ts walks deckKeys: no key is left without
// a place.

import type { Context } from "gpui-kit";
import { Array as Arr } from "effect";
import type { HeldItem } from "@fireflies/look";
import { PORT_COLS, PROC_COLS, arrow, numeric } from "./sort.ts";
import { sortPortsBy, sortProcsBy, toggleAll, toggleFlat } from "./actions.ts";
import type { default as ProcsDeck } from "./main.ts";

/** Where a key's act is on a phone: a row's hold menu (the entry with that key), ⋯ (the entry's id),
 *  the bar (the button's or field's id), or a finger's own way (its words). */
export type Place =
  | { readonly where: "hold"; readonly entry: string }
  | { readonly where: "more"; readonly id: string }
  | { readonly where: "bar"; readonly id: string }
  | { readonly where: "finger"; readonly how: string };

const hold = (entry: string): Place => ({ where: "hold", entry });
const more = (id: string): Place => ({ where: "more", id });
const bar = (id: string): Place => ({ where: "bar", id });
const finger = (how: string): Place => ({ where: "finger", how });

/** Each row of deckKeys() (by its keys), and where a finger finds it. */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["j k ↑ ↓", finger("scroll the list; a tap picks a row")], ["g G home end", finger("scroll the list")], ["pgup pgdn", finger("scroll the list")],
  ["h ←", hold("space")], ["l →", hold("space")], ["space", hold("space")],
  ["enter", hold("enter")], ["t", hold("t")], ["m", finger("hold a row")],
  ["tab 1 2", finger("the chips")], ["a", more("pp-x-all")],
  ["x", hold("x")], ["X", hold("X")], ["K", hold("K")],
  ["o", bar("pp-bar-open")], ["c", hold("c")], ["p", hold("p")], ["f", hold("f")],
  ["s S", more("pp-x-sort-cpu")], ["v", more("pp-x-flat")], ["r", more("pp-x-read")],
  ["/", bar("pp-find")], ["q esc", finger("the app's sheet: swipe down")], ["?", finger("no keys to list")],
]);

/** The ⋯ menu: whose processes, the shown tab's sort by each column (again: the other way), tree or
 *  flat while a number sorts, read again. Each closes the menu (heldMenu runs `close` first). */
export function moreItems(v: ProcsDeck): HeldItem[] {
  const item = (id: string, label: string, go: (cx: Context) => void, sub: string | null = null): HeldItem => ({ id: `pp-x-${id}`, label, sub, go });
  const s = v.tab === "ports" ? v.sorts.ports : v.sorts.procs;
  const by = (col: string): string => (s?.col === col ? `sort by ${col} ${arrow(s.dir)}` : `sort by ${col}`);

  const sorts = v.tab === "ports"
    ? Arr.map(PORT_COLS, (col) => item(`sort-${col}`, by(col), () => sortPortsBy(v, col)))
    : Arr.map(PROC_COLS, (col) => item(`sort-${col}`, by(col), () => sortProcsBy(v, col)));

  const flat = v.tab === "procs" && numeric(v.sorts.procs) ? [item("flat", v.sorts.flat ? "as a tree" : "as one flat list", () => toggleFlat(v))] : [];

  return [
    item("all", v.all ? "only this app's terminals" : `every process of ${v.snap?.me ?? "yours"}`, () => toggleAll(v)),
    ...sorts,
    ...flat,
    item("read", "read again now", () => v.refresh()),
  ];
}

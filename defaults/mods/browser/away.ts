// Picture in picture puts the pane away while the player plays: the tabs shown
// lately, the one to show instead, parking the pane or settling its tab, and
// bringing it back.

import { Array as Arr, Option, Schema } from "effect";
import { run, panes, spaces, focused, shared } from "herdr";
import type { OverlaySpec, TabInfo } from "herdr";
import { readShared, sharedKey } from "@fireflies/kit";
import type Browser from "./main.ts";

// The picture in picture player: one window, whichever page's video it shows.
// The picture in picture player window (as pip opens it): 16:9 under its bar, resizable.
export const PLAYER = { mod: "pip", kind: "window", key: "pip", frame: "none", width: 384, height: 238,
  resizable: { min: [240, 158], aspect: 16 / 9, chrome: [2, 24] } } satisfies OverlaySpec;

// The player's snapping (pip's toggle, its s key): true or false, unset is on.
// The window then snaps to the shown tab's pane grid (OverlaySpec snap); out of
// Fireflies, to its screen. The window out of Fireflies' toggle reaches the page
// as event `pip.snapped { on }`, written here (that window's player is gone).
export const PIP_SNAP = sharedKey("pip.snap", Schema.NullOr(Schema.Boolean));

/** Whether the player snaps (pip.snap; unset: yes). */
export const snapOn = (): boolean => readShared(shared, PIP_SNAP, null) !== false;

// The pane the player put the video in (pip): { of, pane, park }.
export const PIP_PANE = sharedKey("pip.pane", Schema.NullOr(Schema.Struct({ of: Schema.String, pane: Schema.String, park: Schema.Boolean })));

/** A space's tab, with its space. */
export interface SpaceTab extends TabInfo {
  readonly space: string;
}

/** What picture in picture put away: this pane (parked) or its whole tab (settled). */
export type Hidden = { readonly pane: string } | { readonly tab: string };

export function noteShown(view: Browser) {
  const f = focused();
  const tab = f?.tab;

  if (f === null || (tab === undefined || tab === null || tab === "") || view.seen.at(-1)?.tab === tab) return;

  view.seen = [...Arr.filter(view.seen, (x) => x.tab !== tab), { space: f.space, tab }].slice(-8);
}

/** Where to go when tab `away` (of space `space`) is put away: the tab shown
 *  before it, else its neighbor; the only tab of its space: the space shown
 *  before (its tab), else another space. Null: nowhere else to go. */
export function elsewhere(view: Browser, away: string, space: string): string | null {
  const all = spaces();
  const tabOf = (id: string): SpaceTab | undefined => Option.getOrUndefined(Arr.findFirst(Arr.flatMap(all, (s) => Arr.map(s.tabs, (c) => ({ ...c, space: s.id }))), (c) => c.id === id));
  const open = <T extends TabInfo>(c: T | undefined): c is T => c !== undefined && c.id !== away && !c.settled;
  const here = Option.getOrUndefined(Arr.findFirst(all, (s) => s.id === space))?.tabs ?? [];
  const before = Arr.filter(Arr.map([...view.seen].reverse(), (x) => tabOf(x.tab)), open);
  const sameSpace = Option.getOrUndefined(Arr.findFirst(before, (c) => c.space === space));

  if (sameSpace !== undefined) return sameSpace.id;

  const i = Option.getOrElse(Arr.findFirstIndex(here, (c) => c.id === away), () => -1);
  const near = Option.getOrUndefined(Arr.findFirst([...here.slice(i + 1), ...here.slice(0, Math.max(0, i)).reverse()], open));

  if (near !== undefined) return near.id;

  if (before[0] !== undefined) return before[0].id;

  const other = Option.getOrUndefined(Arr.findFirst(all, (s) => s.id !== space && Arr.some(s.tabs, open)));

  return other !== undefined ? (Option.getOrUndefined(Arr.findFirst(other.tabs, (c) => c.active && open(c))) ?? Option.getOrUndefined(Arr.findFirst(other.tabs, open)))?.id ?? null : null;
}

/** While the video is in the player, this pane is out of the way: parked;
 *  the tab's only pane, its whole tab put away (settled: Nocturne lists no
 *  settled tab but the shown one, so another tab shows first). The only tab
 *  of the only space stays as it is: there's nothing else to show. */
export function hidePane(view: Browser) {
  if (view.hidden !== null) return;

  const me = view.ownPane();

  if (me === null || me.parked) return;

  const placed = Arr.filter(panes(), (x) => x.tab === me.tab && !x.parked);

  if (placed.length > 1) {
    view.hidden = { pane: me.pane };
    run("pane.park", { pane: me.pane });

    return;
  }

  const space = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => Arr.some(s.tabs, (c) => c.id === me.tab)));
  const tab = space === undefined ? undefined : Option.getOrUndefined(Arr.findFirst(space.tabs, (c) => c.id === me.tab));

  if (space === undefined || tab === undefined || tab.settled) return;

  const shown = space.active && tab.active;
  const to = shown ? elsewhere(view, me.tab, space.id) : null;

  if (shown && (to === null || to === "")) return;

  // Show another first: settling the shown tab would keep it on the tab bar.
  if (to !== null && to !== "") run("tab.select", { id: to });

  view.hidden = { tab: me.tab };
  run("tab.settle", { id: me.tab });
}

/** Undoes `hide`, unless the person brought it back already. `show`: the
 *  tab shows again (↩, ✕), else it is only back in the tab bar (into a pane). */
export function unhide(view: Browser, show: boolean) {
  const h = view.hidden;

  view.hidden = null;

  if (h === null) return;

  if ("pane" in h) {
    if (Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === h.pane))?.parked === true) run("pane.unpark", { pane: h.pane });

    return;
  }

  const tab = Option.getOrUndefined(Arr.findFirst(Arr.flatMap(spaces(), (s) => s.tabs), (c) => c.id === h.tab));

  if (tab === undefined) return;

  // tab.select shows it and takes it out of the settled ones.
  if (show) run("tab.select", { id: h.tab });
  else if (tab.settled) run("tab.unsettle", { id: h.tab });
}

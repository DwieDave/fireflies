// The folder the picker searches when its opener gave none: `mod.open {name:
// "finder"}` (the palette in any layout) carries no props, where nocturne's
// opener (nocturne/picker.ts) passes the folders it found. The rule is
// scripts' (scripts/here.ts, nocturne/panels.ts `here()`): the shown space's
// own folder (one chosen for it), else the focused terminal's, else a
// terminal's in the shown tab, else the space's folder.

import { Array as Arr, Effect, Option } from "effect";
import * as herdr from "herdr";
import type { PaneInfo } from "herdr";
import { Workspace } from "@fireflies/kit";

/** Where to search: a folder and its machine. */
export interface Here {
  readonly folder: string | null;
  readonly on: string | null;
}

/** What has the keyboard (herdr `focused()`): the kit's Workspace doesn't
 *  give it yet (asked of the kit's owner); the one place it is read. */
const focusedNow = Effect.sync(() => herdr.focused());

/** A pane's live folder (a terminal's), or null (a mod's pane has none). */
const cwdOf = (p: PaneInfo | undefined): string | null => (p === undefined || p.terminal === null ? null : p.cwd);

const given = (c: string | null): c is string => c !== null && c !== "";

/** The folder and machine of what's shown now, by the rule above. */
export const shownFolder: Effect.Effect<Here, never, Workspace> = Effect.gen(function* () {
  const workspace = yield* Workspace;
  const f = yield* focusedNow;
  const spaces = yield* workspace.spaces;
  const space = Option.getOrNull(Arr.findFirst(spaces, (s) => s.active));

  if (space === null) return { folder: f?.cwd ?? null, on: null };

  const on = space.machine;

  if (space.attached && space.folder !== "") return { folder: space.folder, on };

  const tab = Option.getOrNull(Option.map(Arr.findFirst(space.tabs, (c) => c.active), (c) => c.id));
  const panes = yield* workspace.panes;
  const shown = Arr.filter(panes, (p) => p.tab === tab);
  const mine = Option.getOrUndefined(Arr.findFirst(shown, (p) => p.pane === f?.pane));
  const candidates = [cwdOf(mine), f?.cwd ?? null, ...Arr.map(shown, cwdOf), space.folder === "" ? null : space.folder];

  return { folder: Option.getOrNull(Arr.findFirst(candidates, given)), on };
});

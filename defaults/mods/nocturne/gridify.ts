// Gridify (nocturne.gridify; the palette, cmd-alt-g, the pane header's grid
// button and the even-out popup's "Grid"): every placed pane of the shown
// tab, in its order (panes(): splits left to right, top to bottom), into an
// even grid (grid.ts), then even shares (pane.equalize all). Terminals and
// mods keep running; parked panes stay parked; focus stays where it was.
// The sky runs it (sky.ts), since a pane's own header goes and comes back
// as its pane moves.

import { panes, spaces, run } from "herdr";
import { gridMoves } from "./grid.ts";
import { Array as Arr, Option, Effect, Semaphore } from "effect";

const HOLD = "⧉ gridify";
const STEP = 25; // ms between looks while a move lands
const PATIENCE = 2000; // ms a move gets to land

/** Waits until `ok()` holds (or PATIENCE runs out); says which. */
const until = Effect.fnUntraced(function* (ok: () => boolean) {
  for (let waited = 0; waited < PATIENCE; waited += STEP) {
    if (ok()) return true;

    yield* Effect.sleep(STEP);
  }

  return ok();
});

/** One gridify at a time: another asked while one runs does nothing. */
const one = Semaphore.makeUnsafe(1);

/** Gridifies the shown tab (or `tab`), `columns` wide (default: about square). */
export const gridify = ({ tab = null, columns = null }: { readonly tab?: string | null; readonly columns?: number | null } = {}): Effect.Effect<void> =>
  Effect.asVoid(one.withPermitsIfAvailable(1)(moveAll(tab, columns)));

const moveAll = Effect.fnUntraced(function* (tab: string | null, columns: number | null) {
  const space = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => (tab != null && tab !== "" ? Arr.some(s.tabs, (c) => c.id === tab) : s.active)));
  const home = tab ?? Option.getOrUndefined(Arr.findFirst(space?.tabs ?? [], (c) => c.active))?.id;

  if (space == null || home == null || home === "") return;
  const placed = Arr.filter(panes(), (p) => p.tab === home && !p.parked);
  const order = Arr.map(placed, (p) => p.pane);
  const moves = gridMoves(order, columns);

  if (moves.length === 0) return;
  const focused = Option.getOrUndefined(Arr.findFirst(placed, (p) => p.focused))?.pane ?? order[0];
  const zoomed = Option.getOrUndefined(Arr.findFirst(placed, (p) => p.zoomed));

  if (zoomed != null) run("pane.zoom", { pane: zoomed.pane });

  {
    let hold: string | null = null;

    for (const m of moves) {
      if ("out" in m) {
        run("pane.move", hold != null && hold !== "" ? { pane: m.pane, tab: hold } : { pane: m.pane, name: HOLD, space: space.id });
        yield* until(() => {
          const p = Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === m.pane));

          return Boolean(p) && p?.tab !== home;
        });
        hold ??= Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === m.pane))?.tab ?? null;

        if (hold == null || hold === "") return;
      } else {
        run("pane.move", { pane: m.pane, target: m.target, edge: m.edge });

        if (!(yield* until(() => Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === m.pane))?.tab === home))) return;
      }
    }

    run("pane.equalize", { scope: "all", pane: focused });
    run("pane.focus", { pane: focused });
  }
});

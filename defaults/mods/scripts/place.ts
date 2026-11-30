// Where the deck lives: over the tab (props.overlay: the popover under ▶ or
// the centered dialog) or in a pane of a tab (no overlay), and moving between
// the two (ctrl-t, the head's ◧ / ⧉, scripts.to-pane / scripts.to-window).
// docs/mods-in-panes.md is the pattern every window mod follows.
//
// A pane has props { slot, folder, on? }: slot is unique, so the pane finds
// itself in panes(). It stays when a script runs from it (the deck closes);
// esc never closes it, q does. A move hands the filter and the cursor over in
// a one-shot note, shared(HANDOVER), the new copy takes within 5 s.

import { Array as Arr, Effect, Option, Schema } from "effect";
import { Commands, Workspace, readShared, sharedKey, writeShared } from "@fireflies/kit";
import { closeOverlay, openOverlay, run, shared, setShared, settings } from "herdr";
import type { OverlaySpec, PaneInfo } from "herdr";
import { pick, TITLE_BAR, titleShown } from "@fireflies/look";
import { nowMs, randomId, runtime } from "./fx.ts";
import { DECK, H, HEAD } from "./state.ts";
import type { default as ScriptsDeck } from "./main.ts";

/** The deck as nocturne's scripts.ts opens it centered (a copy: a mod can't import another's). */
export const DECK_W = 420;

/** How long a handover waits for the new copy, and how long the old copy stays after a move. */
export const HANDOVER_FRESH = 5000;
export const STEP_ASIDE = 300;

/** The note a moving deck leaves for the one it opens. */
export const HANDOVER = sharedKey("scripts.handover", Schema.NullOr(Schema.Struct({ at: Schema.Finite, folder: Schema.NullOr(Schema.String), query: Schema.String, cursor: Schema.Finite })));

/** A pane's props as far as its slot. */
const isSlotted = Schema.is(Schema.Struct({ slot: Schema.String }));

/** What a moved copy opens with: its folder, machine, and (a pane) slot. */
interface PlaceProps {
  readonly folder: string | null;
  readonly on?: string;
  readonly slot?: string;
  readonly focus?: "pick";
}

/** The centered deck (nocturne's toggleDeck with centered). */
export function deckSpec(props: PlaceProps): OverlaySpec {
  return { mod: "scripts", kind: "dialog", frame: "none", width: DECK_W, height: H, props: { ...props } };
}

/** A new pane's slot. */
export const newSlot = () => randomId(4);

/** This copy is a pane: no overlay (the password bar is always an overlay). */
export const inPane = (v: ScriptsDeck) => v.overlay === null;

/** The deck head's height: none in a plain layout's pane, whose header names it (@fireflies/look titleShown). */
export const headHeight = (v: ScriptsDeck): number => (titleShown(inPane(v)) ? pick(HEAD, TITLE_BAR) : 0);

/** This copy's pane, found by its slot. */
export function ownPane(v: ScriptsDeck): PaneInfo | null {
  const slot = v.slot;

  if (!inPane(v) || slot === null || slot === "") return null;

  const panes = runtime.now(Workspace.use((w) => w.panes));

  return Option.getOrNull(Arr.findFirst(panes, (p) => p.mod === "scripts" && isSlotted(p.props) && p.props.slot === slot));
}

/** A drawn size in the deck's px (the app's zoom taken out; a zoom that isn't positive is 1). */
export const unzoom = (px: number) => {
  const zoom = settings().zoom;

  return px / (zoom > 0 ? zoom : 1);
};

/** The deck's height: a pane's, else the overlay's fixed H. */
export const deckHeight = (v: ScriptsDeck) => (inPane(v) && v.height > 0 ? v.height : H);

/** At init: a fresh handover for this folder (a move) puts back the filter and the cursor. */
export function takeHandover(v: ScriptsDeck): void {
  const note = readShared(shared, HANDOVER, null);

  if (note === null || nowMs() - note.at >= HANDOVER_FRESH || note.folder !== v.folder) return;

  writeShared(setShared, HANDOVER, null);
  v.query = note.query;
  v.cursor = note.cursor;
}

function handOver(v: ScriptsDeck): void {
  writeShared(setShared, HANDOVER, { at: nowMs(), folder: v.folder, query: v.query, cursor: v.cursor });
}

function placeProps(v: ScriptsDeck, slot: string | null): PlaceProps {
  const base: PlaceProps = v.on !== null && v.on !== "" ? { folder: v.folder, on: v.on } : { folder: v.folder };

  return slot === null ? { ...base, focus: "pick" } : { ...base, slot };
}

/** After STEP_ASIDE (the new copy has opened): `then`, on the copy's clock. */
const aside = (v: ScriptsDeck, then: Effect.Effect<void, never, Commands>) => v.fx?.run(Effect.andThen(Effect.sleep(STEP_ASIDE), then), { redraw: false });

/** ◧ / ctrl-t over the tab: the deck in a pane beside the focused pane; the overlay steps aside. */
export function toPane(v: ScriptsDeck): void {
  const id = v.overlay;

  if (id === null || id === "") return;

  handOver(v);

  const f = Option.getOrNull(runtime.now(Workspace.use((w) => w.focused)));
  const props = { ...placeProps(v, newSlot()) };

  run("pane.split", f !== null && f.pane !== null && f.pane !== "" ? { direction: "auto", pane: f.pane, mod: "scripts", props } : { direction: "auto", mod: "scripts", props });
  aside(v, Effect.sync(() => { closeOverlay(id); }));
}

/** ⧉ / ctrl-t in a pane: the deck centered over the tab (an open one gives way); the pane closes. */
export function toWindow(v: ScriptsDeck): void {
  if (!inPane(v)) return;

  handOver(v);

  const open = readShared(shared, DECK, null);

  if (open !== null) closeOverlay(open.id);

  const id = openOverlay(deckSpec(placeProps(v, null)));

  writeShared(setShared, DECK, { id, beat: nowMs() });

  const me = ownPane(v);

  aside(v, Commands.use((c) => c.run("pane.close", me === null ? {} : { pane: me.pane })));
}

/** ctrl-t: wherever the deck is, to the other place. */
export function move(v: ScriptsDeck): void {
  if (inPane(v)) toWindow(v);
  else toPane(v);
}

/** q: the overlay closes; a pane closes too (esc and running a script leave a pane open). */
export function quit(v: ScriptsDeck): void {
  if (!inPane(v)) {
    v.dismissDeck();

    return;
  }

  const me = ownPane(v);

  run("pane.close", me === null ? {} : { pane: me.pane });
}

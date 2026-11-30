// The files pane's preview split: the viewer mounted beside the tree, on and
// off, kept per slot, following the selection after it rests, a folder's look,
// its scroll and size.

import { Array as Arr, Effect } from "effect";
import type { Context } from "gpui-kit";
import { shared, setShared } from "herdr";
import { readShared, writeShared } from "@fireflies/kit";
import Viewer from "@fireflies/viewer";
import type { LookDir, LookTarget, Geo } from "./state.ts";
import { LOOK, directory, byName, REST } from "./state.ts";
import { keptFor, rowAt } from "./tree.ts";
import type { default as Files } from "./main.ts";
import type { LookState } from "./split-size.ts";
import { lookSide, clampShare, LOOK_STEP, lookSize } from "./split-size.ts";
import { join, cleanError } from "./ops.ts";
import type { ViewerProps } from "@fireflies/viewer";

/** The viewer (the preview pane's, viewer.ts), made once: a nested view, so
 *  its reading and drawing redraw only it, never the tree. */
export function mountLook(v: Files, cx: Context): void {
  if (v.look === null) v.look = cx.new(Viewer, v.lookProps);
}

/** space, the toolbar's switch, the menu's entry: the split on or off. */
export function toggleLook(v: Files, cx: Context): void {
  const on = !v.lookState.on;

  saveLook(v, { ...v.lookState, on });
  v.lookAt = null;
  v.lookDir = null;

  if (on) mountLook(v, cx);
  else {
    v.natives("dispose");
    setLook(v, { ...v.lookProps, path: null });
  }

  cx.notify();
}

/** Keeps this pane's split (on, shares) by slot, as its filters; panes that are gone drop out. */
export function saveLook(v: Files, next: LookState): void {
  v.lookState = next;

  if (v.slot === null || v.slot === "") return;

  writeShared(setShared, LOOK, keptFor(v, readShared(shared, LOOK, new Map()), v.slot, next));
}

/** New props for the viewer (it applies them on its next render). */
export function setLook(v: Files, next: ViewerProps): void {
  v.lookProps = next;
  v.look?.set_props(next);
}

/** What the preview shows: the selected row, else the root. */
export function lookTarget(v: Files): LookTarget {
  const row = rowAt(v, v.sel);

  if (row === null) return { abs: v.root, rel: "", dir: true };

  return { abs: join(v.root, row.path), rel: row.path, dir: Boolean(row.dir || row.head) };
}

/** From render: once the selection rests REST ms on a row, the preview
 *  shows it. Stepping on cancels the wait, so only the row rested on loads. */
export function followSelection(v: Files): void {
  const target = lookTarget(v);
  const key = `${target.dir ? "d" : "f"}:${target.abs}`;

  if (key === v.lookAt) return;

  v.lookAt = key;
  // Stepping on to another row replaces this wait (the same key), so only the row rested on loads.
  v.fx?.run(Effect.andThen(Effect.sleep(REST), Effect.sync(() => {
    if (v.lookAt === key && v.lookState.on) showLook(v, target);
  })), { key: "rest" });
}

/** A file to the viewer; a folder: its summary, drawn here (the viewer lets go of what it showed). */
export function showLook(v: Files, target: LookTarget): void {
  if (!target.dir) {
    v.lookDir = null;
    setLook(v, { ...v.lookProps, path: target.abs, on: v.on });

    return;
  }

  v.natives("dispose");
  setLook(v, { ...v.lookProps, path: null });

  const listed = v.entries.get(target.rel);

  v.lookDir = { abs: target.abs, rel: target.rel, entries: listed ?? null, error: null };

  if (listed !== undefined) return;

  // A folder that can't be listed says why in the preview.
  v.fx?.run(directory(target.abs, v.on).pipe(
    Effect.map((entries): LookDir => ({ abs: target.abs, rel: target.rel, entries: Arr.sort(entries, byName), error: null })),
    Effect.catch((e) => Effect.succeed<LookDir>({ abs: target.abs, rel: target.rel, entries: null, error: cleanError(e.message) })),
    Effect.map((d) => {
      if (v.lookDir?.abs === target.abs) v.lookDir = d;
    }),
  ), { key: "look-dir" });
}

/** The folder changed on disk: the preview reads its file again (unchanged ones stay as they are). */
export function reloadLook(v: Files): void {
  if (v.lookState.on && (v.lookProps.path !== null && v.lookProps.path !== undefined && v.lookProps.path !== "")) setLook(v, { ...v.lookProps, reload: ++v.lookN });
}

/** J / K: the preview scrolls, the keyboard stays in the tree. */
export function scrollLookBy(v: Files, dir: number): void {
  if (v.lookState.on && (v.lookProps.path !== null && v.lookProps.path !== undefined && v.lookProps.path !== "")) setLook(v, { ...v.lookProps, scroll: { n: ++v.lookN, dir } });
}

/** < / >: the preview smaller or bigger, both parts keeping their least. */
export function resizeLook(v: Files, dir: number): void {
  if (!v.lookState.on) return;

  const side = v.side ?? lookSide(v.size);
  const f = clampShare(v.size, side, v.lookState[side] + dir * LOOK_STEP);

  if (f !== null) saveLook(v, side === "right" ? { ...v.lookState, right: f } : { ...v.lookState, bottom: f });
}

/** Where the preview split goes now (logic.ts lookSide, lookSize), the viewer following
*  the selection; a native view set aside while the menu is open. */
export function placeLook(v: Files): Geo {
  // The preview split: its side follows the pane's shape; no room for both parts, no split.
  const side = v.lookState.on && v.look !== null ? lookSide(v.size, v.side) : null;

  if (side !== null) v.side = side;

  const px = side !== null ? lookSize(v.size, side, v.dragged ?? v.lookState[side]) : null;

  if (px !== null) followSelection(v);

  v.geo = { side, px };

  // A native view (PDF, clip, font) would cover the menu: set aside while it's open.
  const aside = Boolean(v.menu) && px !== null;

  if (aside !== v.aside) {
    v.aside = aside;
    // After this frame (a render calls no native view), and without redrawing for it.
    v.fx?.run(Effect.andThen(Effect.sleep(1), Effect.sync(() => v.natives("setVisible", { visible: !aside }))), { key: "aside", redraw: false });
  }


  return { side, px };
}

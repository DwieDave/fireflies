// The process deck's drawing pieces: the dither (the look library's fill:
// nocturne's checker, flat in a plain layout) and its cell, the zoom, an agent
// status's colour.

import type { Color } from "gpui-kit";
import { settings, window as appWindow } from "herdr";
import type { Theme } from "herdr";

export { fill as dither } from "@fireflies/look";

/** The window's zoom; one that isn't positive is 1. */
export const zoom = (): number => {
  const z = settings().zoom;

  return z > 0 ? z : 1;
};

// The dither's cell in device px: one layout px at the zoom (as the look's fill has it).
export const dotCell = (): number => Math.max(1, Math.round(zoom() * (appWindow().platform === "macos" ? 2 : 1)));

export const unzoom = (v: number): number => v / zoom();

/** An agent's status in its color, else null. */
export function toneOf(t: Theme, status: string | null): Color | null {
  switch (status) {
    case "working": return t.working;
    case "blocked": return t.blocked;
    case "done": return t.done;
    default: return null;
  }
}

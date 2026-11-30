// A finger's press on a row, told apart: a tap, a hold (a menu opens), a
// sideways swipe (the row's quick act, git's stage and discard), or a scroll
// (the list's: the press is let go). Pure: the caller hands it positions and
// says when the hold's time is up (a `cx.timer.after(HOLD_MS, …)` started on
// the press), and runs what it answers. The desktop's pointer goes through
// the same rows untouched: a mod wires presses only where the device is
// touch (@fireflies/look's `pressable`).
//
//   presses.start(id, e.position, { tap, hold, swipe })   on the row's press
//   presses.held(id, cx)        the timer: a hold now, when still down and still
//   presses.move(e.position)    the view's pointer moves (true: redraw, the row slid)
//   presses.end(cx)             the view's release: runs the tap or the swipe
//   presses.offset(id)          how far the row has slid (its swipe drawn)
//   presses.wheel(id, phase, …) the same from GPUI's gesture arena: its scroll phases
//
//   presses.longPress(id, …)    the arena's hold (on_long_press "started"), once
//
// Two ways a host can hand a finger to a mod (docs/ios-submodule.md, Touch),
// both read: mouse events (down, moves with the left button held, up: the
// hold on this file's timer) or GPUI's gesture arena (a tap as a down and an
// up at once, a swipe as scroll phases, `wheel`, a hold as `on_long_press`,
// `longPress`). Whichever fires a hold first opens the menu; the other opens
// no second one.

import type { Pt } from "./index.ts";

/** How long a finger rests on a row before it is a hold (ms): iOS's long press is 500. */
export const HOLD_MS = 450;

/** How far a finger may drift and still tap or hold (px). */
export const SLOP = 10;

/** How far a row slides sideways before letting go acts (px). */
export const SWIPE = 72;

/** How far a row slides at most (px): past SWIPE it shows the act is ready. */
export const SLIDE_MAX = 112;

/** Which way a row was swiped. */
export type Way = "left" | "right";

/** What a row does on a press: each part left out does nothing (the press still ends). */
export interface PressHandlers<C> {
  readonly tap?: ((cx: C) => void) | null;
  /** `at`: where the finger rests, in window px. */
  readonly hold?: ((at: Pt, cx: C) => void) | null;
  /** A sideways swipe past SWIPE; a row without one doesn't slide. */
  readonly swipe?: ((way: Way, cx: C) => void) | null;
}

/** One press, from down to up. */
interface Press<C> {
  readonly id: string;
  readonly at: Pt;
  readonly on: PressHandlers<C>;
  dx: number;
  dy: number;
  /** "x": sliding sideways (a swipe); "y": a scroll took it; "none": still. */
  axis: "none" | "x" | "y";
  /** The hold fired: the release does nothing more. */
  held: boolean;
}

/** What a press came to. */
export type Gesture = "tap" | "hold" | "swipe-left" | "swipe-right" | "none";

/** The press in progress (one finger at a time), per view. */
export class Presses<C> {
  private now: Press<C> | null = null;

  /** A finger came down on row `id`. */
  start(id: string, at: Pt, on: PressHandlers<C>): void {
    this.now = { id, at, on, dx: 0, dy: 0, axis: "none", held: false };
  }

  /** The hold's time is up for row `id`: runs its hold when the finger is still down there and hasn't moved. */
  held(id: string, cx: C): boolean {
    const p = this.now;

    if (p === null || p.id !== id || p.axis !== "none" || p.held) return false;

    const hold = p.on.hold ?? null;

    if (hold === null) return false;

    p.held = true;
    hold(p.at, cx);

    return true;
  }

  /** The finger moved to `at`: true when the row's slide changed (redraw). */
  move(at: Pt): boolean {
    const p = this.now;

    if (p === null || p.held) return false;

    p.dx = at.x - p.at.x;
    p.dy = at.y - p.at.y;

    if (p.axis === "none") {
      if (Math.abs(p.dy) > SLOP && Math.abs(p.dy) >= Math.abs(p.dx)) p.axis = "y";
      else if (Math.abs(p.dx) > SLOP && (p.on.swipe ?? null) !== null) p.axis = "x";
    }

    return p.axis === "x";
  }

  /** The finger came up: what the press was, its tap or swipe run. */
  end(cx: C): Gesture {
    const p = this.now;

    this.now = null;

    if (p === null) return "none";

    if (p.held) return "hold";

    if (p.axis === "y") return "none";

    if (p.axis === "x") {
      const swipe = p.on.swipe ?? null;

      if (swipe === null || Math.abs(p.dx) < SWIPE) return "none";

      const way: Way = p.dx > 0 ? "right" : "left";

      swipe(way, cx);

      return way === "right" ? "swipe-right" : "swipe-left";
    }

    const tap = p.on.tap ?? null;

    if (tap === null) return "none";

    tap(cx);

    return "tap";
  }

  /**
   * The same press from GPUI's gesture arena (a host that hands a mod's
   * surface the arena, docs/ios-submodule.md): it sends no down and no move,
   * but a finger that moves past its slop as scroll phases over the row.
   * "started" begins the press, "moved" carries it by `delta`, "ended" ends
   * it (a swipe runs; a press that never moved is let go, not a tap: the
   * arena sends taps as a down and an up). True while it slides sideways:
   * the caller keeps the event from the list (a vertical one scrolls it).
   */
  wheel(id: string, phase: "started" | "moved" | "ended" | "cancelled", at: Pt, delta: Pt, on: PressHandlers<C>, cx: C): boolean {
    if (phase === "started") {
      this.start(id, at, on);

      return false;
    }

    const p = this.now;

    if (p === null || p.id !== id) return false;

    if (phase === "moved") return this.move({ x: p.at.x + p.dx + delta.x, y: p.at.y + p.dy + delta.y });

    const sliding = p.axis === "x";

    if (p.axis === "none" || phase === "cancelled") this.cancel();
    else this.end(cx);

    return sliding;
  }

  /**
   * The arena's hold (`on_long_press`, GPUI's own time): "started" is the
   * hold, on the press the mouse path began or, under the arena (which sends
   * no down while the finger rests), on a press begun here; a press already
   * held (the mouse path's timer was first) opens no second menu. "ended" and
   * "cancelled" let the held press go (the arena's lift is no click). True
   * when the hold ran.
   */
  longPress(id: string, phase: "started" | "moved" | "ended" | "cancelled", at: Pt, on: PressHandlers<C>, cx: C): boolean {
    const p = this.now;

    if (phase !== "started") {
      if (phase !== "moved" && p !== null && p.id === id && p.held) this.cancel();

      return false;
    }

    if (p === null || p.id !== id) this.start(id, at, on);

    return this.held(id, cx);
  }

  /** Forgets the press (the view closed a list, a scroll began elsewhere). */
  cancel(): void {
    this.now = null;
  }

  /** How far row `id` has slid sideways (0 unless it is the one being swiped). */
  offset(id: string): number {
    const p = this.now;

    if (p === null || p.id !== id || p.axis !== "x") return 0;

    return Math.max(-SLIDE_MAX, Math.min(SLIDE_MAX, p.dx));
  }

  /** Whether a slide is far enough that letting go acts. */
  ready(id: string): boolean {
    return Math.abs(this.offset(id)) >= SWIPE;
  }
}

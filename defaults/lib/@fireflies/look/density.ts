// The sizes a mod draws at, by the device it runs on (@fireflies/kit's
// device): the desktop's, or a finger's on a phone or tablet (concept A,
// ~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept): rows 52
// to 56 px (the desktop's about 28), text 14 px, every target 44 px or more,
// the actions in a bar at the foot, the screen's safe-area insets kept clear.
// Beside the look (nocturne's or plain), not instead of it: both looks draw at
// both densities.
//
//   deviceNow()        the device, read from the app once a turn (a desktop
//                      when the app has no `device()`)
//   density()          the sizes for it (Density)
//   touch()            a finger: no hover, no right-click; holds and swipes
//   phone()            a phone: one column, the phone's layout
//   keysShown()        key hints are worth drawing (a keyboard is likely)
//   dense(desk, fing)  a value by density: the first on the desktop
//
// A mod keeps its desktop draw as it is and branches on phone() to its phone
// layout (docs/touch-mods.md); the primitives in touch.ts take a Density.

import * as herdr from "herdr";
import { DESKTOP, isTouch, readDevice } from "@fireflies/kit";
import type { DeviceInfo, Insets } from "@fireflies/kit";

/** The sizes one density draws at (layout px). */
export interface Density {
  /** A finger: holds instead of right-clicks, nothing behind a hover. */
  readonly touch: boolean;
  /** A phone: one column. */
  readonly phone: boolean;
  /** Key hints are drawn (a keyboard is likely). */
  readonly keys: boolean;
  /** A list row. */
  readonly row: number;
  /** A row's text. */
  readonly text: number;
  /** A row's second line, a chip's, a group's count. */
  readonly small: number;
  /** A sheet's title. */
  readonly title: number;
  /** The least side of anything pressed. */
  readonly hit: number;
  /** The space at a row's and a sheet's sides. */
  readonly gutter: number;
  /** A tab chip (drawn; its target is `hit` tall). */
  readonly chip: number;
  /** A button of the action bar, a text field. */
  readonly button: number;
  /** A sheet's head. */
  readonly head: number;
  /** What the screen's edges take: the action bar keeps clear of the bottom one. */
  readonly insets: Insets;
}

/** The desktop's: what the primitives draw at on a mouse (the mods' own desktop draws keep their sizes). */
export const DESKTOP_DENSITY: Density = {
  touch: false, phone: false, keys: true, row: 28, text: 12, small: 11, title: 13, hit: 22, gutter: 10, chip: 22, button: 28, head: 34, insets: DESKTOP.insets,
};

/** A finger's (concept A): rows 56, text 14, targets 44, the bar's buttons 48. */
export const TOUCH_DENSITY: Density = {
  touch: true, phone: true, keys: false, row: 56, text: 14, small: 12, title: 17, hit: 44, gutter: 20, chip: 32, button: 48, head: 52, insets: DESKTOP.insets,
};

/** The sizes for `d`: a finger's on a coarse pointer (a phone, a tablet by touch), else the desktop's. */
export function densityOf(d: DeviceInfo): Density {
  if (!isTouch(d)) return { ...DESKTOP_DENSITY, phone: d.form === "phone", insets: d.insets };

  return { ...TOUCH_DENSITY, phone: d.form === "phone", insets: d.insets };
}

/** The device of this turn of the engine: read once a turn (a draw asks on every row), forgotten after it. */
let turn: DeviceInfo | null = null;

/** The device the mod runs on, as the app says now (the desktop when it can't say). */
export function deviceNow(): DeviceInfo {
  if (turn !== null) return turn;

  const d = readDevice(herdr);

  turn = d;
  queueMicrotask(() => {
    turn = null;
  });

  return d;
}

/** The sizes for the device now. */
export const density = (): Density => densityOf(deviceNow());

/** A finger now. */
export const touch = (): boolean => isTouch(deviceNow());

/** A phone now. */
export const phone = (): boolean => deviceNow().form === "phone";

/** Key hints are worth drawing now: not by finger (a phone or tablet without its keyboard). */
export const keysShown = (): boolean => !touch();

/** A value by density: `desktop` on a mouse, `finger` by touch. */
export const dense = <A>(desktop: A, finger: A): A => (touch() ? finger : desktop);

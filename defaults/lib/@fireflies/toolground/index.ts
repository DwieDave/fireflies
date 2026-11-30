// The toolbar's ground: the tools (nocturne's tab strip), the bell
// (notifications) and "+ new" are blocks of their own, and the ground runs
// under all of them to the strip's right edge, each block drawing its stretch.
// With it the dither fill it is drawn with (@fireflies/look's fill: a checker
// in nocturne, flat in a plain layout, where the horizon is look's 1 px rule).
//
// A library (docs/effect-mods.md): the app serves this one copy to nocturne
// and notifications by name (`import { toolGround } from "@fireflies/toolground"`).

import { Option, String as Str } from "effect";
import { div } from "gpui-kit";
import type { Color, Element } from "gpui-kit";
import type { Theme } from "herdr";
import { edge } from "@fireflies/tones";
import { fill, rule } from "@fireflies/look";

/** A layer filling its parent: look's fill (a 50% checker in `cell`-px squares in nocturne, the
 *  color flat at half strength in a plain layout). */
export const dither = (color: Color, cell = 1): Element => fill(color, cell);

/** "ledge" (the tools on a raised, lit ledge of the horizon) or "plate" (the
 *  tools on a dithered plate the strip's height). */
export type ToolLook = "ledge" | "plate";

/** The toolbar's look. */
export const TOOL_LOOK: ToolLook = "plate";

/** The ground under a block of the toolbar (layers filling it, behind its
 *  controls), in place of the tabs' plain horizon. */
export function toolGround(t: Theme, look: ToolLook = TOOL_LOOK): Element[] {
  const layer = () => div().absolute().left(0).right(0);

  if (look === "plate") {
    return [
      layer().top(0).bottom(0).opacity(0.55).child(dither(edge(t), 1)), // the plate
      rule(t, "bottom", { color: t.muted }), // its foot: the horizon, lit (a 1 px border line in a plain layout)
    ];
  }

  return [
    rule(t, "bottom", { height: 4, color: t.muted }), // the ledge, dithered (a 1 px border line in a plain layout)
    layer().bottom(4).h(1).bg(t.muted).opacity(0.8), // its lit edge
  ];
}

type Rgb = readonly [number, number, number];

const HEX6 = /^#[0-9a-f]{6}$/i;

/** A "#rrggbb" color's three channels, or none when it isn't one. */
function channels(c: Color): Option.Option<Rgb> {
  if (!HEX6.test(c)) return Option.none();

  const at = (i: number) => Number.parseInt(Str.slice(i, i + 2)(c), 16);

  return Option.some([at(1), at(3), at(5)]);
}

const hex2 = (v: number) => Str.padStart(2, "0")(Math.round(v).toString(16));

/** Two "#rrggbb" colors mixed, `k` of the way from `a` to `b`; `a` when either isn't one. */
export function mix(a: Color, b: Color, k: number): Color {
  return Option.match(Option.all([channels(a), channels(b)]), {
    onNone: () => a,
    onSome: ([x, y]): Color => `#${hex2(x[0] + (y[0] - x[0]) * k)}${hex2(x[1] + (y[1] - x[1]) * k)}${hex2(x[2] + (y[2] - x[2]) * k)}`,
  });
}

/** A tool's plate under the pointer: on the plate a step brighter than it
 *  (the edge lifted toward muted, the text still reads on it); on the ledge the edge. */
export function toolHover(t: Theme, look: ToolLook = TOOL_LOOK): Color {
  return look === "plate" ? mix(edge(t), t.muted, 0.3) : edge(t);
}

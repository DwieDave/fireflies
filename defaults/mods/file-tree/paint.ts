// The files pane's small drawing pieces: the filter line's focus ring, a git
// letter's colour, a file's type mark (file-icons.ts), a hover's tone; the
// fills, rules and boxes come from @fireflies/look (docs/plain-look.md).

import { div, svg } from "gpui-kit";
import type { Color, Context, Element, MouseButtonEvent } from "gpui-kit";
import type { Theme } from "herdr";
import { settings } from "herdr";
import { fileIcon, iconColor, iconSvg, ICON_SIZE } from "@fireflies/viewer/file-icons";
import { boxed, edge, pick } from "@fireflies/look";
import { MOD } from "./state.ts";

/** A git status letter's color (none for the folder's dot or a cut). */
export function markColor(t: Theme, mark: string): Color | null {
  switch (mark) {
    case "A": return t.ansi2;
    case "M": return t.ansi3;
    case "D":
    case "U": return t.ansi1;
    default: return null;
  }
}

export const zoom = (): number => settings().zoom || 1;

/** A row's or a chip's tone under the pointer: the edge tone through a third (nocturne), the theme's hover. */
export const hoverTone = (t: Theme, alpha = "55"): Color => pick<Color>(`${edge(t)}${alpha}`, t.hover);

export const stop = (_e: MouseButtonEvent, cx: Context): void => cx.stop_propagation();

/** The ring the filter line's stop wears under tab: a 1 px accent edge over it (rounded in a plain layout). */
export const ring = (t: Theme): Element => boxed(t, div().absolute().inset_0(), t.accent);

/** A file's type mark (file-icons.ts) in place of the one generic file mark:
 *  a row of the tree or the search's hits, an entry of a folder's look. */
export function typeMark(t: Theme, name: string, id: string): Element {
  const icon = fileIcon(name);

  return div().id(id).relative().flex_none().size(ICON_SIZE).child(svg(iconSvg(icon, MOD)).size(ICON_SIZE).text_color(iconColor(icon, t)));
}

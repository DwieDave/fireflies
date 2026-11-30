// The keybind list on a phone (docs/touch-mods.md): the same keys (main.js'
// groups of keys(), each in its command's words) as a sheet: the head names
// it (‹ closes it), the groups' caps heads, a row per key (its words, its
// section when not global, the keys at the end in the accent), and the
// filter in the bar at the foot. They are a hardware keyboard's keys: the
// field isn't focused when it opens, so the screen's keyboard doesn't cover
// the list. Every key's place: PLACES below.
// The desktop never comes here: main.js draws this only when phone().

import type { Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import { Input, v_flex } from "gpui-base";
import type { InputState } from "gpui-base";
import { theme } from "herdr";
import { Array as Arr } from "effect";
import { actionBar, density, field, groupHead, hintLine, sheetHead, touchRow } from "@fireflies/look";

/** What the phone needs of the list (main.js' Help). */
export interface HelpView {
  readonly handle: FocusHandle;
  readonly input: InputState;
  readonly filter: string;
  close(): void;
  key(e: KeyEvent, cx: Context): void;
}

/** One key: what it does in words, its keys, its section (global, terminal, a layout's). */
export interface KeyRow {
  readonly words: string;
  readonly keys: string;
  readonly section: string;
}

/** A group of keys by what they act on (spaces, tabs, panes …). */
export type Group = readonly [name: string, rows: readonly KeyRow[]];

/** Where a key's act is on a phone: a drawn control (its id), or a finger's own way (its words). */
export type Place = { readonly where: "sheet"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each key of the list (main.js' key and its field), and where a finger finds it (scripts/help-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["escape", { where: "sheet", id: "help-head-back" }],
  ["typing", { where: "sheet", id: "help-filter" }],
]);

/** The list as a sheet: the head, the groups and their keys, the filter at the foot. */
export function phoneHelp(v: HelpView, groups: readonly Group[]): Element {
  const t = theme();
  const d = density();
  const count = Arr.reduce(groups, 0, (n, [, rows]) => n + rows.length);

  const head = sheetHead(t, d, { id: "help-head", title: "Keybinds", sub: `${count} keys · for a hardware keyboard`, back: () => v.close() });

  const rows = Arr.flatMap(groups, ([name, keys]) => [
    groupHead(t, d, name),
    ...Arr.map(keys, (k, i) => touchRow(t, d, {
      id: `help-k-${name}-${i}`, title: k.words, sub: k.section === "global" ? null : k.section, trail: k.keys, trailColor: t.accent,
    })),
  ]);

  const none = count === 0 ? [hintLine(t, d, `no key matches “${v.filter}”`)] : [];

  const list = v_flex().id("help-list").flex_1().min_h(0).overflow_y_scroll()
    .children(rows)
    .children(none)
    .child(hintLine(t, d, "the keys of a hardware keyboard · the field below filters them"));

  const filter = field(t, d, "help-filter", Input.new(v.input).w_full().text_size(d.text).text_color(t.foreground));

  return v_flex().id("help-phone").relative().size_full().bg(t.background).text_color(t.foreground).track_focus(v.handle)
    .on_key_down((e, cx) => v.key(e, cx))
    .child(head)
    .child(list)
    .child(actionBar(t, d, "help-bar", [filter]));
}

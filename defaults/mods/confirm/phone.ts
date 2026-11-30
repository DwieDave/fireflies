// The confirm dialog on a phone (docs/touch-mods.md): the same question
// (main.js' props: its title, what it does, the command it runs) as a sheet at
// the foot over the veil, cancel and the yes side by side in the bar's
// buttons; the yes in the blocked tone, as what this dialog asks before ends
// something. A tap on the veil cancels. Every key's place: PLACES below.
// The desktop never comes here: main.js draws this only when phone().

import type { Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme } from "herdr";
import { barButton, density, footSheet } from "@fireflies/look";

/** What the phone needs of the dialog (main.js' Confirm). */
export interface ConfirmView {
  readonly handle: FocusHandle;
  yes(): void;
  no(): void;
  key(e: KeyEvent, cx: Context): void;
}

/** What the question says. */
export interface Question {
  readonly title: string;
  readonly detail: string;
}

/** Where a key's act is on a phone: a drawn control (its id), or a finger's own way (its words). */
export type Place = { readonly where: "sheet"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each key of the dialog (main.js' key), and where a finger finds it (scripts/confirm-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["enter", { where: "sheet", id: "confirm-yes" }],
  ["escape", { where: "sheet", id: "confirm-no" }],
]);

/** The question as a sheet at the foot: its title, what it does, cancel and the yes. */
export function phoneConfirm(v: ConfirmView, q: Question): Element {
  const t = theme();
  const d = density();

  const sheet = footSheet(t, d, "confirm-sheet", [
    div().text_size(d.title).text_color(t.foreground).child(q.title),
    ...(q.detail === "" ? [] : [div().max_h(240).overflow_y_scroll().text_size(d.text).text_color(t.muted).child(q.detail)]),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "confirm-no", label: "cancel", grow: 1, go: () => v.no() }))
      .child(barButton(t, d, { id: "confirm-yes", label: "confirm", danger: true, grow: 1, go: () => v.yes() })),
  ], () => v.no());

  return div().id("confirm-phone").relative().size_full().track_focus(v.handle)
    .on_key_down((e, cx) => v.key(e, cx))
    .child(sheet);
}

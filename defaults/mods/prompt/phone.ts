// The text prompt on a phone (docs/touch-mods.md): the same field and answer
// (main.js' props: its title, the value, the hint, the command it names) as a
// sheet at the foot over the veil: the title, the field, the hint, cancel and
// save (the main act, solid). A tap on the veil cancels; the keyboard's
// return saves, as enter on the desktop. Every key's place: PLACES below.
// The desktop never comes here: main.js draws this only when phone().

import type { Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex } from "gpui-base";
import type { InputState } from "gpui-base";
import { theme } from "herdr";
import { barButton, density, field, footSheet } from "@fireflies/look";

/** What the phone needs of the prompt (main.js' Prompt). */
export interface PromptView {
  readonly handle: FocusHandle;
  readonly input: InputState;
  submit(): void;
  cancel(): void;
  key(e: KeyEvent, cx: Context): void;
}

/** What the prompt says around its field. */
export interface Asked {
  readonly title: string;
  readonly hint: string;
}

/** Where a key's act is on a phone: a drawn control (its id), or a finger's own way (its words). */
export type Place = { readonly where: "sheet"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each key of the prompt (main.js' key and its field's submit), and where a finger finds it (scripts/prompt-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["enter", { where: "sheet", id: "prompt-save" }],
  ["escape", { where: "sheet", id: "prompt-cancel" }],
]);

/** The prompt as a sheet at the foot: the title, the field, the hint, cancel and save. */
export function phonePrompt(v: PromptView, a: Asked): Element {
  const t = theme();
  const d = density();

  const sheet = footSheet(t, d, "prompt-sheet", [
    div().text_size(d.title).text_color(t.foreground).child(a.title),
    field(t, d, "prompt-field", Input.new(v.input).w_full().text_size(d.text).text_color(t.foreground)),
    ...(a.hint === "" ? [] : [div().text_size(d.small).text_color(t.dim).child(a.hint)]),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "prompt-cancel", label: "cancel", grow: 1, go: () => v.cancel() }))
      .child(barButton(t, d, { id: "prompt-save", label: "save", solid: true, grow: 1, go: () => v.submit() })),
  ], () => v.cancel());

  return div().id("prompt-phone").relative().size_full().track_focus(v.handle)
    .on_key_down((e, cx) => v.key(e, cx))
    .child(sheet);
}

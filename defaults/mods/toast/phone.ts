// A notification on a phone (docs/touch-mods.md): the same toast (main.js'
// props: its title, body, level or icon, action, the login line) drawn as a
// line across the box the app gives it, rows' sizes (56 tall, text 14) in the
// look's menu frame; the app places it above the sheet's bar. A tap runs its
// action and dismisses it, as a click on the desktop; a machine's login line
// shows its whole command (the desktop's hover tooltip) and copy as a button.
// The desktop never comes here: main.js draws this only when phone().

import type { Color, Context, Element } from "gpui-kit";
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { barButton, density, dot, menuBox } from "@fireflies/look";

/** What the phone needs of the toast (main.js' Toast). */
export interface ToastView {
  /** Runs its action (if any) and dismisses it. */
  act(): void;
  /** Copies the login command. */
  copy(command: string, cx: Context): void;
}

/** What the toast shows. */
export interface Note {
  readonly title: string;
  /** Its body; null for none (or a login line instead). */
  readonly body: string | null;
  /** The level's tone (main.js' DOT), drawn as the dot when there's no icon. */
  readonly tone: Color;
  readonly icon: string | null;
  /** A machine's login: the command to run, null for any other toast. */
  readonly login: string | null;
  readonly copied: boolean;
  /** The window sizes it to its text (props.fitHeight): every line whole. */
  readonly fit: boolean;
}

/** Where an act the desktop reaches by pointer is on a phone: a drawn control (its id). */
export type Place = { readonly where: "sheet"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** The toast's acts (it has no keys), and where a finger finds them (scripts/toast-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["click: run its action", { where: "sheet", id: "toast-phone" }],
  ["click: copy the login", { where: "sheet", id: "toast-login-copy" }],
  ["hover: the login's command", { where: "sheet", id: "toast-login-command" }],
]);

/** A line of text: whole when the toast fits its text, else its first line, cut. */
const line = (fit: boolean, text: string): Element => (fit ? div().child(text) : div().truncate().child(Arr.headNonEmpty(Str.split("\n")(text))));

/** The toast as a line: its mark, its title over its body (or the login's command and copy). */
export function phoneToast(v: ToastView, n: Note): Element {
  const t = theme();
  const d = density();
  const login = n.login;

  const words = v_flex().flex_1().min_w(0).gap(2)
    .child(line(n.fit, n.title).text_size(d.text).text_color(t.foreground))
    .when(n.body !== null && n.body !== "", (el) => el.child(line(n.fit, n.body ?? "").text_size(d.small).text_color(t.muted)))
    .when(login !== null, (el) => el.child(div().id("toast-login-command").text_size(d.small).text_color(t.muted).child(login ?? "")));

  const box = h_flex().id("toast-phone").min_h(d.row).px(d.gutter).py(8).gap(12).items_center().cursor_pointer()
    .when(n.fit, (el) => el.w_full().flex_none())
    .when(!n.fit, (el) => el.size_full())
    .on_click(() => v.act())
    .child(n.icon === null ? dot(n.tone, 8) : image(n.icon).size(20).flex_none())
    .child(words)
    .when(login !== null, (el) => el.child(barButton(t, d, { id: "toast-login-copy", label: n.copied ? "copied" : "copy", go: (cx) => v.copy(login ?? "", cx) })));

  return menuBox(t, box);
}

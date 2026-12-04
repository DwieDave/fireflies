// The context menu on a phone (docs/touch-mods.md): the same entries
// (main.js' items: the pane's, the tab's, the space's, the window's) drawn as
// a hold's menu at the foot of the screen, across it, over the veil; its first
// line names what it is for. No keys shown; a tap on an entry runs it, a tap
// on the veil closes the menu. Every key's place: PLACES below.
// The desktop never comes here: main.js draws this only when phone().

import type { Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import { div } from "gpui-kit";
import { closeOverlay, props, spaces, terminals, theme } from "herdr";
import { Array as Arr, Option, Schema, String as Str } from "effect";
import { density, heldMenu } from "@fireflies/look";
import type { HeldItem } from "@fireflies/look";
import type { Box } from "@fireflies/menu-place";

/** An entry of main.js' items: its words, the command it runs, the command's arguments. */
export type Item = readonly [label: string, command: string, args: ItemArgs];

/** What the phone reads of an entry's arguments: a worktree entry's `action` (new, open, remove). */
export interface ItemArgs {
  readonly action?: string;
}

/** The window's own entries on a phone: only what works there. A new terminal starts a shell on the
 *  machine (`terminal.open`; the app opens it). The desktop's others go: New space (the phone shows
 *  the machine's spaces and makes none), Keybinds (keys are the desktop's; a phone has none to list)
 *  and the themes (the phone draws Nocturne's look, moonfly, and doesn't follow the app's theme). */
export const PHONE_GLOBAL: readonly Item[] = [["New terminal", "terminal.open", {}]];

/** What the phone needs of the menu (main.js' Menu). */
export interface MenuView {
  readonly handle: FocusHandle;
  choose(i: number, cx: Context): void;
  key(e: KeyEvent, cx: Context, list: readonly Item[]): void;
}

/** Where a key's act is on a phone: a drawn control (its id), or a finger's own way (its words). */
export type Place = { readonly where: "sheet"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each key of the menu (main.js' key), and where a finger finds it (scripts/menu-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["up", { where: "finger", how: "every entry shows: a tap picks one" }],
  ["down", { where: "finger", how: "every entry shows: a tap picks one" }],
  ["enter", { where: "finger", how: "a tap on the entry" }],
  ["escape", { where: "sheet", id: "menu-held-veil" }],
]);

/** The room the menu stands in until the view says its own size (a phone's). */
const PHONE_ROOM: Box = { width: 393, height: 852 };

const rooms = new WeakMap<MenuView, Box>();

/** What the menu reads of its props: what it is for, and its overlay. */
const MenuProps = Schema.Struct({
  tab: Schema.optionalKey(Schema.String),
  target: Schema.optionalKey(Schema.Struct({ id: Schema.optionalKey(Schema.String), terminal: Schema.optionalKey(Schema.String) })),
  overlay: Schema.optionalKey(Schema.String),
});

type ShownProps = typeof MenuProps.Type;

const decodeProps = Schema.decodeUnknownOption(MenuProps);

/** The props the menu opened with (none it can read: the window's menu). */
const shownProps = (): ShownProps => Option.getOrElse(decodeProps(props()), () => ({}));

/** A terminal as the menu's title reads it. */
const Terminal = Schema.Struct({ address: Schema.String, name: Schema.optionalKey(Schema.String) });

const readTerminal = Schema.decodeUnknownOption(Terminal);

/** What the menu is for, in its first line: the pane's terminal, the tab, the space, the window. */
export function titleOf(shown: ShownProps): string {
  const target = shown.target ?? {};

  if (shown.tab === "pane") {
    const found = Arr.findFirst(Arr.getSomes(Arr.map(terminals(), (x) => readTerminal(x))), (x) => x.address === target.terminal);
    const name = Option.getOrElse(Option.map(found, (x) => x.name ?? ""), () => "");

    return name === "" ? "pane" : `pane · ${name}`;
  }

  if (shown.tab === "tab") {
    const tabs = Arr.flatMap(spaces(), (s) => s.tabs);

    return Option.getOrElse(Option.map(Arr.findFirst(tabs, (c) => c.id === target.id), (c) => `tab · ${c.name}`), () => "tab");
  }

  if (shown.tab === "space") return Option.getOrElse(Option.map(Arr.findFirst(spaces(), (s) => s.id === target.id), (s) => `space · ${s.name}`), () => "space");

  return "Fireflies";
}

/** An entry's glyph: + for what's new (a new terminal too), ✕ for what closes or removes. */
const markOf = (command: string, args: ItemArgs): string | null => {
  if (Str.endsWith(".new")(command) || command === "terminal.open") return "+";

  return Str.endsWith(".close")(command) || (command === "worktree" && args["action"] === "remove") ? "✕" : null;
};

/** An entry that ends something: its words in the blocked tone. */
const dangerOf = (command: string, args: ItemArgs): boolean => markOf(command, args) === "✕";

/** The menu as a hold's menu: the same entries, no keys; a tap on the veil closes it. */
export function phoneMenu(v: MenuView, list: readonly Item[]): Element {
  const t = theme();
  const d = density();
  const room = rooms.get(v) ?? PHONE_ROOM;
  const shown = shownProps();

  const close = () => {
    if (shown.overlay !== undefined) closeOverlay(shown.overlay);
  };

  const items = Arr.map(list, ([label, command, args], i): HeldItem => ({
    id: `menu-held-${i}`, label, mark: markOf(command, args), danger: dangerOf(command, args), go: (cx) => v.choose(i, cx),
  }));

  // The rows choose (which closes the menu, or keeps it while the folder picker is up): the menu's own close is
  // the veil's, a press outside the box (the box keeps its presses from it).
  const menu = heldMenu(t, d, { id: "menu-held", title: titleOf(shown), items, close: () => {} }, room)
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      close();
    });

  return div().id("menu-phone").relative().size_full().track_focus(v.handle)
    .on_key_down((e, cx) => v.key(e, cx, list))
    .on_size_change((size, cx) => {
      if (Math.abs(size.width - room.width) <= 1 && Math.abs(size.height - room.height) <= 1) return;

      rooms.set(v, { width: size.width, height: size.height });
      cx.notify();
    })
    .child(menu);
}

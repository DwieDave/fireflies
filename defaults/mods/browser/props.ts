// What every part of the web pane reads: its props (a page, a tab's menu, an
// inspector), the copy that last had the keyboard, the bar's icons and key
// context, whether native views exist here, a bar button's shape.

import { Schema, String as Str } from "effect";
import type { Context, KeyEvent } from "gpui-kit";
import type { Scroll } from "./scroll.ts";
import type { Props } from "gpui-shell";
import * as herdr from "herdr";
import { props, closeOverlay } from "herdr";
import { sharedKey } from "@fireflies/kit";

export const ICONS = "mods/browser/icons";

// A web pane's mark (nocturne/header.ts markPath): a tab's while its favicon is unknown.
export const WEB_MARK = "mods/workspace-chrome/monitor.svg";

/** A key's name: the typed character for printable keys ("H", "?", "+"), else GPUI's key. */
export const keyOf = (e: KeyEvent): string => {
  const typed = e.key_char;

  return typeof typed === "string" && typed.length === 1 && Str.trim(typed) !== "" ? typed : e.key;
};

// The copy that last had the keyboard or a click: it takes broadcast commands
// while no web pane is focused.
export const ACTIVE = sharedKey("browser.active", Schema.NullOr(Schema.String));

// Tab and shift-tab, bound in the browser's own key context (see the top).
export const CONTEXT = "NocturneBrowser", TAB = "nocturne_browser::tab", TAB_BACK = "nocturne_browser::tab_back";

/** The key event a bound tab stands for. */
export const tabEvent = (shift: boolean): KeyEvent => ({ key: "tab", keystroke: shift ? "shift-tab" : "tab", modifiers: { shift, control: false, alt: false, platform: false, function: false } });

/** Left out, or null. */
const maybe = <A, I>(s: Schema.Codec<A, I>) => Schema.optionalKey(Schema.NullOr(s));

/** A tab's menu, as the popup copy is opened with it (props { tabMenu }). */
export const TabMenuSchema = Schema.Struct({
  tab: Schema.String, title: Schema.String, pinned: Schema.Boolean, canPin: Schema.Boolean, index: Schema.Finite, count: Schema.Finite,
  slot: maybe(Schema.String),
});

export const isTabMenu = Schema.is(TabMenuSchema);

export type TabMenu = typeof TabMenuSchema.Type;

/** A slot or an inspected view's key: as written, a number from an older copy, or none. */
const Named = Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite, Schema.Null]));

/** What it is opened with (see the top): other props are no props. */
export const BrowserPropsSchema = Schema.Struct({
  url: maybe(Schema.String),
  slot: Named,
  inspect: Named,
  engine: maybe(Schema.Literals(["webkit", "chromium"])),
  tabMenu: Schema.optionalKey(TabMenuSchema),
  overlay: Schema.optionalKey(Schema.String),
});

export const isBrowserProps = Schema.is(BrowserPropsSchema);

export type BrowserProps = typeof BrowserPropsSchema.Type;

/** This copy's props (the app's, else what init was given). */
export const browserProps = (given?: Props): BrowserProps => {
  const p = props() ?? given;

  return isBrowserProps(p) ? p : {};
};

/** Closes the popup this copy is (a tab's menu). */
export const closeOwn = () => {
  const id = browserProps().overlay;

  if (id !== undefined) closeOverlay(id);
};

// ---- the web view's events (nextNativeViewEvent) and answers (nativeViewCall)

// Not on stock Herdr: the module has no nativeView there.
export const available = () => typeof herdr.nativeView !== "undefined";

/** What a call to a web view is given: a page to go to, whether it shows, or nothing. */
export type CallArgs = { readonly url: string } | { readonly visible: boolean } | Scroll | Readonly<Record<never, never>>;

/** A bar button tab and enter reach: its id, whether it can be pressed, what it does. */
export interface Control {
  readonly id: string;
  readonly enabled: boolean;
  readonly action: (cx: Context) => void;
}

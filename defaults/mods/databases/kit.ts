// The Databases window's look, as the shown layout asks (@fireflies/look,
// docs/plain-look.md). In nocturne what it always drew: lazygit's panels with
// their titles cut into the 1-bit frame and the selected row's band
// (git/draw.ts), the dither fill, chips and empty states with the moon; in a
// plain layout (main) cards on the canvas, the theme's selected fill, rounded
// chips, no checker and no art. The kinds' badges and the SQL editor's colours
// (editor/kinds.ts' syntaxColors).

import { div, svg } from "gpui-kit";
import type { Color, Context, Element, MouseButtonEvent, Size } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import type { Kind } from "./kinds.ts";
import { KIND_MARK } from "./kinds.ts";
import { edge as edgeTone } from "@fireflies/tones";
import { CARD_HEAD, GUTTER, TITLE_BAR, boxed, dithered, dot, fill, icon, lit, panel as card, pick as byLook, segmented, titleShown, veil } from "@fireflies/look";
import type { default as DbView } from "./main.ts";

export const stop = (_e: MouseButtonEvent, cx: Context): void => cx.stop_propagation();

/** Whether this copy is a window (else a pane). */
export const isWindow = (v: DbView): boolean => v.overlay !== null && Str.isNonEmpty(v.overlay);

/** The top bar's height (layout px, chrome.ts header): nocturne's 34 everywhere; a plain layout's
 *  title bar in a window, none in a pane (main's pane header names it). */
export const topBar = (v: DbView): number => (dithered() ? 34 : titleShown(!isWindow(v)) ? TITLE_BAR : 0);

/** Where a wide body's panels start under the top bar (chrome.ts body): nocturne's 12 (room for the
 *  frames' titles), a plain layout's gutter. */
export const bodyTop = (): number => byLook(12, GUTTER);

/** From a panel's outer top to its body (kit.ts panel): nocturne's top padding under the cut-in title,
 *  a plain card's border and header. */
export const panelTop = (): number => byLook(7, 1 + CARD_HEAD);

/** From a panel's outer left to its rows: its border, and a plain card's inner padding. */
export const panelInset = (): number => byLook(1, 1 + 4);

/** The app's zoom: lengths a script writes are drawn this much bigger. */
export function zoom(): number {
  const z = settings().zoom;

  return z > 0 ? z : 1;
}

/** A drawn length (a measured size, a pointer move) in the px scripts write. */
export const unzoom = (v: number): number => v / zoom();

export const unzoomSize = (size: Size): Size => ({ width: unzoom(size.width), height: unzoom(size.height) });

/** A layer filling its parent: a 50% checker in nocturne (Retina on macOS), the color flat at half strength in a plain layout. */
export const dither = (color: Color, cell = 1): Element => fill(color, cell);

/** The dim under a popup inside the window (git's and github's: every in-window popup matches):
 *  nocturne's dithered black, upstream's flat one in a plain layout. */
export const popupScrim = (id: string): Element => veil(id);

/** A frame's top or bottom edge with labels cut into it (git's edgeRow): the line stops at a label. */
function edgeRow(id: string, edge: Color, where: "top" | "bottom", left: Element | null, right: Element | null): Element {
  const line = () => div().h(1).bg(edge);
  const label = (el: Element) => h_flex().flex_none().min_w(0).px(4).gap(5).items_center().overflow_hidden().child(el);
  const row = h_flex().id(id).absolute().left(0).right(0).h(13).items_center().text_size(11);
  const placed = (where === "top" ? row.top(-6) : row.bottom(-6)).child(line().w(left !== null ? 8 : 0).flex_none());
  const lead = left !== null ? placed.child(label(left).flex_shrink(1)) : placed;
  const mid = lead.child(line().flex_1().min_w(8));

  // The right label (a count, a caption) gives way before the title's tabs.
  return right !== null ? mid.child(label(right).flex_shrink(4)).child(line().w(8).flex_none()) : mid;
}

/** A panel's extras: `right` cut into its top edge, `foot` into its bottom, a press on its title. */
export interface PanelOptions {
  readonly right?: Element | null;
  readonly foot?: string | null;
  readonly onPress?: ((cx: Context) => void) | null;
}

/** A lazygit panel: a 1-bit frame with `title` cut into its top edge, accent when it has the keyboard;
 *  in a plain layout a card (look's panel()), `title` in its header. */
export function panel(t: Theme, id: string, title: readonly Element[], active: boolean, body: Element, options: PanelOptions = {}): Element {
  const { right = null, foot = null, onPress = null } = options;

  if (!dithered()) {
    return card(t, id, title, active, body, { right, foot: foot !== null && Str.isNonEmpty(foot) ? foot : null })
      .on_mouse_down("left", (_e, cx) => {
        onPress?.(cx);
      });
  }

  const edge = active ? t.accent : edgeTone(t);
  const titled = h_flex().min_w(0).gap(5).items_center().overflow_hidden().children(Arr.map(title, (el) => el.min_w(0).truncate()));

  return div().id(id).relative().flex().flex_col().min_h(0).min_w(0).border_l(1).border_r(1).border_color(edge)
    .on_mouse_down("left", (_e, cx) => {
      onPress?.(cx);
    })
    .child(div().relative().flex_1().min_h(0).pt(7).pb(2).overflow_hidden().child(body))
    .child(edgeRow(`${id}-top`, edge, "top", titled, right))
    .child(edgeRow(`${id}-bottom`, edge, "bottom", null, foot !== null && Str.isNonEmpty(foot) ? div().text_color(active ? t.accent : t.dim).child(foot) : null));
}

/** What else a title's tabs do: a press (that may become a drag), a double click, a right click,
 *  each tab dressed further (a drop target), its hover. */
export interface TabMore {
  readonly press?: (key: string, e: MouseButtonEvent, cx: Context) => void;
  readonly open?: (key: string, cx: Context) => void;
  readonly menu?: (key: string, cx: Context, e?: MouseButtonEvent) => void;
  readonly dress?: (key: string, el: Element) => Element;
  readonly tip?: (key: string) => string | null;
  /** The panel's name: a plain layout's card shows it before its tabs (a segmented control). */
  readonly name?: string;
}

/** A panel title's parts: "[1] Name · Other · Other", the shown one bright, each a click target. */
export function titleTabs(t: Theme, id: string, num: string | null, tabs: readonly (readonly [key: string, label: string])[], shown: string, active: boolean, pick: (key: string, cx: Context) => void, more: TabMore = {}): Element[] {
  const parts: Element[] = [];

  if (num !== null) parts.push(div().flex_none().text_color(active ? t.accent : t.dim).child(`[${num}]`));

  // A plain layout's card: one tab is the panel's name; several are its name and a segmented
  // control, unless the tabs do more than switch (the main panel's: dragged, renamed, closed).
  const plainTabs = !dithered() && more.press === undefined && more.open === undefined && more.menu === undefined && more.dress === undefined;

  if (plainTabs && tabs.length === 1) return [...parts, div().flex_none().text_color(active ? t.foreground : t.muted).child(tabs[0]?.[1] ?? "")];

  if (plainTabs) {
    const go = (key: string) => (cx: Context) => pick(key, cx);

    return [
      ...parts,
      ...(more.name !== undefined ? [div().flex_none().text_color(active ? t.foreground : t.muted).child(more.name)] : []),
      segmented(t, Arr.map(tabs, ([key, label]) => ({ id: `${id}-tab-${key}`, label, on: key === shown, go: go(key) }))),
    ];
  }

  Arr.forEach(tabs, ([key, label], i) => {
    if (i > 0) parts.push(div().flex_none().text_color(t.dim).child("·"));

    const tip = more.tip?.(key) ?? null;

    const tab = div().id(`${id}-tab-${key}`).relative().flex_none().cursor_pointer()
      .text_color(key === shown ? (active ? t.foreground : t.muted) : t.dim).hover((s) => s.text_color(t.foreground))
      .when(tip !== null, (el) => el.tooltip(tip ?? ""))
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();

        if (e.click_count >= 2 && more.open !== undefined) more.open(key, cx);
        else {
          pick(key, cx);
          more.press?.(key, e, cx);
        }

        cx.notify();
      })
      .when(Boolean(more.menu), (el) => el.on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        more.menu?.(key, cx, e);
        cx.notify();
      }))
      .child(label);

    parts.push(more.dress !== undefined ? more.dress(key, tab) : tab);
  });

  return parts;
}

/** A selected row's band: dither with an accent edge (dimmer when its panel hasn't the keyboard). */
function band(t: Theme, active: boolean): Element[] {
  return [dither(active ? edgeTone(t) : `${edgeTone(t)}88`, 1), div().absolute().left(0).top(0).bottom(0).w(2).bg(active ? t.accent : t.muted)];
}

/** `el` (a relative row) as the chosen one: nocturne's band, or the theme's selected fill (look's lit()). */
export const litRow = (t: Theme, el: Element, active: boolean): Element => (dithered() ? el.children(band(t, active)) : lit(t, el, active));

/** A small text button; `on` gives it the dithered pressed look (nocturne), the raised one (plain:
 *  rounded, the theme's hover under the pointer). */
export function chip(t: Theme, id: string, label: string | Element, on: boolean, action: (cx: Context) => void, color?: Color | null): Element {
  const art = dithered();

  const base = h_flex().id(id).relative().h(byLook(20, 22)).px(7).flex_none().items_center().text_size(byLook(11, 12)).cursor_pointer()
    .text_color(on ? t.foreground : color ?? t.muted);

  const hovered = art ? base.hover((s) => s.text_color(t.foreground)) : base.rounded(6).hover((s) => s.text_color(t.foreground).bg(t.hover));

  return hovered
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      action(cx);
      cx.notify();
    })
    .when(on, (el) => (art ? el.child(dither(edgeTone(t), 1)).child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)) : el.bg(t.selected)))
    .child(div().relative().child(label));
}

/** This mod's own line icons (Lucide, as look's set; ISC): what that set lacks. */
export const OWN_PLAIN = "mods/databases/plain";

/** A toggle's mark: nocturne's ▣ □, a plain layout's checkbox line icon. */
export const tick = (on: boolean): Element | string => (dithered() ? (on ? "▣" : "□") : svg(`${OWN_PLAIN}/${on ? "square-check" : "square"}.svg`).size(14).flex_none());

/** A dialog's box over the body (the review, the forward's ask) framed in `color`: nocturne's square
 *  frame on the background, a plain layout's rounded popover. */
export function dialogBox(t: Theme, el: Element, color: Color): Element {
  return dithered() ? el.bg(t.background).border(1).border_color(color) : el.bg(t.popover).border(1).border_color(color).rounded(8);
}

/** A field's box (an input's): a 1 px line in `color`, square in nocturne, rounded in a plain layout. */
export function fieldBox(el: Element, color: Color): Element {
  const box = el.border(1).border_color(color);

  return dithered() ? box : box.rounded(6);
}

/** A kind's badge: its two letters in a 1 px box, in its colour (rounded in a plain layout). */
export function kindBadge(t: Theme, kind: Kind): Element {
  const color = { postgres: t.ansi4, mysql: t.ansi3, sqlite: t.ansi6, libsql: t.ansi10 }[kind];

  return boxed(t, div().flex_none().w(20).h(13), color).text_color(color).text_size(9).flex().items_center().justify_center().child(KIND_MARK[kind]);
}

/** A tone's colour. */
export const toneColor = (t: Theme, tone: "working" | "done" | "failed"): Color => ({ failed: t.blocked, done: t.done, working: t.working })[tone];

/** The nocturne pip (a dithered diamond) in a colour, a round dot in a plain layout; `breathe` while something runs. */
export function pip(color: Color, size = 6, breathe = false): Element {
  const el = dot(color, size);

  return breathe ? el.loop("opacity", { from: 0.25, to: 1, period: 1200 }) : el;
}

/** The lock mark (read only): nocturne's art or the line icon. */
export const lock = (color: Color, size = 9): Element => svg(icon("lock", "lock")).size(byLook(size, size + 3)).flex_none().text_color(color);

/** A quiet middle-of-the-panel note, with the moon (its phase, 0..8) unless small; a plain layout has no moon. */
export function empty(t: Theme, title: string, note: string | null | undefined, moon: number | null = 8): Element {
  const art = moon === null ? null : icon(`moon-${moon}`, null);

  return v_flex().size_full().items_center().justify_center().gap(art === null ? 4 : 10).px(16).text_size(byLook(11, 12.5))
    .when(art !== null, (el) => el.child(svg(art ?? "").w(40).h(40).text_color(t.muted).opacity(0.6)
      .loop("opacity", { from: 0.35, to: 0.7, period: 5200 })))
    .child(div().text_center().text_color(t.muted).child(title))
    .when(Boolean(note), (el) => el.child(div().text_center().max_w(460).text_color(t.dim).child(note ?? "")));
}

/** A thin rule with a label (a group in a list: "found in ~/code/x"). */
export function groupRule(t: Theme, id: string, label: string): Element {
  const row = h_flex().id(id).h(20).px(10).pt(4).gap(8).items_center().text_size(byLook(10, 11.5)).text_color(t.muted)
    .child(div().flex_none().child(label));

  return dithered() ? row.child(div().relative().flex_1().h(1).child(dither(edgeTone(t), 1))) : row.child(div().flex_1().h(1).bg(t.border));
}

/** The SQL editor's colours by tree-sitter capture name (editor/kinds.ts' syntaxColors). */
export function syntaxColors(t: Theme) {
  return {
    keyword: t.ansi5, "keyword.operator": t.ansi5, conditional: t.ansi5, storageclass: t.ansi5,
    function: t.ansi12, "function.call": t.ansi12, type: t.ansi10, "type.builtin": t.ansi10, "type.qualifier": t.ansi5,
    string: t.ansi11, number: t.ansi3, float: t.ansi3, boolean: t.ansi3, comment: t.muted,
    field: t.ansi6, variable: t.foreground, parameter: t.ansi13, operator: t.ansi9, punctuation: t.muted,
  };
}

/** The editor's selection colour: moonfly blue, see-through (editor/kinds.ts). */
export const selectionColor = (t: Theme): string => `${Str.slice(0, 7)(t.ansi4)}66`;

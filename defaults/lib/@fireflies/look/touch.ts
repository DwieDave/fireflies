// The parts of a mod drawn for a finger (docs/touch-mods.md), in the shown
// look (nocturne's square, dithered one or the plain one) at a density
// (density.ts): each draws at the desktop's sizes or the phone's. A phone
// layout is a sheet: its head, its tabs as chips, groups of rows, a hint, the
// action bar at the foot; a hold on a row opens its menu at the thumb.
//
//   sheetHead(t, d, head)         the title, its second line, ‹ back and ⋯ more (44 px targets)
//   chipRow(t, d, id, tabs)       the tabs as chips, sideways scrolling
//   groupHead(t, d, label, act)   a group's caps name and its one action ("stage all")
//   touchRow(t, d, row)           a row: a mark, a title and its second line, a value at the end
//   slideUnder(t, d, slide, …)    what a swiped row uncovers (stage ✓, discard)
//   actionBar(t, d, id, rows)     the bar at the foot, clear of the home indicator
//   barButton(t, d, button)       its buttons: outlined, solid (the main act), danger
//   field(t, d, id, input)        a text field in the bar
//   hintLine(t, d, text)          the dim line that says what a finger can do
//   heldMenu(t, d, menu, room)    a hold's menu: at the foot, across the view, over a veil
//   footSheet(t, d, id, kids, close)  a question or a form at the foot, over a veil
//   pressable(el, presses, id, on)  a row's press: tap, hold, swipe (menu-place's Presses)
//   pressRoot(el, presses)        the view's moves and release, which end a press

import { div, svg } from "gpui-kit";
import type { Color, Context, Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr } from "effect";
import type { Theme } from "herdr";
import { dithered } from "@fireflies/layout-look";
import { edge, over, tone } from "@fireflies/tones";
import { HOLD_MS, placeHeld } from "@fireflies/menu-place";
import type { Box, PressHandlers, Presses } from "@fireflies/menu-place";
import { fill, lit, veil } from "./paint.ts";
import { glyph, heading, menuBox } from "./chrome.ts";
import { icon } from "./icons.ts";
import type { PlainIcon } from "./icons.ts";
import type { Tab } from "./cards.ts";
import type { Density } from "./density.ts";

/** What a control does when pressed. */
export type Go = (cx: Context) => void;

/** `el` pressed runs `go` (and redraws), the press kept from what's under it. */
const pressed = (el: Element, go: Go): Element => el.cursor_pointer().on_click((_e, cx) => {
  cx.stop_propagation();
  go(cx);
  cx.notify();
});

/** A square control as big as a finger needs (`d.hit`), its mark centered. */
function hitBox(t: Theme, d: Density, id: string, mark: Element | string, go: Go): Element {
  return pressed(div().id(id).size(d.hit).flex_none().flex().items_center().justify_center().text_size(d.touch ? 18 : 13).text_color(t.muted).child(mark), go);
}

/** A sheet's head. */
export interface SheetHead {
  readonly id: string;
  readonly title: string;
  /** Its second line (the machine, the folder, ahead and behind). */
  readonly sub?: Element | string | null;
  /** Its mark: nocturne's art and the plain line icon (icons.ts). */
  readonly art?: string | null;
  readonly plain?: PlainIcon | null;
  /** ‹: back one level inside the mod (a drill-in, a diff). */
  readonly back?: Go | null;
  /** ⋯: the actions that belong to no row. */
  readonly more?: Go | null;
}

/** A sheet's head: ‹, the mark, the title over its second line, ⋯. */
export function sheetHead(t: Theme, d: Density, h: SheetHead): Element {
  const back = h.back ?? null;
  const more = h.more ?? null;
  const mark = h.art === undefined || h.art === null ? null : icon(h.art, h.plain ?? null);
  const sub = h.sub ?? null;

  return h_flex().id(h.id).flex_none().min_h(d.head).items_center().gap(10).py(d.touch ? 4 : 2)
    .pl(back === null ? d.gutter : 4).pr(more === null ? d.gutter : 4)
    .when(back !== null, (el) => (back === null ? el : el.child(hitBox(t, d, `${h.id}-back`, glyph("‹", "arrow-left", 16), back))))
    .when(mark !== null, (el) => (mark === null ? el : el.child(svg(mark).size(d.touch ? 20 : 15).flex_none().text_color(t.foreground))))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().truncate().text_size(d.title).text_color(t.foreground).child(h.title))
      .when(sub !== null, (el) => (sub === null ? el : el.child(div().truncate().text_size(d.small).text_color(t.muted).child(sub)))))
    .when(more !== null, (el) => (more === null ? el : el.child(hitBox(t, d, `${h.id}-more`, glyph("⋯", "ellipsis", 16), more))));
}

/** A tab as a chip: its look's frame, the shown one lit (nocturne: an accent edge on a dithered band). */
function chip(t: Theme, d: Density, x: Tab): Element {
  const box = div().relative().h(d.chip).px(12).flex().items_center().whitespace_nowrap().text_size(d.small).border(1)
    .text_color(x.on ? t.foreground : t.muted);

  if (!dithered()) return box.rounded(6).border_color(x.on ? t.accent : t.border).when(x.on, (el) => el.bg(t.selected)).child(x.label);

  const litBox = x.on ? box.border_color(t.accent).child(fill(over(`${t.accent}33`, t.background), 1)) : box.border_color(edge(t));

  return litBox.child(div().relative().child(x.label));
}

/** The tabs as chips in a row that scrolls sideways; each chip's target is `d.hit` tall. */
export function chipRow(t: Theme, d: Density, id: string, tabs: readonly Tab[]): Element {
  return h_flex().id(id).flex_none().gap(8).px(d.gutter).pb(d.touch ? 4 : 2).overflow_x_scroll()
    .children(Arr.map(tabs, (x) => {
      const target = div().id(x.id).h(d.hit).flex_none().flex().items_center().child(chip(t, d, x));
      const go = x.go ?? null;

      return go === null ? target : pressed(target, go);
    }));
}

/** A group's one action, on its head's right ("stage all"). */
export interface GroupAct {
  readonly id: string;
  readonly label: string;
  readonly go: Go;
}

/** A group's head: its name in the look's caps (or plain words) and its action, as tall as a finger needs. */
export function groupHead(t: Theme, d: Density, label: string, act: GroupAct | null = null): Element {
  const head = h_flex().flex_none().justify_between().items_center().min_h(d.touch ? d.hit : 22).pt(d.touch ? 8 : 4).pl(d.gutter).pr(act === null ? d.gutter : d.gutter - 8)
    .child(heading(t, label));

  if (act === null) return head;

  return head.child(pressed(div().id(act.id).h(d.hit).px(8).flex().items_center().text_size(d.small).text_color(t.accent).child(act.label), act.go));
}

/** One row of a list. */
export interface RowSpec {
  readonly id: string;
  /** A short mark before the title (git's M, A, D), in `markColor`. */
  readonly mark?: string | null;
  readonly markColor?: Color | null;
  readonly title: string | Element;
  readonly titleColor?: Color | null;
  /** The title wraps onto more lines instead of ending in an ellipsis (a question a person reads). */
  readonly wrap?: boolean;
  /** Its second line (the folder, the hash and age), dim. */
  readonly sub?: string | null;
  /** A value at the end (+214, bin), in `trailColor`. */
  readonly trail?: string | Element | null;
  readonly trailColor?: Color | null;
  /** The chosen row: the look's lit band. */
  readonly lit?: boolean;
  /** More room on its left (a tree's depth), px. */
  readonly indent?: number;
  /** How far a swipe has slid it, and what that uncovers (slideUnder). */
  readonly slide?: number;
  readonly under?: Element | null;
}

/** A row: `d.row` tall, its parts in a line, a hairline under it. */
export function touchRow(t: Theme, d: Density, r: RowSpec): Element {
  const mark = r.mark ?? null;
  const sub = r.sub ?? null;
  const trail = r.trail ?? null;
  const slide = r.slide ?? 0;
  const under = r.under ?? null;

  const line = h_flex().relative().w_full().min_h(d.row).items_center().gap(12).pl(d.gutter + (r.indent ?? 0)).pr(d.gutter).bg(t.background)
    .when(slide !== 0, (el) => el.left(slide))
    .when(mark !== null, (el) => el.child(div().w(18).flex_none().flex().justify_center().text_size(d.text).text_color(r.markColor ?? t.muted).child(mark ?? "")))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child((r.wrap === true ? div().whitespace_normal() : div().truncate()).text_size(d.text).text_color(r.titleColor ?? t.foreground).child(r.title))
      .when(sub !== null, (el) => el.child(div().truncate().text_size(d.small - 1).text_color(t.dim).child(sub ?? ""))))
    .when(trail !== null, (el) => el.child(div().flex_none().text_size(d.small).text_color(r.trailColor ?? t.muted).child(trail ?? "")));

  const shown = r.lit === true ? lit(t, line, true) : line;
  const row = div().id(r.id).relative().w_full().flex_none().min_h(d.row).overflow_hidden().border_b(1).border_color(dithered() ? tone(t, 0.4) : t.border);

  return (under === null || slide === 0 ? row : row.child(under)).child(shown);
}

/** A swipe's act: its word and its color (git: stage in the done tone, discard in the blocked one). */
export interface SlideAct {
  readonly label: string;
  readonly color: Color;
}

/** What a row slid `slide` px uncovers: right's act on its left (a slide right), left's on its right;
 *  dimmer until the slide is far enough that letting go acts (`ready`). */
export function slideUnder(t: Theme, d: Density, slide: number, right: SlideAct | null, left: SlideAct | null, ready: boolean): Element | null {
  const act = slide > 0 ? right : left;

  if (act === null || slide === 0) return null;

  const band = h_flex().absolute().inset_0().items_center().bg(act.color).text_color(t.background).text_size(d.text).opacity(ready ? 1 : 0.6);

  return (slide > 0 ? band.pl(18) : band.justify_end().pr(18)).child(act.label);
}

/** The action bar at the foot of a sheet: its rows (a field, a line of buttons), the bottom inset kept clear. */
export function actionBar(t: Theme, d: Density, id: string, rows: readonly Element[]): Element {
  return v_flex().id(id).relative().flex_none().gap(10).pt(12).pb(12 + d.insets.bottom).pl(d.gutter + d.insets.left).pr(d.gutter + d.insets.right)
    .bg(t.background).border_t(1).border_color(dithered() ? edge(t) : t.border)
    .children(rows);
}

/** One button of the action bar. */
export interface BarButton {
  readonly id: string;
  readonly label: string;
  /** The sheet's main act: filled in the accent. */
  readonly solid?: boolean;
  /** An act that destroys: its word in the blocked tone (it asks first). */
  readonly danger?: boolean;
  /** Can't act now: greyed, not pressable. */
  readonly off?: boolean;
  /** Its share of the line (flex grow); left out: as wide as its word. */
  readonly grow?: number;
  readonly go: Go;
}

/** A button of the bar, `d.button` tall. */
export function barButton(t: Theme, d: Density, b: BarButton): Element {
  const solid = b.solid === true;
  const ink = solid ? (dithered() ? t.background : t.accent_foreground) : b.danger === true ? t.blocked : t.foreground;

  const base = div().id(b.id).h(d.button).px(18).flex().items_center().justify_center().whitespace_nowrap().text_size(d.text).border(1)
    .border_color(solid ? t.accent : dithered() ? edge(t) : t.input).text_color(ink)
    .when(solid, (el) => el.bg(t.accent))
    .when(!dithered(), (el) => el.rounded(8))
    .when(b.grow !== undefined, (el) => el.flex_grow(b.grow ?? 1).flex_basis(0))
    .child(b.label);

  return b.off === true ? base.opacity(0.45) : pressed(base, b.go);
}

/** A text field of the bar (`input`, the gpui-base Input): `d.button` tall, the look's frame. */
export function field(t: Theme, d: Density, id: string, input: Element): Element {
  const box = h_flex().id(id).min_h(d.button).items_center().px(12).border(1).text_size(d.text).child(input.flex_1());

  return dithered() ? box.border_color(edge(t)) : box.rounded(8).border_color(t.input);
}

/** The dim line under a list that says what a finger can do there. */
export function hintLine(t: Theme, d: Density, text: string): Element {
  return div().flex_none().px(d.gutter).pt(14).pb(8).text_size(11).text_color(t.dim).child(text);
}

/** One entry of a hold's menu. */
export interface HeldItem {
  readonly id: string;
  readonly label: string;
  readonly sub?: string | null;
  /** A glyph before it (>_, ≡, ✕). */
  readonly mark?: string | null;
  readonly danger?: boolean;
  readonly off?: boolean;
  readonly go: Go;
}

/** A hold's menu: its first line names the row it is for. */
export interface HeldMenu {
  readonly id: string;
  readonly title: string;
  readonly items: readonly HeldItem[];
  /** Closes it (a press on the veil, an entry run). */
  readonly close: Go;
}

/** The title line's height and the box's foot. */
const HELD_TITLE = 40, HELD_FOOT = 6;

/** A held menu's entry: a row as tall as a finger needs; running it closes the menu first. */
function heldRow(t: Theme, d: Density, m: HeldMenu, it: HeldItem): Element {
  const ink = it.off === true ? t.dim : it.danger === true ? t.blocked : t.foreground;
  const sub = it.sub ?? null;

  const row = h_flex().id(it.id).relative().min_h(d.row).flex_none().items_center().gap(12).px(16).border_t(1).border_color(dithered() ? tone(t, 0.4) : t.border)
    .text_size(d.text).text_color(ink)
    .child(div().w(18).flex_none().flex().justify_center().text_color(it.danger === true ? t.blocked : t.muted).child(it.mark ?? ""))
    .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().child(it.label))
      .when(sub !== null, (el) => el.child(div().truncate().text_size(d.small - 1).text_color(t.dim).child(sub ?? ""))));

  return it.off === true ? row : pressed(row, (cx) => {
    m.close(cx);
    it.go(cx);
  });
}

/** A hold's menu over a veil, at the foot of the view (`room`, layout px), across it, above the bottom inset (menu-place's placeHeld). */
export function heldMenu(t: Theme, d: Density, m: HeldMenu, room: Box): Element {
  const at = placeHeld(HELD_TITLE + HELD_FOOT + m.items.length * d.row, room, d.insets);

  const box = v_flex().id(`${m.id}-box`).absolute().left(at.x).top(at.y).w(at.width).h(at.height).overflow_y_scroll().pb(HELD_FOOT)
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); })
    .child(div().flex_none().h(HELD_TITLE).px(16).pt(14).truncate().text_size(d.small).text_color(t.muted).child(m.title))
    .children(Arr.map(m.items, (it) => heldRow(t, d, m, it)));

  return div().id(m.id).absolute().inset_0()
    .child(pressed(veil(`${m.id}-veil`), m.close))
    .child(menuBox(t, box));
}

/** A sheet at the foot of the view over the veil (a question, a name to type): `kids` in the look's menu
 *  frame, across the view less 8 each side, its foot above the bottom inset; a press on the veil runs
 *  `close` (null: it stays). */
export function footSheet(t: Theme, d: Density, id: string, kids: readonly Element[], close: Go | null): Element {
  const box = v_flex().id(`${id}-box`).absolute().left(8 + d.insets.left).right(8 + d.insets.right).bottom(8 + d.insets.bottom).gap(12).p(16)
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); })
    .children(kids);

  const shade = veil(`${id}-veil`).on_mouse_down("left", (_e, cx) => {
    cx.stop_propagation();
    close?.(cx);
    cx.notify();
  });

  return div().id(id).absolute().inset_0().child(shade).child(menuBox(t, box));
}

/** A row's press (a finger's): a tap, a hold (after HOLD_MS, still and down), a sideways swipe; the view's pressRoot ends it. */
export function pressable(el: Element, presses: Presses<Context>, id: string, on: PressHandlers<Context>): Element {
  // GPUI's gesture arena: a finger's move comes as scroll phases (Presses.wheel); a sideways one slides the row.
  const arena = (on.swipe ?? null) === null ? el : el.on_scroll_wheel((e, cx) => {
    if (!presses.wheel(id, e.touch_phase, e.position, e.delta, on, cx)) return;

    cx.stop_propagation();
    cx.notify();
  });

  // The arena's hold (on_long_press): once, whichever of it and the timer below comes first.
  const held = (on.hold ?? null) === null ? arena : arena.on_long_press((e, cx) => {
    if (!presses.longPress(id, e.touch_phase, e.position, on, cx)) return;

    cx.stop_propagation();
    cx.notify();
  });

  return held.on_mouse_down("left", (e, cx) => {
    cx.stop_propagation();
    presses.start(id, e.position, on);

    if ((on.hold ?? null) === null) return;

    cx.timer.after(HOLD_MS, (later) => {
      if (presses.held(id, later)) later.notify();
    });
  });
}

/** The view's root under its pressable rows: a move slides the pressed row, the release ends the press. */
export function pressRoot(el: Element, presses: Presses<Context>): Element {
  return el
    .on_mouse_move((e, cx) => {
      if (presses.move(e.position)) cx.notify();
    })
    .on_mouse_up("left", (_e, cx) => {
      presses.end(cx);
      cx.notify();
    });
}

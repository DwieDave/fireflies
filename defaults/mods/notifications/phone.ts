// The notifications overview on a phone (docs/touch-mods.md): the same
// overview (overview.ts: its items, answers and menu) drawn as a sheet for a
// finger, after concept A's alerts sheet (a-reach.html): the head says what
// waits, the groups as chips (all, permissions, questions, needs a look), the
// requests as rows by group; a tap opens one in full (phone-detail.ts: its
// answers in the bar, ‹ back to the list), a hold opens its menu at the
// foot (the desktop's m and right-click menu, without keys), a swipe left
// puts an error away. ⋯ reads again.
//
// On a phone no bell runs the engine (the iOS app draws its own bell), so
// the overview runs it while it is open: the same read, every POLL.
// The desktop never comes here: overview.ts draws this only when phone().

import { div } from "gpui-kit";
import type { AsyncContext, Context, Element } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Duration, Effect, Option, Queue, String as Str } from "effect";
import { chipRow, density, groupHead, heldMenu, hintLine, pressRoot, pressable, sheetHead, slideUnder, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Box } from "@fireflies/menu-place";
import { Engine, dismiss } from "./engine.ts";
import { age, counts, group, headline, summary, where, TYPES } from "./model.ts";
import type { Item, ItemType } from "./model.ts";
import { TYPE_COLOR } from "./kit.ts";
import { HOOK_DOC, TITLE } from "./overview-parts.ts";
import { nowMs, runtime } from "./fx.ts";
import { detailSheet } from "./phone-detail.ts";
import type { default as Overview } from "./overview.ts";

/** How often the phone's overview reads the agents again (the bell's pace). */
const POLL = Duration.millis(1500);

/** Which requests the list shows: all, or one group. */
export type Chip = "all" | ItemType;

/** What the phone keeps beside the overview's state. */
export interface Touch {
  readonly presses: Presses<Context>;
  /** The chip picked. */
  chip: Chip;
  /** The request shown in full (an item id), else the list. */
  open: string | null;
  /** ⋯'s menu is open. */
  more: boolean;
  /** The sheet's size (layout px), for a hold's menu. */
  size: Box;
  /** A read asked for now (⋯ read again). */
  readonly poke: Queue.Queue<void>;
}

const touches = new WeakMap<Overview, Touch>();

/** `v`'s phone state (made the first time it is asked for). */
export function touchOf(v: Overview): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made: Touch = { presses: new Presses<Context>(), chip: "all", open: null, more: false, size: { width: 393, height: 852 }, poke: runtime.now(Queue.sliding<void>(1)) };

  touches.set(v, made);

  return made;
}

/** On a phone the overview runs the engine itself (no bell does): a read, then the next at POLL or a poke; it ends with the overview. */
export function phoneEngine(v: Overview, cx: AsyncContext): void {
  const engine = new Engine();
  const poke = touchOf(v).poke;

  v.fx?.run(Effect.forever(engine.refresh.pipe(
    Effect.tap((changed) => Effect.sync(() => {
      if (changed) cx.notify();
    })),
    Effect.andThen(Effect.race(Effect.sleep(POLL), Queue.take(poke))),
  )), { key: "phone-engine", redraw: false });
}

/** "2 permissions · 1 question · 1 to look at", or that nothing waits. */
export function waiting(items: readonly Item[]): string {
  const c = counts(items);
  const n = (k: number, one: string, many: string) => (k === 0 ? "" : `${k} ${k > 1 ? many : one}`);
  const parts = Arr.filter([n(c.permission, "permission", "permissions"), n(c.question, "question", "questions"), c.other > 0 ? `${c.other} to look at` : ""], Str.isNonEmpty);

  return parts.length === 0 ? "nothing waits on you" : Arr.join(parts, " · ");
}

/** The chips: all, then each group with how many it holds. */
function chips(tc: Touch, items: readonly Item[]) {
  const g = group(items);
  const chip = (id: Chip, label: string) => ({ id: `np-chip-${id}`, label, on: tc.chip === id, go: () => { tc.chip = id; } });

  return [chip("all", `all ${items.length}`), ...Arr.map(TYPES, (k) => chip(k, `${Str.toLowerCase(TITLE[k])} ${g[k].length}`))];
}

/** One request: a tap opens it in full, a hold its menu, a swipe left puts an error away. */
function requestRow(v: Overview, t: Theme, d: Density, tc: Touch, it: Item): Element {
  const id = `np-${it.id}`;
  const color = t[TYPE_COLOR[it.type]];
  const error = it.type === "other" && it.status === "error";
  const slide = tc.presses.offset(id);
  const place = where({ ...it, machine: null });

  const row = touchRow(t, d, {
    id, mark: "◆", markColor: error ? t.blocked : color, title: `${it.name} ${headline(it)}`, titleColor: it.type === "other" ? null : color,
    sub: Arr.join(Arr.filter([summary(it), place], Str.isNonEmpty), " · "), trail: it.machine ?? age(it.since, v.now), trailColor: it.machine === null ? t.dim : t.accent,
    lit: it.id === v.sel, slide, under: error ? slideUnder(t, d, slide, null, { label: "put away", color: t.working }, tc.presses.ready(id)) : null,
  });

  return pressable(row, tc.presses, id, {
    tap: () => {
      v.sel = it.id;
      v.cursor = 0;
      v.closeBut();
      tc.open = it.id;
    },
    hold: () => {
      v.sel = it.id;
      v.cursor = 0;
      v.openMenu(it, null);
    },
    swipe: error ? (way) => { if (way === "left") dismiss(it.id); } : null,
  });
}

/** The list: the chips' requests by group (a group with none left out), or the note that nothing waits. */
function listBody(v: Overview, t: Theme, d: Density, tc: Touch, items: readonly Item[]): Element[] {
  const shown = tc.chip === "all" ? items : Arr.filter(items, (x) => x.type === tc.chip);
  const g = group(shown);

  if (shown.length === 0) {
    return [v_flex().px(d.gutter).pt(40).gap(10).items_center()
      .child(div().text_size(d.text).text_color(t.foreground).child(items.length === 0 ? "Nothing waits on you" : "Nothing here"))
      .child(div().text_size(d.small).text_color(t.dim).child(`Permissions, questions and agents that need a look, from every agent in every space and machine, gather here. For Claude Code's exact requests and its questions: ${HOOK_DOC}.`))];
  }

  const errors = Arr.some(shown, (x) => x.type === "other" && x.status === "error");

  return [
    ...Arr.flatMap(Arr.filter(TYPES, (k) => g[k].length > 0), (k: ItemType) => [groupHead(t, d, TITLE[k]), ...Arr.map(g[k], (it) => requestRow(v, t, d, tc, it))]),
    hintLine(t, d, `tap: answer it in full · hold: its menu${errors ? " · swipe left: put an error away" : ""}`),
  ];
}

/** The open menu (a hold's, the detail's ⋯) at the foot: the desktop menu's entries without their keys. */
function menuSheet(v: Overview, t: Theme, d: Density, tc: Touch): Element | null {
  const m = v.menu;

  if (m !== null) {
    const items = Arr.map(m.entries, (e, i): HeldItem => ({ id: `np-mi-${i}`, label: e.label, danger: e.danger === true, go: (cx) => e.go(cx) }));

    return heldMenu(t, d, { id: "np-menu", title: m.title, items, close: () => v.closeMenu() }, tc.size);
  }

  if (!tc.more) return null;

  const close = () => { tc.more = false; };
  const again: HeldItem = { id: "np-x-read", label: "read again now", go: () => Queue.offerUnsafe(tc.poke, undefined) };

  return heldMenu(t, d, { id: "np-more", title: "waiting on you", items: [again], close }, tc.size);
}

/** The list's sheet: what waits in the head, the chips, the requests. */
function listSheet(v: Overview, t: Theme, d: Density, tc: Touch, items: readonly Item[]): Element[] {
  const head = sheetHead(t, d, { id: "np-head", title: "waiting on you", art: "bell", plain: "bell", sub: waiting(items), more: () => { tc.more = true; } });

  return [
    head,
    chipRow(t, d, "np-chips", chips(tc, items)),
    v_flex().id("np-list").flex_1().min_h(0).overflow_y_scroll().pb(d.insets.bottom).children(listBody(v, t, d, tc, items)),
  ];
}

/** The whole sheet: the list, or a request in full; a menu over it. */
export function phoneOverview(v: Overview): Element {
  const t = theme();
  const d = density();
  const tc = touchOf(v);
  // A toast or the question dialog's ‹ asked for one terminal: its request opens in full.
  const wanted = v.want !== null;
  const items = v.list();
  const it = v.current(items);

  v.now = nowMs();

  if (wanted && it !== null) tc.open = it.id;

  // A menu's "yes, but…" opens the line in the request's own sheet.
  if (v.but !== null && it !== null) tc.open = it.id;

  const shown = tc.open === null ? null : Option.getOrNull(Arr.findFirst(items, (x) => x.id === tc.open));

  // Answered or gone: back to the list.
  if (shown === null) tc.open = null;

  const root = pressRoot(v_flex().id("notify-phone").relative().size_full().bg(t.background).text_color(t.foreground), tc.presses)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((size) => {
      tc.size = { width: size.width, height: size.height };
    })
    .children(shown === null ? listSheet(v, t, d, tc, items) : detailSheet(v, t, d, tc, shown));

  const over = menuSheet(v, t, d, tc);
  const drawn = over === null ? root : root.child(over);

  return v.handle === null ? drawn : drawn.track_focus(v.handle);
}

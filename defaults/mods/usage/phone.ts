// The usage pane on a phone (docs/touch-mods.md): the same pane (main.ts:
// its reads, its cards, the candle, the moon and the sheep) drawn as a sheet
// for a finger. The concept (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept)
// draws usage only in its flow; this is drawn in its spirit: the sky as the
// head (nocturne's stars, haze and hills behind it; a plain look none), the
// provider's name over the plan and the last read, ⋯ read again; the
// providers as chips, one at a time; then the candle's card over the moon's,
// each as tall as it needs, scrolling; the sheep in the meadow at the foot.
// Nothing else to act on. Every key's place: PLACES below.
// The desktop never comes here: main.ts draws this only when phone().

import type { Context, Element } from "gpui-kit";
import { div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Option } from "effect";
import { chipRow, density, dithered, heldMenu, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { PROVIDERS } from "@fireflies/usage-limits";
import type { Note, Provider, Usage } from "@fireflies/usage-limits";
import { ART } from "./kit.ts";
import type { CardFit } from "./main.ts";
import { fitCard } from "./main.ts";
import type { default as UsagePane } from "./main.ts";

/** Where a key's act is on a phone: ⋯ (the entry's id), or a finger's own way (its words). */
export type Place = { readonly where: "more"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each key of KEYS, and where a finger finds it (scripts/usage-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["r", { where: "more", id: "us-x-read" }], ["p", { where: "finger", how: "the chips" }],
  ["esc", { where: "finger", how: "no keys to list" }], ["?", { where: "finger", how: "no keys to list" }],
]);

/** What the phone keeps beside the pane's state: ⋯ opened. */
interface Touch {
  held: boolean;
}

const touches = new WeakMap<UsagePane, Touch>();

function touchOf(v: UsagePane): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made: Touch = { held: false };

  touches.set(v, made);

  return made;
}

/** The ⋯ menu: read again now. */
export const moreItems = (v: UsagePane): HeldItem[] => [{ id: "us-x-read", label: "read again now", go: () => v.read(true) }];

/** The sky behind the head: nocturne's stars and haze, the hills at its foot (a plain look: none). */
function sky(t: Theme): Element[] {
  if (!dithered()) return [];

  const layer = (file: string, h: number, color: Theme["background"], opacity: number, top: boolean) => {
    const el = svg(`${ART}/${file}.svg`).w(480).h(h).absolute().left(0).text_color(color).opacity(opacity);

    return top ? el.top(0) : el.bottom(0);
  };

  return [layer("stars", 900, t.muted, 0.55, true), layer("haze", 1400, t.ansi4, 0.2, false), layer("hills-rim", 144, t.muted, 0.5, false)];
}

/** The head: the sky, the provider over its plan and the last read, ⋯; the providers as chips. */
function head(v: UsagePane, t: Theme, d: Density, on: Provider, d0: Usage | null, note: Note | null, busy: boolean): Element {
  const status = v.status(d0, note, busy);
  const sub = Arr.join(Arr.filter([d0?.plan ?? "", status], (x) => x !== ""), " · ");

  return v_flex().id("us-sky").relative().flex_none().min_h(d.head + d.hit + 56).justify_end().overflow_hidden()
    .children(sky(t))
    .child(sheetHead(t, d, { id: "us-head", title: on.name, sub: sub === "" ? null : sub, art: "moon-6", plain: "circle-dot", more: () => { touchOf(v).held = true; } }))
    .child(chipRow(t, d, "us-providers", Arr.map(PROVIDERS, (p) => ({ id: `us-provider-${p.id}`, label: p.name, on: p.id === on.id, go: () => v.pick(p.id) }))));
}

/** A card's layout on a phone, and the height it takes. */
interface Sized {
  readonly fit: CardFit;
  readonly h: number;
}

/** The best fit for a card `w` wide, and the least height it needs at that scale. */
function cardFit(w: number, extra: number, art: boolean): Sized {
  const best = fitCard(w, 4000, extra, art);

  const h = Option.getOrElse(Arr.findFirst(Arr.range(20, 500), (n) => {
    const f = fitCard(w, n * 8, extra, art);

    return f.scroll !== true && f.s === best.s;
  }), () => 500) * 8;

  return { fit: fitCard(w, h, extra, art), h };
}

/** The cards, one over the other, each as tall as it needs (a definite height: the card fills it); the sheep below. */
function cards(v: UsagePane, t: Theme, d: Density, u: Usage): Element {
  const art = dithered();
  const w = v.size.width - 2 * d.gutter;
  const session = cardFit(w, 0, art);
  const week = cardFit(w, u.scoped.length * 28, art);
  const box = (h: number, card: Element) => v_flex().flex_none().w_full().h(h).child(card);

  return v_flex().id("us-body").flex_1().min_h(0).overflow_y_scroll().gap(12).px(d.gutter).pt(12).pb(12 + d.insets.bottom)
    .children(u.session === null ? [] : [box(session.h, v.session(t, u.session, session.fit))])
    .children(u.week === null ? [] : [box(week.h, v.week(t, u.week, u.scoped, week.fit))])
    .children(art ? [div().relative().flex_none().h(70).child(v.sheep(t, u, 1))] : []);
}

/** The whole sheet: the sky's head and the chips, the cards (or what's said instead), ⋯ over it. */
export function phoneUsage(v: UsagePane): Element {
  const t = theme();
  const d = density();
  const { usage: u, note, busy, on } = v.shown();
  const touch = touchOf(v);

  const said = note !== null && note.state !== "busy" && u !== null
    ? [div().flex_none().px(d.gutter).pt(8).text_size(d.small).text_color(t.muted).child(note.state === "expired" ? "login napping, showing the last read" : "couldn't read just now, showing the last read")]
    : [];

  const body = v.keysShown ? div().relative().flex_1().min_h(0).child(v.keysStrip(t)) : u === null ? v.message(t, note) : cards(v, t, d, u);
  const handle = v.handle;

  const root = v_flex().id("usage-phone").relative().size_full().overflow_hidden().bg(dithered() ? t.background : t.canvas).text_color(t.foreground)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((size, cx) => {
      v.size = size;
      cx.notify();
    })
    .child(head(v, t, d, on, u, note, busy))
    .children(said)
    .child(body);

  const shown = touch.held ? root.child(heldMenu(t, d, { id: "us-held", title: "usage", items: moreItems(v), close: (_cx: Context) => { touch.held = false; } }, v.size)) : root;

  return handle === null ? shown : shown.track_focus(handle);
}


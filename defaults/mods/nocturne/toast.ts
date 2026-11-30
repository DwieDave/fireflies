// Notifications ({ role: "toast" }), in Nocturne's look: a square card with
// a dithered edge in the level's color, a pip, the title and one body line.
// Fireflies opens one per notify() with the notification as props
// ({ title, body, level, icon, action, overlay, fitHeight }), 340 wide,
// bottom right; with `fitHeight` (Fireflies sizes it to its text, at least
// 72 high) the title and body wrap, so the whole text shows.
// Click runs its action (e.g. go to the agent) and dismisses it.
// An agent's own toast (Fireflies' "… needs you", going to the agent) says what
// it asks when the notifications mod knows (shared ITEMS: "wants to run a
// command", the command), and a click opens that request in its overview.
//
// By key: every toast on screen is listed in shared(TOASTS), newest last;
// nocturne.toast runs the newest one's action as a click would, and
// nocturne.toast-close (or its alias nocturne.toast-dismiss) dismisses it
// (sky.ts's command loop calls toastKey).

import { div, svg, image } from "gpui-kit";
import type { Element, Color } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex } from "gpui-base";
import { props, closeOverlay, run, theme, setShared } from "herdr";
import { ART, dither } from "./kit.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Option, Schema, String as Str } from "effect";
import { sharedKey, listOf } from "@fireflies/kit";
import { StoredCommandSchema, commandOf, storedCommand, argsOf } from "./schemas.ts";
import type { Command } from "./schemas.ts";
import { readNow, writeNow } from "./draw.ts";
import { nowMs } from "./fx.ts";
import { dithered, dot } from "@fireflies/look";
import type { Theme } from "herdr";

// The level's theme color: the same words the fireflies use for status.
const COLOR: ReadonlyMap<string, "blocked" | "working" | "done" | "accent"> = new Map([["error", "blocked"], ["warning", "working"], ["success", "done"], ["info", "accent"]]);

/** The props a toast is opened with: the notification (Fireflies' notify()); its level is
 *  info, success, warning or error (another reads as info). */
const ToastPropsSchema = Schema.Struct({ title: Schema.optionalKey(Schema.String), body: Schema.optionalKey(Schema.String), level: Schema.optionalKey(Schema.String), icon: Schema.optionalKey(Schema.String), action: Schema.optionalKey(Schema.NullOr(StoredCommandSchema)), overlay: Schema.optionalKey(Schema.String), fitHeight: Schema.optionalKey(Schema.Boolean) });

const isToastProps = Schema.is(ToastPropsSchema);

/** A toast's notification, as the mod reads it: its action a command. */
export interface ToastProps {
  readonly title?: string;
  readonly body?: string;
  readonly level?: string;
  readonly icon?: string;
  readonly action: Command | null;
  readonly overlay?: string;
  /** The window sizes the toast to its text: wrap instead of cutting off. */
  readonly fitHeight?: boolean;
}

/** A toast's props, read. */
function toastOf(p: typeof ToastPropsSchema.Type): ToastProps {
  const { action, ...rest } = p;

  return { ...rest, action: action != null ? commandOf(action) : null };
}

/** This toast's props, proven (else none). */
const toastProps = (): ToastProps => {
  const p = props();

  return isToastProps(p) ? toastOf(p) : { action: null };
};

// notifications' items and the request its overview opens on.
/** An item of the notifications mod (its model.ts), as far as a toast reads it. */
const ItemSchema = Schema.Struct({ address: Schema.String, type: Schema.String, title: Schema.optionalKey(Schema.NullOr(Schema.String)), line: Schema.optionalKey(Schema.NullOr(Schema.String)) });

type Item = typeof ItemSchema.Type;

const ITEMS = sharedKey("notifications.items", listOf(ItemSchema));
const OPEN = sharedKey("notifications.open", Schema.Struct({ terminal: Schema.String, at: Schema.Finite }));

/** shared() key: the toasts on screen, [{ overlay, action, at }], newest last. */
export const TOASTS = "nocturne.toasts";

const ListedSchema = Schema.Struct({ overlay: Schema.String, at: Schema.Finite, action: Schema.optionalKey(Schema.NullOr(StoredCommandSchema)) });

/** A toast on screen: its overlay, its action, when it came. */
interface Listed {
  readonly overlay: string;
  readonly action: Command | null;
  readonly at: number;
}

const TOASTS_KEY = sharedKey(TOASTS, listOf(ListedSchema));

// A toast that went without saying so (the app quit) is forgotten after this.
const STALE = 10 * 60_000;

const listed = (): Listed[] => Arr.flatMap(readNow(TOASTS_KEY, []), (x) => (nowMs() - x.at < STALE ? [{ overlay: x.overlay, at: x.at, action: x.action != null ? commandOf(x.action) : null }] : []));
const store = (list: readonly Listed[]) => setShared(TOASTS, Arr.map(list, (x) => ({ overlay: x.overlay, action: x.action != null ? storedCommand(x.action) : null, at: x.at })));

/** What a click on a toast does: its request's overview, else its action; then it goes. */
export function act(p: Pick<ToastProps, "action" | "overlay">): void {
  const ask = request(p);

  if (ask != null) {
    writeNow(OPEN, { terminal: ask.address, at: nowMs() });
    run("notifications.open");
  } else if (p.action?.name != null && p.action?.name !== "") run(p.action.name, argsOf(p.action));

  if (p.overlay != null && p.overlay !== "") closeOverlay(p.overlay);
}

/** nocturne.toast (run the newest toast's action) and nocturne.toast-close /
 *  nocturne.toast-dismiss (dismiss it). */
export function toastKey(command: string): boolean {
  const last = listed().at(-1);

  if (last == null) return false;

  store(Arr.filter(listed(), (x) => x.overlay !== last.overlay));

  if (command === "toast") act(last);
  else closeOverlay(last.overlay);

  return true;
}

/** The notifications mod's request for an agent's toast, if it has one. */
function request(p: Pick<ToastProps, "action">): Item | null {
  const action = p.action;

  if (action?.name !== "agent.focus") return null;

  const terminal = action.args?.get("terminal");

  return Option.getOrNull(Arr.findFirst(readNow(ITEMS, []), (x) => x.address === terminal && x.type !== "other"));
}

/** What a toast says, as its render worked it out. */
interface Said {
  readonly color: Color;
  readonly urgent: boolean;
  readonly fit: boolean;
  readonly title: string;
  readonly line: string;
}

/** A toast in a plain layout: upstream's rounded popover, the level's dot (or the
 *  notification's own icon) before the words, no stripe and no horizon. */
function plainToast(t: Theme, p: ToastProps, s: Said): Element {
  const text = (value: string) => (s.fit ? div().child(value) : div().truncate().child(Str.split(value, "\n")[0]));
  const mark = p.icon != null && p.icon !== "" ? image(p.icon).size(16).flex_none() : dot(s.color, 8);

  const box = h_flex().id("nocturne-toast").relative().bg(t.popover).border(1).border_color(t.input).rounded(8).overflow_hidden().cursor_pointer()
    .on_click(() => act(p));

  const row = h_flex().relative().flex_1().min_w(0).px(14).gap(12).items_center().hover((x) => x.bg(t.hover));
  const words = v_flex().flex_1().min_w(0).gap(3).child(text(s.title).text_size(12.5).font_semibold().text_color(s.urgent ? s.color : t.foreground));

  return (s.fit ? box.w_full().min_h(70).flex_none() : box.size_full())
    .child((s.fit ? row.py(12).min_h(68) : row.h_full())
      .child(div().w(16).flex_none().flex().items_center().justify_center().child(mark))
      .child(s.line !== "" ? words.child(text(s.line).text_size(12).text_color(t.muted)) : words));
}

export default class Toast {
  init(raw: Props | undefined): void {
    const overlay = isToastProps(raw) ? raw.overlay : undefined;

    if (overlay == null || overlay === "") return;

    store([...Arr.filter(listed(), (x) => x.overlay !== overlay), { overlay, action: isToastProps(raw) ? toastOf(raw).action : null, at: nowMs() }]);
  }

  /** The toast is going (timed out, clicked, dismissed): off the list. */
  closing(): void {
    const id = toastProps().overlay;

    if (Arr.some(listed(), (x) => x.overlay === id)) store(Arr.filter(listed(), (x) => x.overlay !== id));
  }

  render(): Element {
    const t = theme();
    const p = toastProps();
    const ask = request(p);
    const color = t[COLOR.get(p.level ?? "") ?? "accent"];
    const urgent = p.level === "error" || p.level === "warning";

    const mark = p.icon != null && p.icon !== ""
      ? image(p.icon).size(16).flex_none()
      : svg(`${ART}/pip.svg`).size(8).flex_none().text_color(color)
        .when(urgent, (el) => el.loop("opacity", { from: 0.25, to: 1, period: p.level === "error" ? 700 : 1400, easing: "linear" }));

    const line = ask?.line ?? p.body;
    // Sized to its text (fitHeight): every line shows; else one line each, cut off.
    const fit = p.fitHeight === true;
    const text = (value: string) => (fit ? div().child(value) : div().truncate().child(Str.split(value, "\n")[0]));

    if (!dithered()) return plainToast(t, p, { color, urgent, fit, title: ask?.title ?? p.title ?? "", line: line ?? "" });

    return h_flex().id("nocturne-toast").relative().bg(t.background).border(1).border_color(edge(t))
      .when(fit, (el) => el.w_full().min_h(70).flex_none().pl(6))
      .when(!fit, (el) => el.size_full())
      .cursor_pointer()
      .on_click(() => act(p))
      // A dithered stripe down the left edge in the level's color (as tall as the text, fitted).
      .when(fit, (el) => el.child(div().absolute().left(0).top(0).bottom(0).w(6).child(dither(color, 1))))
      .when(!fit, (el) => el.child(div().relative().w(6).h_full().flex_none().child(dither(color, 1))))
      .child(h_flex().relative().flex_1().min_w(0).px(12).gap(12).items_center()
        .when(fit, (el) => el.py(12).min_h(68))
        .when(!fit, (el) => el.h_full())
        .hover((s) => s.bg(`${edge(t)}55`))
        .child(div().w(16).flex_none().flex().items_center().justify_center().child(mark))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(text(ask?.title ?? p.title ?? "").text_size(12).text_color(urgent ? color : t.foreground))
          .when(Boolean(line), (el) => el.child(text(line ?? "").text_size(11).text_color(t.muted)))))
      // The horizon line, like the tab strip's.
      .child(div().absolute().left(6).right(0).bottom(0).h(2).child(dither(edge(t), 1)));
  }
}
